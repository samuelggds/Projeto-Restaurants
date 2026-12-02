import { useRef,useState } from 'react';
import styled from 'styled-components';
import { MessagesSquare } from 'lucide-react';
import api from '../../../Services/api';

type Message={id:string;direction:'CUSTOMER'|'AI'|'MANUAL';status:string;text:string;createdAt:string};
type Mode='AI'|'MANUAL';
type Contact={id:string;phone:string;mode:Mode;busy:boolean;last:Message};
type History={mode:Mode;busy:boolean;messages:Message[]};
const base='/settings/whatsapp/ai/inbox';
const labels:Record<string,string>={RECEIVED:'Recebida',ACCEPTED:'Aceita pelo WhatsApp',PROCESSING:'Enviando',UNCERTAIN:'Envio não confirmado',NOT_SENT:'Não enviada'};
const date=(value:string)=>new Date(value).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'});
const Inbox=styled.div`
  display:grid;gap:12px;
  .layout{display:grid;grid-template-columns:minmax(180px,1fr) minmax(0,2fr);gap:12px;}
  .contacts,.conversation{display:grid;gap:8px;align-content:start;min-width:0;}
  .contacts{max-height:450px;overflow:auto;}
  .contact{display:grid;gap:5px;text-align:left;}
  .contact[aria-pressed="true"]{border:2px solid #16784d;}
  .messages{background:#f3f4f6;border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:10px;max-height:450px;overflow:auto;}
  .bubble{padding:10px 12px;max-width:90%;border-radius:12px;background:#fff;align-self:flex-start;white-space:pre-wrap;overflow-wrap:anywhere;color:#171717;}
  .bubble.outgoing{background:#dcfce7;align-self:flex-end;}
  .actions{display:flex;flex-wrap:wrap;gap:8px;}
  button,textarea{font:inherit;border:1px solid #d1d5db;background:#fff;color:#202020;border-radius:10px;padding:10px;}
  button{cursor:pointer;font-weight:600;}
  button:disabled{opacity:.55;cursor:not-allowed;}
  button.primary{background:#166534;color:#fff;border-color:#166534;}
  textarea{width:100%;box-sizing:border-box;resize:vertical;min-height:84px;}
  small{display:block;color:#525252;font-size:12px;}
  p{margin:0;}
  @media(max-width:760px){.layout{grid-template-columns:minmax(0,1fr);}.contacts{max-height:220px;}}
`;
export function WhatsappInbox(){
  const [contacts,setContacts]=useState<Contact[]>([]);
  const [available,setAvailable]=useState<boolean|null>(null);
  const [selected,setSelected]=useState<Contact|null>(null);
  const [history,setHistory]=useState<History|null>(null);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const inFlight=useRef(false);
  const pendingRequest=useRef<{contactKey:string;requestId:string;text:string}|null>(null);
  const run=async(action:()=>Promise<void>)=>{
    if(inFlight.current)return;
    inFlight.current=true;setBusy(true);setError('');setNotice('');
    try{await action();}
    catch{setHistory(null);setError('Não foi possível confirmar a operação. Atualize a conversa e confira o WhatsApp antes de reenviar.');}
    finally{inFlight.current=false;setBusy(false);}
  };
  const loadHistory=async(contact:Contact)=>{
    const result=await api.post<History>(base+'/history',{contactKey:contact.id});
    setHistory(result.data);
  };
  const refresh=()=>run(async()=>{
    const result=await api.get<{available:boolean;contacts:Contact[]}>(base);
    setAvailable(result.data.available);setContacts(result.data.contacts);
    const current=selected&&result.data.contacts.find(c=>c.id===selected.id);
    setSelected(current||null);setHistory(null);
    if(current)await loadHistory(current);
  });
  const open=(contact:Contact)=>run(async()=>{
    setSelected(contact);setHistory(null);setMessage('');pendingRequest.current=null;
    await loadHistory(contact);
  });
  const switchMode=()=>run(async()=>{
    if(!selected||!history||history.busy)return;
    const mode=history.mode==='AI'?'MANUAL':'AI';
    await api.post('/settings/whatsapp/ai/conversation/mode',{phone:selected.phone,expectedMode:history.mode,mode});
    await loadHistory(selected);
    setContacts(old=>old.map(c=>c.id===selected.id?{...c,mode}:c));
    setNotice(mode==='MANUAL'?'Atendimento humano ativo.':'Conversa devolvida à IA.');
  });
  const send=()=>run(async()=>{
    if(!selected||history?.mode!=='MANUAL'||history.busy||!message.trim())return;
    const text=message.trim();
    let pending=pendingRequest.current;
    if(!pending||pending.contactKey!==selected.id||pending.text!==text){
      pending={contactKey:selected.id,requestId:crypto.randomUUID(),text};
      pendingRequest.current=pending;
    }
    const result=await api.post<{status:string}>(base+'/send',pending);
    if(result.data.status==='ACCEPTED'){
      setMessage('');pendingRequest.current=null;
      setNotice('Mensagem aceita pelo WhatsApp. A entrega ao cliente não foi confirmada.');
    }else{
      setNotice(labels[result.data.status]||'Envio não confirmado. Confira o aplicativo do WhatsApp.');
    }
    await loadHistory(selected);
  });
  return (
    <section className="card" aria-label="Central de atendimento">
      <header className="card-heading"><span className="step"><MessagesSquare size={18}/></span><div>
        <h3>Central de atendimento</h3><p>Consulte conversas recentes e responda pelo painel quando assumir o atendimento.</p>
      </div></header>
      <Inbox>
        <div className="actions"><button type="button" disabled={busy} onClick={()=>void refresh()}>{busy?'Consultando...':available===null?'Abrir central':'Atualizar conversas'}</button></div>
        {available===false&&<p>A central ainda não está liberada ou o WhatsApp não está conectado.</p>}
        {available===true&&<div className="layout">
          <div className="contacts" aria-label="Conversas recentes">
            {contacts.length===0&&<p>Nenhuma conversa recente.</p>}
            {contacts.map(contact=><button key={contact.id} className="contact" type="button" disabled={busy}
              aria-pressed={selected?.id===contact.id} onClick={()=>void open(contact)}>
              <strong>+{contact.phone}</strong><small>{contact.mode==='MANUAL'?'Atendimento humano':'IA automática'} · {date(contact.last.createdAt)}</small>
              <small>{contact.last.text.slice(0,80)}</small>
            </button>)}
          </div>
          <div className="conversation">
            {!selected&&<p>Selecione uma conversa.</p>}
            {selected&&history&&<>
              <strong>+{selected.phone}</strong>
              <div className="actions"><button type="button" disabled={busy||history.busy} onClick={()=>void switchMode()}>
                {history.mode==='AI'?'Assumir conversa':'Devolver para IA'}
              </button></div>
              {history.busy&&<small>Há uma operação em processamento. Atualize antes de alterar o atendimento.</small>}
              <div className="messages" aria-label="Histórico da conversa">
                {history.messages.map(item=><div key={item.id} className={'bubble '+(item.direction==='CUSTOMER'?'':'outgoing')}>
                  <small>{item.direction==='CUSTOMER'?'Cliente':item.direction==='AI'?'Assistente':'Atendente'}</small>
                  {item.text}<small>{date(item.createdAt)} · {labels[item.status]||item.status}</small>
                </div>)}
              </div>
              {history.mode==='MANUAL'&&<>
                <label>Mensagem ao cliente
                  <textarea value={message} disabled={busy||history.busy} maxLength={2000}
                    onChange={event=>setMessage(event.target.value)} placeholder="Escreva sua resposta..."/>
                </label>
                <button type="button" className="primary" disabled={busy||history.busy||!message.trim()}
                  onClick={()=>void send()}>Enviar mensagem</button>
              </>}
            </>}
          </div>
        </div>}
        {error&&<p role="alert">{error}</p>}
        {notice&&<p role="status">{notice}</p>}
        <small>Histórico dos últimos 7 dias, até 50 conversas e 100 mensagens por contato. Conteúdo sensível pode ser ocultado. Mensagens enviadas fora do painel e gravações de áudio não aparecem aqui. Não repita envios não confirmados sem conferir o WhatsApp.</small>
      </Inbox>
    </section>
  );
}

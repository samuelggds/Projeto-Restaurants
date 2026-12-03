import { useRef, useState } from 'react';
import styled from 'styled-components';
import { Activity } from 'lucide-react';
import api from '../../../Services/api';

type OperationalStatus = {
  asOf:string; channelEnabled:boolean; aiPreferenceEnabled:boolean; connected:boolean;
  transportPilotEnabled:boolean; inboxPilotEnabled:boolean;
  queue:{pending:number;processing:number;processed24h:number;discarded24h:number;uncertain24h:number;expiredPending:number;expiredProcessing:number};
  manual24h:{accepted:number;uncertain:number;notSent:number;processing:number};
  budget:{period:string;currency:'USD';limitMicros:string|null;committedMicros:string;settledMicros:string;heldMicros:string;uncertainMicros:string;unresolvedCount:number;inferencePaused:boolean};
  payments:{pixPending:number;pixCancellation:number;refundsProcessing:number};
};

const usd=(micros:string|null)=>micros===null?'Não configurado':new Intl.NumberFormat('pt-BR',{
  style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:6,
}).format(Number(micros)/1_000_000);
const count=(value:number)=>value.toLocaleString('pt-BR');

const Monitor=styled.div`
  display:grid;gap:14px;
  .metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;}
  .metric{border:1px solid #d1d5db;border-radius:10px;padding:12px;display:grid;gap:4px;min-width:0;}
  .metric strong{font-size:1.1rem;overflow-wrap:anywhere;}
  .metric small{color:inherit;opacity:.8;}
  .warning{border-left:3px solid #b45309;padding-left:10px;}
  button{justify-self:start;border:1px solid #d1d5db;background:#fff;color:#202020;border-radius:10px;padding:10px 14px;font:inherit;font-weight:600;cursor:pointer;}
  button:disabled{opacity:.6;cursor:not-allowed;}
  p,h4{margin:0;}
`;

export function WhatsappAiOperationalMonitor(){
  const [data,setData]=useState<OperationalStatus|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  const inFlight=useRef(false);
  const refresh=async()=>{
    if(inFlight.current)return;
    inFlight.current=true;setBusy(true);setError(false);
    try{
      const response=await api.get<OperationalStatus>('/settings/whatsapp/ai/operations');
      setData(response.data);
    }catch{setData(null);setError(true);}
    finally{inFlight.current=false;setBusy(false);}
  };
  const metric=(label:string,value:string)=><div className="metric" key={label}><small>{label}</small><strong>{value}</strong></div>;
  return (
    <section className="card" aria-label="Monitoramento do atendimento">
      <header className="card-heading"><span className="step"><Activity size={18}/></span><div>
        <h3>Monitoramento do atendimento</h3><p>Acompanhe a fila, as pendências e o consumo de IA deste restaurante.</p>
      </div></header>
      <Monitor>
        <button type="button" disabled={busy} onClick={()=>void refresh()}>{busy?'Consultando...':data?'Atualizar indicadores':'Consultar indicadores'}</button>
        {error&&<p role="alert">Não foi possível carregar os indicadores. Tente novamente.</p>}
        {data&&<>
          <small>Atualizado em {new Date(data.asOf).toLocaleString('pt-BR')}</small>
          <div className="metrics">
            {metric('Conexão registrada',data.connected?'Conectado':'Desconectado')}
            {metric('Canal WhatsApp',data.channelEnabled?'Ativo':'Desativado')}
            {metric('Preferência da IA',data.aiPreferenceEnabled?'Ativada':'Desativada')}
            {metric('Piloto de atendimento',data.transportPilotEnabled?'Liberado':'Não liberado')}
            {metric('Central de conversas',data.inboxPilotEnabled?'Liberada':'Não liberada')}
          </div>
          {data.budget.inferencePaused&&<p className="warning" role="status">Novas consultas ao modelo estão pausadas por segurança. Solicite suporte para conciliação.</p>}
          <h4>Fila de mensagens</h4>
          <div className="metrics">
            {metric('Aguardando',count(data.queue.pending))}
            {metric('Em processamento',count(data.queue.processing))}
            {metric('Processadas (24h)',count(data.queue.processed24h))}
            {metric('Descartadas (24h)',count(data.queue.discarded24h))}
            {metric('Resultado incerto (24h)',count(data.queue.uncertain24h))}
            {metric('Pendentes expiradas',count(data.queue.expiredPending))}
            {metric('Processamento expirado',count(data.queue.expiredProcessing))}
          </div>
          <small>Eventos processados não equivalem a mensagens entregues ao cliente. Mensagens agrupadas contam individualmente.</small>
          <h4>Envios manuais (24h)</h4>
          <div className="metrics">
            {metric('Aceitos pelo provedor',count(data.manual24h.accepted))}
            {metric('Em processamento',count(data.manual24h.processing))}
            {metric('Resultado incerto',count(data.manual24h.uncertain))}
            {metric('Não enviados',count(data.manual24h.notSent))}
          </div>
          {(data.queue.uncertain24h>0||data.manual24h.uncertain>0||data.queue.expiredProcessing>0||data.queue.expiredPending>0)&&
            <p className="warning">Confira as operações pendentes no WhatsApp e na central de atendimento. Não repita envios incertos automaticamente.</p>}
          <h4>Consumo estimado de IA — {data.budget.period} (UTC)</h4>
          <div className="metrics">
            {metric('Limite mensal',usd(data.budget.limitMicros))}
            {metric('Comprometido',usd(data.budget.committedMicros))}
            {metric('Uso contabilizado',usd(data.budget.settledMicros))}
            {metric('Reservas em aberto',usd(data.budget.heldMicros))}
            {metric('Reservas incertas',usd(data.budget.uncertainMicros))}
            {metric('Reservas para revisão',count(data.budget.unresolvedCount))}
          </div>
          <small>Valores em dólares, estimados pelos registros de consumo do sistema; não são uma fatura do provedor. Reservas para revisão incluem períodos anteriores.</small>
          <h4>Conciliação financeira</h4>
          <div className="metrics">
            {metric('Pix em aberto',count(data.payments.pixPending))}
            {metric('Cancelamentos Pix em análise',count(data.payments.pixCancellation))}
            {metric('Estornos em processamento',count(data.payments.refundsProcessing))}
          </div>
          <small>Os cancelamentos podem também aparecer no total de Pix em aberto. Consulte os pedidos antes de qualquer nova cobrança ou devolução.</small>
        </>}
      </Monitor>
    </section>
  );
}

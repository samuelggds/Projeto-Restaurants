import type { CartCommand, CartState } from './restaurantWhatsappAiCartPolicy.js';

export function restaurantWhatsappAiFriendlyEnabled() {
  return process.env.RESTAURANT_WHATSAPP_AI_FRIENDLY_ENABLED==='true';
}

export const FRIENDLY_HELP='😊 Posso ajudar com seu pedido! Diga quais produtos deseja e a quantidade de cada um, ou envie "ver cardápio". Para revisar os itens, envie "ver carrinho". Se preferir, peça um atendente.';
export const FRIENDLY_STALE='😊 Vamos conferir seu pedido novamente? Envie "ver carrinho" para revisar a seleção atual. Não finalizei nenhum novo pedido.';
export const FRIENDLY_UNAVAILABLE='Poxa, não consegui validar todos os itens agora. 😕 Podemos revisar seu carrinho ou chamar um atendente.';
export const FRIENDLY_ADDRESS='Combinado! 🛵 Me informe seu endereço por texto: rua, número, bairro, cidade, UF, CEP e complemento (se houver). Comece com "Meu endereço é:". Usaremos o endereço no serviço de mapas configurado para calcular a entrega. Se preferir, solicite um atendente.';
export const FRIENDLY_HANDOFF='Vou precisar da ajuda de um atendente para conferir isso com você. 😊 Envie uma mensagem ao atendimento do restaurante.';
export const FRIENDLY_PAYMENT_HELP='Para finalizar com segurança, confira seu carrinho e escolha retirada ou entrega. Depois diga "quero pagar por Pix". Não envie CPF, comprovantes ou dados bancários.';

const normalize=(value:string)=>value.trim().normalize('NFD').replace(/[\u0300-\u036f]/gu,'').toLowerCase().replace(/[.!?]+$/u,'').trim();
export const friendlyMoney=(cents:number)=>(cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
export type FriendlyIntent =
  | {kind:'MENU'|'SHOW'|'ACCEPT'|'CONFIRM'|'CLEAR'|'DELIVERY'|'PICKUP'|'PIX'|'CASH'|'STATUS'|'HELP'}
  | {kind:'REMOVE';line?:number;name?:string}
  | {kind:'QUANTITY';line:number;quantity:number}
  | {kind:'OPTIONS';ref:number}
  | {kind:'ADD';ref:number;quantity:number}
  | {kind:'CUSTOM';quantity:number;suffix:string}
  | {kind:'ADDRESS';fields:string[]}
  | {kind:'FINALIZE';mode:'PICKUP'|'DELIVERY';method:'PIX'|'CASH';amountCents:number;name:string};

export function parseFriendlyIntent(value:unknown):FriendlyIntent|null {
  if(typeof value!=='string'||Buffer.byteLength(value,'utf8')>900)return null;
  const original=value.trim().normalize('NFC');
  const text=normalize(original);
  // Personal fields are handled locally, never passed to the AI. Exact grammar
  // and existing address/name validators are required before checkout.
  if(/^meu endereco(?: e)?\s*:/u.test(text)){
    const raw=original.replace(/^meu endere[cç]o(?:\s+[ée])?\s*:\s*/iu,'');
    return {kind:'ADDRESS',fields:raw.split(',').map(x=>x.trim())};
  }
  if(/^confirmo (?:o )?(?:pix|pagamento em dinheiro)/u.test(text)){
    const match=/^confirmo (?:o )?(pix|pagamento em dinheiro) de R\$\s*(\d{1,9}(?:\.\d{3})*),(\d{2}) para (retirada|entrega)[.!]?\s+meu nome [ée]\s+([\p{L}\p{M}][\p{L}\p{M} .'-]{1,59})$/iu.exec(original);
    if(!match)return {kind:'HELP'};
    const amountCents=Number(match[2].replace(/\./gu,''))*100+Number(match[3]);
    if(!Number.isSafeInteger(amountCents)||amountCents<=0)return {kind:'HELP'};
    return {kind:'FINALIZE',mode:match[4].toLowerCase()==='retirada'?'PICKUP':'DELIVERY',
      method:match[1].toLowerCase()==='pix'?'PIX':'CASH',amountCents,name:match[5].trim()};
  }
  if(/^(ver cardapio|cardapio|menu|montar pedido|montar cardapio|me manda o cardapio|manda o cardapio|me envie o cardapio|quero ver o cardapio|tem cardapio|qual o cardapio|link do cardapio|me manda o link do cardapio)$/u.test(text))return {kind:'MENU'};
  if(/^(ver carrinho|carrinho|meu carrinho|revisar pedido)$/u.test(text))return {kind:'SHOW'};
  if(/^(sim|pode adicionar|aceito os itens|pode colocar|sim, pode adicionar)$/u.test(text))return {kind:'ACCEPT'};
  if(/^(confirmo o carrinho|confirmo os itens|tudo certo com o carrinho|sim, confirmo o carrinho)$/u.test(text))return {kind:'CONFIRM'};
  if(/^(limpar carrinho|esvaziar carrinho)$/u.test(text))return {kind:'CLEAR'};
  if(/^(quero entrega|quero receber em casa|receber em casa|delivery|pra entrega|para entrega|entrega)$/u.test(text))return {kind:'DELIVERY'};
  if(/^(vou retirar|quero retirada|quero retirar|retirar no restaurante|vou buscar ai|vou buscar|retirada)$/u.test(text))return {kind:'PICKUP'};
  if(/^(quero pagar por pix|quero pagar no pix|pagar por pix|vou pagar por pix|pix|vou pagar no pix|no pix|por pix|pagar no pix)$/u.test(text))return {kind:'PIX'};
  if(/^(quero pagar em dinheiro|vou pagar em dinheiro|pagar em dinheiro|dinheiro)$/u.test(text))return {kind:'CASH'};
  if(/^(ja paguei|paguei|consultar meu pix|consultar pagamento|ver meu pix)$/u.test(text))return {kind:'STATUS'};
  let m=/^(?:retire|remova|tira|tirar|remover) (?:o )?item ([1-9]|10)(?:,? por favor)?$/u.exec(text);
  if(m)return {kind:'REMOVE',line:Number(m[1])};
  m=/^(?:retire|remova|tira|tirar|remover) (?:a |o )?(.{1,100}?)(?:,? por favor)?$/u.exec(text);
  if(m)return {kind:'REMOVE',name:m[1]};
  m=/^quantidade (?:do )?item ([1-9]|10) (?:para )?([1-9]|10)$/u.exec(text);
  if(m)return {kind:'QUANTITY',line:Number(m[1]),quantity:Number(m[2])};
  m=/^opcoes (?:do )?item ([1-9]|1[0-9]|20)$/u.exec(text);
  if(m)return {kind:'OPTIONS',ref:Number(m[1])};
  m=/^adicionar ([1-9]|10) (?:unidades? )?do item ([1-9]|1[0-9]|20)$/u.exec(text);
  if(m)return {kind:'ADD',quantity:Number(m[1]),ref:Number(m[2])};
  m=/^personalizar ([1-9]|10)(.*)$/u.exec(text);
  if(m)return {kind:'CUSTOM',quantity:Number(m[1]),suffix:m[2]};
  if(/^(meu nome|finalizar|confirmo|meu endereco|endereco|pix status|quero pagar|sim,)/u.test(text))return {kind:'HELP'};
  return null;
}
export const normalizeFriendlyLabel=normalize;

/** Revisions remain server-side. Generic affirmation can only accept a
 * proposal; it never confirms a quote or creates a charge. */
export function resolveFriendlyCartCommand(intent:FriendlyIntent,state:CartState):CartCommand|null {
  switch(intent.kind){
    case 'MENU':return {kind:'MENU'};
    case 'SHOW':return {kind:'SHOW'};
    case 'ACCEPT':return state.proposal?{kind:'ACCEPT',token:state.proposal.token}:null;
    case 'CONFIRM':return state.lines.length&&!state.proposal&&state.quote&&!state.confirmed?{kind:'CONFIRM',token:state.token}:null;
    case 'CLEAR':return state.lines.length||state.proposal||state.naturalDraft?{kind:'CLEAR',token:state.token}:null;
    case 'REMOVE':return !state.proposal&&intent.line&&intent.line<=state.lines.length?{kind:'REMOVE',token:state.token,line:intent.line}:null;
    case 'QUANTITY':return !state.proposal&&intent.line<=state.lines.length?{kind:'QUANTITY',token:state.token,line:intent.line,quantity:intent.quantity}:null;
    case 'OPTIONS':return state.menu&&intent.ref<=state.menu.entries.length?{kind:'OPTIONS',token:state.menu.token,ref:intent.ref}:null;
    case 'ADD':return state.menu&&intent.ref<=state.menu.entries.length?{kind:'ADD',token:state.menu.token,ref:intent.ref,quantity:intent.quantity}:null;
    default:return null;
  }
}

/** Accept only a canonical public tenant slug, never a URL or chat input. */
export function friendlyMenuUrl(slug:unknown):string|null {
  if(typeof slug!=='string'||slug.length>128||! /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(slug))return null;
  return 'https://www.gastronexa.com.br/'+slug;
}

export function friendlyMenuLink(slug:unknown):string {
  const url=friendlyMenuUrl(slug);
  return url?'📲 *Confira nosso cardápio:*\n'+url:'😊 Posso mostrar as opções disponíveis por aqui.';
}

export function friendlyGreeting(name:string|null,slug?:unknown){
  return ['Oii! 👋😊',name?'Que bom ter você por aqui! Bem-vindo ao *'+name+'*!':'Que bom ter você por aqui!',
    friendlyMenuLink(slug),'Já sabe o que vai pedir? Me conte por mensagem e vamos montar seu pedido! 😋'].join('\n\n');
}

export function friendlyPaymentPrompt(mode:'PICKUP'|'DELIVERY',method:'PIX'|'CASH',amountCents:number){
  const modality=mode==='DELIVERY'?'entrega':'retirada';
  const payment=method==='PIX'?'Pix':'pagamento em dinheiro';
  const amount=friendlyMoney(amountCents).replace(/\u00a0/gu,' ');
  return ['Tudo certo! 😊','💰 *Total: '+amount+'*',
    'Para registrar o pedido de '+modality+', confirme o valor e me informe seu nome por texto:',
    'Confirmo o '+payment+' de '+amount+' para '+modality+'. Meu nome é SEU NOME',
    'Ainda não criei seu pedido.'].join('\n\n');
}

/** Only style trusted service replies; never rewrite a payment payload,
 * infer a status, or echo input. Unknown replies remain unmodified. */
export function friendlyFinancialReply(body:string) {
  if(body.startsWith('Pedido registrado. Pagamento Pix pendente. Total: ')){
    const lines=body.split('\n');
    if(lines.length===5&&lines[1]==='Pix copia e cola:'&&lines[3].startsWith('Validade: ')){
      const expiry=new Date(lines[3].slice('Validade: '.length));
      const expiryText=Number.isFinite(expiry.getTime())
        ?expiry.toLocaleString('pt-BR',{timeZone:'America/Fortaleza',dateStyle:'short',timeStyle:'short'})+' (horário de Brasília)'
        :lines[3].slice('Validade: '.length);
      return ['✅ *Pedido registrado!*','💚 *Pagamento via Pix*','💰 *Total: '+lines[0].slice('Pedido registrado. Pagamento Pix pendente. Total: '.length)+'*',
        'Pix copia e cola:',lines[2],'⏳ Validade: '+expiryText,'Copie o código e pague pelo aplicativo do seu banco.',
        'Assim que o pagamento for confirmado, seu pedido poderá seguir para a cozinha! 🍽️','Para consultar, diga "já paguei".'].join('\n\n');
    }
  }
  if(body.startsWith('Pagamento confirmado pelo sistema. Total: '))
    return '🎉 *Pagamento confirmado!*\n\n💰 Total: '+body.slice('Pagamento confirmado pelo sistema. Total: '.length)+'\n\nObrigado pela preferência! 😊';
  if(body.startsWith('Pedido de retirada registrado.')||body.startsWith('Pedido de delivery registrado.'))
    return '✅ *Pedido registrado!*\n\n'+body+'\n\nObrigado pela preferência! 😊';
  return body;
}

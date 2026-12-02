import { createHash } from 'node:crypto';
import { restaurantWhatsappAiTransportEnabled } from './restaurantWhatsappAiTransportPolicy.js';

export function whatsappInboxEnabled(restaurantId:number){
  return process.env.RESTAURANT_WHATSAPP_AI_INBOX_ENABLED==='true'&&restaurantWhatsappAiTransportEnabled(restaurantId);
}
export function inboxBindingKey(instance:string,secretHash:string){
  if(!/^gastronexa-(?:(?:dev|test|stage|prod)-[1-9][0-9]*-[a-f0-9]{16}|[1-9][0-9]*)$/u.test(instance)||
     !/^[a-f0-9]{64}$/u.test(secretHash))return null;
  return createHash('sha256').update(JSON.stringify(['inbox-binding-v1',instance,secretHash])).digest('hex');
}
export function inboxMessageKey(direction:'CUSTOMER'|'AI'|'MANUAL',binding:string,id:string){
  return createHash('sha256').update(JSON.stringify(['inbox-message-v1',direction,binding,id])).digest('hex');
}
export const HIDDEN_INBOX_MESSAGE='[Mensagem com dados sensíveis ou conteúdo extenso ocultada]';
export function inboxPreview(text:unknown,kind:'TEXT'|'AUDIO'='TEXT'){
  if(kind==='AUDIO')return '[Mensagem de áudio — consulte o WhatsApp conectado]';
  if(typeof text!=='string'||!text.trim()||Buffer.byteLength(text,'utf8')>2000)return HIDDEN_INBOX_MESSAGE;
  const normalized=text.normalize('NFD').replace(/[\u0300-\u036f]/gu,'').toLowerCase();
  if(/\b(?:pix|cpf|cnpj|senha|token|cartao|boleto|chave|endereco|cep|codigo|confirmo|autorizo|email|e-mail|documento)\b/u.test(normalized)||
    /(?:\d[ .-]*){8,}|\b[0-9a-f]{12,}\b|https?:\/\/|www\.|@|sk-|APP_USR-|gh[pousr]_|enc:v1:/iu.test(text))return HIDDEN_INBOX_MESSAGE;
  return text.trim();
}
export function validateInboxManualText(value:unknown){
  return typeof value==='string'&&value.trim().length>0&&Buffer.byteLength(value.trim(),'utf8')<=2000&&
    !Array.from(value).some(character=>{
      const code=character.charCodeAt(0);
      return (code<32&&code!==9&&code!==10&&code!==13)||code===127;
    })?value.trim():null;
}

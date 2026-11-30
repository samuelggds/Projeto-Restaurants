import { parsePickupCheckoutCommand, restaurantWhatsappAiCheckoutEnabled } from './restaurantWhatsappAiCheckoutPolicy.js';
import { parseDeliveryFinalizeCommand } from './restaurantWhatsappAiDeliveryPolicy.js';

export const WHATSAPP_PIX_HELP = 'Para pagar por Pix, confirme a cotação e envie finalizar CÓDIGO pix SEU NOME. Para entrega, use finalizar entrega CÓDIGO-CARRINHO CÓDIGO-FRETE pix SEU NOME. Para consultar a cobrança original, envie pix status CÓDIGO-CARRINHO. Nunca envie comprovante, CPF ou dados de cartão.';
export const WHATSAPP_PIX_UNAVAILABLE = 'Não foi possível iniciar ou consultar este Pix com segurança. Não repita o pedido nem faça outro pagamento. Se necessário, solicite um atendente.';
export const WHATSAPP_PIX_PENDING_REVIEW = 'O pedido possui uma tentativa Pix que precisa ser conferida. Nenhuma nova cobrança será criada automaticamente. Consulte o Pix original ou solicite um atendente.';
export const WHATSAPP_PIX_DISABLED = 'O pagamento Pix automático ainda não está disponível neste restaurante.';
export const WHATSAPP_PIX_RESERVED = 'whatsapp_pix_reserved';
export const WHATSAPP_PIX_DISPATCHED = 'whatsapp_pix_dispatched';
export const WHATSAPP_PIX_LINKED = 'whatsapp_pix_linked';
export const WHATSAPP_PIX_CANCEL_REQUESTED = 'whatsapp_pix_cancel_requested';
export const WHATSAPP_PIX_CANCEL_PENDING = 'Solicitação de cancelamento em conferência. Não pague o Pix original nem faça outro pedido até confirmarmos o resultado. 😊';
export function restaurantWhatsappAiPixCancellationEnabled() {
  return restaurantWhatsappAiPixEnabled() &&
    process.env.RESTAURANT_WHATSAPP_AI_ORDER_CHANGES_ENABLED==='true' &&
    process.env.RESTAURANT_WHATSAPP_AI_PIX_CANCELLATION_ENABLED==='true';
}
export const WHATSAPP_PIX_MARKERS = [WHATSAPP_PIX_RESERVED, WHATSAPP_PIX_DISPATCHED, WHATSAPP_PIX_LINKED];

export function restaurantWhatsappAiPixEnabled() {
  return restaurantWhatsappAiCheckoutEnabled() && process.env.RESTAURANT_WHATSAPP_AI_PIX_ENABLED === 'true';
}
export function isWhatsappPixAttempt(value:unknown) {
  return typeof value==='string' && /^\s*(?:pix(?:\s|$)|finalizar(?:\s+entrega)?\s+c[a-f0-9]{12}(?:\s+d[a-f0-9]{12})?\s+pix(?:\s|$))/iu.test(value);
}
export type WhatsappPixCommand =
  | {kind:'STATUS';token:string}
  | {kind:'PICKUP';token:string;name:string}
  | {kind:'DELIVERY';token:string;code:string;name:string};

export function parseWhatsappPixCommand(value:unknown):WhatsappPixCommand|null {
  if(typeof value!=='string'||Buffer.byteLength(value,'utf8')>300)return null;
  const text=value.trim().normalize('NFC');
  const status=/^pix status (c[a-f0-9]{12})$/iu.exec(text);
  if(status)return {kind:'STATUS',token:status[1].toLowerCase()};
  // Reuse the exact existing customer-name and revision validators, not a
  // permissive parser or AI output. Only the explicit payment word changes.
  const pickup=/^(finalizar c[a-f0-9]{12}) pix (.+)$/iu.exec(text);
  if(pickup){
    const parsed=parsePickupCheckoutCommand(pickup[1]+' dinheiro '+pickup[2]);
    return parsed?{kind:'PICKUP',...parsed}:null;
  }
  const delivery=/^(finalizar entrega c[a-f0-9]{12} d[a-f0-9]{12}) pix (.+)$/iu.exec(text);
  if(delivery){
    const parsed=parseDeliveryFinalizeCommand(delivery[1]+' dinheiro '+delivery[2]);
    return parsed?{kind:'DELIVERY',...parsed}:null;
  }
  return null;
}

export function isMercadoPagoPixId(value:unknown):value is string {
  return typeof value==='string' && /^[1-9]\d{0,31}$/u.test(value);
}

// The CRC is an integrity check, not proof of payment or recipient ownership.
// The gateway response must also match persisted order, currency and amount.
export function pixCrc16(value:string) {
  let crc=0xffff;
  for(const byte of Buffer.from(value,'utf8')){
    crc^=byte<<8;
    for(let bit=0;bit<8;bit++)crc=((crc<<1)^((crc&0x8000)?0x1021:0))&0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4,'0');
}
export function safeWhatsappPixPayload(value:unknown):string|null {
  if(typeof value!=='string'||value.length<30||value.length>1024||
      !/^000201[\x20-\x7e]+6304[0-9a-fA-F]{4}$/u.test(value))return null;
  return pixCrc16(value.slice(0,-4))===value.slice(-4).toUpperCase()?value:null;
}

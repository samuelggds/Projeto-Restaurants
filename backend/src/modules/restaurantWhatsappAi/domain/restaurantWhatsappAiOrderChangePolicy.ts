import { createHmac, timingSafeEqual } from 'node:crypto';
import { restaurantWhatsappAiCheckoutEnabled } from './restaurantWhatsappAiCheckoutPolicy.js';

export type WhatsappOrderChange = { kind:'CANCEL'|'CHANGE' } | { kind:'CONFIRM_CANCEL'; code:string };
export function restaurantWhatsappAiOrderChangesEnabled() {
  return process.env.RESTAURANT_WHATSAPP_AI_ORDER_CHANGES_ENABLED==='true' && restaurantWhatsappAiCheckoutEnabled();
}

export function parseWhatsappOrderChange(value: unknown): WhatsappOrderChange | null {
  if (typeof value!=='string'||Buffer.byteLength(value,'utf8')>300) return null;
  const text=value.trim().normalize('NFD').replace(/[\u0300-\u036f]/gu,'').toLowerCase().replace(/[.!?]+$/u,'').trim();
  if (/^(?:(?:quero|gostaria de|preciso) )?cancelar (?:o |meu )?pedido$/u.test(text)) return {kind:'CANCEL'};
  if (/^(?:(?:quero|gostaria de|preciso) )?(?:alterar|mudar|modificar) (?:o |meu )?pedido$/u.test(text)) return {kind:'CHANGE'};
  const match=/^confirmo o cancelamento ([a-f0-9]{16})$/u.exec(text);
  return match?{kind:'CONFIRM_CANCEL',code:match[1]}:null;
}

type Scope={restaurantId:number;conversationKey:string;orderId:number;updatedAt:Date;totalCents:number};
const bucketMs=5*60_000;
function codeFor(scope:Scope,bucket:number){
  return createHmac('sha256',Buffer.from(scope.conversationKey,'hex'))
    .update(JSON.stringify(['whatsapp-order-cancel-v1',scope.restaurantId,scope.orderId,scope.updatedAt.toISOString(),scope.totalCents,bucket]))
    .digest('hex').slice(0,16);
}
export function orderCancellationCode(scope:Scope,now=Date.now()) {
  return codeFor(scope,Math.floor(now/bucketMs));
}
export function matchesOrderCancellationCode(scope:Scope,code:string,now=Date.now()){
  if(!/^[a-f0-9]{16}$/u.test(code))return false;
  const bucket=Math.floor(now/bucketMs);
  return [bucket,bucket-1].some(b=>timingSafeEqual(Buffer.from(code,'hex'),Buffer.from(codeFor(scope,b),'hex')));
}

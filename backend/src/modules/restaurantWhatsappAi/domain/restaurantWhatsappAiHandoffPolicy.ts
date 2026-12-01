import { createHmac } from 'node:crypto';

export type ConversationMode='AI'|'MANUAL';

export function normalizeHandoffPhone(value:unknown):string|null{
  if(typeof value!=='string'||value.length>30||!/^\+?[0-9 ()-]+$/u.test(value))return null;
  let digits=value.replace(/\D/gu,'');
  if(value.startsWith('+')&&!/^55[1-9]\d{9,10}$/u.test(digits))return null;
  if(/^[1-9]\d{9,10}$/u.test(digits))digits='55'+digits;
  return /^55[1-9]\d{9,10}$/u.test(digits)?digits:null;
}

export function whatsappContactKey(restaurantId:number,jid:string,secret=process.env.RESTAURANT_WHATSAPP_AI_IDENTITY_KEY){
  if(!Number.isSafeInteger(restaurantId)||restaurantId<=0||!/^55[1-9]\d{9,10}@s\.whatsapp\.net$/u.test(jid)||
     typeof secret!=='string'||! /^[a-f0-9]{64}$/iu.test(secret))return null;
  return createHmac('sha256',Buffer.from(secret,'hex')).update(JSON.stringify(['contact-control-v1',restaurantId,jid])).digest('hex');
}

export function allowsContactInbound(control:{mode:ConversationMode;changedAt:Date}|undefined,timestamp:number){
  if(!Number.isSafeInteger(timestamp)||timestamp<=0)return false;
  if(!control)return true;
  return control.mode==='AI'&&timestamp>Math.floor(control.changedAt.getTime()/1000);
}

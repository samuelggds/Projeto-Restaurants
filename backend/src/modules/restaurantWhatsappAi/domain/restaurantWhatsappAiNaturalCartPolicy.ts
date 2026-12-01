import { classifyRestaurantWhatsappText, MAX_CUSTOMER_TEXT_BYTES, safeRestaurantWhatsappMenuName } from './restaurantWhatsappAiPolicy.js';
import { parseFriendlyIntent } from './restaurantWhatsappAiFriendlyPolicy.js';
import { parseCartCommand } from './restaurantWhatsappAiCartPolicy.js';
import { audioConsentCommand } from './restaurantWhatsappAiAudioPolicy.js';
import { parseWhatsappOrderChange } from './restaurantWhatsappAiOrderChangePolicy.js';
import { isWhatsappPixAttempt } from './restaurantWhatsappAiPixPolicy.js';
import { isPickupCheckoutAttempt } from './restaurantWhatsappAiCheckoutPolicy.js';
import { isDeliveryQuoteAttempt, isDeliveryFinalizeAttempt } from './restaurantWhatsappAiDeliveryPolicy.js';
import type { PublicMenuEntry } from './restaurantWhatsappAiTextPolicy.js';

export function naturalCartEnabled() {
  return process.env.RESTAURANT_WHATSAPP_AI_NATURAL_CART_ENABLED === 'true';
}

export type NaturalCartBatch = { text:string; lastText:string; snapshot:string };
type Selection = { items:Array<{ref:number;quantity:number}>; continuation:boolean };
type Fragment = { kind:'TEXT'|'AUDIO'; text:string|null; timestamp:number; receivedAtMs:number };

const normalize=(text:string)=>text.trim().normalize('NFD').replace(/[\u0300-\u036f]/gu,'')
  .toLowerCase().replace(/\s+/gu,' ').replace(/[.!?]+$/u,'').trim();
const quantityWords:Record<string,number>={um:1,uma:1,dois:2,duas:2,tres:3,quatro:4,cinco:5,seis:6,sete:7,oito:8,nove:9,dez:10};
const forbidden=/\b(?:pix|pagamento|pagar|paguei|pago|cartao|dinheiro|troco|confirmo|confirmar|finalizar|cancelar|cancelamento|estorno|devolucao|endereco|cpf|cep|senha|token|atendente|humano|sem|menos|retirar|remover|trocar|metade|meia|nao|entrega|delivery)\b/u;

function safeFragment(text:string) {
  if(Buffer.byteLength(text,'utf8')>MAX_CUSTOMER_TEXT_BYTES||classifyRestaurantWhatsappText(text)!=='INTERPRET')return false;
  const clean=normalize(text);
  return /^[a-z0-9 ,]+$/u.test(clean)&&!forbidden.test(clean)&&!parseFriendlyIntent(text)&&
    !parseCartCommand(text)&&!audioConsentCommand(text)&&!parseWhatsappOrderChange(text)&&
    !isWhatsappPixAttempt(text)&&!isPickupCheckoutAttempt(text)&&!isDeliveryQuoteAttempt(text)&&!isDeliveryFinalizeAttempt(text);
}

function prelude(text:string) {
  return classifyRestaurantWhatsappText(text)==='GREETING'||
    /^(quero fazer um pedido|gostaria de fazer um pedido|quero pedir)$/u.test(normalize(text));
}

function aliases(name:string) {
  const label=normalize(name);
  if(!/^[a-z0-9 ]{1,100}$/u.test(label)||forbidden.test(label))return [];
  // Only a conservative plural of the first word; ambiguity across menu entries
  // is rejected below. Do not use fuzzy distance or invent a synonym.
  const [first,...rest]=label.split(' ');
  const plural=/^[a-z]{3,}[aeo]$/u.test(first)?[first+'s',...rest].join(' '):null;
  return plural?[label,plural]:[label];
}

/** All words must be consumed by explicit quantities and exact unique menu
 * labels. Multiple possible interpretations or repeated ambiguous labels fail. */
export function parseNaturalCartSelection(value:unknown,menu:readonly PublicMenuEntry[]):Selection|null {
  if(typeof value!=='string'||!safeFragment(value))return null;
  let text=normalize(value).replace(/,? por favor$/u,'').trim();
  const continuation=/^(?:e\s+|tambem\s+|mais\s+)/u.test(text);
  text=text.replace(/^(?:(?:e|tambem|mais)\s+){1,2}/u,'')
    .replace(/^(?:quero|queria|gostaria de|me ve|me manda|pode colocar|coloca|adicione|adicionar)\s+/u,'');
  const labels=new Map<string,Set<number>>();
  for(const item of menu){
    if(!Number.isSafeInteger(item.ref)||item.ref<1||item.ref>30||
      safeRestaurantWhatsappMenuName(item.name)!==item.name)continue;
    for(const label of aliases(item.name)){
      const refs=labels.get(label)||new Set<number>();
      refs.add(item.ref);labels.set(label,refs);
    }
  }
  const results=new Map<string,Selection['items']>();
  let steps=0;
  function walk(rest:string,items:Selection['items']){
    if(++steps>400||results.size>1)return;
    if(!rest){
      if(items.length)results.set(JSON.stringify(items),items);
      return;
    }
    if(items.length>=10)return;
    const m=/^([1-9]|10|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)\s+(?:unidades? de\s+)?(.+)$/u.exec(rest);
    if(!m)return;
    const qty=quantityWords[m[1]]??Number(m[1]);
    for(const [label,refs] of labels){
      if(m[2]!==label&&!m[2].startsWith(label+' ')&&!m[2].startsWith(label+','))continue;
      const tail=m[2].slice(label.length);
      // A comma/conjunction or an explicit following quantity is required;
      // a product name that includes these words remains a candidate.
      const next=tail.trim().replace(/^(?:,\s*(?:e\s+)?|e\s+)/u,'').replace(/^(?:mais|tambem)\s+/u,'').trim();
      if(tail&&!next)continue;
      for(const ref of refs){
        const copy=items.map(item=>({...item}));
        const existing=copy.find(item=>item.ref===ref);
        if(existing)existing.quantity+=qty;else copy.push({ref,quantity:qty});
        if(copy.some(item=>item.quantity>10)||copy.reduce((n,item)=>n+item.quantity,0)>20)continue;
        walk(next,copy);
      }
    }
  }
  walk(text,[]);
  if(steps>400||results.size!==1)return null;
  return {items:[...results.values()][0],continuation};
}

/** Only a complete, short group that resolves without guessing is consumed.
 * The original last event is still the authenticated interpreter envelope. */
export function planNaturalCartBatch(fragments:readonly Fragment[],menu:readonly PublicMenuEntry[]):Omit<NaturalCartBatch,'snapshot'>|null {
  if(fragments.length<2||fragments.length>5||fragments.some(f=>f.kind!=='TEXT'||typeof f.text!=='string'||
      !Number.isSafeInteger(f.timestamp)||!Number.isFinite(f.receivedAtMs)))return null;
  const times=fragments.map(f=>f.timestamp),arrivals=fragments.map(f=>f.receivedAtMs);
  if(Math.max(...times)-Math.min(...times)>15||Math.max(...arrivals)-Math.min(...arrivals)>20_000)return null;
  const texts=fragments.map(f=>f.text!);
  let start=0;
  while(start<texts.length&&prelude(texts[start]))start++;
  const substantive=texts.slice(start);
  if(!substantive.length||substantive.some(t=>!safeFragment(t)))return null;
  const text=substantive.map(normalize).join(' ');
  if(!parseNaturalCartSelection(text,menu))return null;
  return {text,lastText:texts[texts.length-1]};
}

import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { deliveryDraftSchema, MAX_DELIVERY_QUOTE_ATTEMPTS } from './restaurantWhatsappAiDeliveryPolicy.js';

export const MAX_CART_LINES = 10;
export const MAX_CART_QUANTITY = 20;
export const MAX_MENU_PRODUCTS = 20;
export const MAX_CONFIGURATION_CHOICES = 20;
export const CART_TTL_MINUTES = 30;

const id = z.number().int().positive().max(2147483647);
const hash = z.string().regex(/^[a-f0-9]{64}$/u);
const token = (prefix: string) => z.string().regex(new RegExp('^' + prefix + '[a-f0-9]{12}$','u'));
const qty = z.number().int().min(1).max(10);
const ids = z.array(id).max(20).refine(list => new Set(list).size === list.length);
const quantities = z.array(z.object({optionId:id,quantity:qty}).strict()).max(20)
  .refine(list=>new Set(list.map(x=>x.optionId)).size===list.length);
const lineSchema = z.object({
  productId:id, configurationVersion:id, fingerprint:hash, quantity:qty,
  ingredientIds:ids, optionIds:ids, optionQuantities:quantities, removedCompositionItemIds:ids,
  portions:z.array(z.object({optionId:id}).strict()).max(10),
  comboSelections:z.array(z.object({groupId:id,items:quantities}).strict()).max(20)
    .refine(list=>new Set(list.map(x=>x.groupId)).size===list.length),
}).strict();
const linesSchema = z.array(lineSchema).max(MAX_CART_LINES)
  .refine(lines=>lines.reduce((n,line)=>n+line.quantity,0)<=MAX_CART_QUANTITY);
const quoteSchema = z.object({totalCents:z.number().int().nonnegative().max(200000000000),fingerprint:hash}).strict();
const entry = z.object({productId:id,fingerprint:hash}).strict();
const stateSchema = z.object({
  menu:z.object({token:token('m'),entries:z.array(entry).max(MAX_MENU_PRODUCTS)}).strict().nullable(),
  configuration:z.object({token:token('o'),entry}).strict().nullable(),
  token:token('c'), lines:linesSchema, quote:quoteSchema.nullable(), confirmed:z.boolean(),
  proposal:z.object({token:token('p'),lines:linesSchema,quote:quoteSchema}).strict().nullable(),
  naturalDraft:z.object({entry,quantity:qty.nullable(),choices:z.object({
    options:z.array(z.number().int().min(1).max(MAX_CONFIGURATION_CHOICES)).max(MAX_CONFIGURATION_CHOICES),
    remove:z.array(z.number().int().min(1).max(MAX_CONFIGURATION_CHOICES)).max(MAX_CONFIGURATION_CHOICES),
    portions:z.array(z.number().int().min(1).max(MAX_CONFIGURATION_CHOICES)).max(10),
  }).strict(),expiresAtMs:z.number().int().positive()}).strict().nullable().optional(),
  delivery:deliveryDraftSchema.nullable().optional(),
  deliveryAttempts:z.number().int().min(0).max(MAX_DELIVERY_QUOTE_ATTEMPTS).optional(),
  friendlyMode:z.enum(['PICKUP','DELIVERY']).nullable().optional(),
  friendlyPayment:z.object({mode:z.enum(['PICKUP','DELIVERY']),method:z.enum(['PIX','CASH']),cartToken:token('c'),
    deliveryCode:token('d').nullable(),amountCents:z.number().int().positive().max(200000000000),
    expiresAtMs:z.number().int().positive()}).strict().nullable().optional(),
}).strict().refine(state=>(!state.confirmed || (state.lines.length>0 && state.quote!==null))&&
  (!state.naturalDraft||(!state.confirmed&&!state.proposal&&!state.friendlyPayment&&!state.delivery)));
export type CartLine = z.infer<typeof lineSchema>;
export type CartQuote = z.infer<typeof quoteSchema>;
export type CartState = z.infer<typeof stateSchema>;

export function cartFingerprint(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
export function newCartToken(prefix:'m'|'o'|'c'|'p') {
  return prefix+randomBytes(6).toString('hex');
}
export function emptyCartState(): CartState {
  return {menu:null,configuration:null,token:newCartToken('c'),lines:[],quote:null,confirmed:false,proposal:null};
}
export function parseCartState(value: unknown) {
  const parsed=stateSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
export function validateCartLines(value: unknown) {
  const parsed=linesSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
export function plainCartLine(productId:number,configurationVersion:number,fingerprint:string,quantity:number):CartLine {
  return {productId,configurationVersion,fingerprint,quantity,ingredientIds:[],optionIds:[],
    optionQuantities:[],removedCompositionItemIds:[],portions:[],comboSelections:[]};
}
export function appendCartLines(existing: CartLine[], additional: CartLine[]) {
  const next=existing.map(line=>({...line}));
  for (const item of additional) {
    const signature=cartFingerprint({...item,quantity:0});
    const same=next.find(line=>cartFingerprint({...line,quantity:0})===signature);
    if(same) same.quantity+=item.quantity;
    else next.push({...item});
  }
  return validateCartLines(next);
}

export type ChoiceQuantity = {ref:number;quantity:number};
export type CartChoices = {options:number[];remove:number[];portions:number[];quantities:ChoiceQuantity[];combos:ChoiceQuantity[]};
export type CartCommand =
  | {kind:'MENU'} | {kind:'SHOW'} | {kind:'HELP'}
  | {kind:'OPTIONS';token:string;ref:number}
  | {kind:'ADD';token:string;ref:number;quantity:number}
  | ({kind:'CUSTOM';token:string;quantity:number}&CartChoices)
  | {kind:'REMOVE';token:string;line:number}
  | {kind:'QUANTITY';token:string;line:number;quantity:number}
  | {kind:'CLEAR';token:string} | {kind:'CONFIRM';token:string} | {kind:'ACCEPT';token:string};

function refNumber(value:string|undefined,max=20):number|null {
  if(!value||! /^(?:[1-9]|1[0-9]|20)$/u.test(value)) return null;
  const n=Number(value);
  return n<=max?n:null;
}
function parseRefs(value:string|undefined,repeat=false):number[]|null {
  if(!value) return null;
  const parts=value.split(',');
  if(parts.length>(repeat?10:20)) return null;
  const refs=parts.map(part=>refNumber(part));
  if(refs.some(ref=>ref===null)) return null;
  const numbers=refs as number[];
  return repeat||new Set(numbers).size===numbers.length?numbers:null;
}
function parseQuantities(value:string|undefined):ChoiceQuantity[]|null {
  if(!value) return null;
  const parts=value.split(',');
  if(parts.length>20) return null;
  const entries:ChoiceQuantity[]=[];
  for(const part of parts) {
    const fields=part.split(':');
    const ref=refNumber(fields[0]),quantity=refNumber(fields[1],10);
    if(fields.length!==2||ref===null||quantity===null||entries.some(x=>x.ref===ref))return null;
    entries.push({ref,quantity});
  }
  return entries;
}

/** Strict local-reference grammar. No free-form observations, IDs, prices or
 * payment/order state. Explicit modifications never require an AI call.
 */
export function parseCartCommand(value: unknown): CartCommand | null {
  if(typeof value!=='string'||Buffer.byteLength(value,'utf8')>500) return null;
  const text=value.trim().normalize('NFD').replace(/[\u0300-\u036f]/gu,'').toLowerCase();
  if(text==='montar pedido'||text==='montar cardapio') return {kind:'MENU'};
  if(text==='ver carrinho'||text==='carrinho') return {kind:'SHOW'};
  if(text==='ajuda carrinho') return {kind:'HELP'};
  let match=/^opcoes (m[a-f0-9]{12}) ([1-9]|1[0-9]|20)$/u.exec(text);
  if(match) return {kind:'OPTIONS',token:match[1],ref:Number(match[2])};
  match=/^adicionar (m[a-f0-9]{12}) ([1-9]|1[0-9]|20) ([1-9]|10)$/u.exec(text);
  if(match) return {kind:'ADD',token:match[1],ref:Number(match[2]),quantity:Number(match[3])};
  const parts=text.split(/ +/u);
  if(parts[0]==='personalizar'&&/^o[a-f0-9]{12}$/u.test(parts[1]||'')) {
    const quantity=refNumber(parts[2],10);
    if(quantity===null)return {kind:'HELP'};
    const choices:CartChoices={options:[],remove:[],portions:[],quantities:[],combos:[]};
    const seen=new Set<string>();
    for(let i=3;i<parts.length;i+=2) {
      const key=parts[i];
      if(seen.has(key))return {kind:'HELP'};
      seen.add(key);
      if(key==='opcoes'||key==='sem'||key==='porcoes') {
        const refs=parseRefs(parts[i+1],key==='porcoes');
        if(!refs)return {kind:'HELP'};
        if(key==='opcoes')choices.options=refs;
        else if(key==='sem')choices.remove=refs;
        else choices.portions=refs;
      }else if(key==='extras'||key==='combo') {
        const quantities=parseQuantities(parts[i+1]);
        if(!quantities)return {kind:'HELP'};
        if(key==='extras')choices.quantities=quantities;
        else choices.combos=quantities;
      }else return {kind:'HELP'};
    }
    return {kind:'CUSTOM',token:parts[1],quantity,...choices};
  }
  match=/^remover (c[a-f0-9]{12}) ([1-9]|10)$/u.exec(text);
  if(match) return {kind:'REMOVE',token:match[1],line:Number(match[2])};
  match=/^quantidade (c[a-f0-9]{12}) ([1-9]|10) ([1-9]|10)$/u.exec(text);
  if(match) return {kind:'QUANTITY',token:match[1],line:Number(match[2]),quantity:Number(match[3])};
  match=/^(limpar|confirmar) (c[a-f0-9]{12})$/u.exec(text);
  if(match) return match[1]==='limpar'?{kind:'CLEAR',token:match[2]}:{kind:'CONFIRM',token:match[2]};
  match=/^aceitar (p[a-f0-9]{12})$/u.exec(text);
  if(match) return {kind:'ACCEPT',token:match[1]};
  if(/^(?:opcoes|remover|quantidade|limpar|confirmar|aceitar|personalizar)(?: |$)/u.test(text)) return {kind:'HELP'};
  return null;
}

export const CART_HELP = 'Envie "montar pedido" para escolher produtos e opções, ou "ver carrinho" para revisar. Use os códigos e números exibidos. A confirmação apenas guarda a cotação, não cria pedido.';
export const CART_STALE = 'O código ou o cardápio mudou. Envie "ver carrinho" ou "montar pedido" para revisar. Nenhum pedido foi criado.';
export const CART_UNAVAILABLE = 'Não foi possível validar todos os itens, opções, preço ou disponibilidade. Revise as escolhas ou solicite um atendente. Nenhum pedido foi criado.';

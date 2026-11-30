import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { decryptCredential, encryptCredential, isEncryptedCredential } from '../../restaurantSettings/security/credentialEncryption.js';

export const DELIVERY_QUOTE_TTL_MS = 5 * 60 * 1000;
export const MAX_DELIVERY_QUOTE_ATTEMPTS = 3;
export const DELIVERY_HELP = 'Confirme o carrinho. Para cotar entrega, envie: entrega CÓDIGO | rua | número | bairro | cidade | UF | CEP | complemento (opcional). O endereço será usado para calcular a rota pelo serviço de mapas configurado e para a entrega. Se preferir, solicite um atendente.';
export const DELIVERY_UNAVAILABLE = 'Não foi possível calcular ou confirmar a entrega com segurança. Revise o carrinho e o endereço ou solicite um atendente. Nenhum pedido foi criado.';
export const DELIVERY_DISABLED = 'O atendimento automático de delivery ainda não está disponível neste restaurante. Solicite um atendente.';
export const DELIVERY_FINALIZE_HELP = 'Para concluir, use os dois códigos exibidos na cotação: finalizar entrega CÓDIGO-CARRINHO CÓDIGO-FRETE dinheiro SEU NOME. Não envie CPF ou dados bancários.';

export function restaurantWhatsappAiDeliveryEnabled() {
  return process.env.RESTAURANT_WHATSAPP_AI_DELIVERY_ENABLED === 'true' &&
    process.env.RESTAURANT_WHATSAPP_AI_CHECKOUT_ENABLED === 'true';
}
export function isDeliveryQuoteAttempt(value: unknown) {
  return typeof value === 'string' && /^\s*entrega(?:\s|$)/iu.test(value);
}
export function isDeliveryFinalizeAttempt(value: unknown) {
  return typeof value === 'string' && /^\s*finalizar\s+entrega(?:\s|$)/iu.test(value);
}

const addressField = (max:number) => z.string().min(2).max(max)
  .regex(/^[\p{L}\p{M}\d][\p{L}\p{M}\d ,.'ºª()/\-]*$/u);
const addressSchema = z.object({
  address:addressField(100), number:z.string().min(1).max(12).regex(/^(?:\d{1,8}[a-zA-Z]?|s\/n)$/iu),
  district:addressField(70), city:addressField(70),
  state:z.enum(['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO']),
  zipCode:z.string().regex(/^\d{8}$/u),
  complement:z.union([z.literal(''),addressField(80)]),
}).strict();
export type DeliveryAddress = z.infer<typeof addressSchema>;
const nameSchema=z.string().min(2).max(60).regex(/^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u).refine(v=>/\p{L}{2}/u.test(v));
const cartCode=z.string().regex(/^c[a-f0-9]{12}$/u);
const deliveryCode=z.string().regex(/^d[a-f0-9]{12}$/u);
const hash=z.string().regex(/^[a-f0-9]{64}$/u);
export const deliveryDraftSchema=z.object({
  code:deliveryCode,cartToken:cartCode,cartFingerprint:hash,scopeFingerprint:hash,
  ciphertext:z.string().min(20).max(4096).startsWith('enc:v1:'),
  distanceMeters:z.number().int().positive().max(9999990),
  feeCents:z.number().int().nonnegative().max(200000000000),
  totalCents:z.number().int().positive().max(200000000000),
  fingerprint:hash,expiresAtMs:z.number().int().positive().safe(),
}).strict();
export type DeliveryDraft=z.infer<typeof deliveryDraftSchema>;

function normalized(value:string){return value.trim().normalize('NFC').replace(/ +/gu,' ');}

export function parseDeliveryQuoteCommand(value: unknown) {
  if(typeof value!=='string'||Buffer.byteLength(value,'utf8')>1200)return null;
  const fields=value.split('|').map(normalized);
  if(fields.length!==7&&fields.length!==8)return null;
  const match=/^entrega (c[a-f0-9]{12})$/iu.exec(fields[0]);
  if(!match)return null;
  const zipCode=fields[6].replace(/^(\d{5})-(\d{3})$/u,'$1$2');
  const result=addressSchema.safeParse({address:fields[1],number:fields[2],district:fields[3],city:fields[4],
    state:fields[5].toUpperCase(),zipCode,complement:fields[7]||''});
  return result.success?{token:match[1].toLowerCase(),address:result.data}:null;
}
export function parseDeliveryFinalizeCommand(value: unknown) {
  if(typeof value!=='string'||Buffer.byteLength(value,'utf8')>300)return null;
  const match=/^finalizar entrega (c[a-f0-9]{12}) (d[a-f0-9]{12}) dinheiro (.+)$/iu.exec(value.trim().normalize('NFC'));
  if(!match)return null;
  const name=nameSchema.safeParse(normalized(match[3]));
  return name.success?{token:match[1].toLowerCase(),code:match[2].toLowerCase(),name:name.data}:null;
}
export function newDeliveryCode(){return 'd'+randomBytes(6).toString('hex');}
function encryptionContext(restaurantId:number,conversationKey:string,token:string,code:string){
  return ['restaurant-whatsapp-delivery-v1',restaurantId,conversationKey,token,code].join(':');
}
export function sealDeliveryAddress(address:DeliveryAddress,restaurantId:number,conversationKey:string,token:string,code:string){
  const value=addressSchema.safeParse(address);
  if(!value.success)return null;
  const encrypted=encryptCredential(JSON.stringify(value.data),encryptionContext(restaurantId,conversationKey,token,code));
  return encrypted&&isEncryptedCredential(encrypted)?encrypted:null;
}
export function openDeliveryAddress(draft:DeliveryDraft,restaurantId:number,conversationKey:string){
  if(!isEncryptedCredential(draft.ciphertext))return null;
  try {
    const plaintext=decryptCredential(draft.ciphertext,encryptionContext(restaurantId,conversationKey,draft.cartToken,draft.code));
    if(!plaintext)return null;
    const parsed=addressSchema.safeParse(JSON.parse(plaintext));
    return parsed.success?parsed.data:null;
  }catch{return null;}
}

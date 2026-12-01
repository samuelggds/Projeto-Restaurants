import { classifyRestaurantWhatsappText } from './restaurantWhatsappAiPolicy.js';
import { audioConsentCommand } from './restaurantWhatsappAiAudioPolicy.js';
import { parseFriendlyIntent } from './restaurantWhatsappAiFriendlyPolicy.js';
import { parseWhatsappOrderChange } from './restaurantWhatsappAiOrderChangePolicy.js';
import { isWhatsappPixAttempt } from './restaurantWhatsappAiPixPolicy.js';
import { isPickupCheckoutAttempt } from './restaurantWhatsappAiCheckoutPolicy.js';
import { isDeliveryQuoteAttempt,isDeliveryFinalizeAttempt } from './restaurantWhatsappAiDeliveryPolicy.js';

export function advancedAudioEnabled(){
  return process.env.RESTAURANT_WHATSAPP_AI_ADVANCED_AUDIO_ENABLED==='true';
}

export const AUDIO_TEXT_CONFIRM='😊 Entendi! Para sua segurança, confirme o carrinho, a modalidade, o endereço, o pagamento ou o cancelamento por mensagem de texto. Nenhum novo pedido ou pagamento foi registrado por este áudio.';
export const AUDIO_CART_CLARIFY='Não consegui identificar todos os itens ou opções nesse áudio. 😊 Envie o nome do produto e a quantidade, ou continue por texto. Nenhum novo pedido foi registrado.';
export type AdvancedAudioIntent =
  | {kind:'HANDOFF'|'GREETING'|'MENU'|'SHOW'|'TEXT_REQUIRED'|'CLARIFY'}
  | {kind:'CART';text:string};

const normalized=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/gu,'').toLowerCase();
const financial=/\b(?:pix|pagar|paguei|pagamento|pago|pagou|dinheiro|cartao|troco|confirmo|confirmar|confirma|finalizar|finaliza|cancelar|cancelamento|cancela|estorno|estornar|devolucao|reembolso|reembolsar|endereco|cep|cpf|senha|token|retirada|retirar|entrega|delivery|consentimento|autorizo|revogo)\b/u;

/** Voice is never promoted to an authenticated financial/checkout command.
 * The only non-read-only outcome is a locally validated cart draft/proposal.
 * No model call or guessed product is needed after transcription. */
export function classifyAdvancedAudio(value:unknown):AdvancedAudioIntent {
  if(typeof value!=='string'||!value.trim()||Buffer.byteLength(value,'utf8')>500)return {kind:'CLARIFY'};
  const original=value.trim();
  const text=original.replace(/,\s*(?=(?:sem|com|metade)\s)/giu,' ');
  const clean=normalized(text);
  if(audioConsentCommand(original)||parseWhatsappOrderChange(original)||isWhatsappPixAttempt(original)||
      isPickupCheckoutAttempt(original)||isDeliveryQuoteAttempt(original)||isDeliveryFinalizeAttempt(original)||
      financial.test(clean)||/\b(?:[cmopd][a-f0-9]{12}|[a-f0-9]{16})\b/u.test(clean))return {kind:'TEXT_REQUIRED'};
  const classification=classifyRestaurantWhatsappText(original);
  if(classification==='HANDOFF')return {kind:'HANDOFF'};
  if(classification==='GREETING')return {kind:'GREETING'};
  const intent=parseFriendlyIntent(text);
  if(intent){
    if(intent.kind==='MENU'||intent.kind==='SHOW')return {kind:intent.kind};
    // Includes generic yes, acceptance, confirmation, clearing and numbered edits.
    return {kind:'TEXT_REQUIRED'};
  }
  if(classification==='MENU')return {kind:'MENU'};
  if(/\b(?:atendente|humano)\b/u.test(clean))return {kind:'HANDOFF'};
  if(!/^[\p{L}\p{M}0-9 ,.!?]+$/u.test(text))return {kind:'CLARIFY'};
  return {kind:'CART',text};
}

import { cartFingerprint, type CartState } from './restaurantWhatsappAiCartPolicy.js';
import type { OrderCreationContext } from '../../orders/services/orderCreationRequest.js';

export const PICKUP_CHECKOUT_HELP = 'Para criar o pedido de retirada e pagar em dinheiro no local, confirme o carrinho e envie: finalizar CÓDIGO dinheiro NOME. Use o código exibido e informe seu nome. Não envie CPF, cartão ou outros dados.';
export const PICKUP_CHECKOUT_FAILED = 'Não foi possível concluir este pedido com segurança. Envie "ver carrinho" para revisar ou solicite um atendente antes de tentar novamente.';
export const PICKUP_CHECKOUT_DISABLED = 'A criação de pedidos pelo WhatsApp ainda não está disponível. Solicite um atendente do restaurante.';

export function restaurantWhatsappAiCheckoutEnabled() {
  return process.env.RESTAURANT_WHATSAPP_AI_CHECKOUT_ENABLED === 'true';
}

export function isPickupCheckoutAttempt(value: unknown): boolean {
  return typeof value === 'string' && /^\s*finalizar(?:\s|$)/iu.test(value);
}

export function parsePickupCheckoutCommand(value: unknown) {
  if(typeof value !== 'string' || Buffer.byteLength(value,'utf8')>300) return null;
  const match=/^finalizar (c[a-f0-9]{12}) dinheiro ([\p{L}\p{M}][\p{L}\p{M} .'-]{0,59})$/iu.exec(value.trim().normalize('NFC'));
  if(!match)return null;
  const name=match[2].trim().replace(/ +/gu,' ');
  if(name.length<2 || !/\p{L}{2}/u.test(name.normalize('NFC')))return null;
  return {token:match[1].toLowerCase(),name};
}

export function pickupCheckoutKeys(conversationKey:string,token:string) {
  return {
    actor:cartFingerprint(['whatsapp-pickup-actor-v1',conversationKey]),
    key:cartFingerprint(['whatsapp-pickup-revision-v1',conversationKey,token]),
  };
}

export function pickupCheckoutContext(conversationKey:string,state:CartState,name:string):OrderCreationContext {
  return {...pickupCheckoutKeys(conversationKey,state.token),
    fingerprint:cartFingerprint(['whatsapp-pickup-cash-v1',state.quote,state.lines,name])};
}

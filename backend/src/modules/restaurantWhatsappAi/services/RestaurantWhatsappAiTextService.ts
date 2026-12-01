import { advancedAudioEnabled } from '../domain/restaurantWhatsappAiAdvancedAudioPolicy.js';
import { naturalCartEnabled, type NaturalCartBatch } from '../domain/restaurantWhatsappAiNaturalCartPolicy.js';
import OpenAI from 'openai';
import { classifyRestaurantWhatsappText, MAX_MODEL_COMPLETION_TOKENS, RESTAURANT_WHATSAPP_AI_MODEL } from '../domain/restaurantWhatsappAiPolicy.js';
import {
  buildRestaurantWhatsappAiTextRequest, parseRestaurantWhatsappAiTextIntent,
  renderRestaurantWhatsappAiMenu,
  RESTAURANT_AI_CLARIFY_REPLY, RESTAURANT_AI_HANDOFF_REPLY, RESTAURANT_AI_UNAVAILABLE_REPLY,
  type TextRequest,
} from '../domain/restaurantWhatsappAiTextPolicy.js';
import type { ConversationPhase } from '../domain/restaurantWhatsappAiSessionPolicy.js';
import { restaurantWhatsappAiFriendlyEnabled, FRIENDLY_HELP, FRIENDLY_HANDOFF, FRIENDLY_UNAVAILABLE } from '../domain/restaurantWhatsappAiFriendlyPolicy.js';
import { isWhatsappPixAttempt, WHATSAPP_PIX_HELP } from '../domain/restaurantWhatsappAiPixPolicy.js';
import { isPickupCheckoutAttempt, PICKUP_CHECKOUT_HELP } from '../domain/restaurantWhatsappAiCheckoutPolicy.js';
import { isDeliveryQuoteAttempt, isDeliveryFinalizeAttempt, DELIVERY_HELP, DELIVERY_FINALIZE_HELP } from '../domain/restaurantWhatsappAiDeliveryPolicy.js';
import { parseCartCommand, CART_HELP, CART_UNAVAILABLE } from '../domain/restaurantWhatsappAiCartPolicy.js';
import {
  AUDIO_CONSENT_NOTICE, AUDIO_RETRY_REPLY, audioConsentCommand, restaurantWhatsappAudioEnabled,
  MAX_AUDIO_SECONDS, audioUsageCostMicros,
} from '../domain/restaurantWhatsappAiAudioPolicy.js';
import { createRestaurantWhatsappAiAudioPipeline, type RestaurantWhatsappAiAudioPipeline } from './RestaurantWhatsappAiAudioService.js';
import type { ConnectionInput } from './RestaurantWhatsappAiCatalogService.js';
import { claimRestaurantWhatsappAiInbound } from './RestaurantWhatsappAiConversationService.js';

type Completion = {
  raw: string | null;
  usage: { inputTokens: number; outputTokens: number } | null;
};
export type RestaurantWhatsappAiTextCompletion = (request: Pick<TextRequest,'system'|'user'>) => Promise<Completion>;

/** Actual SDK adapter. No alternate endpoint, tools, free-text output, retry,
 * background mode or conversation persistence. Not registered with any route.
 */
function createLunaCompletion(): RestaurantWhatsappAiTextCompletion | null {
  const apiKey = String(process.env.OPENAI_API_KEY || '').trim();
  if (!apiKey) return null;
  const client = new OpenAI({apiKey, baseURL:'https://api.openai.com/v1',timeout:15_000,maxRetries:0});
  return async request => {
    const completion = await client.chat.completions.create({
      model: RESTAURANT_WHATSAPP_AI_MODEL,
      messages: [{role:'system',content:request.system},{role:'user',content:request.user}],
      reasoning_effort:'none', service_tier:'default', response_format:{type:'json_object'},
      max_completion_tokens:MAX_MODEL_COMPLETION_TOKENS, store:false, n:1, stream:false,
    });
    const usage = completion.usage;
    const choice = completion.choices[0];
    if (completion.model !== RESTAURANT_WHATSAPP_AI_MODEL ||
        (completion.service_tier != null && completion.service_tier !== 'default') || !usage)
      return {raw:null,usage:null};
    return {
      raw: choice?.finish_reason === 'stop' ? choice.message.content : null,
      usage:{inputTokens:usage.prompt_tokens,outputTokens:usage.completion_tokens},
    };
  };
}

type Result = {status:'REPLY';body:string} | {status:'NO_REPLY'};

/** Internal interpreter; caller must provide the authenticated provider envelope.
 * No HTTP registration, queue dispatch, order creation or payment capability.
 * A reply is a draft only; future delivery needs a tenant/recipient-bound outbox.
 */
export async function interpretRestaurantWhatsappAiText(
  input: ConnectionInput, body: unknown, complete?: RestaurantWhatsappAiTextCompletion,
  audioPipeline?: RestaurantWhatsappAiAudioPipeline,
  naturalBatch?: NaturalCartBatch,
): Promise<Result> {
  const noReply = {status:'NO_REPLY'} as const;
  const claim = await claimRestaurantWhatsappAiInbound(input,body);
  if (claim.status !== 'CLAIMED') return noReply;
  // Never log message, envelope, provider errors, or model content.
  const finish = async (phase: ConversationPhase, reply: string): Promise<Result> => {
    const canRespond = await claim.canRespond();
    const finished = await claim.finish(phase);
    return canRespond && finished ? {status:'REPLY',body:reply} : noReply;
  };
  const friendly=restaurantWhatsappAiFriendlyEnabled();
  let hold: Awaited<ReturnType<typeof claim.reserveText>> = null;
  let audioHold: Awaited<ReturnType<typeof claim.reserveAudio>> = null;
  try {
    let text = claim.readText();
    const command = claim.kind === 'TEXT' ? audioConsentCommand(text) : null;
    if (command) {
      const updated = await claim.updateAudioConsent();
      if (claim.phase === 'HUMAN_HANDOFF') {
        await claim.finish('HUMAN_HANDOFF');
        return noReply;
      }
      if (updated === 'GRANT') return finish('AWAITING_DETAILS','Autorização registrada por 30 minutos. Pode reenviar o áudio.');
      if (updated === 'REVOKE') return finish('AWAITING_DETAILS','Autorização de áudio revogada. Você pode continuar por texto.');
      return finish('AWAITING_DETAILS','A transcrição de áudio não está disponível agora. Continue por texto.');
    }
    if (claim.phase === 'HUMAN_HANDOFF') {
      await claim.finish('HUMAN_HANDOFF');
      return noReply;
    }
    // A grouped order never enters the command interpreter, audio pipeline or
    // model. It can only create a cart proposal from the exact fresh catalog.
    if(naturalBatch){
      if(!friendly||!naturalCartEnabled()||claim.kind!=='TEXT'||naturalBatch.lastText!==text)
        return finish('AWAITING_DETAILS',FRIENDLY_HELP);
      const catalog=await claim.prepareCatalog();
      const proposal=catalog?await claim.proposeNaturalCart(catalog,naturalBatch):null;
      return finish('AWAITING_DETAILS',proposal||FRIENDLY_UNAVAILABLE);
    }
    if(!friendly&&claim.kind==='TEXT'&&isWhatsappPixAttempt(text))return finish('AWAITING_DETAILS',await claim.checkoutPix());
    if(!friendly&&claim.kind==='TEXT'&&isDeliveryQuoteAttempt(text))return finish('AWAITING_DETAILS',await claim.quoteDelivery());
    if(!friendly&&claim.kind==='TEXT'&&isDeliveryFinalizeAttempt(text))return finish('AWAITING_DETAILS',await claim.checkoutDelivery());
    if (!friendly && claim.kind === 'TEXT' && isPickupCheckoutAttempt(text)) {
      const reply = await claim.checkoutPickup();
      return finish('AWAITING_DETAILS',reply);
    }
    if (claim.kind === 'AUDIO' && !restaurantWhatsappAudioEnabled())
      return finish('AWAITING_DETAILS','Por enquanto, envie seu pedido por texto.');
    if (claim.kind === 'AUDIO' && !await claim.canUseAudio())
      return finish('AWAITING_DETAILS',AUDIO_CONSENT_NOTICE);
    if (claim.kind === 'AUDIO') {
      const pipeline = audioPipeline || createRestaurantWhatsappAiAudioPipeline();
      if (!pipeline) return finish('AWAITING_DETAILS',AUDIO_RETRY_REPLY);
      const media = await claim.loadAudio();
      if (!media) return finish('AWAITING_DETAILS',AUDIO_RETRY_REPLY);
      const audio = await pipeline.decode(media);
      if (!audio || !Number.isFinite(audio.seconds) || audio.seconds <= 0 ||
          audio.seconds > MAX_AUDIO_SECONDS) return finish('AWAITING_DETAILS',AUDIO_RETRY_REPLY);
      audioHold = await claim.reserveAudio();
      if (!audioHold) return finish('AWAITING_DETAILS',AUDIO_RETRY_REPLY);
      const transcription = await pipeline.transcribe(audio.wav);
      const seconds = transcription.seconds;
      if (seconds === null || audioUsageCostMicros(seconds) === null ||
          seconds < audio.seconds - 1 || !await audioHold.settle(seconds)) {
        await audioHold.markUncertain();
        return finish('HUMAN_HANDOFF',friendly?FRIENDLY_HANDOFF:RESTAURANT_AI_HANDOFF_REPLY);
      }
      audioHold = null;
      if (!await claim.canUseAudio()) return finish('AWAITING_DETAILS',AUDIO_RETRY_REPLY);
      text = transcription.text;
      if(advancedAudioEnabled()){
        const response=await claim.respondAdvancedAudio(text);
        if(!response)return finish('AWAITING_DETAILS',AUDIO_RETRY_REPLY);
        return finish(response.phase,response.body);
      }
    }
    if(friendly){
      const reply=await claim.respondFriendly(text);
      if(reply!==null)return finish('AWAITING_DETAILS',reply);
      // Never expose the legacy codes/grammar in friendly mode, even for
      // unsupported or malformed checkout commands.
      if(isWhatsappPixAttempt(text)||isDeliveryQuoteAttempt(text)||isDeliveryFinalizeAttempt(text)||
          isPickupCheckoutAttempt(text)||parseCartCommand(text))return finish('AWAITING_DETAILS',FRIENDLY_HELP);
    }
    if(isWhatsappPixAttempt(text))return finish('AWAITING_DETAILS',WHATSAPP_PIX_HELP);
    if(isDeliveryQuoteAttempt(text))return finish('AWAITING_DETAILS',DELIVERY_HELP);
    if(isDeliveryFinalizeAttempt(text))return finish('AWAITING_DETAILS',DELIVERY_FINALIZE_HELP);
    if (isPickupCheckoutAttempt(text)) return finish('AWAITING_DETAILS',PICKUP_CHECKOUT_HELP);
    const cartCommand = parseCartCommand(text);
    if (cartCommand) {
      const reply = await claim.applyCart(cartCommand);
      return finish('AWAITING_DETAILS',reply || CART_UNAVAILABLE);
    }
    const classification = classifyRestaurantWhatsappText(text);
    if (classification === 'HANDOFF') return finish('HUMAN_HANDOFF',friendly?FRIENDLY_HANDOFF:RESTAURANT_AI_HANDOFF_REPLY);
    if (classification === 'GREETING') return finish('AWAITING_ORDER',friendly?await claim.friendlyGreeting():'Ola! Envie cardapio ou montar pedido. Para revisar sua sacola, envie ver carrinho.');
    const catalog = await claim.prepareCatalog();
    if (!catalog) return finish('AWAITING_DETAILS',friendly?FRIENDLY_HELP:CART_HELP);
    if (classification === 'MENU') return finish('AWAITING_ORDER',renderRestaurantWhatsappAiMenu(catalog.catalog)+'\nPara personalizar, envie montar pedido.');
    if(friendly&&naturalCartEnabled()&&claim.kind==='TEXT'){
      const natural=await claim.proposeNaturalCart(catalog);
      if(natural!==null)return finish('AWAITING_DETAILS',natural);
    }
    const request = buildRestaurantWhatsappAiTextRequest(text,catalog.catalog);
    if (!request) return finish('AWAITING_DETAILS',friendly?FRIENDLY_HELP:RESTAURANT_AI_CLARIFY_REPLY+' '+CART_HELP);
    const provider = complete || createLunaCompletion();
    if (!provider) return finish('HUMAN_HANDOFF',friendly?FRIENDLY_HANDOFF:RESTAURANT_AI_HANDOFF_REPLY);
    hold = await claim.reserveText();
    if (!hold) return finish('HUMAN_HANDOFF',friendly?FRIENDLY_HANDOFF:RESTAURANT_AI_HANDOFF_REPLY);
    const result = await provider({system:request.system,user:request.user});
    if (!result.usage || !await hold.settle(result.usage)) {
      await hold.markUncertain();
      return finish('HUMAN_HANDOFF',friendly?FRIENDLY_HANDOFF:RESTAURANT_AI_HANDOFF_REPLY);
    }
    hold = null; // usage settled before reading or trusting any generated JSON
    const intent = parseRestaurantWhatsappAiTextIntent(result.raw,request.offered);
    if (!intent || intent.kind === 'CLARIFY') return finish('AWAITING_DETAILS',friendly?FRIENDLY_HELP:RESTAURANT_AI_CLARIFY_REPLY);
    const quote = await catalog.quotePickup(JSON.stringify(intent));
    if (!quote) return finish('AWAITING_DETAILS',friendly?FRIENDLY_UNAVAILABLE:RESTAURANT_AI_UNAVAILABLE_REPLY);
    const proposal = await claim.proposeCart(JSON.stringify(intent),catalog);
    return finish('AWAITING_DETAILS',proposal || (friendly?FRIENDLY_UNAVAILABLE:CART_UNAVAILABLE));
  } catch {
    // A network failure or missing settlement does not prove no charge.
    // If persistence itself fails, leave claim/hold intact for recovery.
    if (audioHold) {
      try { await audioHold.markUncertain(); } catch { return noReply; }
    }
    if (hold) {
      try { await hold.markUncertain(); } catch { return noReply; }
    }
    try { return await finish('HUMAN_HANDOFF',friendly?FRIENDLY_HANDOFF:RESTAURANT_AI_HANDOFF_REPLY); }
    catch { return noReply; }
  }
}

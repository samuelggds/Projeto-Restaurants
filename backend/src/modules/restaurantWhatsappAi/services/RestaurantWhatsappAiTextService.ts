import OpenAI from 'openai';
import { classifyRestaurantWhatsappText, MAX_MODEL_COMPLETION_TOKENS, RESTAURANT_WHATSAPP_AI_MODEL } from '../domain/restaurantWhatsappAiPolicy.js';
import {
  buildRestaurantWhatsappAiTextRequest, parseRestaurantWhatsappAiTextIntent,
  renderRestaurantWhatsappAiMenu, renderRestaurantWhatsappAiQuote,
  RESTAURANT_AI_CLARIFY_REPLY, RESTAURANT_AI_HANDOFF_REPLY, RESTAURANT_AI_UNAVAILABLE_REPLY,
  type TextRequest,
} from '../domain/restaurantWhatsappAiTextPolicy.js';
import type { ConversationPhase } from '../domain/restaurantWhatsappAiSessionPolicy.js';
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
  if (claim.phase === 'HUMAN_HANDOFF') {
    await claim.finish('HUMAN_HANDOFF');
    return noReply;
  }
  if (claim.kind !== 'TEXT') return finish('AWAITING_DETAILS','Por enquanto, envie seu pedido por texto.');
  const text = claim.readText();
  const classification = classifyRestaurantWhatsappText(text);
  if (classification === 'HANDOFF') return finish('HUMAN_HANDOFF',RESTAURANT_AI_HANDOFF_REPLY);
  let hold: Awaited<ReturnType<typeof claim.reserveText>> = null;
  try {
    const catalog = await claim.prepareCatalog();
    if (!catalog) return finish('AWAITING_DETAILS',RESTAURANT_AI_UNAVAILABLE_REPLY);
    if (classification === 'GREETING') return finish('AWAITING_ORDER','Ola! Para consultar os produtos para retirada, envie cardapio.');
    if (classification === 'MENU') return finish('AWAITING_ORDER',renderRestaurantWhatsappAiMenu(catalog.catalog));
    const request = buildRestaurantWhatsappAiTextRequest(text,catalog.catalog);
    if (!request) return finish('AWAITING_DETAILS',RESTAURANT_AI_CLARIFY_REPLY);
    const provider = complete || createLunaCompletion();
    if (!provider) return finish('HUMAN_HANDOFF',RESTAURANT_AI_HANDOFF_REPLY);
    hold = await claim.reserveText();
    if (!hold) return finish('HUMAN_HANDOFF',RESTAURANT_AI_HANDOFF_REPLY);
    const result = await provider({system:request.system,user:request.user});
    if (!result.usage || !await hold.settle(result.usage)) {
      await hold.markUncertain();
      return finish('HUMAN_HANDOFF',RESTAURANT_AI_HANDOFF_REPLY);
    }
    hold = null; // usage settled before reading or trusting any generated JSON
    const intent = parseRestaurantWhatsappAiTextIntent(result.raw,request.offered);
    if (!intent || intent.kind === 'CLARIFY') return finish('AWAITING_DETAILS',RESTAURANT_AI_CLARIFY_REPLY);
    const quote = await catalog.quotePickup(JSON.stringify(intent));
    if (!quote) return finish('AWAITING_DETAILS',RESTAURANT_AI_UNAVAILABLE_REPLY);
    return finish('AWAITING_DETAILS',renderRestaurantWhatsappAiQuote(intent.items,request.offered,quote.totalCents));
  } catch {
    // A network failure or missing settlement does not prove no charge.
    // If persistence itself fails, leave claim/hold intact for recovery.
    if (hold) {
      try { await hold.markUncertain(); } catch { return noReply; }
    }
    try { return await finish('HUMAN_HANDOFF',RESTAURANT_AI_HANDOFF_REPLY); }
    catch { return noReply; }
  }
}

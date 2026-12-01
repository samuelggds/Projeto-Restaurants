import { whatsappContactKey } from '../domain/restaurantWhatsappAiHandoffPolicy.js';
import { lockWhatsappTransport, whatsappContactAllowsInbound } from './RestaurantWhatsappAiHandoffService.js';
import { advancedAudioEnabled, classifyAdvancedAudio, AUDIO_TEXT_CONFIRM, AUDIO_CART_CLARIFY } from '../domain/restaurantWhatsappAiAdvancedAudioPolicy.js';
import { namedCustomizationEnabled, parseNamedCartInput } from '../domain/restaurantWhatsappAiNamedCustomizationPolicy.js';
import { resolveNamedCustomization } from './RestaurantWhatsappAiCartService.js';
import { naturalCartEnabled, parseNaturalCartSelection, type NaturalCartBatch } from '../domain/restaurantWhatsappAiNaturalCartPolicy.js';
import { parseWhatsappOrderChange, restaurantWhatsappAiOrderChangesEnabled } from '../domain/restaurantWhatsappAiOrderChangePolicy.js';
import { resolveWhatsappOrderChange, publishWhatsappOrderCancellation } from './RestaurantWhatsappAiOrderChangeService.js';
import { whatsappAiMayRespond } from '../domain/restaurantWhatsappAiPreferences.js';
import { createHash } from 'node:crypto';
import { parseFriendlyIntent, restaurantWhatsappAiFriendlyEnabled, friendlyGreeting, friendlyFinancialReply, friendlyMenuLink,
  FRIENDLY_STALE, FRIENDLY_PAYMENT_HELP, FRIENDLY_ADDRESS, FRIENDLY_HANDOFF } from '../domain/restaurantWhatsappAiFriendlyPolicy.js';
import { resolveFriendlyCart, type FriendlyResolution } from './RestaurantWhatsappAiCartService.js';
import { safeRestaurantWhatsappMenuName } from '../domain/restaurantWhatsappAiPolicy.js';
import { parseWhatsappPixCommand, restaurantWhatsappAiPixEnabled, WHATSAPP_PIX_HELP, WHATSAPP_PIX_DISABLED, WHATSAPP_PIX_UNAVAILABLE, WHATSAPP_PIX_PENDING_REVIEW } from '../domain/restaurantWhatsappAiPixPolicy.js';
import { executeWhatsappPixCancellation, whatsappPixSettingsReady, hasUnresolvedWhatsappPix, registerWhatsappPixAttempt, findWhatsappPixOrder, claimWhatsappPixDispatch, dispatchWhatsappPix, consultWhatsappPix } from './RestaurantWhatsappAiPixService.js';
import { getDeliveryRoutingProvider } from '../../orders/services/GetDeliveryRoutingProvider.js';
import { cartFingerprint } from '../domain/restaurantWhatsappAiCartPolicy.js';
import { parseDeliveryQuoteCommand, parseDeliveryFinalizeCommand, restaurantWhatsappAiDeliveryEnabled, DELIVERY_DISABLED, DELIVERY_HELP, DELIVERY_FINALIZE_HELP, DELIVERY_UNAVAILABLE } from '../domain/restaurantWhatsappAiDeliveryPolicy.js';
import { beginWhatsappDeliveryQuote, finishWhatsappDeliveryQuote, readConfirmedWhatsappDelivery, validateAndConsumeWhatsappDelivery } from './RestaurantWhatsappAiCartService.js';
import { OrderType, PaymentMethod } from '@prisma/client';
import createOrderService from '../../orders/services/CreateOrderService.js';
import { OrderRequestError } from '../../orders/domain/OrderRequestError.js';
import restaurantAccessService from '../../billing/services/RestaurantAccessService.js';
import { readConfirmedPickupCart, validateAndConsumeConfirmedPickupCart } from './RestaurantWhatsappAiCartService.js';
import { parsePickupCheckoutCommand, pickupCheckoutKeys, pickupCheckoutContext, restaurantWhatsappAiCheckoutEnabled, PICKUP_CHECKOUT_FAILED, PICKUP_CHECKOUT_DISABLED, PICKUP_CHECKOUT_HELP } from '../domain/restaurantWhatsappAiCheckoutPolicy.js';
import { withTenantDbContext, type TenantDbClient } from '../../../database/tenantDbContext.js';
import { authorizeRestaurantWhatsappAiConnection, prepareRestaurantWhatsappAiCatalog, loadRestaurantWhatsappAiSimpleCatalog, type ConnectionInput } from './RestaurantWhatsappAiCatalogService.js';
import {
  CONVERSATION_IDLE_MINUTES,
  deriveRestaurantWhatsappAiKeys,
  isConversationPhase,
  parseRestaurantWhatsappAiInbound,
  type ConversationPhase,
} from '../domain/restaurantWhatsappAiSessionPolicy.js';
import { isRestaurantWhatsappAiPilotEnabled } from '../domain/restaurantWhatsappAiPolicy.js';
import {
  reserveRestaurantWhatsappAiText, settleRestaurantWhatsappAiText, abandonRestaurantWhatsappAiText,
  reserveRestaurantWhatsappAiAudio, settleRestaurantWhatsappAiAudio,
} from './RestaurantWhatsappAiBudgetService.js';
import { audioConsentCommand, audioReservationKey, AUDIO_CONSENT_MINUTES, restaurantWhatsappAudioEnabled } from '../domain/restaurantWhatsappAiAudioPolicy.js';
import { fetchTenantEvolutionAiAudio } from '../../../services/evolutionTenantWhatsapp.js';
import { applyRestaurantWhatsappAiCart, makeRestaurantWhatsappAiSimpleLines, clearRestaurantWhatsappAiCart } from './RestaurantWhatsappAiCartService.js';
import { parseCartCommand, type CartCommand } from '../domain/restaurantWhatsappAiCartPolicy.js';

type SessionRow = {
  phase: ConversationPhase; activeEventKey: string | null; lastMessageAt: bigint; expired: boolean; audioConsented: boolean;
};
type Identity = { restaurantId: number; conversationKey: string; eventKey: string };

async function connectionStillActive(db: TenantDbClient, restaurantId: number, input: ConnectionInput) {
  if (!isRestaurantWhatsappAiPilotEnabled(restaurantId)) return false;
  const hash = createHash('sha256').update(input.webhookToken).digest('hex');
  const rows = await db.$queryRaw<Array<{ id: number }>>`
    SELECT r."id" FROM "RestaurantWhatsappConnection" c
    JOIN "Restaurant" r ON r."id" = c."restaurantId"
    JOIN "RestaurantSettings" s ON s."restaurantId" = r."id"
    WHERE c."restaurantId" = ${restaurantId} AND c."externalInstanceId" = ${input.instanceName}
      AND c."webhookSecretHash" = ${hash} AND c."provider" = 'EVOLUTION'
      AND c."status" = 'CONNECTED' AND r."active" = true AND s."whatsappEnabled" = true
      AND s."whatsappAiEnabled" = true
    FOR SHARE OF c, r, s
  `;
  if (rows.length !== 1) return false;
  const settings = await db.restaurantSettings.findUnique({
    where: { restaurantId },
    select: { whatsappAiEnabled: true, whatsappAiBusinessHoursOnly: true, isOpenForOrders: true, businessHours: true, timezone: true },
  });
  return settings !== null && whatsappAiMayRespond(settings);
}

async function lockSession(db: TenantDbClient, identity: Identity) {
  const { restaurantId, conversationKey } = identity;
  const [row] = await db.$queryRaw<SessionRow[]>`
    SELECT "phase", "activeEventKey", "lastMessageAt", ("expiresAt" <= CURRENT_TIMESTAMP) AS "expired",
      COALESCE("audioConsentUntil" > CURRENT_TIMESTAMP, false) AS "audioConsented"
    FROM "RestaurantWhatsappAiConversation"
    WHERE "restaurantId" = ${restaurantId} AND "conversationKey" = ${conversationKey} FOR UPDATE
  `;
  return row;
}

/** Internal foundation: no webhook registration, provider call, message send,
 * order or payment. Only trusted server code uses this capability.
 * A processing claim is never automatically replayed after a crash.
 */
export async function claimRestaurantWhatsappAiInbound(input: ConnectionInput, body: unknown) {
  const binding = { instanceName: input.instanceName, webhookToken: input.webhookToken };
  const restaurantId = await authorizeRestaurantWhatsappAiConnection(binding);
  if (restaurantId === null) return { status: 'REJECTED' } as const;
  const inbound = parseRestaurantWhatsappAiInbound(body, binding.instanceName, Math.floor(Date.now() / 1000));
  if (!inbound) return { status: 'REJECTED' } as const;
  const keys = deriveRestaurantWhatsappAiKeys({
    restaurantId, instance: binding.instanceName, webhookToken: binding.webhookToken,
    jid: inbound.jid, messageId: inbound.messageId,
  });
  if (!keys) return { status: 'REJECTED' } as const;
  const identity = { restaurantId, ...keys };
  const { conversationKey, eventKey } = identity;
  const contactKey=whatsappContactKey(restaurantId,inbound.jid);
  if(!contactKey)return {status:'REJECTED'} as const;
  const result = await withTenantDbContext(restaurantId, async (db) => {
    await lockWhatsappTransport(db,restaurantId);
    if(!await whatsappContactAllowsInbound(db,restaurantId,contactKey,inbound.timestamp))return {status:'REJECTED'} as const;
    if (!await connectionStillActive(db, restaurantId, binding)) return { status: 'REJECTED' } as const;
    await db.$executeRaw`
      INSERT INTO "RestaurantWhatsappAiConversation" ("restaurantId", "conversationKey", "contactKey", "expiresAt")
      VALUES (${restaurantId}, ${conversationKey}, ${contactKey}, CURRENT_TIMESTAMP + ${CONVERSATION_IDLE_MINUTES} * INTERVAL '1 minute')
      ON CONFLICT ("restaurantId", "conversationKey") DO UPDATE SET "contactKey"=EXCLUDED."contactKey"
      WHERE "RestaurantWhatsappAiConversation"."contactKey" IS NULL
    `;
    const session = await lockSession(db, identity);
    if (!session) return { status: 'REJECTED' } as const;
    const [duplicate] = await db.$queryRaw<Array<{ status: string }>>`
      SELECT "status" FROM "RestaurantWhatsappAiInbound"
      WHERE "restaurantId" = ${restaurantId} AND "eventKey" = ${eventKey}
    `;
    if (duplicate) return { status: 'DUPLICATE' } as const;
    if (BigInt(inbound.timestamp) < session.lastMessageAt) return { status: 'STALE' } as const;
    let recovered = false;
    if (session.activeEventKey !== null) {
      if (!session.expired) return { status: 'BUSY' } as const;
      // Never retry an expired claim or assume an old external request was free.
      // Keep its reservation, invalidate the old capability, require human review.
      await abandonRestaurantWhatsappAiText(db, { restaurantId, eventKey: session.activeEventKey });
      await abandonRestaurantWhatsappAiText(db, { restaurantId, eventKey: audioReservationKey(session.activeEventKey) });
      const completed = await db.$executeRaw`
        UPDATE "RestaurantWhatsappAiInbound" SET "status" = 'DONE', "completedAt" = CURRENT_TIMESTAMP
        WHERE "restaurantId" = ${restaurantId} AND "conversationKey" = ${conversationKey}
          AND "eventKey" = ${session.activeEventKey} AND "status" = 'PROCESSING'
      `;
      if (completed !== 1) throw new Error('Inconsistent expired WhatsApp AI claim.');
      await db.$executeRaw`
        UPDATE "RestaurantWhatsappAiConversation" SET "phase" = 'HUMAN_HANDOFF', "activeEventKey" = NULL,
          "audioConsentUntil" = NULL, "updatedAt" = CURRENT_TIMESTAMP
        WHERE "restaurantId" = ${restaurantId} AND "conversationKey" = ${conversationKey}
      `;
      await clearRestaurantWhatsappAiCart(db,identity);
      recovered = true;
    }
    const inserted = await db.$executeRaw`
      INSERT INTO "RestaurantWhatsappAiInbound" ("restaurantId", "eventKey", "conversationKey", "kind")
      VALUES (${restaurantId}, ${eventKey}, ${conversationKey}, ${inbound.kind})
      ON CONFLICT ("restaurantId", "eventKey") DO NOTHING
    `;
    if (inserted !== 1) return { status: 'DUPLICATE' } as const;
    // Human handoff remains sticky after idle expiry until authorized release.
    const phase: ConversationPhase = recovered ? 'HUMAN_HANDOFF' :
      session.expired && session.phase !== 'HUMAN_HANDOFF' ? 'AWAITING_ORDER' : session.phase;
    await db.$executeRaw`
      UPDATE "RestaurantWhatsappAiConversation" SET "activeEventKey" = ${eventKey}, "phase" = ${phase},
        "lastMessageAt" = ${BigInt(inbound.timestamp)}, "updatedAt" = CURRENT_TIMESTAMP,
        "expiresAt" = CURRENT_TIMESTAMP + ${CONVERSATION_IDLE_MINUTES} * INTERVAL '1 minute'
      WHERE "restaurantId" = ${restaurantId} AND "conversationKey" = ${conversationKey}
    `;
    return { status: 'CLAIMED', phase } as const;
  });
  if (result.status !== 'CLAIMED') return result;
  const audioIdentity = { restaurantId, eventKey: audioReservationKey(eventKey) };
  const withActiveClaim = async <T>(action: (db: TenantDbClient, session: SessionRow) => Promise<T>) => {
    if (await authorizeRestaurantWhatsappAiConnection(binding) !== restaurantId) return null;
    return withTenantDbContext(restaurantId, async db => {
      if (!await connectionStillActive(db, restaurantId, binding)) return null;
      const session = await lockSession(db, identity);
      if (!session || session.expired || session.activeEventKey !== eventKey) return null;
      return action(db, session);
    });
  };
  const canUseAudio = async () => inbound.kind === 'AUDIO' && restaurantWhatsappAudioEnabled() &&
    await withActiveClaim(async (_db, session) => session.audioConsented && session.phase !== 'HUMAN_HANDOFF') === true;
  let preparedCatalog: Awaited<ReturnType<typeof prepareRestaurantWhatsappAiCatalog>> = null;
  // Private, per-inbound capability. A natural-language checkout command
  // can only be synthesized from the authenticated customer's exact text and
  // the locked current cart/payment snapshot, never from model output.
  let friendlyResolution: FriendlyResolution | null = null;
  const capability = {
    status: 'CLAIMED' as const,
    phase: result.phase,
    kind: inbound.kind,
    // Functions keep ephemeral text and tenant credentials out of serializable state.
    readText: () => inbound.text,
    async friendlyGreeting():Promise<string> {
      const restaurant=await withActiveClaim(async(db,session)=>{
        if(session.phase==='HUMAN_HANDOFF')return null;
        return db.restaurant.findUnique({where:{id:restaurantId},select:{name:true,slug:true}});
      });
      const name=safeRestaurantWhatsappMenuName(restaurant?.name);
      return friendlyGreeting(name?.replace(/[*_~]/gu,'')||null,restaurant?.slug);
    },
    async respondAdvancedAudio(transcript:unknown):Promise<{phase:ConversationPhase;body:string}|null>{
      if(inbound.kind!=='AUDIO'||!advancedAudioEnabled()||!restaurantWhatsappAudioEnabled())return null;
      if(!restaurantWhatsappAiFriendlyEnabled()||!naturalCartEnabled()||!namedCustomizationEnabled())
        return {phase:'AWAITING_DETAILS',body:AUDIO_CART_CLARIFY};
      const intent=classifyAdvancedAudio(transcript);
      // Recheck consent, exact active inbound and audio settlement under the
      // same tenant/session lock as every cart mutation; do not trust a
      // caller-supplied cart action or a transcript as a typed command.
      return withActiveClaim(async(db,session)=>{
        if(!advancedAudioEnabled()||!restaurantWhatsappAudioEnabled()||!session.audioConsented||
            session.phase==='HUMAN_HANDOFF')return null;
        const [audio]=await db.$queryRaw<Array<{status:string}>>`
          SELECT "status" FROM "RestaurantWhatsappAiReservation"
          WHERE "restaurantId"=${restaurantId} AND "eventKey"=${audioIdentity.eventKey}
        `;
        if(audio?.status!=='SETTLED')return null;
        const reply=(body:string,phase:ConversationPhase='AWAITING_DETAILS')=>({phase,body});
        if(intent.kind==='HANDOFF')return reply(FRIENDLY_HANDOFF,'HUMAN_HANDOFF');
        if(intent.kind==='TEXT_REQUIRED')return reply(AUDIO_TEXT_CONFIRM);
        if(intent.kind==='CLARIFY')return reply(AUDIO_CART_CLARIFY);
        if(intent.kind==='GREETING'){
          const restaurant=await db.restaurant.findUnique({where:{id:restaurantId},select:{name:true,slug:true}});
          const name=safeRestaurantWhatsappMenuName(restaurant?.name);
          return reply(friendlyGreeting(name?.replace(/[*_~]/gu,'')||null,restaurant?.slug),'AWAITING_ORDER');
        }
        if(intent.kind==='MENU'||intent.kind==='SHOW'){
          const resolved=await resolveFriendlyCart(db,identity,{kind:intent.kind});
          if(resolved.kind!=='REPLY')return reply(AUDIO_TEXT_CONFIRM);
          if(intent.kind==='SHOW')return reply(resolved.body);
          const restaurant=await db.restaurant.findUnique({where:{id:restaurantId},select:{slug:true}});
          return reply(friendlyMenuLink(restaurant?.slug)+'\n\n'+resolved.body);
        }
        if(intent.kind!=='CART')return reply(AUDIO_CART_CLARIFY);
        const named=parseNamedCartInput(intent.text);
        if(named){
          const body=await resolveNamedCustomization(db,identity,named);
          if(body!==null)return reply(body);
        }
        const catalog=await loadRestaurantWhatsappAiSimpleCatalog(db,restaurantId);
        const selection=catalog&&parseNaturalCartSelection(intent.text,catalog);
        if(!catalog||!selection)return reply(AUDIO_CART_CLARIFY);
        const entries=selection.items.flatMap(item=>{
          const entry=catalog.find(candidate=>candidate.ref===item.ref);
          return entry?[{...entry,quantity:item.quantity}]:[];
        });
        if(entries.length!==selection.items.length)return reply(AUDIO_CART_CLARIFY);
        const lines=await makeRestaurantWhatsappAiSimpleLines(db,restaurantId,entries);
        if(!lines)return reply(AUDIO_CART_CLARIFY);
        const body=await applyRestaurantWhatsappAiCart(db,identity,{kind:'PROPOSE',lines,extendPending:selection.continuation},true);
        return reply(body||AUDIO_CART_CLARIFY);
      });
    },
    async respondFriendly(text:unknown):Promise<string|null>{
      if(inbound.kind==='AUDIO'&&advancedAudioEnabled())return AUDIO_TEXT_CONFIRM;
      if(!restaurantWhatsappAiFriendlyEnabled())return null;
      const customerText=inbound.kind==='TEXT'?inbound.text:text;
      const change=parseWhatsappOrderChange(customerText);
      if(change){
        if(!restaurantWhatsappAiOrderChangesEnabled())return 'Para alterar ou cancelar um pedido registrado, solicite um atendente. 😊';
        if(inbound.kind!=='TEXT')return 'Para alterar ou cancelar um pedido com segurança, envie sua solicitação por texto. 😊';
        const response=await withActiveClaim(async(db,session)=>{
          if(session.phase==='HUMAN_HANDOFF')return null;
          return resolveWhatsappOrderChange(db,identity,change);
        });
        if(!response)return FRIENDLY_STALE;
        if(response.cancelled)await publishWhatsappOrderCancellation(response.cancelled);
        if(response.pixCancellation){
          if(!await capability.canRespond())return WHATSAPP_PIX_PENDING_REVIEW;
          return executeWhatsappPixCancellation(response.pixCancellation);
        }
        return response.body;
      }
      const intent=parseFriendlyIntent(customerText);
      if(!intent){
        const named=inbound.kind==='TEXT'&&namedCustomizationEnabled()?parseNamedCartInput(customerText):null;
        if(!named)return null;
        return withActiveClaim(async(db,session)=>{
          if(session.phase==='HUMAN_HANDOFF')return null;
          return resolveNamedCustomization(db,identity,named);
        });
      }
      // Text-only for address and financial authorization. Audio is already
      // consented and settled by the interpreter, but cannot grant payment.
      if(inbound.kind==='AUDIO'&&(intent.kind==='ADDRESS'||intent.kind==='FINALIZE'||intent.kind==='STATUS'))
        return intent.kind==='ADDRESS'?FRIENDLY_ADDRESS:'😊 Para conferir ou finalizar seu pagamento com segurança, envie uma mensagem de texto.';
      if(intent.kind==='STATUS'){
        if(!restaurantWhatsappAiPixEnabled())return 'A consulta automática de Pix está indisponível agora. Solicite um atendente. 😊';
        const actor=pickupCheckoutKeys(conversationKey,'status').actor;
        const orders=await withActiveClaim(async(db,session)=>{
          if(session.phase==='HUMAN_HANDOFF')return [];
          return db.order.findMany({where:{restaurantId,creationActor:actor,creationRequestKey:{not:null},
            whatsappPixCheckout:true,paymentMethod:PaymentMethod.PIX,payOnDelivery:false,
            createdAt:{gte:new Date(Date.now()-24*60*60_000)}},
            select:{id:true,creationRequestKey:true},orderBy:{id:'desc'},take:2});
        });
        if(!orders||orders.length!==1||!orders[0].creationRequestKey)
          return 'Não consegui identificar um único Pix para conferir. 😊 Solicite um atendente para localizar seu pedido. Não faça outro pagamento.';
        const body=await consultWhatsappPix({restaurantId,orderId:orders[0].id,keys:{actor,key:orders[0].creationRequestKey}});
        return friendlyFinancialReply(body);
      }
      const resolved=await withActiveClaim(async(db,session)=>{
        if(session.phase==='HUMAN_HANDOFF')return null;
        if(inbound.kind==='AUDIO'){
          if(!restaurantWhatsappAudioEnabled()||!session.audioConsented)return null;
          const [audio]=await db.$queryRaw<Array<{status:string}>>`
            SELECT "status" FROM "RestaurantWhatsappAiReservation"
            WHERE "restaurantId"=${restaurantId} AND "eventKey"=${audioIdentity.eventKey}
          `;
          if(audio?.status!=='SETTLED')return null;
        }
        return resolveFriendlyCart(db,identity,intent);
      });
      if(!resolved)return FRIENDLY_STALE;
      if(resolved.kind==='REPLY'){
        if(intent.kind!=='MENU')return resolved.body;
        const restaurant=await withActiveClaim(async(db,session)=>{
          if(session.phase==='HUMAN_HANDOFF')return null;
          return db.restaurant.findUnique({where:{id:restaurantId},select:{slug:true}});
        });
        return friendlyMenuLink(restaurant?.slug)+'\n\n'+resolved.body;
      }
      if(inbound.kind!=='TEXT')return FRIENDLY_PAYMENT_HELP;
      friendlyResolution=resolved;
      try{
        let body:string;
        switch(resolved.kind){
          case 'PIX':body=await capability.checkoutPix();break;
          case 'DELIVERY':body=await capability.quoteDelivery();break;
          case 'PICKUP_CASH':body=await capability.checkoutPickup();break;
          case 'DELIVERY_CASH':body=await capability.checkoutDelivery();break;
        }
        if(body===WHATSAPP_PIX_HELP||body===PICKUP_CHECKOUT_HELP||body===DELIVERY_FINALIZE_HELP)return FRIENDLY_PAYMENT_HELP;
        if(body===DELIVERY_HELP)return FRIENDLY_ADDRESS;
        return friendlyFinancialReply(body);
      }finally{friendlyResolution=null;}
    },
    async checkoutPix():Promise<string> {
      if(!restaurantWhatsappAiPixEnabled())return WHATSAPP_PIX_DISABLED;
      if(inbound.kind!=='TEXT'||result.phase==='HUMAN_HANDOFF')return WHATSAPP_PIX_HELP;
      const command=friendlyResolution?.kind==='PIX'?friendlyResolution.command:parseWhatsappPixCommand(inbound.text);
      if(!command)return WHATSAPP_PIX_HELP;
      const keys=pickupCheckoutKeys(conversationKey,command.token);
      try {
        const existing=await withActiveClaim(async(db,session)=>{
          if(session.phase==='HUMAN_HANDOFF')return null;
          return findWhatsappPixOrder(db,restaurantId,keys);
        });
        if(existing)return consultWhatsappPix({restaurantId,orderId:existing.id,keys});
        if(command.kind==='STATUS')return WHATSAPP_PIX_UNAVAILABLE;
        if(command.kind==='DELIVERY'&&!restaurantWhatsappAiDeliveryEnabled())return WHATSAPP_PIX_DISABLED;
        const prepared=await withActiveClaim(async(db,session)=>{
          if(session.phase==='HUMAN_HANDOFF'||!await whatsappPixSettingsReady(db,restaurantId)||
              await hasUnresolvedWhatsappPix(db,restaurantId,keys.actor))return null;
          const already=await db.order.findFirst({where:{restaurantId,creationActor:keys.actor,creationRequestKey:keys.key},select:{id:true}});
          if(already)return null;
          if(command.kind==='DELIVERY'){
            const delivery=await readConfirmedWhatsappDelivery(db,identity,command.token,command.code);
            return delivery?{kind:'DELIVERY',delivery,state:delivery.state} as const:null;
          }
          const state=await readConfirmedPickupCart(db,identity,command.token);
          return state?{kind:'PICKUP',state} as const:null;
        });
        if(!prepared)return WHATSAPP_PIX_UNAVAILABLE;
        const state=prepared.state;
        const creationRequest={...keys,fingerprint:cartFingerprint(['whatsapp-online-pix-v1',state.quote,state.lines,
          prepared.kind==='DELIVERY'?prepared.delivery.draft:null,command.name])};
        const order=await createOrderService.execute({
          creationRequest,restaurantId,userRestaurantId:restaurantId,
          type:prepared.kind==='DELIVERY'?OrderType.DELIVERY:OrderType.RETIRADA,
          paymentMethod:PaymentMethod.PIX,deferRealtimeUntilPaid:true,enforceSingleActiveOnlinePayment:true,
          customerName:command.name,customerPhone:inbound.jid.split('@')[0],
          ...(prepared.kind==='DELIVERY'?prepared.delivery.address:{}),
          items:state.lines.map(({productId,quantity,configurationVersion,ingredientIds,optionIds,optionQuantities,removedCompositionItemIds,portions,comboSelections})=>
            ({productId,quantity,configurationVersion,ingredientIds,optionIds,optionQuantities,removedCompositionItemIds,portions,comboSelections})),
        },async(db,pricing)=>{
          if(!restaurantWhatsappAiPixEnabled()||!(await restaurantAccessService.evaluate(restaurantId,db))?.allowed||
              !await connectionStillActive(db,restaurantId,binding)||!await whatsappPixSettingsReady(db,restaurantId)||
              await hasUnresolvedWhatsappPix(db,restaurantId,keys.actor))throw new OrderRequestError('Checkout indisponível.');
          const session=await lockSession(db,identity);
          if(!session||session.expired||session.activeEventKey!==eventKey||session.phase==='HUMAN_HANDOFF')
            throw new OrderRequestError('Sessão indisponível.');
          const valid=prepared.kind==='DELIVERY'
            ?await validateAndConsumeWhatsappDelivery(db,identity,prepared.delivery,pricing)
            :await validateAndConsumeConfirmedPickupCart(db,identity,state,pricing);
          if(!valid)throw new OrderRequestError('Cotação desatualizada.');
        },(db,order)=>registerWhatsappPixAttempt(db,order,keys));
        if(order.restaurantId!==restaurantId||order.paid)return WHATSAPP_PIX_PENDING_REVIEW;
        const paymentIdentity={restaurantId,orderId:order.id,keys};
        const claimed=await withActiveClaim(async(db,session)=>{
          if(session.phase==='HUMAN_HANDOFF'||!restaurantWhatsappAiPixEnabled())return null;
          return claimWhatsappPixDispatch(db,paymentIdentity);
        });
        return claimed?dispatchWhatsappPix(paymentIdentity,claimed,command.name):WHATSAPP_PIX_PENDING_REVIEW;
      }catch{return WHATSAPP_PIX_PENDING_REVIEW;}
    },
    async quoteDelivery():Promise<string> {
      if (!restaurantWhatsappAiDeliveryEnabled()) return DELIVERY_DISABLED;
      if (inbound.kind !== 'TEXT' || result.phase === 'HUMAN_HANDOFF') return DELIVERY_HELP;
      const command=friendlyResolution?.kind==='DELIVERY'?friendlyResolution.command:parseDeliveryQuoteCommand(inbound.text);
      if(!command)return DELIVERY_HELP;
      try {
        const prepared=await withActiveClaim(async (db,session)=>{
          if(session.phase==='HUMAN_HANDOFF')return null;
          return beginWhatsappDeliveryQuote(db,identity,command.token);
        });
        if(!prepared)return DELIVERY_UNAVAILABLE;
        // Route calculation is outside any DB transaction. No name, phone,
        // complement, credentials or raw chat are sent to the maps adapter.
        const {address,number,district,city,state}=command.address;
        const distance=await getDeliveryRoutingProvider().calculateDistanceMeters({
          origin:prepared.scope.origin,destination:{address,number,district,city,state},
        });
        if(distance===null||!Number.isSafeInteger(distance)||distance<=0)return DELIVERY_UNAVAILABLE;
        const reply=await withActiveClaim(async(db,session)=>{
          if(session.phase==='HUMAN_HANDOFF')return null;
          return finishWhatsappDeliveryQuote(db,identity,command.token,prepared,command.address,distance,friendlyResolution?.kind==='DELIVERY');
        });
        return reply||DELIVERY_UNAVAILABLE;
      }catch{return DELIVERY_UNAVAILABLE;}
    },
    async checkoutDelivery():Promise<string> {
      if (!restaurantWhatsappAiDeliveryEnabled()) return DELIVERY_DISABLED;
      if(inbound.kind!=='TEXT'||result.phase==='HUMAN_HANDOFF')return DELIVERY_FINALIZE_HELP;
      const command=friendlyResolution?.kind==='DELIVERY_CASH'?friendlyResolution.command:parseDeliveryFinalizeCommand(inbound.text);
      if(!command)return DELIVERY_FINALIZE_HELP;
      // Same idempotency namespace as pickup: one order per confirmed cart,
      // regardless of whether the customer later attempts another modality.
      const keys=pickupCheckoutKeys(conversationKey,command.token);
      try {
        const prepared=await withActiveClaim(async(db,session)=>{
          if(session.phase==='HUMAN_HANDOFF')return null;
          const existing=await db.order.findFirst({where:{restaurantId,creationActor:keys.actor,creationRequestKey:keys.key},select:{id:true}});
          if(existing)return {kind:'EXISTS'} as const;
          if(await hasUnresolvedWhatsappPix(db,restaurantId,keys.actor))return null;
          const delivery=await readConfirmedWhatsappDelivery(db,identity,command.token,command.code);
          return delivery?{kind:'DELIVERY',delivery} as const:null;
        });
        if(!prepared)return DELIVERY_UNAVAILABLE;
        if(prepared.kind==='EXISTS')return 'Este carrinho já gerou um pedido. Nenhum pedido adicional foi criado. Solicite um atendente para consultar ou alterar o pedido.';
        const expected=prepared.delivery;
        const creationRequest={...keys,fingerprint:cartFingerprint(['whatsapp-delivery-cash-v1',expected.draft.code,expected.draft.fingerprint,expected.draft.scopeFingerprint,expected.draft.ciphertext,command.name])};
        const order=await createOrderService.execute({
          creationRequest,restaurantId,userRestaurantId:restaurantId,type:OrderType.DELIVERY,
          payOnDelivery:true,payOnDeliveryMethod:PaymentMethod.DINHEIRO,
          customerName:command.name,customerPhone:inbound.jid.split('@')[0],...expected.address,
          items:expected.state.lines.map(({productId,quantity,configurationVersion,ingredientIds,optionIds,optionQuantities,removedCompositionItemIds,portions,comboSelections})=>
            ({productId,quantity,configurationVersion,ingredientIds,optionIds,optionQuantities,removedCompositionItemIds,portions,comboSelections})),
        },async(db,pricing)=>{
          if(!restaurantWhatsappAiDeliveryEnabled()||!(await restaurantAccessService.evaluate(restaurantId,db))?.allowed||
              !await connectionStillActive(db,restaurantId,binding))throw new OrderRequestError('Checkout indisponível.');
          const session=await lockSession(db,identity);
          if(!session||session.expired||session.activeEventKey!==eventKey||session.phase==='HUMAN_HANDOFF'||
              await hasUnresolvedWhatsappPix(db,restaurantId,keys.actor)||
              !await validateAndConsumeWhatsappDelivery(db,identity,expected,pricing))throw new OrderRequestError('Cotação de entrega desatualizada.');
        });
        if(order.restaurantId!==restaurantId||order.type!==OrderType.DELIVERY||order.paid||
            Math.round(Number(order.total)*100)!==expected.draft.totalCents)return PICKUP_CHECKOUT_FAILED;
        return 'Pedido de delivery registrado. Total com frete: '+Number(order.total).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})+
          '. Pagamento em dinheiro na entrega. Nenhum pagamento foi confirmado. Para alterar o pedido, solicite um atendente.';
      }catch{return PICKUP_CHECKOUT_FAILED;}
    },
    async checkoutPickup():Promise<string> {
      if (!restaurantWhatsappAiCheckoutEnabled()) return PICKUP_CHECKOUT_DISABLED;
      if (inbound.kind !== 'TEXT' || result.phase === 'HUMAN_HANDOFF') return PICKUP_CHECKOUT_HELP;
      const command = friendlyResolution?.kind==='PICKUP_CASH'?friendlyResolution.command:parsePickupCheckoutCommand(inbound.text);
      if (!command) return PICKUP_CHECKOUT_HELP;
      const keys = pickupCheckoutKeys(conversationKey, command.token);
      const prepared = await withActiveClaim(async (db, session) => {
        if (session.phase === 'HUMAN_HANDOFF') return null;
        const existing = await db.order.findFirst({
          where:{restaurantId,creationActor:keys.actor,creationRequestKey:keys.key},
          select:{id:true},
        });
        if (existing) return {kind:'EXISTS'} as const;
        if(await hasUnresolvedWhatsappPix(db,restaurantId,keys.actor))return null;
        const state = await readConfirmedPickupCart(db,identity,command.token);
        return state ? {kind:'CART',state} as const : null;
      });
      if (!prepared) return PICKUP_CHECKOUT_FAILED;
      if (prepared.kind === 'EXISTS') return 'Este carrinho já gerou um pedido. Nenhum pedido adicional foi criado. Solicite um atendente para consultar ou alterar o pedido.';
      const state = prepared.state;
      const creationRequest = pickupCheckoutContext(conversationKey,state,command.name);
      try {
        const order = await createOrderService.execute({
          creationRequest, restaurantId, userRestaurantId:restaurantId,
          type:OrderType.RETIRADA, payOnDeliveryMethod:PaymentMethod.DINHEIRO,
          customerName:command.name, customerPhone:inbound.jid.split('@')[0],
          items:state.lines.map(({productId,quantity,configurationVersion,ingredientIds,optionIds,optionQuantities,removedCompositionItemIds,portions,comboSelections})=>
            ({productId,quantity,configurationVersion,ingredientIds,optionIds,optionQuantities,removedCompositionItemIds,portions,comboSelections})),
        }, async (db,pricing) => {
          if (!restaurantWhatsappAiCheckoutEnabled() || !(await restaurantAccessService.evaluate(restaurantId,db))?.allowed ||
              !await connectionStillActive(db,restaurantId,binding)) throw new OrderRequestError('Checkout indisponível.');
          const session = await lockSession(db,identity);
          if (!session || session.expired || session.activeEventKey !== eventKey || session.phase === 'HUMAN_HANDOFF' ||
              await hasUnresolvedWhatsappPix(db,restaurantId,keys.actor)||
              !await validateAndConsumeConfirmedPickupCart(db,identity,state,pricing))
            throw new OrderRequestError('Cotação desatualizada.');
        });
        if (order.restaurantId !== restaurantId || order.type !== OrderType.RETIRADA || order.paid ||
            Math.round(Number(order.total)*100)!==state.quote?.totalCents) return PICKUP_CHECKOUT_FAILED;
        return 'Pedido de retirada registrado. Total: '+Number(order.total).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})+
          '. Pagamento em dinheiro no local. Nenhum pagamento foi confirmado. Para alterar o pedido, solicite um atendente.';
      } catch {
        // Never surface database/provider errors or retry with another revision.
        return PICKUP_CHECKOUT_FAILED;
      }
    },
    async applyCart(command: CartCommand) {
      if(inbound.kind==='AUDIO'&&advancedAudioEnabled())return null;
      // Commands are parsed from the exact customer text (or settled audio transcript).
      // Never use model-supplied commands or identity.
      return withActiveClaim(async (db, session) => {
        if (session.phase === 'HUMAN_HANDOFF') return null;
        if (inbound.kind === 'TEXT' && JSON.stringify(parseCartCommand(inbound.text)) !== JSON.stringify(command)) return null;
        if (inbound.kind === 'AUDIO') {
          if (!restaurantWhatsappAudioEnabled() || !session.audioConsented) return null;
          const [audio] = await db.$queryRaw<Array<{ status: string }>>`
            SELECT "status" FROM "RestaurantWhatsappAiReservation"
            WHERE "restaurantId" = ${restaurantId} AND "eventKey" = ${audioIdentity.eventKey}
          `;
          if (audio?.status !== 'SETTLED') return null;
        }
        return applyRestaurantWhatsappAiCart(db,identity,command);
      });
    },
    async proposeNaturalCart(prepared: NonNullable<Awaited<ReturnType<typeof prepareRestaurantWhatsappAiCatalog>>>, batch?:NaturalCartBatch):Promise<string|null> {
      if(!naturalCartEnabled()||!restaurantWhatsappAiFriendlyEnabled()||inbound.kind!=='TEXT'||prepared!==preparedCatalog)return null;
      if(batch&&(batch.lastText!==inbound.text||batch.snapshot!==prepared.snapshot))return FRIENDLY_STALE;
      const selection=parseNaturalCartSelection(batch?.text??inbound.text,prepared.catalog);
      if(!selection)return null;
      const entries=prepared.resolveSimpleSelection(JSON.stringify({kind:'QUOTE_PICKUP',items:selection.items}));
      if(!entries)return FRIENDLY_STALE;
      return withActiveClaim(async(db,session)=>{
        if(session.phase==='HUMAN_HANDOFF')return null;
        const lines=await makeRestaurantWhatsappAiSimpleLines(db,restaurantId,entries);
        return lines?applyRestaurantWhatsappAiCart(db,identity,{kind:'PROPOSE',lines,extendPending:selection.continuation},true):FRIENDLY_STALE;
      });
    },
    async proposeCart(raw: unknown, prepared: NonNullable<Awaited<ReturnType<typeof prepareRestaurantWhatsappAiCatalog>>>) {
      if(inbound.kind==='AUDIO'&&advancedAudioEnabled())return null;
      // Bind the proposal to the authenticated claim's own fresh catalog,
      // not an externally supplied ID or model-supplied reference mapping.
      if (prepared !== preparedCatalog) return null;
      const entries = prepared.resolveSimpleSelection(raw);
      if (!entries) return null;
      return withActiveClaim(async (db, session) => {
        if (session.phase === 'HUMAN_HANDOFF') return null;
        const [settled] = await db.$queryRaw<Array<{ status: string }>>`
          SELECT "status" FROM "RestaurantWhatsappAiReservation"
          WHERE "restaurantId" = ${restaurantId} AND "eventKey" = ${eventKey}
        `;
        if (settled?.status !== 'SETTLED') return null;
        const lines = await makeRestaurantWhatsappAiSimpleLines(db,restaurantId,entries);
        return lines ? applyRestaurantWhatsappAiCart(db,identity,{kind:'PROPOSE',lines,
          ...(naturalCartEnabled()&&restaurantWhatsappAiFriendlyEnabled()?{extendPending:false}:{})},restaurantWhatsappAiFriendlyEnabled()) : null;
      });
    },
    async prepareCatalog() {
      preparedCatalog = await prepareRestaurantWhatsappAiCatalog(binding, restaurantId);
      return preparedCatalog;
    },
    async canRespond() {
      if (await authorizeRestaurantWhatsappAiConnection(binding) !== restaurantId) return false;
      return withTenantDbContext(restaurantId, async (db) => {
        if (!await connectionStillActive(db, restaurantId, binding)) return false;
        const session = await lockSession(db, identity);
        return Boolean(session && !session.expired && session.activeEventKey === eventKey);
      });
    },
    async updateAudioConsent() {
      const command = inbound.kind === 'TEXT' ? audioConsentCommand(inbound.text) : null;
      if (!command || (command === 'GRANT' && !restaurantWhatsappAudioEnabled())) return null;
      return withActiveClaim(async (db, session) => {
        if (command === 'GRANT' && session.phase === 'HUMAN_HANDOFF') return null;
        const minutes = command === 'GRANT' ? AUDIO_CONSENT_MINUTES : 0;
        await db.$executeRaw`
          UPDATE "RestaurantWhatsappAiConversation" SET "audioConsentUntil" =
            CASE WHEN ${minutes} > 0 THEN CURRENT_TIMESTAMP + ${minutes} * INTERVAL '1 minute' ELSE NULL END
          WHERE "restaurantId" = ${restaurantId} AND "conversationKey" = ${conversationKey}
        `;
        return command;
      });
    },
    canUseAudio,
    async loadAudio() {
      if (!await canUseAudio()) return null;
      return fetchTenantEvolutionAiAudio({
        restaurantId, instanceName: binding.instanceName, webhookToken: binding.webhookToken,
        messageId: inbound.messageId, jid: inbound.jid,
      });
    },
    async reserveAudio() {
      if (!await canUseAudio()) return null;
      const reserved = await withActiveClaim(async (db, session) => {
        if (!restaurantWhatsappAudioEnabled() || !session.audioConsented || session.phase === 'HUMAN_HANDOFF') return false;
        return reserveRestaurantWhatsappAiAudio(db, audioIdentity);
      });
      if (!reserved) return null;
      return {
        settle: (seconds: number) => settleRestaurantWhatsappAiAudio(audioIdentity, seconds),
        markUncertain: () => settleRestaurantWhatsappAiAudio(audioIdentity, null),
      };
    },
    async reserveText() {
      if(inbound.kind==='AUDIO'&&advancedAudioEnabled())return null;
      if (result.phase === 'HUMAN_HANDOFF' ||
          await authorizeRestaurantWhatsappAiConnection(binding) !== restaurantId) return null;
      const reserved = await withTenantDbContext(restaurantId, async (db) => {
        if (!await connectionStillActive(db, restaurantId, binding)) return false;
        const session = await lockSession(db, identity);
        if (!session || session.expired || session.activeEventKey !== eventKey ||
            session.phase === 'HUMAN_HANDOFF') return false;
        if (inbound.kind === 'AUDIO') {
          if (!restaurantWhatsappAudioEnabled() || !session.audioConsented) return false;
          const [audio] = await db.$queryRaw<Array<{ status: string }>>`
            SELECT "status" FROM "RestaurantWhatsappAiReservation"
            WHERE "restaurantId" = ${restaurantId} AND "eventKey" = ${audioIdentity.eventKey}
          `;
          if (audio?.status !== 'SETTLED') return false;
        }
        return reserveRestaurantWhatsappAiText(db, identity);
      });
      if (!reserved) return null;
      return {
        settle: (usage: { inputTokens: number; outputTokens: number }) => settleRestaurantWhatsappAiText(identity, usage),
        markUncertain: () => settleRestaurantWhatsappAiText(identity, null),
      };
    },
    async finish(phase: ConversationPhase) {
      if (!isConversationPhase(phase)) return false;
      return withTenantDbContext(restaurantId, async (db) => {
        const session = await lockSession(db, identity);
        if (!session || session.activeEventKey !== eventKey ||
            (session.phase === 'HUMAN_HANDOFF' && phase !== 'HUMAN_HANDOFF')) return false;
        const holds = await db.$queryRaw<Array<{ status: string }>>`
          SELECT "status" FROM "RestaurantWhatsappAiReservation"
          WHERE "restaurantId" = ${restaurantId} AND "eventKey" IN (${eventKey}, ${audioIdentity.eventKey})
        `;
        if (holds.some(hold => hold.status === 'HELD' || (hold.status === 'UNCERTAIN' && phase !== 'HUMAN_HANDOFF'))) return false;
        const completed = await db.$executeRaw`
          UPDATE "RestaurantWhatsappAiInbound" SET "status" = 'DONE', "completedAt" = CURRENT_TIMESTAMP
          WHERE "restaurantId" = ${restaurantId} AND "eventKey" = ${eventKey}
            AND "conversationKey" = ${conversationKey} AND "status" = 'PROCESSING'
        `;
        if (completed !== 1) throw new Error('Inconsistent WhatsApp AI conversation claim.');
        if (phase === 'HUMAN_HANDOFF') await clearRestaurantWhatsappAiCart(db,identity);
        await db.$executeRaw`
          UPDATE "RestaurantWhatsappAiConversation" SET "activeEventKey" = NULL, "phase" = ${phase},
            "audioConsentUntil" = CASE WHEN ${phase} = 'HUMAN_HANDOFF' THEN NULL ELSE "audioConsentUntil" END,
            "updatedAt" = CURRENT_TIMESTAMP,
            "expiresAt" = CURRENT_TIMESTAMP + ${CONVERSATION_IDLE_MINUTES} * INTERVAL '1 minute'
          WHERE "restaurantId" = ${restaurantId} AND "conversationKey" = ${conversationKey}
        `;
        return true;
      });
    },
  };
  return capability;
}

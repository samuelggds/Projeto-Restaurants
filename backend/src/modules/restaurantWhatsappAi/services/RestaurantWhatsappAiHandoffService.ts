import { withTenantDbContext,type TenantDbClient } from '../../../database/tenantDbContext.js';
import { normalizeHandoffPhone,whatsappContactKey,allowsContactInbound,type ConversationMode } from '../domain/restaurantWhatsappAiHandoffPolicy.js';
import { restaurantWhatsappAiTransportEnabled } from '../domain/restaurantWhatsappAiTransportPolicy.js';

type Control={mode:ConversationMode;changedAt:Date};
type ContactStatus={mode:ConversationMode;busy:boolean};
export async function lockWhatsappTransport(db:TenantDbClient,restaurantId:number){
  await db.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'restaurant-whatsapp-ai-transport:'+restaurantId},0))::text`;
}
async function readControl(db:TenantDbClient,restaurantId:number,contactKey:string){
  const [row]=await db.$queryRaw<Control[]>`SELECT "mode","changedAt" FROM "RestaurantWhatsappAiContactControl"
    WHERE "restaurantId"=${restaurantId} AND "contactKey"=${contactKey}`;
  return row;
}
export async function whatsappContactAllowsInbound(db:TenantDbClient,restaurantId:number,contactKey:string,timestamp:number){
  return allowsContactInbound(await readControl(db,restaurantId,contactKey),timestamp);
}
export async function whatsappContactMaySend(restaurantId:number,jid:string){
  const key=whatsappContactKey(restaurantId,jid);
  if(!key)return false;
  return withTenantDbContext(restaurantId,async db=>(await readControl(db,restaurantId,key))?.mode!=='MANUAL');
}
function keyFor(restaurantId:number,phone:unknown){
  const normalized=normalizeHandoffPhone(phone);
  return normalized?whatsappContactKey(restaurantId,normalized+'@s.whatsapp.net'):null;
}
export async function readWhatsappContactStatus(db:TenantDbClient,restaurantId:number,contactKey:string):Promise<ContactStatus>{
  const control=await readControl(db,restaurantId,contactKey);
  const [row]=await db.$queryRaw<Array<{manual:boolean;busy:boolean}>>`
    SELECT EXISTS(SELECT 1 FROM "RestaurantWhatsappAiConversation" WHERE "restaurantId"=${restaurantId}
      AND "contactKey"=${contactKey} AND "phase"='HUMAN_HANDOFF') AS manual,
      (EXISTS(SELECT 1 FROM "RestaurantWhatsappAiConversation" WHERE "restaurantId"=${restaurantId}
        AND "contactKey"=${contactKey} AND "activeEventKey" IS NOT NULL)
      OR EXISTS(SELECT 1 FROM "RestaurantWhatsappAiTransport" WHERE "restaurantId"=${restaurantId}
        AND ("contactKey"=${contactKey} OR "contactKey" IS NULL) AND "status"='PROCESSING')
      OR EXISTS(SELECT 1 FROM "RestaurantWhatsappAiInboxMessage" WHERE "restaurantId"=${restaurantId}
        AND "contactKey"=${contactKey} AND "status"='PROCESSING' AND "createdAt">CURRENT_TIMESTAMP-INTERVAL '2 minutes')) AS busy`;
  return {mode:control?.mode==='MANUAL'||row?.manual?'MANUAL':'AI',busy:row?.busy===true};
}
export async function readWhatsappConversationMode(restaurantId:number,phone:unknown){
  const key=keyFor(restaurantId,phone);
  if(!key)return null;
  if(!restaurantWhatsappAiTransportEnabled(restaurantId))return {available:false} as const;
  return withTenantDbContext(restaurantId,async db=>{
    await lockWhatsappTransport(db,restaurantId);
    return {available:true,...await readWhatsappContactStatus(db,restaurantId,key)} as const;
  });
}
export async function setWhatsappConversationMode(input:{restaurantId:number;actorId:number;phone:unknown;mode:ConversationMode;expectedMode:ConversationMode}){
  const {restaurantId,actorId,mode,expectedMode}=input;
  const key=keyFor(restaurantId,input.phone);
  if(!key||!Number.isSafeInteger(actorId)||actorId<=0||
    !['AI','MANUAL'].includes(mode)||!['AI','MANUAL'].includes(expectedMode))return {result:'INVALID'} as const;
  if(!restaurantWhatsappAiTransportEnabled(restaurantId))return {result:'UNAVAILABLE'} as const;
  return withTenantDbContext(restaurantId,async db=>{
    await lockWhatsappTransport(db,restaurantId);
    // Lock sessions before examining in-flight operations. Active claims are
    // never revoked halfway through order creation or an external call.
    await db.$queryRaw`SELECT "conversationKey" FROM "RestaurantWhatsappAiConversation"
      WHERE "restaurantId"=${restaurantId} AND "contactKey"=${key} ORDER BY "conversationKey" FOR UPDATE`;
    const current=await readWhatsappContactStatus(db,restaurantId,key);
    if(current.mode!==expectedMode||current.busy)return {result:'CONFLICT',...current} as const;
    if(current.mode===mode)return {result:'OK',available:true,...current} as const;
    await db.$executeRaw`INSERT INTO "RestaurantWhatsappAiContactControl" ("restaurantId","contactKey","mode")
      VALUES (${restaurantId},${key},${mode}) ON CONFLICT ("restaurantId","contactKey") DO UPDATE
      SET "mode"=EXCLUDED."mode","changedAt"=CURRENT_TIMESTAMP`;
    await db.$executeRaw`UPDATE "RestaurantWhatsappAiTransport" SET "status"='DISCARDED',"payload"=NULL
      WHERE "restaurantId"=${restaurantId} AND "contactKey"=${key} AND "status"='PENDING'`;
    await db.$executeRaw`DELETE FROM "RestaurantWhatsappAiCart" WHERE "restaurantId"=${restaurantId}
      AND "conversationKey" IN (SELECT "conversationKey" FROM "RestaurantWhatsappAiConversation"
        WHERE "restaurantId"=${restaurantId} AND "contactKey"=${key})`;
    await db.$executeRaw`UPDATE "RestaurantWhatsappAiConversation"
      SET "phase"=${mode==='MANUAL'?'HUMAN_HANDOFF':'AWAITING_ORDER'},"audioConsentUntil"=NULL,
        "expiresAt"=CURRENT_TIMESTAMP,"updatedAt"=CURRENT_TIMESTAMP
      WHERE "restaurantId"=${restaurantId} AND "contactKey"=${key} AND "activeEventKey" IS NULL`;
    await db.auditLog.create({data:{restaurantId,userId:actorId,userRole:'ADMIN',action:'WHATSAPP_AI_CONVERSATION_MODE_CHANGED',
      resource:'WhatsappAiContact:'+key,metadata:{from:current.mode,to:mode}}});
    return {result:'OK',available:true,mode,busy:false} as const;
  });
}

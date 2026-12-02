import { createHash } from 'node:crypto';
import { withTenantDbContext,type TenantDbClient } from '../../../database/tenantDbContext.js';
import restaurantAccessService from '../../billing/services/RestaurantAccessService.js';
import { encryptCredential,decryptCredential,isEncryptedCredential } from '../../restaurantSettings/security/credentialEncryption.js';
import { whatsappContactKey } from '../domain/restaurantWhatsappAiHandoffPolicy.js';
import { parseRestaurantWhatsappAiInbound } from '../domain/restaurantWhatsappAiSessionPolicy.js';
import { inboxBindingKey,inboxMessageKey,inboxPreview,validateInboxManualText,whatsappInboxEnabled } from '../domain/restaurantWhatsappAiInboxPolicy.js';
import { lockWhatsappTransport,readWhatsappContactStatus } from './RestaurantWhatsappAiHandoffService.js';
import type { ConnectionInput } from './RestaurantWhatsappAiCatalogService.js';

type Inbound=NonNullable<ReturnType<typeof parseRestaurantWhatsappAiInbound>>;
type Direction='CUSTOMER'|'AI'|'MANUAL';
type Status='RECEIVED'|'ACCEPTED'|'PROCESSING'|'UNCERTAIN'|'NOT_SENT';
type Row={messageKey:string;contactKey:string;connectionKey:string;direction:Direction;status:Status;contactCiphertext:string;previewCiphertext:string;createdAt:Date};
type Scope={restaurantId:number;connectionKey:string;contactKey:string;messageKey:string};
const keyPattern=/^[a-f0-9]{64}$/u;
const uuidPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const aad=(s:Scope,field:'contact'|'preview')=>JSON.stringify(['whatsapp-inbox-v1',s.restaurantId,s.connectionKey,s.contactKey,s.messageKey,field]);

async function currentBinding(db:TenantDbClient,restaurantId:number){
  const preferences=await db.restaurantSettings.findUnique({where:{restaurantId},select:{whatsappEnabled:true}});
  if(!preferences?.whatsappEnabled)return null;
  const [connection]=await db.$queryRaw<Array<{externalInstanceId:string;webhookSecretHash:string}>>`
    SELECT "externalInstanceId","webhookSecretHash" FROM "RestaurantWhatsappConnection"
    WHERE "restaurantId"=${restaurantId} AND "provider"='EVOLUTION' AND "status"='CONNECTED' LIMIT 1`;
  if(!connection)return null;
  return inboxBindingKey(connection.externalInstanceId,connection.webhookSecretHash);
}
async function available(restaurantId:number){
  return whatsappInboxEnabled(restaurantId)&&(await restaurantAccessService.evaluate(restaurantId))?.allowed===true;
}
function bindingFromInput(binding:ConnectionInput){
  return inboxBindingKey(binding.instanceName,createHash('sha256').update(binding.webhookToken).digest('hex'));
}
function readEncrypted(s:Scope,field:'contact'|'preview',cipher:string){
  try{return isEncryptedCredential(cipher)?decryptCredential(cipher,aad(s,field)):null;}catch{return null;}
}
function decodeContact(restaurantId:number,row:Row){
  const jid=readEncrypted({...row,restaurantId},'contact',row.contactCiphertext);
  return jid&&whatsappContactKey(restaurantId,jid)===row.contactKey?jid:null;
}
function publicMessage(restaurantId:number,row:Row){
  return {id:row.messageKey,direction:row.direction,status:row.status,
    text:readEncrypted({...row,restaurantId},'preview',row.previewCiphertext)??'[Conteúdo indisponível]',
    createdAt:row.createdAt.toISOString()};
}
async function insert(db:TenantDbClient,scope:Scope,jid:string,text:string,direction:Direction,status:Status){
  const contact=encryptCredential(jid,aad(scope,'contact')),preview=encryptCredential(text,aad(scope,'preview'));
  if(!contact||!preview||!isEncryptedCredential(contact)||!isEncryptedCredential(preview))return false;
  return (await db.$executeRaw`
    INSERT INTO "RestaurantWhatsappAiInboxMessage" ("restaurantId","messageKey","contactKey","connectionKey",
      "direction","status","contactCiphertext","previewCiphertext")
    VALUES (${scope.restaurantId},${scope.messageKey},${scope.contactKey},${scope.connectionKey},${direction},${status},${contact},${preview})
    ON CONFLICT ("restaurantId","messageKey") DO NOTHING`)>0;
}
export async function pruneWhatsappInbox(db:TenantDbClient,restaurantId:number){
  await db.$executeRaw`UPDATE "RestaurantWhatsappAiInboxMessage" SET "status"='UNCERTAIN'
    WHERE "restaurantId"=${restaurantId} AND "status"='PROCESSING' AND "createdAt"<CURRENT_TIMESTAMP-INTERVAL '2 minutes'`;
  await db.$executeRaw`DELETE FROM "RestaurantWhatsappAiInboxMessage" WHERE "restaurantId"=${restaurantId}
    AND "createdAt"<CURRENT_TIMESTAMP-INTERVAL '7 days'`;
}
async function record(restaurantId:number,binding:ConnectionInput,inbound:Inbound,direction:'CUSTOMER'|'AI',text:string){
  if(!await available(restaurantId))return false;
  const contactKey=whatsappContactKey(restaurantId,inbound.jid),connectionKey=bindingFromInput(binding);
  if(!contactKey||!connectionKey)return false;
  const scope={restaurantId,contactKey,connectionKey,messageKey:inboxMessageKey(direction,connectionKey,inbound.messageId)};
  return withTenantDbContext(restaurantId,async db=>{
    await lockWhatsappTransport(db,restaurantId);
    if(await currentBinding(db,restaurantId)!==connectionKey)return false;
    return insert(db,scope,inbound.jid,text,direction,direction==='CUSTOMER'?'RECEIVED':'ACCEPTED');
  });
}
export async function recordWhatsappInboxInbound(restaurantId:number,binding:ConnectionInput,body:unknown){
  const inbound=parseRestaurantWhatsappAiInbound(body,binding.instanceName,Math.floor(Date.now()/1000));
  return inbound?record(restaurantId,binding,inbound,'CUSTOMER',inboxPreview(inbound.text,inbound.kind)):false;
}
export async function recordWhatsappInboxReply(restaurantId:number,binding:ConnectionInput,inbound:Inbound,text:string){
  return record(restaurantId,binding,inbound,'AI',inboxPreview(text));
}
export async function listWhatsappInboxContacts(restaurantId:number){
  if(!await available(restaurantId))return {available:false,contacts:[]} as const;
  return withTenantDbContext(restaurantId,async db=>{
    const connectionKey=await currentBinding(db,restaurantId);
    if(!connectionKey)return {available:false,contacts:[]} as const;
    const rows=await db.$queryRaw<Row[]>`
      SELECT * FROM (SELECT DISTINCT ON ("contactKey") * FROM "RestaurantWhatsappAiInboxMessage"
        WHERE "restaurantId"=${restaurantId} AND "connectionKey"=${connectionKey}
        AND "createdAt">CURRENT_TIMESTAMP-INTERVAL '7 days'
        ORDER BY "contactKey","createdAt" DESC,"messageKey" DESC) recent
      ORDER BY "createdAt" DESC,"messageKey" DESC LIMIT 50`;
    const contacts=[];
    for(const row of rows){
      const jid=decodeContact(restaurantId,row);
      if(!jid)continue;
      const state=await readWhatsappContactStatus(db,restaurantId,row.contactKey);
      contacts.push({id:row.contactKey,phone:jid.split('@')[0],...state,last:publicMessage(restaurantId,row)});
    }
    return {available:true,contacts} as const;
  });
}
async function recentContact(db:TenantDbClient,restaurantId:number,connectionKey:string,contactKey:string){
  const [row]=await db.$queryRaw<Row[]>`SELECT * FROM "RestaurantWhatsappAiInboxMessage"
    WHERE "restaurantId"=${restaurantId} AND "connectionKey"=${connectionKey} AND "contactKey"=${contactKey}
      AND "direction"='CUSTOMER' AND "createdAt">CURRENT_TIMESTAMP-INTERVAL '7 days'
    ORDER BY "createdAt" DESC LIMIT 1`;
  return row?decodeContact(restaurantId,row):null;
}
export async function readWhatsappInboxHistory(restaurantId:number,contactKey:string){
  if(!keyPattern.test(contactKey)||!await available(restaurantId))return null;
  return withTenantDbContext(restaurantId,async db=>{
    const connectionKey=await currentBinding(db,restaurantId);
    if(!connectionKey||!await recentContact(db,restaurantId,connectionKey,contactKey))return null;
    const rows=await db.$queryRaw<Row[]>`SELECT * FROM "RestaurantWhatsappAiInboxMessage"
      WHERE "restaurantId"=${restaurantId} AND "connectionKey"=${connectionKey} AND "contactKey"=${contactKey}
      AND "createdAt">CURRENT_TIMESTAMP-INTERVAL '7 days'
      ORDER BY "createdAt" DESC,"messageKey" DESC LIMIT 100`;
    return {...await readWhatsappContactStatus(db,restaurantId,contactKey),messages:rows.reverse().map(row=>publicMessage(restaurantId,row))};
  });
}
export async function authorizeWhatsappInboxDispatch(restaurantId:number,connectionKey:string,jid:string,messageKey:string){
  if(!await available(restaurantId))return false;
  const contactKey=whatsappContactKey(restaurantId,jid);
  if(!contactKey)return false;
  return withTenantDbContext(restaurantId,async db=>{
    await lockWhatsappTransport(db,restaurantId);
    if(await currentBinding(db,restaurantId)!==connectionKey||
      (await readWhatsappContactStatus(db,restaurantId,contactKey)).mode!=='MANUAL')return false;
    const [row]=await db.$queryRaw<Array<{active:boolean}>>`SELECT EXISTS(SELECT 1 FROM "RestaurantWhatsappAiInboxMessage"
      WHERE "restaurantId"=${restaurantId} AND "connectionKey"=${connectionKey} AND "contactKey"=${contactKey}
      AND "messageKey"=${messageKey} AND "direction"='MANUAL' AND "status"='PROCESSING'
      AND "createdAt">CURRENT_TIMESTAMP-INTERVAL '30 seconds') AS active`;
    return row?.active===true;
  });
}
type SendInput={restaurantId:number;actorId:number;contactKey:string;requestId:string;text:string};
type SendResult={result:'UNAVAILABLE'|'NOT_FOUND'|'CONFLICT'|'LIMIT'|'INVALID'}|{result:'OK';status:Status};
type Sender=(input:{restaurantId:number;connectionKey:string;jid:string;messageKey:string;message:string})=>Promise<boolean>;
const dispatch:Sender=async input=>{
  const {sendTenantEvolutionInboxText}=await import('../../../services/evolutionTenantWhatsapp.js');
  return sendTenantEvolutionInboxText(input);
};
export async function submitWhatsappInboxReply(input:SendInput,send:Sender=dispatch):Promise<SendResult>{
  const {restaurantId,actorId,contactKey,requestId}=input;
  const text=validateInboxManualText(input.text);
  if(!text||!keyPattern.test(contactKey)||!uuidPattern.test(requestId)||!Number.isSafeInteger(actorId)||actorId<=0)return {result:'INVALID'};
  if(!await available(restaurantId))return {result:'UNAVAILABLE'};
  const prepared=await withTenantDbContext(restaurantId,async db=>{
    await lockWhatsappTransport(db,restaurantId);
    const connectionKey=await currentBinding(db,restaurantId);
    if(!connectionKey)return {result:'UNAVAILABLE'} as const;
    const jid=await recentContact(db,restaurantId,connectionKey,contactKey);
    if(!jid)return {result:'NOT_FOUND'} as const;
    const messageKey=inboxMessageKey('MANUAL','tenant:'+restaurantId,requestId);
    const [prior]=await db.$queryRaw<Row[]>`SELECT * FROM "RestaurantWhatsappAiInboxMessage"
      WHERE "restaurantId"=${restaurantId} AND "messageKey"=${messageKey}`;
    if(prior)return prior.contactKey===contactKey&&prior.connectionKey===connectionKey
      ?{result:'OK',status:prior.status} as const:{result:'CONFLICT'} as const;
    const state=await readWhatsappContactStatus(db,restaurantId,contactKey);
    if(state.mode!=='MANUAL'||state.busy)return {result:'CONFLICT'} as const;
    const [rate]=await db.$queryRaw<Array<{count:bigint}>>`SELECT COUNT(*) AS count FROM "RestaurantWhatsappAiInboxMessage"
      WHERE "restaurantId"=${restaurantId} AND "direction"='MANUAL' AND "createdAt">CURRENT_TIMESTAMP-INTERVAL '1 minute'`;
    if((rate?.count??0n)>=10n)return {result:'LIMIT'} as const;
    const scope={restaurantId,contactKey,connectionKey,messageKey};
    if(!await insert(db,scope,jid,inboxPreview(text),'MANUAL','PROCESSING'))return {result:'CONFLICT'} as const;
    await db.auditLog.create({data:{restaurantId,userId:actorId,userRole:'ADMIN',action:'WHATSAPP_INBOX_REPLY_CLAIMED',
      resource:'WhatsappAiContact:'+contactKey,metadata:{messageKey}}});
    return {result:'DISPATCH',scope,jid} as const;
  });
  if(prepared.result!=='DISPATCH')return prepared;
  let status:Status='UNCERTAIN';
  try{
    status=await send({restaurantId,connectionKey:prepared.scope.connectionKey,jid:prepared.jid,
      messageKey:prepared.scope.messageKey,message:text})?'ACCEPTED':'NOT_SENT';
  }catch{/* Uncertain provider result, no automatic resend. */}
  const saved=await withTenantDbContext(restaurantId,db=>db.$executeRaw`UPDATE "RestaurantWhatsappAiInboxMessage" SET "status"=${status}
    WHERE "restaurantId"=${restaurantId} AND "messageKey"=${prepared.scope.messageKey}
      AND "contactKey"=${contactKey} AND "connectionKey"=${prepared.scope.connectionKey} AND "status"='PROCESSING'`);
  return {result:'OK',status:saved===1?status:'UNCERTAIN'};
}

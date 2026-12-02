import { recordWhatsappInboxReply, pruneWhatsappInbox } from './RestaurantWhatsappAiInboxService.js';
import { whatsappContactKey } from '../domain/restaurantWhatsappAiHandoffPolicy.js';
import { lockWhatsappTransport, whatsappContactAllowsInbound } from './RestaurantWhatsappAiHandoffService.js';
import { naturalCartEnabled, planNaturalCartBatch, type NaturalCartBatch } from '../domain/restaurantWhatsappAiNaturalCartPolicy.js';
import prisma from '../../../config/prisma.js';
import { withTenantDbContext } from '../../../database/tenantDbContext.js';
import { decryptCredential, encryptCredential, isEncryptedCredential } from '../../restaurantSettings/security/credentialEncryption.js';
import { authorizeRestaurantWhatsappAiConnection, loadRestaurantWhatsappAiSimpleCatalog, simpleCatalogSnapshot, type ConnectionInput } from './RestaurantWhatsappAiCatalogService.js';
import { deriveRestaurantWhatsappAiKeys, parseRestaurantWhatsappAiInbound } from '../domain/restaurantWhatsappAiSessionPolicy.js';
import { MAX_CUSTOMER_TEXT_BYTES } from '../domain/restaurantWhatsappAiPolicy.js';
import { groupedPreludeCount, restaurantWhatsappAiTransportEnabled } from '../domain/restaurantWhatsappAiTransportPolicy.js';
import { interpretRestaurantWhatsappAiText } from './RestaurantWhatsappAiTextService.js';

type Inbound = NonNullable<ReturnType<typeof parseRestaurantWhatsappAiInbound>>;
type Payload = { binding: ConnectionInput; inbound: Inbound };
type QueueRow = { eventKey: string; conversationKey: string; payload: string; createdAt: Date };
const aad = (tenant: number, key: string) => `restaurant-whatsapp-ai-transport:${tenant}:${key}`;
const nowSeconds = () => Math.floor(Date.now() / 1000);

function envelope(payload: Payload) {
  const { binding, inbound } = payload;
  return { event: 'messages.upsert', instance: binding.instanceName,
    data: { key: { id: inbound.messageId, remoteJid: inbound.jid, fromMe: false },
      messageTimestamp: inbound.timestamp,
      message: inbound.kind === 'AUDIO' ? { audioMessage: { present: true } } : { conversation: inbound.text } } };
}

export async function queueRestaurantWhatsappAiInbound(restaurantId: number, binding: ConnectionInput, body: unknown): Promise<boolean> {
  if (!restaurantWhatsappAiTransportEnabled(restaurantId) ||
      await authorizeRestaurantWhatsappAiConnection(binding) !== restaurantId) return false;
  const inbound = parseRestaurantWhatsappAiInbound(body, binding.instanceName, nowSeconds());
  if (!inbound || (inbound.text && Buffer.byteLength(inbound.text, 'utf8') > MAX_CUSTOMER_TEXT_BYTES)) return false;
  const keys = deriveRestaurantWhatsappAiKeys({ restaurantId, instance: binding.instanceName,
    webhookToken: binding.webhookToken, jid: inbound.jid, messageId: inbound.messageId });
  const contactKey=whatsappContactKey(restaurantId,inbound.jid);
  if (!keys||!contactKey) return false;
  const payload = encryptCredential(JSON.stringify({ binding, inbound }), aad(restaurantId, keys.eventKey));
  if (!payload || !isEncryptedCredential(payload)) return false;
  return withTenantDbContext(restaurantId, async db => {
    await lockWhatsappTransport(db,restaurantId);
    const settings = await db.restaurantSettings.findUnique({ where: { restaurantId }, select: { whatsappAiEnabled: true, whatsappEnabled: true } });
    if (!settings?.whatsappAiEnabled || !settings.whatsappEnabled) return false;
    const allowed=await whatsappContactAllowsInbound(db,restaurantId,contactKey,inbound.timestamp);
    const inserted = await db.$executeRaw`
      INSERT INTO "RestaurantWhatsappAiTransport" ("restaurantId","eventKey","conversationKey","contactKey","messageAt","payload","status")
      VALUES (${restaurantId},${keys.eventKey},${keys.conversationKey},${contactKey},${BigInt(inbound.timestamp)},
        ${allowed?payload:null},${allowed?'PENDING':'DISCARDED'})
      ON CONFLICT ("restaurantId","eventKey") DO NOTHING`;
    return allowed&&inserted === 1;
  });
}

function decode(restaurantId: number, row: QueueRow): Payload | null {
  try {
    if (!isEncryptedCredential(row.payload)) return null;
    const payload = JSON.parse(decryptCredential(row.payload, aad(restaurantId, row.eventKey)) || '') as Payload;
    const inbound = parseRestaurantWhatsappAiInbound(envelope(payload), payload.binding.instanceName, nowSeconds());
    if (!inbound) return null;
    const keys = deriveRestaurantWhatsappAiKeys({ restaurantId, instance: payload.binding.instanceName,
      webhookToken: payload.binding.webhookToken, jid: inbound.jid, messageId: inbound.messageId });
    return keys?.eventKey === row.eventKey && keys.conversationKey === row.conversationKey ? { binding: payload.binding, inbound } : null;
  } catch { return null; }
}

async function claim(restaurantId: number) {
  return withTenantDbContext(restaurantId, async db => {
    await lockWhatsappTransport(db,restaurantId);
    await pruneWhatsappInbox(db,restaurantId);
    await db.$executeRaw`UPDATE "RestaurantWhatsappAiTransport" SET "status"='DISCARDED',"payload"=NULL
      WHERE "restaurantId"=${restaurantId} AND "status"='PENDING' AND ("contactKey" IS NULL OR "createdAt"<CURRENT_TIMESTAMP-INTERVAL '5 minutes')`;
    await db.$executeRaw`UPDATE "RestaurantWhatsappAiTransport" SET "status"='UNCERTAIN',"leaseUntil"=NULL
      WHERE "restaurantId"=${restaurantId} AND "status"='PROCESSING' AND "leaseUntil"<CURRENT_TIMESTAMP`;
    await db.$executeRaw`DELETE FROM "RestaurantWhatsappAiTransport" WHERE "restaurantId"=${restaurantId}
      AND "status" IN ('DONE','DISCARDED','UNCERTAIN') AND "createdAt"<CURRENT_TIMESTAMP-INTERVAL '24 hours'`;
    const preferences = await db.restaurantSettings.findUnique({ where:{restaurantId}, select:{whatsappEnabled:true,whatsappAiEnabled:true} });
    if (!restaurantWhatsappAiTransportEnabled(restaurantId) || !preferences?.whatsappAiEnabled || !preferences.whatsappEnabled) {
      await db.$executeRaw`UPDATE "RestaurantWhatsappAiTransport" SET "status"='DISCARDED',"payload"=NULL
        WHERE "restaurantId"=${restaurantId} AND "status"='PENDING'`;
      return null;
    }
    const [head] = await db.$queryRaw<QueueRow[]>`
      SELECT "eventKey","conversationKey","payload","createdAt" FROM "RestaurantWhatsappAiTransport" q
      WHERE q."restaurantId"=${restaurantId} AND q."status"='PENDING'
        AND q."createdAt"<=CURRENT_TIMESTAMP-INTERVAL '2 seconds'
        AND NOT EXISTS (SELECT 1 FROM "RestaurantWhatsappAiTransport" a WHERE a."restaurantId"=q."restaurantId"
          AND a."conversationKey"=q."conversationKey" AND a."status"='PROCESSING')
      ORDER BY q."createdAt",q."eventKey" LIMIT 1 FOR UPDATE`;
    if (!head) return null;
    const rows = await db.$queryRaw<QueueRow[]>`
      SELECT "eventKey","conversationKey","payload","createdAt" FROM "RestaurantWhatsappAiTransport"
      WHERE "restaurantId"=${restaurantId} AND "conversationKey"=${head.conversationKey} AND "status"='PENDING'
      ORDER BY "messageAt","createdAt","eventKey" LIMIT 5 FOR UPDATE`;
    if (!rows.length) return null;
    if (Date.now()-head.createdAt.getTime()<5000 && rows.some(row=>Date.now()-row.createdAt.getTime()<2000)) return null;
    const decoded = rows.map(row => decode(restaurantId,row));
    if (!decoded[0]) {
      await db.$executeRaw`UPDATE "RestaurantWhatsappAiTransport" SET "status"='DISCARDED',"payload"=NULL
        WHERE "restaurantId"=${restaurantId} AND "eventKey"=${rows[0].eventKey}`;
      return null;
    }
    const valid: Payload[] = [];
    for (const item of decoded) { if (!item) break; valid.push(item); }
    let count = groupedPreludeCount(valid.map(item=>item.inbound));
    let naturalBatch:NaturalCartBatch|undefined;
    if(naturalCartEnabled()&&valid.length>1){
      const catalog=await loadRestaurantWhatsappAiSimpleCatalog(db,restaurantId);
      if(catalog?.length){
        const plan=planNaturalCartBatch(valid.map((item,i)=>({...item.inbound,receivedAtMs:rows[i].createdAt.getTime()})),catalog);
        if(plan){
          count=valid.length;
          naturalBatch={...plan,snapshot:simpleCatalogSnapshot(catalog)};
        }
      }
    }
    const keys = rows.slice(0,count).map(row=>row.eventKey);
    const changed = await db.$executeRaw`UPDATE "RestaurantWhatsappAiTransport" SET "status"='PROCESSING',"payload"=NULL,
      "leaseUntil"=CURRENT_TIMESTAMP+INTERVAL '3 minutes' WHERE "restaurantId"=${restaurantId}
      AND "status"='PENDING' AND "eventKey"=ANY(${keys}::text[])`;
    if (changed!==keys.length) throw new Error('Transport claim conflict');
    return { keys, payload: valid[count-1], naturalBatch };
  });
}

export async function processRestaurantWhatsappAiTransport(restaurantId: number) {
  const batch = await claim(restaurantId);
  if (!batch) return 0;
  let status: 'DONE'|'DISCARDED'|'UNCERTAIN' = 'DISCARDED';
  try {
    const { binding, inbound } = batch.payload;
    if (restaurantWhatsappAiTransportEnabled(restaurantId) &&
        await authorizeRestaurantWhatsappAiConnection(binding)===restaurantId) {
      const result = await interpretRestaurantWhatsappAiText(binding,envelope(batch.payload),undefined,undefined,batch.naturalBatch);
      if (result.status==='REPLY') {
        const { sendTenantEvolutionAiReply } = await import('../../../services/evolutionTenantWhatsapp.js');
        const sent = await sendTenantEvolutionAiReply({restaurantId,...binding,jid:inbound.jid,message:result.body});
        status = sent ? 'DONE' : 'DISCARDED';
        if(sent) {
          try { await recordWhatsappInboxReply(restaurantId,binding,inbound,result.body); } catch { /* Never replay a send for a history failure. */ }
        }
      } else status='DONE';
    }
  } catch { status='UNCERTAIN'; }
  await withTenantDbContext(restaurantId, db=>db.$executeRaw`
    UPDATE "RestaurantWhatsappAiTransport" SET "status"=${status},"leaseUntil"=NULL
    WHERE "restaurantId"=${restaurantId} AND "status"='PROCESSING' AND "eventKey"=ANY(${batch.keys}::text[])`);
  return batch.keys.length;
}

// Bounded rotating pages include disabled tenants so expired ciphertext is purged.
// Database RLS is applied independently for each tenant; no global payload read.
export async function drainRestaurantWhatsappAiTransport(now=new Date()) {
  const count=await prisma.restaurantSettings.count();
  if (!count) return {processed:0};
  const size=10, page=Math.floor(now.getTime()/10_000)%Math.ceil(count/size);
  const tenants=await prisma.restaurantSettings.findMany({skip:page*size,take:size,orderBy:{restaurantId:'asc'},select:{restaurantId:true}});
  const results=await Promise.allSettled(tenants.map(({restaurantId})=>processRestaurantWhatsappAiTransport(restaurantId)));
  return {processed:results.reduce((sum,result)=>sum+(result.status==='fulfilled'?result.value:0),0),
    failed:results.filter(result=>result.status==='rejected').length};
}

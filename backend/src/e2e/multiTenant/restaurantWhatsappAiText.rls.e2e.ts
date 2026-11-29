import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { withTenantDbContext } from '../../database/tenantDbContext.js';
import { deriveRestaurantWhatsappAiKeys } from '../../modules/restaurantWhatsappAi/domain/restaurantWhatsappAiSessionPolicy.js';
import { claimRestaurantWhatsappAiInbound } from '../../modules/restaurantWhatsappAi/services/RestaurantWhatsappAiConversationService.js';
import { interpretRestaurantWhatsappAiText, type RestaurantWhatsappAiTextCompletion } from '../../modules/restaurantWhatsappAi/services/RestaurantWhatsappAiTextService.js';
import { prisma, runtimePrisma, resetTenantE2EDatabase, seedTenantE2EFixture } from './tenantE2EHarness.js';

test('metered text interpretation with isolated catalog and fail-closed interrupted claims', {timeout:120_000}, async () => {
  const env = {
    RESTAURANT_WHATSAPP_AI_ENABLED:'true',
    RESTAURANT_WHATSAPP_AI_PILOT_IDS:'',
    RESTAURANT_WHATSAPP_AI_IDENTITY_KEY:'12'.repeat(32),
    RESTAURANT_WHATSAPP_AI_TENANT_MONTHLY_MICROS:'4000',
    RESTAURANT_WHATSAPP_AI_PLATFORM_MONTHLY_MICROS:'8000',
  };
  const previous = Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]]));
  await resetTenantE2EDatabase();
  try {
    const fixture = await seedTenantE2EFixture();
    const a = fixture.restaurants.a.id;
    const b = fixture.restaurants.b.id;
    Object.assign(process.env,{...env,RESTAURANT_WHATSAPP_AI_PILOT_IDS:[a,b].join(',')});
    await prisma.restaurantSettings.updateMany({
      where:{restaurantId:{in:[a,b]}},data:{whatsappEnabled:true,acceptsPickup:true,isOpenForOrders:true},
    });
    const inputA = {instanceName:['gastronexa-test',a,'0123456789abcdef'].join('-'),webhookToken:'a'.repeat(64)};
    const inputB = {instanceName:['gastronexa-test',b,'fedcba9876543210'].join('-'),webhookToken:'b'.repeat(64)};
    for (const [restaurantId,input] of [[a,inputA],[b,inputB]] as const) {
      const hash = createHash('sha256').update(input.webhookToken).digest('hex');
      await prisma.$executeRaw`
        INSERT INTO "RestaurantWhatsappConnection" ("restaurantId","provider","externalInstanceId","instanceTokenCiphertext","webhookSecretHash","status")
        VALUES (${restaurantId},'EVOLUTION',${input.instanceName},'fixture-only',${hash},'CONNECTED')
      `;
    }
    const ordersBefore = await prisma.order.count();
    const phone = '5585999991234';
    const message = (instance:string,id:string,text:string,sender=phone) => ({
      event:'messages.upsert',instance,
      data:{key:{id,remoteJid:sender+'@s.whatsapp.net',fromMe:false},
        messageTimestamp:Math.floor(Date.now()/1000),message:{conversation:text}},
    });
    const calls: string[] = [];
    const fake: RestaurantWhatsappAiTextCompletion = async request => {
      calls.push(request.user);
      const decoded = JSON.parse(request.user) as {produtos:Array<{ref:number;name:string}>};
      return {raw:JSON.stringify({kind:'QUOTE_PICKUP',items:[{ref:decoded.produtos[0].ref,quantity:2}]}),
        usage:{inputTokens:100,outputTokens:20}};
    };
    assert.deepEqual(await interpretRestaurantWhatsappAiText({...inputA,webhookToken:inputB.webhookToken},
      message(inputA.instanceName,'unauthorized','Quero dois Produto A'),fake),{status:'NO_REPLY'});
    const greeting = await interpretRestaurantWhatsappAiText(inputA,message(inputA.instanceName,'hello','Ola'),fake);
    assert.equal(greeting.status,'REPLY');
    await interpretRestaurantWhatsappAiText(inputA,message(inputA.instanceName,'menu','Cardapio'),fake);
    await interpretRestaurantWhatsappAiText(inputA,message(inputA.instanceName,'missing','Quero Produto A'),fake);
    assert.equal(calls.length,0,'deterministic interactions are free of model calls');
    const [quoteA,quoteB] = await Promise.all([
      interpretRestaurantWhatsappAiText(inputA,message(inputA.instanceName,'same-id','Quero dois Produto A'),fake),
      interpretRestaurantWhatsappAiText(inputB,message(inputB.instanceName,'same-id','Quero dois Produto B protegido'),fake),
    ]);
    assert.equal(quoteA.status,'REPLY');
    assert.equal(quoteB.status,'REPLY');
    if (quoteA.status!=='REPLY'||quoteB.status!=='REPLY') throw new Error('Expected preliminary quotes');
    assert.match(quoteA.body,/50,00/u);
    assert.match(quoteB.body,/70,00/u);
    assert.equal(quoteA.body.includes(fixture.products.b.name),false);
    assert.equal(quoteB.body.includes(fixture.products.a.name),false);
    assert.equal(calls.length,2);
    assert.equal(calls.some(value=>value.includes(phone)||value.includes(inputA.webhookToken)||value.includes(inputB.webhookToken)),false);
    assert.deepEqual(await interpretRestaurantWhatsappAiText(inputA,message(inputA.instanceName,'same-id','Quero dois Produto A'),fake),{status:'NO_REPLY'});
    assert.equal(calls.length,2);
    const bad = await interpretRestaurantWhatsappAiText(inputA,message(inputA.instanceName,'bad-output','Quero dois Produto A'),
      async()=>({raw:'{"kind":"QUOTE_PICKUP","items":[{"ref":1,"quantity":2}],"paid":true}',usage:{inputTokens:100,outputTokens:20}}));
    if (bad.status!=='REPLY') throw new Error('Expected safe clarification');
    assert.equal(bad.body.includes('Total estimado'),false);
    const privateReply = await interpretRestaurantWhatsappAiText(inputB,
      message(inputB.instanceName,'pii','Quero 2 Produto B protegido, meu nome e Maria', '5585888881234'),fake);
    assert.equal(privateReply.status,'REPLY');
    assert.equal(calls.length,2,'personal data must not be forwarded');
    const [charged] = await withTenantDbContext(a,db=>db.$queryRaw<Array<{encumberedMicros:bigint}>>`
      SELECT "encumberedMicros" FROM "RestaurantWhatsappAiTenantBudget" WHERE "restaurantId" = ${a}
    `);
    assert.equal(charged.encumberedMicros,40n,'even invalid model JSON has its usage settled exactly once');

    // Simulate an interrupted, already authorized inference. A later message
    // may recover the session but must not repeat the paid call or release it.
    const interruptedPhone = '5585777771234';
    const interrupted = await claimRestaurantWhatsappAiInbound(inputA,
      message(inputA.instanceName,'expired','Quero dois Produto A',interruptedPhone));
    if (interrupted.status!=='CLAIMED') throw new Error('Expected claim');
    const held = await interrupted.reserveText();
    assert.ok(held);
    const keys = deriveRestaurantWhatsappAiKeys({restaurantId:a,instance:inputA.instanceName,
      webhookToken:inputA.webhookToken,jid:interruptedPhone+'@s.whatsapp.net',messageId:'expired'});
    assert.ok(keys);
    await withTenantDbContext(a,db=>db.$executeRaw`
      UPDATE "RestaurantWhatsappAiConversation" SET "expiresAt" = CURRENT_TIMESTAMP - INTERVAL '1 minute'
      WHERE "restaurantId" = ${a} AND "conversationKey" = ${keys.conversationKey}
    `);
    const failed = await interpretRestaurantWhatsappAiText(inputB,
      message(inputB.instanceName,'uncertain','Quero dois Produto B protegido','5585666661234'),
      async()=>{throw new Error('fixture-only timeout');});
    assert.equal(failed.status,'REPLY');
    const recovery = await claimRestaurantWhatsappAiInbound(inputA,message(inputA.instanceName,'new-after-expiry','Ola',interruptedPhone));
    if (recovery.status!=='CLAIMED') throw new Error('Expected recovered claim');
    assert.equal(recovery.phase,'HUMAN_HANDOFF');
    assert.equal(await recovery.reserveText(),null);
    assert.equal(await interrupted.finish('AWAITING_ORDER'),false);
    assert.equal(await held.settle({inputTokens:100,outputTokens:20}),false,'late result cannot release uncertain hold');
    assert.equal(await recovery.finish('HUMAN_HANDOFF'),true);
    const [reservation] = await withTenantDbContext(a,db=>db.$queryRaw<Array<{status:string;reservedMicros:bigint;chargedMicros:bigint|null}>>`
      SELECT "status","reservedMicros","chargedMicros" FROM "RestaurantWhatsappAiReservation"
      WHERE "restaurantId" = ${a} AND "eventKey" = ${keys.eventKey}
    `);
    assert.deepEqual(reservation,{status:'UNCERTAIN',reservedMicros:800n,chargedMicros:null});
    const [global] = await prisma.$queryRaw<Array<{blocked:boolean;encumberedMicros:bigint}>>`
      SELECT "blocked","encumberedMicros" FROM "RestaurantWhatsappAiPlatformBudget"
    `;
    assert.equal(global.blocked,true);
    assert.equal(global.encumberedMicros,1660n);
    assert.equal(await prisma.order.count(),ordersBefore);
  } finally {
    for (const [key,value] of Object.entries(previous)) {
      if (value===undefined) delete process.env[key];
      else process.env[key]=value;
    }
    await resetTenantE2EDatabase();
    await Promise.all([prisma.$disconnect(),runtimePrisma.$disconnect()]);
  }
});

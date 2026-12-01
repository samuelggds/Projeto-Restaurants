import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { withTenantDbContext } from '../../database/tenantDbContext.js';
import { encryptCredential } from '../../modules/restaurantSettings/security/credentialEncryption.js';
import { pcmToRestaurantWhatsappWav, AUDIO_CONSENT_ACCEPT, AUDIO_CONSENT_REVOKE } from '../../modules/restaurantWhatsappAi/domain/restaurantWhatsappAiAudioPolicy.js';
import { interpretRestaurantWhatsappAiText, type RestaurantWhatsappAiTextCompletion } from '../../modules/restaurantWhatsappAi/services/RestaurantWhatsappAiTextService.js';
import type { RestaurantWhatsappAiAudioPipeline } from '../../modules/restaurantWhatsappAi/services/RestaurantWhatsappAiAudioService.js';
import { claimRestaurantWhatsappAiInbound } from '../../modules/restaurantWhatsappAi/services/RestaurantWhatsappAiConversationService.js';
import { prisma, runtimePrisma, resetTenantE2EDatabase, seedTenantE2EFixture } from './tenantE2EHarness.js';

test('audio consent, provider media isolation, metering, deduplication and revocation', {timeout:120_000}, async () => {
  const env = {
    RESTAURANT_WHATSAPP_AI_ENABLED:'true',
    RESTAURANT_WHATSAPP_AI_AUDIO_ENABLED:'true',
    RESTAURANT_WHATSAPP_AI_PILOT_IDS:'',
    RESTAURANT_WHATSAPP_AI_IDENTITY_KEY:'12'.repeat(32),
    RESTAURANT_WHATSAPP_AI_TENANT_MONTHLY_MICROS:'6000',
    RESTAURANT_WHATSAPP_AI_PLATFORM_MONTHLY_MICROS:'12000',
    EVOLUTION_TENANT_API_URL:'https://evolution.example.test',
  };
  const previous = Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]]));
  const originalFetch = globalThis.fetch;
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
    const instanceKeys = new Map([[inputA.instanceName,'fixture-a-only'],[inputB.instanceName,'fixture-b-only']]);
    for (const [restaurantId,input] of [[a,inputA],[b,inputB]] as const) {
      const hash = createHash('sha256').update(input.webhookToken).digest('hex');
      const encrypted = encryptCredential(instanceKeys.get(input.instanceName), 'restaurant-whatsapp-connection:evolution:' + restaurantId);
      assert.ok(encrypted);
      await prisma.$executeRaw`
        INSERT INTO "RestaurantWhatsappConnection" ("restaurantId","provider","externalInstanceId","instanceTokenCiphertext","webhookSecretHash","status")
        VALUES (${restaurantId},'EVOLUTION',${input.instanceName},${encrypted},${hash},'CONNECTED')
      `;
    }
    const phone = '5585999991234';
    const message = (instance:string,id:string,text:string|null,sender=phone) => ({
      event:'messages.upsert',instance,
      data:{key:{id,remoteJid:sender+'@s.whatsapp.net',fromMe:false},
        messageTimestamp:Math.floor(Date.now()/1000),
        message:text === null ? {audioMessage:{seconds:1,mimetype:'audio/ogg',url:'http://untrusted.example.test/private'}} : {conversation:text}},
    });
    let downloads=0, transcriptions=0, interpretations=0;
    globalThis.fetch = async (url, options) => {
      downloads++;
      const endpoint = new URL(String(url));
      assert.equal(endpoint.origin,'https://evolution.example.test');
      assert.equal(options?.redirect,'error');
      const instance = endpoint.pathname.split('/').at(-1) || '';
      assert.ok(instanceKeys.has(instance));
      assert.equal(new Headers(options?.headers).get('apikey'),instanceKeys.get(instance));
      const request = JSON.parse(String(options?.body)) as {message:{key:{id:string;remoteJid:string;fromMe:boolean}};convertToMp4:boolean};
      assert.equal(request.message.key.remoteJid.endsWith('@s.whatsapp.net'),true);
      assert.equal(request.message.key.fromMe,false);
      assert.deepEqual(Object.keys(request.message),['key']);
      assert.equal(request.convertToMp4,false);
      assert.equal(String(options?.body).includes('untrusted.example.test'),false);
      const media = Buffer.alloc(47);
      media.write('OggS',0,'ascii');
      // The decoder is mocked; the actual provider adapter still checks base64.
      media[46] = instance===inputA.instanceName ? 1 : 2;
      return new Response(JSON.stringify({base64:media.toString('base64')}),{status:200});
    };
    const audio: RestaurantWhatsappAiAudioPipeline = {
      decode: async bytes => pcmToRestaurantWhatsappWav(Buffer.alloc(bytes[46]===1 ? 32000 : 64000)),
      transcribe: async wav => {
        transcriptions++;
        const seconds = wav.readUInt32LE(40)/32000;
        return {text:seconds===1?'Quero dois Produto A':'Quero dois Produto B protegido',seconds};
      },
    };
    const complete: RestaurantWhatsappAiTextCompletion = async request => {
      interpretations++;
      assert.equal(request.user.includes(phone),false);
      assert.equal(request.user.includes('fixture-'),false);
      return {raw:'{"kind":"QUOTE_PICKUP","items":[{"ref":1,"quantity":2}]}',usage:{inputTokens:100,outputTokens:20}};
    };
    const interpret = (input:typeof inputA,id:string,body:string|null,sender=phone) =>
      interpretRestaurantWhatsappAiText(input,message(input.instanceName,id,body,sender),complete,audio);
    const ordersBefore=await prisma.order.count();
    assert.equal((await interpret(inputA,'first',null)).status,'REPLY');
    assert.equal(downloads,0);
    assert.equal((await interpret(inputA,'consent',AUDIO_CONSENT_ACCEPT)).status,'REPLY');
    // Same customer phone and same provider ID in B never inherit A consent.
    assert.equal((await interpret(inputB,'first',null)).status,'REPLY');
    assert.equal(downloads,0);
    assert.deepEqual(await interpretRestaurantWhatsappAiText({...inputA,webhookToken:inputB.webhookToken},
      message(inputA.instanceName,'invalid',null),complete,audio),{status:'NO_REPLY'});
    const replyA=await interpret(inputA,'voice-a',null);
    if (replyA.status!=='REPLY') throw new Error('Expected isolated A quote');
    assert.match(replyA.body,/50,00/u);
    assert.equal(replyA.body.includes(fixture.products.b.name),false);
    assert.equal(downloads,1);
    assert.equal(transcriptions,1);
    assert.equal(interpretations,1);
    assert.deepEqual(await interpret(inputA,'voice-a',null),{status:'NO_REPLY'});
    assert.equal(transcriptions,1);
    await interpret(inputB,'consent',AUDIO_CONSENT_ACCEPT);
    const replyB=await interpret(inputB,'voice-a',null);
    if (replyB.status!=='REPLY') throw new Error('Expected isolated B quote');
    assert.match(replyB.body,/70,00/u);
    assert.equal(replyB.body.includes(fixture.products.a.name),false);
    assert.equal(downloads,2);
    assert.equal(transcriptions,2);
    assert.equal(interpretations,2);
    const [aBudget,bBudget]=await Promise.all([a,b].map(restaurantId =>
      withTenantDbContext(restaurantId,async db => {
        const [row]=await db.$queryRaw<Array<{encumberedMicros:bigint}>>`
          SELECT "encumberedMicros" FROM "RestaurantWhatsappAiTenantBudget" WHERE "restaurantId"=${restaurantId}
        `;
        return row.encumberedMicros;
      })));
    assert.equal(aBudget,95n);
    assert.equal(bBudget,170n);
    assert.deepEqual(await runtimePrisma.$queryRaw`SELECT "eventKey" FROM "RestaurantWhatsappAiReservation"`,[]);
    await interpret(inputA,'revoke',AUDIO_CONSENT_REVOKE);
    await interpret(inputA,'after-revoke',null);
    await interpret(inputB,'different-customer',null,'5585888881234');
    assert.equal(downloads,2);
    await withTenantDbContext(b,db=>db.$executeRaw`
      UPDATE "RestaurantWhatsappAiConversation" SET "audioConsentUntil"=CURRENT_TIMESTAMP-INTERVAL '1 minute'
      WHERE "restaurantId"=${b}
    `);
    await interpret(inputB,'after-expiry',null);
    assert.equal(downloads,2);
    // A text hold cannot be created for an audio event without settling audio.
    await interpret(inputA,'consent-again',AUDIO_CONSENT_ACCEPT);
    const claim=await claimRestaurantWhatsappAiInbound(inputA,message(inputA.instanceName,'uncertain',null));
    if(claim.status!=='CLAIMED') throw new Error('Expected audio claim');
    assert.equal(await claim.reserveText(),null);
    const hold=await claim.reserveAudio();
    assert.ok(hold);
    assert.equal(await claim.reserveAudio(),null);
    assert.equal(await claim.finish('AWAITING_DETAILS'),false);
    assert.equal(await hold.markUncertain(),false);
    assert.equal(await claim.reserveText(),null);
    assert.equal(await claim.finish('HUMAN_HANDOFF'),true);
    const [global]=await prisma.$queryRaw<Array<{blocked:boolean;encumberedMicros:bigint}>>`
      SELECT "blocked","encumberedMicros" FROM "RestaurantWhatsappAiPlatformBudget"
    `;
    assert.equal(global.blocked,true);
    assert.equal(global.encumberedMicros,4765n);
    assert.equal(await prisma.order.count(),ordersBefore);
  } finally {
    globalThis.fetch=originalFetch;
    for(const [key,value] of Object.entries(previous)) {
      if(value===undefined) delete process.env[key];
      else process.env[key]=value;
    }
    await resetTenantE2EDatabase();
    await Promise.all([prisma.$disconnect(),runtimePrisma.$disconnect()]);
  }
});

test('advanced audio uses only the settled tenant cart path and never authorizes checkout', {timeout:120_000},async()=>{
  const env={
    RESTAURANT_WHATSAPP_AI_ENABLED:'true',RESTAURANT_WHATSAPP_AI_AUDIO_ENABLED:'true',
    RESTAURANT_WHATSAPP_AI_ADVANCED_AUDIO_ENABLED:'true',RESTAURANT_WHATSAPP_AI_FRIENDLY_ENABLED:'true',
    RESTAURANT_WHATSAPP_AI_NATURAL_CART_ENABLED:'true',RESTAURANT_WHATSAPP_AI_NAMED_CUSTOMIZATION_ENABLED:'true',
    RESTAURANT_WHATSAPP_AI_CHECKOUT_ENABLED:'true',RESTAURANT_WHATSAPP_AI_ORDER_CHANGES_ENABLED:'true',
    RESTAURANT_WHATSAPP_AI_PILOT_IDS:'',RESTAURANT_WHATSAPP_AI_IDENTITY_KEY:'12'.repeat(32),
    RESTAURANT_WHATSAPP_AI_TENANT_MONTHLY_MICROS:'100000',RESTAURANT_WHATSAPP_AI_PLATFORM_MONTHLY_MICROS:'200000',
    EVOLUTION_TENANT_API_URL:'https://evolution.example.test',
  };
  const previous=Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]]));
  const originalFetch=globalThis.fetch;
  await resetTenantE2EDatabase();
  try{
    const fixture=await seedTenantE2EFixture();
    const a=fixture.restaurants.a.id,b=fixture.restaurants.b.id;
    Object.assign(process.env,{...env,RESTAURANT_WHATSAPP_AI_PILOT_IDS:[a,b].join(',')});
    await prisma.restaurantSettings.updateMany({where:{restaurantId:{in:[a,b]}},data:{
      whatsappEnabled:true,acceptsPickup:true,isOpenForOrders:true,autoAcceptOrders:false}});
    const inputA={instanceName:['gastronexa-test',a,'0123456789abcdef'].join('-'),webhookToken:'a'.repeat(64)};
    const inputB={instanceName:['gastronexa-test',b,'fedcba9876543210'].join('-'),webhookToken:'b'.repeat(64)};
    const keys=new Map([[inputA.instanceName,'fixture-a-only'],[inputB.instanceName,'fixture-b-only']]);
    for(const [restaurantId,input] of [[a,inputA],[b,inputB]] as const){
      const hash=createHash('sha256').update(input.webhookToken).digest('hex');
      const encrypted=encryptCredential(keys.get(input.instanceName),'restaurant-whatsapp-connection:evolution:'+restaurantId);
      assert.ok(encrypted);
      await prisma.$executeRaw`INSERT INTO "RestaurantWhatsappConnection" ("restaurantId","provider","externalInstanceId","instanceTokenCiphertext","webhookSecretHash","status")
        VALUES (${restaurantId},'EVOLUTION',${input.instanceName},${encrypted},${hash},'CONNECTED')`;
    }
    await prisma.product.update({where:{id:fixture.products.a.id},data:{stock:5}});
    const custom=await prisma.product.create({data:{restaurantId:a,categoryId:fixture.categories.a.id,name:'Pizza especial',price:30,saleMode:'BUILDABLE',stock:4}});
    const cheese=await prisma.ingredient.create({data:{restaurantId:a,name:'Queijo extra',price:5}});
    const onion=await prisma.ingredient.create({data:{restaurantId:a,name:'Cebola',price:0}});
    const group=await prisma.productOptionGroup.create({data:{restaurantId:a,productId:custom.id,name:'Adicionais',required:true,selectionType:'SINGLE',minSelections:1,maxSelections:1}});
    await prisma.productOption.create({data:{restaurantId:a,groupId:group.id,ingredientId:cheese.id,additionalPrice:5}});
    await prisma.productCompositionItem.create({data:{restaurantId:a,productId:custom.id,ingredientId:onion.id,removable:true}});
    let downloads=0,transcriptions=0,modelCalls=0,sequence=0,transcript='';
    globalThis.fetch=async(url,options)=>{
      downloads++;
      const endpoint=new URL(String(url));
      assert.equal(endpoint.origin,'https://evolution.example.test');
      const instance=endpoint.pathname.split('/').at(-1)||'';
      assert.ok(keys.has(instance));
      assert.equal(new Headers(options?.headers).get('apikey'),keys.get(instance));
      const media=Buffer.alloc(47);media.write('OggS',0,'ascii');
      return new Response(JSON.stringify({base64:media.toString('base64')}),{status:200});
    };
    const audio:RestaurantWhatsappAiAudioPipeline={
      decode:async()=>pcmToRestaurantWhatsappWav(Buffer.alloc(32000)),
      transcribe:async()=>{transcriptions++;return {text:transcript,seconds:1};},
    };
    const complete:RestaurantWhatsappAiTextCompletion=async()=>{modelCalls++;throw new Error('Unexpected second model call');};
    const phone='5585999991234';
    const send=(input:typeof inputA,text:string|null,sender=phone,id='advanced-'+String(++sequence))=>
      interpretRestaurantWhatsappAiText(input,{event:'messages.upsert',instance:input.instanceName,data:{
        key:{id,remoteJid:sender+'@s.whatsapp.net',fromMe:false},messageTimestamp:Math.floor(Date.now()/1000),
        message:text===null?{audioMessage:{seconds:1}}:{conversation:text}}},complete,audio);
    const reply=async(input:typeof inputA,text:string|null,sender=phone)=>{
      const result=await send(input,text,sender);
      if(result.status!=='REPLY')throw new Error('Expected audio reply');
      return result.body;
    };
    const voice=async(input:typeof inputA,text:string,sender=phone)=>{transcript=text;return reply(input,null,sender);};
    const before=await prisma.order.count();
    await reply(inputA,AUDIO_CONSENT_ACCEPT);
    assert.match(await voice(inputA,'Quero Pizza especial'),/quantas unidades/u);
    const n=downloads;
    await voice(inputB,'Uma');
    await voice(inputA,'Uma','5585888881234');
    assert.equal(downloads,n);
    await reply(inputB,AUDIO_CONSENT_ACCEPT);
    assert.doesNotMatch(await voice(inputB,'Uma'),/Sugestão para seu carrinho/u);
    assert.match(await voice(inputA,'Uma'),/completar sua montagem/u);
    const proposal=await voice(inputA,'Sem cebola e com queijo extra');
    assert.match(proposal,/35,00/u);
    assert.match(proposal,/sem Cebola/u);
    assert.match(await voice(inputA,'Pode adicionar'),/por mensagem de texto/u);
    assert.match(await reply(inputA,'pode adicionar'),/35,00/u);
    assert.match(await voice(inputA,'Quantidade de Pizza especial para duas'),/70,00/u);
    assert.match(await reply(inputA,'pode adicionar'),/70,00/u);
    assert.match(await voice(inputA,'Confirmo o carrinho'),/por mensagem de texto/u);
    await reply(inputA,'confirmo o carrinho');
    assert.match(await voice(inputA,'Vou retirar'),/por mensagem de texto/u);
    await reply(inputA,'vou retirar');
    await reply(inputA,'quero pagar em dinheiro');
    assert.match(await voice(inputA,'Confirmo o pagamento em dinheiro de R$ 70,00 para retirada. Meu nome é João Silva'),/por mensagem de texto/u);
    assert.match(await voice(inputA,'Cancelar pedido'),/por mensagem de texto/u);
    assert.equal(await prisma.order.count(),before);
    assert.equal((await prisma.product.findUniqueOrThrow({where:{id:custom.id}})).stock,4);
    assert.equal(modelCalls,0);
    transcript='Quero dois Produto A';
    const other='5585777771234';
    await reply(inputA,AUDIO_CONSENT_ACCEPT,other);
    const first=await send(inputA,null,other,'advanced-duplicate');
    assert.equal(first.status,'REPLY');
    if(first.status==='REPLY')assert.match(first.body,/50,00/u);
    const t=transcriptions;
    assert.deepEqual(await send(inputA,null,other,'advanced-duplicate'),{status:'NO_REPLY'});
    assert.equal(transcriptions,t);
    await reply(inputA,AUDIO_CONSENT_REVOKE,other);
    const d=downloads;
    await voice(inputA,'E mais um Produto A',other);
    assert.equal(downloads,d);
    assert.equal(await prisma.order.count(),before);
    assert.equal(modelCalls,0);
    assert.deepEqual(await runtimePrisma.$queryRaw`SELECT "state" FROM "RestaurantWhatsappAiCart"`,[]);
  }finally{
    globalThis.fetch=originalFetch;
    for(const [key,value] of Object.entries(previous)){
      if(value===undefined)delete process.env[key];else process.env[key]=value;
    }
    await resetTenantE2EDatabase();
    await Promise.all([prisma.$disconnect(),runtimePrisma.$disconnect()]);
  }
});

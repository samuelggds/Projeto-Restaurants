import {withTenantDbContext} from '../../database/tenantDbContext.js';
import {claimRestaurantWhatsappAiInbound} from '../../modules/restaurantWhatsappAi/services/RestaurantWhatsappAiConversationService.js';
import {queueRestaurantWhatsappAiInbound} from '../../modules/restaurantWhatsappAi/services/RestaurantWhatsappAiTransportService.js';
import {whatsappContactKey} from '../../modules/restaurantWhatsappAi/domain/restaurantWhatsappAiHandoffPolicy.js';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {interpretRestaurantWhatsappAiText, type RestaurantWhatsappAiTextCompletion} from '../../modules/restaurantWhatsappAi/services/RestaurantWhatsappAiTextService.js';
import {prepareRestaurantWhatsappAiCatalog} from '../../modules/restaurantWhatsappAi/services/RestaurantWhatsappAiCatalogService.js';
import {prisma,runtimePrisma,resetTenantE2EDatabase,seedTenantE2EFixture,startTenantTestApplication,apiRequest} from './tenantE2EHarness.js';

test('friendly checkout keeps revisions private and requires exact explicit amount', {timeout:120_000}, async()=>{
  const env={RESTAURANT_WHATSAPP_AI_ENABLED:'true',RESTAURANT_WHATSAPP_AI_CHECKOUT_ENABLED:'true',
    RESTAURANT_WHATSAPP_AI_FRIENDLY_ENABLED:'true',RESTAURANT_WHATSAPP_AI_NATURAL_CART_ENABLED:'true',RESTAURANT_WHATSAPP_AI_NAMED_CUSTOMIZATION_ENABLED:'true',RESTAURANT_WHATSAPP_AI_ORDER_CHANGES_ENABLED:'true',RESTAURANT_WHATSAPP_AI_PILOT_IDS:'',RESTAURANT_WHATSAPP_AI_IDENTITY_KEY:'12'.repeat(32)};
  const previous=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
  await resetTenantE2EDatabase();
  try {
    const fixture=await seedTenantE2EFixture();
    const a=fixture.restaurants.a.id,b=fixture.restaurants.b.id;
    Object.assign(process.env,{...env,RESTAURANT_WHATSAPP_AI_PILOT_IDS:[a,b].join(',')});
    await prisma.restaurantSettings.updateMany({where:{restaurantId:{in:[a,b]}},
      data:{whatsappEnabled:true,acceptsPickup:true,isOpenForOrders:true,autoAcceptOrders:false}});
    const inputA={instanceName:['gastronexa-test',a,'0123456789abcdef'].join('-'),webhookToken:'a'.repeat(64)};
    const inputB={instanceName:['gastronexa-test',b,'fedcba9876543210'].join('-'),webhookToken:'b'.repeat(64)};
    for(const [restaurantId,input] of [[a,inputA],[b,inputB]] as const){
      const hash=createHash('sha256').update(input.webhookToken).digest('hex');
      await prisma.$executeRaw`INSERT INTO "RestaurantWhatsappConnection" ("restaurantId","provider","externalInstanceId","instanceTokenCiphertext","webhookSecretHash","status")
        VALUES (${restaurantId},'EVOLUTION',${input.instanceName},'fixture-only',${hash},'CONNECTED')`;
    }
    await prisma.product.update({where:{id:fixture.products.a.id},data:{stock:5}});
    const before=await prisma.order.count();
    let n=0,calls=0;
    const fake:RestaurantWhatsappAiTextCompletion=async()=>{calls++;throw new Error('No model call expected');};
    const phone='5585999991234';
    const send=(input:typeof inputA,text:string,sender=phone,id='checkout-'+String(++n))=>
      interpretRestaurantWhatsappAiText(input,{event:'messages.upsert',instance:input.instanceName,
        data:{key:{id,remoteJid:sender+'@s.whatsapp.net',fromMe:false},messageTimestamp:Math.floor(Date.now()/1000),
          message:{conversation:text}}},fake);
    const reply=async(input:typeof inputA,text:string,sender=phone)=>{
      const result=await send(input,text,sender);
      if(result.status!=='REPLY')throw new Error('Expected checkout reply');
      return result.body;
    };
    const mount=async(sender=phone)=>{
      for(const message of ['ver cardápio','adicionar 2 do item 1','confirmo o carrinho','vou retirar','quero pagar em dinheiro']){
        const body=await reply(inputA,message,sender);
        assert.doesNotMatch(body,/\b[cmopd][a-f0-9]{12}\b/u);
      }
    };
    const defaults=await prisma.restaurantSettings.findMany({where:{restaurantId:{in:[a,b]}},select:{whatsappAiEnabled:true,whatsappAiTypingEnabled:true,whatsappAiMinDelaySeconds:true,whatsappAiBusinessHoursOnly:true}});
    assert.equal(defaults.length,2);
    for(const settings of defaults)assert.deepEqual(settings,{whatsappAiEnabled:true,whatsappAiTypingEnabled:true,whatsappAiMinDelaySeconds:3,whatsappAiBusinessHoursOnly:false});
    await prisma.restaurantSettings.update({where:{restaurantId:a},data:{whatsappAiEnabled:false}});
    assert.equal((await send(inputA,'ver cardápio')).status,'NO_REPLY');
    assert.equal((await send(inputB,'ver cardápio')).status,'REPLY');
    await prisma.restaurantSettings.update({where:{restaurantId:a},data:{whatsappAiEnabled:true}});
    const naturalPhone='5585666661234';
    const first=await reply(inputA,'quero 1 Produto A',naturalPhone);
    assert.match(first,/Sugestão para seu carrinho/u);
    const next=await reply(inputA,'e mais 1 Produto A',naturalPhone);
    assert.match(next,/50,00/u);
    const accepted=await reply(inputA,'pode adicionar',naturalPhone);
    assert.match(accepted,/50,00/u);
    const same=await reply(inputA,'ver carrinho',naturalPhone);
    assert.match(same,/50,00/u);
    assert.equal(await prisma.order.count(),before);
    assert.equal((await prisma.product.findUniqueOrThrow({where:{id:fixture.products.a.id}})).stock,5);
    const catalogA=await prepareRestaurantWhatsappAiCatalog(inputA,a);
    assert.ok(catalogA);
    const batch={text:'quero 2 Produto A',lastText:'Produto A',snapshot:catalogA.snapshot};
    const grouped=(input:typeof inputA,sender:string)=>interpretRestaurantWhatsappAiText(input,
      {event:'messages.upsert',instance:input.instanceName,data:{key:{id:'grouped-'+String(++n),remoteJid:sender+'@s.whatsapp.net',fromMe:false},
        messageTimestamp:Math.floor(Date.now()/1000),message:{conversation:'Produto A'}}},fake,undefined,batch);
    const own=await grouped(inputA,'5585555551234');
    assert.equal(own.status,'REPLY');
    if(own.status==='REPLY')assert.match(own.body,/50,00/u);
    const foreign=await grouped(inputB,'5585555551234');
    assert.equal(foreign.status,'REPLY');
    if(foreign.status==='REPLY')assert.doesNotMatch(foreign.body,/Sugestão para seu carrinho/u);
    assert.equal(await prisma.order.count(),before);
    assert.equal(calls,0);
    const contextPhone='5585444441234';
    assert.match(await reply(inputA,'quero Produto A',contextPhone),/quantas unidades/u);
    assert.doesNotMatch(await reply(inputB,'duas',contextPhone),/Sugestão para seu carrinho/u);
    assert.doesNotMatch(await reply(inputA,'duas','5585333331234'),/Sugestão para seu carrinho/u);
    assert.match(await reply(inputA,'duas',contextPhone),/50,00/u);
    assert.match(await reply(inputA,'quantidade de Produto A para um',contextPhone),/25,00/u);
    assert.match(await reply(inputA,'pode adicionar',contextPhone),/25,00/u);
    assert.equal(await prisma.order.count(),before);
    assert.equal(calls,0);
    await mount();
    const command='Confirmo o pagamento em dinheiro de R$ 50,00 para retirada. Meu nome é João Silva';
    await reply(inputB,command);
    await reply(inputA,command,'5585888881234');
    await reply(inputA,'sim');
    await reply(inputA,command.replace('50,00','49,00'));
    assert.equal(await prisma.order.count(),before);
    await Promise.all([send(inputA,command),send(inputA,command)]);
    assert.equal(await prisma.order.count(),before+1);
    assert.equal((await prisma.product.findUniqueOrThrow({where:{id:fixture.products.a.id}})).stock,3);
    await reply(inputA,command);
    assert.equal(await prisma.order.count(),before+1);
    await mount('5585777771234');
    await reply(inputA,'quantidade do item 1 para 1','5585777771234');
    await reply(inputA,command,'5585777771234');
    assert.equal(await prisma.order.count(),before+1);
    const original=await prisma.order.findFirstOrThrow({where:{restaurantId:a,creationActor:{not:null},status:'PENDENTE'}});
    const preview=await reply(inputA,'quero alterar meu pedido');
    const token=/Confirmo o cancelamento ([a-f0-9]{16})/u.exec(preview)?.[1];
    assert.ok(token,preview);
    const cancel='Confirmo o cancelamento '+token;
    assert.equal((await prisma.order.findUniqueOrThrow({where:{id:original.id}})).status,'PENDENTE');
    await reply(inputB,cancel);
    await reply(inputA,cancel,'5585888881234');
    await reply(inputA,'confirmo o cancelamento 0000000000000000');
    assert.equal((await prisma.order.findUniqueOrThrow({where:{id:original.id}})).status,'PENDENTE');
    assert.equal((await prisma.product.findUniqueOrThrow({where:{id:fixture.products.a.id}})).stock,3);
    // An updated order invalidates a prior confirmation even if still pending.
    await prisma.order.update({where:{id:original.id},data:{updatedAt:new Date(original.updatedAt.getTime()+1000)}});
    await reply(inputA,cancel);
    assert.equal((await prisma.order.findUniqueOrThrow({where:{id:original.id}})).status,'PENDENTE');
    const fresh=await reply(inputA,'cancelar pedido');
    const freshCode=/Confirmo o cancelamento ([a-f0-9]{16})/u.exec(fresh)?.[1];
    assert.ok(freshCode,fresh);
    assert.notEqual(freshCode,token);
    // A kitchen transition blocks cancellation even with a previously issued code.
    await prisma.order.update({where:{id:original.id},data:{status:'PREPARANDO',preparationStartedAt:new Date()}});
    await reply(inputA,'Confirmo o cancelamento '+freshCode);
    assert.equal((await prisma.order.findUniqueOrThrow({where:{id:original.id}})).status,'PREPARANDO');
    assert.equal((await prisma.product.findUniqueOrThrow({where:{id:fixture.products.a.id}})).stock,3);
    // Restore fixture state only to exercise successful cancellation in isolation.
    await prisma.order.update({where:{id:original.id},data:{status:'PENDENTE',preparationStartedAt:null}});
    const finalPreview=await reply(inputA,'cancelar pedido');
    const finalCode=/Confirmo o cancelamento ([a-f0-9]{16})/u.exec(finalPreview)?.[1];
    assert.ok(finalCode,finalPreview);
    const finalCommand='Confirmo o cancelamento '+finalCode;
    await Promise.all([send(inputA,finalCommand),send(inputA,finalCommand)]);
    assert.equal((await prisma.order.findUniqueOrThrow({where:{id:original.id}})).status,'CANCELADO');
    assert.equal((await prisma.product.findUniqueOrThrow({where:{id:fixture.products.a.id}})).stock,5);
    await reply(inputA,finalCommand);
    assert.equal((await prisma.product.findUniqueOrThrow({where:{id:fixture.products.a.id}})).stock,5);
    assert.equal(await prisma.order.count(),before+1);
    assert.equal(await prisma.auditLog.count({where:{restaurantId:a,action:'WHATSAPP_CUSTOMER_CANCELLED_ORDER',resource:'Order:'+original.id}}),1);
    assert.equal(calls,0);
  }finally{
    for(const [key,value] of Object.entries(previous)){
      if(value===undefined)delete process.env[key];else process.env[key]=value;
    }
    await resetTenantE2EDatabase();
    await Promise.all([prisma.$disconnect(),runtimePrisma.$disconnect()]);
  }
});

test('admin controls only its customer conversation and discards queued messages before switching', {timeout:120_000},async()=>{
  const env={
    RESTAURANT_WHATSAPP_AI_ENABLED:'true',RESTAURANT_WHATSAPP_AI_FRIENDLY_ENABLED:'true',
    RESTAURANT_WHATSAPP_AI_TRANSPORT_ENABLED:'true',RESTAURANT_WHATSAPP_AI_NATURAL_CART_ENABLED:'true',
    RESTAURANT_WHATSAPP_AI_PILOT_IDS:'',RESTAURANT_WHATSAPP_AI_IDENTITY_KEY:'12'.repeat(32),
    CREDENTIAL_ENCRYPTION_KEY:'34'.repeat(32),
  };
  const previous=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
  await resetTenantE2EDatabase();
  const fixture=await seedTenantE2EFixture();
  const runtime=await startTenantTestApplication();
  try{
    const a=fixture.restaurants.a.id,b=fixture.restaurants.b.id;
    Object.assign(process.env,{...env,RESTAURANT_WHATSAPP_AI_PILOT_IDS:[a,b].join(',')});
    await prisma.restaurantSettings.updateMany({where:{restaurantId:{in:[a,b]}},data:{
      whatsappEnabled:true,acceptsPickup:true,isOpenForOrders:true}});
    const inputA={instanceName:['gastronexa-test',a,'0123456789abcdef'].join('-'),webhookToken:'a'.repeat(64)};
    const inputB={instanceName:['gastronexa-test',b,'fedcba9876543210'].join('-'),webhookToken:'b'.repeat(64)};
    for(const [restaurantId,input] of [[a,inputA],[b,inputB]] as const){
      const hash=createHash('sha256').update(input.webhookToken).digest('hex');
      await prisma.$executeRaw`INSERT INTO "RestaurantWhatsappConnection" ("restaurantId","provider","externalInstanceId","instanceTokenCiphertext","webhookSecretHash","status")
        VALUES (${restaurantId},'EVOLUTION',${input.instanceName},'fixture-only',${hash},'CONNECTED')`;
    }
    const phone='5585999991234',other='5585888881234';
    const message=(input:typeof inputA,id:string,text:string,sender=phone,timestamp=Math.floor(Date.now()/1000))=>({
      event:'messages.upsert',instance:input.instanceName,data:{key:{id,remoteJid:sender+'@s.whatsapp.net',fromMe:false},
        messageTimestamp:timestamp,message:{conversation:text}}});
    const fake:RestaurantWhatsappAiTextCompletion=async()=>{throw new Error('Unexpected model call');};
    const send=(input:typeof inputA,id:string,text:string,sender=phone,timestamp?:number)=>
      interpretRestaurantWhatsappAiText(input,message(input,id,text,sender,timestamp),fake);
    const request=(path:string,token:string|undefined,json:unknown)=>
      apiRequest(runtime.baseUrl,'/settings/whatsapp/ai/conversation/'+path,token,{method:'POST',json});
    const mode=(token:string,from:'AI'|'MANUAL',to:'AI'|'MANUAL')=>
      request('mode',token,{phone,expectedMode:from,mode:to});
    const lookup=async(token:string)=>{
      const result=await request('lookup',token,{phone});
      assert.equal(result.response.status,200,JSON.stringify(result.data));
      return result.data;
    };
    assert.equal((await request('lookup',undefined,{phone})).response.status,401);
    assert.equal((await request('mode',fixture.tokens.customerA,{phone,mode:'MANUAL',expectedMode:'AI'})).response.status,403);
    assert.equal((await request('mode',fixture.tokens.adminB,{phone,mode:'MANUAL',expectedMode:'AI',restaurantId:a})).response.status,400);
    assert.equal((await send(inputA,'proposal','quero 1 Produto A')).status,'REPLY');
    assert.equal((await send(inputB,'greeting','oi')).status,'REPLY');
    assert.equal((await lookup(fixture.tokens.adminA)).mode,'AI');
    const active=await claimRestaurantWhatsappAiInbound(inputA,message(inputA,'active','oi'));
    assert.equal(active.status,'CLAIMED');
    if(active.status!=='CLAIMED')throw new Error('Expected active claim');
    assert.equal((await mode(fixture.tokens.adminA,'AI','MANUAL')).response.status,409);
    assert.equal(await active.finish('AWAITING_DETAILS'),true);
    const pending=message(inputA,'pending','e mais 1 Produto A');
    assert.equal(await queueRestaurantWhatsappAiInbound(a,inputA,pending),true);
    assert.equal((await mode(fixture.tokens.adminA,'AI','MANUAL')).response.status,200);
    assert.equal((await lookup(fixture.tokens.adminA)).mode,'MANUAL');
    assert.equal((await lookup(fixture.tokens.adminB)).mode,'AI');
    const blocked=message(inputA,'during-manual','oi');
    assert.equal(await queueRestaurantWhatsappAiInbound(a,inputA,blocked),false);
    assert.deepEqual(await send(inputA,'during-manual-direct','oi'),{status:'NO_REPLY'});
    assert.equal((await send(inputA,'other-customer','oi',other)).status,'REPLY');
    assert.equal((await send(inputB,'other-tenant','oi')).status,'REPLY');
    const key=whatsappContactKey(a,phone+'@s.whatsapp.net');
    assert.ok(key);
    const rows=await withTenantDbContext(a,db=>db.$queryRaw<Array<{status:string;payload:string|null}>>`
      SELECT "status","payload" FROM "RestaurantWhatsappAiTransport" WHERE "restaurantId"=${a} AND "contactKey"=${key}`);
    assert.equal(rows.length,2);
    for(const row of rows)assert.deepEqual(row,{status:'DISCARDED',payload:null});
    assert.deepEqual(await runtimePrisma.$queryRaw`SELECT "contactKey" FROM "RestaurantWhatsappAiContactControl"`,[]);
    assert.deepEqual(await withTenantDbContext(b,db=>db.$queryRaw`SELECT "contactKey" FROM "RestaurantWhatsappAiContactControl" WHERE "restaurantId"=${a}`),[]);
    assert.equal((await mode(fixture.tokens.adminA,'AI','MANUAL')).response.status,409);
    const beforeResume=Math.floor(Date.now()/1000);
    assert.equal((await mode(fixture.tokens.adminA,'MANUAL','AI')).response.status,200);
    assert.equal((await lookup(fixture.tokens.adminA)).mode,'AI');
    assert.equal(await queueRestaurantWhatsappAiInbound(a,inputA,pending),false);
    assert.deepEqual(await send(inputA,'delayed','oi',phone,beforeResume-1),{status:'NO_REPLY'});
    const fresh=Math.floor(Date.now()/1000)+2;
    const after=await send(inputA,'after-resume','ver carrinho',phone,fresh);
    assert.equal(after.status,'REPLY');
    if(after.status==='REPLY')assert.match(after.body,/vazio/u);
    assert.equal(await prisma.auditLog.count({where:{restaurantId:a,action:'WHATSAPP_AI_CONVERSATION_MODE_CHANGED'}}),2);
    assert.equal(await prisma.auditLog.count({where:{restaurantId:b,action:'WHATSAPP_AI_CONVERSATION_MODE_CHANGED'}}),0);
    // A genuine customer handoff remains sticky until an authorized release.
    assert.equal((await send(inputA,'human','atendente',phone,fresh)).status,'REPLY');
    assert.equal((await lookup(fixture.tokens.adminA)).mode,'MANUAL');
    assert.equal((await mode(fixture.tokens.adminA,'MANUAL','AI')).response.status,200);
  }finally{
    await runtime.close();
    for(const [key,value] of Object.entries(previous)){
      if(value===undefined)delete process.env[key];else process.env[key]=value;
    }
    await resetTenantE2EDatabase();
    await Promise.all([prisma.$disconnect(),runtimePrisma.$disconnect()]);
  }
});

test('operational metrics are admin-only, tenant scoped and read-only', {timeout:120_000},async()=>{
  await resetTenantE2EDatabase();
  const fixture=await seedTenantE2EFixture();
  const runtime=await startTenantTestApplication();
  const previous=process.env.RESTAURANT_WHATSAPP_AI_TENANT_MONTHLY_MICROS;
  const previousPlatform=process.env.RESTAURANT_WHATSAPP_AI_PLATFORM_MONTHLY_MICROS;
  try{
    process.env.RESTAURANT_WHATSAPP_AI_TENANT_MONTHLY_MICROS='10000';
    process.env.RESTAURANT_WHATSAPP_AI_PLATFORM_MONTHLY_MICROS='100000';
    const a=fixture.restaurants.a.id,b=fixture.restaurants.b.id;
    const [clock]=await prisma.$queryRaw<Array<{period:string}>>`SELECT to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC','YYYY-MM') AS period`;
    await prisma.$executeRaw`INSERT INTO "RestaurantWhatsappAiPlatformBudget" ("period","limitMicros","encumberedMicros","blocked")
      VALUES (${clock.period},100000,1050,true)`;
    for(const [restaurantId,cost] of [[a,50],[b,1000]] as const){
      await withTenantDbContext(restaurantId,async db=>{
        await db.$executeRaw`INSERT INTO "RestaurantWhatsappAiTenantBudget" ("restaurantId","period","limitMicros","encumberedMicros")
          VALUES (${restaurantId},${clock.period},10000,${BigInt(cost)})`;
        await db.$executeRaw`INSERT INTO "RestaurantWhatsappAiReservation" ("restaurantId","eventKey","period","model","reservedMicros","chargedMicros","status")
          VALUES (${restaurantId},${'a'.repeat(64)},${clock.period},'fixture-model',${BigInt(cost)},${BigInt(cost)},'SETTLED')`;
        await db.$executeRaw`INSERT INTO "RestaurantWhatsappAiTransport" ("restaurantId","eventKey","conversationKey","messageAt","status")
          VALUES (${restaurantId},${'b'.repeat(64)},${'c'.repeat(64)},1,${restaurantId===a?'UNCERTAIN':'DONE'})`;
      });
    }
    const path='/settings/whatsapp/ai/operations';
    assert.equal((await apiRequest(runtime.baseUrl,path)).response.status,401);
    assert.equal((await apiRequest(runtime.baseUrl,path,fixture.tokens.customerA)).response.status,403);
    assert.equal((await apiRequest(runtime.baseUrl,path+'?restaurantId='+b,fixture.tokens.adminA)).response.status,400);
    const own=await apiRequest(runtime.baseUrl,path,fixture.tokens.adminA);
    const other=await apiRequest(runtime.baseUrl,path,fixture.tokens.adminB);
    assert.equal(own.response.status,200,JSON.stringify(own.data));
    assert.equal(other.response.status,200,JSON.stringify(other.data));
    assert.match(own.response.headers.get('cache-control')||'',/no-store/u);
    assert.equal(own.data.queue.uncertain24h,1);
    assert.equal(own.data.queue.processed24h,0);
    assert.equal(other.data.queue.uncertain24h,0);
    assert.equal(other.data.queue.processed24h,1);
    assert.equal(own.data.budget.settledMicros,'50');
    assert.equal(own.data.budget.committedMicros,'50');
    assert.equal(other.data.budget.settledMicros,'1000');
    assert.equal(own.data.budget.inferencePaused,true);
    assert.equal(own.data.budget.limitMicros,'10000');
    assert.equal(own.data.budget.unresolvedCount,0);
    assert.doesNotMatch(JSON.stringify(own.data),/fixture-model|eventKey|conversationKey|platformMicros|1050/u);
    const [after]=await withTenantDbContext(a,db=>db.$queryRaw<Array<{status:string}>>`
      SELECT "status" FROM "RestaurantWhatsappAiTransport" WHERE "restaurantId"=${a}`);
    assert.equal(after.status,'UNCERTAIN');
  }finally{
    if(previous===undefined)delete process.env.RESTAURANT_WHATSAPP_AI_TENANT_MONTHLY_MICROS;else process.env.RESTAURANT_WHATSAPP_AI_TENANT_MONTHLY_MICROS=previous;
    if(previousPlatform===undefined)delete process.env.RESTAURANT_WHATSAPP_AI_PLATFORM_MONTHLY_MICROS;else process.env.RESTAURANT_WHATSAPP_AI_PLATFORM_MONTHLY_MICROS=previousPlatform;
    await runtime.close();
    await resetTenantE2EDatabase();
    await Promise.all([prisma.$disconnect(),runtimePrisma.$disconnect()]);
  }
});

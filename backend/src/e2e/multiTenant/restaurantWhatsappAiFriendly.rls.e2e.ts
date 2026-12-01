import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {interpretRestaurantWhatsappAiText, type RestaurantWhatsappAiTextCompletion} from '../../modules/restaurantWhatsappAi/services/RestaurantWhatsappAiTextService.js';
import {prepareRestaurantWhatsappAiCatalog} from '../../modules/restaurantWhatsappAi/services/RestaurantWhatsappAiCatalogService.js';
import {prisma,runtimePrisma,resetTenantE2EDatabase,seedTenantE2EFixture} from './tenantE2EHarness.js';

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

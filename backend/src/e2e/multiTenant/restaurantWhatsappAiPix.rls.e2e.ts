import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import test from 'node:test';
import {expireUndispatchedWhatsappPix} from '../../modules/restaurantWhatsappAi/services/RestaurantWhatsappAiPixService.js';
import orderPixPaymentService from '../../modules/orders/services/OrderPixPaymentService.js';
import {interpretRestaurantWhatsappAiText, type RestaurantWhatsappAiTextCompletion} from '../../modules/restaurantWhatsappAi/services/RestaurantWhatsappAiTextService.js';
import {prisma,runtimePrisma,resetTenantE2EDatabase,seedTenantE2EFixture} from './tenantE2EHarness.js';

test('Pix checkout persists one attempt and never redispatches an uncertain payment', {timeout:120_000}, async()=>{
  const env={RESTAURANT_WHATSAPP_AI_ENABLED:'true',RESTAURANT_WHATSAPP_AI_CHECKOUT_ENABLED:'true',
    RESTAURANT_WHATSAPP_AI_PIX_ENABLED:'true',RESTAURANT_WHATSAPP_AI_PILOT_IDS:'',RESTAURANT_WHATSAPP_AI_IDENTITY_KEY:'12'.repeat(32)};
  const previous=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
  const originalCreate=orderPixPaymentService.createPixPayment;
  let gatewayCalls=0;
  orderPixPaymentService.createPixPayment=async()=>{gatewayCalls++;throw new Error('fixture timeout');};
  await resetTenantE2EDatabase();
  try {
    const fixture=await seedTenantE2EFixture();
    const a=fixture.restaurants.a.id,b=fixture.restaurants.b.id;
    Object.assign(process.env,{...env,RESTAURANT_WHATSAPP_AI_PILOT_IDS:[a,b].join(',')});
    await prisma.restaurantSettings.updateMany({where:{restaurantId:{in:[a,b]}},
      data:{whatsappEnabled:true,acceptsPickup:true,isOpenForOrders:true,autoAcceptOrders:true,acceptsPix:true,pixProvider:'MERCADO_PAGO',mercadoPagoAccessToken:'fixture-access',mercadoPagoRefreshToken:'fixture-refresh',mercadoPagoPublicKey:'fixture-public',mercadoPagoConnectionId:randomUUID()}});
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
    const code=(body:string,prefix:string)=>{
      const match=body.match(new RegExp('\\b'+prefix+'[a-f0-9]{12}\\b','u'));
      assert.ok(match);return match[0];
    };
    const reply=async(input:typeof inputA,text:string,sender=phone)=>{
      const result=await send(input,text,sender);
      if(result.status!=='REPLY')throw new Error('Expected checkout reply');
      return result.body;
    };
    const mount=async(sender=phone)=>{
      const m=code(await reply(inputA,'montar pedido',sender),'m');
      const c=code(await reply(inputA,'adicionar '+m+' 1 2',sender),'c');
      return code(await reply(inputA,'confirmar '+c,sender),'c');
    };
    const c=await mount();
    const command='finalizar '+c+' pix João Silva';
    await reply(inputB,command);
    await reply(inputA,command,'5585888881234');
    assert.equal(gatewayCalls,0);
    assert.equal(await prisma.order.count(),before);
    await Promise.all([send(inputA,command),send(inputA,command)]);
    assert.equal(await prisma.order.count(),before+1);
    assert.equal(gatewayCalls,1);
    const order=await prisma.order.findFirstOrThrow({where:{restaurantId:a,creationActor:{not:null}},orderBy:{id:'desc'}});
    assert.equal(order.paymentMethod,'PIX');
    assert.equal(order.paid,false);
    assert.equal(order.status,'PENDENTE');
    assert.equal(order.pixPaymentId,null);
    assert.equal(order.preparationStartedAt,null);
    const attempt=await prisma.orderPaymentAttempt.findFirstOrThrow({where:{restaurantId:a,orderId:order.id,method:'PIX'}});
    assert.equal(attempt.status,'PROCESSING');
    assert.equal(attempt.providerStatus,'whatsapp_pix_dispatched');
    assert.equal(Number(attempt.amount),50);
    await prisma.restaurantSettings.update({where:{restaurantId:a},data:{mercadoPagoConnectionId:randomUUID()}});
    assert.match(await reply(inputA,'pix status '+c),/Nenhuma nova cobrança/u);
    await reply(inputA,command);
    const next=await mount();
    await reply(inputA,'finalizar '+next+' pix João Silva');
    assert.equal(gatewayCalls,1);
    assert.equal(await prisma.order.count(),before+1);
    assert.equal((await prisma.product.findUniqueOrThrow({where:{id:fixture.products.a.id}})).stock,3);
    assert.equal(calls,0);
    assert.ok(order.creationActor&&order.creationRequestKey);
    const identity={restaurantId:a,orderId:order.id,keys:{actor:order.creationActor,key:order.creationRequestKey}};
    const future=new Date(Date.now()+86400000);
    assert.equal(await expireUndispatchedWhatsappPix(identity,future),false);
    assert.equal((await prisma.product.findUniqueOrThrow({where:{id:fixture.products.a.id}})).stock,3);
    // Simulate a separate crash before dispatch, not a production retry.
    await prisma.orderPaymentAttempt.update({where:{id:attempt.id},data:{status:'PENDING',providerStatus:'whatsapp_pix_reserved'}});
    const results=await Promise.all([expireUndispatchedWhatsappPix(identity,future),expireUndispatchedWhatsappPix(identity,future)]);
    assert.equal(results.filter(Boolean).length,1);
    assert.equal((await prisma.product.findUniqueOrThrow({where:{id:fixture.products.a.id}})).stock,5);
    assert.equal((await prisma.order.findUniqueOrThrow({where:{id:order.id}})).status,'CANCELADO');
  }finally{
    orderPixPaymentService.createPixPayment=originalCreate;
    for(const [key,value] of Object.entries(previous)){
      if(value===undefined)delete process.env[key];else process.env[key]=value;
    }
    await resetTenantE2EDatabase();
    await Promise.all([prisma.$disconnect(),runtimePrisma.$disconnect()]);
  }
});

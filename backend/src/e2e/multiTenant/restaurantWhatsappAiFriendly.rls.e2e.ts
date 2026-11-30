import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {interpretRestaurantWhatsappAiText, type RestaurantWhatsappAiTextCompletion} from '../../modules/restaurantWhatsappAi/services/RestaurantWhatsappAiTextService.js';
import {prisma,runtimePrisma,resetTenantE2EDatabase,seedTenantE2EFixture} from './tenantE2EHarness.js';

test('friendly checkout keeps revisions private and requires exact explicit amount', {timeout:120_000}, async()=>{
  const env={RESTAURANT_WHATSAPP_AI_ENABLED:'true',RESTAURANT_WHATSAPP_AI_CHECKOUT_ENABLED:'true',
    RESTAURANT_WHATSAPP_AI_FRIENDLY_ENABLED:'true',RESTAURANT_WHATSAPP_AI_PILOT_IDS:'',RESTAURANT_WHATSAPP_AI_IDENTITY_KEY:'12'.repeat(32)};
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
    assert.equal(calls,0);
  }finally{
    for(const [key,value] of Object.entries(previous)){
      if(value===undefined)delete process.env[key];else process.env[key]=value;
    }
    await resetTenantE2EDatabase();
    await Promise.all([prisma.$disconnect(),runtimePrisma.$disconnect()]);
  }
});

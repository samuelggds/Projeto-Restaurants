import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { withTenantDbContext } from '../../database/tenantDbContext.js';
import { interpretRestaurantWhatsappAiText, type RestaurantWhatsappAiTextCompletion } from '../../modules/restaurantWhatsappAi/services/RestaurantWhatsappAiTextService.js';
import { parseCartState } from '../../modules/restaurantWhatsappAi/domain/restaurantWhatsappAiCartPolicy.js';
import { deriveRestaurantWhatsappAiKeys } from '../../modules/restaurantWhatsappAi/domain/restaurantWhatsappAiSessionPolicy.js';
import { prisma,runtimePrisma,resetTenantE2EDatabase,seedTenantE2EFixture } from './tenantE2EHarness.js';

test('cart proposals, modifications, customizations and confirmation remain tenant and consumer bound', {timeout:120_000},async()=>{
  const env={RESTAURANT_WHATSAPP_AI_ENABLED:'true',RESTAURANT_WHATSAPP_AI_PILOT_IDS:'',
    RESTAURANT_WHATSAPP_AI_IDENTITY_KEY:'12'.repeat(32),RESTAURANT_WHATSAPP_AI_TENANT_MONTHLY_MICROS:'4000',
    RESTAURANT_WHATSAPP_AI_PLATFORM_MONTHLY_MICROS:'8000'};
  const previous=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
  await resetTenantE2EDatabase();
  try {
    const fixture=await seedTenantE2EFixture();
    const a=fixture.restaurants.a.id,b=fixture.restaurants.b.id;
    Object.assign(process.env,{...env,RESTAURANT_WHATSAPP_AI_PILOT_IDS:[a,b].join(',')});
    await prisma.restaurantSettings.updateMany({where:{restaurantId:{in:[a,b]}},
      data:{whatsappEnabled:true,acceptsPickup:true,isOpenForOrders:true}});
    const inputA={instanceName:['gastronexa-test',a,'0123456789abcdef'].join('-'),webhookToken:'a'.repeat(64)};
    const inputB={instanceName:['gastronexa-test',b,'fedcba9876543210'].join('-'),webhookToken:'b'.repeat(64)};
    for(const [restaurantId,input] of [[a,inputA],[b,inputB]] as const){
      const hash=createHash('sha256').update(input.webhookToken).digest('hex');
      await prisma.$executeRaw`INSERT INTO "RestaurantWhatsappConnection" ("restaurantId","provider","externalInstanceId","instanceTokenCiphertext","webhookSecretHash","status")
        VALUES (${restaurantId},'EVOLUTION',${input.instanceName},'fixture-only',${hash},'CONNECTED')`;
    }
    await prisma.product.update({where:{id:fixture.products.a.id},data:{stock:5}});
    const custom=await prisma.product.create({data:{restaurantId:a,categoryId:fixture.categories.a.id,
      name:'Pizza especial',price:30,saleMode:'BUILDABLE',stock:4}});
    const cheese=await prisma.ingredient.create({data:{restaurantId:a,name:'Queijo extra',price:5}});
    const onion=await prisma.ingredient.create({data:{restaurantId:a,name:'Cebola',price:0}});
    const group=await prisma.productOptionGroup.create({data:{restaurantId:a,productId:custom.id,
      name:'Adicionais',required:true,selectionType:'SINGLE',minSelections:1,maxSelections:1}});
    await prisma.productOption.create({data:{restaurantId:a,groupId:group.id,ingredientId:cheese.id,additionalPrice:5}});
    await prisma.productCompositionItem.create({data:{restaurantId:a,productId:custom.id,ingredientId:onion.id,removable:true}});
    const before=await prisma.order.count();
    const phone='5585999991234';
    let n=0,calls=0;
    const fake:RestaurantWhatsappAiTextCompletion=async request=>{
      calls++;
      const decoded=JSON.parse(request.user) as {produtos:Array<{ref:number}>};
      return {raw:JSON.stringify({kind:'QUOTE_PICKUP',items:[{ref:decoded.produtos[0].ref,quantity:2}]}),
        usage:{inputTokens:100,outputTokens:20}};
    };
    const send=async(input:typeof inputA,text:string,id='cart-'+String(++n),sender=phone)=>{
      return interpretRestaurantWhatsappAiText(input,{event:'messages.upsert',instance:input.instanceName,
        data:{key:{id,remoteJid:sender+'@s.whatsapp.net',fromMe:false},
          messageTimestamp:Math.floor(Date.now()/1000),message:{conversation:text}}},fake);
    };
    const reply=async(input:typeof inputA,text:string,id?:string,sender?:string)=>{
      const result=await send(input,text,id,sender);
      assert.equal(result.status,'REPLY');
      if(result.status!=='REPLY')throw new Error('Expected cart reply');
      return result.body;
    };
    const code=(body:string,prefix:string)=>{
      const match=body.match(new RegExp('\\b'+prefix+'[a-f0-9]{12}\\b','u'));
      assert.ok(match,body);
      return match[0];
    };
    const state=async(restaurantId:number,input:typeof inputA,sender=phone)=>{
      const key=deriveRestaurantWhatsappAiKeys({restaurantId,instance:input.instanceName,webhookToken:input.webhookToken,
        jid:sender+'@s.whatsapp.net',messageId:'unused'});
      assert.ok(key);
      return withTenantDbContext(restaurantId,async db=>{
        const [row]=await db.$queryRaw<Array<{state:unknown}>>`SELECT "state" FROM "RestaurantWhatsappAiCart"
          WHERE "restaurantId"=${restaurantId} AND "conversationKey"=${key.conversationKey}`;
        return row?parseCartState(row.state):null;
      });
    };
    const proposal=await reply(inputA,'Quero dois Produto A');
    assert.match(proposal,/50,00/u);
    const p=code(proposal,'p');
    assert.equal((await state(a,inputA))?.lines.length,0);
    assert.match(await reply(inputB,'aceitar '+p),/código|cardápio/iu);
    assert.match(await reply(inputA,'aceitar '+p,undefined,'5585888881234'),/código|cardápio/iu);
    const accepted=await reply(inputA,'aceitar '+p,'accepted');
    const c=code(accepted,'c');
    assert.equal((await state(a,inputA))?.lines[0].quantity,2);
    assert.deepEqual(await send(inputA,'aceitar '+p,'accepted'),{status:'NO_REPLY'});
    const confirmed=await reply(inputA,'confirmar '+c);
    const confirmedCode=code(confirmed,'c');
    assert.equal((await state(a,inputA))?.confirmed,true);
    const changed=await reply(inputA,'quantidade '+confirmedCode+' 1 1');
    assert.match(changed,/25,00/u);
    assert.equal((await state(a,inputA))?.confirmed,false);
    assert.match(await reply(inputA,'confirmar '+confirmedCode),/código|cardápio/iu);
    const menu=await reply(inputA,'montar pedido');
    assert.equal(menu.includes(fixture.products.b.name),false);
    const m=code(menu,'m');
    const option=await reply(inputA,'opcoes '+m+' 2');
    assert.match(option,/Queijo extra/u);
    const o=code(option,'o');
    const missing=await reply(inputA,'personalizar '+o+' 1 sem 2');
    assert.match(missing,/validar/u);
    assert.equal((await state(a,inputA))?.lines.length,1);
    const personalized=await reply(inputA,'personalizar '+o+' 1 opcoes 1 sem 2');
    assert.match(personalized,/60,00/u);
    assert.match(personalized,/sem Cebola/u);
    const revised=code(personalized,'c');
    assert.equal((await state(a,inputA))?.lines.length,2);
    const removed=await reply(inputA,'remover '+revised+' 1');
    assert.match(removed,/35,00/u);
    assert.equal((await state(a,inputA))?.lines[0].productId,custom.id);
    assert.equal((await state(a,inputA))?.confirmed,false);
    const confirm=await reply(inputA,'confirmar '+code(removed,'c'));
    assert.equal((await state(a,inputA))?.confirmed,true);
    await prisma.product.update({where:{id:custom.id},data:{stock:0}});
    await reply(inputA,'confirmar '+code(confirm,'c'));
    assert.equal((await state(a,inputA))?.confirmed,false);
    assert.equal((await state(a,inputA))?.quote,null);
    assert.equal(calls,1,'explicit cart commands do not invoke the model');
    assert.deepEqual(await runtimePrisma.$queryRaw`SELECT "state" FROM "RestaurantWhatsappAiCart"`,[]);
    await withTenantDbContext(b,async db=>{
      assert.deepEqual(await db.$queryRaw`SELECT "state" FROM "RestaurantWhatsappAiCart" WHERE "restaurantId"=${a}`,[]);
      assert.equal(await db.$executeRaw`UPDATE "RestaurantWhatsappAiCart" SET "state"='{}'::jsonb WHERE "restaurantId"=${a}`,0);
    });
    assert.equal(await prisma.order.count(),before);
    assert.equal((await prisma.product.findUniqueOrThrow({where:{id:fixture.products.a.id}})).stock,5);
  }finally{
    for(const [key,value] of Object.entries(previous)){
      if(value===undefined)delete process.env[key];else process.env[key]=value;
    }
    await resetTenantE2EDatabase();
    await Promise.all([prisma.$disconnect(),runtimePrisma.$disconnect()]);
  }
});

import { mercadoPagoConnectionFingerprint } from '../../restaurantSettings/services/RestaurantPaymentCredentialsService.js';
import { searchMercadoPagoPixByReference } from '../../payments/providers/mercadoPagoClient.js';
import { OrderStatus, PaymentMethod, OrderPaymentAttemptStatus } from '@prisma/client';
import { withTenantDbContext, type TenantDbClient } from '../../../database/tenantDbContext.js';
import { onlinePaymentExpiresAt } from '../../payments/domain/onlinePaymentPolicy.js';
import orderPixPaymentService from '../../orders/services/OrderPixPaymentService.js';
import finalizeOrderPixPaymentService from '../../orders/services/FinalizeOrderPixPaymentService.js';
import { restoreOrderItemsStock } from '../../orders/services/restoreOrderItemsStock.js';
import { matchesOrderPaymentEvidence } from '../../orders/utils/paymentEvidence.js';
import { WHATSAPP_PIX_RESERVED, WHATSAPP_PIX_DISPATCHED, WHATSAPP_PIX_LINKED, WHATSAPP_PIX_MARKERS,
  WHATSAPP_PIX_PENDING_REVIEW, WHATSAPP_PIX_UNAVAILABLE, isMercadoPagoPixId, safeWhatsappPixPayload } from '../domain/restaurantWhatsappAiPixPolicy.js';

type Keys={actor:string;key:string};
type OrderIdentity={restaurantId:number;orderId:number;keys:Keys};
type Gateway=Pick<typeof orderPixPaymentService,'createPixPayment'|'getPaymentStatus'|'recoverExistingPixPayment'>;
const money=(value:unknown)=>Number(value).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});

export async function whatsappPixSettingsReady(db:TenantDbClient,restaurantId:number){
  const settings=await db.restaurantSettings.findUnique({where:{restaurantId},select:{
    acceptsPix:true,pixProvider:true,mercadoPagoAccessToken:true,mercadoPagoRefreshToken:true,mercadoPagoPublicKey:true,mercadoPagoConnectionId:true,
  }});
  return Boolean(settings?.acceptsPix&&settings.pixProvider==='MERCADO_PAGO'&&settings.mercadoPagoAccessToken&&settings.mercadoPagoRefreshToken&&mercadoPagoConnectionFingerprint(settings));
}

export async function hasUnresolvedWhatsappPix(db:TenantDbClient,restaurantId:number,actor:string){
  return Boolean(await db.orderPaymentAttempt.findFirst({where:{
    restaurantId,method:PaymentMethod.PIX,provider:'MERCADO_PAGO',providerStatus:{in:WHATSAPP_PIX_MARKERS},status:{in:[OrderPaymentAttemptStatus.PENDING,OrderPaymentAttemptStatus.PROCESSING]},
    order:{creationActor:actor,paid:false,OR:[
      {status:{not:OrderStatus.CANCELADO}},
      {pixPaymentId:null},
    ]},
  },select:{id:true}}));
}

async function accountFingerprint(db:TenantDbClient,restaurantId:number){
  const row=await db.restaurantSettings.findUnique({where:{restaurantId},select:{mercadoPagoPublicKey:true,mercadoPagoConnectionId:true,mercadoPagoAccessToken:true,pixProvider:true}});
  if(!row?.mercadoPagoPublicKey||!row.mercadoPagoAccessToken||row.pixProvider!=='MERCADO_PAGO')return null;
  return mercadoPagoConnectionFingerprint(row);
}
export async function registerWhatsappPixAttempt(db:TenantDbClient,order:{id:number;restaurantId:number;total:unknown},keys:Keys){
  const amount=Number(order.total);
  if(!Number.isFinite(amount)||amount<=0)throw new Error('Invalid Pix amount.');
  const fingerprint=await accountFingerprint(db,order.restaurantId);
  if(!fingerprint)throw new Error('Pix account unavailable.');
  const expiresAt=onlinePaymentExpiresAt();
  await db.orderPaymentAttempt.create({data:{
    restaurantId:order.restaurantId,orderId:order.id,method:PaymentMethod.PIX,provider:'MERCADO_PAGO',
    status:OrderPaymentAttemptStatus.PENDING,providerStatus:WHATSAPP_PIX_RESERVED,amount,
    idempotencyKey:keys.key,expiresAt,whatsappPixAccountFingerprint:fingerprint,
  }});
  await db.order.updateMany({where:{id:order.id,restaurantId:order.restaurantId},data:{pixExpiresAt:expiresAt,whatsappPixCheckout:true}});
}

export async function findWhatsappPixOrder(db:TenantDbClient,restaurantId:number,keys:Keys){
  return db.order.findFirst({where:{restaurantId,creationActor:keys.actor,creationRequestKey:keys.key,
    paymentMethod:PaymentMethod.PIX,payOnDelivery:false},select:{id:true}});
}

async function load(db:TenantDbClient,identity:OrderIdentity){
  const {restaurantId,orderId,keys}=identity;
  const order=await db.order.findFirst({where:{id:orderId,restaurantId,creationActor:keys.actor,creationRequestKey:keys.key,
    paymentMethod:PaymentMethod.PIX,payOnDelivery:false,whatsappPixCheckout:true},select:{
    id:true,restaurantId:true,total:true,itemsSubtotal:true,couponDiscount:true,deliveryFeeAmount:true,
    type:true,status:true,paid:true,pixPaymentId:true,pixExpiresAt:true,address:true,number:true,district:true,city:true,state:true,
  }});
  if(!order)return null;
  const attempt=await db.orderPaymentAttempt.findFirst({where:{restaurantId,orderId,method:PaymentMethod.PIX,
    provider:'MERCADO_PAGO',idempotencyKey:keys.key,providerStatus:{in:WHATSAPP_PIX_MARKERS}}});
  if(!attempt||Number(attempt.amount)!==Number(order.total)||!attempt.expiresAt)return null;
  return {order,attempt};
}

/** Exactly one durable dispatch claim. A crashed/uncertain dispatch is not
 * retried, even with the same provider key. No HTTP call inside a transaction.
 */
export async function claimWhatsappPixDispatch(db:TenantDbClient,identity:OrderIdentity){
  const current=await load(db,identity);
  if(!current||current.order.paid||current.order.status!==OrderStatus.PENDENTE||
    current.order.pixPaymentId||current.attempt.expiresAt!.getTime()<=Date.now()||
    !await whatsappPixSettingsReady(db,identity.restaurantId))return null;
  if(current.attempt.whatsappPixAccountFingerprint!==await accountFingerprint(db,identity.restaurantId))return null;
  const changed=await db.orderPaymentAttempt.updateMany({where:{id:current.attempt.id,restaurantId:identity.restaurantId,
    status:OrderPaymentAttemptStatus.PENDING,providerStatus:WHATSAPP_PIX_RESERVED},
    data:{status:OrderPaymentAttemptStatus.PROCESSING,providerStatus:WHATSAPP_PIX_DISPATCHED}});
  return changed.count===1?current:null;
}

function evidenceMatches(remote:Awaited<ReturnType<Gateway['getPaymentStatus']>>,identity:OrderIdentity,paymentId:string,total:unknown){
  return remote.provider==='MERCADO_PAGO'&&remote.paymentId===paymentId&&remote.sameRestaurant===true&&'paymentMethodId' in remote&&remote.paymentMethodId==='pix'&&
    'metadataRestaurantId' in remote&&remote.metadataRestaurantId===String(identity.restaurantId)&&
    remote.externalReference==='orderpix:'+identity.restaurantId+':'+identity.orderId&&
    matchesOrderPaymentEvidence({expectedAmount:total,providerAmount:remote.amount,providerCurrency:remote.currency});
}

async function bindPayment(identity:OrderIdentity,paymentId:string){
  return withTenantDbContext(identity.restaurantId,async db=>{
    const current=await load(db,identity);
    if(!current||!current.attempt.whatsappPixAccountFingerprint||current.attempt.whatsappPixAccountFingerprint!==await accountFingerprint(db,identity.restaurantId)||current.attempt.providerStatus!==WHATSAPP_PIX_DISPATCHED||
      current.order.status===OrderStatus.CANCELADO||
      (current.order.pixPaymentId&&current.order.pixPaymentId!==paymentId))return false;
    const changed=await db.order.updateMany({where:{id:identity.orderId,restaurantId:identity.restaurantId,
      status:OrderStatus.PENDENTE,paid:false,OR:[{pixPaymentId:null},{pixPaymentId:paymentId}]},
      data:{pixPaymentId:paymentId,pixExpiresAt:current.attempt.expiresAt}});
    if(changed.count!==1)return false;
    const linked=await db.orderPaymentAttempt.updateMany({where:{id:current.attempt.id,restaurantId:identity.restaurantId,
      providerStatus:WHATSAPP_PIX_DISPATCHED},data:{providerPaymentId:paymentId,providerStatus:WHATSAPP_PIX_LINKED}});
    if(linked.count!==1)throw new Error('Pix attempt changed concurrently.');
    return true;
  });
}

/** Only call after the authenticated session claimed a newly registered
 * attempt. Never use a customer-provided payment ID or amount.
 */
export async function dispatchWhatsappPix(identity:OrderIdentity,claimed:NonNullable<Awaited<ReturnType<typeof claimWhatsappPixDispatch>>>,
  name:string,gateway:Gateway=orderPixPaymentService){
  try{
    const {order,attempt}=claimed;
    const expectedMercadoPagoConnection=attempt.whatsappPixAccountFingerprint;
    if(!expectedMercadoPagoConnection)return WHATSAPP_PIX_PENDING_REVIEW;
    const result=await gateway.createPixPayment({
      restaurantId:identity.restaurantId,orderId:identity.orderId,type:order.type,paymentMethod:'PIX',pixProvider:'MERCADO_PAGO',
      items:[],orderTotal:Number(order.total),orderSubtotal:Number(order.itemsSubtotal)-Number(order.couponDiscount),
      orderDeliveryFee:Number(order.deliveryFeeAmount),address:order.address||undefined,number:order.number||undefined,
      district:order.district||undefined,city:order.city||undefined,state:order.state||undefined,
      customerName:name,expiresAt:attempt.expiresAt,idempotencyKey:attempt.idempotencyKey,expectedMercadoPagoConnection,
    });
    if(result.provider!=='MERCADO_PAGO'||!isMercadoPagoPixId(result.paymentId))return WHATSAPP_PIX_PENDING_REVIEW;
    const remote=await gateway.getPaymentStatus({restaurantId:identity.restaurantId,paymentId:result.paymentId,expectedMercadoPagoConnection});
    if(!evidenceMatches(remote,identity,result.paymentId,order.total))return WHATSAPP_PIX_PENDING_REVIEW;
    if(!await bindPayment(identity,result.paymentId))return WHATSAPP_PIX_PENDING_REVIEW;
    return consultWhatsappPix(identity,gateway);
  }catch{return WHATSAPP_PIX_PENDING_REVIEW;}
}

/** Read/reconcile the original charge only. No POST or replacement charge on
 * repeat commands, ambiguous results, expiry or missing provider IDs.
 */
export async function consultWhatsappPix(identity:OrderIdentity,gateway:Gateway=orderPixPaymentService){
  try{
    const current=await withTenantDbContext(identity.restaurantId,db=>load(db,identity));
    if(!current)return WHATSAPP_PIX_UNAVAILABLE;
    const {order,attempt}=current;
    if(order.status===OrderStatus.CANCELADO)return 'Pedido cancelado. Não pague a cobrança. Solicite um atendente se já pagou.';
    if(order.paid)return 'Pagamento confirmado pelo sistema. Total: '+money(order.total)+'.';
    const expectedMercadoPagoConnection=attempt.whatsappPixAccountFingerprint;
    if(!expectedMercadoPagoConnection||expectedMercadoPagoConnection!==await withTenantDbContext(identity.restaurantId,db=>accountFingerprint(db,identity.restaurantId)))return WHATSAPP_PIX_PENDING_REVIEW;
    if(!order.pixPaymentId&&attempt.providerStatus===WHATSAPP_PIX_DISPATCHED){
      const recovered=await searchMercadoPagoPixByReference(identity.restaurantId,identity.orderId,attempt.createdAt,expectedMercadoPagoConnection);
      if(!recovered)return WHATSAPP_PIX_PENDING_REVIEW;
      const evidence=await gateway.getPaymentStatus({restaurantId:identity.restaurantId,paymentId:recovered,expectedMercadoPagoConnection});
      if(!evidenceMatches(evidence,identity,recovered,order.total)||!await bindPayment(identity,recovered))return WHATSAPP_PIX_PENDING_REVIEW;
      return consultWhatsappPix(identity,gateway);
    }
    const paymentId=order.pixPaymentId;
    if(!isMercadoPagoPixId(paymentId)||attempt.providerStatus!==WHATSAPP_PIX_LINKED||
      attempt.providerPaymentId!==paymentId)return WHATSAPP_PIX_PENDING_REVIEW;
    const remote=await gateway.getPaymentStatus({restaurantId:identity.restaurantId,paymentId,expectedMercadoPagoConnection});
    if(!evidenceMatches(remote,identity,paymentId,order.total))return WHATSAPP_PIX_PENDING_REVIEW;
    if(remote.isApproved){
      const confirmed=await finalizeOrderPixPaymentService.execute({restaurantId:identity.restaurantId,orderId:identity.orderId,paymentId});
      return confirmed?.paid&&confirmed.status!==OrderStatus.CANCELADO?'Pagamento confirmado pelo sistema. Total: '+money(order.total)+'.':WHATSAPP_PIX_PENDING_REVIEW;
    }
    if(!remote.isApproved&&['cancelled','canceled','rejected','expired'].includes(remote.status)){
      const cancelled=await expireLinkedWhatsappPix(identity,paymentId,expectedMercadoPagoConnection,remote.status);
      return cancelled?'Cobrança Pix encerrada. Pedido cancelado e estoque liberado.':WHATSAPP_PIX_PENDING_REVIEW;
    }
    if(order.status!==OrderStatus.PENDENTE||!order.pixExpiresAt||order.pixExpiresAt.getTime()<=Date.now()||
      !['pending','in_process'].includes(remote.status))return WHATSAPP_PIX_PENDING_REVIEW;
    const recovered=await gateway.recoverExistingPixPayment({restaurantId:identity.restaurantId,paymentId,expectedMercadoPagoConnection});
    const code=safeWhatsappPixPayload(recovered.qrCode);
    if(!code||recovered.provider!=='MERCADO_PAGO'||recovered.paymentId!==paymentId||
      recovered.externalReference!==remote.externalReference||Number(recovered.totalAmount)!==Number(order.total)||
      recovered.isApproved||!['pending','in_process'].includes(recovered.status))return WHATSAPP_PIX_PENDING_REVIEW;
    const fresh=await withTenantDbContext(identity.restaurantId,db=>load(db,identity));
    if(!fresh||fresh.order.paid||fresh.order.status!==OrderStatus.PENDENTE||fresh.order.pixPaymentId!==paymentId||
      !fresh.order.pixExpiresAt||fresh.order.pixExpiresAt.getTime()<=Date.now())return WHATSAPP_PIX_PENDING_REVIEW;
    return ['Pedido registrado. Pagamento Pix pendente. Total: '+money(order.total),
      'Pix copia e cola:',code,'Validade: '+fresh.order.pixExpiresAt.toISOString(),
      'O pedido só será liberado após confirmação do pagamento.'].join('\n');
  }catch{return WHATSAPP_PIX_PENDING_REVIEW;}
}

/** Only an expired, never-dispatched reservation can be released without
 * remote evidence. CAS of attempt and order plus stock restoration are atomic. */
export async function expireUndispatchedWhatsappPix(identity:OrderIdentity,now:Date){
  return withTenantDbContext(identity.restaurantId,async db=>{
    const current=await load(db,identity);
    if(!current||current.order.paid||current.order.status!==OrderStatus.PENDENTE||current.order.pixPaymentId||
       current.attempt.providerStatus!==WHATSAPP_PIX_RESERVED||!current.attempt.expiresAt||current.attempt.expiresAt>now)return false;
    const claim=await db.orderPaymentAttempt.updateMany({where:{id:current.attempt.id,restaurantId:identity.restaurantId,
      status:OrderPaymentAttemptStatus.PENDING,providerStatus:WHATSAPP_PIX_RESERVED},
      data:{status:OrderPaymentAttemptStatus.EXPIRED,finalizedAt:now}});
    if(claim.count!==1)return false;
    const order=await db.order.findFirst({where:{id:identity.orderId,restaurantId:identity.restaurantId},include:{items:true}});
    if(!order)throw new Error('Order unavailable.');
    const changed=await db.order.updateMany({where:{id:order.id,restaurantId:identity.restaurantId,paid:false,status:OrderStatus.PENDENTE,pixPaymentId:null},
      data:{status:OrderStatus.CANCELADO}});
    if(changed.count!==1)throw new Error('Order changed concurrently.');
    await restoreOrderItemsStock(db,order);
    return true;
  });
}

// Only invoked with server-verified terminal gateway evidence. Lock order
// first (same order as the finalizer) and atomically close attempt + stock.
async function expireLinkedWhatsappPix(identity:OrderIdentity,paymentId:string,connection:string,remoteStatus:string){
  return withTenantDbContext(identity.restaurantId,async db=>{
    await db.$queryRaw`SELECT "id" FROM "Order" WHERE "id"=${identity.orderId}
      AND "restaurantId"=${identity.restaurantId} FOR UPDATE`;
    const current=await load(db,identity);
    if(!current||current.order.paid||current.order.status!==OrderStatus.PENDENTE||
      current.order.pixPaymentId!==paymentId||current.attempt.providerPaymentId!==paymentId||
      current.attempt.providerStatus!==WHATSAPP_PIX_LINKED||current.attempt.whatsappPixAccountFingerprint!==connection||
      await accountFingerprint(db,identity.restaurantId)!==connection)return false;
    const claim=await db.orderPaymentAttempt.updateMany({where:{id:current.attempt.id,restaurantId:identity.restaurantId,
      status:OrderPaymentAttemptStatus.PROCESSING,providerStatus:WHATSAPP_PIX_LINKED,providerPaymentId:paymentId},
      data:{status:remoteStatus==='rejected'?OrderPaymentAttemptStatus.DECLINED:remoteStatus==='expired'?OrderPaymentAttemptStatus.EXPIRED:OrderPaymentAttemptStatus.CANCELED,
        finalizedAt:new Date(),providerStatusDetail:remoteStatus}});
    if(claim.count!==1)return false;
    const order=await db.order.findFirst({where:{id:identity.orderId,restaurantId:identity.restaurantId},include:{items:true}});
    if(!order)throw new Error('Order unavailable.');
    const changed=await db.order.updateMany({where:{id:order.id,restaurantId:identity.restaurantId,paid:false,status:OrderStatus.PENDENTE,pixPaymentId:paymentId},
      data:{status:OrderStatus.CANCELADO}});
    if(changed.count!==1)throw new Error('Order changed concurrently.');
    await restoreOrderItemsStock(db,order);
    return true;
  });
}

import { prepareWhatsappPixCancellation, type PixCancellationDispatch } from './RestaurantWhatsappAiPixService.js';
import { restaurantWhatsappAiPixCancellationEnabled } from '../domain/restaurantWhatsappAiPixPolicy.js';
import { OrderStatus, OrderRefundStatus, OrderType, PaymentMethod, type Prisma } from '@prisma/client';
import type { TenantDbClient } from '../../../database/tenantDbContext.js';
import { realtimePublisher as io } from '../../../realtime/realtimePublisher.js';
import { notifyCustomerOrderStatusChanged } from '../../../services/customerNotifier.js';
import { restoreOrderItemsStock } from '../../orders/services/restoreOrderItemsStock.js';
import { releaseCouponRedemptionForOrder } from '../../orders/services/couponRedemptionLifecycle.js';
import orderCapacityQueueService from '../../orders/services/OrderCapacityQueueService.js';
import { pickupCheckoutKeys } from '../domain/restaurantWhatsappAiCheckoutPolicy.js';
import { matchesOrderCancellationCode, orderCancellationCode, type WhatsappOrderChange } from '../domain/restaurantWhatsappAiOrderChangePolicy.js';

type Identity={restaurantId:number;conversationKey:string};
type Cancelled={id:number;restaurantId:number;userId:number|null;type:OrderType;updatedAt:Date};
type Result={body:string;cancelled?:Cancelled;pixCancellation?:PixCancellationDispatch};
const unavailable='Não consegui confirmar um pedido elegível para alteração ou cancelamento automático. 😊 Se já existe um pedido, solicite um atendente. Se ainda não finalizou, envie "ver carrinho" para editar os itens.';
const blocked='Para sua segurança, esse pedido precisa ser conferido por um atendente. Não cancelei o pedido nem alterei pagamentos.';
const stale='A confirmação mudou ou expirou. Nenhum pedido foi cancelado por esta solicitação. Envie "cancelar pedido" para conferir novamente.';

function eligible(restaurantId:number,actor:string):Prisma.OrderWhereInput {
  return {
    restaurantId,creationActor:actor,creationRequestKey:{not:null},
    status:OrderStatus.PENDENTE,paid:false,paidAt:null,whatsappPixCheckout:false,
    payOnDeliveryMethod:PaymentMethod.DINHEIRO,
    AND:[
      {OR:[{paymentMethod:null},{paymentMethod:PaymentMethod.DINHEIRO}]},
      {OR:[{type:OrderType.RETIRADA,payOnDelivery:false},{type:OrderType.DELIVERY,payOnDelivery:true}]},
    ],
    refundStatus:OrderRefundStatus.NOT_REQUESTED,pixPaymentId:null,pixExpiresAt:null,cardCheckoutSessionId:null,
    paymentProof:null,paymentProofImage:null,tableId:null,tableSessionId:null,participantId:null,nfcComandaId:null,
    preparationStartedAt:null,readyAt:null,assignedCourierId:null,deliveryStartedAt:null,deliveredAt:null,
    paymentAttempts:{none:{}},kitchenPrintJobs:{none:{}},externalDeliveryDispatch:{is:null},
    externalDeliveryQuotes:{none:{}},
  };
}

/** Must be called from the active authenticated conversation transaction.
 * No provider call, payment mutation, or model output can enter this path. */
export async function resolveWhatsappOrderChange(db:TenantDbClient,identity:Identity,command:WhatsappOrderChange):Promise<Result>{
  const {restaurantId,conversationKey}=identity;
  const actor=pickupCheckoutKeys(conversationKey,'order-change').actor;
  const recent={restaurantId,creationActor:actor,creationRequestKey:{not:null},
    status:{notIn:[OrderStatus.CANCELADO,OrderStatus.ENTREGUE]},createdAt:{gte:new Date(Date.now()-24*60*60_000)}};
  const candidates=await db.order.findMany({where:recent,select:{id:true},orderBy:{id:'desc'},take:2});
  if(candidates.length!==1)return {body:unavailable};
  const id=candidates[0].id;
  // Serialize with the existing pickup reservation and competing state/payment transitions.
  await db.$queryRaw`SELECT "id" FROM "Order" WHERE "id"=${id} AND "restaurantId"=${restaurantId} FOR UPDATE`;
  const where={...eligible(restaurantId,actor),id,createdAt:recent.createdAt};
  const order=await db.order.findFirst({where,include:{items:true,user:{select:{name:true,phone:true}},restaurant:{select:{name:true,whatsapp:true}}}});
  if(!order){
    if(!restaurantWhatsappAiPixCancellationEnabled())return {body:blocked};
    return prepareWhatsappPixCancellation(db,{restaurantId,conversationKey},id,actor,command);
  }
  // Even terminal historical attempts are excluded until their financial history is reviewed.
  const payments=await db.$queryRaw<Array<{id:number}>>`
    SELECT "id" FROM "DeliveryPayment" WHERE "orderId"=${id} AND "restaurantId"=${restaurantId} LIMIT 1`;
  if(payments.length)return {body:blocked};
  const totalCents=Math.round(Number(order.total)*100);
  if(!Number.isSafeInteger(totalCents)||totalCents<=0)return {body:blocked};
  const scope={restaurantId,conversationKey,orderId:id,updatedAt:order.updatedAt,totalCents};
  if(command.kind!=='CONFIRM_CANCEL'){
    const amount=(totalCents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
    const mode=order.type===OrderType.RETIRADA?'retirada':'entrega';
    return {body:[
      command.kind==='CHANGE'?'Claro! 😊 Para alterar seu pedido registrado, primeiro precisamos cancelar o original. Você poderá montar um novo pedido depois.':'Tudo bem! 😊 Vamos conferir antes de cancelar.',
      'Pedido de '+mode+' • '+amount+' • pagamento em dinheiro',
      'Se deseja cancelar este pedido, envie por texto:',
      'Confirmo o cancelamento '+orderCancellationCode(scope),
      'O código é temporário (até 10 minutos). Nenhum pedido foi cancelado ainda.',
    ].join('\n\n')};
  }
  if(!matchesOrderCancellationCode(scope,command.code))return {body:stale};
  const changed=await db.order.updateMany({where:{...where,updatedAt:order.updatedAt},data:{status:OrderStatus.CANCELADO}});
  if(changed.count!==1)return {body:stale};
  await restoreOrderItemsStock(db,order);
  await releaseCouponRedemptionForOrder(id,restaurantId,db);
  await db.auditLog.create({data:{restaurantId,userId:order.userId,action:'WHATSAPP_CUSTOMER_CANCELLED_ORDER',
    resource:'Order:'+id,result:'SUCCESS',metadata:{source:'RESTAURANT_WHATSAPP_AI',previousStatus:'PENDENTE',paymentMethod:'DINHEIRO'}}});
  await notifyCustomerOrderStatusChanged({restaurantId,customerPhone:order.user?.phone,customerName:order.user?.name,
    restaurantName:order.restaurant.name,restaurantWhatsapp:order.restaurant.whatsapp,orderId:id,publicId:order.publicId,
    orderType:order.type,status:OrderStatus.CANCELADO},db);
  const updated=await db.order.findFirstOrThrow({where:{id,restaurantId},select:{id:true,restaurantId:true,userId:true,type:true,updatedAt:true}});
  return {body:'✅ *Pedido cancelado!*\n\nNenhum pagamento foi realizado pela IA. Se quiser refazer seu pedido, envie "ver cardápio" e vamos montar um novo. 😋',cancelled:updated};
}

/** Transaction already committed. Do not repeat the cancellation if a realtime
 * side effect fails; canonical state is in PostgreSQL. */
export async function publishWhatsappOrderCancellation(order:Cancelled){
  const event={id:order.id,status:OrderStatus.CANCELADO,type:order.type,updatedAt:order.updatedAt.toISOString()};
  try{
    io.to('restaurant:'+order.restaurantId).emit('order:status-changed',event);
    io.to('guest-order:'+order.id).emit('order:status-changed',event);
    if(order.userId)io.to('user:'+order.userId).emit('order:status-changed',event);
  }catch{/* Database remains authoritative. */}
  await orderCapacityQueueService.drainAfterCapacityChange(order.restaurantId);
}

import prisma from '../../../config/prisma.js';
import { expireUndispatchedWhatsappPix, consultWhatsappPix } from './RestaurantWhatsappAiPixService.js';

// Bounded rotating pages; query only non-RLS order identifiers globally.
// Each attempt lookup/mutation runs inside the tenant context.
export async function reconcileWhatsappPixBatch(now=new Date()){
  const where={whatsappPixCheckout:true,paid:false,status:'PENDENTE' as const,
    createdAt:{lte:new Date(now.getTime()-90_000)}};
  const count=await prisma.order.count({where});
  if(!count)return {checked:0,expired:0};
  const size=10;
  const page=Math.floor(now.getTime()/60_000)%Math.ceil(count/size);
  const rows=await prisma.order.findMany({where,skip:page*size,take:size,orderBy:{id:'asc'},
    select:{id:true,restaurantId:true,creationActor:true,creationRequestKey:true}});
  let expired=0;
  for(const row of rows){
    if(!row.creationActor||!row.creationRequestKey)continue;
    const identity={restaurantId:row.restaurantId,orderId:row.id,keys:{actor:row.creationActor,key:row.creationRequestKey}};
    if(await expireUndispatchedWhatsappPix(identity,now)){expired++;continue;}
    await consultWhatsappPix(identity);
  }
  return {checked:rows.length,expired};
}

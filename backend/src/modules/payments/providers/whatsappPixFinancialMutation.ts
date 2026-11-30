import { getMercadoPagoAccessToken } from '../../restaurantSettings/services/RestaurantPaymentCredentialsService.js';

export type BoundPix={restaurantId:number;orderId:number;paymentId:string;connection:string;totalCents:number};
type Dependencies={request?:typeof fetch;token?:typeof getMercadoPagoAccessToken};
type Json=Record<string,unknown>;
const record=(value:unknown):Json|null=>value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Json:null;
const id=(value:unknown)=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0?String(value):
  typeof value==='string'&&/^[1-9]\d{0,31}$/u.test(value)?value:null;
const cents=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)&&value>0&&Number.isSafeInteger(Math.round(value*100))?Math.round(value*100):null;
const terminal=new Set(['cancelled','canceled','rejected','expired']);

function valid(binding:BoundPix){
  return Number.isSafeInteger(binding.restaurantId)&&binding.restaurantId>0&&Number.isSafeInteger(binding.orderId)&&binding.orderId>0&&
    id(binding.paymentId)===binding.paymentId&&/^[a-f0-9]{64}$/u.test(binding.connection)&&
    Number.isSafeInteger(binding.totalCents)&&binding.totalCents>0;
}

export function readBoundPixEvidence(value:unknown,binding:BoundPix){
  const data=record(value);
  if(!valid(binding)||!data||id(data.id)!==binding.paymentId||data.payment_method_id!=='pix'||data.currency_id!=='BRL'||
    cents(data.transaction_amount)!==binding.totalCents||data.external_reference!=='orderpix:'+binding.restaurantId+':'+binding.orderId||
    String(record(data.metadata)?.restaurant_id??'')!==String(binding.restaurantId)||typeof data.status!=='string')return null;
  return data.status;
}

function confirmedFullRefund(value:unknown,binding:BoundPix){
  if(!Array.isArray(value)||value.length!==1)return null;
  const item=record(value[0]);
  if(!item||id(item.payment_id)!==binding.paymentId||item.status!=='approved'||cents(item.amount)!==binding.totalCents)return null;
  return id(item.id);
}

async function client(binding:BoundPix,deps:Dependencies){
  if(!valid(binding))throw new Error('Invalid Pix binding');
  const token=await (deps.token??getMercadoPagoAccessToken)(binding.restaurantId,binding.connection);
  if(!token)throw new Error('Original connection unavailable');
  const request=deps.request??fetch;
  const url='https://api.mercadopago.com/v1/payments/'+encodeURIComponent(binding.paymentId);
  const call=(suffix:string,method:string,extra:Record<string,string>={},body?:unknown)=>request(url+suffix,{
    method,redirect:'error',signal:AbortSignal.timeout(12_000),
    headers:{Authorization:'Bearer '+token,Accept:'application/json','Content-Type':'application/json',...extra},
    ...(body===undefined?{}:{body:JSON.stringify(body)}),
  });
  const read=async(suffix:string)=>{
    const response=await call(suffix,'GET',{'X-Render-In-Process-Refunds':'true'});
    if(!response.ok)throw new Error('Pix lookup unavailable');
    return response.json() as Promise<unknown>;
  };
  return {call,read};
}

/** Caller owns a durable dispatch claim. GET evidence authorizes stock release. */
export async function cancelBoundMercadoPagoPix(binding:BoundPix,deps:Dependencies={}):Promise<string|null>{
  try{
    const api=await client(binding,deps);
    const before=readBoundPixEvidence(await api.read(''),binding);
    if(!before)return null;
    if(terminal.has(before))return before;
    if(before!=='pending'&&before!=='in_process')return null;
    try{const response=await api.call('','PUT',{}, {status:'cancelled'});await response.body?.cancel();}catch{/* GET only */}
    const after=readBoundPixEvidence(await api.read(''),binding);
    return after&&terminal.has(after)?after:null;
  }catch{return null;}
}

/** Full refunds only. Existing partial or uncertain refund blocks another POST. */
export async function refundBoundMercadoPagoPix(binding:BoundPix,options:{idempotencyKey:string;reconcileOnly:boolean},deps:Dependencies={}):Promise<string|null>{
  try{
    if(!/^[a-zA-Z0-9_-]{1,128}$/u.test(options.idempotencyKey))return null;
    const api=await client(binding,deps);
    const before=readBoundPixEvidence(await api.read(''),binding);
    if(!before)return null;
    const refunds=await api.read('/refunds');
    if(before==='refunded')return confirmedFullRefund(refunds,binding);
    if(before!=='approved'||options.reconcileOnly||!Array.isArray(refunds)||refunds.length!==0)return null;
    try{const response=await api.call('/refunds','POST',{'X-Idempotency-Key':options.idempotencyKey,'X-Render-In-Process-Refunds':'true'},{});await response.body?.cancel();}catch{/* GET only */}
    const after=readBoundPixEvidence(await api.read(''),binding);
    return after==='refunded'?confirmedFullRefund(await api.read('/refunds'),binding):null;
  }catch{return null;}
}

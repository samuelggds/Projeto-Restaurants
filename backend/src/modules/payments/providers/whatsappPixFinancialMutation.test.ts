import assert from 'node:assert/strict';
import test from 'node:test';
import { cancelBoundMercadoPagoPix,refundBoundMercadoPagoPix,readBoundPixEvidence } from './whatsappPixFinancialMutation.js';
const binding={restaurantId:7,orderId:91,paymentId:'123',connection:'a'.repeat(64),totalCents:5000};
const payment={id:123,payment_method_id:'pix',currency_id:'BRL',transaction_amount:50,external_reference:'orderpix:7:91',metadata:{restaurant_id:'7'},status:'pending'};
const token=async(tenant:number,connection?:string)=>{assert.equal(tenant,7);assert.equal(connection,binding.connection);return 'fixture-original';};
const json=(value:unknown)=>new Response(JSON.stringify(value),{status:200});
test('strict evidence requires ID, tenant, reference, amount, method and currency',()=>{
  assert.equal(readBoundPixEvidence(payment,binding),'pending');
  for(const patch of [{id:124},{metadata:{}},{metadata:{restaurant_id:'8'}},{external_reference:'orderpix:7:92'},{currency_id:'USD'},{transaction_amount:49},{payment_method_id:'credit_card'}])
    assert.equal(readBoundPixEvidence({...payment,...patch},binding),null);
});
test('pending cancellation sends one PUT and requires canonical terminal read',async()=>{
  let writes=0,reads=0;
  const request:typeof fetch=async(input,init)=>{
    assert.equal(String(input),'https://api.mercadopago.com/v1/payments/123');
    assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer fixture-original');
    if(init?.method==='PUT'){writes++;assert.deepEqual(JSON.parse(String(init.body)),{status:'cancelled'});throw new Error('lost response');}
    reads++;return json({...payment,status:reads===1?'pending':'cancelled'});
  };
  assert.equal(await cancelBoundMercadoPagoPix(binding,{request,token}),'cancelled');
  assert.equal(writes,1);assert.equal(reads,2);
});
test('approved payment cannot be cancelled; uncertain pending is not terminal',async()=>{
  for(const status of ['approved','pending']){
    let writes=0;
    const request:typeof fetch=async(_input,init)=>{if(init?.method==='PUT')writes++;return json({...payment,status});};
    assert.equal(await cancelBoundMercadoPagoPix(binding,{request,token}),null);
    assert.equal(writes,status==='pending'?1:0);
  }
});
test('refund POST occurs once; only a full approved refund and refunded payment succeed',async()=>{
  let writes=0;
  const request:typeof fetch=async(input,init)=>{
    if(init?.method==='POST'){writes++;assert.equal(new Headers(init.headers).get('X-Idempotency-Key'),'refund-7-91');throw new Error('lost response');}
    if(String(input).endsWith('/refunds'))return json(writes?[{id:456,payment_id:123,status:'approved',amount:50}]:[]);
    return json({...payment,status:writes?'refunded':'approved'});
  };
  assert.equal(await refundBoundMercadoPagoPix(binding,{idempotencyKey:'refund-7-91',reconcileOnly:false},{request,token}),'456');
  assert.equal(await refundBoundMercadoPagoPix(binding,{idempotencyKey:'refund-7-91',reconcileOnly:true},{request,token}),'456');
  assert.equal(writes,1);
});
test('existing in-process refund or lost original connection never dispatches a new refund',async()=>{
  let writes=0;
  const request:typeof fetch=async(input,init)=>{
    if(init?.method==='POST')writes++;
    return String(input).endsWith('/refunds')?json([{id:456,payment_id:123,status:'in_process',amount:50}]):json({...payment,status:'approved'});
  };
  assert.equal(await refundBoundMercadoPagoPix(binding,{idempotencyKey:'refund-7-91',reconcileOnly:false},{request,token}),null);
  assert.equal(await refundBoundMercadoPagoPix(binding,{idempotencyKey:'refund-7-91',reconcileOnly:false},{request,token:async()=>{throw new Error('rotated');}}),null);
  assert.equal(writes,0);
});

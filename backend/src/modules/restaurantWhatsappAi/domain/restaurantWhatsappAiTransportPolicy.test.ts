import assert from 'node:assert/strict';
import test from 'node:test';
import { groupedPreludeCount, responseDelayMs } from './restaurantWhatsappAiTransportPolicy.js';

const text=(value:string)=>({kind:'TEXT' as const,text:value});
test('group greetings and safe menu/order introduction without forging a financial command',()=>{
  assert.equal(groupedPreludeCount(['Oi','Boa noite','Quero fazer um pedido','Uma pizza grande'].map(text)),4);
  assert.equal(groupedPreludeCount(['Oi','Me manda o cardápio'].map(text)),2);
  assert.equal(groupedPreludeCount(['Oi','Confirmo o Pix de R$ 50,00 para retirada. Meu nome é João Silva'].map(text)),1);
  assert.equal(groupedPreludeCount(['Oi','Já paguei'].map(text)),1);
  assert.equal(groupedPreludeCount([text('Oi'),{kind:'AUDIO',text:null}]),1);
  assert.equal(groupedPreludeCount(['Vou retirar','Pix'].map(text)),1);
});
test('minimum response delay is bounded and zero is immediate',()=>{
  assert.equal(responseDelayMs(0,1),0);
  assert.equal(responseDelayMs(3,0),3000);
  assert.equal(responseDelayMs(3,1),5000);
  assert.equal(responseDelayMs(15,1),17000);
  assert.throws(()=>responseDelayMs(-1));
  assert.throws(()=>responseDelayMs(16));
});

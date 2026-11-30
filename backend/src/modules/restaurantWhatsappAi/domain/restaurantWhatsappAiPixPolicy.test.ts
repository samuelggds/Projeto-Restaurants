import assert from 'node:assert/strict';
import test from 'node:test';
import {newCartToken} from './restaurantWhatsappAiCartPolicy.js';
import {newDeliveryCode} from './restaurantWhatsappAiDeliveryPolicy.js';
import {parseWhatsappPixCommand,pixCrc16,safeWhatsappPixPayload,isMercadoPagoPixId} from './restaurantWhatsappAiPixPolicy.js';

test('Pix requires explicit text authorization and rejects supplied payment evidence',()=>{
  const c=newCartToken('c'),d=newDeliveryCode();
  assert.deepEqual(parseWhatsappPixCommand('finalizar '+c+' pix João Silva'),{kind:'PICKUP',token:c,name:'João Silva'});
  assert.deepEqual(parseWhatsappPixCommand('finalizar entrega '+c+' '+d+' pix João'),{kind:'DELIVERY',token:c,code:d,name:'João'});
  assert.deepEqual(parseWhatsappPixCommand('pix status '+c),{kind:'STATUS',token:c});
  for(const x of ['pix status 123','finalizar '+c+' pix João paid=true','finalizar '+c+' pix 123','pix pago '+c,'pix status '+c+' 123'])assert.equal(parseWhatsappPixCommand(x),null);
  assert.equal(isMercadoPagoPixId('123456'),true);
  assert.equal(isMercadoPagoPixId('manual:123'),false);
});
test('Pix payload rejects invalid checksum and arbitrary free text',()=>{
  const payload='000201'+ '5204000053039865802BR6304';
  const code=payload+pixCrc16(payload);
  assert.equal(safeWhatsappPixPayload(code),code);
  assert.equal(safeWhatsappPixPayload(code.replace('986','840')),null);
  assert.equal(safeWhatsappPixPayload('https://example.test'),null);
});

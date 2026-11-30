import assert from 'node:assert/strict';
import test from 'node:test';
import { matchesOrderCancellationCode,orderCancellationCode,parseWhatsappOrderChange } from './restaurantWhatsappAiOrderChangePolicy.js';

test('order change requires explicit intent and specific confirmation, never generic yes',()=>{
  assert.deepEqual(parseWhatsappOrderChange('Quero alterar meu pedido!'),{kind:'CHANGE'});
  assert.deepEqual(parseWhatsappOrderChange('Cancelar o pedido'),{kind:'CANCEL'});
  assert.deepEqual(parseWhatsappOrderChange('Confirmo o cancelamento 1234567890abcdef'),{kind:'CONFIRM_CANCEL',code:'1234567890abcdef'});
  for(const text of ['sim','confirmo','confirmo o cancelamento','confirmo o cancelamento 1','cancelar pedido 123','cancelar todos os pedidos','confirmo o cancelamento 1234567890abcdef e outro'])assert.equal(parseWhatsappOrderChange(text),null);
});
test('confirmation is tenant, consumer, order, revision, value and time bound',()=>{
  const scope={restaurantId:1,conversationKey:'a'.repeat(64),orderId:12,updatedAt:new Date(0),totalCents:5000};
  const now=300_000,code=orderCancellationCode(scope,now);
  assert.equal(matchesOrderCancellationCode(scope,code,now),true);
  assert.equal(matchesOrderCancellationCode(scope,code,now+599_999),true);
  assert.equal(matchesOrderCancellationCode(scope,code,now+600_000),false);
  for(const foreign of [{...scope,restaurantId:2},{...scope,conversationKey:'b'.repeat(64)},{...scope,orderId:13},{...scope,totalCents:5001},{...scope,updatedAt:new Date(1)}])assert.equal(matchesOrderCancellationCode(foreign,code,now),false);
});

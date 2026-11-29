import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePickupCheckoutCommand, pickupCheckoutKeys, pickupCheckoutContext } from './restaurantWhatsappAiCheckoutPolicy.js';
import { emptyCartState, newCartToken } from './restaurantWhatsappAiCartPolicy.js';

test('checkout requires explicit cash pickup command, revision and name',()=>{
  const token=newCartToken('c');
  assert.deepEqual(parsePickupCheckoutCommand('finalizar '+token+' dinheiro João Silva'),{token,name:'João Silva'});
  for(const text of ['finalizar '+token+' pix João','finalizar '+token+' dinheiro','finalizar '+token+' dinheiro 12345678901',
    'finalizar '+token+' dinheiro João paid=true','finalizar '+token+' dinheiro João https://example.test',
    'finalizar '+token+' dinheiro João\nSilva','finalizar '+token+' dinheiro '+ 'a'.repeat(301)]) assert.equal(parsePickupCheckoutCommand(text),null);
});

test('idempotency binds revision and conversation, not provider message or name',()=>{
  const state=emptyCartState();
  const a=pickupCheckoutContext('a'.repeat(64),state,'João');
  const b=pickupCheckoutContext('a'.repeat(64),state,'Maria');
  assert.equal(a.key,b.key);
  assert.equal(a.actor,b.actor);
  assert.notEqual(a.fingerprint,b.fingerprint);
  assert.notEqual(a.key,pickupCheckoutKeys('b'.repeat(64),state.token).key);
  const otherRevision=state.token.slice(0,-1)+(state.token.endsWith('0')?'1':'0');
  assert.notEqual(a.key,pickupCheckoutKeys('a'.repeat(64),otherRevision).key);
});

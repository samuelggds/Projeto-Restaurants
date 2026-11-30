import assert from 'node:assert/strict';
import test from 'node:test';
import {newCartToken} from './restaurantWhatsappAiCartPolicy.js';
import {newDeliveryCode,parseDeliveryQuoteCommand,parseDeliveryFinalizeCommand,sealDeliveryAddress,openDeliveryAddress} from './restaurantWhatsappAiDeliveryPolicy.js';

test('delivery commands require complete structured address and explicit cash authorization',()=>{
  const c=newCartToken('c');
  const d=newDeliveryCode();
  const address=' | Rua Exemplo | 12 | Centro | Fortaleza | CE | 60000-000';
  assert.equal(parseDeliveryQuoteCommand('entrega '+c+address)?.address.zipCode,'60000000');
  assert.equal(parseDeliveryQuoteCommand('entrega '+c+address.replace('CE','XX')),null);
  assert.equal(parseDeliveryQuoteCommand('entrega '+c+' | https://example.test | 12 | Centro | Fortaleza | CE | 60000000'),null);
  assert.equal(parseDeliveryFinalizeCommand('finalizar entrega '+c+' '+d+' pix João'),null);
  assert.deepEqual(parseDeliveryFinalizeCommand('finalizar entrega '+c+' '+d+' dinheiro João'),{token:c,code:d,name:'João'});
});
test('encrypted address binds tenant, conversation and revision',()=>{
  const previous=process.env.CREDENTIAL_ENCRYPTION_KEY;
  process.env.CREDENTIAL_ENCRYPTION_KEY='34'.repeat(32);
  try{
    const c=newCartToken('c'),d=newDeliveryCode();
    const parsed=parseDeliveryQuoteCommand('entrega '+c+' | Rua Exemplo | 12 | Centro | Fortaleza | CE | 60000000');
    assert.ok(parsed);
    const ciphertext=sealDeliveryAddress(parsed.address,1,'a'.repeat(64),c,d);
    assert.ok(ciphertext);
    assert.doesNotMatch(ciphertext,/Rua Exemplo/u);
    const draft={code:d,cartToken:c,ciphertext,cartFingerprint:'a'.repeat(64),scopeFingerprint:'b'.repeat(64),fingerprint:'c'.repeat(64),distanceMeters:2000,feeCents:800,totalCents:5800,expiresAtMs:Date.now()+300000};
    assert.deepEqual(openDeliveryAddress(draft,1,'a'.repeat(64)),parsed.address);
    assert.equal(openDeliveryAddress(draft,2,'a'.repeat(64)),null);
    assert.equal(openDeliveryAddress(draft,1,'b'.repeat(64)),null);
  }finally{if(previous===undefined)delete process.env.CREDENTIAL_ENCRYPTION_KEY;else process.env.CREDENTIAL_ENCRYPTION_KEY=previous;}
});

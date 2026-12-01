import assert from 'node:assert/strict';
import test from 'node:test';
import {normalizeHandoffPhone,whatsappContactKey,allowsContactInbound} from './restaurantWhatsappAiHandoffPolicy.js';
test('normalizes only Brazilian direct contact numbers and uses tenant-bound keyed identity',()=>{
  assert.equal(normalizeHandoffPhone('+55 (85) 99999-1234'),'5585999991234');
  assert.equal(normalizeHandoffPhone('85 99999-1234'),'5585999991234');
  for(const value of ['123','+1 555 123 4567','abc85999991234','5585999991234@s.whatsapp.net',null,5585999991234])
    assert.equal(normalizeHandoffPhone(value),null);
  const jid='5585999991234@s.whatsapp.net',secret='a'.repeat(64);
  const key=whatsappContactKey(1,jid,secret);
  assert.match(key!,/^[a-f0-9]{64}$/u);
  assert.notEqual(key,whatsappContactKey(2,jid,secret));
  assert.notEqual(key,whatsappContactKey(1,jid,'b'.repeat(64)));
  assert.equal(whatsappContactKey(1,jid,'invalid'),null);
});
test('manual mode blocks every message and resume rejects delayed earlier messages',()=>{
  const changedAt=new Date(10_500);
  assert.equal(allowsContactInbound(undefined,10),true);
  assert.equal(allowsContactInbound({mode:'MANUAL',changedAt},11),false);
  assert.equal(allowsContactInbound({mode:'AI',changedAt},10),false);
  assert.equal(allowsContactInbound({mode:'AI',changedAt},11),true);
  assert.equal(allowsContactInbound(undefined,0),false);
});

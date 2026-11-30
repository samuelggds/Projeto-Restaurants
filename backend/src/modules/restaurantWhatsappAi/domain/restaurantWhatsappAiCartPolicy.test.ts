import assert from 'node:assert/strict';
import test from 'node:test';
import { appendCartLines, emptyCartState, parseCartCommand, parseCartState, plainCartLine } from './restaurantWhatsappAiCartPolicy.js';

test('cart commands require revision-bound references and reject extra fields',()=>{
  const m='mabcdef123456', c='cabcdef123456', o='oabcdef123456';
  assert.deepEqual(parseCartCommand('adicionar '+m+' 2 3'),{kind:'ADD',token:m,ref:2,quantity:3});
  assert.deepEqual(parseCartCommand('remover '+c+' 1'),{kind:'REMOVE',token:c,line:1});
  assert.deepEqual(parseCartCommand('quantidade '+c+' 1 4'),{kind:'QUANTITY',token:c,line:1,quantity:4});
  assert.deepEqual(parseCartCommand('confirmar '+c),{kind:'CONFIRM',token:c});
  assert.deepEqual(parseCartCommand('personalizar '+o+' 2 opcoes 1,2 sem 3 porcoes 4,4 extras 1:2 combo 6:1'),
    {kind:'CUSTOM',token:o,quantity:2,options:[1,2],remove:[3],portions:[4,4],quantities:[{ref:1,quantity:2}],combos:[{ref:6,quantity:1}]});
  for(const bad of ['personalizar '+o+' 1 opcoes 1,1','personalizar '+o+' 1 extras 2:0',
    'personalizar '+o+' 1 sem 2 sem 3','confirmar '+c+' paid true','remover '+c+' 999',
    'personalizar '+o+' 1 restaurantId 2']) assert.equal(parseCartCommand(bad)?.kind,'HELP');
  assert.equal(parseCartCommand('adicionar '+m+' 999 1'),null);
});

test('structured cart rejects private fields and enforces quantity limits',()=>{
  const state=emptyCartState();
  const line=plainCartLine(1,1,'a'.repeat(64),2);
  assert.ok(parseCartState({...state,lines:[line]}));
  assert.equal(parseCartState({...state,phone:'private'}),null);
  assert.equal(parseCartState({...state,lines:[{...line,price:1}]}),null);
  assert.equal(parseCartState({...state,confirmed:true}),null);
  const merged=appendCartLines([line],[line]);
  assert.equal(merged?.[0].quantity,4);
  assert.equal(line.quantity,2);
  assert.equal(appendCartLines([{...line,quantity:10}],[line]),null);
  assert.equal(appendCartLines([line],[{...line,optionIds:[2]}])?.length,2);
});

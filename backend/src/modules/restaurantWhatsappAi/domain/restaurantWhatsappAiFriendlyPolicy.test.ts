import assert from 'node:assert/strict';
import test from 'node:test';
import {parseFriendlyIntent,resolveFriendlyCartCommand,friendlyFinancialReply,friendlyMenuUrl,friendlyMenuLink,friendlyGreeting} from './restaurantWhatsappAiFriendlyPolicy.js';
import {emptyCartState,newCartToken} from './restaurantWhatsappAiCartPolicy.js';

test('natural confirmations cannot authorize arbitrary payments',()=>{
  assert.deepEqual(parseFriendlyIntent('Sim, pode adicionar!'),{kind:'ACCEPT'});
  assert.equal(resolveFriendlyCartCommand({kind:'ACCEPT'},emptyCartState()),null);
  assert.equal(resolveFriendlyCartCommand({kind:'CONFIRM'},emptyCartState()),null);
  assert.deepEqual(parseFriendlyIntent('Confirmo o Pix de R$ 58,00 para entrega. Meu nome é João Silva'),
    {kind:'FINALIZE',mode:'DELIVERY',method:'PIX',amountCents:5800,name:'João Silva'});
  assert.deepEqual(parseFriendlyIntent('Meu endereço é: Rua Exemplo, 12, Centro, Fortaleza, CE, 60000000'),
    {kind:'ADDRESS',fields:['Rua Exemplo','12','Centro','Fortaleza','CE','60000000']});
  const token=newCartToken('p');
  const state={...emptyCartState(),proposal:{token,lines:[],quote:{totalCents:5000,fingerprint:'a'.repeat(64)}}};
  assert.deepEqual(resolveFriendlyCartCommand({kind:'ACCEPT'},state),{kind:'ACCEPT',token});
});
test('financial presentation preserves the original code and does not invent status',()=>{
  const code='000201fixture';
  const body=['Pedido registrado. Pagamento Pix pendente. Total: R$ 58,00','Pix copia e cola:',code,'Validade: 2026-11-30T17:00:00.000Z','O pedido só será liberado após confirmação do pagamento.'].join('\n');
  assert.ok(friendlyFinancialReply(body).split('\n').includes(code));
  assert.doesNotMatch(friendlyFinancialReply(body),/Pagamento confirmado!/u);
  assert.equal(friendlyFinancialReply('Pagamento incerto'),'Pagamento incerto');
});

test('friendly menu uses only canonical restaurant slugs and natural phrases',()=>{
  assert.equal(friendlyMenuUrl('north-pizza'),'https://www.gastronexa.com.br/north-pizza');
  assert.equal(friendlyMenuUrl('other-restaurant'),'https://www.gastronexa.com.br/other-restaurant');
  for(const invalid of [null,'','../other-restaurant','https://evil.example','north-pizza?x=1','north-pizza/other']){
    assert.equal(friendlyMenuUrl(invalid),null);
    assert.doesNotMatch(friendlyMenuLink(invalid),/https:/u);
  }
  assert.match(friendlyGreeting('North Pizza','north-pizza'),/https:\/\/www\.gastronexa\.com\.br\/north-pizza/u);
  assert.doesNotMatch(friendlyGreeting('Other','other-restaurant'),/north-pizza/u);
  assert.deepEqual(parseFriendlyIntent('Me manda o cardápio'),{kind:'MENU'});
  assert.deepEqual(parseFriendlyIntent('Pra entrega'),{kind:'DELIVERY'});
  assert.deepEqual(parseFriendlyIntent('Vou buscar aí'),{kind:'PICKUP'});
  assert.deepEqual(parseFriendlyIntent('Vou pagar no Pix'),{kind:'PIX'});
});

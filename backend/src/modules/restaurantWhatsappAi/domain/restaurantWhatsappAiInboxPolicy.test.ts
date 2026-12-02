import assert from 'node:assert/strict';
import test from 'node:test';
import {inboxBindingKey,inboxMessageKey,inboxPreview,HIDDEN_INBOX_MESSAGE,validateInboxManualText} from './restaurantWhatsappAiInboxPolicy.js';
test('message identity is bound to connection and direction',()=>{
  const first=inboxBindingKey('gastronexa-test-1-0123456789abcdef','a'.repeat(64));
  const second=inboxBindingKey('gastronexa-test-1-0123456789abcdef','b'.repeat(64));
  assert.ok(first&&second);
  assert.notEqual(first,second);
  assert.notEqual(inboxMessageKey('AI',first,'msg'),inboxMessageKey('CUSTOMER',first,'msg'));
  assert.notEqual(inboxMessageKey('CUSTOMER',first,'msg'),inboxMessageKey('CUSTOMER',second,'msg'));
  assert.equal(inboxBindingKey('other','a'.repeat(64)),null);
});
test('bounded previews hide sensitive fields, ciphertext strings and audio content',()=>{
  assert.equal(inboxPreview('Quero dois hambúrgueres'),'Quero dois hambúrgueres');
  assert.equal(inboxPreview('Olá, pedido de R$ 45,00'),'Olá, pedido de R$ 45,00');
  for(const value of ['Pix copia e cola','Meu CPF é 123.456.789-00','Meu endereço é Rua A','Senha teste','5585999991234','https://example.test','Confirmo o cancelamento 1234567890abcdef','a'.repeat(2001),'enc:v1:fake'])
    assert.equal(inboxPreview(value),HIDDEN_INBOX_MESSAGE);
  assert.equal(inboxPreview('transcrição privada','AUDIO'),'[Mensagem de áudio — consulte o WhatsApp conectado]');
  assert.equal(validateInboxManualText('  Olá!  '),'Olá!');
  assert.equal(validateInboxManualText(' '),null);
  assert.equal(validateInboxManualText('á'.repeat(1001)),null);
});

test('manual replies reject control characters while preserving ordinary whitespace',()=>{
  for(let code=0;code<32;code++){
    const character=String.fromCharCode(code);
    const text='Olá'+character+'cliente';
    if(code===9||code===10||code===13)assert.equal(validateInboxManualText(text),text);
    else assert.equal(validateInboxManualText(text),null,'control character '+code);
  }
  assert.equal(validateInboxManualText('Olá'+String.fromCharCode(127)+'cliente'),null);
  assert.equal(validateInboxManualText('Olá, cliente! 😊'),'Olá, cliente! 😊');
});

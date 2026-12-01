import assert from 'node:assert/strict';
import test from 'node:test';
import { ownerWhatsappText } from './ownerWhatsappNotifications.js';

test('o aviso de aprovação contém apenas o cardápio, a entrada da equipe e o acompanhamento público', () => {
  const text = ownerWhatsappText('RESTAURANT_OPENED', 'pizzaria-do-bairro', 'https://lojas.example.test/sistema');
  assert.deepEqual(text.match(/https:\/\/[^\s]+/gu), [
    'https://lojas.example.test/pizzaria-do-bairro',
    'https://lojas.example.test/pizzaria-do-bairro/team',
    'https://lojas.example.test/ativar/restaurante?acompanhar=1',
  ]);
  assert.doesNotMatch(text, /mensalidade|fatura|pix/iu);
  assert.match(text, /Confirme o e-mail/u);
  assert.ok(text.startsWith('🎉 *Seu restaurante foi aprovado!*'));
  assert.deepEqual(text.split('\n\n').slice(1).map(block => block.split('\n')[0]), [
    '🍽️ *Cardápio digital*', '👥 *Entrada da equipe*', '🔐 *Painel do proprietário*',
  ]);
});

test('o lembrete encaminha ao painel autenticado e recusa endereços de origem inválidos', () => {
  const text = ownerWhatsappText('MONTHLY_INVOICE_DUE', 'cantina', 'https://lojas.example.test');
  assert.deepEqual(text.match(/https:\/\/[^\s]+/gu), ['https://lojas.example.test/ativar/restaurante?acompanhar=1']);
  assert.throws(() => ownerWhatsappText('RESTAURANT_OPENED', 'cantina', 'https://user@lojas.example.test'));
  assert.throws(() => ownerWhatsappText('RESTAURANT_OPENED', '//example.test', 'https://lojas.example.test'));
});

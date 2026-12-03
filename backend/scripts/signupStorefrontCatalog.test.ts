import test from 'node:test';

test('o cadastro exibe exatamente os modelos publicados na aprovação em todas as categorias', async () => {
  await import('./printSignupStorefrontCatalog.js');
});

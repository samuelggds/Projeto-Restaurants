import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import sharp from 'sharp';
import { trialMenuMedia, TrialMenuMediaError } from './trialMenuMedia.js';

function mockProvider(t: TestContext, respond: (body: Record<string, unknown>) => Response) {
  const oldKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'test-local-provider';
  t.after(() => {
    if (oldKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = oldKey;
  });
  return t.mock.method(globalThis, 'fetch', async (_url, init) => respond(JSON.parse(String(init?.body))));
}

async function png(width: number, height: number) {
  return (await sharp({ create: { width, height, channels: 3, background: '#884936' } }).png().toBuffer()).toString('base64');
}

test('gera e preserva uma foto nativa de 2048 pixels usando somente nome e descrição', async (t) => {
  const generated = await png(2048, 2048);
  let request: Record<string, unknown> = {};
  const api = mockProvider(t, (body) => {
    request = body;
    return Response.json({ data: [{ b64_json: generated }] });
  });
  const details = { name: 'Filé acebolado', description: 'Tiras de carne com cebola roxa.', category: 'Almoço executivo', email: 'owner@example.test', image: 'data:image/png;base64,AAAA' };
  const image = await trialMenuMedia.generate(details);
  assert.equal(api.mock.callCount(), 1);
  assert.equal(request.model, 'gpt-image-2.6-sunburst');
  assert.equal(request.quality, 'high');
  assert.equal(request.size, '2048x2048');
  assert.equal(request.n, 1);
  assert.equal(request.output_format, 'png');
  assert.equal(new URL(String(api.mock.calls[0].arguments[0])).pathname, '/v1/images/generations');
  assert.deepEqual(JSON.parse(String(request.prompt).split('\n').at(-1)!), { name: details.name, description: details.description });
  assert.ok(!JSON.stringify(request).includes(details.email));
  assert.ok(!JSON.stringify(request).includes(details.image));
  assert.ok(!JSON.stringify(request).includes(details.category));
  assert.match(image, /^data:image\/webp;base64,/u);
  const meta = await sharp(Buffer.from(image.split(',')[1], 'base64')).metadata();
  assert.equal(meta.width, 2048);
  assert.equal(meta.height, 2048);
});

test('rejeita dados inválidos e produtos de marca antes de chamar o provedor', async (t) => {
  const api = mockProvider(t, () => Response.json({}));
  for (const name of ['', 'A'.repeat(161), 'Heineken 330 ml']) {
    await assert.rejects(trialMenuMedia.generate({ name }), (e) => e instanceof TrialMenuMediaError && e.status === 422);
  }
  for (const image of ['https://example.test/menu.jpg', 'data:image/png;base64,ZmFrZQ==']) {
    await assert.rejects(trialMenuMedia.extract(image, 'menu'), (e) => e instanceof TrialMenuMediaError && e.status === 422);
  }
  assert.equal(api.mock.callCount(), 0);
});

test('a leitura de um prato extrai os dados para revisão e descarta a imagem enviada', async (t) => {
  const api = mockProvider(t, (body) => {
    assert.equal(body.max_completion_tokens, 4096);
    assert.match(JSON.stringify(body.messages), /data:image\/webp;base64/u);
    assert.doesNotMatch(JSON.stringify(body.messages), /photoBounds/u);
    return Response.json({ choices: [{ message: { content: JSON.stringify({
      complete: true, items: [{ name: 'Pastel', price: null, confidence: 0.8, uncertainFields: ['price'] }],
    }) } }] });
  });
  const [item] = await trialMenuMedia.extract('data:image/png;base64,' + await png(30, 40), 'product');
  assert.equal(item.name, 'Pastel');
  assert.equal(item.price, null);
  assert.ok(item.uncertainFields.includes('price'));
  assert.equal(item.image, null);
  assert.equal(api.mock.callCount(), 1);
});

test('a leitura de 100 variantes preserva nomes, descrições e preços; limites ou páginas cortadas pedem outra foto', async (t) => {
  const image = 'data:image/png;base64,' + await png(120, 90);
  const items = Array.from({ length: 100 }, (_, index) => ({
    name: 'Pastel ' + index, category: 'Pastéis', description: 'Pastel tamanho ' + index,
    price: index === 1 ? null : 12.50, confidence: 0.9, uncertainFields: index === 1 ? ['price'] : [],
    photoBounds: { x: 0, y: 0, height: 1, width: 1 },
  }));
  const providerResults = [
    { finish_reason: 'stop', message: { content: JSON.stringify({ complete: true, items }) } },
    { finish_reason: 'length', message: { content: JSON.stringify({ complete: true, items: items.slice(0, 1) }) } },
    { finish_reason: 'stop', message: { content: JSON.stringify({ complete: false, items: items.slice(0, 1) }) } },
  ];
  const api = mockProvider(t, body => {
    assert.equal(body.max_completion_tokens, 16_384);
    assert.equal(body.model, process.env.OPENAI_SIGNUP_VISION_MODEL || process.env.OPENAI_VISION_MODEL || 'gpt-6.2-astra');
    const prompt = JSON.stringify(body.messages);
    assert.doesNotMatch(prompt, /photoBounds/u);
    assert.match(prompt, /coluna por coluna/u);
    assert.match(prompt, /preço à variante correta/u);
    assert.match(prompt, /descrição curta/u);
    return Response.json({ choices: [providerResults.shift()] });
  });
  const result = await trialMenuMedia.extract(image, 'menu');
  assert.deepEqual(result.map(i => [i.name, i.description, i.price]), items.map(i => [i.name, i.description, i.price]));
  assert.ok(result.every(item => item.image === null));
  for (let i = 0; i < 2; i++) {
    await assert.rejects(trialMenuMedia.extract(image, 'menu'), error =>
      error instanceof TrialMenuMediaError && error.status === 422 && /frente e verso.*mais próximas/u.test(error.message));
  }
  assert.equal(api.mock.callCount(), 3);
});

test('configuração de imagens usa o modelo escolhido; visão sem preço cadastrado falha antes da chamada externa', async (t) => {
  const oldImage = process.env.OPENAI_SIGNUP_IMAGE_MODEL;
  const oldVision = process.env.OPENAI_SIGNUP_VISION_MODEL;
  t.after(() => {
    if (oldImage === undefined) delete process.env.OPENAI_SIGNUP_IMAGE_MODEL; else process.env.OPENAI_SIGNUP_IMAGE_MODEL = oldImage;
    if (oldVision === undefined) delete process.env.OPENAI_SIGNUP_VISION_MODEL; else process.env.OPENAI_SIGNUP_VISION_MODEL = oldVision;
  });
  process.env.OPENAI_SIGNUP_IMAGE_MODEL = 'gpt-image-2.5-sunburst';
  process.env.OPENAI_SIGNUP_VISION_MODEL = 'unpriced-model';
  const generated = await png(1024, 1024);
  const api = mockProvider(t, body => {
    assert.equal(body.model, 'gpt-image-2.5-sunburst');
    assert.equal(body.size, '1024x1024');
    return Response.json({ data: [{ b64_json: generated }] });
  });
  await trialMenuMedia.generate({ name: 'Pão' });
  await assert.rejects(trialMenuMedia.extract('data:image/png;base64,' + generated, 'menu'),
    e => e instanceof TrialMenuMediaError && e.status === 503);
  assert.equal(api.mock.callCount(), 1);
});

test('uma falha do provedor não é repetida nem expõe a resposta interna no cadastro', async (t) => {
  const api = mockProvider(t, () => Response.json({ error: { message: 'erro interno do teste' } }, { status: 500 }));
  await assert.rejects(trialMenuMedia.generate({ name: 'Cuscuz' }),
    (e) => e instanceof TrialMenuMediaError && e.status === 503 && !e.message.includes('erro interno'));
  assert.equal(api.mock.callCount(), 1);
});

test('uma geração sem imagem ou com dimensões diferentes do perfil não é aceita', async (t) => {
  const shortImage = await png(1024, 1024);
  const responses = [{ url: 'https://example.test/externa' }, { b64_json: shortImage }];
  mockProvider(t, () => Response.json({ data: [responses.shift()] }));
  for (let i = 0; i < 2; i++) {
    await assert.rejects(trialMenuMedia.generate({ name: 'Cuscuz' }),
      (e) => e instanceof TrialMenuMediaError && e.status === 502);
  }
});

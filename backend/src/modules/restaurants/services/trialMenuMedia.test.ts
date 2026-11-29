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

test('gera uma única foto em alta qualidade com os dados revisados e descarta campos externos', async (t) => {
  const generated = await png(1024, 1024);
  let request: Record<string, unknown> = {};
  const api = mockProvider(t, (body) => {
    request = body;
    return Response.json({ data: [{ b64_json: generated }] });
  });
  const details = { name: 'Filé acebolado', description: 'Tiras de carne com cebola roxa.', category: 'Pratos', email: 'owner@example.test' };
  const image = await trialMenuMedia.generate(details);
  assert.equal(api.mock.callCount(), 1);
  assert.equal(request.model, 'gpt-image-2.6-sunburst');
  assert.equal(request.quality, 'high');
  assert.equal(request.size, '1024x1024');
  assert.equal(request.n, 1);
  assert.ok(String(request.prompt).includes(details.name));
  assert.ok(String(request.prompt).includes(details.description));
  assert.ok(!String(request.prompt).includes(details.email));
  assert.match(image, /^data:image\/webp;base64,/u);
  const meta = await sharp(Buffer.from(image.split(',')[1], 'base64')).metadata();
  assert.equal(meta.width, 1024);
  assert.equal(meta.height, 1024);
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

test('a leitura usa uma única foto normalizada, limita tokens e deixa preço ilegível para revisão', async (t) => {
  const api = mockProvider(t, (body) => {
    assert.equal(body.max_completion_tokens, 4096);
    assert.match(JSON.stringify(body.messages), /data:image\/webp;base64/u);
    return Response.json({ choices: [{ message: { content: JSON.stringify({
      items: [{ name: 'Pastel', price: null, confidence: 0.8, uncertainFields: ['price'] }],
    }) } }] });
  });
  const [item] = await trialMenuMedia.extract('data:image/png;base64,' + await png(30, 40), 'product');
  assert.equal(item.name, 'Pastel');
  assert.equal(item.price, null);
  assert.ok(item.uncertainFields.includes('price'));
  assert.match(item.image, /^data:image\/webp;base64,/u);
  assert.equal(api.mock.callCount(), 1);
});

test('uma falha do provedor não é repetida nem expõe a resposta interna no cadastro', async (t) => {
  const api = mockProvider(t, () => Response.json({ error: { message: 'erro interno do teste' } }, { status: 500 }));
  await assert.rejects(trialMenuMedia.generate({ name: 'Cuscuz' }),
    (e) => e instanceof TrialMenuMediaError && e.status === 503 && !e.message.includes('erro interno'));
  assert.equal(api.mock.callCount(), 1);
});

test('uma geração sem imagem ou com dimensões diferentes do perfil não é aceita', async (t) => {
  const badImage = await png(12, 13);
  const responses = [{ url: 'https://example.test/externa' }, { b64_json: badImage }];
  mockProvider(t, () => Response.json({ data: [responses.shift()] }));
  for (let i = 0; i < 2; i++) {
    await assert.rejects(trialMenuMedia.generate({ name: 'Cuscuz' }),
      (e) => e instanceof TrialMenuMediaError && e.status === 502);
  }
});

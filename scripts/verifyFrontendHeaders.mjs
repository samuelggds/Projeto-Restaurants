import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { get } from 'node:http';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

// Exercise the real Caddy matcher/header handlers, without application servers,
// production credentials, certificate issuance or publicly exposed ports.
const executable = process.env.CADDY_BIN || 'caddy';
const environment = {
  ...process.env,
  APP_DOMAIN: 'http://app.headers.test:8080',
  API_DOMAIN: 'api.headers.test',
  ACME_EMAIL: 'headers@example.invalid',
};
const adapted = JSON.parse(
  execFileSync(executable, ['adapt', '--config', 'deploy/Caddyfile', '--adapter', 'caddyfile'], {
    encoding: 'utf8',
    env: environment,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  }),
);
const applicationServer = Object.values(adapted.apps.http.servers).find((server) =>
  JSON.stringify(server.routes).includes('app.headers.test'),
);
assert.ok(applicationServer, 'O Caddy deve conter o servidor HTTP da aplicação.');

function replaceUpstream(value) {
  if (Array.isArray(value)) return value.map(replaceUpstream);
  if (value && typeof value === 'object') {
    if (value.handler === 'reverse_proxy')
      return { handler: 'static_response', status_code: 200, body: 'Isolated header fixture' };
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, replaceUpstream(child)]),
    );
  }
  return value;
}

const reservation = createServer();
reservation.listen(0, '127.0.0.1');
await once(reservation, 'listening');
const { port } = reservation.address();
await new Promise((resolve, reject) =>
  reservation.close((error) => (error ? reject(error) : resolve())),
);

const configuration = {
  admin: { disabled: true, config: { persist: false } },
  apps: {
    http: {
      servers: {
        headers: {
          ...replaceUpstream(applicationServer),
          listen: [`127.0.0.1:${port}`],
          automatic_https: { disable: true },
        },
      },
    },
  },
};
const server = spawn(executable, ['run', '--config', '-'], {
  env: environment,
  windowsHide: true,
  stdio: ['pipe', 'ignore', 'pipe'],
});
let diagnostics = '';
server.stderr.on('data', (chunk) => {
  diagnostics = (diagnostics + chunk).slice(-8000);
});
const exit = once(server, 'exit');
server.stdin.end(JSON.stringify(configuration));
const request = (path) =>
  new Promise((resolve, reject) => {
    const outgoing = get(
      { hostname: '127.0.0.1', port, path, headers: { Host: 'app.headers.test' } },
      (response) => {
        response.resume();
        response.on('end', () =>
          resolve({ status: response.statusCode, headers: new Headers(response.headers) }),
        );
        response.on('error', reject);
      },
    );
    outgoing.setTimeout(2000, () =>
      outgoing.destroy(new Error('Tempo de resposta excedido no teste do Caddy.')),
    );
    outgoing.on('error', reject);
  });

try {
  let ready = false;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (server.exitCode !== null)
      throw new Error(`O Caddy encerrou antes da validação: ${diagnostics}`);
    try {
      const result = await request('/');
      ready = result.status === 200;
      if (ready) break;
    } catch {
      /* Wait for the isolated listener, not an external service. */
    }
    await delay(100);
  }
  assert.ok(ready, `O Caddy não iniciou o servidor de validação: ${diagnostics}`);

  const cases = [
    ['/', false],
    ['/admin', false],
    ['/ativar/restaurante', false],
    ['/ativar/restaurante/', false],
    ['/solucoes/cardapio-digital', false],
    ['/solucoes/cardapio-digital/', false],
    ['/solucoes/unknown', false],
    ['/recursos/blog', false],
    ['/recursos/blog/', false],
    ['/recursos/blog/como-criar-cardapio-digital-qr-code', false],
    ['/recursos/blog/como-criar-cardapio-digital-qr-code/', false],
    ['/recursos/blog/como-montar-delivery-proprio', false],
    ['/recursos/blog/como-montar-delivery-proprio/', false],
    ['/recursos/blog/como-automatizar-pedidos-whatsapp-ia', false],
    ['/recursos/blog/como-automatizar-pedidos-whatsapp-ia/', false],
    ['/recursos/blog/como-organizar-pedidos-pizzaria', false],
    ['/recursos/blog/como-organizar-pedidos-pizzaria/', false],
    ['/recursos/blog/como-gerenciar-hamburgueria', false],
    ['/recursos/blog/como-gerenciar-hamburgueria/', false],
    ['/recursos/blog/como-reduzir-erros-pedidos-restaurante', false],
    ['/recursos/blog/como-reduzir-erros-pedidos-restaurante/', false],
    ['/recursos/blog/unknown', false],
    ['/recursos/blog/como-montar-delivery-proprio/admin', false],
    ['/restaurant-example', false],
    ['/kitchen', false],
    ['/assets/app.js', false],
    ['/help-preview.html', true],
    ['/help-preview.html?area=settings-brand', true],
    ['/help-preview.html?view=storefront', true],
    ['/help-preview.html/extra', false],
    ['/other/help-preview.html', false],
    ['/vitrine-demo.html', true],
    ['/vitrine-demo.html/extra', false],
    ['/other/vitrine-demo.html', false],
  ];
  for (const [path, embedded] of cases) {
    const response = await request(path);
    assert.equal(response.status, 200, path);
    const policy = response.headers.get('content-security-policy') || '';
    assert.equal(policy.split('frame-ancestors').length, 2, `${path}: CSP única e explícita`);
    const directives = new Map(
      policy.split(';').map((part) => {
        const [name, ...values] = part.trim().split(/\s+/u);
        return [name, values.join(' ')];
      }),
    );
    assert.equal(directives.get('frame-ancestors'), embedded ? "'self'" : "'none'", path);
    assert.equal(directives.get('object-src'), "'none'", path);
    if (embedded) {
      assert.equal(directives.get('connect-src'), "'none'", path);
      assert.equal(directives.get('form-action'), "'none'", path);
      assert.equal(directives.get('base-uri'), "'none'", path);
      assert.equal(directives.get('script-src'), "'self'", path);
      assert.equal(directives.get('frame-src'), "'none'", path);
    } else {
      const scriptSrc = directives.get('script-src') || '';
      const frameSrc = directives.get('frame-src') || '';
      const connectSrc = directives.get('connect-src') || '';
      const commercial = [
        '/',
        '/ativar/restaurante',
        '/ativar/restaurante/',
        '/solucoes/cardapio-digital',
        '/solucoes/cardapio-digital/',
        '/recursos/blog',
        '/recursos/blog/',
        '/recursos/blog/como-criar-cardapio-digital-qr-code',
        '/recursos/blog/como-criar-cardapio-digital-qr-code/',
        '/recursos/blog/como-montar-delivery-proprio',
        '/recursos/blog/como-montar-delivery-proprio/',
        '/recursos/blog/como-automatizar-pedidos-whatsapp-ia',
        '/recursos/blog/como-automatizar-pedidos-whatsapp-ia/',
        '/recursos/blog/como-organizar-pedidos-pizzaria',
        '/recursos/blog/como-organizar-pedidos-pizzaria/',
        '/recursos/blog/como-gerenciar-hamburgueria',
        '/recursos/blog/como-gerenciar-hamburgueria/',
        '/recursos/blog/como-reduzir-erros-pedidos-restaurante',
        '/recursos/blog/como-reduzir-erros-pedidos-restaurante/',
      ].includes(path);
      assert.equal(scriptSrc.split(/\s+/u).includes('https://www.googletagmanager.com'), commercial, path);
      assert.equal(connectSrc.split(/\s+/u).includes('https://*.google-analytics.com'), commercial, path);
      assert.match(connectSrc, /https:\/\/api\.headers\.test/u, path);
      assert.match(
        scriptSrc,
        /https:\/\/www\.google\.com\/recaptcha\//u,
        `${path}: reCAPTCHA Enterprise script`,
      );
      assert.match(
        scriptSrc,
        /https:\/\/www\.gstatic\.com\/recaptcha\//u,
        `${path}: reCAPTCHA static resources`,
      );
      assert.match(
        frameSrc,
        /https:\/\/www\.google\.com\/recaptcha\//u,
        `${path}: reCAPTCHA frame`,
      );
      assert.match(
        connectSrc,
        /https:\/\/recaptchaenterprise\.googleapis\.com/u,
        `${path}: reCAPTCHA Enterprise API`,
      );
      assert.match(scriptSrc, /https:\/\/sdk\.mercadopago\.com/u, `${path}: Mercado Pago SDK`);
      assert.ok(
        scriptSrc.split(/\s+/u).includes('https://www.mercadopago.com/v2/security.js'),
        `${path}: Mercado Pago device session collector`,
      );
      assert.match(
        scriptSrc,
        /sha256-jScCZLu0SadLFc4DoxXZPwUjNQGwU92I1\+SMbW1n2Uk=/u,
        `${path}: Mercado Pago inline SDK hash`,
      );
      assert.match(
        scriptSrc,
        /sha256-wwP5jNOjC64B5S85JsNvBy023Uf8dFD\+I\/Zg9MGPiDc=/u,
        `${path}: Mercado Pago current inline SDK hash`,
      );
      assert.match(
        scriptSrc,
        /sha256-YbJPKtzVNFfNAaJXmQ9fk\+1BnAC1QR8xVDJ9Zr56qI=/u,
        `${path}: Mercado Pago previous inline SDK hash`,
      );
      assert.match(
        scriptSrc,
        /sha256-6LhnyPFedFY3WUX4FRerFamKijVmstr7LasFPy7kXY=/u,
        `${path}: Mercado Pago current inline security hash`,
      );
      assert.doesNotMatch(
        scriptSrc,
        /'unsafe-inline'/u,
        `${path}: scripts inline continuam bloqueados por padrão`,
      );
      assert.match(frameSrc, /https:\/\/\*\.mercadopago\.com/u, `${path}: Mercado Pago secure fields`);
      assert.match(connectSrc, /https:\/\/api\.mercadopago\.com/u, `${path}: Mercado Pago API`);
      assert.match(connectSrc, /https:\/\/\*\.mercadopago\.com/u, `${path}: Mercado Pago services`);
    }
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff', path);
    assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin', path);
  }
  console.info(
    `Caddy validado por HTTP: ${cases.length} rotas, prévias isoladas e demais páginas protegidas contra incorporação.`,
  );
} finally {
  if (server.exitCode === null) server.kill();
  await exit;
}

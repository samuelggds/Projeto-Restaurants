import { describe, expect, it } from 'vitest';
import {
  buildCommercialHome,
  COMMERCIAL_HOME_DESCRIPTION,
  COMMERCIAL_HOME_TITLE,
  COMMERCIAL_HOME_URL,
  isCommercialHome,
  syncCommercialHomeSeo,
} from './commercialSeo';

const originalDescription =
  'GastroNexa: gestão de pedidos, cardápio digital, cozinha, delivery e operação para restaurantes.';
const spaHtml = `<!doctype html><html><head>
  <title>GastroNexa</title>
  <meta name="description" content="${originalDescription}" />
  </head><body><div id="root"></div><script src="/assets/app.js"></script></body></html>`;
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

describe('commercial homepage SEO', () => {
  it('provides the brand, canonical URL and structured data before React runs', () => {
    const page = parse(buildCommercialHome(spaHtml));
    expect(page.title).toBe(COMMERCIAL_HOME_TITLE);
    expect(page.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      COMMERCIAL_HOME_URL,
    );
    expect(page.querySelector('meta[property="og:site_name"]')?.getAttribute('content')).toBe(
      'GastroNexa',
    );
    expect(page.querySelectorAll('meta[name="description"]')).toHaveLength(1);
    expect(page.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(
      COMMERCIAL_HOME_DESCRIPTION,
    );
    const schema = JSON.parse(
      page.querySelector('script[type="application/ld+json"]')?.textContent || '{}',
    );
    expect(schema['@graph']).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          '@type': 'WebSite',
          name: 'GastroNexa',
          url: COMMERCIAL_HOME_URL,
        }),
        expect.objectContaining({
          '@type': 'Organization',
          name: 'GastroNexa',
          url: COMMERCIAL_HOME_URL,
        }),
      ]),
    );
    expect(page.querySelector('#root')).not.toBeNull();
    expect(page.querySelector('script[src="/assets/app.js"]')).not.toBeNull();
    expect(parse(spaHtml).querySelector('link[rel="canonical"]')).toBeNull();
  });

  it('limits commercial SEO to the platform homepage, not tenant or admin routes', () => {
    expect(isCommercialHome('/', 'www.gastronexa.com.br')).toBe(true);
    expect(isCommercialHome('/', 'gastronexa.com.br')).toBe(true);
    expect(isCommercialHome('/north-pizza', 'www.gastronexa.com.br')).toBe(false);
    expect(isCommercialHome('/super_admin', 'www.gastronexa.com.br')).toBe(false);
    expect(isCommercialHome('/ativar/restaurante', 'www.gastronexa.com.br')).toBe(false);
    expect(isCommercialHome('/', 'restaurant.example.com')).toBe(false);
    expect(isCommercialHome('/', 'api.gastronexa.com.br')).toBe(false);
  });

  it('removes commercial metadata when navigating to a tenant and restores it on return', () => {
    const page = parse(buildCommercialHome(spaHtml));
    syncCommercialHomeSeo(page, '/', 'www.gastronexa.com.br');
    expect(page.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);

    syncCommercialHomeSeo(page, '/north-pizza', 'www.gastronexa.com.br');
    expect(page.querySelector('link[rel="canonical"]')).toBeNull();
    expect(page.querySelector('script[type="application/ld+json"]')).toBeNull();
    expect(page.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(
      originalDescription,
    );

    syncCommercialHomeSeo(page, '/', 'www.gastronexa.com.br');
    expect(page.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);

    syncCommercialHomeSeo(page, '/', 'restaurant.example.com');
    expect(page.querySelector('link[rel="canonical"]')).toBeNull();
  });

  it('fails the build rather than emitting incomplete SEO markup', () => {
    expect(() => buildCommercialHome('<html><head></head></html>')).toThrow(
      'Invalid SPA HTML for commercial SEO',
    );
  });
});

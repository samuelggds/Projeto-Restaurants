import { withCommercialAnalytics } from './commercialAnalyticsHtml';

export const COMMERCIAL_HOME_URL = 'https://www.gastronexa.com.br/';
export const COMMERCIAL_HOME_FILE = '__gastronexa-commercial.html';
export const COMMERCIAL_HOME_TITLE = 'GastroNexa | Sistema de gestão para restaurantes';
export const COMMERCIAL_HOME_DESCRIPTION =
  'GastroNexa é um sistema de gestão para restaurantes com cardápio digital, pedidos no salão, retirada, delivery próprio e pagamentos. Solicite um teste grátis.';

const DEFAULT_DESCRIPTION =
  'GastroNexa: gestão de pedidos, cardápio digital, cozinha, delivery e operação para restaurantes.';
const SEO_MARKER = 'data-gastronexa-commercial-seo';

const structuredData = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      '@id': COMMERCIAL_HOME_URL + '#website',
      name: 'GastroNexa',
      alternateName: 'gastronexa.com.br',
      url: COMMERCIAL_HOME_URL,
      publisher: { '@id': COMMERCIAL_HOME_URL + '#organization' },
    },
    {
      '@type': 'Organization',
      '@id': COMMERCIAL_HOME_URL + '#organization',
      name: 'GastroNexa',
      url: COMMERCIAL_HOME_URL,
      logo: COMMERCIAL_HOME_URL + 'gastronexa-logo.svg',
      description: COMMERCIAL_HOME_DESCRIPTION,
    },
  ],
};

type SeoTag = {
  tag: 'link' | 'meta' | 'script';
  attributes: Record<string, string>;
  text?: string;
};

const seoTags: SeoTag[] = [
  { tag: 'link', attributes: { rel: 'canonical', href: COMMERCIAL_HOME_URL } },
  { tag: 'meta', attributes: { property: 'og:type', content: 'website' } },
  { tag: 'meta', attributes: { property: 'og:site_name', content: 'GastroNexa' } },
  { tag: 'meta', attributes: { property: 'og:locale', content: 'pt_BR' } },
  { tag: 'meta', attributes: { property: 'og:url', content: COMMERCIAL_HOME_URL } },
  { tag: 'meta', attributes: { property: 'og:title', content: COMMERCIAL_HOME_TITLE } },
  {
    tag: 'meta',
    attributes: { property: 'og:description', content: COMMERCIAL_HOME_DESCRIPTION },
  },
  {
    tag: 'script',
    attributes: { type: 'application/ld+json' },
    text: JSON.stringify(structuredData),
  },
];

export function isCommercialHome(pathname: string, hostname: string) {
  const host = hostname.toLowerCase();
  return pathname === '/' && (host === 'www.gastronexa.com.br' || host === 'gastronexa.com.br');
}

function escapeAttribute(value: string) {
  return value
    .replace(/&/gu, '&amp;')
    .replace(/"/gu, '&quot;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;');
}

function renderSeoTag({ tag, attributes, text }: SeoTag) {
  const attrs = Object.entries(attributes)
    .map(([name, value]) => `${name}="${escapeAttribute(value)}"`)
    .join(' ');
  const opening = `<${tag} ${SEO_MARKER}="" ${attrs}>`;
  return tag === 'script' ? `${opening}${text?.replace(/</gu, '\\u003c')}</script>` : opening;
}

// Only the official homepage receives the enriched build artifact.
// The shared SPA entry used by tenant domains and private routes remains unchanged.
export function buildCommercialHome(appHtml: string) {
  const titlePattern = /<title>[^<]*<\/title>/u;
  const descriptionPattern = /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/u;
  if (
    !titlePattern.test(appHtml) ||
    !descriptionPattern.test(appHtml) ||
    !appHtml.includes('</head>') ||
    appHtml.includes(SEO_MARKER)
  ) {
    throw new Error('Invalid SPA HTML for commercial SEO');
  }

  return withCommercialAnalytics(appHtml)
    .replace(titlePattern, `<title>${COMMERCIAL_HOME_TITLE}</title>`)
    .replace(
      descriptionPattern,
      `<meta name="description" content="${escapeAttribute(COMMERCIAL_HOME_DESCRIPTION)}" />`,
    )
    .replace('</head>', `${seoTags.map(renderSeoTag).join('\n    ')}\n  </head>`);
}

// Keep route changes in the SPA consistent with the host-specific server response.
export function syncCommercialHomeSeo(target: Document, pathname: string, hostname: string) {
  const description = target.querySelector<HTMLMetaElement>('meta[name="description"]');
  const existing = target.head.querySelectorAll(`[${SEO_MARKER}]`);
  if (!isCommercialHome(pathname, hostname)) {
    existing.forEach((element) => element.remove());
    if (description?.content === COMMERCIAL_HOME_DESCRIPTION) {
      description.content = DEFAULT_DESCRIPTION;
    }
    return;
  }

  if (description) description.content = COMMERCIAL_HOME_DESCRIPTION;
  if (existing.length === seoTags.length) return;
  existing.forEach((element) => element.remove());
  for (const { tag, attributes, text } of seoTags) {
    const element = target.createElement(tag);
    element.setAttribute(SEO_MARKER, '');
    for (const [name, value] of Object.entries(attributes)) {
      element.setAttribute(name, value);
    }
    if (text) element.textContent = text;
    target.head.appendChild(element);
  }
}

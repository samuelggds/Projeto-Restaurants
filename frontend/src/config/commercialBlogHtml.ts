import { COMMERCIAL_HOME_URL } from './commercialSeo';
import { COMMERCIAL_ANALYTICS_HEAD } from './commercialAnalyticsHtml';
import { COMMERCIAL_SOLUTIONS } from './commercialSolutions';
import { RESTAURANT_TRIAL_PATH } from '../pages/Marketing/marketingPaths';
import {
  BLOG_ARTICLES,
  BLOG_DESCRIPTION,
  BLOG_PATH,
  BLOG_TITLE,
  blogArticlePath,
  type BlogArticle,
} from './commercialBlog';

export const BLOG_ARTIFACT_DIRECTORY = '__gastronexa-blog';
export const BLOG_ANALYTICS_SCRIPT = 'commercial-analytics-blog-v1.js';

function escapeHtml(value: string) {
  return value
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
    .replace(/'/gu, '&#39;');
}

export function findBlogDocument(pathname: string) {
  const path = pathname.replace(/\/$/u, '');
  if (path === BLOG_PATH) return 'index';
  return BLOG_ARTICLES.find((article) => blogArticlePath(article.slug) === path)?.slug;
}

// Derive the versioned blog controller from the audited commercial implementation.
// Existing pages keep their current version and stored consent; only known blog URLs are added.
export function buildBlogAnalytics(source: string) {
  const marker = '  const titles = new Map([\n';
  if (!source.includes(marker)) throw new Error('Missing commercial analytics title allowlist');
  const titles = [
    [BLOG_PATH, BLOG_TITLE + ' | GastroNexa'],
    ...BLOG_ARTICLES.map((article) => [blogArticlePath(article.slug), article.title + ' | GastroNexa']),
  ];
  return source.replace(
    marker,
    marker + titles.map((entry) => '    ' + JSON.stringify(entry) + ',\n').join(''),
  );
}

function documentHtml(path: string, title: string, description: string, body: string, article = false) {
  const canonical = new URL(path, COMMERCIAL_HOME_URL).href;
  const pageTitle = escapeHtml(title + ' | GastroNexa');
  const summary = escapeHtml(description);
  const analytics = COMMERCIAL_ANALYTICS_HEAD.replace(
    'commercial-analytics-v1.js',
    BLOG_ANALYTICS_SCRIPT,
  );
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${pageTitle}</title>
  <meta name="description" content="${summary}">
  <link rel="canonical" href="${canonical}">
  <link rel="icon" type="image/png" sizes="96x96" href="/favicon.png">
  <meta property="og:type" content="${article ? 'article' : 'website'}">
  <meta property="og:site_name" content="GastroNexa">
  <meta property="og:locale" content="pt_BR">
  <meta property="og:url" content="${canonical}">
  <meta property="og:title" content="${pageTitle}">
  <meta property="og:description" content="${summary}">
  <link rel="stylesheet" href="/marketing-solutions.css">
  <link rel="stylesheet" href="/marketing-blog-v1.css">
  ${analytics}
</head>
<body>
  <header class="site-header">
    <div class="wrap header-inner">
      <a class="brand" href="/"><img src="/gastronexa-logo.svg" width="44" height="39" alt=""><span>Gastro<b>Nexa</b></span></a>
      <nav aria-label="Navegação principal"><a href="/#solucoes">Soluções</a><a href="${BLOG_PATH}">Blog</a><a href="/#planos">Planos</a></nav>
      <a class="button dark" href="${RESTAURANT_TRIAL_PATH}">Solicitar teste grátis</a>
    </div>
  </header>
  <main id="main">${body}</main>
  <footer class="wrap footer"><a href="/">GastroNexa</a><a href="${BLOG_PATH}">Blog</a><a href="/termos/">Termos de uso</a><a href="/privacidade/">Privacidade</a><a href="/cookies/">Cookies</a></footer>
</body>
</html>
`;
}

function articleCard(article: BlogArticle) {
  return `<article class="blog-card"><p class="eyebrow">${escapeHtml(article.category)}</p>
    <h2><a href="${blogArticlePath(article.slug)}">${escapeHtml(article.title)}</a></h2>
    <p>${escapeHtml(article.description)}</p>
    <a class="read-link" href="${blogArticlePath(article.slug)}" aria-label="Ler: ${escapeHtml(article.title)}">Ler guia →</a></article>`;
}

function commercialCta() {
  return `<section class="cta"><div class="wrap section"><h2>Coloque essas ideias em prática</h2>
    <p>Conheça os recursos da GastroNexa e solicite um teste para seu restaurante, sujeito à aprovação do cadastro.</p>
    <div class="actions"><a class="button" href="${RESTAURANT_TRIAL_PATH}">Solicitar teste grátis</a><a class="button outline" href="/#planos">Conhecer planos</a></div></div></section>`;
}

export function renderBlogIndex() {
  return documentHtml(
    BLOG_PATH,
    BLOG_TITLE,
    BLOG_DESCRIPTION,
    `<section class="hero"><div class="wrap section">
      <nav class="breadcrumbs" aria-label="Localização"><a href="/">GastroNexa</a> / <span aria-current="page">Blog</span></nav>
      <p class="eyebrow">Conteúdo para quem empreende</p>
      <h1>${escapeHtml(BLOG_TITLE)}</h1><p class="intro">${escapeHtml(BLOG_DESCRIPTION)}</p>
    </div></section>
    <section class="wrap section" aria-labelledby="guides"><h2 id="guides">Guias para sua operação</h2>
      <div class="blog-grid">${BLOG_ARTICLES.map(articleCard).join('')}</div>
    </section>${commercialCta()}`,
  );
}

export function renderBlogArticle(article: BlogArticle) {
  const solution = COMMERCIAL_SOLUTIONS.find((item) => item.slug === article.solutionSlug);
  if (!solution) throw new Error('Blog article has no related commercial solution: ' + article.slug);
  const related = BLOG_ARTICLES.filter((item) => item.slug !== article.slug).slice(0, 3);
  return documentHtml(
    blogArticlePath(article.slug),
    article.title,
    article.description,
    `<article itemscope itemtype="https://schema.org/BlogPosting">
      <header class="hero"><div class="wrap section">
        <nav class="breadcrumbs" aria-label="Localização"><a href="/">GastroNexa</a> / <a href="${BLOG_PATH}">Blog</a> / <span aria-current="page">${escapeHtml(article.category)}</span></nav>
        <p class="eyebrow" itemprop="articleSection">${escapeHtml(article.category)}</p>
        <h1 itemprop="headline">${escapeHtml(article.title)}</h1>
        <p class="intro" itemprop="description">${escapeHtml(article.description)}</p>
        <p class="note">Por <span itemprop="author" itemscope itemtype="https://schema.org/Organization"><a itemprop="url" href="/"><span itemprop="name">Equipe GastroNexa</span></a></span></p>
      </div></header>
      <div class="wrap blog-layout section">
        <div class="blog-copy" itemprop="articleBody">
          <p class="blog-intro">${escapeHtml(article.intro)}</p>
          <figure class="blog-figure"><img itemprop="image" src="/marketing-vitrines/${escapeHtml(solution.image)}" alt="${escapeHtml(solution.alt)}" width="${solution.width}" height="${solution.height}"><figcaption>Exemplo demonstrativo da GastroNexa, com dados ilustrativos.</figcaption></figure>
          ${article.sections.map(([heading, text], index) => `<section aria-labelledby="etapa-${index + 1}"><h2 id="etapa-${index + 1}">${escapeHtml(heading)}</h2><p>${escapeHtml(text)}</p></section>`).join('')}
          <section class="blog-checklist" aria-labelledby="checklist"><h2 id="checklist">Checklist para começar</h2><ul>${article.checklist.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul></section>
          <p>Conheça também a solução da GastroNexa: <a href="/solucoes/${escapeHtml(solution.slug)}">${escapeHtml(solution.label)}</a>. Os recursos disponíveis variam por plano e configuração do restaurante.</p>
        </div>
        <aside class="blog-sidebar" aria-label="Neste guia"><h2>Neste guia</h2><ol>${article.sections.map(([heading], index) => `<li><a href="#etapa-${index + 1}">${escapeHtml(heading.replace(/^\d+\. /u, ''))}</a></li>`).join('')}</ol><a href="#checklist">Checklist para começar</a><hr><a href="/solucoes/${escapeHtml(solution.slug)}">Conhecer a solução</a></aside>
      </div>
    </article>
    <section class="wrap section" aria-labelledby="related-guides"><h2 id="related-guides">Continue aprendendo</h2><div class="blog-grid">${related.map(articleCard).join('')}</div><p><a href="${BLOG_PATH}">Todos os guias</a></p></section>
    ${commercialCta()}`,
    true,
  );
}

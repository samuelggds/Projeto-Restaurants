import { COMMERCIAL_HOME_URL } from './commercialSeo';
import { BLOG_PATH, commercialBlogPaths } from './commercialBlog';
import { COMMERCIAL_ANALYTICS_HEAD } from './commercialAnalyticsHtml';
import { COMMERCIAL_SOLUTIONS, type CommercialSolution } from './commercialSolutions';
import { RESTAURANT_TRIAL_PATH } from '../pages/Marketing/marketingPaths';

export const SOLUTION_ARTIFACT_DIRECTORY = '__gastronexa-solutions';

export function commercialSolutionPath(slug: string) {
  return '/solucoes/' + slug;
}

export function findCommercialSolution(pathname: string) {
  const path = pathname.replace(/\/$/u, '');
  return COMMERCIAL_SOLUTIONS.find((solution) => commercialSolutionPath(solution.slug) === path);
}

function escapeHtml(value: string) {
  return value
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
    .replace(/'/gu, '&#39;');
}

function solutionLinks(exclude?: string) {
  return COMMERCIAL_SOLUTIONS.filter((solution) => solution.slug !== exclude)
    .map(
      (solution) =>
        `<li><a href="${commercialSolutionPath(solution.slug)}">${escapeHtml(solution.label)}</a></li>`,
    )
    .join('');
}

export function renderHomeSolutionLinks() {
  return `<section class="features-section" id="solucoes" aria-labelledby="gx-solutions-title">
    <div class="container">
      <div class="feature-header"><div>
        <h2 class="section-title" id="gx-solutions-title">Soluções para o seu restaurante.</h2>
        <p class="section-desc">Explore os recursos e veja como a GastroNexa se adapta à sua operação.</p>
      </div></div>
      <div class="feature-grid">
        ${COMMERCIAL_SOLUTIONS.map(
          (solution) =>
            `<article class="feature-card"><h3><a href="${commercialSolutionPath(solution.slug)}">${escapeHtml(solution.label)} →</a></h3><p>${escapeHtml(solution.description)}</p></article>`,
        ).join('')}
      </div>
    </div>
  </section>`;
}

export function buildCommercialSitemap() {
  const urls = [
    COMMERCIAL_HOME_URL,
    ...COMMERCIAL_SOLUTIONS.map((solution) =>
      new URL(commercialSolutionPath(solution.slug), COMMERCIAL_HOME_URL).href,
    ),
    ...commercialBlogPaths().map((path) => new URL(path, COMMERCIAL_HOME_URL).href),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((url) => `  <url>\n    <loc>${escapeHtml(url)}</loc>\n  </url>`).join('\n')}
</urlset>
`;
}

function cards(items: [string, string][]) {
  return items
    .map(
      ([heading, text]) =>
        `<article><h3>${escapeHtml(heading)}</h3><p>${escapeHtml(text)}</p></article>`,
    )
    .join('');
}

export function renderCommercialSolution(solution: CommercialSolution) {
  const canonical = new URL(commercialSolutionPath(solution.slug), COMMERCIAL_HOME_URL).href;
  const title = escapeHtml(solution.title + ' | GastroNexa');
  const description = escapeHtml(solution.description);
  const label = escapeHtml(solution.label);
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <meta name="description" content="${description}">
  <link rel="canonical" href="${canonical}">
  <link rel="icon" type="image/png" sizes="96x96" href="/favicon.png">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="GastroNexa">
  <meta property="og:locale" content="pt_BR">
  <meta property="og:url" content="${canonical}">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${description}">
  <link rel="stylesheet" href="/marketing-solutions.css">
  ${COMMERCIAL_ANALYTICS_HEAD}
</head>
<body>
  <header class="site-header">
    <div class="wrap header-inner">
      <a class="brand" href="/"><img src="/gastronexa-logo.svg" width="44" height="39" alt=""><span>Gastro<b>Nexa</b></span></a>
      <nav aria-label="Navegação principal"><a href="/#solucoes">Soluções</a><a href="${BLOG_PATH}">Blog</a><a href="/#planos">Planos</a></nav>
      <a class="button dark" href="${RESTAURANT_TRIAL_PATH}">Solicitar teste grátis</a>
    </div>
  </header>
  <main id="main">
    <section class="hero">
      <div class="wrap hero-grid">
        <div>
          <nav class="breadcrumbs" aria-label="Localização"><a href="/">GastroNexa</a> / <a href="/#solucoes">Soluções</a> / <span aria-current="page">${label}</span></nav>
          <p class="eyebrow">Tecnologia para restaurantes</p>
          <h1>${escapeHtml(solution.title)}</h1>
          <p class="intro">${escapeHtml(solution.intro)}</p>
          <div class="actions"><a class="button" href="${RESTAURANT_TRIAL_PATH}">Solicitar teste grátis</a><a class="button outline" data-gx-demo href="${escapeHtml(solution.demo)}">Ver demonstração</a></div>
          <p class="note">O teste começa após a aprovação do cadastro. Recursos e condições variam por plano.</p>
        </div>
        <figure class="preview">
          <img src="/marketing-vitrines/${escapeHtml(solution.image)}" alt="${escapeHtml(solution.alt)}" width="${solution.width}" height="${solution.height}">
          <figcaption>Exemplo demonstrativo da GastroNexa, com dados ilustrativos.</figcaption>
        </figure>
      </div>
    </section>
    <section class="wrap section" aria-labelledby="features">
      <p class="eyebrow">Recursos</p><h2 id="features">O que você pode fazer</h2>
      <div class="cards">${cards(solution.features)}</div>
    </section>
    <section class="steps" aria-labelledby="steps">
      <div class="wrap section"><p class="eyebrow">Na prática</p><h2 id="steps">Como funciona</h2>
        <div class="cards">${cards(solution.steps)}</div>
      </div>
    </section>
    <section class="wrap section" aria-labelledby="faq">
      <p class="eyebrow">Dúvidas frequentes</p><h2 id="faq">Antes de começar</h2>
      <div class="faq">${solution.faq.map(([question, answer]) => `<details><summary>${escapeHtml(question)}</summary><p>${escapeHtml(answer)}</p></details>`).join('')}</div>
    </section>
    <section class="wrap section" aria-labelledby="related">
      <h2 id="related">Conheça outras soluções</h2><ul class="related">${solutionLinks(solution.slug)}</ul>
    </section>
    <section class="cta">
      <div class="wrap section"><h2>Vamos organizar a operação do seu restaurante?</h2>
        <p>Conheça os planos e solicite o teste da GastroNexa para o seu estabelecimento.</p>
        <div class="actions"><a class="button" href="${RESTAURANT_TRIAL_PATH}">Solicitar teste grátis</a><a class="button outline" href="/#planos">Comparar planos</a></div>
      </div>
    </section>
  </main>
  <footer class="wrap footer"><a href="/">GastroNexa</a><a href="/termos/">Termos de uso</a><a href="/privacidade/">Privacidade</a></footer>
</body>
</html>
`;
}

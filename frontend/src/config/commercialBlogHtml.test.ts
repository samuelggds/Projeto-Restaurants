import { describe, expect, it } from 'vitest';
import { BLOG_ARTICLES, BLOG_PATH, BLOG_TITLE, blogArticlePath } from './commercialBlog';
import {
  BLOG_ANALYTICS_SCRIPT,
  buildBlogAnalytics,
  findBlogDocument,
  renderBlogArticle,
  renderBlogIndex,
} from './commercialBlogHtml';

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

describe('commercial blog documents', () => {
  it('renders a static index with crawlable links to all articles', () => {
    const page = parse(renderBlogIndex());
    expect(page.querySelector('h1')?.textContent).toBe(BLOG_TITLE);
    expect(page.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      'https://www.gastronexa.com.br' + BLOG_PATH,
    );
    expect(findBlogDocument(BLOG_PATH)).toBe('index');
    expect(findBlogDocument(BLOG_PATH + '/')).toBe('index');
    for (const article of BLOG_ARTICLES) {
      expect(page.querySelector('a[href="' + blogArticlePath(article.slug) + '"]')).not.toBeNull();
    }
  });

  it('renders unique metadata, complete editorial content and conversion links without JavaScript', () => {
    const titles = new Set<string>();
    const descriptions = new Set<string>();
    for (const article of BLOG_ARTICLES) {
      const page = parse(renderBlogArticle(article));
      const path = blogArticlePath(article.slug);
      expect(page.querySelectorAll('h1')).toHaveLength(1);
      expect(page.querySelector('h1')?.textContent).toBe(article.title);
      expect(page.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
        'https://www.gastronexa.com.br' + path,
      );
      expect(page.querySelector('[itemtype="https://schema.org/BlogPosting"]')).not.toBeNull();
      expect(page.querySelectorAll('.blog-copy > section')).toHaveLength(article.sections.length + 1);
      expect(page.querySelector('a[href="/solucoes/' + article.solutionSlug + '"]')).not.toBeNull();
      expect(page.querySelector('a[href="/ativar/restaurante"]')).not.toBeNull();
      expect(page.querySelector('script[src="/' + BLOG_ANALYTICS_SCRIPT + '"][defer]')).not.toBeNull();
      expect(page.querySelector('script[src*="googletagmanager"]')).toBeNull();
      expect(findBlogDocument(path)).toBe(article.slug);
      expect(findBlogDocument(path + '/')).toBe(article.slug);
      titles.add(page.title);
      descriptions.add(page.querySelector('meta[name="description"]')?.getAttribute('content') || '');
    }
    expect(titles.size).toBe(BLOG_ARTICLES.length);
    expect(descriptions.size).toBe(BLOG_ARTICLES.length);
    expect(findBlogDocument(BLOG_PATH + '/unknown')).toBeUndefined();
    expect(findBlogDocument('/restaurant-example')).toBeUndefined();
  });

  it('extends only the explicit allowlist in the shared analytics controller', () => {
    const source = "  const titles = new Map([\n    ['/', 'Home'],\n  ]);";
    const output = buildBlogAnalytics(source);
    expect(output).toContain("['/', 'Home']");
    expect(output).toContain(JSON.stringify([BLOG_PATH, BLOG_TITLE + ' | GastroNexa']));
    for (const article of BLOG_ARTICLES) {
      expect(output).toContain(
        JSON.stringify([blogArticlePath(article.slug), article.title + ' | GastroNexa']),
      );
    }
    expect(() => buildBlogAnalytics('invalid')).toThrow();
  });
});

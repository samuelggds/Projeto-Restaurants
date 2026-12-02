import { describe, expect, it } from 'vitest';
import { COMMERCIAL_SOLUTIONS } from './commercialSolutions';
import { commercialBlogPaths } from './commercialBlog';
import {
  buildCommercialSitemap,
  commercialSolutionPath,
  findCommercialSolution,
  renderCommercialSolution,
  renderHomeSolutionLinks,
} from './commercialSolutionHtml';

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

describe('commercial solutions', () => {
  it('generates distinct indexable content and canonical links before JavaScript', () => {
    const titles = new Set<string>();
    const descriptions = new Set<string>();
    for (const solution of COMMERCIAL_SOLUTIONS) {
      const page = parse(renderCommercialSolution(solution));
      const path = commercialSolutionPath(solution.slug);
      expect(page.querySelectorAll('h1')).toHaveLength(1);
      expect(page.querySelector('h1')?.textContent).toBe(solution.title);
      expect(page.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
        'https://www.gastronexa.com.br' + path,
      );
      expect(page.querySelector('a[href="/ativar/restaurante"]')).not.toBeNull();
      expect(page.querySelector('a[href="' + solution.demo + '"]')).not.toBeNull();
      // Content remains available with JavaScript disabled; only first-party consent UI is loaded.
      expect(page.querySelectorAll('script')).toHaveLength(1);
      expect(page.querySelector('script[src="/commercial-analytics-v1.js"][defer]')).not.toBeNull();
      expect(page.querySelectorAll('main article')).toHaveLength(6);
      expect(page.querySelectorAll('details')).toHaveLength(3);
      titles.add(page.title);
      descriptions.add(
        page.querySelector('meta[name="description"]')?.getAttribute('content') || '',
      );
      expect(findCommercialSolution(path)).toBe(solution);
      expect(findCommercialSolution(path + '/')).toBe(solution);
    }
    expect(titles.size).toBe(COMMERCIAL_SOLUTIONS.length);
    expect(descriptions.size).toBe(COMMERCIAL_SOLUTIONS.length);
    expect(findCommercialSolution('/solucoes/login')).toBeUndefined();
    expect(findCommercialSolution('/north-pizza')).toBeUndefined();
  });

  it('keeps the sitemap and internal links synchronized with the public catalog', () => {
    const sitemap = new DOMParser().parseFromString(buildCommercialSitemap(), 'application/xml');
    const urls = [...sitemap.getElementsByTagName('loc')].map((element) => element.textContent);
    expect(urls).toEqual([
      'https://www.gastronexa.com.br/',
      ...COMMERCIAL_SOLUTIONS.map(
        (solution) => 'https://www.gastronexa.com.br' + commercialSolutionPath(solution.slug),
      ),
      ...commercialBlogPaths().map((path) => 'https://www.gastronexa.com.br' + path),
    ]);
    const home = parse(renderHomeSolutionLinks());
    for (const solution of COMMERCIAL_SOLUTIONS) {
      const path = commercialSolutionPath(solution.slug);
      expect(home.querySelector('a[href="' + path + '"]')).not.toBeNull();
      const related = parse(renderCommercialSolution(solution)).querySelectorAll('.related a');
      expect(related).toHaveLength(COMMERCIAL_SOLUTIONS.length - 1);
      expect([...related].some((link) => link.getAttribute('href') === path)).toBe(false);
    }
  });
});

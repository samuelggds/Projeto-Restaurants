import { describe, expect, it } from 'vitest';
import { withCommercialAnalytics } from './commercialAnalyticsHtml';
import { buildCommercialHome } from './commercialSeo';

const appHtml =
  '<html><head><title>GastroNexa</title><meta name="description" content="Original" /></head><body><div id="root"></div></body></html>';

describe('commercial analytics entry documents', () => {
  it('loads only the first-party consent controller, never the Google tag directly', () => {
    for (const html of [withCommercialAnalytics(appHtml), buildCommercialHome(appHtml)]) {
      const page = new DOMParser().parseFromString(html, 'text/html');
      expect(page.querySelectorAll('script[src="/commercial-analytics-v1.js"]')).toHaveLength(1);
      expect(page.querySelector('script[src*="googletagmanager"]')).toBeNull();
      expect(page.querySelector('link[href="/commercial-analytics-v1.css"]')).not.toBeNull();
    }
    expect(appHtml).not.toContain('commercial-analytics');
  });
});

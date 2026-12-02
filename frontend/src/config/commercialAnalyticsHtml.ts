export const COMMERCIAL_ANALYTICS_HEAD = `<link rel="stylesheet" href="/commercial-analytics-v1.css">
  <script defer src="/commercial-analytics-v1.js"></script>`;

export const COMMERCIAL_TRIAL_FILE = '__gastronexa-trial.html';

export function withCommercialAnalytics(html: string) {
  if (!html.includes('</head>')) throw new Error('Commercial analytics requires an HTML head');
  return html.replace('</head>', COMMERCIAL_ANALYTICS_HEAD + '\n  </head>');
}

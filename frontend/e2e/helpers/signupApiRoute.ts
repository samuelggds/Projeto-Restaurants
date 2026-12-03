// The signup API runs on the local API port in the isolated E2E build, or
// under /api on a reverse proxy. Also recognize the public signup/auth paths
// for an externally configured API origin. Do not pause iframe images, fonts,
// documents or application bundles in Playwright's request interception.
export function isSignupApiRoute(url: URL): boolean {
  return (
    url.port === '3000' ||
    url.pathname.startsWith('/api/') ||
    /^\/(?:restaurant-trials|platform|auth|admin-portal)(?:\/|$)/.test(url.pathname)
  );
}

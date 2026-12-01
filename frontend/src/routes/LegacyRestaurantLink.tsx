import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import api from '../Services/api';
import { normalizeTenantSlug, persistTenantSlug } from '../shared/navigation/tenantRouteContext';

const legacySlug = /^[a-z0-9-]{1,42}-[a-f0-9]{16}$/u;
type Lookup = { status: 'loading' | 'error' } | { status: 'ready'; canonical: string | null };

function ResolveLegacyLink({ slug, children }: { slug: string; children: ReactNode }) {
  const location = useLocation();
  const [lookup, setLookup] = useState<Lookup>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const base = (api.defaults.baseURL || '').replace(/\/$/u, '');
    // The original URL may contain a private portal key or a table QR token.
    void fetch(`${base}/restaurants/legacy-slugs/${slug}`, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    })
      .then(async (response) => {
        // Older backends can still serve the original route during a rolling deployment.
        if (response.status === 404) return null;
        if (!response.ok) throw new Error();
        const body = await response.json();
        if (body?.slug === null || body?.slug === slug) return null;
        if (
          typeof body?.slug !== 'string' ||
          !body.slug ||
          body.slug.length > 100 ||
          normalizeTenantSlug(body.slug) !== body.slug ||
          legacySlug.test(body.slug)
        )
          throw new Error();
        return body.slug as string;
      })
      .then((canonical) => {
        if (controller.signal.aborted) return;
        if (canonical) persistTenantSlug(canonical);
        setLookup({ status: 'ready', canonical });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLookup({ status: 'error' });
      });
    return () => controller.abort();
  }, [attempt, slug]);

  if (lookup.status === 'loading') return <main role="status">Abrindo o restaurante…</main>;
  if (lookup.status === 'error')
    return (
      <main>
        <p role="alert">Não foi possível abrir o link do restaurante.</p>
        <button
          type="button"
          onClick={() => {
            setLookup({ status: 'loading' });
            setAttempt((count) => count + 1);
          }}
        >
          Tentar novamente
        </button>
      </main>
    );
  if (lookup.status === 'ready' && lookup.canonical)
    return (
      <Navigate
        replace
        state={location.state}
        to={{
          pathname: '/' + lookup.canonical + location.pathname.slice(slug.length + 1),
          search: location.search,
          hash: location.hash,
        }}
      />
    );
  return children;
}

export default function LegacyRestaurantLink({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const first = pathname.split('/')[1];
  return legacySlug.test(first) ? (
    <ResolveLegacyLink key={first} slug={first}>
      {children}
    </ResolveLegacyLink>
  ) : (
    children
  );
}

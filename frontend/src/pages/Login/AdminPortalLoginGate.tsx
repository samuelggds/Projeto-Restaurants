import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Login from './Login';
import { verifyAdminPortalGrant } from './domain/adminPortalSession';

type GateState = {
  slug: string;
  status: 'checking' | 'allowed' | 'denied' | 'expired';
  expiresAt?: string | null;
};

export default function AdminPortalLoginGate() {
  const { restaurantSlug } = useParams();
  const slug = String(restaurantSlug || '').trim().toLowerCase();
  const [gateState, setGateState] = useState<GateState>({ slug: '', status: 'checking' });

  useEffect(() => {
    if (!slug) return;
    let active = true;
    void verifyAdminPortalGrant(slug)
      .then((result) => {
        if (!active) return;
        setGateState(
          result.valid && result.slug === slug
            ? { slug, status: 'allowed', expiresAt: result.expiresAt }
            : { slug, status: 'denied' },
        );
      })
      .catch(() => {
        if (active) setGateState({ slug, status: 'denied' });
      });
    return () => { active = false; };
  }, [slug]);

  useEffect(() => {
    if (gateState.slug !== slug || gateState.status !== 'allowed' || !gateState.expiresAt) return;
    const expiresAt = Date.parse(gateState.expiresAt);
    const checkExpiry = () => {
      if (Date.now() >= expiresAt) {
        setGateState({ slug, status: 'expired' });
      }
    };
    const timer = window.setTimeout(checkExpiry, Math.max(0, expiresAt - Date.now()));
    window.addEventListener('focus', checkExpiry);
    document.addEventListener('visibilitychange', checkExpiry);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', checkExpiry);
      document.removeEventListener('visibilitychange', checkExpiry);
    };
  }, [gateState, slug]);

  const state = !slug ? 'denied' : gateState.slug === slug ? gateState.status : 'checking';
  if (state === 'allowed') return <Login />;

  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
      {state === 'checking' ? (
        <span role="status">Validando acesso administrativo…</span>
      ) : (
        <section style={{ textAlign: 'center', maxWidth: 460 }}>
          <h1>Abra seu link privado</h1>
          <p>Use o mesmo link do restaurante para entrar novamente.</p>
          <Link to="/ativar/restaurante?acompanhar=1">Recuperar o link do cadastro</Link>
        </section>
      )}
    </main>
  );
}

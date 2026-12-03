import { lazy, Suspense, useState } from 'react';
import { createPortal } from 'react-dom';
import type { RestaurantCategory } from '../../../config/restaurantCategory';
import './SignupStorefrontPreview.css';

const PreviewContent = lazy(() => import('./SignupStorefrontContent'));
// Only this static document becomes HTML. Restaurant names, descriptions and images
// reach the storefront through React props in memory, never through srcDoc or a URL.
const previewDocument = `<!doctype html><html lang="pt-BR"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="script-src 'none'; connect-src 'none'; form-action 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'">
<title>Prévia do cardápio</title></head><body></body></html>`;

export type SignupStorefrontPreviewProps = {
  name: string;
  category: RestaurantCategory;
  cover: string;
  logo: string;
  banners: Array<{
    id: number;
    title: string;
    highlight?: string;
    description?: string;
    image: string;
  }>;
  products: Array<{
    name: string;
    description: string;
    category: string;
    price: number | null;
    image?: string | null;
    pendingPhoto?: string;
  }>;
};

export function SignupStorefrontPreview(props: SignupStorefrontPreviewProps) {
  const [frame, setFrame] = useState<Document | null>(null);
  function scrollPreview(selector?: string) {
    const target = selector ? frame?.querySelector(selector) : null;
    const top =
      target && frame?.defaultView
        ? frame.defaultView.scrollY + target.getBoundingClientRect().top
        : 0;
    frame?.defaultView?.scrollTo({ top, behavior: 'instant' });
  }

  return (
    <section className="signup-storefront-preview" aria-label="Prévia do cardápio">
      <h2>Prévia do cardápio</h2>
      <iframe
        title="Prévia do cardápio"
        sandbox="allow-same-origin"
        srcDoc={previewDocument}
        onLoad={(event) => setFrame(event.currentTarget.contentDocument)}
      />
      {frame?.body &&
        createPortal(
          <Suspense fallback={<p>Carregando o cardápio…</p>}>
            <PreviewContent {...props} frame={frame} />
          </Suspense>,
          frame.body,
        )}
      <div className="signup-storefront-shortcuts" aria-label="Seções da prévia" role="group">
        <button type="button" onClick={() => scrollPreview()}>
          Topo
        </button>
        {props.banners.length > 0 && (
          <button type="button" onClick={() => scrollPreview('[aria-roledescription="carousel"]')}>
            Banners
          </button>
        )}
        <button type="button" onClick={() => scrollPreview('#cardapio')}>
          Produtos
        </button>
      </div>
    </section>
  );
}

export default SignupStorefrontPreview;

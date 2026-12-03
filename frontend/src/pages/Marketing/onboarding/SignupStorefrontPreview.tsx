import { useLayoutEffect, useRef } from 'react';
import {
  menuPreviewChanged,
  menuPreviewReady,
  menuPreviewRendered,
  type SignupPreviewUpdate,
  type SignupStorefrontPreviewProps,
} from './signupPreviewFrame';
import './SignupStorefrontPreview.css';

export function SignupStorefrontPreview({
  name,
  category,
  cover,
  logo,
  banners,
  products,
}: SignupStorefrontPreviewProps) {
  const embed = useRef<HTMLIFrameElement>(null);
  const latest = useRef<SignupPreviewUpdate | null>(null);
  const revision = useRef(0);

  function publish() {
    if (latest.current) {
      embed.current?.contentWindow?.postMessage(latest.current, window.location.origin);
    }
  }

  useLayoutEffect(() => {
    function receive(event: MessageEvent) {
      const frame = embed.current;
      if (!frame || event.source !== frame.contentWindow || event.origin !== window.location.origin) {
        return;
      }
      if (event.data === menuPreviewReady) {
        delete frame.dataset.previewReady;
        publish();
      } else if (
        event.data?.type === menuPreviewRendered &&
        event.data.revision === latest.current?.revision
      ) {
        frame.dataset.previewReady = 'true';
      }
    }
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, []);

  useLayoutEffect(() => {
    const frame = embed.current;
    if (!frame) return;
    delete frame.dataset.previewReady;
    latest.current = {
      type: menuPreviewChanged,
      revision: ++revision.current,
      menu: {
        name,
        category,
        cover,
        logo,
        banners: banners.map(({ id, title, highlight, description, image }) => ({
          id,
          title,
          highlight,
          description,
          image,
        })),
        products: products.map(({ name, description, category, price, pendingPhoto, image }) => ({
          name,
          description,
          category,
          price,
          image: pendingPhoto || image,
        })),
      },
    };
    publish();
  }, [name, category, cover, logo, banners, products]);
  function scrollPreview(selector?: string) {
    const frame = embed.current?.contentDocument;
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
        ref={embed}
        onLoad={publish}
        title="Prévia do cardápio"
        sandbox="allow-same-origin allow-scripts"
        referrerPolicy="no-referrer"
        src="/vitrine-demo.html?view=cadastro"
      />
      <div className="signup-storefront-shortcuts" aria-label="Seções da prévia" role="group">
        <button type="button" onClick={() => scrollPreview()}>
          Topo
        </button>
        {banners.length > 0 && (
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

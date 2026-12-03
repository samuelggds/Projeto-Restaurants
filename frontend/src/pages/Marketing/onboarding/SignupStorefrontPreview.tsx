import { useLayoutEffect, useRef } from 'react';
import {
  menuPreviewChanged,
  type SignupPreviewFrame,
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
  const embed = useRef<SignupPreviewFrame>(null);
  useLayoutEffect(() => {
    const frame = embed.current;
    if (!frame) return;
    frame.menuPreview = {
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
    };
    frame.contentWindow?.postMessage(menuPreviewChanged, window.location.origin);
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

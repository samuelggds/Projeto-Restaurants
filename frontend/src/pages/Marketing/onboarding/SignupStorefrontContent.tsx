import { useLayoutEffect, useMemo, useRef } from 'react';
import { GlobalStyles } from '../../../../GlobalStyles/globalStyles';
import { installReadOnlyHelpPreview } from '../../../features/employee-help/readOnlyHelpPreview';
import { buildHomeData } from '../../Home/adapters/homeDataAdapter';
import { FigmaDeliveryExperience } from '../../Home/FigmaDeliveryExperience';
import '../landing/storefrontDemo/storefrontFrame.css';
import type { SignupStorefrontPreviewProps } from './signupPreviewFrame';

export default function SignupStorefrontContent({
  name,
  category,
  cover,
  logo,
  products,
  banners,
}: SignupStorefrontPreviewProps) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (root.current) return installReadOnlyHelpPreview(root.current);
  }, []);
  const data = useMemo(
    () =>
      buildHomeData(
        products
          .filter((product) => product.name.trim())
          .map((product, index) => ({
            id: index + 1,
            name: product.name,
            description: product.description,
            category: { name: product.category.trim() || 'Cardápio' },
            price: product.price,
            image: product.image,
          })),
        {
          isOpenForOrders: false,
          restaurant: {
            name: name.trim() || 'Seu restaurante',
            category,
            coverImage: cover,
            logo,
            // Drafts use negative IDs for template banners. The public adapter expects
            // positive database IDs. Keep them stable and distinct while editing.
            banners: banners.map((banner) => ({
              ...banner,
              id: banner.id < 0 ? -banner.id * 2 : banner.id * 2 + 1,
            })),
          },
        },
        undefined,
        { allowImageFallbacks: false, useLegacyBannerCopy: false },
      ),
    [name, category, cover, logo, products, banners],
  );

  return (
    <>
      <GlobalStyles />
      <div ref={root}>
        <FigmaDeliveryExperience data={data} darkMode={false} />
      </div>
    </>
  );
}

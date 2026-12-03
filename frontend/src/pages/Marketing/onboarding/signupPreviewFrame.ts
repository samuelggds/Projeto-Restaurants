import type { RestaurantCategory } from '../../../config/restaurantCategory';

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

// Explicit same-origin handshake. Structured cloning keeps the preview data
// in the receiving document's realm, even when the iframe is recreated.
export const menuPreviewReady = 'gx:menu-preview-ready';
export const menuPreviewChanged = 'gx:menu-preview-changed';
export const menuPreviewRendered = 'gx:menu-preview-rendered';

export type SignupPreviewUpdate = {
  type: typeof menuPreviewChanged;
  revision: number;
  menu: SignupStorefrontPreviewProps;
};

export function isSignupPreviewUpdate(value: unknown): value is SignupPreviewUpdate {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<SignupPreviewUpdate>;
  const menu = candidate.menu;
  return (
    candidate.type === menuPreviewChanged &&
    typeof candidate.revision === 'number' &&
    Number.isSafeInteger(candidate.revision) &&
    candidate.revision > 0 &&
    !!menu &&
    typeof menu.name === 'string' &&
    typeof menu.category === 'string' &&
    typeof menu.cover === 'string' &&
    typeof menu.logo === 'string' &&
    Array.isArray(menu.banners) &&
    Array.isArray(menu.products)
  );
}

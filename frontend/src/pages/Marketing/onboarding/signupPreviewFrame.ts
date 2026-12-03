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

// Both documents are same-origin. Keep the current menu on the embedding element
// so a slow or reloaded frame can read it without copying photos into messages.
export type SignupPreviewFrame = HTMLIFrameElement & { menuPreview?: SignupStorefrontPreviewProps };
export const menuPreviewChanged = 'gx:menu-preview-changed';

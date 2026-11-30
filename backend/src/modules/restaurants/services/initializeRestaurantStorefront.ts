import type { Prisma } from '@prisma/client';
import { initialStorefronts } from './initialStorefronts.js';
import { seedRestaurantTrialMenu } from './seedRestaurantTrialMenu.js';
import { saveReviewedTrialMenu, type ReviewedTrialMenu } from './trialSignupMenuStore.js';

export async function initializeRestaurantStorefront(
  tx: Prisma.TransactionClient, restaurantId: number, category: keyof typeof initialStorefronts,
  menu?: ReviewedTrialMenu,
) {
  await tx.restaurantSettings.create({ data: { restaurantId, isOpenForOrders: false } });
  await tx.banner.createMany({
    data: initialStorefronts[category].banners.map((banner) => ({ ...banner, restaurantId })),
  });
  if (menu) await saveReviewedTrialMenu(tx, restaurantId, menu);
  else await seedRestaurantTrialMenu(tx, restaurantId, category);
}

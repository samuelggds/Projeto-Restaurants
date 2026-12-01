import prisma from '../../../config/prisma.js';

export async function resolveLegacyRestaurantSlug(slug: string) {
  if (!/^[a-z0-9-]{1,42}-[a-f0-9]{16}$/u.test(slug)) return null;
  const [restaurant] = await prisma.$queryRaw<{ slug: string }[]>`
    SELECT r.slug FROM "RestaurantLegacySlug" legacy
    JOIN "Restaurant" r ON r.id = legacy."restaurantId" WHERE legacy.slug = ${slug}`;
  return restaurant?.slug ?? null;
}

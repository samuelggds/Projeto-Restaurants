import type { Prisma } from '@prisma/client';

// Top-level application routes, tenant navigation exclusions, and static directories.
const reserved = new Set([
  'admin', 'api', 'assets', 'ativar', 'attendant', 'billing', 'cardapio-inicial', 'change-password',
  'contato', 'cookies', 'courier', 'demo', 'demonstracao', 'equipe', 'healthz', 'kitchen', 'login',
  'marketing', 'marketing-v3', 'marketing-vitrines', 'mesa', 'nfc', 'orders', 'pedido', 'pedidos',
  'planos', 'privacidade', 'profile', 'recursos', 'recover-password', 'register', 'restaurant-required',
  'super-admin', 'suporte', 'system-blocked', 'system-maintenance', 'team', 'termos', 'tutoriais', 'waiter',
]);

export function restaurantSlugStem(name: string) {
  const stem = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 42).replace(/-$/u, '');
  if (!stem) return 'restaurante';
  return stem.length < 3 || reserved.has(stem) ? 'restaurante-' + stem : stem;
}

type NewStore = {
  name: string;
  email: string;
  whatsapp: string;
  category: string;
  logo: string;
  coverImage: string;
};

export async function createRestaurantWithPublicSlug(tx: Prisma.TransactionClient, store: NewStore) {
  const stem = restaurantSlugStem(store.name);
  // Load only this name's family. The subsequent INSERT arbitrates simultaneous approvals
  // and manual creations, even when independently chosen names normalize to the same suffix.
  const family = '^' + stem + '(-[0-9]+)?$';
  const existing = await tx.$queryRaw<{ slug: string }[]>`
    SELECT slug FROM "Restaurant" WHERE slug ~ ${family}
    UNION ALL SELECT slug FROM "RestaurantLegacySlug" WHERE slug ~ ${family}`;
  const occupied = new Set(existing.map(row => row.slug));
  for (let number = 1; ; number++) {
    const slug = number === 1 ? stem : stem + '-' + number;
    if (occupied.has(slug)) continue;
    const [restaurant] = await tx.$queryRaw<{ id: number; name: string; slug: string }[]>`
      INSERT INTO "Restaurant" (name, slug, email, whatsapp, category, logo, "coverImage", "updatedAt")
      VALUES (${store.name}, ${slug}, ${store.email}, ${store.whatsapp}, ${store.category}, ${store.logo}, ${store.coverImage}, now())
      ON CONFLICT (slug) DO NOTHING RETURNING id, name, slug`;
    if (restaurant) return restaurant;
  }
}

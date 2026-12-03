import type { RestaurantCategory } from '../../../config/restaurantCategory';
import catalog from './signupStorefrontCatalog.json';

const names: Partial<Record<RestaurantCategory, RegExp>> = {
  PIZZARIA: /\bpizz/,
  HAMBURGUERIA: /hamburg|burger|\bsmash\b/,
  ACAITERIA: /acai/,
  CAFETERIA: /\bcafe|coffee/,
  JAPONESA: /sushi|temaki|japon/,
  CHURRASCARIA: /churrasc|espeto/,
  DOCERIA: /doceria|confeit|brigadeir|\bdoces\b/,
  LANCHONETE: /\blanch/,
  PADARIA: /padaria|panific/,
};

export function getSignupStorefront(category: RestaurantCategory | '', name: string) {
  const normalized = name.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const inferred = Object.entries(names).find(([, pattern]) => pattern.test(normalized))?.[0] as
    | RestaurantCategory
    | undefined;
  const resolved = category || inferred || 'RESTAURANTE';
  return { category: resolved, ...catalog[resolved] };
}

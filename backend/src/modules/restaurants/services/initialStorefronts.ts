import type { z } from 'zod';
import type { restaurantCategorySchema } from '../../../validators/RestaurantValidator.js';

type Cuisine = z.infer<typeof restaurantCategorySchema>;
type StarterBanner = { title: string; highlight: string; image: string };

function storefront(logo: string, coverImage: string, banners: [StarterBanner, StarterBanner]) {
  return {
    logo,
    coverImage,
    banners: banners.map((banner, position) => ({
      ...banner,
      buttonLabel: 'Ver cardápio',
      active: true,
      position,
    })),
  };
}

const menu = '/marketing-vitrines/cardapios';
const starter = '/cardapio-inicial';
const sharedTable = '/marketing-vitrines/hero-restaurantes-1440.webp';

// These are category illustrations. The banners also apply to a custom menu,
// so their copy does not promise particular dishes, offers or opening hours.
export const initialStorefronts = {
  PIZZARIA: storefront(`${menu}/quatro-queijos.webp`, '/demo/pizza-hero.webp', [
    { title: 'Qual é a pizza', highlight: 'de hoje?', image: `${menu}/pizza.webp` },
    { title: 'Escolha o sabor', highlight: 'da sua próxima fatia', image: '/demo/pizza-hero.webp' },
  ]),
  HAMBURGUERIA: storefront(`${menu}/smash-duplo.webp`, '/demo/burger-hero.webp', [
    { title: 'Hoje é dia', highlight: 'de hambúrguer', image: `${menu}/burger.webp` },
    { title: 'Escolha seu', highlight: 'próximo burger', image: '/demo/burger-hero.webp' },
  ]),
  ACAITERIA: storefront(`${menu}/acai-pacoca.webp`, `${menu}/acai.webp`, [
    { title: 'Uma pausa', highlight: 'para o açaí', image: `${menu}/acai.webp` },
    { title: 'Como vai ser', highlight: 'seu açaí hoje?', image: `${menu}/acai-pacoca.webp` },
  ]),
  RESTAURANTE: storefront(`${menu}/risoto-cogumelos.webp`, `${menu}/pasta.webp`, [
    { title: 'O que vai', highlight: 'à sua mesa?', image: `${menu}/pasta.webp` },
    { title: 'Encontre seu', highlight: 'prato favorito', image: `${menu}/risoto-cogumelos.webp` },
  ]),
  CAFETERIA: storefront(`${starter}/espresso.webp`, `${starter}/capa-cafeteria.webp`, [
    { title: 'Uma pausa', highlight: 'para o café', image: `${starter}/capa-cafeteria.webp` },
    { title: 'O que combina', highlight: 'com a sua pausa?', image: `${starter}/espresso.webp` },
  ]),
  JAPONESA: storefront(`${starter}/maki.webp`, `${starter}/capa-japonesa.webp`, [
    { title: 'Explore a', highlight: 'cozinha japonesa', image: `${starter}/capa-japonesa.webp` },
    { title: 'Qual é o sabor', highlight: 'da sua escolha?', image: `${starter}/nigiri.webp` },
  ]),
  CHURRASCARIA: storefront(`${starter}/picanha.webp`, `${starter}/capa-churrascaria.webp`, [
    { title: 'O sabor', highlight: 'da brasa', image: `${starter}/capa-churrascaria.webp` },
    { title: 'Escolha seu', highlight: 'próximo pedido', image: `${starter}/picanha.webp` },
  ]),
  DOCERIA: storefront('/demo/dessert.webp', `${menu}/dessert.webp`, [
    { title: 'Qual doce', highlight: 'vai ser hoje?', image: '/demo/dessert.webp' },
    { title: 'Uma pausa', highlight: 'para a sobremesa', image: `${menu}/dessert.webp` },
  ]),
  LANCHONETE: storefront('/demo/fries.webp', '/demo/fries-hero.webp', [
    { title: 'Chegou a hora', highlight: 'do lanche', image: '/demo/burger-hero.webp' },
    { title: 'Para a sua', highlight: 'fome de hoje', image: '/demo/fries-hero.webp' },
  ]),
  PADARIA: storefront(`${starter}/croissant.webp`, `${starter}/capa-padaria.webp`, [
    { title: 'Uma visita', highlight: 'à padaria', image: `${starter}/capa-padaria.webp` },
    { title: 'Escolha o que vai', highlight: 'à sua mesa', image: `${starter}/croissant.webp` },
  ]),
  OUTRO: storefront(`${menu}/bruschetta.webp`, sharedTable, [
    { title: 'Conheça nosso', highlight: 'cardápio', image: sharedTable },
    { title: 'Qual vai ser', highlight: 'o seu pedido?', image: `${menu}/pasta.webp` },
  ]),
} satisfies Record<Cuisine, ReturnType<typeof storefront>>;

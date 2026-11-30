const MAX_PERSISTENT_IMAGE_LENGTH = 750_000;

export function isBundledRestaurantPhoto(source: string) {
  return source === '/marketing-vitrines/hero-restaurantes-1440.webp' ||
    /^\/(?:cardapio-inicial|marketing-vitrines\/cardapios|demo)\/[a-z0-9-]+\.webp$/u.test(source);
}

export function normalizeRestaurantImage(value: string | null | undefined) {
  const normalized = String(value || '').trim();
  if (!normalized) return null;

  if (normalized.startsWith('blob:')) {
    throw new Error('A imagem enviada é temporária. Selecione o arquivo novamente.');
  }

  const isPersistentUrl = /^https?:\/\//i.test(normalized);
  const isPersistentImageData = /^data:image\/(jpeg|png|webp);base64,/i.test(normalized);
  if (!isPersistentUrl && !isPersistentImageData && !isBundledRestaurantPhoto(normalized)) {
    throw new Error('Formato de imagem inválido.');
  }

  if (normalized.length > MAX_PERSISTENT_IMAGE_LENGTH) {
    throw new Error('A imagem ultrapassa o tamanho permitido.');
  }

  return normalized;
}

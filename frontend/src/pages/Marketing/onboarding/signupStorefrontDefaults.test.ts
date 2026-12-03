import { describe, expect, it } from 'vitest';
import { getSignupStorefront } from './signupStorefrontDefaults';

describe('fotos e produtos iniciais da prévia', () => {
  it('sugere uma vitrine pelo nome até a escolha do tipo', () => {
    expect(getSignupStorefront('', 'North Pizza')).toEqual(getSignupStorefront('PIZZARIA', ''));
    expect(getSignupStorefront('', 'Açaí da Mata')).toEqual(getSignupStorefront('ACAITERIA', ''));
    expect(getSignupStorefront('', 'Cantinho do João').category).toBe('RESTAURANTE');
  });

  it('respeita a escolha explícita mesmo que o nome sugira outra cozinha', () => {
    const storefront = getSignupStorefront('CAFETERIA', 'Casa do Açaí');
    expect(storefront.category).toBe('CAFETERIA');
    expect(storefront.products[0].name).toBe('Espresso');
    expect(storefront.cover).toMatch(/cafeteria/);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  post: vi.fn(),
}));

vi.mock('../../../Services/api', () => ({
  default: { post: mocks.post },
}));

import {
  exchangeAdminPortalKey,
  getAdminPortalGrant,
  verifyAdminPortalGrant,
} from './adminPortalSession';

describe('adminPortalSession', () => {
  beforeEach(() => {
    mocks.post.mockReset();
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it('reutiliza a mesma troca quando StrictMode dispara o mesmo link duas vezes', async () => {
    let resolveRequest!: (value: { data: { grant: string; expiresInSeconds: null } }) => void;
    mocks.post.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveRequest = resolve;
      }),
    );

    const first = exchangeAdminPortalKey('north-pizza', 'a'.repeat(43));
    const second = exchangeAdminPortalKey('north-pizza', 'a'.repeat(43));

    expect(mocks.post).toHaveBeenCalledTimes(1);
    resolveRequest({ data: { grant: 'grant-seguro', expiresInSeconds: null } });

    await expect(first).resolves.toBe('grant-seguro');
    await expect(second).resolves.toBe('grant-seguro');
    window.sessionStorage.clear();
    expect(getAdminPortalGrant('north-pizza')).toBe('grant-seguro');
    expect(getAdminPortalGrant('outra-pizzaria')).toBe('');
    expect(window.localStorage.getItem('gastronexa:admin-portal:north-pizza')).toBe('grant-seguro');
    expect(JSON.stringify(window.localStorage)).not.toContain('a'.repeat(43));
  });

  it('reutiliza a mesma verificação concorrente do grant', async () => {
    window.sessionStorage.setItem('gastronexa:admin-portal:north-pizza', 'grant-seguro');
    let resolveRequest!: (value: {
      data: { valid: boolean; restaurantId: number; slug: string; expiresAt: string };
    }) => void;
    mocks.post.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveRequest = resolve;
      }),
    );

    const first = verifyAdminPortalGrant('north-pizza');
    const second = verifyAdminPortalGrant('north-pizza');

    expect(mocks.post).toHaveBeenCalledTimes(1);
    resolveRequest({
      data: {
        valid: true,
        restaurantId: 7,
        slug: 'north-pizza',
        expiresAt: '2026-10-07T16:00:00.000Z',
      },
    });

    await expect(first).resolves.toEqual({
      valid: true,
      restaurantId: 7,
      slug: 'north-pizza',
      expiresAt: '2026-10-07T16:00:00.000Z',
    });
    await expect(second).resolves.toEqual({
      valid: true,
      restaurantId: 7,
      slug: 'north-pizza',
      expiresAt: '2026-10-07T16:00:00.000Z',
    });
  });
  it('rejeita verificação que não informe expiração válida', async () => {
    window.sessionStorage.setItem('gastronexa:admin-portal:north-pizza', 'grant-seguro');
    mocks.post.mockResolvedValueOnce({
      data: { valid: true, restaurantId: 7, slug: 'north-pizza', expiresAt: '' },
    });

    await expect(verifyAdminPortalGrant('north-pizza')).rejects.toThrow('Página não encontrada.');
    expect(getAdminPortalGrant('north-pizza')).toBe('');
  });

  it('preserva o favorito em falha temporária e apaga o grant revogado', async () => {
    window.localStorage.setItem('gastronexa:admin-portal:north-pizza', 'grant-local');
    mocks.post.mockRejectedValueOnce({ response: { status: 503 } });
    await expect(verifyAdminPortalGrant('north-pizza')).rejects.toBeDefined();
    expect(getAdminPortalGrant('north-pizza')).toBe('grant-local');
    mocks.post.mockResolvedValueOnce({
      data: { valid: true, restaurantId: 7, slug: 'north-pizza', expiresAt: null },
    });
    await expect(verifyAdminPortalGrant('north-pizza')).resolves.toMatchObject({ valid: true, expiresAt: null });
    mocks.post.mockRejectedValueOnce({ response: { status: 404 } });
    await expect(verifyAdminPortalGrant('north-pizza')).rejects.toBeDefined();
    expect(getAdminPortalGrant('north-pizza')).toBe('');
  });
});

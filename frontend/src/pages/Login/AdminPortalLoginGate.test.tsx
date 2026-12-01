import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  verifyAdminPortalGrant: vi.fn(),
  clearAdminPortalGrant: vi.fn(),
}));

vi.mock('./Login', () => ({
  default: () => <div data-testid="admin-login-stub">Login administrativo</div>,
}));

vi.mock('./domain/adminPortalSession', () => ({
  verifyAdminPortalGrant: mocks.verifyAdminPortalGrant,
  clearAdminPortalGrant: mocks.clearAdminPortalGrant,
}));

import AdminPortalLoginGate from './AdminPortalLoginGate';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const START_AT = '2026-09-30T12:00:00.000Z';
const EXPIRES_AT = '2026-10-07T12:00:00.000Z';

function renderGate(root: Root) {
  root.render(
    <MemoryRouter initialEntries={['/north-pizza/admin']}>
      <Routes>
        <Route path="/:restaurantSlug/admin" element={<AdminPortalLoginGate />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('AdminPortalLoginGate', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START_AT);
    vi.clearAllMocks();
    mocks.verifyAdminPortalGrant.mockResolvedValue({
      valid: true,
      restaurantId: 7,
      slug: 'north-pizza',
      expiresAt: EXPIRES_AT,
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  it('mostra o login pelo favorito depois de sete dias sem contagem regressiva', async () => {
    mocks.verifyAdminPortalGrant.mockResolvedValue({
      valid: true, restaurantId: 7, slug: 'north-pizza', expiresAt: null,
    });
    await act(async () => renderGate(root));
    await act(async () => { await vi.advanceTimersByTimeAsync(9 * 24 * 60 * 60 * 1000); });
    expect(container.querySelector('[data-testid="admin-login-stub"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="admin-access-window-notice"]')).toBeNull();
  });

  it('continua respeitando o vencimento de grants anteriores e oferece acompanhamento', async () => {
    await act(async () => renderGate(root));
    expect(container.querySelector('[data-testid="admin-login-stub"]')).not.toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(Date.parse(EXPIRES_AT) - Date.parse(START_AT)); });
    expect(container.querySelector('[data-testid="admin-login-stub"]')).toBeNull();
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/ativar/restaurante?acompanhar=1');
  });

  it('não exibe o login se o servidor recusou o grant', async () => {
    mocks.verifyAdminPortalGrant.mockRejectedValue(new Error('Página não encontrada.'));
    await act(async () => renderGate(root));
    expect(container.querySelector('[data-testid="admin-login-stub"]')).toBeNull();
    expect(container.textContent).toContain('Abra seu link privado');
  });
});

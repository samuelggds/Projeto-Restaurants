import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RestaurantTenant, SuperAdminActions } from '../types';
import { CreateAdministratorDialog } from './ActionDialogs';
import { CreateRestaurantDialog } from './CreateRestaurantDialog';
import { RestaurantDetailsSecure } from './RestaurantDetailsSecure';

const restaurant: RestaurantTenant = {
  id: 1,
  name: 'Restaurante teste',
  slug: 'restaurante-teste',
  email: 'contato@restaurante.test',
  phone: null,
  active: true,
  accessBlockReason: 'NONE',
  billingTemporaryAccessUntil: null,
  status: 'ACTIVE',
  createdAt: '2026-08-28T00:00:00.000Z',
  lastAccessAt: null,
  nextBillingAt: null,
  billingGraceEndsAt: null,
  billingGraceSource: null,
  monthlyFee: 0,
  monthlyOrderRevenue: 0,
  primaryAdmin: null,
  subscription: null,
};

const actions: SuperAdminActions = {
  refresh: vi.fn(async () => undefined),
  updateSettings: vi.fn(async () => undefined),
  updatePlan: vi.fn(async () => undefined),
  updateRestaurantAccess: vi.fn(async () => undefined),
  deleteRestaurant: vi.fn(async () => undefined),
  updateSubscription: vi.fn(async () => undefined),
  createAdministrator: vi.fn(async () => undefined),
  rotateAdminPortalKey: vi.fn(async () => ({
    restaurantId: 1,
    slug: 'restaurante-teste',
    key: 'test-admin-portal-key',
    expiresAt: null,
    rotationId: 1,
  })),
  revokeAdminPortalKey: vi.fn(async () => undefined),
  updateAdministratorAccess: vi.fn(async () => undefined),
  getSupportMessages: vi.fn(async () => []),
  sendSupportMessage: vi.fn(async () => undefined),
};

function expectInitialPrivilegedPasswordState(markup: string, requirementsId: string) {
  expect(markup.match(/minLength="8"/g)).toHaveLength(2);
  expect(markup.match(/maxLength="128"/g)).toHaveLength(2);
  expect(markup.match(new RegExp(`aria-describedby="${requirementsId}"`, 'g'))).toHaveLength(2);
  expect(markup).not.toContain('aria-label="Requisitos da senha"');
  expect(markup).not.toContain('A senha temporária precisa ter:');
}

describe('senhas temporárias do SUPER_ADMIN', () => {
  it('mantém a política privilegiada no cadastro de restaurante', () => {
    const markup = renderToStaticMarkup(
      <CreateRestaurantDialog plans={[]} onClose={vi.fn()} onCreated={vi.fn()} />,
    );

    expectInitialPrivilegedPasswordState(markup, 'restaurant-admin-password-requirements');
    expect(markup).toMatch(/<button[^>]*class="submit"[^>]*disabled=""/);
  });

  it('mantém a política privilegiada no cadastro de administrador', () => {
    const markup = renderToStaticMarkup(
      <CreateAdministratorDialog
        restaurants={[restaurant]}
        actions={actions}
        onClose={vi.fn()}
        notify={vi.fn()}
      />,
    );

    expectInitialPrivilegedPasswordState(markup, 'administrator-password-requirements');
    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*>Criar administrador<\/button>/);
  });
});

describe('link administrativo privado no super admin', () => {
  let container: HTMLDivElement;
  let root: Root;
  const copy = vi.fn(async () => {});

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('navigator', { clipboard: { writeText: copy } });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(<RestaurantDetailsSecure
      restaurant={restaurant} plans={[]} actions={actions} onClose={vi.fn()} notify={vi.fn()}
    />));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  function button(label: string) {
    const found = [...container.querySelectorAll('button')].find((element) => element.textContent === label);
    if (!found) throw new Error(`Botão ausente: ${label}`);
    return found;
  }

  it('mantém o link vigente ao abrir e cancelar a confirmação', async () => {
    await act(async () => button('Gerar novo link').click());
    expect(container.textContent).toContain('ele deixará de funcionar imediatamente em todos os aparelhos');
    await act(async () => button('Cancelar').click());
    expect(container.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(actions.rotateAdminPortalKey).not.toHaveBeenCalled();
    expect(copy).not.toHaveBeenCalled();
  });

  it('substitui uma única vez e permite copiar novamente o mesmo endereço', async () => {
    await act(async () => button('Gerar novo link').click());
    const confirm = button('Confirmar novo link');
    await act(async () => { confirm.click(); confirm.click(); });
    const url = `${window.location.origin}/${restaurant.slug}/admin/test-admin-portal-key`;
    expect(copy).toHaveBeenCalledWith(url);
    await act(async () => button('Copiar link').click());
    expect(copy.mock.calls).toEqual([[url], [url]]);
    expect(actions.rotateAdminPortalKey).toHaveBeenCalledExactlyOnceWith(restaurant.id);
  });
});

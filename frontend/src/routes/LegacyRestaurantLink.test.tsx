import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation, useNavigationType } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LegacyRestaurantLink from './LegacyRestaurantLink';

vi.mock('../Services/api', () => ({ default: { defaults: { baseURL: '/api' } } }));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;
const from = 'brasa-burger-0123456789abcdef';
const to = 'brasa-burger';
const fetchLookup = vi.fn<typeof fetch>();

function Destination() {
  const { pathname, search, hash } = useLocation();
  const navigationType = useNavigationType();
  return <output data-navigation={navigationType}>{pathname + search + hash}</output>;
}

describe('links anteriores do restaurante', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement('div');
    root = createRoot(container);
    fetchLookup.mockReset();
    vi.stubGlobal('fetch', fetchLookup);
    localStorage.clear();
    sessionStorage.clear();
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  });
  async function open(path: string) {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={[path]}>
          <LegacyRestaurantLink>
            <Destination />
          </LegacyRestaurantLink>
        </MemoryRouter>,
      ),
    );
  }

  it.each([
    '',
    '/mesa/12?qr=a%2Fb&origem=mesa#cardapio',
    '/team',
    '/admin',
    '/admin/chave-de-acesso-privada?next=%2Fadmin#login',
    '/nfc/cartao-privado',
  ])('preserva a rota %s e substitui a entrada no histórico', async (suffix) => {
    localStorage.setItem('gastronexa:admin-portal:' + from, 'portal-antigo');
    fetchLookup.mockResolvedValue(Response.json({ slug: to }));
    await open('/' + from + suffix);
    expect(container.textContent).toBe('/' + to + suffix);
    expect(container.querySelector('output')?.dataset.navigation).toBe('REPLACE');
    expect(fetchLookup).toHaveBeenCalledTimes(1);
    expect(fetchLookup).toHaveBeenCalledWith('/api/restaurants/legacy-slugs/' + from, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: expect.any(AbortSignal),
    });
    expect(localStorage.getItem('gastronexa:admin-portal:' + to)).toBeNull();
  });

  it.each(['/brasa-burger/team', '/foo/team-0123456789abcdef', '/ativar/restaurante', '/'])(
    'abre %s diretamente',
    async (path) => {
      await open(path);
      expect(fetchLookup).not.toHaveBeenCalled();
      expect(container.textContent).toBe(path);
    },
  );

  it.each([404, 200])(
    'mantém o caminho original para alias desconhecido ou backend anterior (%s)',
    async (status) => {
      fetchLookup.mockResolvedValue(Response.json({ slug: null }, { status }));
      const path = '/' + from + '/team?acesso=1';
      await open(path);
      expect(container.textContent).toBe(path);
      expect(container.querySelector('output')?.dataset.navigation).toBe('POP');
    },
  );

  it('aguarda nova tentativa quando o serviço falha e rejeita destinos inválidos', async () => {
    fetchLookup
      .mockRejectedValueOnce(new TypeError('Falha de conexão'))
      .mockResolvedValueOnce(Response.json({ slug: 'https://outro.test/loja' }))
      .mockResolvedValueOnce(Response.json({ slug: to }));
    await open('/' + from + '/login');
    expect(container.querySelector('output')).toBeNull();
    await act(async () => container.querySelector('button')!.click());
    expect(container.querySelector('[role=alert]')).not.toBeNull();
    await act(async () => container.querySelector('button')!.click());
    expect(container.textContent).toBe('/' + to + '/login');
  });
});

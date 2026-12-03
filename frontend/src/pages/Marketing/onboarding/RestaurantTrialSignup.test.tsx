import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import axios from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import RestaurantTrialSignup from './RestaurantTrialSignup';
import { menuPreviewChanged, menuPreviewReady, menuPreviewRendered } from './signupPreviewFrame';
import { createPersistentImageDataUrl } from '../../../utils/persistentImage';

vi.mock('../../../Services/api', () => ({
  default: { defaults: { baseURL: 'https://api.example.test', timeout: 15000 } },
}));
vi.mock(import('../../../utils/persistentImage'), async (importOriginal) => ({
  ...(await importOriginal()),
  createPersistentImageDataUrl: vi.fn(
    async (file: File) => 'data:image/webp;base64,' + btoa(file.name),
  ),
  createMenuReadingImage: vi.fn(
    async (file: File) => 'data:image/webp;base64,' + btoa(file.name.replace(/^copia-/, '')),
  ),
}));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const basic = { code: 'BASICO', name: 'Entrada', monthlyFee: 79.9, trialDays: 7 };
const premium = { code: 'PREMIUM', name: 'Avançado', monthlyFee: 149.9, trialDays: 15 };
const verified = {
  requestId: '87654321-abcd-4cde-9f00-123456789abc',
  status: 'PENDING',
  plan: 'PREMIUM',
  monthlyFee: 149.9,
  trialDays: 15,
  menuToken: 'token-verificado',
  expiresAt: '2099-01-01T00:00:00Z',
};

describe('solicitação de teste grátis do restaurante', () => {
  let root: Root;
  let container: HTMLDivElement;
  const get = vi.spyOn(axios, 'get');
  const post = vi.spyOn(axios, 'post');

  const field = (name: string) =>
    container.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      `[name="${name}"]`,
    )!;
  function fill(name: string, value: string) {
    const element = field(name);
    const prototype =
      element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : element instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(
      new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    );
  }
  function submit() {
    container
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  }
  async function render() {
    await act(async () => root.render(<RestaurantTrialSignup />));
  }
  async function startChallenge() {
    await act(async () => {
      fill('category', 'HAMBURGUERIA');
      fill('email', 'dono@example.test');
      fill('ownerName', 'Joana Santos');
      fill('restaurantName', 'Brasa');
      fill('whatsapp', '(11) 99999-9999');
    });
    await act(async () => submit());
  }
  function confirm() {
    fill('code', '123456');
    fill('password', 'Bom!Cardapio2026');
    field('acceptTerms').click();
    submit();
  }
  function button(label: string) {
    const result = Array.from(container.querySelectorAll('button')).find(
      (entry) => entry.textContent?.trim() === label,
    );
    if (!result) throw new Error(`Botão ausente: ${label}`);
    return result;
  }
  function selectPhoto(type = 'image/jpeg', names = ['pagina.jpg']) {
    const input = field('menuPhotos');
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: names.map((name) => new File(['imagem'], name, { type })),
    });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function selectProductPhoto(name: string) {
    const input = container.querySelector<HTMLInputElement>(
      '[role="group"][aria-label="Produto 1"] input[type="file"]',
    )!;
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [new File(['imagem'], name, { type: 'image/jpeg' })],
    });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function chooseStorefrontPhoto(slot: string, name: string) {
    const input = field('storefront-' + slot);
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [new File(['imagem'], name, { type: 'image/jpeg' })],
    });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  it('aguarda a leitura e conserva a última capa escolhida quando a primeira termina atrasada', async () => {
    let finishFirst!: (value: string) => void;
    vi.mocked(createPersistentImageDataUrl).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishFirst = resolve;
        }),
    );
    await render();
    await act(async () => chooseStorefrontPhoto('cover', 'primeira.jpg'));
    expect(button('Receber código por e-mail').disabled).toBe(true);
    await act(async () => chooseStorefrontPhoto('cover', 'ultima.jpg'));
    expect(button('Receber código por e-mail').disabled).toBe(false);
    await act(async () => finishFirst('data:image/webp;base64,' + btoa('primeira.jpg')));
    const selected = field('storefront-cover')
      .closest('.gx-storefront-editor__photo')!
      .querySelector('img')!;
    expect(selected.getAttribute('src')).toBe('data:image/webp;base64,' + btoa('ultima.jpg'));
    expect(post).not.toHaveBeenCalled();
  });

  it('mostra nome, capa, perfil e banners locais e envia só os IDs após o e-mail confirmado', async () => {
    await render();
    await act(async () => {
      fill('restaurantName', 'North Pizza');
      chooseStorefrontPhoto('cover', 'capa.jpg');
      chooseStorefrontPhoto('logo', 'perfil.jpg');
      button('Adicionar banner').click();
    });
    await act(async () => {
      fill('storefrontBannerTitle', 'Noite de pizza');
      chooseStorefrontPhoto('banner-1', 'forno.jpg');
    });
    expect(post).not.toHaveBeenCalled();
    const frame = container.querySelector<HTMLIFrameElement>('#gx-signup-preview iframe')!;
    const target = frame.contentWindow!;
    const publish = vi.spyOn(target, 'postMessage').mockImplementation(() => undefined);
    const receive = (data: unknown, origin = window.location.origin) =>
      window.dispatchEvent(new MessageEvent('message', { data, origin, source: target }));
    receive(menuPreviewReady, 'https://other.example.test');
    expect(publish).not.toHaveBeenCalled();
    receive(menuPreviewReady);
    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: menuPreviewChanged, revision: expect.any(Number) }),
      window.location.origin,
    );
    const update = publish.mock.calls.at(-1)![0];
    expect(update.menu).toMatchObject({
      name: 'North Pizza',
      cover: 'data:image/webp;base64,' + btoa('capa.jpg'),
      logo: 'data:image/webp;base64,' + btoa('perfil.jpg'),
      banners: expect.arrayContaining([expect.objectContaining({ title: 'Noite de pizza' })]),
    });
    receive({ type: menuPreviewRendered, revision: update.revision - 1 });
    expect(frame.dataset.previewReady).toBeUndefined();
    receive({ type: menuPreviewRendered, revision: update.revision });
    expect(frame.dataset.previewReady).toBe('true');
    publish.mockRestore();
    post.mockImplementation(async (url, body) => {
      if (url.endsWith('/challenge')) return { data: { challenge: 'c', expiresInMinutes: 10 } };
      if (url.endsWith('/menu-session')) return session();
      if (url.endsWith('/upload-photo')) {
        const { image, menuToken } = body as { image: string; menuToken: string };
        expect(menuToken).toBe('sessao-do-cardapio');
        return { data: { image, imageId: 'id-' + atob(image.split(',')[1]) } };
      }
      return { data: verified };
    });
    await verifyMenu();
    expect(post.mock.calls.some(([url]) => url.endsWith('/upload-photo'))).toBe(false);
    await act(async () => activateReviewed());
    expect(post.mock.calls.filter(([url]) => url.endsWith('/upload-photo'))).toHaveLength(3);
    expect(post).toHaveBeenLastCalledWith(
      '/restaurant-trials/requests',
      expect.objectContaining({
        menuToken: 'sessao-do-cardapio',
        storefront: {
          coverImageId: 'id-capa.jpg',
          logoImageId: 'id-perfil.jpg',
          banners: expect.arrayContaining([
            expect.objectContaining({ title: 'Noite de pizza', imageId: 'id-forno.jpg' }),
          ]),
        },
      }),
      expect.anything(),
    );
    expect(JSON.stringify(post.mock.calls.at(-1)?.[1])).not.toContain('data:image');
  });

  it('mantém a foto em caso de falha, reutiliza o upload do mesmo token e solicita novamente com outro e-mail', async () => {
    await render();
    await act(async () => {
      chooseStorefrontPhoto('cover', 'capa.jpg');
      chooseStorefrontPhoto('logo', 'perfil.jpg');
    });
    let verifiedEmail = '';
    let failedLogo = false;
    post.mockImplementation(async (url, body) => {
      if (url.endsWith('/challenge')) return { data: { challenge: 'c', expiresInMinutes: 10 } };
      if (url.endsWith('/menu-session')) {
        verifiedEmail = (body as { email: string }).email;
        return { data: { ...session().data, menuToken: verifiedEmail } };
      }
      if (url.endsWith('/upload-photo')) {
        const { image, menuToken } = body as { image: string; menuToken: string };
        const file = atob(image.split(',')[1]);
        if (file === 'perfil.jpg' && !failedLogo) {
          failedLogo = true;
          throw new Error('Tente enviar a imagem novamente.');
        }
        return { data: { image, imageId: menuToken + file } };
      }
      if (verifiedEmail === 'dono@example.test') throw new Error('Falha temporária');
      return { data: verified };
    });
    await verifyMenu();
    await act(async () => activateReviewed());
    expect(container.textContent).toContain('Tente enviar a imagem novamente.');
    expect(post.mock.calls.some(([url]) => url.endsWith('/requests'))).toBe(false);
    await act(async () => submit());
    expect(container.textContent).toContain('Falha temporária');
    const coverUploads = () =>
      post.mock.calls.filter(
        ([url, body]) =>
          url.endsWith('/upload-photo') &&
          (body as { image: string }).image.endsWith(btoa('capa.jpg')),
      );
    expect(coverUploads()).toHaveLength(1);
    await act(async () => button('Editar dados').click());
    await act(async () => fill('email', 'novo@example.test'));
    await act(async () => submit());
    await act(async () => {
      fill('code', '654321');
      submit();
    });
    await waitForMenuIdle();
    await act(async () => activateReviewed());
    expect(coverUploads()).toHaveLength(2);
    expect(post).toHaveBeenLastCalledWith(
      '/restaurant-trials/requests',
      expect.objectContaining({
        email: 'novo@example.test',
        storefront: {
          coverImageId: 'novo@example.testcapa.jpg',
          logoImageId: 'novo@example.testperfil.jpg',
        },
      }),
      expect.anything(),
    );
  });

  it('envia uma lista vazia quando o proprietário retira todos os banners do modelo', async () => {
    await render();
    while (container.querySelector('[name="storefrontBannerTitle"]')) {
      await act(async () => button('Remover banner').click());
    }
    post
      .mockResolvedValueOnce({ data: { challenge: 'c', expiresInMinutes: 10 } })
      .mockResolvedValueOnce(session());
    await verifyMenu();
    await act(async () => activateReviewed());
    expect(post).toHaveBeenLastCalledWith(
      '/restaurant-trials/requests',
      expect.objectContaining({ storefront: { banners: [] } }),
      expect.anything(),
    );
  });

  async function verifyMenu() {
    await startChallenge();
    fill('code', '123456');
    await act(async () => submit());
    await waitForMenuIdle();
  }
  async function waitForMenuIdle() {
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(button('Solicitar teste grátis').disabled).toBe(false);
    });
  }
  function activateReviewed() {
    fill('password', 'Bom!Cardapio2026');
    field('acceptTerms').click();
    submit();
  }
  const session = () => ({
    data: {
      menuToken: 'sessao-do-cardapio',
      expiresAt: new Date(Date.now() + 90 * 60_000).toISOString(),
    },
  });

  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, '', '/ativar/restaurante?modelo=pizzaria&plano=PREMIUM');
    get
      .mockReset()
      .mockImplementation(async (url) =>
        url.endsWith('/availability')
          ? { data: { available: true, manualApproval: false } }
          : { data: { plans: [basic, premium] } },
      );
    post
      .mockReset()
      .mockImplementation(async (path) =>
        path.endsWith('/challenge')
          ? { data: { challenge: 'teste', expiresInMinutes: 15 } }
          : { data: verified },
      );
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.history.replaceState(null, '', '/');
  });

  it('cadastra uma hamburgueria a partir da demonstração de pizzaria pelo preço do plano escolhido', async () => {
    await render();
    expect(container.textContent).toContain('Forno Alto');
    expect(field('category').value).toBe('');
    expect((field('category') as HTMLSelectElement).options).toHaveLength(12);
    expect(field('plan').value).toBe('PREMIUM');
    expect((field('whatsappNotifications') as HTMLInputElement).checked).toBe(false);
    await startChallenge();
    expect(post).toHaveBeenCalledWith(
      '/restaurant-trials/challenge',
      { email: 'dono@example.test' },
      expect.objectContaining({ withCredentials: false }),
    );
    expect(container.textContent).toContain('149,90');
    expect(container.textContent).toContain('15 dias úteis grátis');
    expect(container.querySelector('a[href*="/admin/"]')).toBeNull();
    await act(async () => confirm());
    expect(post).toHaveBeenCalledWith(
      '/restaurant-trials/requests',
      expect.objectContaining({
        category: 'HAMBURGUERIA',
        plan: 'PREMIUM',
        challenge: 'teste',
        code: '123456',
        quotedMonthlyFee: 149.9,
        quotedTrialDays: 15,
        whatsappNotifications: false,
      }),
      expect.objectContaining({ withCredentials: false }),
    );
    expect(container.textContent).toContain('Solicitação recebida');
    expect(container.textContent).toContain('15 dias úteis começa na aprovação');
    expect(post.mock.calls.map(([url]) => url)).toEqual([
      '/restaurant-trials/challenge',
      '/restaurant-trials/requests',
    ]);
    expect(container.querySelector('a[href*="/admin/"]')).toBeNull();
    expect(container.textContent).not.toContain('Solicitar abertura do sistema');
    expect(window.location.search).toBe('?modelo=pizzaria&plano=PREMIUM');
  });

  it('mantém os dados ao editar o e-mail e exige uma nova verificação para o novo endereço', async () => {
    await render();
    await act(async () => (field('whatsappNotifications') as HTMLInputElement).click());
    await startChallenge();
    const edit = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Editar dados',
    )!;
    await act(async () => edit.click());
    expect(field('category').value).toBe('HAMBURGUERIA');
    expect(field('restaurantName').value).toBe('Brasa');
    expect((field('whatsappNotifications') as HTMLInputElement).checked).toBe(true);
    fill('email', 'novo@example.test');
    await act(async () => submit());
    expect(post).toHaveBeenLastCalledWith(
      '/restaurant-trials/challenge',
      { email: 'novo@example.test' },
      expect.anything(),
    );
    expect(container.textContent).toContain('novo@example.test');
    await act(async () => confirm());
    expect(post).toHaveBeenLastCalledWith(
      '/restaurant-trials/requests',
      expect.objectContaining({ email: 'novo@example.test', whatsappNotifications: true }),
      expect.anything(),
    );
  });

  it('omite planos sem mensalidade e bloqueia o envio até recarregar o catálogo', async () => {
    get.mockResolvedValueOnce({ data: { available: true, manualApproval: false } });
    get.mockResolvedValueOnce({
      data: {
        plans: [
          { ...premium, monthlyFee: 0 },
          { ...basic, trialDays: 0 },
          { ...basic, code: 'GESTAO_TOTAL' },
        ],
      },
    });
    await render();
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(
      true,
    );
    const retry = container.querySelector<HTMLButtonElement>('[role="alert"] button')!;
    await act(async () => retry.click());
    expect(field('plan').value).toBe('PREMIUM');
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(
      false,
    );
  });

  it('permite solicitar o teste de 7 dias úteis sem cartão inclusive com aprovação manual', async () => {
    get.mockResolvedValueOnce({ data: { available: true, manualApproval: true } });
    get.mockResolvedValueOnce({ data: { plans: [basic] } });
    await render();
    expect(field('plan').value).toBe('BASICO');
    expect(container.textContent).toContain(
      '7 dias úteis de teste grátis a partir da aprovação, sem cartão',
    );
    await startChallenge();
    await act(async () => confirm());
    expect(post).toHaveBeenLastCalledWith(
      '/restaurant-trials/requests',
      expect.objectContaining({ quotedTrialDays: 7, quotedMonthlyFee: 79.9 }),
      expect.anything(),
    );
  });

  it('usa o plano e o preço persistidos quando o e-mail já tem um cadastro', async () => {
    await render();
    expect(field('plan').value).toBe('PREMIUM');
    await startChallenge();
    post.mockResolvedValueOnce({
      data: { ...verified, plan: 'BASICO', monthlyFee: 88.45, trialDays: 7 },
    });
    await act(async () => confirm());
    expect(container.textContent).toContain('Entrada');
    expect(container.textContent).toContain('88,45');
    expect(container.textContent).toContain('7 dias úteis');
    expect(container.textContent).not.toContain('149,90');
  });

  it('mantém o cadastro aberto se o servidor não confirmar o recebimento', async () => {
    await render();
    await startChallenge();
    post.mockResolvedValueOnce({ data: { ...verified, status: 'DESCONHECIDO' } });
    await act(async () => confirm());
    expect(container.querySelector('[role="alert"]')).toBeTruthy();
    expect(container.querySelector('a[href*="/admin/"]')).toBeNull();
  });

  it('usa a resposta verificada do servidor para liberar a conta e preserva cadastros que já pagaram', async () => {
    window.history.replaceState(
      null,
      '',
      '/ativar/restaurante?acompanhar=1&status=approved&collection_status=approved',
    );
    await render();
    expect(get).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain('Pagamento confirmado');
    fill('email', 'dono@example.test');
    await act(async () => submit());
    fill('code', '123456');
    post.mockResolvedValueOnce({ data: { status: 'AWAITING_PAYMENT' } });
    await act(async () => submit());
    expect(button('Solicitar teste grátis')).toBeTruthy();
    expect(container.textContent).not.toContain('Solicitar abertura do sistema');
    post.mockResolvedValueOnce({ data: { status: 'PAID' } });
    await act(async () => button('Atualizar situação').click());
    expect(button('Solicitar abertura do sistema')).toBeTruthy();
    post.mockResolvedValue({ data: { status: 'PENDING' } });
    await act(async () => button('Solicitar abertura do sistema').click());
    expect(container.textContent).toContain('Solicitação recebida');
    expect(post).toHaveBeenCalledWith(
      '/restaurant-trials/submit',
      { email: 'dono@example.test', challenge: 'teste', code: '123456' },
      expect.anything(),
    );
    post.mockResolvedValueOnce({
      data: { status: 'APPROVED', adminPath: 'https://externo.test/admin' },
    });
    await act(async () => button('Atualizar situação').click());
    expect(container.querySelector('a[href*="/admin"]')).toBeNull();
    post.mockResolvedValueOnce({ data: { status: 'APPROVED', adminPath: '/brasa/admin/privado' } });
    await act(async () => button('Atualizar situação').click());
    expect(container.querySelector('a[href="/brasa/admin/privado"]')?.textContent).toBe(
      'Acessar meu painel',
    );
  });

  describe('link permanente no acompanhamento', () => {
    const path = '/brasa/admin/' + 'a'.repeat(43);
    const writeText = vi.fn<(text: string) => Promise<void>>();
    let originalClipboard: PropertyDescriptor | undefined;

    beforeEach(() => {
      window.history.replaceState(null, '', '/ativar/restaurante?acompanhar=1');
      originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
      writeText.mockReset();
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    });
    afterEach(() => {
      if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
      else Reflect.deleteProperty(navigator, 'clipboard');
    });

    async function track(status: string) {
      await render();
      expect(container.textContent).not.toContain('Copiar link permanente');
      fill('email', 'dono@example.test');
      await act(async () => submit());
      fill('code', '123456');
      post.mockResolvedValueOnce({ data: { status, adminPath: path } });
      await act(async () => submit());
    }

    it('copia o mesmo endereço privado em tentativas sucessivas, sem gerar uma nova chave', async () => {
      await track('PENDING');
      expect(container.textContent).not.toContain('Copiar link permanente');
      expect(container.querySelector('a[href*="/admin/"]')).toBeNull();
      post.mockResolvedValueOnce({ data: { status: 'APPROVED', adminPath: path } });
      await act(async () => button('Atualizar situação').click());
      const requestsBeforeCopy = post.mock.calls.length;
      const copy = button('Copiar link permanente');
      let finish!: () => void;
      writeText.mockReturnValueOnce(
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
      );
      await act(async () => copy.click());
      expect(copy.disabled).toBe(true);
      await act(async () => finish());
      expect(container.querySelector('[role="status"]')?.textContent).toBe(
        'Link permanente copiado.',
      );
      writeText.mockResolvedValueOnce(undefined);
      await act(async () => copy.click());
      const url = window.location.origin + path;
      expect(writeText.mock.calls).toEqual([[url], [url]]);
      expect(post.mock.calls).toHaveLength(requestsBeforeCopy);
      expect(window.location.href).not.toContain('/admin/');
    });

    it('seleciona o endereço completo para cópia manual quando o navegador bloqueia a área de transferência', async () => {
      await track('APPROVED');
      writeText.mockRejectedValueOnce(new Error('clipboard bloqueado'));
      await act(async () => button('Copiar link permanente').click());
      const input = container.querySelector<HTMLInputElement>('input[readonly]')!;
      expect(input.value).toBe(window.location.origin + path);
      expect(document.activeElement).toBe(input);
      expect(input.selectionStart).toBe(0);
      expect(input.selectionEnd).toBe(input.value.length);
    });
  });

  it('converte o cadastro antigo sem pagamento em pedido de teste pelo e-mail verificado', async () => {
    await render();
    await startChallenge();
    post.mockResolvedValueOnce({ data: { ...verified, status: 'AWAITING_PAYMENT' } });
    await act(async () => confirm());
    expect(container.textContent).not.toContain('Pagar mensalidade');
    post.mockResolvedValueOnce({ data: verified });
    await act(async () => button('Solicitar teste grátis').click());
    expect(post).toHaveBeenLastCalledWith(
      '/restaurant-trials/submit',
      { email: 'dono@example.test', menuToken: verified.menuToken },
      expect.anything(),
    );
    expect(container.textContent).toContain('Solicitação recebida');
  });

  it.each([
    [null, 'Nenhum valor foi cobrado pelo teste'],
    ['PENDING', 'pendente de confirmação'],
    ['FAILED', 'precisa de atendimento'],
    ['REFUNDED', 'confirmou o estorno integral'],
  ])(
    'mostra o estado de estorno confirmado pelo servidor quando %s',
    async (refundStatus, expected) => {
      await render();
      await startChallenge();
      await act(async () => confirm());
      post.mockResolvedValueOnce({ data: { status: 'REJECTED', refundStatus } });
      await act(async () => button('Atualizar situação').click());
      expect(container.textContent).toContain(expected);
      expect(container.textContent).not.toContain('Pagar mensalidade');
    },
  );

  it('oferece a foto com os dados do dono e só envia a imagem após confirmar o e-mail', async () => {
    await render();
    expect(field('restaurantName')).toBeTruthy();
    await act(async () => selectPhoto('text/html'));
    expect(container.textContent).toContain('Escolha arquivos JPG');
    await act(async () => fill('photoMode', 'product'));
    await act(async () => selectPhoto());
    expect(container.textContent).toContain('pagina.jpg');
    expect(post).not.toHaveBeenCalled();
    post.mockImplementation(async (path) => {
      if (path.endsWith('/challenge'))
        return { data: { challenge: 'teste', expiresInMinutes: 15 } };
      if (path.endsWith('/menu-session')) return session();
      if (path.endsWith('/menu-preview'))
        return {
          data: {
            items: [
              {
                name: 'Prato da casa',
                category: 'Almoço',
                description: null,
                price: null,
                imageId: 'upload-antigo',
                image: '/prato-enviado.webp',
              },
            ],
          },
        };
      if (path.endsWith('/menu-image'))
        return { data: { imageId: 'foto-gerada', image: 'data:image/webp;base64,aW1n' } };
      return { data: verified };
    });
    await verifyMenu();
    expect(post.mock.calls.map(([url]) => url)).toEqual([
      '/restaurant-trials/challenge',
      '/restaurant-trials/menu-session',
      '/restaurant-trials/menu-preview',
      '/restaurant-trials/menu-image',
    ]);
    expect(field('itemPrice-0').value).toBe('');
    expect(post).toHaveBeenCalledWith(
      '/restaurant-trials/menu-preview',
      expect.objectContaining({ photoMode: 'product' }),
      expect.anything(),
    );
    expect(container.querySelector('.gx-signup-menu__product img')?.getAttribute('src')).not.toBe(
      '/prato-enviado.webp',
    );
    expect(post.mock.calls.at(-1)?.[1]).toEqual({
      menuToken: 'sessao-do-cardapio',
      name: 'Prato da casa',
      description: '',
    });
    await act(async () => {
      fill('itemDescription-0', 'Tilápia grelhada com legumes');
      fill('itemPrice-0', '38.90');
      fill('itemName-0', 'Tilápia da casa');
    });
    await act(async () => button('Refazer foto com IA').click());
    expect(post).toHaveBeenCalledWith(
      '/restaurant-trials/menu-image',
      {
        menuToken: 'sessao-do-cardapio',
        name: 'Tilápia da casa',
        description: 'Tilápia grelhada com legumes',
        variationId: expect.stringMatching(
          /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,
        ),
      },
      expect.objectContaining({ withCredentials: false }),
    );
    expect(container.textContent).toContain('Foto ilustrativa gerada por IA');
    const previousVariation = post.mock.calls.at(-1)?.[1] as { variationId: string };
    await act(async () => button('Refazer foto com IA').click());
    const nextVariation = post.mock.calls.at(-1)?.[1] as { variationId: string };
    expect(nextVariation.variationId).not.toBe(previousVariation.variationId);
    await act(async () => activateReviewed());
    const activation = post.mock.calls.find(([url]) => url.endsWith('/requests'))?.[1];
    expect(activation).toMatchObject({
      menuToken: 'sessao-do-cardapio',
      menuItems: [
        {
          name: 'Tilápia da casa',
          category: 'Almoço',
          description: 'Tilápia grelhada com legumes',
          price: 38.9,
          imageId: 'foto-gerada',
        },
      ],
    });
    expect(JSON.stringify(activation)).not.toContain('data:image');
    expect(activation).not.toHaveProperty('code');
    expect(container.textContent).toContain('Solicitação recebida');
  });

  it('mostra a foto do produto digitado antes do código e envia apenas o identificador no cadastro', async () => {
    await render();
    await act(async () => button('Digitar meus produtos').click());
    await act(async () => {
      fill('itemName-0', 'Cuscuz com ovo');
      fill('itemDescription-0', 'Porção individual');
      fill('itemPrice-0', '15');
      selectProductPhoto('cuscuz.jpg');
    });
    const image = 'data:image/webp;base64,' + btoa('cuscuz.jpg');
    expect(container.querySelector('.gx-signup-menu__product img')?.getAttribute('src')).toBe(
      image,
    );
    expect(post).not.toHaveBeenCalled();

    await startChallenge();
    expect(post.mock.calls.map(([url]) => url)).toEqual(['/restaurant-trials/challenge']);
    post
      .mockResolvedValueOnce(session())
      .mockResolvedValueOnce({ data: { imageId: 'foto-do-dono', image } });
    fill('code', '123456');
    await act(async () => submit());
    await waitForMenuIdle();
    expect(post).toHaveBeenCalledWith(
      '/restaurant-trials/menu/upload-photo',
      { menuToken: session().data.menuToken, image },
      expect.objectContaining({ withCredentials: false }),
    );

    await act(async () => activateReviewed());
    expect(post.mock.calls.map(([url]) => url)).toEqual([
      '/restaurant-trials/challenge',
      '/restaurant-trials/menu-session',
      '/restaurant-trials/menu/upload-photo',
      '/restaurant-trials/requests',
    ]);
    const { menuItems } = post.mock.lastCall![1] as { menuItems: unknown[] };
    expect(menuItems).toEqual([
      {
        name: 'Cuscuz com ovo',
        description: 'Porção individual',
        category: 'Cardápio',
        price: 15,
        imageId: 'foto-do-dono',
      },
    ]);
  });

  it('usa uma foto manual após falha da IA e preserva a escolha para repetir um envio interrompido', async () => {
    const item = { name: 'Tapioca', description: 'Com queijo', category: 'Lanches', price: 12 };
    await render();
    await act(async () => selectPhoto());
    await startChallenge();
    post
      .mockResolvedValueOnce(session())
      .mockResolvedValueOnce({ data: { items: [item] } })
      .mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 429, data: { error: 'Limite de fotos atingido.' } },
      });
    fill('code', '123456');
    await act(async () => submit());
    await waitForMenuIdle();
    expect(container.textContent).toContain('Limite de fotos atingido.');

    post.mockRejectedValueOnce(new Error('Sem conexão'));
    await act(async () => selectProductPhoto('tapioca.jpg'));
    await act(async () => activateReviewed());
    expect(post.mock.calls.some(([url]) => url.endsWith('/requests'))).toBe(false);
    const image = 'data:image/webp;base64,' + btoa('tapioca.jpg');
    post.mockResolvedValueOnce({ data: { imageId: 'tapioca-manual', image } });
    await act(async () => button('Tentar enviar foto novamente').click());
    await waitForMenuIdle();
    expect(container.textContent).not.toContain('Limite de fotos atingido.');
    await act(async () => submit());
    expect(post).toHaveBeenLastCalledWith(
      '/restaurant-trials/requests',
      expect.objectContaining({
        menuItems: [{ ...item, imageId: 'tapioca-manual' }],
      }),
      expect.anything(),
    );
    expect(post.mock.calls.filter(([url]) => url.endsWith('/menu-image'))).toHaveLength(1);
    expect(post.mock.calls.filter(([url]) => url.endsWith('/upload-photo'))).toHaveLength(2);
  });

  it('permite digitar um produto sem foto, interromper a geração e prosseguir com os dados revisados', async () => {
    await render();
    await act(async () => button('Digitar meus produtos').click());
    await act(async () => {
      fill('itemName-0', 'Espresso');
      fill('itemPrice-0', '8');
    });
    post.mockImplementation(async (path, _data, config) => {
      if (path.endsWith('/challenge'))
        return { data: { challenge: 'teste', expiresInMinutes: 15 } };
      if (path.endsWith('/menu-session')) return session();
      if (path.endsWith('/menu-image'))
        return new Promise((_, reject) => {
          (config?.signal as AbortSignal).addEventListener('abort', () =>
            reject(new Error('Interrompido')),
          );
        });
      return { data: verified };
    });
    await startChallenge();
    fill('code', '123456');
    await act(async () => submit());
    expect(post).toHaveBeenCalledWith(
      '/restaurant-trials/menu-image',
      { menuToken: 'sessao-do-cardapio', name: 'Espresso', description: '' },
      expect.anything(),
    );
    expect(button('Solicitar teste grátis').disabled).toBe(true);
    await act(async () => button('Interromper geração').click());
    await act(async () => activateReviewed());
    expect(post.mock.calls.some(([url]) => url.endsWith('/menu-preview'))).toBe(false);
    expect(post).toHaveBeenCalledWith(
      '/restaurant-trials/requests',
      expect.objectContaining({
        menuItems: [
          { name: 'Espresso', category: 'Cardápio', description: '', price: 8, imageId: null },
        ],
      }),
      expect.anything(),
    );
  });

  it('usa o modelo após uma falha de leitura somente quando o dono escolhe essa opção', async () => {
    await render();
    await act(async () => selectPhoto());
    await startChallenge();
    post
      .mockResolvedValueOnce(session())
      .mockRejectedValueOnce(new Error('Falha na leitura da foto.'));
    fill('code', '123456');
    await act(async () => submit());
    await waitForMenuIdle();
    expect(container.textContent).toContain('Falha na leitura da foto.');
    const template = field('useTemplate') as HTMLInputElement;
    expect(template.checked).toBe(false);
    fill('password', 'Bom!Cardapio2026');
    field('acceptTerms').click();
    await act(async () => submit());
    expect(post.mock.calls.some(([path]) => path.endsWith('/requests'))).toBe(false);
    template.click();
    await act(async () => submit());
    expect(container.textContent).toContain('Solicitação recebida');
    expect(post.mock.calls.map(([path]) => path)).toEqual([
      '/restaurant-trials/challenge',
      '/restaurant-trials/menu-session',
      '/restaurant-trials/menu-preview',
      '/restaurant-trials/requests',
    ]);
    const registration = post.mock.calls.at(-1)?.[1];
    expect(registration).toMatchObject({
      email: 'dono@example.test',
      category: 'HAMBURGUERIA',
      menuToken: 'sessao-do-cardapio',
    });
    expect(registration).not.toHaveProperty('menuItems');
  });

  it('mantém o modelo indisponível enquanto o e-mail não tiver sido verificado', async () => {
    await render();
    await act(async () => selectPhoto());
    await startChallenge();
    post.mockRejectedValueOnce(new Error('Código inválido.'));
    fill('code', '654321');
    await act(async () => submit());
    expect(container.querySelector('input[name="useTemplate"]')).toBeNull();
    expect(post.mock.calls.map(([path]) => path)).toEqual([
      '/restaurant-trials/challenge',
      '/restaurant-trials/menu-session',
    ]);
  });

  it('limpa o erro de leitura ao editar e permite retomar com o mesmo e-mail confirmado', async () => {
    await render();
    await act(async () => selectPhoto());
    await startChallenge();
    post
      .mockResolvedValueOnce(session())
      .mockRejectedValueOnce(new Error('Falha na leitura anterior.'));
    fill('code', '123456');
    await act(async () => submit());
    await waitForMenuIdle();
    expect(container.textContent).toContain('Confirmamos o e-mail dono@example.test');
    expect(container.textContent).toContain('Falha na leitura anterior.');
    await act(async () => button('Editar dados').click());
    expect(container.textContent).not.toContain('Falha na leitura anterior.');
    expect(field('email').value).toBe('dono@example.test');
    expect(container.textContent).toContain('pagina.jpg');
    post.mockResolvedValueOnce({ data: { items: [] } });
    await act(async () => submit());
    await waitForMenuIdle();
    expect(container.textContent).toContain('Confirmamos o e-mail dono@example.test');
    expect(post.mock.calls.filter(([path]) => path.endsWith('/menu-session'))).toHaveLength(1);
  });

  it('descarta a leitura atrasada durante a edição e só confirma o novo endereço após outro código', async () => {
    await render();
    await act(async () => selectPhoto());
    await startChallenge();
    let finishFirstRead: () => void = () => {
      throw new Error('A primeira leitura não começou');
    };
    post.mockResolvedValueOnce(session()).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishFirstRead = () =>
            resolve({ data: { items: [{ name: 'Produto da leitura anterior' }] } });
        }),
    );
    fill('code', '123456');
    await act(async () => submit());
    await vi.waitFor(() =>
      expect(post.mock.calls.at(-1)?.[0]).toBe('/restaurant-trials/menu-preview'),
    );
    const readSignal = post.mock.calls.at(-1)?.[2]?.signal as AbortSignal;
    expect(readSignal.aborted).toBe(false);
    await act(async () => button('Editar dados').click());
    expect(readSignal.aborted).toBe(true);
    fill('email', 'outro@example.test');
    await act(async () => submit());
    await act(async () => finishFirstRead());
    expect(container.textContent).toContain(
      'Enviamos um código de seis dígitos para outro@example.test',
    );
    expect(container.textContent).not.toContain('Confirmamos o e-mail');
    post
      .mockResolvedValueOnce({ data: { ...session().data, menuToken: 'sessao-nova' } })
      .mockResolvedValueOnce({ data: { items: [] } });
    fill('code', '654321');
    await act(async () => submit());
    await waitForMenuIdle();
    expect(post).toHaveBeenCalledWith(
      '/restaurant-trials/menu-session',
      { email: 'outro@example.test', challenge: 'teste', code: '654321' },
      expect.anything(),
    );
    expect(container.textContent).toContain('Confirmamos o e-mail outro@example.test');
    expect(container.querySelector('input[name="itemName-0"]')).toBeNull();
    expect(post.mock.calls.filter(([path]) => path.endsWith('/menu-preview'))).toHaveLength(2);
  });

  it('a geração em lote ignora recortes mesmo quando a cota impede criar mais fotos', async () => {
    await render();
    await act(async () => selectPhoto());
    const photo = 'data:image/webp;base64,aW1n';
    post.mockImplementation(async (path, data) => {
      if (path.endsWith('/challenge'))
        return { data: { challenge: 'teste', expiresInMinutes: 15 } };
      if (path.endsWith('/menu-session')) return session();
      if (path.endsWith('/menu-preview'))
        return {
          data: {
            items: ['Pizza', 'Parmegiana', 'Massa'].map((name, index) => ({
              name,
              category: 'Pratos',
              description: 'Receita da casa',
              price: 30,
              imageId: index ? null : 'foto-real',
              image: index ? null : photo,
            })),
          },
        };
      if (path.endsWith('/menu-image')) {
        if ((data as { name: string }).name === 'Pizza')
          return { data: { imageId: 'foto-prato', image: photo } };
        throw {
          isAxiosError: true,
          response: { status: 429, data: { error: 'Limite de fotos atingido.' } },
        };
      }
      return { data: verified };
    });
    await verifyMenu();
    expect(post.mock.calls.filter(([path]) => path.endsWith('/menu-image'))).toHaveLength(2);
    expect(container.textContent).toContain('Limite de fotos atingido.');
    await act(async () => activateReviewed());
    const activation = post.mock.calls.find(([path]) => path.endsWith('/requests'))?.[1] as {
      menuItems: { imageId: string | null }[];
    };
    expect(activation.menuItems.map((item) => item.imageId)).toEqual(['foto-prato', null, null]);
  });

  it('lê frente e verso antes de gerar fotos, ignora página repetida e conserva tamanhos e receitas diferentes', async () => {
    await render();
    await act(async () =>
      selectPhoto('image/jpeg', ['frente.jpg', 'verso.jpg', 'copia-frente.jpg']),
    );
    for (const label of ['Frente · Página 1', 'Verso · Página 2', 'Página 3'])
      expect(container.textContent).toContain(label);
    await startChallenge();
    const item = {
      name: 'Pizza',
      description: 'Queijo, média',
      category: 'Pizzas',
      price: 36,
      image: null,
      imageId: null,
    };
    const grande = { ...item, description: 'Queijo, grande', price: 49 };
    const original = {
      ...item,
      name: ' PIZZA ',
      image: '/pizza-original.webp',
      imageId: 'foto-original',
    };
    post
      .mockResolvedValueOnce(session())
      .mockResolvedValueOnce({ data: { items: [item, grande] } })
      .mockResolvedValueOnce({
        data: {
          items: [original, { ...grande, description: 'Queijo e alho, grande', price: null }],
        },
      })
      .mockResolvedValueOnce({ data: { image: '/media.webp', imageId: 'foto-media' } })
      .mockResolvedValueOnce({ data: { image: '/grande.webp', imageId: 'foto-grande' } })
      .mockResolvedValueOnce({ data: { image: '/alho.webp', imageId: 'foto-alho' } });
    fill('code', '123456');
    await act(async () => submit());
    await waitForMenuIdle();
    expect(post.mock.calls.map(([url]) => url.split('/').at(-1))).toEqual([
      'challenge',
      'menu-session',
      'menu-preview',
      'menu-preview',
      'menu-image',
      'menu-image',
      'menu-image',
    ]);
    expect(container.textContent).toContain('Foto repetida, já lida');
    expect(container.querySelectorAll('[name^=itemName-]')).toHaveLength(3);
    expect(container.querySelectorAll('figcaption')[0]?.textContent).toBe(
      'Foto ilustrativa gerada por IA',
    );
    expect(container.querySelector('.gx-signup-menu__product img')?.getAttribute('src')).toBe(
      '/media.webp',
    );
    expect(field('itemPrice-2').value).toBe('');
    await act(async () => activateReviewed());
    expect(post.mock.calls.some(([url]) => url.endsWith('/requests'))).toBe(false);
    fill('itemPrice-2', '56');
    await act(async () => submit());
    const registration = post.mock.calls.at(-1)?.[1];
    expect(registration).toMatchObject({
      menuItems: [
        { price: 36, imageId: 'foto-media' },
        { price: 49, imageId: 'foto-grande' },
        { price: 56, imageId: 'foto-alho' },
      ],
    });
  });

  it('permite escolher 100 de 101 produtos antes de gastar quota com fotos', async () => {
    await render();
    await act(async () => selectPhoto());
    await startChallenge();
    const items = Array.from({ length: 101 }, (_, i) => ({
      name: `Prato ${i + 1}`,
      category: 'Almoço',
      description: '',
      price: 18,
      image: i === 0 || i === 100 ? null : '/original.webp',
      imageId: i === 0 || i === 100 ? null : `original-${i}`,
    }));
    post.mockResolvedValueOnce(session()).mockResolvedValueOnce({ data: { items } });
    fill('code', '123456');
    await act(async () => submit());
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(button('Confirmar seleção')).toBeTruthy();
    });
    expect(button('Solicitar teste grátis').disabled).toBe(true);
    expect(post.mock.calls.some(([url]) => url.endsWith('/menu-image'))).toBe(false);
    const choices = container.querySelectorAll<HTMLInputElement>(
      'fieldset:has(> legend) input[type="checkbox"]',
    );
    expect(choices).toHaveLength(101);
    expect(choices[100].disabled).toBe(true);
    await act(async () => choices[0].click());
    await act(async () => choices[100].click());
    post.mockImplementation(async (path, data) =>
      path.endsWith('/menu-image')
        ? { data: { image: '/gerado.webp', imageId: 'gerado-' + (data as { name: string }).name } }
        : { data: verified },
    );
    await act(async () => button('Confirmar seleção').click());
    expect(container.querySelectorAll('[name^=itemName-]')).toHaveLength(100);
    expect(field('itemName-0').value).toBe('Prato 2');
    expect(field('itemName-99').value).toBe('Prato 101');
    const generatedNames = post.mock.calls
      .filter(([url]) => url.endsWith('/menu-image'))
      .map(([, data]) => (data as { name: string }).name);
    expect(generatedNames).toEqual(items.slice(1).map((item) => item.name));
    expect(post).toHaveBeenLastCalledWith(
      '/restaurant-trials/menu-image',
      expect.objectContaining({ name: 'Prato 101' }),
      expect.anything(),
    );
    await act(async () => activateReviewed());
    expect(container.textContent).toContain('Solicitação recebida');
  });

  it('repete só a página que falhou e conserva os produtos da página seguinte', async () => {
    await render();
    await act(async () => selectPhoto('image/jpeg', ['frente.jpg', 'verso.jpg']));
    await startChallenge();
    const item = {
      name: 'Café',
      description: 'Espresso',
      category: 'Bebidas',
      price: 7,
      image: '/cafe.webp',
      imageId: 'original',
    };
    post
      .mockResolvedValueOnce(session())
      .mockRejectedValueOnce(new Error('Página desfocada'))
      .mockResolvedValueOnce({ data: { items: [item] } })
      .mockResolvedValueOnce({ data: { image: '/cafe-gerado.webp', imageId: 'cafe-gerado' } });
    fill('code', '123456');
    await act(async () => submit());
    await waitForMenuIdle();
    expect(container.textContent).toContain('Página desfocada');
    expect(field('itemName-0').value).toBe('Café');
    await act(async () => activateReviewed());
    expect(post.mock.calls.some(([url]) => url.endsWith('/requests'))).toBe(false);
    post
      .mockResolvedValueOnce({ data: { items: [item, { ...item, name: 'Mocha' }] } })
      .mockResolvedValueOnce({ data: { image: '/mocha-gerado.webp', imageId: 'mocha-gerado' } });
    await act(async () => button('Tentar novamente').click());
    await waitForMenuIdle();
    expect(container.textContent).not.toContain('Página desfocada');
    expect(field('itemName-0').value).toBe('Café');
    expect(field('itemName-1').value).toBe('Mocha');
    expect(container.querySelector('.gx-signup-menu__product img')?.getAttribute('src')).toBe(
      '/cafe-gerado.webp',
    );
    await act(async () => submit());
    expect(container.textContent).toContain('Solicitação recebida');
    expect(post.mock.calls.map(([url]) => url.split('/').at(-1))).toEqual([
      'challenge',
      'menu-session',
      'menu-preview',
      'menu-preview',
      'menu-image',
      'menu-preview',
      'menu-image',
      'requests',
    ]);
  });

  it.each([
    ['dono@example.test', 'foto-do-proprietario'],
    ['outro@example.test', null],
  ])(
    'renova a sessão para %s preservando fotos apenas para o mesmo e-mail',
    async (email, expectedImage) => {
      await render();
      await act(async () => selectPhoto());
      let firstAttempt = true;
      post.mockImplementation(async (path) => {
        if (path.endsWith('/challenge'))
          return { data: { challenge: 'teste', expiresInMinutes: 15 } };
        if (path.endsWith('/menu-session')) return session();
        if (path.endsWith('/menu-preview'))
          return {
            data: {
              items: [
                {
                  name: 'X-salada',
                  category: 'Lanches',
                  description: 'Com alface e tomate',
                  price: 23,
                  image: null,
                  imageId: null,
                },
              ],
            },
          };
        if (path.endsWith('/menu-image'))
          return { data: { image: '/gerada.webp', imageId: 'foto-do-proprietario' } };
        if (firstAttempt) {
          firstAttempt = false;
          throw {
            isAxiosError: true,
            response: { status: 401, data: { code: 'TRIAL_MENU_SESSION_INVALID' } },
          };
        }
        return { data: verified };
      });
      await verifyMenu();
      await act(async () => activateReviewed());
      expect(container.textContent).toContain('A verificação expirou');
      await act(async () => {
        fill('email', email!);
        submit();
      });
      await act(async () => {
        fill('code', '123456');
        submit();
      });
      await act(async () => activateReviewed());
      const activation = post.mock.calls.filter(([path]) => path.endsWith('/requests')).at(-1)?.[1];
      expect(activation).toMatchObject({
        email,
        menuItems: [{ name: 'X-salada', imageId: expectedImage }],
      });
      expect(post.mock.calls.filter(([path]) => path.endsWith('/menu-preview'))).toHaveLength(1);
    },
  );
});

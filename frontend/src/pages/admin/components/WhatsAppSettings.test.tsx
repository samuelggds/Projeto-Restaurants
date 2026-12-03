import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { adminMockSettings } from '../data';
import { WhatsAppSettings } from './WhatsAppSettings';
import { clearAuthSession, persistAuthSession } from '../../../modules/auth/session/authSession';

vi.mock('../../../Services/restaurantSettingsService', () => ({
  default: {
    getMySettings: vi.fn(async () => ({ restaurant: {} })),
    getWhatsappConnection: vi.fn(async () => ({ configured: false, status: 'NOT_CONFIGURED' })),
  },
}));

describe('WhatsAppSettings', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearAuthSession();
    persistAuthSession({ id: 7, restaurantId: 42, restaurantCategory: 'PIZZARIA' }, 'memory-token');
  });

  it('exibe a foto do restaurante da sessão mesmo após visitar outro cardápio', () => {
    window.localStorage.setItem('menuRestaurantId', '99');
    window.localStorage.setItem(
      'gastronexa:whatsapp-profile-image:42',
      'https://example.test/current.png',
    );
    window.localStorage.setItem(
      'gastronexa:whatsapp-profile-image:99',
      'https://example.test/stale.png',
    );

    const markup = renderToStaticMarkup(
      <WhatsAppSettings settings={adminMockSettings} update={() => undefined} />,
    );

    expect(markup).toContain('https://example.test/current.png');
    expect(markup).not.toContain('https://example.test/stale.png');
  });

  it('organiza as configurações do WhatsApp, assistente de IA e prévia do fluxo real', () => {
    const markup = renderToStaticMarkup(
      <WhatsAppSettings
        settings={{
          ...adminMockSettings,
          restaurantName: 'North Pizza',
          whatsapp: '+55 (11) 99999-0000',
          whatsappDisplayName: 'North Pizza',
          whatsappDefaultMessage: 'Olá! Bem-vindo à North Pizza.',
          whatsappEnabled: true,
          receiveStatusNotifications: true,
        }}
        update={() => undefined}
      />,
    );

    expect(markup).toContain('Configurar WhatsApp');
    expect(markup).toContain('Foto e nome do perfil');
    expect(markup).toContain('Seu número do WhatsApp');
    expect(markup).toContain('Mensagens automáticas');
    expect(markup).toContain('Prévia do fluxo enxuto');
    expect(markup).toContain('Olá! Bem-vindo à North Pizza.');
    expect(markup).toContain('no máximo 5 avisos automáticos');
    expect(markup).toContain('https://gastronexa.com.br/orders/107/tracking');
    expect(markup).not.toContain('localhost');
    expect(markup).toContain('Pagamento confirmado');
    expect(markup).toContain('Saiu para entrega');
    expect(markup).toContain('Entregue / cancelado');
    expect(markup).toContain('Assistente de WhatsApp');
    expect(markup).toContain('Monitoramento do atendimento');
    expect(markup.match(/role="switch"/g)).toHaveLength(4);
    for (const name of ['whatsappEnabled', 'receiveStatusNotifications', 'whatsappAiEnabled', 'whatsappAiTypingEnabled']) {
      const control = markup.match(new RegExp('<input[^>]*name="' + name + '"[^>]*>'))?.[0];
      expect(control).toContain('role="switch"');
      expect(control).toContain('checked=""');
    }
    expect(markup).not.toContain('EM PREPARAÇÃO');
  });

  it('usa a logo monocromática da categoria quando não existe foto personalizada', () => {
    const markup = renderToStaticMarkup(
      <WhatsAppSettings
        settings={{ ...adminMockSettings, restaurantName: 'North Pizza' }}
        update={() => undefined}
      />,
    );

    expect(markup).toContain('data:image/svg+xml');
    expect(decodeURIComponent(markup)).toContain('stroke="#111111"');
    expect(markup).toContain('Por padrão usamos a logo preto e branco da categoria, sem fundo.');
  });

  it('mantém a ativação de status bloqueada enquanto o canal estiver desligado', () => {
    const markup = renderToStaticMarkup(
      <WhatsAppSettings
        settings={{
          ...adminMockSettings,
          whatsappEnabled: false,
          receiveStatusNotifications: true,
        }}
        update={() => undefined}
      />,
    );

    const statusSwitch = markup.match(/<input[^>]*name="receiveStatusNotifications"[^>]*>/)?.[0];
    expect(statusSwitch).toContain('disabled=""');
  });

  it('permite desativar a IA sem desligar o canal e bloqueia as preferências dependentes', () => {
    const container = document.createElement('div');
    const root = createRoot(container);
    const update = vi.fn();
    const settings = { ...adminMockSettings, whatsappEnabled: true, whatsapp: '5511999990000' };

    act(() => {
      root.render(<WhatsAppSettings settings={settings} update={update} />);
    });

    const automatic = container.querySelector<HTMLInputElement>('[name="whatsappAiEnabled"]')!;
    const typing = container.querySelector<HTMLInputElement>('[name="whatsappAiTypingEnabled"]')!;
    expect(automatic.checked).toBe(true);
    expect(typing.checked).toBe(true);
    expect(typing.disabled).toBe(false);
    act(() => typing.click());
    expect(update).toHaveBeenCalledWith('whatsappAiTypingEnabled', false);
    act(() => automatic.click());
    expect(update).toHaveBeenCalledWith('whatsappAiEnabled', false);
    expect(update).not.toHaveBeenCalledWith('whatsappEnabled', false);

    act(() => {
      root.render(<WhatsAppSettings settings={{ ...settings, whatsappAiEnabled: false }} update={update} />);
    });

    expect(container.querySelector<HTMLInputElement>('[name="whatsappAiEnabled"]')?.checked).toBe(false);
    expect(container.querySelector<HTMLInputElement>('[name="whatsappAiTypingEnabled"]')?.disabled).toBe(true);
    expect(container.querySelector<HTMLInputElement>('input[type="range"]')?.disabled).toBe(true);
    expect(container.querySelector<HTMLFieldSetElement>('.ai-hours')?.disabled).toBe(true);
    expect(container.querySelector<HTMLInputElement>('[name="whatsappEnabled"]')?.checked).toBe(true);
    act(() => container.querySelector<HTMLInputElement>('[name="whatsappAiEnabled"]')!.click());
    expect(update).toHaveBeenCalledWith('whatsappAiEnabled', true);
    act(() => root.unmount());
  });

  it('valida o número comercial quando o canal estiver ativo', () => {
    const markup = renderToStaticMarkup(
      <WhatsAppSettings
        settings={{ ...adminMockSettings, whatsappEnabled: true, whatsapp: '123' }}
        update={() => undefined}
      />,
    );

    expect(markup).toContain('Informe DDD + número; o +55 é opcional.');
    expect(markup).toContain('aria-invalid="true"');
  });

  it('encaminha alterações persistidas de canal, número e mensagens para o estado do admin', () => {
    const container = document.createElement('div');
    const root = createRoot(container);
    const update = vi.fn();

    act(() => {
      root.render(
        <WhatsAppSettings
          settings={{
            ...adminMockSettings,
            whatsapp: '5511999990000',
            whatsappEnabled: true,
            receiveStatusNotifications: false,
          }}
          update={update}
        />,
      );
    });

    const statusSwitch = container.querySelector(
      '[name="receiveStatusNotifications"]',
    ) as HTMLInputElement;
    act(() => statusSwitch.click());
    expect(update).toHaveBeenCalledWith('receiveStatusNotifications', true);

    act(() => root.unmount());
  });
});

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RestaurantSignupQueue } from './RestaurantSignupQueue';

const api = vi.hoisted(() => ({ listSignupRequests: vi.fn(), decideSignup: vi.fn(), retrySignupRefund: vi.fn() }));
vi.mock('../../../Services/superAdminService', () => ({ default: api }));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const item = {
  id: 'application-1', restaurantName: 'Pizzaria da Vila', ownerName: 'Maria', email: 'maria@example.test',
  category: 'PIZZARIA', whatsapp: '11999999999', status: 'PENDING', plan: 'PREMIUM', monthlyFee: '86.75',
  trialDays: 15, paidAt: null, decidedAt: null, rejectionReason: null, refundStatus: null,
};
const prepaid = { ...item, trialDays: null, paidAt: '2026-11-18T10:00:00Z' };
const page = { requests: [item], nextCursor: null };

describe('fila de abertura de restaurantes', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    vi.resetAllMocks();
    api.listSignupRequests.mockResolvedValue(page);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); });

  const onApproved = vi.fn(async () => {});
  const render = () => act(async () => root.render(<RestaurantSignupQueue onApproved={onApproved} />));
  function button(label: string) {
    const result = [...container.querySelectorAll('button')].find(element => element.textContent === label);
    if (!result) throw new Error('Botão ausente: ' + label);
    return result;
  }

  it('mostra o teste gratuito em dias úteis e envia apenas uma aprovação', async () => {
    await render();
    expect(api.listSignupRequests).toHaveBeenCalledWith('PENDING', undefined, expect.any(AbortSignal));
    expect(container.textContent).toContain('Teste gratuito de 15 dias úteis a partir da aprovação');
    expect(container.textContent).not.toContain('Primeira mensalidade paga');
    expect(container.textContent).toContain('86,75');
    api.listSignupRequests.mockResolvedValueOnce({ requests: [], nextCursor: null });
    const approve = button('Aprovar abertura');
    await act(async () => { approve.click(); approve.click(); });
    expect(api.decideSignup).toHaveBeenCalledTimes(1);
    expect(api.decideSignup).toHaveBeenCalledWith(item.id, { decision: 'APPROVED' });
    expect(onApproved).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('O restaurante está liberado');
    expect(container.querySelector('article')).toBeNull();
  });

  it('exige um motivo para recusar o teste, sem oferecer estorno', async () => {
    await render();
    await act(async () => button('Recusar').click());
    expect(button('Confirmar recusa').disabled).toBe(true);
    expect(container.textContent).not.toContain('devolução integral');
    await act(async () => button('Voltar').click());
    expect(api.decideSignup).not.toHaveBeenCalled();
    await act(async () => button('Recusar').click());
    const input = container.querySelector('input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '  Dados incompletos  ');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(button('Confirmar recusa').disabled).toBe(false);
    await act(async () => button('Confirmar recusa').click());
    expect(api.decideSignup).toHaveBeenCalledWith(item.id, { decision: 'REJECTED', reason: 'Dados incompletos' });
    expect(onApproved).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Solicitação de teste recusada');
    expect(container.textContent).not.toContain('Estorno encaminhado');
  });

  it('informa pagamento e devolução integral para pedidos anteriores que já pagaram', async () => {
    api.listSignupRequests.mockResolvedValue({requests: [prepaid], nextCursor: null});
    await render();
    expect(container.textContent).toContain('Primeira mensalidade paga em');
    expect(container.textContent).not.toContain('Teste gratuito');
    await act(async () => button('Recusar').click());
    expect(container.textContent).toContain('devolução integral');
  });

  it('encerra a consulta anterior e reenvia apenas o estorno que falhou', async () => {
    await render();
    const firstSignal = api.listSignupRequests.mock.calls[0][2] as AbortSignal;
    api.listSignupRequests.mockResolvedValue({requests: [{ ...prepaid, status: 'REJECTED', refundStatus: 'FAILED' }], nextCursor: null});
    const select = container.querySelector('select')!;
    await act(async () => {
      select.value = 'REJECTED'; select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(firstSignal.aborted).toBe(true);
    expect(container.textContent).not.toContain('Aprovar abertura');
    expect(container.textContent).toContain('Falha no estorno');
    api.listSignupRequests.mockResolvedValue({requests: [{ ...prepaid, status: 'REJECTED', refundStatus: 'REFUNDED' }], nextCursor: null});
    await act(async () => button('Tentar estorno novamente').click());
    expect(api.retrySignupRefund).toHaveBeenCalledWith(item.id);
    expect(container.textContent).toContain('Valor estornado');
    expect(container.textContent).not.toContain('Tentar estorno novamente');
  });
});

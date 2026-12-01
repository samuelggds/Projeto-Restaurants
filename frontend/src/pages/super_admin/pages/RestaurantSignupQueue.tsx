import { useCallback, useEffect, useRef, useState } from 'react';
import superAdminService, { type SignupApplication, type SignupReviewStatus } from '../../../Services/superAdminService';
import { getRestaurantCategoryLabel } from '../../../config/restaurantCategory';
import { formatCurrency, formatDate, requestErrorMessage } from '../domain/superAdminDomain';
import * as S from '../SuperAdmin.styles';

const filters = { PENDING: 'Aguardando análise', APPROVED: 'Aprovadas', REJECTED: 'Recusadas' } as const;
const refunds = { PENDING: 'Estorno em andamento', REFUNDED: 'Valor estornado', FAILED: 'Falha no estorno' } as const;

export function RestaurantSignupQueue({ onApproved }: { onApproved: () => Promise<void> }) {
  const [filter, setFilter] = useState<SignupReviewStatus>('PENDING');
  return <S.Stack>
    <S.Toolbar><label>Mostrar solicitações{' '}
      <select value={filter} onChange={(e) => setFilter(e.target.value as SignupReviewStatus)}>
        {Object.entries(filters).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label></S.Toolbar>
    <SignupList key={filter} status={filter} onApproved={onApproved} />
  </S.Stack>;
}

function SignupList({ status, onApproved }: { status: SignupReviewStatus; onApproved: () => Promise<void> }) {
  const [entries, setEntries] = useState<SignupApplication[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [review, setReview] = useState<{id: string; reason: string} | null>(null);
  const lock = useRef(false);
  const lifetime = useRef<AbortController | null>(null);
  const refresh = useCallback((controller: AbortController, cursor?: string) => {
    return superAdminService.listSignupRequests(status, cursor, controller.signal).then((data) => {
      if (controller.signal.aborted) return;
      if (!Array.isArray(data.requests)) throw new Error('Resposta inválida.');
      setEntries(previous => cursor ? [...previous, ...data.requests] : data.requests);
      setNext(data.nextCursor);
    });
  }, [status]);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    void refresh(controller)
      .catch((cause) => { if (!controller.signal.aborted) setError(requestErrorMessage(cause, 'Falha ao carregar as solicitações.')); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [refresh]);

  async function run(action?: () => Promise<void>, message?: string, cursor?: string) {
    const controller = lifetime.current;
    if (!controller || controller.signal.aborted || busy || lock.current) return;
    lock.current = true;
    setBusy(true); setError(''); setNotice('');
    try {
      if (action) await action();
      if (controller.signal.aborted) return;
      if (message) { setNotice(message); setReview(null); }
      await refresh(controller, cursor);
    } catch (cause) {
      if (!controller.signal.aborted) setError(requestErrorMessage(cause, 'Não foi possível concluir. Atualize a lista para verificar a situação.'));
    } finally {
      lock.current = false;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <S.Stack aria-busy={busy}>
    <div><S.Button disabled={busy} onClick={() => void run()}>Atualizar lista</S.Button></div>
    {busy && <span role="status">Aguarde…</span>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {!busy && !error && !entries.length && <S.EmptyState>Nenhuma solicitação nesta situação.</S.EmptyState>}
    <S.FormGrid>{entries.map(item => <S.FormCard as="article" key={item.id}>
      <header><div><h2>{item.restaurantName}</h2><p>{getRestaurantCategoryLabel(item.category)}</p></div></header>
      <div><strong>{item.ownerName}</strong><p>{item.email} · {item.whatsapp}</p></div>
      <div>Plano {item.plan === 'BASICO' ? 'Entrada' : 'Avançado'} · {formatCurrency(Number(item.monthlyFee))} por mês</div>
      {item.trialDays !== null ? <div>Teste gratuito de {item.trialDays} {item.trialDays === 1 ? 'dia útil' : 'dias úteis'}{status === 'PENDING' ? ' a partir da aprovação' : ''}.</div>
        : item.paidAt && <div>Primeira mensalidade paga em {formatDate(item.paidAt, true)}</div>}
      {item.decidedAt && <div>Decisão em {formatDate(item.decidedAt, true)}</div>}
      {item.rejectionReason && <div>Motivo da recusa: {item.rejectionReason}</div>}
      {item.refundStatus && <strong>{refunds[item.refundStatus]}</strong>}
      {item.refundStatus === 'FAILED' && <S.Button disabled={busy} onClick={() => void run(
        () => superAdminService.retrySignupRefund(item.id), 'Estorno reenviado para processamento.',
      )}>Tentar estorno novamente</S.Button>}
      {status === 'PENDING' && (review?.id === item.id ? <>
        <label>Motivo da recusa
          <input value={review.reason} maxLength={500} disabled={busy}
            onChange={e => setReview({id: item.id, reason: e.target.value})} />
        </label>
        {item.paidAt && <p>A recusa solicita a devolução integral da primeira mensalidade.</p>}
        <div><S.Button $variant="danger" disabled={busy || review.reason.trim().length < 3} onClick={() => void run(
          () => superAdminService.decideSignup(item.id, {decision: 'REJECTED', reason: review.reason.trim()}),
          item.paidAt ? 'Solicitação recusada. Estorno encaminhado.' : 'Solicitação de teste recusada.',
        )}>Confirmar recusa</S.Button>{' '}
        <S.Button disabled={busy} onClick={() => setReview(null)}>Voltar</S.Button></div>
      </> : <div>
        <S.Button $variant="primary" disabled={busy} onClick={() => void run(
          async () => {
            await superAdminService.decideSignup(item.id, {decision: 'APPROVED'});
            await onApproved();
          },
          item.trialDays !== null ? 'Teste gratuito iniciado. O restaurante está liberado.' : 'Abertura aprovada. O restaurante está liberado.',
        )}>Aprovar abertura</S.Button>{' '}
        <S.Button disabled={busy} onClick={() => setReview({id: item.id, reason: ''})}>Recusar</S.Button>
      </div>)}
    </S.FormCard>)}</S.FormGrid>
    {next && <S.Button disabled={busy} onClick={() => void run(undefined, undefined, next)}>Carregar mais</S.Button>}
  </S.Stack>;
}

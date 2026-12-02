import { useEffect, useRef, useState, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import { CircleCheck, MailCheck } from 'lucide-react';
import {
  checkOpeningStatus,
  submitRestaurantOpening,
  requestTrialCode,
  trialRequestError,
  type OpeningStatus as Status,
  type OpeningReceipt,
  type TrackingProof,
  type TrialChallenge,
} from './trialApi';
import { trialDuration } from '../trialDuration';

type Props = { receipt?: OpeningReceipt; initialProof?: TrackingProof };

function ApprovedPanelLink({ path }: { path: string }) {
  const url = new URL(path, window.location.origin).href;
  const [copy, setCopy] = useState<'idle' | 'copying' | 'copied' | 'manual'>('idle');
  const manualInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (copy === 'manual') manualInput.current?.focus();
  }, [copy]);

  async function copyLink() {
    setCopy('copying');
    try {
      await navigator.clipboard.writeText(url);
      setCopy('copied');
    } catch {
      setCopy('manual');
    }
  }

  return (
    <>
      <a className="gx-trial__primary" href={path}>
        Acessar meu painel
      </a>
      <p className="gx-trial__hint">
        Guarde o link privado do restaurante. Você pode usá-lo em outro aparelho, sem prazo de
        validade.
      </p>
      <div className="gx-trial__actions">
        <button type="button" disabled={copy === 'copying'} onClick={() => void copyLink()}>
          Copiar link permanente
        </button>
      </div>
      {copy === 'copied' && <p role="status">Link permanente copiado.</p>}
      {copy === 'manual' && (
        <label className="gx-trial__fields">
          Copie o link permanente do seu painel
          <input
            type="text"
            ref={manualInput}
            readOnly
            value={url}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
      )}
    </>
  );
}

export default function OpeningStatus({ receipt, initialProof }: Props) {
  const [email, setEmail] = useState(initialProof?.email ?? '');
  const [proof, setProof] = useState(initialProof);
  const [status, setStatus] = useState<Status | undefined>(receipt);
  const [challenge, setChallenge] = useState<TrialChallenge | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);

  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (cause) {
      if (isAxiosError(cause) && [400, 401].includes(cause.response?.status ?? 0) && proof) {
        setStatus(undefined);
        setProof(undefined);
        setChallenge(null);
      }
      setError(
        trialRequestError(
          cause,
          cause instanceof Error ? cause.message : 'Não conseguimos consultar sua solicitação.',
        ),
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function refresh(credentials: TrackingProof) {
    const result = await checkOpeningStatus(credentials);
    setStatus(result);
    setProof(credentials);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    if (challenge) {
      void run(() =>
        refresh({ email, challenge: challenge.challenge, code: String(values.get('code') || '') }),
      );
    } else {
      const confirmed = String(values.get('email') || '')
        .trim()
        .toLowerCase();
      void run(async () => {
        const issued = await requestTrialCode(confirmed);
        setEmail(confirmed);
        setChallenge(issued);
      });
    }
  }

  return (
    <>
      {status ? (
        <CircleCheck className="gx-trial__icon" aria-hidden="true" />
      ) : (
        <MailCheck className="gx-trial__icon" aria-hidden="true" />
      )}
      <h1 id="gx-trial-title">
        {status?.status === 'AWAITING_PAYMENT'
          ? 'Conclua seu pedido de teste'
          : status?.status === 'PAID'
            ? 'Pagamento confirmado'
            : status?.status === 'PENDING'
              ? 'Solicitação recebida'
              : status?.status === 'APPROVED'
                ? 'Abertura aprovada'
                : status?.status === 'REJECTED'
                  ? 'Solicitação recusada'
                  : 'Acompanhar solicitação'}
      </h1>
      {status?.plan && status.monthlyFee != null && (
        <p>
          <strong>{status.plan === 'PREMIUM' ? 'Avançado' : 'Entrada'}</strong>
          {' · '}
          {status.monthlyFee.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}/mês
          {status.trialDays ? ' após o teste grátis.' : '.'}
        </p>
      )}
      {(status?.status === 'AWAITING_PAYMENT' || status?.status === 'PAID') && (
        <>
          <p>
            {status.status === 'PAID'
              ? 'A primeira mensalidade foi confirmada. Envie seu cadastro para análise da equipe GastroNexa.'
              : 'Seu cadastro e seu cardápio estão salvos. Envie seu pedido de teste grátis para análise. Nenhum pagamento é necessário.'}
          </p>
          {proof && (
            <button
              type="button"
              className="gx-trial__primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const result = await submitRestaurantOpening(proof);
                  setStatus(result);
                  if (result.status === 'PENDING' || result.status === 'APPROVED') {
                    window.dispatchEvent(new Event('gx:commercial-trial-confirmed'));
                  }
                })
              }
            >
              {status.status === 'PAID'
                ? 'Solicitar abertura do sistema'
                : 'Solicitar teste grátis'}
            </button>
          )}
        </>
      )}
      {status?.status === 'PENDING' && (
        <>
          <p>
            Seu cadastro está em análise pela equipe GastroNexa.
            {status.trialDays
              ? ` Seu teste grátis de ${trialDuration(status.trialDays)} começa na aprovação.`
              : ''}
          </p>
        </>
      )}
      {status?.status === 'APPROVED' && (
        <>
          <p>
            Seu restaurante já tem acesso à GastroNexa. Entre com o e-mail e a senha do cadastro
            para configurar a loja e começar a vender.
          </p>
          {status.trialEndsAt && (
            <p>
              Seu teste grátis termina em{' '}
              <strong>
                {new Intl.DateTimeFormat('pt-BR', {
                  dateStyle: 'long',
                  timeZone: 'America/Sao_Paulo',
                }).format(new Date(status.trialEndsAt))}
              </strong>
              .
            </p>
          )}
          {status.adminPath && proof ? (
            <ApprovedPanelLink key={status.adminPath} path={status.adminPath} />
          ) : (
            <p>
              Use o link privado atualizado do seu painel. Se precisar recuperá-lo,{' '}
              <a href="/#contato">fale com a equipe</a>.
            </p>
          )}
        </>
      )}
      {status?.status === 'REJECTED' && (
        <>
          <p>
            {status.rejectionReason ||
              'A equipe concluiu a análise e recusou a abertura do restaurante.'}
          </p>
          <p>
            {status.refundStatus === 'REFUNDED'
              ? 'O Mercado Pago confirmou o estorno integral da primeira mensalidade.'
              : status.refundStatus === 'FAILED'
                ? 'O estorno integral precisa de atendimento. Fale com a equipe para acompanhar a devolução.'
                : status.refundStatus === 'PENDING'
                  ? 'O estorno integral da primeira mensalidade está pendente de confirmação pelo Mercado Pago.'
                  : 'Nenhum valor foi cobrado pelo teste.'}
          </p>
          <a className="gx-trial__primary" href="/#contato">
            Falar com a equipe
          </a>
        </>
      )}
      {receipt && (
        <p>
          Protocolo <strong>{receipt.requestId}</strong>
        </p>
      )}
      {status && proof && !status.adminPath && status.refundStatus !== 'REFUNDED' && (
        <div className="gx-trial__actions">
          <button type="button" disabled={busy} onClick={() => void run(() => refresh(proof))}>
            {busy ? 'Consultando…' : 'Atualizar situação'}
          </button>
        </div>
      )}
      {!status && (
        <>
          <p>
            {challenge ? (
              <>
                Enviamos um código de seis dígitos para <strong>{email}</strong>. Ele vale por{' '}
                {challenge.expiresInMinutes} minutos.
              </>
            ) : (
              'Informe o e-mail usado no cadastro para consultar o resultado com segurança.'
            )}
          </p>
          <form onSubmit={submit}>
            <fieldset className="gx-trial__fields" disabled={busy}>
              {challenge ? (
                <label>
                  Código do e-mail
                  <input
                    name="code"
                    autoComplete="one-time-code"
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    required
                  />
                </label>
              ) : (
                <label>
                  E-mail do cadastro
                  <input
                    type="email"
                    name="email"
                    defaultValue={email}
                    maxLength={254}
                    autoComplete="email"
                    required
                  />
                </label>
              )}
              <button className="gx-trial__primary">
                {busy ? 'Aguarde…' : challenge ? 'Consultar situação' : 'Receber código por e-mail'}
              </button>
              {challenge && (
                <div className="gx-trial__actions">
                  <button
                    type="button"
                    onClick={() =>
                      void run(async () => setChallenge(await requestTrialCode(email)))
                    }
                  >
                    Reenviar código
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setChallenge(null);
                      setError('');
                    }}
                  >
                    Alterar e-mail
                  </button>
                </div>
              )}
            </fieldset>
          </form>
        </>
      )}
      {error && (
        <p role="alert" className="gx-trial__error">
          {error}
        </p>
      )}
    </>
  );
}

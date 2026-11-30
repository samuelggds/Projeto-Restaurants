import { useRef, useState, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import { CircleCheck, MailCheck } from 'lucide-react';
import {
  checkOpeningStatus,
  checkoutRestaurantOpening,
  submitRestaurantOpening,
  requestTrialCode,
  trialRequestError,
  type OpeningStatus as Status,
  type OpeningReceipt,
  type TrackingProof,
  type TrialChallenge,
} from './trialApi';

type Props = { receipt?: OpeningReceipt; initialProof?: TrackingProof };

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
          ? 'Pague a primeira mensalidade'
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
      {status?.status === 'AWAITING_PAYMENT' && (
        <>
          {status.plan && status.monthlyFee != null && (
            <p>
              <strong>
                {status.plan === 'PREMIUM' ? 'Avançado' : 'Entrada'} ·{' '}
                {status.monthlyFee.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                /mês
              </strong>
            </p>
          )}
          <p>
            Seu cadastro e o cardápio estão salvos. Pague por Pix ou cartão no Mercado Pago. Depois
            da confirmação, volte aqui para solicitar a abertura do sistema.
          </p>
          {proof && (
            <button
              type="button"
              className="gx-trial__primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  window.location.assign(await checkoutRestaurantOpening(proof));
                })
              }
            >
              Pagar mensalidade
            </button>
          )}
        </>
      )}
      {status?.status === 'PAID' && (
        <>
          <p>
            A primeira mensalidade foi confirmada. Envie agora o cadastro para análise da equipe
            GastroNexa.
          </p>
          {proof && (
            <button
              type="button"
              className="gx-trial__primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  setStatus(await submitRestaurantOpening(proof));
                })
              }
            >
              Solicitar abertura do sistema
            </button>
          )}
        </>
      )}
      {status?.status === 'PENDING' && (
        <>
          <p>
            Seu pedido de abertura está em análise pela equipe GastroNexa. A assinatura começa após
            a aprovação.
          </p>
        </>
      )}
      {status?.status === 'APPROVED' && (
        <>
          <p>
            Seu restaurante já tem acesso à GastroNexa. Entre com o e-mail e a senha do cadastro
            para configurar a loja e começar a vender.
          </p>
          {status.adminPath ? (
            <a className="gx-trial__primary" href={status.adminPath}>
              Acessar meu painel
            </a>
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
                : 'O estorno integral da primeira mensalidade está pendente de confirmação pelo Mercado Pago.'}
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

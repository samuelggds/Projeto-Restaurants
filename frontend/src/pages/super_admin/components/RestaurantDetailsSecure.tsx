import { useRef, useState } from 'react';
import type { PlatformPlan, RestaurantTenant, SuperAdminActions } from '../types';
import {
  formatCurrency,
  formatDate,
  requestErrorMessage,
  statusTone,
  tenantLabels,
} from '../domain/superAdminDomain';
import * as S from '../SuperAdmin.styles';
import { ConfirmAction, Empty, Modal } from './Shared';
import { SubscriptionDialog } from './ActionDialogs';

export function RestaurantDetailsSecure({
  restaurant,
  plans,
  actions,
  onClose,
  notify,
}: {
  restaurant: RestaurantTenant;
  plans: PlatformPlan[];
  actions: SuperAdminActions;
  onClose: () => void;
  notify: (message: string, error?: boolean) => void;
}) {
  const [confirmAccess, setConfirmAccess] = useState(false);
  const [temporaryAccessOpen, setTemporaryAccessOpen] = useState(false);
  const [temporaryDays, setTemporaryDays] = useState<1 | 3 | 7>(3);
  const [temporaryReason, setTemporaryReason] = useState('');
  const [temporarySaving, setTemporarySaving] = useState(false);
  const [temporaryError, setTemporaryError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmGeneratePortal, setConfirmGeneratePortal] = useState(false);
  const [confirmRevokePortal, setConfirmRevokePortal] = useState(false);
  const [editingSubscription, setEditingSubscription] = useState(false);
  const [generatedLink, setGeneratedLink] = useState<string | null>(null);
  const generationInFlight = useRef(false);
  const [generatingLink, setGeneratingLink] = useState(false);
  const [portalError, setPortalError] = useState('');

  const generatePortalLink = async () => {
    if (generationInFlight.current) return;
    generationInFlight.current = true;
    setConfirmGeneratePortal(false);
    setGeneratingLink(true);
    setPortalError('');
    try {
      const result = await actions.rotateAdminPortalKey(restaurant.id);
      const url = `${window.location.origin}/${encodeURIComponent(result.slug)}/admin/${encodeURIComponent(result.key)}`;
      setGeneratedLink(url);
      try {
        await navigator.clipboard.writeText(url);
        notify('Novo link administrativo gerado e copiado.');
      } catch {
        notify('Novo link administrativo gerado. Copie e envie por um canal seguro.');
      }
    } catch (error) {
      setPortalError(requestErrorMessage(error, 'Não foi possível gerar o link administrativo.'));
    } finally {
      generationInFlight.current = false;
      setGeneratingLink(false);
    }
  };

  const copyGeneratedLink = async () => {
    if (!generatedLink) return;
    try {
      await navigator.clipboard.writeText(generatedLink);
      notify('Link administrativo copiado.');
    } catch {
      setPortalError('Não foi possível copiar automaticamente. Selecione o link e copie manualmente.');
    }
  };

  return (
    <>
      <Modal
        drawer
        title={restaurant.name}
        description={`Tenant #${restaurant.id} • /${restaurant.slug}`}
        onClose={onClose}
        footer={<S.Button onClick={onClose}>Fechar</S.Button>}
      >
        <S.DetailGrid>
          <div>
            <dt>Status operacional</dt>
            <dd>
              <S.Badge $tone={statusTone(restaurant.status)}>
                {tenantLabels[restaurant.status]}
              </S.Badge>
            </dd>
          </div>
          <div>
            <dt>Acesso</dt>
            <dd>{restaurant.active ? 'Liberado' : 'Bloqueado'}</dd>
          </div>
          {!restaurant.active ? (
            <div>
              <dt>Origem do bloqueio</dt>
              <dd>
                {restaurant.accessBlockReason === 'BILLING'
                  ? 'Inadimplência detectada automaticamente'
                  : 'Suspensão manual da plataforma'}
              </dd>
            </div>
          ) : null}
          <div>
            <dt>E-mail</dt>
            <dd>{restaurant.email || 'Não informado'}</dd>
          </div>
          <div>
            <dt>Telefone</dt>
            <dd>{restaurant.phone || 'Não informado'}</dd>
          </div>
          <div>
            <dt>Cadastrado em</dt>
            <dd>{formatDate(restaurant.createdAt, true)}</dd>
          </div>
          <div>
            <dt>Último acesso</dt>
            <dd>{formatDate(restaurant.lastAccessAt, true)}</dd>
          </div>
          <div>
            <dt>Plano atual</dt>
            <dd>{restaurant.subscription?.planCode || 'Sem assinatura'}</dd>
          </div>
          <div>
            <dt>Mensalidade</dt>
            <dd>{formatCurrency(restaurant.monthlyFee)}</dd>
          </div>
          <div>
            <dt>Próxima cobrança</dt>
            <dd>{formatDate(restaurant.nextBillingAt)}</dd>
          </div>
          <div>
            <dt>{restaurant.billingGraceSource === 'ESTIMATED' ? 'Fim previsto da tolerância' : 'Fim da tolerância de pagamento'}</dt>
            <dd>{formatDate(restaurant.billingGraceEndsAt, true)}</dd>
            <small style={{ display: 'block', marginTop: 7, fontSize: 11, lineHeight: 1.5, color: 'var(--muted)' }}>
              {restaurant.billingGraceSource === 'OPEN_INVOICE'
                ? 'Calculado pela fatura em aberto mais antiga, com 5 dias úteis após o vencimento.'
                : restaurant.billingGraceSource === 'ESTIMATED'
                  ? 'Previsão baseada no ciclo da assinatura. A emissão da fatura ainda não está confirmada.'
                  : 'Não há vencimento disponível para calcular a tolerância.'}
            </small>
          </div>
          <div>
            <dt>Liberação temporária</dt>
            <dd>{restaurant.billingTemporaryAccessUntil
              ? formatDate(restaurant.billingTemporaryAccessUntil, true)
              : 'Nenhuma autorização ativa'}</dd>
            <small>Acesso excepcional até a data indicada, sujeito à situação financeira e sem quitação de faturas.</small>
          </div>
          <div>
            <dt>Volume de pedidos no mês</dt>
            <dd>{formatCurrency(restaurant.monthlyOrderRevenue)}</dd>
          </div>
        </S.DetailGrid>

        <S.Card>
          <S.SectionHeading>
            <div>
              <h2>Administrador principal</h2>
              <p>Responsável com acesso administrativo ao restaurante.</p>
            </div>
          </S.SectionHeading>
          {restaurant.primaryAdmin ? (
            <S.DetailGrid>
              <div>
                <dt>Nome</dt>
                <dd>{restaurant.primaryAdmin.name}</dd>
              </div>
              <div>
                <dt>E-mail</dt>
                <dd>{restaurant.primaryAdmin.email}</dd>
              </div>
            </S.DetailGrid>
          ) : (
            <Empty
              title="Sem administrador"
              description="Crie um administrador na aba Administradores."
            />
          )}
        </S.Card>

        <S.Card>
          <S.SectionHeading>
            <div>
              <h2>Link administrativo privado</h2>
              <p>
                O proprietário pode guardar o mesmo link e usá-lo em outros aparelhos para entrar
                no painel deste restaurante. O link permanece válido até ser substituído ou revogado.
              </p>
            </div>
          </S.SectionHeading>

          {generatedLink ? (
            <S.Fields>
              <label className="wide">
                Link privado do restaurante
                <input value={generatedLink} readOnly autoComplete="off" />
              </label>
              <div className="wide">
                <small>
                  Copie e guarde este endereço antes de fechar esta janela.
                </small>
              </div>
            </S.Fields>
          ) : (
            <S.InlineAlert $tone="info">
              Se você já enviou o link, o proprietário pode continuar usando o endereço que recebeu.
              Gerar outro substitui o link anterior.
            </S.InlineAlert>
          )}

          {portalError ? (
            <S.InlineAlert $tone="error" role="alert">
              {portalError}
            </S.InlineAlert>
          ) : null}

          <S.ActionGroup>
            {generatedLink ? <S.Button $variant="primary" disabled={generatingLink} onClick={() => void copyGeneratedLink()}>Copiar link</S.Button> : null}
            <S.Button disabled={generatingLink} onClick={() => setConfirmGeneratePortal(true)}>
              {generatingLink ? 'Gerando…' : 'Gerar novo link'}
            </S.Button>
            <S.Button $variant="danger" disabled={generatingLink} onClick={() => setConfirmRevokePortal(true)}>
              Revogar link
            </S.Button>
          </S.ActionGroup>
        </S.Card>

        <S.ActionGroup>
          <S.Button $variant="primary" onClick={() => setEditingSubscription(true)}>
            Editar assinatura
          </S.Button>
          <S.Button
            $variant={restaurant.active ? 'danger' : 'quiet'}
            onClick={() => setConfirmAccess(true)}
          >
            {restaurant.active ? 'Bloquear acesso' : 'Liberar acesso'}
          </S.Button>
          <S.Button onClick={() => { setTemporaryError(''); setTemporaryAccessOpen(true); }}>
            Autorizar liberação temporária
          </S.Button>
          <S.Button $variant="danger" onClick={() => setConfirmDelete(true)}>
            Excluir restaurante
          </S.Button>
        </S.ActionGroup>
      </Modal>

      {temporaryAccessOpen ? (
        <Modal
          title="Autorizar liberação temporária"
          description="Exceção comercial: a fatura permanece pendente. Ao expirar, a regra de bloqueio financeiro volta a ser aplicada."
          onClose={() => setTemporaryAccessOpen(false)}
          footer={
            <>
              <S.Button onClick={() => setTemporaryAccessOpen(false)}>Cancelar</S.Button>
              <S.Button
                $variant="primary"
                disabled={temporarySaving || temporaryReason.trim().length < 8}
                onClick={() => {
                  setTemporarySaving(true);
                  setTemporaryError('');
                  void actions.updateRestaurantAccess(restaurant.id, {
                    active: true,
                    reason: temporaryReason.trim(),
                    temporaryAccessDays: temporaryDays,
                  }).then(() => {
                    setTemporaryAccessOpen(false);
                    notify('Autorização temporária registrada. A fatura continua pendente.');
                  }).catch((error: unknown) => {
                    setTemporaryError(requestErrorMessage(error, 'Não foi possível autorizar o acesso.'));
                  }).finally(() => setTemporarySaving(false));
                }}
              >
                {temporarySaving ? 'Autorizando…' : 'Autorizar temporariamente'}
              </S.Button>
            </>
          }
        >
          <S.Fields>
            <label>
              Duração
              <select
                aria-label="Duração da autorização temporária"
                value={temporaryDays}
                onChange={(event) => setTemporaryDays(Number(event.target.value) as 1 | 3 | 7)}
              >
                <option value={1}>1 dia</option>
                <option value={3}>3 dias</option>
                <option value={7}>7 dias</option>
              </select>
            </label>
            <label className="wide">
              Justificativa obrigatória
              <textarea
                value={temporaryReason}
                onChange={(event) => setTemporaryReason(event.target.value)}
                placeholder="Explique o motivo da exceção comercial"
              />
            </label>
          </S.Fields>
          {temporaryError ? <S.InlineAlert $tone="error" role="alert">{temporaryError}</S.InlineAlert> : null}
        </Modal>
      ) : null}

      {confirmAccess ? (
        <ConfirmAction
          title={restaurant.active ? 'Bloquear restaurante' : 'Liberar restaurante'}
          description={
            restaurant.active
              ? 'O restaurante e seus usuários perderão o acesso operacional. A ação será auditada.'
              : 'O acesso operacional será restabelecido imediatamente.'
          }
          confirmLabel={restaurant.active ? 'Bloquear acesso' : 'Liberar acesso'}
          danger={restaurant.active}
          onClose={() => setConfirmAccess(false)}
          onConfirm={async (reason) => {
            await actions.updateRestaurantAccess(restaurant.id, {
              active: !restaurant.active,
              reason,
            });
            notify('Acesso do restaurante atualizado.');
          }}
        />
      ) : null}

      {confirmDelete ? (
        <ConfirmAction
          title="Excluir restaurante permanentemente"
          description={`Esta ação remove ${restaurant.name} e não pode ser desfeita. Restaurantes com pedidos ou faturas registrados não podem ser excluídos para preservar o histórico operacional e financeiro.`}
          confirmLabel="Excluir restaurante"
          danger
          onClose={() => setConfirmDelete(false)}
          onConfirm={async (reason) => {
            await actions.deleteRestaurant(restaurant.id, { reason });
            onClose();
            notify('Restaurante excluído permanentemente.');
          }}
        />
      ) : null}

      {confirmGeneratePortal ? (
        <Modal
          title="Gerar novo link administrativo?"
          onClose={() => setConfirmGeneratePortal(false)}
          footer={<>
            <S.Button onClick={() => setConfirmGeneratePortal(false)}>Cancelar</S.Button>
            <S.Button $variant="danger" onClick={() => void generatePortalLink()}>Confirmar novo link</S.Button>
          </>}
        >
          <p>O novo link será exclusivo de <strong>{restaurant.name}</strong>. Se já houver um link,
            ele deixará de funcionar imediatamente em todos os aparelhos. Envie o novo endereço ao proprietário.</p>
        </Modal>
      ) : null}

      {confirmRevokePortal ? (
        <ConfirmAction
          title="Revogar link administrativo"
          description="O link privado atual e as autorizações de entrada associadas a ele deixarão de funcionar imediatamente em todos os aparelhos."
          confirmLabel="Revogar link"
          danger
          onClose={() => setConfirmRevokePortal(false)}
          onConfirm={async () => {
            await actions.revokeAdminPortalKey(restaurant.id);
            setGeneratedLink(null);
            setConfirmRevokePortal(false);
            notify('Link administrativo revogado.');
          }}
        />
      ) : null}

      {editingSubscription ? (
        <SubscriptionDialog
          restaurant={restaurant}
          plans={plans}
          actions={actions}
          onClose={() => setEditingSubscription(false)}
          notify={notify}
        />
      ) : null}
    </>
  );
}

import { drainRestaurantWhatsappAiTransport } from '../modules/restaurantWhatsappAi/services/RestaurantWhatsappAiTransportService.js';
import billingJob from '../modules/billing/jobs/BillingJob.js';
import auditRetentionJob from '../modules/audit/jobs/AuditRetentionJob.js';
import reconcileMercadoPagoInvoicesService from '../modules/billing/services/ReconcileMercadoPagoInvoicesService.js';
import reconcileRecurringCardBillingService from '../modules/billing/services/ReconcileRecurringCardBillingService.js';
import loyaltyRedemptionExpirationJob from '../modules/coupon/jobs/LoyaltyRedemptionExpirationJob.js';
import deliveryLocationCleanupJob from '../modules/orders/jobs/DeliveryLocationCleanupJob.js';
import { reconcileWhatsappPixBatch } from '../modules/restaurantWhatsappAi/services/RestaurantWhatsappAiPixReconciliationService.js';
import orderPixPaymentExpirationJob from '../modules/orders/jobs/OrderPixPaymentExpirationJob.js';
import orderPendingPixPaymentReconciliationJob from '../modules/orders/jobs/OrderPendingPixPaymentReconciliationJob.js';
import orderCapacityQueueJob from '../modules/orders/jobs/OrderCapacityQueueJob.js';
import tablePaymentReservationExpirationJob from '../modules/tableAccount/jobs/TablePaymentReservationExpirationJob.js';
import tableReservationNoShowExpirationJob from '../modules/tableReservations/jobs/TableReservationNoShowExpirationJob.js';
import type { JobDefinition } from './JobDefinition.js';
import { drainNotificationOutbox } from '../services/notificationOutbox.js';
import { deliverSalesLeadEmails } from '../modules/salesLeads/services/SalesLeadEmailOutboxService.js';
import { drainCommercialWhatsapp } from '../modules/salesLeads/services/CommercialWhatsappService.js';
import { drainAiImageJobs } from '../modules/aiSupport/services/AiImageBatchJobService.js';
import { cleanExpiredTrialMenuImages } from '../modules/restaurants/services/trialSignupMenuStore.js';
import { drainSignupRefunds } from '../modules/restaurants/services/signupPaymentService.js';
import { queueDueInvoiceWhatsapp } from '../modules/restaurants/services/ownerWhatsappNotifications.js';

type Environment = Record<string, string | undefined>;

const MINIMUM_INTERVAL_MS = 10_000;

function boundedInteger(
  env: Environment,
  name: string,
  fallback: number,
  minimum: number,
  maximum: number,
) {
  const value = Number(env[name] || fallback);
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${name} deve ser um inteiro entre ${minimum} e ${maximum}.`);
  }
  return value;
}

export function createJobDefinitions(env: Environment = process.env): JobDefinition[] {
  const timezone = String(env.JOBS_TIMEZONE || 'America/Sao_Paulo').trim();
  if (!timezone) throw new Error('JOBS_TIMEZONE não pode ser vazio.');

  const tablePaymentIntervalMs = boundedInteger(
    env,
    'TABLE_PAYMENT_EXPIRATION_INTERVAL_MS',
    60_000,
    MINIMUM_INTERVAL_MS,
    60 * 60 * 1000,
  );

  return [
    {
      key: 'billing.owner-whatsapp-reminders',
      description: 'Avisos de vencimento para proprietários que autorizaram WhatsApp',
      runtime: 'worker',
      schedule: { kind: 'interval', intervalMs: 5 * 60_000 },
      leaseDurationMs: 120_000,
      successCooldownMs: 4 * 60_000,
      failureBackoffMs: 60_000,
      runOnStart: true,
      execute: queueDueInvoiceWhatsapp,
    },
    {
      key: 'restaurant-signup.refunds',
      description: 'Reembolso da primeira mensalidade em solicitações recusadas',
      runtime: 'worker',
      schedule: { kind: 'interval', intervalMs: 30_000 },
      leaseDurationMs: 120_000,
      successCooldownMs: 15_000,
      failureBackoffMs: 30_000,
      runOnStart: true,
      execute: drainSignupRefunds,
    },
    {
      key: 'restaurant-trials.menu-image-cleanup',
      description: 'Remoção das fotos de cadastros expirados',
      runtime: 'worker',
      schedule: { kind: 'interval', intervalMs: 15 * 60_000 },
      leaseDurationMs: 60_000,
      successCooldownMs: 10 * 60_000,
      failureBackoffMs: 60_000,
      runOnStart: true,
      execute: cleanExpiredTrialMenuImages,
    },
    {
      key: 'sales-leads.whatsapp-delivery',
      description: 'Entrega recuperável do WhatsApp comercial da GastroNexa',
      runtime: 'worker',
      schedule: { kind: 'interval', intervalMs: 15_000 },
      leaseDurationMs: 120_000,
      successCooldownMs: 5_000,
      failureBackoffMs: 15_000,
      runOnStart: true,
      execute: () => drainCommercialWhatsapp(),
    },
    {
      key: 'sales-leads.email-delivery',
      description: 'Envio recuperável de contatos comerciais para a equipe GastroNexa',
      runtime: 'worker',
      schedule: { kind: 'interval', intervalMs: 30_000 },
      leaseDurationMs: 300_000,
      successCooldownMs: 10_000,
      failureBackoffMs: 30_000,
      runOnStart: true,
      execute: () => deliverSalesLeadEmails(),
    },
    {
      key: 'notifications.delivery',
      description: 'Entrega recuperável de avisos por WhatsApp',
      runtime: 'worker',
      schedule: { kind: 'interval', intervalMs: 10_000 },
      leaseDurationMs: 120_000,
      successCooldownMs: 5_000,
      failureBackoffMs: 10_000,
      runOnStart: true,
      execute: () => drainNotificationOutbox(),
    },
    {
      key: 'restaurant-whatsapp-ai.transport',
      description: 'Recebimento e resposta isolada da IA de WhatsApp',
      runtime: 'worker',
      schedule: { kind: 'interval', intervalMs: 10_000 },
      leaseDurationMs: 240_000,
      successCooldownMs: 5_000,
      failureBackoffMs: 10_000,
      runOnStart: true,
      execute: () => drainRestaurantWhatsappAiTransport(),
    },
    {
      key: 'ai.product-image-batches',
      description: 'Processamento persistente e recuperável de imagens de produtos por IA',
      runtime: 'worker',
      schedule: { kind: 'interval', intervalMs: 10_000 },
      leaseDurationMs: 5 * 60 * 1000,
      successCooldownMs: 5_000,
      failureBackoffMs: 20_000,
      runOnStart: true,
      execute: () => drainAiImageJobs(),
    },
    {
      key: 'audit.retention-cleanup',
      description: 'Remocao em lotes de logs de auditoria alem da retencao configurada',
      runtime: 'worker',
      schedule: { kind: 'cron', expression: '15 4 * * *', timezone },
      leaseDurationMs: 30 * 60 * 1000,
      successCooldownMs: 20 * 60 * 60 * 1000,
      failureBackoffMs: 60 * 60 * 1000,
      execute: () => auditRetentionJob.execute(),
    },
    {
      key: 'billing.daily',
      description: 'Geração de faturas, renovação e bloqueios de inadimplência',
      runtime: 'worker',
      schedule: { kind: 'cron', expression: '0 0 * * *', timezone },
      leaseDurationMs: 30 * 60 * 1000,
      successCooldownMs: 20 * 60 * 60 * 1000,
      failureBackoffMs: 30 * 60 * 1000,
      runOnStart: true,
      execute: () => billingJob.execute(),
    },
    {
      key: 'billing.mercado-pago-reconciliation',
      description: 'Reconciliação automática de faturas Mercado Pago',
      runtime: 'worker',
      schedule: {
        kind: 'cron',
        expression: String(env.BILLING_MP_RECONCILE_CRON || '*/5 * * * *').trim(),
        timezone,
      },
      leaseDurationMs: 10 * 60 * 1000,
      successCooldownMs: 4 * 60 * 1000,
      failureBackoffMs: 60 * 1000,
      runOnStart: true,
      execute: () => reconcileMercadoPagoInvoicesService.execute(),
    },
    {
      key: 'billing.recurring-card-reconciliation',
      description: 'Conciliação de mensalidades recorrentes no cartão',
      runtime: 'worker',
      schedule: {
        kind: 'cron',
        expression: String(env.BILLING_CARD_RECONCILE_CRON || '*/5 * * * *').trim(),
        timezone,
      },
      leaseDurationMs: 10 * 60 * 1000,
      successCooldownMs: 4 * 60 * 1000,
      failureBackoffMs: 60 * 1000,
      runOnStart: true,
      execute: () => reconcileRecurringCardBillingService.execute(),
    },
    {
      key: 'coupon.loyalty-redemption-expiration',
      description: 'Expiração de resgates de fidelidade não utilizados',
      runtime: 'worker',
      schedule: {
        kind: 'cron',
        expression: String(env.LOYALTY_REDEMPTION_EXPIRATION_CRON || '*/5 * * * *').trim(),
        timezone,
      },
      leaseDurationMs: 5 * 60 * 1000,
      successCooldownMs: 4 * 60 * 1000,
      failureBackoffMs: 60 * 1000,
      execute: () => loyaltyRedemptionExpirationJob.execute(),
    },
    {
      key: 'orders.delivery-location-cleanup',
      description: 'Remoção de localizações de entrega além da retenção',
      runtime: 'worker',
      schedule: { kind: 'cron', expression: '30 3 * * *', timezone },
      leaseDurationMs: 30 * 60 * 1000,
      successCooldownMs: 20 * 60 * 60 * 1000,
      failureBackoffMs: 60 * 60 * 1000,
      execute: () => deliveryLocationCleanupJob.execute(),
    },
    {
      key: 'orders.capacity-queue',
      description: 'Liberação FIFO de pedidos aguardando vaga operacional',
      runtime: 'worker',
      schedule: { kind: 'interval', intervalMs: 10_000 },
      leaseDurationMs: 30_000,
      successCooldownMs: 5_000,
      failureBackoffMs: 10_000,
      runOnStart: true,
      execute: () => orderCapacityQueueJob.execute(),
    },
    {
      key: 'orders.pending-pix-payment-reconciliation',
      description: 'Conciliação automática de Pix ativos pela cobrança original',
      runtime: 'worker',
      schedule: { kind: 'interval', intervalMs: 60_000 },
      leaseDurationMs: 2 * 60 * 1000,
      successCooldownMs: 50_000,
      failureBackoffMs: 30_000,
      runOnStart: true,
      execute: () => orderPendingPixPaymentReconciliationJob.execute(),
    },
    {
      key: 'orders.whatsapp-pix-reconciliation',
      description: 'Conciliação segura de tentativas Pix do WhatsApp',
      runtime: 'worker',
      schedule: { kind: 'interval', intervalMs: 60_000 },
      leaseDurationMs: 120_000,
      successCooldownMs: 50_000,
      failureBackoffMs: 30_000,
      execute: () => reconcileWhatsappPixBatch(),
    },
    {
      key: 'orders.pix-payment-expiration',
      description: 'Expiração segura de pedidos Pix online não pagos',
      runtime: 'worker',
      schedule: { kind: 'interval', intervalMs: 60_000 },
      leaseDurationMs: 2 * 60 * 1000,
      successCooldownMs: 50_000,
      failureBackoffMs: 30_000,
      runOnStart: true,
      execute: () => orderPixPaymentExpirationJob.execute(),
    },
    {
      key: 'table-reservations.no-show-expiration',
      description: 'Marca ausência somente depois da tolerância, sem alterar mesas em atendimento',
      runtime: 'api',
      schedule: { kind: 'interval', intervalMs: 60_000 },
      leaseDurationMs: 3 * 60 * 1000,
      successCooldownMs: 50_000,
      failureBackoffMs: 30_000,
      runOnStart: true,
      execute: () => tableReservationNoShowExpirationJob.execute(),
    },
    {
      key: 'table-account.payment-expiration',
      description: 'Expiração de reservas de pagamento de mesa',
      runtime: 'api',
      schedule: { kind: 'interval', intervalMs: tablePaymentIntervalMs },
      leaseDurationMs: 5 * 60 * 1000,
      successCooldownMs: Math.max(MINIMUM_INTERVAL_MS, tablePaymentIntervalMs - 5_000),
      failureBackoffMs: Math.max(MINIMUM_INTERVAL_MS, Math.floor(tablePaymentIntervalMs / 2)),
      runOnStart: true,
      execute: () => tablePaymentReservationExpirationJob.execute(),
    },
  ];
}

import { Prisma } from '@prisma/client';
import prisma from '../../../config/prisma.js';
import { normalizedBrazilPhoneSchema } from '../../../validators/PhoneValidator.js';

export const ownerWhatsappKinds = ['RESTAURANT_OPENED', 'MONTHLY_INVOICE_DUE'] as const;
type NoticeKind = typeof ownerWhatsappKinds[number];
type QueueDb = Pick<Prisma.TransactionClient, 'salesLeadWhatsappConversation' | 'salesLeadWhatsappOutbox'>;

export function isOwnerWhatsappKind(kind: string): kind is NoticeKind {
  return ownerWhatsappKinds.some(value => value === kind);
}

const noticeLabels: Record<NoticeKind, string> = {
  RESTAURANT_OPENED: 'Abertura do restaurante aprovada.',
  MONTHLY_INVOICE_DUE: 'Lembrete de vencimento da mensalidade.',
};

export async function queueOwnerWhatsapp(db: QueueDb, kind: NoticeKind, reference: string, whatsapp: string) {
  const parsed = normalizedBrazilPhoneSchema.safeParse(whatsapp);
  if (!parsed.success) return;
  const phone = '55' + parsed.data;
  const conversation = await db.salesLeadWhatsappConversation.upsert({
    where: { phone }, create: { phone }, update: { phone }, select: { id: true },
  });
  await db.salesLeadWhatsappOutbox.createMany({
    data: [{ conversationId: conversation.id, kind, deduplicationKey: kind + ':' + reference, body: noticeLabels[kind] }],
    skipDuplicates: true,
  });
}

// The enrollment contact belongs to the verified account. A storefront's public ordering
// number may instead belong to a cashier or an agency and must never receive owner notices.
const activeOwner = Prisma.sql`
  JOIN "Restaurant" r ON r.id = s."restaurantId" AND LOWER(r.email) = LOWER(s.email)
  JOIN "User" u ON u."restaurantId" = r.id AND LOWER(u.email) = LOWER(s.email)
    AND u.role = 'ADMIN' AND u.active
`;
const consented = Prisma.sql`s.status = 'APPROVED' AND s."whatsappConsentAt" IS NOT NULL`;
const outstanding = Prisma.sql`
  i.status IN ('PENDENTE','ATRASADO') AND i."paidAt" IS NULL AND i."dueDate" <= CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
  AND EXISTS (SELECT 1 FROM "Subscription" sub WHERE sub."restaurantId" = i."restaurantId"
    AND sub.status IN ('ATIVA','EXPIRADA')
    AND (sub."trialEndsAt" IS NULL OR sub."trialEndsAt" <= CURRENT_TIMESTAMP AT TIME ZONE 'UTC'))
`;

export async function queueDueInvoiceWhatsapp() {
  const rows = await prisma.$queryRaw<{ id: number; whatsapp: string }[]>`
    SELECT i.id, s.whatsapp FROM "Invoice" i
    JOIN "RestaurantSignupRequest" s ON s."restaurantId" = i."restaurantId"
    ${activeOwner}
    WHERE ${consented} AND ${outstanding}
      AND NOT EXISTS (SELECT 1 FROM "SalesLeadWhatsappOutbox" o WHERE o."deduplicationKey" = 'MONTHLY_INVOICE_DUE:' || i.id::text)
    ORDER BY i."dueDate", i.id LIMIT 100`;
  for (const row of rows) {
    await queueOwnerWhatsapp(prisma, 'MONTHLY_INVOICE_DUE', String(row.id), row.whatsapp);
  }
}

export function ownerWhatsappText(kind: NoticeKind, slug: string, site = process.env.FRONTEND_URL) {
  // All links originate from platform configuration. The private admin URL is issued
  // exclusively by the authenticated tracking page after email verification.
  if (!site) throw new Error('FRONTEND_URL ausente para avisos de WhatsApp.');
  const origin = new URL(site);
  if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password ||
      (process.env.NODE_ENV === 'production' && origin.protocol !== 'https:')) {
    throw new Error('FRONTEND_URL inválida para avisos de WhatsApp.');
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(slug)) throw new Error('Endereço de restaurante inválido.');
  const tracking = new URL('/ativar/restaurante?acompanhar=1', origin).href;
  if (kind === 'MONTHLY_INVOICE_DUE') {
    return 'GastroNexa · Sua mensalidade chegou ao vencimento e consta em aberto. Para consultar a fatura, confirme seu e-mail e abra o painel do restaurante em ' + tracking;
  }
  return [
    '🎉 *Seu restaurante foi aprovado!* Boas-vindas à GastroNexa!',
    '🍽️ *Cardápio digital*\nCompartilhe com seus clientes para receber pedidos.\n' + new URL('/' + slug, origin).href,
    '👥 *Entrada da equipe*\nEnvie este link a quem trabalha com você.\n' + new URL('/' + slug + '/team', origin).href,
    '🔐 *Painel do proprietário*\nConfirme o e-mail do cadastro para acessar seu painel.\n' + tracking,
  ].join('\n\n');
}

export async function currentOwnerWhatsappText(kind: NoticeKind, deduplicationKey: string, destination: string) {
  if (!deduplicationKey.startsWith(kind + ':')) return null;
  const reference = deduplicationKey.slice(kind.length + 1);
  let resource: Prisma.Sql;
  if (kind === 'RESTAURANT_OPENED') {
    if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/iu.test(reference)) return null;
    resource = Prisma.sql`s.id = ${reference}::uuid`;
  } else {
    if (!/^[1-9]\d{0,9}$/u.test(reference)) return null;
    resource = Prisma.sql`EXISTS (SELECT 1 FROM "Invoice" i WHERE i.id = ${Number(reference)} AND i."restaurantId" = r.id AND ${outstanding})`;
  }
  const [row] = await prisma.$queryRaw<{ slug: string; whatsapp: string }[]>`
    SELECT r.slug, s.whatsapp FROM "RestaurantSignupRequest" s ${activeOwner}
    WHERE ${consented} AND ${resource} LIMIT 1`;
  const phone = normalizedBrazilPhoneSchema.safeParse(row?.whatsapp);
  if (!row || !phone.success || '55' + phone.data !== destination) return null;
  return ownerWhatsappText(kind, row.slug);
}

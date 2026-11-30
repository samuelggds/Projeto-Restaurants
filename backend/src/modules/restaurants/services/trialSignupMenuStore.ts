import { createHash, randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import prisma from '../../../config/prisma.js';
import { setTenantDbContext } from '../../../database/tenantDbContext.js';
import { TrialSignupError } from './trialSignupCredentials.js';

export const menuProductFields = {
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1000),
  category: z.string().trim().min(1).max(120),
};
export const MAX_SIGNUP_MENU_ITEMS = 100;
export const reviewedTrialItemsSchema = z.array(z.strictObject({
  ...menuProductFields,
  price: z.number().positive().max(100000).multipleOf(0.01),
  imageId: z.uuid().nullish(),
})).min(1).max(MAX_SIGNUP_MENU_ITEMS);
export type ReviewedTrialMenu = { ownerKey: string; items: z.infer<typeof reviewedTrialItemsSchema>; requestId?: string };

export async function retainRequestedMenuImages(tx: Prisma.TransactionClient, requestId: string, menu: ReviewedTrialMenu) {
  const ids = [...new Set(menu.items.flatMap((item) => item.imageId ? [item.imageId] : []))];
  if (ids.length) {
    const updated = await tx.trialSignupMenuAsset.updateMany({
      where: { id: { in: ids }, ownerKey: menu.ownerKey, requestId: null, image: { not: null }, expiresAt: { gt: new Date() } },
      data: { requestId },
    });
    if (updated.count !== ids.length) throw new TrialSignupError(409, 'Uma foto expirou ou não pertence a este cadastro. Confira as fotos selecionadas.', 'TRIAL_MENU_IMAGE_UNAVAILABLE');
  }
  await tx.trialSignupMenuAsset.deleteMany({ where: { ownerKey: menu.ownerKey, requestId: null } });
}

// Fixed 24h windows survive restarts and new OTPs. Every provider attempt counts,
// including an ambiguous timeout. The transaction rolls both counters back on denial.
export async function reserveTrialMenuOperation(tx: Prisma.TransactionClient, ownerKey: string, operation: 'read' | 'generate') {
  const limits = operation === 'read' ? { owner: 6, platform: 240 } : { owner: MAX_SIGNUP_MENU_ITEMS, platform: 120 };
  for (const [scope, limit] of [[ownerKey, limits.owner], ['global', limits.platform]] as const) {
    const key = `trialmenu:${operation}:${scope}`;
    const rows = await tx.$queryRaw<{ totalHits: number }[]>`
      INSERT INTO "RuntimeRateLimit" ("key", "totalHits", "resetTime")
      VALUES (${key}, 1, clock_timestamp() + interval '24 hours')
      ON CONFLICT ("key") DO UPDATE SET
        "totalHits" = CASE WHEN "RuntimeRateLimit"."resetTime" <= clock_timestamp() THEN 1 ELSE "RuntimeRateLimit"."totalHits" + 1 END,
        "resetTime" = CASE WHEN "RuntimeRateLimit"."resetTime" <= clock_timestamp() THEN clock_timestamp() + interval '24 hours' ELSE "RuntimeRateLimit"."resetTime" END
      WHERE "RuntimeRateLimit"."resetTime" <= clock_timestamp() OR "RuntimeRateLimit"."totalHits" < ${limit}
      RETURNING "totalHits"`;
    if (!rows.length) throw new TrialSignupError(429, 'O limite diário desta função de IA foi atingido. Você pode revisar seus produtos e continuar o cadastro.', 'TRIAL_MENU_QUOTA');
  }
}

export const trialMenuStore = {
  async storeExtractedImages(ownerKey: string, images: (string | null)[]) {
    const records = images.map((image) => image ? { id: randomUUID(), image } : null);
    const present = records.filter((record) => record !== null);
    if (present.length) await prisma.$executeRaw(Prisma.sql`
      INSERT INTO "TrialSignupMenuAsset" ("id", "ownerKey", "image", "expiresAt")
      VALUES ${Prisma.join(present.map(({ id, image }) => Prisma.sql`(${id}::uuid, ${ownerKey}, ${image}, now() + interval '2 hours')`))}`);
    return records.map((record) => record?.id ?? null);
  },

  async startGeneration(ownerKey: string, name: string, description: string) {
    const fingerprint = createHash('sha256').update(JSON.stringify([name, description])).digest('hex');
    return prisma.$transaction(async (tx) => {
      const imageId = randomUUID();
      // Reclaim expired entries even if the cleanup worker hasn't run yet.
      const inserted = await tx.$executeRaw`
        INSERT INTO "TrialSignupMenuAsset" ("id", "ownerKey", "fingerprint", "expiresAt")
        VALUES (${imageId}::uuid, ${ownerKey}, ${fingerprint}, now() + interval '2 hours')
        ON CONFLICT ("ownerKey", "fingerprint") DO UPDATE SET
          "id" = EXCLUDED."id", "image" = NULL, "expiresAt" = EXCLUDED."expiresAt"
        WHERE "TrialSignupMenuAsset"."requestId" IS NULL AND "TrialSignupMenuAsset"."expiresAt" <= now()`;
      if (inserted) {
        await reserveTrialMenuOperation(tx, ownerKey, 'generate');
        return { imageId, image: null };
      }
      const [existing] = await tx.$queryRaw<{ id: string; image: string | null }[]>`
        SELECT "id", "image" FROM "TrialSignupMenuAsset" WHERE "ownerKey" = ${ownerKey} AND "fingerprint" = ${fingerprint} AND "requestId" IS NULL`;
      if (!existing?.image) throw new TrialSignupError(409, 'A foto deste produto já está sendo gerada. Aguarde e tente novamente.');
      return { imageId: existing.id, image: existing.image };
    });
  },

  async finishGeneration(ownerKey: string, id: string, image: string) {
    const updated = await prisma.$executeRaw`UPDATE "TrialSignupMenuAsset" SET "image" = ${image}
      WHERE "ownerKey" = ${ownerKey} AND "id" = ${id}::uuid AND "expiresAt" > now()`;
    if (!updated) throw new TrialSignupError(409, 'Esta prévia expirou. Prepare uma nova foto.');
  },

  async abandonGeneration(ownerKey: string, id: string) {
    await prisma.$executeRaw`DELETE FROM "TrialSignupMenuAsset" WHERE "ownerKey" = ${ownerKey} AND "id" = ${id}::uuid AND "image" IS NULL`;
  },
};

export async function saveReviewedTrialMenu(tx: Prisma.TransactionClient, restaurantId: number, menu: ReviewedTrialMenu) {
  await setTenantDbContext(tx, restaurantId);
  const categoryNames = [...new Set(menu.items.map((item) => item.category))];
  const categories = await tx.category.createManyAndReturn({
    data: categoryNames.map((name, sortOrder) => ({ name, sortOrder, restaurantId })),
    select: { name: true, id: true },
  });
  const ids = new Map(categories.map((category) => [category.name, category.id]));
  const products = menu.items.map((item) => ({ ...item, categoryId: ids.get(item.category) }));
  // Copy bytes inside PostgreSQL. Clients only supply opaque IDs; a missing,
  // pending, expired or foreign image rolls back the entire account creation.
  const inserted = await tx.$executeRaw`
    INSERT INTO "Product" ("restaurantId", "categoryId", "name", "description", "price", "image", "saleMode", "updatedAt")
    SELECT ${restaurantId}, p."categoryId", p.name, NULLIF(p.description, ''), p.price, a.image, 'COMPLETE', now()
    FROM jsonb_to_recordset(${JSON.stringify(products)}::jsonb)
      AS p("categoryId" integer, name text, description text, price numeric, "imageId" uuid)
    LEFT JOIN "TrialSignupMenuAsset" a ON a.id = p."imageId" AND
      ${menu.requestId ? Prisma.sql`a."requestId" = ${menu.requestId}::uuid` :
        Prisma.sql`a."requestId" IS NULL AND a."ownerKey" = ${menu.ownerKey} AND a."expiresAt" > now()`}
    WHERE p."imageId" IS NULL OR a.image IS NOT NULL`;
  if (inserted !== products.length) throw new TrialSignupError(409, 'Uma das fotos selecionadas expirou ou não pertence a este cadastro. Remova ou gere a foto novamente.', 'TRIAL_MENU_IMAGE_UNAVAILABLE');
  await tx.trialSignupMenuAsset.deleteMany({ where: menu.requestId
    ? { requestId: menu.requestId } : { ownerKey: menu.ownerKey, requestId: null } });
}

export function cleanExpiredTrialMenuImages() {
  return prisma.$executeRaw`DELETE FROM "TrialSignupMenuAsset" WHERE "requestId" IS NULL AND id IN
    (SELECT id FROM "TrialSignupMenuAsset" WHERE "requestId" IS NULL AND "expiresAt" <= now() ORDER BY "expiresAt" LIMIT 1000)`;
}

import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { DEFAULT_BANNER_BUTTON_LABEL } from '../../banner/domain/bannerValidation.js';
import { initialStorefronts } from './initialStorefronts.js';
import { TrialSignupError } from './trialSignupCredentials.js';

export const signupStorefrontSchema = z.strictObject({
  coverImageId: z.uuid().optional(),
  logoImageId: z.uuid().optional(),
  banners: z.array(z.strictObject({
    title: z.string().trim().min(1).max(80),
    highlight: z.string().trim().max(50).optional(),
    description: z.string().trim().max(180).optional(),
    imageId: z.uuid().optional(),
    templateIndex: z.number().int().min(0).max(1).optional(),
  })).max(8).optional(),
});

type SignupStorefront = z.infer<typeof signupStorefrontSchema>;
export type ReviewedStorefront = { choices: SignupStorefront; requestId: string; ownerKey: string };

export function storefrontImageIds(choices?: SignupStorefront) {
  if (!choices) return [];
  return [choices.coverImageId, choices.logoImageId, ...(choices.banners ?? []).map((banner) => banner.imageId)]
    .filter((id): id is string => id !== undefined);
}

const unavailable = () => new TrialSignupError(409, 'Uma foto da vitrine não está disponível para este cadastro.', 'TRIAL_MENU_IMAGE_UNAVAILABLE');

// Copy selected images inside PostgreSQL. Only IDs and banner text travel through the approval transaction.
export async function applyReviewedStorefront(tx: Prisma.TransactionClient, restaurantId: number,
  category: keyof typeof initialStorefronts, { choices, requestId, ownerKey }: ReviewedStorefront) {
  const { coverImageId, logoImageId, banners } = choices;
  if (coverImageId || logoImageId) {
    const photo = (id?: string) => id ? Prisma.sql`(SELECT image FROM "TrialSignupMenuAsset"
      WHERE id = ${id}::uuid AND "requestId" = ${requestId}::uuid AND "ownerKey" = ${ownerKey})` : Prisma.sql`NULL::text`;
    const updated = await tx.$executeRaw`
      UPDATE "Restaurant" r SET "coverImage" = COALESCE(p.cover, r."coverImage"), logo = COALESCE(p.logo, r.logo)
      FROM (SELECT ${photo(coverImageId)} AS cover, ${photo(logoImageId)} AS logo) p
      WHERE r.id = ${restaurantId} AND (${!coverImageId} OR p.cover IS NOT NULL) AND (${!logoImageId} OR p.logo IS NOT NULL)`;
    if (updated !== 1) throw unavailable();
  }
  if (!banners?.length) return;
  const rows = banners.map(({ title, highlight, description, imageId, templateIndex }, position) => ({
    title, highlight, description, imageId, position,
    template: templateIndex === undefined ? null : initialStorefronts[category].banners[templateIndex].image,
  }));
  const inserted = await tx.$executeRaw`
    INSERT INTO "Banner" ("restaurantId", title, highlight, description, image, "buttonLabel", position)
    SELECT r.id, b.title, NULLIF(b.highlight, ''), NULLIF(b.description, ''), COALESCE(a.image, b.template, r."coverImage"),
      ${DEFAULT_BANNER_BUTTON_LABEL}, b.position
    FROM "Restaurant" r CROSS JOIN jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
      AS b(title text, highlight text, description text, "imageId" uuid, template text, position integer)
    LEFT JOIN "TrialSignupMenuAsset" a ON a.id = b."imageId" AND a."requestId" = ${requestId}::uuid AND a."ownerKey" = ${ownerKey}
    WHERE r.id = ${restaurantId} AND (b."imageId" IS NULL OR a.image IS NOT NULL)`;
  if (inserted !== rows.length) throw unavailable();
}

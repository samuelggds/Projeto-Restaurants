import { z } from 'zod';
import prisma from '../../../config/prisma.js';
import { photoModeSchema } from '../../menuImport/services/menuPhotoExtraction.js';
import { trialMenuMedia } from './trialMenuMedia.js';
import { menuOwnerKey, menuTokenSchema, TrialSignupError, verifyMenuSession } from './trialSignupCredentials.js';
import { reserveTrialMenuOperation, menuProductFields, trialMenuStore } from './trialSignupMenuStore.js';
import type { Prisma } from '@prisma/client';

export const trialPreviewSchema = z.strictObject({
  menuToken: menuTokenSchema,
  imageDataUrl: z.string().min(1).max(2_500_000),
  photoMode: photoModeSchema,
});
export const trialGenerateSchema = z.strictObject({
  menuToken: menuTokenSchema,
  name: menuProductFields.name,
  description: menuProductFields.description.default(''),
});

export async function ensureDraftOwnerAvailable(email: string, db: Prisma.TransactionClient = prisma) {
  const [restaurant, user] = await Promise.all([
    db.restaurant.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true } }),
    db.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true } }),
  ]);
  if (restaurant || user) throw new TrialSignupError(409, 'Este e-mail já está cadastrado. Acesse sua conta.');
}

async function availableOwnerKey(token: string) {
  const { email } = verifyMenuSession(token);
  await ensureDraftOwnerAvailable(email);
  const saved = await prisma.restaurantSignupRequest.findFirst({
    where: { email, status: { in: ['AWAITING_PAYMENT', 'PAID', 'PENDING'] } }, select: { id: true },
  });
  if (saved) throw new TrialSignupError(409, 'O cardápio deste cadastro já foi enviado. Acompanhe a solicitação.');
  return menuOwnerKey(email);
}

export async function previewTrialMenu(data: z.infer<typeof trialPreviewSchema>) {
  const ownerKey = await availableOwnerKey(data.menuToken);
  await prisma.$transaction((tx) => reserveTrialMenuOperation(tx, ownerKey, 'read'));
  const items = await trialMenuMedia.extract(data.imageDataUrl, data.photoMode);
  const imageIds = await trialMenuStore.storeExtractedImages(ownerKey, items.map((item) => item.image));
  return { items: items.map((item, index) => ({ ...item, imageId: imageIds[index] })) };
}

export async function generateTrialMenuImage(data: z.infer<typeof trialGenerateSchema>) {
  const ownerKey = await availableOwnerKey(data.menuToken);
  const reservation = await trialMenuStore.startGeneration(ownerKey, data.name, data.description);
  if (reservation.image) return reservation;
  try {
    const image = await trialMenuMedia.generate({ name: data.name, description: data.description });
    await trialMenuStore.finishGeneration(ownerKey, reservation.imageId, image);
    return { imageId: reservation.imageId, image };
  } catch (error) {
    await trialMenuStore.abandonGeneration(ownerKey, reservation.imageId);
    throw error;
  }
}

import { z } from 'zod';
import prisma from '../../../config/prisma.js';
import { photoModeSchema, readMenuPhoto } from '../../menuImport/services/menuPhotoExtraction.js';
import { trialMenuMedia, TrialMenuMediaError } from './trialMenuMedia.js';
import { menuOwnerKey, menuTokenSchema, TrialSignupError, verifyMenuSession } from './trialSignupCredentials.js';
import { reserveTrialMenuOperation, menuProductFields, trialMenuStore } from './trialSignupMenuStore.js';
import type { Prisma } from '@prisma/client';
import { signupEmailInUse } from './signupEmailInUse.js';

export const trialPreviewSchema = z.strictObject({
  menuToken: menuTokenSchema,
  imageDataUrl: z.string().min(1).max(2_500_000),
  photoMode: photoModeSchema,
});
export const trialGenerateSchema = z.strictObject({
  menuToken: menuTokenSchema,
  name: menuProductFields.name,
  description: menuProductFields.description.default(''),
  variationId: z.uuid().optional(),
});
export const trialUploadSchema = z.strictObject({
  menuToken: menuTokenSchema,
  image: trialPreviewSchema.shape.imageDataUrl,
});

export async function ensureDraftOwnerAvailable(email: string, db: Prisma.TransactionClient = prisma) {
  if (await signupEmailInUse(db, email)) {
    throw new TrialSignupError(409, 'O e-mail confirmado já está em uso na GastroNexa, inclusive em cadastros de clientes ou da equipe. Use outro e-mail para cadastrar o restaurante.', 'TRIAL_EMAIL_IN_USE');
  }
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
  return { items: items.map((item) => ({ ...item, image: null, imageId: null })) };
}

export async function uploadTrialMenuPhoto(data: z.infer<typeof trialUploadSchema>) {
  const ownerKey = await availableOwnerKey(data.menuToken);
  const photo = await readMenuPhoto(data.image).catch(() => {
    throw new TrialMenuMediaError(422, 'Escolha uma foto do produto em JPG, PNG ou WebP válida.');
  });
  return trialMenuStore.saveUpload(ownerKey, photo.url);
}

export async function generateTrialMenuImage(data: z.infer<typeof trialGenerateSchema>) {
  const ownerKey = await availableOwnerKey(data.menuToken);
  const reservation = await trialMenuStore.startGeneration(ownerKey, data.name, data.description, data.variationId);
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

import type { Request, Response } from 'express';
import prisma from '../../../config/prisma.js';

export async function claimAdminWelcomeVideo(req: Request, res: Response) {
  const actor = req.user;
  if (actor?.role !== 'ADMIN' || !actor.id || !actor.restaurantId) {
    return res.sendStatus(403);
  }
  const { count } = await prisma.user.updateMany({
    where: {
      id: actor.id,
      restaurantId: actor.restaurantId,
      role: 'ADMIN',
      active: true,
      adminWelcomeVideoSeenAt: null,
    },
    data: { adminWelcomeVideoSeenAt: new Date() },
  });
  return res.json({ showOnboarding: count === 1 });
}

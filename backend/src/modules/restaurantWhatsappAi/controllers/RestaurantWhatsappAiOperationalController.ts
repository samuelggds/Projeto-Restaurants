import type { Request, Response } from 'express';
import { readWhatsappAiOperationalStatus } from '../services/RestaurantWhatsappAiOperationalService.js';

export async function getWhatsappAiOperationalStatus(req: Request, res: Response) {
  res.set('Cache-Control','no-store');
  if (Object.keys(req.query).length) return res.status(400).json({error:'Consulta de monitoramento inválida.'});
  try {
    return res.json(await readWhatsappAiOperationalStatus(Number(req.user.restaurantId)));
  } catch {
    return res.status(503).json({error:'Não foi possível consultar o monitoramento do WhatsApp.'});
  }
}

import type {Request,Response} from 'express';
import {z} from 'zod';
import {listWhatsappInboxContacts,readWhatsappInboxHistory,submitWhatsappInboxReply} from '../services/RestaurantWhatsappAiInboxService.js';
const history=z.object({contactKey:z.string().regex(/^[a-f0-9]{64}$/u)}).strict();
const send=history.extend({requestId:z.string().uuid(),text:z.string().min(1).max(2000)}).strict();
export async function listWhatsappInbox(req:Request,res:Response){
  res.set('Cache-Control','no-store');
  try{return res.json(await listWhatsappInboxContacts(Number(req.user.restaurantId)));}
  catch{return res.status(503).json({error:'Não foi possível consultar a central.'});}
}
export async function readWhatsappInbox(req:Request,res:Response){
  res.set('Cache-Control','no-store');
  const body=history.safeParse(req.body);
  if(!body.success)return res.status(400).json({error:'Conversa inválida.'});
  try{
    const result=await readWhatsappInboxHistory(Number(req.user.restaurantId),body.data.contactKey);
    return result?res.json(result):res.status(404).json({error:'Conversa indisponível.'});
  }catch{return res.status(503).json({error:'Não foi possível consultar a conversa.'});}
}
export async function sendWhatsappInbox(req:Request,res:Response){
  res.set('Cache-Control','no-store');
  const body=send.safeParse(req.body);
  if(!body.success)return res.status(400).json({error:'Mensagem inválida.'});
  try{
    const result=await submitWhatsappInboxReply({restaurantId:Number(req.user.restaurantId),actorId:Number(req.user.id),...body.data});
    if(result.result==='OK')return res.json({status:result.status});
    if(result.result==='NOT_FOUND')return res.status(404).json({error:'Conversa indisponível.'});
    if(result.result==='LIMIT')return res.status(429).json({error:'Limite temporário de mensagens atingido.'});
    if(result.result==='INVALID')return res.status(400).json({error:'Mensagem inválida.'});
    return res.status(409).json({error:'Assuma a conversa e aguarde o processamento antes de enviar.'});
  }catch{return res.status(503).json({error:'Envio não confirmado. Atualize o histórico e confira no WhatsApp antes de reenviar.'});}
}

import type { Request,Response } from 'express';
import {z} from 'zod';
import { readWhatsappConversationMode,setWhatsappConversationMode } from '../services/RestaurantWhatsappAiHandoffService.js';

const lookup=z.object({phone:z.string().max(30)}).strict();
const change=lookup.extend({mode:z.enum(['AI','MANUAL']),expectedMode:z.enum(['AI','MANUAL'])}).strict();

export async function lookupWhatsappConversation(req:Request,res:Response){
  res.set('Cache-Control','no-store');
  const body=lookup.safeParse(req.body);
  if(!body.success)return res.status(400).json({error:'Informe o número do WhatsApp do cliente.'});
  try{
    const result=await readWhatsappConversationMode(Number(req.user.restaurantId),body.data.phone);
    return result?res.json(result):res.status(400).json({error:'Número inválido ou controle de conversas indisponível.'});
  }catch{return res.status(503).json({error:'Não foi possível consultar o atendimento. Tente novamente.'});}
}

export async function changeWhatsappConversationMode(req:Request,res:Response){
  res.set('Cache-Control','no-store');
  const body=change.safeParse(req.body);
  if(!body.success)return res.status(400).json({error:'Confira o número e o modo de atendimento.'});
  try{
    const result=await setWhatsappConversationMode({restaurantId:Number(req.user.restaurantId),actorId:Number(req.user.id),...body.data});
    if(result.result==='OK')return res.json({available:true,mode:result.mode,busy:result.busy});
    if(result.result==='CONFLICT')return res.status(409).json({error:'A conversa está em processamento ou mudou. Consulte novamente antes de assumir ou devolver.'});
    if(result.result==='UNAVAILABLE')return res.status(409).json({error:'O atendimento inteligente ainda não está liberado para este restaurante.'});
    return res.status(400).json({error:'Número ou modo de atendimento inválido.'});
  }catch{return res.status(503).json({error:'Não foi possível alterar o atendimento. Consulte novamente antes de continuar.'});}
}

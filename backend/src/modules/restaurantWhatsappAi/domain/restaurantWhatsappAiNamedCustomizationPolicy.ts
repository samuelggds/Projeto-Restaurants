import { classifyRestaurantWhatsappText, safeRestaurantWhatsappMenuName } from './restaurantWhatsappAiPolicy.js';
import type { CartChoices } from './restaurantWhatsappAiCartPolicy.js';

export function namedCustomizationEnabled() {
  return process.env.RESTAURANT_WHATSAPP_AI_NATURAL_CART_ENABLED==='true' &&
    process.env.RESTAURANT_WHATSAPP_AI_NAMED_CUSTOMIZATION_ENABLED==='true';
}

const normalize=(value:string)=>value.trim().normalize('NFD').replace(/[\u0300-\u036f]/gu,'')
  .toLowerCase().replace(/\s+/gu,' ').replace(/[.!?]+$/u,'').trim();
const quantityWords:Record<string,number>={um:1,uma:1,dois:2,duas:2,tres:3,quatro:4,cinco:5,seis:6,sete:7,oito:8,nove:9,dez:10};
const quantityPattern='(?:[1-9]|10|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)';
const qty=(value:string)=>quantityWords[value]??Number(value);
const forbidden=/\b(?:pix|paguei|pagar|pago|pagamento|dinheiro|cartao|troco|confirmo|confirmar|finalizar|cancelar|cancelamento|estorno|devolucao|endereco|cpf|cep|senha|token|atendente|humano|entrega|delivery|nao)\b/u;
const cleanLabel=(value:string)=>normalize(value).replace(/^(?:a|o)\s+/u,'');
export type NamedCartInput =
  | {kind:'SELECT';phrase:string;quantity:number|null}
  | {kind:'COUNT';quantity:number}
  | {kind:'MODIFIERS';phrase:string}
  | {kind:'REPLACE';from:string;to:string}
  | {kind:'CHANGE_COUNT';name:string;quantity:number};
export type NamedChoice={ref:number;kind:'LEGACY'|'OPTION'|'REMOVE'|'PORTION'|'COMBO';name:string};
export type NamedChoices=Pick<CartChoices,'options'|'remove'|'portions'>;
export const emptyNamedChoices=():NamedChoices=>({options:[],remove:[],portions:[]});

export function parseNamedCartInput(value:unknown):NamedCartInput|null {
  if(typeof value!=='string'||Buffer.byteLength(value,'utf8')>500||classifyRestaurantWhatsappText(value)!=='INTERPRET')return null;
  const text=normalize(value).replace(/,? por favor$/u,'').trim();
  if(!/^[a-z0-9 ,]+$/u.test(text)||forbidden.test(text))return null;
  let match=new RegExp('^('+quantityPattern+')(?: unidades?)?$','u').exec(text);
  if(match)return {kind:'COUNT',quantity:qty(match[1])};
  match=/^(?:troca|troque|trocar|substitua|substituir) (.+) por (.+)$/u.exec(text);
  if(match)return {kind:'REPLACE',from:cleanLabel(match[1]),to:cleanLabel(match[2])};
  match=new RegExp('^(?:quantidade de|quantidade do|quantidade da|muda a quantidade de) (.+) para ('+quantityPattern+')$','u').exec(text);
  if(match)return {kind:'CHANGE_COUNT',name:cleanLabel(match[1]),quantity:qty(match[2])};
  if(/^(?:sem|com|metade) /u.test(text))return {kind:'MODIFIERS',phrase:text};
  match=/^(?:coloca|coloque|adiciona|adicione|adicionar) (.+ extra)$/u.exec(text);
  if(match)return {kind:'MODIFIERS',phrase:'com '+match[1]};
  // Leave explicit multi-product continuation to the existing 10A parser.
  if(/^(?:e|tambem|mais) /u.test(text))return null;
  const request=text.replace(/^(?:quero|queria|gostaria de|me ve|me manda) /u,'');
  match=new RegExp('^('+quantityPattern+') (.+)$','u').exec(request);
  return {kind:'SELECT',phrase:match?match[2]:request,quantity:match?qty(match[1]):null};
}

export function matchNamedProduct<T extends {name:string}>(phrase:string,products:readonly T[],allowModifiers=true):{product:T;modifiers:string|null}|null {
  const matches:Array<{product:T;modifiers:string|null}>=[];
  for(const product of products){
    if(safeRestaurantWhatsappMenuName(product.name)!==product.name)continue;
    const label=normalize(product.name);
    if(!/^[a-z0-9 ]{1,100}$/u.test(label)||forbidden.test(label))continue;
    if(phrase===label)matches.push({product,modifiers:null});
    else if(allowModifiers&&phrase.startsWith(label+' ')){
      const tail=phrase.slice(label.length+1);
      if(/^(?:sem|com|metade) /u.test(tail))matches.push({product,modifiers:tail});
    }
  }
  return matches.length===1?matches[0]:null;
}

function resolveChoice(name:string,choices:readonly NamedChoice[],kinds:readonly NamedChoice['kind'][]){
  const target=normalize(name);
  const candidates=choices.filter(choice=>{
    if(!kinds.includes(choice.kind)||safeRestaurantWhatsappMenuName(choice.name)!==choice.name)return false;
    const label=normalize(choice.name);
    return target===label||(kinds.includes('OPTION')&&target===label+' extra');
  });
  return candidates.length===1?candidates[0]:null;
}

/** Parse only explicit choices of the selected product. All tokens must
 * resolve; unknown/ambiguous options and conflicting instructions fail. */
export function resolveNamedModifiers(phrase:string,choices:readonly NamedChoice[],base:NamedChoices=emptyNamedChoices()):NamedChoices|null {
  const out={options:[...base.options],remove:[...base.remove],portions:[...base.portions]};
  const halves=/^metade (.+) e metade (.+)$/u.exec(phrase);
  if(halves){
    const a=resolveChoice(halves[1],choices,['PORTION']),b=resolveChoice(halves[2],choices,['PORTION']);
    if(!a||!b||a.ref===b.ref)return null;
    out.portions=[a.ref,b.ref];
  }else{
    const segments=phrase.split(/(?:,\s*|\s+(?:e\s+)?)(?=(?:sem|com)\s)/u);
    if(segments.length>10)return null;
    const seen=new Set<number>();
    for(const segment of segments){
      const m=/^(sem|com) (.+)$/u.exec(segment);
      if(!m)return null;
      const choice=resolveChoice(m[2],choices,m[1]==='sem'?['REMOVE']:['OPTION','LEGACY']);
      if(!choice||seen.has(choice.ref))return null;
      seen.add(choice.ref);
      const refs=m[1]==='sem'?out.remove:out.options;
      if(!refs.includes(choice.ref))refs.push(choice.ref);
    }
  }
  const labels=(refs:number[])=>new Set(choices.filter(c=>refs.includes(c.ref)).map(c=>normalize(c.name)));
  const removed=labels(out.remove);
  if([...labels(out.options)].some(label=>removed.has(label)))return null;
  return out;
}

export const NAMED_DRAFT_PENDING='😊 Ainda estamos montando um item. Informe a quantidade ou as opções que deseja. Para abandonar a montagem, envie "ver cardápio" ou "limpar carrinho".';
export const NAMED_CHOICE_UNAVAILABLE='Não consegui identificar uma opção válida ou única nessa montagem. 😊 Nenhum item foi alterado. Confira as opções cadastradas ou peça um atendente.';

import { namedCustomizationEnabled, matchNamedProduct, resolveNamedModifiers, emptyNamedChoices, NAMED_DRAFT_PENDING, NAMED_CHOICE_UNAVAILABLE, type NamedCartInput, type NamedChoices } from '../domain/restaurantWhatsappAiNamedCustomizationPolicy.js';
import { OrderType } from '@prisma/client';
import { restaurantWhatsappAiCheckoutEnabled, parsePickupCheckoutCommand } from '../domain/restaurantWhatsappAiCheckoutPolicy.js';
import { parseWhatsappPixCommand } from '../domain/restaurantWhatsappAiPixPolicy.js';
import { whatsappPixSettingsReady } from './RestaurantWhatsappAiPixService.js';
import { parseDeliveryQuoteCommand, parseDeliveryFinalizeCommand } from '../domain/restaurantWhatsappAiDeliveryPolicy.js';
import { FRIENDLY_HELP, FRIENDLY_STALE, FRIENDLY_UNAVAILABLE, FRIENDLY_ADDRESS, FRIENDLY_PAYMENT_HELP,
  friendlyPaymentPrompt, normalizeFriendlyLabel, resolveFriendlyCartCommand, type FriendlyIntent } from '../domain/restaurantWhatsappAiFriendlyPolicy.js';
import { parseCartCommand } from '../domain/restaurantWhatsappAiCartPolicy.js';
import { restaurantWhatsappAiPixEnabled } from '../domain/restaurantWhatsappAiPixPolicy.js';
import { restaurantWhatsappAiDeliveryEnabled, DELIVERY_QUOTE_TTL_MS, MAX_DELIVERY_QUOTE_ATTEMPTS, newDeliveryCode, sealDeliveryAddress, openDeliveryAddress, type DeliveryAddress } from '../domain/restaurantWhatsappAiDeliveryPolicy.js';
import { getConfiguredDeliveryRoutingProviderId } from '../../orders/services/GetDeliveryRoutingProvider.js';
import type { TenantDbClient } from '../../../database/tenantDbContext.js';
import orderPricingService from '../../orders/services/OrderPricingService.js';
import { isRestaurantOpenForOrders } from '../../orders/utils/restaurantAvailability.js';
import productRepository from '../../products/repositories/ProductRepository.js';
import { safeRestaurantWhatsappMenuName } from '../domain/restaurantWhatsappAiPolicy.js';
import {
  appendCartLines, cartFingerprint, emptyCartState, newCartToken, parseCartState,
  plainCartLine, validateCartLines, MAX_MENU_PRODUCTS, MAX_CONFIGURATION_CHOICES,
  CART_TTL_MINUTES, CART_HELP, CART_STALE, CART_UNAVAILABLE,
  type CartCommand, type CartChoices, type CartLine, type CartState, type CartQuote,
} from '../domain/restaurantWhatsappAiCartPolicy.js';

type Identity = {restaurantId:number;conversationKey:string;eventKey:string};
type Product = NonNullable<Awaited<ReturnType<typeof productRepository.findById>>>;
type Choice = {ref:number;kind:'LEGACY'|'OPTION'|'REMOVE'|'PORTION'|'COMBO';id:number;groupId:number;name:string;description:string;quantityAllowed:boolean};
type Config = {product:Product;name:string;fingerprint:string;choices:Choice[];instructions:string[]};
type CartResult = {body:string;state:CartState};
const money=(cents:number)=>(cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const safeName=(value:unknown)=>safeRestaurantWhatsappMenuName(value);
const integer=(value:number)=>Number.isSafeInteger(value)&&value>=0;
const cents=(value:unknown)=>Math.round(Number(value)*100);

/** No arbitrary nested ORM objects are persisted or returned. All metadata
 * needed to bind a menu revision is hashed in memory, including prices and
 * configuration changes. Stock is revalidated separately on every quote.
 */
function describeProduct(product:Product,restaurantId:number):Config|null {
  const name=safeName(product.name);
  if(!name||product.restaurantId!==restaurantId||!product.active||
      (product.discount&&product.discount.restaurantId!==restaurantId)||
      (product.stock!==null&&product.stock<=0))return null;
  const choices:Choice[]=[];
  const instructions:string[]=[];
  const add=(choice:Omit<Choice,'ref'>)=>choices.push({...choice,ref:choices.length+1});
  if(product.kind==='COMBO') {
    for(const group of product.comboGroups.filter(g=>g.active)) {
      const groupName=safeName(group.name);
      if(group.restaurantId!==restaurantId||!groupName)return null;
      instructions.push(groupName+': escolha '+group.minSelections+' a '+group.maxSelections+' opções.');
      for(const option of group.options.filter(o=>o.active&&o.componentProduct.active&&o.componentProduct.kind!=='COMBO')) {
        const label=safeName(option.componentProduct.name);
        if(option.restaurantId!==restaurantId||!label)return null;
        add({kind:'COMBO',id:option.id,groupId:group.id,name:label,quantityAllowed:true,
          description:groupName+' / '+label+' (+ '+money(cents(option.additionalPrice))+', qtd '+option.minQuantity+'–'+option.maxQuantity+
            (option.locked?', fixo':'')+(option.defaultQuantity?', padrão '+option.defaultQuantity:'')+')'});
      }
    }
  } else if(product.saleMode==='BUILDABLE') {
    const portion=product.portionConfiguration;
    const groups=product.optionGroups.filter(g=>g.active);
    for(const group of groups) {
      const groupName=safeName(group.name);
      if(group.restaurantId!==restaurantId||!groupName)return null;
      const isPortion=Boolean(portion?.enabled&&portion.optionGroupId===group.id);
      if(isPortion&&portion?.restaurantId!==restaurantId)return null;
      instructions.push(isPortion ? groupName+': escolha '+portion?.minPortions+' a '+portion?.maxPortions+' porções.' :
        groupName+': escolha '+Math.max(group.minSelections,group.required?1:0)+' a '+(group.selectionType==='SINGLE'?1:group.maxSelections)+' opções.');
      for(const option of group.options) {
        if(!option.active)continue;
        const linked=option.referenceProduct;
        const ingredient=option.ingredient;
        if(option.restaurantId!==restaurantId)return null;
        if(linked&&linked.restaurantId!==restaurantId)return null;
        if(ingredient&&ingredient.restaurantId!==restaurantId)return null;
        if(linked?(!linked.active||linked.kind==='COMBO'||linked.pricingMode==='HIGHEST_OPTION'||(linked.stock!==null&&linked.stock<=0)):!ingredient?.active)continue;
        const label=safeName(linked?.name||ingredient?.name);
        if(!label)return null;
        const absolute=Boolean(linked)||option.pricingMode==='ABSOLUTE';
        const price=cents(linked?linked.price:absolute?option.absolutePrice:option.additionalPrice);
        if(!integer(price))return null;
        add({kind:isPortion?'PORTION':'OPTION',id:option.id,groupId:group.id,name:label,quantityAllowed:!isPortion&&option.allowQuantity,
          description:groupName+' / '+label+' ('+(absolute?'preço ':'+ ')+money(price)+
            (option.locked?', obrigatório':'')+(option.allowQuantity&&!isPortion?', qtd '+option.minQuantity+'–'+option.maxQuantity:'')+')'});
      }
    }
    if(!groups.length) {
      for(const ingredient of product.ingredients.filter(i=>i.active)) {
        const label=safeName(ingredient.name);
        if(!label)return null;
        add({kind:'LEGACY',id:ingredient.id,groupId:0,name:label,quantityAllowed:false,
          description:label+' (+ '+money(cents(ingredient.price))+(ingredient.required?', obrigatório':'')+')'});
      }
    }
    for(const item of product.compositionItems.filter(i=>i.active&&i.ingredient.active&&i.removable)) {
      const label=safeName(item.ingredient.name);
      if(item.restaurantId!==restaurantId||item.ingredient.restaurantId!==restaurantId||!label)return null;
      add({kind:'REMOVE',id:item.id,groupId:0,name:label,quantityAllowed:false,description:'Retirar '+label});
    }
  }
  if(choices.length>MAX_CONFIGURATION_CHOICES||instructions.length>MAX_CONFIGURATION_CHOICES)return null;
  // Explicit projected fingerprint: no credentials, descriptions, image URLs,
  // private records or stock counts. Changes to hidden constraints invalidate
  // the revision, even when a visible name and total remain unchanged.
  const fingerprint=cartFingerprint({
    id:product.id,name,version:product.configurationVersion,kind:product.kind,saleMode:product.saleMode,
    pricingMode:product.pricingMode,price:String(product.price),updatedAt:product.updatedAt,
    discount:product.discount&&{kind:product.discount.kind,value:String(product.discount.value),
      active:product.discount.active,startsAt:product.discount.startsAt,endsAt:product.discount.endsAt},
    ingredients:product.ingredients.map(i=>[i.id,i.name,String(i.price),i.active,i.required,i.updatedAt]),
    groups:product.optionGroups.map(g=>[g.id,g.name,g.active,g.required,g.selectionType,g.minSelections,g.maxSelections,g.updatedAt,
      g.options.map(o=>[o.id,o.active,o.pricingMode,String(o.additionalPrice),String(o.absolutePrice),o.allowQuantity,o.minQuantity,o.maxQuantity,
        o.defaultQuantity,o.defaultSelected,o.locked,o.updatedAt,o.ingredient&&[o.ingredient.id,o.ingredient.name,o.ingredient.active,o.ingredient.updatedAt],
        o.referenceProduct&&[o.referenceProduct.id,o.referenceProduct.name,o.referenceProduct.active,String(o.referenceProduct.price),o.referenceProduct.updatedAt]])]),
    composition:product.compositionItems.map(i=>[i.id,i.active,i.removable,i.updatedAt,i.ingredient.id,i.ingredient.name,i.ingredient.active,i.ingredient.updatedAt]),
    portion:product.portionConfiguration&&[product.portionConfiguration.enabled,product.portionConfiguration.optionGroupId,
      product.portionConfiguration.minPortions,product.portionConfiguration.maxPortions,product.portionConfiguration.pricingStrategy,product.portionConfiguration.updatedAt],
    combos:product.comboGroups.map(g=>[g.id,g.name,g.active,g.minSelections,g.maxSelections,g.updatedAt,
      g.options.map(o=>[o.id,o.active,o.locked,o.minQuantity,o.maxQuantity,o.defaultQuantity,String(o.additionalPrice),o.updatedAt,
        o.componentProduct.id,o.componentProduct.name,o.componentProduct.active,o.componentProduct.updatedAt])]),
  });
  return {product,name,fingerprint,choices,instructions};
}

async function getConfig(db:TenantDbClient,restaurantId:number,productId:number) {
  const product=await productRepository.findById(productId,restaurantId,db);
  return product?describeProduct(product,restaurantId):null;
}
async function available(db:TenantDbClient,restaurantId:number) {
  const s=await db.restaurantSettings.findUnique({where:{restaurantId},select:{
    acceptsPickup:true,whatsappEnabled:true,isOpenForOrders:true,businessHours:true,timezone:true,restaurant:{select:{active:true}},
  }});
  return Boolean(s?.restaurant.active&&s.whatsappEnabled&&s.acceptsPickup&&
    isRestaurantOpenForOrders(s.isOpenForOrders,s.businessHours,new Date(),s.timezone));
}
function makeLine(config:Config,quantity:number,choices?:CartChoices):CartLine|null {
  const line=plainCartLine(config.product.id,config.product.configurationVersion,config.fingerprint,quantity);
  if(!choices)return line;
  const byRef=new Map(config.choices.map(c=>[c.ref,c]));
  for(const ref of choices.options) {
    const c=byRef.get(ref);
    if(c?.kind==='LEGACY')line.ingredientIds.push(c.id);
    else if(c?.kind==='OPTION')line.optionIds.push(c.id);
    else return null;
  }
  for(const ref of choices.remove) {
    const c=byRef.get(ref);
    if(c?.kind!=='REMOVE')return null;
    line.removedCompositionItemIds.push(c.id);
  }
  for(const ref of choices.portions) {
    const c=byRef.get(ref);
    if(c?.kind!=='PORTION')return null;
    line.portions.push({optionId:c.id});
  }
  for(const choice of choices.quantities) {
    const c=byRef.get(choice.ref);
    if(c?.kind!=='OPTION'||!c.quantityAllowed||!line.optionIds.includes(c.id))return null;
    line.optionQuantities.push({optionId:c.id,quantity:choice.quantity});
  }
  for(const choice of choices.combos) {
    const c=byRef.get(choice.ref);
    if(c?.kind!=='COMBO')return null;
    let group=line.comboSelections.find(g=>g.groupId===c.groupId);
    if(!group) { group={groupId:c.groupId,items:[]}; line.comboSelections.push(group); }
    group.items.push({optionId:c.id,quantity:choice.quantity});
  }
  const numeric=(a:number,b:number)=>a-b;
  line.ingredientIds.sort(numeric);
  line.optionIds.sort(numeric);
  line.removedCompositionItemIds.sort(numeric);
  line.optionQuantities.sort((a,b)=>a.optionId-b.optionId);
  line.comboSelections.sort((a,b)=>a.groupId-b.groupId);
  line.comboSelections.forEach(g=>g.items.sort((a,b)=>a.optionId-b.optionId));
  return validateCartLines([line])?.[0]||null;
}

/** Price and stock truth comes from OrderPricingService, not from the AI.
 * Do not return raw quote data. A second fingerprint binds the actual item
 * configuration and total. This is a quote, never a reservation of inventory.
 */
type Pricing = Awaited<ReturnType<typeof orderPricingService.quote>>;

export function pickupCartPricingFingerprint(lines:CartLine[],result:Pricing):CartQuote {
  const totalCents=cents(result.total);
  return {totalCents,fingerprint:cartFingerprint({lines,totalCents,
    prices:result.orderItems.map(item=>[item.price,item.quantity,item.configurationSnapshot,item.customizations])})};
}

async function quoteCart(db:TenantDbClient,restaurantId:number,lines:CartLine[],deliveryDistanceMeters?:number) {
  if(!lines.length||!validateCartLines(lines))return null;
  const configs:Config[]=[];
  for(const line of lines) {
    const config=await getConfig(db,restaurantId,line.productId);
    if(!config||config.fingerprint!==line.fingerprint||config.product.configurationVersion!==line.configurationVersion)return null;
    const choiceIds = (kind:Choice['kind']) => new Set(config.choices.filter(c=>c.kind===kind).map(c=>c.id));
    if(line.ingredientIds.some(id=>!choiceIds('LEGACY').has(id))||line.optionIds.some(id=>!choiceIds('OPTION').has(id))||
        line.removedCompositionItemIds.some(id=>!choiceIds('REMOVE').has(id))||line.portions.some(p=>!choiceIds('PORTION').has(p.optionId))||
        line.comboSelections.some(g=>g.items.some(i=>!config.choices.some(c=>c.kind==='COMBO'&&c.groupId===g.groupId&&c.id===i.optionId))))return null;
    configs.push(config);
  }
  try {
    const items=lines.map(({productId,quantity,configurationVersion,ingredientIds,optionIds,optionQuantities,removedCompositionItemIds,portions,comboSelections})=>
      ({productId,quantity,configurationVersion,ingredientIds,optionIds,optionQuantities,removedCompositionItemIds,portions,comboSelections}));
    const result=await orderPricingService.quote({restaurantId,type:deliveryDistanceMeters===undefined?OrderType.RETIRADA:OrderType.DELIVERY,items,deliveryDistanceMeters,db});
    if(deliveryDistanceMeters!==undefined&&(result.deliveryFeeFallbackApplied||result.deliveryDistanceMeters!==deliveryDistanceMeters))return null;
    const totalCents=cents(result.total);
    if(!integer(totalCents))return null;
    // Check price/configuration snapshots after pricing to reject changes
    // between initial catalog read and the existing quote service's reads.
    for(let i=0;i<lines.length;i++) {
      const fresh=await getConfig(db,restaurantId,lines[i].productId);
      if(!fresh||fresh.fingerprint!==configs[i].fingerprint)return null;
    }
    const descriptions:string[]=[];
    for(let i=0;i<result.orderItems.length;i++) {
      const item=result.orderItems[i];
      const config=configs[i];
      const extras:string[]=[];
      if(!item.customizations.length) {
        for(const ingredient of item.ingredients) {
          const label=safeName(ingredient.name);
          if(!label)return null;
          extras.push(label);
        }
      }
      for(const group of item.customizations) {
        for(const option of group.options) {
          const label=safeName(option.name);
          if(!label)return null;
          extras.push(String(option.quantity)+' x '+label);
        }
      }
      const snapshot=item.configurationSnapshot;
      if('removedComposition' in snapshot&&Array.isArray(snapshot.removedComposition)) {
        for(const removed of snapshot.removedComposition) {
          const label=safeName(removed.name);
          if(!label)return null;
          extras.push('sem '+label);
        }
      }
      if('portions' in snapshot&&Array.isArray(snapshot.portions)) {
        for(const portion of snapshot.portions) {
          const label=safeName(portion.optionName);
          if(!label)return null;
          extras.push('porção '+label);
        }
      }
      descriptions.push(String(i+1)+'. '+item.quantity+' x '+config.name+' — '+money(cents(item.price*item.quantity))+
        (extras.length?' ('+[...new Set(extras)].join(', ')+')':''));
    }
    const quote=pickupCartPricingFingerprint(lines,result);
    return {quote,descriptions,feeCents:cents(result.deliveryFeeAmount)};
  } catch {return null;}
}

async function loadCart(db:TenantDbClient,identity:Identity,allowCurrentEvent=false) {
  const [row]=await db.$queryRaw<Array<{state:unknown;expired:boolean;lastEventKey:string}>>`
    SELECT "state",("expiresAt"<=CURRENT_TIMESTAMP) AS "expired","lastEventKey"
    FROM "RestaurantWhatsappAiCart"
    WHERE "restaurantId"=${identity.restaurantId} AND "conversationKey"=${identity.conversationKey} FOR UPDATE
  `;
  if(row?.lastEventKey===identity.eventKey&&!allowCurrentEvent)return null;
  if(!row||row.expired)return emptyCartState();
  return parseCartState(row.state);
}
async function saveCart(db:TenantDbClient,identity:Identity,state:CartState) {
  const validated=parseCartState(state);
  if(!validated)throw new Error('Invalid WhatsApp cart state.');
  await db.$executeRaw`
    INSERT INTO "RestaurantWhatsappAiCart" ("restaurantId","conversationKey","state","lastEventKey","expiresAt")
    VALUES (${identity.restaurantId},${identity.conversationKey},${JSON.stringify(validated)}::jsonb,${identity.eventKey},
      CURRENT_TIMESTAMP+${CART_TTL_MINUTES}*INTERVAL '1 minute')
    ON CONFLICT ("restaurantId","conversationKey") DO UPDATE SET "state"=EXCLUDED."state","lastEventKey"=EXCLUDED."lastEventKey",
      "expiresAt"=EXCLUDED."expiresAt","updatedAt"=CURRENT_TIMESTAMP
  `;
}
function friendlySummary(state:CartState,description:string[],prefix?:string){
  if(!state.lines.length)return 'Seu carrinho está vazio. 😊 Diga o que deseja pedir ou envie "ver cardápio".';
  return [prefix||'🛒 *Olha como ficou seu carrinho:*',...description,
    state.quote?'💰 *Total dos produtos: '+money(state.quote.totalCents)+'*':'Não consegui validar o total. Vamos revisar?',
    'Se quiser alterar, diga "retire o item 1" ou "quantidade do item 1 para 2".',
    ...(state.confirmed?[
      ...(restaurantWhatsappAiCheckoutEnabled()?[restaurantWhatsappAiDeliveryEnabled()?
        'Vai receber em casa 🛵 ou retirar no restaurante 🛍️? Responda "quero entrega" ou "vou retirar".':
        'Prefere retirar no restaurante? 🛍️ Responda "vou retirar".']:['Solicite um atendente para finalizar.']),
    ]:[state.proposal?'Há uma sugestão pendente. Responda "pode adicionar" se estiver de acordo.':
      'Tudo certo? Responda "confirmo o carrinho" para revisar a modalidade.']),
    'Ainda não registrei o pedido.'].join('\n\n');
}
function summarize(state:CartState,description:string[],prefix='Carrinho para retirada:',friendly=false) {
  if(friendly)return friendlySummary(state,description,prefix==='Carrinho para retirada:'?undefined:prefix);
  if(!state.lines.length)return 'Seu carrinho está vazio. Envie "montar pedido".';
  return [prefix,...description,...(state.quote?['Total estimado: '+money(state.quote.totalCents)]:['Total indisponível. Revise os itens.']),
    'Código do carrinho: '+state.token,
    'Alterar: quantidade '+state.token+' 1 2',
    'Retirar: remover '+state.token+' 1',
    'Limpar: limpar '+state.token,
    'Confirmar cotação: confirmar '+state.token,
    ...(state.confirmed&&restaurantWhatsappAiCheckoutEnabled()?[
      'Para criar o pedido de retirada e pagar em dinheiro no local: finalizar '+state.token+' dinheiro SEU NOME',
    ]:[]),
    ...(state.confirmed&&restaurantWhatsappAiPixEnabled()?[
      'Para pagar por Pix na retirada: finalizar '+state.token+' pix SEU NOME',
    ]:[]),
    ...(state.confirmed&&restaurantWhatsappAiDeliveryEnabled()?[
      'Para cotar delivery: entrega '+state.token+' | rua | número | bairro | cidade | UF | CEP | complemento (opcional). O endereço será usado no serviço de mapas e na entrega.',
    ]:[]),
    'Nenhum pedido foi criado ou pagamento realizado.'].join('\n');
}
function updatedCart(state:CartState,lines:CartLine[],quote:CartQuote|null):CartState {
  return {...state,lines,quote,token:newCartToken('c'),confirmed:false,proposal:null,configuration:null,delivery:null,deliveryAttempts:0,friendlyMode:null,friendlyPayment:null,naturalDraft:null};
}
type Operation=CartCommand|{kind:'PROPOSE';lines:CartLine[];extendPending?:boolean};

async function runCart(db:TenantDbClient,restaurantId:number,state:CartState,command:Operation,friendly=false):Promise<CartResult> {
  const unchanged=(body:string)=>({state,body:friendly?friendlyCartError(body):body});
  if(state.naturalDraft&&command.kind!=='MENU'&&command.kind!=='CLEAR')return unchanged(NAMED_DRAFT_PENDING);
  if(state.naturalDraft)state={...state,naturalDraft:null};
  if(command.kind==='HELP')return unchanged(CART_HELP);
  if(command.kind==='CLEAR') {
    if(command.token!==state.token)return unchanged(CART_STALE);
    return {state:emptyCartState(),body:friendly?'Tudo bem! 🛒 Esvaziei seu carrinho. Nenhum pedido foi criado.':'Carrinho limpo. Nenhum pedido foi criado.'};
  }
  const isAvailable=await available(db,restaurantId);
  if(!isAvailable&&command.kind!=='REMOVE'&&command.kind!=='SHOW')return unchanged(CART_UNAVAILABLE);
  if(command.kind==='MENU') {
    const products=await db.product.findMany({where:{restaurantId,active:true,OR:[{stock:null},{stock:{gt:0}}]},
      select:{id:true},orderBy:{id:'asc'},take:MAX_MENU_PRODUCTS});
    const entries:Config[]=[];
    for(const product of products) {
      const config=await getConfig(db,restaurantId,product.id);
      if(config)entries.push(config);
    }
    if(!entries.length)return unchanged(CART_UNAVAILABLE);
    const token=newCartToken('m');
    const menu={token,entries:entries.map(e=>({productId:e.product.id,fingerprint:e.fingerprint}))};
    return {state:{...state,menu,configuration:null,proposal:null,friendlyPayment:null},body:friendly?['📋 *Nosso cardápio*',...entries.map((e,i)=>String(i+1)+'. '+e.name),'Para escolher, diga "adicionar 2 do item 1" ou "opções do item 1". O valor final depende da montagem.'].join('\n\n'):[
      'Cardápio para montagem — código '+token,
      ...entries.map((e,i)=>String(i+1)+'. '+e.name),
      'Ver opções: opcoes '+token+' 1',
      'Adicionar sem opções: adicionar '+token+' 1 2 (produto 1, quantidade 2).',
      'O preço final depende da montagem e será calculado pelo sistema.',
    ].join('\n')};
  }
  if(command.kind==='OPTIONS'||command.kind==='ADD'||command.kind==='CUSTOM') {
    const entry=command.kind==='CUSTOM'
      ? (state.configuration?.token===command.token?state.configuration.entry:null)
      : (state.menu?.token===command.token?state.menu.entries[command.ref-1]:null);
    if(!entry)return unchanged(CART_STALE);
    const config=await getConfig(db,restaurantId,entry.productId);
    if(!config||config.fingerprint!==entry.fingerprint)return unchanged(CART_STALE);
    if(command.kind==='OPTIONS') {
      const token=newCartToken('o');
      return {state:{...state,configuration:{token,entry},proposal:null,friendlyPayment:null},body:friendly?['😋 *'+config.name+'*',...config.instructions,...config.choices.map(c=>String(c.ref)+'. '+c.description),'Escolha pelos números: personalizar 1 opções 1,2 sem 3 (ajuste aos itens exibidos). Para porções, extras ou combos, use porcoes 4,5, extras 1:2 ou combo 6:1.'].join('\n\n'):[
        config.name+' — opções '+token,...config.instructions,
        ...config.choices.map(c=>String(c.ref)+'. '+c.description),
        'Use personalizar '+token+' 1 e acrescente somente as escolhas desejadas:',
        'opcoes 1,2 (adicionais/ingredientes); sem 3 (retirar); porcoes 4,5 (sabores);',
        'extras 1:2 (quantidade de opção já selecionada); combo 6:1 (item e quantidade).',
        'O sistema valida todos os grupos obrigatórios antes de adicionar.',
      ].join('\n')};
    }
    // Do not silently accept a simple selection for a configurable product.
    if(command.kind==='ADD'&&config.product.kind==='COMBO')return unchanged('Escolha as opções do combo antes de adicionar. '+CART_HELP);
    if(command.kind==='ADD'&&config.product.saleMode==='BUILDABLE')return unchanged('Escolha as opções do produto antes de adicionar. '+CART_HELP);
    const line=makeLine(config,command.quantity,command.kind==='CUSTOM'?command:undefined);
    if(!line)return unchanged(CART_UNAVAILABLE);
    const lines=appendCartLines(state.lines,[line]);
    if(!lines)return unchanged(CART_UNAVAILABLE);
    const priced=await quoteCart(db,restaurantId,lines);
    if(!priced)return unchanged(CART_UNAVAILABLE);
    const next=updatedCart(state,lines,priced.quote);
    return {state:next,body:summarize(next,priced.descriptions,undefined,friendly)};
  }
  if(command.kind==='PROPOSE') {
    let base=state.lines;
    if(state.proposal && command.extendPending!==undefined) {
      if(!command.extendPending)return unchanged('Você já tem uma sugestão aguardando confirmação. 😊 Responda "pode adicionar" antes de pedir outros itens, ou "limpar carrinho" para começar novamente.');
      const prior=await quoteCart(db,restaurantId,state.proposal.lines);
      if(!prior||prior.quote.fingerprint!==state.proposal.quote.fingerprint)
        return {state:{...state,proposal:null,friendlyPayment:null},body:FRIENDLY_STALE};
      base=state.proposal.lines;
    }
    const lines=appendCartLines(base,command.lines);
    if(!lines)return unchanged(CART_UNAVAILABLE);
    const priced=await quoteCart(db,restaurantId,lines);
    if(!priced)return unchanged(CART_UNAVAILABLE);
    const token=newCartToken('p');
    return {state:{...state,proposal:{token,lines,quote:priced.quote},friendlyPayment:null},body:friendly?['Ótima escolha! 😋','🛒 *Sugestão para seu carrinho:*',...priced.descriptions,'💰 Total dos produtos: '+money(priced.quote.totalCents),'Posso adicionar esses itens? Responda "pode adicionar". Ainda não registrei o pedido.'].join('\n\n'):[
      'Sugestão de carrinho para retirada (ainda não aplicada):',...priced.descriptions,
      'Total estimado: '+money(priced.quote.totalCents),'Para aceitar: aceitar '+token,
      'Nenhum pedido foi criado ou pagamento realizado.',
    ].join('\n')};
  }
  if(command.kind==='ACCEPT') {
    if(state.proposal?.token!==command.token)return unchanged(CART_STALE);
    const priced=await quoteCart(db,restaurantId,state.proposal.lines);
    if(!priced||priced.quote.fingerprint!==state.proposal.quote.fingerprint)
      return {state:{...state,proposal:null},body:CART_STALE};
    const next=updatedCart(state,state.proposal.lines,priced.quote);
    return {state:next,body:summarize(next,priced.descriptions,undefined,friendly)};
  }
  if(command.kind==='SHOW') {
    if(!state.lines.length)return unchanged('Seu carrinho está vazio. Envie "montar pedido".');
    const priced=isAvailable?await quoteCart(db,restaurantId,state.lines):null;
    if(!priced) {
      const next=updatedCart(state,state.lines,null);
      return {state:next,body:summarize(next,state.lines.map((line,i)=>String(i+1)+'. Item indisponível ou desatualizado — qtd '+line.quantity),undefined,friendly)};
    }
    const changed=state.quote?.fingerprint!==priced.quote.fingerprint;
    const next=changed?updatedCart(state,state.lines,priced.quote):state;
    return {state:next,body:summarize(next,priced.descriptions,undefined,friendly)};
  }
  if(command.token!==state.token)return unchanged(CART_STALE);
  if(command.kind==='CONFIRM') {
    const priced=await quoteCart(db,restaurantId,state.lines);
    if(!priced) {
      const next=updatedCart(state,state.lines,null);
      return {state:next,body:summarize(next,state.lines.map((line,i)=>String(i+1)+'. Item a revisar — qtd '+line.quantity),friendly?FRIENDLY_UNAVAILABLE:CART_UNAVAILABLE,friendly)};
    }
    if(state.quote?.fingerprint!==priced.quote.fingerprint) {
      const next=updatedCart(state,state.lines,priced.quote);
      return {state:next,body:summarize(next,priced.descriptions,'A cotação mudou. Revise antes de confirmar:',friendly)};
    }
    const next={...state,confirmed:true,proposal:null,configuration:null,token:newCartToken('c'),delivery:null,deliveryAttempts:0,friendlyMode:null,friendlyPayment:null};
    return {state:next,body:summarize(next,priced.descriptions,friendly?'Tudo certo! 🙌 Confira os itens:':'Cotação confirmada. Você ainda pode alterar o carrinho:',friendly)};
  }
  if(command.line>state.lines.length)return unchanged(CART_STALE);
  const candidate=state.lines.map(line=>({...line}));
  if(command.kind==='REMOVE')candidate.splice(command.line-1,1);
  else candidate[command.line-1].quantity=command.quantity;
  const lines=validateCartLines(candidate);
  if(!lines)return unchanged(CART_UNAVAILABLE);
  if(!lines.length) {
    const next=updatedCart(state,[],null);
    return {state:next,body:'Seu carrinho está vazio. Envie "montar pedido".'};
  }
  const priced=isAvailable?await quoteCart(db,restaurantId,lines):null;
  if(!priced&&command.kind==='QUANTITY')return unchanged(CART_UNAVAILABLE);
  // Removing an item is always safe, even when a different item is stale.
  const next=updatedCart(state,lines,priced?.quote||null);
  return {state:next,body:summarize(next,priced?.descriptions||lines.map((line,i)=>String(i+1)+'. Item a revisar — qtd '+line.quantity),undefined,friendly)};
}

/** Internal only: caller MUST hold the authenticated active conversation
 * row lock in this same transaction. No externally callable route.
 */
export async function applyRestaurantWhatsappAiCart(db:TenantDbClient,identity:Identity,command:Operation,friendly=false) {
  const state=await loadCart(db,identity);
  if(!state)return null;
  const result=await runCart(db,identity.restaurantId,friendly?{...state,friendlyPayment:null}:state,command,friendly);
  await saveCart(db,identity,result.state);
  return result.body;
}

/** Build a proposal from an authenticated, server-resolved simple catalog
 * selection. The model never sends database IDs. The original quote must be
 * checked against the exact menu snapshot before creating this proposal.
 */
export async function makeRestaurantWhatsappAiSimpleLines(db:TenantDbClient,restaurantId:number,
  entries:Array<{productId:number;configurationVersion:number;name:string;priceCents:number;quantity:number}>) {
  const lines:CartLine[]=[];
  for(const entry of entries) {
    const config=await getConfig(db,restaurantId,entry.productId);
    if(!config||config.product.kind!=='STANDARD'||config.product.saleMode!=='COMPLETE'||
        config.product.pricingMode!=='BASE'||config.product.configurationVersion!==entry.configurationVersion||
        config.name!==entry.name||config.choices.length)return null;
    const line=makeLine(config,entry.quantity);
    if(!line)return null;
    const priced=await quoteCart(db,restaurantId,[line]);
    if(!priced||priced.quote.totalCents!==entry.priceCents*entry.quantity)return null;
    lines.push(line);
  }
  return validateCartLines(lines);
}

export async function clearRestaurantWhatsappAiCart(db:TenantDbClient,identity:Pick<Identity,'restaurantId'|'conversationKey'>) {
  await db.$executeRaw`DELETE FROM "RestaurantWhatsappAiCart" WHERE "restaurantId"=${identity.restaurantId} AND "conversationKey"=${identity.conversationKey}`;
}

/** Read under the caller's authenticated conversation lock. The exact
 * revision must remain confirmed, unexpired and without an unaccepted proposal. */
export async function readConfirmedPickupCart(db:TenantDbClient,identity:Identity,token:string) {
  const state=await loadCart(db,identity);
  if(!state||state.token!==token||!state.confirmed||!state.quote||state.proposal||state.naturalDraft||!state.lines.length)return null;
  return state;
}

/** Same serializable transaction as order, stock and print outbox creation.
 * Validate the complete catalog snapshot and the actual order pricing, not just
 * the total. Cart deletion rolls back if any later step fails. */
export async function validateAndConsumeConfirmedPickupCart(
  db:TenantDbClient,identity:Identity,expected:CartState,pricing:Pricing,
) {
  const state=await readConfirmedPickupCart(db,identity,expected.token);
  if(!state||!state.quote||!expected.quote||
      state.quote.fingerprint!==expected.quote.fingerprint||
      cartFingerprint(state.lines)!==cartFingerprint(expected.lines)||
      !await available(db,identity.restaurantId))return false;
  const current=await quoteCart(db,identity.restaurantId,state.lines);
  const actual=pickupCartPricingFingerprint(state.lines,pricing);
  if(!current||current.quote.fingerprint!==state.quote.fingerprint||
      actual.fingerprint!==state.quote.fingerprint||actual.totalCents!==state.quote.totalCents)return false;
  await clearRestaurantWhatsappAiCart(db,identity);
  return true;
}

/** First delivery pilot: only a configured distance/range policy. No fallback
 * fee and no assumption that a flat fee implies an unlimited delivery area. */
export async function readWhatsappDeliveryScope(db:TenantDbClient,restaurantId:number) {
  if(!restaurantWhatsappAiDeliveryEnabled()||!await available(db,restaurantId))return null;
  const settings=await db.restaurantSettings.findUnique({where:{restaurantId},select:{acceptsDelivery:true,deliveryFeeMode:true}});
  if(!settings?.acceptsDelivery||settings.deliveryFeeMode!=='DISTANCE')return null;
  const restaurant=await db.restaurant.findUnique({where:{id:restaurantId},select:{
    address:true,addressNumber:true,addressDistrict:true,city:true,state:true,
  }});
  if(!restaurant)return null;
  const origin={address:restaurant.address,number:restaurant.addressNumber,district:restaurant.addressDistrict,city:restaurant.city,state:restaurant.state};
  if(Object.values(origin).some(v=>!String(v||'').trim()))return null;
  const ranges=await db.deliveryFeeRange.count({where:{restaurantId,active:true}});
  if(!ranges)return null;
  const fingerprint=cartFingerprint([origin,getConfiguredDeliveryRoutingProviderId(),'DISTANCE']);
  return {origin,fingerprint};
}

export async function beginWhatsappDeliveryQuote(db:TenantDbClient,identity:Identity,token:string) {
  const state=await readConfirmedPickupCart(db,identity,token);
  if(!state||!state.quote||(state.deliveryAttempts||0)>=MAX_DELIVERY_QUOTE_ATTEMPTS)return null;
  const scope=await readWhatsappDeliveryScope(db,identity.restaurantId);
  if(!scope)return null;
  const current=await quoteCart(db,identity.restaurantId,state.lines);
  if(!current||current.quote.fingerprint!==state.quote.fingerprint)return null;
  // Charge one attempt before contacting maps; invalidate the previous draft.
  await saveCart(db,identity,{...state,delivery:null,deliveryAttempts:(state.deliveryAttempts||0)+1,friendlyPayment:null});
  return {scope,cartFingerprint:state.quote.fingerprint};
}

export async function finishWhatsappDeliveryQuote(db:TenantDbClient,identity:Identity,token:string,
  expected:{scope:{fingerprint:string};cartFingerprint:string},address:DeliveryAddress,distanceMeters:number,friendly=false) {
  if(!Number.isSafeInteger(distanceMeters)||distanceMeters<=0||distanceMeters>9999990)return null;
  const state=await loadCart(db,identity,true);
  if(!state||!state.confirmed||state.proposal||state.token!==token||
      state.quote?.fingerprint!==expected.cartFingerprint||state.delivery)return null;
  const scope=await readWhatsappDeliveryScope(db,identity.restaurantId);
  if(!scope||scope.fingerprint!==expected.scope.fingerprint)return null;
  const pickup=await quoteCart(db,identity.restaurantId,state.lines);
  const delivery=await quoteCart(db,identity.restaurantId,state.lines,distanceMeters);
  if(!pickup||pickup.quote.fingerprint!==state.quote.fingerprint||!delivery||
      !integer(delivery.feeCents)||delivery.quote.totalCents<=0)return null;
  const code=newDeliveryCode();
  const ciphertext=sealDeliveryAddress(address,identity.restaurantId,identity.conversationKey,token,code);
  if(!ciphertext)return null;
  const draft={code,cartToken:token,cartFingerprint:state.quote.fingerprint,scopeFingerprint:scope.fingerprint,
    ciphertext,distanceMeters,feeCents:delivery.feeCents,totalCents:delivery.quote.totalCents,
    fingerprint:delivery.quote.fingerprint,expiresAtMs:Date.now()+DELIVERY_QUOTE_TTL_MS};
  await saveCart(db,identity,{...state,delivery:draft,friendlyMode:friendly?'DELIVERY':state.friendlyMode,friendlyPayment:null});
  if(friendly)return ['Tudo certinho com a cotação! 🙌','🧾 *Resumo da entrega*',...delivery.descriptions,'🛵 Frete: '+money(draft.feeCents),'💰 *Total: '+money(draft.totalCents)+'*','A cotação vale por 5 minutos. '+(restaurantWhatsappAiPixEnabled()&&await whatsappPixSettingsReady(db,identity.restaurantId)?'Quer pagar por Pix ou em dinheiro?':'Quer pagar em dinheiro?'),'Diga como prefere pagar.'].join('\n\n');
  return ['Cotação de entrega para o endereço informado:',...delivery.descriptions,
    'Frete: '+money(draft.feeCents),'Total com frete: '+money(draft.totalCents),
    'Válida por 5 minutos. Para criar o pedido e pagar em dinheiro na entrega:',
    'finalizar entrega '+token+' '+code+' dinheiro SEU NOME',
    ...(restaurantWhatsappAiPixEnabled()?['Para pagar por Pix: finalizar entrega '+token+' '+code+' pix SEU NOME']:[]),
    'Nenhum pedido foi criado ou pagamento realizado.'].join('\n');
}

export async function readConfirmedWhatsappDelivery(db:TenantDbClient,identity:Identity,token:string,code:string) {
  const state=await readConfirmedPickupCart(db,identity,token);
  const draft=state?.delivery;
  if(!state||!draft||draft.cartToken!==token||draft.code!==code||
      draft.cartFingerprint!==state.quote?.fingerprint||draft.expiresAtMs<=Date.now())return null;
  const scope=await readWhatsappDeliveryScope(db,identity.restaurantId);
  if(!scope||scope.fingerprint!==draft.scopeFingerprint)return null;
  const address=openDeliveryAddress(draft,identity.restaurantId,identity.conversationKey);
  return address?{state,draft,address}:null;
}

export async function validateAndConsumeWhatsappDelivery(db:TenantDbClient,identity:Identity,
  expected:NonNullable<Awaited<ReturnType<typeof readConfirmedWhatsappDelivery>>>,pricing:Pricing) {
  const current=await readConfirmedWhatsappDelivery(db,identity,expected.state.token,expected.draft.code);
  if(!current||cartFingerprint(current.draft)!==cartFingerprint(expected.draft)||
      cartFingerprint(current.address)!==cartFingerprint(expected.address)||
      cartFingerprint(current.state.lines)!==cartFingerprint(expected.state.lines)||
      pricing.deliveryFeeFallbackApplied||pricing.deliveryDistanceMeters!==current.draft.distanceMeters)return false;
  const pickup=await quoteCart(db,identity.restaurantId,current.state.lines);
  const delivery=await quoteCart(db,identity.restaurantId,current.state.lines,current.draft.distanceMeters);
  const actual=pickupCartPricingFingerprint(current.state.lines,pricing);
  if(!pickup||pickup.quote.fingerprint!==current.draft.cartFingerprint||
      !delivery||delivery.quote.fingerprint!==current.draft.fingerprint||
      actual.fingerprint!==current.draft.fingerprint||
      actual.totalCents!==current.draft.totalCents||
      cents(pricing.deliveryFeeAmount)!==current.draft.feeCents)return false;
  await clearRestaurantWhatsappAiCart(db,identity);
  return true;
}

function friendlyCartError(body:string){
  if(body===CART_STALE)return FRIENDLY_STALE;
  if(body===CART_UNAVAILABLE)return FRIENDLY_UNAVAILABLE;
  if(body.includes(CART_HELP))return FRIENDLY_HELP;
  return body;
}

export type FriendlyResolution = {kind:'REPLY';body:string}|{kind:'PIX';command:NonNullable<ReturnType<typeof parseWhatsappPixCommand>>}|
  {kind:'DELIVERY';command:NonNullable<ReturnType<typeof parseDeliveryQuoteCommand>>}|
  {kind:'PICKUP_CASH';command:NonNullable<ReturnType<typeof parsePickupCheckoutCommand>>}|
  {kind:'DELIVERY_CASH';command:NonNullable<ReturnType<typeof parseDeliveryFinalizeCommand>>};

/** The active conversation row is held by the caller. The customer's phrase
 * resolves only against that conversation's structured, unexpired state.
 * Neither the model nor the user supplies a revision, tenant or DB ID. */
/** Only called while the authenticated conversation row is locked.
 * Names are mapped to the current tenant catalog; no model or external IDs. */
async function namedProducts(db:TenantDbClient,restaurantId:number){
  const rows=await db.product.findMany({where:{restaurantId,active:true,OR:[{stock:null},{stock:{gt:0}}]},
    select:{id:true,name:true},orderBy:{id:'asc'},take:101});
  // A truncated set cannot establish name uniqueness.
  return rows.length<=100?rows:null;
}
function asCartChoices(choices:NamedChoices):CartChoices{
  return {...choices,quantities:[],combos:[]};
}
function lineNamedChoices(config:Config,line:CartLine):NamedChoices|null{
  if(line.optionQuantities.length||line.comboSelections.length)return null;
  const refs=(kind:Choice['kind'],ids:number[])=>ids.map(id=>config.choices.find(c=>c.kind===kind&&c.id===id)?.ref);
  const options=[...refs('LEGACY',line.ingredientIds),...refs('OPTION',line.optionIds)];
  const remove=refs('REMOVE',line.removedCompositionItemIds);
  const portions=refs('PORTION',line.portions.map(p=>p.optionId));
  if([...options,...remove,...portions].some(ref=>ref===undefined))return null;
  return {options:options as number[],remove:remove as number[],portions:portions as number[]};
}
function namedReset(state:CartState):CartState{
  return {...state,token:newCartToken('c'),confirmed:false,proposal:null,configuration:null,
    delivery:null,deliveryAttempts:0,friendlyMode:null,friendlyPayment:null,naturalDraft:null};
}
async function proposeNamedLines(db:TenantDbClient,identity:Identity,state:CartState,lines:CartLine[]){
  const priced=await quoteCart(db,identity.restaurantId,lines);
  if(!priced)return null;
  const next={...namedReset(state),proposal:{token:newCartToken('p'),lines,quote:priced.quote}};
  await saveCart(db,identity,next);
  return ['Tudo certo! 😋','🛒 *Sugestão para seu carrinho:*',...priced.descriptions,
    '💰 Total dos produtos: '+money(priced.quote.totalCents),
    'Confira os itens e responda "pode adicionar" para aceitar esta versão. Ainda não registrei o pedido.'].join('\n\n');
}
async function saveNamedDraft(db:TenantDbClient,identity:Identity,state:CartState,config:Config,
  quantity:number|null,choices:NamedChoices){
  await saveCart(db,identity,{...namedReset(state),naturalDraft:{entry:{productId:config.product.id,fingerprint:config.fingerprint},
    quantity,choices,expiresAtMs:Date.now()+5*60_000}});
  if(quantity===null)return '😋 *'+config.name+'* — quantas unidades você deseja? Responda, por exemplo, "duas".';
  return ['Vamos completar sua montagem de *'+config.name+'*! 😊',...config.instructions,
    ...config.choices.map(c=>c.description),
    'Diga as opções pelos nomes, por exemplo "com queijo extra" ou "sem cebola", se estiverem disponíveis.',
    'Ainda não adicionei o item.'].join('\n\n');
}
async function finishNamedDraft(db:TenantDbClient,identity:Identity,state:CartState,config:Config,
  quantity:number|null,choices:NamedChoices){
  if(quantity!==null){
    const line=makeLine(config,quantity,asCartChoices(choices));
    const lines=line&&appendCartLines(state.lines,[line]);
    if(lines){
      const proposal=await proposeNamedLines(db,identity,state,lines);
      if(proposal)return proposal;
    }
  }
  return saveNamedDraft(db,identity,state,config,quantity,choices);
}

export async function resolveNamedCustomization(db:TenantDbClient,identity:Identity,input:NamedCartInput):Promise<string|null>{
  if(!namedCustomizationEnabled())return null;
  const state=await loadCart(db,identity);
  if(!state)return FRIENDLY_STALE;
  const {restaurantId}=identity;
  const draft=state.naturalDraft;
  if(input.kind==='COUNT'&&!draft)return null;
  if(!await available(db,restaurantId))return draft||input.kind!=='SELECT'?FRIENDLY_UNAVAILABLE:null;
  if(draft){
    if(draft.expiresAtMs<=Date.now())return 'Sua montagem expirou. 😊 Envie "ver cardápio" para começar outra seleção.';
    const config=await getConfig(db,restaurantId,draft.entry.productId);
    if(!config||config.fingerprint!==draft.entry.fingerprint)return FRIENDLY_STALE+' Envie "ver cardápio" para reiniciar a montagem.';
    if(input.kind==='COUNT')return finishNamedDraft(db,identity,state,config,input.quantity,draft.choices);
    if(input.kind==='MODIFIERS'){
      const choices=resolveNamedModifiers(input.phrase,config.choices,draft.choices);
      return choices?finishNamedDraft(db,identity,state,config,draft.quantity,choices):NAMED_CHOICE_UNAVAILABLE;
    }
    return NAMED_DRAFT_PENDING;
  }
  if(input.kind==='SELECT'){
    const products=await namedProducts(db,restaurantId);
    const match=products&&matchNamedProduct(input.phrase,products);
    if(!match)return /\b(?:sem|com|metade)\b/u.test(input.phrase)?NAMED_CHOICE_UNAVAILABLE:null;
    const config=await getConfig(db,restaurantId,match.product.id);
    if(!config)return FRIENDLY_UNAVAILABLE;
    // Existing simple, explicit-quantity selection belongs to 10A.
    if(input.quantity!==null&&!match.modifiers&&config.product.kind==='STANDARD'&&
       config.product.saleMode==='COMPLETE'&&!config.choices.length)return null;
    if(state.proposal)return 'Você já tem uma sugestão pendente. 😊 Aceite-a ou limpe o carrinho antes de iniciar outra montagem.';
    if(config.product.kind==='COMBO')return 'Para montar esse combo, envie "ver cardápio" e escolha as opções do item.';
    const choices=match.modifiers?resolveNamedModifiers(match.modifiers,config.choices):emptyNamedChoices();
    if(!choices)return NAMED_CHOICE_UNAVAILABLE;
    return finishNamedDraft(db,identity,state,config,input.quantity,choices);
  }
  const base=state.proposal?.lines??state.lines;
  if(!base.length)return 'Ainda não tenho um item selecionado. 😊 Informe primeiro o produto e a quantidade.';
  const prior=await quoteCart(db,restaurantId,base);
  if(!prior||prior.quote.fingerprint!==(state.proposal?.quote??state.quote)?.fingerprint)return FRIENDLY_STALE;
  const configs=await Promise.all(base.map(line=>getConfig(db,restaurantId,line.productId)));
  if(configs.some((config,i)=>!config||config.fingerprint!==base[i].fingerprint))return FRIENDLY_STALE;
  let index=-1;
  if(input.kind==='MODIFIERS'){
    // A context-only change must not guess which item or which unit to edit.
    if(base.length!==1||base[0].quantity!==1)return 'Qual item você quer personalizar? 😊 Para evitar enganos, informe um item por vez ou peça um atendente.';
    index=0;
  }else if(input.kind==='REPLACE'||input.kind==='CHANGE_COUNT'){
    const name=input.kind==='REPLACE'?input.from:input.name;
    const matches=configs.flatMap((config,i)=>config&&matchNamedProduct(name,[config],false)?[i]:[]);
    if(matches.length!==1)return 'Não consegui identificar um único item com esse nome no carrinho. 😊 Envie "ver carrinho".';
    index=matches[0];
  }else return null;
  const line=base[index],config=configs[index]!;
  let next:CartLine|null=null;
  if(input.kind==='CHANGE_COUNT')next={...line,quantity:input.quantity};
  if(input.kind==='MODIFIERS'){
    const existing=lineNamedChoices(config,line);
    const choices=existing&&resolveNamedModifiers(input.phrase,config.choices,existing);
    if(choices)next=makeLine(config,line.quantity,asCartChoices(choices));
  }
  if(input.kind==='REPLACE'){
    const products=await namedProducts(db,restaurantId);
    const match=products&&matchNamedProduct(input.to,products,false);
    const target=match&&await getConfig(db,restaurantId,match.product.id);
    // A replacement must not silently choose required options on another item.
    if(!target||target.product.id===line.productId||target.product.kind!=='STANDARD'||
       target.product.saleMode!=='COMPLETE'||target.choices.length)
      return 'Não consegui validar a troca por um produto simples disponível. 😊 Nenhum item foi alterado.';
    next=makeLine(target,line.quantity);
  }
  if(!next)return NAMED_CHOICE_UNAVAILABLE;
  const candidate=base.map((item,i)=>i===index?next!:item);
  const lines=validateCartLines(candidate);
  return lines?await proposeNamedLines(db,identity,state,lines)??NAMED_CHOICE_UNAVAILABLE:NAMED_CHOICE_UNAVAILABLE;
}

export async function resolveFriendlyCart(db:TenantDbClient,identity:Identity,intent:FriendlyIntent):Promise<FriendlyResolution>{
  const reply=(body:string):FriendlyResolution=>({kind:'REPLY',body});
  const state=await loadCart(db,identity);
  if(!state)return reply(FRIENDLY_STALE);
  if(state.naturalDraft&&intent.kind!=='MENU'&&intent.kind!=='CLEAR')return reply(NAMED_DRAFT_PENDING);
  if(intent.kind==='HELP'||intent.kind==='STATUS')return reply(FRIENDLY_HELP);
  let command=resolveFriendlyCartCommand(intent,state);
  if(intent.kind==='CUSTOM'&&state.configuration){
    command=parseCartCommand('personalizar '+state.configuration.token+' '+intent.quantity+intent.suffix);
  }
  if(intent.kind==='REMOVE'&&intent.name&&!state.proposal){
    const matches:number[]=[];
    for(let i=0;i<state.lines.length;i++){
      const config=await getConfig(db,identity.restaurantId,state.lines[i].productId);
      if(config&&normalizeFriendlyLabel(config.name)===intent.name)matches.push(i+1);
    }
    if(matches.length===1)command={kind:'REMOVE',token:state.token,line:matches[0]};
    else return reply('Quero ter certeza de qual item você deseja retirar. 😊 Envie "ver carrinho" e indique o número do item.');
  }
  if(command){
    const result=await runCart(db,identity.restaurantId,{...state,friendlyPayment:null},command,true);
    await saveCart(db,identity,result.state);
    return reply(friendlyCartError(result.body));
  }
  if(!state.confirmed||!state.quote||state.proposal)return reply(FRIENDLY_STALE);
  if(intent.kind==='DELIVERY'||intent.kind==='PICKUP'){
    if(intent.kind==='DELIVERY'&&!restaurantWhatsappAiDeliveryEnabled())return reply('No momento não consigo cotar delivery por aqui. Solicite um atendente.');
    if(intent.kind==='PICKUP'&&!restaurantWhatsappAiCheckoutEnabled())return reply(FRIENDLY_PAYMENT_HELP);
    await saveCart(db,identity,{...state,friendlyMode:intent.kind,delivery:null,friendlyPayment:null});
    return reply(intent.kind==='DELIVERY'?FRIENDLY_ADDRESS:'Combinado! 🛍️ Retirada no restaurante. '+(restaurantWhatsappAiPixEnabled()&&await whatsappPixSettingsReady(db,identity.restaurantId)?'Quer pagar por Pix ou em dinheiro?':'Quer pagar em dinheiro?'));
  }
  if(intent.kind==='ADDRESS'){
    if(state.friendlyMode!=='DELIVERY'||!restaurantWhatsappAiDeliveryEnabled())return reply(FRIENDLY_ADDRESS);
    const parsed=parseDeliveryQuoteCommand('entrega '+state.token+' | '+intent.fields.join(' | '));
    return parsed?{kind:'DELIVERY',command:parsed}:reply(FRIENDLY_ADDRESS);
  }
  if(intent.kind==='PIX'||intent.kind==='CASH'){
    if(!restaurantWhatsappAiCheckoutEnabled()||(intent.kind==='PIX'&&(!restaurantWhatsappAiPixEnabled()||!await whatsappPixSettingsReady(db,identity.restaurantId))))return reply('Essa forma de pagamento está indisponível por aqui no momento. Solicite um atendente. 😊');
    const mode=state.friendlyMode;
    if(!mode)return reply('Você prefere receber em casa 🛵 ou retirar no restaurante 🛍️? Responda "quero entrega" ou "vou retirar".');
    const draft=mode==='DELIVERY'?state.delivery:null;
    if(mode==='DELIVERY'&&(!draft||draft.expiresAtMs<=Date.now()))return reply(FRIENDLY_ADDRESS);
    const amountCents=draft?.totalCents??state.quote.totalCents;
    if(amountCents<=0)return reply(FRIENDLY_UNAVAILABLE);
    // Snapshot only, no personal fields, payment or side effects yet.
    const payment={mode,method:intent.kind,cartToken:state.token,deliveryCode:draft?.code??null,amountCents,
      expiresAtMs:Math.min(Date.now()+5*60_000,draft?.expiresAtMs??Number.MAX_SAFE_INTEGER)};
    await saveCart(db,identity,{...state,friendlyPayment:payment});
    return reply(friendlyPaymentPrompt(mode,intent.kind,amountCents));
  }
  if(intent.kind==='FINALIZE'){
    if(!restaurantWhatsappAiCheckoutEnabled()||(intent.method==='PIX'&&(!restaurantWhatsappAiPixEnabled()||!await whatsappPixSettingsReady(db,identity.restaurantId))))return reply(FRIENDLY_PAYMENT_HELP);
    const pending=state.friendlyPayment;
    if(!pending||pending.expiresAtMs<=Date.now()||pending.cartToken!==state.token||pending.mode!==intent.mode||
        pending.method!==intent.method||pending.amountCents!==intent.amountCents||state.friendlyMode!==intent.mode)return reply(FRIENDLY_PAYMENT_HELP);
    const draft=intent.mode==='DELIVERY'?state.delivery:null;
    if(intent.mode==='DELIVERY'&&(!draft||draft.code!==pending.deliveryCode||draft.expiresAtMs<=Date.now()))return reply(FRIENDLY_ADDRESS);
    if((draft?.totalCents??state.quote.totalCents)!==pending.amountCents)return reply(FRIENDLY_STALE);
    const value='finalizar '+(draft?'entrega ':'')+state.token+(draft?' '+draft.code:'')+' '+(intent.method==='PIX'?'pix':'dinheiro')+' '+intent.name;
    if(intent.method==='PIX'){
      const parsed=parseWhatsappPixCommand(value);
      return parsed?{kind:'PIX',command:parsed}:reply(FRIENDLY_PAYMENT_HELP);
    }
    if(draft){
      const parsed=parseDeliveryFinalizeCommand(value);
      return parsed?{kind:'DELIVERY_CASH',command:parsed}:reply(FRIENDLY_PAYMENT_HELP);
    }
    const parsed=parsePickupCheckoutCommand(value);
    return parsed?{kind:'PICKUP_CASH',command:parsed}:reply(FRIENDLY_PAYMENT_HELP);
  }
  return reply(FRIENDLY_HELP);
}

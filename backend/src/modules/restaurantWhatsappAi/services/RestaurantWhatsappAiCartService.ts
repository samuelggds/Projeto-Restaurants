import { OrderType } from '@prisma/client';
import { restaurantWhatsappAiCheckoutEnabled } from '../domain/restaurantWhatsappAiCheckoutPolicy.js';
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
function summarize(state:CartState,description:string[],prefix='Carrinho para retirada:') {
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
  return {...state,lines,quote,token:newCartToken('c'),confirmed:false,proposal:null,configuration:null,delivery:null,deliveryAttempts:0};
}
type Operation=CartCommand|{kind:'PROPOSE';lines:CartLine[]};

async function runCart(db:TenantDbClient,restaurantId:number,state:CartState,command:Operation):Promise<CartResult> {
  const unchanged=(body:string)=>({state,body});
  if(command.kind==='HELP')return unchanged(CART_HELP);
  if(command.kind==='CLEAR') {
    if(command.token!==state.token)return unchanged(CART_STALE);
    return {state:emptyCartState(),body:'Carrinho limpo. Nenhum pedido foi criado.'};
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
    return {state:{...state,menu,configuration:null,proposal:null},body:[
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
      return {state:{...state,configuration:{token,entry},proposal:null},body:[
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
    return {state:next,body:summarize(next,priced.descriptions)};
  }
  if(command.kind==='PROPOSE') {
    const lines=appendCartLines(state.lines,command.lines);
    if(!lines)return unchanged(CART_UNAVAILABLE);
    const priced=await quoteCart(db,restaurantId,lines);
    if(!priced)return unchanged(CART_UNAVAILABLE);
    const token=newCartToken('p');
    return {state:{...state,proposal:{token,lines,quote:priced.quote}},body:[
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
    return {state:next,body:summarize(next,priced.descriptions)};
  }
  if(command.kind==='SHOW') {
    if(!state.lines.length)return unchanged('Seu carrinho está vazio. Envie "montar pedido".');
    const priced=isAvailable?await quoteCart(db,restaurantId,state.lines):null;
    if(!priced) {
      const next=updatedCart(state,state.lines,null);
      return {state:next,body:summarize(next,state.lines.map((line,i)=>String(i+1)+'. Item indisponível ou desatualizado — qtd '+line.quantity))};
    }
    const changed=state.quote?.fingerprint!==priced.quote.fingerprint;
    const next=changed?updatedCart(state,state.lines,priced.quote):state;
    return {state:next,body:summarize(next,priced.descriptions)};
  }
  if(command.token!==state.token)return unchanged(CART_STALE);
  if(command.kind==='CONFIRM') {
    const priced=await quoteCart(db,restaurantId,state.lines);
    if(!priced) {
      const next=updatedCart(state,state.lines,null);
      return {state:next,body:summarize(next,state.lines.map((line,i)=>String(i+1)+'. Item a revisar — qtd '+line.quantity),CART_UNAVAILABLE)};
    }
    if(state.quote?.fingerprint!==priced.quote.fingerprint) {
      const next=updatedCart(state,state.lines,priced.quote);
      return {state:next,body:summarize(next,priced.descriptions,'A cotação mudou. Revise antes de confirmar:')};
    }
    const next={...state,confirmed:true,proposal:null,configuration:null,token:newCartToken('c'),delivery:null,deliveryAttempts:0};
    return {state:next,body:summarize(next,priced.descriptions,'Cotação confirmada. Você ainda pode alterar o carrinho:')};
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
  return {state:next,body:summarize(next,priced?.descriptions||lines.map((line,i)=>String(i+1)+'. Item a revisar — qtd '+line.quantity))};
}

/** Internal only: caller MUST hold the authenticated active conversation
 * row lock in this same transaction. No externally callable route.
 */
export async function applyRestaurantWhatsappAiCart(db:TenantDbClient,identity:Identity,command:Operation) {
  const state=await loadCart(db,identity);
  if(!state)return null;
  const result=await runCart(db,identity.restaurantId,state,command);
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
  if(!state||state.token!==token||!state.confirmed||!state.quote||state.proposal||!state.lines.length)return null;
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
  await saveCart(db,identity,{...state,delivery:null,deliveryAttempts:(state.deliveryAttempts||0)+1});
  return {scope,cartFingerprint:state.quote.fingerprint};
}

export async function finishWhatsappDeliveryQuote(db:TenantDbClient,identity:Identity,token:string,
  expected:{scope:{fingerprint:string};cartFingerprint:string},address:DeliveryAddress,distanceMeters:number) {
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
  await saveCart(db,identity,{...state,delivery:draft});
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

import { createHash } from 'node:crypto';
import { MercadoPagoConfig, Payment, PaymentRefund } from 'mercadopago';
import { getMercadoPagoAccessToken } from '../../restaurantSettings/services/RestaurantPaymentCredentialsService.js';

async function getAccessToken(restaurantId?: number | null) {
  const normalizedRestaurantId = Number(restaurantId || 0);
  const allowGlobalFallback =
    process.env.NODE_ENV !== 'production' && process.env.ALLOW_GLOBAL_PAYMENT_FALLBACK === 'true';
  if (Number.isSafeInteger(normalizedRestaurantId) && normalizedRestaurantId > 0) {
    return getMercadoPagoAccessToken(normalizedRestaurantId);
  }
  const globalToken = String(process.env.MP_ACCESS_TOKEN || '').trim();
  const token = allowGlobalFallback ? globalToken : '';

  if (!token) {
    throw new Error(
      'Pagamento Mercado Pago indisponivel. Configure access token do Mercado Pago nas configuracoes do restaurante.',
    );
  }

  return token;
}

function mercadoPagoApiBaseUrl() {
  return String(process.env.MP_API_BASE_URL || 'https://api.mercadopago.com')
    .trim()
    .replace(/\/+$/, '');
}

async function mercadoPagoJson<T>(
  restaurantId: number | null | undefined,
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown; idempotencyKey?: string; expectedConnection?:string } = {},
): Promise<T> {
  const accessToken = options.expectedConnection?await getMercadoPagoAccessToken(Number(restaurantId),options.expectedConnection):await getAccessToken(restaurantId);
  const response = await fetch(`${mercadoPagoApiBaseUrl()}${path}`, {
    method: options.method || 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(options.idempotencyKey ? { 'X-Idempotency-Key': options.idempotencyKey } : {}),
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  const payload = (await response.json().catch(() => ({}))) as T & {
    message?: unknown;
    error?: unknown;
  };
  if (!response.ok) {
    throw new Error(
      String(payload?.message || payload?.error || 'Mercado Pago recusou a operação.'),
    );
  }
  return payload;
}

export async function getMercadoPagoClient(restaurantId?: number | null) {
  return new MercadoPagoConfig({
    accessToken: await getAccessToken(restaurantId),
  });
}

export async function getMercadoPagoPaymentApi(restaurantId?: number | null) {
  return new Payment(await getMercadoPagoClient(restaurantId));
}

export async function getMercadoPagoPaymentRefundApi(restaurantId?: number | null) {
  return new PaymentRefund(await getMercadoPagoClient(restaurantId));
}

type LegacyPreferenceBody = {
  items?: Array<{
    id?: string;
    title?: string;
    description?: string;
    quantity?: number;
    unit_price?: number;
  }>;
  external_reference?: string;
  payer?: { email?: string };
  back_urls?: { success?: string; failure?: string; pending?: string };
  expiration_time?: string;
  payment_method?: {
    not_allowed_types?: string[];
    not_allowed_ids?: string[];
    max_installments?: number;
  };
};

export type MercadoPagoOrder = {
  id?: string;
  status?: string;
  status_detail?: string;
  external_reference?: string;
  total_amount?: string | number;
  total_paid_amount?: string | number;
  checkout_url?: string;
  user_id?: string | number;
  currency?: string;
  type?: string;
};

function normalizeAmount(value: unknown) {
  const amount = Number(value || 0);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Valor inválido para checkout Mercado Pago.');
  }
  return amount.toFixed(2);
}

/**
 * Compatibilidade temporária com o chamador existente de Checkout Pro.
 * A aplicação nova do Mercado Pago usa Orders API; portanto este adaptador
 * converte o corpo legado de Preference em POST /v1/orders e devolve o shape
 * mínimo que o serviço de checkout já espera (`id` + `init_point`).
 */
export function mercadoPagoCheckoutIdempotencyKey(value: unknown) {
  const digest = Buffer.from(
    createHash('sha256')
      .update(String(value || '').trim())
      .digest()
      .subarray(0, 16),
  );
  digest[6] = (digest[6] & 0x0f) | 0x50;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const hex = digest.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function getMercadoPagoPreferenceApi(restaurantId?: number | null) {
  return {
    create: async ({
      body,
      idempotencyKey,
    }: {
      body: LegacyPreferenceBody;
      idempotencyKey?: string;
    }) => {
      const items = Array.isArray(body.items) ? body.items : [];
      const total = items.reduce(
        (sum, item) => sum + Number(item.unit_price || 0) * Number(item.quantity || 0),
        0,
      );
      const externalReference = String(body.external_reference || '').trim();
      if (!externalReference || !items.length) {
        throw new Error('Checkout Mercado Pago incompleto.');
      }
      const orderBody = {
        type: 'online',
        processing_mode: 'manual',
        capture_mode: 'automatic_async',
        total_amount: normalizeAmount(total),
        external_reference: externalReference,
        ...(body.expiration_time ? { expiration_time: String(body.expiration_time).trim() } : {}),
        ...(body.payer?.email ? { payer: { email: String(body.payer.email).trim() } } : {}),
        config: {
          online: {
            ...(body.back_urls?.success ? { success_url: body.back_urls.success } : {}),
            ...(body.back_urls?.failure ? { failure_url: body.back_urls.failure } : {}),
            ...(body.back_urls?.pending ? { pending_url: body.back_urls.pending } : {}),
            auto_return: 'approved',
          },
          ...(body.payment_method ? { payment_method: body.payment_method } : {}),
        },
        items: items.map((item) => ({
          external_code: String(item.id || externalReference).slice(0, 64),
          title: String(item.title || 'Pedido').slice(0, 256),
          ...(item.description ? { description: String(item.description).slice(0, 256) } : {}),
          quantity: Number(item.quantity || 1),
          unit_price: normalizeAmount(item.unit_price),
        })),
      };
      const response = await mercadoPagoJson<MercadoPagoOrder>(restaurantId, '/v1/orders', {
        method: 'POST',
        body: orderBody,
        idempotencyKey:
          String(idempotencyKey || '').trim() || `${externalReference}-base`.slice(0, 128),
      });
      const id = String(response.id || '').trim();
      const checkoutUrl = String(response.checkout_url || '').trim();
      if (!id || !checkoutUrl) {
        throw new Error('Mercado Pago não retornou a order ou o link de checkout.');
      }
      return { id, init_point: checkoutUrl };
    },
  };
}

export async function getMercadoPagoOrderApi(restaurantId?: number | null) {
  return {
    search: (externalReference: string, beginDate: Date, endDate = new Date()) => {
      const query = new URLSearchParams({
        external_reference: externalReference,
        begin_date: beginDate.toISOString(),
        end_date: endDate.toISOString(),
        type: 'online',
        page: '1',
        page_size: '2',
      });
      return mercadoPagoJson<{ data?: MercadoPagoOrder[]; paging?: { total?: number } }>(
        restaurantId,
        `/v1/orders?${query.toString()}`,
      );
    },
    get: (orderId: string) =>
      mercadoPagoJson<MercadoPagoOrder>(
        restaurantId,
        `/v1/orders/${encodeURIComponent(String(orderId || '').trim())}`,
      ),
    cancel: (orderId: string, idempotencyKey: string) =>
      mercadoPagoJson<MercadoPagoOrder>(
        restaurantId,
        `/v1/orders/${encodeURIComponent(String(orderId || '').trim())}/cancel`,
        {
          method: 'POST',
          idempotencyKey: String(idempotencyKey || '').trim(),
        },
      ),
  };
}

/** Recover by a server-generated reference only. A zero or ambiguous result
 * is not evidence that no charge exists. Never issue a new charge here. */
export async function searchMercadoPagoPixByReference(restaurantId:number,orderId:number,createdAt:Date,expectedConnection:string) {
  if(!Number.isSafeInteger(restaurantId)||restaurantId<=0||!Number.isSafeInteger(orderId)||orderId<=0)return null;
  const externalReference='orderpix:'+restaurantId+':'+orderId;
  const params=new URLSearchParams({external_reference:externalReference,sort:'date_created',criteria:'desc',
    range:'date_created',begin_date:new Date(createdAt.getTime()-60_000).toISOString(),
    end_date:new Date().toISOString(),limit:'2',offset:'0'});
  const response=await mercadoPagoJson<{paging?:{total?:number};results?:Array<{id?:string|number;external_reference?:string;payment_method_id?:string}>}>(
    restaurantId,'/v1/payments/search?'+params.toString(),{expectedConnection});
  if(response.paging?.total!==1||!Array.isArray(response.results)||response.results.length!==1)return null;
  const candidate=response.results[0];
  if(candidate.external_reference!==externalReference||candidate.payment_method_id!=='pix'||
      (typeof candidate.id==='number'&&!Number.isSafeInteger(candidate.id)))return null;
  const id=String(candidate.id||'');
  return /^[1-9][0-9]{0,31}$/u.test(id)?id:null;
}

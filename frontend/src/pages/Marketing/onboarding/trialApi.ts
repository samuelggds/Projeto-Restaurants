import axios from 'axios';
import api from '../../../Services/api';
import { toUserFacingErrorMessage } from '../../../shared/errors/userFacingError';
import type { RestaurantCategory } from '../../../config/restaurantCategory';

export type TrialPlanCode = 'BASICO' | 'PREMIUM';
export type TrialPlan = {
  code: TrialPlanCode;
  name: string;
  monthlyFee: number;
  trialDays: number;
};
export type TrialChallenge = { challenge: string; expiresInMinutes: number };
export type TrialAccess = { adminPath: string; menuPath: string; trialEndsAt: string };
export type TrialMenuSession = { menuToken: string; expiresAt: string };
export type TrialMenuItem = {
  name: string;
  category: string;
  description: string;
  price: number | null;
  imageId: string | null;
  image: string | null;
};
export type TrialMenuProduct = Omit<TrialMenuItem, 'image' | 'price'> & { price: number };

export type TrialDetails = {
  email: string;
  restaurantName: string;
  ownerName: string;
  whatsapp: string;
  whatsappNotifications: boolean;
  category: RestaurantCategory;
  plan: TrialPlanCode;
  quotedMonthlyFee: number;
  quotedTrialDays: number;
};

// Public signup is independent of any restaurant session already open in this browser.
const publicRequest = () => ({
  baseURL: api.defaults.baseURL,
  timeout: api.defaults.timeout,
  withCredentials: false,
  skipBaseUrlFallback: true,
});

export async function getTrialAvailability(signal: AbortSignal) {
  const { data } = await axios.get('/restaurant-trials/availability', {
    ...publicRequest(),
    signal,
  });
  if (typeof data?.available !== 'boolean' || typeof data?.manualApproval !== 'boolean') {
    throw new Error('Disponibilidade não confirmada.');
  }
  return data.available ? 'enabled' : 'contact';
}

export async function loadTrialPlans(signal: AbortSignal): Promise<TrialPlan[]> {
  const { data } = await axios.get('/platform/plans', { ...publicRequest(), signal });
  if (!Array.isArray(data?.plans)) return [];
  return data.plans.filter(
    (plan: TrialPlan | null) =>
      plan &&
      (plan.code === 'BASICO' || plan.code === 'PREMIUM') &&
      typeof plan.name === 'string' &&
      plan.name.trim() &&
      Number.isFinite(plan.monthlyFee) &&
      plan.monthlyFee > 0 &&
      Number.isInteger(plan.trialDays) &&
      plan.trialDays > 0,
  );
}

export async function requestTrialCode(email: string): Promise<TrialChallenge> {
  const { data } = await axios.post('/restaurant-trials/challenge', { email }, publicRequest());
  if (
    typeof data?.challenge !== 'string' ||
    !data.challenge ||
    !Number.isInteger(data.expiresInMinutes) ||
    data.expiresInMinutes <= 0
  ) {
    throw new Error('Código não confirmado.');
  }
  return data;
}

export async function verifyTrialMenu(email: string, challenge: string, code: string) {
  const { data } = await axios.post<TrialMenuSession>(
    '/restaurant-trials/menu-session',
    { email, challenge, code },
    publicRequest(),
  );
  if (!data?.menuToken || !Number.isFinite(Date.parse(data.expiresAt))) {
    throw new Error('Não foi possível confirmar a sessão do cardápio.');
  }
  return data;
}

export async function readTrialMenuPhoto(
  menuToken: string,
  imageDataUrl: string,
  photoMode: 'menu' | 'product',
  signal: AbortSignal,
) {
  const { data } = await axios.post<{
    items: (Pick<TrialMenuItem, 'name' | 'category' | 'price'> & { description: string | null })[];
  }>(
    '/restaurant-trials/menu-preview',
    { menuToken, imageDataUrl, photoMode },
    { ...publicRequest(), timeout: 180_000, signal },
  );
  if (!Array.isArray(data?.items)) throw new Error('Não foi possível ler os produtos da foto.');
  // Older API versions can include crops here. Only text and price belong in the draft.
  return data.items.map(({ name, category, description, price }) => ({
    name,
    category,
    description: description || '',
    price,
  }));
}

export async function generateTrialProductPhoto(
  menuToken: string,
  name: string,
  description: string,
  signal: AbortSignal,
  variationId?: string,
) {
  const { data } = await axios.post<{ imageId: string; image: string }>(
    '/restaurant-trials/menu-image',
    { menuToken, name, description, ...(variationId ? { variationId } : {}) },
    { ...publicRequest(), timeout: 300_000, signal },
  );
  if (!data?.imageId || !data.image) throw new Error('Não foi possível carregar a imagem gerada.');
  return data;
}

export async function uploadTrialProductPhoto(
  menuToken: string,
  image: string,
  signal: AbortSignal,
) {
  const { data } = await axios.post<{ imageId: string; image: string }>(
    '/restaurant-trials/menu/upload-photo',
    { menuToken, image },
    { ...publicRequest(), signal },
  );
  if (!data?.imageId || !data.image) throw new Error('Não foi possível salvar a foto escolhida.');
  return data;
}

export type TrialStorefront = {
  coverImageId?: string;
  logoImageId?: string;
  banners?: Array<{
    title: string;
    description?: string;
    highlight?: string;
    templateIndex?: number;
    imageId?: string;
  }>;
};

export type TrialProof =
  | { challenge: string; code: string }
  | {
      menuToken: string;
      menuItems?: TrialMenuProduct[];
      storefront?: TrialStorefront;
    };

export type OpeningStatus = {
  status: 'AWAITING_PAYMENT' | 'PAID' | 'PENDING' | 'APPROVED' | 'REJECTED';
  plan?: TrialPlanCode;
  monthlyFee?: number;
  trialDays?: number;
  trialEndsAt?: string;
  adminPath?: string;
  refundStatus?: 'PENDING' | 'FAILED' | 'REFUNDED' | null;
  rejectionReason?: string;
};
export type OpeningReceipt = OpeningStatus & TrialMenuSession & { requestId: string };
export type TrackingProof = { email: string } & (
  { challenge: string; code: string } | { menuToken: string }
);

function readOpeningStatus(data: OpeningStatus): OpeningStatus {
  const validPlan = data?.plan === 'BASICO' || data?.plan === 'PREMIUM';
  const terms = {
    ...(validPlan && Number.isFinite(data.monthlyFee) && data.monthlyFee > 0
      ? { plan: data.plan, monthlyFee: data.monthlyFee }
      : {}),
    ...(Number.isInteger(data?.trialDays) && data.trialDays > 0
      ? { trialDays: data.trialDays }
      : {}),
  };
  if (['AWAITING_PAYMENT', 'PAID', 'PENDING'].includes(data?.status)) {
    return { status: data.status, ...terms };
  }
  if (data?.status === 'REJECTED') {
    return {
      status: data.status,
      ...terms,
      refundStatus: data.refundStatus ?? null,
      rejectionReason: typeof data.rejectionReason === 'string' ? data.rejectionReason : undefined,
    };
  }
  if (data?.status === 'APPROVED') {
    const trialEndsAt =
      typeof data.trialEndsAt === 'string' && Number.isFinite(Date.parse(data.trialEndsAt))
        ? data.trialEndsAt
        : undefined;
    if (!data.adminPath) return { status: 'APPROVED', ...terms, trialEndsAt };
    if (
      typeof data.adminPath === 'string' &&
      /^\/[a-z0-9]+(?:-[a-z0-9]+)*\/admin\/[\w-]+$/u.test(data.adminPath)
    )
      return { status: 'APPROVED', adminPath: data.adminPath, ...terms, trialEndsAt };
  }
  throw new Error('Não foi possível confirmar a situação do cadastro.');
}

export async function requestRestaurantOpening(
  payload: TrialDetails & { password: string } & TrialProof,
): Promise<OpeningReceipt> {
  const { data } = await axios.post('/restaurant-trials/requests', payload, publicRequest());
  if (
    typeof data?.requestId !== 'string' ||
    !data.requestId ||
    typeof data.menuToken !== 'string' ||
    !data.menuToken ||
    !Number.isFinite(Date.parse(data.expiresAt))
  )
    throw new Error('Cadastro não confirmado.');
  return {
    ...readOpeningStatus(data),
    requestId: data.requestId,
    menuToken: data.menuToken,
    expiresAt: data.expiresAt,
  };
}

export async function checkOpeningStatus(proof: TrackingProof): Promise<OpeningStatus> {
  const { data } = await axios.post('/restaurant-trials/status', proof, publicRequest());
  return readOpeningStatus(data);
}

export async function submitRestaurantOpening(proof: TrackingProof) {
  const { data } = await axios.post('/restaurant-trials/submit', proof, publicRequest());
  return readOpeningStatus(data);
}

export function trialRequestError(error: unknown, fallback: string) {
  if (axios.isAxiosError(error)) {
    if (error.response?.status === 429)
      return toUserFacingErrorMessage(
        error.response?.data?.error,
        'Muitas tentativas em sequência. Aguarde alguns minutos para tentar novamente.',
      );
    return toUserFacingErrorMessage(error.response?.data?.error, fallback);
  }
  return fallback;
}

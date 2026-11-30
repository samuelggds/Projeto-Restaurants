import { isRestaurantOpenForOrders } from '../../orders/utils/restaurantAvailability.js';

export const DEFAULT_WHATSAPP_AI_PREFERENCES = {
  whatsappAiEnabled: true,
  whatsappAiTypingEnabled: true,
  whatsappAiMinDelaySeconds: 3,
  whatsappAiBusinessHoursOnly: false,
} as const;

type PreferenceInput = { [K in keyof typeof DEFAULT_WHATSAPP_AI_PREFERENCES]?: unknown };

function optionalBoolean(value: unknown, label: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') throw new Error(label + ': informe verdadeiro ou falso.');
  return value;
}

export function normalizeWhatsappAiPreferences(input: PreferenceInput) {
  const delay = input.whatsappAiMinDelaySeconds;
  if (delay !== undefined && (typeof delay !== 'number' || !Number.isInteger(delay) || delay < 0 || delay > 15)) {
    throw new Error('O intervalo de resposta deve ser um número inteiro entre 0 e 15 segundos.');
  }
  return {
    whatsappAiEnabled: optionalBoolean(input.whatsappAiEnabled, 'Atendimento automático'),
    whatsappAiTypingEnabled: optionalBoolean(input.whatsappAiTypingEnabled, 'Simular digitação'),
    whatsappAiMinDelaySeconds: delay as number | undefined,
    whatsappAiBusinessHoursOnly: optionalBoolean(input.whatsappAiBusinessHoursOnly, 'Horário de atendimento'),
  };
}

export function whatsappAiMayRespond(settings: {
  whatsappAiEnabled: boolean;
  whatsappAiBusinessHoursOnly: boolean;
  isOpenForOrders: boolean;
  businessHours: unknown;
  timezone: string | null;
}, now = new Date()): boolean {
  return settings.whatsappAiEnabled && (!settings.whatsappAiBusinessHoursOnly ||
    isRestaurantOpenForOrders(settings.isOpenForOrders, settings.businessHours, now, settings.timezone));
}

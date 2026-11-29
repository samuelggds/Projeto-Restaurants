import { createHash } from 'node:crypto';

export const RESTAURANT_WHATSAPP_AUDIO_MODEL = 'gpt-transcribe';
export const MAX_AUDIO_SECONDS = 30;
export const MAX_AUDIO_BYTES = 1024 * 1024;
export const AUDIO_PCM_RATE = 16000;
export const MAX_PCM_BYTES = MAX_AUDIO_SECONDS * AUDIO_PCM_RATE * 2;
// Reserve one full minute to allow provider rounding; provider duration
// usage is mandatory before settling. Prices must be verified before rollout.
export const AUDIO_HOLD_MICROS = 4500n;
export const AUDIO_CONSENT_MINUTES = 30;
export const AUDIO_CONSENT_ACCEPT = 'autorizo transcricao pela openai';
export const AUDIO_CONSENT_REVOKE = 'revogo autorizacao de audio';
export const AUDIO_CONSENT_NOTICE =
  'Para interpretar áudio, precisamos enviar a gravação à OpenAI para transcrição. Não envie CPF, endereço, dados de pagamento ou outras informações pessoais. Você pode continuar por texto. Se concordar, escreva: autorizo transcricao pela openai. Depois reenvie o áudio. A autorização dura 30 minutos e pode ser revogada escrevendo: revogo autorizacao de audio.';
export const AUDIO_RETRY_REPLY = 'Não consegui interpretar o áudio com segurança. Envie seu pedido por texto ou uma gravação de até 30 segundos.';

export function restaurantWhatsappAudioEnabled() {
  return process.env.RESTAURANT_WHATSAPP_AI_AUDIO_ENABLED === 'true';
}

export function audioConsentCommand(value: unknown): 'GRANT' | 'REVOKE' | null {
  if (typeof value !== 'string' || Buffer.byteLength(value,'utf8') > 120) return null;
  const normalized = value.trim().normalize('NFD').replace(/[\u0300-\u036f]/gu,'').toLowerCase();
  if (normalized === AUDIO_CONSENT_ACCEPT) return 'GRANT';
  if (normalized === AUDIO_CONSENT_REVOKE) return 'REVOKE';
  return null;
}

// Different domain from the inbound HMAC; no second call can reuse this hold.
export function audioReservationKey(eventKey: string) {
  return createHash('sha256').update('restaurant-whatsapp-audio-v1:' + eventKey).digest('hex');
}

export function audioUsageCostMicros(seconds: unknown): bigint | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0 || seconds > 60) return null;
  return BigInt(Math.ceil(seconds * 75));
}

export function decodeEvolutionAudioBase64(value: unknown): Buffer | null {
  if (typeof value !== 'string' || !value.length || value.length > Math.ceil(MAX_AUDIO_BYTES / 3) * 4 ||
      value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(value)) return null;
  const bytes = Buffer.from(value,'base64');
  if (bytes.length < 27 || bytes.length > MAX_AUDIO_BYTES ||
      bytes.toString('base64') !== value || bytes.toString('ascii',0,4) !== 'OggS') return null;
  return bytes;
}

/** Canonical mono PCM WAV: no comments, tags, identifiers or arbitrary chunks.
 * The maximum upload duration is enforced on decoded sample count, not on
 * a webhook duration field. Only trusted decoder output may be passed here.
 */
export function pcmToRestaurantWhatsappWav(pcm: Buffer) {
  if (!Buffer.isBuffer(pcm) || pcm.length < 2 || pcm.length > MAX_PCM_BYTES || pcm.length % 2 !== 0) return null;
  const header = Buffer.alloc(44);
  header.write('RIFF',0,'ascii');
  header.writeUInt32LE(pcm.length + 36,4);
  header.write('WAVEfmt ',8,'ascii');
  header.writeUInt32LE(16,16);
  header.writeUInt16LE(1,20);
  header.writeUInt16LE(1,22);
  header.writeUInt32LE(AUDIO_PCM_RATE,24);
  header.writeUInt32LE(AUDIO_PCM_RATE * 2,28);
  header.writeUInt16LE(2,32);
  header.writeUInt16LE(16,34);
  header.write('data',36,'ascii');
  header.writeUInt32LE(pcm.length,40);
  return {wav:Buffer.concat([header,pcm]),seconds:pcm.length / (AUDIO_PCM_RATE * 2)};
}

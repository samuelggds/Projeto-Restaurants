import OpenAI, { toFile } from 'openai';
import { RESTAURANT_WHATSAPP_AUDIO_MODEL, audioUsageCostMicros } from '../domain/restaurantWhatsappAiAudioPolicy.js';
import { decodeRestaurantWhatsappAudio, type CanonicalAudio } from './RestaurantWhatsappAiAudioDecoder.js';

export type RestaurantWhatsappAiAudioPipeline = {
  decode: (bytes: Buffer) => Promise<CanonicalAudio | null>;
  transcribe: (wav: Buffer) => Promise<{ text: string | null; seconds: number | null }>;
};

export function createRestaurantWhatsappAiAudioPipeline(): RestaurantWhatsappAiAudioPipeline | null {
  const apiKey = String(process.env.OPENAI_API_KEY || '').trim();
  if (!apiKey) return null;
  const client = new OpenAI({ apiKey, baseURL:'https://api.openai.com/v1', timeout:25_000, maxRetries:0 });
  return {
    decode: decodeRestaurantWhatsappAudio,
    async transcribe(wav) {
      const file = await toFile(wav, 'voice.wav', { type:'audio/wav' });
      const result = await client.audio.transcriptions.create({
        file, model:RESTAURANT_WHATSAPP_AUDIO_MODEL, language:'pt', response_format:'json', stream:false,
      });
      const usage = result.usage;
      const seconds = usage?.type === 'duration' ? usage.seconds : null;
      return {
        text: typeof result.text === 'string' ? result.text : null,
        seconds: audioUsageCostMicros(seconds) !== null ? seconds : null,
      };
    },
  };
}

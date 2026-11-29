import assert from 'node:assert/strict';
import test from 'node:test';
import {
  audioConsentCommand, audioReservationKey, audioUsageCostMicros, decodeEvolutionAudioBase64,
  MAX_AUDIO_BYTES, MAX_PCM_BYTES, pcmToRestaurantWhatsappWav,
} from './restaurantWhatsappAiAudioPolicy.js';
import { isOggOpusAudio } from '../services/RestaurantWhatsappAiAudioDecoder.js';

test('audio permission requires the exact customer command and can be revoked', () => {
  assert.equal(audioConsentCommand(' Autorizo transcrição pela OpenAI '),'GRANT');
  assert.equal(audioConsentCommand('revogo autorização de áudio'),'REVOKE');
  assert.equal(audioConsentCommand('sim'),null);
  assert.equal(audioConsentCommand('nao autorizo transcricao pela openai'),null);
  assert.equal(audioConsentCommand('autorizo transcricao pela openai e pagamento'),null);
});

test('audio reserves use a separate deterministic key and metering rejects ambiguous duration', () => {
  const event = 'a'.repeat(64);
  assert.notEqual(audioReservationKey(event),event);
  assert.equal(audioReservationKey(event),audioReservationKey(event));
  assert.notEqual(audioReservationKey(event),audioReservationKey('b'.repeat(64)));
  assert.equal(audioUsageCostMicros(10),750n);
  assert.equal(audioUsageCostMicros(0.01),1n);
  assert.equal(audioUsageCostMicros(60),4500n);
  for (const bad of [0,-1,60.01,Infinity,NaN,null,'10']) assert.equal(audioUsageCostMicros(bad),null);
});

test('reject unbounded, malformed and non-Opus media before decoding', () => {
  const ogg = Buffer.alloc(47);
  ogg.write('OggS',0,'ascii');
  ogg[5] = 2;
  ogg[26] = 1;
  ogg[27] = 19;
  ogg.write('OpusHead',28,'ascii');
  ogg[36] = 1;
  ogg[37] = 1;
  assert.deepEqual(decodeEvolutionAudioBase64(ogg.toString('base64')),ogg);
  assert.equal(isOggOpusAudio(ogg),true);
  const malformed = Buffer.from(ogg);
  malformed.write('BadCodec',28,'ascii');
  assert.equal(isOggOpusAudio(malformed),false);
  assert.equal(decodeEvolutionAudioBase64('https://example.test/audio'),null);
  assert.equal(decodeEvolutionAudioBase64('OggS'),null);
  assert.equal(decodeEvolutionAudioBase64(Buffer.alloc(MAX_AUDIO_BYTES + 1).toString('base64')),null);
});

test('canonical WAV has no metadata and cannot exceed the decoded duration limit', () => {
  const pcm = Buffer.alloc(32000);
  const audio = pcmToRestaurantWhatsappWav(pcm);
  assert.ok(audio);
  assert.equal(audio.seconds,1);
  assert.equal(audio.wav.length,32044);
  assert.equal(audio.wav.toString('ascii',0,4),'RIFF');
  assert.equal(audio.wav.toString('ascii',8,16),'WAVEfmt ');
  assert.equal(audio.wav.readUInt32LE(24),16000);
  assert.equal(audio.wav.readUInt16LE(22),1);
  assert.equal(audio.wav.toString('ascii',36,40),'data');
  assert.equal(audio.wav.readUInt32LE(40),32000);
  assert.equal(pcmToRestaurantWhatsappWav(Buffer.alloc(MAX_PCM_BYTES+2)),null);
  assert.equal(pcmToRestaurantWhatsappWav(Buffer.alloc(3)),null);
});

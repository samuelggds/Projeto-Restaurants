import { spawn } from 'node:child_process';
import {
  AUDIO_PCM_RATE, MAX_AUDIO_BYTES, MAX_AUDIO_SECONDS, MAX_PCM_BYTES,
  pcmToRestaurantWhatsappWav,
} from '../domain/restaurantWhatsappAiAudioPolicy.js';

export type CanonicalAudio = NonNullable<ReturnType<typeof pcmToRestaurantWhatsappWav>>;
let activeDecodes = 0;

/** Restrict input to ordinary Ogg Opus. The decoder is still a trust boundary:
 * force the demuxer and codec, restrict protocols to pipes, bound wall time,
 * output bytes, threads and simultaneous processes. No temp files or URLs.
 */
export function isOggOpusAudio(bytes: Buffer) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 47 || bytes.length > MAX_AUDIO_BYTES ||
      bytes.toString('ascii',0,4) !== 'OggS' || bytes[4] !== 0 || bytes[5] !== 2) return false;
  const segments = bytes[26];
  const firstPacket = 27 + segments;
  return segments > 0 && bytes[27] === 19 && firstPacket + 19 <= bytes.length &&
    bytes.toString('ascii',firstPacket,firstPacket + 8) === 'OpusHead' &&
    bytes[firstPacket + 8] === 1 &&
    (bytes[firstPacket + 9] === 1 || bytes[firstPacket + 9] === 2) &&
    bytes[firstPacket + 18] === 0;
}

export async function decodeRestaurantWhatsappAudio(bytes: Buffer): Promise<CanonicalAudio | null> {
  if (!isOggOpusAudio(bytes) || activeDecodes >= 2) return null;
  activeDecodes++;
  try {
    return await new Promise<CanonicalAudio | null>(resolve => {
      const child = spawn('ffmpeg', [
        '-hide_banner', '-loglevel', 'error', '-nostdin', '-xerror',
        '-max_alloc', '8388608', '-protocol_whitelist', 'pipe',
        '-threads', '1', '-f', 'ogg', '-c:a', 'opus', '-i', 'pipe:0',
        '-map', '0:a:0', '-vn', '-sn', '-dn', '-threads', '1',
        '-t', String(MAX_AUDIO_SECONDS + 1), '-ac', '1', '-ar', String(AUDIO_PCM_RATE),
        '-c:a', 'pcm_s16le', '-f', 's16le', 'pipe:1',
      ], { stdio: ['pipe','pipe','ignore'], windowsHide: true });
      const chunks: Buffer[] = [];
      let size = 0;
      let failed = false;
      let finished = false;
      const stop = () => {
        failed = true;
        child.kill('SIGKILL');
      };
      const timer = setTimeout(stop, 5000);
      const finish = (value: CanonicalAudio | null) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        resolve(value);
      };
      child.on('error', () => finish(null));
      child.stdout.on('data', (chunk: Buffer) => {
        if (failed) return;
        size += chunk.length;
        if (size > MAX_PCM_BYTES) { stop(); return; }
        chunks.push(chunk);
      });
      child.stdin.on('error', stop);
      child.on('close', code => finish(!failed && code === 0
        ? pcmToRestaurantWhatsappWav(Buffer.concat(chunks)) : null));
      child.stdin.end(bytes);
    });
  } catch {
    return null;
  } finally {
    activeDecodes--;
  }
}

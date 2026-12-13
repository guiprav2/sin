// Turns a rendered AudioBuffer into a WAV, MP3 or Ogg Vorbis file.
// The MP3 and Ogg encoders are WebAssembly builds of LAME and libvorbis (lib/vendor/wasm-media-encoders), loaded the first time they're needed.
import { wav } from './engine.js';

let VENDOR = './vendor/wasm-media-encoders/';

export let FORMATS = {
  wav: { name: 'WAV', mime: 'audio/wav' },
  // Constant bitrate: the encoder writes no Xing header, and without one players misjudge a VBR file's length.
  mp3: { name: 'MP3', mime: 'audio/mpeg', wasm: 'mp3.wasm', opts: { bitrate: 192 } },
  ogg: { name: 'OGG', mime: 'audio/ogg', wasm: 'ogg.wasm', opts: { vbrQuality: 6 } }, // Vorbis q6: around 192 kbit/s
};

let lib;
let library = () => lib ||= import(VENDOR + 'WasmMediaEncoder.min.js').then(() => globalThis.WasmMediaEncoder);

// progress(x), if given, hears how far along it is, from 0 to 1.
export async function encode(buffer, format = 'wav', progress) {
  let f = FORMATS[format];
  if (!f) throw new Error(`Can't export as ${format}. Try ${Object.keys(FORMATS).join(', ')}`);
  if (!f.wasm) return wav(buffer);
  let { createEncoder } = await library();
  let enc = await createEncoder(f.mime, new URL(VENDOR + f.wasm, import.meta.url).href);
  enc.configure({ sampleRate: buffer.sampleRate, channels: Math.min(2, buffer.numberOfChannels), ...f.opts });
  let chans = [0, 1].slice(0, Math.min(2, buffer.numberOfChannels)).map(i => buffer.getChannelData(i)), parts = [], step = 1 << 16;
  // What encode() and finalize() return belongs to the encoder, so each part is copied before the next call.
  for (let i = 0; i < buffer.length; i += step) {
    parts.push(enc.encode(chans.map(c => c.subarray(i, i + step))).slice());
    // Every so often, a pause so the page can show the progress.
    if (progress && (i / step) % 16 === 15) { progress(i / buffer.length); await new Promise(r => setTimeout(r)); }
  }
  parts.push(enc.finalize().slice());
  return new Blob(parts, { type: f.mime });
}

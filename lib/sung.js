// The page's end of singing: asks the bridge (bin/singer.mjs) to sing each phrase of the voice tracks, and keeps what
// comes back by the phrase's key, so a phrase is only sung again when something it's made from changes. See lib/sing.js.
import * as Bridge from './bridge.js';
import { phrases } from './sing.js';

// key → { state: 'singing' | 'ready' | 'failed' | 'waiting', stage, since, began, buffer, error, asked }: since is when
// the stage began (its clock restarts on each), began when the singer took the phrase out of line
let kept = new Map();
let asks = new Map(); // request id → key
let changed = () => {};
let KEEP = 200; // phrases kept in memory, the last ones used

export let onChange = fn => { changed = fn; };

// A WAV the singer made (16-bit mono) as an AudioBuffer, without an AudioContext.
function decode(bytes) {
  let v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), sr = v.getUint32(24, true), at = 12, data = null;
  while (at + 8 <= v.byteLength) {
    let id = String.fromCharCode(...bytes.subarray(at, at + 4)), size = v.getUint32(at + 4, true);
    if (id === 'data') { data = [at + 8, Math.min(size, v.byteLength - at - 8)]; break; }
    at += 8 + size + (size & 1);
  }
  if (!data) throw new Error('No sound in what the singer sent');
  let n = data[1] >> 1, out = new AudioBuffer({ length: Math.max(1, n), sampleRate: sr, numberOfChannels: 1 }), ch = out.getChannelData(0);
  for (let i = 0; i < n; i++) ch[i] = v.getInt16(data[0] + i * 2, true) / 32768;
  return out;
}

function ask(key, plan) {
  let id = crypto.randomUUID(), k = kept.get(key);
  if (!Bridge.send({ type: 'sing.render', id, plan })) return Object.assign(k, { state: 'waiting', error: 'Singing needs the bridge (npm start)' });
  asks.set(id, key);
  Object.assign(k, { state: 'singing', stage: 'In line', error: null, asked: Date.now(), since: Date.now(), began: null });
}

// What the bridge answers: { id, stage } as the singer goes, then { id, wav: base64 } or { id, error }.
export function answer({ id, wav, error, stage }) {
  let key = asks.get(id), k = key && kept.get(key);
  if (stage) {
    if (!k) return;
    // A new stage restarts its clock; the same one with new numbers ("Waiting for free memory (2.1 of 3 GB)") doesn't
    let name = x => (x || '').replace(/\s*\(.*\)$/, '');
    if (name(stage) !== name(k.stage)) {
      k.since = Date.now();
      if (!k.began && !/^(In line|Waiting)/.test(stage)) k.began = k.since;
    }
    if (stage !== k.stage) { k.stage = stage; changed(key); }
    return;
  }
  asks.delete(id);
  if (!k) return;
  try {
    if (error) throw new Error(error);
    Object.assign(k, { state: 'ready', stage: null, took: Date.now() - (k.began || k.asked), buffer: decode(Uint8Array.from(atob(wav), c => c.charCodeAt(0))), error: null });
  } catch (err) { Object.assign(k, { state: 'failed', stage: null, error: err.message }); }
  changed(key);
}

// The phrases of every voice track in the song, each with how it's coming along. Asks for any not sung yet.
// rate: ticks a second.
export function want(song, rate) {
  let out = [];
  for (let t of song.tracks) {
    if (t.type !== 'voice') continue;
    for (let ph of phrases(t, rate)) {
      let k = kept.get(ph.key);
      if (k) { kept.delete(ph.key); kept.set(ph.key, k); } // most recently used last
      else {
        // Asked once the notes have stayed put a moment, so dragging a note doesn't send every step of the way
        kept.set(ph.key, (k = { state: 'singing', stage: 'In line', asked: Date.now(), since: Date.now() }));
        k.timer = setTimeout(() => { k.timer = null; if (kept.get(ph.key) === k) { ask(ph.key, ph.plan); changed(ph.key); } }, 600);
      }
      out.push({ ...ph, track: t, ...k });
    }
  }
  // Phrases being sung that no voice track sings any more (a note changed): stopped, so the singer gets on with these
  let now = new Set(out.map(ph => ph.key));
  for (let [id, key] of asks) if (!now.has(key)) { Bridge.send({ type: 'sing.cancel', id }); asks.delete(id); kept.delete(key); }
  for (let [key, k] of kept) if (k.timer && !now.has(key)) { clearTimeout(k.timer); kept.delete(key); }
  for (let key of kept.keys()) if (kept.size > KEEP && kept.get(key).state !== 'singing') kept.delete(key);
  return out;
}

// Asks again for phrases that waited for the bridge or failed, as when the bridge has just connected.
export function retry() {
  let any = false;
  for (let [key, k] of kept) if (k.state === 'waiting' || k.state === 'failed') { kept.delete(key); any = true; }
  if (any) changed(null);
}

// In words, for the page: "Singing…", "Sung in 52 s", ...
export function describe(k) {
  if (k.state === 'singing') {
    // the seconds before any details, so a narrow label still shows them: "Waiting for free memory… 12 s (2.1 of 3 GB)"
    let [, name, more] = /^(.*?)\s*(\(.*\))?$/.exec(k.stage || 'In line');
    return `${name}… ${Math.round((Date.now() - (k.since || k.asked)) / 1000)} s${more ? ' ' + more : ''}`;
  }
  if (k.state === 'ready') return k.took ? `Sung in ${Math.round(k.took / 1000)} s` : 'Sung';
  if (k.state === 'failed') return `Failed: ${k.error}`;
  return k.error || 'Waiting for the bridge';
}
// How many phrases are being sung or waiting their turn.
export let busy = () => [...kept.values()].filter(k => k.state === 'singing').length;

export let buffer = key => kept.get(key)?.buffer || null;
export let status = key => kept.get(key) || null;

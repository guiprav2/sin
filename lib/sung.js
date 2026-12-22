// The page's end of singing: asks the bridge (bin/singer.mjs) to sing each phrase of the voice tracks, and keeps what
// comes back by the phrase's key, so a phrase is only sung again when something it's made from changes. See lib/sing.js.
import * as Bridge from './bridge.js';
import { phrases } from './sing.js';
import { touring } from './tour/mode.js';

// Sung phrases kept in this browser too (IndexedDB), by the same key, so a reload or going back to a voice heard before
// doesn't ask the bridge again: only a phrase whose notes, words or voice are new is sung. Never in the tour.
// (VERSION goes up with the singer's, bin/singer.mjs, when the singing changes)
let VERSION = 12, SHELF = 600, db = null;
function shelf() {
  if (touring || typeof indexedDB === 'undefined') return Promise.resolve(null);
  return (db ??= new Promise(done => {
    let req = indexedDB.open('sin-sung', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('wav').createIndex('at', 'at');
    req.onsuccess = () => done(req.result);
    req.onerror = () => done(null);
  }));
}
let shelfKey = key => VERSION + ':' + key;
async function fromShelf(key) {
  let d = await shelf();
  if (!d) return null;
  return new Promise(done => {
    let tx = d.transaction('wav', 'readwrite'), st = tx.objectStore('wav'), req = st.get(shelfKey(key));
    req.onsuccess = () => { let x = req.result; if (x) st.put({ ...x, at: Date.now() }, shelfKey(key)); done(x?.bytes || null); };
    req.onerror = () => done(null);
  });
}
async function toShelf(key, bytes) {
  let d = await shelf();
  if (!d) return;
  let tx = d.transaction('wav', 'readwrite'), st = tx.objectStore('wav');
  st.put({ bytes, at: Date.now() }, shelfKey(key));
  // the least recently heard go once there are more than SHELF
  let count = st.count();
  count.onsuccess = () => {
    let over = count.result - SHELF;
    if (over <= 0) return;
    st.index('at').openCursor().onsuccess = e => { let c = e.target.result; if (c && over-- > 0) { c.delete(); c.continue(); } };
  };
}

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
  // (WAV is little-endian, as every computer Sin runs on is; the bytes are copied so they line up for Int16Array)
  let ints = new Int16Array(bytes.slice(data[0], data[0] + n * 2).buffer);
  for (let i = 0; i < n; i++) ch[i] = ints[i] / 32768;
  return out;
}

// Asks the bridge for a phrase: sung, or with cached, only if it has it kept (it answers { missing } if not)
function ask(key, plan, cached = false) {
  let id = crypto.randomUUID(), k = kept.get(key);
  if (!Bridge.send({ type: 'sing.render', id, plan, ...(cached ? { cached: true } : {}) })) return cached || Object.assign(k, { state: 'waiting', error: 'Singing needs the bridge (npm start)' });
  asks.set(id, key);
  if (!cached) Object.assign(k, { state: 'singing', stage: 'In line', error: null, asked: Date.now(), since: Date.now(), began: null });
}

// Sings the phrases that changed since they were last sung (dirty), of one track or all. Returns how many.
export function sing(song, rate, track = null) {
  let n = 0;
  for (let ph of want(song, rate)) if (ph.state === 'dirty' && (!track || ph.track === track)) { ask(ph.key, ph.plan); n++; }
  if (n) changed(null);
  return n;
}

// The bridge's voices (bin/voices.mjs): { singers: [{ id, name, modes, credit, terms, page, ownRisk }], rvc: [{ name,
// credit, terms, page, ownRisk }], catalog: [{ id, kind, name, ships, ownRisk, manual, size, page, credit, terms,
// installed }] }. The last list is kept for the page to show (known).
let lists = new Map(); // request id → resolve
export let known = { singers: [], rvc: [], catalog: [] };
export function voices() {
  let id = crypto.randomUUID();
  return new Promise((done, fail) => {
    if (!Bridge.send({ type: 'sing.voices', id })) return fail(new Error('Listing voices needs the bridge (npm start)'));
    lists.set(id, v => { known = v; changed(null); done(v); });
    setTimeout(() => lists.delete(id) && fail(new Error('The bridge didn’t answer')), 10000);
  });
}

// Installing or removing a voice, by the bridge: { catalog } (an id from voices().catalog), { url }, or { file } (a File,
// sent to the bridge first), with agree: true for any but those that ship (see bin/voices.mjs), and name. Resolves to
// what it installed ({ singers, rvc }, or { removed }); installing (id → { what, stage }) says how each is coming along.
export let installing = new Map();
let jobs = new Map(); // request id → { done, fail }
function job(msg, what) {
  let id = crypto.randomUUID();
  return new Promise((done, fail) => {
    if (!Bridge.send({ ...msg, type: 'sing.install', id })) return fail(new Error('Installing voices needs the bridge (npm start)'));
    jobs.set(id, { done, fail });
    installing.set(id, { what, stage: 'Starting', since: Date.now() });
    changed(null);
  });
}
export async function install({ catalog, url, file, name, agree }) {
  if (file) {
    let res = await fetch(Bridge.url(`/voice?name=${encodeURIComponent(file.name)}`), { method: 'POST', body: file });
    let out = await res.json().catch(() => ({}));
    if (!out.upload) throw new Error(out.error || 'The bridge didn’t take the file');
    return job({ upload: out.upload, catalog, name, agree }, file.name);
  }
  return job({ catalog, url, name, agree }, catalog || url);
}
export let remove = name => job({ op: 'remove', name }, name);

// What the bridge answers: { id, stage } as the singer goes, then { id, wav: base64 } or { id, error }; or { id, voices };
// or, for an install, { id, stage }s then { id, installed } or { id, error }.
export function answer({ id, wav, error, stage, voices, installed, missing }) {
  if (voices && lists.has(id)) { lists.get(id)(voices); lists.delete(id); return; }
  if (jobs.has(id)) {
    let j = jobs.get(id), i = installing.get(id);
    if (stage) { if (i) Object.assign(i, { stage }); changed(null); return; }
    jobs.delete(id); installing.delete(id);
    if (error) j.fail(new Error(error));
    else { let { singers, rvc, catalog } = installed; known = { singers, rvc, catalog }; retry(); j.done(installed.done); }
    changed(null);
    return;
  }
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
  if (missing) return; // (not kept: it stays dirty)
  if (error) { Object.assign(k, { state: 'failed', stage: null, error }); return changed(key); }
  // Decoded one phrase at a time, each in its own turn: when the bridge answers many at once (all of a song it has
  // kept), decoding them in one go would freeze the page for a while
  decoding.push({ key, k, wav, took: Date.now() - (k.began || k.asked), keep: true });
  if (decoding.length === 1) setTimeout(decodeNext);
}

let decoding = [];
function decodeNext() {
  let { key, k, wav, bytes, took, keep } = decoding[0];
  try {
    bytes ??= Uint8Array.fromBase64 ? Uint8Array.fromBase64(wav) : (s => { let b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; })(atob(wav));
    if (kept.get(key) === k && k.state !== 'ready') Object.assign(k, { state: 'ready', stage: null, took, buffer: decode(bytes), error: null });
    if (keep) toShelf(key, bytes);
  } catch (err) { Object.assign(k, { state: 'failed', stage: null, error: err.message }); }
  decoding.shift();
  if (decoding.length) setTimeout(decodeNext);
  changed(key);
}

// The phrases of every voice track in the song, each with how it's coming along. Asks for any not sung yet.
// rate: ticks a second.
export function want(song, rate) {
  let out = [];
  for (let t of song.tracks) {
    if (t.type !== 'voice') continue;
    // a track being sketched isn't sung (and what was being sung for it stops, below)
    if (t.voice?.sketch === true) { for (let ph of phrases(t, rate)) out.push({ ...ph, track: t, state: 'sketch', sketch: true }); continue; }
    for (let ph of phrases(t, rate)) {
      let k = kept.get(ph.key);
      if (k) { kept.delete(ph.key); kept.set(ph.key, k); } // most recently used last
      else {
        // A phrase not heard yet is dirty (played on the stand-in) until it's sung (sing): unless it was sung before, and
        // this browser's shelf or the bridge has it kept. The bridge is asked once the notes have stayed put a moment,
        // so dragging a note doesn't ask at every step of the way.
        kept.set(ph.key, (k = { state: 'dirty' }));
        let key = ph.key, mine = k;
        fromShelf(key).then(bytes => {
          if (!bytes || kept.get(key) !== mine || mine.state !== 'dirty') return;
          clearTimeout(mine.timer); mine.timer = null;
          decoding.push({ key, k: mine, bytes, took: 0 });
          if (decoding.length === 1) setTimeout(decodeNext);
        });
        k.timer = setTimeout(() => { k.timer = null; if (kept.get(ph.key) === k && k.state === 'dirty') ask(ph.key, ph.plan, true); }, 600);
      }
      out.push({ ...ph, track: t, ...k });
    }
  }
  // Phrases being sung that no voice track sings any more (a note changed): stopped, so the singer gets on with these
  let now = new Set(out.filter(ph => !ph.sketch).map(ph => ph.key));
  for (let [id, key] of asks) if (!now.has(key)) { Bridge.send({ type: 'sing.cancel', id }); asks.delete(id); kept.delete(key); }
  for (let [key, k] of kept) if (k.timer && !now.has(key)) { clearTimeout(k.timer); kept.delete(key); }
  for (let key of kept.keys()) if (kept.size > KEEP && kept.get(key).state !== 'singing') kept.delete(key);
  return out;
}

// Looks again for phrases that waited for the bridge or failed, as when the bridge has just connected: those it has
// kept come back, and the rest are dirty, to sing again.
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
  if (k.state === 'sketch') return 'Sketching: not sung';
  if (k.state === 'dirty') return 'Not sung yet: plays on the stand-in';
  return k.error || 'Waiting for the bridge';
}
// How many phrases are being sung or waiting their turn.
export let busy = () => [...kept.values()].filter(k => k.state === 'singing').length;

export let buffer = key => kept.get(key)?.buffer || null;
export let status = key => kept.get(key) || null;

// The page's end of singing: asks the bridge (bin/singer.mjs) to sing each phrase of the voice tracks, and keeps what
// comes back by the phrase's key, so a phrase is only sung again when something it's made from changes. See lib/sing.js.
import * as Bridge from './bridge.js';
import { phrases } from './sing.js';
import { touring } from './tour/mode.js';

// Sung phrases kept in this browser too (IndexedDB), by the same key, so a reload or going back to a voice heard before
// doesn't ask the bridge again: only a phrase whose notes, words or voice are new is sung. Never in the tour.
// (VERSION goes up with the singer's, bin/singer.mjs, when the singing changes)
let VERSION = 12, SHELF = 600, db = null;
// Raise it to empty every browser's cache of sung phrases once (as after removing a voice from Sin)
let SHELF_SINCE = 2;
function shelf() {
  if (touring || typeof indexedDB === 'undefined') return Promise.resolve(null);
  return (db ??= new Promise(done => {
    let req = indexedDB.open('sin-sung', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('wav').createIndex('at', 'at');
    req.onsuccess = () => {
      let d = req.result;
      // phrases sung before the browser cache was last cleared (SHELF_SINCE) go: they may be by voices since removed
      try {
        let st = d.transaction('wav', 'readwrite').objectStore('wav');
        st.get('cleared').onsuccess = e => { if (e.target.result !== SHELF_SINCE) { st.clear(); st.put(SHELF_SINCE, 'cleared'); } };
      } catch { /* it's only a cache */ }
      done(d);
    };
    req.onerror = () => done(null);
  }));
}
let shelfKey = key => VERSION + ':' + key;
// The RVC voice a phrase (by its key, its plan as JSON) is sung through, as installed now: '' for none, null if the
// bridge hasn't said yet. A phrase on the shelf counts only if sung through the voice as it's installed now.
function stampOf(key) {
  let rvc = '';
  try { rvc = JSON.parse(key).rvc || ''; } catch { return null; }
  if (!rvc) return '';
  let r = known.rvc.find(r => r.name === rvc);
  // (one installed with the converter that lost the words: nothing it sang counts)
  return r && !r.broken ? r.stamp || null : null;
}
async function fromShelf(key) {
  let stamp = stampOf(key);
  if (stamp === null) return null;
  let d = await shelf();
  if (!d) return null;
  return new Promise(done => {
    let tx = d.transaction('wav', 'readwrite'), st = tx.objectStore('wav'), req = st.get(shelfKey(key));
    req.onsuccess = () => { let x = req.result; if (x && (x.rvc || '') !== stamp) x = null; if (x) st.put({ ...x, at: Date.now() }, shelfKey(key)); done(x?.bytes || null); };
    req.onerror = () => done(null);
  });
}
async function toShelf(key, bytes) {
  let stamp = stampOf(key);
  if (stamp === null) return;
  let d = await shelf();
  if (!d) return;
  let tx = d.transaction('wav', 'readwrite'), st = tx.objectStore('wav');
  st.put({ bytes, at: Date.now(), ...(stamp ? { rvc: stamp } : {}) }, shelfKey(key));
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
  // (a look in the bridge's cache that couldn't be sent, as before the page has connected, is made again when it does: retry)
  if (!Bridge.send({ type: 'sing.render', id, plan, ...(cached ? { cached: true } : {}) })) return cached ? (k.unchecked = true) : Object.assign(k, { state: 'waiting', error: 'Singing needs the bridge (npm start)' });
  asks.set(id, key);
  if (!cached) Object.assign(k, { state: 'singing', stage: 'In line', error: null, asked: Date.now(), since: Date.now(), began: null });
}

// Sings the phrases that changed since they were last sung (dirty), of one track or all. ids: notes in the order they
// were picked; if any of them are in changed phrases, only those phrases are sung, in that order. Returns how many.
export function sing(song, rate, track = null, ids = []) {
  let n = 0, at = new Map(ids.map((id, i) => [id, i]));
  let todo = want(song, rate).filter(ph => ph.state === 'dirty' && (!track || ph.track === track));
  let first = ph => Math.min(...ph.ids.map(id => at.get(id) ?? Infinity));
  if (todo.some(ph => first(ph) < Infinity)) todo = todo.filter(ph => first(ph) < Infinity).sort((a, b) => first(a) - first(b));
  // (phrases that are the same, notes and words, share one key: sung once)
  let asked = new Set();
  for (let ph of todo) { if (asked.has(ph.key)) continue; asked.add(ph.key); ask(ph.key, ph.plan); n++; }
  if (n) changed(null);
  return n;
}

// Stops singing phrases (those waiting their turn too), which go back to not sung yet: those with any of the notes ids,
// or with none given, every one, on every voice track. Returns how many.
export function stop(song, rate, ids = []) {
  let pick = new Set(ids), keys = new Set();
  for (let ph of want(song, rate)) if (ph.state === 'singing' && (!pick.size || ph.ids.some(id => pick.has(id)))) keys.add(ph.key);
  for (let [id, key] of asks) if (keys.has(key)) { Bridge.send({ type: 'sing.cancel', id }); asks.delete(id); }
  for (let key of keys) { let k = kept.get(key); if (k) { clearTimeout(k.timer); Object.assign(k, { state: 'dirty', stage: null, timer: null }); } }
  if (keys.size) changed(null);
  return keys.size;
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
function job(msg, what, onStage = () => {}) {
  let id = crypto.randomUUID();
  return new Promise((done, fail) => {
    if (!Bridge.send({ ...msg, type: 'sing.install', id })) return fail(new Error('Installing voices needs the bridge (npm start)'));
    jobs.set(id, { done, fail, onStage });
    installing.set(id, { what, stage: 'Starting', since: Date.now() });
    changed(null);
  });
}
// onStage(words): how it's going, as the bridge says ("Downloading Hanami (12 of 244 MB)"), and while a file is sent to
// the bridge ("Sending the file (3 of 216 MB)")
export async function install({ catalog, url, file, name, agree, onStage = () => {} }) {
  if (file) {
    // (XMLHttpRequest, as fetch can't say how much of a body has gone)
    let out = await new Promise((done, fail) => {
      let x = new XMLHttpRequest(), MB = n => (n / 1048576).toFixed(n < 10485760 ? 1 : 0);
      x.open('POST', Bridge.url(`/voice?name=${encodeURIComponent(file.name)}`));
      x.upload.onprogress = e => onStage(`Sending the file (${MB(e.loaded)} of ${MB(e.total || file.size)} MB)`);
      x.onload = () => { try { done(JSON.parse(x.responseText)); } catch { done({}); } };
      x.onerror = () => fail(new Error('The bridge didn’t take the file'));
      x.send(file);
    });
    if (!out.upload) throw new Error(out.error || 'The bridge didn’t take the file');
    return job({ upload: out.upload, catalog, name, agree }, file.name, onStage);
  }
  return job({ catalog, url, name, agree }, catalog || url, onStage);
}
export let remove = name => job({ op: 'remove', name }, name);

// What the bridge answers: { id, stage } as the singer goes, then { id, wav: base64 } or { id, error }; or { id, voices };
// or, for an install, { id, stage }s then { id, installed } or { id, error }.
export function answer({ id, wav, error, stage, voices, installed, missing, base }) {
  if (voices && lists.has(id)) { lists.get(id)(voices); lists.delete(id); return; }
  if (jobs.has(id)) {
    let j = jobs.get(id), i = installing.get(id);
    if (stage) { if (i) Object.assign(i, { stage }); j.onStage(stage); changed(null); return; }
    jobs.delete(id); installing.delete(id);
    if (error) j.fail(new Error(error));
    else { let { singers, rvc, catalog } = installed; known = { singers, rvc, catalog }; retry(); j.done(installed.done); }
    changed(null);
    return;
  }
  let key = asks.get(id), k = key && kept.get(key);
  // With an RVC voice, what the singer sang before it: played instead of the stand-in till the phrase is sung
  if (base && k && k.state !== 'ready') {
    try { k.early = decode(Uint8Array.fromBase64 ? Uint8Array.fromBase64(base) : Uint8Array.from(atob(base), c => c.charCodeAt(0))); changed(key); } catch { /* the stand-in plays */ }
  }
  if (base && !wav && !error && !stage && !missing) return;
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
    if (kept.get(key) === k && k.state !== 'ready') Object.assign(k, { state: 'ready', stage: null, took, buffer: decode(bytes), early: null, error: null });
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
        // this browser's shelf or the bridge has it kept. The bridge is asked once the notes have stayed put a moment (0.2 s),
        // so dragging a note doesn't ask at every step of the way.
        kept.set(ph.key, (k = { state: 'dirty' }));
        let key = ph.key, mine = k;
        fromShelf(key).then(bytes => {
          if (!bytes || kept.get(key) !== mine || mine.state !== 'dirty') return;
          clearTimeout(mine.timer); mine.timer = null;
          decoding.push({ key, k: mine, bytes, took: 0 });
          if (decoding.length === 1) setTimeout(decodeNext);
        });
        k.timer = setTimeout(() => { k.timer = null; if (kept.get(ph.key) === k && k.state === 'dirty') ask(ph.key, ph.plan, true); }, 200);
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
  for (let [key, k] of kept) if (k.state === 'waiting' || k.state === 'failed' || (k.state === 'dirty' && k.unchecked)) { kept.delete(key); any = true; }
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

// a phrase's sound: sung, or with an RVC voice still to come, what the singer sang before it
export let buffer = key => kept.get(key)?.buffer || kept.get(key)?.early || null;
export let status = key => kept.get(key) || null;

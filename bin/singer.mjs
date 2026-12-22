#!/usr/bin/env node
// Sings a phrase of a voice track (see lib/sing.js). The bridge runs this as a child process of its own, only once a page
// asks for singing, so its models stay out of the bridge, and a crash here can't take the bridge down.
//
// How a phrase is sung, with DiffSinger (OpenVPI) and a voicebank made for it (CHiAKi):
//   1. misaki's dictionary (lib/g2p.js) turns each word into phonemes, written in the voicebank's English (ARPAbet), and
//      they're split into the notes' syllables.
//   2. Each syllable's vowel starts on its note, and the consonants before it end the note before (as singers do). The
//      voicebank's duration model says how long each consonant is; the vowel holds the rest of its note.
//   3. Pitch comes from the notes: a short glide between them, vibrato on long ones, a little drift, and a scoop into
//      a phrase.
//   4. The voicebank's variance model adds breathiness and tension, its acoustic model makes the sound (as a mel
//      spectrogram) and its vocoder makes that a wave.
//
// What it needs (the voicebank, onnxruntime-node and misaki's dictionaries) is downloaded the first time it sings, into
// SIN_SINGER_DIR (.sin-bridge/singer): see bin/sing-install.mjs.
// As a child process: messages { id, plan } → { id, stage } as it goes, then { id, wav: base64 } or { id, error }.
// From the command line: node bin/singer.mjs plan.json out.wav
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { syllables, LEAD } from '../lib/sing.js';
import { makeG2P } from '../lib/g2p.js';
import { DIR, available, install } from './sing-install.mjs';

export { DIR, available };
export let SINGERS = { chiaki: 'Chiaki' }; // voicebank folders in ds/
// Changes whenever the singing changes, so phrases sung before are sung again (see sing-host.mjs)
export let VERSION = 12;
let ORT = path.join(DIR, 'ort', 'node_modules', 'onnxruntime-node');

let SR = 44100, HOP = 512, FPS = SR / HOP;
// Memory handed back after each run instead of kept for the next
let LEAN = { enableCpuMemArena: false, enableMemPattern: false, intraOpNumThreads: 2 };
let HOLD = /^[+_]$/;

// misaki's phonemes → the voicebank's English (ARPAbet). Vowels (misaki's A I O W Y are diphthongs) and consonants.
let VOW = { A: 'ey', I: 'ay', O: 'ow', W: 'aw', Y: 'oy', i: 'iy', u: 'uw', ɑ: 'aa', æ: 'ae', ɛ: 'eh', ɪ: 'ih', ʊ: 'uh', ʌ: 'ah', ɔ: 'ao', ə: 'ax', ᵊ: 'ax', ɜ: 'er', ɚ: 'er', ɐ: 'ah', ɒ: 'aa', ᵻ: 'ih', a: 'aa', e: 'eh', o: 'ow' };
let CON = { b: 'b', d: 'd', f: 'f', k: 'k', l: 'l', m: 'm', n: 'n', p: 'p', s: 's', t: 't', v: 'v', w: 'w', z: 'z', ɡ: 'g', g: 'g', ŋ: 'ng', ɹ: 'r', ʃ: 'sh', ʒ: 'zh', θ: 'th', ð: 'dh', ʤ: 'jh', ʧ: 'ch', j: 'y', ɾ: 'dx', T: 'dx' };
function arpa(s) {
  let out = [], ch = [...s];
  for (let i = 0; i < ch.length; i++) {
    let c = ch[i];
    if (VOW[c]) {
      // "er": a schwa or ɜ with its r is one sound
      if ((c === 'ə' || c === 'ɜ') && ch[i + 1] === 'ɹ') { out.push({ ph: 'en/er', v: true }); i++; continue; }
      out.push({ ph: 'en/' + VOW[c], v: true });
    } else if (c === 'h') out.push({ ph: 'hh', v: false });
    else if (CON[c]) out.push({ ph: 'en/' + CON[c], v: false });
    else if (c === 'ʔ') out.push({ ph: 'cl', v: false });
    // tʃ and dʒ written as two letters are one sound
    let [x, y] = out.slice(-2).map(o => o.ph);
    if (x === 'en/t' && y === 'en/sh') out.splice(-2, 2, { ph: 'en/ch', v: false });
    if (x === 'en/d' && y === 'en/zh') out.splice(-2, 2, { ph: 'en/jh', v: false });
  }
  return out;
}

let ort, g2p, vb = {};
async function load() {
  if (ort) return;
  ort = (await import(pathToFileURL(path.join(ORT, 'dist', 'index.js')))).default;
  let dict = f => JSON.parse(fs.readFileSync(path.join(DIR, 'dict', f + '.json'), 'utf8'));
  g2p = makeG2P({ us_gold: dict('us_gold'), us_silver: dict('us_silver') });
}
// A voicebank's phoneme ids, languages, speaker embeddings, and its models, loaded when first used
function bank(name) {
  if (vb[name]) return vb[name];
  let root = path.join(DIR, 'ds', SINGERS[name]), json = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
  let emb = f => { let b = fs.readFileSync(path.join(root, f)); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
  let vocoder = fs.readdirSync(path.join(root, 'dsvocoder')).find(f => f.endsWith('.onnx'));
  let sess = {};
  return (vb[name] = {
    ph: json('files/phonemes.json'), phv: json('files/phonemes-variance.json'), lang: json('files/languages.json'),
    emb: { dur: emb('dsdur/embeds/chiaki.emb'), vari: emb('dsvariance/embeds/chiaki.emb'), ac: emb('embeds/chiaki.emb') },
    model: async f => (sess[f] ??= await ort.InferenceSession.create(path.join(root, f === 'vocoder' ? 'dsvocoder/' + vocoder : 'files/' + f + '.onnx'), LEAN)),
  });
}

let rep = (e, n) => { let a = new Float32Array(n * e.length); for (let i = 0; i < n; i++) a.set(e, i * e.length); return a; };
let I64 = a => BigInt64Array.from(a.map(x => BigInt(Math.round(x))));
let smooth = x => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

export function wav(a, sr) {
  let b = Buffer.alloc(44 + a.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + a.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(a.length * 2, 40);
  for (let i = 0; i < a.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(a[i] * 32767))), 44 + i * 2);
  return b;
}

// Sings plan ({ singer, vib, drift, scoop, notes: [{ t0, t1, p, w, ph? }] }, times in seconds). The sound starts LEAD
// seconds before the plan's time 0, for the consonants that lead into the first note.
export async function render(plan, report = () => {}) {
  if (!available()) await install(report);
  if (!ort) report('Loading the singer');
  await load();
  let B = bank(SINGERS[plan.singer] ? plan.singer : 'chiaki'), T = (type, data, dims) => new ort.Tensor(type, data, dims);
  let vib = plan.vib ?? 0.25, drift = (plan.drift ?? 0) / 100, scoop = plan.scoop ?? 0, tail = 0.35, t0 = -LEAD;

  // 1. Syllables: a held note ('+') carries on the syllable before it
  let notes = [];
  for (let n of plan.notes) HOLD.test(n.w) && notes.length ? (notes.at(-1).t1 = n.t1) : notes.push({ ...n });
  let words = [], cur = null;
  notes.forEach((n, i) => {
    if (!cur) words.push((cur = { text: '', notes: [] }));
    cur.text += n.w.replace(/-$/, '').replace(/[,.;:!?"]+$/, '');
    cur.notes.push(i);
    if (!n.w.endsWith('-')) cur = null;
  });
  let syl = [];
  for (let w of words) {
    let s = w.notes.every(i => notes[i].ph) ? w.notes.map(i => notes[i].ph).join('') : g2p(w.text || 'la');
    // More vowels than notes ("every" is ˈɛvəɹi, on two notes): weak "uh"s go first, so it's "ev-ree", not "ev-er-ee"
    let count = () => [...s].filter(c => VOW[c]).length;
    while (count() > w.notes.length && /[əᵊ]/.test(s)) s = s.replace(/[əᵊ](?!.*[əᵊ])/, '');
    syllables(s, w.notes.length).forEach((x, j) => (syl[w.notes[j]] = x.hold ? { hold: true } : { onset: arpa(s.slice(x.a, x.b)), rest: arpa(s.slice(x.b, x.e)) }));
  }
  // a word with fewer vowels than notes: its last notes hold the last syllable's vowel
  for (let i = 0; i < notes.length; i++) if (syl[i].hold) { notes[i - 1].t1 = notes[i].t1; notes.splice(i, 1); syl.splice(i, 1); i--; }

  // 2. DiffSinger's "words" start on a vowel: each is a note's vowel, the rest of its syllable, and the consonants
  // that start the next one. The first is the silence before the phrase, with the first syllable's consonants.
  let ph = [{ ph: 'SP', v: true }], wdiv = [1], wnote = [null], bounds = [t0];
  notes.forEach((n, i) => {
    ph.push(...syl[i].onset);
    wdiv[wdiv.length - 1] += syl[i].onset.length;
    let r = syl[i].rest.length ? syl[i].rest : [{ ph: 'en/ax', v: true }];
    ph.push(...r); wdiv.push(r.length); wnote.push(n.p); bounds.push(n.t0);
    // a rest after it (and after the last note): silence
    if ((notes[i + 1]?.t0 ?? n.t1 + tail) - n.t1 > 0.05) { ph.push({ ph: 'SP', v: true }); wdiv.push(1); wnote.push(null); bounds.push(n.t1); }
  });
  bounds.push(notes.at(-1).t1 + tail);
  // word lengths in frames, rounded on the running total so nothing drifts off the beat
  let fr = bounds.map(t => Math.round((t - t0) * FPS)), wdur = wdiv.map((_, i) => Math.max(1, fr[i + 1] - fr[i]));
  let n = ph.length;
  for (let p of ph) if (B.ph[p.ph] == null) throw new Error(`The voicebank has no "${p.ph}"`);
  let lang = I64(ph.map(p => (p.ph.includes('/') ? B.lang[p.ph.split('/')[0]] : 0)));
  let tok = I64(ph.map(p => B.ph[p.ph])), tokv = I64(ph.map(p => B.phv[p.ph]));
  let midi = [];
  wdiv.forEach((c, w) => { for (let j = 0; j < c; j++) midi.push(wnote[w] ?? wnote[w + 1] ?? notes[0].p); });

  report('Timing the sounds');
  let ld = await (await B.model('linguistic-dur')).run({ tokens: T('int64', tokv, [1, n]), languages: T('int64', lang, [1, n]), word_div: T('int64', I64(wdiv), [1, wdiv.length]), word_dur: T('int64', I64(wdur), [1, wdur.length]) });
  let pred = [...(await (await B.model('dur')).run({ encoder_out: ld.encoder_out, x_masks: ld.x_masks, ph_midi: T('int64', I64(midi), [1, n]), spk_embed: T('float32', rep(B.emb.dur, n), [1, n, 384]) })).ph_dur_pred.data];
  // Each word fits its note: consonants keep their predicted length (squeezed only if they'd take more than half the
  // note), and the vowels share the rest, so a vowel starts on its note and lasts as long as it does.
  let dur = new Array(n).fill(1);
  for (let w = 0, k = 0; w < wdiv.length; k += wdiv[w], w++) {
    let idx = Array.from({ length: wdiv[w] }, (_, j) => k + j);
    let cons = idx.slice(1).filter(i => !ph[i].v || ph[i].ph === 'SP'), vow = idx.filter(i => !cons.includes(i));
    let want = cons.reduce((a, i) => a + Math.max(1, pred[i]), 0), room = Math.max(0, wdur[w] - vow.length) * (w === 0 ? 0.9 : 0.5);
    let sc = want > room ? room / want : 1;
    for (let i of cons) dur[i] = Math.max(1, Math.round(pred[i] * sc));
    let left = wdur[w] - cons.reduce((a, i) => a + dur[i], 0), pv = vow.reduce((a, i) => a + Math.max(1, pred[i]), 0), used = 0;
    vow.forEach((i, j) => { dur[i] = j === vow.length - 1 ? Math.max(1, left - used) : Math.max(1, Math.round((left * Math.max(1, pred[i])) / pv)); used += dur[i]; });
  }
  let nf = dur.reduce((a, b) => a + b, 0);
  if (process.env.SING_DEBUG) console.error('sung ', ph.map((p, i) => `${p.ph.replace('en/', '')}:${dur[i]}`).join(' '));

  // 3. Pitch, from the notes
  let f0 = new Float32Array(nf), mid = new Float32Array(nf);
  for (let f = 0; f < nf; f++) {
    let t = t0 + f / FPS, i = notes.findIndex(x => t < x.t1);
    if (i < 0) i = notes.length - 1;
    let nn = notes[i], prev = notes[i - 1], p = t < nn.t0 && prev ? prev.p : nn.p; // in a rest, stay on the last note
    let held = t - nn.t0, len = nn.t1 - nn.t0, after = !prev || nn.t0 - prev.t1 > 0.05;
    // a 100 ms glide from the note before, over the vowel's start
    if (prev && !after && held >= -0.04 && held < 0.06) p = prev.p + (nn.p - prev.p) * smooth((held + 0.04) / 0.1);
    // a scoop up into a note after a rest
    if (scoop && after && held < 0.12) p -= scoop * (1 - smooth((held + 0.05) / 0.17));
    // vibrato on long notes, coming in after a quarter second, its rate never quite steady
    if (vib && len > 0.45 && held > 0.25) p += vib * Math.min(1, (held - 0.25) / 0.3) * Math.sin(2 * Math.PI * (5.4 * held + 0.15 * Math.sin(2 * Math.PI * 0.4 * held)));
    // and a slow wander, different on each note
    if (drift) p += drift * (0.6 * Math.sin(2 * Math.PI * 0.7 * t + i * 1.3) + 0.4 * Math.sin(2 * Math.PI * 1.9 * t + i * 2.1));
    mid[f] = p;
    f0[f] = 440 * 2 ** ((p - 69) / 12);
  }

  report('Shaping the voice');
  let lv = await (await B.model('linguistic-variance')).run({ tokens: T('int64', tokv, [1, n]), languages: T('int64', lang, [1, n]), ph_dur: T('int64', I64(dur), [1, n]) });
  let vr = await (await B.model('variance')).run({
    encoder_out: lv.encoder_out, ph_dur: T('int64', I64(dur), [1, n]), pitch: T('float32', mid, [1, nf]),
    breathiness: T('float32', new Float32Array(nf), [1, nf]), tension: T('float32', new Float32Array(nf), [1, nf]),
    retake: T('bool', new Uint8Array(nf * 2).fill(1), [1, nf, 2]), spk_embed: T('float32', rep(B.emb.vari, nf), [1, nf, 384]), steps: T('int64', BigInt64Array.from([40n]), []),
  });

  report('Singing');
  let ac = await (await B.model('acoustic')).run({
    tokens: T('int64', tok, [1, n]), languages: T('int64', lang, [1, n]), durations: T('int64', I64(dur), [1, n]),
    f0: T('float32', f0, [1, nf]), tension: vr.tension_pred, breathiness: vr.breathiness_pred,
    gender: T('float32', new Float32Array(nf), [1, nf]), velocity: T('float32', new Float32Array(nf).fill(1), [1, nf]),
    spk_embed: T('float32', rep(B.emb.ac, nf), [1, nf, 384]), depth: T('float32', Float32Array.from([0.3]), []), steps: T('int64', BigInt64Array.from([20n]), []),
  });
  let y = Float32Array.from((await (await B.model('vocoder')).run({ mel: ac.mel, f0: T('float32', f0, [1, nf]) })).waveform.data);

  // Every phrase at the same loudness (−18 dB RMS over its sung parts), its peaks under 0.89
  let blk = Math.round(SR * 0.02), rms = [];
  for (let i = 0; i + blk <= y.length; i += blk) { let s = 0; for (let j = i; j < i + blk; j++) s += y[j] * y[j]; rms.push(s / blk); }
  let top = rms.reduce((a, b) => Math.max(a, b), 1e-12), loud = rms.filter(r => r > top * 1e-3);
  let g = loud.length ? 10 ** (-18 / 20) / Math.sqrt(loud.reduce((a, b) => a + b, 0) / loud.length) : 1;
  let peak = y.reduce((m, x) => Math.max(m, Math.abs(x)), 0) || 1;
  g = Math.min(g, 0.89 / peak);
  for (let i = 0; i < y.length; i++) y[i] *= g;
  return { audio: y, sr: SR };
}

if (process.send) {
  // One phrase at a time, in the order asked
  let queue = Promise.resolve();
  process.on('message', ({ id, plan }) => {
    queue = queue.then(async () => {
      try {
        let { audio, sr } = await render(plan, stage => process.send({ id, stage }));
        process.send({ id, wav: wav(audio, sr).toString('base64') });
      } catch (err) { process.send({ id, error: err.message || String(err) }); }
    });
  });
} else if (process.argv[1] && process.argv[2] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let [inFile, outFile = 'sung.wav'] = process.argv.slice(2);
  let t = Date.now(), { audio, sr } = await render(JSON.parse(fs.readFileSync(inFile, 'utf8')));
  fs.writeFileSync(outFile, wav(audio, sr));
  console.log(`${outFile}: ${(audio.length / sr).toFixed(2)} s in ${((Date.now() - t) / 1000).toFixed(1)} s`);
}

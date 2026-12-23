#!/usr/bin/env node
// Sings a phrase of a voice track (see lib/sing.js). The bridge runs this as a child process of its own, only once a page
// asks for singing, so its models stay out of the bridge, and a crash here can't take the bridge down.
//
// How a phrase is sung, with DiffSinger (OpenVPI) and a voicebank made for it (CHiAKi, or another: see voices.mjs):
//   1. misaki's dictionary (lib/g2p.js) turns each word into phonemes, written in the voicebank's English (ARPAbet,
//      "en/aa" or "aa", with stand-ins for sounds it lacks), and they're split into the notes' syllables.
//   2. Each syllable's vowel starts on its note, and the consonants before it end the note before (as singers do). The
//      voicebank's duration model says how long each consonant is; the vowel holds the rest of its note.
//   3. Pitch comes from the notes: a short glide between them, vibrato on long ones, a little drift, and a scoop into
//      a phrase.
//   4. The voicebank's variance model (if it has one) adds breathiness and tension, its acoustic model makes the sound
//      (as a mel spectrogram) and its vocoder makes that a wave. Each model is given the inputs it asks for, as its
//      dsconfig.yaml describes them, so voicebanks made for OpenUtau sing as they are.
//   5. If the track has an RVC voice, it sings all that again in its own voice (see transform).
//
// What it needs (onnxruntime-node and misaki's dictionaries, and CHiAKi) is downloaded the first time it sings, into
// SIN_SINGER_DIR (.sin-bridge/singer): see bin/sing-install.mjs and bin/voices.mjs.
// As a child process: messages { id, plan } → { id, stage } as it goes, then { id, wav: base64 } or { id, error }.
// From the command line: node bin/singer.mjs plan.json out.wav
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { syllables, LEAD } from '../lib/sing.js';
import { makeG2P } from '../lib/g2p.js';
import { DIR, available, install, installContentVec, rvcFile, CONTENTVEC } from './sing-install.mjs';
import { singerDir, vocoderDir, install as installVoice, CATALOG } from './voices.mjs';
import { parseYaml } from './yaml.mjs';
import { onNotes as portuguese } from './pt.mjs';
import { onNote as japanese, dictionary as jaDictionary } from './ja.mjs';
import { langs as bankLangs, rvcBroken } from './voices.mjs';
import { baseFile, readBase, writeBase, level, wav } from './sing-base.mjs';

export { DIR, available };
// Changes whenever the singing changes, so phrases sung before are sung again (see sing-host.mjs; and VERSION in
// lib/sung.js, for those kept in browsers)
export let VERSION = 12;
let ORT = path.join(DIR, 'ort', 'node_modules', 'onnxruntime-node');

// Memory handed back after each run instead of kept for the next
let LEAN = { enableCpuMemArena: false, enableMemPattern: false, intraOpNumThreads: 2 };
let HOLD = /^[+_ー]$/;

// misaki's phonemes → ARPAbet (bank() finds each in the voicebank). Vowels (misaki's A I O W Y are diphthongs) and consonants.
let VOW = { A: 'ey', I: 'ay', O: 'ow', W: 'aw', Y: 'oy', i: 'iy', u: 'uw', ɑ: 'aa', æ: 'ae', ɛ: 'eh', ɪ: 'ih', ʊ: 'uh', ʌ: 'ah', ɔ: 'ao', ə: 'ax', ᵊ: 'ax', ɜ: 'er', ɚ: 'er', ɐ: 'ah', ɒ: 'aa', ᵻ: 'ih', a: 'aa', e: 'eh', o: 'ow' };
let CON = { b: 'b', d: 'd', f: 'f', k: 'k', l: 'l', m: 'm', n: 'n', p: 'p', s: 's', t: 't', v: 'v', w: 'w', z: 'z', ɡ: 'g', g: 'g', ŋ: 'ng', ɹ: 'r', ʃ: 'sh', ʒ: 'zh', θ: 'th', ð: 'dh', ʤ: 'jh', ʧ: 'ch', j: 'y', ɾ: 'dx', T: 'dx' };
function arpa(s) {
  let out = [], ch = [...s];
  for (let i = 0; i < ch.length; i++) {
    let c = ch[i];
    if (VOW[c]) {
      // "er": a schwa or ɜ with its r is one sound
      if ((c === 'ə' || c === 'ɜ') && ch[i + 1] === 'ɹ') { out.push({ ph: 'er', v: true }); i++; continue; }
      out.push({ ph: VOW[c], v: true });
    } else if (c === 'h') out.push({ ph: 'hh', v: false });
    else if (CON[c]) out.push({ ph: CON[c], v: false });
    else if (c === 'ʔ') out.push({ ph: 'cl', v: false });
    // tʃ and dʒ written as two letters are one sound
    let [x, y] = out.slice(-2).map(o => o.ph);
    if (x === 't' && y === 'sh') out.splice(-2, 2, { ph: 'ch', v: false });
    if (x === 'd' && y === 'zh') out.splice(-2, 2, { ph: 'jh', v: false });
  }
  return out;
}

let ort, g2p, vb = {}, sessions = {};
async function load() {
  if (ort) return;
  ort = (await import(pathToFileURL(path.join(ORT, 'dist', 'index.js')))).default;
  let dict = f => JSON.parse(fs.readFileSync(path.join(DIR, 'dict', f + '.json'), 'utf8'));
  g2p = makeG2P({ us_gold: dict('us_gold'), us_silver: dict('us_silver') });
}

// Sounds a voicebank may lack, and what to sing instead (in order); a consonant with none is left out
let ALT = { dx: ['dx', 'd', 't'], ax: ['ax', 'ah'], er: ['er', 'ah'], hh: ['hh', 'h'], zh: ['zh', 'sh'], ng: ['ng', 'n'], oy: ['oy', 'ow'], aw: ['aw', 'aa'], ay: ['ay', 'aa'], ey: ['ey', 'eh'], ow: ['ow', 'ao'], ih: ['ih', 'iy'], uh: ['uh', 'uw'], ao: ['ao', 'aa'], ae: ['ae', 'eh'], jh: ['jh', 'j'], ch: ['ch'], y: ['y', 'j'] };
let readYaml = f => parseYaml(fs.readFileSync(f, 'utf8'));
// A voicebank, as its dsconfig.yaml files describe it: its acoustic model (and phonemes, languages, speakers), its
// duration and variance models if it has them, and its vocoder. Models load when first used.
function bank(id) {
  if (vb[id]) return vb[id];
  let root = singerDir(id);
  if (!root) throw new Error(`The bridge has no singer called ${id}`);
  let stage = (dir, cfg) => {
    let at = f => path.resolve(dir, String(f));
    let file = at(cfg.phonemes), text = fs.readFileSync(file, 'utf8'), ph;
    if (file.endsWith('.json')) ph = JSON.parse(text);
    else { ph = {}; text.replace(/\r/g, '').split('\n').forEach((l, i) => { if (l.trim() && ph[l.trim()] == null) ph[l.trim()] = i; }); }
    let lang = cfg.languages ? JSON.parse(fs.readFileSync(at(cfg.languages), 'utf8')) : null;
    return { cfg, ph, lang, at, speakers: (cfg.speakers || []).map(s => ({ name: path.basename(String(s)), file: at(String(s) + '.emb') })) };
  };
  let main = readYaml(path.join(root, 'dsconfig.yaml')), sub = d => (fs.existsSync(path.join(root, d, 'dsconfig.yaml')) ? stage(path.join(root, d), readYaml(path.join(root, d, 'dsconfig.yaml'))) : null);
  let ac = stage(root, main), dur = sub('dsdur'), vari = sub('dsvariance');
  if (dur && !(dur.cfg.dur && dur.cfg.linguistic && dur.cfg.predict_dur !== false)) dur = null;
  if (vari && !(vari.cfg.variance && vari.cfg.linguistic)) vari = null;
  let vdir = vocoderDir(root, main.vocoder);
  if (!vdir) throw new Error(`${id}'s vocoder (${main.vocoder}) isn't installed: install the voice again`);
  let voc = readYaml(path.join(vdir, 'vocoder.yaml'));
  let SR = main.sample_rate || 44100, HOP = main.hop_size || 512;
  // its mels in the vocoder's log base
  let mel = String(main.mel_base ?? 'e') === String(voc.mel_base ?? 'e') ? 1 : String(voc.mel_base) === '10' ? 1 / Math.LN10 : Math.LN10;
  // the ARPAbet sound x as the voicebank writes it ("en/aa" or "aa"), or a stand-in, or null
  let find = x => {
    if (x === 'SP' || x === 'AP' || x.includes('/')) return ac.ph[x] != null ? x : null; // (other languages' sounds come written as the bank writes them)
    for (let c of ALT[x] || [x]) for (let p of ['en/', '']) if (ac.ph[p + c] != null) return p + c;
    return null;
  };
  return (vb[id] = {
    root, ac, dur, vari, SR, HOP, FPS: SR / HOP, mel, find, maxDepth: main.max_depth ?? 1,
    vocoder: path.join(vdir, String(voc.model)),
    // a stage's speaker embedding for a mode (by name, or the first)
    emb(st, mode) {
      if (!st?.speakers.length) return null;
      let i = Math.max(0, ac.speakers.findIndex(s => s.name === mode)), s = st.speakers[Math.min(i, st.speakers.length - 1)], b = fs.readFileSync(s.file);
      return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    },
    // its Japanese dictionary (dsdict-ja.yaml, by the duration model or at the top), if it has one
    jaDict() {
      if (this._ja !== undefined) return this._ja;
      let f = [path.join(root, 'dsdur', 'dsdict-ja.yaml'), path.join(root, 'dsdict-ja.yaml')].find(x => fs.existsSync(x));
      try { this._ja = f ? jaDictionary(readYaml(f)) : null; } catch { this._ja = null; }
      return this._ja;
    },
    // the language of a sound, for models that take one
    lang: (st, p) => (p.includes('/') && st.lang ? st.lang[p.split('/')[0]] ?? 0 : 0),
  });
}
// Runs a model with the inputs it asks for, from feeds (a value or a function making one)
async function run(file, feeds) {
  let s = (sessions[file] ??= await ort.InferenceSession.create(file, LEAN)), f = {};
  for (let n of s.inputNames) {
    if (!(n in feeds)) throw new Error(`The voicebank's ${path.basename(file)} wants "${n}", which Sin can't give yet`);
    f[n] = typeof feeds[n] === 'function' ? feeds[n]() : feeds[n];
  }
  return s.run(f);
}

let rep = (e, n) => { let a = new Float32Array(n * e.length); for (let i = 0; i < n; i++) a.set(e, i * e.length); return a; };
let I64 = a => BigInt64Array.from(a.map(x => BigInt(Math.round(x))));
let smooth = x => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

export { wav };

// Sings plan ({ singer, mode?, vib, drift, scoop, rvc?, rvcKey?, notes: [{ t0, t1, p, w, ph? }] }, times in seconds). The sound starts LEAD
// seconds before the plan's time 0, for the consonants that lead into the first note.
async function sing(plan, report) {
  if (!available()) await install(report);
  if (!ort) report('Loading the singer');
  await load();
  // a voicebank Sin may download for everyone comes by itself the first time it's asked for (CHiAKi, on a new bridge)
  if (!singerDir(plan.singer) && CATALOG.find(c => c.id === plan.singer && c.ships && c.kind === 'diffsinger')) await installVoice({ catalog: plan.singer }, report);
  let B = bank(plan.singer), T = (type, data, dims) => new ort.Tensor(type, data, dims), { SR, FPS } = B;
  if (plan.lang && !bankLangs(B.root).includes(plan.lang)) throw new Error(`${plan.singer} doesn't sing ${{ ja: 'Japanese', pt: 'Portuguese' }[plan.lang] || plan.lang}`);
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
    // Portuguese words come as the voicebank's own sounds (bin/pt.mjs), a syllable a note
    if (plan.lang === 'pt') { portuguese(w.text || 'la', w.notes.length).forEach((x, j) => (syl[w.notes[j]] = x)); continue; }
    // Japanese: each note's kana, as the bank writes romaji (ja/ka or ka)
    if (plan.lang === 'ja') { for (let i of w.notes) syl[i] = japanese(notes[i].w, x => (B.ac.ph[x] != null ? x : B.ac.ph['ja/' + x] != null ? 'ja/' + x : null), B.jaDict()); continue; }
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
    let r = syl[i].rest.length ? syl[i].rest : [{ ph: 'ax', v: true }];
    ph.push(...r); wdiv.push(r.length); wnote.push(n.p); bounds.push(n.t0);
    // a rest after it (and after the last note): silence
    if ((notes[i + 1]?.t0 ?? n.t1 + tail) - n.t1 > 0.05) { ph.push({ ph: 'SP', v: true }); wdiv.push(1); wnote.push(null); bounds.push(n.t1); }
  });
  bounds.push(notes.at(-1).t1 + tail);
  // word lengths in frames, rounded on the running total so nothing drifts off the beat
  let fr = bounds.map(t => Math.round((t - t0) * FPS)), wdur = wdiv.map((_, i) => Math.max(1, fr[i + 1] - fr[i]));
  // each sound as the voicebank writes it; a consonant it can't say is left out (a word keeps its vowel)
  for (let i = 0, w = 0, k = 0; i < ph.length; ) {
    while (k >= wdiv[w]) { w++; k = 0; }
    let x = B.find(ph[i].ph);
    if (x) { ph[i] = { ...ph[i], x }; i++; k++; continue; }
    if (ph[i].v) throw new Error(`The voicebank can't sing "${ph[i].ph}"`);
    ph.splice(i, 1); wdiv[w]--;
  }
  let n = ph.length;
  let tokens = st => { let t = ph.map(p => st.ph[p.x]); if (t.some(x => x == null)) throw new Error('The voicebank\'s models disagree on its sounds'); return T('int64', I64(t), [1, n]); };
  let langs = st => T('int64', I64(ph.map(p => B.lang(st, p.x))), [1, n]);
  let spk = (st, len) => { let e = B.emb(st, plan.mode); return e && T('float32', rep(e, len), [1, len, e.length]); };
  let midi = [];
  wdiv.forEach((c, w) => { for (let j = 0; j < c; j++) midi.push(wnote[w] ?? wnote[w + 1] ?? notes[0].p); });

  // how long each sound would be, said naturally: the voicebank's duration model, or a guess
  let pred = ph.map(p => (p.v ? 10 : 5));
  if (B.dur) {
    report('Timing the sounds');
    let D = B.dur, ld = await run(D.at(D.cfg.linguistic), { tokens: () => tokens(D), languages: () => langs(D), word_div: () => T('int64', I64(wdiv), [1, wdiv.length]), word_dur: () => T('int64', I64(wdur), [1, wdur.length]) });
    pred = [...(await run(D.at(D.cfg.dur), { encoder_out: ld.encoder_out, x_masks: ld.x_masks, ph_midi: () => T('int64', I64(midi), [1, n]), spk_embed: () => spk(D, n) })).ph_dur_pred.data];
  }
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
  if (process.env.SING_DEBUG) console.error('sung ', ph.map((p, i) => `${p.ph}:${dur[i]}`).join(' '));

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

  // breathiness and tension (and energy and voicing, for voicebanks that use them), from its variance model or none
  let VAR = ['energy', 'breathiness', 'voicing', 'tension'], zero = () => T('float32', new Float32Array(nf), [1, nf]), vr = {};
  if (B.vari) {
    report('Shaping the voice');
    let V = B.vari, k = VAR.filter(x => V.cfg['predict_' + x]).length || 1;
    let lv = await run(V.at(V.cfg.linguistic), { tokens: () => tokens(V), languages: () => langs(V), ph_dur: () => T('int64', I64(dur), [1, n]) });
    let out = await run(V.at(V.cfg.variance), {
      encoder_out: lv.encoder_out, ph_dur: () => T('int64', I64(dur), [1, n]), pitch: () => T('float32', mid, [1, nf]),
      energy: zero, breathiness: zero, voicing: zero, tension: zero,
      retake: () => T('bool', new Uint8Array(nf * k).fill(1), [1, nf, k]), spk_embed: () => spk(V, nf), steps: () => T('int64', BigInt64Array.from([40n]), []), speedup: () => T('int64', BigInt64Array.from([25n]), []),
    });
    for (let x of VAR) if (out[x + '_pred']) vr[x] = out[x + '_pred'];
  }

  report('Singing');
  let ac = await run(B.ac.at(B.ac.cfg.acoustic), {
    tokens: () => tokens(B.ac), languages: () => langs(B.ac), durations: () => T('int64', I64(dur), [1, n]),
    f0: () => T('float32', f0, [1, nf]), energy: vr.energy || zero, breathiness: vr.breathiness || zero, voicing: vr.voicing || zero, tension: vr.tension || zero,
    gender: zero, velocity: () => T('float32', new Float32Array(nf).fill(1), [1, nf]),
    spk_embed: () => spk(B.ac, nf), depth: () => T('float32', Float32Array.from([Math.min(B.maxDepth, 0.6)]), []), steps: () => T('int64', BigInt64Array.from([20n]), []), speedup: () => T('int64', BigInt64Array.from([50n]), []),
  });
  let mel = ac.mel;
  if (B.mel !== 1) { let m = Float32Array.from(mel.data, x => x * B.mel); mel = T('float32', m, mel.dims); }
  let y = Float32Array.from((await run(B.vocoder, { mel, f0: () => T('float32', f0, [1, nf]) })).waveform.data), sr = SR;
  // which frames are voiced: those of a vowel or a voiced consonant
  let voiced = new Uint8Array(nf);
  for (let i = 0, f = 0; i < n; f += dur[i], i++) if (!/^(SP|AP|cl|hh|h|hr|x|p|t|k|f|s|sh|th|ch)$/.test(ph[i].ph.replace(/^\w+\//, ''))) voiced.fill(1, f, f + dur[i]);

  return { y, SR, f0, voiced, FPS };
}

// What the singer sang for a plan, before any RVC voice: see sing-base.mjs
async function base(plan, report) {
  let file = baseFile(VERSION, plan), kept = readBase(file);
  if (kept) return kept;
  let out = await sing(plan, report);
  writeBase(file, out);
  return out;
}

// early(audio, sr): with an RVC voice, what the singer sang before it, to play till the RVC voice is done
export async function render(plan, report = () => {}, early = () => {}) {
  if (!available()) await install(report);
  await load();
  let { y, SR, f0, voiced, FPS } = await base(plan, report), sr = SR;
  y = Float32Array.from(y); // (normalized below, not in the cache)

  // 5. An RVC voice, if there is one, sings it again in its own voice
  if (plan.rvc) {
    early(level(Float32Array.from(y), SR), SR);
    ({ audio: y, sr } = await transform(y, SR, f0, voiced, FPS, plan.rvc, plan.rvcKey || 0, report));
  }

  level(y, sr);
  return { audio: y, sr, f0, voiced, fps: FPS };
}

function resample(a, from, to) {
  let r = to / from, n = Math.floor(a.length * r), out = new Float32Array(n), cut = Math.min(1, r), Z = 16;
  for (let i = 0; i < n; i++) {
    let x = i / r, c = Math.floor(x), s = 0;
    for (let k = c - Z + 1; k <= c + Z; k++) {
      if (k < 0 || k >= a.length) continue;
      let d = x - k, w = 0.5 + 0.5 * Math.cos((Math.PI * d) / Z), arg = Math.PI * d * cut;
      s += a[k] * (arg ? Math.sin(arg) / arg : 1) * cut * w;
    }
    out[i] = s;
  }
  return out;
}

// What the singer sang (y at SR, its pitch f0 and voicing at FPS frames a second), sung again by an RVC v2 voice: ContentVec reads
// what's sung, 50 times a second, apart from who sings it, and the RVC voice sings that at the same pitch (key
// semitones higher), 100 frames a second. The RVC voice's models stay loaded, so the next phrase starts sooner.
let rvcs = {}, cv = null;
async function transform(y, SR, f0, voiced, FPS, name, key, report) {
  let file = rvcFile(name);
  if (!file) throw new Error(`No RVC voice named ${name}`);
  if (rvcBroken(name)) throw new Error(`${name} was installed with a converter that lost the words: install it again (Voices → Install the file…)`);
  await installContentVec(report);
  report(`Changing the voice (to ${name})`);
  cv ??= await ort.InferenceSession.create(CONTENTVEC, LEAN);
  let a16 = resample(y, SR, 16000);
  let feats = (await cv.run({ audio: new ort.Tensor('float32', a16, [1, a16.length]) })).features, [, F, DIM] = feats.dims, fd = feats.data;
  let T = Math.floor((a16.length / 16000) * 100);
  let phone = new Float32Array(T * DIM), nsff0 = new Float32Array(T), pitch = new BigInt64Array(T);
  let mmin = 1127 * Math.log(1 + 50 / 700), mmax = 1127 * Math.log(1 + 1100 / 700), up = 2 ** (key / 12);
  for (let i = 0; i < T; i++) {
    let sec = i / 100, x = Math.max(0, Math.min(F - 1, sec * 50 - 0.5)), a = Math.floor(x), u = x - a, b = Math.min(F - 1, a + 1);
    for (let d = 0; d < DIM; d++) phone[i * DIM + d] = fd[a * DIM + d] * (1 - u) + fd[b * DIM + d] * u;
    let k = Math.min(f0.length - 1, Math.round(sec * FPS));
    nsff0[i] = voiced[k] ? f0[k] * up : 0;
    pitch[i] = BigInt(nsff0[i] > 0 ? Math.max(1, Math.min(255, Math.round(((1127 * Math.log(1 + nsff0[i] / 700) - mmin) * 254) / (mmax - mmin) + 1))) : 1);
  }
  rvcs[name] ??= await ort.InferenceSession.create(file, LEAN);
  let out = await rvcs[name].run({
    phone: new ort.Tensor('float32', phone, [1, T, DIM]), phone_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(T)]), [1]),
    pitch: new ort.Tensor('int64', pitch, [1, T]), nsff0: new ort.Tensor('float32', nsff0, [1, T]), sid: new ort.Tensor('int64', BigInt64Array.from([0n]), [1]),
  });
  let audio = Float32Array.from(out.audio.data);
  return { audio, sr: Number(out.sr?.data?.[0]) || Math.round(audio.length / (T / 100)) };
}

if (process.send) {
  // One phrase at a time, in the order asked
  let queue = Promise.resolve();
  process.on('message', ({ id, plan }) => {
    queue = queue.then(async () => {
      try {
        let { audio, sr } = await render(plan, stage => process.send({ id, stage }), (y, rate) => process.send({ id, base: wav(y, rate).toString('base64') }));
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

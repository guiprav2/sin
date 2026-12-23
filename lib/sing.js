// Singing: what a voice track sings, worked out from its notes. bin/singer.mjs makes the sound, in the bridge.
//
// A voice track keeps notes like any other, and a note's `ly` holds what it sings:
//   { w: 'lov-', ph }
//   w   the syllable as written. A trailing '-' joins it to the next note's syllable in one word ("lov-" "ely"), and
//       '+' (or '_') holds the syllable before it on over this note, as a melisma. A note may sing several words ("in my"):
//       they're said in its time, and its vowels share it.
//   ph  the word's sounds, in misaki's phonemes (as kjarni-wasm writes them, like "lˈʌv"), to say it differently than
//       the text would. On a word over several notes, every note needs its part, or the text is used.
// A note without one sings "la". The track's `voice` says who sings and how: { singer: 'chiaki', mode, vib, drift, scoop,
// rvc, rvcKey } (see newVoice).
//
// Nothing is stored but those settings: a phrase (notes that run on, up to a rest of a beat, or a comma, full stop,
// ! or ?) is sung again whenever anything it's made from changes, and its sound is kept by everything that made it
// (its key). See bin/singer.mjs for how it's sung.
//
// This module is pure: it runs in the page, and in node for the singer.

export let LEAD = 0.3; // Seconds a phrase's sound starts before its first note, for the consonants that lead into it
// singer: a DiffSinger voicebank the bridge has (see voice.list; CHiAKi comes by itself), and mode: one of its voices
// (subbanks, like Hanami's "Fragrance"), or '' for its first.
export let SINGER = /^[a-z0-9][a-z0-9_-]{0,31}$/;
// vib: vibrato depth in semitones. drift: how far the pitch wanders, in cents. scoop: how far under its first note a
// phrase comes in, in semitones. 0 turns any of them off. rvc: an RVC voice that sings what the singer sang, in its own
// voice (one of the bridge's, see voice.list), or '' for the singer's own; rvcKey: semitones the RVC voice sings
// higher (or lower, below 0) than the notes, for a voice whose range lies elsewhere.
// stand: what plays a phrase's notes until it's sung: 'synth' (a soft built-in lead, STAND), the id of a synth track to
// sound like (its instrument), or '' for silence.
// sketch: true while the track is being written: its notes play on the stand-in (a soft synth if stand is silence) and
// nothing is sung, so moving notes costs nothing. Turned off, its phrases are sung.
// lang: the language of its words, one its singer sings natively: 'en' English, 'ja' Japanese (in kana, a mora a note),
// 'pt' Brazilian Portuguese.
export let LANGS = { en: 'English', ja: 'Japanese', pt: 'Portuguese (Brazil)' };
// Which version of the rules (bin/ja.mjs, bin/pt.mjs) a language's phrases are sung by: one more when they change, so
// those phrases are sung again
export let RULES = { ja: 2, pt: 2 };
export let newVoice = () => ({ singer: 'chiaki', mode: '', vib: 0.25, drift: 6, scoop: 0.4, rvc: '', rvcKey: 0, stand: 'synth', sketch: false, lang: 'en' });
export let STAND = { w1: 'Sine', t1: 0, l1: 0.8, w2: 'Saw', t2: 0, l2: 0.12, ft: 'Low', cut: 1600, res: 0.08, a: 0.05, d: 0.3, s: 0.75, r: 0.12 };
let name = x => (typeof x === 'string' ? x.replace(/[^\w .()-]/g, '').slice(0, 64).trim() : '');

let clamp = (x, a, b) => Math.max(a, Math.min(b, x));
let num = (x, or) => (typeof x === 'number' && isFinite(x) ? x : or);
let HOLD = /^[+_ー]$/;
let BREAK = /[,.;:!?、。！？]$/;

// Settings a voice track and its notes may have, kept to what they should be whoever wrote them.
export function cleanVoice(v) {
  let d = newVoice();
  v = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  return { singer: typeof v.singer === 'string' && SINGER.test(v.singer) ? v.singer : d.singer, mode: name(v.mode), vib: clamp(num(v.vib, d.vib), 0, 1), drift: clamp(num(v.drift, d.drift), 0, 30), scoop: clamp(num(v.scoop, d.scoop), 0, 2), rvc: name(v.rvc), rvcKey: Math.round(clamp(num(v.rvcKey, 0), -24, 24)), stand: v.stand === undefined ? d.stand : typeof v.stand === 'string' && /^(synth|\d{1,20})?$/.test(v.stand) ? v.stand : String(typeof v.stand === 'number' && Number.isSafeInteger(v.stand) ? v.stand : ''), sketch: v.sketch === true, lang: LANGS[v.lang] ? v.lang : 'en' };
}
export function cleanLyric(ly) {
  if (typeof ly === 'string') ly = { w: ly };
  if (!ly || typeof ly !== 'object' || Array.isArray(ly)) return undefined;
  let out = { w: typeof ly.w === 'string' ? ly.w.replace(/[\u0000-\u001f<>]/g, '').slice(0, 64) : '' };
  if (typeof ly.ph === 'string' && ly.ph.trim()) out.ph = ly.ph.trim().replace(/[\u0000-\u001f<>]/g, '').slice(0, 64);
  return out;
}

// One note at a time: a note starting under another cuts it short, and a chord sings its top note.
export function line(track) {
  let notes = (track.notes || []).filter(n => n.d > 0).slice().sort((a, b) => a.s - b.s || b.p - a.p), out = [];
  for (let n of notes) {
    let last = out.at(-1);
    if (last && n.s === last.s) continue;
    if (last && last.s + last.d > n.s) out[out.length - 1] = { ...last, d: n.s - last.s };
    out.push(n);
  }
  return out;
}

// The phrases a voice track sings, each everything needed to make its sound. rate: ticks a second.
// Returns [{ key, s, a, b, ids, plan }]: its first note starts at tick s (the sound LEAD seconds before), it covers
// ticks a to b, ids are its notes, and plan is what bin/singer.mjs sings from (key is plan, as text).
export function phrases(track, rate) {
  let v = cleanVoice(track.voice), out = [], cur = null, ms = x => Math.round(x * 1000) / 1000;
  let notes = line(track);
  notes.forEach((n, i) => {
    let ly = cleanLyric(n.ly), prev = notes[i - 1], w = ly?.w.trim() || 'la';
    let rest = prev && n.s - (prev.s + prev.d) >= 8, said = prev && BREAK.test((cleanLyric(prev.ly)?.w || '').trim());
    if (!cur || rest || said || cur.notes.length >= 48) {
      cur = { s: n.s, b: n.s, ids: [], notes: [] };
      out.push(cur);
      if (HOLD.test(w)) w = 'la';
    }
    cur.ids.push(n.id);
    cur.b = n.s + n.d;
    cur.notes.push({ t0: ms((n.s - cur.s) / rate), t1: ms((n.s + n.d - cur.s) / rate), p: n.p, w, ...(ly?.ph ? { ph: ly.ph } : {}) });
  });
  return out.map(ph => {
    // (a mode, an RVC voice and a language other than English only when there are, so phrases sung without stay what they were)
    let plan = { singer: v.singer, ...(v.mode ? { mode: v.mode } : {}), ...(v.lang !== 'en' ? { lang: v.lang, rules: RULES[v.lang] } : {}), vib: v.vib, drift: v.drift, scoop: v.scoop, ...(v.rvc ? { rvc: v.rvc, rvcKey: v.rvcKey } : {}), notes: ph.notes };
    return { key: JSON.stringify(plan), s: ph.s, a: ph.s - LEAD * rate, b: ph.b, ids: ph.ids, plan };
  });
}

// Sounds, as misaki's phonemes are characters: which are vowels, and which consonant pairs can start a syllable.
let VOWEL = new Set([...'aeiouæɑɐɒɔəɚɛɜɝɪʊʌᵻɨyɯɤøœɘɵɞʉAIOQWYᵊ']); // the capitals are misaki's diphthongs
let isVowel = (s, i) => VOWEL.has(s[i]) || s[i + 1] === '\u0329';
let ONSET2 = /^([pbtdkgfvθʃ][ɹlwj]|s[ptkmnlwf]|ʃɹ)$/;

// Splits a word's phonemes into count syllables. Returns [{ a, b, c, e }]: the syllable runs from a to e, and its
// vowel from b to c (indexes into s). If the word has fewer vowels than notes, the last notes get { hold: true }.
export function syllables(s, count) {
  let nuclei = [];
  for (let i = 0; i < s.length; ) {
    if (!isVowel(s, i)) { i++; continue; }
    let j = i;
    while (j < s.length && (isVowel(s, j) || s[j] === 'ː' || s[j] === '\u0329')) j++;
    nuclei.push([i, j]);
    i = j;
  }
  if (!nuclei.length) nuclei.push([0, s.length]);
  let k = nuclei.length, groups = [];
  let n = Math.min(count, k);
  for (let j = 0; j < n; j++) groups.push(nuclei.slice(Math.floor((j * k) / n), Math.floor(((j + 1) * k) / n)));
  // Where each syllable starts: the consonants between two vowels mostly go to the second, as many as can start one.
  let starts = [0];
  for (let j = 1; j < n; j++) {
    let from = groups[j - 1].at(-1)[1], to = groups[j][0][0], cons = [];
    for (let i = from; i < to; i++) if (!'ˈˌ'.includes(s[i])) cons.push(i);
    let take = cons.length >= 2 && ONSET2.test(s[cons.at(-2)] + s[cons.at(-1)]) ? 2 : cons.length ? 1 : 0;
    // Affricates are one sound
    if (take === 1 && cons.length >= 2 && /^(tʃ|dʒ)$/.test(s[cons.at(-2)] + s[cons.at(-1)])) take = 2;
    let at = take ? cons.at(-take) : to;
    // Stress marks just before the syllable's consonants belong to it
    while (at > from && 'ˈˌ'.includes(s[at - 1])) at--;
    starts.push(at);
  }
  let out = groups.map((g, j) => {
    // The vowel held is the stressed one, or else a full one: never a weak "uh" (ə, ᵊ) if there's another
    let main = g.find(([b]) => b > 0 && 'ˈˌ'.includes(s[b - 1])) || g.find(([b]) => !'əᵊ'.includes(s[b])) || g[0];
    return { a: starts[j], b: main[0], c: main[1], e: j + 1 < n ? starts[j + 1] : s.length };
  });
  for (let j = n; j < count; j++) out.push({ hold: true });
  return out;
}


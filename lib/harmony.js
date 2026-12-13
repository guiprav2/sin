// Harmony: which chords a song's notes spell out, and which could come next.
//
// A chord is { root (0-11, from C), kind }. timeline() reads a song into stretches { a, b, root, kind }. It can't just
// collect a bar's notes: chords change mid-bar, and passing notes decorate a chord without belonging to it. People can
// correct what it hears (song.chords), and tracks can stay out of it (track.offChords).
import { NAMES, inScale, mod, scale, stepInScale } from './music.js';
import { signature } from './score.js';
import { BEAT } from './song.js';

// Kinds of chord: the semitones above the root, and how unusual one is, so simpler readings win ties.
export let KINDS = {
  '': [[0, 4, 7], 0], m: [[0, 3, 7], 0], 7: [[0, 4, 7, 10], 0.1], m7: [[0, 3, 7, 10], 0.1], maj7: [[0, 4, 7, 11], 0.1],
  dim: [[0, 3, 6], 0.16], m7b5: [[0, 3, 6, 10], 0.2], dim7: [[0, 3, 6, 9], 0.26], sus4: [[0, 5, 7], 0.22], sus2: [[0, 2, 7], 0.26],
  6: [[0, 4, 7, 9], 0.24], m6: [[0, 3, 7, 9], 0.2], aug: [[0, 4, 8], 0.4],
};
export let KIND_NAMES = {
  '': 'major', m: 'minor', 7: '7', m7: 'm7', maj7: 'maj7', dim: 'dim', m7b5: 'm7♭5', dim7: 'dim7', sus4: 'sus4', sus2: 'sus2', 6: '6', m6: 'm6', aug: 'aug',
};

let LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
let MAJORISH = ['major', 'lydian', 'mixolydian'];

let fifthName = x => LETTERS[mod(x * 4, 7)] + (a => (a > 0 ? '♯'.repeat(a) : '♭'.repeat(-a)))(Math.floor((x + 1) / 7));
// How far round the circle of fifths each interval above a root is, so chords are spelled in thirds.
let ROUND = [0, -5, 2, -3, 4, -1, -6, 1, 8, 3, -2, 5];

// A note name the way the key spells it: A# in F major is B♭.
export let rootName = (pc, key) => fifthName(rootFifth(pc, key));

function rootFifth(pc, key) {
  let f = signature(key), from = f - (MAJORISH.includes(key.mode) ? 5 : 3), x = mod(pc * 7, 12);
  while (x >= from + 12) x -= 12;
  while (x < from) x += 12;
  if (x > 10 && x > f + 5) x -= 12; // F, not E♯, unless the key has E♯
  if (x < -7) x += 12;
  return x;
}

// The names of a chord's notes: A7 has a C♯, never a D♭.
export let toneNames = (c, key) => KINDS[c.kind][0].map(i => fifthName(toneFifth(c, i, key)));
let toneFifth = (c, i, key) => rootFifth(c.root, key) + (c.kind === 'dim7' && i === 9 ? -9 : ROUND[i]);

// Where a pitch sits on the line of fifths as a note of the chord, or undefined if it isn't one.
export function fifthIn(c, p, key) {
  let i = mod(p - c.root, 12);
  return KINDS[c.kind][0].includes(i) ? toneFifth(c, i, key) : undefined;
}

export let chordName = (c, key) => rootName(c.root, key) + (c.kind === 'm7b5' ? 'm7♭5' : c.kind);
export let tones = c => KINDS[c.kind][0].map(i => (c.root + i) % 12);
export let same = (a, b) => !!a && !!b && a.root === b.root && a.kind === b.kind;

// "Bb", "B♭maj7", "a#m7" → a chord, or null.
export function parseChord(text) {
  let m = /^\s*([A-Ga-g])([#♯b♭]?)\s*(.*?)\s*$/.exec(String(text));
  if (!m) return null;
  let root = mod({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()] + (/[#♯]/.test(m[2]) ? 1 : m[2] ? -1 : 0), 12);
  let kind = m[3].replace('♭', 'b').replace(/^(major|maj|M)$/, '').replace(/^(minor|min|-)$/, 'm').replace(/^M7$/, 'maj7').replace(/^(min7|-7)$/, 'm7').replace(/^(ø7?|m7-5)$/, 'm7b5').replace(/^(°|o)(7?)$/, 'dim$2').replace(/^\+$/, 'aug').replace(/^sus$/, 'sus4');
  return kind in KINDS ? { root, kind } : null;
}

/* Hearing chords */

// How much each note counts towards the harmony. Short notes off the beat that are reached and left by step are passing
// notes: they belong to the line, not the chord.
function weigh(song) {
  let out = [];
  for (let t of song.tracks) {
    if (t.type !== 'synth' || t.offChords) continue;
    let ns = [...t.notes].sort((a, b) => a.s - b.s || a.p - b.p);
    ns.forEach((n, i) => {
      let step = m => m && m.p !== n.p && Math.abs(m.p - n.p) <= 2, before = null, after = null;
      for (let j = i - 1; j >= 0 && ns[j].s > n.s - BEAT * 2; j--) if (ns[j].s < n.s && ns[j].s + ns[j].d >= n.s - 2 && step(ns[j])) { before = ns[j]; break; }
      for (let j = i + 1; j < ns.length && ns[j].s <= n.s + n.d + 2; j++) if (ns[j].s >= n.s + n.d - 2 && step(ns[j])) { after = ns[j]; break; }
      let weak = n.s % BEAT !== 0, short = n.d <= BEAT / 2 + 1, k = 1;
      if (before && after && n.d <= BEAT) k = weak ? 0.3 : 0.55;
      else if (after && short) k = weak ? 0.5 : 0.75;
      else if (before && short && weak) k = 0.6;
      out.push({ p: n.p, s: n.s, e: n.s + n.d, k });
    });
  }
  return out.sort((a, b) => a.s - b.s);
}

let CHORDS = NAMES.flatMap((_, root) => Object.keys(KINDS).map(kind => ({ root, kind })));
let TONES = CHORDS.map(tones), MISSING = [0.22, 0.12, 0.05, 0.14];

// How well each chord explains what's heard in one beat: from about -1 to 1.3.
function fits(ns, a, b, key) {
  let w = Array(12).fill(0), low = null, total = 0;
  for (let n of ns) {
    let len = Math.min(n.e, b) - Math.max(n.s, a);
    if (len <= 0) continue;
    // A held note counts for less once it has been sounding a while; a new one says more about now.
    let x = Math.min(len, BEAT) * n.k * (n.s >= a ? 1.25 : 1);
    w[n.p % 12] += x;
    total += x;
    if (n.k > 0.5 && (!low || n.p < low.p)) low = n;
  }
  if (!total) return null;
  // Doubling a note in three octaves doesn't make it three times the chord. One or two notes say little about it.
  let sum = 0, kinds = 0, bass = low ? low.p % 12 : -1, home = NAMES.map((_, p) => inScale(p, key)), out = new Float64Array(CHORDS.length);
  for (let i = 0; i < 12; i++) if (w[i]) { w[i] = Math.sqrt(w[i] / total); sum += w[i]; kinds++; }
  let trust = kinds > 2 ? 1 : kinds > 1 ? 0.7 : 0.4;
  for (let k = 0; k < CHORDS.length; k++) {
    let ts = TONES[k], hit = 0, s = -KINDS[CHORDS[k].kind][1];
    for (let i = 0; i < ts.length; i++) {
      let x = w[ts[i]];
      hit += x;
      if (!x) s -= MISSING[i];
      if (!home[ts[i]]) s -= x ? 0.03 : 0.15;
    }
    s += (hit - 0.9 * (sum - hit)) / sum;
    if (low) s += bass === CHORDS[k].root ? 0.3 : ts.includes(bass) ? 0.05 : -0.1;
    out[k] = s * trust;
  }
  return out;
}

// Songs repeat and edits are small, so most beats have been heard before.
let heard = new Map();
function hear(ns, a, key) {
  let id = key.root + key.mode;
  for (let n of ns) id += `|${n.p},${Math.max(-1, n.s - a)},${Math.min(BEAT, n.e - a)},${n.k}`;
  let out = heard.get(id);
  if (out === undefined) {
    if (heard.size > 4000) heard.clear();
    heard.set(id, (out = fits(ns, a, a + BEAT, key)));
  }
  return out;
}

// The song's chords, in order. Stretches with nothing to hear are left out.
export function timeline(song) {
  let { key } = song, bar = song.beats * BEAT, notes = weigh(song), end = Math.max(0, ...notes.map(n => n.e), ...(song.chords || []).map(c => c.b));
  let count = Math.ceil(end / BEAT), half = song.beats === 4 ? BEAT * 2 : 0, rows = [], i = 0, live = [];
  let fixed = t => (song.chords || []).findLast(c => c.a < t + BEAT / 2 && c.b > t + BEAT / 2);
  // The best path through the beats: each chord has to explain its notes, and changing costs something, less on strong beats.
  let best = null;
  for (let b = 0; b < count; b++) {
    let a = b * BEAT;
    while (i < notes.length && notes[i].s < a + BEAT) live.push(notes[i++]);
    live = live.filter(n => n.e > a);
    let pin = fixed(a), score = pin ? Float64Array.from(CHORDS, c => (same(c, pin) ? 9 : -99)) : hear(live, a, key);
    if (!score) { rows.push(null); continue; }
    let cost = a % bar === 0 ? 0.55 : half && a % half === 0 ? 0.85 : 1.6, from = null, next = score;
    if (best) {
      let top = 0;
      for (let k = 1; k < best.length; k++) if (best[k] > best[top]) top = k;
      from = new Int16Array(CHORDS.length);
      next = score.map((s, k) => { let stay = best[k] >= best[top] - cost; from[k] = stay ? k : top; return s + (stay ? best[k] : best[top] - cost); });
    }
    rows.push({ from, pin });
    best = next;
  }
  let k = best ? best.indexOf(Math.max(...best)) : 0, beats = [];
  for (let b = count - 1; b >= 0; b--) {
    if (!rows[b]) continue;
    beats[b] = { ...CHORDS[k], pin: rows[b].pin };
    if (rows[b].from) k = rows[b].from[k];
  }
  let out = [];
  for (let b = 0; b < count; b++) {
    let c = beats[b], last = out.at(-1);
    if (!c) continue;
    if (last && last.b === b * BEAT && same(last, c) && (last.pin || null) === (c.pin || null)) last.b += BEAT;
    else out.push({ a: b * BEAT, b: (b + 1) * BEAT, root: c.root, kind: c.kind, ...(c.pin ? { pin: c.pin } : {}) });
  }
  return out;
}

// The chord some selected notes outline, or null. Takes [{ p, w }].
export function outline(notes, key) {
  if (new Set(notes.map(n => n.p % 12)).size < 2) return null;
  let scores = fits(notes.map(n => ({ p: n.p, s: 0, e: Math.max(0.1, n.w), k: 1 })), 0, 1e6, key), k = scores.indexOf(Math.max(...scores));
  return scores[k] > 0.2 ? CHORDS[k] : null;
}

// The chord most of a note is played over. One that comes in just ahead of a chord belongs to that chord.
export function under(ground, s, d) {
  let best = null, most = 0;
  for (let c of ground) {
    let x = Math.min(c.b, s + d) - Math.max(c.a, s);
    if (x > most) [best, most] = [c, x];
  }
  return best;
}

let PARTS = { 0: 'root', 2: 'second', 3: 'third', 4: 'third', 5: 'fourth', 6: 'fifth', 7: 'fifth', 8: 'fifth', 9: 'sixth', 10: 'seventh', 11: 'seventh' };

// What each of a track's notes does over its chord, as a Map from the note to { role, chord, part, from, to }:
//   - chord: it's one of the chord's notes, and part says which
//   - passing: short, and on its way by step from one note to another
//   - tension: it rubs against the chord. to is the note it resolves to, if it does
// Notes with no chord under them are left out.
export function roles(notes, chords) {
  let out = new Map(), ns = [...notes].sort((a, b) => a.s - b.s || a.p - b.p), step = (m, n) => m.p !== n.p && Math.abs(m.p - n.p) <= 2;
  ns.forEach((n, i) => {
    let chord = under(chords, n.s, n.d);
    if (!chord) return;
    let up = mod(n.p - chord.root, 12);
    if (KINDS[chord.kind][0].includes(up)) return out.set(n, { role: 'chord', chord, part: chord.kind === 'dim7' && up === 9 ? 'seventh' : PARTS[up] });
    let from = null, to = null;
    for (let j = i - 1; j >= 0 && ns[j].s > n.s - BEAT * 4 && !from; j--) if (ns[j].s < n.s && ns[j].s + ns[j].d >= n.s - 2 && step(ns[j], n)) from = ns[j];
    for (let j = i + 1; j < ns.length && ns[j].s <= n.s + n.d + 2 && !to; j++) if (ns[j].s >= n.s + n.d - 2 && step(ns[j], n)) to = ns[j];
    let passing = n.d <= BEAT && (to || (from && n.s % BEAT !== 0));
    out.set(n, { role: passing ? 'passing' : 'tension', chord, from, to });
  });
  return out;
}

// What a track's notes are to the chord they sound over: the ones that don't belong to it.
export let outsiders = (notes, c) => notes.filter(n => n.s < c.b && n.s >= c.a && !tones(c).includes(n.p % 12));

// Sets the chord from a to b by hand, or with no chord, goes back to what's heard there.
export function pin(song, a, b, c) {
  let out = [];
  for (let x of song.chords || []) {
    if (x.b <= a || x.a >= b) { out.push(x); continue; }
    if (x.a < a) out.push({ ...x, b: a });
    if (x.b > b) out.push({ ...x, a: b });
  }
  if (c) out.push({ a, b, root: c.root, kind: c.kind });
  song.chords = out.sort((x, y) => x.a - y.a);
}

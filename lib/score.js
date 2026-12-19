// The written score above the note editor. A song says when notes sound; this decides how a musician would write them:
// which clef, sharps or flats, what note values, which voice, what's beamed and tied. Then it draws them as SVG, on the
// note editor's time axis, so each note sits above its block.
//
// compose() reads a whole track, so a note looks the same wherever you scroll. engrave() draws the bars in view.
import { fifthIn } from './harmony.js';
import { GLYPHS } from './vendor/bravura/glyphs.js';
import { NAMES, mod } from './music.js';
import { BEAT } from './song.js';

/* Spelling: which of its names a pitch goes by, as a place on the line of fifths (... Bb -2, F -1, C 0, G 1, D 2 ...) */

let MAJOR_LIKE = ['major', 'lydian', 'mixolydian'];
// How far above the mode's root the major key with the same notes is.
let PARENT = { major: 0, minor: 3, dorian: 10, phrygian: 8, lydian: 7, mixolydian: 5, 'harmonic minor': 3 };

// Sharps (or, negative, flats) in the key signature.
export function signature(key) {
  let f = mod((NAMES.indexOf(key.root) + PARENT[key.mode]) * 7, 12);
  return f > 6 ? f - 12 : f;
}

// A pitch under that name: its place on the staff (C4 is 28, one per letter), and its sharps or flats.
function written(p, fifth) {
  let letter = mod(fifth * 4, 7), alter = Math.floor((fifth + 1) / 7);
  return { step: (Math.floor((p - alter) / 12) - 1) * 7 + letter, alter };
}

let names = p => { let f = mod(p * 7, 12); return [f - 12, f].filter(x => x >= -8 && x <= 12); };

// heard: pitches sounding with this one. next: the note it moves to by a semitone, if it does. chord: the chord it's in, which
// decides when the key doesn't.
function spell(p, key, heard = [], next = null, chord = null) {
  let f = signature(key), inKey = x => x >= f - 1 && x <= f + 5, options = names(p), home = options.find(inKey);
  if (home !== undefined) return written(p, home);
  let tone = chord ? fifthIn(chord, p, key) : undefined;
  if (options.includes(tone)) return written(p, tone);
  // The twelve names a key usually uses: raised steps as sharps, lowered ones as flats.
  let from = f - (MAJOR_LIKE.includes(key.mode) ? 3 : 2), near = heard.filter(q => mod(q - p, 12)).map(q => names(q).find(inKey)).filter(x => x !== undefined);
  let cost = x => (x >= from && x < from + 12 ? 0 : 2) + (near.length ? near.reduce((a, y) => a + Math.abs(x - y), 0) / near.length : 0)
    + (next !== null && names(next).some(inKey) && (written(p, x).alter > 0) !== (next > p) ? 1.5 : 0);
  return written(p, options.reduce((a, b) => (cost(b) < cost(a) ? b : a)));
}

/* Clefs. `low` is the step of the bottom line; staff positions count up from it, so 8 is the top line. */

let CLEFS = [
  { glyph: 'gClef', line: 2, low: 30, cost: 0 }, { glyph: 'fClef', line: 6, low: 18, cost: 0.05 },
  { glyph: 'gClef8vb', line: 2, low: 23, cost: 0.5 }, { glyph: 'gClef8va', line: 2, low: 37, cost: 0.5 }, { glyph: 'fClef8vb', line: 6, low: 11, cost: 0.4 },
];
let DRUM_CLEF = { glyph: 'drumClef', line: 4, low: 0 };
let SPLIT = 60; // Middle C, between the two staves of a grand staff

let ledgers = pos => (pos < 0 ? Math.floor(-pos / 2) : pos > 8 ? Math.floor((pos - 8) / 2) : 0);
let clefCost = (steps, c) => (steps.length ? steps.reduce((a, s) => a + ledgers(s - c.low) ** 1.4, 0) / steps.length : 0);

// Drum notes: [staff position, notehead, played with the feet, open]. The usual drum set notation.
let KIT = {
  35: [1, 'black', 1], 36: [1, 'black', 1], 44: [-1, 'x', 1],
  38: [5, 'black'], 40: [5, 'black'], 37: [5, 'x'], 39: [5, 'x'],
  41: [2, 'black'], 43: [2, 'black'], 45: [4, 'black'], 47: [6, 'black'], 48: [6, 'black'], 50: [7, 'black'],
  42: [9, 'x'], 46: [9, 'x', 0, 1], 49: [10, 'x'], 57: [10, 'x'], 52: [11, 'x'], 55: [11, 'x'], 51: [8, 'x'], 59: [8, 'x'], 53: [8, 'diamond'],
  54: [7, 'x'], 56: [7, 'triangle'], 76: [6, 'triangle'], 77: [4, 'triangle'],
};

/* Rhythm: what was played, rounded to what would be written */

// Starts go to sixteenths, except in 32nd-note runs, and a beat played in three stays in three.
function quantize(notes) {
  let starts = new Set(notes.map(n => Math.round(n.s))), triple = new Set();
  let has = t => starts.has(t);
  for (let s of starts) {
    let t = s - mod(s, BEAT);
    if (has(t + 3) && has(t + 5) && ![1, 2, 4, 6, 7].some(i => has(t + i))) triple.add(t);
  }
  let run = s => (has(s - 1) && (has(s - 2) || has(s + 1))) || (has(s + 1) && has(s + 2));
  let list = notes.map(n => {
    let s = Math.round(n.s), odd = mod(s, 2) === 1, e = n.s + n.d;
    if (odd && !triple.has(s - mod(s, BEAT)) && n.d > 1 && !run(s)) s += mod(s, 4) === 3 ? 1 : -1;
    return { n, s, e: Math.max(s + 1, Math.round(e)) };
  });
  return { list: list.sort((a, b) => a.s - b.s || a.n.p - b.n.p), triple };
}

// Where a note is written to end: up to the next one unless there's a real gap, so the score isn't littered with rests.
// Otherwise on the nearest eighth, and on the beat if it's a toss-up.
function ending(e, next, triple, drums) {
  let { s } = e, stop = next ? next.s : Infinity, beat = s - mod(s, BEAT) + BEAT;
  if (drums) return Math.min(stop, beat);
  let gap = stop - e.e;
  if (gap <= 2 || gap < 0.25 * (stop - s)) return stop;
  let t = e.e - mod(e.e, BEAT);
  if (triple.has(t)) return Math.max(Math.min(stop, t + [0, 3, 5, 8].reduce((a, b) => (Math.abs(b - (e.e - t)) < Math.abs(a - (e.e - t)) ? b : a))), s + 1);
  let up = triple.has(beat - BEAT) ? beat : (Math.floor(s / 4) + 1) * 4, low = e.e - mod(e.e, 4), end = e.e - s <= 2 ? up : mod(e.e, 4) < 2 || (mod(e.e, 4) === 2 && mod(low, BEAT) === 0) ? low : low + 4;
  return Math.min(stop, end > s ? end : up);
}

let mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length;
let pitchOf = e => mean(e.heads.map(h => h.n.p));

// Sorts notes into one or two voices: chords, and lines that move while something else is held.
function voices(list, triple) {
  let out = [[], []], last = [null, null], part = [];
  // The higher line goes in the first voice.
  let settle = () => {
    let [a, b] = [0, 1].map(i => part.filter(e => e.voice === i));
    if (b.length && (!a.length || mean(a.map(pitchOf)) < mean(b.map(pitchOf)))) if (a.length) for (let e of part) e.voice = 1 - e.voice; else for (let e of part) e.voice = 0;
    for (let e of part) out[e.voice].push(e);
    part = [];
    last = [null, null];
  };
  for (let i = 0; i < list.length; ) {
    let { s } = list[i], group = [];
    while (list[i]?.s === s) group.push(list[i++]);
    let next = list[i]?.s ?? Infinity, byEnd = [...group].sort((a, b) => a.e - b.e), chords = [group];
    // Notes struck together, but some let go well before the others: two voices.
    let cut = 0, most = 1.5;
    for (let k = 1; k < byEnd.length; k++) {
      let r = (byEnd[k].e - s) / (byEnd[k - 1].e - s);
      if (r > most && byEnd[k].e > next + 1) [cut, most] = [k, r];
    }
    if (cut) chords = [byEnd.slice(cut), byEnd.slice(0, cut)].sort((a, b) => mean(b.map(x => x.n.p)) - mean(a.map(x => x.n.p)));
    // A voice can take the next note if its last one is over, or nearly; if the same key is struck again; or if it's a
    // chord being rolled, or pedaled: each note soon after the last, all let go together.
    let pitches = new Set(group.map(x => x.n.p)), till = byEnd.at(-1).e, alone = v => !last[1 - v] || last[1 - v].e <= last[v].s;
    let free = v => !last[v] || last[v].e - s <= Math.max(1, Math.min(2, 0.2 * (last[v].e - last[v].s)))
      || last[v].heads.some(h => pitches.has(h.n.p)) || (alone(v) && s - last[v].s <= BEAT && Math.abs(last[v].e - till) <= 2 && mean(group.map(x => x.n.p)) - pitchOf(last[v]) <= 12);
    if (free(0) && free(1)) {
      for (let e of last) if (e) e.e = Math.min(e.e, s);
      settle();
    }
    chords.forEach((c, k) => {
      let e = { s, e: Math.max(...c.map(x => x.e)), heads: c.map(x => ({ n: x.n })) };
      let gap = v => Math.abs(pitchOf(last[v]) - pitchOf(e));
      e.voice = chords.length > 1 ? k : free(0) ? 0 : free(1) ? 1 : +(gap(1) < gap(0));
      if (last[e.voice]) last[e.voice].e = Math.min(last[e.voice].e, s);
      last[e.voice] = e;
      part.push(e);
    });
  }
  settle();
  for (let v of out) v.sort((a, b) => a.s - b.s).forEach((e, i) => { e.e = ending(e, v[i + 1], triple); });
  return out;
}

// Reads a track: its staves, each with a clef and one or two voices of { s, e, heads }.
export function compose(track, key) {
  let { list, triple } = quantize(track.notes);
  if (track.type === 'drums') {
    let parts = [[], []];
    for (let x of list) {
      let v = parts[KIT[x.n.p]?.[2] ? 1 : 0], e = v.at(-1);
      if (e?.s === x.s) e.heads.push({ n: x.n });
      else v.push({ s: x.s, e: x.e, heads: [{ n: x.n }] });
    }
    for (let v of parts) v.forEach((e, i) => { e.e = ending(e, v[i + 1], triple, true); });
    return { drums: true, triple, staves: [extent({ clef: DRUM_CLEF, voices: parts })] };
  }
  let steps = ns => ns.map(x => spell(x.n.p, key).step);
  let best = (ns, clefs = CLEFS) => clefs.map(c => [clefCost(steps(ns), c) + c.cost, c]).sort((a, b) => a[0] - b[0])[0];
  let [cost, clef] = best(list), groups = [list], clefs = [clef];
  if (cost > 0.8) {
    // Two hands. What fits in one stays in one, so a line that crosses middle C doesn't jump staves mid-chord.
    let hands = [[], []], at = new Map();
    for (let x of list) at.has(x.s) ? at.get(x.s).push(x) : at.set(x.s, [x]);
    for (let g of at.values()) {
      let ps = g.map(x => x.n.p), together = Math.max(...ps) - Math.min(...ps) <= 12;
      for (let x of g) hands[(together ? mean(ps) : x.n.p) < SPLIT ? 1 : 0].push(x);
    }
    let [a, b] = [best(hands[0], [CLEFS[0], CLEFS[3]]), best(hands[1], [CLEFS[1], { ...CLEFS[4], cost: 2 }])];
    if (hands[0].length && hands[1].length && (a[0] * hands[0].length + b[0] * hands[1].length) / list.length < cost - 0.4) [groups, clefs] = [hands, [a[1], b[1]]];
  }
  return { triple, staves: groups.map((g, i) => extent({ clef: clefs[i], voices: voices(g, triple) }, key)) };
}

// How far the track's notes ever reach past the staff, in staff positions, so its height doesn't change as you scroll.
function extent(staff, key) {
  let pos = staff.voices.flat().flatMap(e => e.heads.map(h => (key ? spell(h.n.p, key).step - staff.clef.low : (KIT[h.n.p] || [6])[0])));
  let two = staff.voices[1].length > 0, beams = staff.voices.flat().some(e => e.e - e.s === 1) ? 10.5 : 8.5; // 32nds have tall beams
  return Object.assign(staff, {
    top: Math.min(24, Math.max(12, ...pos.map(p => Math.max(p + 3, (two ? p : Math.min(p, 7)) + beams)))),
    bottom: Math.max(-16, Math.min(-4, ...pos.map(p => (two || !key ? (key ? p - beams : p - 7) : Math.min(p - 3, Math.max(p, 1) - beams))))),
  });
}

/* Note values */

let VALUES = { 1: [32, 0], 2: [16, 0], 3: [16, 1], 4: [8, 0], 6: [8, 1], 8: [4, 0], 12: [4, 1], 16: [2, 0], 24: [2, 1], 32: [1, 0] };
let THIRDS = { 0: 0, 3: 1, 5: 2, 8: 3 };

// Splits a stretch of a bar (a to b, from the bar's start) into values that keep the beat easy to see.
function split(a, b, rest, bar, triple) {
  for (let t of triple) {
    if (a >= t + BEAT || b <= t || (a <= t && b >= t + BEAT)) continue;
    if (a < t) return [...split(a, t, rest, bar, triple), ...split(t, b, rest, bar, triple)];
    if (b > t + BEAT) return [...split(a, t + BEAT, rest, bar, triple), ...split(t + BEAT, b, rest, bar, triple)];
    let n = (THIRDS[b - t] ?? 3) - (THIRDS[a - t] ?? 0);
    return [{ a, b, base: n === 1 ? 8 : 4, dots: 0, triple: t }];
  }
  let d = b - a, half = bar === 32 ? 16 : bar === 48 ? 24 : 0, crosses = half && a < half && b > half;
  let on = k => a % k === 0 && b % k === 0, within = k => Math.floor(a / k) === Math.floor((b - 1) / k);
  let ok = rest
    ? VALUES[d] && !VALUES[d][1] && a % d === 0 && (d < 16 || half === 16)
    : VALUES[d] && ((on(8) && (!crosses || half === 16)) || (on(4) && d <= 12 && !crosses) || (on(2) && d <= 6 && within(8)) || (d <= 3 && within(4)));
  if (ok || d <= 1) return [{ a, b, base: VALUES[d][0], dots: VALUES[d][1] }];
  let weight = t => (t === half ? 5 : t % 8 === 0 ? 4 : t % 4 === 0 ? 3 : t % 2 === 0 ? 2 : 1), at = a + 1;
  for (let t = a + 1; t < b; t++) if (weight(t) > weight(at) || (weight(t) === weight(at) && a % 8 === 0 && !rest)) at = t;
  return [...split(a, at, rest, bar, triple), ...split(at, b, rest, bar, triple)];
}

/* Drawing */

let r = x => +x.toFixed(2);
// A value as it can go inside a quoted attribute of the markup built here.
let attr = x => String(x).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
let FLAGS = { 8: 1, 16: 2, 32: 3 };
let SHARPS = [3, 0, 4, 1, 5, 2, 6]; // F C G D A E B, as letters from C
let SIG_POS = { 1: [8, 5, 9, 6, 3, 7, 4], '-1': [4, 7, 3, 6, 2, 5, 1] }; // On a treble staff

// The staff space in pixels, for a zoom in pixels per tick.
let spaceFor = ppt => Math.max(5, Math.min(8, 4.4 + 0.55 * ppt));

// o: { key, beats, bar (first one shown, from 0), bars, width, gutter, heard (the song's pitched notes), color(note), cls(note) }
export function engrave(score, o) {
  let bar = o.beats * BEAT, from = o.bar * bar, to = from + o.bars * bar, ppt = o.width / (to - from), S = spaceFor(ppt);
  let y0 = 0;
  for (let st of score.staves) {
    st.y = y0 + (st.top * S) / 2; // The bottom line
    y0 = st.y - (st.bottom * S) / 2;
  }
  let height = Math.ceil(y0), body = '', head = '';
  let glyph = (name, x, y, extra = '') => `<path transform="translate(${r(x)} ${r(y)}) scale(${r(S * 4) / 1000} ${-r(S * 4) / 1000})" d="${GLYPHS[name][1]}"${extra}></path>`;
  let wide = name => (GLYPHS[name][0] * S) / 250;
  let line = (x1, y1, x2, y2, w) => `<path d="M${r(x1)} ${r(y1)}L${r(x2)} ${r(y2)}" stroke="currentColor" stroke-width="${r(w)}"></path>`;
  let f = signature(o.key), thin = Math.max(0.8, S * 0.13);
  let xOf = t => (t - from) * ppt + S * 1.3;

  for (let st of score.staves) {
    let yOf = pos => st.y - (pos * S) / 2, shift = mod(30 - st.clef.low, 7);
    for (let pos of [0, 2, 4, 6, 8]) {
      let y = r(yOf(pos)), l = `stroke="currentColor" stroke-width="${r(Math.max(0.6, S * 0.1))}" opacity="0.55"`;
      head += `<path d="M0 ${y}H${o.gutter}" ${l}></path>`;
      body += `<path d="M0 ${y}H${o.width}" ${l}></path>`;
    }
    for (let b = 0; b <= o.bars; b++) body += `<path d="M${r(Math.min(o.width - 0.5, b * bar * ppt + 0.5))} ${r(yOf(8))}V${r(yOf(0))}" stroke="currentColor" opacity="0.55"></path>`;

    // Clef, key and time signatures
    let x = S * 0.6;
    head += `<g class="PianoRoll-clef">${glyph(st.clef.glyph, x, yOf(st.clef.line))}</g>`;
    x += wide(st.clef.glyph) + S * 0.4;
    if (f && !score.drums) {
      let n = Math.abs(f), sign = Math.sign(f), name = f > 0 ? 'sharp' : 'flat', step = Math.min(wide(name) * 0.95, (o.gutter - x - S * 0.3) / n);
      let marks = '';
      for (let i = 0; i < n; i++) {
        // The treble pattern, moved to the same letters under this clef.
        let pos = SIG_POS[sign][i] + (shift === 5 ? -2 : 0);
        marks += glyph(name, x, yOf(pos));
        x += step;
      }
      head += `<g class="PianoRoll-keySignature">${marks}</g>`;
      x += S * 0.4;
    }
    if (x + wide('time4') <= o.gutter) head += `<g class="PianoRoll-timeSignature">${glyph('time' + o.beats, x, yOf(6))}${glyph('time4', x, yOf(2))}</g>`;

    for (let b = 0; b < o.bars; b++) body += drawBar(score, st, o, { start: from + b * bar, bar, S, xOf, yOf, glyph, wide, line, thin, f, left: 0, right: o.width, from, to });
  }
  if (score.staves.length > 1) {
    let [a, b] = [score.staves[0].y - S * 4, score.staves.at(-1).y];
    head += `<path d="M1 ${r(a)}V${r(b)}" stroke="currentColor" stroke-width="2"></path>`;
    for (let i = 0; i <= o.bars; i++) body += `<path d="M${r(Math.min(o.width - 0.5, i * bar * ppt + 0.5))} ${r(a)}V${r(b)}" stroke="currentColor" opacity="0.55"></path>`;
  }
  let svg = (w, inner) => `<svg width="${w}" height="${height}" viewBox="0 0 ${w} ${height}" fill="currentColor" class="block" aria-hidden="true">${inner}</svg>`;
  return { height, head: svg(o.gutter, head), body: svg(o.width, body) };
}

function drawBar(score, st, o, c) {
  let { start, bar, S, xOf, yOf, glyph, wide, line, thin, f } = c, end = start + bar, out = '';
  let triple = [...score.triple].filter(t => t >= start && t < end).map(t => t - start);
  let full = st.voices.map(v => v.filter(e => e.s < end && e.e > start));
  let used = [0, 1].filter(v => full[v].length), two = used.length > 1;
  let rest1 = () => glyph('rest1', xOf(start) - S * 1.3 + (xOf(end) - xOf(start) - wide('rest1')) / 2, yOf(6));
  if (!used.length) return rest1();

  // Each voice as notes and rests of plain values
  let parts = used.map(v => {
    let items = [], at = start, forced = two || score.drums ? (v ? -1 : 1) : 0;
    let add = (a, b, e) => {
      for (let p of split(a - start, b - start, !e, bar, triple)) items.push({ ...p, e, forced, v, s: p.a + start, t: p.b + start });
    };
    for (let e of full[v]) {
      if (e.s > at) add(at, e.s, null);
      add(Math.max(at, e.s), Math.min(e.e, end), e);
      at = Math.min(e.e, end);
    }
    if (at < end) add(at, end, null);
    return items;
  });

  // Staff positions and accidentals, in the order they're read
  let sig = letter => (f > 0 ? +(SHARPS.indexOf(letter) < f) : -(6 - SHARPS.indexOf(letter) < -f)), now = new Map();
  for (let it of parts.flat().filter(x => x.e).sort((a, b) => a.s - b.s || b.v - a.v)) {
    it.heads = it.e.heads.map(({ n }) => {
      if (score.drums) {
        let [pos, shape, , open] = KIT[n.p] || [6, 'x'];
        return { n, pos, shape, open };
      }
      let heard = o.heard.filter(m => m !== n && m.s < n.s + n.d && m.s + m.d > n.s).map(m => m.p);
      let next = o.heard.find(m => m.track === n.track && m.s >= n.s + n.d - 2 && m.s <= n.s + n.d + BEAT && Math.abs(m.p - n.p) === 1);
      let { step, alter } = spell(n.p, o.key, heard, next ? next.p : null, (o.chords || []).find(c => c.a <= n.s && c.b > n.s)), shown = null;
      if (it.s === it.e.s && (now.get(step) ?? sig(mod(step, 7))) !== alter) {
        now.set(step, alter);
        shown = ['flat', 'natural', 'sharp'][alter + 1];
      }
      return { n, pos: step - st.clef.low, shape: 'black', shown };
    }).sort((a, b) => a.pos - b.pos);
    it.up = it.forced ? it.forced > 0 : it.heads.at(-1).pos + it.heads[0].pos < 8;
    it.flags = FLAGS[it.base] || 0;
  }

  // Beams: notes shorter than a quarter within a beat, or within half a bar when they're all eighths
  let beams = [];
  for (let items of parts) {
    let group = [], flush = () => { if (group.length > 1) beams.push(group); group = []; };
    let beat = it => Math.floor(it.a / BEAT);
    for (let it of items) {
      if (!it.e || !it.flags) { flush(); continue; }
      if (group.length && beat(group[0]) !== beat(it)) flush();
      group.push(it);
    }
    flush();
  }
  if (o.beats === 4) {
    let plain = g => g.length === 2 && g.every(it => it.base === 8 && !it.dots && it.triple === undefined);
    for (let i = 1; i < beams.length; i++) {
      let [a, b] = [beams[i - 1], beams[i]];
      if (plain(a) && plain(b) && a[0].v === b[0].v && a[0].a % 16 === 0 && b[0].a === a[0].a + BEAT) beams.splice(i - 1, 2, [...a, ...b]);
    }
  }
  for (let g of beams) {
    let hs = g.flatMap(it => it.heads.map(h => h.pos)), hi = Math.max(...hs), lo = Math.min(...hs);
    let up = g[0].forced ? g[0].forced > 0 : hi - 4 !== 4 - lo ? hi - 4 < 4 - lo : mean(hs) < 4;
    for (let it of g) Object.assign(it, { up, beam: g });
  }

  // Where things go. Notes a step apart can't share a column, in a chord or between voices.
  let notes = parts.flat().filter(it => it.e);
  for (let it of notes) {
    let shape = h => (it.base > 2 ? h.shape : h.shape === 'x' ? (it.base === 2 ? 'xHalf' : 'xWhole') : it.base === 2 ? 'half' : 'whole');
    for (let h of it.heads) h.glyph = shape(h);
    it.w = wide(it.heads[0].glyph);
    it.x = xOf(it.s);
    // Room for a sharp or flat between the barline and the first beat
    if (it.s === start && notes.some(x => x.s === start && x.heads.some(h => h.shown))) it.x += Math.min(S * 0.9, Math.max(0, (xOf(start + 4) - xOf(start) - S * 1.8) / 2));
    let order = it.up ? it.heads : [...it.heads].reverse(), prev = null;
    for (let h of order) {
      h.dx = prev && Math.abs(h.pos - prev.pos) === 1 && !prev.dx ? (it.up ? it.w - thin : thin - it.w) : 0;
      prev = h;
    }
  }
  if (two) {
    for (let a of notes.filter(it => it.v === 0)) {
      let b = notes.find(it => it.v === 1 && it.s === a.s);
      if (!b) continue;
      let gap = a.heads[0].pos - b.heads.at(-1).pos, same = gap === 0 && (a.base > 2) === (b.base > 2) && a.base > 1 && b.base > 1;
      if (gap < 2 && !same) (gap < 0 ? a : b).x += a.w * 1.1;
    }
  }

  // Stems and beams
  for (let it of notes) {
    if (it.base === 1) continue;
    it.sx = it.up ? it.x + it.w - thin / 2 : it.x + thin / 2;
    let far = it.heads.at(it.up ? -1 : 0).pos, tip = it.up ? Math.max(far + 7, 4) : Math.min(far - 7, 4);
    if (it.flags > 2) tip += it.up ? 1.5 : -1.5;
    it.tip = yOf(tip);
  }
  for (let g of beams) {
    let { up } = g[0], a = g[0], z = g.at(-1), dir = up ? -1 : 1, levels = Math.max(...g.map(it => it.flags));
    let slope = Math.max(-S, Math.min(S, (z.tip - a.tip) * 0.5)) / Math.max(1, z.sx - a.sx);
    let at = x => a.tip + slope * (x - a.sx), short = 0;
    for (let it of g) {
      let near = yOf(it.heads.at(up ? -1 : 0).pos), least = S * (2.6 + 0.7 * (levels - 1));
      short = Math.max(short, least - (at(it.sx) - near) * dir);
    }
    for (let it of g) it.tip = at(it.sx) + short * dir;
    let bar = (x1, x2, k) => {
      let y = x => at(x) + short * dir - k * S * 0.72 * dir, h = -S * 0.5 * dir;
      out += `<path d="M${r(x1 - thin / 2)} ${r(y(x1))}L${r(x2 + thin / 2)} ${r(y(x2))}V${r(y(x2) + h)}L${r(x1 - thin / 2)} ${r(y(x1) + h)}Z"></path>`;
    };
    bar(a.sx, z.sx, 0);
    for (let k = 1; k < levels; k++) {
      for (let i = 0; i < g.length; i++) {
        if (g[i].flags <= k) continue;
        let j = i;
        while (g[j + 1]?.flags > k) j++;
        // A lone short note gets a stub, towards the note it completes a beat with.
        if (i < j) bar(g[i].sx, g[j].sx, k);
        else if (i === 0) bar(g[i].sx, g[i].sx + Math.min(S * 1.1, (g[1].sx - g[0].sx) / 2), k);
        else bar(g[i].sx - Math.min(S * 1.1, (g[i].sx - g[i - 1].sx) / 2), g[i].sx, k);
        i = j;
      }
    }
  }

  // Accidentals, stacked to the left without touching
  for (let s of new Set(notes.map(it => it.s))) {
    let here = notes.filter(it => it.s === s), cols = [], marks = here.flatMap(it => it.heads.filter(h => h.shown)).sort((a, b) => b.pos - a.pos);
    let edge = Math.min(...here.flatMap(it => it.heads.map(h => it.x + h.dx)));
    for (let h of marks) {
      let k = cols.findIndex(last => last - h.pos >= 6);
      if (k < 0) k = cols.length;
      cols[k] = h.pos;
      out += glyph(h.shown, edge - S * 0.2 - (k + 1) * wide('sharp') + (wide('sharp') - wide(h.shown)), yOf(h.pos));
    }
  }

  for (let it of notes) {
    let { heads, up } = it, hi = heads.at(-1).pos, lo = heads[0].pos, right = Math.max(...heads.map(h => h.dx)) + it.w;
    for (let pos = 10; pos <= hi; pos += 2) out += line(it.x - S * 0.35, yOf(pos), it.x + it.w + S * 0.35, yOf(pos), thin);
    for (let pos = -2; pos >= lo; pos -= 2) out += line(it.x - S * 0.35, yOf(pos), it.x + it.w + S * 0.35, yOf(pos), thin);
    if (it.base > 1) {
      out += line(it.sx, yOf(up ? lo : hi), it.sx, it.tip, thin);
      if (it.flags && !it.beam) out += glyph(`flag${it.base}${up ? 'u' : 'd'}`, it.sx - thin / 2, it.tip);
    }
    let mid = (heads.length - 1) / 2;
    heads.forEach((h, i) => {
      let x = it.x + h.dx, y = yOf(h.pos), color = o.color(h.n);
      out += `<g class="${attr(o.cls(h.n))} cursor-pointer" data-note="${attr(h.n.id)}"${color ? ` fill="${attr(color)}"` : ''}><rect x="${r(x)}" y="${r(y - S / 2)}" width="${r(it.w)}" height="${r(S)}" opacity="0"></rect>${glyph(h.glyph, x, y)}</g>`;
      if (h.open) out += `<circle cx="${r(x + it.w / 2)}" cy="${r(up ? it.tip - S * 0.8 : y - S * 1.3)}" r="${r(S * 0.35)}" fill="none" stroke="currentColor" stroke-width="${r(thin)}"></circle>`;
      if (it.dots) out += `<circle cx="${r(it.x + right + S * 0.45)}" cy="${r(yOf(h.pos % 2 === 0 ? h.pos + 1 : h.pos))}" r="${r(S * 0.2)}"></circle>`;
      // Ties: over for the upper notes of a chord, under for the lower, away from a single note's stem
      let over = it.forced ? it.forced > 0 : heads.length === 1 ? !up : i > mid || (i === mid && !up), dir = over ? -1 : 1;
      let tie = (x1, x2) => {
        let y1 = y + dir * S * 0.65, bulge = dir * Math.min(S * 1.1, S * 0.45 + (x2 - x1) * 0.06), w = x2 - x1;
        out += `<path d="M${r(x1)} ${r(y1)}C${r(x1 + w * 0.3)} ${r(y1 + bulge)} ${r(x2 - w * 0.3)} ${r(y1 + bulge)} ${r(x2)} ${r(y1)}C${r(x2 - w * 0.3)} ${r(y1 + bulge + dir * S * 0.2)} ${r(x1 + w * 0.3)} ${r(y1 + bulge + dir * S * 0.2)} ${r(x1)} ${r(y1)}Z"></path>`;
      };
      if (it.t < it.e.e) tie(x + it.w * 0.8, it.t >= c.to ? c.right + S * 2 : xOf(it.t) + it.w * 0.2);
      if (it.s > it.e.s && it.s === c.from) tie(-S * 2, x + it.w * 0.2);
    });
  }

  // Rests, out of the other voice's way. The feet's rests in a drum part go without saying.
  for (let items of parts) {
    if (items.every(it => !it.e)) continue;
    for (let it of items) {
      if (it.e || (score.drums && two && it.v === 1)) continue;
      let name = 'rest' + it.base, pos = (it.base === 1 ? 6 : 4) + (two ? (it.v ? -6 : 4) : 0);
      out += glyph(name, xOf(it.s), yOf(pos));
      if (it.base <= 2 && (pos < 0 || pos > 8)) out += line(xOf(it.s) - S * 0.3, yOf(pos), xOf(it.s) + wide(name) + S * 0.3, yOf(pos), thin);
    }
    for (let t of new Set(items.map(it => it.triple).filter(t => t !== undefined))) {
      let g = items.filter(it => it.triple === t), ns = g.filter(it => it.e), up = ns[0]?.up ?? true, dir = up ? -1 : 1;
      let x1 = xOf(g[0].s), x2 = xOf(g.at(-1).s) + S * 1.2, y = ns.length ? (up ? Math.min : Math.max)(...ns.map(it => it.tip)) : yOf(9);
      let mx = (x1 + x2) / 2;
      y += dir * S * 0.7;
      if (ns.length !== g.length || !ns.every(it => it.beam === ns[0].beam && it.beam)) {
        let hook = y - dir * S * 0.6;
        out += `<path d="M${r(x1)} ${r(hook)}V${r(y)}H${r(mx - S)}M${r(mx + S)} ${r(y)}H${r(x2)}V${r(hook)}" fill="none" stroke="currentColor" stroke-width="${r(thin)}"></path>`;
      }
      out += glyph('tuplet3', mx - wide('tuplet3') / 2, y + (up ? S * 0.5 : S * 0.9));
    }
  }
  return out;
}

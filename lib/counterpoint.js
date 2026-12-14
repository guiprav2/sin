// Counterpoint by rule, after Fux: lines written against a given melody, the cantus firmus. Nothing here knows about
// the page or the song: melodies go in as notes { p, s, d }, and come out the same way.
//
// Each cantus note is a "measure", however long it is. A species says how the new line moves against it:
//   1: note against note. 2: two notes. 3: four. 4: tied over from the measure before, which makes suspensions.
//   5: all of those mixed. 'free': the same mix in every voice, with the voices taking turns to move.
// With three or four voices, one new voice has the species and the others go note against note, as in Fux.
//
// write() looks for the best line with a beam search, from left to right. Breaking a rule costs more than any amount of
// plainness, so it only happens when there's no way around it. check() then reads the result on its own, without
// looking at how it was made, and says what was broken. The same options and seed always give the same notes.
import { NAMES, degree, inScale, mod } from './music.js';

export let SPECIES = [1, 2, 3, 4, 5, 'free'];
export let DISSONANCE = ['none', 'species', 'loose'];
let BROKEN = 1000, WIDTH = 100;

/* Pitches */

// The key's notes, and the raised seventh that cadences need where the key has a low one. Phrygian does without.
function space(key) {
  let base = { root: key.root, mode: key.mode === 'harmonic minor' ? 'minor' : key.mode }, tonic = NAMES.indexOf(key.root);
  let raised = key.mode !== 'phrygian' && !inScale(tonic + 11, base) ? mod(tonic + 11, 12) : null, memo = new Map();
  let spell = p => {
    if (!memo.has(p)) { let { step, alt } = degree(p, base); memo.set(p, { step, plain: !alt || mod(p, 12) === raised }); }
    return memo.get(p);
  };
  // Asked for over and over, so worked out once
  let table = fn => { let seen = []; return (a, b) => (seen[a * 128 + b] ??= { x: fn(a, b) }).x; };
  let sp = { key: base, tonic, raised, harmonic: key.mode === 'harmonic minor', spell, has: p => inScale(p, base) };
  sp.steps = table((a, b) => (spell(a).plain && spell(b).plain ? spell(b).step - spell(a).step : null));
  sp.interval = table((a, b) => measure(sp, a, b));
  return sp;
}

// Scale steps from a to b, or null if one of them is foreign to the key and can't be spelled.
let steps = (sp, a, b) => sp.steps(a, b);

let SIZES = { 0: [0], 3: [2], 4: [2], 5: [3], 6: [3, 4], 7: [4], 8: [5], 9: [5] };
// 'perfect' (unison, fifth, octave), 'sweet' (thirds and sixths), 'fourth' (and tritones: fine between upper voices) or 'harsh'
let interval = (sp, a, b) => sp.interval(a, b);
function measure(sp, a, b) {
  if (a > b) [a, b] = [b, a];
  let x = (b - a) % 12, n = steps(sp, a, b);
  if (!SIZES[x] || (n !== null && !SIZES[x].includes(mod(n, 7)))) return 'harsh';
  return x === 0 || x === 7 ? 'perfect' : x === 5 || x === 6 ? 'fourth' : 'sweet';
}
let sweetEnough = (kind, bass) => kind === 'perfect' || kind === 'sweet' || (kind === 'fourth' && !bass);
let samePerfect = (a, b, c, d) => { let x = mod(b - a, 12), y = mod(d - c, 12); return x === y && (x === 0 || x === 7); };

/* Time */

function random(seed) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// One note at a time, in order: of notes that start together the highest is kept, and notes stop where the next starts.
export function melody(notes) {
  let out = [];
  for (let n of [...notes].sort((a, b) => a.s - b.s || b.p - a.p)) {
    let last = out.at(-1);
    if (last && n.s <= last.s) continue;
    if (last) last.d = Math.min(last.d, n.s - last.s);
    out.push({ ...n });
  }
  return out;
}

// Ways to fill a measure in fifth species, in eighths of it: [length, tied to the note before].
let FIGURES = [
  { n: [[4], [4]], w: 2 }, { n: [[4], [2], [2]], w: 3 }, { n: [[2], [2], [4]], w: 2 }, { n: [[2], [2], [2], [2]], w: 3 }, { n: [[6], [2]], w: 2 },
  { n: [[4, 1], [4]], w: 4 }, { n: [[4, 1], [2], [2]], w: 5 }, { n: [[2, 1], [2], [2], [2]], w: 2 }, { n: [[4], [2], [1], [1]], w: 2, fast: true }, { n: [[2, 1], [1], [1], [4]], w: 2, fast: true },
];
let WHOLE = { n: [[8]], w: 3 }, TIED = { n: [[8, 1]], w: 1 };

// The slots a line fills: { s, d, i: which cantus note, first: on the beat, tie, short }.
function rhythm(cantus, species, rnd, others) {
  let out = [], last = cantus.length - 1, figure = null;
  let joined = i => i > 0 && Math.abs(cantus[i - 1].s + cantus[i - 1].d - cantus[i].s) < 0.01;
  let put = (i, parts) => {
    let at = 0, { s, d } = cantus[i];
    for (let [len, tie] of parts) {
      out.push({ i, s: s + (d * at) / 8, d: (d * len) / 8, first: at === 0, tie: !!tie, short: len === 1 });
      at += len;
    }
  };
  let rest = i => { put(i, [[4], [4]]); out.splice(-2, 1); };
  for (let i = 0; i <= last; i++) {
    let { d } = cantus[i], room = k => d / k >= 2, long = out.length && out.at(-1).d >= cantus[i].d / 4 && joined(i);
    if (i === last || species === 1 || !room(2)) put(i, [[8]]);
    else if (species === 2) i ? put(i, [[4], [4]]) : rest(i);
    else if (species === 3) put(i, room(4) ? [[2], [2], [2], [2]] : [[4], [4]]);
    else if (species === 4) i ? put(i, [[4, long], [4]]) : rest(i);
    else if (!i && (species === 5 || others.length)) rest(i);
    else if (i === last - 1 && species === 5) put(i, [[4, long], [4]]);
    else {
      let busy = others.map(o => o.filter(n => n.s > cantus[i].s && n.s < cantus[i].s + d).length).reduce((a, b) => a + b, 0);
      let list = [...FIGURES, ...(species === 'free' ? [WHOLE, TIED] : [])].filter(f => f !== figure && (long || !f.n[0][1]) && (!f.fast || room(8)) && (room(4) || f.n.every(([l]) => l >= 4)));
      if (!list.length) list = [FIGURES[0]];
      // Voices take turns: where the others are busy this one holds, and the other way round
      let weight = f => f.w * (species === 'free' && others.length ? (busy >= 2 ? (f.n.length <= 2 ? 4 : 1) : f.n.length >= 3 ? 3 : 1) : 1);
      let x = rnd() * list.reduce((t, f) => t + weight(f), 0);
      figure = list.find(f => (x -= weight(f)) <= 0) || list[0];
      put(i, figure.n);
    }
  }
  return out;
}

/* Lines */

// What a move costs as melody, wherever it is. Adds to what's wrong with it in `bad`.
function tune(sp, st, p, strict, quick, bad) {
  let by = p - st.p, size = Math.abs(by), n = steps(sp, st.p, p), cost = 0, was = st.by;
  if (size > 12) bad.push('leap');
  else if (size === 6 || size === 10 || size === 11 || (n !== null && ((Math.abs(n) === 1 && size > 2) || (n === 0 && size % 12) || (Math.abs(n) === 3 && size === 4)))) bad.push('leap');
  else if (size === 9 || by === -8) strict ? bad.push('leap') : (cost += 3);
  cost += size <= 2 ? 0 : (size <= 4 ? 1 : size === 5 ? 2 : size === 7 ? 3 : 4.5) * (quick ? 1.6 : 1);
  if (was && size) {
    let turned = Math.sign(was) !== Math.sign(by), leapt = Math.abs(was) > 2, leaps = size > 2;
    if (leapt && leaps && !turned) {
      let sum = size + Math.abs(was);
      if (sum > 12 || sum === 10 || sum === 11 || sum === 6) strict ? bad.push('leap') : (cost += 4);
      cost += 2.5;
    } else if (leapt && leaps) cost += 1;
    if (Math.abs(was) >= 5 && !turned && !leaps) cost += 1.5;
    if (Math.abs(was) >= 8 && !(turned && !leaps)) strict ? bad.push('recover') : (cost += 2);
  }
  if (size && p === st.pp && st.p === st.p3) cost += 4;
  else if (size && p === st.pp) cost += quick ? 0.8 : 1.2;
  let hi = Math.max(st.hi, p), lo = Math.min(st.lo, p);
  if (hi - lo > (strict ? 16 : 19)) bad.push('range');
  return cost;
}

let start = { p: null, pp: null, p3: null, by: 0, hi: -1, lo: 200, peaks: 0, must: null, off: false, run: 0, runOf: '', beat: null, again: 0, cost: 0, bad: 0, back: null };

// One more note on a line, remembering only what later rules ask about.
function grow(st, p, cost, bad, more) {
  let by = st.p === null ? 0 : p - st.p, hi = Math.max(st.hi, p);
  return {
    ...st, p, pp: by ? st.p : st.pp, p3: by ? st.pp : st.p3, by: by || st.by, hi, lo: Math.min(st.lo, p), peaks: p > st.hi ? 1 : p === st.hi && by ? st.peaks + 1 : st.peaks,
    again: st.p === p ? st.again + 1 : 0, cost: st.cost + cost + bad.length * BROKEN, bad: st.bad + bad.length, back: st, ...more,
  };
}

// Keeps the cheapest line for each situation that looks the same to the rules ahead, and then the cheapest overall.
function prune(list, width) {
  let best = new Map();
  for (let st of list) {
    let id = `${st.p},${st.pp},${st.hi},${st.lo},${st.must?.join('') || ''},${st.run},${st.beat}`, x = best.get(id);
    if (!x || st.cost < x.cost) best.set(id, st);
  }
  return [...best.values()].sort((a, b) => a.cost - b.cost).slice(0, width);
}

let pitches = st => { let out = []; for (let x = st; x.back; x = x.back) out.unshift(x.p); return out; };
let shapeCost = st => (st.peaks > 1 ? 3 * (st.peaks - 1) : 0) + (st.hi - st.lo < 5 ? 5 : 0);

/* A cantus firmus */

// A melody to write against: steps mostly, one high point, from the key's root back to it by step from above.
export function cantusFirmus({ key, length = 10, each = 32, at = 0, seed = 1, center = 60, strict = true }) {
  let sp = space(key), rnd = random(seed * 7 + 3), tonic = center - mod(center - sp.tonic, 12), home = tonic + (center - tonic > 6 ? 12 : 0);
  let all = range(home - 9, home + 16).filter(sp.has), states = [start], top = Math.round(length * (0.4 + rnd() * 0.3));
  for (let i = 0; i < length; i++) {
    let dice = new Map(all.map(p => [p, rnd() * 4.5])), next = [];
    for (let st of states) {
      for (let p of all) {
        let bad = [], cost = dice.get(p);
        if ((i === 0 || i === length - 1) && p !== home) continue;
        if (i === length - 2 && sp.spell(p).step - sp.spell(home).step !== 1) continue;
        if (i) {
          if (p === st.p) continue;
          cost += tune(sp, st, p, strict, false, bad);
          if (i === top ? p <= st.hi : p >= st.hi && i > top) cost += 5;
        }
        if (!bad.length) next.push(grow(st, p, cost, bad));
      }
    }
    states = prune(next, WIDTH);
  }
  let best = states.map(st => ({ st, cost: st.cost + shapeCost(st) })).sort((a, b) => a.cost - b.cost)[0];
  if (!best) throw new Error('No cantus firmus fits');
  return pitches(best.st).map((p, i) => ({ p, s: at + i * each, d: each }));
}

let range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);

/* Writing */

// How a cantus ends: 'down' (2 to 1), 'up' (7 to 1), or '' when it doesn't close that way. A Phrygian ending has no
// leading tone, and a bass can only stand under it when there are no more than two voices.
function cadence(sp, cantus, count) {
  if (count > 2 && sp.key.mode === 'phrygian') return '';
  let [a, b] = cantus.slice(-2);
  if (!b || mod(b.p, 12) !== sp.tonic) return '';
  let n = steps(sp, a.p, b.p);
  return n === -1 ? 'down' : n === 1 ? 'up' : '';
}

// The other voices as a slot sees them: what sounds with it, what sounded just before, and what moves while it's held.
function around(slot, before, beat, voices) {
  return voices.map(v => {
    let at = t => v.notes.find(n => n.s <= t + 0.001 && n.s + n.d > t + 0.001), now = at(slot.s), prev = v.notes.findLast(n => n.s + n.d <= slot.s + 0.001);
    let k = now ? v.notes.indexOf(now) : -1, fresh = !!now && Math.abs(now.s - slot.s) < 0.01;
    return {
      place: v.place, cantus: v.cantus, now: now?.p ?? null, fresh, was: before === null ? null : fresh ? (prev?.p ?? null) : (now?.p ?? null), beat: beat === null ? null : (at(beat)?.p ?? null),
      later: v.notes.filter(n => n.s > slot.s + 0.01 && n.s < slot.s + slot.d - 0.01).map(n => { let i = v.notes.indexOf(n); return { p: n.p, in: n.p - (v.notes[i - 1]?.p ?? n.p), out: (v.notes[i + 1]?.p ?? n.p) - n.p }; }), k,
    };
  });
}

let isStep = x => Math.abs(x) === 1 || Math.abs(x) === 2;

// The best few lines for one voice against the others. Each is { notes, cost, bad }.
function solve({ sp, cantus, voices, place, count, species, slots, strict, parallels, dissonance, lo, hi, center, leads, seed }) {
  let close = cadence(sp, cantus, count), rnd = random(seed * 31 + place * 7 + 1), endsHome = mod(cantus.at(-1).p, 12) === sp.tonic, last = slots.length - 1;
  let all = range(lo, hi).filter(p => sp.has(p) || mod(p, 12) === sp.raised), states = [start], two = count === 2, quick = species !== 1 && species !== 4;
  let turns = species !== 2, beatAt = null, weakAt = null, climb = mod(sp.tonic + (sp.has(sp.tonic + 11) ? 11 : sp.raised !== null ? 11 : 10), 12);
  for (let [j, slot] of slots.entries()) {
    let penult = slots[j + 1]?.i === cantus.length - 1, final = j === last;
    let others = around(slot, j ? slots[j - 1].s : null, species === 4 ? weakAt : beatAt, voices), dice = new Map(all.map(p => [p, seed ? rnd() * 2.6 : 0])), next = [];
    let low = Math.max(...others.filter(o => o.place < place && o.now !== null).map(o => o.now), -1), high = Math.min(...others.filter(o => o.place > place && o.now !== null).map(o => o.now), 200);
    let clean = 0;
    for (let st of states) {
      let pool = slot.tie && st.p !== null ? [st.p, ...all.filter(p => p !== st.p)] : all;
      for (let p of pool) {
        if (st.p !== null && Math.abs(p - st.p) > 12) continue;
        let bad = [], cost = dice.get(p) + Math.max(0, Math.abs(p - center) - 5) * 0.35, held = slot.tie && p === st.p, must = null, by = st.p === null ? 0 : p - st.p;
        if (slot.tie && !held) cost += species === 4 ? 7 : 3;
        // The raised seventh belongs to the cadence, and goes up
        if (mod(p, 12) === sp.raised && !sp.has(p) && !(penult && leads) && !(sp.harmonic || !strict)) continue;
        if (st.p !== null && !sp.has(st.p) && mod(st.p, 12) === sp.raised && !held && by !== 1) bad.push('leading');

        if (st.p !== null && !held) {
          if (!by) species === 1 && st.again < 1 ? (cost += 4) : strict ? bad.push('repeat') : (cost += 6);
          else cost += tune(sp, st, p, strict, quick, bad);
          if (slot.short && !isStep(by)) cost += 12;
        }

        // Against the others
        if (p < low || p > high) strict ? bad.push('cross') : (cost += 8);
        let off = false, n = by && st.p !== null ? steps(sp, st.p, p) : 0, thirds = false, tones = new Set([mod(p, 12)]);
        for (let o of others) {
          if (o.now === null) continue;
          tones.add(mod(o.now, 12));
          let bass = Math.min(o.place, place) === 0, kind = interval(sp, p, o.now), ok = sweetEnough(kind, bass), gap = Math.abs(p - o.now);
          if (!ok) off = true;
          if (p === o.now && j && !final) slot.first && two && strict ? bad.push('unison') : (cost += slot.first ? 4 : 1.5);
          if (Math.abs(o.place - place) === 1) cost += gap > 16 ? (gap - 16) * 0.8 : gap > 12 && !bass ? 1.5 : 0;
          if (kind === 'perfect' && slot.first && j && !final) cost += two ? 1.6 : 0.5;
          if (o.was !== null && st.p !== null && by && o.now !== o.was) {
            let together = Math.sign(by) === Math.sign(o.now - o.was), outer = two || Math.abs(o.place - place) === count - 1;
            if (samePerfect(Math.min(st.p, o.was), Math.max(st.p, o.was), Math.min(p, o.now), Math.max(p, o.now))) parallels ? bad.push('parallel') : (cost += 2);
            else if (kind === 'perfect' && together) {
              let upper = p > o.now ? by : o.now - o.was;
              if (parallels && strict && (two || (outer && !isStep(upper)))) bad.push('hidden');
              else cost += isStep(upper) ? 1 : 2.5;
            }
            if (o.cantus) cost += together ? 0.8 : 0;
          } else if (o.cantus && st.p !== null) cost += 0.3;
          // From beat to beat, or between the notes that count under suspensions
          if (species !== 1 && slot.first !== (species === 4) && st.beat !== null && o.beat !== null && p !== st.beat && o.now !== o.beat && samePerfect(Math.min(st.beat, o.beat), Math.max(st.beat, o.beat), Math.min(p, o.now), Math.max(p, o.now)))
            parallels && strict && species === 2 ? bad.push('beats') : (cost += parallels ? 4 : 1);
          // The others moving while this note is held
          let calm = ok;
          for (let m of o.later) {
            if (o.place < place ? m.p > p : m.p < p) strict ? bad.push('cross') : (cost += 8);
            let good = sweetEnough(interval(sp, p, m.p), bass);
            if (!good && !(isStep(m.in) && isStep(m.out) && dissonance !== 'none')) calm && dissonance !== 'none' ? (must = ['down']) : bad.push('dissonance');
            calm = good;
          }
        }
        if (off) {
          let step = n !== null ? Math.abs(n) === 1 : isStep(by), dir = Math.sign(by);
          if (dissonance === 'none' && !held) bad.push('dissonance');
          else if (held && !slot.first) must = st.must;
          else if (held) {
            if (st.off || dissonance === 'none') bad.push('dissonance');
            must = ['down'];
            cost -= species === 4 ? 4 : 3;
          } else if (slot.first || species === 4 || final || j === 0) {
            if (dissonance === 'loose' && step && !final && !st.off) { must = ['up', 'down']; cost += 4; } else bad.push('dissonance');
          } else if (!step || st.off) dissonance === 'loose' && step ? ((must = [dir > 0 ? 'up' : 'down']), (cost += 3)) : bad.push('dissonance');
          else must = turns ? (dir < 0 ? ['down', 'up', 'skip'] : ['up', 'down']) : [dir > 0 ? 'up' : 'down'];
          if (must?.length > 1) cost += 0.4;
        }
        // What the note before asked for
        if (st.must && !held) {
          let went = n === 1 || (n === null && by > 0 && isStep(by)) ? 'up' : n === -1 || (n === null && by < 0 && isStep(by)) ? 'down' : n === -2 ? 'skip' : '';
          if (!st.must.includes(went)) bad.push('resolve');
          else if (went === 'skip') { must = ['up']; cost += 1.5; if (off) bad.push('dissonance'); } // The cambiata
        }
        if (final && must) bad.push('resolve');

        // Beginning and end
        let ground = others.filter(o => o.now !== null), under = place === 0 ? p : Math.min(p, ...ground.filter(o => o.place < place).map(o => o.now)), cf = ground.find(o => o.cantus);
        if (j === 0 && cf) {
          let kind = interval(sp, p, cf.now);
          if (kind !== 'perfect') two && strict ? bad.push('begin') : (cost += 3);
          if (place === 0 && mod(cantus[0].p, 12) === sp.tonic && mod(p, 12) !== sp.tonic) strict ? bad.push('begin') : (cost += 5);
        }
        if (final) {
          let pc = mod(p, 12), goal = mod(cantus.at(-1).p, 12);
          if (two || place === 0) { if (pc !== goal) (endsHome && strict) || interval(sp, p, cantus.at(-1).p) !== 'perfect' ? bad.push('end') : (cost += 5); }
          else if (interval(sp, p, under) === 'sweet') cost += mod(p - under, 12) === 4 ? 1 : mod(p - under, 12) === 3 ? 2.5 : 6;
          cost += shapeCost(grow(st, p, 0, []));
        }
        if (penult && close) {
          let want = close === 'down' ? climb : mod(cantus.at(-2).p, 12) === mod(p, 12) ? -1 : null, degreeOf = sp.spell(p).step - sp.spell(cantus.at(-1).p).step;
          if (leads && close === 'down' && mod(p, 12) !== want) strict ? bad.push('cadence') : (cost += 5);
          if (leads && close === 'up' && mod(degreeOf, 7) !== 1) strict && two ? bad.push('cadence') : (cost += 4);
          // The other voices leave the leading tone alone, and leave room for it
          if (!leads && close === 'down' && (mod(degreeOf, 7) === 6 || !sweetEnough(interval(sp, p, p + mod(climb - p, 12)), place === 0))) bad.push('leading');
        }

        // Thirds and sixths in a row
        let { run, runOf } = st;
        if (slot.first && cf && species !== 4) {
          let x = mod(Math.abs(p - cf.now), 12), of = interval(sp, p, cf.now) !== 'sweet' ? '' : x < 5 ? 'third' : 'sixth';
          run = of && of === runOf ? run + 1 : 1;
          runOf = of;
          if (of && run > 3) strict && species === 1 ? bad.push('run') : (cost += 2 * (run - 3));
        }
        // Full chords, with a third
        if (!two && slot.first && !final && ground.length === count - 1) cost += tones.size < 3 ? 2.2 : 0;
        if (bad.length > 2 || (clean > WIDTH * 4 && st.bad + bad.length)) continue;
        if (!(st.bad + bad.length)) clean++;
        next.push(grow(st, p, cost, bad, { must, off, run, runOf, beat: slot.first !== (species === 4) ? p : st.beat }));
      }
    }
    if (!next.length) return [];
    states = prune(next, WIDTH);
    if (slot.first) beatAt = slot.s;
    else weakAt = slot.s;
  }
  return states.slice(0, 40).map(st => {
    let ps = pitches(st), notes = [];
    for (let [j, slot] of slots.entries()) {
      let prev = notes.at(-1);
      if (slot.tie && prev && prev.p === ps[j]) prev.d += slot.d;
      else notes.push({ p: ps[j], s: slot.s, d: slot.d, first: slot.first });
    }
    return { notes, cost: st.cost, bad: st.bad };
  });
}

// cantus: notes, one at a time. key: { root, mode }. voices: 2 to 4, the cantus included. at: where the cantus is,
// 'low', 'middle' or 'high'. lo and hi: how low and high the new voices may go. seed: 0 gives the best line there is,
// and other numbers give others nearly as good.
// Returns { voices: [{ place, cantus, notes }] from the lowest up, broken: [{ rule, at, places, text }] }.
export function write({ cantus, key, voices = 2, species = 1, at = 'low', lo = 28, hi = 96, strict = true, parallels = true, dissonance = 'species', seed = 0 }) {
  cantus = melody(cantus);
  if (cantus.length < 3) throw new Error('A cantus firmus needs three notes or more');
  if (hi - lo < 7) throw new Error('The range is too narrow: leave a fifth or more');
  let sp = space(key), mean = cantus.reduce((t, n) => t + n.p, 0) / cantus.length, home = at === 'low' ? 0 : at === 'high' ? voices - 1 : Math.min(voices - 1, voices === 2 ? 0 : 1);
  let given = { place: home, cantus: true, notes: cantus }, rest = range(0, voices - 1).filter(x => x !== home);
  let main = rest.at(-1), order = species === 'free' ? rest : [...rest.filter(x => x !== main).sort((a, b) => a - b), main];
  let seat = place => {
    let center = Math.round(mean + (place - home) * [10, 8, 7][voices - 2]), a = Math.max(lo, center - 12), b = Math.min(hi, center + 12);
    return b - a < 7 ? { lo: Math.max(lo, Math.min(a, hi - 12)), hi: Math.min(hi, Math.max(b, lo + 12)), center: Math.round((lo + hi) / 2) } : { lo: a, hi: b, center: Math.max(a + 5, Math.min(b - 5, center)) };
  };
  // A few ways to write each voice, each against a few ways to write the ones before it
  let parts = [{ voices: [given], cost: 0, bad: 0 }];
  for (let place of order) {
    let mine = species === 'free' || place === main ? species : 1, next = [], tries = mine === 5 || mine === 'free' ? 3 : 1;
    for (let part of parts) {
      for (let k = 0; k < tries; k++) {
        let slots = rhythm(cantus, mine, random(seed * 101 + k * 13 + place), part.voices.filter(v => !v.cantus).map(v => v.notes));
        let found = solve({ sp, cantus, voices: part.voices, place, count: voices, species: mine, slots, strict, parallels, dissonance, ...seat(place), leads: place === main, seed });
        let few = [];
        for (let x of found) if (few.length < 4 && !few.some(y => y.notes.filter((n, i) => n.p === x.notes[i]?.p).length > x.notes.length * 0.8)) few.push(x);
        for (let x of few) next.push({ voices: [...part.voices, { place, cantus: false, species: mine, notes: x.notes }], cost: part.cost + x.cost, bad: part.bad + x.bad });
      }
    }
    if (!next.length) throw new Error('Nothing fits in that range. Widen it, or move the cantus');
    parts = next.sort((a, b) => a.cost - b.cost).slice(0, place === order.at(-1) ? 6 : 4);
  }
  let graded = parts.map(x => ({ voices: [...x.voices].sort((a, b) => a.place - b.place), cost: x.cost })).map(x => ({ ...x, broken: check(x.voices, { key, strict, parallels, dissonance, species }) }));
  let best = graded.reduce((a, b) => (b.broken.length < a.broken.length ? b : a));
  return { voices: best.voices.map(v => ({ ...v, notes: v.notes.map(({ p, s, d }) => ({ p, s, d })) })), broken: best.broken };
}

/* Checking */

export let RULES = {
  fifths: 'parallel fifths', octaves: 'parallel octaves', hidden: 'a perfect interval reached in the same direction', dissonance: 'a dissonance left hanging',
  cross: 'voices that cross', leap: 'an awkward leap', range: 'a line that spans too much', cadence: 'an ending without its leading tone', end: 'an ending that isn’t at rest',
};

// Reads finished voices, from the lowest up, and lists what breaks the rules. It only looks at the notes.
export function check(voices, { key, strict = true, parallels = true, dissonance = 'species', species = 1 }) {
  let sp = space(key), out = [], add = (rule, at, ...places) => out.push({ rule, at, places, text: RULES[rule] });
  let on = (v, t) => v.notes.findIndex(n => n.s <= t + 0.001 && n.s + n.d > t + 0.001), cantus = voices.find(v => v.cantus), beats = cantus.notes.map(n => n.s), isBeat = t => beats.some(b => Math.abs(b - t) < 0.01);
  for (let [x, a] of voices.entries()) {
    for (let b of voices.slice(x + 1)) {
      let times = [...new Set([...a.notes, ...b.notes].map(n => n.s))].sort((p, q) => p - q), prev = null;
      for (let t of times) {
        let i = on(a, t), j = on(b, t);
        if (i < 0 || j < 0) { prev = null; continue; }
        let p = a.notes[i], q = b.notes[j], kind = interval(sp, p.p, q.p);
        if (p.p > q.p && strict) add('cross', t, a.place, b.place);
        if (!sweetEnough(kind, a === voices[0])) {
          // Somebody has to explain it: whoever came last passes by step, or whoever was there first steps down
          let moves = (v, k) => [v.notes[k].p - (v.notes[k - 1]?.p ?? NaN), (v.notes[k + 1]?.p ?? NaN) - v.notes[k].p];
          let passes = (v, k) => { let [i0, o0] = moves(v, k); return isStep(i0) && (isStep(o0) || (i0 < 0 && (o0 === -3 || o0 === -4) && isStep(moves(v, k + 1)[1]) && moves(v, k + 1)[1] > 0)) && (dissonance === 'loose' || !isBeat(v.notes[k].s)) && !(species === 2 && Math.sign(i0) !== Math.sign(o0)); };
          let hangs = (v, k) => { let o = moves(v, k)[1]; return v.notes[k].s < t - 0.01 && (o === -1 || o === -2); };
          let fine = dissonance !== 'none' && ((!a.cantus && passes(a, i)) || (!b.cantus && passes(b, j)) || (!a.cantus && hangs(a, i)) || (!b.cantus && hangs(b, j)));
          if (!fine) add('dissonance', t, a.place, b.place);
        }
        if (prev && parallels) {
          let [p0, q0] = prev, up = p.p - p0, vp = q.p - q0;
          if (up && vp) {
            if (samePerfect(p0, q0, p.p, q.p)) add(mod(q.p - p.p, 12) ? 'fifths' : 'octaves', t, a.place, b.place);
            else if (strict && kind === 'perfect' && Math.sign(up) === Math.sign(vp) && (voices.length === 2 || (x === 0 && b === voices.at(-1) && !isStep(vp)))) add('hidden', t, a.place, b.place);
          }
        }
        prev = [p.p, q.p];
      }
    }
  }
  for (let v of voices) {
    if (v.cantus) continue;
    let ps = v.notes.map(n => n.p);
    for (let i = 1; i < ps.length; i++) { let x = Math.abs(ps[i] - ps[i - 1]), n = steps(sp, ps[i - 1], ps[i]); if (x > 12 || [6, 10, 11].includes(x) || (n !== null && Math.abs(n) === 1 && x > 2) || (strict && x === 9)) add('leap', v.notes[i].s, v.place); }
    if (Math.max(...ps) - Math.min(...ps) > (strict ? 16 : 19)) add('range', v.notes[0].s, v.place);
  }
  let end = voices.map(v => v.notes.at(-1)), low = end[0], t = cantus.notes.at(-1).s;
  if (cantus.notes.length && mod(cantus.notes.at(-1).p, 12) === sp.tonic) {
    if (mod(low.p, 12) !== sp.tonic) add('end', t, voices[0].place);
    let climb = mod(sp.tonic + (sp.has(sp.tonic + 11) || sp.raised !== null ? 11 : 10), 12);
    if (strict && cadence(sp, cantus.notes, voices.length) === 'down' && !voices.some(v => !v.cantus && mod(v.notes.at(-2)?.p ?? -1, 12) === climb)) add('cadence', cantus.notes.at(-2).s);
  }
  return out;
}

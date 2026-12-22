// Linked note patterns.
//
// A note is { id, p, s, d, v, m }: pitch, start, duration, velocity and memberships. A membership { g, c, k } says
// "I'm note k of copy c of pattern g". Notes with the same g and k in different copies are linked: an edit to one is
// made to all. A note can belong to several patterns, so links are followed through every membership.
//
// Placing is different from editing: moving in time or deleting a *whole* copy only affects that copy.
//
// A copy can also be a variation: a take on another copy of the pattern, its source. Its shape lives in the pattern, as
// vars[c] = { src, track, off, from, to, rev, semis, steps, inv, axis, rate, only, own, fit, voice, made }:
//   - from and to: the part of the source that's used, in song ticks (the source's notes that start in it)
//   - rev: played backwards within that part
//   - semis and steps: transposed by semitones, and by scale degrees in the song's key
//   - inv: upside down, in the key, around the pitch `axis`
//   - rate: how many times as long it lasts (2 is augmentation, 0.5 diminution)
//   - only: what it follows, if not everything. 'rhythm': its pitches are its own. 'pitch': its timing is its own.
//     own.p[k] and own.t[k] = [s, d, v] hold those, as the source would have them, so the rest of the shape applies to them
//   - fit: follows the chords. Its notes move from the chord the source is played over to the one it lands on. The
//     harmony is heard from everything but the copies that follow it, so they can't argue with themselves
//   - off: how far the variation sits from the source, in ticks, so the part's start lands at from + off
//   - voice: a second voice, that many scale steps from the line the rest of the shape makes (2 is a third above). Under
//     chord notes it sings chord notes. It doesn't count towards the harmony either
//   - made: the note keys it showed last time, to tell notes deleted from it from notes it never had
// Its notes are made from the source by sync(), after every edit. Each remembers what it was made as, and from what
// (w: [p, s, d, v, source p, s, d]), so when one was edited directly, the edit goes back through the shape to the
// source, and on to every copy.
import { degree, mirror, stepInScale } from './music.js';
import { outline, pin, same, timeline, tones, under } from './harmony.js';
import { isBassLine, moved, movedBass } from './nextchord.js';
import { newId, noteId } from './ops.js';

// Notes are known by UUIDs; patterns, copies and the rest by random numbers (see lib/ops.js).
export { newId, noteId };
export let allNotes = song => song.tracks.flatMap(t => t.notes || []);
let patternOf = (song, g) => song.patterns.find(x => x.id === g);
export let shapeOf = (song, g, c) => patternOf(song, g)?.vars?.[c] || null;
let isVar = (song, m) => !!shapeOf(song, m.g, m.c);

// Where a variation starts and ends in the song.
let startOf = V => V.from + V.off, endOf = V => startOf(V) + (V.to - V.from) * (V.rate || 1);

export function copies(song, g) {
  let map = new Map();
  for (let t of song.tracks) {
    for (let n of t.notes || []) {
      for (let m of n.m) {
        if (g && m.g !== g) continue;
        let key = m.g + '/' + m.c;
        let x = map.get(key);
        if (!x) map.set(key, (x = { key, g: m.g, c: m.c, track: t.id, notes: [], s: Infinity, e: 0, shape: shapeOf(song, m.g, m.c) }));
        x.notes.push(n);
        x.s = Math.min(x.s, n.s);
        x.e = Math.max(x.e, n.s + n.d);
      }
    }
  }
  // A variation spans its whole part, even where the part has no notes.
  for (let P of song.patterns) {
    if (g && P.id !== g) continue;
    for (let [c, V] of Object.entries(P.vars || {})) {
      let key = P.id + '/' + c, x = map.get(key);
      if (!x) map.set(key, (x = { key, g: P.id, c: +c, track: V.track, notes: [], s: Infinity, e: 0, shape: V }));
      x.s = Math.min(x.s, Math.max(0, V.from + V.off));
      x.e = Math.max(x.e, endOf(V));
    }
  }
  for (let x of map.values()) {
    let src = x.shape && map.get(x.g + '/' + x.shape.src);
    if (src) x.cropped = x.shape.from > src.s || x.shape.to < src.e;
  }
  return [...map.values()].sort((a, b) => a.s - b.s);
}

// Notes by link. Variations are kept out unless asked for: sync() carries edits to and from them.
function linkIndex(song, withVars = false) {
  let idx = new Map(), skip = m => !withVars && isVar(song, m);
  for (let n of allNotes(song)) {
    for (let m of n.m) {
      if (skip(m)) continue;
      let k = m.g + ':' + m.k;
      idx.has(k) ? idx.get(k).push(n) : idx.set(k, [n]);
    }
  }
  idx.skip = skip;
  return idx;
}

function linkedTo(n, idx) {
  let seen = new Set([n]);
  for (let x of seen) for (let m of x.m) if (!idx.skip(m)) for (let y of idx.get(m.g + ':' + m.k) || []) seen.add(y);
  return seen;
}

// Every note that changes when the selected ones do, variations included.
export function linked(song, sel) {
  let idx = linkIndex(song, true), out = new Set();
  for (let n of allNotes(song)) if (sel.has(n.id) && !out.has(n)) for (let x of linkedTo(n, idx)) out.add(x);
  return out;
}

// One [note, its linked notes] per distinct linked set in the selection.
function sets(song, sel) {
  let idx = linkIndex(song), done = new Set(), out = [];
  for (let n of allNotes(song)) {
    if (!sel.has(n.id) || done.has(n)) continue;
    let set = linkedTo(n, idx);
    for (let x of set) done.add(x);
    out.push([n, set]);
  }
  return out;
}

let wholeCopies = (song, sel) => new Set(copies(song).filter(c => c.notes.length && c.notes.every(n => sel.has(n.id))).map(c => c.key));

// Splits selected notes shared between a whole selected copy and one that's only partly selected: a twin stays behind
// for the latter. Returns the notes to place freely and the ones whose links must follow.
function separate(song, sel) {
  let whole = wholeCopies(song, sel), free = [], follow = [];
  for (let t of song.tracks) {
    for (let n of [...(t.notes || [])]) {
      if (!sel.has(n.id)) continue;
      let mine = n.m.filter(m => whole.has(m.g + '/' + m.c));
      let rest = n.m.filter(m => !mine.includes(m));
      if (mine.length && rest.length) {
        t.notes.push({ ...n, id: noteId(), m: rest });
        n.m = mine;
      }
      mine.length || !rest.length ? free.push(n) : follow.push(n);
    }
  }
  let idx = linkIndex(song), all = new Set(free);
  for (let n of follow) for (let x of linkedTo(n, idx)) all.add(x);
  return all;
}

export function moveInTime(song, sel, du) {
  if (!du) return;
  let whole = wholeCopies(song, sel), set = separate(song, sel);
  du = Math.max(du, -Math.min(...[...set].map(n => n.s)));
  let moving = new Set([...whole].filter(key => isVar(song, { g: +key.split('/')[0], c: +key.split('/')[1] })));
  for (let n of set) {
    n.s += du;
    if (n.w && n.m.some(m => moving.has(m.g + '/' + m.c))) n.w[1] += du;
  }
  // A variation moved whole goes along as it is. A source moved whole takes its part along, and its variations stay.
  for (let key of whole) {
    let [g, c] = key.split('/').map(Number), P = patternOf(song, g);
    if (P.vars?.[c]) P.vars[c].off += du;
    for (let V of Object.values(P.vars || {})) {
      if (V.src !== c) continue;
      V.from += du;
      V.to += du;
      V.off -= du;
      shiftOwn(V, du);
    }
  }
}

// A variation's own timing is kept in its source's place, so it goes along when that moves.
function shiftOwn(V, du, dp = 0) {
  for (let t of Object.values(V.own?.t || {})) t[0] += du;
  for (let k in V.own?.p || {}) V.own.p[k] += dp;
  if (V.inv) V.axis += dp;
}

export function transpose(song, sel, fn) {
  let todo = sets(song, sel).map(([n, set]) => [set, fn(n.p) - n.p]);
  if (todo.some(([set, dp]) => [...set].some(n => n.p + dp < 12 || n.p + dp > 119))) return;
  for (let [set, dp] of todo) for (let n of set) n.p += dp;
}

export function reverse(song, sel) {
  let todo = sets(song, sel);
  if (!todo.length) return;
  let a = Math.min(...todo.map(([n]) => n.s)), b = Math.max(...todo.map(([n]) => n.s + n.d));
  let moves = todo.map(([n, set]) => [set, a + b - n.d - n.s - n.s]);
  for (let [set, du] of moves) for (let n of set) n.s = Math.max(0, n.s + du);
}

export function resize(song, sel, dd) {
  for (let [, set] of sets(song, sel)) for (let n of set) n.d = Math.max(1, n.d + dd);
}

// A voice note's words (ly, or undefined to take them off), on it and every note linked to it, variations included.
// Returns whether anything changed.
export function setLyric(song, id, ly) {
  let changed = false, want = JSON.stringify(ly ?? null);
  for (let n of linked(song, new Set([id]))) {
    if (JSON.stringify(n.ly ?? null) === want) continue;
    if (ly) n.ly = structuredClone(ly); else delete n.ly;
    changed = true;
  }
  return changed;
}

export function setVelocity(song, sel, v) {
  for (let [, set] of sets(song, sel)) for (let n of set) n.v = v;
}

export function remove(song, sel) {
  let whole = wholeCopies(song, sel);
  for (let key of whole) {
    let [g, c] = key.split('/').map(Number), P = patternOf(song, g);
    if (P.vars?.[c]) delete P.vars[c];
    else detach(song, g, c, whole);
  }
  let gone = separate(song, sel);
  for (let t of song.tracks) if (t.notes) t.notes = t.notes.filter(n => !gone.has(n));
  prune(song);
}

export function prune(song) {
  let used = new Set(allNotes(song).flatMap(n => n.m.map(m => m.g)));
  song.patterns = song.patterns.filter(g => used.has(g.id));
  for (let P of song.patterns) {
    for (let [c, V] of Object.entries(P.vars || {})) if (!song.tracks.some(t => t.id === V.track && t.notes)) delete P.vars[c];
    if (P.vars && !Object.keys(P.vars).length) delete P.vars;
  }
}

// Adds a note. Inside a focused copy, every other copy of the pattern gets it too.
export function add(song, track, note, focus) {
  let n = { v: 80, ...note, id: noteId(), m: [] };
  track.notes.push(n);
  if (!focus) return n;
  let V = shapeOf(song, focus.g, focus.c);
  if (V) {
    // In a variation, the note is added to the source, and comes back through the shape.
    if (track.id !== V.track || n.s < startOf(V) || n.s >= endOf(V)) return n;
    let src = copies(song, focus.g).find(c => c.c === V.src), back = unshape(song, V, n, hearGround(song));
    let made = add(song, song.tracks.find(t => t.id === src.track), { ...back, s: Math.max(0, back.s) }, { g: focus.g, c: V.src });
    let m = made.m.find(m => m.g === focus.g);
    if (!m) {
      song.tracks.forEach(t => t.notes && (t.notes = t.notes.filter(x => x !== made)));
      return n;
    }
    n.m.push({ g: focus.g, c: focus.c, k: m.k });
    V.made.push(m.k);
    return n;
  }
  let all = copies(song, focus.g).filter(c => !c.shape), here = all.find(c => c.c === focus.c);
  if (!here || here.track !== track.id || n.s < here.s || n.s >= here.e) return n;
  let k = newId(song), keyIn = (x, c) => x.m.find(m => m.g === focus.g && m.c === c)?.k;
  let ref = here.notes[0], refKey = keyIn(ref, here.c);
  n.m.push({ g: focus.g, c: here.c, k });
  for (let c of all) {
    let twin = c !== here && c.notes.find(x => keyIn(x, c.c) === refKey);
    if (!twin) continue;
    let t = song.tracks.find(t => t.id === c.track);
    t.notes.push({ ...n, id: noteId(), s: Math.max(0, n.s + twin.s - ref.s), p: n.p + twin.p - ref.p, m: [{ g: focus.g, c: c.c, k }] });
  }
  return n;
}

let COLORS = ['#f0523f', '#f5cf45', '#72bcd4', '#8fce6a', '#f29bc1', '#f59a3c', '#4fc7a6', '#b9a6f2'];

function addPattern(song, name) {
  let taken = song.patterns.map(g => g.color);
  let g = { id: newId(song), name, color: COLORS.find(c => !taken.includes(c)) || COLORS[song.patterns.length % COLORS.length], arp: newArp() };
  song.patterns.push(g);
  return g;
}

export let newArp = () => ({ on: false, mode: 'Up', rate: 4, oct: 1, gate: 0.8 });

export function uniqueName(song, base) {
  let names = song.patterns.map(g => g.name), i = 2;
  if (!names.includes(base)) return base;
  while (names.includes(`${base} ${i}`)) i++;
  return `${base} ${i}`;
}

export function pattern(song, sel) {
  let notes = allNotes(song).filter(n => sel.has(n.id));
  if (!notes.length) return null;
  let g = addPattern(song, uniqueName(song, 'Pattern')), c = newId(song);
  for (let n of notes) n.m.push({ g: g.id, c, k: newId(song) });
  return { g: g.id, c };
}

/* Variations */

let plain = o => !o || (o.from === undefined && o.to === undefined && !o.rev && !+o.semis && !+o.steps && !o.inv && !o.fit && !o.voice && !o.only && (o.rate || 1) === 1);

let RATES = [0.25, 0.5, 1, 2, 4];
// x times or over r. Whole ticks stay whole, rounding halves away from zero, and loosely played notes stay loose.
let scaled = (x, r) => (r === 1 ? x : Number.isInteger(x) ? Math.sign(x) * Math.round(Math.abs(x * r)) : x * r);

// What the shape does to a pitch, before any fitting to chords.
let bend = (song, V, p) => stepInScale(V.inv ? mirror(p, V.axis, song.key) : p, song.key, V.steps || 0) + (V.semis || 0);

// The variation's notes by key, from its source's: Map of { p, s, d, v, base: [p, s, d] }. Notes outside the part are left out.
function shape(song, V, src, ground) {
  let out = new Map(), r = V.rate || 1;
  for (let [k, n] of src) {
    if (n.s < V.from || n.s >= V.to) continue;
    let t = V.own?.t?.[k], [s, d, v] = t || [n.s, Math.min(n.d, V.to - n.s), n.v], p0 = V.own?.p?.[k] ?? n.p;
    let at = V.rev ? V.to - s - d : s - V.from;
    out.set(k, { p: bend(song, V, p0), s: Math.max(0, startOf(V) + scaled(at, r)), d: Math.max(r === 1 ? 0 : 1, scaled(d, r)), v, base: [p0, s, t ? d : n.d], was: n });
  }
  if (V.fit && ground) fitChords(song, out, ground, !!(V.inv || V.steps || (V.semis || 0) % 12));
  if (V.voice && ground) sing(song, out, ground, V.voice);
  for (let n of out.values()) n.p = Math.max(0, Math.min(127, n.p));
  return out;
}

// bent: the shape changed the pitches first. Then what was a chord note before still has to be one, even on the same chord.
function fitChords(song, out, ground, bent) {
  let rows = [...out].map(([k, n]) => ({ k, n, p: n.p, s: n.s, from: under(ground, n.was.s, n.was.d), to: under(ground, n.s, n.d) })), guess;
  for (let x of rows) x.from ||= guess === undefined ? (guess = outline(rows.map(y => ({ p: y.n.was.p, w: y.n.was.d })), song.key)) : guess;
  if (bent) for (let x of rows) if (x.from) x.tone = tones(x.from).includes(x.n.base[0] % 12);
  let goals = new Map(), move = isBassLine(rows.map(x => x.n.was)) ? movedBass : moved;
  for (let x of rows) if (x.from && x.to && (bent || !same(x.from, x.to))) { let id = x.to.root + x.to.kind; goals.has(id) ? goals.get(id).push(x) : goals.set(id, [x]); }
  for (let xs of goals.values()) for (let x of move(xs, y => y.from, xs[0].to, song.key)) out.get(x.k).p = x.p;
  let seen = new Set();
  for (let [k, n] of out) {
    let id = n.s + ':' + n.p;
    if (seen.has(id)) out.delete(k);
    seen.add(id);
  }
}

// Turns a line into a second voice for it: the same scale steps away all along, except that over a chord note it takes the
// nearest chord note, on the same side and never on the line itself.
function sing(song, out, ground, voice) {
  let up = Math.sign(voice), size = Math.round((Math.abs(voice) * 12) / 7), inReach = k => k >= Math.max(3, size - 4) && k <= size + 3;
  for (let n of out.values()) {
    let c = under(ground, n.s, n.d), all = c ? tones(c) : [], p = stepInScale(n.p, song.key, voice);
    if (all.includes(n.p % 12) && !all.includes(p % 12)) {
      let close = [-1, 1, -2, 2, -3, 3].map(k => p + k).find(q => all.includes(q % 12) && inReach((q - n.p) * up));
      p = close ?? p;
    }
    n.p = p;
  }
}

let follows = V => !!(V.fit || V.voice);

// The harmony for copies that follow it: what the other notes say, and the chords set by hand.
function hearGround(song) {
  let out = new Set(song.patterns.flatMap(P => Object.entries(P.vars || {}).filter(([, V]) => follows(V)).map(([c]) => P.id + '/' + c)));
  if (!out.size) return null;
  return timeline({ ...song, tracks: song.tracks.map(t => (t.notes ? { ...t, notes: t.notes.filter(n => !n.m.some(m => out.has(m.g + '/' + m.c))) } : t)) });
}

// The chords a copy that follows them is fitted to, in order. Empty when nothing says what the harmony is there.
export function chordsFor(song, focus) {
  let V = shapeOf(song, focus.g, focus.c);
  return V && follows(V) ? hearGround(song).filter(c => c.a < endOf(V) && c.b > startOf(V)) : [];
}

// Whether a stretch has copies that follow the chords.
export let followsIn = (song, a, b) => song.patterns.some(P => Object.values(P.vars || {}).some(V => follows(V) && startOf(V) < b && endOf(V) > a));

// The pitch near `guess` that the shape turns into `goal`, or the closest there is. Last, try(q) says what q becomes.
function solve(goal, guess, reach, turn) {
  let best = guess, least = Infinity;
  for (let i = 0; i <= reach * 2; i++) {
    let q = guess + (i % 2 ? 1 : -1) * Math.ceil(i / 2), miss = Math.abs((turn(q) ?? 999) - goal);
    if (miss < least) [best, least] = [q, miss];
    if (!miss) break;
  }
  return best;
}

// The reverse: the source note that would make this one.
function unshape(song, V, n, ground) {
  let r = V.rate || 1, d = Math.max(r === 1 ? 0 : 1, scaled(n.d, 1 / r)), at = scaled(n.s - startOf(V), 1 / r), s = V.rev ? V.to - d - at : V.from + at, p = stepInScale(n.p, song.key, -(V.voice || 0));
  s = Math.max(V.from, s < V.to ? s : V.to - 1);
  let from = V.fit && ground && under(ground, s, d), to = from && under(ground, n.s, n.d);
  if (to && !same(from, to)) p = (n.p < 52 ? movedBass : moved)([{ p, s: n.s }], () => to, from, song.key)[0].p;
  return { p: solve(p, unbend(song, V, p), 3, q => bend(song, V, q)), s, d, v: n.v };
}

function unbend(song, V, p) {
  p = stepInScale(p - (V.semis || 0), song.key, -(V.steps || 0));
  return V.inv ? mirror(p, V.axis, song.key) : p;
}

// Makes a copy a variation. opts: { from, to } in ticks from the source's start, plus rev, semis, steps; any left out
// stay as they were. A copy that isn't a variation yet becomes one of another copy, so it needs one that isn't.
// Returns an error message, or nothing.
export function reshape(song, focus, opts) {
  let P = patternOf(song, focus.g), all = copies(song, focus.g), here = all.find(c => c.c === focus.c);
  if (!here) return 'No such copy';
  let V = P.vars?.[focus.c];
  if (!V) {
    let src = all.find(c => !c.shape && c.c !== focus.c && c.notes.length);
    if (!src) return 'This is the only copy that isn\'t a variation, so the others come from it. Place another copy to vary.';
    let keyIn = (x, c) => x.m.find(m => m.g === focus.g && m.c === c)?.k;
    let mine = here.notes[0], twin = src.notes.find(x => keyIn(x, src.c) === keyIn(mine, here.c));
    if (!twin) return 'This copy has no notes in common with the others';
    detach(song, focus.g, focus.c, new Set([here.key]));
    V = { src: src.c, track: here.track, off: mine.s - twin.s, from: src.s, to: src.e, rev: false, semis: mine.p - twin.p, steps: 0, made: [] };
    for (let n of here.notes) {
      n.w = [n.p, n.s, n.d, n.v];
      V.made.push(keyIn(n, here.c));
    }
    (P.vars ||= {})[focus.c] = V;
  }
  let base = Math.min(...allNotes(song).filter(n => n.m.some(m => m.g === focus.g && m.c === V.src)).map(n => n.s));
  if (opts.rev !== undefined) V.rev = !!opts.rev;
  if (opts.semis !== undefined) V.semis = Math.round(+opts.semis) || 0;
  if (opts.steps !== undefined) V.steps = Math.round(+opts.steps) || 0;
  if (opts.rate !== undefined) {
    if (!RATES.includes(+opts.rate)) return 'It can play 4 or 2 times as fast, or 2 or 4 times as slow';
    V.rate = +opts.rate;
  }
  if (opts.only !== undefined && (opts.only || '') !== (V.only || '')) {
    if (opts.only) [V.only, V.own] = [opts.only, {}];
    else { delete V.only; delete V.own; }
  }
  if (opts.inv !== undefined && !!opts.inv !== !!V.inv) {
    if (opts.inv) {
      // It starts on the same note, and goes the other way from there.
      let part = allNotes(song).filter(n => n.m.some(m => m.g === focus.g && m.c === V.src)), used = part.filter(n => n.s >= V.from && n.s < V.to);
      V.axis = (used.length ? used : part).reduce((a, b) => (b.s < a.s || (b.s === a.s && b.p < a.p) ? b : a)).p;
      V.inv = true;
    } else { delete V.inv; delete V.axis; }
  }
  if (opts.voice !== undefined) {
    if (+opts.voice) V.voice = Math.round(+opts.voice);
    else delete V.voice;
  }
  if (opts.fit !== undefined && !!opts.fit !== !!V.fit) {
    if (opts.fit) {
      if (song.tracks.find(t => t.id === V.track)?.type !== 'synth') return 'Only instrument tracks can follow the chords';
      V.fit = true;
      // The chords say how far it moves now. Whole octaves stay.
      if (opts.semis === undefined) V.semis = Math.round((V.semis || 0) / 12) * 12;
      if (opts.steps === undefined) V.steps = 0;
    } else delete V.fit;
  }
  let from = opts.from === undefined ? V.from : base + +opts.from, to = opts.to === undefined ? V.to : base + +opts.to;
  if (!(to > from)) return 'The part has to end after it starts';
  // The variation stays where it is: cropping leaves a gap rather than pulling the rest along. Backwards, the notes
  // hang from the part's end.
  let r = V.rate || 1;
  if (V.rev && opts.rev === undefined) V.off -= from - V.from + (to - V.to) * r;
  else if (!V.rev) V.off += (from - V.from) * (r - 1);
  [V.from, V.to] = [from, to];
  sync(song);
}

// Places a copy at `at`. With a shape, it's a variation of the focused copy (or of its source, if that's a variation).
export function placeCopy(song, focus, track, at, opts) {
  let from = copies(song, focus.g).find(c => c.c === focus.c), c = newId(song), P = patternOf(song, focus.g);
  if (from.shape || !plain(opts)) {
    let V0 = from.shape, V = V0 ? { ...structuredClone(V0), made: [] } : { src: focus.c, from: from.s, to: from.e, rev: false, semis: 0, steps: 0, made: [] };
    V.track = track.id;
    V.off = at - V.from;
    (P.vars ||= {})[c] = V;
    let err = opts && reshape(song, { g: focus.g, c }, opts);
    if (err) {
      delete P.vars[c];
      throw new Error(err);
    }
    V.off = at - V.from;
    sync(song);
    return { g: focus.g, c };
  }
  for (let n of from.notes) {
    let k = n.m.find(m => m.g === focus.g && m.c === focus.c).k;
    track.notes.push({ ...n, id: noteId(), s: n.s - from.s + at, m: [{ g: focus.g, c, k }] });
  }
  return { g: focus.g, c };
}

// Adds a voice to a copy: some scale steps away, at the same time, and following the chords as they go by.
export function harmonize(song, focus, steps) {
  let c = copies(song, focus.g).find(c => c.c === focus.c);
  return placeCopy(song, focus, song.tracks.find(t => t.id === c.track), c.s, { voice: (c.shape?.voice || 0) + steps || steps });
}

// Copies everything that starts from a to b, on every track, to `at`. Pattern copies stay linked, and loose notes become a
// pattern first, so they're linked too. Of copies that cross the edges, only the notes inside come along, unlinked.
// Patterns that follow the chords somewhere do so throughout the new stretch: changing its chords changes all of it.
export function copyStretch(song, a, b, at, name) {
  let du = at - a, inside = x => x.s >= a && x.s < b;
  for (let t of song.tracks) {
    let loose = (t.notes || []).filter(n => inside(n) && !n.m.length);
    if (loose.length) patternOf(song, pattern(song, new Set(loose.map(n => n.id))).g).name = uniqueName(song, `${name} ${t.name}`);
  }
  let whole = new Map(copies(song).filter(c => c.notes.length && inside(c) && c.notes.every(inside)).map(c => [c.key, { c, id: newId(song) }]));
  let was = timeline(song).filter(c => c.a < b && c.b > a), fits = new Set(song.patterns.filter(P => Object.values(P.vars || {}).some(V => V.fit)).map(P => P.id));
  let single = c => c.notes.every(n => n.m.length === 1), synth = c => song.tracks.find(t => t.id === c.track).type === 'synth';
  for (let t of song.tracks) {
    if (t.clips) t.clips.push(...t.clips.filter(inside).map(c => ({ ...c, id: newId(song), s: c.s + du })));
    if (!t.notes) continue;
    let made = t.notes.filter(inside).map(n => {
      let m = n.m.filter(m => whole.has(m.g + '/' + m.c)), x = { ...n, id: noteId(), s: n.s + du, m: m.map(m => ({ ...m, c: whole.get(m.g + '/' + m.c).id })) };
      if (n.w && m.some(m => isVar(song, m))) x.w = [n.w[0], n.w[1] + du, ...n.w.slice(2)];
      else delete x.w;
      return x;
    });
    t.notes.push(...made);
  }
  for (let { c, id } of whole.values()) {
    let P = patternOf(song, c.g);
    if (c.shape) P.vars[id] = { ...structuredClone(c.shape), off: c.shape.off + du };
    else if (fits.has(c.g) && single(c) && synth(c)) P.vars[id] = { src: c.c, track: c.track, off: du, from: c.s, to: c.e, rev: false, semis: 0, steps: 0, fit: true, made: c.notes.map(n => n.m[0].k) };
  }
  // The chords: the ones set by hand, then any that can't be heard there any more.
  song.chords = [...(song.chords || []), ...(song.chords || []).filter(c => c.a < b && c.b > a).map(c => ({ ...c, a: Math.max(a, c.a) + du, b: Math.min(b, c.b) + du }))].sort((x, y) => x.a - y.a);
  let ground = hearGround(song);
  for (let c of ground ? was : []) {
    let [x, y] = [Math.max(a, c.a) + du, Math.min(b, c.b) + du], there = ground.filter(g => g.a < y && g.b > x);
    if (there.length !== 1 || !same(there[0], c) || there[0].a > x || there[0].b < y) pin(song, x, y, c);
  }
  sync(song);
  // The rest of those patterns' copies follow too, where that changes nothing yet.
  let sound = id => JSON.stringify(allNotes(song).filter(n => n.m.some(m => m.c === id)).map(n => [n.p, n.s, n.d]).sort());
  for (let { c, id } of whole.values()) {
    let V = patternOf(song, c.g).vars?.[id];
    if (!V || V.fit || !fits.has(c.g) || !synth(c)) continue;
    let old = sound(id);
    V.fit = true;
    sync(song);
    if (sound(id) === old) continue;
    delete V.fit;
    sync(song);
  }
}

// Makes a copy play these notes, { p, s, d }, and its linked copies along with it. Notes that start at the same time
// stay the same notes, with their velocity and whatever else belongs to them.
export function rewrite(song, focus, notes) {
  let find = () => copies(song, focus.g).find(c => c.c === focus.c), { notes: old, track } = find(), same = (a, b) => Math.abs(a - b) < 0.01, changed = 0;
  let v = Math.round(old.reduce((t, n) => t + n.v, 0) / old.length), gone = new Set(old.filter(n => !notes.some(x => same(x.s, n.s))).map(n => n.id));
  for (let x of notes) {
    let n = old.find(n => same(n.s, x.s));
    if (!n) { add(song, song.tracks.find(t => t.id === track), { p: x.p, s: x.s, d: x.d, v }, focus); changed++; continue; }
    if (n.p !== x.p || !same(n.d, x.d)) changed++;
    if (n.p !== x.p) transpose(song, new Set([n.id]), () => x.p);
    if (!same(n.d, x.d)) resize(song, new Set([n.id]), x.d - n.d);
  }
  if (gone.size) remove(song, gone);
  return changed + gone.size;
}

// Forks a copy without doubling the notes it shares with another pattern: those stay with the other one.
function split(song, focus) {
  let before = new Set(allNotes(song).map(n => n.id)), { g } = fork(song, focus);
  for (let t of song.tracks) {
    for (let twin of (t.notes || []).filter(n => !before.has(n.id))) t.notes = t.notes.filter(n => n === twin || !(n.p === twin.p && n.s === twin.s && n.d === twin.d && n.m.length && n.m.every(m => m.g === g)));
  }
  prune(song);
}

// Takes out everything that starts from a to b, on every track, and leaves the rest of the song as it was: edits here
// don't reach the other copies of a pattern. One that's only partly in there becomes a pattern of its own first.
export function removeStretch(song, a, b) {
  let inside = x => x.s >= a && x.s < b, was = hearGround(song), partly;
  while ((partly = copies(song).find(c => c.notes.some(inside) && !c.notes.every(inside) && copies(song, c.g).length > 1))) split(song, partly);
  let whole = new Set(copies(song).filter(c => (c.notes.length ? c.notes.every(inside) : inside(c) && c.e <= b)).map(c => c.key));
  for (let key of whole) {
    let [g, c] = key.split('/').map(Number), P = patternOf(song, g);
    if (P.vars?.[c]) delete P.vars[c];
    else detach(song, g, c, whole);
  }
  for (let t of song.tracks) {
    if (t.notes) t.notes = t.notes.filter(n => !inside(n));
    if (t.clips) t.clips = t.clips.filter(c => !inside(c));
  }
  pin(song, a, b);
  prune(song);
  // Parts that follow the chords keep the ones they had, even where those were only heard because of what's gone.
  let ground = was && hearGround(song);
  for (let c of ground ? was : []) {
    for (let [x, y] of [[c.a, Math.min(c.b, a)], [Math.max(c.a, b), c.b]]) {
      let there = ground.filter(g => g.a < y && g.b > x);
      if (y > x && (there.length !== 1 || !same(there[0], c) || there[0].a > x || there[0].b < y)) pin(song, x, y, c);
    }
  }
  // A variation that would come out different now is kept as it sounds, as a pattern of its own.
  let sound = x => new Map(copies(x).filter(c => c.shape).map(c => [c.key, JSON.stringify(c.notes.map(n => [n.p, n.s, n.d, n.v]).sort((p, q) => p[1] - q[1] || p[0] - q[0]))]));
  for (;;) {
    let trial = structuredClone(song);
    sync(trial);
    let after = sound(trial), changed = [...sound(song)].find(([key, x]) => after.get(key) !== x);
    if (!changed) break;
    let [g, c] = changed[0].split('/').map(Number);
    if (copies(song, g).some(x => x.c === c && x.notes.length)) split(song, { g, c });
    else delete patternOf(song, g).vars[c];
  }
  sync(song);
}

// Before copy c stops being a source (deleted, unlinked or forked), its variations move to another copy that isn't
// one. With none left, they become patterns of their own, as they sound now. `leaving`: copy keys going too.
function detach(song, g, c, leaving = new Set()) {
  let P = patternOf(song, g), mine = Object.entries(P.vars || {}).filter(([, V]) => V.src === c);
  if (!mine.length) return;
  let all = copies(song, g), from = all.find(x => x.c === c), keyIn = (x, cc) => x.m.find(m => m.g === g && m.c === cc)?.k;
  let to = all.find(x => !x.shape && x.c !== c && !leaving.has(x.key) && x.notes.length);
  for (let [vc, V] of mine) {
    if (leaving.has(g + '/' + vc)) continue;
    let a = from?.notes[0], b = to && a && to.notes.find(x => keyIn(x, to.c) === keyIn(a, c));
    if (b) {
      let du = b.s - a.s;
      Object.assign(V, { src: to.c, from: V.from + du, to: V.to + du, off: V.off - du, semis: (V.semis || 0) - (b.p - a.p) });
      shiftOwn(V, du, b.p - a.p);
      continue;
    }
    let own = addPattern(song, uniqueName(song, P.name));
    own.arp = { ...P.arp };
    for (let n of allNotes(song)) {
      for (let m of n.m) if (m.g === g && m.c === +vc) m.g = own.id;
      delete n.w;
    }
    delete P.vars[vc];
  }
}

// What a variation doesn't follow: filled in from the source for notes that are new to it.
function keepOwn(V, src) {
  let old = V.own || {};
  V.own = V.only === 'rhythm' ? { p: {} } : { t: {} };
  for (let [k, n] of src) {
    if (V.own.p) V.own.p[k] = old.p?.[k] ?? n.p;
    else V.own.t[k] = old.t?.[k] ?? [n.s, n.d, n.v];
  }
}

// The source pitches that edited notes of a variation ask for, by key.
function intended(song, V, src, mine, ground) {
  let out = new Map(), edited = [...mine].filter(([k, n]) => n.w && src.has(k) && n.p !== n.w[0]);
  if (!edited.length) return out;
  let { key } = song, steps = n => degree(n.p, key).step - degree(n.w[0], key).step, was = (k, n) => n.w[4] ?? src.get(k).p;
  let semis = new Set(edited.map(([, n]) => n.p - n.w[0])), degrees = new Set(edited.map(([, n]) => steps(n)));
  // An upside-down copy moved up or down whole takes its source the same way, not the opposite one.
  if (V.inv && mine.size > 1 && edited.length === mine.size && (semis.size === 1 || degrees.size === 1)) {
    let move = p => (semis.size === 1 ? p + [...semis][0] : stepInScale(p, key, [...degrees][0]));
    for (let [k, n] of edited) out.set(k, move(was(k, n)));
    V.axis = move(V.axis);
    return out;
  }
  for (let [k, n] of edited) {
    let p0 = was(k, n);
    if (!follows(V)) { out.set(k, solve(n.p, unbend(song, V, n.p), 3, q => bend(song, V, q))); continue; }
    let guess = stepInScale(p0, key, steps(n) * (V.inv ? -1 : 1));
    if (guess === p0) guess += (n.p - n.w[0]) * (V.inv ? -1 : 1);
    // Fitting looks at all the notes together, so a few are tried out in place; many at once just move as far.
    out.set(k, edited.length > 4 ? guess : solve(n.p, guess, 9, q => {
      let own = V.own?.p, W = own ? { ...V, own: { p: { ...own, [k]: q } } } : V;
      return shape(song, W, own ? src : new Map([...src].map(([j, x]) => [j, j === k ? { ...x, p: q } : x])), ground()).get(k)?.p;
    }));
  }
  return out;
}

// Brings every variation up to date: edits made to one go back to its source first, then each is made again from it.
export function sync(song) {
  let any = song.patterns.some(P => P.vars && Object.keys(P.vars).length);
  if (!any) return;
  let notesOf = (g, c) => {
    let map = new Map();
    for (let n of allNotes(song)) for (let m of n.m) if (m.g === g && m.c === c) map.set(m.k, n);
    return map;
  };
  // Edits made in variations, carried back.
  let idx = linkIndex(song), doomed = new Set(), ground = null;
  for (let P of song.patterns) {
    for (let [c, V] of Object.entries(P.vars || {})) {
      let src = notesOf(P.id, V.src), mine = notesOf(P.id, +c);
      if (!src.size) continue;
      let goals = intended(song, V, src, mine, () => (ground ||= hearGround(song)));
      for (let [k, n] of mine) {
        let s0 = src.get(k), w = n.w;
        if (!s0 || !w || (n.p === w[0] && n.s === w[1] && n.d === w[2] && n.v === w[3])) continue;
        let s0was = { s: s0.s, d: s0.d };
        let r = V.rate || 1, dd = scaled(n.d - w[2], 1 / r), ds = scaled(n.s - w[1], 1 / r), [p0, b0, d0] = w.length > 4 ? w.slice(4) : [s0.p, s0.s, s0.d];
        if (V.rev) ds = -ds - dd;
        // What the source has to become. It may have been edited along with this note, so only the difference is made up.
        let p = n.p === w[0] ? p0 : goals.get(k), moves = ds || dd, t = V.own?.t?.[k];
        if (V.own?.p && p !== p0) V.own.p[k] = p;
        if (t) V.own.t[k] = [t[0] + ds, Math.max(1, t[1] + dd), n.v];
        let dp = V.own?.p || p === p0 ? 0 : p - s0.p;
        for (let x of linkedTo(s0, idx)) {
          x.p = Math.max(12, Math.min(119, x.p + dp));
          if (t) continue;
          if (ds) x.s = Math.max(0, x.s + b0 + ds - s0was.s);
          if (dd) x.d = Math.max(1, x.d + d0 + dd - s0was.d);
          if (n.v !== w[3]) x.v = n.v;
        }
      }
      for (let k of V.made || []) if (!mine.has(k) && src.has(k)) for (let x of linkedTo(src.get(k), idx)) doomed.add(x);
    }
  }
  if (doomed.size) for (let t of song.tracks) if (t.notes) t.notes = t.notes.filter(n => !doomed.has(n));
  // Every variation, made again from its source. The ones that follow the chords come last, once the rest can be heard.
  for (let fits of [false, true]) {
    ground = fits ? hearGround(song) : null;
    if (fits && !ground) break;
    for (let P of song.patterns) for (let [c, V] of Object.entries(P.vars || {})) {
      if (follows(V) !== fits) continue;
      c = +c;
      let src = notesOf(P.id, V.src), mine = notesOf(P.id, c), track = song.tracks.find(t => t.id === V.track);
      if (!src.size || !track?.notes) continue;
      V.made = [];
      if (V.only) keepOwn(V, src);
      let wants = shape(song, V, src, ground);
      for (let k of src.keys()) {
        let { base, was, ...want } = wants.get(k) || {}, n = mine.get(k);
        mine.delete(k);
        if (!base) {
          if (n) for (let t of song.tracks) if (t.notes) t.notes = t.notes.filter(x => x !== n);
          continue;
        }
        if (!n) track.notes.push((n = { id: noteId(), m: [{ g: P.id, c, k }] }));
        Object.assign(n, want, { w: [want.p, want.s, want.d, want.v, ...base] });
        if (was.ly) n.ly = structuredClone(was.ly); else delete n.ly; // (a voice note's words go with it)
        V.made.push(k);
      }
      for (let n of mine.values()) for (let t of song.tracks) if (t.notes) t.notes = t.notes.filter(x => x !== n);
    }
  }
}

// "Create new pattern from this": the same notes as a pattern of their own, with no path back to the old one.
export function fork(song, focus) {
  let old = patternOf(song, focus.g);
  let from = copies(song, focus.g).find(c => c.c === focus.c);
  if (old.vars?.[focus.c]) delete old.vars[focus.c];
  else detach(song, focus.g, focus.c, new Set([from.key]));
  let g = addPattern(song, uniqueName(song, old.name.replace(/ \d+$/, '')));
  g.arp = { ...old.arp };
  for (let n of from.notes) {
    n.m.find(m => m.g === focus.g && m.c === focus.c).g = g.id;
    delete n.w;
  }
  // Notes still tied to the old pattern through an overlapping one get a twin that keeps the overlap.
  let track = song.tracks.find(t => t.id === from.track), idx = linkIndex(song);
  let tied = from.notes.filter(n => [...linkedTo(n, idx)].some(x => x.m.some(m => m.g === focus.g)));
  for (let n of tied) {
    track.notes.push({ ...n, id: noteId(), m: n.m.filter(m => m.g !== g.id) });
    n.m = n.m.filter(m => m.g === g.id);
  }
  prune(song);
  return { g: g.id, c: focus.c };
}

export function unlink(song, focus) {
  let P = patternOf(song, focus.g), key = focus.g + '/' + focus.c;
  if (P.vars?.[focus.c]) delete P.vars[focus.c];
  else detach(song, focus.g, focus.c, new Set([key]));
  for (let n of allNotes(song)) {
    if (n.m.some(m => m.g === focus.g && m.c === focus.c)) delete n.w;
    n.m = n.m.filter(m => m.g !== focus.g || m.c !== focus.c);
  }
  prune(song);
}

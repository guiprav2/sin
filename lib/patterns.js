// Linked note patterns.
//
// A note is { id, p, s, d, v, m }: pitch, start, duration, velocity and memberships. A membership { g, c, k } says
// "I'm note k of copy c of pattern g". Notes with the same g and k in different copies are linked: an edit to one is
// made to all. A note can belong to several patterns, so links are followed through every membership.
//
// Placing is different from editing: moving in time or deleting a *whole* copy only affects that copy.
//
// A copy can also be a variation: a cropped, reversed or transposed take on another copy of the pattern, its source.
// Its shape lives in the pattern, as vars[c] = { src, track, off, from, to, rev, semis, steps, made }:
//   - from and to: the part of the source that's used, in song ticks (the source's notes that start in it)
//   - rev: played backwards within that part
//   - semis and steps: transposed by semitones, and by scale degrees in the song's key
//   - off: how far the variation sits from the source, in ticks, so the part's start lands at from + off
//   - made: the note keys it showed last time, to tell notes deleted from it from notes it never had
// Its notes are made from the source by sync(), after every edit. Each remembers what it was made as (w: [p, s, d, v]),
// so when one was edited directly, the edit goes back through the shape to the source, and on to every copy.
import { stepInScale } from './music.js';

export let newId = song => song.next++;
export let allNotes = song => song.tracks.flatMap(t => t.notes || []);
let patternOf = (song, g) => song.patterns.find(x => x.id === g);
export let shapeOf = (song, g, c) => patternOf(song, g)?.vars?.[c] || null;
let isVar = (song, m) => !!shapeOf(song, m.g, m.c);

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
      x.e = Math.max(x.e, V.to + V.off);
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
        t.notes.push({ ...n, id: newId(song), m: rest });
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
    }
  }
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
  let n = { v: 80, ...note, id: newId(song), m: [] };
  track.notes.push(n);
  if (!focus) return n;
  let V = shapeOf(song, focus.g, focus.c);
  if (V) {
    // In a variation, the note is added to the source, and comes back through the shape.
    if (track.id !== V.track || n.s < V.from + V.off || n.s >= V.to + V.off) return n;
    let src = copies(song, focus.g).find(c => c.c === V.src), back = unshape(song, V, n);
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
    t.notes.push({ ...n, id: newId(song), s: Math.max(0, n.s + twin.s - ref.s), p: n.p + twin.p - ref.p, m: [{ g: focus.g, c: c.c, k }] });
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

let plain = o => !o || (o.from === undefined && o.to === undefined && !o.rev && !+o.semis && !+o.steps);

// The note a source note becomes in a variation, or null if it's outside the part.
function shape(song, V, n) {
  if (n.s < V.from || n.s >= V.to) return null;
  let d = Math.min(n.d, V.to - n.s), s = (V.rev ? V.from + V.to - n.s - d : n.s) + V.off;
  let p = stepInScale(n.p, song.key, V.steps || 0) + (V.semis || 0);
  return { p: Math.max(0, Math.min(127, p)), s: Math.max(0, s), d, v: n.v };
}

// The reverse: the source note that would make this one.
function unshape(song, V, n) {
  let s = n.s - V.off;
  if (V.rev) s = V.from + V.to - s - n.d;
  return { p: stepInScale(n.p - (V.semis || 0), song.key, -(V.steps || 0)), s, d: n.d, v: n.v };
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
  let from = opts.from === undefined ? V.from : base + +opts.from, to = opts.to === undefined ? V.to : base + +opts.to;
  if (!(to > from)) return 'The part has to end after it starts';
  // The variation stays where it is: cropping leaves a gap rather than pulling the rest along. Backwards, the notes
  // hang from the part's end.
  if (V.rev && opts.rev === undefined) V.off -= from - V.from + (to - V.to);
  [V.from, V.to] = [from, to];
  sync(song);
}

// Places a copy at `at`. With a shape, it's a variation of the focused copy (or of its source, if that's a variation).
export function placeCopy(song, focus, track, at, opts) {
  let from = copies(song, focus.g).find(c => c.c === focus.c), c = newId(song), P = patternOf(song, focus.g);
  if (from.shape || !plain(opts)) {
    let V0 = from.shape, V = V0 ? { ...V0, made: [] } : { src: focus.c, from: from.s, to: from.e, rev: false, semis: 0, steps: 0, made: [] };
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
    track.notes.push({ ...n, id: newId(song), s: n.s - from.s + at, m: [{ g: focus.g, c, k }] });
  }
  return { g: focus.g, c };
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
  let idx = linkIndex(song), doomed = new Set();
  for (let P of song.patterns) {
    for (let [c, V] of Object.entries(P.vars || {})) {
      let src = notesOf(P.id, V.src), mine = notesOf(P.id, +c);
      if (!src.size) continue;
      for (let [k, n] of mine) {
        let s0 = src.get(k), w = n.w;
        if (!s0 || !w || (n.p === w[0] && n.s === w[1] && n.d === w[2] && n.v === w[3])) continue;
        let ds = n.s - w[1], dd = n.d - w[2];
        if (V.rev) ds = -ds - dd;
        let dp = n.p === w[0] ? 0 : unshape(song, V, n).p - s0.p;
        for (let x of linkedTo(s0, idx)) {
          x.p = Math.max(12, Math.min(119, x.p + dp));
          x.s = Math.max(0, x.s + ds);
          x.d = Math.max(1, x.d + dd);
          if (n.v !== w[3]) x.v = n.v;
        }
      }
      for (let k of V.made || []) if (!mine.has(k) && src.has(k)) for (let x of linkedTo(src.get(k), idx)) doomed.add(x);
    }
  }
  if (doomed.size) for (let t of song.tracks) if (t.notes) t.notes = t.notes.filter(n => !doomed.has(n));
  // Every variation, made again from its source.
  for (let P of song.patterns) {
    for (let [c, V] of Object.entries(P.vars || {})) {
      c = +c;
      let src = notesOf(P.id, V.src), mine = notesOf(P.id, c), track = song.tracks.find(t => t.id === V.track);
      if (!src.size || !track?.notes) continue;
      V.made = [];
      for (let [k, s0] of src) {
        let want = shape(song, V, s0), n = mine.get(k);
        mine.delete(k);
        if (!want) {
          if (n) for (let t of song.tracks) if (t.notes) t.notes = t.notes.filter(x => x !== n);
          continue;
        }
        if (!n) track.notes.push((n = { id: newId(song), m: [{ g: P.id, c, k }] }));
        Object.assign(n, want, { w: [want.p, want.s, want.d, want.v] });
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
    track.notes.push({ ...n, id: newId(song), m: n.m.filter(m => m.g !== g.id) });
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

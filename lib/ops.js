// Changes to a song as operations, for undo and redo, and for sessions where several people edit one song.
//
// diff(a, b) says how song a became song b, as a list of operations. Undo and redo don't go back to a saved copy of
// the song: undo() and redo() turn those operations into new ones that take the change back or make it again, against
// the song as it is now, which may have been changed since by someone else. So:
//   - Moving notes is a relative move: so many ticks later, so many semitones or scale steps up. Two people moving the
//     same note both get their way, and undoing one move takes back only that one.
//   - Things are found by id wherever they are now. Undoing an added note deletes it wherever it has been moved since,
//     and redo puts it back where it was last.
//   - A value set by hand (a name, a knob) is only set back by undo if nobody has changed it since.
//
// Operations, with paths of keys and { id } steps into arrays of things with ids (tracks, notes, patterns, ...):
//   { t: 'add', p: path of the array, item, after: id of the item it goes after, or null for the start }
//   { t: 'del', p: path of the item, item: as it was, after }       item and after are only for undo
//   { t: 'mv', p: path of a note or clip, d: { s, d, v, p }, steps } numbers to add; steps: scale degrees up
//   { t: 'set', p, v | none: 1, was | wasNone: 1, c }               c: only if the value is now { v } or { none: 1 }
//   { t: 'ord', p: path of the array, ids, was }                   the order of the items
import { degree, inScale, stepInScale } from './music.js';

// What can be moved by adding to it, by the name of the array the thing is in.
let MOVES = { notes: ['s', 'd', 'v', 'p'], clips: ['s'] };
// Things that can be found in any track when they're not where they were.
let LOOSE = new Set(['notes', 'clips']);

let isObj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
let isId = seg => isObj(seg);
// Keys no path may go through: they lead from the song to what every object in the page is made from.
let BAD = new Set(['__proto__', 'constructor', 'prototype']);
let bad = path => !Array.isArray(path) || path.some(seg => (isId(seg) ? false : typeof seg !== 'string' && typeof seg !== 'number') || BAD.has(seg));
let hasId = x => isObj(x) && (typeof x.id === 'string' || typeof x.id === 'number');
let idArray = a => Array.isArray(a) && a.every(hasId) && new Set(a.map(x => x.id)).size === a.length;
let clone = x => (x === undefined ? undefined : structuredClone(x));
let same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

// pitch: 'semis' says pitches moved by semitones. Otherwise a note that moved from one pitch in the key to another
// moves by scale steps, so it stays in the key wherever it is.
export function diff(a, b, { pitch } = {}) {
  let ops = [], key = same(a.key, b.key) && b.key;
  let delta = (x, y, kind, path) => {
    let d = {}, op = { t: 'mv', p: path, d }, any = false;
    for (let k of MOVES[kind]) {
      let u = x[k], v = y[k];
      if (typeof u !== 'number' || typeof v !== 'number' || u === v) continue;
      any = true;
      if (k === 'p' && pitch !== 'semis' && key && inScale(u, key) && inScale(v, key)) op.steps = degree(v, key).step - degree(u, key).step;
      else d[k] = v - u;
    }
    if (any) ops.push(op);
  };
  let walk = (x, y, path, kind) => {
    if (kind) delta(x, y, kind, path);
    for (let k of new Set([...Object.keys(x), ...Object.keys(y)])) {
      let u = x[k], v = y[k], p = [...path, k];
      if (u === v) continue;
      if (kind && MOVES[kind].includes(k) && typeof u === 'number' && typeof v === 'number') continue;
      if (v === undefined) ops.push({ t: 'set', p, none: 1, was: clone(u) });
      else if (u === undefined) ops.push({ t: 'set', p, v: clone(v), wasNone: 1 });
      else if (isObj(u) && isObj(v)) walk(u, v, p, null);
      else if (Array.isArray(u) && Array.isArray(v) && idArray(u) && idArray(v) && (u.length || v.length)) list(u, v, p, MOVES[k] ? k : null);
      else if (!same(u, v)) ops.push({ t: 'set', p, v: clone(v), was: clone(u) });
    }
  };
  // Deleted last to first, added first to last, so each finds the one it goes after.
  let list = (u, v, path, kind) => {
    let inU = new Map(u.map(x => [x.id, x])), inV = new Map(v.map(x => [x.id, x]));
    for (let i = u.length - 1; i >= 0; i--) if (!inV.has(u[i].id)) ops.push({ t: 'del', p: [...path, { id: u[i].id }], item: clone(u[i]), after: i ? u[i - 1].id : null });
    for (let x of u) if (inV.has(x.id)) walk(x, inV.get(x.id), [...path, { id: x.id }], kind);
    v.forEach((x, i) => { if (!inU.has(x.id)) ops.push({ t: 'add', p: path, item: clone(x), after: i ? v[i - 1].id : null }); });
    let was = u.map(x => x.id).filter(id => inV.has(id)), now = v.map(x => x.id).filter(id => inU.has(id));
    if (!same(was, now)) ops.push({ t: 'ord', p: path, ids: v.map(x => x.id), was: u.map(x => x.id) });
  };
  walk(a, b, [], null);
  return ops;
}

let step = (x, seg) => (isId(seg) ? (Array.isArray(x) ? x.find(y => y?.id === seg.id) : undefined) : BAD.has(seg) || !Object.hasOwn(Object(x ?? {}), seg) ? undefined : x[seg]);

// Where a path leads now: { at: the array or object holding it, key: its key or index, value }. A note or clip that's
// no longer where the path says is looked for on every track.
function find(song, path) {
  if (bad(path)) return null;
  let jump = -1;
  for (let i = path.length - 1; i > 0; i--) if (isId(path[i]) && LOOSE.has(path[i - 1])) { jump = i; break; }
  let from = (x, i) => {
    let at = null, key = null;
    for (; i < path.length; i++) {
      if (x === undefined || x === null) return null;
      at = x;
      key = isId(path[i]) ? (Array.isArray(x) ? x.findIndex(y => y?.id === path[i].id) : -1) : path[i];
      if (key === -1) return null;
      x = Object.hasOwn(at, key) ? at[key] : undefined;
    }
    return x === undefined ? { at, key, value: undefined } : { at, key, value: x };
  };
  let found = from(song, 0);
  if (found && found.value !== undefined) return found;
  if (jump < 0) return found;
  let K = path[jump - 1], id = path[jump].id, t = song.tracks?.find(t => Array.isArray(t[K]) && t[K].some(x => x?.id === id));
  return t ? from(t[K], jump) : found;
}

export let get = (song, path) => find(song, path)?.value;

let fits = (value, c) => (c.none ? value === undefined : same(value, c.v));

// Applies operations to the song, in place. What they no longer find is left alone.
export function run(song, ops) {
  for (let op of Array.isArray(ops) ? ops : []) {
    if (!isObj(op) || bad(op.p)) continue;
    if (op.t === 'set') {
      let f = find(song, op.p);
      if (!f || (op.c && !fits(f.value, op.c))) continue;
      if (op.none) { if (Array.isArray(f.at)) continue; delete f.at[f.key]; }
      else f.at[f.key] = clone(op.v);
    } else if (op.t === 'mv') {
      let x = get(song, op.p);
      if (!isObj(x)) continue;
      let d = { ...op.d }, low = { s: 0, d: 0.25, v: 1, p: 0 };
      if (op.steps && typeof x.p === 'number') d.p = stepInScale(x.p, song.key, op.steps) - x.p + (d.p || 0);
      // Kept in range only when it would leave it, so a move taken back lands exactly where it started.
      for (let [k, by] of Object.entries(d)) if (typeof x[k] === 'number') x[k] = Math.min(k === 'p' || k === 'v' ? 127 : Infinity, Math.max(low[k] ?? -Infinity, x[k] + by));
    } else if (op.t === 'add') {
      let arr = get(song, op.p);
      if (!Array.isArray(arr) || arr.some(x => x?.id === op.item.id)) continue;
      let i = op.after == null ? 0 : arr.findIndex(x => x?.id === op.after) + 1;
      arr.splice(op.after != null && i === 0 ? arr.length : i, 0, clone(op.item));
    } else if (op.t === 'del') {
      let f = find(song, op.p);
      if (f?.value !== undefined && Array.isArray(f.at)) f.at.splice(f.key, 1);
    } else if (op.t === 'ord') {
      let arr = get(song, op.p);
      if (!Array.isArray(arr)) continue;
      let rank = new Map(op.ids.map((id, i) => [id, i])), mine = arr.filter(x => rank.has(x?.id)).sort((x, y) => rank.get(x.id) - rank.get(y.id));
      let rest = arr.filter(x => !rank.has(x?.id));
      arr.splice(0, arr.length, ...mine, ...rest);
    }
  }
  return song;
}

let negate = d => Object.fromEntries(Object.entries(d || {}).map(([k, v]) => [k, -v]));
let value = (op, now) => (op[now ? 'none' : 'wasNone'] ? { none: 1 } : { v: clone(op[now ? 'v' : 'was']) });

// The operations that take a change back, against the song as it is now. They remember where things were, for redo.
export function undo(ops, song) {
  let out = [];
  for (let op of [...ops].reverse()) {
    if (op.t === 'add') {
      let path = [...op.p, { id: op.item.id }], now = get(song, path);
      if (now === undefined) continue;
      op.item = clone(now);
      out.push({ t: 'del', p: path });
    } else if (op.t === 'del') out.push({ t: 'add', p: op.p.slice(0, -1), item: clone(op.item), after: op.after });
    else if (op.t === 'mv') out.push({ t: 'mv', p: op.p, d: negate(op.d), ...(op.steps ? { steps: -op.steps } : {}) });
    else if (op.t === 'set') out.push({ t: 'set', p: op.p, ...value(op, false), c: value(op, true) });
    else if (op.t === 'ord') out.push({ t: 'ord', p: op.p, ids: op.was });
  }
  return out;
}

// The operations that make a change again, against the song as it is now.
export function redo(ops, song) {
  let out = [];
  for (let op of ops) {
    if (op.t === 'add') out.push({ t: 'add', p: op.p, item: clone(op.item), after: op.after });
    else if (op.t === 'del') {
      let now = get(song, op.p);
      if (now === undefined) continue;
      op.item = clone(now);
      out.push({ t: 'del', p: op.p });
    } else if (op.t === 'mv') out.push({ t: 'mv', p: op.p, d: { ...op.d }, ...(op.steps ? { steps: op.steps } : {}) });
    else if (op.t === 'set') out.push({ t: 'set', p: op.p, ...value(op, true), c: value(op, false) });
    else if (op.t === 'ord') out.push({ t: 'ord', p: op.p, ids: op.ids });
  }
  return out;
}

// Ids for new notes, and for everything else. Numbers stay numbers, as pattern copies are keyed "pattern/copy", but
// are random, so two people adding things at once don't pick the same one.
export let noteId = () => crypto.randomUUID();
export let newId = () => 1e6 + Math.floor(Math.random() * 2 ** 46);

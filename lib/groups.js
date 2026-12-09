// Linked note groups.
//
// A note is { id, p, s, d, v, m }: pitch, start, duration, velocity and memberships. A membership { g, c, k } says
// "I'm note k of copy c of group g". Notes with the same g and k in different copies are linked: an edit to one is
// made to all. A note can belong to several groups, so links are followed through every membership.
//
// Placing is different from editing: moving in time or deleting a *whole* copy only affects that copy.

export let newId = song => song.next++;
export let allNotes = song => song.tracks.flatMap(t => t.notes || []);

export function copies(song, g) {
  let map = new Map();
  for (let t of song.tracks) {
    for (let n of t.notes || []) {
      for (let m of n.m) {
        if (g && m.g !== g) continue;
        let key = m.g + '/' + m.c;
        let x = map.get(key);
        if (!x) map.set(key, (x = { key, g: m.g, c: m.c, track: t.id, notes: [], s: Infinity, e: 0 }));
        x.notes.push(n);
        x.s = Math.min(x.s, n.s);
        x.e = Math.max(x.e, n.s + n.d);
      }
    }
  }
  return [...map.values()].sort((a, b) => a.s - b.s);
}

function linkIndex(song) {
  let idx = new Map();
  for (let n of allNotes(song)) {
    for (let m of n.m) {
      let k = m.g + ':' + m.k;
      idx.has(k) ? idx.get(k).push(n) : idx.set(k, [n]);
    }
  }
  return idx;
}

function linkedTo(n, idx) {
  let seen = new Set([n]);
  for (let x of seen) for (let m of x.m) for (let y of idx.get(m.g + ':' + m.k) || []) seen.add(y);
  return seen;
}

// Every note that changes when the selected ones do.
export function linked(song, sel) {
  let idx = linkIndex(song), out = new Set();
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

let wholeCopies = (song, sel) => new Set(copies(song).filter(c => c.notes.every(n => sel.has(n.id))).map(c => c.key));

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
  let set = separate(song, sel);
  du = Math.max(du, -Math.min(...[...set].map(n => n.s)));
  for (let n of set) n.s += du;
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
  let gone = separate(song, sel);
  for (let t of song.tracks) if (t.notes) t.notes = t.notes.filter(n => !gone.has(n));
  prune(song);
}

export function prune(song) {
  let used = new Set(allNotes(song).flatMap(n => n.m.map(m => m.g)));
  song.groups = song.groups.filter(g => used.has(g.id));
}

// Adds a note. Inside a focused copy, every other copy of the group gets it too.
export function add(song, track, note, focus) {
  let n = { v: 80, ...note, id: newId(song), m: [] };
  track.notes.push(n);
  if (!focus) return n;
  let all = copies(song, focus.g), here = all.find(c => c.c === focus.c);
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

function addGroup(song, name) {
  let taken = song.groups.map(g => g.color);
  let g = { id: newId(song), name, color: COLORS.find(c => !taken.includes(c)) || COLORS[song.groups.length % COLORS.length], arp: newArp() };
  song.groups.push(g);
  return g;
}

export let newArp = () => ({ on: false, mode: 'Up', rate: 4, oct: 1, gate: 0.8 });

export function uniqueName(song, base) {
  let names = song.groups.map(g => g.name), i = 2;
  if (!names.includes(base)) return base;
  while (names.includes(`${base} ${i}`)) i++;
  return `${base} ${i}`;
}

export function group(song, sel) {
  let notes = allNotes(song).filter(n => sel.has(n.id));
  if (!notes.length) return null;
  let g = addGroup(song, uniqueName(song, 'Group')), c = newId(song);
  for (let n of notes) n.m.push({ g: g.id, c, k: newId(song) });
  return { g: g.id, c };
}

export function placeCopy(song, focus, track, at) {
  let from = copies(song, focus.g).find(c => c.c === focus.c), c = newId(song);
  for (let n of from.notes) {
    let k = n.m.find(m => m.g === focus.g && m.c === focus.c).k;
    track.notes.push({ ...n, id: newId(song), s: n.s - from.s + at, m: [{ g: focus.g, c, k }] });
  }
  return { g: focus.g, c };
}

// "Create new group from this": the same notes as a group of their own, with no path back to the old one.
export function fork(song, focus) {
  let old = song.groups.find(g => g.id === focus.g);
  let from = copies(song, focus.g).find(c => c.c === focus.c);
  let g = addGroup(song, uniqueName(song, old.name.replace(/ \d+$/, '')));
  g.arp = { ...old.arp };
  for (let n of from.notes) n.m.find(m => m.g === focus.g && m.c === focus.c).g = g.id;
  // Notes still tied to the old group through an overlapping one get a twin that keeps the overlap.
  let track = song.tracks.find(t => t.id === from.track), idx = linkIndex(song);
  let tied = from.notes.filter(n => [...linkedTo(n, idx)].some(x => x.m.some(m => m.g === focus.g)));
  for (let n of tied) {
    track.notes.push({ ...n, id: newId(song), m: n.m.filter(m => m.g !== g.id) });
    n.m = n.m.filter(m => m.g === g.id);
  }
  prune(song);
  return { g: g.id, c: focus.c };
}

export function ungroup(song, focus) {
  for (let n of allNotes(song)) n.m = n.m.filter(m => m.g !== focus.g || m.c !== focus.c);
  prune(song);
}

// Counterpoint that follows its melody. song.counters remembers which lines were written against which melody, and how:
// { id, g, c: the melody's pattern copy, notes: that melody as last seen, seed, opts, lines: [{ place, g, c, gap, starts }] }
// gap: how far the line plays from the melody it was written against, in ticks. starts: where its notes began when last seen.
// When the melody changes, pending() says what has to be written again, and apply() puts the result in the song.

import * as G from './patterns.js';
import { melody, write } from './counterpoint.js';
import { timeline, tones } from './harmony.js';
import { BEAT } from './song.js';

let seen = copy => melody(copy.notes).map(n => [n.s, n.p, n.d]), starts = copy => copy.notes.map(n => n.s).sort((a, b) => a - b);
let toNotes = list => list.map(([s, p, d]) => ({ s, p, d })), near = (a, b) => Math.abs(a - b) < 0.01;

// How far a list of times has moved as a whole, or null if it changed in another way.
let shifted = (was, now) => (was.length === now.length && was.every((s, i) => near(now[i] - s, now[0] - was[0])) ? now[0] - was[0] : null);

// The chords a melody is played over, for lines that fit the song: null if nothing else is playing there for at least
// half of it. ids: the melody's notes. Counterpoint isn't listened to, so it never argues for its own notes.
export function harmony(song, ids) {
  let lines = new Set((song.counters || []).flatMap(r => r.lines.map(l => l.g))), mine = G.allNotes(song).filter(n => ids.has(n.id)), a = Math.min(...mine.map(n => n.s)), b = Math.max(...mine.map(n => n.s + n.d));
  let rest = { ...song, tracks: song.tracks.map(t => (t.notes ? { ...t, notes: t.notes.filter(n => !n.m.some(m => lines.has(m.g))) } : t)) };
  let others = rest.tracks.filter(t => t.type === 'synth' && !t.offChords).flatMap(t => t.notes).filter(n => !ids.has(n.id) && n.s < b && n.s + n.d > a), beats = 0, heard = 0;
  for (let t = a; t < b; t += BEAT) {
    beats++;
    if (others.some(n => n.s < t + BEAT && n.s + n.d > t) || song.chords?.some(c => c.a <= t && c.b > t)) heard++;
  }
  return heard * 2 >= beats ? timeline(rest).filter(c => c.a < b && c.b > a).map(c => ({ a: c.a, b: c.b, tones: tones(c) })) : null;
}

// home: the melody's copy. lines: [{ place, g, c, gap }]
export function link(song, { home, lines, opts, seed }) {
  let all = G.copies(song), rec = {
    id: song.next++, g: home.g, c: home.c, notes: seen(all.find(x => x.g === home.g && x.c === home.c)), seed, opts,
    lines: lines.map(l => ({ place: l.place, g: l.g, c: l.c, gap: l.gap || 0, starts: starts(all.find(x => x.g === l.g && x.c === l.c)) })),
  };
  (song.counters ||= []).push(rec);
  return rec;
}

// What follows a pattern, and what a pattern follows.
export let followers = (song, g) => (song.counters || []).filter(r => r.g === g);
export let leader = (song, g) => (song.counters || []).find(r => r.lines.some(l => l.g === g)) || null;

export function unlink(song, g) {
  for (let r of song.counters || []) r.lines = r.lines.filter(l => l.g !== g);
  tidy(song);
}

function tidy(song) {
  if (song.counters) song.counters = song.counters.filter(r => r.lines.length);
  if (song.counters && !song.counters.length) delete song.counters;
}

// Finds a copy again: itself, even if it was forked since, or else another one of its pattern.
function again(all, x) {
  let mine = all.find(c => c.c === x.c && c.notes.length);
  return mine || all.find(c => c.g === x.g && !c.shape && c.notes.length) || null;
}

// Moves lines along with melodies moved whole, and returns what to write again: [{ id, notes, args }].
export function pending(song) {
  if (!song.counters) return [];
  let jobs = [];
  for (let r of song.counters) {
    let all = G.copies(song), home = again(all, r);
    if (!home) { r.lines = []; continue; }
    if (home.c !== r.c) {
      // Another copy of the melody stands in for a deleted one
      let by = starts(home)[0] - Math.min(...r.notes.map(n => n[0]));
      r.notes = r.notes.map(([s, p, d]) => [s + by, p, d]);
      for (let l of r.lines) l.gap -= by;
    }
    Object.assign(r, { g: home.g, c: home.c });
    let now = seen(home), same = now.length === r.notes.length && now.every((n, i) => n[1] === r.notes[i][1] && near(n[2], r.notes[i][2])), by = same ? shifted(r.notes.map(n => n[0]), now.map(n => n[0])) : null;
    r.lines = r.lines.filter(l => {
      let copy = again(all, l);
      if (!copy) return false;
      let at = starts(copy), moved = shifted(l.starts, at);
      if (copy.c !== l.c) l.gap += at[0] - l.starts[0];
      else if (moved && near(moved, by || 0)) ; // Moved together with the melody
      else if (moved) l.gap += moved - (by || 0);
      else if (by) {
        G.moveInTime(song, new Set(copy.notes.map(n => n.id)), by);
        at = starts(G.copies(song, copy.g).find(c => c.c === copy.c));
      }
      Object.assign(l, { g: copy.g, c: copy.c, starts: at });
      return true;
    });
    if (by !== null) { r.notes = now; continue; }
    all = G.copies(song);
    jobs.push({
      id: r.id, notes: now,
      args: { ...r.opts, seed: r.seed, cantus: toNotes(now), key: r.opts.mode ? { ...song.key, mode: r.opts.mode } : { ...song.key }, at: r.opts.place, chords: r.opts.chords ? harmony(song, new Set(home.notes.map(n => n.id))) : null,
        keep: { was: toNotes(r.notes), voices: r.lines.map(l => ({ place: l.place, notes: melody(all.find(c => c.g === l.g && c.c === l.c).notes).map(n => ({ p: n.p, s: n.s - l.gap, d: n.d })) })) } },
    });
  }
  tidy(song);
  return jobs;
}

// Puts newly written lines in place of the old ones, in every linked copy. Returns how many notes changed, or null if
// the melody has changed again since, or is gone.
export function apply(song, job, out) {
  let r = song.counters?.find(r => r.id === job.id), home = r && G.copies(song).find(c => c.g === r.g && c.c === r.c);
  if (!home || JSON.stringify(seen(home)) !== JSON.stringify(job.notes)) return null;
  let changed = 0;
  for (let l of r.lines) {
    let v = out.voices.find(v => v.place === l.place);
    changed += G.rewrite(song, l, v.notes.map(n => ({ ...n, s: Math.max(0, n.s + l.gap) })));
    l.starts = starts(G.copies(song, l.g).find(c => c.c === l.c));
  }
  r.notes = job.notes;
  return changed;
}

let worker, waiting = new Map(), count = 0;

function broke() {
  worker = null;
  for (let { args, done, fail } of waiting.values()) try { done(write(args)); } catch (err) { fail(err); }
  waiting.clear();
}

// Like write(), in the background where there are workers.
export function compose(args) {
  if (worker === undefined) {
    try {
      worker = new Worker(new URL('./counterpoint-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => {
        let x = waiting.get(data.id);
        waiting.delete(data.id);
        data.error ? x?.fail(new Error(data.error)) : x?.done(data.out);
      };
      worker.onerror = broke;
    } catch (err) { worker = null; }
  }
  if (!worker) return new Promise(done => done(write(args)));
  return new Promise((done, fail) => {
    let id = ++count;
    waiting.set(id, { args, done, fail });
    worker.postMessage({ id, args });
  });
}

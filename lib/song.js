// Song data. Times are in ticks: 8 per quarter note.
import { newArp } from './patterns.js';
import { newId, noteId } from './ops.js';
import { cleanLyric, cleanVoice, newVoice } from './sing.js';
export let BEAT = 8;

let SYNTH = { w1: 'Saw', t1: 0, l1: 0.82, w2: 'Square', t2: -12, l2: 0.45, ft: 'Low', cut: 1800, res: 0.34, a: 0.012, d: 0.24, s: 0.6, r: 0.38 };

// A SoundFont instrument for a track. Tracks without one use the built-in synth or drums.
export let newInst = (font, fontName, bank, prog, name) => ({ font, fontName, bank, prog, name, tune: 0, cut: 20000, a: 0.002, r: 1 });

// Brings songs from earlier versions up to date. Version 3 renamed groups to patterns.
// Song values that end up in the page's markup and styles, kept to what they should be, whoever wrote the song: a song
// file, or someone in a live session. Colors are #hex, note ids are UUIDs (or word characters), and keys that would reach
// what every object is made from are dropped.
let COLOR = /^#[0-9a-f]{3,8}$/i, NOTE_ID = /^[\w-]{1,64}$/, BAD = new Set(['__proto__', 'constructor', 'prototype']);
export let safeColor = (c, or = '#888888') => (typeof c === 'string' && COLOR.test(c) ? c : or);
export function clean(song) {
  let walk = x => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) return x.forEach(walk);
    for (let k of Object.keys(x)) {
      if (BAD.has(k)) delete x[k];
      else if (k === 'color') x[k] = safeColor(x[k]);
      else walk(x[k]);
    }
  };
  walk(song);
  for (let track of Array.isArray(song?.tracks) ? song.tracks : []) {
    if (Array.isArray(track?.notes)) for (let n of track.notes) if (n && !(typeof n.id === 'string' && NOTE_ID.test(n.id))) n.id = noteId();
    // A track's EQ is an object (see lib/eq.js), or none: anything else would stop every page from drawing.
    // A voice track's singer, and what its notes sing (lib/sing.js): words reach the page's markup
    if (track?.type === 'voice') track.voice = cleanVoice(track.voice);
    if (Array.isArray(track?.notes)) for (let n of track.notes) if (n && 'ly' in n) { let ly = cleanLyric(n.ly); if (ly?.w || ly?.ph) n.ly = ly; else delete n.ly; }
    if (track && 'eq' in track && (!track.eq || typeof track.eq !== 'object' || Array.isArray(track.eq))) delete track.eq;
  }
  // EQ presets are a list of objects with an id and a name.
  if (song && typeof song === 'object' && 'eqs' in song) {
    song.eqs = (Array.isArray(song.eqs) ? song.eqs : []).filter(p => p && typeof p === 'object' && (typeof p.id === 'string' || typeof p.id === 'number'));
    for (let p of song.eqs) if (typeof p.name !== 'string') p.name = '';
  }
  return song;
}

export function upgrade(song) {
  if (!(song.version >= 2)) upgrade1(song);
  if (song.version < 3) {
    song.patterns ||= song.groups || [];
    delete song.groups;
    song.version = 3;
  }
  // Arpeggiators are optional in saved songs. Fill in their defaults before the UI
  // or playback code reads their settings, and preserve any settings that are present.
  for (let track of song.tracks || []) if (track.type === 'synth') track.arp = { ...newArp(), ...track.arp };
  for (let pattern of song.patterns || []) pattern.arp = { ...newArp(), ...pattern.arp };
  song.chords ||= []; // Chords set by hand, over what Sin hears: { a, b, root, kind }, in ticks
  song.sections ||= []; // Labeled stretches of the song: { id, name, a, b }, in ticks
  song.eqs ||= []; // EQ presets made in this song, and built-in ones changed in it (see lib/eq.js)
  // Every note has a UUID of its own, so it's known wherever it goes, even as several people edit the song at once.
  for (let track of song.tracks || []) for (let n of track.notes || []) if (typeof n.id !== 'string') n.id = noteId();
  return clean(song);
}

// Night Errand came before SoundFonts: it gets its instruments here.
function upgrade1(song) {
  song.version = 2;
  if (song.name !== 'Night Errand') return song;
  let track = (name, type) => song.tracks.find(t => t.name === name && t.type === type);
  let lead = track('Lead', 'synth'), bass = track('Bass', 'synth'), drums = track('Drums', 'drums');
  // Levels are matched to how loud the built-in sounds were.
  let gu = ['generaluser', 'GeneralUser GS'], ms = ['musescore', 'MuseScore General'];
  let g = (song.groups || song.patterns).find(g => g.name === 'Chords');
  let mine = lead?.notes.filter(n => n.m.some(m => m.g === g?.id)) || [];
  if (mine.length && mine.every(n => n.m.length === 1)) {
    let keys = newTrack(song, 'synth', 'Keys', { vol: 0.95, dly: 0.18, rev: 0.3, notes: mine, inst: newInst(...ms, 0, 11, 'Vibraphone') });
    lead.notes = lead.notes.filter(n => !mine.includes(n));
    song.tracks.splice(song.tracks.indexOf(lead) + 1, 0, song.tracks.pop());
    keys.mute = lead.mute;
    keys.solo = lead.solo;
  }
  if (lead) Object.assign(lead, { vol: Math.min(1, lead.vol * 1.35) }).inst = newInst(...gu, 8, 4, 'Chorused Tine EP');
  if (bass) Object.assign(bass, { vol: bass.vol * 0.85 }).inst = newInst(...ms, 0, 33, 'Fingered Bass');
  if (drums) Object.assign(drums, { vol: Math.min(1, drums.vol * 1.15) }).inst = newInst(...ms, 128, 8, 'Room');
  return song;
}

export function newTrack(song, type, name, extra = {}) {
  let t = { id: newId(), type, name, mute: false, solo: false, vol: 0.8, dly: 0, rev: 0.1 };
  if (type === 'audio' || type === 'video') t.clips = [];
  else t.notes = [];
  if (type === 'synth') Object.assign(t, { synth: { ...SYNTH }, arp: newArp() });
  if (type === 'voice') t.voice = { ...newVoice(), sketch: true }; // (written first, sung once there are words)
  Object.assign(t, extra);
  song.tracks.push(t);
  return t;
}

export function blank() {
  let song = { version: 3, name: 'Untitled', tempo: 120, beats: 4, key: { root: 'A', mode: 'minor' }, loop: { on: false, a: 0, b: 0 }, tracks: [], patterns: [], sections: [], chords: [], eqs: [], next: 1 };
  newTrack(song, 'synth', 'Lead', { dly: 0.22, rev: 0.35 });
  newTrack(song, 'drums', 'Drums');
  return song;
}

export function demo() {
  let song = { name: 'Night Errand', tempo: 118, beats: 4, key: { root: 'A', mode: 'minor' }, loop: { on: false, a: 0, b: 0 }, tracks: [], patterns: [], next: 1 };
  let id = () => song.next++;
  let put = (t, p, s, d, v, m = []) => t.notes.push({ id: id(), p, s, d, v, m });
  let lead = newTrack(song, 'synth', 'Lead', { dly: 0.22, rev: 0.35, vol: 0.75 });
  let [riff, answer, chords, fill, groove, beat, turn] = [['Riff', '#f0523f'], ['Answer', '#f5cf45'], ['Chords', '#72bcd4'], ['Lead fill', '#f1e8d2'], ['Bass groove', '#8fce6a'], ['Beat', '#b9a6f2'], ['Beat turnaround', '#e8875b']].map(([name, color]) => {
    let g = { id: id(), name, color, arp: newArp() };
    song.patterns.push(g);
    return g;
  });
  chords.arp.on = true;
  for (let bar of [1, 3, 5, 9, 11]) {
    let at = (bar - 1) * 32, c = id(), a = [1, 5, 9].includes(bar) ? id() : 0;
    [[69, 0, 8, 90], [72, 8, 4, 60], [76, 12, 8, 96], [74, 20, 4, 62], [72, 24, 4, 70], [71, 28, 4, 58]].forEach(([p, s, d, v], k) => {
      put(lead, p, at + s, d, v, [{ g: riff.id, c, k }, ...(a && k > 3 ? [{ g: answer.id, c: a, k }] : [])]);
    });
    if (a) [[69, 32, 8, 84], [67, 40, 4, 60], [64, 44, 12, 72]].forEach(([p, s, d, v], k) => put(lead, p, at + s, d, v, [{ g: answer.id, c: a, k }]));
  }
  for (let bar of [3, 7, 11]) {
    let at = (bar - 1) * 32, c = id();
    [57, 60, 65, 59, 62, 67].forEach((p, k) => put(lead, p, at + (k > 2 ? 32 : 0), 32, 66, [{ g: chords.id, c, k }]));
  }
  let fc = id();
  [[76, 192, 8, 88], [74, 200, 8, 70], [72, 208, 16, 82], [71, 224, 12, 74], [69, 236, 20, 92]].forEach(([p, s, d, v], k) => put(lead, p, s, d, v, [{ g: fill.id, c: fc, k }]));

  let bass = newTrack(song, 'synth', 'Bass', { vol: 0.8, rev: 0.05 });
  Object.assign(bass.synth, { cut: 520, res: 0.45, t2: 0, d: 0.18, s: 0.45, r: 0.12 });
  let drums = newTrack(song, 'drums', 'Drums', { vol: 0.85, rev: 0.08 });
  // The bass: one 4-bar groove, four times. The drums: one bar of beat, with a turnaround bar (an open hi-hat) every fourth.
  let grooves = [];
  for (let bar = 0; bar < 16; bar++) {
    let at = bar * 32, root = [45, 45, 41, 43][bar % 4], gc = (grooves[bar >> 2] ||= id());
    [[0, 0], [6, 0], [12, 12], [16, 0], [22, 7], [28, 12]].forEach(([s, o], k) => put(bass, root + o, at + s, 4, s ? 70 : 95, [{ g: groove.id, c: gc, k: (bar % 4) * 6 + k }]));
    if (bar < 2) continue;
    let g = bar % 4 === 3 ? turn : beat, c = id(), k = 0, m = () => [{ g: g.id, c, k: k++ }];
    for (let s of [0, 16, 22]) put(drums, 36, at + s, 2, s === 22 ? 70 : 100, m());
    for (let s of [8, 24]) put(drums, 38, at + s, 2, 92, m());
    for (let s = 0; s < 32; s += 4) put(drums, s === 28 && bar % 4 === 3 ? 46 : 42, at + s, 2, s % 8 ? 45 : 70, m());
  }
  newTrack(song, 'audio', 'Vocal', { rev: 0.25 });
  newTrack(song, 'video', 'Video');
  return upgrade(song);
}

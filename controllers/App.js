import * as G from '../lib/patterns.js';
import * as M from '../lib/music.js';
import * as Media from '../lib/media.js';
import { Engine, SETTLE, WAVE_NAMES } from '../lib/engine.js';
import { encode, FORMATS } from '../lib/encode.js';
import * as Bridge from '../lib/bridge.js';
import * as MidiOut from '../lib/midi-out.js';
import { harness } from '../lib/harness.js';
import { diff, redo as redoOps, run as runOps, undo as undoOps } from '../lib/ops.js';
import { Session, hosted, parseLink, viewLink } from '../lib/session.js';
import * as SoundFont from '../lib/soundfont.js';
import { BEAT, blank, clean, demo, newInst, newTrack, safeColor, upgrade } from '../lib/song.js';
import { Tips, bem, touched } from '../lib/tips.js';
import { KIND_NAMES, chordName, outline, outsiders, parseChord, pin, roles, rootName, same, timeline, toneNames, tones } from '../lib/harmony.js';
import { recast, suggest, voice, wheel } from '../lib/nextchord.js';
import * as Counterpoint from '../lib/counterpoint.js';
import * as Follow from '../lib/follow.js';
import * as EQ from '../lib/eq.js';
import * as Sung from '../lib/sung.js';
import { cleanVoice, cleanLyric, line as singLine, STAND, LANGS } from '../lib/sing.js';
import { compose, engrave } from '../lib/score.js';
import { snake, zip } from '../lib/zip.js';
import { OFF, store, touring } from '../lib/tour/mode.js';
import { Player } from '../lib/tour/player.js';

let ROWS = 20;
let SPEEDS = [[4, '¼×', 'four times as slow'], [2, '½×', 'twice as slow'], [1, '1×', ''], [0.5, '2×', 'twice as fast'], [0.25, '4×', 'four times as fast']];
let voiceName = V => `${{ 2: '3rd', 3: '4th', 4: '5th', 5: '6th', 7: '8ve' }[Math.abs(V.voice)] || Math.abs(V.voice) + 1 + 'th'} ${V.voice > 0 ? 'above' : 'below'}`;
let speed = V => SPEEDS.find(x => x[0] === (V?.rate || 1));

// A variation's shape in a few characters: ⇄ backwards, ⇵ upside down, 2× as fast, +2 steps, -12st semitones, ✂ cropped.
let shapeTag = (V, cropped) => [V.rev ? '⇄' : '', V.inv ? '⇵' : '', speed(V)[2] && speed(V)[1], V.steps ? (V.steps > 0 ? '+' : '') + V.steps : '', V.semis ? (V.semis > 0 ? '+' : '') + V.semis + 'st' : '', cropped ? '✂' : '', V.only === 'rhythm' ? 'rhythm' : V.only ? 'pitches' : '', V.voice ? voiceName(V) : '', V.fit ? 'fits' : ''].filter(Boolean).join(' ') || '≈';
let SNAPS = { '1/4': 8, '1/8': 4, '1/16': 2, Off: 1 };
let ICONS = { synth: 'nf-fa-music', drums: 'nf-fa-th', voice: 'nf-md-account_voice', audio: 'nf-fa-microphone', video: 'nf-fa-film' };
let DRUMS = { 36: 'Kick', 38: 'Snare', 39: 'Clap', 41: 'Tom', 42: 'Hat', 45: 'Tom', 46: 'Open', 48: 'Tom', 49: 'Crash' };
// The computer keyboard as a piano: three rows of eight keys, each walking the song's scale. G plays middle C (or the
// note of the key just above it); T and B play it an octave up and down. Up and Down move all three rows an octave.
let KEY_ROWS = [
  ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma'],
  ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK'],
  ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI'],
];
let STORAGE = 'sin.song', SCORE = 'sin.score', NAME = 'sin.name';
// The session this tab joined, with its write key and the name given: kept for the tab only, so a reload joins it
// again as before, while the address bar shows only the listen link.
let JOINED = 'sin.joined';
let joined = () => { try { return JSON.parse(sessionStorage.getItem(JOINED)); } catch { return null; } };
let keepJoined = x => { try { x ? sessionStorage.setItem(JOINED, JSON.stringify(x)) : sessionStorage.removeItem(JOINED); } catch (err) { console.warn('Not kept', err); } };
let ROLES = 'sin.roles', ROLE_COLORS = { root: '#f5cf45', third: '#8fce6a', fifth: '#f1e8d2', seventh: '#b9a6f2', passing: '#72bcd4', tension: '#f0523f' };
// What a note is colored as. The notes that stand in for a third or a seventh share its color.
// Tracks whose notes move along the key, and take roles over the chords: synths, and voices (a sung melody)
let keyed = t => t?.type === 'synth' || t?.type === 'voice';
let roleOf = r => r && (r.role !== 'chord' ? r.role : { second: 'third', fourth: 'third', sixth: 'seventh' }[r.part] || r.part);
// The rack's blocks, for semantic classes like Filter-knob--cutoff.
let RACK = { arp: 'Arpeggiator', osc1: 'Osc1', osc2: 'Osc2', filter: 'Filter', env: 'Envelope', inst: 'Shape', mono: 'Mono', out: 'Output' };

let clamp = (x, a, b) => Math.max(a, Math.min(b, x));
let pct = x => +(x * 100).toFixed(3) + '%';
let plural = (n, word, many = word + 's') => `${n} ${n === 1 ? word : many}`;
let lin = (a, b, step) => ({ to: v => (v - a) / (b - a), from: x => +(Math.round((a + x * (b - a)) / step) * step).toFixed(4) });
let log = (a, b) => ({ to: v => Math.log(v / a) / Math.log(b / a), from: x => +(a * (b / a) ** x).toPrecision(3) });
let list = (...xs) => ({ to: v => Math.max(0, xs.indexOf(v)) / (xs.length - 1), from: x => xs[Math.round(x * (xs.length - 1))] });
let unit = { ...lin(0, 1, 0.01), fmt: v => Math.round(v * 100) + '%' };
let secs = { fmt: v => (v < 1 ? Math.round(v * 1000) + ' ms' : v.toFixed(1) + ' s') };
let semis = { ...lin(-24, 24, 1), fmt: v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)} st` };

// Knobs by device. `in` is the part of the track they change.
let KNOBS = {
  arp: [
    { id: 'rate', label: 'Rate', ...list(8, 4, 2, 1), fmt: v => `1/${32 / v}`, def: 4 },
    { id: 'oct', label: 'Octaves', ...lin(1, 4, 1), fmt: v => `${v}`, def: 1 },
    { id: 'gate', label: 'Gate', ...lin(0.1, 1, 0.01), fmt: unit.fmt, def: 0.8 },
  ],
  osc1: [{ id: 't1', label: 'Tune', ...semis, def: 0 }, { id: 'l1', label: 'Level', ...unit, def: 0.8 }],
  osc2: [{ id: 't2', label: 'Tune', ...semis, def: 0 }, { id: 'l2', label: 'Level', ...unit, def: 0.5 }],
  filter: [
    { id: 'cut', label: 'Cutoff', ...log(60, 14000), fmt: v => (v < 1000 ? Math.round(v) + ' Hz' : (v / 1000).toFixed(1) + ' kHz'), def: 1800 },
    { id: 'res', label: 'Reso', ...unit, def: 0.3 },
  ],
  env: [
    { id: 'a', label: 'Attack', ...log(0.002, 3), ...secs, def: 0.012 },
    { id: 'd', label: 'Decay', ...log(0.01, 4), ...secs, def: 0.24 },
    { id: 's', label: 'Sustain', ...unit, def: 0.6 },
    { id: 'r', label: 'Release', ...log(0.02, 5), ...secs, def: 0.38 },
  ],
  inst: [
    { id: 'tune', label: 'Tune', ...semis, def: 0 },
    { id: 'cut', label: 'Cutoff', ...log(60, 20000), fmt: v => (v >= 20000 ? 'Open' : v < 1000 ? Math.round(v) + ' Hz' : (v / 1000).toFixed(1) + ' kHz'), def: 20000 },
    { id: 'a', label: 'Attack', ...log(0.002, 3), fmt: v => (v <= 0.002 ? 'Natural' : secs.fmt(v)), def: 0.002 },
    { id: 'r', label: 'Release', ...log(0.1, 10), fmt: v => `× ${v < 1 ? v.toFixed(1) : +v.toFixed(1)}`, def: 1 },
  ],
  // Mono's glide: how long a note takes to slide from the last note's pitch to its own. Finer near zero.
  mono: [{ id: 'glide', label: 'Glide', to: v => Math.sqrt((v || 0) / 0.5), from: x => +(x * x * 0.5).toFixed(3), fmt: v => (v ? Math.round(v * 1000) + ' ms' : 'Off'), def: 0 }],
  out: [{ id: 'vol', label: 'Volume', ...unit, def: 0.8 }, { id: 'dly', label: 'Delay', ...unit, def: 0 }, { id: 'rev', label: 'Reverb', ...unit, def: 0.1 }],
};

// The EQ editor's knobs, by band (eq-hp, eq-low, ...): frequency, and gain and width where the band has them.
let hz = v => (v < 1000 ? Math.round(v) + ' Hz' : +(v / 1000).toFixed(v < 10000 ? 2 : 1) + ' kHz');
let EQ_KNOBS = Object.fromEntries(EQ.BANDS.map(b => ['eq-' + b.id, [
  { id: 'f', label: 'Freq', ...log(b.min, b.max), fmt: v => ((b.id === 'hp' && v <= 20) || (b.id === 'lp' && v >= 20000) ? 'Off' : hz(v)), def: EQ.FLAT[b.id].f },
  ...('g' in EQ.FLAT[b.id] ? [{ id: 'g', label: 'Gain', ...lin(-EQ.GAIN, EQ.GAIN, 0.5), fmt: v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)} dB`, def: 0 }] : []),
  ...('q' in EQ.FLAT[b.id] ? [{ id: 'q', label: b.type === 'peaking' ? 'Width' : 'Slope', ...log(EQ.Q.min, EQ.Q.max), fmt: v => 'Q ' + v.toFixed(2), def: EQ.FLAT[b.id].q }] : []),
]]));
let EQ_NONE = 'No EQ', EQ_OWN = "This track's own settings";
let EQ_COLORS = { hp: '#a3a7a0', low: '#f0523f', lm: '#f5a623', mid: '#f5cf45', hm: '#8fce6a', high: '#72bcd4', lp: '#b9a6f2' };
// The curve's frame: 20 Hz to 20 kHz across, ±24 dB up and down.
let EQW = 560, EQH = 200, EQDB = 24;
let eqX = f => (Math.log10(f / 20) / 3) * EQW, eqF = x => 20 * 1000 ** clamp(x / EQW, 0, 1);
let eqY = g => EQH / 2 - (clamp(g, -EQDB, EQDB) / EQDB) * (EQH / 2 - 8), eqG = y => ((EQH / 2 - y) / (EQH / 2 - 8)) * EQDB;
let EQ_FREQS = Array.from({ length: 160 }, (_, i) => 20 * 1000 ** (i / 159));

function eqSvg(bands, on) {
  let grid = '', line = (x1, y1, x2, y2, c = '#3d4340') => `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${c}" stroke-width="1"></line>`;
  let label = (x, y, t, anchor = 'start') => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" fill="#7d837e" font-size="10" text-anchor="${anchor}">${t}</text>`;
  for (let f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) grid += line(eqX(f), 0, eqX(f), EQH) + label(eqX(f) + 3, EQH - 4, f < 1000 ? f : f / 1000 + 'k');
  for (let g of [-12, 12]) grid += line(0, eqY(g), EQW, eqY(g)) + label(3, eqY(g) - 3, (g > 0 ? '+' : '') + g + ' dB');
  grid += line(0, eqY(0), EQW, eqY(0), '#5a605c');
  let db = EQ.response(bands, EQ_FREQS), path = EQ_FREQS.map((f, i) => `${i ? 'L' : 'M'}${eqX(f).toFixed(1)} ${eqY(db[i]).toFixed(1)}`).join('');
  let fill = `<path d="${path}L${EQW} ${eqY(0)}L0 ${eqY(0)}Z" fill="${on ? '#f5cf45' : '#a3a7a0'}" fill-opacity="0.12"></path>`;
  let curve = `<path d="${path}" fill="none" stroke="${on ? '#f5cf45' : '#a3a7a0'}" stroke-width="2" stroke-linejoin="round"></path>`;
  let dots = EQ.BANDS.map(b => {
    let x = bands[b.id], [cx, cy] = eqDot(b, x);
    return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="7" fill="${EQ_COLORS[b.id]}" stroke="#1f2321" stroke-width="2" class="EqEditor-point EqEditor-point--${b.id}"><title>${b.label}</title></circle>`;
  }).join('');
  return `<svg viewBox="0 0 ${EQW} ${EQH}" class="block w-full h-auto" aria-hidden="true">${grid}${fill}${curve}${dots}</svg>`;
}

// Where a band's handle sits on the curve: its frequency across, its gain up (a cut sits on the 0 dB line).
let eqDot = (b, x) => [clamp(eqX(x.f), 4, EQW - 4), x.g === undefined ? eqY(0) : eqY(x.g)];

function knobSvg(x) {
  let a = -135 + 270 * clamp(x, 0, 1), rad = d => (d * Math.PI) / 180;
  let pt = (d, r) => `${(20 + r * Math.sin(rad(d))).toFixed(1)} ${(20 - r * Math.cos(rad(d))).toFixed(1)}`;
  let arc = (to, c) => `<path d="M${pt(-135, 15)}A15 15 0 ${+(to > 45)} 1 ${pt(to, 15)}" fill="none" stroke="${c}" stroke-width="3" stroke-linecap="round"></path>`;
  return `<svg viewBox="0 0 40 40" class="size-11" aria-hidden="true">${arc(135, '#a3a7a0')}${x > 0.005 ? arc(a, '#d93622') : ''}<circle cx="20" cy="20" r="10.5" fill="#2a2e2c"></circle><path d="M${pt(a, 4)}L${pt(a, 9.5)}" stroke="#f1e8d2" stroke-width="2" stroke-linecap="round"></path></svg>`;
}

let screenSvg = d => `<svg viewBox="0 0 80 68" class="size-full" aria-hidden="true"><path d="${d}" fill="none" stroke="#f1e8d2" stroke-width="2" stroke-linejoin="round"></path></svg>`;

function filterPath(s) {
  let path = '', q = 0.3 + s.res * 14;
  for (let i = 0; i <= 36; i++) {
    let w = (40 * 400 ** (i / 36)) / s.cut, den = Math.sqrt((1 - w * w) ** 2 + (w / q) ** 2) || 1e-3;
    let g = (s.ft === 'Low' ? 1 : s.ft === 'High' ? w * w : w / q) / den;
    path += `${i ? 'L' : 'M'}${4 + i * 2} ${clamp(38 - 10 * Math.log2(Math.max(g, 0.01)) * 0.8, 6, 64).toFixed(1)}`;
  }
  return path;
}

function envPath(s) {
  let w = (v, max) => 4 + 16 * clamp(Math.sqrt(v / max), 0, 1);
  let x1 = 4 + w(s.a, 3), x2 = x1 + w(s.d, 4), x3 = x2 + 12, x4 = x3 + w(s.r, 5), y = 60 - 48 * s.s;
  return `M4 60L${x1} 12L${x2} ${y}H${x3}L${x4} 60`;
}

export default class App {
  // Everything the page shows that has to be worked out from the song lives in state.app.v (see refresh).
  state = {
    song: null, trackId: 0, tool: 'select', snap: '1/8', scaleOnly: true, stayInKey: true,
    keysOct: 0, playing: false, recording: false, loading: false, menu: '', fontId: '', soundQuery: '', message: '', arpScope: 'Chords',
    sectionIds: [], sectionId: 0, sectionName: '', // The picked sections; sectionId is the one picked, if it's only one
    exportAsk: '', progress: null,
    sounds: null, // While Sin waits for the song's instruments: its window, { title, detail, bar, late } (see soundsReady)
    songs: null, // The Open song window, while it's open: { list, error }, list being the demos in songs/index.json (null while loading)
    voiceForm: { singer: 'chiaki', mode: '', rvc: '', stand: 'synth', lang: 'en' }, // A voice track's singer, as its selects show it
    lyric: null, // The note whose words are being typed: { id, text }
    voicesOpen: false, voiceUrl: '', // The Voices list
    install: null, // The voice being installed, for its window: { what, stage, since, done, error, hidden }
    eqTrack: 0, eqName: '', eqRename: '', eqBypass: false, // eqBypass: hearing every track without its EQ, on this page only // The EQ editor: the track it's open for, and the names being typed for presets
    view: { bar: 0, bars: 8, top: 76 }, score: store.getItem(SCORE) !== 'off', roles: store.getItem(ROLES) === 'on', v: {}, tips: [],
    // The Chords panel: the stretch of the chord row picked, and the chord being looked for after it
    askName: false, nameDraft: '', // Asking a guest for their name before they join a live session
    sessionVoice: { on: true, who: 'all' }, // Voice chat for the next session hosted here: whether it has it, and who may speak to begin with (all, or some: those the host lets)
    session: null, // A live session: { role: master|peer, status, rw, links: { edit, view }, count, editors } (see refreshSession)
    bridge: null, // On a deployed Sin, whether it's connected to a bridge on the visitor's computer: off, looking or connected
    tour: null, // The tour's bar, on app.html?tour=… (see lib/tour/player.js)
    // The Counterpoint panel: its settings, as its fields hold them, and what it wrote last
    counter: false, cpBusy: false,
    cp: { cantus: 'selection', length: '10', species: 'free', voices: '2', place: 'low', mode: '', lo: '', hi: '', strict: 'classical', dissonance: 'species', parallels: true, every: 'bars', chords: true, to: 'tracks' },
    harmony: false, chordSel: null, chordRoot: '0', chordKind: '', next: { at: 0, len: 'bar', style: 'plain', track: 0 },
  };

  sel = new Set(); // Selected note ids
  focus = null; // The pattern copy being worked on: { g, c }
  clipId = null;
  written = null; // The last counterpoint: { cantus: note ids, tracks: track ids, seed, broken, ... }
  picked = null; // The idea being tried out in the Chords panel: { root, kind }
  clipboard = null;
  pos = 0; // Playhead, in ticks
  media = new Map();
  undos = [];
  redos = [];
  cache = new Map();
  tips = new Tips(this); // Pointers a harness shows, see lib/tips.js
  tour = touring ? new Player(this) : null;

  constructor() {
    let song = null;
    try { song = JSON.parse(store.getItem(STORAGE)); } catch (err) { console.warn('Saved song unreadable', err); }
    let first = !song?.tracks;
    this.state.song = first ? demo() : upgrade(song);
    this.state.trackId = this.state.song.tracks[0]?.id;
    if (first) {
      this.pos = 112;
      let c = G.copies(this.state.song, this.state.song.patterns[0].id)[2];
      this.select(c.notes.map(n => n.id), { g: c.g, c: c.c });
      this.state.arpScope = 'Chords';
    } else this.frame();
    this.saved = JSON.stringify(this.state.song);
    this.refresh();
  }

  get song() { return this.state.song; }
  get track() { return this.song.tracks.find(t => t.id === this.state.trackId) || this.song.tracks[0]; }
  get bar() { return this.song.beats * BEAT; }
  get snap() { return SNAPS[this.state.snap]; }
  get rows() { return ROWS; } // Pitches the note editor shows
  get rate() { return (this.song.tempo / 60) * BEAT; } // Ticks per second
  get view0() { return this.state.view.bar * this.bar; }
  get viewLen() { return this.state.view.bars * this.bar; }

  get end() {
    let e = 0;
    for (let t of this.song.tracks) {
      for (let n of t.notes || []) e = Math.max(e, n.s + n.d);
      for (let c of t.clips || []) e = Math.max(e, c.s + c.secs * this.rate);
    }
    return Math.max(1, Math.ceil(e / this.bar - 0.001)) * this.bar;
  }

  /* Selection and view */

  select(ids, focus) {
    this.sel = new Set(ids);
    this.clipId = null;
    if (focus === undefined) {
      let best = null, most = 0;
      for (let c of G.copies(this.song)) {
        let n = c.notes.filter(x => this.sel.has(x.id)).length;
        if (this.focus?.g === c.g && this.focus.c === c.c && n) n += 1000;
        if (n > most) [best, most] = [{ g: c.g, c: c.c }, n];
      }
      focus = best;
    }
    this.focus = focus;
    let g = focus && this.song.patterns.find(x => x.id === focus.g);
    if (g) this.state.arpScope = g.name;
  }

  // add: Ctrl- or ⌘-click, which adds the copy to what's selected, after it (so a voice track's phrases are sung in the
  // order their copies were picked)
  selectCopy(c, add = false) {
    if (c.track !== this.track.id) {
      this.state.trackId = c.track;
      this.frame();
      add = false;
    }
    this.select(add ? [...this.sel, ...c.notes.map(n => n.id)] : c.notes.map(n => n.id), { g: c.g, c: c.c });
    this.reveal(c.s);
  }

  reveal(u) {
    let { view } = this.state, b = Math.floor(u / this.bar);
    if (b < view.bar || b >= view.bar + view.bars) view.bar = Math.floor(b / view.bars) * view.bars;
  }

  // Scroll the note editor vertically to the track's notes.
  frame() {
    let ps = this.track?.notes?.map(n => n.p) || [];
    if (!ps.length) ps = this.track?.type === 'drums' ? [36, 49] : [60, 76];
    let hi = Math.max(...ps), lo = Math.min(...ps);
    this.state.view.top = clamp(hi + Math.max(0, Math.floor((ROWS - 1 - (hi - lo)) / 2)), ROWS + 11, 119);
  }

  /* History */

  // Call after every change to the song. Undo and redo keep each change as operations that can be taken back or made
  // again against the song as it is then (see lib/ops.js), so in a session they only touch what this person did.
  // hint: { pitch: 'semis' } when notes moved by semitones, not along the key. A peer's change goes to the session's
  // master instead of staying here: the promise says when the master has it, or why it won't.
  commit(by = 'user', hint = this.hint) {
    this.hint = null;
    if (this.batching) return;
    let peer = this.isPeer, done;
    G.sync(this.song);
    let jobs = peer ? [] : Follow.pending(this.song);
    if (this.song.counters) G.sync(this.song);
    this.song.tempo = clamp(Math.round(+this.song.tempo) || 120, 30, 300);
    this.song.beats = +this.song.beats || 4;
    let json = JSON.stringify(this.song);
    if (json !== this.saved && peer && !this.canEdit) done = this.cantEdit();
    else if (json !== this.saved) {
      let ops = diff(JSON.parse(this.saved), this.song, hint || {}), entry = { ops };
      this.undos.push(entry);
      if (this.undos.length > 200) this.undos.shift();
      this.redos = [];
      this.saved = json;
      if (peer) done = this.ask(ops, entry, null, this.undos);
      else {
        this.store();
        this.session?.broadcast(structuredClone(ops));
      }
      Bridge.emit('edit', { by, selected: this.sel.size, track: this.track?.name });
    }
    this.refresh();
    this.keepUp(jobs);
    return done;
  }

  // Writes counterpoint again where its melody has changed, in the background. It joins the edit that asked for it, so
  // one undo takes back both. In a session the master does it, for everyone.
  keepUp(jobs) {
    jobs = jobs.filter(j => this.stuck.get(j.id) !== JSON.stringify(j.notes));
    if (!jobs.length || this.isPeer) return;
    let run = async job => {
      let out;
      try { out = await Follow.compose(job.args); } catch (err) {
        if (this.song.counters?.some(r => r.id === job.id)) {
          this.stuck.set(job.id, JSON.stringify(job.notes));
          this.say(`The counterpoint stayed as it was. ${err.message}.`);
          d.update();
        }
        return;
      }
      while (this.dragging || this.batching) await new Promise(r => setTimeout(r, 50));
      let was = JSON.parse(this.saved), changed = Follow.apply(this.song, job, out);
      if (changed === null) return; // The melody has changed again since, and that's being written now
      this.stuck.delete(job.id);
      G.sync(this.song);
      this.saved = JSON.stringify(this.song);
      this.store();
      this.session?.broadcast(diff(was, this.song));
      this.refresh();
      if (changed) this.say(out.broken.length ? `The counterpoint followed, bending a rule: ${[...new Set(out.broken.map(b => `${b.text} (bar ${Math.floor(b.at / this.bar) + 1})`))].slice(0, 2).join(', ')}.` : `The counterpoint followed: ${plural(changed, 'note')} changed.`);
      d.update();
    };
    this.following = Promise.all([this.following, ...jobs.map(run)]).catch(err => console.error(err));
  }

  stuck = new Map(); // Melodies no counterpoint could be written for, by link
  following = null;

  knobs = KNOBS;
  eqKnobs = EQ_KNOBS;

  // A peer's browser keeps its own song, not the session's.
  store() {
    if (this.isPeer) return;
    try { store.setItem(STORAGE, this.saved); } catch (err) { this.say("This browser's storage is full, so the song isn't being saved."); }
  }

  // Undo (from undos to redos) or redo (the other way round).
  travel(from, to) {
    if (!from.length) return;
    if (this.isPeer && !this.canEdit) return this.cantEdit();
    let entry = from.pop(), ops = (from === this.undos ? undoOps : redoOps)(entry.ops, this.song), was = JSON.parse(this.saved);
    to.push(entry);
    Bridge.emit('edit', { by: 'undo or redo' });
    runOps(this.song, ops);
    G.sync(this.song);
    if (!this.song.tracks.some(t => t.id === this.state.trackId)) this.state.trackId = this.song.tracks[0]?.id;
    this.saved = JSON.stringify(this.song);
    this.refresh();
    if (this.isPeer) return this.ask(ops, entry, from, to);
    this.store();
    this.session?.broadcast(diff(was, this.song));
    this.keepUp(Follow.pending(this.song));
  }

  load(song) {
    this.state.song = song;
    if (!song.tracks.some(t => t.id === this.state.trackId)) this.state.trackId = song.tracks[0]?.id;
    this.refresh();
    this.keepUp(Follow.pending(song));
  }

  /* Live sessions (see lib/session.js) */

  session = null;
  pending = []; // A peer's commands the master hasn't answered yet: { id, ops, entry, from, to, resolve, reject }
  shared = null; // On a peer, the song as the master last said it is
  inbox = Promise.resolve(); // What came from the session, taken one at a time, never in the middle of a drag
  asked = new Set(); // Media a peer has asked the master for

  get isPeer() { return this.session?.role === 'peer'; }
  get canEdit() { return !this.isPeer || (this.session.status === 'joined' && this.session.rw); }

  // Puts back an edit a peer can't make.
  cantEdit() {
    let why = this.session.status !== 'joined' ? "Waiting for the session's host" : 'This session is read-only for you';
    this.load(JSON.parse(this.saved));
    this.say(`${why}, so that change was undone.`);
    return this.failed(why);
  }

  failed(why) {
    let p = Promise.reject(new Error(why));
    p.catch(() => {});
    return p;
  }

  // Peer: sends a change to the master. Until it answers, the change is shown on top of the master's song.
  ask(ops, entry, from, to) {
    let id = crypto.randomUUID(), p = new Promise((resolve, reject) => this.pending.push({ id, ops, entry, from, to, resolve, reject }));
    p.catch(() => {});
    if (!this.session.send({ id, ops })) this.refuse(id, "The session's host is away");
    return p;
  }

  // Peer: the master turned a command down (or couldn't get it). Undo history goes back to how it was before it.
  refuse(id, why) {
    let c = this.pending.find(c => c.id === id);
    if (!c) return;
    this.pending = this.pending.filter(x => x !== c);
    let i = c.to?.lastIndexOf(c.entry) ?? -1;
    if (i >= 0) c.to.splice(i, 1);
    if (c.from && c.entry) c.from.push(c.entry);
    this.showShared();
    this.say(`${why}, so that change was undone.`);
    c.reject(new Error(why));
  }

  // Runs what came from the session in order, once nothing is being dragged or run by the harness.
  later(fn) {
    this.inbox = this.inbox.then(async () => {
      while (this.dragging || this.batching) await new Promise(r => setTimeout(r, 50));
      await fn();
    }).catch(err => console.error('Session', err));
  }

  // Peer: shows the master's song, with this peer's own changes that are still on their way on top.
  showShared() {
    if (!this.shared) return;
    let view = structuredClone(this.shared);
    for (let c of this.pending) runOps(view, c.ops);
    clean(view);
    if (this.pending.length) G.sync(view);
    this.state.song = view;
    this.saved = JSON.stringify(view);
    if (!view.tracks.some(t => t.id === this.state.trackId)) this.state.trackId = view.tracks[0]?.id;
    this.quiet = true;
    this.refresh();
    if (view.tracks.some(t => t.clips?.some(c => !this.media.has(c.media)))) this.restoreMedia();
    d.update();
  }

  sessionEvents() {
    return {
      changed: () => { this.refreshSession(); d.update(); },
      snapshot: () => JSON.parse(this.saved),
      command: (peer, cmd) => this.later(() => this.obey(cmd)),
      welcome: msg => this.later(() => {
        let first = !this.shared;
        this.shared = msg.song;
        for (let c of this.pending) c.reject(new Error('The session started over'));
        this.pending = [];
        this.showShared();
        if (first) {
          this.select([], null);
          this.frame();
          this.say(this.session.rw ? 'You joined the session, and can edit the song.' : 'You joined the session. You can listen, but not edit.');
        }
        this.refreshSession();
        d.update();
      }),
      update: msg => this.later(() => {
        runOps(this.shared, msg.ops);
        let acked = new Set(msg.acks), done = this.pending.filter(c => acked.has(c.id));
        this.pending = this.pending.filter(c => !acked.has(c.id));
        this.showShared();
        for (let c of done) c.resolve();
      }),
      refused: msg => this.later(() => this.refuse(msg.id, String(msg.why || 'The host turned that down'))),
      media: id => Media.load(id),
      mediaIn: async (id, blob) => {
        await Media.save(id, blob);
        this.media.delete(id);
        this.restoreMedia();
      },
      ended: why => this.leaveSession(why === 'kick' ? 'The host took you out of the session. Your own song is back.' : 'The host ended the session. Your own song is back.'),
      people: () => { this.dropKeys(); this.refreshSession(); this.refresh(); d.update(); },
      voices: () => this.playVoices(),
      muted: () => this.say('The host muted you, so your microphone is off.'),
      mediaIds: () => new Set(this.song.tracks.flatMap(t => t.clips || []).map(c => c.media)),
      rekeyed: () => {
        let kept = joined();
        if (kept) keepJoined({ ...kept, link: viewLink(kept.link) });
        this.say('The host made a new edit link, so you can listen but not edit now. Ask them for the new one.');
      },
      // Keys and tried chords play at once; playback waits for a drag to end, like the song's changes.
      transport: tp => (['on', 'off', 'try'].includes(tp.op) ? this.hearTransport(tp).catch(err => console.error(err)) : this.later(() => this.hearTransport(tp))),
    };
  }

  // Shares a press of play, pause, stop or a jump of the playhead with the session, unless it came from the session.
  // when: the time on the master's clock when tick `at` is heard.
  shareTransport(op, at = this.pos, when = this.session?.now(), extra = {}) {
    if (!this.session || this.remote) return;
    if (!this.session.transport(op, at, when, extra) && op === 'play' && this.isPeer && this.session.status === 'joined' && !this.session.rw) {
      this.say('Only you hear this: playback for everyone is up to those who can edit.');
    }
  }

  // Where the playhead is a number of seconds after it was at `at`, going round the loop.
  ahead(at, secs) {
    let { loop } = this.song, p = at + Math.max(0, secs) * this.rate;
    if (loop.on && loop.b > loop.a && at < loop.b && p >= loop.b) p = loop.a + ((p - loop.b) % (loop.b - loop.a));
    return p;
  }

  // The audio clock and the session's clock (the master's, in ms), both by when sound comes out of the speakers:
  // currentTime runs ahead of what's heard by however long this computer's audio takes to get out.
  // heard(): the audio time of what's coming out now. ctxAt(shared): the audio time heard at that moment on the
  // master's clock. sharedAt(t): the other way round.
  heard() {
    let ctx = this.engine.ctx, ts = ctx.getOutputTimestamp?.();
    return ts?.performanceTime > 0 ? ts.contextTime + (performance.now() - ts.performanceTime) / 1000 : ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
  }

  ctxAt(shared) { return this.heard() + (shared - this.session.now()) / 1000; }

  // An audio clock that has only just started doesn't know yet how far behind the speakers are: give it a moment.
  async clockReady() {
    let ctx = this.audio().ctx;
    for (let i = 0; i < 40 && !(ctx.state === 'running' && ctx.getOutputTimestamp?.().performanceTime > 0); i++) await new Promise(r => setTimeout(r, 25));
  }

  sharedAt(t) { return this.session.now() + (t - this.heard()) * 1000; }

  // Where the playhead is right now: by default, what's being heard; with ahead, what's being worked out for the speakers.
  playhead(ahead = false) {
    if (!this.state.playing || !this.marks?.length) return this.pos;
    let now = ahead ? this.engine.ctx.currentTime : this.heard(), m = this.marks[0];
    for (let x of this.marks) if (x.t <= now) m = x;
    return Math.max(0, m.u + Math.max(0, now - m.t) * m.rate);
  }

  // Playback from someone else in the session: { op: play|stop|seek|beat, at, when (the master's clock), by }.
  async hearTransport(tp) {
    let s = this.session;
    if (!s || tp.by === s.me) return;
    if (tp.op === 'on' || tp.op === 'off') return this.hearKey(tp);
    if (tp.op === 'try') return this.hearTry(tp);
    if ((tp.op === 'play' || tp.op === 'beat') && !this.state.playing) {
      if (tp.op === 'beat') return; // Paused here on purpose: a beat doesn't start it
      await this.soundsReady();
      if (this.audio().ctx.state === 'suspended') this.say('Playing for everyone. Click the page once to hear it.');
      else await this.clockReady();
    }
    this.remote = true;
    try {
      if (tp.op === 'stop') {
        this.halt();
        this.pos = Math.max(0, tp.at);
      } else if (tp.op === 'seek') {
        if (this.state.playing) this.halt();
        this.pos = Math.max(0, tp.at);
      } else {
        // Tick `at` is heard at `when` everywhere: from that, where to start, and when on this page's audio clock.
        let e = this.audio(), T = this.ctxAt(tp.when), soon = e.ctx.currentTime + 0.05;
        let anchor = T >= soon ? { u: tp.at, t: T } : { u: this.ahead(tp.at, soon - T), t: soon };
        // Playback is kept roughly together, not exactly: a beat only moves a playhead that's more than 150 ms off, two
        // beats running, as jumping back into step is a skip in the sound. Until the first notes reach the speakers
        // there's nothing to measure.
        if (tp.op === 'beat') {
          if (performance.now() - this.startedAt < 1500) return;
          let off = Math.abs(this.ahead(tp.at, (s.now() - tp.when) / 1000) - this.playhead()) > 0.15 * this.rate;
          this.drifted = off ? this.drifted + 1 : 0;
          if (this.drifted < 2) return;
        }
        if (this.state.playing) {
          clearInterval(this.timer);
          cancelAnimationFrame(this.raf);
          e.stopAll();
        }
        this.start(anchor);
      }
      this.reveal(this.pos);
      this.refresh();
      this.paint();
    } finally { this.remote = false; }
    d.update();
  }

  remoteKeys = new Map(); // Notes others in the session are holding: "who:track:pitch" -> voice

  // Lets go of the keys held by people no longer in the session (all of them, with all).
  dropKeys(all = false) {
    let here = new Set((this.session?.people || []).map(x => x.id));
    for (let [key, voice] of this.remoteKeys) {
      if (!all && here.has(key.slice(0, key.indexOf(':')))) continue;
      voice?.release(this.engine?.ctx.currentTime ?? 0);
      this.remoteKeys.delete(key);
    }
  }

  // Someone else in the session pressed or let go of a key: it plays here too, on the track they had picked.
  hearKey(tp) {
    let key = `${tp.by}:${tp.track}:${tp.p}`, e = this.audio(), held = this.remoteKeys.get(key);
    held?.release(e.ctx.currentTime);
    this.remoteKeys.delete(key);
    let track = this.song.tracks.find(t => t.id === tp.track);
    if (tp.op !== 'on' || !track?.notes || !Number.isFinite(tp.p)) return;
    // Nobody holds more than 24 keys at once, so a flood of presses can't swamp everyone's sound.
    if ([...this.remoteKeys.keys()].filter(k => k.startsWith(tp.by + ':')).length >= 24) return;
    if (track.inst && !SoundFont.ready(track.inst)) this.soundsReady();
    this.remoteKeys.set(key, e.note(track, clamp(Math.round(tp.p), 0, 127), e.ctx.currentTime, clamp(+tp.v || 85, 1, 127)));
  }

  // Someone else tried a chord in the Chords panel: the same bars play here, from the same settings, in time with them.
  async hearTry(tp) {
    let c = tp.chord;
    if (!c || !Number.isFinite(tp.at) || !Number.isFinite(tp.from) || !Number.isFinite(tp.end)) return;
    // A try-out is a few bars, never a whole song's worth of notes.
    if (tp.end <= tp.from || tp.end - tp.from > 64 * this.bar) return;
    this.remote = true;
    try { this.halt(); } finally { this.remote = false; }
    this.stopTrying();
    await this.soundsReady();
    await this.clockReady();
    let e = this.audio(), T = this.ctxAt(tp.when);
    this.playTry(tp, T, Math.max(T, e.ctx.currentTime + 0.03));
    let who = this.session?.people.find(x => x.id === tp.by)?.label || 'Someone';
    this.say(`${who} is trying ${chordName(c, this.song.key)}.`);
    d.update();
  }

  // What this page has selected, for the others in the session to see.
  shareSelection() {
    if (!this.session) return;
    let sel = { notes: [...this.sel].slice(0, 2000), sections: [...this.state.sectionIds], track: this.state.trackId ?? null }, key = JSON.stringify(sel);
    if (key === this.sentSel) return;
    this.sentSel = key;
    this.session.select(sel);
  }

  // What everyone else in the session has selected, by note and by section.
  theirs() {
    let s = this.session, notes = new Map(), sections = new Map(), people = [];
    for (let x of s?.people || []) {
      if (x.id === s.me || !x.sel) continue;
      people.push(x);
      for (let id of x.sel.notes || []) if (!notes.has(id)) notes.set(id, x);
      for (let id of x.sel.sections || []) if (!sections.has(id)) sections.set(id, x);
    }
    return { notes, sections, people };
  }

  // Master: a peer's command, applied, and everyone told.
  obey({ id, ops }) {
    let was = JSON.parse(this.saved);
    runOps(this.song, ops);
    clean(this.song);
    G.sync(this.song);
    let jobs = Follow.pending(this.song);
    if (this.song.counters) G.sync(this.song);
    this.song.tempo = clamp(Math.round(+this.song.tempo) || 120, 30, 300);
    this.song.beats = +this.song.beats || 4;
    if (!this.song.tracks.some(t => t.id === this.state.trackId)) this.state.trackId = this.song.tracks[0]?.id;
    this.saved = JSON.stringify(this.song);
    this.store();
    this.session.broadcast(diff(was, this.song), [id]);
    this.quiet = true;
    this.refresh();
    this.keepUp(jobs);
    Bridge.emit('edit', { by: 'session' });
    d.update();
  }

  refreshSession() {
    let s = this.session;
    this.state.session = s && {
      role: s.role, status: s.status, rw: s.role === 'master' || s.rw, links: s.links(), count: s.count, editors: s.editors, met: s.role === 'master' && !!s.keys?.met,
      voice: s.voice.on, mic: !!s.mic, mayspeak: s.mayspeak, speakAll: s.voice.all,
      micLabel: s.mic ? 'Turn my microphone off' : 'Turn my microphone on',
      people: s.people.map(x => {
        let mine = x.id === s.me, speaking = this.speaking.has(x.id);
        return {
          id: x.id, label: x.label + (mine ? ' (you)' : ''), color: x.color, rw: x.rw, cls: `bg-[${safeColor(x.color)}]`, removable: s.role === 'master' && x.id !== 'host',
          // Voice: an icon for whether they may speak, have their microphone on, and are speaking now; and the host's switch
          voice: s.voice.on,
          voiceCls: bem('ShareMenu-voice', { v: speaking ? 'speaking' : x.mic ? 'on' : x.speak ? 'off' : 'muted' }) + ' ' + (!x.speak ? 'nf-fa-microphone_slash text-(--red)' : speaking ? 'nf-fa-microphone text-[#2f9e44] animate-pulse' : x.mic ? 'nf-fa-microphone text-black' : 'nf-fa-microphone text-(--mute) opacity-50'),
          voiceTip: !x.speak ? `${mine ? 'You' : x.label} can't speak${s.role === 'master' ? '' : ' (the host decides)'}` : speaking ? 'Speaking' : x.mic ? 'Microphone on' : 'Microphone off',
          speakToggle: s.role === 'master' && s.voice.on && x.id !== 'host',
          speakLabel: x.speak ? 'Mute' : 'Let speak',
          speak: !!x.speak,
        };
      }),
    };
    // The master keeps everyone's playhead roughly in step, and everyone keeps the others up to date with their selection.
    if (this.beatTimer?.s !== s) {
      clearInterval(this.beatTimer?.id);
      this.beatTimer = s && { s, id: setInterval(() => {
        this.shareSelection();
        if (s.role === 'master' && this.state.playing && !this.state.recording && performance.now() - this.startedAt > 1500) s.transport('beat', this.playhead(), s.now());
      }, 2000) };
    }
  }

  /* Voice chat in a live session (see lib/session.js) */

  voiceEls = new Map(); // Peer id -> { stream, audio, meter }: each other person's voice, on an <audio> of its own
  speaking = new Set(); // People ids of those whose voice is loud enough right now, this page's own included

  // Plays the others' voices that may be heard, and lets go of those that left. They play on <audio> elements, apart
  // from Sin's own sound, so they're never in a recording or an export.
  playVoices() {
    let s = this.session, streams = s?.streams || new Map();
    for (let [peer, x] of this.voiceEls) {
      if (streams.get(peer) === x.stream) continue;
      x.audio.srcObject = null;
      x.meter?.disconnect();
      this.voiceEls.delete(peer);
    }
    for (let [peer, stream] of streams) {
      let x = this.voiceEls.get(peer);
      if (!x) {
        let audio = new Audio();
        audio.srcObject = stream;
        this.voiceEls.set(peer, (x = { stream, audio, meter: this.meter(stream) }));
      }
      x.audio.muted = !s.audible(peer);
      if (!x.audio.muted && x.audio.paused) x.audio.play().catch(() => this.say("Click the page once to hear the others' voices."));
    }
    // This page's own microphone gets a meter too, for its own speaking light
    if (this.micMeter?.stream !== s?.mic) {
      this.micMeter?.node.disconnect();
      this.micMeter = s?.mic ? { stream: s.mic, node: this.meter(s.mic) } : null;
    }
    clearInterval(this.voiceTimer);
    this.voiceTimer = s?.voice.on ? setInterval(() => this.listenForSpeech(), 200) : null;
    if (!s?.voice.on && this.speaking.size) this.speaking.clear();
    this.refreshSession();
    d.update();
  }

  // An analyser on a stream, on a context of its own (not Sin's: nothing of it reaches the song's sound).
  meter(stream) {
    try {
      this.voiceCtx ||= new AudioContext();
      let node = this.voiceCtx.createAnalyser();
      node.fftSize = 512;
      this.voiceCtx.createMediaStreamSource(stream).connect(node);
      return node;
    } catch (err) { console.warn('Voice meter', err); return null; }
  }

  // Who's speaking now: whoever's voice is above a whisper. The list is redrawn only when that changes.
  listenForSpeech() {
    let s = this.session;
    if (!s) return;
    if (this.voiceCtx?.state === 'suspended') this.voiceCtx.resume().catch(() => {});
    let loud = node => {
      if (!node) return false;
      let buf = new Float32Array(node.fftSize);
      node.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let v of buf) sum += v * v;
      return Math.sqrt(sum / buf.length) > 0.02;
    };
    let now = new Set();
    for (let [peer, x] of this.voiceEls) if (!x.audio.muted && loud(x.meter)) now.add(s.person(peer)?.id);
    if (s.mic && loud(this.micMeter?.node)) now.add(s.me);
    now.delete(undefined);
    if (now.size === this.speaking.size && [...now].every(x => this.speaking.has(x))) return;
    this.speaking = now;
    this.refreshSession();
    d.update();
  }

  async setMic(on) {
    let s = this.session;
    if (!s) throw new Error('Not in a live session');
    try { await s.setMic(on); } catch (err) {
      let why = err.name === 'NotAllowedError' ? 'Allow microphone access to speak in the session.' : err.name === 'NotFoundError' ? 'No microphone was found.' : `${err.message}.`;
      this.say(why);
      throw err;
    }
    this.playVoices();
    if (on) this.say('Your microphone is on: everyone in the session hears you. Headphones keep the song out of it.');
  }

  async hostSession() {
    if (touring && !this.tour.shareable) return this.say('Take over the tour first: click anywhere in Sin, then Share.');
    if (this.session) return this.state.session;
    let s = (this.session = new Session(this.sessionEvents())), v = this.state.sessionVoice;
    try { await s.host(hosted(), { on: v.on, all: v.who !== 'some' }); } catch (err) {
      this.session = null;
      this.say(`The session couldn't start: ${err.message}`);
      throw err;
    } finally { this.refreshSession(); d.update(); }
    return this.state.session;
  }

  // Asks for the name a guest goes by in a session. There's no way round it: it takes a name that isn't blank.
  askName() {
    this.state.nameDraft = store.getItem(NAME) || '';
    this.state.askName = true;
    d.update();
    setTimeout(() => document.getElementById('nameAsk')?.focus());
    return new Promise(resolve => (this.named = resolve));
  }

  async joinSession(link, name) {
    if (touring) return this.say(OFF);
    if (!parseLink(link)) throw new Error("That isn't a link to a Sin session");
    // This tab joined the same session before (it was reloaded): the same key, and the same name.
    let kept = joined();
    if (kept && viewLink(kept.link) === viewLink(link)) {
      if (!parseLink(link).write) link = kept.link;
      name ??= kept.name;
    }
    name = String(name ?? '').trim().slice(0, 40) || (await this.askName());
    keepJoined({ link: '#join=' + /join=([\w.-]+)/.exec(link)[1], name });
    if (this.session) await this.leaveSession();
    this.halt();
    this.own = { undos: this.undos, redos: this.redos };
    this.undos = [];
    this.redos = [];
    this.shared = null;
    this.session = new Session(this.sessionEvents());
    // Until the master answers, there's an empty song, so nobody takes it for the session's.
    this.load(blank());
    this.saved = JSON.stringify(this.song);
    let hash = viewLink(link);
    if (location.hash !== hash) history.replaceState(null, '', location.pathname + location.search + hash);
    this.say('Looking for the session\'s host…');
    try { await this.session.join(link, name); } catch (err) {
      await this.leaveSession(`Couldn't join: ${err.message}`);
      throw err;
    }
    this.refreshSession();
    d.update();
  }

  // Ends hosting, or leaves as a peer, which brings this browser's own song back.
  async leaveSession(why) {
    let s = this.session;
    if (!s) return;
    this.session = null;
    for (let c of this.pending) c.reject(new Error('Left the session'));
    this.pending = [];
    try { await s.leave(); } catch (err) { console.warn('Leaving the session', err); }
    this.dropKeys(true);
    if (s.role === 'peer') {
      keepJoined(null);
      this.halt();
      history.replaceState(null, '', location.pathname + location.search);
      let song = null;
      try { song = JSON.parse(store.getItem(STORAGE)); } catch (err) { /* a new one, then */ }
      this.shared = null;
      this.load(song?.tracks ? upgrade(song) : demo());
      this.saved = JSON.stringify(this.song);
      this.undos = this.own?.undos || [];
      this.redos = this.own?.redos || [];
      this.select([], null);
      this.frame();
      this.restoreMedia();
    }
    this.say(why || (s.role === 'master' ? 'The session ended. The song stays here.' : 'You left the session. Your own song is back.'));
    this.refreshSession();
    d.update();
  }

  say(text) {
    this.state.message = text;
    clearTimeout(this.sayTimer);
    this.sayTimer = setTimeout(() => { this.state.message = ''; d.update(); }, 5000);
  }

  /* What the page shows */

  // Reuses objects between refreshes, so list items keep their elements.
  vm(key, props) {
    let o = this.cache.get(key) || {};
    for (let k of Object.keys(o)) if (!(k in props)) delete o[k];
    Object.assign(o, props);
    this.cache.set(key, o);
    return o;
  }

  refresh() {
    let { state, song, track, bar } = this;
    this.events = null;
    // Notes the last refresh didn't see were just added. Ones that came from someone else in a session aren't shown.
    let seen = this.seen, fresh = seen && !this.quiet ? (track?.notes || []).filter(n => !seen.has(n.id)) : [];
    this.seen = new Set(G.allNotes(song).map(n => n.id));
    this.quiet = false;
    if (fresh.length) this.showNotes(fresh);
    let notes = track?.notes || [], alive = new Set(G.allNotes(song).map(n => n.id));
    for (let id of this.sel) if (!alive.has(id)) this.sel.delete(id);
    let all = G.copies(song), focused = this.focus && all.find(c => c.g === this.focus.g && c.c === this.focus.c);
    if (!focused) this.focus = null;
    let color = Object.fromEntries(song.patterns.map(g => [g.id, safeColor(g.color)]));
    let chosen = notes.filter(n => this.sel.has(n.id));
    let v = state.v;
    this.others = this.theirs(); // What the others in a live session have selected, each in their own color
    // In a live session, this page's own selection is drawn in its color too; on its own, in white (and yellow).
    let me = this.session?.people.find(x => x.id === this.session.me);
    this.mine = me ? { outline: `outline-[${me.color}]`, bg: `bg-[${me.color}]` } : { outline: 'outline-white', bg: 'bg-(--yel)' };

    this.refreshRoll(v, notes, chosen, all, color);
    this.refreshArrangement(v, all, color);
    this.refreshInspector(v, chosen, all, focused);
    this.refreshHarmony(v);
    this.refreshCounterpoint(v);
    this.refreshRack(v);
    this.refreshEq(v);
    this.refreshSounds(v);
    this.loadSounds();
    if (this.engine) this.engine.eqBypass = state.eqBypass;
    this.engine?.sync(song);
    MidiOut.sync(song);
    this.paint();
    this.shareSelection();
  }

  arpFor(track, n) {
    for (let m of n.m) {
      let g = this.song.patterns.find(x => x.id === m.g);
      if (g?.arp.on) return g.arp;
    }
    return track.arp?.on ? track.arp : null;
  }

  arpNotes(track) {
    let by = new Map();
    if (track.type !== 'synth') return [];
    for (let n of track.notes) {
      let arp = this.arpFor(track, n);
      if (arp) by.has(arp) ? by.get(arp).push(n) : by.set(arp, [n]);
    }
    return [...by].flatMap(([arp, ns]) => M.arpeggiate(ns, arp));
  }

  refreshRoll(v, notes, chosen, all, color) {
    let { state, song, track, bar, view0, viewLen } = this, { top } = state.view;
    let x = u => pct((u - view0) / viewLen), w = u => pct(u / viewLen);
    let seen = (s, d) => s < view0 + viewLen && s + d > view0;
    let span = (s, d) => `left-[${x(s)}] w-[calc(${w(d)}-2px)]`;
    let drums = track?.type === 'drums';
    v.roll = !!track?.notes;
    // A voice track's phrases, over the notes they sing: striped while they're being sung
    v.sungBands = track?.type === 'voice' ? Sung.want(song, this.rate).filter(ph => ph.track === track && !ph.sketch && seen(ph.s, ph.b - ph.s)).map((ph, i) => this.vm('band' + i, {
      label: ph.state === 'ready' ? '' : ph.state === 'dirty' ? (ph.early ? 'Not in the RVC voice yet: plays without it' : 'Not sung yet') : Sung.describe(ph),
      cls: `${bem('PianoRoll-phrase', { t: ph.s })} ${span(ph.s, ph.b - ph.s)} ${ph.state === 'ready' ? 'border-t-2 border-[#72bcd4]/60' : ph.state === 'dirty' ? 'bg-[repeating-linear-gradient(135deg,#f5cf4524_0_10px,transparent_10px_20px)] border-t-2 border-[#f5cf45]' : ph.state === 'failed' ? 'bg-[#f0523f]/15 border-t-2 border-[#f0523f]' : 'bg-[repeating-linear-gradient(135deg,#72bcd41f_0_10px,transparent_10px_20px)] border-t-2 border-[#72bcd4] animate-pulse'}`,
    })) : [];

    v.keys = Array.from({ length: ROWS }, (_, i) => {
      let p = top - i, black = M.isBlack(p);
      let label = drums ? DRUMS[p] : [0, 4, 9].includes(p % 12) && M.noteName(p);
      return this.vm('key' + i, {
        p, label: label || ' ',
        cls: `${bem('PianoRoll-key', { n: p })} ${drums ? 'bg-(--scr2) text-(--ivory) border-b border-(--line)' : black ? 'bg-[#0e1010] mr-5' : 'bg-[#d9d6ca] text-(--ink) border-b border-[#8f918a]'}`,
        row: `${bem('PianoRoll-row', { n: p })} ${drums ? (DRUMS[p] ? 'bg-white/[0.05]' : 'bg-black/45') : p % 12 === M.NAMES.indexOf(song.key.root) ? 'bg-white/[0.07]' : M.inScale(p, song.key) ? '' : 'bg-black/45'}`,
      });
    });

    v.bars = Array.from({ length: state.view.bars }, (_, i) => {
      let b = state.view.bar + i + 1;
      return this.vm('bar' + i, { n: b, cls: bem('PianoRoll-bar', { b }) });
    });
    this.chords = timeline(song);
    let { harmony, chordSel, next } = state;
    v.chords = this.chords.filter(c => seen(c.a, c.b - c.a)).map(c => {
      let a = Math.max(c.a, view0), name = chordName(c, song.key), on = harmony && chordSel && c.a < chordSel.b && c.b > chordSel.a;
      return this.vm('chord' + c.a, {
        name, tip: c.pin ? `${name}, set by hand` : name,
        cls: `${bem('PianoRoll-chord', { b: c.a % bar ? null : c.a / bar + 1, t: c.a })} left-[${x(a)}] w-[${w(Math.min(c.b, view0 + viewLen) - a)}] ${on ? 'bg-(--line) text-white' : ''} ${c.pin ? 'underline decoration-dotted decoration-(--yel) underline-offset-4' : ''}`,
      });
    });
    v.chordSel = harmony && chordSel && seen(chordSel.a, chordSel.b - chordSel.a) ? `left-[${x(chordSel.a)}] w-[${w(chordSel.b - chordSel.a)}]` : '';
    v.chordNext = harmony && seen(next.at, this.nextLen) ? `left-[${x(next.at)}] w-[${w(this.nextLen)}]` : '';
    v.chordNextText = this.picked ? chordName(this.picked, song.key) : '?';
    v.keysRef = track?.type === 'drums' ? 'Drum kit' : 'G = ' + M.noteName(this.keysRef());
    v.beats = Array.from({ length: Math.min(128, (state.view.bars * bar) / (state.view.bars > 8 ? 8 : 4)) }, (_, i) =>
      this.vm('beat' + i, { cls: (i * (state.view.bars > 8 ? 8 : 4)) % bar === 0 ? 'border-white/20' : 'border-white/5' }));

    this.roles = keyed(track) ? roles(notes, this.chords) : new Map();
    let byRole = state.roles && keyed(track), shade = n => ROLE_COLORS[roleOf(this.roles.get(n))] || '#8f958d';
    v.roleKey = byRole ? Object.entries(ROLE_COLORS).map(([name, c]) => this.vm('role' + name, { name, cls: `bg-[${c}]` })) : [];
    v.rolesBtn = state.roles ? 'bg-(--ivory) text-(--ink) font-semibold' : 'text-(--ivory) hover:bg-(--line)';
    let linked = G.linked(song, this.sel), named = Object.fromEntries(song.patterns.map(g => [g.id, g.name]));
    let noteCls = (base, n) => bem(base, { p: named[n.m[0]?.g], t: n.s, n: n.p });
    v.notes = notes.filter(n => seen(n.s, n.d) && n.p <= top && n.p > top - ROWS).map(n => {
      let cs = byRole ? [shade(n)] : [...new Set(n.m.map(m => color[m.g]))], arp = track.type === 'synth' && this.arpFor(track, n);
      let fill = arp ? `bg-[${cs[0] || '#f1e8d2'}]/25 border-[${cs[0] || '#f1e8d2'}]` : 'border-(--scr) ' + (cs.length > 1 ? `bg-linear-to-b from-[${cs[0]}] from-50% to-[${cs[1]}] to-50%` : `bg-[${cs[0] || '#f1e8d2'}]`);
      let ring = this.sel.has(n.id) ? `outline-2 ${this.mine.outline} z-10` : linked.has(n) ? `outline-1 outline-dashed ${this.mine.outline}/70` : '';
      let them = this.others.notes.get(n.id);
      if (them) ring += ` ring-2 ring-[${them.color}] z-10`;
      return this.vm('n' + n.id, { cls: `${noteCls('PianoRoll-note', n)} ${span(n.s, n.d)} top-[${(top - n.p) * 5}%] ${fill} ${ring}`, id: n.id, ly: track.type === 'voice' ? n.ly?.w ?? '' : '', editing: state.lyric?.id === n.id });
    });
    // Each of the others' names, under the first of their notes in view (above it are a voice note's words), and in a
    // session, "You" under one's own.
    let me = this.session?.people.find(x => x.id === this.session.me), you = me && { ...me, label: 'You' };
    let whose = n => (you && this.sel.has(n.id) ? you : this.others.notes.get(n.id));
    v.peerChips = [...(you ? [you] : []), ...this.others.people].flatMap(who => {
      let theirs = notes.filter(n => whose(n) === who && seen(n.s, n.d) && n.p <= top && n.p > top - ROWS);
      if (!theirs.length) return [];
      let first = theirs.reduce((a, b) => (b.s < a.s || (b.s === a.s && b.p < a.p) ? b : a));
      return [this.vm('peer' + who.id, { label: who.label, cls: `${bem('PianoRoll-peer', { who: who.label })} left-[${x(Math.max(first.s, view0))}] top-[${(top - first.p + 1) * 5}%] bg-[${who.color}]` })];
    });
    v.arps = (track?.notes ? this.arpNotes(track) : []).filter(a => seen(a.s, a.d) && a.p <= top && a.p > top - ROWS).map((a, i) => {
      let n = notes.find(n => n.id === a.id), m = n?.m[0];
      return this.vm('arp' + i, { cls: `${bem('PianoRoll-arpNote', { t: a.s, n: a.p })} left-[${x(a.s)}] w-[calc(${w(a.d)}-1px)] top-[${(top - a.p) * 5}%] bg-[${byRole && n ? shade(n) : color[m?.g] || '#f1e8d2'}]` });
    });
    v.vels = notes.filter(n => seen(n.s, 0.1)).sort((a, b) => b.v - a.v).map(n =>
      this.vm('v' + n.id, { cls: `${noteCls('PianoRoll-velocity', n)} left-[${x(n.s)}] h-[${Math.round(n.v)}%] bg-[${byRole ? shade(n) : color[n.m[0]?.g] || '#f1e8d2'}] ${this.sel.has(n.id) ? `outline-1 ${this.mine.outline}` : ''}` }));

    // Pattern bars, packed into as few rows as overlaps allow.
    let mine = all.filter(c => c.track === track?.id && seen(c.s, c.e - c.s)), ends = [], order = song.patterns.map(g => g.id);
    mine.sort((a, b) => a.s - b.s || order.indexOf(a.g) - order.indexOf(b.g));
    let rowsFor = mine.map(c => {
      let want = Math.min(order.indexOf(c.g), 2), free = i => (ends[i] ?? -1) <= c.s;
      if (!free(want)) { want = 0; while (!free(want)) want++; }
      ends[want] = c.e;
      return want;
    });
    let lanes = Math.max(3, ...rowsFor.map(r => r + 1));
    v.laneCls = `h-[${lanes * 22 + 4}px]`;
    v.copies = mine.map((c, i) => this.vm('c' + c.key, {
      key: c.key, name: song.patterns.find(g => g.id === c.g).name + (c.shape ? ' ' + shapeTag(c.shape, c.cropped) : ''),
      cls: `${bem('PianoRoll-copy', { p: named[c.g], t: c.s })} ${span(c.s, c.e - c.s)} top-[${3 + rowsFor[i] * 22}px] bg-[${color[c.g]}] ${this.focus?.g === c.g && this.focus.c === c.c ? `outline-2 ${this.mine.outline} z-10` : ''}`,
    }));

    this.refreshScore(v, color, named);

    v.band = v.chip = '';
    if (chosen.length) {
      let a = Math.min(...chosen.map(n => n.s)), b = Math.max(...chosen.map(n => n.s + n.d)), low = Math.min(...chosen.map(n => n.p));
      let row = top - low + 1;
      if (seen(a, b - a)) {
        v.band = `left-[${x(a)}] w-[${w(b - a)}]`;
        v.chip = `left-[${x((Math.max(a, view0) + Math.min(b, view0 + viewLen)) / 2)}] ${row > 17 || row < 0 ? 'top-1.5' : `top-[calc(${row * 5}%+6px)]`}`;
      }
      v.chipText = plural(chosen.length, 'note');
    }
    let { on, a, b } = song.loop;
    v.loop = on && seen(a, b - a) ? `left-[${x(a)}] w-[${w(b - a)}]` : '';
    let secs = [...(song.sections || [])].sort((p, q) => p.a - q.a), stop = view0 + viewLen;
    v.rollSections = secs.map((s, i) => [s, i]).filter(([s]) => seen(s.a, s.b - s.a)).map(([s, i]) => {
      let a = Math.max(s.a, view0), b = Math.min(s.b, stop), next = Math.min(stop, ...secs.slice(i + 1).map(n => n.a).filter(u => u > s.a));
      return this.vm('rsec' + s.id, {
      id: s.id, name: s.name,
      cls: `${bem('PianoRoll-section', { s: s.name })} left-[${x(a)}] min-w-[calc(${w(b - a)}-2px)] max-w-[calc(${w(Math.max(b, next) - a)}-2px)] ${state.sectionIds.includes(s.id) ? `${this.mine.bg} text-(--ink)` : 'bg-(--line) text-(--ivory) hover:bg-(--dim) hover:text-(--ink)'} ${this.others.sections.has(s.id) ? `ring-2 ring-inset ring-[${this.others.sections.get(s.id).color}]` : ''}`,
      });
    });
  }

  // The selected track's notes in view, as a musician would write them. Redrawn after every change, like the notes below.
  refreshScore(v, color, named) {
    let { state, song, track, view0, viewLen } = this;
    v.score = state.score && !!track?.notes;
    v.scoreBtn = state.score ? 'bg-(--ivory) text-(--ink) font-semibold' : 'text-(--ivory) hover:bg-(--line)';
    // The score's height comes on top of what the note editor needs. Short windows give it the arrangement's room, then scroll.
    let room = h => Object.assign(v, { rollCls: `min-h-[${320 + h}px]`, sectionCls: `min-h-[${365 + h}px]`, mainCls: h ? `min-h-[${475 + h}px]` : 'min-h-0' });
    room(0);
    if (!v.score) return;
    let width = document.getElementById('tl')?.clientWidth || 900;
    let heard = song.tracks.filter(t => t.type === 'synth').flatMap(t => t.notes.filter(n => n.s < view0 + viewLen + BEAT * 2 && n.s + n.d > view0).map(n => ({ ...n, track: t.id })));
    let mine = new Map(heard.filter(n => n.track === track.id).map(n => [n.id, n]));
    let score = compose(track, song.key);
    for (let e of score.staves.flatMap(st => st.voices.flat())) for (let h of e.heads) h.n = mine.get(h.n.id) || h.n;
    let byId = new Map(state.roles ? [...this.roles].map(([n, r]) => [n.id, ROLE_COLORS[roleOf(r)]]) : []), inked = id => byId.get(id) || '';
    let { height, head, body } = engrave(score, {
      key: song.key, beats: song.beats, bar: state.view.bar, bars: state.view.bars, width, gutter: 64, heard, chords: this.chords,
      color: n => (this.sel.has(n.id) ? '#f5cf45' : inked(n.id)),
      cls: n => bem('PianoRoll-scoreNote', { p: named[n.m[0]?.g], t: n.s, n: n.p }),
    });
    room(height);
    Object.assign(v, { scoreCls: `h-[${height + 1}px]`, scoreHead: head, scoreBody: body });
  }

  refreshArrangement(v, all, color) {
    let { state, song, bar } = this;
    let bars = Math.max(16, Math.ceil(this.end / bar / 4) * 4, state.view.bar + state.view.bars);
    this.arrLen = bars * bar;
    let x = u => pct(u / this.arrLen);
    v.arrBars = Array.from({ length: bars }, (_, i) => this.vm('ab' + i, { cls: bem('Arrangement-bar', { b: i + 1 }), n: bars <= 32 || i % 4 === 0 ? i + 1 : ' ' }));
    v.window = `left-[${x(this.view0)}] w-[${x(this.viewLen)}]`;
    let { on, a, b } = song.loop;
    v.arrLoop = on ? `left-[${x(a)}] w-[${x(b - a)}]` : '';
    let sections = [...(song.sections || [])].sort((p, q) => p.a - q.a), picked = this.pickedSections();
    if (picked.length !== state.sectionIds.length) this.setPicked(picked.map(s => s.id));
    v.section = picked.length === 1;
    v.sectionEdit = picked.length > 0;
    v.sectionInfo = picked.length === 1 ? `Section, ${Math.floor(picked[0].a / this.bar) + 1 >= Math.ceil(picked[0].b / this.bar) ? `bar ${Math.floor(picked[0].a / this.bar) + 1}` : `bars ${Math.floor(picked[0].a / this.bar) + 1} to ${Math.ceil(picked[0].b / this.bar)}`}, on every track.` : picked.map(s => s.name).join(', ');
    v.sectionLabels = picked.length > 1 ? 'Remove labels, keep music' : 'Remove label, keep music';
    v.sectionDelete = picked.length > 1 ? 'Delete sections and music' : 'Delete section and music';
    v.sectionCount = picked.length > 1 ? `${picked.length} sections picked` : '';
    v.exportPicked = picked.length === 1 ? `Only “${picked[0].name}”` : picked.length ? `The ${picked.length} ticked sections (ZIP)` : sections.length === 1 ? 'Every section (ZIP)' : `All ${sections.length} sections (ZIP)`;
    v.exportIcon = picked.length === 1 ? 'nf-fa-file_audio_o' : 'nf-fa-file_zip_o';
    // A label may stretch past its section, up to where the next one starts.
    let room = (s, i, stop) => Math.max(s.b, Math.min(stop, ...sections.slice(i + 1).map(n => n.a).filter(u => u > s.a))) - s.a;
    v.sections = sections.map((s, i) => this.vm('sec' + s.id, {
      id: s.id, name: s.name, on: state.sectionIds.includes(s.id),
      cls: `${bem('Sections-item', { s: s.name })} left-[${x(s.a)}] min-w-[${x(s.b - s.a)}] max-w-[${x(room(s, i, this.arrLen))}] ${state.sectionIds.includes(s.id) ? `${this.mine.bg} text-(--ink) z-10` : 'bg-(--line) text-(--ivory) hover:bg-(--dim) hover:text-(--ink)'} ${this.others.sections.has(s.id) ? `ring-2 ring-inset ring-[${this.others.sections.get(s.id).color}]` : ''}`,
    }));

    v.tracks = song.tracks.map(t => {
      let sel = t.id === this.track?.id, svg = '', clips = [];
      if (t.notes) {
        let mine = all.filter(c => c.track === t.id), pats = [...new Set(mine.map(c => c.g))];
        let rect = (s, d, y, h, c) => `<rect x="${+s}" y="${+y}" width="${Math.max(0.5, d - 0.6)}" height="${+h}" fill="${safeColor(c)}"></rect>`;
        let loose = t.notes.filter(n => !n.m.length), ps = t.notes.map(n => n.p), hi = Math.max(...ps), lo = Math.min(...ps);
        let used = new Set(loose.map(n => Math.floor(n.s / bar)));
        for (let i of used) svg += rect(i * bar, bar + 0.6, 4, 28, pats.length ? '#2c3230' : '#4a504d');
        let h = 24 / Math.max(3, pats.length);
        for (let c of mine) svg += rect(c.s, c.e - c.s, 6 + pats.indexOf(c.g) * h, h - 1, color[c.g]);
        for (let n of loose) svg += rect(n.s, n.d, 6 + ((hi - n.p) / Math.max(1, hi - lo)) * 21, 3, '#f1e8d2');
        // The others' selected notes, in their colors, so it shows where they're working.
        for (let n of t.notes) { let who = this.others.notes.get(n.id); if (who) svg += rect(n.s, n.d, 0, 4, who.color); }
        svg = `<svg viewBox="0 0 ${this.arrLen} 36" preserveAspectRatio="none" class="absolute inset-0 size-full" aria-hidden="true">${svg}</svg>`;
      } else {
        clips = t.clips.map(c => this.vm('clip' + c.id, {
          name: this.media.has(c.media) ? c.name : `${c.name} (loading or missing)`, html: this.media.get(c.media)?.html || '',
          cls: `${bem('TracksList-clip', { tr: t.name, c: c.name, t: c.s })} left-[${x(c.s)}] w-[calc(${x(c.secs * this.rate)}-2px)] ${this.clipId === c.id ? 'outline-2 outline-white z-10' : ''}`,
        }));
      }
      return this.vm('t' + t.id, {
        id: t.id, name: t.name, svg, clips, empty: t.clips && !t.clips.length,
        // Who else in the session has this track picked
        who: this.others.people.filter(x => x.sel?.track === t.id).map(x => this.vm('who' + t.id + x.id, { label: x.label, cls: `bg-[${x.color}]` })),
        // A voice track's icon says how its singing goes: pulsing while phrases are sung, a warning if one failed, faded
        // while it waits for the bridge (the words are its tooltip)
        ...(st => {
          let n = st || {}, plural = k => `${k} phrase${k === 1 ? '' : 's'}`;
          if (t.voice?.sketch) return { sing: 'Sketching: its notes play on an instrument, and nothing is sung', icon: `${ICONS[t.type]} ${sel ? 'text-(--red)' : 'text-(--dim)'}` };
          let sing = n.singing ? `Singing ${plural(n.singing)}…` : n.failed ? `${plural(n.failed)} couldn't be sung` : n.waiting ? 'Singing needs the bridge' : n.dirty ? `${plural(n.dirty)} not sung yet (playing on the stand-in): Sing, in the side panel` : '';
          let look = n.singing ? 'text-[#72bcd4] animate-pulse TracksList-singing' : n.failed ? 'text-(--red) TracksList-singFailed' : n.waiting ? 'text-(--dim) opacity-50' : n.dirty ? 'text-[#f5cf45] TracksList-dirty' : sel ? 'text-(--red)' : 'text-(--dim)';
          return { sing, icon: `${n.failed && !n.singing ? 'nf-md-alert_circle' : ICONS[t.type]} ${look}` };
        })(t.type !== 'voice' ? null : Sung.want(song, this.rate).filter(ph => ph.track === t).reduce((o, ph) => (o[ph.state] = (o[ph.state] || 0) + 1, o), {})),
        isVoice: t.type === 'voice',
        sketch: t.type !== 'voice' ? '' : `${bem('TracksList-sketch', { tr: t.name })} ${t.voice?.sketch ? 'bg-[#72bcd4] text-(--ink)' : 'text-(--dim) hover:bg-(--line) hover:text-white'}`,
        sketchTip: t.voice?.sketch ? `Sketching ${t.name}: its notes play on an instrument. Click to sing it` : `Sketch ${t.name}: play its notes on an instrument instead of singing them, while you write`,
        cls: `${bem('TracksList-track', { tr: t.name })} ${sel ? 'bg-(--scr2) font-semibold' : ''}`,
        nameCls: bem('TracksList-name', { tr: t.name }), laneCls: bem('TracksList-lane', { tr: t.name }), emptyCls: bem('TracksList-empty', { tr: t.name }),
        mute: `${bem('TracksList-mute', { tr: t.name })} ${t.mute ? 'bg-(--ivory) text-(--ink)' : 'text-(--dim) hover:bg-(--line) hover:text-white'}`,
        solo: `${bem('TracksList-solo', { tr: t.name })} ${t.solo ? 'bg-[#f5cf45] text-(--ink)' : 'text-(--dim) hover:bg-(--line) hover:text-white'}`,
        eq: `${bem('TracksList-eq', { tr: t.name })} ${t.id === this.state.eqTrack ? 'bg-(--line)' : 'hover:bg-(--line)'} ${EQ.active(song, t) ? `text-[#72bcd4] ${this.state.eqBypass ? 'opacity-40 line-through' : ''}` : t.id === this.state.eqTrack ? 'text-white' : 'text-(--dim) hover:text-white'}`,
        eqTip: `EQ for ${t.name}${t.eq ? `: ${t.eq.preset != null ? EQ.find(song, t.eq.preset)?.name || 'a preset' : 'its own settings'}${t.eq.off ? ' (off)' : ''}` : ''}`,
      });
    });
    v.hasVideo = song.tracks.some(t => t.type === 'video' && t.clips.length);
    // A voice track's phrases, and how their singing is coming along (lib/sung.js)
    let track = this.track, singing = track?.type === 'voice', barNo = u => `${Math.floor(u / this.bar) + 1}`;
    let vv = singing && cleanVoice(track.voice);
    // Who sings (the bridge's voices, bin/voices.mjs), and the Voices list, to install more
    let K = Sung.known, me = singing && K.singers.find(x => x.id === vv.singer), through = singing && vv.rvc && K.rvc.find(x => x.name === vv.rvc);
    v.singer = singing ? `${vv.rvc ? `Through ${vv.rvc}${vv.rvcKey ? ` (${vv.rvcKey > 0 ? '+' : ''}${vv.rvcKey})` : ''}${through?.broken ? ' (installed with a converter that lost the words: install it again)' : ''}. ` : ''}Vibrato ${vv.vib}, drift ${vv.drift ? vv.drift + '¢' : 'off'}, scoop ${vv.scoop || 'off'}` : '';
    if (singing) Object.assign(state.voiceForm, { singer: vv.singer, mode: vv.mode || me?.modes?.[0] || '', rvc: vv.rvc, stand: vv.stand, lang: vv.lang });
    v.standOpts = singing ? song.tracks.filter(t => t.type === 'synth').map(t => this.vm('st' + t.id, { id: String(t.id), name: `Like ${t.name}` })) : [];
    // (the languages its singer sings natively)
    v.langOpts = singing ? (me?.langs?.length ? me.langs : ['en']).map(l => this.vm('lg' + l, { id: l, name: LANGS[l] || l })) : [];
    v.singerOpts = singing ? [...(K.singers.length ? K.singers : [{ id: 'chiaki', name: 'CHiAKi' }]), ...(me || K.singers.length === 0 && vv.singer === 'chiaki' ? [] : [{ id: vv.singer, name: `${vv.singer} (not installed)` }])].map(x => this.vm('sg' + x.id, { id: x.id, name: x.name })) : [];
    v.modeOpts = me?.modes?.length > 1 ? me.modes : [];
    v.rvcOpts = singing ? [...K.rvc.map(x => x.name), ...(vv.rvc && !through ? [vv.rvc] : [])] : [];
    // (a singer's credit can say how to credit it under an RVC voice: "Vocal: X. Through an RVC voice: Guide Vocal: X")
    let [alone, guide] = String(me?.credit || '').split(/\.?\s*Through an RVC voice:\s*/);
    v.voiceCredit = singing ? [through ? guide || alone : alone, through?.credit].filter(Boolean).join(' · ') : '';
    v.sketching = singing && vv.sketch;
    // (with some of its notes selected, only the changed phrases they're in, in the order they were picked)
    let dirty = singing ? Sung.want(song, this.rate).filter(ph => ph.track === track && ph.state === 'dirty') : [];
    let chosen = dirty.filter(ph => ph.ids.some(id => this.sel.has(id))).length;
    // Stop: the selected phrases being sung, or else all, on every voice track
    let busy = Sung.want(song, this.rate).filter(ph => ph.state === 'singing'), busySel = busy.filter(ph => ph.ids.some(id => this.sel.has(id))).length;
    v.stopLabel = !busy.length ? '' : busySel ? `Stop ${plural(busySel, 'selected phrase')}` : `Stop singing (${busy.length})`;
    v.singLabel = !dirty.length ? '' : chosen ? `Sing ${plural(chosen, 'selected phrase')}` : `Sing ${plural(dirty.length, 'changed phrase')}`;
    v.sketchLabel = singing && vv.sketch ? 'Sing it' : 'Sketch instead';
    v.lyricSel = singing && this.track.notes.some(n => this.sel.has(n.id));
    v.voicesLabel = state.voicesOpen ? 'Hide voices' : 'Voices…';
    v.localBridge = Bridge.isLocal();
    let gone = name => this.vm('vg' + name, { name, cls: 'Voices-installed' });
    // The install window: what, how it's going (with a bar when the words say how much: "(12 of 244 MB)"), and how it ended
    let ij = state.install, of = ij && /\(([\d.]+) of ([\d.]+) MB\)/.exec(ij.stage), part = of ? Math.min(100, Math.round((100 * +of[1]) / +of[2])) : null;
    v.installing = ij && !ij.hidden ? {
      title: ij.done ? 'Installed' : ij.error ? 'Not installed' : `Installing ${ij.what}`,
      detail: ij.done || ij.error || `${ij.stage.replace(/\s*\(.*\)$/, '')}… ${Math.round((Date.now() - ij.since) / 1000)} s${of ? ` (${of[1]} of ${of[2]} MB)` : ''}`,
      pct: ij.done ? '100%' : part === null ? '' : part + '%',
      bar: ij.done ? 'w-full' : ij.error ? 'w-full bg-(--red)' : part === null ? 'w-1/3 animate-pulse' : `w-[${part}%]`,
      button: ij.done || ij.error ? 'Close' : 'Hide (it keeps going)',
      failed: !!ij.error,
    } : null;
    // The Open song window: each demo song, and whether one is on its way
    let so = state.songs;
    v.songs = so ? {
      loading: !so.list,
      error: so.error || '',
      list: (so.list || []).map(x => this.vm('vs' + x.file, {
        name: x.name, file: x.file, about: x.about || '',
        meta: [x.tempo && `${x.tempo} BPM`, x.key, x.sings && 'Sings'].filter(Boolean).join(' · '),
        busy: so.loading === x.file,
        cls: bem('SongPicker-song', { s: x.name }) + (so.loading && so.loading !== x.file ? ' opacity-50' : ''),
      })),
    } : null;
    v.installs = [...Sung.installing.values()].map((j, i) => this.vm('vi' + i, { text: `${j.what}: ${j.stage}…` }));
    v.catalog = state.voicesOpen ? K.catalog.map(c => this.vm('vc' + c.id, {
      id: c.id, name: c.name, page: c.page || '', terms: c.terms, installed: c.installed,
      kind: c.kind === 'rvc' ? 'RVC voice' : 'Singer',
      badge: c.styles && c.have ? `${Math.min(c.have, c.styles)} of ${c.styles} installed` : c.installed ? 'Installed' : c.ships ? `Free · ${c.size} MB` : c.manual ? 'Download it yourself' : `Own risk · ${c.size} MB`,
      // (one you download yourself can always be installed again, or the rest of its files added: Amitaro's styles)
      install: c.manual ? (c.styles ? (!c.have ? 'Install the files…' : c.have < c.styles ? `Install the other ${c.styles - c.have}…` : 'Install again…') : c.installed ? 'Install again…' : 'Install the file…') : c.installed ? '' : c.ships ? 'Install' : 'Install at my own risk',
      cls: bem('Voices-voice', { v: c.id }) + (c.installed ? '' : ' opacity-90'),
    })) : [];
    // voices installed by hand, not from the catalog
    v.ownVoices = state.voicesOpen ? [...K.singers.filter(x => !K.catalog.some(c => c.id === x.id)).map(x => x.id), ...K.rvc.filter(x => !x.from).map(x => x.name)].map(gone) : [];
    v.phrases = singing ? Sung.want(song, this.rate).filter(ph => ph.track === track).map((ph, i) => this.vm('ph' + i, {
      words: ph.plan.notes.map(n => n.w).join(' ').replace(/- /g, '').replace(/ \+/g, ''),
      where: barNo(ph.s) === barNo(ph.b - 1) ? `Bar ${barNo(ph.s)}` : `Bars ${barNo(ph.s)} to ${barNo(ph.b - 1)}`,
      state: Sung.describe(ph),
      cls: bem('Singing-phrase', { t: ph.s }) + (ph.state === 'ready' ? '' : ph.state === 'failed' ? ' text-(--red)' : ' text-(--mute)'),
    })) : [];
    let sung = singing ? track.notes.filter(n => this.sel.has(n.id)).sort((a, b) => a.s - b.s) : [];
    v.sungSel = sung.length ? 'Selected: ' + sung.map(n => (n.ly?.w ?? '(la)') + (n.ly?.ph ? ` /${n.ly.ph}/` : '')).join(' ') : '';
    // Hearing the song without any EQ, to compare: this page only, and never in exports.
    let eqd = song.tracks.filter(t => EQ.active(song, t)).length;
    v.eqAllText = 'No EQ';
    v.eqAllCls = state.eqBypass ? 'text-[#72bcd4]' : 'text-(--dim) hover:text-white';
    v.eqAllTip = state.eqBypass ? `Every track's EQ is off, here only, to compare. Click to hear ${eqd ? plural(eqd, 'track') + ' with EQ' : 'the EQ'} again.` : `Hear the song without any EQ, to compare${eqd ? ` (${plural(eqd, 'track')} ${eqd === 1 ? 'has' : 'have'} one)` : ''}. Only you hear the difference, and exports keep the EQ.`;
  }

  /* EQ (lib/eq.js) */

  get eqTrack() { return this.song.tracks.find(t => t.id === this.state.eqTrack) || null; }

  // The bands a change in the EQ editor goes to (see EQ.editable): changes the song, so only call it to change something.
  eqEdit() { let t = this.eqTrack; return t ? EQ.editable(this.song, t) : null; }

  refreshEq(v) {
    let t = this.eqTrack, { song } = this;
    if (!t) { this.state.eqTrack = 0; v.eq = null; return; }
    let eq = t.eq, p = eq?.preset != null ? EQ.find(song, eq.preset) : null, bands = EQ.settings(song, t), on = !!eq && !eq.off;
    let users = p ? EQ.usedBy(song, p.id) : [];
    let choice = !eq ? 'none' : p ? String(p.id) : 'custom';
    v.eq = {
      title: `EQ: ${t.name}`, on, has: !!eq, choice, factory: !!p?.factory, edited: !!p?.edited, mine: !!p && !p.factory, name: p?.name || '',
      onCls: `EqEditor-power ${on ? 'bg-(--yel) text-(--ink)' : 'bg-(--line) text-(--dim) hover:text-white'}`,
      onText: on ? 'On' : 'Off',
      about: !eq ? 'No EQ on this track. Pick a preset, or drag a point on the curve.'
        : p ? `${users.length > 1 ? `${p.name} is on ${plural(users.length, 'track')}: ${users.map(x => x.name).join(', ')}. ` : ''}Changes here change ${p.name} on every track that uses it.${p.edited ? ' Changed from how it came.' : ''}`
        : 'Settings for this track only. Save them as a preset to use them on other tracks.',
      svg: eqSvg(bands, on),
      bands: EQ.BANDS.map(b => this.vm('eqb' + b.id, {
        id: b.id, label: b.label, cls: `EqEditor-band EqEditor-band--${b.id}`, dot: `bg-[${EQ_COLORS[b.id]}]`,
        knobs: EQ_KNOBS['eq-' + b.id].map(k => this.vm(`eqk${b.id}.${k.id}`, {
          dev: 'eq-' + b.id, id: k.id, label: k.label, cls: `EqEditor-knob EqEditor-knob--${b.id}-${k.label.toLowerCase()}`,
          value: k.fmt(bands[b.id][k.id]), svg: knobSvg(k.to(bands[b.id][k.id])), tip: `${b.label} ${k.label.toLowerCase()}: ${k.fmt(bands[b.id][k.id])}. Drag, or double-click to reset.`,
        })),
      })),
    };
    let presets = EQ.all(song);
    v.eqFactory = presets.filter(x => x.factory).map(x => this.vm('eqp' + x.id, { id: String(x.id), name: x.name + (x.edited ? ' (changed)' : '') }));
    v.eqMine = presets.filter(x => !x.factory).map(x => this.vm('eqp' + x.id, { id: String(x.id), name: x.name }));
    // The picker's options go by what they say (their value is their text), so this says which says what.
    v.eqChoices = [{ id: 'none', name: EQ_NONE }, { id: 'custom', name: EQ_OWN }, ...v.eqFactory, ...v.eqMine];
    v.eq.choice = v.eqChoices.find(x => x.id === choice)?.name || EQ_NONE;
  }

  // Dragging a point on the curve: across is its frequency, up and down its gain.
  eqDown(ev) {
    let svg = document.querySelector('#eqCurve svg'), t = this.eqTrack;
    if (!svg || !t) return;
    let r = svg.getBoundingClientRect(), sx = EQW / r.width, sy = EQH / r.height;
    let at = e => [(e.clientX - r.left) * sx, (e.clientY - r.top) * sy];
    let [px, py] = at(ev), bands = EQ.settings(this.song, t), near = null, best = 18 * sx;
    for (let b of EQ.BANDS) { let [cx, cy] = eqDot(b, bands[b.id]), dist = Math.hypot(cx - px, cy - py); if (dist < best) [near, best] = [b, dist]; }
    if (!near) return;
    ev.preventDefault();
    if (t.eq?.off) delete t.eq.off;
    let x = this.eqEdit()[near.id];
    this.refresh();
    this.drag(ev, e => {
      let [mx, my] = at(e);
      x.f = +clamp(eqF(mx), near.min, near.max).toPrecision(3);
      if (x.g !== undefined) x.g = Math.round(clamp(eqG(my), -EQ.GAIN, EQ.GAIN) * 2) / 2;
      this.refresh();
    }, () => this.commit());
  }

  refreshInspector(v, chosen, all, focused) {
    let { song, track, bar, state } = this, clip = this.clip();
    v.picked = chosen.length > 0;
    v.movable = v.picked || !!clip;
    v.clip = !!clip;
    v.track = track;
    v.editable = !v.movable && !!track;
    v.countsForChords = !track?.offChords;
    v.canPaste = !!this.clipboard && !!track?.notes;
    if (chosen.length) {
      let first = Math.floor(Math.min(...chosen.map(n => n.s)) / bar) + 1, last = Math.ceil(Math.max(...chosen.map(n => n.s + n.d)) / bar);
      let chord = track.type === 'synth' && outline(chosen.map(n => ({ p: n.p, w: n.d })), song.key);
      v.title = `${plural(chosen.length, 'note')} selected`;
      v.sub = `${track.name}, ${first >= last ? `bar ${first}` : `bars ${first} to ${last}`}.${chord ? ` Outlines ${rootName(chord.root, song.key)}${chord.kind === '' || chord.kind === 'm' ? ' ' : ''}${KIND_NAMES[chord.kind]}.` : ''}`;
      if (chosen.length === 1 && keyed(track)) v.sub += this.noteRole(chosen[0]);
    } else if (clip) {
      v.title = clip.name;
      v.sub = `${track.name}, ${clip.secs.toFixed(1)} seconds.`;
    } else {
      v.title = track ? track.name : 'No tracks';
      v.sub = !track ? 'Add a track to get started.' : track.notes ? state.roles && keyed(track) ? 'Colored by what each note is to its chord. Select one to see why.' : 'Drag across notes, or along the bar numbers, to select a range.' : 'Click a clip to select it.';
    }

    v.pattern = focused ? song.patterns.find(g => g.id === focused.g) : null;
    if (focused) {
      let mine = all.filter(c => c.g === focused.g), others = new Map(), titled = g => song.patterns.find(x => x.id === g)?.name;
      let lead = Follow.leader(song, focused.g), after = [...new Set(Follow.followers(song, focused.g).flatMap(r => r.lines.map(l => titled(l.g))))].filter(Boolean);
      v.hasLeader = !!lead;
      v.followText = lead ? `Counterpoint to ${titled(lead.g)}. Change notes there, and Sin changes the ones here that no longer fit.` : `${after.join(' and ')} ${after.length === 1 ? 'follows' : 'follow'} this melody. Change it, and Sin changes the notes there that no longer fit.`;
      v.followShown = !!lead || after.length > 0;
      v.copyText = `copy ${mine.indexOf(focused) + 1} of ${mine.length}`;
      v.patternText = mine.length > 1 ? `Edits here change all ${mine.length} copies.` : 'Place another copy, and edits to either will change both.';
      for (let n of focused.notes) for (let m of n.m) if (m.g !== focused.g) others.set(m.g, (others.get(m.g) || 0) + 1);
      for (let [g, n] of others) v.patternText += ` ${plural(n, 'note')} also ${n === 1 ? 'belongs' : 'belong'} to ${song.patterns.find(x => x.id === g).name}, so its copies change too.`;
      v.patternColor = `bg-[${v.pattern.color}]`;
      v.canVary = mine.length > 1;
      let V = focused.shape;
      if (V) {
        let src = mine.find(c => c.c === V.src), base = src ? src.s : V.from, beats = x => +(x / BEAT).toFixed(2);
        let tr = (V.steps ? [`${V.steps > 0 ? '+' : ''}${V.steps} ${Math.abs(V.steps) === 1 ? 'step' : 'steps'}`] : []).concat(V.semis ? [`${V.semis > 0 ? '+' : ''}${V.semis} semitone${Math.abs(V.semis) === 1 ? '' : 's'}`] : []);
        let whole = src && V.from <= src.s && V.to >= src.e;
        v.varyText = `Variation of the copy at bar ${src ? Math.floor(src.s / bar) + 1 : '?'}: ${[V.rev ? 'reversed' : '', V.inv ? 'upside down' : '', speed(V)[2], ...tr, V.voice ? `a ${voiceName(V)}` : '', whole ? '' : `beats ${beats(V.from - base)} to ${beats(V.to - base)} of it`].filter(Boolean).join(', ') || (V.fit || V.only ? 'linked' : 'unchanged')}. ${V.only === 'rhythm' ? 'They share the rhythm; the pitches here are its own.' : V.only ? 'They share the pitches; the rhythm here is its own.' : 'Edits to either reach both.'}`;
        if (V.fit || V.voice) {
          let names = G.chordsFor(song, focused).map(c => chordName(c, song.key));
          v.varyText += names.length ? ` ${V.fit ? 'Fitted to' : 'Over'} ${names.slice(0, 4).join(', ')}${names.length > 4 ? '…' : ''}.` : ' No other part says what the chord is here. Set one in the chord row.';
        }
        v.trText = [V.steps ? `${V.steps > 0 ? '+' : ''}${V.steps}` : '', V.semis ? `${V.semis > 0 ? '+' : ''}${V.semis}st` : ''].filter(Boolean).join(' ') || '0';
      } else {
        v.varyText = 'Change this copy below, and it goes on following the others.';
        v.trText = '0';
      }
      let lit = on => (on ? 'bg-(--ink) text-white' : 'bg-(--key) hover:bg-white');
      Object.assign(v, { revCls: lit(V?.rev), invCls: lit(V?.inv), fitCls: lit(V?.fit), canFit: track?.type === 'synth' });
      v.speeds = SPEEDS.map(([rate, name, text]) => this.vm('speed' + rate, { rate, name, title: text ? `Play this copy ${text}` : 'Play this copy at its own speed', cls: `${bem('Pattern-speed', { '': { 4: 'quarter', 2: 'half', 1: 'same', 0.5: 'double', 0.25: 'quadruple' }[rate] })} ${lit(speed(V)[0] === rate)}` }));
      v.follows = [['', 'All', 'Follow every edit to the other copies'], ['rhythm', 'Rhythm', 'Keep the rhythm in step, and give this copy its own pitches'], ['pitch', 'Pitches', 'Keep the pitches in step, and give this copy its own rhythm']].map(([id, name, title]) => this.vm('follow' + id, { id, name, title, cls: `${bem('Pattern-follow', { '': id || 'all' })} ${lit((V?.only || '') === id)}` }));
      v.places = mine.map(c => this.vm('p' + c.key, { key: c.key, n: Math.floor(c.s / bar) + 1, cls: `${bem('Pattern-place', { b: Math.floor(c.s / bar) + 1 })} ${c === focused ? 'bg-(--ink) text-white font-semibold' : 'bg-(--key) hover:bg-white'}` }));
    }
    v.patterns = song.patterns.map(g => this.vm('g' + g.id, {
      id: g.id, name: g.name, count: plural(all.filter(c => c.g === g.id).length, 'copy', 'copies'),
      color: `bg-[${g.color}]`, cls: `${bem('PatternList-item', { p: g.name })} ${g === v.pattern ? 'bg-(--key)' : 'hover:bg-(--key)'}`,
    }));
  }

  // What a note does over its chord, in a sentence.
  noteRole(n) {
    let r = this.roles.get(n), { key } = this.song;
    if (!r) return '';
    let name = p => rootName(M.mod(p, 12), key), chord = chordName(r.chord, key), all = tones(r.chord);
    if (r.role === 'chord') return ` ${toneNames(r.chord, key)[all.indexOf(M.mod(n.p, 12))]} is the ${r.part} of ${chord}.`;
    if (r.role === 'passing') return r.from && r.to ? ` ${name(n.p)} passes over ${chord}, from ${name(r.from.p)} to ${name(r.to.p)}.` : ` ${name(n.p)} passes over ${chord}, ${r.to ? `into ${name(r.to.p)}` : `out of ${name(r.from.p)}`}.`;
    let close = [-1, 1, -2, 2].find(k => all.includes(M.mod(n.p + k, 12)));
    return ` ${name(n.p)} isn't in ${chord}. ${r.to ? `It rubs, then resolves to ${name(r.to.p)}.` : `It rubs against ${toneNames(r.chord, key)[all.indexOf(M.mod(n.p + close, 12))]}.`}`;
  }

  /* Chords: correcting what Sin hears, and finding the next one */

  get nextLen() { return { half: 2 * BEAT, bar: this.bar, two: 2 * this.bar }[this.state.next.len] || this.bar; }
  get chordTracks() { return this.song.tracks.filter(t => t.type === 'synth'); }

  // The chord over a stretch: the one that covers most of it.
  chordOver(a, b) {
    let best = null, most = 0;
    for (let c of this.chords) {
      let len = Math.min(c.b, b) - Math.max(c.a, a);
      if (len > most) [best, most] = [c, len];
    }
    return best;
  }

  // What comes before a place: the last chord, if it isn't too long ago to matter.
  chordBefore(at) {
    let c = this.chords.findLast(c => c.a < at);
    return c && at - c.b < this.bar * 2 ? c : null;
  }

  // Which track a new chord goes on: the one picked, or the one that has been playing chords. Its bass line, if
  // another track plays it, moves along.
  chordParts(track = this.state.next.track) {
    let list = this.chordTracks, at = this.state.next.at, low = t => t.notes.reduce((a, n) => a + n.p, 0) / t.notes.length;
    let near = t => t.notes.filter(n => n.s < at && n.s + n.d > at - this.bar * 4);
    // Chords are many pitches in a short time.
    let rich = t => { let ns = near(t); return ns.length ? new Set(ns.map(n => n.p)).size * (ns.some(a => ns.some(b => a !== b && b.s < a.s + a.d - 1 && a.s < b.s + b.d - 1)) ? 2 : 1) : 0; };
    let main = list.find(t => t.id === +track) || [...list].filter(t => !t.offChords).sort((a, b) => rich(b) - rich(a) || (b === this.track) - (a === this.track))[0] || list[0] || null;
    let bass = main && list.find(t => t !== main && !t.offChords && near(t).length && low(t) < 50 && low(t) < (main.notes.length ? low(main) : 60) - 5);
    return { main, bass: bass || null };
  }

  ideas() {
    let { song, state } = this, { at } = state.next, prev = this.chordBefore(at), end = at + this.nextLen;
    let melody = this.chordTracks.flatMap(t => t.notes.filter(n => n.s < end && n.s + n.d > at).map(n => ({ p: n.p, w: Math.min(n.s + n.d, end) - Math.max(n.s, at) })));
    let rich = this.chords.filter(c => /7/.test(c.kind)).length >= Math.max(1, this.chords.length * 0.4);
    return suggest({ key: song.key, prev, sevenths: rich, melody });
  }

  /* Counterpoint */

  // The melody to write against, as the panel means it: { track, notes }, or null.
  cantusFor(source) {
    let { song, track, written } = this, of = ids => { let t = song.tracks.find(t => t.type === 'synth' && t.notes.some(n => ids.has(n.id))); return t && { track: t, notes: t.notes.filter(n => ids.has(n.id)) }; };
    if (source === 'track') {
      if (track?.type !== 'synth') return null;
      let { on, a, b } = song.loop, inside = on && b > a ? track.notes.filter(n => n.s >= a && n.s < b) : [];
      return { track, notes: inside.length ? inside : track.notes };
    }
    let picked = of(this.sel);
    if (picked?.notes.length >= 3) return picked;
    return (written && of(new Set(written.cantus))) || picked || null;
  }

  // Writes voices against a melody, each on a track of its own (see lib/counterpoint.js).
  // o: { cantus: { track, notes } or null for a new one, length, at, species, voices, place, mode, lo, hi, strict, parallels, dissonance, linked, seed }
  counterpoint(o) {
    let { song } = this, key = o.mode ? { ...song.key, mode: o.mode } : song.key, { cantus } = o, seed = o.seed ?? 0, name = base => { let names = song.tracks.map(t => t.name), i = 2, x = base; while (names.includes(x)) x = `${base} ${i++}`; return x; };
    let like = t => { let x = t?.type === 'synth' ? { synth: t.synth, inst: t.inst, vol: t.vol, dly: t.dly, rev: t.rev, mono: t.mono, glide: t.glide } : {}; return structuredClone(Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined))); };
    let made = [], put = (t, notes) => notes.map(n => G.add(song, t, n).id), label = (f, text) => { let P = song.patterns.find(P => P.id === f.g); P.name = G.uniqueName({ patterns: song.patterns.filter(x => x !== P) }, text); return f; };
    let draft = cantus ? { notes: Counterpoint.melody(cantus.notes) } : { notes: Counterpoint.cantusFirmus({ key, length: o.length || 10, each: this.bar, at: o.at || 0, seed: o.cantusSeed ?? Math.floor(Math.random() * 1e6), center: { low: 54, middle: 62, high: 69 }[o.place] ?? 54 }) };
    // Too short for bars is counted in half bars, and then in beats
    let long = Math.max(...draft.notes.map(n => n.s + n.d)) - Math.min(...draft.notes.map(n => n.s)), { every = 0 } = o;
    while (every > BEAT && long < every * 4) every /= 2;
    o = { ...o, every, chords: o.chords !== false && !!cantus };
    let chords = o.chords ? Follow.harmony(song, new Set(cantus.notes.map(n => n.id))) : null;
    let { voices, broken } = Counterpoint.write({ ...o, cantus: draft.notes, key, at: o.place, seed, chords });
    if (!cantus) {
      let t = newTrack(song, 'synth', name('Cantus'), like(this.track)), ids = put(t, draft.notes.map(n => ({ ...n, v: 78 })));
      label(G.pattern(song, new Set(ids)), 'Cantus firmus');
      cantus = { track: t, notes: t.notes };
    }
    let ids = cantus.notes.map(n => n.id), vel = Math.round(cantus.notes.reduce((t, n) => t + n.v, 0) / ids.length), ordinal = { 1: '1st species', 2: '2nd species', 3: '3rd species', 4: '4th species', 5: '5th species', free: 'free' };
    // The melody becomes a pattern if it isn't one, so the voices can follow it (see lib/follow.js)
    let exact = G.copies(song).filter(c => c.notes.length === ids.length && c.notes.every(n => ids.includes(n.id))), home = exact.find(c => !c.shape) || exact[0];
    if (!home) { let f = label(G.pattern(song, new Set(ids)), 'Melody'); home = G.copies(song, f.g).find(c => c.c === f.c); }
    // Linked to every copy: the voices come along wherever the melody's pattern is played
    let spots = o.linked ? G.copies(song, home.g).filter(c => c.c !== home.c && !c.cropped && (!c.shape || !(c.shape.rev || c.shape.steps || c.shape.inv || c.shape.only || c.shape.fit || c.shape.voice || (c.shape.rate || 1) !== 1))) : [];
    let tune = home.notes.reduce((a, b) => (b.s < a.s ? b : a)), lines = [];
    for (let v of voices.filter(v => !v.cantus)) {
      let t = newTrack(song, 'synth', name('Counterpoint'), like(cantus.track)), f = label(G.pattern(song, new Set(put(t, v.notes.map(n => ({ ...n, v: Math.max(20, vel - 6) }))))), `Counterpoint, ${ordinal[v.species]}`);
      let mine = G.copies(song, f.g).find(c => c.c === f.c);
      for (let c of spots) {
        let first = c.notes.reduce((a, b) => (b.s < a.s ? b : a)), semis = first.p - tune.p;
        G.placeCopy(song, f, t, c.s + mine.s - home.s, semis ? { semis } : undefined);
      }
      made.push(t);
      lines.push({ place: v.place, g: f.g, c: f.c });
    }
    Follow.link(song, { home, lines, seed, opts: this.counterOpts(o) });
    this.written = { cantus: ids, tracks: made.map(t => t.id), seed, broken, species: o.species, voices: voices.length, places: spots.length + 1 };
    return { tracks: made, cantus, voices, broken };
  }

  // What a link remembers about how its lines were written
  counterOpts({ species, voices = 2, place = 'low', mode = '', lo, hi, strict = true, parallels = true, dissonance = 'species', every = 0, chords = false }) {
    return { species, voices, place, mode, ...(lo !== undefined && { lo }), ...(hi !== undefined && { hi }), strict, parallels, dissonance, every, chords };
  }

  refreshCounterpoint(v) {
    let { state, song, written } = this, { cp } = state;
    v.counter = state.counter;
    v.counterBtn = state.counter ? 'bg-(--ivory) text-(--ink) font-semibold' : 'text-(--ivory) hover:bg-(--line)';
    if (!state.counter) return;
    let from = cp.cantus === 'random' ? null : this.cantusFor(cp.cantus), n = from ? Counterpoint.melody(from.notes).length : 0, place = u => Math.floor(u / this.bar) + 1;
    v.cpReady = !state.cpBusy && (cp.cantus === 'random' || n >= 3);
    v.cpCantus = cp.cantus === 'random' ? `Sin makes up a melody in ${cp.mode ? `${song.key.root} ${cp.mode}` : 'the key'}, one note to a bar, at the playhead.`
      : n >= 3 ? `${plural(n, 'note')} on ${from.track.name}, from bar ${place(Math.min(...from.notes.map(x => x.s)))}.` : cp.cantus === 'track' ? 'This track needs three notes or more. Draw a melody, or pick another track.' : 'Select three notes or more: your melody, the cantus firmus.';
    v.cpAbout = { 1: 'One note against each of yours, all of them sweet together.', 2: 'Two notes to each of yours. The second may pass through a dissonance.', 3: 'Four notes to each of yours, running past dissonances by step.', 4: 'Held over the beat, so it rubs against your next note and then gives way.', 5: 'All of the others mixed: the most like a real melody.', free: 'Every new voice has a rhythm of its own, and they take turns.' }[cp.species];
    v.cpMany = cp.voices !== '2';
    v.cpBtn = v.cpReady ? 'bg-(--ink) text-white hover:bg-black cursor-pointer' : 'bg-[#b9bdb6] text-(--mute)';
    v.cpBtnText = state.cpBusy ? 'Writing…' : 'Write it';
    let made = written && written.tracks.some(id => song.tracks.some(t => t.id === id));
    v.cpDone = !!made;
    if (made) {
      let count = new Map();
      for (let b of written.broken) count.set(b.text, [...(count.get(b.text) || []), place(b.at)]);
      v.cpKept = !written.broken.length;
      v.cpResult = v.cpKept ? 'Every rule kept.' : `Sin couldn’t avoid ${[...count].map(([text, bars]) => `${text} (bar ${[...new Set(bars)].slice(0, 4).join(', ')})`).join('; ')}.`;
    }
  }

  refreshHarmony(v) {
    let { song, state } = this, { next, chordSel } = state;
    v.harmony = state.harmony;
    v.harmonyBtn = state.harmony ? 'bg-(--ivory) text-(--ink) font-semibold' : 'text-(--ivory) hover:bg-(--line)';
    if (!state.harmony) return;
    let { bar } = this, place = u => `bar ${Math.floor(u / bar) + 1}${u % bar ? `, beat ${Math.floor((u % bar) / BEAT) + 1}` : ''}`;
    let now = chordSel && this.chordOver(chordSel.a, chordSel.b);
    v.chordPicked = !!chordSel;
    if (chordSel) {
      v.chordTitle = now ? chordName(now, song.key) : 'No chord';
      v.chordWhere = `${place(chordSel.a)}, ${plural((chordSel.b - chordSel.a) / BEAT, 'beat')}`;
      v.chordWhere = v.chordWhere[0].toUpperCase() + v.chordWhere.slice(1);
      v.chordPinned = (song.chords || []).some(c => c.a < chordSel.b && c.b > chordSel.a);
      let part = now && { ...now, a: Math.max(now.a, chordSel.a), b: Math.min(now.b, chordSel.b) };
      let out = part ? [...new Set(this.chordTracks.flatMap(t => outsiders(t.notes, part)).map(n => rootName(n.p % 12, song.key)))] : [];
      v.chordNotes = !now ? 'Nothing plays here yet.' : `Made of ${toneNames(now, song.key).join(', ')}.${out.length ? ` Also heard, passing through: ${out.join(', ')}.` : ''}`;
      if (now && G.followsIn(song, chordSel.a, chordSel.b)) v.chordNotes += ' Copies fitted to the chords move when you change it.';
      state.chordRoot = String(now ? now.root : M.NAMES.indexOf(song.key.root));
      state.chordKind = now ? now.kind : '';
    }
    let prev = this.chordBefore(next.at), { main, bass } = this.chordParts();
    v.nextTitle = prev ? `After ${chordName(prev, song.key)}` : 'First chord';
    v.nextWhere = `Goes at ${place(next.at)}.`;
    v.nextTracks = this.chordTracks.map(t => this.vm('nt' + t.id, { id: t.id, name: t.name }));
    v.nextPlays = !main ? 'Add a synth track to place chords on.' : next.style === 'style' && !this.figure(main) ? `${main.name} has nothing before this to take its style from, so the chord will be held.`
      : main.notes.some(n => n.s >= next.at && n.s < next.at + this.nextLen) ? `${main.name} already has notes here. The chord is added to them.` : bass ? `${bass.name} plays the low note.` : '';
    requestAnimationFrame(() => {
      let el = document.getElementById('nextTrack');
      if (el) el.selectedIndex = this.chordTracks.indexOf(main);
    });
    v.ideas = this.ideas().map(g => this.vm('idea.' + g.id, {
      title: g.title, cls: bem('NextChord-group', { '': g.id }),
      list: g.ideas.map((c, i) => this.vm(`idea.${g.id}.${i}`, {
        root: c.root, kind: c.kind, name: c.name, roman: c.roman, why: c.why, tag: c.tag,
        cls: `${bem('NextChord-idea', { '': c.name.replace('♯', 's').replace('♭', 'b') })} ${same(c, this.picked) ? 'bg-(--yel)' : 'bg-(--key) hover:bg-white'}`,
      })),
    }));
    v.wheel = wheel({ key: song.key, prev, picked: this.picked });
    v.pickedName = this.picked ? chordName(this.picked, song.key) : '';
    v.addText = this.picked ? `Add ${v.pickedName} at ${place(next.at)}` : 'Pick a chord to hear it';
    v.canAdd = !!this.picked && !!main;
    v.addCls = v.canAdd ? 'bg-(--ink) text-white hover:bg-black cursor-pointer' : 'bg-[#b9bdb6] text-(--mute)';
    v.hearing = !!this.tryTimer;
  }

  // The last thing a track played, as long as the new chord, to play it in the same style: { notes, over }.
  figure(track) {
    let { at } = this.state.next, len = this.nextLen;
    for (let back = len; back <= len * 4 && at - back >= 0; back += len) {
      let ns = track.notes.filter(n => n.s >= at - back && n.s < at - back + len);
      if (ns.length > 1 || (ns.length && track === this.chordParts().bass)) return { notes: ns.map(n => ({ p: n.p, s: n.s, d: n.d, v: n.v })), shift: back };
    }
    return null;
  }

  // The notes that play a chord at the place picked: [{ track, notes: [{ p, s, d, v }] }].
  chordNotesFor(c) {
    let { song, state } = this, { at, style } = state.next, len = this.nextLen, { main, bass } = this.chordParts();
    if (!main) return [];
    let over = n => this.chords.find(x => x.a <= n.s && x.b > n.s) || null, fit = n => ({ ...n, d: Math.max(1, Math.min(n.d, at + len - n.s)) });
    let prev = this.chordBefore(at), near = t => (prev && t ? t.notes.filter(n => n.s < prev.b && n.s + n.d > Math.max(prev.a, prev.b - this.bar) && tones(prev).includes(n.p % 12)) : []);
    let ps = [...new Set(near(main).map(n => n.p))].sort((a, b) => a - b), lows = near(bass).map(n => n.p), split = !!bass;
    if (!split && ps.length > 2) lows = ps.splice(0, 1);
    else if (split) ps = ps.filter(p => p >= 50);
    let low = lows.length ? Math.min(...lows) : undefined, held = voice(c, { bass: low, upper: ps.slice(-4) }), loud = ns => (ns.length ? Math.round(ns.reduce((a, n) => a + n.v, 0) / ns.length) : 72);
    let hold = (track, pitches) => ({ track, notes: pitches.map(p => ({ p, s: at, d: len, v: loud(near(track)) })) });
    return [[main, split ? held.upper : [held.bass, ...held.upper]], ...(split ? [[bass, [held.bass]]] : [])].map(([track, pitches]) => {
      let f = style === 'style' && this.figure(track);
      return f ? { track, notes: recast(f.notes, over, c, song.key).map(n => fit({ ...n, s: n.s + f.shift })) } : hold(track, pitches);
    });
  }

  // Plays the bar before the new chord just as it's written, then the chord, with whatever is already there.
  async tryChord(c) {
    this.picked = c;
    this.halt();
    this.stopTrying();
    this.refresh();
    let parts = this.chordNotesFor(c);
    if (!parts.length) return;
    await this.soundsReady();
    if (!same(this.picked, c)) return;
    let e = this.audio(), { at, len, style, track } = this.state.next, end = at + this.nextLen, from = Math.max(0, at - this.bar), now = e.ctx.currentTime + 0.08;
    this.events = null;
    if (!this.playlist().some(x => !x.clip && x.s >= from - 0.01 && x.s < at)) from = at;
    // Everything another page needs to play the same: the stretch, the chord, and the Chords panel's settings.
    let tried = { chord: { root: c.root, kind: c.kind }, at, len, style, track, from, end };
    this.playTry(tried, now);
    if (this.session) {
      let s = this.session;
      this.clockReady().then(() => { if (this.session === s) this.shareTransport('try', from, this.sharedAt(now), tried); });
    }
    this.tryTimer = setTimeout(() => { this.tryTimer = null; this.refresh(); d.update(); }, ((end - from) / this.rate + 0.2) * 1000);
    this.refresh();
    d.update();
  }

  // Plays a chord being tried: from `from` to `end` in ticks, starting at audio time t0. Nothing starts before `soon`:
  // what's already gone by then is left out, and what's still sounding comes in late.
  playTry({ chord, at, len, style, track, from, end }, t0, soon = t0) {
    let was = this.state.next, parts;
    this.state.next = { ...was, at, len, style, track };
    try { parts = this.chordNotesFor(chord); } finally { this.state.next = was; }
    let e = this.audio(), rate = this.rate;
    let play = (t, p, s, v, dur) => {
      let a = t0 + (s - from) / rate, b = a + dur;
      if (b > soon) e.note(t, p, Math.max(a, soon), v, b - Math.max(a, soon));
    };
    this.events = null;
    for (let x of this.playlist()) if (!x.clip && x.s >= from - 0.01 && x.s < end) play(x.t, x.p, Math.max(from, x.s), x.v, Math.min(x.d, (x.s < at ? at : end) - x.s) / rate);
    for (let { track: t, notes } of parts) {
      let arp = t.arp?.on ? M.arpeggiate(notes.map((n, i) => ({ ...n, id: i })), t.arp) : notes;
      for (let n of arp) play(t, n.p, n.s, n.v, n.d / rate);
    }
  }

  stopTrying() {
    if (!this.tryTimer) return;
    clearTimeout(this.tryTimer);
    this.tryTimer = null;
    this.engine?.stopAll();
  }

  // Writes the chord as a named pattern on each track, or as another copy of the pattern if it has been written before.
  addChord(c) {
    let { song, state } = this, { at } = state.next, len = this.nextLen, parts = this.chordNotesFor(c), name = chordName(c, song.key), ids = [];
    for (let { track, notes } of parts) {
      if (!notes.length) continue;
      let first = Math.min(...notes.map(n => n.s)), print = (ns, s) => ns.map(n => [n.p, n.s - s, n.d, n.v].join()).sort().join(' ');
      let twin = G.copies(song).find(x => x.track === track.id && !x.shape && song.patterns.find(g => g.id === x.g).name.startsWith(name + ' ') && x.notes.every(n => n.m.length === 1) && print(x.notes, x.s) === print(notes, first));
      if (twin) {
        let f = G.placeCopy(song, twin, track, first);
        ids.push(...G.copies(song, f.g).find(x => x.c === f.c).notes.map(n => n.id));
        continue;
      }
      let made = notes.map(n => G.add(song, track, n, null).id), f = G.pattern(song, new Set(made)), g = song.patterns.find(g => g.id === f.g);
      g.name = G.uniqueName({ patterns: song.patterns.filter(x => x !== g) }, `${name} ${track.name}`);
      ids.push(...made);
    }
    // If other notes make it sound like something else, it's still the chord that was chosen.
    let heard = timeline(song).filter(x => x.a < at + len && x.b > at);
    if (heard.length !== 1 || !same(heard[0], c)) pin(song, at, at + len, c);
    return { ids, name };
  }

  // For another song.
  forgetChords() {
    this.state.chordSel = null;
    this.state.next.track = 0;
    this.nextAt(0);
  }

  // Moves on to the place after a chord.
  nextAt(u) {
    this.state.next.at = Math.max(0, Math.round(u / BEAT) * BEAT);
    this.picked = null;
    this.stopTrying();
  }

  // The arpeggiator settings shown in the rack: a pattern's, or the whole track's.
  arp() {
    return this.song.patterns.find(g => g.name === this.state.arpScope)?.arp || this.track?.arp;
  }

  knobTarget(dev) {
    if (dev.startsWith('eq-')) return this.eqEdit()?.[dev.slice(3)];
    return dev === 'arp' ? this.arp() : dev === 'out' || dev === 'mono' ? this.track : dev === 'inst' ? this.track?.inst : this.track?.synth;
  }

  refreshRack(v) {
    let { state, song, track } = this;
    v.synth = track?.type === 'synth';
    v.sounds = !!track;
    v.osc = v.synth && !track.inst;
    v.inst = !!track?.inst;
    v.plays = !!track?.notes;
    let here = new Set((track?.notes || []).flatMap(n => n.m.map(m => m.g)));
    v.scopes = ['Whole track', ...song.patterns.filter(g => here.has(g.id)).map(g => g.name)];
    if (!v.scopes.includes(state.arpScope)) state.arpScope = 'Whole track';
    v.scopeList = v.scopes.map((name, i) => this.vm('scope' + i, { name }));
    v.arp = v.synth ? this.arp() : null;
    v.legato = v.synth ? track : null;
    // Options are rendered after the select, so pick the current one once they're there.
    requestAnimationFrame(() => {
      let el = document.getElementById('arpScope');
      if (el) el.selectedIndex = v.scopes.indexOf(state.arpScope);
    });
    let segs = (key, base, names, value) => names.map(name => this.vm(key + name, { name, cls: `${bem(base, { '': name })} ${name === value ? 'bg-(--ink) text-white' : 'hover:bg-white'}` }));
    let s = track?.synth;
    v.knobs = {};
    for (let [dev, ks] of Object.entries(KNOBS)) {
      let target = this.knobTarget(dev);
      if (!['out', 'inst'].includes(dev) && !v.synth) target = null;
      v.knobs[dev] = target ? ks.map(k => this.vm(`k${dev}.${k.id}`, { dev, id: k.id, label: k.label, cls: bem(RACK[dev] + '-knob', { '': k.label }), value: k.fmt(target[k.id]), svg: knobSvg(k.to(target[k.id])), tip: `${k.label}: ${k.fmt(target[k.id])}. Drag, or double-click to reset.` })) : [];
    }
    if (!v.synth) return;
    v.modes = segs('mode', 'Arpeggiator-mode', ['Up', 'Down', 'Both', 'Random'], v.arp.mode);
    v.w1 = segs('w1', 'Osc1-wave', WAVE_NAMES, s.w1);
    v.w2 = segs('w2', 'Osc2-wave', WAVE_NAMES, s.w2);
    v.ft = segs('ft', 'Filter-type', ['Low', 'Band', 'High'], s.ft);
    v.filterSvg = screenSvg(filterPath(s));
    v.envSvg = screenSvg(envPath(s));
  }

  // The sound picker.
  refreshSounds(v) {
    let { state, track } = this, inst = track?.inst, drums = track?.type === 'drums', plain = drums ? 'Built-in drums' : 'Built-in synth';
    v.soundName = inst ? inst.name : plain;
    v.soundFrom = inst ? inst.fontName : 'No SoundFont';
    if (state.menu === 'sounds' && !track?.notes) state.menu = '';
    if (state.menu !== 'sounds') return;
    let font = SoundFont.find(state.fontId);
    let tab = (id, name) => this.vm('font' + id, { id, name, cls: bem('SoundPicker-font', { '': name }) + ' ' + (id === (font?.id || '') ? 'bg-(--ivory) text-(--ink) font-semibold' : 'text-(--dim) hover:bg-(--line) hover:text-white') });
    v.fonts = [tab('', plain), ...SoundFont.all().map(f => tab(f.id, f.name))];
    v.fontOpen = !!font;
    v.presets = !font ? [] : SoundFont.catalog(font, drums, state.soundQuery).map(x => this.vm(`sf${font.id}.${x.bank}.${x.prog}`, {
      bank: x.bank, prog: x.prog, name: x.name, head: x.head,
      cls: `${bem('SoundPicker-preset', { '': x.name })} ${inst?.font === font.id && inst.bank === x.bank && inst.prog === x.prog ? 'bg-(--ivory) text-(--ink) font-semibold' : 'hover:bg-(--line)'}`,
    }));
    v.soundNote = !font ? `${plain}: shape the sound with the controls below.` : !font.presets ? (this.fontError || 'Opening…') : v.presets.length ? '' : state.soundQuery ? 'No instrument matches.' : drums ? 'This SoundFont has no drum kits.' : 'This SoundFont has only drum kits.';
  }

  // The instruments the song uses that aren't ready yet, one each.
  missingSounds() {
    let out = new Map();
    for (let { inst } of this.song.tracks) if (inst && !SoundFont.ready(inst)) out.set([inst.font, inst.bank, inst.prog].join(), inst);
    return out;
  }

  // Gets the instruments the song uses. Resolves once they're all ready, or known to be unavailable.
  // done(inst) is called as each one is ready, or has failed.
  loadSounds(retry, done = () => {}) {
    if (retry) this.badSounds.clear();
    return Promise.all([...this.missingSounds()].map(async ([key, inst]) => {
      if (this.badSounds.has(key)) return done(inst);
      try { await SoundFont.load(inst); } catch (err) {
        if (!this.badSounds.has(key)) {
          this.badSounds.add(key);
          console.error(err);
          this.say(`Couldn't load ${inst.name}, so a built-in sound is standing in. ${err.message}.`);
        }
      }
      done(inst);
      d.update();
    }));
  }

  badSounds = new Set();

  // Waits for the song's instruments, with a window that says how it's going (state.sounds) and lets the user go on
  // without them: until one is in, its track plays on a built-in sound. Shared by everything waiting at the same time.
  soundsReady() {
    if (!this.missingSounds().size) return Promise.resolve();
    if (this.soundsWait) return this.soundsWait;
    let missing = this.missingSounds(), names = [...missing.values()].map(x => x.name), done = 0, at = performance.now();
    let show = now => {
      let pct = Math.round((100 * done) / names.length);
      this.state.sounds = {
        title: done ? `Getting the sounds ready: ${done} of ${names.length}` : 'Getting the sounds ready',
        detail: now ? `${now}…` : names.join(', '),
        bar: done ? `w-[${pct}%]` : 'w-1/12 animate-pulse',
        late: performance.now() - at > 15000,
      };
      d.update();
    };
    let left = new Set(names);
    // Only shown if it takes a moment, so a quick load doesn't flash a window
    let shown = setTimeout(() => show(names[0]), 400);
    let late = setInterval(() => this.state.sounds && !this.state.sounds.late && show([...left][0]), 15500);
    let skip = new Promise(r => (this.skipSounds = r));
    this.soundsWait = Promise.race([skip, this.loadSounds(true, inst => {
      done++;
      left.delete(inst.name);
      if (this.state.sounds) show([...left][0]);
    })]).finally(() => {
      clearTimeout(shown);
      clearInterval(late);
      this.soundsWait = this.skipSounds = null;
      this.state.sounds = null;
      d.update();
    });
    return this.soundsWait;
  }

  soundsWait = null;

  // Opens a font's list of instruments in the picker.
  async showFont(id) {
    this.state.fontId = id;
    this.fontError = '';
    this.refresh();
    try { await SoundFont.find(id)?.open(); } catch (err) { this.fontError = `Couldn't open it. ${err.message}.`; }
    this.refresh();
  }

  // Cheap per-frame updates that don't need a render: playheads, clock, video.
  // Playheads use transform (not left): Nasty treats left as layout and rebuilds
  // the scroll scene every frame; transform stays live-paint chrome.
  paint() {
    let el = id => document.getElementById(id), u = this.pos, b = this.bar;
    let place = (id, x) => {
      let e = el(id);
      if (!e) return;
      // translateX(%) is of the element itself (w-px), so use host width in px.
      let host = e.offsetParent || e.parentElement;
      let w = host?.clientWidth || 0;
      if (e.style.left) e.style.left = '';
      e.style.transform = `translateX(${(x * w).toFixed(2)}px)`;
      e.style.visibility = x < 0 || x > 1 ? 'hidden' : 'visible';
    };
    place('rollhead', (u - this.view0) / this.viewLen);
    place('arrhead', u / this.arrLen);
    let text = (id, s) => { let e = el(id); if (e && e.textContent !== s) e.textContent = s; };
    let t = u / this.rate, f = Math.floor(u + 0.001);
    text('lcdBar', `${Math.floor(f / b) + 1}.${Math.floor((f % b) / BEAT) + 1}.${Math.floor((f % BEAT) / 2) + 1}`);
    text('lcdTime', `${Math.floor(t / 60)}:${(t % 60 < 10 ? '0' : '') + (Math.floor((t % 60) * 10) / 10).toFixed(1)}`);
    this.paintVideo();
  }

  paintVideo() {
    let monitor = document.getElementById('monitor'), shown = null;
    for (let t of this.song.tracks) {
      if (t.type !== 'video' || t.mute) continue;
      for (let c of t.clips) {
        let el = this.media.get(c.media)?.el, at = (this.pos - c.s) / this.rate;
        if (el && at >= 0 && at < c.secs) shown = { el, at };
      }
    }
    for (let m of this.media.values()) if (m.el && m.el !== shown?.el) { m.el.pause(); m.el.remove(); }
    if (!shown || !monitor) return;
    let { el, at } = shown;
    if (el.parentNode !== monitor) monitor.append(el);
    if (Math.abs(el.currentTime - at) > (this.state.playing ? 0.25 : 0.02) && !el.seeking) el.currentTime = at;
    if (this.state.playing && el.paused) el.play().catch(() => {});
    if (!this.state.playing && !el.paused) el.pause();
  }

  /* Playback */

  audio() {
    if (!this.engine) {
      // Prefer the context warmed at native boot (see nasty/main.js) so the
      // output sink is already open before the first play under heavy layout.
      let ctx = (typeof globalThis !== 'undefined' && globalThis.__wfAudioContext)
        || (typeof window !== 'undefined' && window.audioContext)
        || new AudioContext();
      this.engine = new Engine(ctx);
      this.engine.external = MidiOut;
      this.engine.sync(this.song);
    }
    this.engine.ctx.resume();
    this.tour?.claim();
    return this.engine;
  }

  // Everything that sounds, sorted by time.
  playlist() {
    if (this.events) return this.events;
    let out = [];
    // A voice track sings its phrases as they come back from the singer, each a clip starting before its first note
    // and until a phrase is sung, its stand-in plays its notes (voice.stand: a soft synth, or another track's instrument)
    for (let ph of Sung.want(this.song, this.rate)) {
      // (with an RVC voice still to come, what the singer sang before it plays instead of the stand-in)
      if (ph.state === 'ready' || ph.early) { out.push({ t: ph.track, s: ph.a, clip: { sung: ph.key } }); continue; }
      let stand = this.standIn(ph.track);
      if (!stand) continue;
      let ids = new Set(ph.ids);
      for (let n of ph.track.notes) if (ids.has(n.id)) out.push({ t: stand, s: n.s, d: n.d, p: n.p, v: n.v });
    }
    for (let t of this.song.tracks) {
      if (t.type === 'voice') continue;
      let heard = new Set();
      let plain = (t.notes || []).filter(n => t.type !== 'synth' || !this.arpFor(t, n));
      for (let n of [...plain, ...(t.notes ? this.arpNotes(t) : [])]) {
        let key = n.p + '@' + n.s;
        if (heard.has(key)) continue;
        heard.add(key);
        out.push({ t, s: n.s, d: n.d, p: n.p, v: n.v });
      }
      for (let c of t.clips || []) out.push({ t, s: c.s, clip: c });
    }
    return (this.events = out.sort((a, b) => a.s - b.s));
  }

  // What plays a voice track's notes until they're sung: a synth track's sound on the voice track's own channel, one
  // note at a time like a singer
  standIn(track) {
    let vv = cleanVoice(track.voice), st = vv.stand || (vv.sketch ? 'synth' : ''), from = st && st !== 'synth' && this.song.tracks.find(t => String(t.id) === st && t.type === 'synth');
    if (!st || (st !== 'synth' && !from)) return null;
    return { ...track, type: 'synth', synth: from ? from.synth : STAND, inst: from?.inst, mono: true, glide: 0.03, midi: false };
  }

  schedule(engine, from, to, at) {
    for (let e of this.playlist()) {
      if (e.s < from) continue;
      if (e.s >= to) break;
      let time = at + (e.s - from) / this.rate;
      if (!e.clip) engine.note(e.t, e.p, time, e.v, e.d / this.rate);
      else this.startClip(engine, e, time, 0);
    }
  }

  startClip(engine, e, time, offset) {
    let buffer = e.clip.sung ? Sung.buffer(e.clip.sung) : this.media.get(e.clip.media)?.buffer;
    if (buffer && offset < buffer.duration) engine.clip(e.t, buffer, time, offset);
  }

  // Clips already under way at a position we're jumping to.
  joinClips(engine, u, time) {
    for (let e of this.playlist()) if (e.clip && e.s < u) this.startClip(engine, e, time, (u - e.s) / this.rate);
  }

  // anchor: { u, t }, to play tick u at audio time t, as a live session asks.
  start(anchor) {
    if (this.tour && !this.tour.mayPlay()) return;
    this.stopTrying();
    this.stopStepping();
    let engine = this.audio(), { loop } = this.song;
    if (anchor) this.pos = anchor.u;
    else if (loop.on && (this.pos >= loop.b || this.pos < loop.a)) this.pos = loop.a;
    else if (!this.state.recording && this.pos >= this.end) this.pos = 0;
    this.state.playing = true;
    Bridge.emit('transport', { op: 'play', at: this.pos });
    this.next = anchor ? { ...anchor } : { u: this.pos, t: engine.ctx.currentTime + MidiOut.lead(engine.ctx) };
    this.startedAt = performance.now();
    this.drifted = 0;
    // Shared once this page's audio clock can say when that is on everyone's clock (see clockReady).
    if (this.session && !this.remote) {
      let { u, t } = this.next, s = this.session;
      this.clockReady().then(() => { if (this.session === s && this.state.playing) this.shareTransport('play', u, this.sharedAt(t)); });
    }
    this.marks = [{ ...this.next, rate: this.rate }];
    this.joinClips(engine, this.next.u, this.next.t);
    this.pump();
    this.timer = setInterval(() => this.pump(), 25);
    let frame = () => {
      if (!this.state.playing) return;
      this.follow();
      this.raf = requestAnimationFrame(frame);
    };
    frame();
  }

  pump() {
    let { engine, next, song } = this, now = engine.ctx.currentTime;
    if (next.t < now - 0.5) next.t = now + 0.05;
    while (next.t < now + 0.15) {
      let loop = song.loop.on && song.loop.b > song.loop.a && next.u < song.loop.b ? song.loop : null;
      let to = next.u + 0.03 * this.rate;
      if (loop) to = Math.min(to, loop.b);
      this.marks.push({ ...next, rate: this.rate });
      this.schedule(engine, next.u, to, next.t);
      next.t += (to - next.u) / this.rate;
      next.u = to;
      if (loop && to >= loop.b) {
        engine.stopClips(next.t);
        next.u = loop.a;
        this.joinClips(engine, next.u, next.t);
      }
    }
    // A second's worth is kept: what's heard is behind what's being worked out by however long the audio takes to come out.
    while (this.marks.length > 1 && this.marks[1].t <= now - 1) this.marks.shift();
  }

  follow() {
    let now = this.engine.ctx.currentTime, m = this.marks[0];
    for (let x of this.marks) if (x.t <= now) m = x;
    this.pos = Math.max(0, m.u + Math.max(0, now - m.t) * m.rate);
    if (!this.state.recording && !this.song.loop.on && this.pos >= this.end) {
      this.halt();
      this.pos = 0;
      this.paint();
      d.update();
      return;
    }
    let { view } = this.state, b = Math.floor(this.pos / this.bar);
    if (!this.dragging && (b === view.bar + view.bars || (b < view.bar && this.lastPos > this.pos))) {
      this.reveal(this.pos);
      this.refresh();
      d.update();
    } else this.paint();
    this.lastPos = this.pos;
  }

  halt() {
    if (!this.state.playing) return;
    this.state.playing = false;
    Bridge.emit('transport', { op: 'stop', at: this.pos });
    this.shareTransport('stop');
    clearInterval(this.timer);
    cancelAnimationFrame(this.raf);
    this.engine.stopAll();
    this.finishRecording();
    this.paint();
  }

  seek(u) {
    let was = this.state.playing && !this.state.recording;
    this.pos = Math.max(0, u);
    if (!was) this.shareTransport('seek');
    if (was) {
      clearInterval(this.timer);
      cancelAnimationFrame(this.raf);
      this.engine.stopAll();
      this.start();
    }
    this.paint();
    // With the Chords panel open, the next chord goes where the playhead is put.
    if (this.state.harmony && !was && !this.state.recording) {
      this.state.chordSel = null;
      this.nextAt(this.pos);
      this.refresh();
    }
  }

  audition(track, p, v = 80) {
    if (this.state.playing || !track?.notes) return;
    let e = this.audio();
    e.note(track, p, e.ctx.currentTime + 0.005, v, 0.25);
  }

  /* Recording: notes from the computer keyboard, on-screen keys or MIDI, or sound from the microphone */

  async record() {
    let track = this.track;
    if (!track || track.type === 'video') return this.say('Pick an instrument or audio track to record into.');
    this.halt();
    await this.soundsReady();
    if (track.type === 'audio') {
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (err) { return this.say('Allow microphone access to record sound.'); }
      let at = this.pos, chunks = [], rec = new MediaRecorder(stream);
      rec.ondataavailable = e => chunks.push(e.data);
      rec.onstop = async () => {
        for (let t of stream.getTracks()) t.stop();
        await this.importFile(new File(chunks, `Take ${track.clips.length + 1}`, { type: rec.mimeType }), track.id, at);
        d.update();
      };
      this.recorder = rec;
    } else {
      this.say('Recording. Play with the letter keys from Z to K, the piano keys or a MIDI keyboard.');
      this.listenToMidi();
    }
    this.state.recording = true;
    this.start();
    this.recorder?.start();
  }

  finishRecording() {
    if (!this.state.recording) return;
    for (let p of [...this.held.keys()]) this.noteOff(p);
    this.state.recording = false;
    this.recorder?.stop();
    this.recorder = null;
    this.commit();
  }

  held = new Map();

  // place: write the note when it's let go, even when not recording (Shift + a letter key).
  noteOn(p, v = 85, place = false) {
    if (this.held.has(p) || !this.track?.notes) return;
    let e = this.audio();
    if (this.track.inst && !SoundFont.ready(this.track.inst)) this.soundsReady();
    this.held.set(p, { voice: e.note(this.track, p, e.ctx.currentTime, v), u: this.pos, v, track: this.track.id, place });
    this.shareTransport('on', this.pos, undefined, { track: this.track.id, p, v });
  }

  noteOff(p) {
    let h = this.held.get(p);
    if (!h) return;
    this.held.delete(p);
    h.voice.release(this.engine.ctx.currentTime);
    this.shareTransport('off', this.pos, undefined, { track: h.track, p });
    let track = this.song.tracks.find(t => t.id === h.track);
    if (!track || !(this.state.recording || h.place)) return;
    let s = Math.round(h.u / this.snap) * this.snap, end = Math.round(this.pos / this.snap) * this.snap, len = Math.max(this.snap, end - s);
    G.add(this.song, track, { p, s, d: len, v: h.v });
    if (h.place) {
      this.placedEnd = Math.max(this.placedEnd || 0, s + len);
      if (![...this.held.values()].some(x => x.place)) {
        // The playhead waits right after what was just written, ready for the next note.
        if (this.stepping) {
          this.stopStepping();
          this.pos = this.placedEnd;
          this.shareTransport('seek');
          this.reveal(this.pos);
        }
        this.placedEnd = 0;
        this.commit();
        this.paint();
      }
    }
    this.refresh();
    d.update();
  }

  /* The letter keys (see KEY_ROWS) */

  keysHeld = new Map(); // Key code → the pitch it started

  // Middle C, moved by the octave keys: C itself, or the nearest note of the key above it.
  keysRef() {
    let c = 60 + 12 * this.state.keysOct;
    while (!M.inScale(c, this.song.key)) c++;
    return c;
  }

  keyPitch(code) {
    let row = KEY_ROWS.findIndex(r => r.includes(code));
    if (row < 0) return null;
    let i = KEY_ROWS[row].indexOf(code);
    // Drum tracks: the home row plays the kit from the kick up, and Q the crash.
    if (this.track?.type === 'drums') return Object.keys(DRUMS).map(Number)[i + 8 * (row - 1)] ?? null;
    return M.stepInScale(this.keysRef() + 12 * (row - 1), this.song.key, i - 4);
  }

  // place: write the note at the playhead. When stopped, the playhead runs at the song's tempo until the keys are let go.
  keyDown(code, place) {
    let p = this.keyPitch(code);
    if (p == null || this.keysHeld.has(code) || !this.track?.notes) return null;
    this.keysHeld.set(code, p);
    this.showPitch(p);
    if (place && !this.state.playing) this.step();
    this.noteOn(p, 85, place);
    return p;
  }

  // Scrolls the note editor to notes just added, if they're out of sight: to their bar, then just enough to fit their pitches.
  showNotes(ns) {
    let { view } = this.state, s0 = Math.min(...ns.map(n => n.s)), ps = ns.map(n => n.p), hi = Math.max(...ps), lo = Math.min(...ps);
    if (!ns.some(n => n.s >= this.view0 && n.s < this.view0 + this.viewLen)) this.reveal(s0);
    if (hi <= view.top && lo > view.top - ROWS) return;
    let top = hi - lo > ROWS - 3 ? hi : view.top < hi ? Math.min(hi + 2, lo + ROWS - 1) : Math.max(lo + ROWS - 3, hi);
    view.top = clamp(top, ROWS + 11, 119);
  }

  // Scrolls the note editor just enough to show a pitch being played.
  showPitch(p) {
    let { view } = this.state, top = view.top;
    if (p > view.top - 2) top = p + 2;
    else if (p < view.top - ROWS + 3) top = p + ROWS - 3;
    top = clamp(top, ROWS + 11, 119);
    if (top === view.top) return;
    view.top = top;
    this.refresh();
    d.update();
  }

  keyUp(code) {
    let p = this.keysHeld.get(code);
    if (p == null) return;
    this.keysHeld.delete(code);
    if (![...this.keysHeld.values()].includes(p)) this.noteOff(p);
  }

  releaseKeys() {
    for (let code of [...this.keysHeld.keys()]) this.keyUp(code);
  }

  step() {
    if (this.stepping) return;
    this.pos = this.playheadSnapped();
    this.stepping = { u: this.pos, t: performance.now() };
    let frame = () => {
      if (!this.stepping) return;
      this.pos = this.stepping.u + ((performance.now() - this.stepping.t) / 1000) * this.rate;
      let { view } = this.state;
      if (Math.floor(this.pos / this.bar) >= view.bar + view.bars) {
        this.reveal(this.pos);
        this.refresh();
        d.update();
      } else this.paint();
      this.stepRaf = requestAnimationFrame(frame);
    };
    frame();
  }

  // Wherever the playhead was run to, it's where it is for everyone in a live session too.
  stopStepping() {
    cancelAnimationFrame(this.stepRaf);
    if (this.stepping && !this.state.playing) this.shareTransport('seek');
    this.stepping = null;
  }

  async listenToMidi() {
    if (this.midi || !navigator.requestMIDIAccess) return;
    try { this.midi = await navigator.requestMIDIAccess(); } catch (err) { return; }
    let wire = () => {
      for (let input of this.midi.inputs.values()) {
        input.onmidimessage = e => {
          let [kind, p, v] = e.data;
          if ((kind & 0xf0) === 0x90 && v) this.noteOn(p, Math.round((v / 127) * 100));
          else if ((kind & 0xf0) === 0x80 || (kind & 0xf0) === 0x90) this.noteOff(p);
        };
      }
    };
    wire();
    this.midi.onstatechange = wire;
  }

  /* Media */

  clip() {
    return this.track?.clips?.find(c => c.id === this.clipId);
  }

  async importFile(file, trackId, at) {
    let kind = file.type.split('/')[0];
    if (kind !== 'audio' && kind !== 'video') return this.say(`${file.name} isn't audio or video.`);
    let id = crypto.randomUUID(), ready;
    this.say(`Adding ${file.name}…`);
    d.update();
    try {
      ready = await Media.prepare(file, this.audio().ctx);
    } catch (err) {
      console.error(err);
      return this.say(`Couldn't open ${file.name}. ${err.message}.`);
    }
    if (!isFinite(ready.secs)) ready.secs = ready.buffer?.duration || 1;
    this.media.set(id, ready);
    let track = this.song.tracks.find(t => t.id === trackId && t.type === kind);
    track ||= newTrack(this.song, kind, kind === 'audio' ? 'Audio' : 'Video');
    let clip = { id: G.newId(), media: id, name: file.name, s: Math.max(0, Math.round(at)), secs: ready.secs };
    track.clips.push(clip);
    this.state.trackId = track.id;
    this.select([], null);
    this.clipId = clip.id;
    this.state.message = '';
    this.commit();
    try { await Media.save(id, file); } catch (err) { this.say(`${file.name} is too big to keep, so it'll be gone after a reload.`); }
  }

  async restoreMedia() {
    for (let t of this.song.tracks) {
      for (let c of t.clips || []) {
        if (this.media.has(c.media)) continue;
        try {
          let blob = await Media.load(c.media);
          if (blob) this.media.set(c.media, await Media.prepare(blob, (this.engine ||= new Engine(new AudioContext())).ctx));
          // A peer gets the session's recordings and videos from the master, once.
          else if (this.isPeer && !this.asked.has(c.media)) {
            this.asked.add(c.media);
            this.session.askMedia(c.media);
          }
        } catch (err) { console.error('Could not restore', c.name, err); }
      }
    }
    this.refresh();
    d.update();
  }

  openSong(song) {
    if (!Array.isArray(song?.tracks) || !Array.isArray(song.patterns || song.groups) || !song.key) throw new Error("That isn't a Sin song");
    this.halt();
    this.pos = 0;
    this.state.view.bar = 0;
    this.state.song = upgrade(song);
    this.setPicked([]);
    this.forgetChords();
    this.state.trackId = song.tracks[0]?.id;
    this.select([], null);
    this.frame();
    this.commit();
    this.restoreMedia();
  }

  // The song as a WAV, MP3 or OGG file (see lib/encode.js): all of it, or just the tracks with the given ids.
  // range: { a, b } in ticks, to render only that stretch, trimmed to where its sound dies away.
  // progress(x), if given, hears how far along it is, from 0 to 1.
  async renderFile(only, format = 'wav', range = null, progress = () => {}) {
    let squeezed = !!FORMATS[format]?.wasm, share = squeezed ? 0.8 : 1;
    let buffer = await this.render(only, range, x => progress(x * share));
    if (range) buffer = this.trim(buffer, (range.b - range.a) / this.rate);
    return encode(buffer, format, x => progress(share + x * (1 - share)));
  }

  async render(only, range = null, progress = () => {}) {
    await this.soundsReady();
    let a = range?.a ?? 0, b = range?.b ?? this.end;
    let t0 = SETTLE + 0.05; // The limiter has to settle first (see Engine). That part is cut off at the end.
    let len = SETTLE + (b - a) / this.rate + 2.5;
    let ctx = new OfflineAudioContext(2, Math.ceil(len * 44100), 44100), engine = new Engine(ctx);
    let solo = this.song.tracks.some(t => t.solo);
    engine.sync(this.song);
    for (let t of this.song.tracks) {
      let silent = only ? !only.includes(t.id) : t.mute || (solo && !t.solo), gain = engine.bus(t.id).in.gain;
      gain.cancelScheduledValues(0);
      gain.value = silent ? 0 : t.vol ** 2 * 1.4;
    }
    if (a > 0) this.joinClips(engine, a, t0);
    // Notes are added a second at a time: having them all waiting from the start makes long songs very slow to render.
    let step = r => this.schedule(engine, a + r * this.rate, Math.min(b, a + (r + 1) * this.rate), t0 + r);
    if (ctx.suspend) {
      step(0);
      for (let r = 1; r < len; r++) ctx.suspend(r - 0.5).then(() => { step(r); progress(r / len); return ctx.resume(); });
    } else this.schedule(engine, a, b, t0);
    let full = await ctx.startRendering(), skip = Math.round(SETTLE * full.sampleRate);
    let out = new AudioBuffer({ numberOfChannels: 2, length: full.length - skip, sampleRate: full.sampleRate });
    for (let ch = 0; ch < 2; ch++) out.copyToChannel(full.getChannelData(ch).subarray(skip), ch);
    progress(1);
    return out;
  }

  // Cuts a rendered stretch down to its sound: from where its notes start to where its last echo fades, but never shorter than secs.
  trim(buffer, secs) {
    let rate = buffer.sampleRate, from = Math.round(0.05 * rate), chans = [0, 1].map(i => buffer.getChannelData(i));
    let end = Math.min(buffer.length, from + Math.round(secs * rate));
    for (let i = buffer.length - 1; i > end; i--) {
      if (Math.abs(chans[0][i]) > 1e-4 || Math.abs(chans[1][i]) > 1e-4) { end = Math.min(buffer.length, i + Math.round(0.01 * rate)); break; }
    }
    let out = new AudioBuffer({ length: end - from, numberOfChannels: 2, sampleRate: rate }), fade = Math.min(out.length, Math.round(0.005 * rate));
    chans.forEach((c, i) => {
      let part = c.slice(from, end);
      for (let k = 0; k < fade; k++) part[part.length - 1 - k] *= k / fade;
      out.copyToChannel(part, i);
    });
    return out;
  }

  // Shows a progress box while work runs. work(progress) calls progress(x, detail) with x from 0 to 1.
  async withProgress(title, work) {
    let shown = -1;
    let progress = (x, detail) => {
      let n = Math.round(clamp(x, 0, 1) * 100);
      if (n === shown && detail === undefined) return;
      shown = n;
      this.state.progress = { title, n, detail: detail ?? this.state.progress?.detail ?? '', bar: `w-[${n}%]` };
      d.update();
    };
    progress(0, '');
    try { return await work(progress); } finally { this.state.progress = null; d.update(); }
  }

  // Sections with everything that starts in them, on every track. The space they took stays, so nothing else moves.
  deleteSections(list) {
    let { song } = this, count = () => song.tracks.reduce((n, t) => n + (t.notes || []).length + (t.clips || []).length, 0), n = count();
    for (let s of list) G.removeStretch(song, s.a, s.b);
    song.sections = song.sections.filter(s => !list.includes(s));
    this.setPicked(this.state.sectionIds.filter(id => song.sections.some(s => s.id === id)));
    return n - count();
  }

  pickedSections() {
    return (this.song.sections || []).filter(s => this.state.sectionIds.includes(s.id)).sort((x, y) => x.a - y.a);
  }

  setPicked(ids) {
    this.state.sectionIds = ids;
    this.state.sectionId = ids.length === 1 ? ids[0] : 0;
    this.state.sectionName = this.song.sections.find(s => s.id === this.state.sectionId)?.name || '';
  }

  // One picked section as its own file. Several, or all of them if none is picked, as a ZIP.
  async exportPicked(format = 'wav', only = null, progress = () => {}) {
    let picked = this.pickedSections(), [s] = picked;
    if (picked.length === 1) return { blob: await this.renderFile(only, format, s, progress), name: `${snake(s.name) || 'section'}.${format}` };
    return { blob: await this.sectionsZip(format, only, picked.length ? picked : this.song.sections, progress), name: `${this.song.name || 'Song'} sections.zip` };
  }

  // Each labeled section as its own audio file, all in one ZIP named after the labels in snake_case.
  async sectionsZip(format = 'wav', only = null, list = this.song.sections, progress = () => {}) {
    let files = [], used = new Set(), sorted = [...list].sort((x, y) => x.a - y.a);
    for (let [i, s] of sorted.entries()) {
      let base = snake(s.name) || 'section', name = base;
      for (let k = 2; used.has(name); k++) name = `${base}_${k}`;
      used.add(name);
      progress(i / sorted.length, `${i + 1} of ${sorted.length}: ${s.name}`);
      let blob = await this.renderFile(only, format, s, x => progress((i + x) / sorted.length));
      files.push({ name: `${name}.${format}`, blob });
    }
    progress(1, 'Packing the ZIP');
    return zip(files);
  }

  // many: several files, as an array
  pick(accept, many = false) {
    return new Promise(resolve => {
      let input = Object.assign(document.createElement('input'), { type: 'file', accept, multiple: !!many });
      input.onchange = () => resolve(many ? [...input.files] : input.files[0]);
      input.click();
    });
  }

  download(blob, name) {
    let a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  /* Pointer work */

  // Follows the pointer until it's released. move(ev) returns true if it changed anything.
  drag(ev, move, up) {
    document.activeElement?.blur?.();
    let x0 = ev.clientX, y0 = ev.clientY, moved = false, last = null, queued = false;
    this.dragging = true;
    let run = () => {
      queued = false;
      if (last) { move?.(last); last = null; d.update(); }
    };
    let onMove = e => {
      if (!moved && Math.hypot(e.clientX - x0, e.clientY - y0) < 4) return;
      moved = true;
      last = e;
      if (!queued) { queued = true; requestAnimationFrame(run); }
    };
    let onUp = e => {
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerup', onUp);
      removeEventListener('pointercancel', onUp);
      run();
      this.dragging = false;
      up?.(moved, e);
      d.update();
    };
    addEventListener('pointermove', onMove);
    addEventListener('pointerup', onUp);
    addEventListener('pointercancel', onUp);
  }

  // Re-applies an edit from the starting point on every move, so a drag is one edit.
  redo(base, fn) {
    this.state.song = JSON.parse(base);
    fn(this.state.song);
    G.sync(this.state.song);
    this.refresh();
  }

  at(ev, id = 'notes') {
    let r = document.getElementById(id).getBoundingClientRect();
    return {
      u: this.view0 + ((ev.clientX - r.left) / r.width) * this.viewLen,
      p: this.state.view.top - Math.floor(((ev.clientY - r.top) / r.height) * ROWS),
      px: r.width / this.viewLen, r,
    };
  }

  // Typing a voice note's words (lyricDone puts them on it)
  editLyric(n) {
    this.state.lyric = { id: n.id, text: n.ly?.w ?? '' };
    this.refresh();
  }

  // The words typed for note id, put on it: several syllables ("Bub-ble gum", "_" for words on one note) go on it and
  // the notes after it, one each, as lyrics.set does; nothing takes its words off. step: 1 or -1 goes on to type the
  // next or the last note's words.
  lyricDone(id, step) {
    let ed = this.state.lyric;
    if (!ed || ed.id !== id) return;
    this.state.lyric = null;
    let track = this.track, line = singLine(track), at = line.findIndex(n => n.id === id), byId = new Map(track.notes.map(n => [n.id, n]));
    let note = byId.get(id);
    if (!note) return this.refresh();
    let syl = ed.text.trim().split(/\s+/).filter(Boolean).flatMap(w => w.split(/(?<=-)/).filter(Boolean)).map(w => w.replace(/_/g, ' '));
    let targets = at < 0 ? [note] : line.slice(at, at + Math.max(1, syl.length)).map(n => byId.get(n.id));
    let changed = false;
    // (on linked copies of the notes too)
    if (!syl.length) changed = G.setLyric(this.song, note.id, undefined);
    else syl.slice(0, targets.length).forEach((w, i) => {
      let n = targets[i], ly = cleanLyric({ w, ...(n.ly?.w === w && n.ly?.ph ? { ph: n.ly.ph } : {}) });
      if (G.setLyric(this.song, n.id, ly)) changed = true;
    });
    if (syl.length > targets.length) this.say(`${syl.length - targets.length} syllable${syl.length - targets.length === 1 ? '' : 's'} had no note left to go on.`);
    if (changed) this.commit();
    let next = at < 0 || !step ? null : line[step > 0 ? at + Math.max(1, Math.min(syl.length, targets.length)) : at - 1];
    if (next) this.editLyric(byId.get(next.id));
    else this.refresh();
  }

  hit(u, p) {
    let under = this.track.notes.filter(n => n.p === p && n.s <= u && u < n.s + n.d);
    return under.find(n => this.sel.has(n.id)) || under.at(-1);
  }

  dragNotes(ev, pitch = true) {
    let base = JSON.stringify(this.song), from = this.at(ev), sel = new Set(this.sel), was = '', key = this.song.key;
    let lead = this.song.tracks.flatMap(t => t.notes || []).find(n => sel.has(n.id));
    this.drag(ev, e => {
      let now = this.at(e), du = Math.round((now.u - from.u) / this.snap) * this.snap, dp = pitch ? now.p - from.p : 0;
      if (was === du + ',' + dp) return;
      let pitchChanged = was.split(',')[1] !== String(dp);
      was = du + ',' + dp;
      this.redo(base, song => {
        G.moveInTime(song, sel, du);
        if (dp) G.transpose(song, sel, p => this.state.scaleOnly && keyed(this.track) ? this.scaleShift(p, dp, key) : p + dp);
      });
      if (dp && pitchChanged && lead) this.audition(this.track, lead.p + dp);
    }, moved => { if (moved) this.commit('user', this.state.scaleOnly && keyed(this.track) ? {} : { pitch: 'semis' }); });
  }

  // Moves by about dp semitones, landing in the key if it started there.
  scaleShift(p, dp, key) {
    return M.inScale(p, key) ? M.snapToScale(p + dp, key) : p + dp;
  }

  dragLength(ev, base, sel) {
    let from = this.at(ev), was = 0;
    this.drag(ev, e => {
      let dd = Math.round((this.at(e).u - from.u) / this.snap) * this.snap;
      if (dd === was) return;
      was = dd;
      this.redo(base, song => G.resize(song, sel, dd));
    }, () => this.commit());
  }

  drawAt(ev, from) {
    let track = this.track, { key } = this.song;
    let p = this.state.scaleOnly && keyed(track) ? M.snapToScale(from.p, key) : from.p;
    let s = Math.max(0, Math.floor(from.u / this.snap) * this.snap);
    let n = G.add(this.song, track, { p, s, d: this.snap }, this.focus);
    this.sel = new Set([n.id]);
    if (this.focus && !n.m.length) this.focus = null;
    this.audition(track, p);
    this.refresh();
    return n;
  }

  // Runs an edit on the selected notes, then saves.
  edit(fn) {
    if (!this.sel.size) return;
    fn(this.song, this.sel);
    this.commit();
  }

  copySelected() {
    let ns = this.track?.notes?.filter(n => this.sel.has(n.id)) || [];
    if (!ns.length) return false;
    let s0 = Math.min(...ns.map(n => n.s));
    this.clipboard = ns.map(({ p, s, d, v }) => ({ p, s: s - s0, d, v }));
    return true;
  }

  pasteAt(u) {
    if (!this.clipboard || !this.track?.notes) return;
    let ns = this.clipboard.map(n => G.add(this.song, this.track, { ...n, s: n.s + u }));
    this.select(ns.map(n => n.id), null);
    this.reveal(u);
    this.commit();
  }

  // at: in ticks, or left out to find a free place.
  copySection(s, at, name) {
    let { song, bar } = this, len = s.b - s.a;
    let taken = (a, b) => song.tracks.some(t => (t.notes || []).some(n => n.s < b && n.s + n.d > a && !(n.s < s.b && n.s >= s.a)) || (t.clips || []).some(c => c.s < b && c.s + c.secs * this.rate > a)) || song.sections.some(x => x !== s && x.a < b && x.b > a);
    if (at === undefined) at = !taken(s.b, s.b + len) ? s.b : Math.ceil(Math.max(this.end, ...song.sections.map(x => x.b)) / bar) * bar;
    else if (at < s.b && at + len > s.a || taken(at, at + len)) throw new Error("There's already something there");
    G.copyStretch(song, s.a, s.b, at, s.name);
    let base = s.name.replace(/ \d+$/, ''), names = song.sections.map(x => x.name), i = 2;
    while (names.includes(`${base} ${i}`)) i++;
    let made = { id: G.newId(), name: name || `${base} ${i}`, a: at, b: at + len };
    song.sections.push(made);
    return made;
  }

  playheadSnapped() {
    return Math.round(this.pos / this.snap) * this.snap;
  }

  onKey = ev => {
    if (this.state.askName) return;
    if (ev.target.closest?.('input:not([type=checkbox]), select, textarea, dialog')) return;
    let a = this.actions, k = ev.key.toLowerCase(), mod = ev.ctrlKey || ev.metaKey;
    let run = (name, ...args) => { ev.preventDefault(); post('app.' + name, ...args); };
    if (!mod && !ev.altKey && this.track?.notes && KEY_ROWS.some(r => r.includes(ev.code))) {
      ev.preventDefault();
      if (!ev.repeat) this.keyDown(ev.code, ev.shiftKey);
      return;
    }
    if (mod) {
      if (k === 'arrowup' || k === 'arrowdown') return run('transpose', (k === 'arrowup' ? 1 : -1) * (ev.shiftKey ? 12 : 1));
      let map = { c: 'copy', x: 'cut', v: 'paste', d: 'duplicate', a: 'selectAll', g: 'pattern', y: 'redo', z: ev.shiftKey ? 'redo' : 'undo' };
      if (map[k]) run(map[k]);
      return;
    }
    if (ev.altKey) return;
    if (k === 'enter' && ev.target.closest?.('button')) return;
    if (k === ' ' && ev.target.matches?.('input:focus-visible')) return;
    if (k === ' ') return run('togglePlay');
    if (ev.target.closest?.('[role=slider]') && k.startsWith('arrow')) return;
    let moves = { arrowleft: ['nudge', -1], arrowright: ['nudge', 1], arrowup: ['keysOctave', 1], arrowdown: ['keysOctave', -1] };
    if (moves[k]) return run(...moves[k]);
    if (k === 'escape' && this.state.eqTrack) return run('closeEq');
    let map = { delete: ['remove'], backspace: ['remove'], escape: ['clear'], home: ['toStart'], 1: ['setTool', 'select'], 2: ['setTool', 'draw'], 3: ['setTool', 'erase'] };
    // Holding Delete down to clear notes mustn't go on to take the picked section too.
    if (ev.repeat && map[k]?.[0] === 'remove') return;
    if (map[k]) run(...map[k]);
  };

  onKeyUp = ev => this.keyUp(ev.code);

  // Keys let go while the page wasn't looking would otherwise sound forever.
  onBlur = () => this.releaseKeys();

  onOutside = ev => {
    if (!this.state.menu || ev.target.closest?.('.menu')) return;
    this.state.menu = '';
    d.update();
  };

  onBridge = () => {
    if (Bridge.status() === 'connected') { MidiOut.sync(this.song); Sung.retry(); Sung.voices().catch(() => {}); }
    else MidiOut.disconnected();
    this.state.bridge = touring || Bridge.isLocal() ? null : Bridge.status();
    d.update();
  };

  // Remembers the last part of the page the user pressed, so a harness can tell what "this" is.
  onTouch = ev => {
    let t = touched(ev.target);
    if (!t) return;
    this.touched = { ...t, at: Date.now() };
    Bridge.emit('touch', t);
  };

  actions = {
    init: () => {
      addEventListener('keydown', this.onKey);
      addEventListener('keyup', this.onKeyUp);
      addEventListener('blur', this.onBlur);
      addEventListener('pointerdown', this.onOutside);
      addEventListener('pointerdown', this.onTouch, true);
      // Not passive, so scrolling the notes doesn't scroll the page.
      document.getElementById('notes')?.addEventListener('wheel', ev => { ev.preventDefault(); post('app.wheel', ev); }, { passive: false });
      // The score is drawn to fit, so it follows the width of the timeline.
      let tl = document.getElementById('tl'), width = tl?.clientWidth;
      this.sizes = new ResizeObserver(() => {
        if (tl.clientWidth === width || !tl.clientWidth) return;
        width = tl.clientWidth;
        this.refresh();
        d.update();
      });
      if (tl) this.sizes.observe(tl);
      this.refresh();
      this.harness ||= harness(this);
      Bridge.onMidi(MidiOut.answer);
      Bridge.onSing(Sung.answer);
      // A phrase sung, or failed: heard from then on, and shown
      // (phrases often come in many at once, as when the bridge has kept a whole song: one redraw for all of them)
      let redraw = null;
      Sung.onChange(() => {
        this.events = null;
        redraw ??= setTimeout(() => { redraw = null; this.refresh(); d.update(); }, 100);
      });
      // The seconds a phrase has been singing for, counting up
      // (every 2 s, never while playing, and never piling up: with the singer taking the CPU, a redraw can take long)
      let ticking = false;
      setInterval(() => {
        if (ticking || !(Sung.busy() || (this.state.install && !this.state.install.hidden)) || this.dragging || this.state.playing) return;
        ticking = true;
        requestAnimationFrame(() => { this.refresh(); d.update(); ticking = false; });
      }, 2000);
      // The song's instruments, before anything plays (Play would wait for them anyway, with the page looking stuck)
      this.soundsReady();
      if (touring) this.tour.init();
      else Bridge.start(this.harness, this.onBridge);
      this.onBridge();
      if (this.song.tracks.some(t => t.clips?.length)) this.restoreMedia();
      // A session link opens the session; a session this browser was hosting before a reload carries on.
      if (!touring && parseLink(location.hash)) this.joinSession(location.hash).catch(err => console.error(err));
      else if (!touring && hosted()) this.hostSession().catch(err => console.error(err));
    },

    quit: () => {
      removeEventListener('keydown', this.onKey);
      removeEventListener('keyup', this.onKeyUp);
      removeEventListener('blur', this.onBlur);
      removeEventListener('pointerdown', this.onOutside);
      removeEventListener('pointerdown', this.onTouch, true);
      this.sizes?.disconnect();
      this.halt();
      this.tour?.quit();
      Bridge.stop();
      this.session?.disconnect();
    },

    // For bound fields: lets the binding store its new value first.
    commit: async () => { await new Promise(r => setTimeout(r)); this.commit(); },
    refresh: () => this.refresh(),
    undo: () => this.travel(this.undos, this.redos),
    redo: () => this.travel(this.redos, this.undos),
    setTool: t => { this.state.tool = t; },
    toggleMenu: m => { this.state.menu = this.state.menu === m ? '' : m; },

    /* Transport */

    goOnWithoutSounds: () => this.skipSounds?.(),

    togglePlay: async () => {
      if (this.state.playing) return this.halt();
      if (this.state.loading) return;
      this.state.loading = true;
      await this.soundsReady();
      this.state.loading = false;
      if (!this.state.playing) this.start();
    },
    stop: () => { let was = this.state.playing; this.halt(); if (!was) this.seek(0); },
    toStart: () => { this.seek(0); this.reveal(0); this.refresh(); },
    keysOctave: by => { this.state.keysOct = clamp(this.state.keysOct + by, -3, 3); this.refresh(); },
    record: () => (this.state.recording ? this.halt() : this.record()),

    toggleLoop: () => {
      let { loop } = this.song, ns = this.track?.notes?.filter(n => this.sel.has(n.id)) || [], b = this.bar;
      loop.on = !loop.on;
      if (loop.on) {
        loop.a = ns.length ? Math.floor(Math.min(...ns.map(n => n.s)) / b) * b : 0;
        loop.b = ns.length ? Math.ceil(Math.max(...ns.map(n => n.s + n.d)) / b) * b : this.end;
      }
      this.commit();
    },

    // Loops the bars the selected notes are in, whatever was looping before.
    loopSelection: () => {
      let ns = this.track?.notes?.filter(n => this.sel.has(n.id)) || [], b = this.bar;
      if (!ns.length) return;
      Object.assign(this.song.loop, { on: true, a: Math.floor(Math.min(...ns.map(n => n.s)) / b) * b, b: Math.ceil(Math.max(...ns.map(n => n.s + n.d)) / b) * b });
      this.commit();
    },

    /* Song files */

    newSong: () => {
      this.halt();
      this.state.menu = '';
      this.pos = 0;
      this.state.view.bar = 0;
      this.select([], null);
      this.state.song = blank();
      this.setPicked([]);
      this.forgetChords();
      this.state.trackId = this.song.tracks[0].id;
      this.frame();
      this.commit();
      this.say('Started a new song. Undo brings the last one back.');
    },

    saveFile: () => {
      this.state.menu = '';
      if (touring) return this.say(OFF);
      this.download(new Blob([JSON.stringify(this.song)], { type: 'application/json' }), `${this.song.name || 'Song'}.sin.json`);
    },

    // The Open song window: the demo songs in songs/ and Load from file…
    openSongs: async () => {
      this.state.menu = '';
      if (touring) return this.say(OFF);
      this.state.songs = { list: null, error: '' };
      this.refresh();
      try {
        let r = await fetch('songs/index.json', { cache: 'no-cache' });
        if (!r.ok) throw new Error(r.status);
        let list = await r.json();
        if (this.state.songs) this.state.songs.list = list;
      } catch (err) {
        if (this.state.songs) Object.assign(this.state.songs, { list: [], error: "The demo songs couldn't be loaded. You can still load a song file." });
      }
      this.refresh();
    },

    closeSongs: () => { this.state.songs = null; this.refresh(); },

    // name: a demo song's name or file, as songs/index.json lists it
    openDemo: async name => {
      if (touring) return this.say(OFF);
      let list = this.state.songs?.list || await fetch('songs/index.json', { cache: 'no-cache' }).then(r => r.json());
      let demo = list.find(x => x.name === name || x.file === name);
      if (!demo) throw new Error(`There's no demo song called ${name}.`);
      let shown = !!this.state.songs; // From the window, a failure is said there; from the harness, it's thrown
      if (shown) { this.state.songs.loading = demo.file; this.refresh(); d.update(); }
      try {
        let r = await fetch(`songs/${encodeURIComponent(demo.file)}`, { cache: 'no-cache' });
        if (!r.ok) throw new Error(`${demo.name} couldn't be downloaded (${r.status}).`);
        this.openSong(await r.json());
        this.state.songs = null;
      } catch (err) {
        if (!shown || !this.state.songs) throw err;
        Object.assign(this.state.songs, { loading: '', error: `${demo.name} couldn't be opened.` });
      }
      this.refresh();
    },

    openFile: async () => {
      this.state.menu = '';
      this.state.songs = null;
      this.refresh();
      if (touring) return this.say(OFF);
      let file = await this.pick('.json');
      if (!file) return;
      let song;
      try { song = JSON.parse(await file.text()); } catch (err) { /* handled below */ }
      try { this.openSong(song); } catch (err) { this.say(`${file.name} isn't a Sin song.`); }
    },

    // format: wav, mp3 or ogg. A song with labeled sections asks first whether to export it whole or by section, and which ones.
    exportSong: async (format = 'wav') => {
      this.state.menu = '';
      if (touring) return this.say(OFF);
      if (this.song.sections?.length) this.state.exportAsk = format;
      else await this.actions.exportAs(format, 'whole');
    },

    // which: whole or sections (the picked ones, or all of them if none is picked).
    exportAs: async (format, which) => {
      this.state.exportAsk = '';
      if (touring) return this.say(OFF);
      let { name } = FORMATS[format], sections = which === 'sections';
      try {
        await this.withProgress(sections ? `Exporting ${this.state.sectionIds.length === 1 ? 'section' : 'sections'} as ${name}` : `Exporting as ${name}`, async progress => {
          if (sections) {
            let { blob, name } = await this.exportPicked(format, null, progress);
            this.download(blob, name);
          } else this.download(await this.renderFile(null, format, null, progress), `${this.song.name || 'Song'}.${format}`);
        });
        this.say('Exported. Check your downloads.');
      } catch (err) {
        console.error(err);
        this.say(`Couldn't export as ${name}. ${err.message}.`);
      }
    },

    // The Bridge menu
    toggleBridge: () => Bridge.toggle(),

    /* Live sessions */

    startSession: () => this.hostSession().catch(() => {}),
    toggleMic: () => this.setMic(!this.session?.mic).catch(() => {}),
    // Host: lets someone speak in the session, or mutes them
    setSpeak: (id, allow) => {
      let s = this.session, who = s?.people.find(x => x.id === id);
      if (!who || !s.setSpeak(id, allow)) return;
      this.say(allow ? `${who.label} can speak now.` : `${who.label} is muted for everyone.`);
    },
    // A new edit link: the old one stops working, and those who joined with it can only listen until they get the new one.
    newEditLink: async () => {
      if (this.session?.role !== 'master') return;
      await this.session.rekey();
      this.refreshSession();
      this.say('A new edit link is ready, and the old one no longer works. Copy it to share it.');
    },
    removePerson: async id => {
      let s = this.session, who = s?.people.find(x => x.id === id);
      if (s?.role !== 'master' || !who || !(await s.kick(id))) return;
      this.dropKeys();
      this.refreshSession();
      this.say(`${who.label} is out of the session.${who.rw ? ' Make a new edit link to keep them from coming back to edit.' : ''}`);
    },
    submitName: () => {
      let name = this.state.nameDraft.trim().slice(0, 40);
      if (!name || !this.state.askName) return;
      try { store.setItem(NAME, name); } catch (err) { console.warn('Not saved', err); }
      this.state.askName = false;
      this.named?.(name);
    },
    endSession: () => this.leaveSession(),
    copySessionLink: async kind => {
      let link = this.state.session?.links?.[kind];
      if (!link) return;
      try {
        await navigator.clipboard.writeText(link);
        this.say(kind === 'edit' ? 'Copied the link to edit the song with you.' : 'Copied the link to listen along.');
      } catch (err) { this.say("This browser didn't let Sin copy the link. Select it and copy it by hand."); }
      d.update();
    },

    // The tour's bar
    tourGo: () => this.tour.go(),
    tourPause: () => this.tour.pause(),
    tourSkip: () => this.tour.skip(),
    tourRestart: () => this.tour.start(),
    tourNext: () => this.tour.next(),

    cancelExport: () => { this.state.exportAsk = ''; },

    exportWav: () => this.actions.exportSong('wav'),

    /* Sections */

    // Labels the loop, or the playhead's bar if there's no loop, as a new section.
    addSection: () => {
      let { on, a, b } = this.song.loop;
      if (!on || b <= a) [a, b] = [Math.floor(this.pos / this.bar) * this.bar, Math.floor(this.pos / this.bar) * this.bar + this.bar];
      let names = new Set(this.song.sections.map(x => x.name)), n = this.song.sections.length + 1;
      while (names.has(`Section ${n}`)) n++;
      let s = { id: G.newId(), name: `Section ${n}`, a, b };
      this.song.sections.push(s);
      this.commit();
      this.actions.pickSection(s.id);
      requestAnimationFrame(() => document.querySelector('.Sections-name')?.select());
    },

    // 0 picks none. more (Ctrl, Cmd or Shift + click) adds it to the picked ones, or takes it out.
    pickSection: (id, more = false) => {
      let s = this.song.sections.find(x => x.id === id), { sectionIds } = this.state;
      if (more) {
        if (s) this.setPicked(sectionIds.includes(id) ? sectionIds.filter(x => x !== id) : [...sectionIds, id]);
        return this.refresh();
      }
      this.setPicked(s ? [s.id] : []);
      if (s) {
        this.seek(s.a);
        this.reveal(s.a);
      }
      this.refresh();
    },

    // Selects what the current track plays in a section: the notes that start in it, as copying a section counts them.
    selectSection: id => {
      let s = this.song.sections.find(x => x.id === id), ns = (s && this.track?.notes?.filter(n => n.s >= s.a && n.s < s.b)) || [];
      if (!s) return;
      this.select(ns.map(n => n.id), null);
      this.refresh();
      if (!ns.length) this.say(`${this.track?.name || 'This track'} has no notes in ${s.name}.`);
    },

    renameSection: () => {
      let s = this.song.sections.find(x => x.id === this.state.sectionId), name = this.state.sectionName.trim();
      if (!s) return;
      if (name) s.name = name;
      this.state.sectionName = s.name;
      this.commit();
    },

    loopSection: () => {
      let s = this.song.sections.find(x => x.id === this.state.sectionId);
      if (!s) return;
      Object.assign(this.song.loop, { on: true, a: s.a, b: s.b });
      this.commit();
    },

    // Copies the picked section, with everything in it, right after itself if there's room, or else to the end of the song.
    copySection: () => {
      let s = this.song.sections.find(x => x.id === this.state.sectionId);
      if (!s) return;
      let made = this.copySection(s);
      this.commit();
      this.actions.pickSection(made.id);
      this.say(`Copied ${s.name} to bar ${Math.floor(made.a / this.bar) + 1}. Give it its own chords in the chord row, and the fitted parts follow.`);
    },

    // Only the labels: the music stays.
    removeSection: () => {
      let picked = this.pickedSections();
      if (!picked.length) return;
      this.song.sections = this.song.sections.filter(s => !picked.includes(s));
      this.setPicked([]);
      this.commit();
      this.say(`Removed the ${picked.length === 1 ? `label ${picked[0].name}` : `${picked.length} labels`}. The music is still there.`);
    },

    deleteSection: () => {
      let picked = this.pickedSections();
      if (!picked.length) return;
      this.deleteSections(picked);
      this.commit();
      this.say(`Deleted ${picked.length === 1 ? picked[0].name : `${picked.length} sections`} on every track. Undo brings ${picked.length === 1 ? 'it' : 'them'} back.`);
    },

    /* Tracks */

    selectTrack: id => {
      if (id === this.state.trackId) return;
      this.state.trackId = id;
      this.select([], null);
      this.frame();
      this.refresh();
    },

    addTrack: async type => {
      this.state.menu = '';
      let names = { synth: 'Synth', drums: 'Drums', voice: 'Voice', audio: 'Audio', video: 'Video' };
      let t = newTrack(this.song, type, names[type]);
      this.state.trackId = t.id;
      this.select([], null);
      this.frame();
      this.commit();
    },

    removeTrack: () => {
      this.song.tracks = this.song.tracks.filter(t => t !== this.track);
      this.state.trackId = this.song.tracks[0]?.id;
      this.select([], null);
      G.prune(this.song);
      this.frame();
      this.commit();
    },

    // The EQ editor. Every change goes through commit(), so it can be undone and reaches everyone in a live session.
    openEq: id => { this.state.eqTrack = this.state.eqTrack === id ? 0 : id; this.state.eqName = ''; this.state.eqRename = ''; this.refresh(); },
    toggleEqBypass: on => { this.state.eqBypass = typeof on === 'boolean' ? on : !this.state.eqBypass; this.refresh(); return this.state.eqBypass; },
    closeEq: () => { this.state.eqTrack = 0; this.refresh(); },
    eqDown: ev => this.eqDown(ev),
    eqPickName: name => { let x = this.state.v.eqChoices?.find(x => x.name === name); if (x) this.actions.eqPick(x.id); },
    eqPick: value => {
      let t = this.eqTrack, { song } = this;
      if (!t) return;
      let off = t.eq?.off, was = EQ.settings(song, t);
      if (value === 'none') delete t.eq;
      else if (value === 'custom') t.eq = { bands: structuredClone(was) };
      else {
        let p = EQ.all(song).find(x => String(x.id) === String(value));
        if (!p) return;
        t.eq = { preset: p.id };
      }
      if (off && t.eq) t.eq.off = true;
      this.state.eqRename = '';
      this.commit();
    },
    eqPower: () => {
      let t = this.eqTrack;
      if (!t) return;
      if (!t.eq) t.eq = { bands: structuredClone(EQ.FLAT) };
      else if (t.eq.off) delete t.eq.off;
      else t.eq.off = true;
      this.commit();
    },
    eqFlat: () => {
      let x = this.eqEdit();
      if (!x) return;
      Object.assign(x, structuredClone(EQ.FLAT));
      this.commit();
    },
    // Saves what the track plays as a new preset of this song's, and puts the track on it.
    eqSave: (name, id) => {
      let t = id != null ? this.song.tracks.find(x => x.id === id) : this.eqTrack, { song } = this;
      if (!t) return;
      let p = { id: G.newId(), name: EQ.uniqueName(song, name ?? this.state.eqName), bands: structuredClone(EQ.settings(song, t)) };
      song.eqs.push(p);
      t.eq = { preset: p.id, ...(t.eq?.off ? { off: true } : {}) };
      this.state.eqName = '';
      this.commit();
      this.say(`Saved ${p.name}. Pick it in any track's EQ.`);
      return p;
    },
    // A built-in preset back to how it came, on every track that uses it.
    eqReset: id => {
      let { song } = this, p = EQ.factory(id ?? this.eqTrack?.eq?.preset);
      if (!p) return;
      song.eqs = song.eqs.filter(x => x.id !== p.id);
      this.commit();
      this.say(`${p.name} is back to how it came.`);
    },
    // The track keeps how its preset sounds, as its own settings, and changes stop reaching other tracks.
    eqDetach: () => {
      let t = this.eqTrack;
      if (!t?.eq || t.eq.preset == null) return;
      t.eq = { bands: structuredClone(EQ.settings(this.song, t)), ...(t.eq.off ? { off: true } : {}) };
      this.commit();
    },
    eqRenamePreset: (name, id) => {
      let { song } = this, p = song.eqs.find(x => x.id === (id ?? this.eqTrack?.eq?.preset));
      if (!p || EQ.factory(p.id)) return;
      p.name = EQ.uniqueName(song, name ?? this.state.eqRename, p.id);
      this.state.eqRename = '';
      this.commit();
    },
    // Tracks using a preset that's removed keep how it sounded, as their own settings.
    eqRemovePreset: id => {
      let { song } = this, p = song.eqs.find(x => x.id === (id ?? this.eqTrack?.eq?.preset));
      if (!p || EQ.factory(p.id)) return;
      for (let t of EQ.usedBy(song, p.id)) t.eq = { bands: EQ.tidy(p.bands), ...(t.eq.off ? { off: true } : {}) };
      song.eqs = song.eqs.filter(x => x !== p);
      this.commit();
      this.say(`Removed ${p.name}. Tracks that used it sound the same, with settings of their own.`);
    },

    // A voice track's singer, mode or RVC voice, from the Singing panel's selects (state.voiceForm)
    setVoice: field => {
      let t = this.track;
      if (t?.type !== 'voice') return;
      let v = { ...cleanVoice(t.voice), [field]: this.state.voiceForm[field] };
      if (field === 'singer') v.mode = '';
      t.voice = cleanVoice(v);
      this.commit();
    },
    toggleVoices: () => {
      this.state.voicesOpen = !this.state.voicesOpen;
      if (this.state.voicesOpen) Sung.voices().catch(err => this.say(err.message));
      this.refresh();
    },
    // A voice from the catalog (id), or the user's own, from a link or files (how: 'url' or 'file'). Several files (as
    // Amitaro's styles, one zip each) are installed one after another.
    installVoice: async (id, how) => {
      let c = id && Sung.known.catalog.find(x => x.id === id), agree = false, files = [null];
      if (c?.manual || how === 'file') {
        files = await this.pick('.zip,.oudep,.pth,.onnx', true);
        if (!files?.length) return;
      }
      if (!c?.ships) {
        let what = c ? `${c.name}\n\n${c.terms}` : 'A voice that isn\'t in Sin\'s catalog: its terms are whatever its makers set, and it may be someone\'s voice used without their consent.';
        if (!confirm(`${what}\n\nInstall it on this computer, keeping to its terms on your own responsibility?`)) return;
        agree = true;
      }
      let url = how === 'url' ? this.state.voiceUrl.trim() : undefined;
      if (how === 'url' && !/^https:\/\//.test(url || '')) return this.say('A voice’s link starts with https://');
      let job = (this.state.install = { what: '', stage: 'Starting', since: Date.now(), done: null, error: null, hidden: false }), names = [], failed = [];
      let onStage = stage => { if (this.state.install === job && stage !== job.stage) { job.stage = stage; job.since = Date.now(); this.refresh(); d.update(); } };
      for (let [i, file] of files.entries()) {
        Object.assign(job, { what: `${files.length > 1 ? `${i + 1} of ${files.length}: ` : ''}${file?.name || c?.name || url}`, stage: file ? 'Sending the file' : 'Starting', since: Date.now() });
        this.refresh(); d.update();
        try {
          let out = await Sung.install({ catalog: c?.id, url, file, agree, onStage });
          names.push(...out.singers, ...out.rvc);
        } catch (err) { failed.push(`${file?.name || c?.name || url}: ${err.message}`); }
      }
      if (names.length) job.done = `Installed ${names.join(', ')}. ${c?.credit ? 'Credit: ' + c.credit : 'Credit it as its makers ask.'}`;
      if (failed.length) job.error = `${names.length ? job.done + ' ' : ''}Couldn't install ${failed.join('; ')}`;
      this.say(job.error || job.done);
      if (how === 'url' && names.length) this.state.voiceUrl = '';
      // (a window hidden while it went is done with)
      if (this.state.install === job && job.hidden) this.state.install = null;
      this.refresh();
    },
    // The install window: hidden, it keeps going (the Voices list says how); once done, closed
    closeInstall: () => {
      let job = this.state.install;
      if (!job) return;
      if (job.done || job.error) this.state.install = null;
      else job.hidden = true;
      this.refresh();
    },
    removeVoice: async id => {
      let c = Sung.known.catalog.find(x => x.id === id), names = c?.kind === 'rvc' ? Sung.known.rvc.filter(x => x.from === id).map(x => x.name) : [id];
      if (!confirm(`Remove ${c?.name || id} from this computer? Tracks singing with it stop until it's installed again.`)) return;
      try { for (let n of names) await Sung.remove(n); this.say(`Removed ${c?.name || id}.`); } catch (err) { this.say(err.message); }
      this.refresh();
    },
    // Sketching a voice track: its notes play on its stand-in and nothing is sung, until it's toggled back
    // (back from sketching, what changed is sung)
    toggleSketch: (id = this.track?.id) => {
      let t = this.song.tracks.find(t => t.id === id);
      if (t?.type !== 'voice') return;
      t.voice = cleanVoice({ ...t.voice, sketch: !cleanVoice(t.voice).sketch });
      this.commit();
      if (t.voice.sketch) return this.say(`Sketching ${t.name}: its notes play on an instrument while you write.`);
      // (once the bridge has said which phrases it has kept)
      setTimeout(() => { let n = Sung.sing(this.song, this.rate, t); this.say(n ? `Singing ${plural(n, 'phrase')} of ${t.name}.` : `${t.name} is sung.`); this.refresh(); }, 1500);
    },
    // Sings what changed on a voice track since it was sung (the dirty phrases, which play on the stand-in till then)
    stopSinging: () => {
      let n = Sung.stop(this.song, this.rate, [...this.sel].filter(id => Sung.want(this.song, this.rate).some(ph => ph.state === 'singing' && ph.ids.includes(id))));
      this.say(n ? `Stopped ${plural(n, 'phrase')}: they play on the stand-in until they're sung.` : 'Nothing was being sung.');
      this.refresh();
    },
    singNow: (id = this.track?.id) => {
      let t = this.song.tracks.find(t => t.id === id);
      if (t?.type === 'voice') Sung.sing(this.song, this.rate, t, t === this.track ? [...this.sel] : []);
      this.refresh();
    },
    // The words of the first selected note of a voice track, typed in place
    editSelectedLyric: () => {
      let n = singLine(this.track).find(n => this.sel.has(n.id)) || this.track.notes.find(n => this.sel.has(n.id));
      if (n) this.editLyric(n);
    },
    lyricKey: (ev, id) => {
      if (ev.key === 'Enter') { ev.preventDefault(); this.lyricDone(id, 0); }
      else if (ev.key === 'Escape') { ev.preventDefault(); this.state.lyric = null; this.refresh(); }
      else if (ev.key === 'Tab') { ev.preventDefault(); this.lyricDone(id, ev.shiftKey ? -1 : 1); }
    },
    lyricBlur: id => this.lyricDone(id, 0),
    toggleMute: id => { let t = this.song.tracks.find(t => t.id === id); t.mute = !t.mute; this.commit(); },
    toggleSolo: id => { let t = this.song.tracks.find(t => t.id === id); t.solo = !t.solo; this.commit(); },

    importMedia: async id => {
      let track = this.song.tracks.find(t => t.id === id);
      let file = await this.pick(track.type + '/*');
      if (file) await this.importFile(file, id, this.playheadSnapped());
    },

    drop: async (ev, id) => {
      ev.preventDefault();
      let files = [...ev.dataTransfer.files], u = this.arrAt(ev);
      for (let f of files) await this.importFile(f, id, Math.round(u / this.snap) * this.snap);
    },

    arrDown: ev => {
      let go = e => {
        this.seek(Math.round(this.arrAt(e) / this.snap) * this.snap);
        this.state.view.bar = clamp(Math.floor(this.pos / this.bar / this.state.view.bars) * this.state.view.bars, 0, 999);
        this.refresh();
      };
      go(ev);
      this.drag(ev, go);
    },

    laneDown: (ev, id) => {
      this.actions.selectTrack(id);
      let u = this.arrAt(ev), track = this.track, base = JSON.stringify(this.song), was = 0;
      let clip = track.clips?.find(c => c.s <= u && u < c.s + c.secs * this.rate);
      let copy = track.notes && G.copies(this.song).filter(c => c.track === id && c.s <= u && u < c.e);
      if (copy?.length) {
        // Overlapping copies are drawn in rows, so pick the one nearest the pointer.
        let r = ev.target.closest('.lane')?.getBoundingClientRect(), pats = [...new Set(G.copies(this.song).filter(c => c.track === id).map(c => c.g))];
        let row = r ? ((ev.clientY - r.top - 6) / 24) * Math.max(3, pats.length) : 0;
        copy = copy.sort((a, b) => Math.abs(pats.indexOf(a.g) + 0.5 - row) - Math.abs(pats.indexOf(b.g) + 0.5 - row))[0];
      } else copy = null;
      if (clip) {
        this.select([], null);
        this.clipId = clip.id;
      } else if (copy) this.selectCopy(copy, ev.ctrlKey || ev.metaKey);
      else {
        this.select([], null);
        if (track.notes) this.reveal(u);
      }
      this.refresh();
      if (!clip && !copy) return;
      let sel = new Set(this.sel);
      this.drag(ev, e => {
        let du = Math.round((this.arrAt(e) - u) / this.snap) * this.snap;
        if (du === was) return;
        was = du;
        this.redo(base, song => {
          if (clip) {
            let c = song.tracks.flatMap(t => t.clips || []).find(c => c.id === clip.id);
            c.s = Math.max(0, c.s + du);
          } else G.moveInTime(song, sel, du);
        });
      }, moved => { if (moved) this.commit(); });
    },

    /* Note editor */

    notesDown: ev => {
      if (ev.button) return;
      let from = this.at(ev), n = this.hit(from.u, from.p), { tool } = this.state;
      if (tool === 'erase') {
        let rub = e => {
          let x = this.at(e), n = this.hit(x.u, x.p);
          if (n) { G.remove(this.song, new Set([n.id])); this.refresh(); }
        };
        rub(ev);
        this.drag(ev, rub, () => this.commit());
        return;
      }
      if (n) {
        if (ev.shiftKey) {
          this.sel.has(n.id) ? this.sel.delete(n.id) : this.sel.add(n.id);
          this.select(this.sel);
          this.refresh();
          return;
        }
        let already = this.sel.has(n.id);
        if (!already) this.select([n.id]);
        this.audition(this.track, n.p, n.v);
        this.refresh();
        if (n.d * from.px > 14 && (n.s + n.d - from.u) * from.px < 6) this.dragLength(ev, JSON.stringify(this.song), new Set(this.sel));
        else this.dragNotes(ev);
        return;
      }
      if (tool === 'draw') {
        let made = this.drawAt(ev, from);
        this.dragLength(ev, JSON.stringify(this.song), new Set([made.id]));
        return;
      }
      let box = document.getElementById('marquee'), keep = ev.shiftKey ? [...this.sel] : [];
      this.drag(ev, e => {
        let l = clamp(Math.min(ev.clientX, e.clientX) - from.r.left, 0, from.r.width), r = clamp(Math.max(ev.clientX, e.clientX) - from.r.left, 0, from.r.width);
        let t = clamp(Math.min(ev.clientY, e.clientY) - from.r.top, 0, from.r.height), b = clamp(Math.max(ev.clientY, e.clientY) - from.r.top, 0, from.r.height);
        Object.assign(box.style, { display: 'block', left: l + 'px', top: t + 'px', width: r - l + 'px', height: b - t + 'px' });
        let to = this.at(e), [u0, u1] = [from.u, to.u].sort((a, b) => a - b), [p0, p1] = [from.p, to.p].sort((a, b) => a - b);
        this.select([...keep, ...this.track.notes.filter(n => n.s < u1 && n.s + n.d > u0 && n.p >= p0 && n.p <= p1).map(n => n.id)]);
        this.refresh();
      }, moved => {
        box.style.display = 'none';
        if (!moved) { this.select(keep, keep.length ? undefined : null); this.refresh(); }
      });
    },

    notesDouble: ev => {
      if (ev.target.closest?.('input')) return;
      let from = this.at(ev), hit = this.hit(from.u, from.p);
      // a voice track's note: its words, typed where they show
      if (hit && this.track.type === 'voice') return this.editLyric(hit);
      if (this.state.tool !== 'select' || hit) return;
      this.drawAt(ev, from);
      this.commit();
    },

    chipDown: ev => this.dragNotes(ev),

    copyDown: (ev, key) => {
      let c = G.copies(this.song).find(c => c.key === key);
      this.selectCopy(c, ev.ctrlKey || ev.metaKey);
      this.refresh();
      this.dragNotes(ev, false);
    },

    rulerDown: ev => {
      let from = this.at(ev).u, grid = this.snap * 2;
      this.drag(ev, e => {
        let [a, b] = [from, this.at(e).u].sort((a, b) => a - b);
        a = Math.floor(a / grid) * grid;
        b = Math.ceil(b / grid) * grid;
        this.select(this.track.notes.filter(n => n.s >= a && n.s < b).map(n => n.id));
        this.refresh();
      }, moved => { if (!moved) this.seek(Math.max(0, Math.round(from / this.snap) * this.snap)); });
    },

    velDown: ev => {
      let x = this.at(ev, 'vels'), near = this.track.notes.map(n => ({ n, dist: Math.abs((n.s - x.u) * x.px + 3) })).filter(o => o.dist < 9).sort((a, b) => a.dist - b.dist);
      if (!near.length) return;
      let s = near[0].n.s, group = near.filter(o => o.n.s === s).map(o => o.n);
      if (!group.some(n => this.sel.has(n.id))) this.select(group.map(n => n.id));
      let set = e => {
        let r = x.r;
        G.setVelocity(this.song, this.sel, clamp(Math.round((1 - (e.clientY - r.top) / r.height) * 100), 5, 100));
        this.refresh();
      };
      set(ev);
      this.drag(ev, set, () => this.commit());
    },

    keyDown: (ev, p) => {
      this.noteOn(p);
      addEventListener('pointerup', () => this.noteOff(p), { once: true });
    },

    wheel: ev => {
      let { view } = this.state;
      this.wheelX = (this.wheelX || 0) + (ev.shiftKey ? ev.deltaY || ev.deltaX : ev.deltaX);
      this.wheelY = (this.wheelY || 0) + (ev.shiftKey ? 0 : ev.deltaY);
      let sx = Math.trunc(this.wheelX / 60), sy = Math.trunc(this.wheelY / 40);
      this.wheelX -= sx * 60;
      this.wheelY -= sy * 40;
      if (ev.ctrlKey || ev.metaKey) { if (sy) this.actions.zoom(sy > 0 ? 2 : 0.5); return; }
      if (!sx && !sy) return;
      view.bar = clamp(view.bar + sx, 0, 999);
      view.top = clamp(view.top - sy, ROWS + 11, 119);
      this.refresh();
    },

    zoom: f => {
      let { view } = this.state;
      view.bars = clamp(view.bars * f, 2, 16);
      this.refresh();
    },

    /* Counterpoint */

    toggleCounterpoint: on => {
      let { state } = this, aside = document.getElementById('insp');
      state.counter = on ?? !state.counter;
      if (state.counter) {
        state.harmony = false;
        if (aside) aside.scrollTop = 0;
      }
      this.refresh();
    },
    cpChanged: async () => {
      await new Promise(r => setTimeout(r));
      let { cp } = this.state;
      if (cp.voices === '2' && cp.place === 'middle') cp.place = 'low';
      this.refresh();
    },
    // again: takes the place of the last one, against the same melody, with the settings as they are now
    writeCounterpoint: async (again = false) => {
      let { state } = this, { cp } = state, last = this.written;
      if (state.cpBusy || (!again && !this.state.v.cpReady)) return;
      state.cpBusy = true;
      this.refresh();
      d.update();
      await new Promise(r => requestAnimationFrame(() => setTimeout(r)));
      let before = JSON.stringify(this.song);
      try {
        let cantus = again ? (() => { let ids = new Set(last.cantus), t = this.song.tracks.find(t => t.notes?.some(n => ids.has(n.id))); return t && { track: t, notes: t.notes.filter(n => ids.has(n.id)) }; })() : cp.cantus === 'random' ? null : this.cantusFor(cp.cantus);
        if (again && !cantus) throw new Error('The melody it was written against is gone');
        if (again) {
          this.song.tracks = this.song.tracks.filter(t => !last.tracks.includes(t.id));
          G.prune(this.song);
        }
        let { tracks, broken } = this.counterpoint({
          cantus, length: +cp.length, at: Math.ceil(this.pos / this.bar - 0.001) * this.bar, species: cp.species === 'free' ? 'free' : +cp.species, voices: +cp.voices, place: cp.place, mode: cp.mode,
          ...(cp.lo && { lo: +cp.lo }), ...(cp.hi && { hi: +cp.hi }), strict: cp.strict === 'classical', parallels: cp.parallels, dissonance: cp.dissonance, every: { bars: this.bar, half: this.bar / 2, beats: BEAT }[cp.every] || 0, chords: cp.chords, linked: cp.to === 'linked', seed: again ? last.seed + 1 : 0,
        });
        state.trackId = tracks.at(-1).id;
        this.select([], null);
        this.frame();
        this.commit();
        this.say(broken.length ? `Wrote ${plural(tracks.length, 'voice')}, bending a rule or two. Undo takes it back.` : `Wrote ${plural(tracks.length, 'voice')}, with every rule kept. Undo takes it back.`);
      } catch (err) {
        console.error(err);
        this.state.song = JSON.parse(before);
        this.written = last;
        this.say(`${err.message}.`);
      }
      state.cpBusy = false;
      this.refresh();
    },

    /* Chords */

    toggleHarmony: on => {
      let { state } = this;
      state.harmony = on ?? !state.harmony;
      if (state.harmony) state.counter = false;
      state.chordSel = null;
      this.nextAt(this.pos);
      this.refresh();
      let aside = document.getElementById('insp');
      if (state.harmony && aside) aside.scrollTop = 0;
    },

    // Click a chord to pick it, or drag along the row to pick some beats.
    chordDown: ev => {
      if (ev.button) return;
      let box = document.getElementById('chords').getBoundingClientRect(), { state } = this;
      let beat = e => clamp(Math.floor((this.view0 + ((e.clientX - box.left) / box.width) * this.viewLen) / BEAT), this.view0 / BEAT, (this.view0 + this.viewLen) / BEAT - 1) * BEAT;
      let u0 = beat(ev), moved = false;
      let pick = (a, b) => {
        state.harmony = true;
        state.chordSel = { a, b };
        // A last chord that rings out mid-bar is followed on the next bar.
        this.nextAt(this.chords.some(c => c.b > b) ? b : Math.ceil(b / this.bar) * this.bar);
        this.refresh();
        d.update();
      };
      let c = this.chords.find(c => c.a <= u0 && c.b > u0);
      pick(...(c ? [c.a, c.b] : [Math.floor(u0 / this.bar) * this.bar, (Math.floor(u0 / this.bar) + 1) * this.bar]));
      let move = e => {
        let u = beat(e);
        if (u === u0 && !moved) return;
        moved = true;
        pick(Math.min(u0, u), Math.max(u0, u) + BEAT);
      };
      let up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
      addEventListener('pointermove', move);
      addEventListener('pointerup', up);
    },

    // The bound fields store their values first.
    setChord: async () => {
      await new Promise(r => setTimeout(r));
      let { chordSel, chordRoot, chordKind } = this.state;
      if (!chordSel) return;
      pin(this.song, chordSel.a, chordSel.b, { root: +chordRoot, kind: chordKind });
      this.commit();
    },
    autoChord: () => {
      let { chordSel } = this.state;
      if (chordSel) pin(this.song, chordSel.a, chordSel.b, null);
      this.commit();
    },
    toggleOffChords: () => {
      if (this.track.offChords) delete this.track.offChords;
      else this.track.offChords = true;
      this.commit();
    },

    nextChanged: async () => { await new Promise(r => setTimeout(r)); this.stopTrying(); this.refresh(); },
    nextTrack: ev => { this.state.next.track = this.chordTracks[ev.target.selectedIndex]?.id || 0; this.refresh(); },
    nextStyle: style => {
      this.state.next.style = style;
      if (this.picked) return this.tryChord(this.picked);
      this.refresh();
    },
    tryChord: (root, kind) => this.tryChord({ root, kind }),
    tryWheel: ev => {
      let [root, kind] = ev.target.closest?.('[data-chord]')?.dataset.chord.split(',') || [];
      if (root) return this.tryChord({ root: +root, kind });
    },
    addChord: () => {
      if (!this.picked || !this.chordParts().main) return;
      this.stopTrying();
      let { at } = this.state.next, len = this.nextLen, { ids, name } = this.addChord(this.picked);
      this.state.chordSel = { a: at, b: at + len };
      this.nextAt(at + len);
      this.commit();
      if (!this.state.playing) {
        this.pos = at + len;
        this.shareTransport('seek');
      }
      this.reveal(at + len);
      this.refresh();
      this.say(`Added ${name}. Undo takes it back.`);
      return ids;
    },

    // Colors notes by what they do over their chord, instead of by pattern.
    toggleRoles: on => {
      this.state.roles = on ?? !this.state.roles;
      try { store.setItem(ROLES, this.state.roles ? 'on' : 'off'); } catch (err) { console.warn('Not saved', err); }
      this.refresh();
    },

    // Adds a voice to the focused copy, some steps above or below.
    // The counterpoint keeps its notes, and stops changing with the melody.
    unfollow: () => {
      if (!this.focus) return;
      Follow.unlink(this.song, this.focus.g);
      this.commit();
      this.say('These notes are on their own now.');
    },

    harmonize: steps => {
      if (!this.focus) return;
      if (this.track?.type !== 'synth') return this.say('Voices go on instrument tracks.');
      let made = G.harmonize(this.song, this.focus, steps);
      this.selectCopy(G.copies(this.song, made.g).find(c => c.c === made.c));
      this.commit();
    },

    toggleScore: on => {
      this.state.score = on ?? !this.state.score;
      try { store.setItem(SCORE, this.state.score ? 'on' : 'off'); } catch (err) { console.warn('Not saved', err); }
      this.refresh();
    },

    // Click a written note to select it, with Shift to add to the selection or take away from it.
    scoreDown: ev => {
      let id = ev.target.closest?.('[data-note]')?.dataset.note, add = ev.shiftKey;
      if (ev.button) return;
      let ids = add ? new Set(this.sel) : new Set();
      if (id) ids[add && ids.has(id) ? 'delete' : 'add'](id);
      else if (add) return;
      this.select([...ids]);
      let n = this.track?.notes.find(n => n.id === id);
      if (n && !(n.p <= this.state.view.top && n.p > this.state.view.top - ROWS)) this.state.view.top = clamp(n.p + ROWS / 2, ROWS + 11, 119);
      this.refresh();
    },

    scroll: n => {
      this.state.view.bar = clamp(this.state.view.bar + n, 0, 999);
      this.refresh();
    },

    /* Editing notes */

    clear: () => { this.select([], null); this.state.menu = ''; this.refresh(); },
    selectAll: () => { this.select((this.track?.notes || []).map(n => n.id), null); this.refresh(); },
    copy: () => { if (this.copySelected()) this.refresh(), this.say(`Copied ${plural(this.clipboard.length, 'note')}.`); },
    cut: () => { if (this.copySelected()) this.edit(G.remove); },
    paste: () => this.pasteAt(this.playheadSnapped()),

    duplicate: () => {
      let ns = this.track?.notes?.filter(n => this.sel.has(n.id)) || [], old = this.clipboard;
      if (!this.copySelected()) return;
      let a = Math.min(...ns.map(n => n.s)), b = Math.max(...ns.map(n => n.s + n.d));
      this.pasteAt(a + Math.ceil((b - a) / BEAT) * BEAT);
      this.clipboard = old;
    },

    remove: () => {
      let clip = this.clip();
      if (clip) {
        this.track.clips = this.track.clips.filter(c => c !== clip);
        this.clipId = null;
        return this.commit();
      }
      if (!this.sel.size) return this.actions.deleteSection();
      this.edit(G.remove);
    },

    nudge: (dir, bar) => {
      let du = dir * (bar ? this.bar : this.snap), clip = this.clip();
      if (clip) {
        clip.s = Math.max(0, clip.s + du);
        return this.commit();
      }
      this.edit((song, sel) => G.moveInTime(song, sel, du));
    },

    transpose: n => {
      let inKey = this.state.stayInKey && keyed(this.track) && Math.abs(n) < 12, { key } = this.song;
      if (!inKey) this.hint = { pitch: 'semis' };
      this.edit((song, sel) => G.transpose(song, sel, p => (inKey ? M.stepInScale(p, key, n) : p + n)));
      this.hint = null;
      let first = this.track?.notes?.find(x => this.sel.has(x.id));
      if (first) this.audition(this.track, first.p);
    },

    reverse: () => this.edit(G.reverse),

    // Turns the arpeggiator on or off for the selected pattern. Loose notes become a pattern first.
    arpeggiate: () => {
      if (this.track?.type !== 'synth') return this.say('Arpeggios work on synth tracks.');
      if (!this.sel.size) return this.say('Select some notes to arpeggiate.');
      if (!this.focus) this.select(this.sel, G.pattern(this.song, this.sel));
      let g = this.song.patterns.find(g => g.id === this.focus.g);
      g.arp.on = !g.arp.on;
      this.state.arpScope = g.name;
      this.commit();
    },

    /* Patterns */

    pattern: () => {
      if (!this.sel.size) return this.say('Select some notes to make a pattern.');
      this.select(this.sel, G.pattern(this.song, this.sel));
      this.commit();
    },

    goToCopy: key => {
      let c = G.copies(this.song).find(c => c.key === key);
      if (c) this.selectCopy(c);
      this.refresh();
    },

    goToPattern: id => {
      let c = G.copies(this.song, id)[0];
      if (c) this.selectCopy(c);
      this.refresh();
    },

    placeCopy: () => {
      if (!this.focus) return;
      let from = G.copies(this.song, this.focus.g).find(c => c.c === this.focus.c);
      let made = G.placeCopy(this.song, this.focus, this.song.tracks.find(t => t.id === from.track), this.playheadSnapped());
      this.selectCopy(G.copies(this.song, made.g).find(c => c.c === made.c));
      this.commit();
    },

    // Reverses, inverts, transposes (by a step in the key, or a semitone) or crops the focused copy, changes its speed or
    // what it follows, or fits it to the chords. It becomes a variation of another copy, and goes on following it.
    varyCopy: (what, by) => {
      if (!this.focus) return;
      let focus = this.focus, err = G.reshape(this.song, focus, {});
      if (err) return this.say(err);
      let V = G.shapeOf(this.song, focus.g, focus.c), src = G.copies(this.song, focus.g).find(c => c.c === V.src);
      let base = Math.min(...src.notes.map(n => n.s)), step = Math.max(this.snap, 2), o = {};
      let inKey = this.state.stayInKey && keyed(this.track);
      step = Math.max(1, Math.round(step / (V.rate || 1)));
      if (what === 'rev') o.rev = !V.rev;
      if (what === 'inv') o.inv = !V.inv;
      if (what === 'fit') o.fit = !V.fit;
      if (what === 'rate' || what === 'only') o[what] = by;
      if (what === 'tr') inKey ? (o.steps = (V.steps || 0) + by) : (o.semis = (V.semis || 0) + by);
      // Start and end are the copy's as it plays, so backwards they crop the other end of the source.
      if (what === (V.rev ? 'end' : 'start')) o.from = V.from - base + (V.rev ? -by : by) * step;
      if (what === (V.rev ? 'start' : 'end')) o.to = V.to - base + (V.rev ? -by : by) * step;
      err = G.reshape(this.song, focus, o);
      if (err) this.say(err);
      let c = G.copies(this.song, focus.g).find(c => c.c === focus.c);
      this.select(c.notes.map(n => n.id), focus);
      this.commit();
    },

    forkPattern: () => {
      if (!this.focus) return;
      let made = G.fork(this.song, this.focus);
      let c = G.copies(this.song, made.g)[0];
      this.select(c.notes.map(n => n.id), made);
      this.commit();
    },

    unlinkCopy: () => {
      if (!this.focus) return;
      G.unlink(this.song, this.focus);
      this.select(this.sel);
      this.commit();
    },

    renamePattern: () => {
      let g = this.state.v.pattern;
      if (!g) return;
      let others = { patterns: this.song.patterns.filter(x => x !== g) };
      g.name = G.uniqueName(others, g.name.trim() || 'Pattern');
      this.state.arpScope = g.name;
      this.commit();
    },

    /* Sound */

    toggleSounds: () => {
      if (this.state.menu === 'sounds') { this.state.menu = ''; return; }
      this.state.menu = 'sounds';
      this.state.soundQuery = '';
      return this.showFont(this.track.inst?.font || SoundFont.all()[0].id);
    },

    // Picking the built-in sound applies at once. Picking a font just lists its instruments.
    pickFont: id => {
      if (!id && this.track?.inst) {
        delete this.track.inst;
        this.commit();
      }
      return this.showFont(id);
    },

    searchSounds: async () => { await new Promise(r => setTimeout(r)); this.refresh(); },

    pickSound: async (bank, prog) => {
      let track = this.track, font = SoundFont.find(this.state.fontId), x = font.presets.find(x => x.bank === bank && x.prog === prog);
      let { tune, cut, a, r } = track.inst || {};
      let inst = newInst(font.id, font.name, bank, prog, x.name);
      track.inst = track.inst ? { ...inst, tune, cut, a, r } : inst;
      this.commit();
      await this.loadSounds(true);
      if (this.track?.inst?.prog === prog && this.track.inst.bank === bank) this.audition(this.track, track.type === 'drums' ? 38 : 60);
    },

    addFont: async () => {
      let file = await this.pick('.sf2,.sf3');
      if (!file) return;
      this.say(`Adding ${file.name}…`);
      d.update();
      try {
        let { font, kept } = await SoundFont.add(file);
        this.say(kept ? `Added ${font.name}.` : `${font.name} is too big to keep, so it'll be gone after a reload.`);
        if (this.track?.notes) this.state.menu = 'sounds';
        this.badSounds.clear();
        await this.showFont(font.id);
      } catch (err) { this.say(`Couldn't add ${file.name}. ${err.message}.`); }
    },

    setSynth: (id, value) => { this.track.synth[id] = value; this.commit(); },
    setArpScope: i => { this.state.arpScope = this.state.v.scopes[i]; this.refresh(); },
    setArpMode: m => { this.arp().mode = m; this.commit(); },

    knobDown: (ev, dev, id) => {
      let k = (KNOBS[dev] || EQ_KNOBS[dev]).find(k => k.id === id), target = this.knobTarget(dev), x0 = k.to(target[id]);
      this.drag(ev, e => {
        target[id] = k.from(clamp(x0 + (ev.clientY - e.clientY) / 160, 0, 1));
        this.refresh();
      }, () => this.commit());
    },

    knobKey: (ev, dev, id) => {
      let dir = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[ev.key];
      if (!dir) return;
      ev.preventDefault();
      let k = (KNOBS[dev] || EQ_KNOBS[dev]).find(k => k.id === id), target = this.knobTarget(dev), was = target[id];
      for (let step = 0.02; step <= 1 && target[id] === was; step += 0.02) target[id] = k.from(clamp(k.to(was) + dir * step, 0, 1));
      this.commit();
    },

    knobReset: (dev, id) => {
      this.knobTarget(dev)[id] = (KNOBS[dev] || EQ_KNOBS[dev]).find(k => k.id === id).def;
      this.commit();
    },
  };

  arrAt(ev) {
    let r = document.getElementById('arrlane').getBoundingClientRect();
    return clamp((ev.clientX - r.left) / r.width, 0, 1) * this.arrLen;
  }
}

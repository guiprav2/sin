// Operations for an external harness: everything a user can do in Sin. Each is [help, function(args)].
// Tracks and patterns go by id or name. Times are ticks (8 per quarter note) or "bar.beat.sixteenth" strings. Pitches are
// MIDI numbers or names like "A4". Operations on notes take `ids`, a pattern `copy` key, or a range { track, from, to, lo, hi };
// with none of those they use the user's selection. Add select: true to leave the notes selected on screen.
import * as G from './patterns.js';
import * as M from './music.js';
import * as SoundFont from './soundfont.js';
import * as Tips from './tips.js';
import { chordName, parseChord, pin, timeline } from './harmony.js';
import { BEAT, newInst, newTrack } from './song.js';
import { DISSONANCE, SPECIES } from './counterpoint.js';
import * as Follow from './follow.js';
import { WAVE_NAMES } from './engine.js';
import * as EQ from './eq.js';
import * as MidiOut from './midi-out.js';
import * as Sung from './sung.js';
import { cleanLyric, cleanVoice, line as singLine } from './sing.js';

let fail = text => { throw new Error(text); };
let clamp = (x, a, b) => Math.max(a, Math.min(b, x));
let num = (x, what) => (x === '' || x == null || !isFinite(+x) ? fail(`${what} should be a number`) : +x);
let same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
let pick = (list, x, what) => list.find(i => i.id === x) || list.find(i => same(i.name, x)) || list.find(i => same(i.id, x)) || fail(`No ${what} "${x}". There's ${list.map(i => `${i.name} (${i.id})`).join(', ') || 'none'}`);

export function pitch(x) {
  let m = /^([A-G])([#b]?)(-?\d+)$/i.exec(x), p = m ? 0 : num(x, 'Pitch');
  if (m) p = M.NAMES.indexOf(m[1].toUpperCase()) + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (+m[3] + 1) * 12;
  return p >= 12 && p <= 119 ? Math.round(p) : fail(`Pitch ${x} is out of range (12 to 119)`);
}

async function base64(blob) {
  let url = await new Promise(done => { let r = new FileReader(); r.onload = () => done(r.result); r.readAsDataURL(blob); });
  return { mime: blob.type, base64: url.slice(url.indexOf(',') + 1) };
}
let VOICES = { '3rd above': 2, '3rd below': -2, '6th above': 5, '6th below': -5 };
let toFile = ({ base64, mime, name }) => new File([Uint8Array.from(atob(base64 || fail('POST the file to /file')), c => c.charCodeAt(0))], name || fail('Give the file a name'), { type: mime });

export function harness(app) {
  let song = () => app.song;
  let track = x => (x === undefined ? app.track : pick(song().tracks, x, 'track')) || fail('There are no tracks');
  let playable = x => { let t = track(x); return t.notes ? t : fail(`${t.name} holds clips, not notes`); };
  let pattern = x => pick(song().patterns, x, 'pattern');
  let section = x => pick(song().sections, x, 'section');
  let barOf = u => { let b = app.bar, r = u % b; return `${Math.floor(u / b) + 1}.${Math.floor(r / BEAT) + 1}${r % BEAT ? '.' + (Math.floor((r % BEAT) / 2) + 1) : ''}`; };
  let copyOf = key => G.copies(song()).find(c => c.key === key) || fail(`No copy "${key}"`);
  let time = (x, what = 'Time') => {
    if (typeof x !== 'string' || !/^\d+\.\d+(\.\d+)?$/.test(x)) return Math.max(0, num(x, what));
    let [bar, beat, six = 1] = x.split('.').map(Number);
    return Math.max(0, (bar - 1) * app.bar + (beat - 1) * BEAT + (six - 1) * 2);
  };

  // The notes an operation is about.
  let ids = a => {
    let all = G.allNotes(song()), out;
    if (a.ids) {
      out = all.filter(n => a.ids.includes(n.id)).map(n => n.id);
      let lost = a.ids.filter(id => !out.includes(id));
      if (lost.length) fail(`No notes ${lost.join(', ')}`);
    } else if (a.copy) out = copyOf(a.copy).notes.map(n => n.id);
    else if (['track', 'from', 'to', 'lo', 'hi'].some(k => a[k] !== undefined)) out = inRange(a).map(n => n.id);
    else out = [...app.sel];
    return out.length ? new Set(out) : fail('No notes there');
  };
  let inRange = a => {
    let from = a.from === undefined ? 0 : time(a.from), to = a.to === undefined ? Infinity : time(a.to), lo = a.lo === undefined ? 0 : pitch(a.lo), hi = a.hi === undefined ? 127 : pitch(a.hi);
    return playable(a.track).notes.filter(n => n.s >= from && n.s < to && n.p >= lo && n.p <= hi);
  };
  let chordOf = x => parseChord(x) || fail(`${x} isn't a chord Sin knows. Try Bb, F#m7, Cmaj7, Dsus4, Bm7b5 or Edim7`);
  // Points the Chords panel where the arguments say. Returns the chord before that.
  let nextChord = a => {
    let { next } = app.state;
    app.refresh();
    let open = app.state.harmony;
    app.state.chordSel = null;
    app.state.harmony = true;
    if (a.len !== undefined) next.len = oneOf(a.len, ['half', 'bar', 'two'], 'len');
    if (a.style !== undefined) next.style = oneOf(a.style, ['plain', 'style'], 'style');
    if (a.track !== undefined) next.track = playable(a.track).type === 'synth' ? playable(a.track).id : fail('Chords go on instrument tracks');
    app.nextAt(a.at !== undefined ? time(a.at) : open ? next.at : app.pos);
    return app.chordBefore(next.at);
  };
  let found = before => ({ at: app.state.next.at, after: before ? chordName(before, song().key) : null, groups: app.ideas().map(g => ({ title: g.title, ideas: g.ideas.map(({ name, roman, why, tag }) => ({ name, roman, why, tag })) })) });
  let trackOf = sel => song().tracks.find(t => t.notes?.some(n => sel.has(n.id)));
  let show = (a, list, focus) => {
    if (!a.select) return;
    let t = trackOf(new Set(list));
    if (t && t !== app.track) { app.state.trackId = t.id; app.frame(); }
    app.select(list, focus);
    let first = G.allNotes(song()).filter(n => app.sel.has(n.id)).map(n => n.s);
    if (first.length) app.reveal(Math.min(...first));
  };
  let edit = (a, fn) => {
    let sel = ids(a);
    fn(song(), sel);
    show(a, sel);
    return { notes: sel.size };
  };
  let clean = n => ({
    p: pitch(n.p), s: time(n.s, 'Start (s)'), d: n.d === undefined ? app.snap : Math.max(0.25, num(n.d, 'Length (d)')),
    v: n.v === undefined ? 80 : clamp(num(n.v, 'Velocity (v)'), 5, 100),
    ...(n.ly !== undefined && cleanLyric(n.ly)?.w ? { ly: cleanLyric(n.ly) } : {}),
  });
  let addNotes = a => {
    let t = playable(a.track), list = (Array.isArray(a.notes) ? a.notes : fail('notes should be a list')).map(clean);
    let c = a.copy && copyOf(a.copy), made = list.map(n => G.add(song(), t, n, c ? { g: c.g, c: c.c } : null).id), out = { ids: made };
    if (a.pattern && made.length) {
      let f = G.pattern(song(), new Set(made)), g = song().patterns.find(g => g.id === f.g);
      g.name = G.uniqueName({ patterns: song().patterns.filter(x => x !== g) }, a.pattern);
      Object.assign(out, { pattern: g.name, copy: f.g + '/' + f.c });
    }
    show(a, made);
    return out;
  };

  let knobs = (dev, target, a) => {
    for (let k of app.knobs[dev]) if (a[k.id] !== undefined) target[k.id] = k.from(clamp(k.to(num(a[k.id], k.label)), 0, 1));
  };
  let oneOf = (x, list, what) => list.find(o => same(o, x)) || fail(`${what} is one of ${list.join(', ')}`);
  let setArp = (arp, a) => {
    if (a.on !== undefined) arp.on = !!a.on;
    if (a.mode !== undefined) arp.mode = oneOf(a.mode, ['Up', 'Down', 'Both', 'Random'], 'mode');
    if (a.rate !== undefined && ![8, 4, 2, 1].includes(a.rate)) fail('rate is in ticks: 8, 4, 2 or 1 (1/4 to 1/32)');
    knobs('arp', arp, a);
    return arp;
  };
  let setTrack = (t, a) => {
    if (a.name !== undefined) t.name = String(a.name).trim() || t.name;
    for (let k of ['mute', 'solo']) if (a[k] !== undefined) t[k] = !!a[k];
    if (a.mono !== undefined || a.glide !== undefined) {
      if (t.type !== 'synth') fail('Only instrument tracks have mono and glide');
      if (a.mono !== undefined) t.mono = !!a.mono;
      if (a.glide !== undefined) t.glide = clamp(num(a.glide, 'glide'), 0, 0.5);
    }
    if (a.midi !== undefined) {
      if (!t.notes) fail('Only tracks with notes can go out over MIDI');
      if (a.midi) t.midi = true;
      else delete t.midi;
    }
    if (a.chords !== undefined) { if (a.chords) delete t.offChords; else t.offChords = true; }
    knobs('out', t, a);
    return t;
  };
  // EQ helpers
  let eqFind = x => EQ.all(song()).find(p => String(p.id) === String(x)) || EQ.all(song()).find(p => same(p.name, x)) || fail(`No EQ preset "${x}". There's ${EQ.all(song()).map(p => p.name).join(', ')}`);
  let eqPreset = p => ({ id: p.id, name: p.name, builtIn: !!p.factory, ...(p.factory ? { changed: !!p.edited } : {}), tracks: EQ.usedBy(song(), p.id).map(t => t.name), bands: EQ.tidy(p.bands) });
  let eqOf = t => {
    let p = t.eq?.preset != null ? EQ.find(song(), t.eq.preset) : null;
    // What the page's own engine is running for the track now, to check it's heard (none until sound has started).
    let bus = app.engine?.buses.get(t.id), playing = bus?.eq?.map(f => ({ type: f.type, f: Math.round(f.frequency.value), g: +f.gain.value.toFixed(1), q: +f.Q.value.toFixed(2) }));
    return { track: t.name, on: !!t.eq && !t.eq.off, preset: p ? p.name : null, own: !!t.eq && !p, ...(p ? { presetId: p.id, sharedWith: EQ.usedBy(song(), p.id).filter(x => x !== t).map(x => x.name) } : {}), bands: EQ.settings(song(), t), ...(bus ? { engine: { bypass: !!app.engine.eqBypass, filters: playing } } : {}) };
  };
  let setBands = (into, bands) => {
    if (!bands || typeof bands !== 'object') fail('bands should be an object like {"low": {"g": 3}}');
    for (let [k, v] of Object.entries(bands)) {
      let b = EQ.BANDS.find(b => b.id === k) || fail(`No band "${k}". They're ${EQ.BANDS.map(b => `${b.id} (${b.label})`).join(', ')}`);
      for (let [key, x] of Object.entries(v || {})) {
        if (!(key in into[k])) fail(`${b.label} (${k}) has ${Object.keys(into[k]).join(', ')}`);
        let n = num(x, `${k}.${key}`);
        into[k][key] = key === 'f' ? clamp(n, 20, 20000) : key === 'g' ? clamp(n, -EQ.GAIN, EQ.GAIN) : clamp(n, EQ.Q.min, EQ.Q.max);
      }
    }
  };
  let font = x => pick(SoundFont.all(), x, 'SoundFont');
  let nowPlaying = () => ({ playing: app.state.playing, recording: app.state.recording, at: +app.pos.toFixed(2), audio: app.engine?.ctx.state || 'not started' });
  let live = async () => {
    let ctx = app.audio().ctx;
    if (ctx.state !== 'running') {
      try { await Promise.race([ctx.resume(), new Promise((_, rej) => setTimeout(() => rej(new Error('resume timeout')), 2000))]); }
      catch (e) { console.warn('audio resume', e); }
      await new Promise(done => setTimeout(done, 100));
    }
    if (ctx.state !== 'running') fail(`Audio is ${ctx.state}: the user has to click the page once first`);
  };
  let code = k => {
    let c = String(k ?? '').toUpperCase() === ',' ? 'Comma' : 'Key' + String(k ?? '').toUpperCase();
    return /^(Key[A-Z]|Comma)$/.test(c) && app.keyPitch(c) !== null ? c : fail(`${k} isn't one of the letter keys: A to K, Q to I, Z to ,`);
  };
  let keyboard = () => ({ octave: app.state.keysOct, g: app.track?.type === 'drums' ? 'drum kit' : M.noteName(app.keysRef()), held: [...app.keysHeld.values()].map(M.noteName) });
  let brief = t => {
    let { notes, clips, synth, ...rest } = t;
    return { ...rest, ...(notes ? { notes: notes.length, range: notes.length ? [Math.min(...notes.map(n => n.s)), Math.max(...notes.map(n => n.s + n.d))] : null } : { clips }), ...(synth && !t.inst ? { synth } : {}) };
  };
  let shapeOut = c => {
    let V = c.shape, base = Math.min(...G.copies(song(), c.g).find(x => x.c === V.src).notes.map(n => n.s));
    return { of: c.g + '/' + V.src, from: V.from - base, to: V.to - base, reverse: !!V.rev, semitones: V.semis || 0, steps: V.steps || 0, invert: !!V.inv, speed: 1 / (V.rate || 1), follow: { rhythm: 'rhythm', pitch: 'pitches' }[V.only] || 'all', fit: !!V.fit, ...(V.voice ? { voice: V.voice } : {}), ...(V.fit || V.voice ? { chords: G.chordsFor(song(), c).map(x => chordName(x, song().key)) } : {}) };
  };
  let shapeArgs = a => {
    let o = {};
    if (a.from !== undefined) o.from = time(a.from, 'from');
    if (a.to !== undefined) o.to = time(a.to, 'to');
    if (a.reverse !== undefined) o.rev = !!a.reverse;
    if (a.semitones !== undefined) o.semis = num(a.semitones, 'semitones');
    if (a.steps !== undefined) o.steps = num(a.steps, 'steps');
    if (a.invert !== undefined) o.inv = !!a.invert;
    if (a.speed !== undefined) o.rate = [0.25, 0.5, 1, 2, 4].includes(+a.speed) ? 1 / a.speed : fail('speed is 0.25, 0.5, 1, 2 or 4');
    if (a.follow !== undefined) o.only = { all: '', rhythm: 'rhythm', pitches: 'pitch' }[oneOf(a.follow, ['all', 'rhythm', 'pitches'], 'follow')];
    if (a.fit !== undefined) o.fit = !!a.fit;
    return Object.keys(o).length ? o : undefined;
  };
  let patterns = () => song().patterns.map(({ vars, ...g }) => ({ ...g, copies: G.copies(song(), g.id).map(c => ({ copy: c.key, track: c.track, from: c.s, to: c.e, notes: c.notes.length, ...(c.shape ? { variation: shapeOut(c) } : {}) })) }));

  let ops = {
    ping: ['', () => 'pong'],
    ops: ['Lists the operations', () => Object.entries(ops).map(([k, [help]]) => `${k}  ${help}`).join('\n')],
    batch: ['{ops: [{op, args}]}  Several operations as one undo step. All or nothing', async a => {
      let out = [];
      for (let x of a.ops) {
        out.push(await (ops[x.op] || fail(`No operation "${x.op}"`))[1](x.args || {}));
        G.sync(song());
      }
      return out;
    }],
    'state.get': ['Overview: song, tracks, patterns, selection, playback, view, and touched: the last part of the page the user pressed (a ui.tip target), for "this"', () => {
      let { name, tempo, beats, key, loop } = song(), { tool, snap, scaleOnly, stayInKey, score, roles, harmony, counter, view } = app.state;
      return {
        song: { name, tempo, beats, key, loop, end: app.end, ticksPerBar: app.bar }, tracks: song().tracks.map(brief), patterns: patterns(), ...nowPlaying(),
        selected: { track: app.track?.name, sections: app.pickedSections().map(s => s.name), notes: G.allNotes(song()).filter(n => app.sel.has(n.id)), copy: app.focus && app.focus.g + '/' + app.focus.c, clip: app.clipId },
        view: { tool, snap, scaleOnly, stayInKey, score, roles, chords: harmony, counterpoint: counter, ...view }, keyboard: keyboard(), undo: app.undos.length, redo: app.redos.length, session: app.state.session,
        touched: app.touched ? { target: app.touched.target, text: app.touched.text, secondsAgo: Math.round((Date.now() - app.touched.at) / 1000) } : null,
      };
    }],
    'ui.say': ['{text}  Shows a message on the page', a => app.say(String(a.text))],
    'page.reload': ['Reloads the page, to pick up changes to Sin\'s own code. The song stays (it\'s saved in the browser), undo history doesn\'t, and the user has to click the page again before it plays sound', () => { setTimeout(() => location.reload(), 300); }],
    'ui.tip': ['{target, text, title, duration, side: auto|top|bottom|left|right, id, wait}  Points at part of the page with a box of text, until ui.untip or for duration seconds (wait: answer once it\'s gone). target is a semantic class like PianoRoll-note--priff-t64-n60 (see ui.targets and the README) or a CSS selector. Brings the part into view first: picks its track, scrolls to its bar and pitch, opens its menu. id: replaces that tip', a => app.tips.show(a)],
    'ui.untip': ['{id}  Hides a tip, or every tip without an id', a => app.tips.hide(a.id)],
    'debug.audio': ['AudioContext probe', async () => {
      let warm = !!(globalThis.__wfAudioContext || window.audioContext);
      let before = app.engine?.ctx?.state || 'none';
      let ctx = app.audio().ctx;
      return { warm, before, after: ctx.state, sampleRate: ctx.sampleRate, currentTime: ctx.currentTime, baseLatency: ctx.baseLatency, sameAsWarm: ctx === (globalThis.__wfAudioContext || window.audioContext) };
    }],
    'ui.targets': ['{prefix}  The semantic classes on the page now, like "PianoRoll-note" or "Transport-"', a => Tips.targets(a.prefix || '')],

    'song.get': ['The whole song, as saved to a file', () => song()],
    'song.set': ['{name, tempo, beats, key: {root, mode}}  Any of them', a => {
      if (a.name !== undefined) song().name = String(a.name);
      if (a.tempo !== undefined) song().tempo = num(a.tempo, 'tempo');
      if (a.beats !== undefined) song().beats = [2, 3, 4, 5, 6, 7].includes(+a.beats) ? +a.beats : fail('beats is 2 to 7');
      if (a.key?.root) song().key.root = oneOf(a.key.root, M.NAMES, 'key.root');
      if (a.key?.mode) song().key.mode = oneOf(a.key.mode, M.MODE_NAMES, 'key.mode');
    }],
    'song.new': ['Starts a blank song (undoable)', () => app.actions.newSong()],
    'song.open': ['{song}  Opens a song from song.get (undoable)', a => app.openSong(a.song)],
    'song.demos': ['Lists the demo songs in songs/ (name, about, tempo, key, sings)', async () => (await fetch('songs/index.json', { cache: 'no-cache' })).json()],
    'song.openDemo': ['{name}  Opens one of the demo songs, by its name (undoable)', a => app.actions.openDemo(a.name)],
    'song.picker': ['{open?}  Shows the Open song window, with the demo songs and Load from file… (open: false closes it)', a => a?.open === false ? app.actions.closeSongs() : app.actions.openSongs()],
    'song.export': ['{format: wav|mp3|ogg, tracks: [..]}  Renders to a file, whole or just some tracks. GET it from /file', async a => {
      let only = a.tracks && [a.tracks].flat().flatMap(x => (typeof x === 'string' ? x.split(',') : x)).map(x => track(x).id);
      let format = oneOf(a.format || 'wav', ['wav', 'mp3', 'ogg'], 'format');
      return base64(await app.withProgress(`Exporting as ${format.toUpperCase()}`, p => app.renderFile(only, format, null, p)));
    }],
    'song.exportWav': ['{tracks: [..]}  Same as song.export with format wav', a => ops['song.export'][1]({ ...a, format: 'wav' })],
    'song.exportSections': ['{format: wav|mp3|ogg, tracks: [..], sections: [..]}  A ZIP with each labeled section (or the ones named) as its own file, named after its label in snake_case. GET it from /file', async a => {
      let only = a.tracks && [a.tracks].flat().flatMap(x => (typeof x === 'string' ? x.split(',') : x)).map(x => track(x).id);
      let list = a.sections ? [a.sections].flat().flatMap(x => (typeof x === 'string' ? x.split(',') : x)).map(section) : song().sections;
      if (!list.length) fail('This song has no sections. Add some with section.add');
      let format = oneOf(a.format || 'wav', ['wav', 'mp3', 'ogg'], 'format');
      return base64(await app.withProgress(`Exporting sections as ${format.toUpperCase()}`, p => app.sectionsZip(format, only, list, p)));
    }],
    'song.exportSelected': ['{format: wav|mp3|ogg, tracks: [..]}  What the export window gives for the sections picked on the page: one section as an audio file, several as a ZIP, or all of them as a ZIP if none is picked (see section.select). GET it from /file', async a => {
      let only = a.tracks && [a.tracks].flat().flatMap(x => (typeof x === 'string' ? x.split(',') : x)).map(x => track(x).id);
      if (!song().sections.length) fail('This song has no sections. Add some with section.add');
      let format = oneOf(a.format || 'wav', ['wav', 'mp3', 'ogg'], 'format');
      return base64(await app.withProgress(`Exporting sections as ${format.toUpperCase()}`, async p => (await app.exportPicked(format, only, p)).blob));
    }],

    'section.select': ['{sections: [..]}  Picks sections on the page, by id or name, as clicking and Ctrl-clicking their labels does. An empty list picks none', a => {
      app.setPicked([...new Set([a.sections ?? []].flat().flatMap(x => (typeof x === 'string' ? x.split(',') : x)).map(x => section(x).id))]);
      app.refresh();
      return app.pickedSections().map(s => s.name);
    }],
    'section.list': ['Labeled sections, in order, with times in ticks and as bar.beat', () => [...song().sections].sort((x, y) => x.a - y.a).map(s => ({ id: s.id, name: s.name, from: s.a, to: s.b, at: barOf(s.a), until: barOf(s.b) }))],
    'section.add': ['{name, from, to}  Labels a stretch of the song. Without from and to, the loop', a => {
      let { loop } = song(), from = a.from === undefined ? loop.a : time(a.from), to = a.to === undefined ? loop.b : time(a.to);
      if (to <= from) fail('A section has to end after it starts');
      let s = { id: G.newId(), name: String(a.name || fail('Give the section a name')), a: from, b: to };
      song().sections.push(s);
      return { id: s.id };
    }],
    'section.set': ['{section, name, from, to}  Renames or moves a section (by id or name)', a => {
      let s = section(a.section);
      if (a.name !== undefined) s.name = String(a.name);
      if (a.from !== undefined) s.a = time(a.from);
      if (a.to !== undefined) s.b = time(a.to);
      if (s.b <= s.a) fail('A section has to end after it starts');
    }],
    'section.copy': ['{section, at, name}  Copies everything in a section, on every track, and labels the copy. Patterns stay linked, and the ones that follow the chords can then be given new chords with chord.set: that turns a verse into a chorus. Without at, it goes right after, or to the end of the song', a => {
      let s = app.copySection(section(a.section), a.at === undefined ? undefined : time(a.at), a.name);
      return { id: s.id, name: s.name, from: s.a, to: s.b, at: barOf(s.a) };
    }],
    'section.delete': ['{sections: [..]}  Deletes sections, by id or name, with everything that starts in them on every track. The space stays empty, and other copies of their patterns stay as they are. To take off only the label, use section.remove', a => {
      let list = [...new Set([a.sections ?? a.section ?? []].flat().flatMap(x => (typeof x === 'string' ? x.split(',') : x)).map(x => section(x)))];
      if (!list.length) fail('Which sections? Give their names or ids');
      return { removed: app.deleteSections(list) };
    }],
    'section.remove': ['{section}  Takes off the label only, and leaves the music. By id or name; "all" removes every one', a => {
      song().sections = a.section === 'all' ? [] : song().sections.filter(s => s !== section(a.section));
    }],
    'history.undo': ['{count}  Takes back the last changes made from this page (by its user or a harness). In a live session, only this page\'s own changes, wherever things are now', async a => { for (let i = 0; i < (a.count || 1); i++) await app.travel(app.undos, app.redos); }],
    'history.redo': ['{count}', async a => { for (let i = 0; i < (a.count || 1); i++) await app.travel(app.redos, app.undos); }],

    'session.get': ['The live session this page is in, if any: role (master or peer), status, rw (whether this page can edit), links (on the master: edit and view), count and editors (peers connected, and how many can edit), voice (whether it has voice chat), mic (this page\'s microphone is on), mayspeak, and people, each with speak (may speak) and voiceTip', () => app.state.session],
    'session.start': ['{voice, speak: all|some}  Hosts a live session for the song open here, and returns its links: edit (read/write, it holds the write key) and view (read-only). Give them only to people who should have them. voice: with voice chat (default: as the Share menu has it, on); speak: who may speak to begin with, everyone (all, the default, listen-only guests included) or only those the host lets (some, see session.speak). Both are set for the session\'s whole life', a => {
      if (a?.voice !== undefined) app.state.sessionVoice.on = !!a.voice;
      if (a?.speak !== undefined) app.state.sessionVoice.who = oneOf(a.speak, ['all', 'some'], 'speak');
      return app.hostSession();
    }],
    'session.mic': ['{on}  Turns this page\'s microphone on or off in a session with voice chat. On asks the user to allow the microphone, the first time', async a => { await app.setMic(a.on !== false); return app.state.session; }],
    'session.speak': ['{who, allow}  On the master, in a session with voice chat: lets the person with that name speak, or (allow: false) mutes them for everyone', a => {
      let s = app.session;
      s?.role === 'master' || fail('Only the host can do that');
      s.voice.on || fail('This session has no voice chat');
      let who = s.people.find(x => x.id !== 'host' && x.label.toLowerCase() === String(a.who || '').trim().toLowerCase()) || fail(`Nobody called ${a.who} is in the session. They're: ${s.people.filter(x => x.id !== 'host').map(x => x.label).join(', ') || 'nobody yet'}`);
      app.actions.setSpeak(who.id, a.allow !== false);
      return app.state.session;
    }],
    'session.join': ['{link, name}  Joins a live session as a peer, as name (without one, the page asks the user for theirs, and this waits until they give it). Until it\'s left, this page shows the session\'s song, and its changes go to the master', async a => { await app.joinSession(String(a.link || fail('Give the link')), a.name); return app.state.session; }],
    'session.leave': ['On the master, ends the session for everyone; on a peer, leaves it and brings the page\'s own song back', () => app.leaveSession()],
    'session.newEditLink': ['On the master: makes a new edit link. The old one stops working, and those who joined with it can only listen until they get the new one. Returns the links', async () => { app.session?.role === 'master' || fail('Only the host can do that'); await app.actions.newEditLink(); return app.state.session.links; }],
    'session.remove': ['{who}  On the master: takes the person with that name out of the session. With a link they could come back from a new page, so make a new edit link to keep them from editing', async a => {
      let s = app.session;
      s?.role === 'master' || fail('Only the host can do that');
      let who = s.people.find(x => x.id !== 'host' && x.label.toLowerCase() === String(a.who || '').trim().toLowerCase()) || fail(`Nobody called ${a.who} is in the session. They're: ${s.people.filter(x => x.id !== 'host').map(x => x.label).join(', ') || 'nobody yet'}`);
      await app.actions.removePerson(who.id);
      return app.state.session;
    }],

    'chord.list': ['{from, to}  The chords Sin hears: a and b in ticks, at as bar.beat, name, and set: true if someone set it by hand. Songs spell them out of every instrument track whose chords aren\'t off (track.set)', a => {
      let from = a.from === undefined ? 0 : time(a.from), to = a.to === undefined ? Infinity : time(a.to);
      return timeline(song()).filter(c => c.a < to && c.b > from).map(c => ({ a: c.a, b: c.b, at: `${Math.floor(c.a / app.bar) + 1}.${(c.a % app.bar) / BEAT + 1}`, name: chordName(c, song().key), ...(c.pin ? { set: true } : {}) }));
    }],
    'chord.set': ['{from, to, chord: "Bbmaj7"}  Corrects the chord heard there. Notes don\'t change, except in pattern copies that follow the chords (fit), which move to it. chord: "auto" goes back to what Sin hears', a => {
      let from = time(a.from), to = time(a.to);
      if (to <= from) fail('It has to end after it starts');
      pin(song(), from, to, same(a.chord, 'auto') ? null : chordOf(a.chord));
      if (!app.state.harmony) return;
      // In the Chords panel, it's the chord shown, as if clicked.
      app.state.chordSel = { a: from, b: to };
      app.nextAt(to);
    }],
    'chord.suggest': ['{at, len: half|bar|two, show}  What could come next there (unless given, after the last chord added, or at the playhead), grouped by feel, with reasons. Shows them in the Chords panel; show: false only answers, and leaves the screen and any preview alone', a => {
      let { state } = app, was = { ...state.next };
      if (a.show === false) {
        try {
          state.next.len = a.len === undefined ? state.next.len : oneOf(a.len, ['half', 'bar', 'two'], 'len');
          app.refresh();
          state.next.at = Math.round((a.at !== undefined ? time(a.at) : state.harmony ? state.next.at : app.pos) / BEAT) * BEAT;
          return found(app.chordBefore(state.next.at));
        } finally { Object.assign(state.next, was); app.refresh(); }
      }
      return found(nextChord(a));
    }],
    'chord.try': ['{chord, at, len: half|bar|two, style: plain|style, track}  Plays the bar before, then the chord, without writing it. plain holds it, style plays it the way the track has been playing. Stops playback', async a => {
      let c = chordOf(a.chord);
      nextChord(a);
      await live();
      await app.tryChord(c);
    }],
    'chord.add': ['{chord, at, len: half|bar|two, style: plain|style, track}  Writes the chord as a pattern, with smooth voice leading from the last one. The next one then goes after it', a => {
      let c = chordOf(a.chord);
      nextChord(a);
      let { at } = app.state.next, len = app.nextLen;
      if (!app.chordParts().main) fail('There is no instrument track to write it on');
      let { ids } = app.addChord(c);
      app.state.chordSel = { a: at, b: at + len };
      app.nextAt(at + len);
      return { at, ids };
    }],
    'transport.get': ['', nowPlaying],
    'transport.play': ['{from}', async a => {
      if (a.from !== undefined) app.seek(time(a.from));
      await live();
      if (!app.state.playing) await app.actions.togglePlay();
      return nowPlaying();
    }],
    'transport.pause': ['', () => { app.halt(); return nowPlaying(); }],
    'transport.stop': ['Stops and goes back to the start', () => { app.halt(); app.seek(0); }],
    'transport.seek': ['{to}', a => { app.seek(time(a.to)); app.reveal(app.pos); }],
    'transport.loop': ['{on, from, to}', a => {
      let { loop } = song(), from = a.from === undefined ? loop.a : time(a.from), to = a.to === undefined ? loop.b : time(a.to), on = a.on ?? true;
      if (on && a.from === undefined && a.to === undefined && to <= from) [from, to] = [0, app.end];
      if (on && to <= from) fail('The loop has to end after it starts');
      Object.assign(loop, { on: !!on, a: from, b: to });
    }],
    'transport.record': ['{track, on}  Records keys (or the microphone, on audio tracks) until on: false', a => {
      if (a.on === false) return app.halt();
      if (a.track !== undefined) app.actions.selectTrack(track(a.track).id);
      if (!app.state.recording) app.record(); // Not awaited: the user may have to allow the microphone.
    }],
    'keys.down': ['{p, v}  Holds a key of the selected track, as on the on-screen piano', async a => { await live(); app.noteOn(pitch(a.p), a.v); }],
    'keys.up': ['{p}', a => app.noteOff(pitch(a.p))],
    'keys.octave': ['{by} or {to}  Moves the letter keys an octave up or down (-3 to 3), like Up and Down', a => {
      app.actions.keysOctave(a.to !== undefined ? num(a.to, 'to') - app.state.keysOct : num(a.by ?? 0, 'by'));
      return keyboard();
    }],
    'keys.press': ['{key, shift}  Holds a letter key (A to K, Q to I, Z to ,). shift: also writes the note, and when stopped runs the playhead until keys.release', async a => {
      await live();
      let p = app.keyDown(code(a.key), !!a.shift);
      return p == null ? fail(`${a.key} plays nothing here (already held, or past the drum kit)`) : M.noteName(p);
    }],
    'keys.release': ['{key} or {all: true}  Lets go of letter keys. A shift note gets written then, rounded to the snap', a => (a.all ? app.releaseKeys() : app.keyUp(code(a.key)))],
    'sounds.wait': ['Waits until the song\'s instruments are loaded (or the user goes on without them), showing the loading window meanwhile', () => app.soundsReady()],
    'sounds.skip': ['Goes on without the instruments still loading: their tracks play on a built-in sound until they\'re in', () => app.actions.goOnWithoutSounds()],
    'keys.play': ['{track, notes: [{p, s, d, v}]}  Plays notes now without writing them. s and d in ticks', async a => {
      let t = playable(a.track), list = a.notes.map(clean);
      await live();
      await app.soundsReady();
      let e = app.audio(), now = e.ctx.currentTime + 0.05;
      for (let n of list) e.note(t, n.p, now + n.s / app.rate, n.v, n.d / app.rate);
    }],

    'track.add': ['{type: synth|drums|voice|audio|video, name, vol, dly, rev, select}  A voice track sings its notes: see lyrics.set and voice.set', a => {
      let t = newTrack(song(), oneOf(a.type, ['synth', 'drums', 'voice', 'audio', 'video'], 'type'), a.name || a.type[0].toUpperCase() + a.type.slice(1));
      setTrack(t, { ...a, name: undefined });
      if (a.select) app.actions.selectTrack(t.id);
      return { id: t.id };
    }],
    'track.set': ['{track, name, mute, solo, vol, dly, rev, mono, glide, chords, midi}  midi: true sends the track to a MIDI port named "Sin: <track>" instead of playing it in Sin (see midi.status). chords: false keeps its notes out of what chord Sin hears. vol, dly and rev are 0 to 1. mono: one note at a time, each taking over from the last; glide: seconds (0 to 0.5) to slide into a note that takes over', a => brief(setTrack(track(a.track ?? fail('Which track?')), a))],
    // Singing (lib/sing.js, bin/singer.mjs). A voice track's notes each sing a syllable, kept on the note as ly: {w, ph}.
    'voice.list': ['The voices the bridge has: singers (DiffSinger voicebanks, for voice.set singer, each with its modes), rvc (RVC voices to sing through, voice.set rvc), each with the credit and terms to keep to; and catalog: every voice Sin knows of, whether it\'s installed, and how it installs (ships: by itself; ownRisk: its terms limit what you may do, so only with agree; manual: its makers ask you to download it yourself, from page)', () => Sung.voices()],
    'voice.install': ['{catalog, url, name, agree}  Installs a voice on the bridge: catalog: an id from voice.list\'s catalog, or url: an https link to a DiffSinger voicebank (a zip as OpenUtau takes it) or an RVC voice (.pth, .onnx, or a zip of them). agree: true says the user has read its terms and takes on keeping to them, needed for all but those that ship. name: what to call it. Takes minutes (downloading hundreds of MB); a file the user has is installed from the panel, or with `node bin/voices.mjs install <file>`', a => {
      if (a.catalog === undefined && a.url === undefined) fail('catalog (see voice.list) or url?');
      return Sung.install({ catalog: a.catalog, url: a.url, name: a.name, agree: a.agree === true });
    }],
    'voice.sing': ['{track, ids}  Sings the phrases of a voice track (or every one) that changed since they were sung: changed phrases play on the stand-in until then. ids: notes, in order; only the changed phrases they\'re in are sung, in that order (as the Sing button does with notes or copies selected). Returns how many', a => ({ singing: Sung.sing(song(), app.rate, a.track === undefined ? null : track(a.track), Array.isArray(a.ids) ? a.ids.map(String) : []) })],
    'voice.stop': ['{ids}  Stops singing: the phrases with any of these notes, or with none given every phrase being sung, on every voice track (as the Stop button does). They go back to not sung yet. Returns how many', a => ({ stopped: Sung.stop(song(), app.rate, Array.isArray(a.ids) ? a.ids.map(String) : []) })],
    'voice.remove': ['{name}  Removes an installed voice from the bridge: a singer\'s id, or an RVC voice\'s name. Tracks that use it stop being sung until it\'s back', a => Sung.remove(String(a.name ?? fail('name?')))],
    'voice.set': [`{track, singer, mode, vib, drift, scoop, rvc, rvcKey, stand, sketch, lang}  A voice track's singer (an id from voice.list's singers) and mode (one of its modes, "" for its first); vib: vibrato depth (0 to 1 semitone); drift: how far the pitch wanders (0 to 30 cents); scoop: how far under its first note a phrase comes in (0 to 2 semitones). 0 turns any of them off. rvc: an RVC voice (see voice.list) that sings what the singer sang, in its own voice, or "" for none; rvcKey: semitones it sings above the notes (-24 to 24). stand: what plays the notes of phrases not sung yet: "synth" (a soft synth), a synth track (name or id) to sound like, or "" for silence. sketch: true plays the notes on the stand-in and sings nothing (for writing: moving notes sings nothing), false sings them. lang: the language of the words, one the singer sings natively (voice.list langs): \"en\" English, \"ja\" Japanese (in kana, a mora a note), \"pt\" Brazilian Portuguese`, async a => {
      let t = track(a.track);
      if (t.type !== 'voice') fail(`${t.name} isn't a voice track`);
      let v = { ...cleanVoice(t.voice) }, have = a.singer !== undefined || a.mode !== undefined || a.rvc ? await Sung.voices().catch(() => null) : null;
      if (a.singer !== undefined) {
        v.singer = String(a.singer).toLowerCase();
        if (have && !have.singers.some(x => x.id === v.singer) && !have.catalog.some(c => c.id === v.singer && c.kind === 'diffsinger' && c.ships)) fail(`The bridge has no singer ${a.singer}: ${have.singers.map(x => x.id).join(', ')} (or voice.install it)`);
        if (a.mode === undefined) v.mode = '';
      }
      if (a.mode !== undefined) {
        v.mode = String(a.mode);
        let modes = have?.singers.find(x => x.id === v.singer)?.modes;
        if (v.mode && modes && !modes.includes(v.mode)) fail(`${v.singer}'s modes are ${modes.join(', ')}`);
      }
      if (a.vib !== undefined) v.vib = clamp(num(a.vib, 'vib'), 0, 1);
      if (a.drift !== undefined) v.drift = clamp(num(a.drift, 'drift'), 0, 30);
      if (a.scoop !== undefined) v.scoop = clamp(num(a.scoop, 'scoop'), 0, 2);
      if (a.rvc !== undefined) {
        v.rvc = typeof a.rvc === 'string' ? a.rvc.trim() : fail('rvc is a voice\'s name, or "" for none');
        if (v.rvc && have && !have.rvc.some(x => x.name === v.rvc)) fail(`The bridge has no RVC voice ${v.rvc}: ${have.rvc.map(x => x.name).join(', ')}`);
      }
      if (a.rvcKey !== undefined) v.rvcKey = Math.round(clamp(num(a.rvcKey, 'rvcKey'), -24, 24));
      if (a.sketch !== undefined) v.sketch = a.sketch === true;
      if (a.lang !== undefined) {
        v.lang = oneOf(a.lang, ['en', 'ja', 'pt'], 'lang');
        let me = (await Sung.voices().catch(() => null))?.singers.find(x => x.id === v.singer);
        if (me?.langs && !me.langs.includes(v.lang)) fail(`${me.name} doesn't sing ${v.lang}: ${me.langs.join(', ')}`);
      }
      if (a.stand !== undefined) {
        let x = a.stand === '' || a.stand === 'synth' ? null : track(a.stand);
        if (x && x.type !== 'synth') fail(`${x.name} isn't a synth track`);
        v.stand = x ? String(x.id) : a.stand;
      }
      t.voice = cleanVoice(v);
      if (t.voice.rvc !== v.rvc || t.voice.mode !== v.mode || t.voice.singer !== v.singer) fail(`That isn't a voice's name`);
      return t.voice;
    }],
    'lyrics.set': ['{track, text, from}  Puts words on a voice track\'s notes, one syllable a note in time order, from the note at or after `from` (default: the first). In text, "-" splits a word into syllables ("Bub-ble-gum"), "+" holds the last syllable over another note, and "_" joins words sung on one note ("in_my"). Or {notes: [{id, w, ph}]} for single notes: w "" takes the words off; ph is the word in misaki phonemes, to say it differently', a => {
      if (a.notes) {
        let all = new Map(G.allNotes(song()).map(n => [n.id, n]));
        for (let x of a.notes) {
          let n = all.get(x.id) || fail(`No note ${x.id}`), ly = cleanLyric({ w: x.w ?? n.ly?.w ?? '', ph: x.ph ?? n.ly?.ph });
          G.setLyric(song(), n.id, ly?.w || ly?.ph ? ly : undefined);
        }
        return { set: a.notes.length };
      }
      let t = track(a.track);
      if (t.type !== 'voice') fail(`${t.name} isn't a voice track`);
      let syl = String(a.text ?? fail('text?')).trim().split(/\s+/).filter(Boolean).flatMap(w => w.split(/(?<=-)/).filter(Boolean)).map(w => w.replace(/_/g, ' '));
      let from = a.from === undefined ? -1 : time(a.from, 'from'), notes = singLine(t).filter(n => n.s >= from);
      if (syl.length > notes.length) fail(`${syl.length} syllables, but only ${notes.length} notes from there`);
      let byId = new Map(t.notes.map(n => [n.id, n]));
      syl.forEach((w, i) => G.setLyric(song(), byId.get(notes[i].id).id, cleanLyric({ w })));
      return { set: syl.length, left: notes.length - syl.length, last: barOf(notes[syl.length - 1]?.s ?? 0) };
    }],
    'lyrics.list': ['{track}  A voice track\'s words, note by note in phrases, with how each phrase\'s singing is coming along', a => {
      let t = track(a.track), by = new Map(t.notes.map(n => [n.id, n]));
      return Sung.want(song(), app.rate).filter(ph => ph.track === t).map(ph => ({
        from: barOf(ph.s), to: barOf(ph.b), state: ph.state, ...(ph.error ? { error: ph.error } : {}),
        words: ph.plan.notes.map(n => n.w).join(' ').replace(/- /g, ''),
        notes: ph.ids.map(id => { let n = by.get(id); return { id, p: M.noteName(n.p), s: n.s, d: n.d, w: n.ly?.w ?? null, ...(n.ly?.ph ? { ph: n.ly.ph } : {}) }; }),
      }));
    }],
    'voice.status': ['{track, wait}  The phrases of the voice tracks (or one), and whether each is sung yet (withoutRvc: plays as the singer sang it till its RVC voice is done). wait: seconds to wait for those being sung (up to 170)', async a => {
      let list = () => Sung.want(song(), app.rate).filter(ph => a.track === undefined || ph.track === track(a.track));
      let until = Date.now() + clamp(+(a.wait || 0), 0, 170) * 1000;
      while (Date.now() < until && list().some(ph => ph.state === 'singing')) await new Promise(r => setTimeout(r, 500));
      return list().map(ph => ({ track: ph.track.name, from: barOf(ph.s), to: barOf(ph.b), state: ph.state, ...(ph.error ? { error: ph.error } : {}), ...(ph.state !== 'ready' && ph.early ? { withoutRvc: true } : {}), words: ph.plan.notes.map(n => n.w).join(' ').replace(/- /g, '') }));
    }],
    // EQ (lib/eq.js). Presets go by name or id. Bands: { hp: {f, q}, low: {f, g}, lm: {f, g, q}, mid: {f, g, q}, hm: {f, g, q}, high: {f, g}, lp: {f, q} }
    'eq.presets': ['The EQ presets: the 20 built in (changed: changed in this song) and those saved in this song, with the tracks using each', () => EQ.all(song()).map(eqPreset)],
    'eq.get': ['{track}  A track\'s EQ: on, the preset it uses (or null for settings of its own, or none at all), and the bands it plays', a => eqOf(track(a.track))],
    'eq.set': ['{track, preset, on, bands, own}  preset: a preset\'s name or id, "none" (no EQ) or "own" (keep the sound, as settings of its own). bands: any of hp, low, lm, mid, hm, high, lp, each with any of f (Hz), g (dB, -18 to 18), q (0.3 to 12); hp and lp are low and high cuts, off at 20 Hz and 20 kHz. Bands change what the track uses: its preset, on every track that uses it, unless own: true; or its own settings', a => {
      let t = track(a.track ?? fail('Which track?'));
      if (a.preset !== undefined || a.own) {
        let p = a.preset === undefined || same(a.preset, 'own') || same(a.preset, 'custom') ? 'custom' : same(a.preset, 'none') ? 'none' : eqFind(a.preset).id;
        let off = t.eq?.off, was = EQ.settings(song(), t);
        if (p === 'none') delete t.eq;
        else if (p === 'custom') t.eq = { bands: structuredClone(was) };
        else t.eq = { preset: p };
        if (off && t.eq) t.eq.off = true;
      }
      if (a.bands !== undefined) setBands(EQ.editable(song(), t), a.bands);
      if (a.on !== undefined) {
        if (a.on) { t.eq ||= { bands: structuredClone(EQ.FLAT) }; delete t.eq.off; }
        else if (t.eq) t.eq.off = true;
      }
      return eqOf(t);
    }],
    'eq.save': ['{track, name}  Saves what the track\'s EQ plays as a new preset of this song\'s, and puts the track on it', a => {
      let t = track(a.track ?? fail('Which track?')), p = app.actions.eqSave(a.name ?? fail('Give the preset a name'), t.id);
      return eqPreset(EQ.find(song(), p.id));
    }],
    'eq.preset.set': ['{preset, name, bands}  Changes a preset, on every track that uses it. A built-in one can\'t be renamed', a => {
      let p = eqFind(a.preset ?? fail('Which preset?'));
      if (a.bands !== undefined) setBands(EQ.presetBands(song(), p.id), a.bands);
      if (a.name !== undefined) {
        if (EQ.factory(p.id)) fail('Built-in presets keep their names. Save a copy under a new name instead');
        song().eqs.find(x => x.id === p.id).name = EQ.uniqueName(song(), a.name, p.id);
      }
      return eqPreset(EQ.find(song(), p.id));
    }],
    'eq.preset.reset': ['{preset}  A built-in preset back to how it came, on every track that uses it', a => {
      let p = eqFind(a.preset ?? fail('Which preset?'));
      EQ.factory(p.id) || fail(`${p.name} isn't built in. Only built-in presets can be reset`);
      song().eqs = song().eqs.filter(x => x.id !== p.id);
      return eqPreset(EQ.find(song(), p.id));
    }],
    'eq.preset.remove': ['{preset}  Removes a preset saved in this song. Tracks using it keep how it sounds, as settings of their own', a => {
      let p = eqFind(a.preset ?? fail('Which preset?'));
      if (EQ.factory(p.id)) fail('Built-in presets can\'t be removed. Reset it instead');
      for (let t of EQ.usedBy(song(), p.id)) t.eq = { bands: EQ.tidy(p.bands), ...(t.eq.off ? { off: true } : {}) };
      song().eqs = song().eqs.filter(x => x.id !== p.id);
      return { removed: p.name };
    }],
    'eq.open': ['{track}  Opens the EQ editor for a track, for the user to see', a => { let t = track(a.track ?? fail('Which track?')); if (app.state.eqTrack !== t.id) app.actions.openEq(t.id); return eqOf(t); }],
    'eq.close': ['Closes the EQ editor', () => app.actions.closeEq()],
    'eq.bypass': ['{on}  on: true lets the user hear the song without any track\'s EQ, to compare; false brings it back; left out, it says which. Only on this page: the song, others in a session and exports keep the EQ', a => ({ bypass: a.on === undefined ? app.state.eqBypass : app.actions.toggleEqBypass(!!a.on) })],
    'midi.status': ['Which tracks have a MIDI port open (by id), and what went wrong if one is missing. Needs the bridge on the same computer.', () => MidiOut.status()],
    'track.select': ['{track}', a => app.actions.selectTrack(track(a.track).id)],
    'track.remove': ['{track}', a => {
      let t = track(a.track ?? fail('Which track?'));
      song().tracks = song().tracks.filter(x => x !== t);
      G.prune(song());
      if (app.state.trackId === t.id) { app.state.trackId = song().tracks[0]?.id; app.select([], null); app.frame(); }
    }],

    'sound.fonts': ['Lists SoundFonts', () => SoundFont.all().map(f => ({ id: f.id, name: f.name }))],
    'sound.search': ['{query, drums, font}  Finds instruments by name or family', async a => {
      let out = [];
      for (let f of a.font ? [font(a.font)] : SoundFont.all()) {
        await f.open();
        for (let x of SoundFont.catalog(f, !!a.drums, a.query || '')) out.push({ font: f.id, bank: x.bank, prog: x.prog, name: x.name, family: x.family });
      }
      return out;
    }],
    'sound.set': ['{track, font, bank, prog} or {track, builtIn: true}  Also: tune, cut, a, r (SoundFont sounds); w1, t1, l1, w2, t2, l2, ft, cut, res, a, d, s, r (built-in synth). Waves: Saw, Square, Sine, Metal (a clean bell-like ring, about as long as Decay), Noise (pitch makes it brighter), Resonator (an object struck or scraped: pitch is its size, Release how long it rings, velocity how hard it is hit; a short Attack strikes it, Sustain above 0 scrapes it while held)', async a => {
      if (a.builtIn) delete playable(a.track).inst;
      else if (a.font !== undefined) {
        let f = font(a.font);
        await f.open();
        let t = playable(a.track), x = f.presets.find(x => x.bank === +a.bank && x.prog === +a.prog) || fail(`${f.name} has no instrument ${a.bank}:${a.prog}`);
        if ((x.bank === 128) !== (t.type === 'drums')) fail(t.type === 'drums' ? 'Drum tracks need a drum kit (bank 128)' : 'Drum kits need a drum track');
        await SoundFont.load({ font: f.id, bank: x.bank, prog: x.prog });
        playable(a.track).inst = newInst(f.id, f.name, x.bank, x.prog, x.name);
      }
      let t = playable(a.track);
      if (t.inst) knobs('inst', t.inst, a);
      else if (t.synth) {
        for (let dev of ['osc1', 'osc2', 'filter', 'env']) knobs(dev, t.synth, a);
        for (let w of ['w1', 'w2']) if (a[w] !== undefined) t.synth[w] = oneOf(a[w], WAVE_NAMES, w);
        if (a.ft !== undefined) t.synth.ft = oneOf(a.ft, ['Low', 'Band', 'High'], 'ft');
      }
      return t.inst || t.synth;
    }],
    'sound.addFont': ['{name}  POST an SF2 or SF3 to /file', async a => {
      let { font, kept } = await SoundFont.add(toFile(a));
      return { id: font.id, name: font.name, kept };
    }],
    'arp.set': ['{track or pattern, on, mode: Up|Down|Both|Random, rate (ticks), oct, gate}  Playback only; notes stay as written', a => {
      if (a.pattern !== undefined) return setArp(pattern(a.pattern).arp, a);
      return setArp(track(a.track).arp || fail('Arpeggios work on synth tracks'), a);
    }],

    'notes.list': ['{track, from, to, lo, hi}', a => inRange(a).sort((x, y) => x.s - y.s || x.p - y.p)],
    'notes.add': ['{track, notes: [{p, s, d, v}], pattern, copy, select}  v is 5 to 100. pattern: also makes them a pattern of that name. copy: adds to that copy and its linked ones', addNotes],
    'notes.replace': ['{track, from, to, notes, pattern, select}  Swaps everything that starts in a range for new notes', a => {
      let old = inRange({ track: a.track, from: a.from ?? fail('from?'), to: a.to ?? fail('to?') });
      if (old.length) G.remove(song(), new Set(old.map(n => n.id)));
      return addNotes(a);
    }],
    'notes.select': ['{..notes} or {none: true}', a => (a.none ? app.select([], null) : edit({ ...a, select: true }, () => {}))],
    'notes.remove': ['{..notes}', a => edit({ ...a, select: false }, G.remove)],
    'notes.move': ['{..notes, by}  Ticks, later or (negative) earlier. Moving a whole pattern copy moves only that copy', a => edit(a, (s, sel) => G.moveInTime(s, sel, num(a.by, 'by')))],
    'notes.transpose': ['{..notes, semitones} or {..notes, steps}  steps are scale degrees in the key', a => edit(a, (s, sel) => {
      let was = JSON.stringify(s), by = a.steps !== undefined ? p => M.stepInScale(p, s.key, num(a.steps, 'steps')) : p => p + num(a.semitones, 'semitones');
      if (a.steps === undefined) app.hint = { pitch: 'semis' };
      G.transpose(s, sel, by);
      if (JSON.stringify(s) === was) fail('That would go out of range');
    })],
    'notes.resize': ['{..notes, by} or {..notes, d}  Changes length by, or to, some ticks', a => edit(a, (s, sel) => {
      if (a.d === undefined) return G.resize(s, sel, num(a.by, 'by'));
      for (let id of sel) { let n = G.allNotes(s).find(n => n.id === id); G.resize(s, new Set([id]), num(a.d, 'd') - n.d); }
    })],
    'notes.velocity': ['{..notes, v} or {..notes, by}', a => edit(a, (s, sel) => {
      if (a.v !== undefined) return G.setVelocity(s, sel, clamp(num(a.v, 'v'), 5, 100));
      let todo = G.allNotes(s).filter(n => sel.has(n.id)).map(n => [n.id, clamp(n.v + num(a.by, 'by'), 5, 100)]);
      for (let [id, v] of todo) G.setVelocity(s, new Set([id]), v);
    })],
    'notes.reverse': ['{..notes}', a => edit(a, G.reverse)],
    'notes.arpeggiate': ['{..notes, on, mode, rate, oct, gate}  Makes them a pattern if they aren\'t one', a => {
      let sel = ids(a), c = G.copies(song()).find(c => c.notes.length === sel.size && c.notes.every(n => sel.has(n.id))), f = c || G.pattern(song(), sel);
      if (trackOf(sel).type !== 'synth') fail('Arpeggios work on synth tracks');
      let g = song().patterns.find(g => g.id === f.g);
      setArp(g.arp, { on: true, ...a });
      show(a, sel);
      return { pattern: g.name, arp: g.arp };
    }],
    'notes.copy': ['{..notes}  To the clipboard the user shares', a => { copyNotes(ids(a)); }],
    'notes.cut': ['{..notes}', a => { let sel = ids(a); copyNotes(sel); G.remove(song(), sel); }],
    'notes.paste': ['{track, at, select}  Unlinked notes', a => {
      let at = time(a.at ?? app.playheadSnapped());
      return addNotes({ track: a.track, select: a.select, notes: (app.clipboard || fail('Nothing is copied')).map(n => ({ ...n, s: n.s + at })) });
    }],
    'notes.duplicate': ['{..notes, at, select}  Unlinked notes, right after the originals unless at is given', a => {
      let sel = ids(a), t = trackOf(sel), ns = t.notes.filter(n => sel.has(n.id)), s0 = Math.min(...ns.map(n => n.s)), e0 = Math.max(...ns.map(n => n.s + n.d));
      let at = a.at === undefined ? s0 + Math.ceil((e0 - s0) / BEAT) * BEAT : time(a.at);
      return addNotes({ track: t.id, select: a.select, notes: ns.map(({ p, s, d, v }) => ({ p, s: s - s0 + at, d, v })) });
    }],

    'pattern.list': ['', patterns],
    'pattern.create': ['{..notes, name}', a => {
      let sel = ids(a), f = G.pattern(song(), sel), g = song().patterns.find(g => g.id === f.g);
      if (a.name) g.name = G.uniqueName({ patterns: song().patterns.filter(x => x !== g) }, a.name);
      show(a, sel, f);
      return { pattern: g.name, id: g.id, copy: f.g + '/' + f.c };
    }],
    'pattern.place': ['{pattern or copy, at, track, from, to, reverse, semitones, steps, invert, speed, follow, fit, select}  Adds a linked copy. With any of from to fit, a variation: see pattern.vary', a => {
      let c = a.copy ? copyOf(a.copy) : G.copies(song(), pattern(a.pattern).id).find(c => !c.shape) || fail('That pattern has no copies'), t = playable(a.track ?? c.track);
      let f = G.placeCopy(song(), c, t, time(a.at), shapeArgs(a)), made = copyOf(f.g + '/' + f.c);
      show(a, made.notes.map(n => n.id), f);
      return { copy: made.key, ...(made.shape ? { shape: shapeOut(made) } : {}) };
    }],
    'pattern.vary': ['{copy, from, to, reverse, semitones, steps, invert, speed: 0.25|0.5|1|2|4, follow: all|rhythm|pitches, fit}  Makes a copy a variation of another, which follows every edit to it: from and to (ticks from the source copy\'s start) crop it, reverse plays it backwards, semitones and steps (scale degrees) transpose it, invert turns it upside down in the key around its first note, speed 0.5 is twice as slow (augmentation) and 2 twice as fast (diminution). follow: rhythm shares only the timing and leaves its pitches its own, pitches the other way round. fit: true moves its notes to the chords where it plays, heard from the parts that don\'t follow and from chord.set, and moves them again when the chords change. Leave any out to keep it', a => {
      let c = copyOf(a.copy), err = G.reshape(song(), c, shapeArgs(a) || {});
      if (err) fail(err);
      return shapeOut(copyOf(a.copy));
    }],
    'pattern.harmonize': ['{copy, voice: "3rd above"|"3rd below"|"6th above"|"6th below", select}  Adds a second voice to a copy: a linked variation at the same time, singing chord notes under chord notes and moving in parallel between them. It follows the chords, and the line it belongs to', a => {
      let f = G.harmonize(song(), copyOf(a.copy), VOICES[oneOf(a.voice ?? '3rd below', Object.keys(VOICES), 'voice')]), made = copyOf(f.g + '/' + f.c);
      show(a, made.notes.map(n => n.id), f);
      return { copy: made.key, shape: shapeOut(made) };
    }],
    'counterpoint.write': ['{cantus: selection|track|random, ..notes, species: 1|2|3|4|5|free, voices: 2|3|4 (the cantus included), place: low|middle|high (where the cantus is), mode, lo, hi, strict, parallels, dissonance: none|species|loose, every, linked, seed, length, at, again}  Writes voices by the rules of counterpoint against a melody, each on its own new track. The melody (the cantus firmus) is the notes chosen by ids, copy or track, from and to; or the selection; or, with random, a new one of length notes, at `at`. species: note against note, two, four, suspensions, all mixed, or free. mode: another mode on the key\'s root. lo, hi: the lowest and highest pitch for the new voices. strict false bends more. parallels false allows parallel fifths and octaves. every: measures of this many ticks along the song (a bar, half a bar, 8 for a beat) instead of the melody\'s own notes; best for any melody with mixed rhythms. chords (on unless false): plays the chords heard in the other tracks, and passes between them by step. In a song, start with species free and every a bar. The voices follow the melody from then on: when its notes change, the ones that no longer fit change too, in the same undo step. linked: the voices also come along with every copy of the melody\'s pattern. seed: other numbers give other lines, the same number the same ones. again: true replaces the last one. Returns the rules it couldn\'t keep', a => {
      let last = app.written, cantus = null, kind = a.again ? 'again' : a.cantus === undefined ? (a.track !== undefined && a.from === undefined && a.to === undefined && !a.ids ? 'track' : 'selection') : oneOf(a.cantus, ['selection', 'track', 'random'], 'cantus');
      if (kind === 'again' && !last) fail('Nothing to write again: call it without again first');
      if (kind !== 'random') {
        let sel = kind === 'again' ? new Set(last.cantus) : kind === 'track' ? new Set(playable(a.track).notes.filter(n => (a.from === undefined || n.s >= time(a.from)) && (a.to === undefined || n.s < time(a.to))).map(n => n.id)) : ids(a), t = trackOf(sel);
        if (t?.type !== 'synth') fail('The melody has to be on an instrument track');
        cantus = { track: t, notes: t.notes.filter(n => sel.has(n.id)) };
      }
      if (kind === 'again') { song().tracks = song().tracks.filter(t => !last.tracks.includes(t.id)); G.prune(song()); }
      let species = SPECIES.find(x => String(x) === String(a.species ?? 1)) ?? fail('species is one of 1, 2, 3, 4, 5, free'), voices = [2, 3, 4].includes(+(a.voices ?? 2)) ? +(a.voices ?? 2) : fail('voices is 2, 3 or 4');
      let place = oneOf(a.place ?? 'low', voices === 2 ? ['low', 'high'] : ['low', 'middle', 'high'], 'place');
      let out = app.counterpoint({
        cantus, species, voices, place, mode: a.mode === undefined ? '' : oneOf(a.mode, M.MODE_NAMES, 'mode'), length: a.length === undefined ? 10 : clamp(Math.round(num(a.length, 'length')), 5, 24), at: a.at === undefined ? Math.ceil(app.pos / app.bar - 0.001) * app.bar : time(a.at),
        ...(a.lo !== undefined && { lo: pitch(a.lo) }), ...(a.hi !== undefined && { hi: pitch(a.hi) }), strict: a.strict !== false, parallels: a.parallels !== false, dissonance: oneOf(a.dissonance ?? 'species', DISSONANCE, 'dissonance'), every: a.every === undefined ? 0 : Math.max(0, num(a.every, 'every')), chords: a.chords !== false, linked: !!a.linked, seed: a.seed === undefined ? (kind === 'again' ? last.seed + 1 : 0) : Math.round(num(a.seed, 'seed')),
      });
      return { seed: app.written.seed, cantus: out.cantus.track.name, tracks: out.tracks.map(t => ({ id: t.id, name: t.name, notes: t.notes.length })), broken: out.broken.map(b => ({ rule: b.text, at: barOf(b.at) })) };
    }],
    'counterpoint.link': ['{melody: copy, lines: [copy, ..], species, voices, place, mode, lo, hi, strict, parallels, dissonance, every, seed}  Makes lines that are there already follow a melody, without changing them now. The settings say how they were written, as in counterpoint.write', a => {
      let home = copyOf(a.melody), lines = [a.lines ?? []].flat().map(x => copyOf(x)), voices = a.voices ?? lines.length + 1, place = a.place ?? 'low', mine = place === 'low' ? 0 : place === 'high' ? voices - 1 : 1;
      if (!lines.length) fail('Which lines? Give their pattern copies');
      if (lines.some(l => l.g === home.g)) fail('A melody can\'t follow itself');
      for (let l of lines) Follow.unlink(song(), l.g);
      let free = [...Array(voices).keys()].filter(i => i !== mine);
      let r = Follow.link(song(), { home, lines: lines.map((l, i) => ({ place: free[i], g: l.g, c: l.c, gap: a.gap || 0 })), seed: a.seed ?? 0, opts: app.counterOpts({ ...a, species: SPECIES.find(x => String(x) === String(a.species ?? 1)), voices, place, lo: a.lo === undefined ? undefined : pitch(a.lo), hi: a.hi === undefined ? undefined : pitch(a.hi) }) });
      return { id: r.id, lines: r.lines.length };
    }],
    'counterpoint.unlink': ['{pattern}  The lines of this pattern keep their notes and stop following their melody', a => { Follow.unlink(song(), pattern(a.pattern).id); }],
    'counterpoint.links': ['Which patterns follow which melodies, and how they were written', () => (song().counters || []).map(r => ({ id: r.id, melody: song().patterns.find(p => p.id === r.g)?.name, copy: r.g + '/' + r.c, lines: r.lines.map(l => ({ pattern: song().patterns.find(p => p.id === l.g)?.name, copy: l.g + '/' + l.c, gap: l.gap })), seed: r.seed, ...r.opts }))],
    'pattern.fork': ['{copy, name, select}  Makes the copy a new, independent pattern', a => {
      let f = G.fork(song(), copyOf(a.copy)), g = song().patterns.find(g => g.id === f.g);
      if (a.name) g.name = G.uniqueName({ patterns: song().patterns.filter(x => x !== g) }, a.name);
      show(a, copyOf(f.g + '/' + f.c).notes.map(n => n.id), f);
      return { pattern: g.name, id: g.id, copy: f.g + '/' + f.c };
    }],
    'pattern.unlink': ['{copy}  Turns one copy back into ordinary notes', a => G.unlink(song(), copyOf(a.copy))],
    'pattern.rename': ['{pattern, name}', a => { let g = pattern(a.pattern); g.name = G.uniqueName({ patterns: song().patterns.filter(x => x !== g) }, String(a.name).trim() || g.name); }],

    'media.import': ['{track, at, name}  POST audio or video to /file', async a => {
      let t = a.track === undefined ? null : track(a.track), file = toFile(a);
      await app.importFile(file, t?.id, a.at === undefined ? app.playheadSnapped() : time(a.at));
      return app.clip() || fail(app.state.message || `Couldn't import ${file.name}`);
    }],
    'clip.move': ['{id, to}', a => { clip(a.id).s = time(a.to); }],
    'clip.remove': ['{id}', a => { clip(a.id); for (let t of song().tracks) if (t.clips) t.clips = t.clips.filter(c => c.id !== a.id); }],
    'clip.select': ['{id}', a => {
      clip(a.id);
      app.state.trackId = song().tracks.find(t => t.clips?.some(c => c.id === a.id)).id;
      app.select([], null);
      app.clipId = a.id;
    }],

    'view.set': ['{bar, bars: 2|4|8|16, top (pitch), tool: select|draw|erase, snap: 1/4|1/8|1/16|Off, scaleOnly, stayInKey, score: show the written score, chords: show the Chords panel, counterpoint: show the Counterpoint panel, roles: color notes by what they are to their chord (yellow root, green third, cream fifth, violet seventh or sixth, blue passing, red tension) instead of by pattern}', a => {
      let { state } = app, { view } = state;
      if (a.bar !== undefined) view.bar = clamp(Math.round(num(a.bar, 'bar')) - 1, 0, 999);
      if (a.bars !== undefined) view.bars = [2, 4, 8, 16].includes(a.bars) ? a.bars : fail('bars is 2, 4, 8 or 16');
      if (a.top !== undefined) view.top = clamp(pitch(a.top), 31, 119);
      if (a.tool !== undefined) state.tool = oneOf(a.tool, ['select', 'draw', 'erase'], 'tool');
      if (a.snap !== undefined) state.snap = oneOf(a.snap, ['1/4', '1/8', '1/16', 'Off'], 'snap');
      for (let k of ['scaleOnly', 'stayInKey']) if (a[k] !== undefined) state[k] = !!a[k];
      if (a.score !== undefined) app.actions.toggleScore(!!a.score);
      if (a.roles !== undefined) app.actions.toggleRoles(!!a.roles);
      if (a.chords !== undefined && !!a.chords !== state.harmony) app.actions.toggleHarmony(!!a.chords);
      if (a.counterpoint !== undefined) app.actions.toggleCounterpoint(!!a.counterpoint);
    }],
  };
  let clip = id => song().tracks.flatMap(t => t.clips || []).find(c => c.id === id) || fail(`No clip ${id}`);
  let copyNotes = sel => {
    let ns = G.allNotes(song()).filter(n => sel.has(n.id)), s0 = Math.min(...ns.map(n => n.s));
    app.clipboard = ns.map(({ p, s, d, v }) => ({ p, s: s - s0, d, v }));
  };

  // One at a time, never in the middle of the user's drag, and undone if they fail.
  let queue = Promise.resolve();
  // These don't edit the song, so they needn't wait: stopping has to work at once, and exporting mustn't hold up the rest.
  let free = new Set(['session.get', 'session.start', 'session.mic', 'session.speak', 'session.join', 'session.leave', 'session.newEditLink', 'session.remove', 'ping', 'page.reload', 'ops', 'state.get', 'song.get', 'chord.list', 'song.export', 'song.exportWav', 'song.exportSections', 'song.exportSelected', 'section.select', 'section.list', 'eq.presets', 'eq.get', 'voice.status', 'voice.list', 'voice.install', 'voice.remove', 'voice.sing', 'voice.stop', 'lyrics.list', 'eq.open', 'eq.close', 'eq.bypass', 'transport.get', 'transport.pause', 'transport.stop', 'ui.say', 'ui.tip', 'ui.untip', 'ui.targets', 'debug.audio']);
  let now = async (op, args) => {
    try { return JSON.parse(JSON.stringify((await ops[op][1](args)) ?? null)); } finally { d.update(); }
  };
  return (op, args) => free.has(op) ? now(op, args) : (queue = queue.catch(() => {}).then(async () => {
    let [, fn] = ops[op] || fail(`No operation "${op}". Try "ops"`);
    for (let i = 0; app.dragging && i < 100; i++) await new Promise(r => setTimeout(r, 100));
    if (app.dragging) fail('The user is busy dragging something');
    // Undo and redo make their own changes, and in a session wait for the master: that mustn't hold up what comes in.
    if (op === 'history.undo' || op === 'history.redo') return now(op, args);
    app.batching = true;
    try {
      let out = await fn(args);
      out = out === undefined ? null : JSON.parse(JSON.stringify(out));
      app.batching = false;
      // On a peer in a live session, the change goes to the master: the answer waits until the master has applied it.
      await app.commit('harness');
      await app.following; // So whoever asks next finds the counterpoint as it is after this
      return out;
    } catch (err) {
      app.batching = false;
      app.hint = null;
      if (JSON.stringify(song()) !== app.saved) app.load(JSON.parse(app.saved));
      throw err;
    } finally { d.update(); }
  }));
}

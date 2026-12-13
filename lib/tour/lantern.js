// What parts 1 to 4 share: they build "Lantern in the Fog", in D harmonic minor, while it loops. Parts 2 to 4 each open the
// song as the part before left it (start-2.json and so on), so any of them can be played first.
import { slug } from '../tips.js';

export let BAR = 32, END = 8 * BAR;
export let D = { D2: 38, G2: 43, A2: 45, Bb2: 46, D3: 50, G3: 55, A3: 57, Bb3: 58, Cs4: 61, D4: 62, E4: 64, F4: 65, G4: 67, A4: 69, Bb4: 70, D5: 74, E5: 76, F5: 77, G5: 79, A5: 81 };
export let CHORDS = [[D.D4, D.F4, D.A4], [D.Bb3, D.D4, D.F4], [D.G3, D.Bb3, D.D4], [D.A3, D.Cs4, D.E4]];
export let CHORD_NAMES = ['D minor', 'B♭ major', 'G minor', 'A major'];
let NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'B♭', 'B'];
export let nm = p => NAMES[p % 12];
export { slug };

let FILES = { 1: '../../songs/Lantern in the Fog.sin.json', 2: './start-2.json', 3: './start-3.json', 4: './start-4.json' };
let words = s => s.split(/\s+/).filter(Boolean).length;
let read = (title, text) => Math.min(20, Math.max(6, 4 + words(title + ' ' + text) * 0.4));
let spot = (track, n) => `PianoRoll-spot--tr${slug(track)}-t${n.s}-n${n.p}`;
export let noteCls = (pattern, n) => `PianoRoll-note--${pattern ? 'p' + slug(pattern) + '-' : ''}t${String(n.s).replace('.', '_')}-n${n.p}`;

export let lantern = t => {
  let { sin, wait } = t;

  // Opens the song this part starts from, with all 8 bars looping.
  let begin = async (part, track) => {
    let res = await fetch(new URL(FILES[part], import.meta.url));
    if (!res.ok) throw new Error(`Couldn't load the song for part ${part}`);
    await sin('song.open', { song: await res.json() });
    await sin('transport.loop', { on: true, from: 0, to: END });
    await sin('track.select', { track });
    await sin('view.set', { bar: 1, bars: 8, tool: 'select', snap: '1/8', scaleOnly: true, stayInKey: true, score: false, chords: false, roles: false });
    await sin('transport.play', { from: 0 });
  };

  // Points at something and leaves the tip up.
  let point = async (target, title, text, o = {}) => {
    if (t.fast) return;
    if (o.id === 'menu') await unpoint('main');
    await sin('ui.tip', { target, title, text, id: o.id || 'main', ...(o.side ? { side: o.side } : {}) }).catch(err => console.warn(`No tip: ${err.message.slice(0, 160)}`));
  };
  // Points, and waits long enough to read it (or o.secs).
  let say = async (target, title, text, o = {}) => {
    await point(target, title, text, o);
    await wait(o.secs ?? (o.q ? Math.max(4, read(title, text) * 0.65) : read(title, text)));
  };
  // Narration that isn't about any one control sits under the Sin title.
  let note = (title, text, o = {}) => say('Header-title', title, text, { side: 'bottom', ...o });
  let unpoint = id => sin('ui.untip', id ? { id } : {});

  let loop = async (a, b) => {
    let from = (a - 1) * BAR, to = b * BAR;
    await sin('transport.loop', { on: true, from, to });
    let { at } = await sin('transport.get');
    if (at < from || at >= to) await sin('transport.seek', { to: from });
  };
  // Moves a value in steps, so the change can be heard as it happens.
  let sweep = async (set, from, to, secs) => {
    let steps = Math.max(2, Math.round(secs * 8));
    for (let i = 1; i <= steps; i++) {
      await set(from + ((to - from) * i) / steps);
      await wait(secs / steps);
    }
  };
  let sweepLog = (set, from, to, secs) => sweep(x => set(Math.round(Math.exp(x))), Math.log(from), Math.log(to), secs);

  // Draws a note the way a user would: points at the spot, then it appears, sounding as it's drawn.
  let draw = async (track, n, title, text, o = {}) => {
    await point(spot(track, n), title, text, { side: o.side });
    await wait(o.pre ?? 1.6);
    if (!t.fast) await sin('keys.play', { track, notes: [{ p: n.p, s: 0, d: Math.min(n.d, 8), v: n.v }] }).catch(() => {});
    let r = await sin('notes.add', { track, notes: [n], ...(o.copy ? { copy: o.copy } : {}) });
    await wait(o.post ?? 1);
    return r.ids[0];
  };
  let copiesOf = async name => (await sin('pattern.list')).find(g => g.name === name).copies.sort((a, b) => a.from - b.from);
  let notesIn = (track, from, to) => sin('notes.list', { track, from, to });
  // Puts the playhead on a bar, then presses Place copy at playhead.
  let placeAt = async (copy, bar, o = {}) => {
    await sin('notes.select', { copy });
    await point(`PianoRoll-bar--b${bar}`, o.title ?? '', o.click ?? `Click ${bar}: the playhead jumps to bar ${bar}.`);
    await wait(o.pre ?? 2.5);
    await sin('transport.seek', { to: (bar - 1) * BAR });
    await wait(o.mid ?? 1);
    await point('Pattern-placeCopy', '', o.press ?? 'Then press "Place copy at playhead".', { side: 'left' });
    await wait(o.pre ?? 2.5);
    let r = await sin('pattern.place', { copy, at: (bar - 1) * BAR, select: true });
    await wait(o.post ?? 1.2);
    return r.copy;
  };
  return { sin, wait, begin, point, say, note, unpoint, loop, sweep, sweepLog, draw, copiesOf, notesIn, placeAt };
};

#!/usr/bin/env node
// A flamenco theory lesson that plays, loops and writes itself in the open Sin page, over the bridge (npm start).
//
//   node docs/flamenco/flamenco.mjs [--from <chapter>] [--speed 1] [--check]
//
// It starts a blank song and leaves the finished piece open. --from writes the earlier chapters at once. --speed sets how long
// tips stay. The lesson waits while Sin's tab is hidden. --check runs everything silently without waiting, and lists tips whose target isn't on the page (--no-tips skips those).
// One quarter note is 8 ticks. Bars have 6 beats, so a 12-count compás is two bars, or one bar at double speed.
let args = process.argv.slice(2), opt = (n, or) => { let i = args.indexOf('--' + n); return i < 0 ? or : +args[i + 1] || or; };
let check = args.includes('--check'), speed = opt('speed', 1), first = opt('from', 1);
let TEMPO = 112, TICK = 60 / TEMPO / 8, beats = 6, fast = check, missing = [];

async function rpc(op, a = {}, timeoutMs = 60000) {
  let res = await fetch(`http://127.0.0.1:${process.env.SIN_BRIDGE_PORT || 8786}/rpc`, { method: 'POST', body: JSON.stringify({ op, args: a, timeoutMs }) });
  let out = await res.json();
  if (!out.ok) throw new Error(`${op}: ${out.error}`);
  return out.result;
}

// Nothing is written out of sight: before notes change on a track, the page selects that track and shows where they go.
let TOPS = { Guitar: 69, Falseta: 76, Cante: 76, Palmas: 50, Cajon: 50 }, trackOf = {}, shown = null;
async function focus(track) {
  if (shown === track) return;
  await rpc('track.select', { track });
  await rpc('view.set', { top: TOPS[track] });
  shown = track;
  await sleep(0.5);
}
async function seen(track) {
  if (!check) return;
  let { selected } = await rpc('state.get');
  if (selected.track !== track) throw new Error(`Writing on ${track} while ${selected.track} is selected`);
}
async function sin(op, a = {}) {
  let track = op === 'pattern.place' ? trackOf[a.pattern] : /^notes\.(add|remove|transpose|velocity)$/.test(op) ? a.track : null;
  if (track) { await focus(track); await seen(track); }
  if (op === 'notes.add' && a.pattern) trackOf[a.pattern] = a.track;
  return rpc(op, a);
}
let batch = (...ops) => rpc('batch', { ops: ops.map(([op, a = {}]) => ({ op, args: a })) });
// Places copies one track at a time, so each track's arrive while you're looking at it.
async function placeAll(...ops) {
  for (let track of new Set(ops.map(([, a]) => trackOf[a.pattern]))) {
    await focus(track);
    await seen(track);
    await batch(...ops.filter(([, a]) => trackOf[a.pattern] === track));
    await sleep(0.7);
  }
}
let sleep = secs => fast ? null : new Promise(r => setTimeout(r, secs * 1000));
let ticks = n => sleep(n * TICK);
let reading = text => Math.max(4, 1.8 + text.split(/\s+/).length / 2.6) / speed;

// Browsers don't draw hidden tabs, and a tip answers once it's drawn. So this waits until the tab is in front.
async function pointAt(tip) {
  for (let said = false; ; said = true) {
    try { return await rpc('ui.tip', tip, 5000); } catch (err) {
      if (!/timeout/.test(err.message)) throw err;
      if (!said) console.log("  Waiting for Sin's tab to be in front...");
    }
  }
}
async function tip(target, title, text, { act, after = 0.6, side = 'auto' } = {}) {
  if (!fast || (check && !args.includes('--no-tips'))) await pointAt({ id: 1, target, title, text, side }).catch(err => { missing.push(`${title}: ${err.message.slice(0, 120)}`); console.warn(`  no tip: ${title} (${target})`); });
  if (!fast) console.log(`  ${title}`);
  await sleep(reading(title + ' ' + text));
  if (act) await act();
  await sleep(after);
  await sin('ui.untip', { id: 1 });
  shown = null; // Pointing at a note selects its track
  await sleep(0.4);
}
let view = (at, bars, top) => sin('view.set', { bar: Math.floor(at / (beats * 8)) + 1, bars, top });
let show = async (track, at, bars) => { await rpc('track.select', { track }); await view(at, bars, TOPS[track]); shown = track; };

// Moves the loop on. The music plays through to the new place instead of jumping.
async function go(from, to) {
  await sin('transport.loop', { from, to });
  if (fast) return;
  let now = await sin('transport.get');
  if (!now.playing || now.at >= to) { await sin('transport.pause'); await sin('transport.play', { from }); return; }
  while (now.playing && now.at < from) { await sleep(0.1); now = await sin('transport.get'); }
}

/* The music */

let CHORD = { // As a guitarist fingers them, low string first
  E: ['E2', 'B2', 'E3', 'G#3', 'B3', 'E4'], Am: ['A2', 'E3', 'A3', 'C4', 'E4'], G: ['G2', 'B2', 'D3', 'G3', 'B3', 'G4'], F: ['F2', 'C3', 'F3', 'A3', 'C4', 'F4'],
  Fopen: ['F2', 'C3', 'F3', 'A3', 'B3', 'E4'], Eb9: ['E2', 'B2', 'E3', 'G#3', 'B3', 'F4'], C: ['C3', 'E3', 'G3', 'C4', 'E4'], G7: ['G2', 'B2', 'D3', 'G3', 'B3', 'F4'],
  B7: ['B2', 'D#3', 'A3', 'B3', 'F#4'], A: ['A2', 'E3', 'A3', 'C#4', 'E4'], Bb: ['A#2', 'F3', 'A#3', 'D4', 'E4'], Dm: ['D3', 'A3', 'D4', 'F4'], C7: ['C3', 'E3', 'A#3', 'C4', 'E4'],
};
let n = (p, s, d, v = 78) => ({ p, s, d, v });
let line = (at, list) => list.map(([p, s, d, v]) => n(p, at + s, d, v ?? 80));
// A strum crosses the strings one after the other. Up strokes catch only the top three.
let strum = (name, at, d, v, up = false) => (up ? CHORD[name].slice(-3).reverse() : CHORD[name]).map((p, i) => n(p, at + i * 0.09, Math.max(0.5, d - i * 0.09), Math.max(20, v - i)));
let strums = (at, list) => list.flatMap(([name, s, d, v, up]) => strum(name, at + s, d, v, up));
let claps = (at, list, p = 39) => list.map(([s, v]) => n(p, at + s, 2, v));
let ACCENTS = [3, 6, 8, 10, 12], tickOf = count => (count - 1) * 8;
// The compás, one chord for each count, louder on the accents.
let marking = (at, chords) => chords.flatMap((c, i) => c ? strum(c, at + i * 8, 7, ACCENTS.includes(i + 1) ? 82 : 46, !ACCENTS.includes(i + 1) && i % 3 === 1) : []);
let SOLEA = ['Eb9', 'E', 'F', 'F', 'F', 'Fopen', 'Fopen', 'Fopen', 'Fopen', 'E', 'E', 'E'];
let FALSETA = [['E4', 0, 4], ['F4', 4, 4], ['G#4', 8, 4], ['B4', 12, 4], ['C5', 16, 8, 92], ['B4', 24, 4], ['A4', 28, 4], ['G#4', 32, 4], ['A4', 36, 4], ['F4', 40, 8, 92], ['A4', 48, 4], ['G4', 52, 4], ['F4', 56, 8, 90], ['G4', 64, 4], ['F4', 68, 4], ['E4', 72, 20, 96]];

// Writes groups of notes one after the other, so you see them arrive, then makes them one pattern.
async function write(track, name, groups, gap = 0.3) {
  let ids = [];
  for (let g of groups) { ids.push(...(await sin('notes.add', { track, notes: g })).ids); await sleep(gap); }
  let made = await sin('pattern.create', { ids, name });
  trackOf[name] = track;
  await sin('notes.select', { none: true });
  return { ids, made };
}
let place = (pattern, at, o = {}) => ['pattern.place', { pattern, at, ...o }];
let each = list => list.map(x => [x]);
let note = (pattern, t, p) => `PianoRoll-note--p${pattern}-t${t}-n${p}`;
let spot = (track, t, p) => `PianoRoll-spot--tr${track}-t${t}-n${p}`;
// Starts a section: labels it, shows its bars, and lets the playhead run on into it.
async function section(name, from, to, bars = 2, loopTo = to) {
  await sin('section.add', { name, from, to });
  await view(from, bars, 50);
  shown = null;
  if (from && !fast && (await sin('transport.get')).playing) await sin('transport.loop', { from, to: loopTo });
}

let S = { compas: 0, scale: 96, chords: 192, cadence: 384, pull: 480, solea: 672, buleria: 864, alegrias: 960, seguiriya: 1152, tangos: 1248, fandango: 1440, fin: 1728, end: 2016 };
let barAt = t => `PianoRoll-bar--b${t / 48 + 1}`; // While bars have 6 beats

let chapters = [
  ['Compas', async () => {
    await batch(['song.new'], ['song.set', { name: 'Flamenco, from the clap up', tempo: TEMPO, beats: 6, key: { root: 'E', mode: 'phrygian' } }],
      ['track.set', { track: 'Drums', name: 'Palmas', vol: 0.7, rev: 0.22 }], ['track.set', { track: 'Lead', name: 'Guitar', vol: 0.85, rev: 0.25, dly: 0 }],
      ['track.add', { type: 'synth', name: 'Falseta', vol: 0.95, rev: 0.28, dly: 0 }], ['track.add', { type: 'synth', name: 'Cante', vol: 0.6, rev: 0.4, dly: 0.05 }], ['track.add', { type: 'drums', name: 'Cajon', vol: 0.6, rev: 0.15 }]);
    for (let [track, bank, prog] of [['Guitar', 0, 24], ['Falseta', 0, 24], ['Cante', 0, 69], ['Palmas', 128, 0], ['Cajon', 128, 32]]) await sin('sound.set', { track, font: 'generaluser', bank, prog });
    await sin('track.set', { track: 'Cante', mono: true, glide: 0.06 });
    await sin('view.set', { scaleOnly: false, stayInKey: false, score: true, chords: false, roles: true, snap: '1/8', tool: 'select' });
    await show('Palmas', 0, 2);
    await section('Compás', 0, 96);
    await tip('Header-title', 'Flamenco, from the clap up', 'We’ll build flamenco one layer at a time: rhythm, scale, harmony, then the styles, called palos. Everything loops while it’s written.', { side: 'bottom' });
    await tip('PianoRoll-bar--b1', 'Compás comes first', 'Compás is flamenco’s rhythmic cycle. Many palos use twelve counts. Here one count is one beat, so a cycle fills two bars.');
    let soft = await sin('notes.add', { track: 'Palmas', notes: claps(0, Array.from({ length: 12 }, (_, i) => [i * 8, 34])) });
    await go(0, 96);
    await tip(spot('palmas', 0, 39), 'Twelve even claps', 'Hand clapping is called palmas. These are all equally soft, so you can’t hear where the cycle begins. It needs accents.', { after: 2 });
    await focus('Palmas');
    for (let c of ACCENTS) { await sin('notes.velocity', { ids: [soft.ids[c - 1]], v: 98 }); await sleep(1); }
    await sin('pattern.create', { ids: soft.ids, name: 'Palmas 12' });
    trackOf['Palmas 12'] = 'Palmas';
    await sin('notes.select', { none: true });
    await tip(note('palmas_12', tickOf(3), 39), 'Accents: 3, 6, 8, 10, 12', 'Count along: 1 2 THREE, 4 5 SIX, 7 EIGHT, 9 TEN, 11 TWELVE. Two groups of three, then three groups of two.', { after: 96 * TICK });
    await tip(note('palmas_12', tickOf(10), 39), 'Ten is home', 'Phrases usually resolve on 10, not on 1. Counts 11 and 12 are the breath before the next cycle.', { after: 2 });
    await tip('PianoRoll-score', 'Hemiola: threes against twos', 'Six beats divide as 3+3 or as 2+2+2. The same length, split two ways, is a hemiola. Compás puts one after the other: 3+3, then 2+2+2.', { side: 'top', after: 96 * TICK });
    await tip(note('palmas_12', tickOf(8), 39), 'Why uneven accents help', 'Even accents would sound the same from several starting points. This pattern doesn’t repeat within the cycle, so the accents alone tell you where you are.', { after: 96 * TICK });
    await write('Cajon', 'Cajon 12', [[n(36, 16, 4, 80)], [n(36, 40, 4, 70), n(38, 56, 4, 38)], [n(36, 72, 4, 88), n(38, 88, 4, 42)]], 0.6);
    await tip('TracksList-track--trcajon', 'The cajón', 'This wooden box drum came from Peru, and Paco de Lucía’s group brought it into flamenco in the 1970s. A soft drum kit stands in for it here.', { after: 2 });
  }],

  ['Phrygian', async () => {
    let at = S.scale;
    await section('The Phrygian sound', at, at + 96);
    await placeAll(place('Palmas 12', at), place('Cajon 12', at));
    let up = ['E4', 'F4', 'G4', 'A4', 'B4', 'C5', 'D5', 'E5'].map((p, i) => [p, i * 4, 4, 74]);
    let down = [['D5', 32, 8], ['C5', 40, 8, 90], ['B4', 48, 8], ['A4', 56, 8, 90], ['G4', 64, 4], ['F4', 68, 4], ['E4', 72, 22, 96]];
    await show('Falseta', at, 2);
    await go(at, at + 96);
    await write('Falseta', 'Phrygian scale', each(line(at, [...up, ...down])), 0.28);
    await tip(note('phrygian_scale', at + 72, 64), 'Home is E', 'These are the white keys, but E is home. That’s the Phrygian mode. The line climbs, falls, and lands on count 10.', { after: 96 * TICK });
    await tip('PianoRoll-score', 'The same notes, written down', 'The staff follows everything we write. There are no sharps or flats here, because E Phrygian uses only natural notes.', { side: 'top', after: 2 });
    await tip('NoteTools-roles', 'What the colors mean', 'Colors show each note’s job in its chord. Yellow is the root, green the third, cream the fifth, violet the seventh. Blue notes pass through, and red ones are tension.', { after: 4 });
    await tip(note('phrygian_scale', at + 68, 65), 'The half step above home', 'F sits just one half step above E. That tight F to E fall gives flamenco much of its sound.', { after: 3 });
    let seconds = semitones => Promise.resolve().then(async () => { for (let s of [4, 68]) await sin('notes.transpose', { track: 'Falseta', from: at + s, to: at + s + 4, semitones }); });
    await tip('Display-key', 'One note away from minor', 'Phrygian is the minor scale with a lowered second. Let’s raise F to F♯ for a moment: this is plain E minor. Notice how the gravity goes slack.', { act: async () => { await seconds(1); await sin('song.set', { key: { root: 'E', mode: 'minor' } }); }, after: 96 * TICK * 1.5 });
    await tip(note('phrygian_scale', at + 68, 66), 'And back to Phrygian', 'From E, the steps are half, whole, whole, whole, half, whole, whole. Starting with the half step is what sets this mode apart.', { act: async () => { await seconds(-1); await sin('song.set', { key: { root: 'E', mode: 'phrygian' } }); }, after: 96 * TICK * 1.5 });
    await tip(note('phrygian_scale', at + 68, 65), 'A leading tone from above', 'In major, the seventh sits a half step below home and pushes up into it. Phrygian turns that around: the second sits a half step above and presses down.', { after: 3 });
    await tip(note('phrygian_scale', at + 8, 67), 'Now raise the third', 'On the way up, G becomes G♯. Going down, G stays natural. Listen for the wide step it opens, from F to G♯.', { act: () => sin('notes.transpose', { track: 'Falseta', from: at + 8, to: at + 12, semitones: 1 }), after: 96 * TICK });
    await tip(note('phrygian_scale', at + 8, 68), 'The augmented second', 'F to G♯ is three half steps, but it’s written as a second, because F and G are neighboring letters. That gap between two half steps gives the exotic color.', { after: 96 * TICK });
    await tip(note('phrygian_scale', at + 8, 68), 'Where that scale comes from', 'E, F, G♯, A, B, C, D has the same notes as A harmonic minor, started on its fifth note. Same notes, different home, so a different mode.', { after: 3 });
    await tip(note('phrygian_scale', at + 8, 68), 'Two thirds, one mode', 'Flamenco uses both. G belongs to the falling line, and G♯ makes the home chord major. With G♯ throughout, it’s called Phrygian dominant.', { after: 3 });
  }],

  ['Chords of the mode', async () => {
    let at = S.chords, tri = [['E3', 'G3', 'B3'], ['F3', 'A3', 'C4'], ['G3', 'B3', 'D4'], ['A3', 'C4', 'E4'], ['B3', 'D4', 'F4'], ['C4', 'E4', 'G4'], ['D4', 'F4', 'A4'], ['E3', 'G#3', 'B3', 'E4']];
    let t = i => `PianoRoll-chord--t${at + i * 24}`, chord = i => `PianoRoll-chord--b${(at + i * 24) / 48 + 1}-t${at + i * 24}`, name = i => i % 2 ? t(i) : chord(i);
    await section('Chords of the mode', at, at + 192, 4);
    await placeAll(...[at, at + 96].map(x => place('Cajon 12', x)));
    await show('Guitar', at, 4);
    await go(at, at + 192);
    await write('Guitar', 'Mode chords', tri.map((c, i) => c.map(p => n(p, at + i * 24, 23, 76))), 0.8);
    await tip('PianoRoll-score', 'A chord on every note', 'Take a scale note, skip one, add one, skip one, add one. That’s a triad. Doing it on each note of E Phrygian gives seven chords.', { side: 'top', after: 192 * TICK });
    await tip(note('mode_chords', at, 52), 'Their names', 'Em, F, G, Am, B diminished, C, D minor. In Roman numerals: i, II, III, iv, v°, VI, vii. Capitals are major, small letters minor, and ° is diminished.', { after: 3 });
    await tip(name(4), 'The missing dominant', 'In major and minor keys, a major chord on the fifth note leads home. Here it would be B, D, F: a diminished triad, too unstable to do that job.', { after: 192 * TICK });
    await tip(name(1), 'So the second chord steps in', 'F, the II chord, sits right above home and takes over as the dominant. This is the biggest difference between flamenco harmony and classical harmony.', { after: 3 });
    await tip(name(7), 'And home turns major', 'The mode gives E minor, but flamenco rests on E major. Compare the first chord with the last: only G became G♯.', { after: 192 * TICK });
  }],

  ['Cadence', async () => {
    let at = S.cadence;
    await section('Andalusian cadence', at, at + 96);
    await placeAll(place('Palmas 12', at), place('Cajon 12', at));
    await show('Guitar', at, 2);
    await go(at, at + 96);
    let three = (c, s) => strums(at, [[c, s, 8, 66], [c, s + 8, 7, 44, true], [c, s + 16, 8, 80]]);
    let { ids } = await write('Guitar', 'Cadence', [three('Am', 0), three('G', 24), three('F', 48), strums(at, [['E', 72, 8, 92], ['E', 80, 7, 46, true], ['E', 88, 8, 78]])], 1.1);
    await tip(`PianoRoll-chord--b${at / 48 + 1}-t${at}`, 'The Andalusian cadence', 'A minor, G, F, E. Four chords walk down the Phrygian scale, and E arrives on count 10.', { after: 96 * TICK });
    await tip(`PianoRoll-chord--t${at + 72}`, 'E is home, not a question', 'In A minor, E major would want to go back to A. In flamenco, this E is the place of rest. The numerals are iv, III, II, I.', { after: 3 });
    await show('Guitar', at, 2);
    await tip('PianoRoll-score', 'Read the sharp', 'G♯ is the only sharp in the whole cadence. It’s the raised third you heard in the scale, now inside the home chord.', { side: 'top', after: 3 });
    await tip('PianoRoll-chords', 'F does the pulling', 'In classical harmony the fifth chord leads home. Here it’s the second: F falls a half step to E. Guitarists feel it as tension, then release.', { after: 96 * TICK });
    let spice = (c, c2, s) => strums(at, [[c, s, 8, 66], [c, s + 8, 7, 44, true], [c2, s + 16, 8, 78]]);
    await tip('TracksList-track--trguitar', 'Let the open strings ring', 'So far every chord has been a plain triad. Now, on count 9, the top two strings stay open over F. B and E rub against F and C just before the release.', { act: async () => {
      await sin('notes.remove', { ids, track: 'Guitar' });
      await sin('notes.add', { track: 'Guitar', pattern: 'Open cadence', notes: [...spice('Am', 'Am', 0), ...spice('G', 'G', 24), ...spice('F', 'Fopen', 48), ...strums(at, [['E', 72, 8, 92], ['Eb9', 80, 7, 42], ['E', 88, 8, 78]])] });
    }, after: 96 * TICK * 2 });
    await tip('PianoRoll-score', 'Is it supposed to clash?', 'Yes, for a moment. Notes a half step or a tritone apart sound rough: that’s dissonance. Flamenco puts it on the tension chord, then clears it when E arrives on 10.', { side: 'top', after: 96 * TICK * 2 });
    await tip('PianoRoll-chords', 'A trace of it stays at home', 'On count 11, a soft F brushes the top of E major, and 12 clears it again. If that sounds unsettled, you’re hearing it correctly.', { after: 96 * TICK * 2 });
    await tip('Display-key', 'Two home positions', 'On guitar, E Phrygian is called por arriba, and A Phrygian is por medio. A capo, the cejilla, moves either shape to suit the singer.', { after: 1 });
  }],

  ['Why F pulls to E', async () => {
    let at = S.pull, V = { F: ['F3', 'A3', 'C4'], E: ['E3', 'G#3', 'B3'], F7: ['F3', 'A3', 'C4', 'D#4'], E8: ['E3', 'G#3', 'B3', 'E4'], B7: ['F#3', 'A3', 'B3', 'D#4'] };
    let duo = (a, b, s) => [V[a].map(p => n(p, at + s, 23, 88)), V[b].map(p => n(p, at + s + 24, 23, 70))];
    await section('Why F pulls to E', at, at + 192, 4, at + 96);
    await placeAll(...[at, at + 96].map(x => place('Cajon 12', x)));
    await show('Guitar', at, 4);
    await go(at, at + 96);
    await write('Guitar', 'F to E', [...duo('F', 'E', 0), ...duo('F', 'E', 48)], 0.8);
    await tip(note('f_to_e', at, 57), 'Every voice falls a half step', 'Follow each note: F to E, A to G♯, C to B. All three slide down by the smallest step there is. That’s why F feels so heavy above E.', { after: 96 * TICK * 1.5 });
    await tip('PianoRoll-score', 'Parallel on purpose', 'Classical part-writing avoids fifths that move in parallel, like F–C to E–B. Flamenco embraces them. The sound comes from sliding one hand shape along the neck.', { side: 'top', after: 3 });
    await go(at, at + 192);
    await write('Guitar', 'Two dominants', [...duo('F7', 'E8', 96), ...duo('B7', 'E8', 144)], 0.8);
    await tip(note('two_dominants', at + 96, 63), 'F7 and B7 are cousins', 'First F7 goes to E, then B7 goes to E. Both contain A and D♯, which want to move to G♯ and E. Only the bass differs: it falls a half step, or moves by a fifth.', { after: 192 * TICK });
    await tip(note('two_dominants', at + 144, 63), 'Tritone substitution', 'A and D♯ are a tritone apart, and so are the roots F and B. Jazz swaps such chords and calls it tritone substitution. Flamenco’s II to I works much the same way.', { after: 192 * TICK });
  }],

  ['Solea', async () => {
    let at = S.solea, b = at + 96;
    await section('Soleá', at, at + 192, 4, at + 96);
    await placeAll(...[at, b].flatMap(x => [place('Palmas 12', x), place('Cajon 12', x)]));
    await show('Guitar', at, 4);
    await go(at, at + 96);
    let m = marking(at, SOLEA);
    await write('Guitar', 'Marking', Array.from({ length: 12 }, (_, i) => m.filter(x => x.s >= at + i * 8 && x.s < at + i * 8 + 8)), 0.35);
    await tip('PianoRoll-chords', 'Soleá', 'Slow and serious, soleá is often called the mother of the palos. Its harmony can be this simple: E, tension on F from count 3, and home on 10.', { after: 96 * TICK });
    await tip('PianoRoll-chords', 'Harmonic rhythm', 'How often chords change is the harmonic rhythm. Here E lasts two counts, F seven, and E three. Long tension and a late release make 10 feel like arriving.', { after: 96 * TICK });
    await tip(barAt(at), 'The flat nine', 'Count 1 is E major with an F on top, a flat ninth. Chord and tension sound at once, so even home has some of the pull in it.', { after: 96 * TICK });
    let ras = [0, 2, 4, 6].flatMap((s, i) => strum('E', at + 80 + s, 2, 48 + i * 8, i % 2 === 1));
    await tip(spot('guitar', at + 80, 64), 'Rasgueado', 'The fingers flick out one after another and turn a strum into a roll. Here it fills count 11 and drives into 12.', { act: async () => {
      await sin('notes.remove', { track: 'Guitar', from: at + 80, to: at + 88 });
      await sin('notes.add', { track: 'Guitar', copy: (await sin('pattern.list')).find(g => g.name === 'Marking').copies[0].copy, notes: ras });
    }, after: 96 * TICK * 1.3 });
    await show('Falseta', at, 4);
    await go(at, at + 192);
    await write('Falseta', 'Falseta 1', each(line(b, FALSETA)), 0.3);
    await sin('notes.add', { track: 'Guitar', pattern: 'Thumb bass', notes: [n('E2', b, 15, 78), n('F2', b + 16, 23, 80), n('F2', b + 48, 22, 76), ...strum('E', b + 72, 8, 80), ...strum('E', b + 88, 7, 72)] });
    await tip(note('falseta_1', b, 64), 'A falseta', 'A falseta is a guitar melody between sung verses. This one leans on C and F at the accents, then comes home on 10.', { after: 192 * TICK });
    await tip('PatternList-items', 'Two kinds of compás', 'Now you hear one cycle of marking and one of falseta. A guitarist moves between them all night, and the compás never stops.', { after: 4 });
  }],

  ['Bulerias', async () => {
    let at = S.buleria;
    await section('Bulerías', at, at + 96);
    await placeAll(...[at, at + 48].flatMap(x => [place('Palmas 12', x, { speed: 2 }), place('Cajon 12', x, { speed: 2 })]), place('Marking', at, { speed: 2 }), place('Open cadence', at + 48, { speed: 2 }));
    await show('Guitar', at, 2);
    await go(at, at + 96);
    await tip('PianoRoll-patterns', 'Bulerías: twice as fast', 'These are the soleá patterns at double speed. Same twelve counts, same accents, but now it’s a party.', { after: 96 * TICK * 2 });
    await tip('PianoRoll-score', 'Diminution', 'Playing a figure in shorter note values is called diminution. The proportions stay the same, so your ear still recognizes the soleá inside.', { side: 'top', after: 96 * TICK });
    await tip(barAt(at), 'Count it from 12', 'At this speed players usually feel it from 12: TWELVE 1 2 THREE 4 5 SIX 7 EIGHT 9 TEN 11. It’s the same wheel, entered at another spot.', { after: 96 * TICK });
    await show('Palmas', at, 2);
    await write('Palmas', 'Contra', each(claps(at, Array.from({ length: 12 }, (_, i) => [i * 4 + 2, 46]))), 0.15);
    await sin('pattern.place', { pattern: 'Contra', at: at + 48 });
    await tip(note('contra', at + 2, 39), 'Contratiempo', 'A second clapper fills the gaps between the counts. Two simple parts lock together into one fast stream.', { after: 96 * TICK * 2 });
  }],

  ['Alegrias', async () => {
    let at = S.alegrias, b = at + 96;
    await section('Alegrías', at, at + 192, 4);
    await placeAll(...[at, b].flatMap(x => [place('Palmas 12', x), place('Cajon 12', x)]));
    let m = marking(at, ['E', 'E', 'B7', 'B7', 'B7', 'B7', 'B7', 'B7', 'B7', 'E', 'E', 'E']);
    await sin('notes.add', { track: 'Guitar', pattern: 'Alegrias marking', notes: m });
    await sin('pattern.place', { pattern: 'Alegrias marking', at: b });
    await show('Guitar', at, 4);
    await go(at, at + 192);
    await sin('song.set', { key: { root: 'E', mode: 'major' } });
    await tip('Display-key', 'Alegrías: the same wheel in major', 'The name means joys. The twelve counts and accents haven’t changed, but the key is now E major.', { after: 3 });
    await tip('PianoRoll-chords', 'B7 takes over from F', 'Tension still builds from count 3 and resolves on 10. But here the fifth chord, B7, does the pulling, as in most Western music.', { after: 3 });
    await tip('PianoRoll-score', 'The gravity flips', 'In B7, D♯ rises a half step to E. In F, the note F falls a half step to E. Major is pulled home from below, Phrygian from above.', { side: 'top', after: 192 * TICK });
    await write('Falseta', 'Alegrias tune', each(line(b, [['B4', 0, 8], ['G#4', 8, 8], ['A4', 16, 8, 92], ['B4', 24, 4], ['A4', 28, 4], ['G#4', 32, 8], ['F#4', 40, 8, 90], ['B4', 48, 8], ['A4', 56, 8, 92], ['G#4', 64, 4], ['F#4', 68, 4], ['E4', 72, 22, 96]])), 0.3);
    await tip(note('alegrias_tune', b + 72, 64), 'Same landing', 'A bright, singable line, and it still ends on 10. Once you know the compás, you know where every phrase is heading.', { after: 192 * TICK });
  }],

  ['Seguiriya', async () => {
    let at = S.seguiriya, hits = [0, 16, 32, 56, 80];
    await section('Seguiriya', at, at + 96);
    await sin('notes.add', { track: 'Palmas', pattern: 'Seguiriya palmas', notes: claps(at, Array.from({ length: 12 }, (_, i) => [i * 8, hits.includes(i * 8) ? 98 : 28])) });
    await show('Palmas', at, 2);
    await go(at, at + 96);
    await sin('song.set', { key: { root: 'A', mode: 'phrygian' } });
    await tip(note('seguiriya_palmas', at, 39), 'Seguiriya: turn the wheel', 'Enter the same twelve counts at 8, and the accents become 8, 10, 12, 3, 6. The steps are short, short, long, long, short.', { after: 96 * TICK });
    await tip('PianoRoll-score', 'Rotation', 'Starting a cycle at another point is a rotation. The distances between accents keep their order: 3 3 2 2 2 becomes 2 2 3 3 2. One wheel gives several palos.', { side: 'top', after: 96 * TICK });
    await show('Guitar', at, 2);
    await write('Guitar', 'Seguiriya chords', [['A', 0, 15, 84], ['A', 16, 15, 78], ['Bb', 32, 23, 92], ['A', 56, 23, 88], ['A', 80, 14, 74]].map(x => strums(at, [x])), 0.9);
    await tip(`PianoRoll-chord--t${at + 32}`, 'Por medio', 'Home is now A, so the tension chord is B♭, again a half step above. The pull is the same, five frets higher.', { after: 96 * TICK });
    await write('Falseta', 'Lament', each(line(at, [['E4', 16, 12], ['F4', 28, 4], ['D4', 32, 16, 94], ['C#4', 48, 4], ['D4', 52, 4], ['C#4', 56, 12, 88], ['A#3', 68, 12, 80], ['A3', 80, 15, 92]])), 0.4);
    await tip(note('lament', at + 80, 57), 'The deep song', 'Seguiriya belongs to cante jondo, the deep song, and it’s about loss. The long counts leave room for the silence.', { after: 96 * TICK });
  }],

  ['Tangos', async () => {
    let at = S.tangos;
    await section('Tangos', at, at + 192, 8);
    await sin('notes.add', { track: 'Palmas', pattern: 'Palmas 4', notes: claps(at, [[8, 92], [12, 40], [16, 88], [24, 96], [28, 44]]) });
    await sin('notes.add', { track: 'Cajon', pattern: 'Cajon 4', notes: [n(36, at, 4, 84), n(38, at + 8, 4, 46), n(36, at + 12, 4, 58), n(36, at + 20, 4, 66), n(38, at + 24, 4, 54)] });
    await placeAll(...[1, 2, 3, 4, 5].flatMap(i => [place('Palmas 4', at + i * 32), place('Cajon 4', at + i * 32)]));
    await go(at, at + 192);
    beats = 4;
    await sin('song.set', { beats: 4 });
    await show('Palmas', at, 2);
    await tip(note('palmas_4', at + 8, 39), 'Tangos: four, not twelve', 'Not every palo has twelve counts. Tangos has four, and the claps leave out 1: rest, TWO, THREE, FOUR. It isn’t the Argentine tango.', { after: 64 * TICK });
    await show('Guitar', at, 8);
    let bar = (c, s) => [[c, s + 8, 4, 84], [c, s + 12, 3, 46, true], [c, s + 16, 6, 74], [c, s + 24, 4, 88], [c, s + 28, 3, 48, true]];
    await write('Guitar', 'Tangos vamp', [strums(at, bar('Bb', 0)), strums(at, bar('A', 32))], 0.8);
    await sin('pattern.place', { pattern: 'Tangos vamp', at: at + 64 });
    let pair = (c, s, v) => [[c, s, 7, v], [c, s + 8, 4, v - 10], [c, s + 12, 3, 46, true]];
    await write('Guitar', 'Tangos turnaround', [['Dm', 128], ['C', 144], ['Bb', 160], ['A', 176]].map(([c, s]) => strums(at, pair(c, s, 86))), 0.7);
    await tip('PianoRoll-chords', 'The same harmony, in a groove', 'B♭ and A rock back and forth. Then D minor, C, B♭, A: the Andalusian cadence again, por medio.', { after: 192 * TICK });
  }],

  ['Fandango', async () => {
    let at = S.fandango;
    await section('Fandango', at, at + 288, 8);
    await sin('notes.add', { track: 'Palmas', pattern: 'Palmas 3', notes: claps(at, [[0, 42], [8, 84], [16, 88], [24, 42], [32, 84], [36, 40], [40, 92]]) });
    await sin('notes.add', { track: 'Cajon', pattern: 'Cajon 3', notes: [n(36, at, 4, 82), n(38, at + 16, 4, 42), n(36, at + 24, 4, 72), n(38, at + 40, 4, 48)] });
    await placeAll(...[1, 2, 3, 4, 5].flatMap(i => [place('Palmas 3', at + i * 48), place('Cajon 3', at + i * 48)]));
    let six = (c, s, c2 = c) => [[c, s, 8, 80], [c, s + 8, 6, 52], [c, s + 16, 4, 64], [c, s + 20, 3, 42, true], [c2, s + 24, 8, 78], [c2, s + 32, 6, 52], [c2, s + 40, 4, 66], [c2, s + 44, 3, 42, true]];
    await sin('notes.add', { track: 'Guitar', pattern: 'Copla chords', notes: strums(at, [...six('C', 0), ...six('F', 48), ...six('C', 96), ...six('G7', 144), ...six('C', 192), ...six('F', 240, 'E')]) });
    await go(at, at + 288);
    beats = 6;
    await batch(['song.set', { beats: 6, key: { root: 'C', mode: 'major' } }]);
    await show('Guitar', at, 8);
    await tip('PianoRoll-chords', 'Fandango: two homes', 'The guitar plays in E Phrygian, but the sung verse, the copla, moves to C major. Six phrases: C, F, C, G7, C, and then F falls to E.', { after: 3 });
    let phrases = [[['G4', 0, 8], ['A4', 8, 4], ['G4', 12, 4], ['E4', 16, 22]], [['A4', 48, 8], ['C5', 56, 8], ['A4', 64, 8], ['G4', 72, 4], ['F4', 76, 14]], [['E4', 96, 8], ['F4', 104, 4], ['G4', 108, 12], ['C5', 120, 18]],
      [['D5', 144, 12], ['C5', 156, 4], ['B4', 160, 8], ['A4', 168, 4], ['G4', 172, 14]], [['C5', 192, 8], ['B4', 200, 4], ['A4', 204, 4], ['G4', 208, 8], ['E4', 216, 18]], [['A4', 240, 12], ['G4', 252, 4], ['F4', 256, 8], ['E4', 264, 22]]];
    await write('Cante', 'Copla', phrases.map(p => line(at, p)), 1.2);
    await tip(note('copla', at, 67), 'Cante, the song', 'Singing is the heart of flamenco, and the guitar follows it. An English horn stands in for the voice. Listen to all six phrases.', { after: 288 * TICK });
    await show('Guitar', at, 8);
    await tip('PianoRoll-chords', 'Same notes, two homes', 'C major and E Phrygian share all seven notes. Nothing in the scale has to change, only which note feels like home. The two are relatives, like C major and A minor.', { after: 4 });
    await tip('PianoRoll-chords', 'The pivot chord', 'In C major the verse runs I, IV, I, V7, I, IV. But that last F is also II in E Phrygian. One chord with two meanings carries you across.', { after: 4 });
    await tip(barAt(at), 'A secondary dominant', 'Let’s turn the end of the first phrase into C7. Its B♭ falls to A, so C7 acts as the dominant of F. Guitarists often add this before the second phrase.', { act: async () => {
      let copy = (await sin('pattern.list')).find(g => g.name === 'Copla chords').copies[0].copy;
      await sin('notes.remove', { track: 'Guitar', from: at + 24, to: at + 48 });
      await sin('notes.add', { track: 'Guitar', copy, notes: strums(at, [['C7', 24, 8, 84], ['C7', 32, 6, 56], ['C7', 40, 4, 70], ['C7', 44, 3, 46, true]]) });
    }, after: 288 * TICK });
    await sin('song.set', { key: { root: 'E', mode: 'phrygian' } });
    await tip(note('copla', at + 264, 64), 'The last phrase comes home', 'C major felt settled, but F falls to E and the Phrygian home returns. That turn is the signature of the fandango family.', { after: 3 });
    await tip(note('copla', at + 256, 65), 'Melisma', 'Singers rarely go straight to a note. They wind around it, with slides and pitches between the keys. Let’s ornament the last fall.', { act: async () => {
      let copy = (await sin('pattern.list')).find(g => g.name === 'Copla').copies[0].copy;
      await sin('notes.remove', { track: 'Cante', from: at + 252, to: at + 288 });
      await sin('notes.add', { track: 'Cante', copy, notes: line(at, [['G4', 252, 2], ['A4', 254, 2], ['G4', 256, 2], ['F4', 258, 2], ['G4', 260, 2], ['F4', 262, 2], ['E4', 264, 6, 92], ['F4', 270, 2], ['G4', 272, 2], ['F4', 274, 2], ['E4', 276, 11, 84]]) });
    }, after: 288 * TICK });
  }],

  ['Fin de fiesta', async () => {
    let at = S.fin, c = i => at + i * 48;
    await section('Fin de fiesta', at, S.end, 8);
    let fastOps = x => [place('Palmas 12', x, { speed: 2 }), place('Cajon 12', x, { speed: 2 })];
    await placeAll(...[0, 1, 2, 3, 4].flatMap(i => fastOps(c(i))), ...[1, 2, 3, 4].map(i => place('Contra', c(i))));
    await go(at, S.end);
    await show('Guitar', at, 8);
    await sin('notes.add', { track: 'Guitar', pattern: 'Llamada', notes: strums(at, [['E', 0, 7, 92], ['E', 8, 7, 94], ['F', 20, 7, 94], ['Fopen', 28, 7, 92], ['E', 36, 10, 100]]) });
    await tip(barAt(at), 'The llamada', 'We finish with bulerías. A llamada, or call, is a strong, clear cycle. It tells everyone that something new is about to begin.', { after: 2 });
    await placeAll(place('Marking', c(1), { speed: 2 }), place('Falseta 1', c(2), { speed: 2 }), place('Thumb bass', c(2), { speed: 2 }), place('Open cadence', c(3), { speed: 2 }), place('Falseta 1', c(4), { speed: 2 }), place('Marking', c(4), { speed: 2 }));
    await show('Guitar', at, 8);
    await tip('PianoRoll-patterns', 'Everything you’ve learned', 'Marking, then the falseta, the cadence, and the falseta over full chords. They’re all linked copies of what you watched being written.', { after: 288 * TICK });
    let e = c(5);
    await sin('notes.add', { track: 'Guitar', pattern: 'Cierre', notes: [...strums(e, [['Am', 0, 7, 88], ['G', 8, 7, 90], ['Fopen', 20, 7, 94]]), ...[28, 30, 32, 34].flatMap((s, i) => strum('Fopen', e + s, 2, 66 + i * 9, i % 2 === 1)), ...strum('E', e + 36, 5, 100)] });
    await sin('notes.add', { track: 'Palmas', pattern: 'Cierre palmas', notes: claps(e, [[0, 80], [8, 92], [12, 50], [16, 50], [20, 94], [24, 56], [28, 96], [32, 60], [36, 100]]) });
    await sin('notes.add', { track: 'Cajon', pattern: 'Cierre cajon', notes: [n(36, e + 8, 4, 84), n(36, e + 20, 4, 88), n(36, e + 28, 4, 90), n(36, e + 36, 4, 100)] });
    await tip(note('cierre_palmas', e + 36, 39), 'Close on 10', 'A remate punctuates a phrase, and a cierre closes it. Everyone stops together on 10, and the silence after it is part of the compás.', { after: 288 * TICK });
    await tip('Arrangement-ruler', 'A map of the palos', 'Each style pairs a cycle with a mode. Soleá: twelve, Phrygian. Alegrías: twelve, major. Seguiriya: twelve, turned, Phrygian. Tangos: four, Phrygian. Fandango: three, both.', { side: 'bottom', after: 3 });
    await tip('PianoRoll-chords', 'The theory in short', 'Uneven accents tell you where you are. The tension chord sits a half step above home. Home has a major third. And tension usually resolves on 10.', { after: 288 * TICK });
    await tip('Header-title', '¡Olé!', 'Put on a soleá and count along. Listen for F over counts 3 to 9, and for the release on 10.', { side: 'bottom', after: 2 });
  }],
];

if (!check) {
  for (let said = false; !(await sin('keys.play', { notes: [] }).then(() => true, () => false)); said = true) {
    if (!said) console.log('Waiting for a click on the Sin page, so it can play sound...');
    await sin('ui.say', { text: 'Click anywhere to start the lesson' });
    await new Promise(r => setTimeout(r, 2000));
  }
}
if (!check) await pointAt({ id: 1, target: 'Header-title', text: 'The lesson is about to start.', side: 'bottom' });
await sin('ui.untip');
await sin('transport.stop');
for (let [i, [name, run]] of chapters.entries()) {
  fast = check || i + 1 < first;
  console.log(`${i + 1}/${chapters.length} ${name}`);
  await run();
}
if (missing.length) console.log(`Tips without a target:\n${missing.join('\n')}`);
console.log('Done');

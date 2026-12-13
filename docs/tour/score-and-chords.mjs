#!/usr/bin/env node
// Tour part 5: the live score and the next chord. Plays itself in the open Sin page, over the bridge (npm start).
//
//   node docs/tour/score-and-chords.mjs [--speed 1] [--from <scene>] [--step] [--keep]   (see player.mjs)
import { batch, fast, play, sin, tip, wait } from './player.mjs';

/* The music: 84 beats a minute, so a bar lasts about 2.9 seconds */

let TEMPO = 84, BAR = (4 * 60) / TEMPO, bar = n => (n - 1) * 32;
let MELODY = [['A4', 0, 8], ['C5', 8, 8], ['F5', 16, 12], ['E5', 28, 4], ['D5', 32, 12], ['C5', 44, 4], ['A4', 48, 16], ['A#4', 64, 8], ['D5', 72, 8], ['C5', 80, 8], ['A#4', 88, 4], ['G4', 92, 4], ['A4', 96, 24]];
let ANSWER = [['A4', 128, 8], ['C5', 136, 8], ['F#5', 144, 12], ['C5', 156, 4], ['D5', 160, 20], ['A#4', 180, 12], ['C#5', 192, 16], ['A#4', 208, 8], ['G4', 216, 8], ['A4', 224, 32]];
let line = list => list.map(([p, s, d], i) => ({ p, s, d, v: i % 3 ? 70 : 80 }));
// A ballad figure: low notes in the left hand, a broken chord in the right. Bar 3 changes chord halfway.
let half = (at, low, a, b, c) => [{ p: low, s: at, d: 16, v: 72 }, { p: a, s: at + 4, d: 4, v: 54 }, { p: b, s: at + 8, d: 4, v: 60 }, { p: c, s: at + 12, d: 4, v: 56 }];
let LEFT = [...half(0, 'F2', 'C4', 'F4', 'A4'), ...half(16, 'C3', 'A4', 'F4', 'C4'), ...half(32, 'D2', 'A3', 'D4', 'F4'), ...half(48, 'A2', 'F4', 'D4', 'A3'),
  ...half(64, 'A#2', 'A#3', 'D4', 'F4'), ...half(80, 'C3', 'A#3', 'C4', 'E4'), ...half(96, 'F2', 'A3', 'C4', 'F4'), ...half(112, 'C3', 'F4', 'C4', 'A3')];

let NOTE = (p, s, n) => `PianoRoll-scoreNote--p${p}-t${s}-n${n}`;
let tryIt = async (chord, at, style, listen = 2.3) => { if (fast) return; await sin('chord.try', { chord, at, style, track: 'Piano', len: 'bar' }); await wait(BAR * listen, { music: true }); };
let add = (chord, at) => sin('chord.add', { chord, at, style: 'style', track: 'Piano', len: 'bar' });
let idea = name => `NextChord-idea--${name}`;

let scenes = [
  ['A score that writes itself', async () => {
    await batch(['song.new'], ['song.set', { name: 'Sunday Letter', tempo: TEMPO, key: { root: 'C', mode: 'major' } }], ['track.set', { track: 'Lead', name: 'Melody', vol: 0.7, rev: 0.4, dly: 0.1 }], ['track.remove', { track: 'Drums' }]);
    await sin('sound.set', { track: 'Melody', font: 'generaluser', bank: 0, prog: 73 });
    await sin('view.set', { bar: 1, bars: 4, top: 81, score: true, chords: false, tool: 'select' });
    await tip('Header-title', 'Part 5: The score and the next chord', 'Sin writes sheet music as you work, names the chords it hears, and suggests where to go next.');
    await tip('PianoRoll-score', 'A live score', 'Sin now writes your music as sheet music while you work. Watch this empty staff as a melody goes in.', { after: 0.3 });
    for (let n of line(MELODY)) {
      await sin('notes.add', { track: 'Melody', notes: [n] });
      if (!fast) await sin('keys.play', { track: 'Melody', notes: [{ p: n.p, s: 0, d: Math.min(n.d, 10), v: n.v }] });
      await wait(Math.min(n.d, 12) / 8 * 0.62, { music: true });
    }
    await sin('pattern.create', { track: 'Melody', from: '1.1', to: '5.1', name: 'Theme' });
    await sin('notes.select', { none: true });
    await tip(NOTE('theme', 16, 77), 'Right above its block', 'Each written note sits above the same note in the piano roll. Note values, beams and rests are worked out for you.', { after: 1.5 });
  }],

  ['The right names', async () => {
    await tip(NOTE('theme', 64, 70), 'One flat too many', 'The song is set to C major, so this B♭ needs a flat of its own. But the melody is really in F major.');
    await tip('Display-key', 'Change the key', 'Keep your eyes on the staff below. The notes stay the same; only the way they are written changes.', { act: () => sin('song.set', { key: { root: 'F', mode: 'major' } }), after: 2.5 });
    await tip('PianoRoll-keySignature', 'Now it’s in the signature', 'The flat moved to the key signature, where a musician would look for it.', { side: 'bottom', after: 1 });
  }],

  ['It follows every edit', async () => {
    await sin('transport.loop', { from: '1.1', to: '5.1' });
    if (!fast) await sin('transport.play', { from: '1.1' });
    await tip('PianoRoll-score', 'Hear it, read it', 'The playhead crosses the score and the notes together, so you can follow along.', { after: BAR * 1.5, music: true });
    let last = { track: 'Melody', from: '4.1', to: '5.1' };
    await tip(NOTE('theme', 96, 69), 'Change a note', 'The last note will climb, then get shorter. The score rewrites itself at once, rest included.', { after: 0.2 });
    for (let steps of [1, 1]) { await sin('notes.transpose', { ...last, steps }); await wait(1.1); }
    await sin('notes.resize', { ...last, d: 8 });
    await wait(BAR * 1.2, { music: true });
    await sin('notes.transpose', { ...last, steps: -2 });
    await sin('notes.resize', { ...last, d: 24 });
    await wait(1);
  }],

  ['Two hands', async () => {
    if (!fast) await sin('transport.pause');
    await sin('track.add', { type: 'synth', name: 'Piano', vol: 0.62, rev: 0.35 });
    await sin('sound.set', { track: 'Piano', font: 'generaluser', bank: 0, prog: 0 });
    await batch(['notes.add', { track: 'Piano', pattern: 'Ballad piano', notes: LEFT }], ['track.select', { track: 'Piano' }]);
    await sin('view.set', { bar: 1, bars: 4, top: 72 });
    await tip('PianoRoll-clef', 'Two hands, two staves', 'A piano part that covers both hands gets treble and bass staves. Held notes and moving ones get separate voices.', { side: 'top', act: async () => { if (!fast) await sin('transport.play', { from: '1.1' }); }, after: BAR * 4, music: true });
    let some = { track: 'Piano', from: '3.1', to: '3.3' };
    await tip(NOTE('ballad_piano', 64, 46), 'Click to find it', 'Click a written note and it’s selected in the piano roll too. So you can work from whichever one you read best.', { side: 'bottom', act: () => sin('notes.select', some), after: 2.5 });
    await sin('notes.select', { none: true });
  }],

  ['What chord is this?', async () => {
    if (!fast) await sin('transport.pause');
    await tip('PianoRoll-chord--b1-t0', 'Chords, by ear', 'Sin listens to all the parts and names the harmony. Passing notes are left out, as a musician would.', { after: 0.8 });
    await tip('PianoRoll-chord--t80', 'Even inside a bar', 'Bar 3 starts on B♭ and turns into C7 halfway through. Both are named.', { act: async () => { if (!fast) { await sin('transport.loop', { on: false }); await sin('transport.play', { from: '3.1' }); } }, after: BAR * 2, music: true });
    if (!fast) await sin('transport.pause');
    await tip('Chord-kind', 'You have the last word', 'Click a chord to see its notes. If you hear it differently, rename it here. Let’s call this one F6.', { side: 'left', act: () => sin('chord.set', { from: '1.1', to: '2.1', chord: 'F6' }), after: 2.5 });
    await tip('Chord-auto', 'And back again', 'The notes never changed, only the name. One click returns to what Sin hears.', { side: 'left', act: () => sin('chord.set', { from: '1.1', to: '2.1', chord: 'auto' }), after: 1.5 });
  }],

  ['What comes next?', async () => {
    await sin('view.set', { bar: 3, bars: 4 });
    await sin('chord.suggest', { at: '5.1', len: 'bar' });
    await tip('NextChord-title', 'Stuck? Ask for ideas', 'The piece rests on F, and bar 5 is empty. Sin suggests chords that could follow, grouped by how they feel.', { side: 'left', after: 0.5 });
    await tip(idea('dm'), 'Stay close', 'D minor shares two notes with F, so it’s a gentle step. You hear the bar before it, then the chord.', { side: 'left', act: () => tryIt('Dm', '5.1', 'plain') });
    await tip(idea('c7'), 'Build tension', 'C7 leans back towards F. Notice how it asks for an answer.', { side: 'left', act: () => tryIt('C7', '5.1', 'plain') });
    await tip(idea('d7'), 'Step outside', 'D7 has an F♯, which isn’t in the key. It’s a surprise, and it points somewhere new: G minor.', { side: 'left', act: () => tryIt('D7', '5.1', 'plain') });
    await tip('NextChord-style--in_style', 'Plain or in style', 'Held chords are easy to compare. In style plays the same chord the way your piano has been playing.', { side: 'left', act: () => tryIt('D7', '5.1', 'style') });
    await tip('NextChord-add', 'Keep it', 'Like it? Add writes it into the song, and moves on to the next bar.', { side: 'left', act: () => add('D7', '5.1'), after: 2 });
  }],

  ['Finding the way home', async () => {
    await sin('chord.suggest', { at: '6.1' });
    await tip(idea('gm'), 'Let it resolve', 'The ideas have changed. D7 is pulling towards G minor, so that’s now the first answer.', { side: 'left', act: async () => { await tryIt('Gm', '6.1', 'style'); await add('Gm', '6.1'); } });
    await sin('chord.suggest', { at: '7.1' });
    await tip(idea('bbm6'), 'Surprise me', 'A chord borrowed from F minor. Its D♭ gives that bittersweet color you’ve heard in a hundred old ballads.', { side: 'left', act: async () => { await tryIt('Bbm6', '7.1', 'style'); await add('Bbm6', '7.1'); } });
    await sin('chord.suggest', { at: '8.1' });
    await tip('NextChord-circle', 'The circle of fifths', 'Home is at the top. Neighbors sound close, and the far side sounds strange. Click any chord to hear it. We’re in red, far from F. Time to go back.', { side: 'left', after: 2.5 });
    await tip(idea('f'), 'Come home', 'And F closes the phrase.', { side: 'left', act: async () => { await tryIt('F', '8.1', 'style'); await add('F', '8.1'); } });
  }],

  ['All together', async () => {
    await sin('view.set', { chords: false });
    await batch(['notes.add', { track: 'Melody', pattern: 'Answer', notes: line(ANSWER) }], ['track.select', { track: 'Melody' }]);
    await sin('view.set', { bar: 1, bars: 8, top: 81 });
    await tip('PianoRoll-score', 'An answer for the new chords', 'Four chords were found by ear, and here’s a melody to go with them. Look for the F♯ and the D♭, the two notes from outside the key.', { after: 0.5 });
    if (!fast) await sin('transport.loop', { on: false });
    if (!fast) await sin('transport.play', { from: '1.1' });
    await wait(BAR * 8 + 2.5, { music: true });
    if (!fast) await sin('transport.stop');
    await tip('NoteTools-chords', 'Your turn', 'Press Chords in any song, put the playhead where you’re stuck, and listen. Your ear decides.', { after: 1 });
  }],
];

await play(scenes);

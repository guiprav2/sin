#!/usr/bin/env node
// Tour part 6: one bar becomes a whole song. Plays itself in the open Sin page, over the bridge (npm start).
//
//   node docs/tour/one-bar-song.mjs [--speed 1] [--from <scene>] [--step] [--keep]   (see player.mjs)
import { batch, fast, play, sin, tip, wait } from './player.mjs';

/* The music: 96 beats a minute, so a bar lasts 2.5 seconds. Only these four bars are ever written out */

let TEMPO = 96, BAR = (4 * 60) / TEMPO;
let MOTIF = [['D5', 0, 12, 84], ['B4', 12, 4, 70], ['A4', 16, 4, 72], ['G4', 20, 4, 70], ['B4', 24, 8, 80]].map(([p, s, d, v]) => ({ p, s, d, v }));
let STRUM = [[0, 6, 62], [12, 4, 50], [20, 8, 58]].flatMap(([s, d, v]) => ['G3', 'B3', 'D4'].map(p => ({ p, s, d, v })));
let BASS = [['G2', 0, 12, 84], ['D2', 12, 4, 66], ['G2', 16, 8, 78], ['B2', 24, 8, 70]].map(([p, s, d, v]) => ({ p, s, d, v }));
let BEAT = [...[0, 12, 16, 28].map(s => ({ p: 36, s, d: 2, v: s % 16 ? 52 : 74 })), ...[0, 12, 24].map(s => ({ p: 37, s, d: 2, v: 62 })), ...[0, 4, 8, 12, 16, 20, 24, 28].map(s => ({ p: 42, s, d: 1, v: s % 8 ? 34 : 50 }))];
let VERSE = ['G', 'Em', 'C', 'D7'], CHORUS = ['C', 'D', 'Bm', 'Em'];

let chords = (bar, names) => batch(...names.map((chord, i) => ['chord.set', { from: `${bar + i}.1`, to: `${bar + i + 1}.1`, chord }]));
let live = async (op, args) => { if (!fast) await sin(op, args); };
let listen = bars => wait(BAR * bars, { music: true });
let copies = async name => (await sin('pattern.list')).find(p => p.name === name).copies;
let turned, last;

let scenes = [
  ['One bar', async () => {
    await batch(['song.new'], ['song.set', { name: 'One Bar', tempo: TEMPO, key: { root: 'G', mode: 'major' } }], ['track.set', { track: 'Lead', name: 'Tune', vol: 0.72, rev: 0.35, dly: 0.12 }], ['track.remove', { track: 'Drums' }]);
    await sin('sound.set', { track: 'Tune', font: 'generaluser', bank: 0, prog: 11 });
    await sin('view.set', { bar: 1, bars: 4, top: 85, score: true, chords: false, roles: false, tool: 'select' });
    await tip('Header-title', 'Part 6: One bar becomes a whole song', 'You’ll hear a song grow from a single bar. Almost everything else is made from it.');
    for (let n of MOTIF) {
      await sin('notes.add', { track: 'Tune', notes: [n] });
      await live('keys.play', { track: 'Tune', notes: [{ ...n, s: 0 }] });
      await wait(n.d / 8 * 0.62, { music: true });
    }
    await sin('pattern.create', { track: 'Tune', from: '1.1', to: '2.1', name: 'Motif' });
    await sin('notes.select', { none: true });
    await sin('transport.loop', { from: '1.1', to: '2.1' });
    await tip('PianoRoll-copy--pmotif-t0', 'Five notes', 'That’s the whole idea. A short idea like this is called a motif.', { act: () => live('transport.play', { from: '1.1' }), after: BAR * 2, music: true });
    await live('transport.pause');
  }],

  ['Four chords', async () => {
    await tip('PianoRoll-chords', 'Chords first', 'Four chords go into the chord row: G, E minor, C and D7. Nothing plays them yet. They’re a plan.', { act: () => chords(1, VERSE), after: 1.5 });
    for (let bar of [2, 3, 4]) {
      let { copy } = await sin('pattern.place', { pattern: 'Motif', at: `${bar}.1`, fit: true, select: bar === 2 });
      if (bar === 2) {
        turned = copy;
        await tip('Pattern-fit', 'Fit to the chords', 'This is a copy of our bar, but it follows the chord above it. Two more go in the same way.', { side: 'left', after: 0.5 });
      }
    }
    await sin('notes.select', { none: true });
    await tip('NoteTools-roles', 'See what each note does', 'Roles colors each note by its place in the chord. Watch the colors as they come on.', { act: () => sin('view.set', { roles: true }), after: 1 });
    await tip('Selection-roles', 'The colors', 'Yellow is the root, green the third, cream the fifth, violet the seventh. Blue notes are just passing through.', { side: 'left', after: 0.5 });
    await sin('transport.loop', { from: '1.1', to: '5.1' });
    await tip('PianoRoll-copy--pmotif-t32', 'One idea, four chords', 'Each copy finds notes that belong to its own chord, and keeps the rhythm and the shape.', { act: () => live('transport.play', { from: '1.1' }), after: BAR * 4, music: true });
  }],

  ['Develop it', async () => {
    await sin('notes.select', { copy: turned });
    let copy = (await copies('Motif')).find(c => c.from === 96).copy;
    await tip('PianoRoll-copy--pmotif-t32', 'Four times the same?', 'It’s a little too neat. Composers keep an idea and change its shape, so it’s familiar and new at once.', { after: 0.5 });
    await tip('Pattern-invert', 'Upside down', 'In bar 2, where the tune went down, it now goes up. Still the same idea, and still on the chord.', { side: 'left', act: () => sin('pattern.vary', { copy: turned, invert: true }), after: BAR * 4, music: true });
    await sin('notes.select', { copy });
    await tip('Pattern-speed--half', 'Half speed', 'Bar 4 takes only the start of the motif and plays it twice as slowly. The phrase can breathe before it comes around.', { side: 'left', act: () => sin('pattern.vary', { copy, from: 0, to: 16, speed: 0.5 }), after: BAR * 4, music: true });
    await sin('notes.select', { none: true });
  }],

  ['A small band', async () => {
    let part = async (track, name, notes, sound, pattern) => {
      await sin('track.add', { type: name === 'drums' ? 'drums' : 'synth', name: track, ...sound.mix });
      await sin('sound.set', { track, font: 'generaluser', ...sound.at });
      await batch(['notes.add', { track, pattern, notes }], ...[2, 3, 4].map(bar => ['pattern.place', { pattern, at: `${bar}.1`, ...(name === 'drums' ? {} : { fit: true }) }]), ['track.select', { track }]);
    };
    await part('Guitar', 'synth', STRUM, { mix: { vol: 0.55, rev: 0.3 }, at: { bank: 0, prog: 24 } }, 'Strum');
    await sin('view.set', { bar: 1, bars: 4, top: 70 });
    await tip('PianoRoll-copy--pstrum-t0', 'One bar of guitar', 'The same trick: one bar is written, and three copies follow the chords.', { after: BAR * 2, music: true });
    await part('Bass', 'synth', BASS, { mix: { vol: 0.75, rev: 0.1 }, at: { bank: 0, prog: 32 } }, 'Walk');
    await sin('view.set', { top: 54 });
    await tip('PianoRoll-copy--pwalk-t0', 'One bar of bass', 'Over each chord it starts on the root, the yellow notes, and keeps its own pattern.', { after: BAR * 2, music: true });
    await part('Beat', 'drums', BEAT, { mix: { vol: 0.6, rev: 0.12 }, at: { bank: 128, prog: 40 } }, 'Soft beat');
    await tip('TracksList-track--trbeat', 'And a soft beat', 'Four players, and one bar written for each. That’s our verse.', { after: BAR * 4, music: true });
  }],

  ['A chorus', async () => {
    await sin('track.select', { track: 'Tune' });
    await sin('view.set', { bar: 1, bars: 8, top: 85 });
    await sin('section.add', { name: 'Verse', from: '1.1', to: '5.1' });
    await tip('Sections-item--sverse', 'Call it the verse', 'Label a part of the song, and you can copy all of it at once: every track, still linked.', { act: () => sin('section.copy', { section: 'Verse', name: 'Chorus' }), after: 1.5 });
    await tip('PianoRoll-chord--b5-t128', 'New chords for the chorus', 'The copy gets its own chords: C, D, B minor, E minor. Every part follows, and the verse stays as it was.', { act: () => chords(5, CHORUS), after: 1 });
    await sin('transport.loop', { from: '5.1', to: '9.1' });
    await live('transport.play', { from: '5.1' });
    await listen(4);
    let later = (await copies('Motif')).filter(c => c.from >= 128);
    let { copy } = later[0];
    await sin('notes.select', { copy });
    await tip('Pattern-voice--6th_below', 'A second voice', 'A chorus should feel bigger. A voice a sixth below joins in, and finds its own chord notes.', { side: 'left', act: () => batch(...later.map(c => ['pattern.harmonize', { copy: c.copy, voice: '6th below' }])), after: 0.5 });
    await sin('notes.select', { none: true });
    await sin('view.set', { bar: 5, bars: 4, top: 81 });
    await listen(4);
  }],

  ['Change one note', async () => {
    await live('transport.pause');
    await sin('view.set', { bar: 1, bars: 8, top: 85 });
    last = (await sin('notes.list', { track: 'Tune', from: '1.4', to: '2.1' }))[0];
    await sin('notes.select', { ids: [last.id] });
    await tip('PianoRoll-note--pmotif-t24-n71', 'One last thing', 'This is the last note of the very first bar. Let’s lift it, from B up to a high G. Watch the rest of the song.', { after: 0.5, act: async () => { await sin('notes.transpose', { ids: [last.id], semitones: 8 }); await wait(2.5); } });
    await sin('notes.select', { none: true });
    await tip('PianoRoll-copy--pmotif-t128', 'Everything heard it', 'The other copies of that note moved too. In the upside-down bars it went down, and the second voice followed.', { after: 1 });
  }],

  ['The whole song', async () => {
    await batch(['chord.set', { from: '9.1', to: '10.1', chord: 'G' }], ['notes.add', { track: 'Tune', notes: [{ p: 'G5', s: 256, d: 24, v: 78 }, { p: 'B4', s: 256, d: 24, v: 66 }] }],
      ['notes.add', { track: 'Guitar', notes: ['G3', 'B3', 'D4'].map(p => ({ p, s: 256, d: 24, v: 60 })) }], ['notes.add', { track: 'Bass', notes: [{ p: 'G2', s: 256, d: 24, v: 82 }] }], ['notes.add', { track: 'Beat', notes: [{ p: 36, s: 256, d: 2, v: 74 }] }], ['notes.select', { none: true }], ['track.select', { track: 'Tune' }]);
    await tip('Sections-item--schorus', 'From the top', 'Verse, chorus, and one last G to finish. Here’s what one bar became.', { after: 0.3 });
    await live('transport.loop', { on: false });
    await live('transport.play', { from: '1.1' });
    await listen(7.6);
    await sin('view.set', { bar: 6, bars: 4 });
    await listen(1.4);
    await wait(2.5, { music: true });
    await live('transport.stop');
    await sin('view.set', { bar: 1, bars: 8 });
    await tip('PianoRoll-copy--pmotif-t0', 'Your turn', 'Write one bar you like. Copy it, turn it over, slow it down, give it new chords. See how far it goes.', { after: 1 });
  }],
];

await play(scenes);

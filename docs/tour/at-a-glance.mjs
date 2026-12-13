#!/usr/bin/env node
// Tour part 0: Sin at a glance, in 90 seconds. Plays itself in the open Sin page, over the bridge (npm start).
//
//   node docs/tour/at-a-glance.mjs [--keep]   (see player.mjs; the music sets the pace, so the other options don't apply)
import { batch, play, sin, wait } from './player.mjs';
import { BASS, BEAT, CHORUS, MOTIF, STRUM, TEMPO, VERSE } from './one-bar.mjs';

// The music never stops: each change is made just before the bar where it's first heard.
let say = (target, title, text, side = 'auto') => { console.log(`  ${title}`); return sin('ui.tip', { id: 1, target, title, text, side }).catch(err => console.log(`  (no tip: ${err.message.slice(0, 160)})`)); };
let bar = (n, beat = 1) => (n - 1) * 32 + (beat - 1) * 8;
// Waits for the playhead to come to a bar and beat.
let reach = async (n, beat) => {
  for (let t = bar(n, beat), end = Date.now() + 30000; ;) {
    let { at, playing } = await sin('transport.get');
    if (at >= t && at < t + 12) return;
    if (!playing || Date.now() > end) throw new Error(`The music stopped before bar ${n}. Nothing should touch playback while this runs`);
    await wait(0.03, { music: true });
  }
};
let chords = (from, names) => names.map((chord, i) => ['chord.set', { from: bar(from + i), to: bar(from + i + 1), chord }]);
let copies = async name => (await sin('pattern.list')).find(p => p.name === name).copies;
let part = (track, pattern, notes, fit) => batch(['notes.add', { track, pattern, notes }], ...[2, 3, 4].map(n => ['pattern.place', { pattern, at: bar(n), ...(fit ? { fit } : {}) }]), ['notes.select', { none: true }], ['track.select', { track: 'Tune' }]);

await play([['Sin at a glance', async () => {
  let sound = (track, prog, bank = 0) => ['sound.set', { track, font: 'generaluser', bank, prog }];
  await batch(['song.new'], ['song.set', { name: 'One Bar', tempo: TEMPO, key: { root: 'G', mode: 'major' } }], ['track.set', { track: 'Lead', name: 'Tune', vol: 0.72, rev: 0.35, dly: 0.12 }], ['track.remove', { track: 'Drums' }],
    ['track.add', { type: 'synth', name: 'Guitar', vol: 0.55, rev: 0.3 }], ['track.add', { type: 'synth', name: 'Bass', vol: 0.75, rev: 0.1 }], ['track.add', { type: 'drums', name: 'Beat', vol: 0.6, rev: 0.12 }], ['track.select', { track: 'Tune' }]);
  for (let [op, args] of [sound('Tune', 11), sound('Guitar', 24), sound('Bass', 32), sound('Beat', 40, 128)]) await sin(op, args);
  await sin('view.set', { bar: 1, bars: 4, top: 85, score: true, chords: false, roles: false, tool: 'select' });
  await sin('transport.loop', { from: '1.1', to: '2.1' });

  await say('Header-title', 'This is Sin', 'A music studio in your browser. Let’s turn one bar into a song.');
  await wait(3.5, { music: true });
  for (let n of MOTIF) {
    await sin('notes.add', { track: 'Tune', notes: [n] });
    await sin('keys.play', { track: 'Tune', notes: [{ ...n, s: 0 }] });
    await wait(n.d / 8 * 0.6, { music: true });
  }
  await batch(['pattern.create', { track: 'Tune', from: '1.1', to: '2.1', name: 'Motif' }], ['notes.select', { none: true }]);
  await sin('transport.play', { from: '1.1' });
  await say('PianoRoll-copy--pmotif-t0', 'Write one bar', 'Five notes. That’s the whole idea.');
  await reach(1, 4);
  await reach(1, 1);

  // Second time through bar 1: the rest of the verse appears ahead of the playhead.
  await batch(...chords(1, VERSE), ...[2, 3, 4].map(n => ['pattern.place', { pattern: 'Motif', at: bar(n), fit: true }]), ['notes.select', { none: true }]);
  await sin('transport.loop', { from: '1.1', to: '5.1' });
  await sin('view.set', { roles: true });
  await say('PianoRoll-chord--b2-t32', 'Give it chords', 'Each copy finds its own notes. Colors show what each one does.');
  let [, second, , fourth] = (await copies('Motif')).sort((a, b) => a.from - b.from);
  await reach(4, 3);
  await say('PianoRoll-copy--pmotif-t32', 'Turn one upside down', 'Where the tune fell, now it climbs.');
  await sin('pattern.vary', { copy: second.copy, invert: true });
  await reach(3);
  await say('PianoRoll-copy--pmotif-t96', 'Slow one down', 'Half speed, so the phrase can breathe.');
  await sin('pattern.vary', { copy: fourth.copy, from: 0, to: 16, speed: 0.5 });

  await reach(4, 4);
  await part('Guitar', 'Strum', STRUM, true);
  await say('TracksList-track--trguitar', 'Bring in a band', 'One bar of guitar, and it follows the chords too.', 'bottom');
  await reach(2, 4);
  await part('Bass', 'Walk', BASS, true);
  await say('TracksList-track--trbass', 'Bring in a band', 'One bar of bass.', 'bottom');
  await reach(4, 4);
  await part('Beat', 'Soft beat', BEAT);
  await say('TracksList-track--trbeat', 'Bring in a band', 'And a soft beat.', 'bottom');

  // The chorus is written while the verse plays, and the music runs straight into it.
  await reach(3);
  await sin('section.add', { name: 'Verse', from: '1.1', to: '5.1' });
  await sin('section.copy', { section: 'Verse', name: 'Chorus' });
  let later = (await copies('Motif')).filter(c => c.from >= 128);
  await batch(...chords(5, CHORUS), ...later.map(c => ['pattern.harmonize', { copy: c.copy, voice: '6th below' }]), ['notes.select', { none: true }]);
  await sin('view.set', { bar: 1, bars: 8, top: 85 });
  await sin('transport.loop', { from: '1.1', to: '9.1' });
  await say('Sections-item--schorus', 'Copy it into a chorus', 'New chords and a second voice, and every part follows.', 'bottom');

  await reach(7, 3);
  let last = (await sin('notes.list', { track: 'Tune', from: '1.4', to: '2.1' }))[0];
  await sin('notes.select', { ids: [last.id] });
  await say('PianoRoll-note--pmotif-t24-n71', 'Now change one note', 'Watch the whole song.');
  await reach(8, 3);
  await sin('notes.transpose', { ids: [last.id], semitones: 8 });
  await reach(1);
  await batch(['notes.select', { none: true }], ['transport.loop', { on: false }], ['chord.set', { from: '9.1', to: '10.1', chord: 'G' }], ['notes.add', { track: 'Tune', notes: [{ p: 'G5', s: 256, d: 24, v: 78 }, { p: 'B4', s: 256, d: 24, v: 66 }] }],
    ['notes.add', { track: 'Guitar', notes: ['G3', 'B3', 'D4'].map(p => ({ p, s: 256, d: 24, v: 60 })) }], ['notes.add', { track: 'Bass', notes: [{ p: 'G2', s: 256, d: 24, v: 82 }] }], ['notes.add', { track: 'Beat', notes: [{ p: 36, s: 256, d: 2, v: 74 }] }], ['notes.select', { none: true }], ['track.select', { track: 'Tune' }]);
  await say('PianoRoll-copy--pmotif-t0', 'Every copy changed', 'One edit, heard from the verse to the chorus.');
  await reach(4);
  await say('Header-title', 'And nobody touched the mouse', 'This demo works Sin from outside. An AI agent can join your session the same way.');
  await reach(8);
  await sin('ui.untip', { id: 1 });
  await reach(9);
  await wait(2.6, { music: true });
  await sin('transport.stop');
  await sin('view.set', { bar: 1, bars: 8, top: 85 });
  await say('Header-title', 'Come on in', 'Six short parts show you around. Part 1 starts from an empty song.');
  await wait(5.5, { music: true });
}]]);

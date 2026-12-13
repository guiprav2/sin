// Tour part 1: Meet Sin. Builds "Lantern in the Fog", looping all the while.
import { lantern, BAR, D } from './lantern.js';

export default t => {
  let { begin, sin, draw, loop, note, notesIn, placeAt, point, say, sweep, unpoint, wait } = lantern(t);

  return [['Meet Sin', async () => {
    await begin(1, 'Fog');
    await note('Part 1: Meet Sin', 'A quick look around, then the first notes of a new song: a heartbeat on the drums.', { secs: 7 });
    await note('Welcome to Sin', 'Sin is a music maker that runs in your browser. This is "Lantern in the Fog", the gloomy little song we\'re going to build together, from nothing.', { secs: 12 });
    await say('TracksList-track--trfog', 'Tracks', 'Each row is one instrument: drums, a pad, a music box, a bass, a harp and a cello. Click one to edit its notes.', { secs: 10, side: 'bottom' });
    await say('PianoRoll-grid', 'The note editor', 'The selected track\'s notes. Time runs left to right, higher notes sit higher up, and the playhead sweeps across as the song plays.', { secs: 11, side: 'top' });
    await say('Display-bar', 'The display', 'Where the playhead is: bar, beat and sixteenth, and the time.', { q: true });
    await say('Display-tempo', 'Tempo', '66 beats per minute: slow and heavy.', { q: true });
    await say('Display-scale', 'The key', 'D harmonic minor: a minor key with a raised seventh, which sounds old and sad. Sin uses it to keep notes in tune and to name chords.', { secs: 10 });
    await say('Transport-loop', 'Looping', 'Loop repeats the bars under the yellow line, so you can keep listening while you work.', { q: true });
    await say('Sound-choose', 'Sounds', 'Along the bottom: the selected track\'s instrument, and knobs to shape its sound.', { q: true, side: 'top' });
    await note('Now, from scratch', 'Let\'s clear it all and build it again, one note at a time.', { secs: 7 });
    await sin('song.new');
    await sin('batch', { ops: [
      { op: 'song.set', args: { name: 'Lantern in the Fog', tempo: 66, beats: 4, key: { root: 'D', mode: 'harmonic minor' } } },
      { op: 'transport.loop', args: { on: true, from: 0, to: BAR } },
      { op: 'track.select', args: { track: 'Drums' } },
      { op: 'sound.set', args: { track: 'Drums', font: 'generaluser', bank: 128, prog: 8 } },
      { op: 'track.set', args: { track: 'Drums', vol: 0.75, rev: 0.3 } },
      { op: 'view.set', args: { bar: 1, bars: 8, snap: '1/8', tool: 'select', scaleOnly: true, stayInKey: true } },
    ] });
    await sin('transport.play', { from: 0 });
    await note('A blank song', 'Same name, 66 BPM, D harmonic minor, and two empty tracks: a synth and Drums. It\'s looping bar 1, waiting for notes.', { secs: 9 });

    /* 2. Drums, drawn by hand */
    await say('PianoRoll-grid', 'Drums', 'On the Drums track, each row is one drum of the kit, from bass drum up to cymbal.', { q: true, side: 'top' });
    await sin('view.set', { tool: 'draw' });
    await say('NoteTools-draw', 'The Draw tool', 'Press it, or the 2 key. Now a click in the grid adds a note.');
    let beat = [];
    beat.push(await draw('Drums', { p: 36, s: 0, d: 4, v: 95 }, 'Kick', 'A kick drum on the first beat.'));
    await wait(3);
    beat.push(await draw('Drums', { p: 36, s: 4, d: 4, v: 60 }, 'Another kick', 'A softer one right after it: lub-dub, like a heartbeat.'));
    await wait(3);
    beat.push(await draw('Drums', { p: 38, s: 16, d: 4, v: 70 }, 'Snare', 'And a snare on beat 3.'));
    await note('Listen', 'Lub-dub... snare. Lub-dub... snare.', { secs: 8 });
    await point('Display-tempo', 'Tempo', 'The speed, in beats per minute. Listen as I speed it up...');
    await wait(2);
    await sweep(x => sin('song.set', { tempo: Math.round(x) }), 66, 120, 4);
    await wait(3.2);
    await point('Display-tempo', 'Tempo', '...and slow it back down to 66.');
    await sweep(x => sin('song.set', { tempo: Math.round(x) }), 120, 66, 3);
    await wait(2.6);
    await sin('view.set', { tool: 'select' });
    await say('NoteTools-select', 'The Select tool', 'Press it, or 1. Drag a box around notes to select them, and drag selected notes to move them.');
    await sin('notes.select', { ids: beat });
    await say('PianoRoll-chip', 'Selected', 'All three notes are selected: they have a white outline, and this handle moves them together.');
    await point('NoteTools-pattern', 'Make a pattern', 'Press Pattern, or Ctrl+G, to turn selected notes into a pattern: a part you can repeat.');
    await wait(4);
    let hb = (await sin('pattern.create', { ids: beat, name: 'Heartbeat', select: true })).copy;
    await wait(2);
    await say('Pattern-name', 'Heartbeat', 'Patterns get a name and a color. I named this one Heartbeat. Copies of a pattern stay linked: change one, and they all change.', { side: 'left' });
    await loop(1, 8);
    await say('Transport-loop', 'All 8 bars', 'Now the loop covers 8 bars. Let\'s fill them.');
    await placeAt(hb, 2, { title: 'Copies', click: 'Click bar 2 up here, and the playhead jumps there.' });
    for (let b = 3; b <= 8; b++) await placeAt(hb, b, { pre: 1.1, mid: 0.6, post: 0.5, click: `Bar ${b}...`, press: 'Place copy.' });
    await say('PianoRoll-patterns', 'Eight heartbeats', 'Each colored bar is one copy of the pattern. Drag a bar to move that copy.', { side: 'bottom' });
    await say('Pattern-places', 'All the copies', 'The panel lists every copy of the selected pattern. Click a bar number to jump to that copy.', { side: 'left' });
    await sin('notes.select', { copy: hb });
    await sin('view.set', { tool: 'draw' });
    await draw('Drums', { p: 42, s: 8, d: 2, v: 34 }, 'Edit one copy...', 'With the first copy selected, I draw a quiet hi-hat into it...', { copy: hb, pre: 2.5 });
    await draw('Drums', { p: 42, s: 24, d: 2, v: 30 }, '', 'And another one.', { copy: hb });
    await sin('view.set', { tool: 'select' });
    await say('PianoRoll-note--pheartbeat-t216-n42', '...and they all change', 'Every copy got the hi-hats, all the way to bar 8. Listen to them tick.', { secs: 11 });
    await point('PianoRoll-velocity--pheartbeat-t16-n38', 'Velocity', 'These bars along the bottom are how hard each note is hit. Drag one up or down. Listen to the snare hit hard...', { side: 'top' });
    let snare = (await notesIn('Drums', 16, 17)).find(n => n.p === 38);
    await wait(2.2);
    await sin('notes.velocity', { ids: [snare.id], v: 100 });
    await wait(6);
    await point('PianoRoll-velocity--pheartbeat-t16-n38', 'Velocity', '...then barely touched. All eight copies follow.', { side: 'top' });
    await sin('notes.velocity', { ids: [snare.id], v: 28 });
    await wait(6);
    await point('PianoRoll-velocity--pheartbeat-t16-n38', 'Velocity', 'Somewhere in between.', { side: 'top' });
    await sin('notes.velocity', { ids: [snare.id], v: 52 });
    await wait(3.8);
    await say('PatternList-item--pheartbeat', 'Patterns in this song', 'Every pattern in the song, with how many copies it has. Click one to select it.', { side: 'left' });
    await unpoint();
  }]];
};

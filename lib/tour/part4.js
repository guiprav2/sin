// Tour part 4: The agent joins in. Builds "Lantern in the Fog", looping all the while.
import { lantern, BAR, CHORDS, D, slug } from './lantern.js';

export default t => {
  let { begin, sin, loop, note, point, say, sweep, sweepLog, unpoint, wait } = lantern(t);

  return [['The agent joins in', async () => {
    await begin(4, 'Bell');
    await note('Part 4: The agent joins in', 'The agent writes a bass, a harp and a cello. Then mixing, editing tricks, undo, and the finished song.', { secs: 7 });
    await sin('batch', { ops: [
      { op: 'track.add', args: { type: 'synth', name: 'Depths', vol: 0.85, rev: 0.2, select: true } },
      { op: 'sound.set', args: { track: 'Depths', font: 'generaluser', bank: 0, prog: 43 } },
      { op: 'notes.add', args: { track: 'Depths', notes: [50, 46, 43, 45, 50, 46, 43, 45].map((p, i) => ({ p, s: i * BAR + (i === 1 ? 4 : 0), d: 28, v: 82 })) } },
    ] });
    await say('TracksList-track--trdepths', 'A bass line', 'The agent added a track called Depths, with a double bass playing the root of each chord. These are plain notes, not a pattern. It made two mistakes on purpose, to show how to fix them.', { secs: 14 });
    await loop(1, 2);
    await say('PianoRoll-note--t36-n46', 'Mistake 1: late', 'This note comes half a beat late. Listen to bar 2: the bass stumbles in after the drums.', { secs: 12 });
    await sin('notes.select', { track: 'Depths', from: 32, to: 40 });
    await point('Move-back', 'Move in time', 'With it selected, back one step. The Left arrow key does the same.', { side: 'left' });
    await wait(4);
    await sin('notes.move', { by: -4, select: true });
    await wait(9);
    await loop(1, 8);
    await sin('notes.select', { track: 'Depths' });
    await say('PianoRoll-chip', 'Mistake 2: too high', 'The whole line is an octave too high to feel heavy. I selected all of it. Listen...', { secs: 10 });
    await point('Transpose-downOctave', 'Transpose', 'Down an octave.', { side: 'left' });
    await wait(3);
    await sin('notes.transpose', { track: 'Depths', semitones: -12, select: true });
    await wait(9);
    await say('Transpose-stayInKey', 'Stay in key', 'With this on, −1 and +1 move notes by steps of the scale, so they stay in D harmonic minor. Off, they move by semitones.', { side: 'left' });
    await sin('notes.select', { none: true });
    await say('Sound-choose', 'Trying sounds', 'Let\'s try a few basses while it plays.', { side: 'top', secs: 4 });
    for (let [prog, name, text] of [[32, 'Acoustic Bass', 'An acoustic bass guitar...'], [39, 'Synth Bass 2', 'A synth bass...'], [35, 'Fretless Bass', 'A fretless bass...'], [43, 'Double Bass', 'And back to the double bass. Bowed and dark, it fits best.']]) {
      await sin('sound.set', { track: 'Depths', font: 'generaluser', bank: 0, prog });
      await point(`SoundPicker-preset--${slug(name)}`, name, text, { id: 'menu', side: 'left' });
      await wait(prog === 43 ? 7 : 8);
    }
    await unpoint('menu');
    await point('Shape-knob--cutoff', 'Shape', 'SoundFont instruments have their own knobs: tune, a filter, attack and release. Cutoff down, and the bass goes muffled...', { side: 'top' });
    await wait(2.2);
    await sweepLog(x => sin('sound.set', { track: 'Depths', cut: x }), 20000, 300, 5);
    await wait(4.5);
    await point('Shape-knob--cutoff', 'Shape', '...and open again.', { side: 'top' });
    await sweepLog(x => sin('sound.set', { track: 'Depths', cut: x }), 300, 20000, 3);
    await wait(2.2);

    /* 8. Arpeggiator */
    await sin('batch', { ops: [
      { op: 'track.add', args: { type: 'synth', name: 'Ripple', vol: 0.5, rev: 0.5, dly: 0.2, select: true } },
      { op: 'sound.set', args: { track: 'Ripple', font: 'generaluser', bank: 0, prog: 46 } },
      { op: 'notes.add', args: { track: 'Ripple', pattern: 'Ripple', select: true, notes: CHORDS.flatMap((c, i) => c.map(p => ({ p, s: (4 + i) * BAR, d: BAR, v: 58 }))) } },
    ] });
    await loop(5, 8);
    await say('TracksList-track--trripple', 'A harp', 'The agent added a harp, playing the same chords on bars 5 to 8. The loop is on those bars now. Plain chords, for now...', { secs: 8.4 });
    await point('Arpeggiator-toggle', 'Arpeggiator', 'The arpeggiator plays chords as broken chords, one note after another. On...', { side: 'top' });
    await wait(2.1);
    await sin('arp.set', { pattern: 'Ripple', on: true, mode: 'Up', rate: 4, oct: 1, gate: 0.8 });
    await wait(6.3);
    for (let [mode, text] of [['Down', 'Down...'], ['Both', 'Up and down...'], ['Random', 'Random...'], ['Up', 'And Up again.']]) {
      await sin('arp.set', { pattern: 'Ripple', mode });
      await point(`Arpeggiator-mode--${mode.toLowerCase()}`, 'Mode', text, { side: 'top' });
      await wait(4.9);
    }
    await point('Arpeggiator-knob--rate', 'Rate', 'Twice as fast...', { side: 'top' });
    await sin('arp.set', { pattern: 'Ripple', rate: 2 });
    await wait(5.6);
    await point('Arpeggiator-knob--octaves', 'Octaves', 'Over two octaves...', { side: 'top' });
    await sin('arp.set', { pattern: 'Ripple', oct: 2 });
    await wait(5.6);
    await point('Arpeggiator-knob--gate', 'Gate', 'Gate is how long each note lasts. Short and dry...', { side: 'top' });
    await sin('arp.set', { pattern: 'Ripple', gate: 0.2 });
    await wait(4.9);
    await point('Arpeggiator-knob--gate', 'Gate', '...and long again.', { side: 'top' });
    await sin('arp.set', { pattern: 'Ripple', gate: 0.7, mode: 'Both' });
    await wait(3.5);
    await say('Arpeggiator-scope', 'On what', 'The arpeggiator can work on the whole track, or one pattern. This is the Ripple pattern\'s. The notes stay written as chords: only the playback is broken up.', { side: 'top' });
    await say('NoteTools-arpeggiate', 'Arpeggiate', 'This button does the same for any selected notes.');

    /* 9. A cello with mono and glide */
    await sin('batch', { ops: [
      { op: 'track.add', args: { type: 'synth', name: 'Lament', vol: 0.65, rev: 0.45, dly: 0.1, select: true } },
      { op: 'sound.set', args: { track: 'Lament', font: 'generaluser', bank: 0, prog: 42 } },
      { op: 'notes.add', args: { track: 'Lament', notes: [
        [D.A4, 128, 18, 72], [D.Bb4, 144, 10, 66], [D.A4, 152, 10, 64], [D.G4, 160, 26, 70], [D.F4, 184, 10, 60],
        [D.E4, 192, 18, 68], [D.F4, 208, 10, 62], [D.G4, 216, 10, 66], [D.E4, 224, 10, 64], [D.Cs4, 232, 10, 62], [D.D4, 240, 16, 72],
      ].map(([p, s, d, v]) => ({ p, s, d, v })) } },
    ] });
    await say('PianoRoll-note--t128-n69', 'A cello', 'The agent wrote a slow melody for a cello on bars 5 to 8. Its notes overlap a little, on purpose. Listen as it is...', { secs: 10.5 });
    await point('Mono-toggle', 'Mono', 'Mono plays one note at a time: a new note takes over from the last, like a voice. Listen how it connects...', { side: 'top' });
    await wait(2.2);
    await sin('track.set', { track: 'Lament', mono: true, glide: 0 });
    await wait(9.8);
    await point('Mono-knob--glide', 'Glide', 'Glide slides from one note into the next. A lot of it...', { side: 'top' });
    await sin('track.set', { track: 'Lament', glide: 0.3 });
    await wait(10.5);
    await point('Mono-knob--glide', 'Glide', '...and just a little.', { side: 'top' });
    await sin('track.set', { track: 'Lament', glide: 0.08 });
    await wait(7.5);

    /* 10. Mixing */
    await loop(1, 8);
    await sin('track.set', { track: 'Depths', solo: true });
    await say('TracksList-solo--trdepths', 'Solo', 'S plays only this track, so you can hear the bass alone.', { secs: 6.3 });
    await sin('track.set', { track: 'Depths', solo: false });
    await say('TracksList-solo--trdepths', 'Solo', 'Off again.', { secs: 4 });
    await sin('track.set', { track: 'Drums', mute: true });
    await say('TracksList-mute--trdrums', 'Mute', 'M silences a track. The heartbeat\'s gone...', { secs: 5.6 });
    await sin('track.set', { track: 'Drums', mute: false });
    await say('TracksList-mute--trdrums', 'Mute', '...and back.', { secs: 4 });
    await sin('track.select', { track: 'Bell' });
    await point('Output-knob--reverb', 'Mixing', 'More reverb on the music box, so it sounds far away in the fog.', { side: 'top' });
    await sweep(x => sin('track.set', { track: 'Bell', rev: x }), 0.6, 0.9, 3);
    await wait(4.2);

    /* 11. More of the editor */
    await say('NoteTools-snap', 'Snap', 'Notes snap to this grid as you draw and drag them: quarter, eighth or sixteenth notes. Off lets them land anywhere.');
    await say('NoteTools-scaleOnly', 'Scale only', 'Keeps notes you draw or drag in the key. That\'s why every note today stayed in D harmonic minor.');
    await say('NoteTools-copy', 'Cut, copy and paste', 'Copied notes paste at the playhead as plain notes, not linked to anything. Patterns are the linked way to repeat.');
    await say('NoteTools-reverse', 'Reverse', 'Flips the selected notes back to front, for good, unlike a reversed copy.');
    await point('NoteTools-zoomOut', 'Zoom', 'Show more bars...');
    await wait(2);
    await sin('view.set', { bars: 16 });
    await wait(4);
    await point('NoteTools-zoomIn', 'Zoom', '...or fewer. The arrows next to them scroll to earlier or later bars.');
    await sin('view.set', { bars: 8 });
    await wait(5);
    await say('Arrangement-window', 'The overview', 'Up top, every track in miniature. The bright band marks the bars the note editor shows. Click or drag the bar numbers to go anywhere.', { side: 'bottom' });
    await sin('track.select', { track: 'Depths' });
    await point('PianoRoll-key--n38', 'Piano keys', 'Click a key on the left to hear it on this track.', { side: 'right' });
    await wait(3);
    for (let p of [38, 45, 50]) { await sin('keys.down', { p, v: 90 }); await wait(0.9); await sin('keys.up', { p }); await wait(0.3); }
    await wait(2);
    await sin('track.select', { track: 'Bell' });
    await point('Display-keyboard', 'Your keyboard is a piano', 'The letter keys play the selected track: A to K walk up the scale of D harmonic minor. Listen...');
    await wait(4);
    for (let k of ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K']) { await sin('keys.press', { key: k }); await wait(0.45); await sin('keys.release', { key: k }); }
    await wait(3);
    await say('Transport-record', 'Record', 'Press Record and play the letter keys, and Sin writes what you play. Or hold Shift as you play to write notes without recording.');

    /* 12. Undo and redo: a deliberate mistake */
    await sin('notes.remove', { track: 'Drums' });
    await say('TracksList-track--trdrums', 'Oops', 'I just deleted every drum note. Listen: no heartbeat.', { secs: 9 });
    await point('Header-undo', 'Undo', 'Undo, or Ctrl+Z, brings them back. Every change is one step, however big.');
    await wait(3);
    await sin('history.undo');
    await wait(8);
    await point('Header-redo', 'Redo', 'Redo, Ctrl+Shift+Z, does it again: gone...');
    await wait(3);
    await sin('history.redo');
    await wait(6);
    await point('Header-undo', 'Undo', '...and back for good.');
    await sin('history.undo');
    await wait(6);

    /* 13. Audio and video */
    await sin('track.add', { type: 'audio', name: 'Rain', select: true });
    await say('TracksList-empty--trrain', 'Audio and video', 'Audio and video tracks hold recordings and films. Drop a file here, or click to choose one, and it plays along with the song. On an audio track, Record uses your microphone.', { side: 'bottom' });
    await say('Selection-removeTrack', 'Remove a track', 'We don\'t need rain today.', { secs: 5, side: 'left' });
    await sin('track.remove', { track: 'Rain' });
    await sin('track.select', { track: 'Bell' });
    await wait(1);

    /* 14. The end */
    await note('Take it with you', 'When you make a song of your own, the Song menu exports it as WAV, MP3 or OGG, or saves it as a file to keep working on. You\'ll find it when you open Sin itself.');
    await note('That\'s Sin', '"Lantern in the Fog" keeps playing. Change anything you\'ve seen: every change is one Undo away.', { secs: 14 });
    await unpoint();
  }]];
};

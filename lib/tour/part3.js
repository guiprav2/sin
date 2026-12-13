// Tour part 3: A melody and its variations. Builds "Lantern in the Fog", looping all the while.
import { lantern, BAR, D, noteCls } from './lantern.js';

export default t => {
  let { begin, sin, copiesOf, draw, loop, note, notesIn, placeAt, point, say, unpoint, wait } = lantern(t);

  return [['A melody and its variations', async () => {
    await begin(3, 'Fog');
    await note('Part 3: A melody and its variations', 'Drums and chords so far. Now a music box melody, and copies of it that change shape but stay linked.', { secs: 7 });
    await point('TrackMenu-button', 'A new track', 'Add track makes a synth, drums, audio or video track. A synth it is.');
    await wait(4);
    await sin('track.add', { type: 'synth', name: 'Bell', vol: 0.6, rev: 0.6, dly: 0.25, select: true });
    await sin('sound.set', { track: 'Bell', font: 'generaluser', bank: 0, prog: 10 });
    await wait(1);
    await say('Sound-choose', 'Sounds', 'Besides the built-in synth, a track can play an instrument from a SoundFont: a library of recorded instruments. Click here to choose one.', { side: 'top' });
    await say('SoundPicker-preset--music_box', 'The sound picker', 'Pick a SoundFont at the top, then an instrument. You can search, and add your own SF2 or SF3 files. I picked a music box.', { id: 'menu', side: 'left' });
    await unpoint('menu');
    await loop(1, 1);
    await sin('view.set', { tool: 'draw' });
    let tear = [];
    tear.push(await draw('Bell', { p: D.A5, s: 0, d: 8, v: 70 }, 'A motif', 'A short melody that falls: A...', { pre: 2.6 }));
    tear.push(await draw('Bell', { p: D.F5, s: 8, d: 8, v: 60 }, '', 'F...'));
    tear.push(await draw('Bell', { p: D.E5, s: 16, d: 4, v: 55 }, '', 'E...'));
    tear.push(await draw('Bell', { p: D.D5, s: 20, d: 12, v: 62 }, '', '...D.'));
    await sin('view.set', { tool: 'select' });
    await note('Listen', 'The loop is on bar 1 again, to hear it on its own over the drums and the pad.', { secs: 9 });
    await sin('notes.select', { ids: tear });
    await point('NoteTools-pattern', 'Pattern', 'Selected, and Pattern. It\'s called Tear.');
    await wait(3);
    let src = (await sin('pattern.create', { ids: tear, name: 'Tear', select: true })).copy;
    await wait(2);
    await loop(1, 4);
    let v2 = await placeAt(src, 2, { click: 'Bar 2...' });
    await say('Pattern-variation', 'Variations', 'Copies don\'t have to be identical. A copy can be transposed, reversed or cropped, and still follow every change to the original. Let\'s make three.', { side: 'left' });
    await point('Pattern-transpose--down', 'Transposed', 'Transpose − moves only this copy, one step down in the key...', { side: 'left' });
    await wait(3);
    await sin('pattern.vary', { copy: v2, steps: -1 });
    await wait(5);
    await say('PianoRoll-copy--ptear-t32', 'Tagged', 'Its pattern bar says −1: one step down. Listen to bars 1 and 2: the same shape, a step apart.', { secs: 10 });
    let v3 = await placeAt(src, 3, { click: 'Bar 3...' });
    await point('Pattern-reverse', 'Reversed', 'Reverse plays this copy backwards: rising instead of falling...', { side: 'left' });
    await wait(3);
    await sin('pattern.vary', { copy: v3, reverse: true });
    await wait(9);
    let v4 = await placeAt(src, 4, { click: 'Bar 4...' });
    await point('Pattern-cropEnd--crop', 'Cropped', 'Crop end trims notes off the end of this copy, one step at a time...', { side: 'left' });
    await wait(3);
    for (let to of [28, 24, 20, 16]) { await sin('pattern.vary', { copy: v4, from: 0, to }); await wait(0.8); }
    await say('PianoRoll-copy--ptear-t96', 'Cropped', 'Only the first two notes are left. The + buttons bring cropped notes back.', { secs: 8 });
    await say('PianoRoll-patterns', 'Listen', 'One motif, four shapes: down, down a step, up, and cut short.', { secs: 15, side: 'bottom' });

    /* 5. The harness bridge */
    await note('Composing with an agent', 'So far, everything was drawn by hand. Sin also has a harness bridge: an AI agent can use every feature you can, from a command line. An agent wrote this song, and you\'re watching it being written again.', { secs: 13 });
    await note('Notes that appear at once', 'From here on, the agent writes some parts in one go, so notes may appear all at once, as if from nowhere. It\'s the same as drawing them, just faster, and each change is still one undo step.', { secs: 15 });
    await loop(1, 8);
    await sin('batch', { ops: [
      { op: 'pattern.place', args: { copy: src, at: 4 * BAR } },
      { op: 'pattern.place', args: { copy: src, at: 5 * BAR, reverse: true, steps: -2 } },
      { op: 'pattern.place', args: { copy: src, at: 6 * BAR } },
      { op: 'pattern.place', args: { copy: src, at: 7 * BAR } },
    ] });
    await sin('notes.select', { copy: src });
    await say('PianoRoll-patterns', 'Four more', 'Like these: four more copies on bars 5 to 8, one of them reversed and two steps down.', { secs: 12, side: 'bottom' });

    /* 6. Linked edits on the motif */
    let second = (await notesIn('Bell', 8, 9))[0];
    await point(noteCls('Tear', second), 'Change the original...', 'I drag the original\'s second note up a step, F to G...');
    await wait(4);
    await sin('notes.transpose', { ids: [second.id], steps: 1, select: true });
    await wait(3);
    let revG = (await notesIn('Bell', 64, 96)).find(n => n.p === D.G5);
    await say(noteCls('Tear', revG), '...and every shape follows', 'The reversed copy changed with it, and so did the transposed and cropped ones. Every copy now sings G.', { secs: 14 });
    let revD = (await notesIn('Bell', 64, 96)).find(n => n.p === D.D5);
    await sin('notes.select', { ids: [revD.id] });
    await point(`PianoRoll-velocity--ptear-t${revD.s}-n${revD.p}`, 'It works both ways', 'Edits inside a variation reach the original too. I make this note louder in the reversed copy...', { side: 'top' });
    await wait(4);
    await sin('notes.velocity', { ids: [revD.id], v: 92 });
    await wait(2);
    await say(noteCls('Tear', (await notesIn('Bell', 20, 21))[0]), '...and the original follows', 'The original\'s D got louder, and so did every copy\'s.', { secs: 11 });
    let all = await copiesOf('Tear');
    let seventh = all.find(c => c.from === 6 * BAR).copy, eighth = all.find(c => c.from === 7 * BAR).copy;
    await sin('notes.select', { copy: seventh });
    await point('Pattern-fork', 'Fork', '"Create new pattern from this" turns the copy on bar 7 into a pattern of its own...', { side: 'left' });
    await wait(5);
    let fork = await sin('pattern.fork', { copy: seventh, name: 'Tear, answered', select: true });
    await wait(2);
    let f1 = (await notesIn('Bell', 6 * BAR, 6 * BAR + 1))[0];
    await point(noteCls('Tear, answered', f1), 'Fork', '...so I can change it alone. Its first note goes down two steps.');
    await wait(4);
    await sin('notes.transpose', { ids: [f1.id], steps: -2, select: true });
    await wait(3);
    await say('PatternList-item--ptear_answered', 'Independent', 'Tear, answered is its own pattern now. The other copies of Tear didn\'t change.', { side: 'left', secs: 9 });
    await sin('notes.select', { copy: eighth });
    await point('Pattern-unlink', 'Unlink', '"Unlink this copy" turns the copy on bar 8 back into plain notes, which stop following the pattern...', { side: 'left' });
    await wait(5);
    await sin('pattern.unlink', { copy: eighth });
    await wait(2);
    await sin('view.set', { tool: 'erase' });
    await say('NoteTools-erase', 'The Erase tool', 'Press it, or 3, and click notes to delete them. I\'ll keep only the last note of bar 8, a quiet ending.');
    for (let n of (await notesIn('Bell', 7 * BAR, 7 * BAR + 20)).sort((a, b) => a.s - b.s)) {
      await point(noteCls(null, n), '', 'Click.');
      await wait(1.6);
      await sin('notes.remove', { ids: [n.id] });
      await wait(0.8);
    }
    await sin('view.set', { tool: 'select' });
    await wait(4);
    await sin('notes.select', { copy: src });
    await point('Pattern-name', 'Rename', 'Click a pattern\'s name to rename it. Tear becomes Teardrop.', { side: 'left' });
    await wait(4);
    await sin('pattern.rename', { pattern: 'Tear', name: 'Teardrop' });
    await wait(4);
    await unpoint();
  }]];
};

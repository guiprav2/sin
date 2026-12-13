// Tour part 2: Chords and the synth. Builds "Lantern in the Fog", looping all the while.
import { lantern, BAR, CHORDS, CHORD_NAMES, D, nm } from './lantern.js';

export default t => {
  let { begin, sin, draw, loop, note, placeAt, point, say, sweep, sweepLog, unpoint, wait } = lantern(t);

  return [['Chords and the synth', async () => {
    await begin(2, 'Drums');
    await note('Part 2: Chords and the synth', 'So far: a heartbeat on the drums. Now a pad of slow chords, and what every knob of the built-in synth does.', { secs: 7 });
    await sin('track.select', { track: 'Lead' });
    await say('Selection-trackName', 'Rename a track', 'I clicked the Lead track. It\'ll be a slow pad, so I\'ll call it Fog.', { side: 'left' });
    await sin('batch', { ops: [
      { op: 'track.set', args: { track: 'Lead', name: 'Fog', vol: 0.55, rev: 0.3, dly: 0 } },
      { op: 'sound.set', args: { track: 'Fog', builtIn: true, w1: 'Saw', w2: 'Saw', t1: 0, t2: 0, l1: 0.7, l2: 0.5, ft: 'Low', cut: 3500, res: 0.1, a: 0.01, d: 0.3, s: 0.7, r: 0.3 } },
    ] });
    await wait(2);
    await loop(1, 4);
    await sin('view.set', { tool: 'draw' });
    let pad = [];
    for (let [i, chord] of CHORDS.entries()) {
      for (let [j, p] of chord.entries()) {
        let first = i === 0, text = first ? [`${nm(p)}: click on beat 1, and drag right to hold it for the whole bar.`, `${nm(p)}, on top of it.`, `And ${nm(p)}: three notes make a chord, ${CHORD_NAMES[0]}.`][j] : j === 0 ? `Bar ${i + 1}: ${CHORD_NAMES[i]}. ${nm(p)}...` : `${nm(p)}...`;
        pad.push(await draw('Fog', { p, s: i * BAR, d: BAR, v: 62 }, first && j === 0 ? 'Chords' : '', text, { pre: first ? 2.6 : 1.1, post: first ? 1.6 : 0.5 }));
      }
      if (i === 0) await wait(4);
    }
    await sin('view.set', { tool: 'select' });
    await say('PianoRoll-chord--b1-t0', 'Chords, named', 'Sin reads the notes in each bar and names the chord: Dm, A♯ (another name for B♭), Gm, A. The loop is on bars 1 to 4 so you can hear them.', { secs: 12 });
    await sin('notes.select', { ids: pad });
    await point('NoteTools-pattern', 'Another pattern', 'Selected, and Pattern.');
    await wait(3);
    let gloom = (await sin('pattern.create', { ids: pad, name: 'Gloom', select: true })).copy;
    await wait(2);
    await loop(1, 8);
    await placeAt(gloom, 5, { title: 'Repeat', click: 'Bar 5...' });
    await say('PianoRoll-copy--pgloom-t128', 'Bars 5 to 8', 'A second copy of the chords.', { secs: 6 });
    await sin('notes.select', { copy: gloom });
    await sin('view.set', { tool: 'draw' });
    await draw('Fog', { p: D.G4, s: 3 * BAR, d: BAR, v: 56 }, 'A sadder A chord', 'I add a G to the A chord in the first copy. It makes the chord pull harder back to D minor.', { copy: gloom, pre: 4 });
    await sin('view.set', { tool: 'select' });
    await say('PianoRoll-note--pgloom-t224-n67', 'Linked', 'The copy on bar 8 got the G too. Listen for that chord at the end of each pass.', { secs: 12 });

    // The synth
    await say('.Osc1', 'The built-in synth', 'Fog uses Sin\'s own synth. Its controls are along the bottom. Let\'s hear what each does.', { side: 'top' });
    await point('Osc1-wave--saw', 'Waveform', 'Each oscillator makes a wave. Saw is bright and buzzy...', { side: 'top' });
    await wait(4.2);
    await sin('sound.set', { track: 'Fog', w1: 'Square', w2: 'Square' });
    await point('Osc1-wave--square', 'Waveform', 'Square is hollow, like a clarinet...', { side: 'top' });
    await wait(5.6);
    await sin('sound.set', { track: 'Fog', w1: 'Sine', w2: 'Sine' });
    await point('Osc1-wave--sine', 'Waveform', 'Sine is pure and soft, like a flute...', { side: 'top' });
    await wait(5.6);
    await sin('sound.set', { track: 'Fog', w1: 'Saw', w2: 'Saw' });
    await point('Osc1-wave--saw', 'Waveform', 'Back to Saw: the filter will tame it.', { side: 'top' });
    await wait(4.2);
    await point('Osc2-knob--tune', 'Tune', 'The second oscillator, tuned up a whole octave...', { side: 'top' });
    await wait(2.1);
    await sin('sound.set', { track: 'Fog', t2: 12 });
    await wait(5.6);
    await point('Osc2-knob--tune', 'Tune', '...and now up a fifth, 7 semitones: hollow and old. Drag a knob up or down to turn it, and double-click it to reset.', { side: 'top' });
    await sin('sound.set', { track: 'Fog', t2: 7 });
    await wait(7);
    await point('Filter-knob--cutoff', 'Filter cutoff', 'A filter takes away the high frequencies. Listen as I lower the cutoff: darker, and darker...', { side: 'top' });
    await wait(2.1);
    await sweepLog(x => sin('sound.set', { track: 'Fog', cut: x }), 3500, 260, 9);
    await wait(2.1);
    await point('Filter-knob--cutoff', 'Filter cutoff', '...almost gone. Back up a little.', { side: 'top' });
    await sweepLog(x => sin('sound.set', { track: 'Fog', cut: x }), 260, 700, 3);
    await wait(2.1);
    await point('Filter-knob--reso', 'Resonance', 'Resonance makes the filter ring at the cutoff. Turned up, a moving cutoff sings...', { side: 'top' });
    await sin('sound.set', { track: 'Fog', res: 0.85 });
    await wait(1.4);
    await sweepLog(x => sin('sound.set', { track: 'Fog', cut: x }), 700, 3000, 4);
    await sweepLog(x => sin('sound.set', { track: 'Fog', cut: x }), 3000, 400, 4);
    await sweepLog(x => sin('sound.set', { track: 'Fog', cut: x }), 400, 1500, 3);
    await point('Filter-knob--reso', 'Resonance', 'Turned down again, and the cutoff back where it was.', { side: 'top' });
    await sin('sound.set', { track: 'Fog', res: 0.15, cut: 560 });
    await wait(4.2);
    await say('Filter-graph', 'The filter\'s curve', 'This little screen draws it. The buttons above pick the type: Low lets lows through, High lets highs through, Band only the middle.', { side: 'top' });
    await point('Envelope-knob--attack', 'Attack', 'The envelope shapes each note over time. Attack is how long a note takes to fade in. Short, it plucks...', { side: 'top' });
    await wait(6.3);
    await point('Envelope-knob--attack', 'Attack', '...long, it swells in slowly, like fog. Listen to the start of each chord.', { side: 'top' });
    await sin('sound.set', { track: 'Fog', a: 1.4 });
    await wait(7.7);
    await point('Envelope-knob--release', 'Release', 'Release is how long a note fades after it ends. Long, and each chord melts into the next...', { side: 'top' });
    await sin('sound.set', { track: 'Fog', r: 2.5, d: 1, s: 0.8 });
    await wait(7);
    await say('Envelope-graph', 'The envelope\'s shape', 'Drawn here: up during the attack, down through the decay to the sustain level, and away during the release.', { side: 'top' });
    await point('Output-knob--volume', 'Volume', 'Each track has its own volume. Quieter...', { side: 'top' });
    await sweep(x => sin('track.set', { track: 'Fog', vol: x }), 0.55, 0.15, 3);
    await wait(2.8);
    await point('Output-knob--volume', 'Volume', '...and back.', { side: 'top' });
    await sweep(x => sin('track.set', { track: 'Fog', vol: x }), 0.15, 0.55, 2);
    await wait(2.1);
    await point('Output-knob--delay', 'Delay', 'Delay is an echo, in time with the tempo. Lots of it...', { side: 'top' });
    await sin('track.set', { track: 'Fog', dly: 0.65 });
    await wait(7);
    await point('Output-knob--delay', 'Delay', '...and just a touch.', { side: 'top' });
    await sin('track.set', { track: 'Fog', dly: 0.12 });
    await wait(2.8);
    await point('Output-knob--reverb', 'Reverb', 'Reverb is the room. None, and the pad is right in front of you...', { side: 'top' });
    await sin('track.set', { track: 'Fog', rev: 0 });
    await wait(4.9);
    await point('Output-knob--reverb', 'Reverb', '...lots, and it\'s far away, in a cathedral.', { side: 'top' });
    await sin('track.set', { track: 'Fog', rev: 0.9 });
    await wait(5.6);
    await sin('track.set', { track: 'Fog', rev: 0.55 });
    await unpoint();
  }]];
};

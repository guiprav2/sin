// Tour part 7: songs that sing. Two very short songs: CHiAKi sings one in English, then Hanami sings one in Japanese, and
// two of Tsukuyomi-chan's RVC voices sing it after her. Singing needs the bridge and its voices (npm start), so this part
// plays only over the bridge (docs/tour/singing.mjs), never inside a page as app.html?tour.

// 96 beats a minute: a bar lasts 2.5 seconds, and each song is four bars.
export let TEMPO = 96, BAR = (4 * 60) / TEMPO;
let notes = list => list.map(([p, s, d, v = 80]) => ({ p, s, d, v }));

// Morning Light: two phrases, one word a syllable.
let MORNING = notes([['E4', 0, 4], ['G4', 4, 4], ['A4', 8, 8], ['G4', 16, 8], ['E4', 24, 8], ['D4', 32, 8], ['C4', 40, 12],
  ['E4', 64, 4], ['F4', 68, 4], ['A4', 72, 8], ['G4', 80, 4], ['F4', 84, 4], ['D4', 88, 8], ['C4', 96, 24]]);
let MORNING_WORDS = 'Morn-ing light on the win-dow Sing a song and let it go';
// One bar of piano, fitted to each chord.
let PIANO = notes([['C3', 0, 32, 62], ['E4', 0, 8, 50], ['G4', 0, 8, 46], ['G3', 8, 8, 48], ['E4', 16, 8, 50], ['G4', 16, 8, 46], ['G3', 24, 8, 48]]);

// 空に歌を (A song to the sky): one mora a note, in kana.
let SORA = notes([['E4', 0, 8], ['A4', 8, 8], ['B4', 16, 4], ['C5', 20, 4], ['B4', 24, 8], ['A4', 32, 16],
  ['C5', 64, 4], ['B4', 68, 4], ['A4', 72, 8], ['G4', 80, 8], ['E4', 88, 4], ['G4', 92, 4], ['A4', 96, 24]]);
let SORA_WORDS = 'そ ら に う た を と ど け て ゆ こ う';
let STRINGS = notes([['A2', 0, 32, 60], ['E3', 0, 32, 50], ['A3', 0, 32, 48], ['C4', 0, 32, 46]]);

export default t => {
  let { sin, batch, tip, wait } = t;
  let live = async (op, args) => { if (!t.fast) await sin(op, args); };
  let listen = bars => wait(BAR * bars, { music: true });
  let chords = names => batch(...names.map(([chord, from, to]) => ['chord.set', { from, to, chord }]));
  // Waits until every phrase is sung. t.mark, when the tour is recorded, marks the wait, for the video to leave out.
  // (only while nothing plays: an RVC voice is waited for with the music on, as the singer's own take stands in for it)
  let sung = async (cut = true) => {
    if (cut) t.mark?.('wait');
    try { await waitSung(); } finally { if (cut) t.mark?.('go on'); }
  };
  let waitSung = async () => {
    // (in steps under a minute, which is as long as the bridge waits for an answer)
    for (let tries = 0; tries < 30; tries++) {
      let list = await sin('voice.status', { wait: 50 });
      if (list.every(ph => ph.state === 'ready')) return;
      if (list.some(ph => ph.state === 'failed')) throw new Error(`Not sung: ${list.find(ph => ph.state === 'failed').error}`);
    }
  };
  let sing = async (track, cut = true) => { await sin('voice.sing', { track }); await sung(cut); };
  let from = async () => { await live('transport.loop', { from: '1.1', to: '5.1' }); await live('transport.play', { from: '1.1' }); };

  return [
    ['A voice track', async () => {
      await batch(['song.new'], ['song.set', { name: 'Morning Light', tempo: TEMPO, key: { root: 'C', mode: 'major' } }], ['track.remove', { track: 'Drums' }],
        ['track.set', { track: 'Lead', name: 'Piano', vol: 0.5, rev: 0.3 }]);
      await sin('sound.set', { track: 'Piano', font: 'generaluser', bank: 0, prog: 0 });
      await batch(['notes.add', { track: 'Piano', pattern: 'Soft piano', notes: PIANO }], ...[2, 3, 4].map(bar => ['pattern.place', { pattern: 'Soft piano', at: `${bar}.1`, fit: true }]));
      await chords([['C', '1.1', '2.1'], ['Am', '2.1', '3.1'], ['F', '3.1', '3.3'], ['G', '3.3', '4.1'], ['C', '4.1', '5.1']]);
      await sin('view.set', { bar: 1, bars: 4, top: 76, score: false, chords: false, roles: false, tool: 'select' });
      await tip('Header-title', 'Part 7: Songs that sing', 'Sin can sing your tunes, with words, on your own computer. First a tiny song in English, then one in Japanese.', { after: 0.5 });
      await sin('track.add', { type: 'voice', name: 'Voice', vol: 0.85, rev: 0.25, select: true });
      await tip('TracksList-name--trvoice', 'A voice track', 'Its notes are sung. Under it, a piano already plays four chords.', { after: 0.5 });
    }],

    ['Notes first', async () => {
      await tip('Singing-sketch', 'It starts as a sketch', 'While you write, a stand-in synth plays the notes and nothing is sung yet, so you can try ideas quickly.', { after: 0.3 });
      for (let n of MORNING) {
        await sin('notes.add', { track: 'Voice', notes: [n] });
        await live('keys.play', { track: 'Voice', notes: [{ ...n, s: 0 }] });
        await wait(0.28, { music: true });
      }
      await tip('PianoRoll-note--t64-n64', 'Two phrases', 'A rest splits a line into phrases. Each phrase is sung on its own.', { act: from, after: BAR * 4, music: true });
    }],

    ['Words', async () => {
      await tip('PianoRoll-note--t0-n64', 'One syllable a note', '“Morn-ing light on the win-dow, sing a song and let it go.” Words go onto the notes in order.', { act: () => sin('lyrics.set', { track: 'Voice', text: MORNING_WORDS }), after: 1 });
      await tip('Singing-phrase--t0', 'The phrases, with their words', 'Here you can read every phrase and whether it’s sung yet.', { side: 'left', after: 0.5 });
    }],

    ['CHiAKi sings', async () => {
      await tip('Singing-singerPick', 'Choose a singer', 'CHiAKi, a free DiffSinger voice. She sings English, Japanese and Portuguese.', { side: 'left', act: () => sin('voice.set', { track: 'Voice', singer: 'chiaki', lang: 'en', mode: '' }), after: 0.5 });
      await live('transport.pause');
      await tip('Singing-sketch', 'Sing', `Turn the sketch off and press Sing. Sin sings each phrase on this computer, which takes a little while${t.video ? ': the video skips the wait' : ''}.`, {
        side: 'left', act: async () => { await sin('voice.set', { track: 'Voice', sketch: false }); await sing('Voice'); }, after: 0.5,
      });
      await from();
      await tip('Singing-phrase--t64', 'CHiAKi', 'Both phrases are sung now. Listen.', { side: 'left', after: BAR * 4, music: true });
      await listen(3);
    }],

    ['Change a word', async () => {
      let last = (await sin('notes.list', { track: 'Voice', from: '4.1', to: '5.1' }))[0];
      await tip('PianoRoll-note--t96-n60', 'Change a word', '“Let it go” becomes “let it grow”. Click a note’s word to change it.', { act: () => sin('lyrics.set', { notes: [{ id: last.id, w: 'grow' }] }), after: 0.5 });
      await tip('Singing-phrase--t64', 'Only that phrase', 'It plays on the stand-in until it’s sung again. The first phrase stays sung.', { side: 'left', after: BAR * 4, music: true });
      await live('transport.pause');
      await tip('Singing-sing', 'Sing again', 'Sing sings only the phrases that changed. Stop, next to it, cancels.', { side: 'left', act: () => sing('Voice'), after: 0.5 });
      await from();
      await listen(4);
      await live('transport.stop');
    }],

    ['In Japanese', async () => {
      await batch(['song.new'], ['song.set', { name: '空に歌を', tempo: TEMPO, key: { root: 'A', mode: 'minor' } }], ['track.remove', { track: 'Drums' }],
        ['track.set', { track: 'Lead', name: 'Strings', vol: 0.45, rev: 0.45 }]);
      await sin('sound.set', { track: 'Strings', font: 'generaluser', bank: 0, prog: 49 });
      await batch(['notes.add', { track: 'Strings', pattern: 'Slow strings', notes: STRINGS }], ...[2, 3, 4].map(bar => ['pattern.place', { pattern: 'Slow strings', at: `${bar}.1`, fit: true }]));
      await chords([['Am', '1.1', '2.1'], ['F', '2.1', '3.1'], ['G', '3.1', '4.1'], ['Am', '4.1', '5.1']]);
      await sin('track.add', { type: 'voice', name: 'Uta', vol: 0.85, rev: 0.3, select: true });
      await batch(['notes.add', { track: 'Uta', notes: SORA }], ['lyrics.set', { track: 'Uta', text: SORA_WORDS }], ['voice.set', { track: 'Uta', singer: 'hanami', lang: 'ja', mode: '', sketch: false }]);
      await sin('view.set', { bar: 1, bars: 4, top: 80 });
      await tip('Header-title', 'A new song: 空に歌を', '“A song to the sky”, with strings under it, sung by Hoshino Hanami.', { after: 0.5 });
      await tip('Singing-langPick', 'Japanese', 'Each singer sings only the languages of its own voicebank. In Japanese the words are kana, one mora a note: そ・ら・に・う・た・を.', { side: 'left', act: () => sing('Uta'), after: 0.5 });
      await from();
      await tip('Singing-singer', 'Hanami', 'A Japanese singer, singing her own language.', { side: 'left', after: BAR * 4, music: true });
    }],

    ['Another voice', async () => {
      await tip('Singing-rvcPick', 'Sing through an RVC voice', 'An RVC voice takes what the singer sang and sings it again in its own voice. This is Tsukuyomi-chan.', {
        side: 'left', act: async () => { await sin('voice.set', { track: 'Uta', rvc: 'Tsukuyomi-chan 1' }); await sing('Uta', false); }, after: BAR * 4, music: true,
      });
      await tip('Singing-credit', 'Give credit', 'Every voice says how its makers want to be credited. Keep that with your song.', { side: 'left', after: BAR * 2, music: true });
      await tip('Singing-rvcPick', 'Another of her voices', 'Tsukuyomi-chan soft: the same notes and words, sung more gently.', {
        side: 'left', act: async () => { await sin('voice.set', { track: 'Uta', rvc: 'Tsukuyomi-chan soft' }); await sing('Uta', false); }, after: BAR * 4, music: true,
      });
      await tip('Singing-rvcPick', 'Back again, at once', 'Sin keeps what it has sung, so going back to a voice you’ve heard doesn’t sing anything again.', {
        side: 'left', act: async () => { await sin('voice.set', { track: 'Uta', rvc: 'Tsukuyomi-chan 1' }); await sing('Uta', false); }, after: BAR * 4, music: true,
      });
      await live('transport.stop');
    }],

    ['Your turn', async () => {
      await tip('Singing-voices', 'More voices', 'Voices installs singers and RVC voices, each with its terms to read first.', { side: 'left', after: 0.5 });
      await tip('TracksList-name--truta', 'Your turn', 'Write a few notes on a voice track, give them words, and press Sing.', { after: 1 });
    }],
  ];
};

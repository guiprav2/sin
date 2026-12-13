// The song of tour parts 0 and 6: 96 beats a minute, so a bar lasts 2.5 seconds. Only these four bars are ever written out;
// the rest is made from them.
export let TEMPO = 96, BAR = (4 * 60) / TEMPO;
export let MOTIF = [['D5', 0, 12, 84], ['B4', 12, 4, 70], ['A4', 16, 4, 72], ['G4', 20, 4, 70], ['B4', 24, 8, 80]].map(([p, s, d, v]) => ({ p, s, d, v }));
export let STRUM = [[0, 6, 62], [12, 4, 50], [20, 8, 58]].flatMap(([s, d, v]) => ['G3', 'B3', 'D4'].map(p => ({ p, s, d, v })));
export let BASS = [['G2', 0, 12, 84], ['D2', 12, 4, 66], ['G2', 16, 8, 78], ['B2', 24, 8, 70]].map(([p, s, d, v]) => ({ p, s, d, v }));
export let BEAT = [...[0, 12, 16, 28].map(s => ({ p: 36, s, d: 2, v: s % 16 ? 52 : 74 })), ...[0, 12, 24].map(s => ({ p: 37, s, d: 2, v: 62 })), ...[0, 4, 8, 12, 16, 20, 24, 28].map(s => ({ p: 42, s, d: 1, v: s % 8 ? 34 : 50 }))];
export let VERSE = ['G', 'Em', 'C', 'D7'], CHORUS = ['C', 'D', 'Bm', 'Em'];

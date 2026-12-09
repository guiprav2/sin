// Music theory helpers. Pitches are MIDI numbers.
export let NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
let MODES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  'harmonic minor': [0, 2, 3, 5, 7, 8, 11],
};

export let MODE_NAMES = Object.keys(MODES);
export let mod = (n, m) => ((n % m) + m) % m;
export let noteName = p => NAMES[mod(p, 12)] + (Math.floor(p / 12) - 1);
export let isBlack = p => [1, 3, 6, 8, 10].includes(mod(p, 12));
export let inScale = (p, key) => MODES[key.mode].includes(mod(p - NAMES.indexOf(key.root), 12));

// Nearest pitch in the key, preferring the lower one.
export function snapToScale(p, key) {
  for (let i = 0; i < 6; i++) {
    if (inScale(p - i, key)) return p - i;
    if (inScale(p + i, key)) return p + i;
  }
  return p;
}

// Move n scale degrees within the key.
export function stepInScale(p, key, n) {
  let dir = Math.sign(n);
  for (let left = Math.abs(n); left > 0; ) {
    p += dir;
    if (inScale(p, key)) left--;
  }
  return p;
}

let CHORDS = {
  '': [0, 4, 7], m: [0, 3, 7], dim: [0, 3, 6], sus4: [0, 5, 7], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11],
};

// notes: [{ p, w }] where w is how long the pitch sounds. Tones nobody plays are assumed to be in the key.
export function detectChord(notes, key) {
  if (!notes.length) return '';
  let w = Array(12).fill(0), low = Math.min(...notes.map(n => n.p));
  for (let n of notes) w[mod(n.p, 12)] += n.w;
  let total = w.reduce((a, b) => a + b, 0);
  if (w.filter(Boolean).length < 2) return '';
  let best = '', score = 0;
  for (let root = 0; root < 12; root++) {
    for (let [suffix, tones] of Object.entries(CHORDS)) {
      let hit = 0, missing = 0;
      for (let t of tones) {
        let x = w[(root + t) % 12];
        hit += x;
        if (!x) missing++;
      }
      let s = hit - 0.8 * (total - hit) - total * (0.18 * missing + 0.06 * (tones.length - 3));
      if (key && tones.some(t => !w[(root + t) % 12] && !inScale(root + t, key))) s -= total * 0.2;
      if (!w[root]) s -= total * 0.3;
      if (low % 12 === root) s += total * 0.15;
      if (s > score) [best, score] = [NAMES[root] + suffix, s];
    }
  }
  return best;
}

// The notes an arpeggio plays for the held notes. The held notes are never changed.
export function arpeggiate(notes, arp) {
  let out = [], sorted = [...notes].sort((a, b) => a.s - b.s);
  for (let i = 0; i < sorted.length; ) {
    let start = sorted[i].s, end = start, run = [];
    while (i < sorted.length && (!run.length || sorted[i].s < end)) {
      end = Math.max(end, sorted[i].s + sorted[i].d);
      run.push(sorted[i++]);
    }
    let held = '', step = 0;
    for (let t = start; t < end; t += arp.rate) {
      let on = run.filter(n => n.s <= t && t < n.s + n.d).sort((a, b) => a.p - b.p);
      if (!on.length) continue;
      let sig = on.map(n => n.p).join();
      if (sig !== held) [held, step] = [sig, 0];
      let seq = [];
      for (let o = 0; o < arp.oct; o++) for (let n of on) seq.push({ p: n.p + 12 * o, v: n.v, id: n.id });
      if (arp.mode === 'Down') seq.reverse();
      if (arp.mode === 'Both' && seq.length > 2) seq = [...seq, ...seq.slice(1, -1).reverse()];
      let at = step++ % seq.length;
      if (arp.mode === 'Random') at = Math.floor(mod(Math.sin(t * 12.9898 + seq.length * 78.233) * 43758.5453, 1) * seq.length);
      out.push({ ...seq[at], s: t, d: Math.max(0.25, Math.min(arp.rate, end - t) * arp.gate) });
    }
  }
  return out;
}

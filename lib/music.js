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
// The key's notes, from its root up, as semitones above it.
export let scale = key => MODES[key.mode];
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

// A pitch as scale degrees above the key's root, and semitones above that degree for notes outside the key.
export function degree(p, key) {
  let rel = p - NAMES.indexOf(key.root), notes = MODES[key.mode], i = notes.findLastIndex(x => x <= mod(rel, 12));
  return { step: Math.floor(rel / 12) * 7 + i, alt: mod(rel, 12) - notes[i] };
}

export let atDegree = (step, key) => NAMES.indexOf(key.root) + Math.floor(step / 7) * 12 + MODES[key.mode][mod(step, 7)];

// Upside down around a pitch, in the key: as many steps below it as it was above.
export function mirror(p, axis, key) {
  let a = degree(axis, key), x = degree(p, key);
  return atDegree(2 * a.step - x.step, key) + 2 * a.alt - x.alt;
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

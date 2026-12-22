// Per-track equalizers: seven bands on each track's way out, and presets to share between tracks.
//
// A track's EQ is track.eq: { preset: id } to use a preset, or { bands } of its own, with off: true to bypass it.
// No track.eq means no EQ. The song keeps the presets made in it, and the built-in presets changed in it, in song.eqs:
// [{ id, name, bands, factory }]. A built-in preset's id is its key ('f-warm'); one changed in this song is in song.eqs
// under the same id, with factory: true, and a factory reset takes it out again. Like patterns, a preset is one thing
// wherever it's used: change it, and every track using it changes.
//
// Bands are { hp, low, lm, mid, hm, high, lp }: hp and lp are { f, q } (low cut and high cut; hp at 20 Hz and lp at
// 20 kHz do nothing), low and high are shelves { f, g }, and lm, mid and hm are bells { f, g, q }. f in Hz, g in dB.

export let BANDS = [
  { id: 'hp', type: 'highpass', label: 'Low cut', short: 'Cut', min: 20, max: 1000 },
  { id: 'low', type: 'lowshelf', label: 'Low', short: 'Low', min: 30, max: 500 },
  { id: 'lm', type: 'peaking', label: 'Low mid', short: 'L-mid', min: 80, max: 1500 },
  { id: 'mid', type: 'peaking', label: 'Mid', short: 'Mid', min: 200, max: 5000 },
  { id: 'hm', type: 'peaking', label: 'High mid', short: 'H-mid', min: 800, max: 12000 },
  { id: 'high', type: 'highshelf', label: 'High', short: 'High', min: 2000, max: 18000 },
  { id: 'lp', type: 'lowpass', label: 'High cut', short: 'Cut', min: 1000, max: 20000 },
];
export let GAIN = 18; // dB either way
export let Q = { min: 0.3, max: 12 };

export let FLAT = {
  hp: { f: 20, q: 0.71 }, low: { f: 100, g: 0 }, lm: { f: 250, g: 0, q: 1 }, mid: { f: 1000, g: 0, q: 1 },
  hm: { f: 3500, g: 0, q: 1 }, high: { f: 10000, g: 0 }, lp: { f: 20000, q: 0.71 },
};

let preset = (name, over) => {
  let bands = structuredClone(FLAT);
  for (let [k, v] of Object.entries(over)) Object.assign(bands[k], v);
  return { id: 'f-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), name, bands, factory: true };
};

export let FACTORY = [
  preset('Warm', { low: { f: 120, g: 3 }, hm: { f: 3500, g: -2 }, high: { f: 9000, g: -3 } }),
  preset('Bright', { hm: { f: 4000, g: 2 }, high: { f: 9000, g: 4 } }),
  preset('Air', { hp: { f: 30 }, high: { f: 12000, g: 5 } }),
  preset('Bass boost', { low: { f: 90, g: 6 }, lm: { f: 300, g: -1 } }),
  preset('Bass cut', { hp: { f: 150 }, low: { f: 200, g: -3 } }),
  preset('Mud cut', { lm: { f: 300, g: -5, q: 1.4 } }),
  preset('Presence', { hm: { f: 3500, g: 4, q: 1.2 } }),
  preset('Vocal', { hp: { f: 90 }, lm: { f: 300, g: -3, q: 1.2 }, hm: { f: 3000, g: 3 }, high: { f: 10000, g: 2 } }),
  preset('Telephone', { hp: { f: 400, q: 1 }, mid: { f: 1500, g: 4, q: 0.8 }, lp: { f: 3200, q: 1 } }),
  preset('AM radio', { hp: { f: 200 }, mid: { f: 1200, g: 3 }, lp: { f: 5000 } }),
  preset('Lo-fi', { hp: { f: 120 }, lm: { f: 500, g: 2 }, high: { f: 8000, g: -6 }, lp: { f: 6000, q: 0.9 } }),
  preset('Smile', { low: { f: 100, g: 5 }, mid: { f: 800, g: -4, q: 0.7 }, high: { f: 10000, g: 5 } }),
  preset('Mid scoop', { mid: { f: 700, g: -6, q: 0.8 } }),
  preset('Kick punch', { hp: { f: 30 }, low: { f: 60, g: 4 }, lm: { f: 350, g: -4, q: 1.2 }, hm: { f: 3500, g: 3, q: 1.5 } }),
  preset('Snare crack', { hp: { f: 80 }, lm: { f: 200, g: 3 }, mid: { f: 800, g: -2 }, hm: { f: 5000, g: 4 } }),
  preset('Hi-hat sizzle', { hp: { f: 400 }, hm: { f: 2500, g: -2 }, high: { f: 10000, g: 4 } }),
  preset('Bass guitar', { hp: { f: 35 }, low: { f: 80, g: 3 }, lm: { f: 250, g: -3 }, hm: { f: 1800, g: 2 } }),
  preset('Piano', { hp: { f: 40 }, lm: { f: 300, g: -2 }, hm: { f: 3000, g: 2 }, high: { f: 10000, g: 2 } }),
  preset('Strings sheen', { hp: { f: 60 }, lm: { f: 400, g: -2 }, high: { f: 8000, g: 4 } }),
  preset('Dark pad', { hm: { f: 3000, g: -3 }, high: { f: 6000, g: -5 }, lp: { f: 9000 } }),
];

// Web Audio takes a low or high cut's Q in dB (0.71, the gentlest slope without a bump, is -3 dB), and a bell's as it is.
export let qParam = (type, q) => (type === 'highpass' || type === 'lowpass' ? 20 * Math.log10(q) : q);

let num = (x, lo, hi, or) => (typeof x === 'number' && isFinite(x) ? Math.min(hi, Math.max(lo, x)) : or);

// Bands as they can be played: every band there, every value a number in range, whoever wrote them.
export function tidy(bands) {
  let out = {};
  for (let b of BANDS) {
    let x = bands && typeof bands === 'object' ? bands[b.id] : null, flat = FLAT[b.id], y = {};
    x = x && typeof x === 'object' ? x : {};
    y.f = num(x.f, 20, 20000, flat.f);
    if ('g' in flat) y.g = num(x.g, -GAIN, GAIN, flat.g);
    if ('q' in flat) y.q = num(x.q, Q.min, Q.max, flat.q);
    out[b.id] = y;
  }
  return out;
}

export let same = (a, b) => JSON.stringify(tidy(a)) === JSON.stringify(tidy(b));
export let isFlat = bands => same(bands, FLAT);

// A preset by id, as this song has it: changed here, or as it came.
export let factory = id => FACTORY.find(p => p.id === id) || null;
export function find(song, id) {
  let mine = (song.eqs || []).find(p => p.id === id);
  if (mine) return { ...mine, name: (typeof mine.name === 'string' && mine.name.trim()) || factory(id)?.name || `EQ ${id}`, factory: !!factory(id), edited: !!factory(id) && !same(mine.bands, factory(id).bands) };
  let f = factory(id);
  return f && { ...f, edited: false };
}
export let all = song => [...FACTORY.map(p => find(song, p.id)), ...(song.eqs || []).filter(p => !factory(p.id)).map(p => find(song, p.id))];
export let usedBy = (song, id) => song.tracks.filter(t => t.eq?.preset === id);

// What a track's EQ plays, now: flat when it has none, or it's off.
export function bandsOf(song, track) {
  let eq = track?.eq;
  if (!eq || eq.off) return FLAT;
  if (eq.preset != null) return tidy(find(song, eq.preset)?.bands);
  return tidy(eq.bands);
}
// What a track's EQ is set to, even while it's off.
export let settings = (song, track) => (track?.eq ? bandsOf(song, { eq: { ...track.eq, off: false } }) : FLAT);
export let active = (song, track) => !!track?.eq && !track.eq.off && !isFlat(bandsOf(song, track));

// The bands a change to a track's EQ goes to: its preset's, everywhere (a built-in one gets a copy in this song first),
// or its own. Changes the song, so only call it to change something.
export function editable(song, track) {
  let eq = (track.eq ||= { bands: structuredClone(FLAT) });
  if (eq.preset == null) return (eq.bands = tidy(eq.bands));
  let bands = presetBands(song, eq.preset);
  if (bands) return bands;
  delete eq.preset;
  return (eq.bands = structuredClone(FLAT));
}

// A preset's bands, to change on every track that uses it: a built-in one gets a copy in this song first.
export function presetBands(song, id) {
  song.eqs ||= [];
  let mine = song.eqs.find(p => p.id === id);
  if (!mine) {
    let f = factory(id);
    if (!f) return null;
    song.eqs.push((mine = { id: f.id, name: f.name, bands: structuredClone(f.bands), factory: true }));
  }
  return (mine.bands = tidy(mine.bands));
}

// The curve: gain in dB at each frequency, from the filters themselves, so it's what you hear.
let probe = null;
export function response(bands, freqs) {
  if (typeof OfflineAudioContext === 'undefined') return freqs.map(() => 0);
  probe ||= (() => {
    let ctx = new OfflineAudioContext(1, 128, 44100);
    return BANDS.map(b => Object.assign(ctx.createBiquadFilter(), { type: b.type }));
  })();
  let hz = Float32Array.from(freqs), total = new Float32Array(freqs.length).fill(1), mag = new Float32Array(freqs.length), ph = new Float32Array(freqs.length);
  bands = tidy(bands);
  BANDS.forEach((b, i) => {
    let f = probe[i], x = bands[b.id];
    f.frequency.value = x.f;
    if (x.g !== undefined) f.gain.value = x.g;
    f.Q.value = qParam(b.type, x.q ?? 0.71);
    f.getFrequencyResponse(hz, mag, ph);
    for (let k = 0; k < total.length; k++) total[k] *= mag[k];
  });
  return [...total].map(m => 20 * Math.log10(Math.max(m, 1e-6)));
}

// A name no other preset in the song goes by.
export function uniqueName(song, name, except = null) {
  let base = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'My EQ', taken = new Set(all(song).filter(p => p.id !== except).map(p => p.name.toLowerCase()));
  let out = base;
  for (let i = 2; taken.has(out.toLowerCase()); i++) out = `${base} ${i}`;
  return out;
}

// SoundFonts (SF2 and SF3). Only the parts of a file that an instrument needs are read, so big fonts stay cheap.
import { store } from './tour/mode.js';
import * as Media from './media.js';

let USER_FONTS = 'sin.fonts';
let FAMILIES = ['Piano', 'Chromatic percussion', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass', 'Reed', 'Pipe', 'Synth lead', 'Synth pad', 'Synth effects', 'World', 'Percussive', 'Sound effects'];

// Generators (SoundFont 2.04, section 8.1) and the defaults that aren't 0.
let G = {
  startOffset: 0, loopStart: 2, loopEnd: 3, startCoarse: 4, modLfoPitch: 5, vibPitch: 6, modEnvPitch: 7, cutoff: 8, q: 9, modLfoCutoff: 10, modEnvCutoff: 11,
  modLfoVol: 13, pan: 17, modLfoDelay: 21, modLfoFreq: 22, vibDelay: 23, vibFreq: 24, modDelay: 25, modAttack: 26, modHold: 27, modDecay: 28, modSustain: 29,
  delay: 33, attack: 34, hold: 35, decay: 36, sustain: 37, release: 38, keyHold: 39, keyDecay: 40, instrument: 41, keys: 43, vels: 44, loopStartCoarse: 45, fixedKey: 46,
  fixedVel: 47, attenuation: 48, loopEndCoarse: 50, coarse: 51, fine: 52, sample: 53, mode: 54, scale: 56, choke: 57, root: 58,
};
let DEFAULTS = { 8: 13500, 21: -12000, 23: -12000, 25: -12000, 26: -12000, 27: -12000, 28: -12000, 33: -12000, 34: -12000, 35: -12000, 36: -12000, 38: -12000, 46: -1, 47: -1, 56: 100, 58: -1 };
let INSTRUMENT_ONLY = new Set([0, 1, 2, 3, 4, 12, 45, 46, 47, 50, 54, 57, 58]);
let VELOCITY_TO_VOLUME = { src: 0x0502, dest: G.attenuation, amount: 960, by: 0 };

let clamp = (x, a, b) => Math.max(a, Math.min(b, x));
let sleep = ms => new Promise(r => setTimeout(r, ms));

// Loading gives the page a turn every few milliseconds, so clicks, drawing and sound never wait on it for long.
// (scheduler.yield where there is one; elsewhere a message, which unlike setTimeout isn't held back to 4 ms or more.)
let lastRest = performance.now();
let rest = () => globalThis.scheduler?.yield ? scheduler.yield() : new Promise(r => { let c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
export let breathe = async () => {
  if (performance.now() - lastRest < 8) return;
  await rest();
  lastRest = performance.now();
};
let secs = timecents => 2 ** (timecents / 1200);
let hz = cents => 8.176 * 2 ** (cents / 1200);

// The built-in fonts are stored split into 1 MB pieces (cat them together for the original file), because not every
// host can send part of a file. Webfoundry's preview can't.
let PIECE = 1 << 20;

// Compressed (SF3) samples decode at their own rate, through one context a rate: Firefox builds a whole audio graph for
// each context, so one a sample (hundreds for a song's instruments) froze the page for most of a minute on Play.
let decoders = new Map();
let decoder = rate => {
  rate = Math.round(clamp(rate, 8000, 96000));
  if (!decoders.has(rate)) decoders.set(rate, new OfflineAudioContext(1, 1, rate));
  return decoders.get(rate);
};
function pieces(folder) {
  let got = new Map();
  // A piece that doesn't come within 30 s is asked for again, twice: a download that stalls must not hold up Play for good.
  let piece = async i => {
    for (let tries = 1; ; tries++) {
      let res;
      try {
        res = await fetch(new URL(`../soundfonts/${folder}/${String(i).padStart(2, '0')}.bin`, import.meta.url), { signal: AbortSignal.timeout(30000) });
        if (res.ok && !res.headers.get('content-type')?.includes('text/html')) return new Uint8Array(await res.arrayBuffer());
      } catch (err) {
        if (tries < 3) { await sleep(500 * tries); continue; }
        throw new Error(err.name === 'TimeoutError' ? 'The SoundFont took too long to download' : `The SoundFont couldn't be downloaded (${err.message})`);
      }
      throw new Error('Part of the SoundFont is missing');
    }
  };
  return async (from, to) => {
    let first = Math.floor(from / PIECE), out = new Uint8Array(to - from);
    await Promise.all(Array.from({ length: Math.floor((to - 1) / PIECE) - first + 1 }, async (_, n) => {
      let i = first + n;
      if (!got.has(i)) got.set(i, piece(i).catch(err => { got.delete(i); throw err; }));
      let data = await got.get(i), at = i * PIECE;
      let part = data.subarray(Math.max(0, from - at), Math.max(0, to - at));
      out.set(part, Math.max(0, at - from));
    }));
    return out.buffer;
  };
}

class Font {
  loaded = new Map(); // Regions ready to play, by bank:program
  loading = new Map();
  buffers = new Map();

  constructor(id, name, read) {
    Object.assign(this, { id, name, read });
  }

  open() {
    return (this.opening ||= this.parse().catch(err => { this.opening = null; throw err; }));
  }

  async parse() {
    let view = async (from, to) => new DataView(await this.read(from, to));
    let tag = (v, at) => String.fromCharCode(...[0, 1, 2, 3].map(i => v.getUint8(at + i)));
    let head = await view(0, 12), lists = {};
    if (head.byteLength < 12 || tag(head, 0) !== 'RIFF' || tag(head, 8) !== 'sfbk') throw new Error("It isn't an SF2 or SF3 SoundFont");
    for (let at = 12, end = 8 + head.getUint32(4, true); at + 12 <= end;) {
      let h = await view(at, at + 12), size = h.getUint32(4, true);
      lists[tag(h, 8)] = { at: at + 12, end: at + 8 + size };
      at += 8 + size + (size & 1);
    }
    if (!lists.sdta || !lists.pdta) throw new Error('The SoundFont is damaged');
    this.samplesAt = lists.sdta.at + 8; // Past the smpl header

    let p = await view(lists.pdta.at, lists.pdta.end), chunks = {};
    for (let at = 0; at + 8 <= p.byteLength;) {
      let size = p.getUint32(at + 4, true);
      chunks[tag(p, at)] = { at: at + 8, size };
      at += 8 + size + (size & 1);
    }
    let rows = (name, size, fn) => Array.from({ length: Math.floor(chunks[name].size / size) }, (_, i) => fn(chunks[name].at + i * size));
    let u16 = at => p.getUint16(at, true), i16 = at => p.getInt16(at, true), u32 = at => p.getUint32(at, true);
    let text = at => { let s = ''; for (let i = 0; i < 20 && p.getUint8(at + i); i++) s += String.fromCharCode(p.getUint8(at + i)); return s.trim(); };
    let bag = at => ({ gen: u16(at), mod: u16(at + 2) });
    let gen = at => ({ id: u16(at), n: i16(at + 2), lo: p.getUint8(at + 2), hi: p.getUint8(at + 3) });
    let mod = at => ({ src: u16(at), dest: u16(at + 2), amount: i16(at + 4), by: u16(at + 6) });
    // A table at a time, with the page getting its turns in between (see breathe)
    let table = async (name, size, fn) => { await breathe(); return rows(name, size, fn); };
    let tables = {
      p: [await table('pbag', 4, bag), await table('pgen', 4, gen), await table('pmod', 10, mod)],
      i: [await table('ibag', 4, bag), await table('igen', 4, gen), await table('imod', 10, mod)],
    };

    // The zones of a preset or instrument, with its global zone (if any) folded into each.
    this.zones = (kind, from, to) => {
      let [bags, gens, mods] = tables[kind], out = [], base = { gens: {}, mods: [], keys: [0, 127], vels: [0, 127] };
      for (let i = from; i < to; i++) {
        let z = { gens: { ...base.gens }, mods: [...base.mods], keys: base.keys, vels: base.vels }, target = null;
        for (let g of gens.slice(bags[i].gen, bags[i + 1].gen)) {
          if (g.id === G.keys) z.keys = [g.lo, g.hi];
          else if (g.id === G.vels) z.vels = [g.lo, g.hi];
          else if (g.id === (kind === 'p' ? G.instrument : G.sample)) target = g.n & 0xffff;
          else z.gens[g.id] = g.n;
        }
        for (let m of mods.slice(bags[i].mod, bags[i + 1].mod)) z.mods = [...z.mods.filter(x => x.src !== m.src || x.dest !== m.dest || x.by !== m.by), m];
        if (target !== null) out.push({ ...z, target });
        else if (i === from) base = z;
      }
      return out;
    };

    await breathe();
    let heads = rows('phdr', 38, at => ({ name: text(at), prog: u16(at + 20), bank: u16(at + 22), bag: u16(at + 24) }));
    this.presets = heads.slice(0, -1).map((h, i) => ({ ...h, end: heads[i + 1].bag })).sort((a, b) => a.bank - b.bank || a.prog - b.prog);
    this.instruments = rows('inst', 22, at => u16(at + 20));
    await breathe();
    this.samples = rows('shdr', 46, at => ({
      start: u32(at + 20), end: u32(at + 24), loopStart: u32(at + 28), loopEnd: u32(at + 32), rate: u32(at + 36),
      root: p.getUint8(at + 40), tune: p.getInt8(at + 41), packed: !!(u16(at + 44) & 0x10),
    }));
    return this;
  }

  // Resolves to the regions of an instrument, with their samples decoded.
  load(bank, prog) {
    let key = bank + ':' + prog;
    if (!this.loading.has(key)) {
      this.loading.set(key, this.fetchPreset(key, bank, prog).catch(err => { this.loading.delete(key); throw err; }));
    }
    return this.loading.get(key);
  }

  async fetchPreset(key, bank, prog) {
    await this.open();
    let preset = this.presets.find(x => x.bank === bank && x.prog === prog);
    if (!preset) throw new Error(`${this.name} doesn't have that instrument`);
    let regions = [], meet = (a, b) => [Math.max(a[0], b[0]), Math.min(a[1], b[1])];
    for (let pz of this.zones('p', preset.bag, preset.end)) {
      await breathe();
      for (let iz of this.zones('i', this.instruments[pz.target], this.instruments[pz.target + 1])) {
        let keys = meet(pz.keys, iz.keys), vels = meet(pz.vels, iz.vels), g = { ...DEFAULTS, ...iz.gens };
        if (keys[0] > keys[1] || vels[0] > vels[1]) continue;
        for (let [id, n] of Object.entries(pz.gens)) if (!INSTRUMENT_ONLY.has(+id)) g[id] = (g[id] || 0) + n;
        let own = iz.mods.some(m => m.src === VELOCITY_TO_VOLUME.src && m.dest === VELOCITY_TO_VOLUME.dest && m.by === 0);
        let mods = [...(own ? [] : [VELOCITY_TO_VOLUME]), ...iz.mods, ...pz.mods].filter(m => (m.src & 0xff) === 2 && m.by === 0);
        let head = this.samples[iz.target];
        if (head && head.end > head.start) regions.push({ keys, vels, mods, head, sample: iz.target, g: new Proxy({}, { get: (_, name) => g[G[name]] || 0 }) });
      }
    }
    await this.fetchSamples([...new Set(regions.map(r => r.sample))].filter(i => !this.buffers.has(i)));
    for (let r of regions) r.buffer = this.buffers.get(r.sample);
    // Plain objects are quicker to play from than proxies.
    for (let r of regions) r.g = Object.fromEntries(Object.keys(G).map(name => [name, r.g[name]]));
    regions = regions.filter(r => r.buffer);
    this.loaded.set(key, regions);
    return regions;
  }

  async fetchSamples(ids) {
    let parts = ids.map(i => {
      let s = this.samples[i], unit = s.packed ? 1 : 2;
      return { i, s, from: this.samplesAt + s.start * unit, to: this.samplesAt + s.end * unit };
    }).sort((a, b) => a.from - b.from);
    let runs = []; // Neighbors are read together.
    for (let x of parts) {
      let run = runs.at(-1);
      if (run && x.from - run.to < 65536) { run.to = Math.max(run.to, x.to); run.parts.push(x); }
      else runs.push({ from: x.from, to: x.to, parts: [x] });
    }
    // One sample at a time, a slice at a time, with the page getting its turns in between (see breathe).
    for (let run of runs) {
      let bytes = await this.read(run.from, run.to);
      for (let x of run.parts) {
        await breathe();
        if (this.buffers.has(x.i)) continue; // Another instrument got it meanwhile
        let data = bytes.slice(x.from - run.from, x.to - run.from);
        if (x.s.packed) { this.buffers.set(x.i, await decoder(x.s.rate).decodeAudioData(data)); continue; }
        let n = data.byteLength >> 1;
        if (!n) continue;
        let ints = new Int16Array(data, 0, n); // SoundFonts are little-endian, like every machine browsers run on
        let buffer = new AudioBuffer({ length: n, numberOfChannels: 1, sampleRate: clamp(x.s.rate, 8000, 96000) }), out = buffer.getChannelData(0);
        for (let at = 0; at < n; at += 1 << 16) {
          for (let i = at, end = Math.min(n, at + (1 << 16)); i < end; i++) out[i] = ints[i] / 32768;
          await breathe();
        }
        this.buffers.set(x.i, buffer);
      }
    }
  }
}

let fonts = [
  new Font('generaluser', 'GeneralUser GS', pieces('generaluser')),
  new Font('musescore', 'MuseScore General', pieces('musescore')),
];

// Fonts the user added are kept in IndexedDB.
function userFont({ id, name }) {
  let blob;
  return new Font(id, name, async (from, to) => {
    blob ||= await Media.load(id);
    if (!blob) throw new Error('The SoundFont is no longer stored in this browser');
    return blob.slice(from, to).arrayBuffer();
  });
}
try { for (let x of JSON.parse(store.getItem(USER_FONTS)) || []) fonts.push(userFont(x)); } catch (err) { console.warn('SoundFont list unreadable', err); }

export let all = () => fonts;
export let find = id => fonts.find(f => f.id === id);

export async function add(blob) {
  let id = crypto.randomUUID(), name = blob.name.replace(/\.sf[23]$/i, '');
  let font = new Font(id, name, (from, to) => blob.slice(from, to).arrayBuffer());
  await font.open();
  fonts.push(font);
  let kept = true;
  try {
    await Media.save(id, blob);
    let list = JSON.parse(store.getItem(USER_FONTS)) || [];
    store.setItem(USER_FONTS, JSON.stringify([...list, { id, name }]));
  } catch (err) { kept = false; }
  return { font, kept };
}

// Regions of a track's instrument, if they're ready.
export let ready = inst => find(inst.font)?.loaded.get(inst.bank + ':' + inst.prog);

export async function load(inst) {
  let font = find(inst.font);
  if (!font) throw new Error(`Add the ${inst.fontName || ''} SoundFont to hear it`);
  return font.load(inst.bank, inst.prog);
}

// A font's instruments for a synth or drum track, with a heading where each family starts.
export function catalog(font, drums, query = '') {
  let words = query.toLowerCase().split(/\s+/).filter(Boolean), last = '';
  return (font.presets || [])
    .filter(x => drums ? x.bank === 128 : x.bank !== 128 && x.bank !== 120 && !/ Expr\.$/.test(x.name))
    .map(x => ({ ...x, family: drums ? 'Drum kits' : FAMILIES[x.prog >> 3] || 'Other' }))
    .sort((a, b) => a.prog - b.prog || a.bank - b.bank)
    .filter(x => words.every(w => (x.name + ' ' + x.family).toLowerCase().includes(w)))
    .map(x => { let head = x.family === last ? '' : (last = x.family); return { ...x, head }; });
}

/* Playing */

function modulate(m, vel) {
  let x = vel / 127, type = (m.src >> 10) & 3, concave = y => (y >= 1 ? 1 : Math.min(1, -(40 / 96) * Math.log10(1 - y)));
  if (m.src & 0x100) x = 1 - x;
  x = type === 1 ? concave(x) : type === 2 ? 1 - concave(1 - x) : type === 3 ? +(x >= 0.5) : x;
  return m.amount * (m.src & 0x200 ? 2 * x - 1 : x);
}

// Starts a note into `out`. Returns its sources, a release function, and the regions' choke group (e.g. hi-hats).
// skip: seconds of the sample to leave out, so a legato note doesn't sound its attack again.
// The regions (samples) that sound for a pitch and velocity.
export function match(regions, p, v) {
  let vel = clamp(Math.round(v * 1.27), 1, 127);
  return regions.filter(r => p >= r.keys[0] && p <= r.keys[1] && vel >= r.vels[0] && vel <= r.vels[1]);
}

// Also returns, for legato on mono tracks: hold(at) takes back a scheduled release, retune(semis, at, secs) moves the
// pitch of the sounding note, and used, the regions it plays.
export function play(ctx, out, regions, inst, p, t, v, skip = 0) {
  let vel = clamp(Math.round(v * 1.27), 1, 127), sources = [], releases = [], holds = [], retunes = [], choke = 0, used = match(regions, p, v);
  for (let r of used) {
    let { g, head, buffer } = r, extra = {}, key = g.fixedKey >= 0 ? g.fixedKey : p;
    for (let m of r.mods) extra[m.dest] = (extra[m.dest] || 0) + modulate(m, g.fixedVel > 0 ? g.fixedVel : vel);
    choke ||= g.choke;

    let src = ctx.createBufferSource(), env = ctx.createGain(), node = src;
    src.buffer = buffer;
    let root = g.root >= 0 ? g.root : head.root <= 127 ? head.root : 60;
    let cents = (key - root) * g.scale + g.coarse * 100 + g.fine + head.tune + (inst.tune || 0) * 100;
    src.playbackRate.value = 2 ** (cents / 1200);
    if (g.mode & 1) {
      let base = head.packed ? 0 : head.start, rate = buffer.sampleRate;
      src.loopStart = (head.loopStart - base + g.loopStart + g.loopStartCoarse * 32768) / rate;
      src.loopEnd = (head.loopEnd - base + g.loopEnd + g.loopEndCoarse * 32768) / rate;
      src.loop = src.loopEnd > src.loopStart;
    }

    // The modulation envelope and LFOs move pitch, filter and volume.
    let swell = (param, amount) => {
      // A slurred note picks the envelope up where it would be after the part of the sample it skips.
      let t0 = t - skip, t1 = t0 + secs(g.modDelay), t2 = t1 + secs(g.modAttack), t3 = t2 + secs(g.modHold);
      let sus = 1 - clamp(g.modSustain, 0, 1000) / 1000;
      if (skip) {
        let t4 = t3 + Math.max(0.001, secs(g.modDecay) * (1 - sus));
        let at = x => (x < t1 ? 0 : x < t2 ? (amount * (x - t1)) / (t2 - t1) : x < t3 ? amount : x < t4 ? amount + (amount * sus - amount) * ((x - t3) / (t4 - t3)) : amount * sus);
        param.setValueAtTime(at(t), t);
        for (let [x, value] of [[t2, amount], [t3, amount], [t4, amount * sus]]) if (x > t) param.linearRampToValueAtTime(value, x);
        return;
      }
      param.setValueAtTime(0, t1);
      param.linearRampToValueAtTime(amount, t2);
      param.setValueAtTime(amount, t3);
      param.linearRampToValueAtTime(amount * sus, t3 + Math.max(0.001, secs(g.modDecay) * (1 - sus)));
    };
    let wobble = (freq, delay, ...targets) => {
      targets = targets.filter(([, amount]) => amount);
      if (!targets.length) return;
      let o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = hz(freq);
      for (let [param, amount] of targets) {
        let k = ctx.createGain();
        k.gain.value = amount;
        o.connect(k).connect(param);
      }
      o.start(t + secs(delay));
      src.addEventListener('ended', () => o.stop());
    };
    if (g.modEnvPitch) swell(src.detune, g.modEnvPitch);

    let cutoff = g.cutoff + (extra[G.cutoff] || 0), lfoTargets = [[src.detune, g.modLfoPitch]];
    if (cutoff < 13400 || g.modEnvCutoff < 0 || g.q > 0) {
      let f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = clamp(hz(cutoff), 20, Math.min(20000, ctx.sampleRate / 2));
      f.Q.value = clamp(g.q / 10, 0, 40);
      if (g.modEnvCutoff) swell(f.detune, g.modEnvCutoff);
      lfoTargets.push([f.detune, g.modLfoCutoff]);
      node = node.connect(f);
    }
    if (g.modLfoVol) {
      let trem = ctx.createGain();
      lfoTargets.push([trem.gain, 10 ** (clamp(g.modLfoVol, -300, 300) / 200) - 1]);
      node = node.connect(trem);
    }
    wobble(g.modLfoFreq, g.modLfoDelay, ...lfoTargets);
    wobble(g.vibFreq, g.vibDelay, [src.detune, g.vibPitch]);

    // Volume envelope. Like most players, attenuation counts 40%: fonts are tuned for the hardware that did that.
    let peak = 10 ** (-Math.max(0, g.attenuation * 0.4 + (extra[G.attenuation] || 0)) / 200);
    let drop = clamp(g.sustain, 0, 1000), sus = 10 ** (-drop / 200);
    let t1 = t + (skip ? 0 : secs(g.delay)), t2 = t1 + (skip ? 0 : secs(g.attack) + (inst.a > 0.002 ? inst.a : 0));
    let t3 = t2 + secs(g.hold + (60 - key) * g.keyHold), t4 = t3 + Math.max(0.001, secs(g.decay + (60 - key) * g.keyDecay) * (drop / 1000));
    let level = at => peak * (at <= t1 ? 0 : at < t2 ? (at - t1) / (t2 - t1) : at < t3 ? 1 : at < t4 ? sus ** ((at - t3) / (t4 - t3)) : sus);
    env.gain.setValueAtTime(0, t);
    env.gain.setValueAtTime(0, t1);
    env.gain.linearRampToValueAtTime(peak, t2);
    env.gain.setValueAtTime(peak, t3);
    env.gain.exponentialRampToValueAtTime(Math.max(1e-6, peak * sus), t4);
    node = node.connect(env);
    if (g.pan) {
      let pan = ctx.createStereoPanner();
      pan.pan.value = clamp(g.pan / 500, -1, 1);
      node = node.connect(pan);
    }
    node.connect(out);
    let offset = Math.max(0, g.startOffset + g.startCoarse * 32768) / buffer.sampleRate;
    if (skip) {
      offset += skip * src.playbackRate.value;
      if (src.loop && offset > src.loopEnd) offset = src.loopStart + ((offset - src.loopStart) % (src.loopEnd - src.loopStart));
      offset = Math.min(offset, buffer.duration * 0.5);
    }
    src.start(t, offset);
    sources.push(src);

    let rel = clamp(secs(g.release) * (inst.r || 1), 0.02, 20);
    holds.push(at => {
      env.gain.cancelScheduledValues(at);
      if (at > t1 && at < t2) env.gain.linearRampToValueAtTime(level(at), at);
      else if (at > t3 && at < t4) env.gain.exponentialRampToValueAtTime(Math.max(1e-6, level(at)), at);
      else env.gain.setValueAtTime(level(at), at);
      // What's left of the envelope after at, as first scheduled.
      if (t2 > at) env.gain.linearRampToValueAtTime(peak, t2);
      if (t3 > at) env.gain.setValueAtTime(peak, t3);
      if (t4 > at) env.gain.exponentialRampToValueAtTime(Math.max(1e-6, peak * sus), t4);
      src.stop(at + 3600);
    });
    let rate = src.playbackRate.value;
    retunes.push((semis, at, secs) => {
      let to = rate * 2 ** ((semis * g.scale) / 1200);
      src.playbackRate.setValueAtTime(rate, at);
      src.playbackRate.exponentialRampToValueAtTime(to, at + secs);
      rate = to;
    });
    releases.push(at => {
      env.gain.cancelScheduledValues(at);
      if (at > t1 && at < t2) env.gain.linearRampToValueAtTime(level(at), at);
      else if (at > t3 && at < t4) env.gain.exponentialRampToValueAtTime(Math.max(1e-6, level(at)), at);
      else env.gain.setValueAtTime(level(at), at);
      env.gain.setTargetAtTime(0, at, rel / 11.5);
      src.stop(Math.max(t, at) + rel * 0.7); // 70 dB down, so inaudible
    });
  }
  let all = fns => (...args) => fns.forEach(fn => fn(...args));
  return { sources, choke, used, release: all(releases), hold: all(holds), retune: all(retunes) };
}

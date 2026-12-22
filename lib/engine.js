import * as SoundFont from './soundfont.js';
import { BANDS as EQ_BANDS, FLAT, bandsOf, qParam } from './eq.js';

// Sound. Works with a live AudioContext or an OfflineAudioContext (export).
let WAVES = { Saw: 'sawtooth', Square: 'square', Sine: 'sine' };
export let WAVE_NAMES = ['Saw', 'Square', 'Sine', 'Metal', 'Noise', 'Resonator'];
let FILTERS = { Low: 'lowpass', Band: 'bandpass', High: 'highpass' };

// Metal: a struck blade or bell. Inharmonic partials (frequency ratio, level), each ringing out on its own, the higher
// ones sooner, as struck metal does. The lowest few come in close pairs that beat against each other, for shimmer.
let METAL = [[1, 1], [1.005, 0.7], [1.34, 0.8], [1.347, 0.5], [1.87, 0.65], [2.41, 0.6], [2.42, 0.4], [2.76, 0.55], [3.52, 0.45], [4.18, 0.4], [5.4, 0.35], [6.32, 0.28], [7.91, 0.22], [9.7, 0.16]];

// A gain a voice passes through last, for crossfading between legato notes. stop(at) ends the voice's sources.
// Equal-power curves (sine and cosine, in four straight pieces) keep two different pitches at an even level; two at the
// same pitch, as when gliding, add up in step, so they take straight lines instead.
let POWER = [0, 0.38, 0.71, 0.92, 1];
function crossfader(ctx, stop) {
  let xf = ctx.createGain(), inEnd = 0;
  let ramp = (at, secs, levels) => levels.forEach((x, i) => (i ? xf.gain.linearRampToValueAtTime(x, at + (secs * i) / 4) : xf.gain.setValueAtTime(x, at)));
  return {
    node: xf,
    fadeIn(at, secs, power) {
      ramp(at, secs, power ? POWER : [0, 0.25, 0.5, 0.75, 1]);
      inEnd = at + secs;
    },
    fadeOut(at, secs, power) {
      // A note shorter than its own fade-in is cut short.
      if (at < inEnd) {
        xf.gain.cancelScheduledValues(at);
        xf.gain.linearRampToValueAtTime(0, at + secs);
      } else ramp(at, secs, (power ? POWER : [0, 0.25, 0.5, 0.75, 1]).toReversed());
      stop(at + secs + 0.05);
    },
  };
}

export let SETTLE = 0.75;

export class Engine {
  voices = new Set();
  buses = new Map();
  silent = new Set(); // Tracks that are muted, or not soloed when others are
  external = null; // Plays notes elsewhere, over MIDI: see midi-out.js. Exports don't have it, so they use Sin's own sounds.
  lastNotes = new Map(); // Mono tracks: track id → the note sounding last
  eqBypass = false; // Every track without its EQ, to compare (the page's own engine only: exports always have it)

  constructor(ctx) {
    this.ctx = ctx;
    let limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 8;
    // Firefox starts the limiter afresh whenever its input goes from mono to stereo, as when reverb joins in: keep it stereo.
    limiter.channelCount = 2;
    limiter.channelCountMode = 'explicit';
    this.master = ctx.createGain();
    this.master.gain.value = 0.7;
    this.master.connect(limiter).connect(ctx.destination);
    // In Firefox the limiter starts out clamped down, and takes SETTLE seconds to let go. It's skipped while it hears only
    // silence, so this wakes it: a signal at -100 dB, until it has settled. Exports wait for it, or their first notes come out quiet.
    let wake = ctx.createConstantSource();
    wake.offset.value = 1e-5;
    wake.connect(limiter);
    wake.start();
    wake.stop(ctx.currentTime + SETTLE);

    this.reverb = ctx.createConvolver();
    let len = Math.floor(ctx.sampleRate * 2.2), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      let data = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
    }
    this.reverb.buffer = ir;
    this.reverb.connect(this.master);

    this.delay = ctx.createDelay(4);
    let feedback = ctx.createGain();
    feedback.gain.value = 0.35;
    this.delay.connect(feedback).connect(this.delay);
    this.delay.connect(this.master);

    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    let data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // Friction: two surfaces catching and letting go, as sparse random ticks over a little hiss.
    this.crackle = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    data = this.crackle.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      let tick = Math.random() < 1500 / ctx.sampleRate ? (Math.random() < 0.5 ? -1 : 1) * (0.3 + 0.7 * Math.random()) : 0;
      data[i] = tick + (Math.random() * 2 - 1) * 0.15;
    }
  }

  bus(id) {
    let b = this.buses.get(id);
    if (b) return b;
    b = { in: this.ctx.createGain(), dly: this.ctx.createGain(), rev: this.ctx.createGain() };
    // The track's EQ (lib/eq.js), after its volume and before everything it goes to: flat until sync says otherwise.
    b.eq = EQ_BANDS.map(x => {
      let f = this.ctx.createBiquadFilter();
      f.type = x.type;
      f.frequency.value = FLAT[x.id].f;
      f.Q.value = qParam(x.type, FLAT[x.id].q ?? 0.71);
      return f;
    });
    let out = b.eq.reduce((from, f) => from.connect(f), b.in);
    out.connect(this.master);
    out.connect(b.dly).connect(this.delay);
    out.connect(b.rev).connect(this.reverb);
    this.buses.set(id, b);
    return b;
  }

  // Match volumes, effects and live filters to the song.
  sync(song) {
    let t = this.ctx.currentTime, solo = song.tracks.some(x => x.solo);
    this.delay.delayTime.setTargetAtTime(Math.min(3.9, 45 / song.tempo), t, 0.02);
    for (let x of song.tracks) {
      let b = this.bus(x.id), silent = x.mute || (solo && !x.solo);
      if (silent && !this.silent.has(x.id)) this.external?.stop(x.id);
      this.silent[silent ? 'add' : 'delete'](x.id);
      b.in.gain.setTargetAtTime(silent ? 0 : x.vol ** 2 * 1.4, t, 0.01);
      b.dly.gain.setTargetAtTime(x.dly, t, 0.01);
      b.rev.gain.setTargetAtTime(x.rev, t, 0.01);
      let bands = this.eqBypass ? FLAT : bandsOf(song, x);
      if (b.eqAt !== (b.eqAt = JSON.stringify(bands))) EQ_BANDS.forEach((e, i) => {
        let f = b.eq[i], v = bands[e.id];
        f.frequency.setTargetAtTime(v.f, t, 0.01);
        if (v.g !== undefined) f.gain.setTargetAtTime(v.g, t, 0.01);
        if (v.q !== undefined) f.Q.setTargetAtTime(qParam(e.type, v.q), t, 0.01);
      });
    }
    for (let [id, b] of this.buses) if (!song.tracks.some(x => x.id === id)) b.in.gain.setTargetAtTime(0, t, 0.01);
    for (let v of this.voices) {
      let x = v.filter && song.tracks.find(x => x.id === v.track), s = v.sampled ? x?.inst : x?.synth;
      if (s) v.filter.frequency.setTargetAtTime(s.cut, t, 0.02);
    }
  }

  keep(voice, node) {
    this.voices.add(voice);
    node.addEventListener('ended', () => this.voices.delete(voice));
    return voice;
  }

  // Starts a note. Without a duration it sounds until voice.release().
  // Mono tracks play one note at a time, like a wind instrument or a singer. A note that starts while the last one is
  // still sounding (or just as it ends) is slurred to: when it plays the same samples and they sustain (a flute, not a
  // plucked string, whose fading note would carry on fading), the sounding note just changes pitch, over the glide time
  // (true legato, so nothing new starts and nothing can click or cancel out). Otherwise the
  // new note skips its attack and they crossfade over 50 ms. Every note holds on that long after its end, so the next one
  // has a sounding note to take over from. (A crossfade between two nearly pure tones, like an ocarina's, can beat or
  // cancel out; an instrument like that is usually one sample across its range, so it gets true legato.)
  // Notes must arrive in time order per track, which playback, export and live playing all do.
  note(track, p, t, v = 80, dur = null) {
    // A voice track's notes are sung, by phrase (lib/sung.js): played one by one, they make no sound
    if (track.type === 'voice') return { track: track.id, release() {}, kill() {}, fadeOut() {}, fadeIn() {} };
    let out = !this.silent.has(track.id) && this.external?.note(this.ctx, track, p, t, v, dur == null);
    if (out) {
      if (dur != null) out.release(t + dur);
      return out;
    }
    let mono = track.mono && track.type === 'synth', join = mono && this.joining(track, t);
    let regions = track.inst && SoundFont.ready(track.inst), hold = mono ? 0.05 : 0, voice;
    let used = regions && SoundFont.match(regions, p, v);
    let same = (a, b) => a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]));
    let sustains = used?.length && used.every(r => r.g.sustain <= 100 && r.g.mode & 1);
    if (join && join.voice.retune && sustains && same(join.voice.used, used)) {
      let base = join.voice.base || join.voice;
      join.cut = true;
      base.hold(t);
      base.retune(p - join.p, t, track.glide > 0 && join.t < t ? track.glide : 0.004);
      voice = { track: track.id, base, sampled: base.sampled, filter: base.filter, used, raw: base.raw, retune: base.retune, hold: base.hold, kill: base.kill, fadeOut: base.fadeOut };
      voice.release = voice.raw;
      join = null;
    } else voice = regions ? this.sampled(track, regions, p, t, v, join ? 0.06 : 0) : track.type === 'drums' ? this.drum(track, p, t, v) : this.synth(track, p, t, v);
    if (mono) this.mono(track, voice, p, t, join, join ? hold : 0, hold);
    if (dur != null) voice.release(t + dur);
    return voice;
  }

  // The note still sounding on a mono track that a note starting at t takes over from, if any.
  joining(track, t) {
    let last = this.lastNotes.get(track.id);
    return last && last.t <= t && !last.cut && last.end > t - 0.01 ? last : null;
  }

  mono(track, voice, p, t, join, soft, hold) {
    // Live playing over a track that's playing back can come in before notes already scheduled: leave those alone.
    if (this.lastNotes.get(track.id)?.t > t) return;
    if (join) {
      join.cut = true;
      let slide = track.glide > 0 && join.t < t && join.p !== p;
      join.voice.fadeOut(t, soft, !slide && join.p !== p);
      voice.fadeIn(t, soft, !slide && join.p !== p);
      if (slide) voice.glide?.(join.p - p, t, track.glide);
    }
    let now = { voice, p, t, end: Infinity, cut: false }, release = (voice.raw ||= voice.release);
    voice.release = at => {
      if (now.cut) return;
      now.end = Math.min(now.end, at);
      release(at + hold);
    };
    this.lastNotes.set(track.id, now);
  }

  synth(track, p, t, v) {
    let { ctx } = this, s = track.synth, vol = (v / 100) ** 1.5 * 0.3;
    let env = ctx.createGain(), filter = ctx.createBiquadFilter();
    filter.type = FILTERS[s.ft];
    filter.frequency.value = s.cut;
    filter.Q.value = 0.3 + s.res * 14;
    env.gain.setValueAtTime(0, t);
    env.gain.setTargetAtTime(vol, t, s.a / 3);
    let xf = crossfader(ctx, at => { for (let o of oscs) o.stop(at); });
    filter.connect(env).connect(xf.node).connect(this.bus(track.id).in);
    // Every source has a detune, which glides move.
    let rings = [];
    let oscs = [[s.w1, s.t1, s.l1, 0], [s.w2, s.t2, s.l2, 6]].flatMap(([wave, tune, level, detune]) => {
      let hz = 440 * 2 ** ((p + tune - 69) / 12);
      if (wave === 'Metal') return this.metal(filter, hz, level, detune, t, s.d);
      if (wave === 'Resonator') {
        // It rings on after the envelope ends, so it skips the envelope and the filter goes inside it.
        let r = this.resonator(s, hz, level, v, t);
        rings.push(r);
        r.out.connect(xf.node);
        return r.srcs;
      }
      let o, g = ctx.createGain();
      if (wave === 'Noise') {
        // Pitch makes noise brighter or darker: C4 plays it as recorded.
        o = ctx.createBufferSource();
        o.buffer = this.noise;
        o.loop = true;
        o.detune.value = (p + tune - 60) * 100 + detune;
        g.gain.value = level * 0.7;
      } else {
        o = ctx.createOscillator();
        o.type = WAVES[wave];
        o.frequency.value = hz;
        o.detune.value = detune;
        g.gain.value = level * (wave === 'Sine' ? 1.4 : 0.8);
      }
      o.connect(g).connect(filter);
      o.start(t);
      return [o];
    });
    return this.keep({
      track: track.id, filter, fadeIn: xf.fadeIn, fadeOut: xf.fadeOut,
      // Starts semis away and slides to the note's own pitch.
      glide(semis, at, secs) {
        for (let o of oscs) {
          let base = o.detune.value;
          o.detune.setValueAtTime(base + semis * 100, at);
          o.detune.linearRampToValueAtTime(base, at + secs);
        }
      },
      release(at) {
        if (at > t + s.a) env.gain.setTargetAtTime(vol * s.s, t + s.a, s.d / 3);
        env.gain.setTargetAtTime(0, at, s.r / 4);
        for (let r of rings) r.release(at);
        for (let o of oscs) o.stop(at + s.r * 1.6 + 0.05);
      },
      kill(at) {
        env.gain.cancelScheduledValues(at);
        env.gain.setTargetAtTime(0, at, 0.015);
        for (let r of rings) {
          r.out.gain.cancelScheduledValues(at);
          r.out.gain.setTargetAtTime(0, at, 0.015);
        }
        for (let o of oscs) o.stop(at + 0.1);
      },
    }, oscs[0]);
  }

  // A struck piece of metal at hz: a click of noise for the hit, then partials that ring out over about `decay` seconds
  // (the envelope's Decay), the higher ones sooner. Returns its sources.
  metal(out, hz, level, detune, t, decay) {
    let { ctx } = this, top = ctx.sampleRate * 0.45, ring = 0.08 + decay * 1.6, srcs = [];
    METAL.forEach(([ratio, amp], i) => {
      if (hz * ratio > top) return;
      let o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = hz * ratio;
      o.detune.value = detune;
      g.gain.setValueAtTime(amp * level * 0.32, t);
      g.gain.setTargetAtTime(0, t + 0.002, ring / (1 + i * 0.45) / 3);
      o.connect(g).connect(out);
      o.start(t);
      srcs.push(o);
    });
    let click = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), cg = ctx.createGain();
    click.buffer = this.noise;
    click.loop = true;
    hp.type = 'highpass';
    hp.frequency.value = Math.min(top, hz * 2);
    cg.gain.setValueAtTime(level * 0.9, t);
    cg.gain.setTargetAtTime(0, t, 0.004);
    click.connect(hp).connect(cg).connect(out);
    click.start(t);
    srcs.push(click);
    return srcs;
  }

  // Resonator: an object, struck or scraped, as a bank of narrow resonances at random places (fresh for every note, so
  // no two hits are the same), the higher ones dying sooner. hz sets its size, the envelope's Release how long it rings,
  // and the velocity how hard it's hit, so how bright. A short Attack strikes it; Sustain above 0 also scrapes it, with
  // friction crackle that follows the envelope while the note is held.
  resonator(s, hz, level, v, t) {
    let { ctx } = this, sr = ctx.sampleRate, top = sr * 0.45, ring = Math.max(0.02, s.r), modes = 40;
    let out = ctx.createGain(), mix = ctx.createGain(), filter = ctx.createBiquadFilter();
    filter.type = FILTERS[s.ft];
    filter.frequency.value = s.cut;
    filter.Q.value = 0.3 + s.res * 14;
    mix.gain.value = (level * 0.6 * (v / 100) ** 1.5) / Math.sqrt(modes);
    mix.connect(filter).connect(out);
    let bus = ctx.createGain(), bright = 2500 + (v / 100) ** 2 * 14000;
    for (let i = 0; i < modes; i++) {
      // Spread upwards from hz, crowding together higher up, each nudged at random.
      let f = hz * (1 + (i / modes) ** 1.4 * 15) * (1 + (Math.random() - 0.5) * 0.12);
      if (f > top) continue;
      let tau = Math.min(ring / 4, (ring / 4) * Math.sqrt(hz / f) * (0.6 + Math.random() * 0.8));
      let w = (2 * Math.PI * f) / sr, Q = Math.min(30000, Math.PI * f * tau);
      let amp = (0.3 + Math.random() * 0.7) * Math.exp(-f / bright);
      let bp = ctx.createBiquadFilter(), g = ctx.createGain();
      bp.type = 'bandpass';
      bp.frequency.value = f;
      bp.Q.value = Q;
      // The simulated level of a strike through this filter is about 3.5 / (Q / sin w).
      g.gain.value = (amp * Q) / Math.sin(w) / 3.5;
      bus.connect(bp).connect(g).connect(mix);
    }
    let srcs = [];
    if (s.a < 0.03) {
      // The strike: a burst of noise a millisecond or two long.
      let hit = ctx.createBufferSource(), hg = ctx.createGain();
      hit.buffer = this.noise;
      hit.loop = true;
      hg.gain.setValueAtTime(1, t);
      hg.gain.setTargetAtTime(0, t, 0.0015);
      hit.connect(hg).connect(bus);
      hit.start(t);
      srcs.push(hit);
    }
    let rub = null, rg = ctx.createGain();
    if (s.s > 0 || s.a >= 0.03) {
      // The scrape, about as loud as a strike's ring while it sustains.
      rub = ctx.createBufferSource();
      rub.buffer = this.crackle;
      rub.loop = true;
      rub.playbackRate.value = 0.8 + Math.random() * 0.4;
      let peak = 0.12;
      rg.gain.setValueAtTime(0, t);
      rg.gain.setTargetAtTime(peak, t, Math.max(0.002, s.a) / 3);
      rg.gain.setTargetAtTime(peak * s.s, t + s.a, s.d / 3);
      rub.connect(rg).connect(bus);
      rub.start(t);
      srcs.push(rub);
    }
    return {
      out, srcs,
      release(at) {
        rg.gain.cancelScheduledValues(at);
        rg.gain.setTargetAtTime(0, at, 0.02);
      },
    };
  }

  sampled(track, regions, p, t, v, skip = 0) {
    let out = this.ctx.createGain(), filter = null, sources = [];
    let xf = crossfader(this.ctx, at => { for (let s of sources) s.stop(at); });
    out.gain.value = 0.7;
    out.connect(xf.node).connect(this.bus(track.id).in);
    if (track.inst.cut < 20000) {
      filter = this.ctx.createBiquadFilter();
      filter.frequency.value = track.inst.cut;
      filter.Q.value = 0;
      filter.connect(out);
    }
    let { sources: started, choke, release, hold, retune, used } = SoundFont.play(this.ctx, filter || out, regions, track.inst, p, t, v, skip);
    sources.push(...started);
    let voice = { track: track.id, sampled: true, filter, choke, t, release, hold, retune, used, fadeIn: xf.fadeIn, fadeOut: xf.fadeOut };
    voice.glide = (semis, at, secs) => {
      for (let s of sources) {
        let rate = s.playbackRate.value;
        s.playbackRate.setValueAtTime(rate * 2 ** (semis / 12), at);
        s.playbackRate.exponentialRampToValueAtTime(rate, at + secs);
      }
    };
    voice.kill = at => {
      out.gain.setTargetAtTime(0, at, 0.015);
      for (let s of sources) s.stop(Math.max(t, at) + 0.1);
    };
    // Sounds that cut each other off, like open and closed hi-hats.
    if (choke) for (let x of this.voices) if (x.track === track.id && x.choke === choke && x.t < t) x.kill(t);
    let left = sources.length;
    for (let s of sources) s.addEventListener('ended', () => { if (!--left) this.voices.delete(voice); });
    if (left) this.voices.add(voice);
    return voice;
  }

  drum(track, p, t, v) {
    let { ctx } = this, out = this.bus(track.id).in, vol = (v / 100) ** 1.5, g = ctx.createGain(), src;
    let fade = (peak, len) => {
      g.gain.setValueAtTime(peak * vol, t);
      g.gain.exponentialRampToValueAtTime(0.0005, t + len);
      src.start(t);
      src.stop(t + len + 0.02);
    };
    if (p <= 37 || (p >= 41 && p <= 50 && ![42, 44, 46, 49].includes(p))) {
      let kick = p <= 37, hz = kick ? 48 : 70 + (p - 41) * 14;
      src = ctx.createOscillator();
      src.frequency.setValueAtTime(hz * (kick ? 3.4 : 1.8), t);
      src.frequency.exponentialRampToValueAtTime(hz, t + 0.08);
      src.connect(g);
      fade(0.95, kick ? 0.42 : 0.35);
    } else {
      src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      let f = ctx.createBiquadFilter(), snare = p < 41;
      f.type = snare ? 'bandpass' : 'highpass';
      f.frequency.value = snare ? 1900 : 7500;
      f.Q.value = 0.6;
      src.connect(f).connect(g);
      fade(snare ? 0.8 : 0.35, snare ? 0.2 : p === 46 || p >= 49 ? 0.45 : 0.06);
    }
    g.connect(out);
    return this.keep({
      track: track.id,
      release() {},
      kill(at) {
        g.gain.cancelScheduledValues(at);
        g.gain.setTargetAtTime(0, at, 0.01);
        src.stop(at + 0.08);
      },
    }, src);
  }

  clip(track, buffer, t, offset = 0) {
    let src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.bus(track.id).in);
    src.start(t, offset);
    return this.keep({ track: track.id, clip: true, release() {}, kill: at => src.stop(at) }, src);
  }

  stopClips(at) {
    for (let v of this.voices) if (v.clip) v.kill(at);
  }

  stopAll() {
    this.external?.stop();
    this.lastNotes.clear();
    for (let v of this.voices) v.kill(this.ctx.currentTime);
  }
}

export function wav(buffer) {
  let n = buffer.length, view = new DataView(new ArrayBuffer(44 + n * 4));
  let text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + n * 4, true); text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true);
  view.setUint32(24, buffer.sampleRate, true); view.setUint32(28, buffer.sampleRate * 4, true);
  view.setUint16(32, 4, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, n * 4, true);
  let [l, r] = [buffer.getChannelData(0), buffer.getChannelData(1)];
  for (let i = 0; i < n; i++) {
    view.setInt16(44 + i * 4, Math.max(-1, Math.min(1, l[i])) * 32767, true);
    view.setInt16(46 + i * 4, Math.max(-1, Math.min(1, r[i])) * 32767, true);
  }
  return new Blob([view], { type: 'audio/wav' });
}

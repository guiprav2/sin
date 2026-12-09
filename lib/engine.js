import * as SoundFont from './soundfont.js';

// Sound. Works with a live AudioContext or an OfflineAudioContext (export).
let WAVES = { Saw: 'sawtooth', Square: 'square', Sine: 'sine' };
let FILTERS = { Low: 'lowpass', Band: 'bandpass', High: 'highpass' };

export class Engine {
  voices = new Set();
  buses = new Map();

  constructor(ctx) {
    this.ctx = ctx;
    let limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 8;
    this.master = ctx.createGain();
    this.master.gain.value = 0.7;
    this.master.connect(limiter).connect(ctx.destination);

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
  }

  bus(id) {
    let b = this.buses.get(id);
    if (b) return b;
    b = { in: this.ctx.createGain(), dly: this.ctx.createGain(), rev: this.ctx.createGain() };
    b.in.connect(this.master);
    b.in.connect(b.dly).connect(this.delay);
    b.in.connect(b.rev).connect(this.reverb);
    this.buses.set(id, b);
    return b;
  }

  // Match volumes, effects and live filters to the song.
  sync(song) {
    let t = this.ctx.currentTime, solo = song.tracks.some(x => x.solo);
    this.delay.delayTime.setTargetAtTime(Math.min(3.9, 45 / song.tempo), t, 0.02);
    for (let x of song.tracks) {
      let b = this.bus(x.id);
      b.in.gain.setTargetAtTime(x.mute || (solo && !x.solo) ? 0 : x.vol ** 2 * 1.4, t, 0.01);
      b.dly.gain.setTargetAtTime(x.dly, t, 0.01);
      b.rev.gain.setTargetAtTime(x.rev, t, 0.01);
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
  note(track, p, t, v = 80, dur = null) {
    let regions = track.inst && SoundFont.ready(track.inst);
    let voice = regions ? this.sampled(track, regions, p, t, v) : track.type === 'drums' ? this.drum(track, p, t, v) : this.synth(track, p, t, v);
    if (dur != null) voice.release(t + dur);
    return voice;
  }

  synth(track, p, t, v) {
    let { ctx } = this, s = track.synth, vol = (v / 100) ** 1.5 * 0.3;
    let env = ctx.createGain(), filter = ctx.createBiquadFilter();
    filter.type = FILTERS[s.ft];
    filter.frequency.value = s.cut;
    filter.Q.value = 0.3 + s.res * 14;
    env.gain.setValueAtTime(0, t);
    env.gain.setTargetAtTime(vol, t, s.a / 3);
    filter.connect(env).connect(this.bus(track.id).in);
    let oscs = [[s.w1, s.t1, s.l1, 0], [s.w2, s.t2, s.l2, 6]].map(([wave, tune, level, detune]) => {
      let o = ctx.createOscillator(), g = ctx.createGain();
      o.type = WAVES[wave];
      o.frequency.value = 440 * 2 ** ((p + tune - 69) / 12);
      o.detune.value = detune;
      g.gain.value = level * (wave === 'Sine' ? 1.4 : 0.8);
      o.connect(g).connect(filter);
      o.start(t);
      return o;
    });
    return this.keep({
      track: track.id, filter,
      release(at) {
        if (at > t + s.a) env.gain.setTargetAtTime(vol * s.s, t + s.a, s.d / 3);
        env.gain.setTargetAtTime(0, at, s.r / 4);
        for (let o of oscs) o.stop(at + s.r * 1.6 + 0.05);
      },
      kill(at) {
        env.gain.cancelScheduledValues(at);
        env.gain.setTargetAtTime(0, at, 0.015);
        for (let o of oscs) o.stop(at + 0.1);
      },
    }, oscs[0]);
  }

  sampled(track, regions, p, t, v) {
    let out = this.ctx.createGain(), filter = null;
    out.gain.value = 0.7;
    out.connect(this.bus(track.id).in);
    if (track.inst.cut < 20000) {
      filter = this.ctx.createBiquadFilter();
      filter.frequency.value = track.inst.cut;
      filter.Q.value = 0;
      filter.connect(out);
    }
    let { sources, choke, release } = SoundFont.play(this.ctx, filter || out, regions, track.inst, p, t, v);
    let voice = { track: track.id, sampled: true, filter, choke, t, release };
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

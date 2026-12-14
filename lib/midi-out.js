// Plays tracks on other programs' instruments. Each track sent out gets its own MIDI port, made by the bridge, that a
// synth can listen to. Notes are sent ahead of time with the moment they're due, and the bridge waits until then.
import * as Bridge from './bridge.js';
import { wall } from './clock.js';

let wanted = '', open = new Set(), next = 1, error = null;

export let status = () => ({ ports: [...open], error });

// Which tracks have ports. Asks the bridge only when something changed, or it's a new connection.
export function sync(song) {
  let tracks = song.tracks.filter(t => t.midi && t.notes).map(t => ({ id: t.id, name: t.name }));
  let now = JSON.stringify(tracks);
  if (now === wanted) return;
  if (Bridge.send({ type: 'midi.ports', tracks })) wanted = now;
}

// The bridge's answer.
export function answer(msg) {
  open = new Set(msg.ports);
  error = msg.error || null;
}

export function disconnected() {
  wanted = '';
  open.clear();
  early = [];
  error = null;
}

// When a moment on the audio clock is heard, as a time of day. The browser's output runs well behind currentTime (a third of
// a second is common), and only getOutputTimestamp says by how much, steadily. While the output warms up it's wrong,
// so it's trusted once two readings agree. Until then this returns null.
// After that the browser still revises its guess by 10 or 20 ms now and then, which would sound like a stumble, so the gap
// between the two clocks eases toward each new reading over a few seconds. A big jump is real (the sound dropped out).
let trusted = null, reading = null, eased = 0, easedAt = 0;
function heardAt(ctx, t) {
  let now = performance.now(), o = ctx.getOutputTimestamp?.();
  if (!o) return wall() + (t - ctx.currentTime + (ctx.outputLatency || 0)) * 1000;
  if (now - o.performanceTime > 500) trusted = reading = null; // It stopped, or hasn't started
  let gap = o.performanceTime - o.contextTime * 1000;
  if (trusted === ctx) {
    if (Math.abs(gap - eased) > 60) eased = gap;
    else eased += (gap - eased) * (1 - Math.exp((easedAt - now) / 3000));
    easedAt = now;
  } else if (now - o.performanceTime <= 500) {
    if (reading && o.contextTime - reading.at > 0.01 && Math.abs(gap - reading.gap) < 5) {
      trusted = ctx;
      eased = gap;
      easedAt = now;
    }
    else if (!reading || Math.abs(gap - reading.gap) >= 5) reading = { at: o.contextTime, gap };
  }
  if (trusted !== ctx) return null;
  return wall() + eased + t * 1000 - now;
}

// How long playback should wait before its first note. The first time, the output has to warm up and the page is busy.
export let lead = ctx => (open.size && trusted !== ctx ? 0.6 : 0.08);

// Messages from before the clock was known, in order.
let early = [], timer = null;
function post(ctx, msg, t) {
  let at = t == null ? wall() : heardAt(ctx, t);
  if (at != null && !early.length) return Bridge.send({ ...msg, at });
  early.push({ ctx, msg, t });
  timer ||= setInterval(() => {
    while (early.length) {
      let { ctx, msg, t } = early[0], at = t == null ? wall() : heardAt(ctx, t);
      if (at == null) return;
      early.shift();
      Bridge.send({ ...msg, at });
    }
    clearInterval(timer);
    timer = null;
  }, 5);
}

// Starts a note on the track's port. Nothing is returned if it has none, and then Sin plays the note itself.
// live: it's being played right now, so it goes out at once, rather than in step with what's coming out of the speakers.
export function note(ctx, track, p, t, v, live) {
  if (!track.midi || !open.has(track.id)) return null;
  let id = next++, off = at => post(ctx, { type: 'midi.off', track: track.id, id }, live ? null : at);
  post(ctx, { type: 'midi.on', track: track.id, id, p, v, drums: track.type === 'drums' }, live ? null : t);
  return { track: track.id, release: off, kill: off };
}

// Silences one track, or all of them, and forgets the notes still waiting.
export function stop(track) {
  early = early.filter(x => track != null && x.msg.track !== track);
  if (open.size) Bridge.send({ type: 'midi.stop', track });
}

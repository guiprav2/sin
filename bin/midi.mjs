// The bridge's MIDI ports: one for each track that a Sin page sends out.
import { wall } from '../lib/clock.js';

let ports = new Map(); // "Sin: <track>" → { out, owner, track, waiting: [{ at, id, on, bytes }], sounding: Map pitch → id }
let lib = null, timer = null, spinning = false;

let finite = (...xs) => xs.every(Number.isFinite);
let portsOf = (owner, track) => [...ports.values()].filter(x => x.owner === owner && (track == null || x.track === track));

function silence(port) {
  port.waiting = [];
  for (let [p, { ch }] of port.sounding) port.out.sendMessage([0x80 | ch, p, 0]);
  port.sounding.clear();
}

function close(name) {
  let port = ports.get(name);
  silence(port);
  port.out.closePort();
  port.out.destroy();
  ports.delete(name);
}

// Opens a port for each of the page's tracks and closes those it no longer wants. Ports that stay are left alone, so the
// synths listening to them stay connected.
async function setPorts(owner, tracks) {
  let wanted = new Map();
  for (let { id, name } of tracks.slice(0, 64)) {
    let base = 'Sin: ' + (String(name).replace(/[^\p{L}\p{N} ._#()&+-]/gu, '').trim().slice(0, 40) || 'Track'), label = base;
    for (let i = 2; wanted.has(label); i++) label = `${base} (${i})`;
    wanted.set(label, id);
  }
  // A port whose page is gone waits for the page to come back, as it does after a reload.
  for (let [name, port] of [...ports]) if (!wanted.has(name) && (port.owner === owner || !port.owner)) close(name);
  let open = [], error = null;
  try {
    if (wanted.size) lib ||= (await import('@julusian/midi')).default;
  } catch { return { ports: [], error: 'The MIDI library is missing. Run npm install, then start the bridge again.' }; }
  for (let [name, track] of wanted) {
    let port = ports.get(name);
    if (port?.owner && port.owner !== owner) { error = `Another Sin page is using "${name}"`; continue; }
    if (!port) {
      let out = new lib.Output();
      try { out.openVirtualPort(name); } catch (err) {
        out.destroy();
        error = process.platform === 'win32' ? 'Windows doesn’t let programs make their own MIDI ports' : err.message;
        continue;
      }
      ports.set(name, (port = { out, waiting: [], sounding: new Map() }));
    }
    Object.assign(port, { owner, track });
    open.push(track);
  }
  return { ports: open, error };
}

// Timers are only good to a millisecond or so, so they stop a little short and the rest is spent checking the clock.
function tick() {
  clearTimeout(timer);
  timer = null;
  spinning = false;
  let now = wall(), soonest = Infinity;
  for (let port of ports.values()) {
    while (port.waiting[0]?.at <= now) play(port, port.waiting.shift());
    soonest = Math.min(soonest, port.waiting[0]?.at ?? Infinity);
  }
  if (soonest === Infinity) return;
  if (soonest - now > 2) timer = setTimeout(tick, soonest - now - 2);
  else {
    spinning = true;
    setImmediate(tick);
  }
}

// A pitch can start again before its last note has ended: that note is ended first, and its own end is ignored later.
function play(port, { on, id, p, v, ch }) {
  if (on) {
    if (port.sounding.has(p)) port.out.sendMessage([0x80 | port.sounding.get(p).ch, p, 0]);
    port.sounding.set(p, { id, ch });
    port.out.sendMessage([0x90 | ch, p, v]);
    return;
  }
  for (let [pitch, x] of port.sounding) if (x.id === id) {
    port.out.sendMessage([0x80 | x.ch, pitch, 0]);
    port.sounding.delete(pitch);
  }
}

function wait(port, ev) {
  if (port.waiting.length > 20000) return;
  let i = port.waiting.length;
  while (i && port.waiting[i - 1].at > ev.at) i--;
  port.waiting.splice(i, 0, ev);
  if (!spinning) tick();
}

// Messages come from a web page, so they can only ever become notes on that page's own ports.
export async function message(owner, msg) {
  if (msg.type === 'midi.ports' && Array.isArray(msg.tracks)) return { type: 'midi', ...(await setPorts(owner, msg.tracks)) };
  if (msg.type === 'midi.stop') for (let port of portsOf(owner, msg.track)) silence(port);
  let [port] = portsOf(owner, msg.track ?? NaN);
  if (!port || !finite(msg.id, msg.at)) return;
  if (msg.type === 'midi.on' && finite(msg.p, msg.v) && msg.p >= 0 && msg.p <= 127) {
    wait(port, { on: true, at: msg.at, id: msg.id, p: Math.round(msg.p), v: Math.min(127, Math.max(1, Math.round(msg.v * 1.27))), ch: msg.drums ? 9 : 0 });
  }
  if (msg.type === 'midi.off') wait(port, { on: false, at: msg.at, id: msg.id });
}

export function gone(owner) {
  for (let port of portsOf(owner)) {
    silence(port);
    port.owner = null;
  }
}

export function closeAll() {
  for (let name of [...ports.keys()]) close(name);
}

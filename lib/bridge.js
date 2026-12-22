// The page's end of bin/bridge.mjs. Local pages look for a bridge by themselves. Anywhere else, Sin leaves the visitor's
// computer alone until they ask for a bridge (toggle), and remembers that they did.
import { store } from './tour/mode.js';

let WANTED = 'sin.bridge';
let socket = null, timer = null, run = null, connecting = false, tell = () => {}, hear = () => {}, sung = () => {};

let port = () => new URLSearchParams(location.search).get('bridgePort') || 8786;
// The bridge's address for a path, as from this page
export let url = path => `http://127.0.0.1:${port()}${path}`;
export let isLocal = () => location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.hostname.endsWith('.localhost');
let wanted = isLocal() || store.getItem(WANTED) === 'on';

// off, looking (none found yet) or connected
export let status = () => !wanted ? 'off' : socket?.readyState === 1 ? 'connected' : 'looking';

// changed() is called whenever status may have changed.
export function start(handler, changed = () => {}) {
  run = handler;
  tell = changed;
  if (wanted && !socket && !timer) connect();
}

export function stop() {
  run = null;
  clearTimeout(timer);
  timer = null;
  socket?.close();
  socket = null;
}

// For pages that aren't local: connects to the visitor's own bridge, or leaves it.
export function toggle(on = !wanted) {
  wanted = on;
  try { store.setItem(WANTED, on ? 'on' : 'off'); } catch (err) { console.warn('Not saved', err); }
  let handler = run;
  stop();
  start(handler, tell);
  tell();
}

// False when there's no bridge to send it to.
export function send(msg) {
  if (socket?.readyState !== 1) return false;
  socket.send(JSON.stringify(msg));
  return true;
}

export function emit(name, data = {}) {
  send({ type: 'event', name, data });
}

// What the bridge says about MIDI.
export let onMidi = fn => { hear = fn; };
// What the bridge's singer sends back (lib/sung.js).
export let onSing = fn => { sung = fn; };

function retry() {
  if (run && wanted) timer ||= setTimeout(connect, 4000);
}

async function connect() {
  timer = null;
  if (socket || connecting) return;
  connecting = true;
  // Asking first avoids a console error every few seconds from a failed WebSocket.
  let there = false;
  try { there = (await fetch(`http://127.0.0.1:${port()}/health`)).ok; } catch (err) { /* not running, or this site isn't allowed */ }
  connecting = false;
  if (!there) return retry();
  if (!run || !wanted || socket) return;
  let ws = (socket = new WebSocket(`ws://127.0.0.1:${port()}/sin`));
  ws.onopen = () => tell();
  ws.onmessage = async ev => {
    let msg = JSON.parse(ev.data), { type, id, op, args } = msg, out;
    if (type === 'midi') return hear(msg);
    if (type === 'sing') return sung(msg);
    if (type !== 'rpc' || !run) return;
    try { out = { result: (await run(op, args || {})) ?? null }; } catch (err) { out = { error: err.message || String(err) }; }
    if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'result', id, ...out }));
  };
  ws.onclose = () => {
    if (socket === ws) {
      socket = null;
      tell();
      retry();
    }
  };
}

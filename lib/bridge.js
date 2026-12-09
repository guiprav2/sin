// The page's end of bin/bridge.mjs. Only local pages look for a bridge.
let socket = null, timer = null, run = null;

let port = () => new URLSearchParams(location.search).get('bridgePort') || 8786;
let isLocal = () => location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.hostname.endsWith('.localhost');

export function start(handler) {
  run = handler;
  if (isLocal() && !socket && !timer) connect();
}

export function stop() {
  run = null;
  clearTimeout(timer);
  timer = null;
  socket?.close();
  socket = null;
}

export function emit(name, data = {}) {
  if (socket?.readyState === 1) socket.send(JSON.stringify({ type: 'event', name, data }));
}

function retry() {
  if (run) timer ||= setTimeout(connect, 4000);
}

async function connect() {
  timer = null;
  // Asking first avoids a console error every few seconds from a failed WebSocket.
  try { await fetch(`http://127.0.0.1:${port()}/health`); } catch (err) { return retry(); }
  if (!run || socket) return;
  let ws = (socket = new WebSocket(`ws://127.0.0.1:${port()}/sin`));
  ws.onmessage = async ev => {
    let { type, id, op, args } = JSON.parse(ev.data), out;
    if (type !== 'rpc' || !run) return;
    try { out = { result: (await run(op, args || {})) ?? null }; } catch (err) { out = { error: err.message || String(err) }; }
    if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'result', id, ...out }));
  };
  ws.onclose = () => {
    if (socket === ws) socket = null;
    retry();
  };
}

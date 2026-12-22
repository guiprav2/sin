#!/usr/bin/env node
// Connects an external harness to the Sin page open in the browser.
//   POST /rpc {op, args, timeoutMs}        run an operation (op "ops" lists them all)
//   POST /file?op=media.import&name=x.wav  run an operation on an uploaded file; other query params are its args
//   GET  /file?op=song.exportWav           run an operation that returns a file
//   GET  /events?since=<ms>, /health       what the user's been doing (also in .sin-bridge/events.ndjson)
//   POST /voice?name=x.zip                 a voice file the user gives, kept until a page installs it (sing-host.mjs)
// Only local programs and local pages may use it. The deployed Sin may connect as a page, and nothing more.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import * as Midi from './midi.mjs';
import * as Sing from './sing-host.mjs';

let port = Number(process.env.SIN_BRIDGE_PORT || 8786), MAX = 256 * 1024 * 1024;
let dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.sin-bridge'), log = path.join(dir, port === 8786 ? 'events.ndjson' : `events-${port}.ndjson`);
fs.mkdirSync(dir, { recursive: true });

let local = host => host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost');
let localUrl = url => { try { return local(new URL(url).hostname); } catch { return false; } };
// Deployed copies of Sin. They can ask for /health and connect as the page agents work on, but can't give commands.
let sites = new Set(['https://sin-music.netlify.app', ...(process.env.SIN_BRIDGE_SITES || '').split(',').map(x => x.trim().replace(/\/$/, '')).filter(Boolean)]);
// Checking Host as well stops a web page from reaching us through a DNS name that points here.
let hostOk = req => localUrl('http://' + req.headers.host);
// Programs (agents, Nasty) send no Origin. Browsers leave it out too when a page merely loads something, like an image, but
// then say it's for another site. Never accept the Origin "null": any website can send it, from a sandboxed frame.
let fromProgram = req => !req.headers.origin && ['none', 'same-origin', undefined].includes(req.headers['sec-fetch-site']);
let trusted = req => hostOk(req) && (fromProgram(req) || localUrl(req.headers.origin));
let page = req => trusted(req) || (hostOk(req) && sites.has(req.headers.origin));

let clients = [], pending = new Map(), events = [];
function emit(type, fields = {}) {
  let ev = { ts: Date.now(), ...fields, type };
  events.push(ev);
  if (events.length > 2000) events.shift();
  fs.appendFile(log, JSON.stringify(ev) + '\n', () => {});
}

function call({ op, args = {}, timeoutMs = 20000 }) {
  let ws = clients.at(-1), id = crypto.randomUUID(); // The newest page answers.
  if (!ws) return Promise.resolve({ ok: false, error: 'no_client: open Sin in preview' });
  return new Promise(resolve => {
    let done = out => { clearTimeout(timer); pending.delete(id); resolve(out); };
    let timer = setTimeout(() => done({ ok: false, error: 'timeout' }), Math.min(Math.max(+timeoutMs || 20000, 1000), 180000));
    pending.set(id, { ws, done });
    ws.send(JSON.stringify({ type: 'rpc', id, op, args }));
  });
}

async function body(req) {
  let chunks = [], size = 0;
  for await (let c of req) {
    if ((size += c.length) > MAX) throw new Error('too big');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

let server = http.createServer(async (req, res) => {
  let json = (code, obj) => res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(obj));
  if (!(new URL(req.url, 'http://x').pathname === '/health' ? page : trusted)(req)) return json(403, { ok: false, error: 'forbidden' });
  if (req.headers.origin) {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
  if (req.method === 'OPTIONS') return res.writeHead(204).end();
  let url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/health') return json(200, { ok: true, clients: clients.length });
    if (url.pathname === '/events') return json(200, events.filter(e => e.ts > (+url.searchParams.get('since') || 0)));
    if (url.pathname === '/voice' && req.method === 'POST') return json(200, { ok: true, upload: await Sing.upload(req, url.searchParams.get('name')) });
    if (url.pathname === '/rpc' && req.method === 'POST') {
      let out = await call(JSON.parse(String(await body(req))));
      return json(out.ok ? 200 : 500, out);
    }
    if (url.pathname === '/file') {
      let { op, ...args } = Object.fromEntries(url.searchParams);
      if (req.method === 'POST') Object.assign(args, { mime: req.headers['content-type'], base64: (await body(req)).toString('base64') });
      let out = await call({ op, args, timeoutMs: 180000 });
      if (!out.result?.base64) return json(out.ok ? 200 : 500, out);
      return res.writeHead(200, { 'Content-Type': out.result.mime }).end(Buffer.from(out.result.base64, 'base64'));
    }
    json(404, { ok: false, error: 'not found' });
  } catch (err) { json(400, { ok: false, error: err.message }); }
});

new WebSocketServer({ server, path: '/sin', maxPayload: 2 * MAX, verifyClient: ({ req }) => page(req) }).on('connection', (ws, req) => {
  // Sin's own local pages may do more than deployed ones (install voices from a link or a file)
  ws.trusted = trusted(req);
  clients.push(ws);
  emit('client', { op: 'connect' });
  ws.on('error', () => {});
  ws.on('message', data => {
    let msg;
    try { msg = JSON.parse(String(data)); } catch { return; }
    if (msg.type === 'event') emit(msg.name, msg.data);
    else if (msg.type === 'sing.cancel') Sing.cancel(ws, msg);
    else if (msg.type === 'sing.voices' && typeof msg.id === 'string' && msg.id.length <= 64) ws.send(JSON.stringify({ type: 'sing', ...Sing.voices(msg) }));
    else if (msg.type === 'sing.install') Sing.install(ws, msg, ws.trusted);
    else if (msg.type === 'sing.render') Sing.render(ws, msg).then(out => ws.readyState === 1 && ws.send(JSON.stringify({ type: 'sing', ...out })));
    else if (/^midi\./.test(msg.type)) Midi.message(ws, msg).then(out => out && ws.readyState === 1 && ws.send(JSON.stringify(out))).catch(err => console.error('MIDI:', err.message));
    else pending.get(msg.id)?.done({ ok: !msg.error, result: msg.result, error: msg.error });
  });
  ws.on('close', () => {
    clients = clients.filter(x => x !== ws);
    Midi.gone(ws);
    Sing.gone(ws);
    emit('client', { op: 'disconnect' });
    for (let p of [...pending.values()]) if (p.ws === ws) p.done({ ok: false, error: 'client_gone' });
  });
});

// Notes still sounding would go on forever in the synths.
for (let sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { Midi.closeAll(); Sing.stop(); process.exit(); });

server.on('error', err => { console.error(err.message); process.exit(1); });
server.listen(port, '127.0.0.1', () => console.log(`Sin bridge on http://127.0.0.1:${port}`));

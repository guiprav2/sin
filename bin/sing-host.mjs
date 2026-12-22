// The bridge's singing: runs bin/singer.mjs as a child process, started the first time a page asks for a phrase, and
// keeps every phrase it sings in .sin-bridge/sung/, by its plan, so a phrase is never sung twice.
// Pages, even the deployed site's, may ask: what they send is checked to be a plan and nothing else, and becomes sound only.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SINGERS } from '../lib/sing.js';

let here = path.dirname(fileURLToPath(import.meta.url)), dir = path.resolve(here, '..', '.sin-bridge', 'sung');
let child = null;
// Kept phrases are by plan and by how the singer sings (VERSION in singer.mjs, read without loading it)
let version = () => /export let VERSION = (\d+)/.exec(fs.readFileSync(path.join(here, 'singer.mjs'), 'utf8'))?.[1] || '1';


let fin = (x, a, b) => typeof x === 'number' && isFinite(x) && x >= a && x <= b;
let str = (x, max) => typeof x === 'string' && x.length <= max && !/[\u0000-\u001f]/.test(x);
// Only what a plan has, in its bounds: a phrase is up to 48 notes and a minute long.
function check(plan) {
  if (!plan || typeof plan !== 'object' || !SINGERS.includes(plan.singer) || !fin(plan.vib, 0, 1) || !fin(plan.drift ?? 0, 0, 30) || !fin(plan.scoop ?? 0, 0, 2)) return null;
  let notes = plan.notes;
  if (!Array.isArray(notes) || !notes.length || notes.length > 48) return null;
  let out = [];
  for (let n of notes) {
    if (!n || !fin(n.t0, 0, 60) || !fin(n.t1, n.t0, 60) || !fin(n.p, 12, 119) || !str(n.w, 64) || (n.ph !== undefined && !str(n.ph, 64))) return null;
    out.push({ t0: n.t0, t1: n.t1, p: n.p, w: n.w, ...(n.ph !== undefined ? { ph: n.ph } : {}) });
  }
  return { singer: plan.singer, vib: plan.vib, drift: plan.drift ?? 0, scoop: plan.scoop ?? 0, notes: out };
}

// The bridge hands the singer one phrase at a time and keeps the rest in line here, so a phrase nobody wants any more
// can be dropped from the line, or stopped while it's being sung.
let line = [], now = null; // jobs: { id, ws, plan, done }

function start() {
  child = fork(path.join(here, 'singer.mjs'), [], { execArgv: ['--max-old-space-size=4000'], stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  // Below everything else, so the page and its playback stay smooth while it sings
  try { os.setPriority(child.pid, 15); } catch { /* not allowed here */ }
  child.on('message', ({ id, wav, error, stage }) => {
    if (id !== now?.id) return;
    if (stage) {
      // (while it downloads what it needs, see sing-install.mjs, it's never stopped: that would start the download over)
      if (/^(Downloading|Installing|Checking|Unpacking)/.test(stage)) now.installing = true;
      else if (now.installing && now.stopped) { now.installing = false; child.kill(); return; }
      else now.installing = false;
      if (now.ws.readyState === 1) now.ws.send(JSON.stringify({ type: 'sing', id, stage }));
    }
    else finish(wav ? { wav } : { error });
  });
  child.on('exit', code => {
    child = null;
    if (now) finish({ error: now.stopped ? 'stopped' : `The singer stopped (${code ?? 'killed'})` });
  });
}

function finish(out) {
  let job = now;
  now = null;
  job.done(out);
  next();
}

// The singer needs about 1.7 GB once its models are in. Starting it with less free would push the whole computer into
// swapping (it froze one once), so phrases wait in line until there's room.
function freeGB() {
  try { return +/MemAvailable:\s+(\d+)/.exec(fs.readFileSync('/proc/meminfo', 'utf8'))[1] / 1048576; } catch { return os.freemem() / 1073741824; }
}

function next() {
  if (now || !line.length) return;
  if (!child && freeGB() < 2) {
    let stage = `Waiting for free memory (${freeGB().toFixed(1)} of 2 GB)`;
    for (let job of line) if (job.ws.readyState === 1) job.ws.send(JSON.stringify({ type: 'sing', id: job.id, stage }));
    clearTimeout(next.timer);
    next.timer = setTimeout(next, 5000);
    return;
  }
  now = line.shift();
  if (!child) start();
  child.send({ id: now.id, plan: now.plan });
}

export async function render(ws, { id, plan }) {
  if (typeof id !== 'string' || id.length > 64) return { id: null, error: 'bad id' };
  plan = check(plan);
  if (!plan) return { id, error: 'Not a phrase Sin can sing' };
  let key = crypto.createHash('sha256').update(version() + JSON.stringify(plan)).digest('hex'), file = path.join(dir, key + '.wav');
  try { return { id, wav: (await fs.promises.readFile(file)).toString('base64') }; } catch { /* not sung yet */ }
  if (line.filter(j => j.ws === ws).length >= 64) return { id, error: 'Too many phrases waiting' };
  let out = await new Promise(done => {
    line.push({ id, ws, plan, done });
    next();
  });
  if (out.wav) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFile(file, Buffer.from(out.wav, 'base64'), () => {});
  }
  return { id, ...out };
}

// A phrase its page doesn't want any more: out of the line, or stopped (the singer starts again, which takes a while
// but less than singing on).
export function cancel(ws, { id }) {
  let at = line.findIndex(j => j.id === id && j.ws === ws);
  if (at >= 0) return line.splice(at, 1)[0].done({ error: 'stopped' });
  if (now?.id === id && now.ws === ws) { now.stopped = true; if (!now.installing) child?.kill(); }
}

export function gone(ws) {
  for (let j of line.filter(j => j.ws === ws)) cancel(ws, j);
  if (now?.ws === ws) cancel(ws, now);
}
export function stop() { child?.kill(); }

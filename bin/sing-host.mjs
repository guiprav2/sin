// The bridge's singing: runs bin/singer.mjs as a child process, started the first time a page asks for a phrase, and
// keeps every phrase it sings in .sin-bridge/sung/, by its plan, so a phrase is never sung twice.
// Pages, even the deployed site's, may ask: what they send is checked to be a plan and nothing else, and becomes sound only.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SINGER } from '../lib/sing.js';
import { rvcFile, DIR } from './sing-install.mjs';
import { list, singerDir, CATALOG, rvcBroken } from './voices.mjs';
import { baseWav } from './sing-base.mjs';

let here = path.dirname(fileURLToPath(import.meta.url)), dir = path.resolve(here, '..', '.sin-bridge', 'sung');
let child = null;
// Kept phrases are by plan and by how the singer sings (VERSION in singer.mjs, read without loading it)
let version = () => /export let VERSION = (\d+)/.exec(fs.readFileSync(path.join(here, 'singer.mjs'), 'utf8'))?.[1] || '1';


let fin = (x, a, b) => typeof x === 'number' && isFinite(x) && x >= a && x <= b;
let str = (x, max) => typeof x === 'string' && x.length <= max && !/[\u0000-\u001f]/.test(x);
// Only what a plan has, in its bounds: a phrase is up to 48 notes and a minute long.
function check(plan) {
  if (!plan || typeof plan !== 'object' || typeof plan.singer !== 'string' || !SINGER.test(plan.singer) || (plan.mode !== undefined && !str(plan.mode, 64)) || !fin(plan.vib, 0, 1) || !fin(plan.drift ?? 0, 0, 30) || !fin(plan.scoop ?? 0, 0, 2) || (plan.lang !== undefined && plan.lang !== 'pt' && plan.lang !== 'ja') || (plan.rules !== undefined && !(Number.isInteger(plan.rules) && plan.rules >= 0 && plan.rules < 1000))) return null;
  let notes = plan.notes;
  if (!Array.isArray(notes) || !notes.length || notes.length > 48) return null;
  let out = [];
  for (let n of notes) {
    if (!n || !fin(n.t0, 0, 60) || !fin(n.t1, n.t0, 60) || !fin(n.p, 12, 119) || !str(n.w, 64) || (n.ph !== undefined && !str(n.ph, 64))) return null;
    out.push({ t0: n.t0, t1: n.t1, p: n.p, w: n.w, ...(n.ph !== undefined ? { ph: n.ph } : {}) });
  }
  if (plan.rvc !== undefined && (!str(plan.rvc, 64) || !fin(plan.rvcKey ?? 0, -24, 24))) return null;
  return { singer: plan.singer, ...(plan.mode ? { mode: plan.mode } : {}), ...(plan.lang ? { lang: plan.lang, ...(plan.rules !== undefined ? { rules: plan.rules } : {}) } : {}), vib: plan.vib, drift: plan.drift ?? 0, scoop: plan.scoop ?? 0, ...(plan.rvc ? { rvc: plan.rvc, rvcKey: plan.rvcKey ?? 0 } : {}), notes: out };
}

// The bridge hands the singer one phrase at a time and keeps the rest in line here, so a phrase nobody wants any more
// can be dropped from the line, or stopped while it's being sung.
let line = [], now = null; // jobs: { id, ws, plan, done }

function start() {
  let me = (child = fork(path.join(here, 'singer.mjs'), [], { execArgv: ['--max-old-space-size=4000'], stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }));
  // Below everything else, so the page and its playback stay smooth while it sings
  try { os.setPriority(child.pid, 15); } catch { /* not allowed here */ }
  child.on('message', ({ id, wav, error, stage, base }) => {
    if (id !== now?.id) return;
    // what the singer sang before the RVC voice, to play till that's done
    if (base) { if (now.ws.readyState === 1) now.ws.send(JSON.stringify({ type: 'sing', id, base })); return; }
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
    if (child !== me) return; // (one let go, see drop)
    child = null;
    if (now) finish({ error: now.stopped ? 'stopped' : `The singer stopped (${code ?? 'killed'})` });
  });
}

function finish(out) {
  let job = now;
  now = null;
  if (restart) { restart = false; drop(); }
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
  // (about 1 GB more with an RVC voice)
  let need = line[0].plan.rvc ? 3 : 2;
  if (!child && freeGB() < need) {
    let stage = `Waiting for free memory (${freeGB().toFixed(1)} of ${need} GB)`;
    for (let job of line) if (job.ws.readyState === 1) job.ws.send(JSON.stringify({ type: 'sing', id: job.id, stage }));
    clearTimeout(next.timer);
    next.timer = setTimeout(next, 5000);
    return;
  }
  now = line.shift();
  if (!child) start();
  child.send({ id: now.id, plan: now.plan });
}

// cached: only if it's kept ({ id, missing } if not), so the page can tell phrases sung before from those to sing
export async function render(ws, { id, plan, cached }) {
  if (typeof id !== 'string' || id.length > 64) return { id: null, error: 'bad id' };
  plan = check(plan);
  if (!plan) return { id, error: 'Not a phrase Sin can sing' };
  if (!singerDir(plan.singer) && !CATALOG.some(c => c.id === plan.singer && c.kind === 'diffsinger' && c.ships)) return { id, error: `The bridge has no singer called ${plan.singer}: install it (Voices)` };
  if (plan.rvc && !rvcFile(plan.rvc)) return { id, error: `The bridge has no RVC voice named ${plan.rvc}: install it (Voices)` };
  let key = crypto.createHash('sha256').update(version() + JSON.stringify(plan)).digest('hex'), file = path.join(dir, key + '.wav');
  try {
    // (sung through an RVC voice before it was installed again: no longer its voice)
    if (plan.rvc && (rvcBroken(plan.rvc) || (await fs.promises.stat(file)).mtimeMs < fs.statSync(rvcFile(plan.rvc)).mtimeMs)) throw new Error('stale');
    return { id, wav: (await fs.promises.readFile(file)).toString('base64') };
  } catch { /* not sung yet */ }
  // (with an RVC voice, what the singer sang before it, if that's kept: played till the RVC voice is done)
  let early = () => {
    if (!plan.rvc) return undefined;
    try {
      let b = baseWav(version(), plan);
      if (b) return b.toString('base64');
      // (sung before the singer kept what it sang before RVC voices: the phrase sung with no RVC voice is the same sound)
      let { rvc, rvcKey, ...bare } = plan, plain = path.join(dir, crypto.createHash('sha256').update(version() + JSON.stringify(bare)).digest('hex') + '.wav');
      return fs.existsSync(plain) ? fs.readFileSync(plain).toString('base64') : undefined;
    } catch { return undefined; }
  };
  if (cached === true) return { id, missing: true, base: early() };
  { let b = early(); if (b && ws.readyState === 1) ws.send(JSON.stringify({ type: 'sing', id, base: b })); }
  if (line.filter(j => j.ws === ws).length >= 64) return { id, error: 'Too many phrases waiting' };
  // (the same phrase asked again while it's in line or being sung, as by another page: sung once, for both)
  let same = [now, ...line].find(j => j && j.key === key && !j.stopped);
  if (same) { let r = await same.result; if (r.error !== 'stopped') return { id, ...r }; }
  let job = { id, ws, plan, key };
  job.result = new Promise(done => { job.done = done; });
  line.push(job);
  next();
  let out = await job.result;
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

// The voices the bridge can sing with (installed, and the catalog of those it can install): see voices.mjs
export function voices({ id }) {
  return { id, voices: list() };
}

// Installing and removing voices, in a child process of their own (bin/voices.mjs), one at a time: a voicebank is
// hundreds of MB to download and unpack. Any page may install a voice from Sin's catalog; only Sin's own local pages
// (trusted) may give it a link or a file, or remove one.
let installer = null, jobs = new Map(); // id → { ws }
let UPLOADS = path.join(DIR, 'uploads');
function installerChild() {
  if (installer) return installer;
  installer = fork(path.join(here, 'voices.mjs'), [], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  try { os.setPriority(installer.pid, 15); } catch { /* not allowed here */ }
  installer.on('message', ({ id, stage, result, error }) => {
    let job = jobs.get(id);
    if (!job) return;
    let say = m => job.ws.readyState === 1 && job.ws.send(JSON.stringify({ type: 'sing', id, ...m }));
    if (stage) return say({ stage });
    jobs.delete(id);
    if (job.upload) fs.rm(job.upload, { force: true }, () => {});
    // the singer loads voices once, so it starts again with what changed (once it's done with the phrase it's on)
    if (!error) { if (now) restart = true; else drop(); }
    say(error ? { error } : { installed: result });
  });
  installer.on('exit', code => {
    installer = null;
    for (let [id, job] of jobs) if (job.ws.readyState === 1) job.ws.send(JSON.stringify({ type: 'sing', id, error: `The installer stopped (${code ?? 'killed'})` }));
    jobs.clear();
  });
  return installer;
}
let restart = false;
// The singer let go of (its models are those of before), so the next phrase starts a new one
function drop() { let c = child; child = null; c?.kill(); }

export function install(ws, msg, trusted) {
  let { id, op } = msg, fail = error => ws.readyState === 1 && ws.send(JSON.stringify({ type: 'sing', id, error }));
  if (typeof id !== 'string' || id.length > 64) return;
  if (op === 'remove') {
    if (!trusted) return fail('Only Sin on this computer may remove voices');
    if (!str(msg.name, 64)) return fail('Which voice?');
    jobs.set(id, { ws });
    return installerChild().send({ id, op: 'remove', name: msg.name });
  }
  let job = { ws }, out = { id, op: 'install', agree: msg.agree === true, ...(str(msg.name, 64) && msg.name ? { name: msg.name } : {}) };
  if (typeof msg.catalog === 'string' && CATALOG.some(c => c.id === msg.catalog)) out.catalog = msg.catalog;
  if (msg.url !== undefined || msg.upload !== undefined) {
    if (!trusted) return fail('Only Sin on this computer may install from a link or a file');
    if (msg.url !== undefined) {
      if (!str(msg.url, 2000) || !/^https:\/\/[^/\s]+/.test(msg.url)) return fail('A voice\'s link starts with https://');
      out.url = msg.url;
    } else {
      if (typeof msg.upload !== 'string' || !/^[0-9a-f-]{36}\.(zip|oudep|pth|onnx)$/.test(msg.upload)) return fail('No such upload');
      out.file = job.upload = path.join(UPLOADS, msg.upload);
    }
  }
  if (!out.catalog && !out.url && !out.file) return fail('Install what? A voice from the catalog, a link, or a file');
  jobs.set(id, job);
  installerChild().send(out);
}

// A file the user gives (POST /voice?name=x.zip, from Sin's own pages): kept in uploads/ until it's installed
export async function upload(req, name) {
  let ext = (/\.(zip|oudep|pth|onnx)$/i.exec(name || '') || [])[1]?.toLowerCase();
  if (!ext) throw new Error('A voice is a .zip, .oudep, .pth or .onnx file');
  fs.mkdirSync(UPLOADS, { recursive: true });
  let file = `${crypto.randomUUID()}.${ext}`, out = fs.createWriteStream(path.join(UPLOADS, file)), size = 0;
  try {
    for await (let c of req) {
      if ((size += c.length) > 4 * 1024 ** 3) throw new Error('too big');
      if (!out.write(c)) await new Promise(r => out.once('drain', r));
    }
    await new Promise((r, j) => out.end(e => (e ? j(e) : r())));
  } catch (err) { out.destroy(); fs.rmSync(path.join(UPLOADS, file), { force: true }); throw err; }
  return file;
}

export function gone(ws) {
  for (let j of line.filter(j => j.ws === ws)) cancel(ws, j);
  if (now?.ws === ws) cancel(ws, now);
}
export function stop() { child?.kill(); installer?.kill(); }

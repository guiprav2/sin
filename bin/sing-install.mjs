#!/usr/bin/env node
// Downloads what the singer (bin/singer.mjs) needs, the first time it sings, into SIN_SINGER_DIR (.sin-bridge/singer,
// which git ignores):
//   ds/<id>/              DiffSinger voicebanks, and rvc/ the RVC voices: see voices.mjs, which installs them. CHiAKi
//                         (ds/chiaki) comes by itself the first time a track sings with it.
//   ort/                  onnxruntime-node, from npm (about 30 MB once trimmed to this computer's build)
//   dict/                 misaki's American English dictionaries (about 6 MB, Apache-2.0), from GitHub
//   contentvec.onnx       ContentVec (MIT, 360 MB), from Hugging Face, the first time a track sings through an RVC
//                         voice. It reads what's sung apart from who sings it, for the RVC voice to sing again.
// Each piece is written under a temporary name and renamed when complete, so a download that's stopped starts over
// instead of leaving half a model.
// From the command line: node bin/sing-install.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

let here = path.dirname(fileURLToPath(import.meta.url));
export let DIR = process.env.SIN_SINGER_DIR || path.resolve(here, '..', '.sin-bridge', 'singer');
let MISAKI = 'https://raw.githubusercontent.com/hexgrad/misaki/main/misaki/data';
let ORT = '1.31.1'; // older ones can't load CHiAKi's models
let CV = { url: 'https://huggingface.co/Yasuo414/ContentVec-ONNX/resolve/main/contentvec_756.onnx', sha256: 'ccb69c20f26235b3833dd340138553b18d70b569f1f7b650fcd2114abd2859e7' };

let has = { ort: () => fs.existsSync(path.join(DIR, 'ort', 'node_modules', 'onnxruntime-node', 'dist', 'index.js')), dict: () => ['us_gold', 'us_silver'].every(f => fs.existsSync(path.join(DIR, 'dict', f + '.json'))) };
export let available = () => has.ort() && has.dict();

// The RVC voices in rvc/, by name (the file's name without .onnx)
export let RVC_NAME = /^[\w .()-]{1,64}$/;
export function rvcVoices() {
  try { return fs.readdirSync(path.join(DIR, 'rvc')).filter(f => f.endsWith('.onnx')).map(f => f.slice(0, -5)).filter(n => RVC_NAME.test(n)).sort(); } catch { return []; }
}
export let rvcFile = name => (RVC_NAME.test(name) && rvcVoices().includes(name) ? path.join(DIR, 'rvc', name + '.onnx') : null);
export let CONTENTVEC = path.join(DIR, 'contentvec.onnx');

// ContentVec, for the RVC voices
export async function installContentVec(report = () => {}) {
  if (fs.existsSync(CONTENTVEC)) return;
  fs.mkdirSync(DIR, { recursive: true });
  let tmp = CONTENTVEC + '.tmp';
  await download(CV.url, tmp, (done, total) => report(`Downloading ContentVec (${MB(done)} of ${total ? MB(total) : '?'} MB)`));
  report('Checking ContentVec');
  if (sha256(tmp) !== CV.sha256) { fs.rmSync(tmp, { force: true }); throw new Error("ContentVec downloaded doesn't match its checksum"); }
  fs.renameSync(tmp, CONTENTVEC);
}

let MB = n => Math.round(n / 1048576);

// A file from the web, with progress: report(done, total) in bytes
export async function download(url, file, report = () => {}) {
  let res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Couldn't download ${url} (${res.status})`);
  let total = +res.headers.get('content-length') || 0, done = 0, last = 0;
  let out = fs.createWriteStream(file + '.part');
  try {
    for await (let chunk of res.body) {
      done += chunk.length;
      if (!out.write(chunk)) await new Promise(r => out.once('drain', r));
      if (Date.now() - last > 500) { last = Date.now(); report(done, total); }
    }
    await new Promise((r, j) => out.end(e => (e ? j(e) : r())));
  } catch (err) { out.destroy(); fs.rmSync(file + '.part', { force: true }); throw err; }
  fs.renameSync(file + '.part', file);
}

// A zip's entries (stored or deflated, as voicebanks and RVC voices are): { names, size(name), read(name) → Buffer,
// close() }. Names are as written, and may be anything: unzip checks them.
export function zipEntries(file) {
  let fd = fs.openSync(file, 'r'), size = fs.fstatSync(fd).size;
  let raw = (at, n) => { let b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, at); return b; };
  try {
    // the end of central directory record, in the last 64 KB
    let tail = raw(Math.max(0, size - 65558), Math.min(size, 65558)), eocd = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (eocd < 0) throw new Error('Not a zip file');
    let count = tail.readUInt16LE(eocd + 10), cdSize = tail.readUInt32LE(eocd + 12), cdAt = tail.readUInt32LE(eocd + 16);
    if (count === 0xffff || cdAt === 0xffffffff) throw new Error("A zip too big for Sin to unpack (zip64)");
    let cd = raw(cdAt, cdSize), list = new Map();
    for (let i = 0, p = 0; i < count; i++) {
      if (cd.readUInt32LE(p) !== 0x02014b50) throw new Error('Damaged zip file');
      let method = cd.readUInt16LE(p + 10), csize = cd.readUInt32LE(p + 20), usize = cd.readUInt32LE(p + 24), nlen = cd.readUInt16LE(p + 28), xlen = cd.readUInt16LE(p + 30), clen = cd.readUInt16LE(p + 32), at = cd.readUInt32LE(p + 42);
      list.set(cd.toString('utf8', p + 46, p + 46 + nlen), { method, csize, usize, at });
      p += 46 + nlen + xlen + clen;
    }
    return {
      names: [...list.keys()],
      size: name => list.get(name).usize,
      read(name) {
        let { method, csize, at } = list.get(name), local = raw(at, 30), data = raw(at + 30 + local.readUInt16LE(26) + local.readUInt16LE(28), csize);
        if (method === 0) return data;
        if (method === 8) return zlib.inflateRawSync(data);
        throw new Error(`A zip entry is packed in a way Sin can't unpack: ${name}`);
      },
      close: () => fs.closeSync(fd),
    };
  } catch (err) { fs.closeSync(fd); throw err; }
}

// The files in a zip, written under dest, one at a time (never outside it)
export function unzip(file, dest) {
  let z = zipEntries(file), root = path.resolve(dest);
  try {
    for (let name of z.names) {
      let out = path.resolve(root, name);
      if (out !== root && !out.startsWith(root + path.sep)) throw new Error(`A zip entry points outside its folder: ${name}`);
      if (name.endsWith('/')) { fs.mkdirSync(out, { recursive: true }); continue; }
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, z.read(name));
    }
  } finally { z.close(); }
}

export function sha256(file) {
  let h = crypto.createHash('sha256'), fd = fs.openSync(file, 'r'), b = Buffer.alloc(1 << 20), n;
  try { while ((n = fs.readSync(fd, b, 0, b.length)) > 0) h.update(b.subarray(0, n)); } finally { fs.closeSync(fd); }
  return h.digest('hex');
}

// Gets whatever's missing of what every voice needs (voices themselves: see voices.mjs). report(words) says how it goes.
export async function install(report = () => {}) {
  fs.mkdirSync(DIR, { recursive: true });
  if (!has.dict()) {
    report('Downloading the dictionary');
    fs.mkdirSync(path.join(DIR, 'dict'), { recursive: true });
    for (let f of ['us_gold', 'us_silver']) {
      let file = path.join(DIR, 'dict', f + '.json');
      await download(`${MISAKI}/${f}.json`, file + '.tmp');
      JSON.parse(fs.readFileSync(file + '.tmp', 'utf8')); // whole, not an error page
      fs.renameSync(file + '.tmp', file);
    }
  }
  if (!has.ort()) {
    report('Installing the model runtime');
    let dir = path.join(DIR, 'ort.tmp');
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'sin-singer-ort', private: true, type: 'module' }));
    let r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', `onnxruntime-node@${ORT}`, '--no-audit', '--no-fund', '--omit=dev'], {
      cwd: dir, encoding: 'utf8', shell: process.platform === 'win32',
      env: { ...process.env, ONNXRUNTIME_NODE_INSTALL_CUDA: 'skip', ONNXRUNTIME_NODE_INSTALL: 'skip' },
    });
    if (r.status !== 0) throw new Error(`Couldn't install onnxruntime-node: ${(r.stderr || r.error?.message || '').trim().split('\n').pop()}`);
    // only this computer's build of it
    let bin = path.join(dir, 'node_modules', 'onnxruntime-node', 'bin', 'napi-v6');
    for (let os of fs.existsSync(bin) ? fs.readdirSync(bin) : []) {
      if (os !== process.platform) { fs.rmSync(path.join(bin, os), { recursive: true, force: true }); continue; }
      for (let arch of fs.readdirSync(path.join(bin, os))) if (arch !== process.arch) fs.rmSync(path.join(bin, os, arch), { recursive: true, force: true });
    }
    fs.rmSync(path.join(DIR, 'ort'), { recursive: true, force: true });
    fs.renameSync(dir, path.join(DIR, 'ort'));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await install(s => console.error(s));
  console.error(`Ready, in ${DIR}`);
}

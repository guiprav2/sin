#!/usr/bin/env node
// Downloads what the singer (bin/singer.mjs) needs, the first time it sings, into SIN_SINGER_DIR (.sin-bridge/singer,
// which git ignores):
//   ds/Chiaki/            the CHiAKi DiffSinger voicebank (about 515 MB), from its own page on Hugging Face, checked
//                         against the checksum published there. Free; songs made with it credit "Vocal: CHiAKi
//                         (DiffSinger)". Its terms (ds/Chiaki/terms.txt) don't let anyone pass the voicebank on by itself,
//                         which is why every bridge downloads its own copy.
//   ort/                  onnxruntime-node, from npm (about 30 MB once trimmed to this computer's build)
//   dict/                 misaki's American English dictionaries (about 6 MB, Apache-2.0), from GitHub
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
let HF = 'https://huggingface.co/chiakic/chiaki-diffsinger/resolve/main';
let MISAKI = 'https://raw.githubusercontent.com/hexgrad/misaki/main/misaki/data';
let ORT = '1.31.1'; // older ones can't load CHiAKi's models

let has = { bank: () => fs.existsSync(path.join(DIR, 'ds', 'Chiaki', 'dsconfig.yaml')), ort: () => fs.existsSync(path.join(DIR, 'ort', 'node_modules', 'onnxruntime-node', 'dist', 'index.js')), dict: () => ['us_gold', 'us_silver'].every(f => fs.existsSync(path.join(DIR, 'dict', f + '.json'))) };
export let available = () => has.bank() && has.ort() && has.dict();

let MB = n => Math.round(n / 1048576);

// A file from the web, with progress: report(done, total) in bytes
async function download(url, file, report = () => {}) {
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

// The files in a zip (stored or deflated, as voicebanks are), written under dest, one at a time
export function unzip(file, dest) {
  let fd = fs.openSync(file, 'r'), size = fs.fstatSync(fd).size;
  let read = (at, n) => { let b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, at); return b; };
  try {
    // the end of central directory record, in the last 64 KB
    let tail = read(Math.max(0, size - 65558), Math.min(size, 65558)), eocd = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (eocd < 0) throw new Error('Not a zip file');
    let count = tail.readUInt16LE(eocd + 10), cdSize = tail.readUInt32LE(eocd + 12), cdAt = tail.readUInt32LE(eocd + 16);
    let cd = read(cdAt, cdSize), root = path.resolve(dest);
    for (let i = 0, p = 0; i < count; i++) {
      if (cd.readUInt32LE(p) !== 0x02014b50) throw new Error('Damaged zip file');
      let method = cd.readUInt16LE(p + 10), csize = cd.readUInt32LE(p + 20), nlen = cd.readUInt16LE(p + 28), xlen = cd.readUInt16LE(p + 30), clen = cd.readUInt16LE(p + 32), at = cd.readUInt32LE(p + 42);
      let name = cd.toString('utf8', p + 46, p + 46 + nlen);
      p += 46 + nlen + xlen + clen;
      let out = path.resolve(root, name);
      // never outside dest
      if (out !== root && !out.startsWith(root + path.sep)) throw new Error(`A zip entry points outside its folder: ${name}`);
      if (name.endsWith('/')) { fs.mkdirSync(out, { recursive: true }); continue; }
      let local = read(at, 30), data = read(at + 30 + local.readUInt16LE(26) + local.readUInt16LE(28), csize);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      if (method === 0) fs.writeFileSync(out, data);
      else if (method === 8) fs.writeFileSync(out, zlib.inflateRawSync(data));
      else throw new Error(`A zip entry is packed in a way Sin can't unpack: ${name}`);
    }
  } finally { fs.closeSync(fd); }
}

function sha256(file) {
  let h = crypto.createHash('sha256'), fd = fs.openSync(file, 'r'), b = Buffer.alloc(1 << 20), n;
  try { while ((n = fs.readSync(fd, b, 0, b.length)) > 0) h.update(b.subarray(0, n)); } finally { fs.closeSync(fd); }
  return h.digest('hex');
}

// Gets whatever's missing. report(words) says how it goes, e.g. "Downloading the voice (120 of 451 MB)".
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
  if (!has.bank()) {
    let zip = path.join(DIR, 'Chiaki.zip');
    let sums = await (await fetch(`${HF}/SHA256SUMS`)).text();
    let want = /^([0-9a-f]{64})\s+\*?Chiaki\.zip$/m.exec(sums)?.[1];
    if (!want) throw new Error("Couldn't read the voicebank's checksum");
    if (!fs.existsSync(zip) || sha256(zip) !== want) {
      await download(`${HF}/Chiaki.zip`, zip, (done, total) => report(`Downloading the voice (${MB(done)} of ${total ? MB(total) : '?'} MB)`));
      report('Checking the voice');
      if (sha256(zip) !== want) { fs.rmSync(zip, { force: true }); throw new Error("The voicebank downloaded doesn't match its checksum"); }
    }
    report('Unpacking the voice');
    let tmp = path.join(DIR, 'ds.tmp');
    fs.rmSync(tmp, { recursive: true, force: true });
    unzip(zip, tmp);
    if (!fs.existsSync(path.join(tmp, 'Chiaki', 'dsconfig.yaml'))) throw new Error('The voicebank zip has no Chiaki/dsconfig.yaml');
    fs.mkdirSync(path.join(DIR, 'ds'), { recursive: true });
    fs.rmSync(path.join(DIR, 'ds', 'Chiaki'), { recursive: true, force: true });
    fs.renameSync(path.join(tmp, 'Chiaki'), path.join(DIR, 'ds', 'Chiaki'));
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(zip, { force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await install(s => console.error(s));
  console.error(`Ready, in ${DIR}`);
}

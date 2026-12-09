#!/usr/bin/env node
// Makes the slim copy of Sin that Webfoundry's landing page loads as a demo: node bin/pack-demo.mjs <new folder>
// The SoundFonts are 72 MB here. The demo gets one, with its samples compressed (SF3). Needs ffmpeg.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';

let root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), out = path.resolve(process.argv[2] || fail('Where to?'));
function fail(text) { throw new Error(text); }

let skip = new Set(['.git', '.sin-bridge', 'node_modules', 'songs', 'soundfonts', 'bin', 'package.json', 'package-lock.json', 'media/screenshot.png', 'README.md']);
fs.cpSync(root, out, { recursive: true, filter: f => !skip.has(path.relative(root, f)) });

// Night Errand plays entirely on the font that's left.
function edit(file, from, to) {
  file = path.join(out, file);
  let text = fs.readFileSync(file, 'utf8');
  if (text.split(from).length !== 2) fail(`${file} has changed: update bin/pack-demo.mjs`);
  fs.writeFileSync(file, text.replace(from, to));
}
edit('lib/soundfont.js', "  new Font('musescore', 'MuseScore General', pieces('musescore')),\n", '');
edit('lib/song.js', "ms = ['musescore', 'MuseScore General']", 'ms = gu');
edit('lib/song.js', "0, 33, 'Fingered Bass'", "0, 33, 'Finger Bass'");

function vorbis(pcm, rate) {
  return new Promise(resolve => {
    let p = spawn('ffmpeg', ['-v', 'quiet', '-f', 's16le', '-ar', rate, '-ac', 1, '-i', '-', '-c:a', 'libvorbis', '-q:a', 5, '-map_metadata', -1, '-fflags', '+bitexact', '-f', 'ogg', '-']), chunks = [];
    p.on('error', err => fail(`ffmpeg: ${err.message}`));
    p.stdin.on('error', () => {});
    p.stdout.on('data', c => chunks.push(c));
    p.on('close', code => resolve(code ? null : Buffer.concat(chunks)));
    p.stdin.end(pcm);
  });
}

async function sf3(src) {
  let chunks = (from, to) => {
    let list = {};
    for (let at = from; at + 8 <= to;) {
      let size = src.readUInt32LE(at + 4), id = src.toString('latin1', at, at + 4);
      list[id === 'LIST' ? src.toString('latin1', at + 8, at + 12) : id] = { at, start: at + (id === 'LIST' ? 12 : 8), end: at + 8 + size };
      at += 8 + size + (size & 1);
    }
    return list;
  };
  let top = chunks(12, src.length), smpl = chunks(top.sdta.start, top.sdta.end).smpl, shdr = chunks(top.pdta.start, top.pdta.end).shdr;
  let info = Buffer.from(src.subarray(top.INFO.at, top.INFO.end + (top.INFO.end & 1))), pdta = Buffer.from(src.subarray(top.pdta.at, top.pdta.end));
  let ifil = info.indexOf('ifil');
  info.writeUInt16LE(3, ifil + 8);
  info.writeUInt16LE(0, ifil + 10);

  let heads = [];
  for (let at = shdr.start; at + 46 <= shdr.end; at += 46) heads.push(at - top.pdta.at);
  let packed = [], next = 0;
  await Promise.all(Array.from({ length: availableParallelism() }, async () => {
    while (next < heads.length) {
      let i = next++, [start, end] = [pdta.readUInt32LE(heads[i] + 20), pdta.readUInt32LE(heads[i] + 24)];
      if (end <= start) continue;
      let raw = src.subarray(smpl.start + start * 2, smpl.start + end * 2), ogg = await vorbis(raw, pdta.readUInt32LE(heads[i] + 36));
      packed[i] = ogg?.length && ogg.length < raw.length ? { data: ogg, ogg: true } : { data: raw };
    }
  }));

  let parts = [], size = 0;
  for (let i = 0; i < heads.length; i++) {
    let x = packed[i], h = heads[i];
    if (!x) continue;
    let start = pdta.readUInt32LE(h + 20), unit = x.ogg ? 1 : 2, base = x.ogg ? 0 : size / 2;
    for (let k of [28, 32]) pdta.writeUInt32LE(Math.max(0, pdta.readUInt32LE(h + k) - start) + base, h + k);
    pdta.writeUInt32LE(size / unit, h + 20);
    pdta.writeUInt32LE((size + x.data.length) / unit, h + 24);
    if (x.ogg) pdta.writeUInt16LE(pdta.readUInt16LE(h + 44) | 0x10, h + 44);
    parts.push(x.data, Buffer.alloc(x.data.length & 1));
    size += x.data.length + (x.data.length & 1);
  }
  let sdta = Buffer.alloc(20);
  sdta.write('LIST', 0); sdta.writeUInt32LE(size + 12, 4); sdta.write('sdtasmpl', 8); sdta.writeUInt32LE(size, 16);
  let body = Buffer.concat([info, sdta, ...parts, pdta]), head = Buffer.alloc(12);
  head.write('RIFF', 0); head.writeUInt32LE(body.length + 4, 4); head.write('sfbk', 8);
  console.log(`GeneralUser GS: ${packed.filter(x => x?.ogg).length} of ${packed.filter(Boolean).length} samples compressed, ${(src.length / 1e6).toFixed(1)} -> ${(body.length / 1e6).toFixed(1)} MB`);
  return Buffer.concat([head, body]);
}

let from = path.join(root, 'soundfonts', 'generaluser'), to = path.join(out, 'soundfonts', 'generaluser');
let font = await sf3(Buffer.concat(fs.readdirSync(from).sort().map(f => fs.readFileSync(path.join(from, f)))));
fs.mkdirSync(to, { recursive: true });
for (let i = 0; i * 1048576 < font.length; i++) fs.writeFileSync(path.join(to, String(i).padStart(2, '0') + '.bin'), font.subarray(i * 1048576, (i + 1) * 1048576));
fs.copyFileSync(path.join(root, 'soundfonts', 'generaluser-LICENSE.txt'), path.join(out, 'soundfonts', 'generaluser-LICENSE.txt'));

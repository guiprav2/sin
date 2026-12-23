// What the singer sang for a plan, before any RVC voice: kept on disk (the last KEEP), so another RVC voice, or none,
// doesn't sing it all again, and so the page can play it while the RVC voice is still on its way. Read by the singer
// (singer.mjs) and by the bridge (sing-host.mjs), which doesn't load the singer to read it.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DIR } from './sing-install.mjs';

let BASE = path.join(DIR, 'base'), KEEP = 400;

// The file for a plan, sung by the singer at version
export let baseFile = (version, plan) => {
  let { rvc, rvcKey, ...bare } = plan;
  return path.join(BASE, crypto.createHash('sha256').update(version + JSON.stringify(bare)).digest('hex') + '.bin');
};

// { y, SR, f0, voiced, FPS }, or null if it isn't kept
export function readBase(file) {
  try {
    let b = fs.readFileSync(file), len = b.readUInt32LE(0), m = JSON.parse(b.subarray(4, 4 + len).toString()), at = 4 + len;
    let take = (Type, k) => { let out = new Type(b.buffer.slice(b.byteOffset + at, b.byteOffset + at + k * Type.BYTES_PER_ELEMENT)); at += k * Type.BYTES_PER_ELEMENT; return out; };
    let y = take(Float32Array, m.n), f0 = take(Float32Array, m.nf), voiced = take(Uint8Array, m.nf);
    fs.utimesSync(file, new Date(), new Date());
    return { y, SR: m.SR, f0, voiced, FPS: m.FPS };
  } catch { return null; }
}

export function writeBase(file, out) {
  try {
    fs.mkdirSync(BASE, { recursive: true });
    let head = Buffer.from(JSON.stringify({ SR: out.SR, FPS: out.FPS, n: out.y.length, nf: out.f0.length })), len = Buffer.alloc(4);
    len.writeUInt32LE(head.length);
    fs.writeFileSync(file + '.tmp', Buffer.concat([len, head, Buffer.from(out.y.buffer, out.y.byteOffset, out.y.byteLength), Buffer.from(Float32Array.from(out.f0).buffer), Buffer.from(out.voiced.buffer, out.voiced.byteOffset, out.voiced.byteLength)]));
    fs.renameSync(file + '.tmp', file);
    let all = fs.readdirSync(BASE).filter(f => f.endsWith('.bin')).map(f => ({ f, t: fs.statSync(path.join(BASE, f)).mtimeMs })).sort((a, b) => b.t - a.t);
    for (let { f } of all.slice(KEEP)) fs.rmSync(path.join(BASE, f), { force: true });
  } catch { /* the disk is full or read-only: it's only a cache */ }
}

// Every phrase at the same loudness (−18 dB RMS over its sung parts), its peaks under 0.89: in place
export function level(y, sr) {
  let blk = Math.round(sr * 0.02), rms = [];
  for (let i = 0; i + blk <= y.length; i += blk) { let s = 0; for (let j = i; j < i + blk; j++) s += y[j] * y[j]; rms.push(s / blk); }
  let top = rms.reduce((a, b) => Math.max(a, b), 1e-12), loud = rms.filter(r => r > top * 1e-3);
  let g = loud.length ? 10 ** (-18 / 20) / Math.sqrt(loud.reduce((a, b) => a + b, 0) / loud.length) : 1;
  let peak = y.reduce((m, x) => Math.max(m, Math.abs(x)), 0) || 1;
  g = Math.min(g, 0.89 / peak);
  for (let i = 0; i < y.length; i++) y[i] *= g;
  return y;
}

// 16-bit mono WAV
export function wav(a, sr) {
  let b = Buffer.alloc(44 + a.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + a.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(a.length * 2, 40);
  for (let i = 0; i < a.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(a[i] * 32767))), 44 + i * 2);
  return b;
}

// The base of a plan with an RVC voice, as a WAV at the loudness phrases have, if it's kept
export function baseWav(version, plan) {
  if (!plan.rvc) return null;
  let b = readBase(baseFile(version, plan));
  return b ? wav(level(Float32Array.from(b.y), b.SR), b.SR) : null;
}

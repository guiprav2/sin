#!/usr/bin/env node
// The voices the singer can use, and installing them: DiffSinger voicebanks (who sings) in ds/<id>/, and RVC voices
// (who it's sung again as) in rvc/<Name>.onnx, under SIN_SINGER_DIR (.sin-bridge/singer). Each has a sin.json (or
// <Name>.json) beside it: { name, credit, terms, page, ownRisk, ... } from the catalog, or from where it came.
//
// CATALOG is every voice Sin knows of, with what its terms say. Each one is downloaded from where its makers publish
// it, by each bridge for itself, and kept unchanged (an RVC voice is only converted to ONNX, see rvc.mjs):
//   ships     its terms let Sin download it for its users: one click.
//   ownRisk   free to download, but its terms limit what you may do (no commercial use, no porting to other programs
//             without asking, and so on), and Sin can't check that you keep to them. Installed only once the user says
//             they've read its terms and take that on themselves (agree: true).
//   manual    its makers ask that nobody download it but people themselves: Sin opens its page, and the user installs
//             the file they downloaded (install with file).
// Anything else installs from a link or a file the user gives (also ownRisk): a DiffSinger voicebank as OpenUtau takes
// it (a zip with dsconfig.yaml, even inside another zip), or an RVC voice (.pth, .onnx, or a zip of them).
//
// As a child process of the bridge (sing-host.mjs): { id, op: 'install' | 'remove', ... } → { id, stage } as it goes,
// then { id, result } or { id, error }. From the command line:
//   node bin/voices.mjs list
//   node bin/voices.mjs install <catalog id | https://… | file> [--agree] [--name Name]
//   node bin/voices.mjs remove <id or RVC name>
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { DIR, download, sha256, unzip, zipEntries, RVC_NAME } from './sing-install.mjs';
import { parseYaml } from './yaml.mjs';
import { pthToOnnx } from './rvc.mjs';
import zlib from 'node:zlib';

let DS = path.join(DIR, 'ds'), RVC = path.join(DIR, 'rvc'), VOC = path.join(DIR, 'vocoders');
let TEMPLATES = path.join(path.dirname(new URL(import.meta.url).pathname), 'rvc');
let MB = n => Math.round(n / 1048576);
let GH = (repo, tag, file) => `https://github.com/${repo}/releases/download/${tag}/${file}`;

export let CATALOG = [
  // --- DiffSinger voicebanks: who sings ---
  {
    id: 'chiaki', kind: 'diffsinger', name: 'CHiAKi', ships: true, size: 451, english: true,
    url: 'https://huggingface.co/chiakic/chiaki-diffsinger/resolve/main/Chiaki.zip', sums: 'https://huggingface.co/chiakic/chiaki-diffsinger/resolve/main/SHA256SUMS',
    page: 'https://chiaki.ch', credit: 'Vocal: CHiAKi (DiffSinger). Through an RVC voice: Guide Vocal: CHiAKi (DiffSinger)',
    terms: 'Songs made with it may be published and sold, on any subject. Credit it. Not allowed: passing the voicebank on by itself, pretending to be CHiAKi or its maker, harming their name, harassing real people, or training other models on its weights. Its own terms: ds/chiaki/terms.txt.',
  },
  {
    id: 'hanami', kind: 'diffsinger', name: 'Hoshino Hanami (Love Song, beta 2)', ships: true, size: 511, english: true,
    url: GH('lottev1991/LotteV-Voicebank-Update-Repo', 'v0.0.2b', 'Hoshino.Hanami.-LoveSong-.AI.For.DiffSinger.Beta2.zip'),
    page: 'https://github.com/lottev1991/LotteV-Voicebank-Update-Repo', credit: 'Vocal: Hoshino Hanami (DiffSinger), by LotteV / Team L❤VE',
    terms: 'Team L❤VE Voicebank License: any creative use, commercial too, without asking, and porting to other engines. Credit its maker. Its audio files may not be changed or passed on. Its vocoder (TitaniaGAN) is CC BY-NC-SA 4.0, so ask LotteV before using songs made with it commercially. Three voices: Root (normal), Fragrance (power), Nectar (soft).',
  },
  {
    id: 'leona', kind: 'diffsinger', name: 'LEONA (Ubasti, beta)', ships: true, size: 511, english: true,
    url: GH('lottev1991/LotteV-Voicebank-Update-Repo', 'v0.0.1b-leona', 'LEONA.-Ubasti-.AI.for.DiffSinger.BETA.zip'),
    page: 'https://github.com/lottev1991/LotteV-Voicebank-Update-Repo', credit: 'Vocal: LEONA (DiffSinger), by LotteV / Team L❤VE',
    terms: 'Team L❤VE Voicebank License, as for Hoshino Hanami: commercial use and porting allowed, credit its maker, its audio stays unchanged, and its vocoder is non-commercial (ask before selling songs). A cute character voice in three modes: Core, CatNip (power), CatNap (soft).',
  },
  {
    id: 'qixuan', kind: 'diffsinger', name: 'Qixuan 绮萱 v2.7.0', ships: true, size: 401, english: true,
    url: GH('yqzhishen/qixuan-diffsinger', 'v2.7.0', 'Qixuan_v2.7.0_DiffSinger_OpenUtau.zip'), sha256: 'fe8ee7c95883d327a2b7facbbe832a7a53e1344918dc791ca83fc23b08034110',
    page: 'https://github.com/yqzhishen/qixuan-diffsinger', credit: 'Vocal: Qixuan 绮萱 (DiffSinger), AI-sung',
    terms: 'Sung music may be published and sold. When you publish, say it was sung by AI and credit "Qixuan" and "DiffSinger". Not allowed: gore, violence, pornography, personal attacks, political propaganda, religious content, or training other voices on what it sings. Mainly Chinese; English and Japanese too.',
  },
  {
    id: 'canary', kind: 'diffsinger', name: 'Canary', ownRisk: true, size: 520, english: true,
    url: GH('spicytigermeat/canary_diffsinger', 'v106', 'Canary_DS_v106_PACK.zip'),
    page: 'https://github.com/spicytigermeat/canary_diffsinger', credit: 'Vocal: Canary (DiffSinger), by JAE VOCAL PROJECT, Mina Moonrise and tigermeat',
    terms: 'CC BY-NC-ND 4.0 with the Commons Clause: non-commercial use only, unless you buy a commercial license from its makers. No changed versions. Made for OpenUtau.',
  },
  {
    id: 'spore', kind: 'diffsinger', name: 'SPORE', ownRisk: true, size: 300, english: true,
    url: GH('knoxstation/SPORE', 'v.0.1.1', 'SPORE011.zip'), sha256: '4f16a60b4478c1d7b5e64cd1a07ca1c4954c5c039ddb60f77e60c3a5ce952f23',
    page: 'https://github.com/knoxstation/SPORE', credit: 'Vocal: SPORE',
    terms: 'Non-commercial only. Credit it as "SPORE". Adult content allowed with a warning; no political or religious content. Only for singing synthesizers that don\'t change the voicebank. Not to be passed on while it\'s still published.',
  },
  {
    id: 'nishiren', kind: 'diffsinger', name: 'Nishiren Gard v2.1', ownRisk: true, size: 595, english: true,
    url: GH('Gardanana/Nishiren-AI-Diffsinger', 'v2.1', 'Nishiren.Diffsinger.v2.1.zip'), sha256: '138baf89820fc9084fc8b2313cb80b3f6ab0974009e2b3638646d7036f73a5c7',
    page: 'https://github.com/Gardanana/Nishiren-AI-Diffsinger', credit: 'Vocal: Nishiren Gard (DiffSinger)',
    terms: 'Non-commercial use without asking; ask Gardanana for commercial use, sexual or violent content, and for porting it to another program (Sin is one). No political or religious content, no AI-generated lyrics or music, and never as input to a voice changer: don\'t use it with an RVC voice.',
  },
  // --- RVC voices: who it's sung again as ---
  {
    id: 'tsukuyomi', kind: 'rvc', name: 'Tsukuyomi-chan', ships: true, size: 244,
    url: 'https://tyc.rei-yumesaki.net/files/voice/tyc-rvc.zip', sha256: '1207590e7bac95bbbdeeced54714933390d73f0f7795a8f97fa1be60e542f201',
    voices: ['Tsukuyomi-chan 1', 'Tsukuyomi-chan 2', 'Tsukuyomi-chan 3', 'Tsukuyomi-chan strong', 'Tsukuyomi-chan soft'],
    page: 'https://tyc.rei-yumesaki.net/work/software/rvc/',
    credit: '声質変換：つくよみちゃん公式RVCモデル (Voice: Tsukuyomi-chan official RVC model, CV. 夢前黎 Rei Yumesaki, https://tyc.rei-yumesaki.net/work/software/rvc/). Credit the singer too, e.g. Guide Vocal: CHiAKi (DiffSinger)',
    terms: 'The free character Tsukuyomi-chan, in her voice actor\'s own voice. Any use, commercial too, without asking. Not allowed: campaigning for or against a politics, religion or ideology, criticizing or attacking real people, groups or products, or infringing anyone\'s rights. Don\'t publish what you make with it as material for others to reuse, and don\'t pass the model on. Full terms: https://tyc.rei-yumesaki.net/work/software/rvc/terms/',
  },
  {
    id: 'seinen', kind: 'rvc', name: 'Sawayaka na Seinen (Matsukaze, male)', manual: true, size: 0,
    page: 'https://booth.pm/ja/items/4768759',
    credit: 'RVC Model: 爽やかな青年, voice by 松風 (Matsukaze), model by mossan-hoshi (CC BY)',
    terms: 'A young man\'s voice, made from the ITA corpus recordings of 松風 (Matsukaze), who agreed to its release. CC BY: any use, commercial too, and passing it on, as long as you credit 松風. BOOTH needs you to sign in to download, even free, so download the v2 zip yourself and install the file.',
  },
  {
    id: 'shikidaigen', kind: 'rvc', name: 'Shiki Daigen (old man, made for singing)', manual: true, size: 0,
    page: 'https://booth.pm/ja/items/5052012',
    credit: 'RVC Model: 式大元 (Shiki Daigen), from the 式狼縁・式大元 official shop',
    terms: 'The official RVC voices of the character 式大元 (ShikiGTS for speech and singing, ShikiGD a little gritty, ShikiG bright, for singing). Commercial use allowed; nothing against public order, nothing political, religious or criminal. Not to be passed on as it is (only merged into another model). Used as the character 式大元, follow the character\'s own terms, linked from its page. BOOTH needs you to sign in to download, even free (the ¥0 standard version), so download it yourself and install the file.',
  },
  {
    id: 'amitaro', kind: 'rvc', name: 'Amitaro (5 styles)', manual: true, size: 0, styles: 5,
    page: 'https://amitaro.net/synth/rvc/',
    credit: 'RVC Model: Amitaro\'s Voice Material Studio (https://amitaro.net/)',
    terms: 'Free, commercial use allowed, credit required. All ages only: nothing sexual (not even below 18+), no gore, politics, religion, hate, impersonation or deepfakes. She asks that nobody but you download her models (no direct links or apps fetching them), so download the zip from her page yourself and install the file.',
  },
];

// --- what's installed ---
let read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
// (the first CHiAKi Sin installed is in ds/Chiaki)
function migrate() { if (fs.existsSync(path.join(DS, 'Chiaki')) && !fs.existsSync(path.join(DS, 'chiaki'))) fs.renameSync(path.join(DS, 'Chiaki'), path.join(DS, 'chiaki')); }
export let ID = /^[a-z0-9][a-z0-9_-]{0,31}$/;

// A DiffSinger voicebank's modes (its speakers or subbanks), by name
export function modes(root) {
  try {
    let cfg = parseYaml(fs.readFileSync(path.join(root, 'dsconfig.yaml'), 'utf8'));
    return (cfg.speakers || []).map(s => path.basename(String(s)));
  } catch { return []; }
}
// The languages a voicebank sings natively, of those Sin can write sounds for (en, ja, pt): by the prefixes of its sounds
// (en/aa, ja/ka, pt/a), or for banks that write them bare, by sounds only that language has (ARPAbet's aa, romaji's ky).
export function langs(root) {
  try {
    let cfg = parseYaml(fs.readFileSync(path.join(root, 'dsconfig.yaml'), 'utf8')), file = path.join(root, String(cfg.phonemes)), text = fs.readFileSync(file, 'utf8');
    let names = file.endsWith('.json') ? Object.keys(JSON.parse(text)) : text.replace(/\r/g, '').split('\n').map(l => l.trim()).filter(Boolean);
    let out = new Set();
    for (let n of names) if (/^(en|ja|pt)\//.test(n)) out.add(n.slice(0, 2));
    let bare = new Set(names.filter(n => !n.includes('/')));
    if (bare.has('aa') && bare.has('ae')) out.add('en');
    if (bare.has('N') && bare.has('ky') && bare.has('ts')) out.add('ja');
    return ['en', 'ja', 'pt'].filter(l => out.has(l));
  } catch { return []; }
}
export function singers() {
  migrate();
  let out = [];
  for (let id of fs.existsSync(DS) ? fs.readdirSync(DS) : []) {
    let root = path.join(DS, id);
    if (!ID.test(id) || !fs.existsSync(path.join(root, 'dsconfig.yaml'))) continue;
    let meta = read(path.join(root, 'sin.json')) || CATALOG.find(c => c.id === id) || {};
    out.push({ id, name: meta.name || id, modes: modes(root), langs: langs(root), credit: meta.credit || '', terms: meta.terms || '', page: meta.page || '', ownRisk: !!meta.ownRisk });
  }
  return out;
}
export let singerDir = id => (ID.test(id) && fs.existsSync(path.join(DS, id, 'dsconfig.yaml')) ? path.join(DS, id) : null);
// RVC voices Sin made from one of its templates (bin/rvc/) before they were fixed: those templates had merged some
// weights, so the voice lost the words (it hummed). Told by how many weights the voice's network has: the templates'
// numbers now. Such a voice has to be installed again from its file.
function* fields(buf) {
  let i = 0, vi = () => { let v = 0, m = 1, b; do { b = buf[i++]; v += (b & 127) * m; m *= 128; } while (b & 128); return v; };
  while (i < buf.length) {
    let k = vi(), f = Math.floor(k / 8), w = k & 7, val;
    if (w === 0) val = vi(); else if (w === 1) { val = null; i += 8; } else if (w === 2) { let n = vi(); val = buf.subarray(i, i + n); i += n; } else if (w === 5) { val = null; i += 4; } else return;
    yield { f, val };
  }
}
let weightsIn = buf => { let n = 0, maker = ''; for (let x of fields(buf)) { if (x.f === 2 && x.val) maker = x.val.toString(); if (x.f === 7) for (let g of fields(x.val)) if (g.f === 5) n++; } return { n, maker }; };
let goodCounts = null, brokenAt = new Map(); // stamp → broken
export function rvcBroken(name) {
  let stamp = rvcStamp(name);
  if (!stamp) return false;
  if (brokenAt.has(name + '@' + stamp)) return brokenAt.get(name + '@' + stamp);
  let broken = false;
  try {
    goodCounts ??= new Set(fs.readdirSync(TEMPLATES).filter(f => f.endsWith('.onnx.gz')).map(f => weightsIn(zlib.gunzipSync(fs.readFileSync(path.join(TEMPLATES, f)))).n));
    let { n, maker } = weightsIn(fs.readFileSync(path.join(RVC, name + '.onnx')));
    broken = maker === 'sin make-templates.py' && !goodCounts.has(n);
  } catch { /* unreadable: the singer says so */ }
  brokenAt.set(name + '@' + stamp, broken);
  return broken;
}

// Changes whenever an RVC voice is installed again (converted again, or another file under its name): what it sang
// before isn't its voice any more (see sing-host.mjs and lib/sung.js)
export function rvcStamp(name) {
  try { let st = fs.statSync(path.join(RVC, name + '.onnx')); return `${st.size}-${Math.round(st.mtimeMs)}`; } catch { return ''; }
}
export function rvcs() {
  let out = [];
  for (let f of fs.existsSync(RVC) ? fs.readdirSync(RVC) : []) {
    if (!f.endsWith('.onnx') || !RVC_NAME.test(f.slice(0, -5))) continue;
    let name = f.slice(0, -5), meta = read(path.join(RVC, name + '.json')) || {};
    out.push({ name, stamp: rvcStamp(name), ...(rvcBroken(name) ? { broken: true } : {}), sr: meta.sr || 0, from: meta.from || '', credit: meta.credit || '', terms: meta.terms || '', page: meta.page || '', ownRisk: meta.ownRisk ?? true });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
export function list() {
  let s = singers(), r = rvcs();
  let installed = c => (c.kind === 'diffsinger' ? s.some(x => x.id === c.id) : r.some(x => x.from === c.id));
  // (have: how many of its voices are installed, for those that come as several files, like Amitaro's styles)
  return { singers: s, rvc: r, catalog: CATALOG.map(({ url, sums, sha256, ...c }) => ({ ...c, installed: installed(c), ...(c.kind === 'rvc' ? { have: r.filter(x => x.from === c.id).length } : {}) })) };
}

// --- installing ---
// What a downloaded or given file holds: a DiffSinger voicebank (the folder with its dsconfig.yaml), or RVC voices
function look(dir) {
  let banks = [], pths = [], onnx = [];
  let walk = (d, depth) => {
    for (let e of fs.readdirSync(d, { withFileTypes: true })) {
      let p = path.join(d, e.name);
      if (e.isDirectory()) { if (depth < 6) walk(p, depth + 1); continue; }
      if (e.name === 'dsconfig.yaml') { try { if (parseYaml(fs.readFileSync(p, 'utf8')).acoustic) banks.push(d); } catch { /* not a voicebank's */ } }
      else if (/\.pth$/i.test(e.name)) pths.push(p);
      else if (/\.onnx$/i.test(e.name)) onnx.push(p);
    }
  };
  walk(dir, 0);
  return { banks, pths, onnx };
}

// Unpacks a zip (and zips inside it, as OpenUtau's packs have) into dir
function unpack(file, dir, report) {
  report('Unpacking');
  unzip(file, dir);
  for (let i = 0; i < 3; i++) {
    let inner = [];
    let walk = d => { for (let e of fs.readdirSync(d, { withFileTypes: true })) { let p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(zip|oudep)$/i.test(e.name)) inner.push(p); } };
    walk(dir);
    if (!inner.length || look(dir).banks.length) break;
    for (let z of inner) { try { unzip(z, z.replace(/\.(zip|oudep)$/i, '')); } catch { /* not a zip */ } fs.rmSync(z, { force: true }); }
  }
}

let clean = s => String(s).normalize('NFKD').replace(/[^\w .()-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 64);

// OpenVPI's shared vocoders, for voicebanks that don't bring their own (CC BY-NC-SA 4.0: non-commercial)
let VOCODERS = {
  nsf_hifigan_44_1k_hop512_128bin_2024_02: GH('openvpi/vocoders', 'nsf-hifigan-44.1k-hop512-128bin-2024.02', 'nsf_hifigan_44.1k_hop512_128bin_2024.02.oudep'),
  pc_nsf_hifigan_44_1k_hop512_128bin_2025_02: GH('openvpi/vocoders', 'pc-nsf-hifigan-44.1k-hop512-128bin-2025.02', 'pc_nsf_hifigan_44.1k_hop512_128bin_2025.02.oudep'),
};
let vkey = n => String(n).replace(/[^\w]/g, '_');
// The vocoder a voicebank names: its own (in its folder), or one in vocoders/, downloaded if Sin knows where from
export function vocoderDir(root, name) {
  let own = [path.join(root, String(name || 'dsvocoder')), path.join(root, 'dsvocoder')];
  for (let d of own) if (fs.existsSync(path.join(d, 'vocoder.yaml'))) { let y = parseYaml(fs.readFileSync(path.join(d, 'vocoder.yaml'), 'utf8')); if (!name || name === 'dsvocoder' || y.name === name || d === own[0]) return d; }
  let shared = path.join(VOC, vkey(name));
  return fs.existsSync(path.join(shared, 'vocoder.yaml')) ? shared : null;
}
async function needVocoder(root, report) {
  let name = parseYaml(fs.readFileSync(path.join(root, 'dsconfig.yaml'), 'utf8')).vocoder;
  if (vocoderDir(root, name)) return;
  let url = VOCODERS[vkey(name)];
  if (!url) throw new Error(`The voicebank needs the vocoder "${name}", which Sin doesn't know where to get: put it in ${path.join(VOC, vkey(name))}`);
  let tmp = fs.mkdtempSync(path.join(DIR, 'voc-')), file = path.join(tmp, 'v.zip');
  try {
    await download(url, file, (d, t) => report(`Downloading the vocoder (${MB(d)} of ${t ? MB(t) : '?'} MB)`));
    unzip(file, path.join(tmp, 'x'));
    let y = [];
    let walk = d => { for (let e of fs.readdirSync(d, { withFileTypes: true })) { let p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name === 'vocoder.yaml') y.push(d); } };
    walk(path.join(tmp, 'x'));
    if (!y.length) throw new Error('The vocoder downloaded has no vocoder.yaml');
    fs.mkdirSync(VOC, { recursive: true });
    fs.renameSync(y[0], path.join(VOC, vkey(name)));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

function installBank(root, id, meta) {
  let dest = path.join(DS, id);
  fs.mkdirSync(DS, { recursive: true });
  fs.rmSync(dest, { recursive: true, force: true });
  fs.renameSync(root, dest);
  fs.writeFileSync(path.join(dest, 'sin.json'), JSON.stringify(meta, null, 1));
  return dest;
}

function installRvc(file, name, meta, report) {
  fs.mkdirSync(RVC, { recursive: true });
  let out = path.join(RVC, name + '.onnx'), info = {};
  if (/\.pth$/i.test(file)) { report(`Converting ${name}`); info = pthToOnnx(file, out); }
  else fs.copyFileSync(file, out);
  fs.writeFileSync(path.join(RVC, name + '.json'), JSON.stringify({ ...meta, ...info }, null, 1));
  return name;
}

// Installs a voice: { catalog } (an id in CATALOG), { url }, or { file } (a path on this computer), with agree: true for
// anything not marked ships, and name: what to call it. Returns { singers: [ids], rvc: [names] }.
export async function install({ catalog, url, file, name, agree }, report = () => {}) {
  let c = catalog ? CATALOG.find(x => x.id === catalog) : null;
  if (catalog && !c) throw new Error(`Sin knows no voice called ${catalog}`);
  if (c?.manual && !file) throw new Error(`${c.name}'s makers ask that you download it yourself: ${c.page}, then install the file`);
  if (!(c?.ships) && !agree) throw new Error(`Read its terms${c ? ` (${c.page})` : ''} first: installing it is on you (agree: true)`);
  if (url && !/^https:\/\//.test(url)) throw new Error('Only https links');
  url ||= c && !file ? c.url : null;
  fs.mkdirSync(DIR, { recursive: true });
  let tmp = fs.mkdtempSync(path.join(DIR, 'install-'));
  try {
    let got = file;
    if (url) {
      got = path.join(tmp, 'download' + (path.extname(new URL(url).pathname).toLowerCase() || '.zip'));
      await download(url, got, (d, t) => report(`Downloading ${c?.name || 'the voice'} (${MB(d)} of ${t ? MB(t) : '?'} MB)`));
      let want = c?.sha256 || (c?.sums ? new RegExp(`^([0-9a-f]{64})\\s+\\*?${path.basename(new URL(c.url).pathname).replace(/\./g, '\\.')}$`, 'm').exec(await (await fetch(c.sums)).text())?.[1] : null);
      if (want) { report('Checking it'); if (sha256(got) !== want) throw new Error("What was downloaded doesn't match its checksum"); }
    }
    if (!got || !fs.existsSync(got)) throw new Error('No file to install');
    let meta = c ? { name: c.name, credit: c.credit, terms: c.terms, page: c.page, ownRisk: !c.ships, from: c.id } : { name: '', credit: '', terms: 'Installed by the user, from ' + (url || path.basename(file)) + '. Its terms are whatever its makers set.', page: url || '', ownRisk: true, from: '' };
    let x = path.join(tmp, 'x');
    if (fs.statSync(got).isDirectory()) fs.cpSync(got, x, { recursive: true });
    else if (/\.(pth|onnx)$/i.test(got)) { fs.mkdirSync(x); fs.copyFileSync(got, path.join(x, clean(name || path.basename(file || url).replace(/\.\w+$/, '')) + path.extname(got).toLowerCase())); }
    else unpack(got, x, report);
    let { banks, pths, onnx } = look(x), done = { singers: [], rvc: [] };
    if (banks.length && (!c || c.kind === 'diffsinger')) {
      // (the outermost, if a pack has several)
      let root = banks.sort((a, b) => a.length - b.length)[0];
      let id = c?.id || clean(name || path.basename(root)).toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'voice';
      let ch = (() => { try { return parseYaml(fs.readFileSync(path.join(root, 'character.yaml'), 'utf8')); } catch { return {}; } })();
      meta.name ||= String(name || ch.name || path.basename(root)).slice(0, 64);
      await needVocoder(root, report);
      installBank(root, id, meta);
      done.singers.push(id);
    } else if (pths.length || onnx.length) {
      let files = (pths.length ? pths : onnx).sort();
      files.forEach((f, i) => {
        let n = clean(c?.voices?.[i] || (files.length > 1 || !name ? (name ? `${name} ${i + 1}` : path.basename(f).replace(/\.\w+$/, '')) : name)) || `Voice ${i + 1}`;
        done.rvc.push(installRvc(f, n, { ...meta, name: n }, report));
      });
    } else throw new Error("That's neither a DiffSinger voicebank (a zip with dsconfig.yaml) nor an RVC voice (.pth or .onnx)");
    return done;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

export function remove(name) {
  let d = singerDir(name);
  if (d) { fs.rmSync(d, { recursive: true, force: true }); return { removed: name }; }
  if (RVC_NAME.test(name) && fs.existsSync(path.join(RVC, name + '.onnx'))) {
    for (let e of ['.onnx', '.json']) fs.rmSync(path.join(RVC, name + e), { force: true });
    return { removed: name };
  }
  throw new Error(`No voice named ${name}`);
}

// (only as the installer itself: the singer imports this module too, and must not answer its messages)
let main = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (main && process.send) {
  let queue = Promise.resolve();
  process.on('message', msg => {
    queue = queue.then(async () => {
      try {
        let result = msg.op === 'remove' ? remove(msg.name) : await install(msg, stage => process.send({ id: msg.id, stage }));
        process.send({ id: msg.id, result: { done: result, ...list() } });
      } catch (err) { process.send({ id: msg.id, error: err.message || String(err) }); }
    });
  });
} else if (main) {
  let [cmd, what, ...rest] = process.argv.slice(2), flag = f => rest.includes(f), opt = f => (rest.includes(f) ? rest[rest.indexOf(f) + 1] : undefined);
  if (cmd === 'install' && what) {
    let src = CATALOG.some(c => c.id === what) ? { catalog: what } : /^https:\/\//.test(what) ? { url: what } : { file: path.resolve(what) };
    if (src.file && opt('--catalog')) src.catalog = opt('--catalog');
    console.log(JSON.stringify(await install({ ...src, agree: flag('--agree'), name: rest.includes('--name') ? opt('--name') : undefined }, s => console.error(s))));
  } else if (cmd === 'remove' && what) console.log(JSON.stringify(remove(what)));
  else console.log(JSON.stringify(list(), null, 1));
}

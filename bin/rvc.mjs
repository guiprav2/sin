// Turns an RVC voice as RVC saves it (a .pth: PyTorch's zip of a pickle and its tensors) into the ONNX model the
// singer runs, in plain JavaScript: it fills one of the templates in bin/rvc/ (RVC's own network, exported once by
// make-templates.py) with the voice's weights. Nothing in the .pth is ever run: its pickle is only read, and only
// for numbers, text, lists, dicts and tensors.
// From the command line: node bin/rvc.mjs voice.pth voice.onnx
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { zipEntries } from './sing-install.mjs';

let here = path.dirname(fileURLToPath(import.meta.url));

// --- PyTorch's pickle, read without running anything ---
let DTYPES = { HalfStorage: 'f16', FloatStorage: 'f32', BFloat16Storage: 'bf16', DoubleStorage: 'f64', LongStorage: 'i64', IntStorage: 'i32' };
function unpickle(buf, storage) {
  let i = 0, stack = [], marks = [], memo = new Map();
  let u8 = () => buf[i++], u16 = () => { let v = buf.readUInt16LE(i); i += 2; return v; }, u32 = () => { let v = buf.readUInt32LE(i); i += 4; return v; };
  let text = n => { let s = buf.toString('utf8', i, i + n); i += n; return s; };
  let line = () => { let e = buf.indexOf(10, i), s = buf.toString('latin1', i, e); i = e + 1; return s; };
  let popMark = () => { let m = marks.pop(), items = stack.splice(m); return items; };
  let call = (fn, args) => {
    let g = fn?.global;
    if (g === 'collections.OrderedDict') return new Map();
    if (g === 'torch._utils._rebuild_tensor_v2' || g === 'torch._utils._rebuild_tensor') { let [st, offset, size, stride] = args; return { tensor: true, ...st, offset, size, stride }; }
    if (g === 'torch._utils._rebuild_parameter' || g === 'torch._utils._rebuild_parameter_with_state') return args[0];
    if (g === 'builtins.set' || g === '__builtin__.set') return args[0] || [];
    return { call: g, args };
  };
  for (;;) {
    let op = u8();
    switch (op) {
      case 0x80: u8(); break; // PROTO
      case 0x95: i += 8; break; // FRAME
      case 0x2e: return stack.pop(); // STOP
      case 0x7d: stack.push(new Map()); break; // EMPTY_DICT
      case 0x5d: stack.push([]); break; // EMPTY_LIST
      case 0x29: stack.push([]); break; // EMPTY_TUPLE
      case 0x8f: stack.push([]); break; // EMPTY_SET
      case 0x28: marks.push(stack.length); break; // MARK
      case 0x58: stack.push(text(u32())); break; // BINUNICODE
      case 0x8c: stack.push(text(u8())); break; // SHORT_BINUNICODE
      case 0x8d: { let n = Number(buf.readBigUInt64LE(i)); i += 8; stack.push(text(n)); break; } // BINUNICODE8
      case 0x54: stack.push(text(u32())); break; // BINSTRING
      case 0x55: stack.push(text(u8())); break; // SHORT_BINSTRING
      case 0x42: { let n = u32(); stack.push(buf.subarray(i, i + n)); i += n; break; } // BINBYTES
      case 0x43: { let n = u8(); stack.push(buf.subarray(i, i + n)); i += n; break; } // SHORT_BINBYTES
      case 0x4a: stack.push(buf.readInt32LE(i)); i += 4; break; // BININT
      case 0x4b: stack.push(u8()); break; // BININT1
      case 0x4d: stack.push(u16()); break; // BININT2
      case 0x8a: case 0x8b: { // LONG1, LONG4
        let n = op === 0x8a ? u8() : u32(), v = 0n;
        for (let k = n - 1; k >= 0; k--) v = (v << 8n) | BigInt(buf[i + k]);
        if (n && buf[i + n - 1] & 0x80) v -= 1n << BigInt(8 * n);
        i += n; stack.push(Number(v)); break;
      }
      case 0x47: stack.push(buf.readDoubleBE(i)); i += 8; break; // BINFLOAT
      case 0x4e: stack.push(null); break; // NONE
      case 0x88: stack.push(true); break; // NEWTRUE
      case 0x89: stack.push(false); break; // NEWFALSE
      case 0x85: stack.push([stack.pop()]); break; // TUPLE1
      case 0x86: { let b = stack.pop(), a = stack.pop(); stack.push([a, b]); break; } // TUPLE2
      case 0x87: { let c = stack.pop(), b = stack.pop(), a = stack.pop(); stack.push([a, b, c]); break; } // TUPLE3
      case 0x74: stack.push(popMark()); break; // TUPLE
      case 0x6c: stack.push(popMark()); break; // LIST
      case 0x64: { let it = popMark(), d = new Map(); for (let k = 0; k < it.length; k += 2) d.set(it[k], it[k + 1]); stack.push(d); break; } // DICT
      case 0x73: { let v = stack.pop(), k = stack.pop(), d = stack.at(-1); if (d instanceof Map) d.set(k, v); break; } // SETITEM
      case 0x75: { let it = popMark(), d = stack.at(-1); if (d instanceof Map) for (let k = 0; k < it.length; k += 2) d.set(it[k], it[k + 1]); break; } // SETITEMS
      case 0x61: { let v = stack.pop(); stack.at(-1).push?.(v); break; } // APPEND
      case 0x65: { let it = popMark(); stack.at(-1).push?.(...it); break; } // APPENDS
      case 0x90: { let it = popMark(); stack.at(-1).push?.(...it); break; } // ADDITEMS
      case 0x71: memo.set(u8(), stack.at(-1)); break; // BINPUT
      case 0x72: memo.set(u32(), stack.at(-1)); break; // LONG_BINPUT
      case 0x94: memo.set(memo.size, stack.at(-1)); break; // MEMOIZE
      case 0x68: stack.push(memo.get(u8())); break; // BINGET
      case 0x6a: stack.push(memo.get(u32())); break; // LONG_BINGET
      case 0x63: { let mod = line(), name = line(); stack.push({ global: mod + '.' + name }); break; } // GLOBAL
      case 0x93: { let name = stack.pop(), mod = stack.pop(); stack.push({ global: mod + '.' + name }); break; } // STACK_GLOBAL
      case 0x52: { let args = stack.pop(), fn = stack.pop(); stack.push(call(fn, args)); break; } // REDUCE
      case 0x81: { let args = stack.pop(), cls = stack.pop(); stack.push(call(cls, args)); break; } // NEWOBJ
      case 0x62: stack.pop(); break; // BUILD: state Sin doesn't need
      case 0x51: { // BINPERSID: a tensor's storage, ('storage', type, key, location, numel)
        let [, type, key] = stack.pop(), dtype = DTYPES[type?.global?.split('.').pop()];
        stack.push(storage(key, dtype)); break;
      }
      case 0x30: stack.pop(); break; // POP
      case 0x31: popMark(); break; // POP_MARK
      case 0x32: stack.push(stack.at(-1)); break; // DUP
      default: throw new Error(`Not an RVC voice Sin can read (pickle op 0x${op.toString(16)})`);
    }
  }
}

// IEEE half and bfloat16 to float32
let F16 = new Float32Array(65536);
for (let h = 0; h < 65536; h++) {
  let s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
  F16[h] = e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15);
}
function floats(bytes, dtype) {
  let n = bytes.length / { f16: 2, bf16: 2, f32: 4, f64: 8 }[dtype], out = new Float32Array(n), dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  if (dtype === 'f16') for (let k = 0; k < n; k++) out[k] = F16[dv.getUint16(k * 2, true)];
  else if (dtype === 'bf16') { let u = new Uint32Array(out.buffer); for (let k = 0; k < n; k++) u[k] = dv.getUint16(k * 2, true) << 16; }
  else if (dtype === 'f32') for (let k = 0; k < n; k++) out[k] = dv.getFloat32(k * 4, true);
  else if (dtype === 'f64') for (let k = 0; k < n; k++) out[k] = dv.getFloat64(k * 8, true);
  else throw new Error(`An RVC voice with weights Sin can't read (${dtype})`);
  return out;
}

// A .pth's contents: { config, version, f0, sr, info, weights: Map name → { shape, data: Float32Array } }
export function readPth(file) {
  let z = zipEntries(file);
  try {
    let pkl = z.names.find(n => /(^|\/)data\.pkl$/.test(n));
    if (!pkl) throw new Error("Not an RVC voice Sin can read (it isn't one of PyTorch's zips)");
    let prefix = pkl.slice(0, -'data.pkl'.length), cache = new Map();
    let storage = (key, dtype) => ({ key: String(key), dtype });
    let top = unpickle(z.read(pkl), storage);
    if (!(top instanceof Map) || !(top.get('weight') instanceof Map)) throw new Error("Not an RVC voice: it has no weights (a training checkpoint, or another kind of model)");
    let weights = new Map();
    for (let [name, t] of top.get('weight')) {
      if (!t?.tensor) continue;
      let all = cache.get(t.key) ?? floats(z.read(prefix + 'data/' + t.key), t.dtype);
      cache.set(t.key, all);
      let shape = t.size, count = shape.reduce((a, b) => a * b, 1), data = new Float32Array(count);
      // in the order its shape says, whatever its strides
      let idx = new Array(shape.length).fill(0);
      for (let k = 0; k < count; k++) {
        let at = t.offset;
        for (let d = 0; d < shape.length; d++) at += idx[d] * t.stride[d];
        data[k] = all[at];
        for (let d = shape.length - 1; d >= 0; d--) { if (++idx[d] < shape[d]) break; idx[d] = 0; }
      }
      weights.set(name, { shape, data });
    }
    let sr = top.get('sr'), config = top.get('config');
    return { config, version: top.get('version') || 'v1', f0: top.get('f0') ?? 1, sr: typeof sr === 'string' ? { '32k': 32000, '40k': 40000, '48k': 48000 }[sr] : sr, info: top.get('info'), weights };
  } finally { z.close(); }
}

// --- ONNX, as much protobuf as filling a template needs ---
function* fields(buf) {
  let i = 0;
  let varint = () => { let v = 0, m = 1, b; do { b = buf[i++]; v += (b & 127) * m; m *= 128; } while (b & 128); return v; };
  while (i < buf.length) {
    let start = i, key = varint(), field = Math.floor(key / 8), wire = key & 7, value;
    if (wire === 0) value = varint();
    else if (wire === 1) { value = buf.subarray(i, i + 8); i += 8; }
    else if (wire === 2) { let n = varint(); value = buf.subarray(i, i + n); i += n; }
    else if (wire === 5) { value = buf.subarray(i, i + 4); i += 4; }
    else throw new Error('Damaged template');
    yield { field, wire, value, raw: buf.subarray(start, i) };
  }
}
let packed = buf => { let out = [], v = 0, m = 1; for (let b of buf) { v += (b & 127) * m; m *= 128; if (!(b & 128)) { out.push(v); v = 0; m = 1; } } return out; };
let varint = v => { let out = []; do { let b = v % 128; v = Math.floor(v / 128); out.push(v ? b | 128 : b); } while (v); return Buffer.from(out); };
let bytesField = (field, b) => Buffer.concat([varint(field * 8 + 2), varint(b.length), b]);
let numField = (field, v) => Buffer.concat([varint(field * 8), varint(v)]);

// The template a voice's network fits, checked against the rest of its config
function template(pth) {
  let c = pth.config;
  if (!Array.isArray(c) || c.length < 18) throw new Error("An RVC voice without the config Sin needs");
  if (!pth.f0) throw new Error("This RVC voice doesn't follow pitch, so it can't sing a melody");
  let same = JSON.stringify([c[2], c[3], c[4], c[5], c[6], c[7], String(c[9]), c[10], c[11], c[13], c[16]]) === JSON.stringify([192, 192, 768, 2, 6, 3, '1', [3, 7, 11], [[1, 3, 5], [1, 3, 5], [1, 3, 5]], 512, 256]);
  let sr = typeof c[17] === 'string' ? { '32k': 32000, '40k': 40000, '48k': 48000 }[c[17]] : c[17];
  let file = path.join(here, 'rvc', `${pth.version}-${sr}-${c[12].join('.')}-${c[14].join('.')}.onnx.gz`);
  if (!same || !fs.existsSync(file)) throw new Error(`An RVC voice of a shape Sin has no template for (${pth.version}, ${sr} Hz, upsampling ${c[12].join('·')}): see bin/rvc/make-templates.py`);
  return { file, sr };
}

// Writes the ONNX model for an RVC voice (.pth) to out. Returns { sr, version, info }.
export function pthToOnnx(file, out) {
  let pth = readPth(file), { file: tpl, sr } = template(pth), model = zlib.gunzipSync(fs.readFileSync(tpl)), parts = [], used = 0, filled = new Set();
  for (let f of fields(model)) {
    if (f.field !== 7) { parts.push(f.raw); continue; }
    let graph = [];
    for (let g of fields(f.value)) {
      if (g.field !== 5) { graph.push(g.raw); continue; }
      let name = '', dims = [];
      for (let t of fields(g.value)) {
        if (t.field === 8) name = t.value.toString('utf8');
        else if (t.field === 1 && t.wire === 0) dims.push(t.value);
        else if (t.field === 1 && t.wire === 2) dims.push(...packed(t.value));
      }
      // (named as in the .pth, after "net.")
      let key = name.replace(/^net\./, ''), w = pth.weights.get(key);
      filled.add(key);
      if (!w) throw new Error(`This RVC voice has no ${key}`);
      // (only the speakers' table may differ in size)
      if (key !== 'emb_g.weight' && dims.length && w.shape.join() !== dims.join()) throw new Error(`This RVC voice's ${key} is ${w.shape.join('×')}, not ${dims.join('×')}`);
      let shape = Buffer.concat(w.shape.map(varint)), data = Buffer.from(w.data.buffer, w.data.byteOffset, w.data.byteLength);
      graph.push(bytesField(5, Buffer.concat([bytesField(1, shape), numField(2, 1), bytesField(8, Buffer.from(name)), bytesField(9, data)])));
      used++;
    }
    parts.push(bytesField(7, Buffer.concat(graph)));
  }
  if (!used) throw new Error('Damaged template');
  // every weight the network has must have had a place in the template (a template that merged some would give their
  // layers another layer's values)
  let left = [...pth.weights.keys()].filter(k => !k.startsWith('enc_q.') && !filled.has(k));
  if (left.length) throw new Error(`The RVC template for this voice is out of date (no place for ${left.slice(0, 3).join(', ')}): run bin/rvc/make-templates.py`);
  fs.writeFileSync(out + '.tmp', Buffer.concat(parts));
  fs.renameSync(out + '.tmp', out);
  return { sr, version: pth.version, info: typeof pth.info === 'string' ? pth.info.slice(0, 200) : '' };
}

if (process.argv[1] && process.argv[3] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let t = Date.now(), r = pthToOnnx(process.argv[2], process.argv[3]);
  console.log(`${process.argv[3]}: RVC ${r.version}, ${r.sr} Hz, in ${((Date.now() - t) / 1000).toFixed(1)} s`);
}

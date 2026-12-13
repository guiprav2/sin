// Imported audio and video. Files are kept in IndexedDB; the song only stores their ids. A tour keeps nothing.
import { touring } from './tour/mode.js';

let db;
function open() {
  return (db ||= new Promise((resolve, reject) => {
    let req = indexedDB.open('sin', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('media');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

async function store(mode, fn) {
  let tx = (await open()).transaction('media', mode);
  return new Promise((resolve, reject) => {
    let req = fn(tx.objectStore('media'));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export let save = async (id, blob) => touring ? null : store('readwrite', s => s.put(blob, id));
export let load = async id => touring ? null : store('readonly', s => s.get(id));

let once = (el, ev) => new Promise((resolve, reject) => {
  el.addEventListener(ev, resolve, { once: true });
  el.addEventListener('error', () => reject(new Error("This browser can't play that file")), { once: true });
});

function wave(buffer) {
  let n = 160, data = buffer.getChannelData(0), size = Math.max(1, Math.floor(data.length / n)), path = '', peaks = [];
  for (let i = 0; i < n; i++) {
    let max = 0;
    for (let j = i * size, skip = Math.max(1, size >> 7); j < (i + 1) * size; j += skip) max = Math.max(max, Math.abs(data[j] || 0));
    peaks.push(max);
  }
  let top = Math.max(0.01, ...peaks);
  peaks.forEach((p, i) => (path += `M${i + 0.5} ${(10 - (p / top) * 9).toFixed(1)}V${(10.2 + (p / top) * 9).toFixed(1)}`));
  return `<svg viewBox="0 0 ${n} 20" preserveAspectRatio="none" class="size-full"><path stroke="#f1e8d2" stroke-width=".6" d="${path}"></path></svg>`;
}

async function film(video) {
  let c = document.createElement('canvas'), n = 8;
  c.width = n * 64;
  c.height = 36;
  for (let i = 0; i < n; i++) {
    video.currentTime = (video.duration * (i + 0.5)) / n;
    await once(video, 'seeked');
    c.getContext('2d').drawImage(video, i * 64, 0, 63, 36);
  }
  video.currentTime = 0;
  return `<img src="${c.toDataURL('image/jpeg', 0.7)}" alt="" draggable="false" class="size-full object-fill">`;
}

export async function prepare(blob, ctx) {
  let buffer = null, out = {};
  try { buffer = await ctx.decodeAudioData(await blob.arrayBuffer()); } catch (err) { /* silent video */ }
  if (blob.type.startsWith('video/')) {
    let el = document.createElement('video');
    Object.assign(el, { muted: true, playsInline: true, preload: 'auto', className: 'absolute inset-0 size-full object-contain' });
    el.src = URL.createObjectURL(blob);
    await once(el, 'loadeddata');
    out = { el, secs: el.duration, html: await film(el) };
  } else {
    if (!buffer) throw new Error("This browser can't play that file");
    out = { secs: buffer.duration, html: wave(buffer) };
  }
  return { ...out, buffer };
}

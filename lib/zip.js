// A minimal ZIP writer: files are stored uncompressed, which suits audio, since it barely compresses anyway.
let table = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// files: [{ name, blob }]. Returns the ZIP as a Blob.
export async function zip(files) {
  let parts = [], dir = [], at = 0, now = new Date();
  let time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  let date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (let f of files) {
    let data = new Uint8Array(await f.blob.arrayBuffer()), name = new TextEncoder().encode(f.name), crc = crc32(data);
    // Fields shared by the local header and the central directory entry, from "version needed" to the name's length.
    let common = v => {
      v.setUint16(0, 20, true); v.setUint16(2, 0x800, true); v.setUint16(4, 0, true); // UTF-8 names, stored
      v.setUint16(6, time, true); v.setUint16(8, date, true); v.setUint32(10, crc, true);
      v.setUint32(14, data.length, true); v.setUint32(18, data.length, true); v.setUint16(22, name.length, true);
    };
    let local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    common(new DataView(local.buffer, 4));
    parts.push(local, name, data);
    let entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true); entry.setUint16(4, 20, true);
    common(new DataView(entry.buffer, 6));
    entry.setUint32(42, at, true);
    dir.push(entry, name);
    at += 30 + name.length + data.length;
  }
  let size = dir.reduce((n, p) => n + p.byteLength, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, size, true); end.setUint32(16, at, true);
  return new Blob([...parts, ...dir, end], { type: 'application/zip' });
}

// "Level up!" becomes level_up, "Café na Varanda" becomes cafe_na_varanda.
export let snake = s => String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

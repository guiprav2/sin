#!/usr/bin/env node
// Starts everything: serves Sin at http://localhost:8780/app.html (its landing page is at /), starts the harness bridge, and opens the browser.
// Env: SIN_PORT (8780), SIN_BRIDGE_PORT (8786), SIN_OPEN=0 to not open a browser. Ctrl+C stops both.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

let root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let port = Number(process.env.SIN_PORT || 8780), bridgePort = Number(process.env.SIN_BRIDGE_PORT || 8786);
let url = `http://localhost:${port}/app.html` + (bridgePort === 8786 ? '' : `?bridgePort=${bridgePort}`);

if (!fs.existsSync(path.join(root, 'node_modules', '@julusian', 'midi'))) {
  console.log('Installing dependencies (first run)...');
  let r = spawnSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status) process.exit(r.status);
}

let up = async u => { try { return (await fetch(u, { signal: AbortSignal.timeout(1500) })).ok; } catch { return false; } };

// The bridge: reuse one that's already running.
let bridge = null;
if (await up(`http://127.0.0.1:${bridgePort}/health`)) console.log(`Bridge already running on http://127.0.0.1:${bridgePort}`);
else bridge = spawn(process.execPath, [path.join(root, 'bin', 'bridge.mjs')], { cwd: root, stdio: 'inherit', env: { ...process.env, SIN_BRIDGE_PORT: String(bridgePort) } });

// The app: plain static files. Unknown paths get index.html, as _redirects says.
let types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.wasm': 'application/wasm',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };
let server = http.createServer((req, res) => {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = path.join(root, rel);
  if (!file.startsWith(root) || /(^|[\\/])(\.|node_modules)/.test(path.relative(root, file))) return res.writeHead(404).end();
  fs.stat(file, (err, st) => {
    if (!err && st.isDirectory()) file = path.join(file, 'index.html');
    else if (err) file = path.join(root, 'index.html');
    fs.readFile(file, (err, data) => {
      if (err) return res.writeHead(404).end();
      let headers = { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes' };
      // Parts of a file, which browsers ask for to play video and skip around in it: "bytes=0-99", "bytes=100-" or "bytes=-100" (the last 100).
      let [, a, b] = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '') || [];
      if (!a && !b) return res.writeHead(200, headers).end(data);
      let from = a ? +a : Math.max(0, data.length - b), to = a && b ? Math.min(+b, data.length - 1) : data.length - 1;
      if (from > to) return res.writeHead(416, { 'Content-Range': `bytes */${data.length}` }).end();
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${from}-${to}/${data.length}` }).end(data.subarray(from, to + 1));
    });
  });
});
server.on('error', async err => {
  if (err.code === 'EADDRINUSE' && await up(`http://127.0.0.1:${port}/pages/index.html`)) {
    console.log(`Something is already serving http://localhost:${port}/ (probably Sin). Set SIN_PORT to use another port.`);
    if (!bridge) process.exit(0);
  } else { console.error(err.message); bridge?.kill(); process.exit(1); }
});
server.listen(port, '127.0.0.1', () => {
  console.log(`Sin is at ${url}  (click the page once so the browser allows sound; Ctrl+C stops everything)`);
  if (process.env.SIN_OPEN === '0') return;
  let [cmd, ...args] = process.platform === 'darwin' ? ['open'] : process.platform === 'win32' ? ['cmd', '/c', 'start', '""'] : ['xdg-open'];
  spawn(cmd, [...args, url], { stdio: 'ignore', detached: true }).on('error', () => console.log(`Open ${url} in your browser.`)).unref();
});

let stop = () => { bridge?.kill(); server.close(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
bridge?.on('exit', code => { if (code) { console.error('The bridge stopped.'); server.close(); process.exit(code); } });

// Plays a tour in the open Sin page, over the bridge (npm start): tips with time to read them, and what they talk about.
// A tour calls play(scenes), each scene a [name, async function] that uses tip, wait, sin and batch.
//
// Every tour takes [--speed 1] [--from <scene>] [--step] [--keep]. --speed 1.25 goes faster, 0.8 slower. --step waits for
// Enter after each tip. --from starts at a scene (what comes before is written at once). --keep leaves the tour's song
// open instead of bringing yours back. In a terminal: Space pauses, Right or Enter skips ahead, Q stops.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let args = process.argv.slice(2), flag = name => args.includes('--' + name), value = (name, or) => { let i = args.indexOf('--' + name); return i < 0 ? or : args[i + 1]; };
let speed = Math.max(0.1, +value('speed', 1) || 1), first = Math.max(1, +value('from', 1) || 1);
let port = process.env.SIN_BRIDGE_PORT || 8786, root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export async function sin(op, a = {}) {
  let res = await fetch(`http://127.0.0.1:${port}/rpc`, { method: 'POST', body: JSON.stringify({ op, args: a, timeoutMs: 60000 }) });
  let out = await res.json();
  if (!out.ok) throw new Error(`${op}: ${out.error}`);
  return out.result;
}
export let batch = (...ops) => sin('batch', { ops: ops.map(([op, a = {}]) => ({ op, args: a })) });

/* Pace */

export let fast = false; // True while catching up to --from: nothing plays or waits
let paused = false, skip = false, quit = false;
class Quit extends Error {}
if (process.stdin.isTTY) {
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.on('data', k => {
    k = String(k);
    if (k === ' ') { paused = !paused; console.log(paused ? '  paused (Space goes on)' : '  going on'); }
    else if (k === '\r' || k === '\x1b[C') skip = true;
    else if (k === 'q' || k === 'Q' || k === '\x03') quit = true;
  });
}
process.on('SIGINT', () => { quit = true; });
process.on('SIGTERM', () => { quit = true; });

// Waits some seconds. music: time that has to match what's playing, so --speed leaves it alone.
export async function wait(secs, { music = false, step = false } = {}) {
  if (quit) throw new Quit();
  if (fast) return;
  let left = music ? secs : secs / speed, last = Date.now();
  skip = false;
  while ((left > 0 || paused || step) && !skip) {
    await new Promise(r => setTimeout(r, 40));
    if (quit) throw new Quit();
    if (!paused) left -= (Date.now() - last) / 1000;
    last = Date.now();
  }
  skip = false;
}

// Long enough to find the tip, read it unhurried and look at what it points at.
let reading = text => Math.max(4, 1.8 + text.split(/\s+/).length / 2.6);

// Points at something, leaves time to read, then does what the tip says while it's still up. after: seconds to watch or listen.
export async function tip(target, title, text, { side = 'auto', act, after = 1, music = false } = {}) {
  if (!fast) {
    console.log(`  ${title}`);
    await sin('ui.tip', { id: 1, target, title, text, side }).catch(err => console.log(`  (no tip: ${err.message.slice(0, 160)})`));
    await wait(reading(title + ' ' + text), { step: flag('step') });
  }
  if (act) await act();
  await wait(after, { music });
  if (!fast) await sin('ui.untip', { id: 1 });
  await wait(0.5);
}

/* Run it, and leave things as they were */

export async function play(scenes) {
  let before = await sin('song.get').catch(err => { console.error(`Can't reach Sin: ${err.message}\nRun npm start and open the page first.`); process.exit(1); });
  let { view } = await sin('state.get');
  let backup = path.join(root, '.sin-bridge', `before-tour-${new Date().toISOString().replace(/[:.]/g, '-')}.sin.json`);
  fs.mkdirSync(path.dirname(backup), { recursive: true });
  fs.writeFileSync(backup, JSON.stringify(before));
  console.log(`Your song "${before.name}" is backed up in ${path.relative(process.cwd(), backup)}`);

  let failed = null;
  try {
    // Browsers only play sound once the page has been clicked.
    for (let said = false; ; said = true) {
      let ok = await sin('keys.play', { notes: [] }).then(() => true, () => false);
      if (ok) break;
      if (!said) console.log('Click the Sin page once, so it can play sound...');
      await sin('ui.say', { text: 'Click anywhere to start the tour' });
      await wait(2, { music: true });
    }
    await sin('transport.stop');
    await sin('ui.untip');
    for (let [i, [name, run]] of scenes.entries()) {
      fast = i + 1 < first;
      if (!fast) console.log(`${i + 1}/${scenes.length} ${name}`);
      await run();
    }
  } catch (err) {
    if (!(err instanceof Quit)) failed = err;
  }
  quit = false;
  await sin('transport.stop').catch(() => {});
  await sin('ui.untip').catch(() => {});
  if (!flag('keep')) {
    await sin('song.open', { song: before });
    await sin('view.set', { bar: view.bar + 1, bars: view.bars, top: view.top, score: view.score, chords: view.chords, roles: view.roles, tool: view.tool });
    console.log(`"${before.name}" is open again.`);
  }
  if (failed) console.error(failed.message);
  process.exit(failed ? 1 : 0);
}

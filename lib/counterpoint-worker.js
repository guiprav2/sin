// Writes counterpoint off the page's own thread, so playback never waits for it (see lib/follow.js).
import { write } from './counterpoint.js';

if (typeof WorkerGlobalScope !== 'undefined') {
  onmessage = ({ data: { id, args } }) => {
    try { postMessage({ id, out: write(args) }); } catch (err) { postMessage({ id, error: err.message }); }
  };
}

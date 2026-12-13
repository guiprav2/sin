// The landing page: conducts the tours playing in its iframes, each a real Sin (app.html?tour=<part>), so only one plays at a
// time. The messages are described in lib/tour/player.js.
import { TITLES } from '../lib/tour/index.js';

let SLUGS = ['sin-at-a-glance', 'meet-sin', 'chords-and-the-synth', 'a-melody-and-its-variations', 'the-agent-joins-in', 'the-score-and-the-next-chord', 'one-bar-becomes-a-whole-song'];
let MINUTES = ['90 seconds', '5 minutes', '5 minutes', '5 minutes', '8 minutes', '7 minutes', '6 minutes'];

export default class Landing {
  state = {
    // One per part. src is empty until it's first played: seven Sins at once would be a lot to load.
    players: TITLES.map((title, part) => ({ part, title, length: MINUTES[part], poster: `docs/tour/sin-tour-${part}-${SLUGS[part]}.jpg`, src: '', status: '' })),
    active: null, // The part that may play
  };

  frame = part => document.getElementById(`tour-frame-${part}`);
  send = (part, type) => this.frame(part)?.contentWindow?.postMessage({ type: 'sin:' + type }, location.origin);

  // Gives one part the floor and pauses every other.
  give(part) {
    this.state.active = part;
    for (let p of this.state.players) if (p.part !== part && p.src) this.send(p.part, 'pause');
  }

  onMessage = ev => {
    if (ev.origin !== location.origin || !String(ev.data?.type).startsWith('sin:')) return;
    let p = this.state.players.find(p => p.src && this.frame(p.part)?.contentWindow === ev.source);
    if (!p) return;
    let { type, status } = ev.data;
    if (type === 'sin:ready' && this.state.active === p.part) this.send(p.part, 'start');
    if (type === 'sin:playing' && this.state.active !== p.part) this.give(p.part);
    if (type === 'sin:status') p.status = status;
    if (type === 'sin:next') this.actions.play(p.part + 1);
    d.update();
  };

  actions = {
    init: () => addEventListener('message', this.onMessage),
    quit: () => {
      removeEventListener('message', this.onMessage);
      this.state.active = null;
      for (let p of this.state.players) Object.assign(p, { src: '', status: '' });
    },

    play: part => {
      let p = this.state.players[part];
      this.give(part);
      document.getElementById(`part-${part}`)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      if (p.src) this.send(part, 'start');
      else p.src = `app.html?tour=${part}`;
    },

    // Sin is laid out for a desktop screen, so a narrower player shows it whole, smaller.
    fit: el => {
      let fit = () => {
        let frame = el.querySelector('iframe'), w = el.clientWidth, h = el.clientHeight, scale = Math.min(1, w / 1440);
        if (frame && w) Object.assign(frame.style, { width: w / scale + 'px', height: h / scale + 'px', transform: `scale(${scale})` });
      };
      new ResizeObserver(fit).observe(el);
      new MutationObserver(fit).observe(el, { childList: true, subtree: true });
      fit();
    },

    fullscreen: part => document.getElementById(`tour-screen-${part}`)?.requestFullscreen?.(),
  };
}

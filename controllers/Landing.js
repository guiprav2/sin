// The landing page: conducts the tours playing in its iframes, each a real Sin (app.html?tour=<part>), so only one plays at a
// time. The messages are described in lib/tour/player.js. Sin needs a bigger screen than a phone's, so small ones get the
// tour's videos instead, up to a width that keeps a phone on them when it's turned sideways.
import { TITLES } from '../lib/tour/index.js';

let SLUGS = ['sin-at-a-glance', 'meet-sin', 'chords-and-the-synth', 'a-melody-and-its-variations', 'the-agent-joins-in', 'the-score-and-the-next-chord', 'one-bar-becomes-a-whole-song', 'songs-that-sing'];
let small = matchMedia('(max-width: 1023px)');
let MINUTES = ['90 seconds', '5 minutes', '5 minutes', '5 minutes', '8 minutes', '7 minutes', '6 minutes', '6 minutes'];

export default class Landing {
  state = {
    // One per part. src is empty until it's first played: seven Sins at once would be a lot to load.
    players: TITLES.map((title, part) => ({ part, title, length: MINUTES[part], poster: `docs/tour/sin-tour-${part}-${SLUGS[part]}.jpg`, video: `docs/tour/sin-tour-${part}-${SLUGS[part]}.mp4`, src: '', status: '', videoOnly: part === 7 })), // videoOnly: it sings, so it can't play inside a page
    active: null, // The part that may play
    small: small.matches, // Videos instead of tours
  };

  frame = part => document.getElementById(`tour-frame-${part}`);
  video = part => document.getElementById(`tour-video-${part}`);
  send = (part, type) => this.frame(part)?.contentWindow?.postMessage({ type: 'sin:' + type }, location.origin);

  // Gives one part the floor and pauses every other.
  give(part) {
    this.state.active = part;
    for (let p of this.state.players) {
      if (p.part === part) continue;
      if (p.src) this.send(p.part, 'pause');
      this.video(p.part)?.pause();
    }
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

  // Closes every tour.
  clear() {
    this.state.active = null;
    for (let p of this.state.players) Object.assign(p, { src: '', status: '' });
  }

  onResize = () => {
    this.clear();
    this.state.small = small.matches;
    d.update();
  };

  actions = {
    init: () => {
      addEventListener('message', this.onMessage);
      small.addEventListener('change', this.onResize);
      this.state.small = small.matches;
    },
    quit: () => {
      removeEventListener('message', this.onMessage);
      small.removeEventListener('change', this.onResize);
      this.clear();
    },

    play: part => {
      let p = this.state.players[part];
      this.give(part);
      document.getElementById(`part-${part}`)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      if (this.state.small || p.videoOnly) this.video(part)?.play().catch(() => {}); // Refused: its own play button is right there
      else if (p.src) this.send(part, 'start');
      else p.src = `app.html?tour=${part}`;
    },

    // A video was started with its own controls.
    watching: part => this.give(part),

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

// Plays a tour inside the page it's about: app.html?tour=<part> (see mode.js). Embedded in a page of the same origin, like the
// landing page, it waits to be told to start, and the two keep to one player at a time with these messages:
//   to the parent:   sin:ready, sin:playing (it's about to make sound), sin:status { status }, sin:next (play the next part)
//   from the parent: sin:start (start, or go on), sin:pause
import { TITLES, load } from './index.js';
import { part } from './mode.js';
import { tipper } from './tip.js';

let embedded = window.parent !== window;
let tell = (type, data = {}) => { if (embedded) window.parent.postMessage({ type: 'sin:' + type, part, ...data }, location.origin); };
let sleep = ms => new Promise(r => setTimeout(r, ms));
let KEEP = ['trackId', 'tool', 'snap', 'scaleOnly', 'stayInKey', 'arpScope', 'menu', 'score', 'roles', 'harmony', 'chordSel'];
class Quit extends Error {}

export class Player {
  // ready: not started. waiting: for a click, so the browser allows sound. running, paused, done, failed.
  status = 'ready';
  run = 0; // Counts starts, so whatever an earlier one left waiting gives up
  frozen = false; // Paused, and the user hasn't touched Sin since: nothing may start playing
  flight = null; // The operation under way

  constructor(app) {
    this.app = app;
    let batch = (...ops) => this.sin('batch', { ops: ops.map(([op, args = {}]) => ({ op, args })) });
    this.t = { sin: this.sin, batch, wait: this.wait, fast: false };
    this.t.tip = tipper(this.t);
  }

  init() {
    addEventListener('message', this.onMessage);
    addEventListener('pointerdown', this.onUser, true);
    addEventListener('keydown', this.onUser, true);
    this.set('ready');
    if (part === null) return;
    if (embedded) tell('ready');
    else this.start();
  }

  quit() {
    this.run++;
    removeEventListener('message', this.onMessage);
    removeEventListener('pointerdown', this.onUser, true);
    removeEventListener('keydown', this.onUser, true);
  }

  // Whether the user may host a live session: once they've taken over, or the tour is over. Going on ends it (see resume).
  get shareable() { return part === null || ['paused', 'done', 'failed'].includes(this.status); }

  // The tour goes on, so a session the user started ends: the tour would change the song under everyone.
  endSession() {
    if (this.app.session) this.app.leaveSession('The tour goes on, so the session ended.').catch(err => console.error(err));
  }

  set(status) {
    this.status = status;
    this.app.state.tour = {
      part, status, embedded, share: this.shareable || !!this.app.session, next: embedded && part !== null && part < TITLES.length - 1,
      title: part === null ? 'Try Sin' : `Part ${part}: ${TITLES[part]}`,
      hint: part === null ? 'Nothing is saved here.' : {
        ready: 'Nothing you do here is saved.', waiting: 'Click anywhere to start, so your browser allows sound.', running: 'Click anything to take over.',
        paused: 'Paused. Try things out, or Share to play along with friends: the tour puts everything back, and ends the session, when it goes on.', done: 'That’s the end of this part. The song is yours to play with, alone or with friends (Share).', failed: 'Something went wrong, and the tour stopped.',
      }[status],
    };
    tell('status', { status });
    d.update();
  }

  onMessage = ev => {
    if (ev.source !== window.parent || ev.origin !== location.origin) return;
    if (ev.data?.type === 'sin:start') this.go();
    if (ev.data?.type === 'sin:pause') this.pause();
  };

  // The user works Sin themselves: the tour waits, and what's playing plays on.
  onUser = ev => {
    if (ev.target.closest?.('.TourBar') || ['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(ev.key)) return;
    this.frozen = false;
    if (this.status === 'running') this.pause(true);
  };

  // Called whenever Sin is about to make sound.
  claim() { if (!this.frozen) tell('playing'); }
  // Whether playback may start now. If not, it starts when the tour goes on.
  mayPlay() {
    if (this.frozen) this.replay = true;
    return !this.frozen;
  }

  go() { return this.status === 'paused' ? this.resume() : this.status === 'running' || this.status === 'waiting' ? null : this.start(); }
  next() { tell('next'); }
  skip() { this.skipping = true; }

  /* What tours run on */

  // Holds while paused.
  async gate(run) {
    while (run === this.run && this.status === 'paused') await sleep(40);
    if (run !== this.run) throw new Quit();
  }

  sin = async (op, args = {}) => {
    let run = this.run;
    await this.gate(run);
    let flight = (this.flight = this.app.harness(op, args));
    try { return await flight; } finally { if (this.flight === flight) this.flight = null; }
  };

  wait = async secs => {
    let { run } = this, left = secs * 1000, last = performance.now();
    this.skipping = false;
    while ((left > 0 && !this.skipping) || this.status === 'paused') {
      await sleep(this.status === 'paused' ? 40 : Math.min(40, left));
      if (run !== this.run) throw new Quit();
      let now = performance.now();
      if (this.status !== 'paused') left -= now - last;
      last = now;
    }
    this.skipping = false;
    if (run !== this.run) throw new Quit();
  };

  /* Starting, pausing and going on */

  async start() {
    let run = ++this.run, { app } = this;
    this.endSession();
    this.frozen = false;
    this.kept = null;
    this.set('running');
    try {
      try { await this.flight; } catch (err) { /* left over from before */ }
      if (run !== this.run) return;
      app.halt();
      app.tips.hide();
      app.state.menu = '';
      for (let tries = 1; !(await app.harness('keys.play', { notes: [] }).then(() => true, () => false)); tries++) {
        if (run !== this.run) return;
        if (tries === 2) {
          this.set('waiting');
          await app.harness('ui.tip', { id: 1, target: 'Header-title', title: 'Click anywhere to start', text: 'Browsers only let a page make sound once you’ve clicked it.', side: 'bottom' });
        }
        await sleep(300);
      }
      if (run !== this.run) return;
      app.tips.hide();
      if (this.status === 'waiting') this.set('running');
      for (let [, scene] of (await load(part))(this.t)) await scene();
      this.set('done');
    } catch (err) {
      if (err instanceof Quit || run !== this.run) return;
      console.error(err);
      app.halt();
      app.tips.hide();
      this.set('failed');
    }
  }

  // byUser: they're working Sin themselves, so playback is theirs. Otherwise everything stops.
  async pause(byUser = false) {
    let { app, run } = this;
    if (!byUser) this.frozen = true;
    if (this.status === 'waiting') {
      this.run++;
      app.tips.hide();
      return this.set('ready');
    }
    let fresh = this.status === 'running';
    if (fresh) Object.assign(this, { replay: app.state.playing, at: app.pos, kept: null });
    if (!byUser) app.halt();
    if (!fresh) return d.update();
    this.set('paused');
    // An operation under way finishes first, then the song and the view are remembered as the tour left them.
    try { await this.flight; } catch (err) { /* the tour hears about it */ }
    if (run !== this.run || this.status !== 'paused') return;
    if (this.frozen) this.at = app.pos;
    let { state } = app;
    this.kept = { saved: app.saved, undos: [...app.undos], redos: [...app.redos], sel: [...app.sel], focus: app.focus, view: { ...state.view }, state: Object.fromEntries(KEEP.map(k => [k, state[k]])) };
  }

  resume() {
    if (this.status !== 'paused') return;
    let { app, kept } = this;
    this.endSession();
    app.halt();
    if (kept) {
      if (app.saved !== kept.saved) app.load(JSON.parse(kept.saved));
      Object.assign(app, { saved: kept.saved, undos: kept.undos, redos: kept.redos, sel: new Set(kept.sel), focus: kept.focus, pos: this.at });
      Object.assign(app.state, kept.state);
      Object.assign(app.state.view, kept.view);
      app.refresh();
    }
    this.frozen = false;
    if (this.replay) app.start();
    else this.claim();
    app.paint();
    this.set('running');
  }
}

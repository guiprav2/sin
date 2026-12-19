// Tooltips a harness points with: a box of text beside any part of the page, which it finds by a semantic class.
// Every part of the page someone could point at has one, Block-element--modifiers, like PianoRoll-note--priff-t64-n60
// (a note of the pattern Riff, at tick 64, on MIDI pitch 60). Names in modifiers are snake_case: see slug.
// Parts that aren't on screen (a note past the bars shown, a key above the visible ones, another track's notes) are
// brought into view first, from what their class says.
import * as G from './patterns.js';

export let slug = s => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '') || '_';
export let num = x => String(+(+x).toFixed(2)).replace('.', '_');
// Modifiers for a semantic class: mods({ p: 'Riff', t: 64, n: 60 }) is "priff-t64-n60". Missing values are left out.
export let mods = o => Object.entries(o).filter(([, x]) => x != null && x !== '').map(([k, x]) => k + (typeof x === 'number' ? num(x) : slug(x))).join('-');
export let bem = (base, o = {}) => { let m = mods(o); return m ? `${base}--${m}` : base; };

// Which modifiers each kind of part takes, in order. Name modifiers (tr track, p pattern, c clip) come before number ones.
let SCHEMA = {
  'PianoRoll-note': ['tr', 'p', 't', 'n'], 'PianoRoll-velocity': ['tr', 'p', 't', 'n'], 'PianoRoll-arpNote': ['t', 'n'],
  'PianoRoll-scoreNote': ['tr', 'p', 't', 'n'],
  'PianoRoll-spot': ['tr', 't', 'n'], 'PianoRoll-key': ['n'], 'PianoRoll-row': ['n'], 'PianoRoll-bar': ['b'], 'PianoRoll-chord': ['b', 't'],
  'PianoRoll-copy': ['tr', 'p', 't'], 'Arrangement-bar': ['b'], 'Arrangement-spot': ['t'], 'TracksList-track': ['tr', 't'],
  'TracksList-lane': ['tr', 't'], 'TracksList-clip': ['tr', 'c', 't'], 'TracksList-name': ['tr'], 'TracksList-mute': ['tr'],
  'TracksList-solo': ['tr'], 'TracksList-eq': ['tr'], 'TracksList-empty': ['tr'], 'Pattern-place': ['b'], 'PatternList-item': ['p'],
  'Sections-item': ['s'], 'PianoRoll-section': ['s'],
};
let NUMS = new Set(['t', 'n', 'b']);

export function parse(target) {
  let m = /^\.?([A-Z][A-Za-z0-9]*)-([a-z][A-Za-z0-9]*)(?:--([^\s.#:[\]>+~,]+))?$/.exec(String(target).trim());
  if (!m) return null;
  let base = `${m[1]}-${m[2]}`, keys = SCHEMA[base] || [], o = { block: m[1], base, cls: m[0].replace(/^\./, ''), words: [] };
  for (let part of (m[3] || '').split('-').filter(Boolean)) {
    let k = keys.find(k => !(k in o) && part.startsWith(k) && (!NUMS.has(k) || /^\d+(_\d+)?$/.test(part.slice(k.length))));
    if (!k) o.words.push(part);
    else o[k] = NUMS.has(k) ? +part.slice(k.length).replace('_', '.') : part.slice(k.length);
  }
  return o;
}

let frames = n => new Promise(done => { let go = () => (n-- > 0 ? requestAnimationFrame(go) : done()); go(); });

// Changes what the page shows so the part named can be found: picks its track, scrolls the note editor to its bar and
// pitch, opens its menu. Returns the menu it opened, if any.
export async function reveal(app, o) {
  let { song, state } = app, view = state.view;
  let byTrack = x => song.tracks.find(t => slug(t.name) === x);
  let byPattern = x => song.patterns.find(g => slug(g.name) === x);
  let opened = null, open = async menu => {
    if (state.menu === menu) return;
    menu === 'sounds' ? await app.actions.toggleSounds() : (state.menu = menu);
    opened = menu;
  };
  if (o.base === 'SongMenu-item') await open('song');
  if (o.base === 'TrackMenu-item') await open('track');
  if (o.block === 'SoundPicker' && o.base !== 'SoundPicker-button') await open('sounds');
  // The EQ editor opens for the selected track, unless it's open already (eq.open picks another).
  if (o.block === 'EqEditor' && !state.eqTrack && app.track) app.actions.openEq(app.track.id);
  if (o.block === 'Counterpoint') {
    state.counter = true;
    state.harmony = false;
  }
  if (['NextChord', 'Chord', 'Circle'].includes(o.block)) {
    state.counter = false;
    state.harmony = true;
    if (o.block === 'Chord' && !state.chordSel && app.chords[0]) { state.chordSel = { a: app.chords[0].a, b: app.chords[0].b }; app.nextAt(app.chords[0].b); }
  }
  if (o.block === 'PianoRoll') {
    let t = o.tr != null ? byTrack(o.tr) : null, g = o.p != null ? byPattern(o.p) : null;
    if (!t && ['PianoRoll-note', 'PianoRoll-velocity', 'PianoRoll-scoreNote'].includes(o.base) && o.t != null && o.n != null) {
      let fits = n => n.s === o.t && n.p === o.n && (!g || n.m.some(m => m.g === g.id));
      t = [app.track, ...song.tracks].find(x => x?.notes?.some(fits));
    }
    if (!t && o.base === 'PianoRoll-copy' && g) {
      let c = G.copies(song, g.id).find(c => o.t == null || Math.round(c.s) === Math.round(o.t));
      t = c && song.tracks.find(x => x.id === c.track);
    }
    if (/-(score|clef|keySig|timeSig)/.test(o.base)) state.score = true;
    if (t && t !== app.track) app.actions.selectTrack(t.id);
    if (o.b != null) app.reveal((o.b - 1) * app.bar);
    if (o.t != null) app.reveal(o.t);
    if (o.n != null && !(o.n <= view.top && o.n > view.top - app.rows)) view.top = Math.max(app.rows + 11, Math.min(119, o.n + Math.floor(app.rows / 2)));
  }
  app.refresh();
  d.update();
  await frames(2);
  return opened;
}

let visible = el => { let r = el.getBoundingClientRect(); return r.width > 0 || r.height > 0; };

// Where the part is on screen now, or null. Parts with a tick (and pitch) that aren't elements are a spot in their lane.
export function locate(app, target, o = parse(target)) {
  let find = sel => { try { return [...document.querySelectorAll(sel)].find(visible); } catch (err) { throw new Error(`"${target}" is neither a semantic class nor a CSS selector`); } };
  let el = find(o ? '.' + CSS.escape(o.cls) : target);
  if (el) return { el, rect: el.getBoundingClientRect() };
  if (!o || o.t == null) return null;
  let spot = (el, x0, x1, y0 = 0, y1 = 1) => {
    let r = el.getBoundingClientRect(), x = r.left + r.width * x0, y = r.top + r.height * y0;
    return { el, rect: new DOMRect(x, y, Math.max(6, r.width * (x1 - x0)), Math.max(6, r.height * (y1 - y0))) };
  };
  if (o.block === 'PianoRoll' && o.n != null) {
    let grid = find('.PianoRoll-grid'), { top } = app.state.view, at = u => (u - app.view0) / app.viewLen;
    if (!grid || at(o.t) < 0 || at(o.t) >= 1 || o.n > top || o.n <= top - app.rows) return null;
    let note = app.track?.notes?.find(n => n.s === o.t && n.p === o.n), len = note ? note.d : app.snap;
    return spot(grid, at(o.t), Math.min(1, at(o.t + len)), (top - o.n) / app.rows, (top - o.n + 1) / app.rows);
  }
  if ((o.block === 'TracksList' && o.tr) || o.base === 'Arrangement-spot') {
    let lane = find(o.tr ? '.' + CSS.escape(bem('TracksList-lane', { tr: o.tr })) : '.Arrangement-ruler');
    return lane && o.t < app.arrLen ? spot(lane, o.t / app.arrLen, o.t / app.arrLen) : null;
  }
  return null;
}

// Scrolls every scrollable box around el so that rect (inside el) shows, with room for the tip around it.
export function bringIntoView(el, rect, room = 90) {
  let r = { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
  for (let p = el.parentElement; p; p = p.parentElement) {
    let cs = getComputedStyle(p), pr = p.getBoundingClientRect(), dx = 0, dy = 0;
    let fit = (lo, hi, a, b, pad) => {
      pad = Math.min(pad, Math.max(0, (b - a - (hi - lo)) / 2));
      return lo < a + pad ? lo - (a + pad) : hi > b - pad ? Math.min(hi - (b - pad), lo - (a + pad)) : 0;
    };
    if (/auto|scroll/.test(cs.overflowX) && p.scrollWidth > p.clientWidth) dx = fit(r.left, r.right, pr.left, pr.left + p.clientWidth, 24);
    if (/auto|scroll/.test(cs.overflowY) && p.scrollHeight > p.clientHeight) dy = fit(r.top, r.bottom, pr.top, pr.top + p.clientHeight, room);
    if (dx || dy) p.scrollBy({ left: dx, top: dy, behavior: 'smooth' });
    r.left -= dx; r.right -= dx; r.top -= dy; r.bottom -= dy;
  }
}

// Every semantic class on the page now, optionally only those starting with prefix.
export function targets(prefix = '') {
  let out = new Set();
  for (let el of document.querySelectorAll('[class]')) {
    if (!visible(el)) continue;
    for (let c of el.classList) if (/^[A-Z][A-Za-z0-9]*-[a-z]/.test(c) && c.startsWith(prefix)) out.add(c);
  }
  return [...out].sort();
}

// What the user just pressed: the semantic class of the element under the pointer, or of the nearest ancestor that
// has one (the most specific, if it has several), with its visible text. Lets "what does this do?" name its target.
export function touched(el) {
  for (; el && el !== document.body; el = el.parentElement) {
    if (el.closest?.('.Tips')) return null;
    let names = [...(el.classList || [])].filter(c => /^[A-Z][A-Za-z0-9]*-[a-z]/.test(c));
    if (!names.length) continue;
    let target = names.find(c => c.includes('--')) || names[0];
    let text = (el.innerText || el.getAttribute('title') || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    return { target, ...(text ? { text } : {}) };
  }
  return null;
}

/* The tips themselves */

let SIDES = ['top', 'bottom', 'right', 'left'];

export class Tips {
  list = []; // { id, target, parsed, side, timer }
  next = 1;

  constructor(app) { this.app = app; }

  async show({ target, text = '', title = '', duration, side = 'auto', id, wait }) {
    let app = this.app;
    if (!target) throw new Error('Say what to point at: target is a semantic class (see ui.targets) or a CSS selector');
    if (side !== 'auto' && !SIDES.includes(side)) throw new Error(`side is auto, ${SIDES.join(', ')}`);
    let o = parse(target);
    let menu = o ? await reveal(app, o) : null;
    let at = locate(app, target, o);
    if (!at) throw new Error(`Can't find ${target} on the page.${this.hint(o)}`);
    bringIntoView(at.el, at.rect);
    let prev = id != null && this.list.find(t => String(t.id) === String(id));
    if (id != null) this.hide(id, true);
    id = id ?? this.next++;
    this.next = Math.max(this.next, +id + 1 || 0);
    let tip = { id, target, parsed: o, side, menu: menu || prev?.menu };
    this.list.push(tip);
    app.state.tips = this.list.map(t => t === tip ? { id, text: String(text), title: String(title), cls: `Tip--i${slug(id)}` } : app.state.tips.find(x => x.id === t.id));
    d.update();
    this.loop();
    let secs = duration == null ? null : Math.max(0.2, +duration || 0);
    if (secs) {
      let gone = new Promise(done => (tip.timer = setTimeout(() => { this.hide(id); done(); }, secs * 1000)));
      if (wait) await gone;
    }
    return { id, target, ...(o ? {} : { selector: true }), ...(secs ? { duration: secs } : {}) };
  }

  hint(o) {
    if (!o) return ' Try ui.targets for what there is.';
    let near = targets(o.base), all = near.length ? near : targets(o.block + '-');
    near = all.slice(0, 12).concat(all.length > 12 ? [`and ${all.length - 12} more`] : []);
    let why = o.block === 'Pattern' ? ' The pattern panel shows only while a pattern copy is selected.'
      : ['Arpeggiator', 'Mono', 'Osc1', 'Osc2', 'Filter', 'Envelope', 'Shape', 'Sound', 'Output'].includes(o.block) ? ' The rack shows only the parts the selected track has.'
      : o.block === 'Move' || o.block === 'Transpose' ? ' These show only while notes are selected.' : '';
    return why + (near.length ? ` There's ${near.join(', ')}.` : ` Nothing in ${o.block} is showing.`);
  }

  // Closes the menus tips opened, unless keep (a tip replacing another) or another tip still needs them.
  hide(id, keep) {
    let gone = id == null ? this.list : this.list.filter(t => String(t.id) === String(id));
    for (let t of gone) clearTimeout(t.timer);
    this.list = this.list.filter(t => !gone.includes(t));
    let { state } = this.app;
    if (!keep && gone.some(t => t.menu === state.menu) && !this.list.some(t => t.menu === state.menu)) state.menu = '';
    this.app.state.tips = this.app.state.tips.filter(x => this.list.some(t => t.id === x.id));
    d.update();
    return { hidden: gone.length };
  }

  loop() {
    if (this.raf) return;
    let step = () => {
      this.raf = this.list.length ? requestAnimationFrame(step) : null;
      for (let t of this.list) this.place(t);
    };
    this.raf = requestAnimationFrame(step);
  }

  place(t) {
    let root = document.querySelector('.Tip--i' + CSS.escape(slug(t.id)));
    if (!root) return;
    let [ring, box] = [root.querySelector('.Tip-ring'), root.querySelector('.Tip-box')], arrow = box?.querySelector('.Tip-arrow');
    let at = null;
    try { at = locate(this.app, t.target, t.parsed); } catch (err) {}
    let W = innerWidth, H = innerHeight, r = at?.rect;
    if (!r || r.bottom < 0 || r.top > H || r.right < 0 || r.left > W) { root.style.opacity = '0'; return; }
    root.style.opacity = '1';
    Object.assign(ring.style, { left: r.left - 3 + 'px', top: r.top - 3 + 'px', width: r.width + 6 + 'px', height: r.height + 6 + 'px' });
    let bw = box.offsetWidth, bh = box.offsetHeight, gap = 12, cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    let room = { top: r.top - gap, bottom: H - r.bottom - gap, right: W - r.right - gap, left: r.left - gap };
    let side = t.side !== 'auto' ? t.side : room.top >= bh + 8 ? 'top' : room.bottom >= bh + 8 ? 'bottom' : room.right >= bw + 8 ? 'right' : room.left >= bw + 8 ? 'left' : 'bottom';
    let clamp = (x, a, b) => Math.max(a, Math.min(b, x)), x, y;
    if (side === 'top' || side === 'bottom') {
      x = clamp(cx - bw / 2, 8, W - bw - 8);
      y = side === 'top' ? r.top - gap - bh : r.bottom + gap;
      Object.assign(arrow.style, { left: clamp(cx - x, 12, bw - 12) - 6 + 'px', top: side === 'top' ? bh - 6 + 'px' : '-6px' });
    } else {
      y = clamp(cy - bh / 2, 8, H - bh - 8);
      x = side === 'left' ? r.left - gap - bw : r.right + gap;
      Object.assign(arrow.style, { top: clamp(cy - y, 12, bh - 12) - 6 + 'px', left: side === 'left' ? bw - 6 + 'px' : '-6px' });
    }
    Object.assign(box.style, { left: x + 'px', top: clamp(y, 4, H - bh - 4) + 'px' });
  }
}

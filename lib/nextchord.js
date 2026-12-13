// What chord could come next, why, and how to play it. Ideas are grouped by how they feel rather than ranked by how
// common they are, so the choice stays a musical one.
import { chordName, KINDS, rootName, same, tones } from './harmony.js';
import { degree, inScale, mod, NAMES, scale, stepInScale } from './music.js';

let kindOf = semis => Object.keys(KINDS).find(k => KINDS[k][0].join() === semis.join());
let minorish = key => scale(key)[2] === 3;
let small = kind => /^(m($|[67])|dim)/.test(kind);
let third = kind => KINDS[kind][0].includes(3) ? 3 : 4;
let common = (a, b) => tones(a).filter(t => tones(b).includes(t)).length;
let isDominant = c => c.kind === '7';

// The chord on a step of the key (0 is home), stacked in thirds.
function onStep(key, i, seventh) {
  let sc = scale(key), at = k => sc[(i + k) % 7] + 12 * Math.floor((i + k) / 7) - sc[i];
  let root = (NAMES.indexOf(key.root) + sc[i]) % 12, triad = [0, at(2), at(4)];
  return { root, kind: (seventh ? kindOf([...triad, at(6)]) : undefined) ?? kindOf(triad) ?? '' };
}

let DEGREES = [['I', '♭II', 'II', '♭III', 'III', 'IV', '♯IV', 'V', '♭VI', 'VI', '♭VII', 'VII'], ['I', '♭II', 'II', 'III', '♯III', 'IV', '♯IV', 'V', 'VI', '♯VI', 'VII', 'VII']];
export function roman(c, key) {
  let d = DEGREES[+minorish(key)][mod(c.root - NAMES.indexOf(key.root), 12)];
  let end = { m: '', dim: '°', m7: '7', dim7: '°7', m7b5: 'ø7', m6: '6', aug: '+' }[c.kind] ?? c.kind;
  return (small(c.kind) ? d.toLowerCase() : d) + end;
}

// How often each step of the key follows another, from 0 to 1, in major and minor songs.
let USUAL = [
  [{ 3: 0.9, 4: 0.8, 5: 0.8, 1: 0.6, 2: 0.4 }, { 4: 1, 3: 0.3, 5: 0.3, 0: 0.3 }, { 5: 0.9, 3: 0.8, 1: 0.4 }, { 4: 0.9, 0: 0.8, 1: 0.5, 5: 0.4 }, { 0: 1, 5: 0.7, 3: 0.5, 2: 0.2 }, { 3: 0.9, 1: 0.8, 4: 0.7, 2: 0.4, 0: 0.4 }, { 0: 1, 2: 0.6 }],
  [{ 5: 0.9, 3: 0.9, 6: 0.8, 4: 0.8, 2: 0.6 }, { 4: 1, 0: 0.2 }, { 5: 0.9, 6: 0.7, 3: 0.6, 0: 0.3 }, { 4: 1, 0: 0.8, 6: 0.8, 1: 0.3 }, { 0: 1, 5: 0.8, 3: 0.4 }, { 6: 0.9, 2: 0.8, 4: 0.8, 3: 0.7, 0: 0.4 }, { 2: 0.9, 0: 0.9, 5: 0.7 }],
];

// o: { key, prev (the chord before, or null), sevenths (the song likes them), melody ([{ p, w }] already there) }
// Returns [{ id, title, ideas: [{ root, kind, name, roman, why, tag }] }].
export function suggest({ key, prev, sevenths = false, melody = [] }) {
  let min = minorish(key), tonic = NAMES.indexOf(key.root), name = c => chordName(c, key), note = p => rootName(mod(p, 12), key);
  let steps = scale(key).map((_, i) => onStep(key, i, sevenths)), home = steps[0], five = { root: (tonic + 7) % 12, kind: sevenths || !small(steps[4].kind) ? '7' : '' };
  let step = c => steps.findIndex(s => s.root === c.root && third(s.kind) === third(c.kind)), from = prev ? step(prev) : -1;
  if (prev && from < 0 && prev.root === five.root) from = 4;
  let heard = melody.reduce((a, n) => a + n.w, 0), low = prev && isDominant(prev) ? (prev.root + 5) % 12 : -1;
  let atHome = !!prev && prev.root === tonic && third(prev.kind) === third(home.kind) && prev.kind !== '7';

  let rate = c => {
    let s = 0, to = step(c);
    if (from >= 0 && to >= 0) s += USUAL[+min][from][to] || 0;
    if (prev) s += common(prev, c) * 0.12 + (mod(prev.root - c.root, 12) === 7 ? 0.3 : 0);
    if (heard) s += 1.6 * (melody.filter(n => tones(c).includes(n.p % 12)).reduce((a, n) => a + n.w, 0) / heard);
    return s;
  };
  let tag = c => {
    if (!prev) return '';
    let n = common(prev, c);
    return mod(prev.root - c.root, 12) === 7 ? 'down a fifth' : n > 1 ? `shares ${n} notes` : mod(prev.root - c.root, 12) === 5 ? 'up a fifth' : n ? 'shares 1 note' : 'a clean break';
  };
  // The chord we're on, or a plainer version of it, isn't a next chord. Turning it into a dominant is.
  let again = c => prev && c.root === prev.root && third(c.kind) === third(prev.kind) && (c.kind !== '7' || isDominant(prev));
  let used = [], group = (id, title, list, max) => {
    let ideas = list.filter(([c]) => !again(c)).map(([c, why, bonus = 0]) => ({ ...c, why, s: rate(c) + bonus })).sort((a, b) => b.s - a.s);
    ideas = ideas.filter((c, i) => !used.some(u => u.root === c.root && third(u.kind) === third(c.kind)) && ideas.findIndex(x => same(x, c)) === i).slice(0, max);
    used.push(...ideas);
    return { id, title, ideas: ideas.map(({ s, ...c }) => ({ ...c, name: name(c), roman: c.of ? `V7/${roman(c.of, key).replace(/(maj)?7$/, '')}` : roman(c, key), tag: tag(c) })) };
  };

  // What the chords on each step do
  let does = i => {
    let c = steps[i], v = name(five);
    if (i === 0) return 'Home. The music can rest here.';
    if (i === 5 && !min) return from === 4 ? `You expect ${name(home)}. This is its sadder neighbor.` : `Home’s sadder side. Close to ${name(home)}.`;
    if (i === 2) return min ? 'A patch of light in a minor key.' : 'Soft and in between. Neither home nor far.';
    if (i === 5) return from === 4 ? `You expect ${name(home)}. This keeps the story going.` : 'Wide and warm, not far from home.';
    if (i === 6) return 'A step below home. Open and steady.';
    if (i === 4) return 'A softer way back towards home.';
    return i === 3 ? `Opens up, away from home. ${v} can follow.` : `Sets off somewhere. ${v} often comes next.`;
  };

  let groups = [], resolves = low >= 0 && low !== tonic && steps.find(s => s.root === low);
  if (resolves) groups.push(group('home', 'Let it resolve', [[resolves, `Where ${name(prev)} is pulling. Feels like an answer.`, 2], [home, 'Straight home instead. A small surprise.']], 2));
  else if (atHome) groups.push(group('home', 'Stay close to home', [[steps[5], does(5)], [steps[2], does(2)]], 2));
  else groups.push(group('home', prev ? 'Come home' : 'Start at home', [[home, prev && prev.root === five.root ? `Where ${name(prev)} wants to go. A clear ending.` : does(0), 2], ...(from === 4 ? [[steps[5], does(5)]] : [])], 2));

  groups.push(group('away', prev ? 'Move away' : 'Or start further out', [1, 3, 5, 2, ...(min ? [6] : [])].filter(i => !/dim|b5/.test(steps[i].kind)).map(i => [steps[i], does(i)]), 3));

  // Any chord on the key's steps can have a dominant of its own.
  let points = [1, 2, 3, 4, 5, 6].filter(i => !/dim|b5|aug/.test(steps[i].kind) && !(steps[i].root === tonic)).map(i => {
    let c = { root: (steps[i].root + 7) % 12, kind: '7', of: steps[i] };
    return [c, `Outside the key. It pulls hard towards ${name(steps[i])}.`, (USUAL[+min][0][i] || 0) * 0.3 - 0.35];
  }).filter(([c]) => !tones(c).every(t => inScale(t, key)));
  let lead = { root: mod(tonic - 1, 12), kind: min ? 'dim7' : sevenths ? 'm7b5' : 'dim' };
  groups.push(group('tension', 'Build tension', [[five, `Leans on ${name(home)}. The strongest pull there is.`, 1], [lead, `Restless. Its notes want to slide to ${name(home)}.`, -0.2], ...points], 3));

  let at = (semis, kind) => ({ root: (tonic + semis) % 12, kind }), major = sevenths ? 'maj7' : '';
  let odd = min
    ? [[at(0, ''), 'Home with the lights on. Old music loved to end this way.', 0.2], [at(5, sevenths ? '7' : ''), `A brighter fourth: ${note(tonic + 9)} lifts the gloom.`, 0.2], [at(1, major), 'A half step above home. Dark and dramatic.', 0.1], [at(3, 'm'), 'A distant minor. Strange and cinematic.'], [at(8, 'm'), 'Far from home. The sound of something wrong.']]
    : [[at(5, 'm6'), `Borrowed from ${key.root} minor. ${note(tonic + 8)} is the ache.`.replace(key.root, note(tonic)), 0.3], [at(10, ''), 'A step below home. Think rock and folk.', 0.2], [at(8, major), `Borrowed from ${note(tonic)} minor. Sudden, like a scene change.`, 0.1], [at(3, major), `Borrowed from ${note(tonic)} minor. Bold and a little bluesy.`], [at(1, major), 'A half step above home. Dreamy and far out.']];
  groups.push(group('surprise', 'Surprise me', odd.filter(([c]) => !tones(c).every(t => inScale(t, key))), 3));
  return groups.filter(g => g.ideas.length);
}

/* Playing it */

// A held chord that moves as little as it can from the last one. from: { bass, upper: [pitches] }. split: the bass goes
// to another track. Returns { bass, upper }.
export function voice(c, from = {}, split = false) {
  let ts = tones(c), n = Math.max(3, Math.min(4, from.upper?.length || 3)), old = from.upper?.length ? [...from.upper].sort((a, b) => a - b) : [57, 60, 65];
  let was = from.bass ?? 45, bass = [c.root + 24, c.root + 36, c.root + 48].filter(p => p >= 31 && p <= 52).sort((a, b) => Math.abs(a - was) + (a < 36) * 2 - Math.abs(b - was) - (b < 36) * 2)[0];
  let pool = [];
  for (let p = 50; p <= 81; p++) if (ts.includes(p % 12) && p > bass + 2) pool.push(p);
  // A fifth can be left out; the notes that give a chord its color can't.
  let need = ts.filter((_, i) => i !== 2 || ts.length < 4 || /b5|dim/.test(c.kind)).filter((_, i) => i !== 0 || n > 3 || ts.length < 4);
  let best = null, least = Infinity, center = Math.max(57, Math.min(69, old.reduce((a, b) => a + b, 0) / old.length));
  let pick = (i, got) => {
    if (got.length === n) {
      let has = new Set(got.map(p => p % 12));
      if (!need.every(t => has.has(t))) return;
      let cost = 0;
      for (let p of got) cost += Math.min(...old.map(q => Math.abs(p - q)));
      for (let q of old) cost += 0.5 * Math.min(...got.map(p => Math.abs(p - q)));
      cost += Math.abs(got.reduce((a, b) => a + b, 0) / n - center) * 0.6 + got.filter(p => p % 12 === ts[1]).length * 0.8;
      for (let k = 1; k < n; k++) if (got[k] - got[k - 1] < 2) cost += 2;
      // Fifths and octaves with the bass that just slide along with it sound hollow.
      if (bass !== was) got.forEach((p, k) => { let q = old[k]; if (q !== undefined && q !== p && mod(p - bass, 12) === mod(q - was, 12) && [0, 7].includes(mod(p - bass, 12)) && (p > q) === (bass > was)) cost += 1.5; });
      if (cost < least) [best, least] = [got, cost];
      return;
    }
    for (let k = i; k < pool.length; k++) if (!got.length || pool[k] - got[0] <= 16) pick(k + 1, [...got, pool[k]]);
  };
  pick(0, []);
  return { bass, upper: best || [0, 1, 2].map(i => 60 + mod(ts[i] - 60, 12)).sort((a, b) => a - b), split };
}

// Moves a figure from the chords it was played over to another chord, keeping its rhythm and shape: chord notes go to
// chord notes, notes between them stay between them, and low roots stay roots.
// notes: [{ p, s, d, v }], over(n): the chord under a note, or null.
export function recast(notes, over, c, key) {
  let out = moved(notes, over, c, key);
  // Two notes landing on one pitch at once are one note.
  return out.filter((n, i) => out.findIndex(m => m.s === n.s && m.p === n.p) === i).sort((a, b) => a.s - b.s || a.p - b.p);
}

// The same, with a note out for every note in. A note with tone: true or false says itself whether it belongs to the chord.
export function moved(notes, over, c, key) {
  let goal = tones(c), open = p => goal.includes(mod(p, 12)) || (inScale(p, key) && !goal.some(t => !inScale(t, key) && [1, 11].includes(mod(p - t, 12))));
  let groups = new Map();
  for (let n of notes) {
    let o = over(n), id = o ? `${o.root} ${o.kind}` : '';
    if (!groups.has(id)) groups.set(id, { o, ns: [] });
    groups.get(id).ns.push(n);
  }
  let out = [];
  for (let { o, ns } of groups.values()) {
    let ps = [...new Set(ns.map(n => n.p))].sort((a, b) => a - b), ts = o ? tones(o) : null;
    // For each pitch, its best new one given the pitch below it's already placed.
    let rows = ps.map((p, i) => {
      let said = ns.find(n => n.p === p && n.tone !== undefined), mine = !ts || (said ? ns.some(n => n.p === p && n.tone) : ts.includes(p % 12)), low = i < 2 && p < 55 && !!ts, bass = low && p % 12 === o.root, fifth = low && p % 12 === ts[2], list = [];
      for (let q = p - 9; q <= p + 9; q++) {
        if (q < 21 || q > 108 || (bass ? q % 12 !== c.root : !open(q))) continue;
        let hit = goal.includes(q % 12);
        list.push({ q, cost: Math.abs(q - p) * (bass ? 0.7 : 1) + (mine ? (hit ? 0 : 40) : hit ? 2.5 : 0) + (fifth && q % 12 !== goal[2] ? 3 : 0), best: Infinity, back: null });
      }
      return list;
    });
    rows.forEach((row, i) => {
      for (let x of row) {
        if (!i) { x.best = x.cost; continue; }
        for (let y of rows[i - 1]) {
          let b = y.best + x.cost + (x.q > y.q ? 0 : x.q === y.q ? 5 : 30);
          if (b < x.best) [x.best, x.back] = [b, y];
        }
      }
    });
    let map = new Map(), x = rows.at(-1).reduce((a, b) => (b.best < a.best ? b : a));
    for (let i = ps.length - 1; i >= 0; i--, x = x.back) map.set(ps[i], x.q);
    // The third says whether a chord is major or minor, so it has to be in there somewhere.
    let color = goal[1], now = ps.map(p => map.get(p));
    if (ps.length > 2 && !now.some(q => q % 12 === color)) {
      let spare = ps.map((p, i) => i).filter(i => i && goal.includes(now[i] % 12) && now.filter(q => q % 12 === now[i] % 12).length > 1).map(i => {
        let q = [-4, -3, -2, -1, 1, 2, 3, 4].map(k => now[i] + k).find(q => q % 12 === color && q > now[i - 1] && q < (now[i + 1] ?? 109));
        return q && [i, q];
      }).find(Boolean);
      if (spare) map.set(ps[spare[0]], spare[1]);
    }
    for (let n of ns) out.push({ ...n, p: map.get(n.p) });
  }
  return out;
}

// The same for a bass line, which lives off the root: the line moves with the chord's root, so its roots stay roots and its
// fifths fifths, and the notes between go the same number of steps.
export function movedBass(notes, over, c, key) {
  let goal = tones(c), open = p => goal.includes(mod(p, 12)) || (inScale(p, key) && !goal.some(t => !inScale(t, key) && [1, 11].includes(mod(p - t, 12))));
  let near = (p, ok) => [0, -1, 1, -2, 2, -3, 3, -4, 4, -5, 5, 6].map(k => p + k).find(ok);
  let by = new Map(), rows = notes.map(n => {
    let o = over(n);
    if (!o) return { n, q: near(n.p, open) };
    let id = o.root + o.kind, i = tones(o).indexOf(mod(n.p, 12));
    if (!by.has(id)) {
      let up = mod(c.root - o.root, 12), low = Math.min(...notes.filter(m => over(m) === o).map(m => m.p));
      by.set(id, up > 6 || (up === 6 && low > 40) ? (low + up - 12 < 28 ? up : up - 12) : up);
    }
    let shift = by.get(id), from = 48 + o.root, steps = degree(from + shift, key).step - degree(from, key).step;
    if (i >= 0) return { n, q: near(n.p + shift, p => mod(p, 12) === (goal[i] ?? goal[0])) };
    return { n, q: near(stepInScale(n.p, key, steps), n.tone ? p => goal.includes(mod(p, 12)) : open) };
  });
  return rows.map(({ n, q }) => ({ ...n, p: q }));
}

export let isBassLine = notes => notes.length > 0 && notes.reduce((a, n) => a + n.p, 0) / notes.length < 52 && new Set(notes.map(n => n.s)).size === notes.length;

/* The circle of fifths, with home at the top: the key's own chords sit together, and the further round, the stranger. */

export function wheel({ key, prev, picked }) {
  let home = minorish(key) ? NAMES.indexOf(key.root) + 3 : NAMES.indexOf(key.root), R = [112, 78, 46], out = '';
  let pt = (deg, r) => `${(116 + r * Math.sin((deg * Math.PI) / 180)).toFixed(1)} ${(116 - r * Math.cos((deg * Math.PI) / 180)).toFixed(1)}`;
  for (let ring of [0, 1]) for (let i = 0; i < 12; i++) {
    let c = { root: mod(home + i * 7 + (ring ? 9 : 0), 12), kind: ring ? 'm' : '' }, a = i * 30 - 14.4, z = i * 30 + 14.4, [r1, r2] = [R[ring], R[ring + 1] + 2];
    let near = x => x && x.root === c.root && third(x.kind) === third(c.kind), own = tones(c).every(t => inScale(t, key));
    let fill = near(picked) ? '#f5cf45' : near(prev) ? '#f0523f' : own ? '#f1e8d2' : '#2c3230', ink = fill === '#2c3230' ? '#a0a8a3' : '#1c1f1e';
    let [x, y] = pt(i * 30, (r1 + r2) / 2).split(' ');
    out += `<g class="Circle-chord--${rootName(c.root, key).replace('♯', 's').replace('♭', 'b').toLowerCase()}${c.kind} cursor-pointer" data-chord="${c.root},${c.kind}"><path d="M${pt(a, r1)}A${r1} ${r1} 0 0 1 ${pt(z, r1)}L${pt(z, r2)}A${r2} ${r2} 0 0 0 ${pt(a, r2)}Z" fill="${fill}"></path><text x="${x}" y="${y}" dy="0.35em" text-anchor="middle" font-size="${ring ? 12 : 15}" font-weight="600" fill="${ink}">${chordName(c, key)}</text></g>`;
  }
  return `<svg viewBox="0 0 232 232" class="w-full" role="img" aria-label="Circle of fifths">${out}<text x="116" y="112" text-anchor="middle" font-size="11" fill="#474d49">Home is</text><text x="116" y="129" text-anchor="middle" font-size="15" font-weight="600" fill="#1c1f1e">${chordName({ root: NAMES.indexOf(key.root), kind: minorish(key) ? 'm' : '' }, key)}</text></svg>`;
}

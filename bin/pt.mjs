// Brazilian Portuguese, from spelling to sounds, for singing. (Changing how anything is said? Add one to RULES.pt in
// lib/sing.js, so phrases already sung are sung again.) Portuguese is written much as it's said, so rules do it
// without a dictionary: words split into syllables the way they're written, the stressed one is found from accents and
// endings, and each letter becomes a sound by its neighbors, as in Rio or São Paulo ("tarde" tar-dji, "sol" sow, final
// e and o as i and u, coda r as h, nasal vowels before m and n).
//
// Sounds are OpenUtau's BRAPA set, as DiffSinger voicebanks that sing Portuguese write them (pt/a, pt/an, pt/dj, ...).
// Each syllable comes back as { onset, rest }: its consonants before the vowel, then the vowel and what closes it, each a
// list of { ph, v } (v: a vowel, the part held on the note).

let ACUTE = { á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u' }, CIRC = { â: 'a', ê: 'e', ô: 'o' }, TILDE = { ã: 'a', õ: 'o' };
let isV = c => !!c && c.length === 1 && /[aeiouáéíóúâêôãõàü]/.test(c);
let base = c => ACUTE[c] || CIRC[c] || TILDE[c] || (c === 'à' ? 'a' : c === 'ü' ? 'u' : c);

// A word's letters as units: digraphs that are one sound stay together (ch, lh, nh, rr, ss, qu and gu before e and i).
function units(w) {
  let out = [];
  for (let i = 0; i < w.length; i++) {
    let c = w[i], d = w.slice(i, i + 2), next = w[i + 2];
    if (/^(ch|lh|nh|rr|ss)$/.test(d)) { out.push(d); i++; continue; }
    if ((d === 'qu' || d === 'gu') && next && isV(next)) {
      // qu and gu before e and i are k and g (the u is silent, unless written ü); before a and o the u is a w
      out.push((d[0] === 'q' ? 'k' : 'g') + (/[eiéêí]/.test(next) ? 'u' : 'w')); i++; continue;
    }
    if ((d === 'qü' || d === 'gü') && next) { out.push((d[0] === 'q' ? 'k' : 'g') + 'w'); i++; continue; }
    out.push(c);
  }
  return out;
}

let CLUSTER = /^[pbtdckgfv][rl]$/;

// Splits a word into syllables as Portuguese writes them: [{ on: [units], nu: [vowel units], co: [units] }]
function split(w) {
  let u = units(w), syl = [], i = 0, lead = [];
  while (i < u.length && !isV(u[i])) lead.push(u[i++]);
  while (i < u.length) {
    // the vowel, and a weak i or u after it in the same syllable (a diphthong: pai, céu, noite), or ão, ãe, õe
    let nu = [u[i++]];
    // (a, e and o keep it even before a vowel: prai-a, cei-a; never before nh, or m and n that close the syllable: ra-i-nha)
    let glide = c => c && /^[iu]$/.test(c) && (/[aeoáéóâêô]/.test(nu[0]) || !isV(u[i + 1])) && u[i + 1] !== 'nh' && !(u[i + 1] && /^(m|n)$/.test(u[i + 1]) && !isV(u[i + 2]));
    if (/[ãõ]/.test(nu[0]) && u[i] && /^[oe]$/.test(u[i])) nu.push(u[i++]);
    else if (!/[íú]/.test(nu[0]) && glide(u[i])) nu.push(u[i++]);
    // the consonants up to the next vowel: the last one (or a cluster like br, tr, pl) starts the next syllable
    let cons = [];
    while (i < u.length && !isV(u[i])) cons.push(u[i++]);
    let co, next;
    if (i >= u.length) { co = cons; next = []; }
    else if (cons.length >= 2 && CLUSTER.test(cons.at(-2) + cons.at(-1))) { co = cons.slice(0, -2); next = cons.slice(-2); }
    else { co = cons.slice(0, -1); next = cons.slice(-1); }
    syl.push({ on: syl.length ? syl.at(-1).nx : lead, nu, co });
    syl.at(-1).nx = next;
  }
  if (!syl.length) syl.push({ on: lead, nu: ['a'], co: [] });
  return syl;
}

// Which syllable is stressed: an accent says so; otherwise words ending in a, e, o (and -s, -m, -ns) stress the one
// before last, and the rest the last.
function stressOf(w, syl) {
  let accented = syl.findIndex(s => s.nu.some(c => /[áéíóúâêôãõ]/.test(c)));
  if (accented >= 0) {
    // ã and õ don't take the stress from an acute or circumflex elsewhere (órfã), nor from an earlier one
    let strong = syl.findIndex(s => s.nu.some(c => /[áéíóúâêô]/.test(c)));
    return strong >= 0 ? strong : accented;
  }
  if (syl.length === 1) return 0;
  return /([aeo]s?|[ae]m|ens)$/.test(w) && !/[iu]s?$/.test(w) ? syl.length - 2 : syl.length - 1;
}

let P = x => ({ ph: 'pt/' + x, v: false }), V = x => ({ ph: 'pt/' + x, v: true });

// One word's syllables, as sounds
export function word(text) {
  let w = text.toLowerCase().normalize('NFC').replace(/[^a-záéíóúâêôãõàüç]/g, '');
  if (!w) return [{ onset: [], rest: [V('a')] }];
  let syl = split(w), st = stressOf(w, syl), last = syl.length - 1;
  return syl.map((s, j) => {
    let stressed = j === st, final = j === last, v0 = s.nu[0], v = base(v0), co = s.co;
    // the vowel
    let nasal = /[ãõ]/.test(v0) || co.some(c => c === 'm' || c === 'n');
    let vow;
    if (v === 'a') vow = nasal ? 'an' : !stressed && final ? 'ax' : 'a';
    else if (v === 'e') vow = nasal ? 'en' : v0 === 'é' ? 'eh' : !stressed && final ? 'i' : 'e';
    else if (v === 'o') vow = nasal ? 'on' : v0 === 'ó' ? 'oh' : !stressed && final ? 'u' : 'o';
    else if (v === 'i') vow = nasal ? 'in' : 'i';
    else vow = nasal ? 'un' : 'u';
    // "-em" and "-am" at the end are diphthongs (bem: bẽy, cantam: cantãw)
    let rest = [V(vow)];
    let g = s.nu[1];
    if (g === 'o' || (g === 'u' && v !== 'o')) rest.push(P('w'));
    else if (g === 'e' || g === 'i') rest.push(P('y'));
    if (final && nasal && v === 'e' && /^(m|ns)?$/.test(co.join('').replace(/^n$/, 'm'))) rest.push(P('y'));
    if (final && nasal && v === 'a' && co.includes('m')) rest.push(P('w'));
    // what closes it
    for (let c of co) {
      if (c === 'm' || c === 'n') continue;
      if (c === 's' || c === 'z' || c === 'x') rest.push(P('s'));
      else if (c === 'r') rest.push(P(final ? 'r' : 'h'));
      else if (c === 'l') rest.push(P('w'));
      else rest.push(...cons(c, s, j, syl, stressed));
    }
    // the consonants before it
    let onset = [];
    s.on.forEach((c, k) => onset.push(...cons(c, s, j, syl, stressed, k, vow)));
    return { onset, rest };
  });
}

// A consonant before (or closing) a syllable, by where it is: k is its place among the syllable's first consonants
function cons(c, s, j, syl, stressed, k = -1, vow = '') {
  let prev = syl[j - 1], first = j === 0 && k === 0, afterCons = k === 0 && prev && prev.co.length;
  let front = /^(e|é|ê|i|í)/.test(s.nu[0]), sayI = vow === 'i' || vow === 'in';
  switch (c) {
    case 'ch': return [P('sh')];
    case 'lh': return [P('lh')];
    case 'nh': return [P('nh')];
    case 'rr': return [P('hr')];
    case 'ss': case 'ç': return [P('s')];
    case 'ku': return [P('k')];
    case 'gu': return [P('g')];
    case 'kw': return [P('k'), P('w')];
    case 'gw': return [P('g'), P('w')];
    case 'c': return [P(front ? 's' : 'k')];
    case 'g': return [P(front ? 'j' : 'g')];
    case 'j': return [P('j')];
    case 'x': return [P('sh')];
    case 'z': return [P('z')];
    case 'h': return [];
    case 's': return [P(!first && !afterCons && k === 0 ? 'z' : 's')];
    case 'r': return [P(first || afterCons ? 'hr' : 'r')];
    case 't': return [P(sayI && k === s.on.length - 1 ? 'ch' : 't')];
    case 'd': return [P(sayI && k === s.on.length - 1 ? 'dj' : 'd')];
    case 'q': return [P('k')];
    case 'w': return [P('w')];
    case 'y': return [P('y')];
    case 'k': return [P('k')];
    default: return /^[bfklmnpv]$/.test(c) ? [P(c)] : [];
  }
}

// A word's syllables on count notes: extra syllables join the last note, and extra notes hold the last vowel
export function onNotes(text, count) {
  let syl = word(text), out = syl.slice(0, count);
  for (let s of syl.slice(count)) out[out.length - 1] = { onset: out.at(-1).onset, rest: [...out.at(-1).rest, ...s.onset, ...s.rest].map((p, i) => (i && p.v ? { ...p, v: false } : p)) };
  while (out.length < count) out.push({ hold: true });
  return out;
}

if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  for (let w of process.argv.slice(2)) console.log(w.padEnd(14), word(w).map(s => [...s.onset, ...s.rest].map(p => p.ph.slice(3) + (p.v ? 'ˈ'.slice(0, 0) : '')).join(' ')).join(' | '));
}

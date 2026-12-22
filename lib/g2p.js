// English words as misaki's phonemes (like "bˈʌbᵊlɡˌʌm"), from misaki's American dictionaries (us_gold.json and
// us_silver.json, Apache-2.0, github.com/hexgrad/misaki). This module is pure: it runs in the page, and in node for
// the singer.
//
// A word the dictionaries don't have is made from one they do (thoughts → thought + s, sweeter → sweet + er,
// bubblegum → bubble + gum), or else sounded out letter by letter, roughly. Words sung wrong are fixed with a note's
// `ph` (lib/sing.js).

let VOWELS = /[AIOWYiuɑæɛɪʊʌɔəᵊɜɚɐɒᵻaeo]/;
let VOICELESS = /[ptkfθsʃʧ]$/, SIBILANT = /[szʃʒʧʤ]$/;

// Letters to sounds, for words nothing else works on: rough, but always something singable
let LETTERS = [
  ['tch', 'ʧ'], ['sch', 'sk'], ['igh', 'I'], ['ough', 'ɔ'], ['augh', 'ɔ'], ['tion', 'ʃən'], ['sion', 'ʒən'],
  ['ch', 'ʧ'], ['sh', 'ʃ'], ['th', 'θ'], ['ph', 'f'], ['wh', 'w'], ['ck', 'k'], ['ng', 'ŋ'], ['qu', 'kw'], ['gh', 'ɡ'],
  ['ee', 'i'], ['ea', 'i'], ['oo', 'u'], ['ou', 'W'], ['ow', 'O'], ['oi', 'Y'], ['oy', 'Y'], ['ai', 'A'], ['ay', 'A'],
  ['ey', 'A'], ['ie', 'i'], ['oa', 'O'], ['au', 'ɔ'], ['aw', 'ɔ'], ['ew', 'u'], ['ue', 'u'], ['ar', 'ɑɹ'], ['or', 'ɔɹ'],
  ['er', 'ɜɹ'], ['ir', 'ɜɹ'], ['ur', 'ɜɹ'],
  ['a', 'æ'], ['e', 'ɛ'], ['i', 'ɪ'], ['o', 'ɑ'], ['u', 'ʌ'], ['y', 'i'], ['b', 'b'], ['c', 'k'], ['d', 'd'], ['f', 'f'],
  ['g', 'ɡ'], ['h', 'h'], ['j', 'ʤ'], ['k', 'k'], ['l', 'l'], ['m', 'm'], ['n', 'n'], ['p', 'p'], ['q', 'k'], ['r', 'ɹ'],
  ['s', 's'], ['t', 't'], ['v', 'v'], ['w', 'w'], ['x', 'ks'], ['z', 'z'],
];
function sound(word) {
  let w = word.toLowerCase().replace(/[^a-z]/g, ''), out = '';
  // a silent final e
  if (/[^aeiou]e$/.test(w) && w.length > 3) w = w.slice(0, -1);
  for (let i = 0; i < w.length; ) {
    let hit = LETTERS.find(([g]) => w.startsWith(g, i));
    if (!hit) { i++; continue; }
    if (out.endsWith(hit[1]) && hit[1].length === 1 && !VOWELS.test(hit[1])) { i += hit[0].length; continue; } // "ll", "ss"
    out += hit[1];
    i += hit[0].length;
  }
  if (!VOWELS.test(out)) out += 'ə';
  let v = out.search(VOWELS);
  return out.slice(0, v) + 'ˈ' + out.slice(v);
}

// dict: misaki's lexicon, { us_gold, us_silver } (or the two files' contents as one object).
export function makeG2P(dict) {
  let gold = dict.us_gold || dict, silver = dict.us_silver || {};
  let get = w => {
    let e = gold[w] ?? silver[w];
    // a word said two ways (read, live): the usual one
    if (e && typeof e === 'object') e = e.DEFAULT ?? Object.values(e)[0];
    return typeof e === 'string' ? e : null;
  };
  let look = w => get(w) ?? get(w.toLowerCase()) ?? get(w[0].toUpperCase() + w.slice(1).toLowerCase());
  // A word made of one the dictionaries have: an ending, or two words joined
  let made = (w, deep) => {
    let lw = w.toLowerCase(), p;
    if (/'s$/.test(lw) && (p = look(lw.slice(0, -2)))) return p + (SIBILANT.test(p) ? 'ᵻz' : VOICELESS.test(p) ? 's' : 'z');
    if (/s$/.test(lw) && !/ss$/.test(lw)) {
      if ((p = look(lw.slice(0, -1)))) return p + (SIBILANT.test(p) ? 'ᵻz' : VOICELESS.test(p) ? 's' : 'z');
      if (/es$/.test(lw) && (p = look(lw.slice(0, -2)))) return p + 'ᵻz';
      if (/ies$/.test(lw) && (p = look(lw.slice(0, -3) + 'y'))) return p + 'z';
    }
    if (/ed$/.test(lw)) {
      let stem = look(lw.slice(0, -2)) || look(lw.slice(0, -1));
      if (stem) return stem + (/[td]$/.test(stem) ? 'ᵻd' : VOICELESS.test(stem) ? 't' : 'd');
    }
    let endings = [['ing', 'ɪŋ'], ['ly', 'li'], ['er', 'əɹ'], ['est', 'ɪst'], ['ness', 'nəs'], ['y', 'i'], ['ie', 'i'], ['ish', 'ɪʃ'], ['ful', 'fəl']];
    for (let [end, ph] of endings) {
      if (!lw.endsWith(end) || lw.length - end.length < 2) continue;
      let stem = lw.slice(0, -end.length);
      p = look(stem) || look(stem + 'e') || (/(.)\1$/.test(stem) && look(stem.slice(0, -1))) || (/i$/.test(stem) && look(stem.slice(0, -1) + 'y'));
      if (p) return p + ph;
    }
    if (deep) for (let i = 3; i <= lw.length - 3; i++) {
      let a = look(lw.slice(0, i)) || made(lw.slice(0, i), false), b = a && (look(lw.slice(i)) || made(lw.slice(i), false));
      // the second part's stress becomes secondary
      if (b) return a + b.replace('ˈ', 'ˌ');
    }
    return null;
  };
  let word = w => look(w) ?? made(w, true) ?? sound(w);
  // Text to phonemes, words apart by spaces
  return text => text.split(/[\s_]+/).map(w => w.replace(/^[^A-Za-z']+|[^A-Za-z']+$/g, '')).filter(w => /[A-Za-z]/.test(w)).map(word).join(' ');
}

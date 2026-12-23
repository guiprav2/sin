// Japanese, from kana to sounds, for singing: one mora a note, as Japanese is sung. Kanji aren't read (write the words
// in hiragana or katakana); ー holds the last vowel, っ is a short stop (cl) where the voicebank has one.
//
// Sounds are romaji as DiffSinger voicebanks write them (k a, sh i, ts u, ky o, N), bare or as ja/..., whichever the bank
// uses. A note's kana come back as { onset, rest }, each a list of { ph, v } (v: the vowel held on the note).

let BASE = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o',
  か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko', が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so', ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to', だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
  は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho', ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo', ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo', や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro', わ: 'wa', ゐ: 'i', ゑ: 'e', を: 'o', ゔ: 'vu',
};
// small ゃ ゅ ょ after an i-row kana (きゃ kya), and small vowels after others (ふぁ fa, てぃ ti, うぃ wi)
let SMALL_Y = { ゃ: 'a', ゅ: 'u', ょ: 'o' }, SMALL_V = { ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o' };
let hira = s => s.replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));

// The morae of a note's kana: [{ c: consonant ('' for none), v: vowel }], and 'N', 'cl' and 'hold' marks
export function morae(text) {
  let s = hira(text.normalize('NFC')), out = [];
  for (let i = 0; i < s.length; i++) {
    let k = s[i], next = s[i + 1], start = i;
    if (k === 'ん') { out.push({ mark: 'N', kana: 'ん' }); continue; }
    if (k === 'っ') { out.push({ mark: 'cl' }); continue; }
    if (k === 'ー' || k === '〜' || k === '~') { out.push({ mark: 'hold' }); continue; }
    let r = BASE[k];
    if (!r) { if (SMALL_V[k]) out.push({ c: '', v: SMALL_V[k] }); continue; }
    let c = r.slice(0, -1), v = r.at(-1);
    if (next && SMALL_Y[next]) {
      // きゃ kya, しゃ sha, ちゃ cha, じゃ ja
      c = c === 'sh' || c === 'ch' || c === 'j' ? c : c.replace(/^(k|g|n|h|m|r|b|p)$/, '$1y');
      v = SMALL_Y[next]; i++;
    } else if (next && SMALL_V[next]) {
      // ふぁ fa, てぃ ti, でぃ di, とぅ tu, うぃ wi, ゔぁ va
      c = { ch: 'ch', sh: 'sh', j: 'j', ts: 'ts', f: 'f', t: 't', d: 'd', v: 'v', '': 'w' }[c] ?? c;
      if (r === 'te' || r === 'de' || r === 'to' || r === 'do') c = r[0];
      v = SMALL_V[next]; i++;
    }
    out.push({ c, v, kana: s.slice(start, i + 1) });
  }
  return out;
}

// A mora as romaji, as Japanese dictionaries write it (ka, shi, tsu, kya, n)
let romaji = m => (m.mark === 'N' ? 'n' : m.mark ? '' : m.c + m.v);
let VOWELS = /^(a|i|u|e|o|N|A|I|U|E|O)$/;

// A note's sounds, in the voicebank's names. dict: the bank's Japanese dictionary (dsdict-ja.yaml), as { entries: Map of
// grapheme → sounds, swap: Map of sound → sounds (its replacements, like k → kx: a bank's Japanese k can differ from its
// English one) }; each mora is looked up there (as kana, then romaji), and only a mora it lacks is made by rule. name: a
// sound → as the bank has it, or null.
export function onNote(text, name, dict = null) {
  let ms = morae(text), onset = [], rest = [], first = true;
  let swap = x => dict?.swap?.get(x) || [x];
  let sounds = m => {
    let kana = m.kana, r = romaji(m);
    let got = dict && ((kana && dict.entries.get(kana)) || (r && !(m.mark === 'N') && dict.entries.get(r)));
    if (got) return got;
    if (m.mark === 'N') return dict?.entries.get('n')?.length === 1 ? dict.entries.get('n') : swap('N');
    if (m.mark === 'cl') return swap('cl');
    return [...(m.c ? swap(m.c) : []), ...swap(m.v)];
  };
  for (let m of ms) {
    if (m.mark === 'hold') continue;
    for (let x of sounds(m)) {
      let n = name(x);
      if (!n || n === 'SP' || n === 'AP') continue;
      let vowel = VOWELS.test(n.replace(/^ja\//, ''));
      if (first && !vowel) onset.push({ ph: n, v: false });
      else if (first) { rest.push({ ph: n, v: true }); first = false; }
      else rest.push({ ph: n, v: false });
    }
  }
  if (!rest.some(p => p.v)) { let n = name('a'); if (n) rest.unshift({ ph: n, v: true }); }
  return { onset, rest };
}

// A bank's Japanese dictionary, from its parsed dsdict-ja.yaml
export function dictionary(yaml) {
  let entries = new Map(), swap = new Map();
  for (let e of yaml?.entries || []) if (e && typeof e.grapheme === 'string' && Array.isArray(e.phonemes)) entries.set(e.grapheme, e.phonemes.map(String));
  for (let r of yaml?.replacements || []) if (r && r.from != null && r.to != null) swap.set(String(r.from), String(r.to).split(/[\s,]+/).filter(Boolean));
  return { entries, swap };
}

if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  for (let w of process.argv.slice(2)) { let s = onNote(w, x => x); console.log(w.padEnd(8), [...s.onset, ...s.rest].map(p => p.ph + (p.v ? 'ˈ' : '')).join(' ')); }
}

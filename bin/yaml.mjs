// Enough YAML for DiffSinger voicebanks' dsconfig.yaml, vocoder.yaml and character.yaml: maps (block or {a: b}), lists (block or [a, b]),
// and plain, quoted or numeric scalars, by indentation. Anchors, tags and multi-line strings aren't needed there.
// a, b, c at the top level of a flow collection (not inside quotes or brackets)
let items = s => {
  let out = [], depth = 0, q = null, at = 0;
  for (let i = 0; i < s.length; i++) {
    let c = s[i];
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') depth--;
    else if (c === ',' && !depth) { out.push(s.slice(at, i)); at = i + 1; }
  }
  out.push(s.slice(at));
  return out.map(x => x.trim()).filter(Boolean);
};
let scalar = s => {
  s = s.trim();
  if (/^\{.*\}$/.test(s)) return Object.fromEntries(items(s.slice(1, -1)).map(x => { let kv = split(x); return kv ? [kv[0], scalar(kv[1])] : [x, null]; }));
  if (!s.length || s === '~' || s === 'null') return null;
  if (/^'.*'$/.test(s)) return s.slice(1, -1).replace(/''/g, "'");
  if (/^".*"$/.test(s)) { try { return JSON.parse(s); } catch { return s.slice(1, -1); } }
  if (/^\[.*\]$/.test(s)) return items(s.slice(1, -1)).map(scalar);
  if (s === 'true' || s === 'false') return s === 'true';
  if (/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s)) return Number(s);
  return s;
};
// "key: value" outside quotes
let split = s => {
  let q = null;
  for (let i = 0; i < s.length; i++) {
    let c = s[i];
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === ':' && (i + 1 === s.length || s[i + 1] === ' ')) return [s.slice(0, i).trim().replace(/^["']|["']$/g, ''), s.slice(i + 1)];
  }
  return null;
};

export function parseYaml(text) {
  let lines = [];
  for (let raw of text.replace(/\r/g, '').split('\n')) {
    let s = raw.replace(/(^|\s)#.*$/, '');
    if (!s.trim() || s.trim() === '---') continue;
    lines.push({ ind: s.length - s.trimStart().length, s: s.trim() });
  }
  let i = 0;
  function block(ind) {
    if (i >= lines.length) return null;
    if (lines[i].s.startsWith('- ') || lines[i].s === '-') {
      let out = [];
      while (i < lines.length && lines[i].ind === ind && (lines[i].s.startsWith('- ') || lines[i].s === '-')) {
        let rest = lines[i].s.slice(1).trim();
        if (!rest) { i++; out.push(i < lines.length && lines[i].ind > ind ? block(lines[i].ind) : null); continue; }
        if (split(rest) && !rest.startsWith('{')) {
          // a map in a list item: its first key is on the dash's line
          lines[i] = { ind: ind + 2, s: rest };
          out.push(block(ind + 2));
        } else { out.push(scalar(rest)); i++; }
      }
      return out;
    }
    let out = {};
    while (i < lines.length && lines[i].ind === ind) {
      let kv = split(lines[i].s);
      if (!kv) { i++; continue; }
      let [k, v] = kv;
      i++;
      if (v.trim()) out[k] = scalar(v);
      // a list may sit at its key's own indent
      else if (i < lines.length && (lines[i].ind > ind || (lines[i].ind === ind && lines[i].s.startsWith('-')))) out[k] = block(lines[i].ind);
      else out[k] = null;
    }
    return out;
  }
  return lines.length ? block(lines[0].ind) : {};
}

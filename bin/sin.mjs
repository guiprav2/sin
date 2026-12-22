#!/usr/bin/env node
// node bin/sin.mjs <op> ['<json args>' | -]      "-" reads the args from stdin
let [op = 'ops', text = '{}'] = process.argv.slice(2);
if (text === '-') { text = ''; for await (let c of process.stdin) text += c; }
let res = await fetch(`http://127.0.0.1:${process.env.SIN_BRIDGE_PORT || 8786}/rpc`, { method: 'POST', body: JSON.stringify({ op, args: JSON.parse(text), timeoutMs: Math.max(60000, ((+JSON.parse(text).wait || 0) + 15) * 1000) }) });
let out = await res.json();
console.log(out.ok ? (typeof out.result === 'string' ? out.result : JSON.stringify(out.result)) : 'ERROR ' + out.error);
process.exitCode = out.ok ? 0 : 1;

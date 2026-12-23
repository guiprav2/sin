// Live sessions: several people on one song, peer to peer (WebRTC, through Trystero).
//
// One page is the master: it hosts the session and holds the song. Everyone else is a peer, and joins with a link:
//   app.html#join=<room>.<password>.<master's public key>       read-only
//   app.html#join=<room>.<password>.<master's public key>.<key> read/write
// A peer never changes the song itself. Each change it makes (an edit, an undo, a harness operation) goes to the master
// as a command: a JWT whose payload is { jti: the command's id, aud: the room, iat, ops } (see lib/ops.js). The master
// applies it only if it's signed with the session's write key, and after every change to the song, whoever made it,
// sends all peers { t: 'up', v, ops, acks }: what changed, and which commands that was. Peers play sound on their own.
//
// Two keys, both made by the master when it starts the session:
//   - The write key (HMAC-SHA256, so commands are HS256 JWTs) is only in the read/write link. It never goes over the
//     wire: a peer shows it has it by signing with it. A read-only link has nothing to sign with, so whatever a peer
//     claims, the master only applies commands it can check against the key. A command is good for 5 minutes, once.
//   - The master's own key pair (ECDSA P-256): both links hold its public key, and the master signs every message it
//     sends, for the one peer it's for (see seal). Peers can send each other whatever they like, but they can't pass
//     themselves off as the master, feed anyone a song, or replay what the master said.
//
// Voice chat, if the master turned it on when it started the session (voice: { on, all }): each person's microphone goes
// straight to everyone else (addStream), and each page plays a voice only while the master's people list, which it
// signs like everything else, says that person may speak (speak). So muting someone works on every page that listens,
// even if theirs keeps sending. all: whether newcomers may speak to begin with. A peer tells the master when its
// microphone is on ({ t: 'mic', on }), for everyone's list.
import { store } from './tour/mode.js';

// Trystero 0.24.0, kept here rather than loaded from a CDN, as it handles the links' keys. (0.25 changed makeAction().)
let TRYSTERO = './vendor/trystero/trystero-0.24.0.js';
let APP_ID = 'sin-music-sessions';
let KEPT = 'sin.session'; // The session this browser hosts, so a reload carries on hosting it
let SEEN = 'sin.session.seen'; // The commands it has applied lately, so none is applied twice, even across a reload
let FRESH = 300; // How long a peer's signed command is good for, in seconds

let b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
let unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), c => c.charCodeAt(0));
let random = n => b64(crypto.getRandomValues(new Uint8Array(n)));
let text = s => new TextEncoder().encode(s);
let hash = async bytes => b64(await crypto.subtle.digest('SHA-256', bytes));
let ECDSA = { name: 'ECDSA', namedCurve: 'P-256' }, SIGN = { name: 'ECDSA', hash: 'SHA-256' }, HMAC = { name: 'HMAC', hash: 'SHA-256' };
let writeKey = (secret, use) => crypto.subtle.importKey('raw', unb64(secret), HMAC, false, [use]);

// JSON Web Tokens, HS256.
let HEAD = b64(text(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
async function jwt(key, payload) {
  let body = HEAD + '.' + b64(text(JSON.stringify(payload)));
  return body + '.' + b64(await crypto.subtle.sign('HMAC', key, text(body)));
}
// The payload, if the token is signed with the key; else null.
async function verified(key, token) {
  if (typeof token !== 'string' || token.length > 4e6) return null;
  let [head, payload, sig, more] = token.split('.');
  if (more !== undefined || !sig) return null;
  try {
    if (JSON.parse(new TextDecoder().decode(unb64(head))).alg !== 'HS256') return null;
    if (!(await crypto.subtle.verify('HMAC', key, unb64(sig), text(head + '.' + payload)))) return null;
    let out = JSON.parse(new TextDecoder().decode(unb64(payload)));
    return out && typeof out === 'object' ? out : null;
  } catch { return null; }
}

// The join link's parts, or null.
export function parseLink(link) {
  let m = /join=([\w-]+)\.([\w-]+)\.([\w-]+)(?:\.([\w-]+))?/.exec(String(link || ''));
  return m && { room: m[1], pass: m[2], pub: m[3], write: m[4] || null };
}
// The same link without the write key: what's safe to leave in the address bar.
export let viewLink = link => {
  let p = parseLink(link);
  return p && '#join=' + [p.room, p.pass, p.pub].join('.');
};

export let hosted = () => { try { return JSON.parse(store.getItem(KEPT)); } catch { return null; } };

async function enter(roomId, pass) {
  let { joinRoom, selfId } = await import(TRYSTERO);
  let r = joinRoom({ appId: APP_ID, password: pass }, roomId);
  let [send, hear] = r.makeAction('sin');
  let [sendMedia, hearMedia] = r.makeAction('media');
  return { r, send, hear, sendMedia, hearMedia, selfId };
}

// What a peer's message may hold, checked before the master acts on it or passes it on.
let num = x => Number.isFinite(x);
let short = (x, n = 64) => typeof x === 'string' && x.length <= n;
let id = x => num(x) || (short(x) && /^[\w-]+$/.test(x));

// Besides the song, everyone sees what the others have selected, each in their own color, and playback is shared:
// { t: 'tp', op: play|stop|seek|beat, at: ticks, when: the master's clock, by }. A peer's playback commands are signed
// like its edits; the master's clock is the one everyone goes by (see now()), and while it plays it sends a beat now
// and then, so pages that drifted catch up.
//
// on: { changed(), welcome({ v, song }), update(msg), refused({ id, why }), command(peerId, { id, ops }), snapshot(),
//       media(id) -> Blob, mediaIds() -> Set, mediaIn(id, blob), ended(why), people(list), transport(tp), rekeyed() }
// What peers can do to playback: play, pause or stop, move the playhead, press (on) and let go of (off) a key, try a
// chord. And what else those can say: the key's track, pitch and velocity; the chord, and the stretch it plays.
let PEER_OPS = ['play', 'stop', 'seek', 'on', 'off', 'try'];
let EXTRA = {
  track: id, p: num, v: num, from: num, end: num, len: x => ['half', 'bar', 'two'].includes(x),
  style: x => typeof x === 'boolean' || short(x, 24),
  chord: x => x && typeof x === 'object' && Number.isInteger(x.root) && x.root >= 0 && x.root < 12 && short(x.kind, 16),
};
let COLORS = ['#ff5fd2', '#4fc8ff', '#8cff5a', '#ffab4a', '#b294ff', '#ff6464', '#3cf0c0', '#ffe14a'];
export class Session {
  role = null; // master or peer
  status = 'off'; // master: hosting. peer: looking (for the master), joined, or ended
  rw = false; // Whether this peer can edit: it has the write key
  peers = new Map(); // On the master: peerId -> { rw: it has shown it has the write key, last: when it last asked for each thing }
  banned = new Set(); // On the master: peers the host took out of the session
  people = []; // Everyone in the session: { id, label, color, rw, sel: { notes, sections, track }, speak, mic }. 'host' is the master
  voice = { on: false, all: true }; // Voice chat (see the top of this file)
  mic = null; // This page's microphone, while it's on: a MediaStream
  streams = new Map(); // The others' voices: their peer id -> MediaStream
  offset = 0; // A peer's estimate of how far the master's clock is ahead of its own, in ms
  guests = 0;
  seen = new Map(); // On the master: command id -> when it was signed, for those applied lately, so none is applied twice
  v = 0;
  n = 0; // Master: the number of its last message, always going up. Peer: the last one it took from the master
  // Messages are handled one at a time, in the order they came, though checking signatures takes a moment.
  inbox = Promise.resolve();
  outbox = Promise.resolve();

  constructor(on) { this.on = on; }

  links() {
    if (this.role !== 'master') return null;
    // Hosted from a tour, the link is to Sin itself: a guest gets the song, not the tour
    let q = new URLSearchParams(location.search);
    q.delete('tour');
    let base = location.origin + location.pathname + (q.size ? '?' + q : '') + '#join=' + [this.keys.room, this.keys.pass, this.keys.pub].join('.');
    return { edit: base + '.' + this.keys.write, view: base };
  }

  listen(fn) {
    this.net.hear((msg, peer) => {
      this.inbox = this.inbox.then(() => (msg && typeof msg === 'object' && !Array.isArray(msg) ? fn(msg, peer) : null)).catch(err => console.error('Session', err));
    });
  }

  // Hosts a new session, or the one this browser was hosting before it was reloaded.
  // voice: { on, all }, for a new session (see the top of this file). One carried on keeps its own.
  async host(again = hosted(), voice = { on: false, all: true }) {
    let keys = again;
    if (!keys?.write || !keys.key || !(keys.pub?.length > 80)) {
      let pair = await crypto.subtle.generateKey(ECDSA, true, ['sign', 'verify']);
      keys = { room: random(12), pass: random(16), write: random(32), pub: b64(await crypto.subtle.exportKey('raw', pair.publicKey)), key: await crypto.subtle.exportKey('jwk', pair.privateKey), voice: { on: !!voice.on, all: voice.all !== false } };
    }
    this.voice = { on: !!keys.voice?.on, all: keys.voice?.all !== false };
    this.signer = await crypto.subtle.importKey('jwk', keys.key, ECDSA, false, ['sign']);
    this.checker = await writeKey(keys.write, 'verify');
    this.keys = keys;
    this.keep();
    try { this.seen = new Map(JSON.parse(store.getItem(SEEN)) || []); } catch { this.seen = new Map(); }
    this.role = 'master';
    this.status = 'hosting';
    this.net = await enter(keys.room, keys.pass);
    this.listen((msg, peer) => this.master(msg, peer));
    this.net.r.onPeerJoin(peer => {
      if (this.banned.has(peer)) return;
      this.say({ t: 'hi' }, peer);
      this.sendMic(peer);
    });
    this.net.r.onPeerLeave(peer => {
      this.peers.delete(peer);
      this.people = this.people.filter(x => x.id !== peer);
      this.dropStream(peer);
      this.tellPeople();
      this.on.changed();
    });
    this.hearVoices();
    this.people = [{ id: 'host', label: 'Host', color: COLORS[0], rw: true, sel: this.mySel || null, speak: true, mic: !!this.mic }];
    this.tellPeople();
    this.on.changed();
  }

  keep() { try { store.setItem(KEPT, JSON.stringify(this.keys)); } catch (err) { console.warn('Not saved', err); } }

  get me() { return this.role === 'master' ? 'host' : this.net?.selfId; }

  // The master's clock: what the times in playback messages go by.
  now() { return Date.now() + (this.role === 'peer' ? this.offset : 0); }

  // Master: a message for one peer, signed. Only that peer takes it, from this page's connection, and only once: its
  // number is higher than any before it.
  async seal(msg, to) {
    this.n = Math.max(Date.now(), this.n + 1);
    let body = JSON.stringify({ msg, to, from: this.net.selfId, n: this.n });
    return { t: 'm', body, sig: b64(await crypto.subtle.sign(SIGN, this.signer, text(body))) };
  }

  // Peer: what the master said, if it really was the master, to this page; else null. fresh: refuse what's been seen.
  async opened(m, peer, fresh = true) {
    if (!m || m.t !== 'm' || typeof m.body !== 'string' || typeof m.sig !== 'string') return null;
    try {
      if (!(await crypto.subtle.verify(SIGN, this.verifier, unb64(m.sig), text(m.body)))) return null;
      let { msg, to, from, n } = JSON.parse(m.body) || {};
      if (!msg || typeof msg !== 'object' || to !== this.net?.selfId || from !== peer || !num(n)) return null;
      if (fresh) {
        if (n <= this.n) return null;
        this.n = n;
      }
      return msg;
    } catch { return null; }
  }

  // Master: sends a message, signed, to some peers (all of them if none are named), in the order they were sent.
  say(msg, to = [...this.peers.keys()]) {
    let list = [].concat(to).filter(Boolean);
    return (this.outbox = this.outbox.then(async () => {
      for (let peer of list) if (this.net) this.net.send(await this.seal(msg, peer), peer);
    }).catch(err => console.error('Session', err)));
  }

  // Master: sends everyone the list of who's here, a moment after it changes.
  tellPeople() {
    this.on.people?.(this.people);
    if (this.peopleTimer) return;
    this.peopleTimer = setTimeout(() => {
      this.peopleTimer = null;
      if (this.peers.size && this.net) this.say({ t: 'people', list: this.people, voice: this.voice });
    }, 80);
  }

  // What this page has selected, for the others to see.
  select(sel) {
    this.mySel = sel;
    if (this.role === 'master') {
      let me = this.people.find(x => x.id === 'host');
      if (me) me.sel = sel;
      this.tellPeople();
    } else if (this.host_) this.net.send({ t: 'sel', sel }, this.host_);
  }

  // Playback for everyone: on the master, sent to all; on a peer with the write key, signed and sent to the master.
  // A read-only peer's playback stays its own.
  transport(op, at, when = this.now(), extra = {}) {
    let tp = { ...extra, op, at, when, by: this.me };
    if (this.role === 'master') {
      if (this.peers.size) this.say({ t: 'tp', ...tp });
      return true;
    }
    if (!this.signer || !this.host_) return false;
    let to = this.host_;
    this.outbox = this.outbox.then(async () => {
      let token = await jwt(this.signer, { jti: 'tp-' + random(12), aud: this.parts.room, iat: Math.floor(this.now() / 1000), transport: tp });
      this.net?.send({ t: 'tp', jwt: token }, to);
    }).catch(err => console.error('Session', err));
    return true;
  }

  // Peer: works out the master's clock from a few round trips, trusting the quickest.
  async clock() {
    this.samples = [];
    for (let i = 0; i < 6 && this.host_; i++) {
      this.net.send({ t: 'ping', a: Date.now() }, this.host_);
      await new Promise(r => setTimeout(r, 150));
    }
  }

  // Master: whether this peer asked for the same thing less than ms ago (and if not, notes that it has now).
  often(known, what, ms) {
    let now = performance.now(), last = known.last[what] ?? -Infinity;
    if (now - last < ms) return true;
    known.last[what] = now;
    return false;
  }

  // Master: a signed command, if it's for this session, recent, and not seen before; else why not.
  async check(token) {
    let c = await verified(this.checker, token);
    if (!c || c.aud !== this.keys.room || !short(c.jti, 80)) return { why: "That change wasn't signed with this session's write key" };
    if (!num(c.iat) || Math.abs(Date.now() / 1000 - c.iat) > FRESH) return { why: 'That change was sent too long ago' };
    if (this.seen.has(c.jti)) return { why: 'That change was sent before' };
    this.seen.set(c.jti, c.iat);
    this.keepSeen();
    return { c };
  }

  // Master: keeps the commands seen lately, so a reload doesn't let one be applied again.
  keepSeen() {
    if (this.seenTimer) return;
    this.seenTimer = setTimeout(() => {
      this.seenTimer = null;
      let old = Date.now() / 1000 - 2 * FRESH;
      for (let [jti, iat] of this.seen) if (iat < old) this.seen.delete(jti);
      try { store.setItem(SEEN, JSON.stringify([...this.seen])); } catch (err) { console.warn('Not saved', err); }
    }, 1000);
  }

  async master(msg, peer) {
    if (this.banned.has(peer)) return;
    let known = this.peers.get(peer);
    if (msg.t === 'hello') {
      if (known && this.often(known, 'hello', 2000)) return;
      let proof = await verified(this.checker, msg.proof), rw = proof?.sub === 'hello' && proof.aud === this.keys.room && proof.peer === peer;
      if (!known) this.peers.set(peer, (known = { rw, last: { hello: performance.now() } }));
      known.rw = rw;
      this.say({ t: 'welcome', v: this.v, song: this.on.snapshot() }, peer);
      let me = this.people.find(x => x.id === peer);
      if (me) me.rw = rw;
      else {
        // A name of its own: not the host's, not "You", and not one someone else here already goes by.
        let n = ++this.guests, base = short(msg.name, 200) ? msg.name.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
        base ||= 'Guest ' + n;
        let taken = new Set(['host', 'you', ...this.people.map(x => x.label.toLowerCase())]), label = base;
        for (let i = 2; taken.has(label.toLowerCase()); i++) label = `${base} ${i}`;
        this.people.push({ id: peer, label, color: COLORS[n % COLORS.length], rw, sel: null, speak: this.voice.all, mic: false });
        // Someone has been in the room, so a new edit link can mean something (kept across reloads).
        if (!this.keys.met) { this.keys.met = true; this.keep(); }
      }
      this.tellPeople();
      return this.on.changed();
    }
    if (!known) return;
    if (msg.t === 'mic') {
      let x = this.people.find(x => x.id === peer);
      if (x && !this.often(known, 'mic', 200)) {
        x.mic = !!msg.on && this.voice.on && x.speak;
        this.tellPeople();
        this.on.changed();
      }
      return;
    }
    if (msg.t === 'ping' && num(msg.a)) return this.often(known, 'ping', 50) || this.say({ t: 'pong', a: msg.a, m: Date.now() }, peer);
    if (msg.t === 'sel') {
      let x = this.people.find(x => x.id === peer);
      if (x && msg.sel && typeof msg.sel === 'object') {
        let { notes, sections, track } = msg.sel, list = (a, n) => (Array.isArray(a) ? a.slice(0, n).filter(id) : []);
        x.sel = { notes: list(notes, 2000), sections: list(sections, 200), track: id(track) ? track : null };
        this.tellPeople();
      }
      return;
    }
    if (msg.t === 'tp') {
      let { c } = await this.check(msg.jwt), tp = c?.transport;
      if (!tp || typeof tp !== 'object' || !PEER_OPS.includes(tp.op) || !num(tp.at) || !num(tp.when)) return;
      let extra = Object.fromEntries(Object.entries(EXTRA).filter(([k, ok]) => tp[k] !== undefined && ok(tp[k])).map(([k]) => [k, tp[k]]));
      tp = { ...extra, op: tp.op, at: tp.at, when: tp.when, by: peer };
      this.on.transport(tp);
      return this.say({ t: 'tp', ...tp }, [...this.peers.keys()].filter(x => x !== peer));
    }
    if (msg.t === 'cmd') {
      let { c, why } = await this.check(msg.jwt), id = short(msg.id, 80) ? msg.id : c?.jti;
      if (c && !Array.isArray(c.ops)) why = "That change wasn't signed with this session's write key";
      if (why) return id && this.say({ t: 'nack', id, why }, peer);
      return this.on.command(peer, { id: c.jti, ops: c.ops });
    }
    if (msg.t === 'sync') return this.often(known, 'sync', 2000) || this.say({ t: 'full', v: this.v, song: this.on.snapshot() }, peer);
    // Media goes only if this song uses it, once in a while for each.
    if (msg.t === 'media?' && short(msg.id, 80) && this.on.mediaIds().has(msg.id) && !this.often(known, 'media:' + msg.id, 10000)) {
      let blob = await this.on.media(msg.id);
      if (!blob || !this.net) return;
      let data = new Uint8Array(await blob.arrayBuffer());
      this.outbox = this.outbox.then(async () => {
        let meta = await this.seal({ t: 'media', id: msg.id, type: blob.type, hash: await hash(data) }, peer);
        this.net?.sendMedia(data, peer, meta);
      }).catch(err => console.error('Session', err));
    }
  }

  // Master: tells every peer what changed, and which commands it was.
  broadcast(ops, acks = []) {
    if (this.role !== 'master' || (!ops.length && !acks.length)) return;
    this.v++;
    if (this.peers.size) this.say({ t: 'up', v: this.v, ops, acks });
  }

  // Master: a new write key. The old edit link stops working, and those who joined with it can only listen from now on.
  async rekey() {
    if (this.role !== 'master') return;
    this.keys.write = random(32);
    this.checker = await writeKey(this.keys.write, 'verify');
    this.keep();
    for (let p of this.peers.values()) p.rw = false;
    for (let x of this.people) if (x.id !== 'host') x.rw = false;
    this.say({ t: 'rekey' });
    this.tellPeople();
    this.on.changed();
  }

  /* Voice chat */

  // Who a peer id is in the people list: the master is 'host' there.
  person(peer) {
    let id = this.role === 'peer' && peer === this.host_ ? 'host' : peer;
    return this.people.find(x => x.id === id) || null;
  }

  // Whether this page may play that peer's voice: voice is on, and the master's list says they may speak.
  audible(peer) { return this.voice.on && !!this.person(peer)?.speak; }

  // Whether this page may speak.
  get mayspeak() { return this.voice.on && (this.role === 'master' || !!this.people.find(x => x.id === this.me)?.speak); }

  hearVoices() {
    this.net.r.onPeerStream((stream, peer) => {
      this.streams.set(peer, stream);
      this.on.voices?.();
    });
  }

  dropStream(peer) {
    if (!this.streams.delete(peer)) return;
    this.on.voices?.();
  }

  // Sends this page's microphone to one peer (one who just came), or everyone.
  sendMic(peer) {
    if (!this.mic || !this.net) return;
    try { this.net.r.addStream(this.mic, peer ?? null); } catch (err) { console.warn('Voice', err); }
  }

  // Turns this page's microphone on or off. On asks the browser for it, so it may be refused.
  async setMic(on) {
    if (on && !this.mayspeak) throw new Error(this.voice.on ? "The host hasn't let you speak" : 'This session has no voice chat');
    if (!!this.mic === !!on) return;
    if (on) {
      let stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (this.mic || !this.net) return stream.getTracks().forEach(t => t.stop());
      this.mic = stream;
      this.sendMic();
    } else {
      let stream = this.mic;
      this.mic = null;
      try { this.net?.r.removeStream(stream); } catch (err) { console.warn('Voice', err); }
      stream.getTracks().forEach(t => t.stop());
    }
    if (this.role === 'master') {
      let me = this.people.find(x => x.id === 'host');
      if (me) me.mic = !!this.mic;
      this.tellPeople();
    } else if (this.host_) this.net.send({ t: 'mic', on: !!this.mic }, this.host_);
    this.on.voices?.();
    this.on.changed();
  }

  // Master: lets someone speak, or mutes them. Every page stops playing a muted person, and theirs turns its microphone off.
  setSpeak(peer, allow) {
    let x = this.role === 'master' && this.people.find(x => x.id === peer && x.id !== 'host');
    if (!x) return false;
    x.speak = !!allow;
    if (!allow) x.mic = false;
    this.tellPeople();
    this.on.voices?.();
    this.on.changed();
    return true;
  }

  // Master: takes someone out of the session. They're told, and nothing more from them is listened to, though with a
  // link they could come back from a new page: a new edit link keeps them from editing.
  async kick(peer) {
    if (this.role !== 'master' || !this.peers.has(peer)) return false;
    this.banned.add(peer);
    await this.say({ t: 'kick' }, peer);
    this.peers.delete(peer);
    this.people = this.people.filter(x => x.id !== peer);
    this.dropStream(peer);
    setTimeout(() => { try { this.net?.r.getPeers?.()[peer]?.close(); } catch {} }, 500);
    this.tellPeople();
    this.on.changed();
    return true;
  }

  // Joins a session as a peer.
  // name: what the others see next to this peer's selection.
  async join(link, name) {
    this.name = name;
    let parts = parseLink(link);
    if (!parts) throw new Error("That isn't a link to a Sin session");
    if (parts.pub.length < 80) throw new Error('That link is from an older Sin: ask the host for a new one');
    try { this.verifier = await crypto.subtle.importKey('raw', unb64(parts.pub), ECDSA, false, ['verify']); } catch {
      throw new Error("That isn't a link to a Sin session");
    }
    this.parts = parts;
    this.signer = parts.write ? await writeKey(parts.write, 'sign') : null;
    this.rw = !!this.signer;
    this.role = 'peer';
    this.status = 'looking';
    this.on.changed();
    this.net = await enter(parts.room, parts.pass);
    let { net } = this;
    net.r.onPeerJoin(peer => this.sendMic(peer));
    this.hearVoices();
    net.r.onPeerLeave(peer => {
      this.dropStream(peer);
      if (peer !== this.host_) return;
      this.host_ = null;
      if (this.status === 'joined') this.status = 'looking';
      this.on.changed();
    });
    // Only what the master signed is listened to: anything else, from anyone, is dropped.
    this.listen(async (m, peer) => {
      let msg = await this.opened(m, peer);
      if (msg) return this.peer(msg, peer);
    });
    net.hearMedia(async (data, peer, meta) => {
      let msg = await this.opened(meta, peer, false);
      if (msg?.t !== 'media' || !short(msg.id, 80) || (await hash(data)) !== msg.hash) return;
      this.on.mediaIn(msg.id, new Blob([data], { type: short(msg.type, 100) ? msg.type : '' }));
    });
  }

  async peer(msg, peer) {
    if (msg.t === 'hi') {
      this.host_ = peer;
      let proof = this.signer && (await jwt(this.signer, { sub: 'hello', aud: this.parts.room, peer: this.net.selfId, iat: Math.floor(Date.now() / 1000) }));
      return this.net.send({ t: 'hello', name: this.name, ...(proof ? { proof } : {}) }, peer);
    }
    if (peer !== this.host_) return;
    if (msg.t === 'welcome' || msg.t === 'full') {
      this.v = msg.v;
      this.status = 'joined';
      this.on.welcome(msg);
      if (msg.t === 'welcome') {
        if (this.mySel) this.net.send({ t: 'sel', sel: this.mySel }, peer);
        this.clock();
        clearInterval(this.clockTimer);
        this.clockTimer = setInterval(() => this.clock(), 20000);
      }
      return this.on.changed();
    }
    if (msg.t === 'pong' && num(msg.a) && num(msg.m)) {
      let now = Date.now(), rtt = now - msg.a;
      (this.samples ||= []).push({ rtt, offset: msg.m + rtt / 2 - now });
      this.offset = this.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;
      return;
    }
    if (msg.t === 'people' && Array.isArray(msg.list)) {
      this.people = msg.list;
      if (msg.voice && typeof msg.voice === 'object') this.voice = { on: !!msg.voice.on, all: msg.voice.all !== false };
      // Muted by the host (or no voice chat after all): the microphone goes off
      if (this.mic && !this.mayspeak) {
        this.setMic(false).catch(err => console.warn('Voice', err));
        this.on.muted?.();
      }
      this.on.voices?.();
      return this.on.people?.(msg.list);
    }
    if (msg.t === 'tp' && num(msg.at) && num(msg.when)) return this.on.transport(msg);
    if (msg.t === 'up') {
      if (msg.v !== this.v + 1) return this.net.send({ t: 'sync' }, peer); // Missed something: ask for all of it
      this.v = msg.v;
      return this.on.update(msg);
    }
    if (msg.t === 'nack') return this.on.refused(msg);
    if (msg.t === 'rekey' && this.rw) {
      this.rw = false;
      this.signer = null;
      this.on.rekeyed?.();
      return this.on.changed();
    }
    if (msg.t === 'end' || msg.t === 'kick') {
      this.status = 'ended';
      return this.on.ended(msg.t);
    }
  }

  // Peer: a command for the master, signed with the write key. False if there's no master to send it to.
  send({ id, ops }) {
    if (this.role !== 'peer' || !this.host_) return false;
    let to = this.host_;
    this.outbox = this.outbox.then(async () => {
      let token = this.signer ? await jwt(this.signer, { jti: id, aud: this.parts.room, iat: Math.floor(this.now() / 1000), ops }) : null;
      // Without the key there's nothing to sign with: the master will turn it down, and say so.
      this.net?.send({ t: 'cmd', id, ...(token ? { jwt: token } : {}) }, to);
    }).catch(err => console.error('Session', err));
    return true;
  }

  askMedia(id) {
    if (this.role === 'peer' && this.host_) this.net.send({ t: 'media?', id }, this.host_);
  }

  get count() { return this.peers.size; }
  get editors() { return [...this.peers.values()].filter(p => p.rw).length; }

  // Lets go of the connection, and nothing else: a master reloaded carries on hosting.
  disconnect() {
    clearInterval(this.clockTimer);
    this.mic?.getTracks().forEach(t => t.stop());
    this.mic = null;
    this.streams.clear();
    this.on.voices?.();
    clearTimeout(this.peopleTimer);
    let r = this.net?.r;
    this.net = null;
    r?.leave();
  }

  async leave() {
    if (this.role === 'master') {
      try { store.setItem(KEPT, ''); store.setItem(SEEN, ''); } catch (err) { console.warn('Not saved', err); }
      if (this.peers.size) await this.say({ t: 'end' });
    }
    this.status = 'off';
    this.disconnect();
  }
}

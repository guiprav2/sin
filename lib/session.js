// Live sessions: several people on one song, peer to peer (WebRTC, through Trystero).
//
// One page is the master: it hosts the session and holds the song. Everyone else is a peer, and joins with a link:
//   app.html#join=<room>.<password>.<fingerprint>       read-only
//   app.html#join=<room>.<password>.<fingerprint>.<key> read/write
// A peer never changes the song itself. Each change it makes (an edit, an undo, a harness operation) goes to the master
// as a command: a JWT whose payload is { jti: the command's id, aud: the room, iat, ops } (see lib/ops.js). The master
// applies it only if it's signed with the session's write key, and after every change to the song, whoever made it,
// sends all peers { t: 'up', v, ops, acks }: what changed, and which commands that was. Peers play sound on their own.
//
// Two keys, both made by the master when it starts the session:
//   - The write key (HMAC-SHA256, so commands are HS256 JWTs) is only in the read/write link. It never goes over the
//     wire: a peer shows it has it by signing with it. A read-only link has nothing to sign with, so whatever a peer
//     claims, the master only applies commands it can check against the key.
//   - The master's own key pair (ECDSA P-256) proves which peer is the master: the links hold its fingerprint, and the
//     master signs a challenge from each peer. So nobody else in the room can pass themselves off as the master to
//     feed peers a song, or to collect their commands.
import { store } from './tour/mode.js';

let TRYSTERO = 'https://cdn.jsdelivr.net/npm/trystero@0.24.0/+esm'; // Pinned: 0.25 changed makeAction() to return an object.
let APP_ID = 'sin-music-sessions';
let KEPT = 'sin.session'; // The session this browser hosts, so a reload carries on hosting it

let b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
let unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), c => c.charCodeAt(0));
let random = n => b64(crypto.getRandomValues(new Uint8Array(n)));
let text = s => new TextEncoder().encode(s);
let fingerprint = async raw => b64(await crypto.subtle.digest('SHA-256', raw)).slice(0, 22);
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
  if (typeof token !== 'string') return null;
  let [head, payload, sig, more] = token.split('.');
  if (more !== undefined || !sig) return null;
  try {
    if (JSON.parse(new TextDecoder().decode(unb64(head))).alg !== 'HS256') return null;
    if (!(await crypto.subtle.verify('HMAC', key, unb64(sig), text(head + '.' + payload)))) return null;
    return JSON.parse(new TextDecoder().decode(unb64(payload)));
  } catch { return null; }
}

// The join link's parts, or null.
export function parseLink(link) {
  let m = /join=([\w-]+)\.([\w-]+)\.([\w-]+)(?:\.([\w-]+))?/.exec(String(link || ''));
  return m && { room: m[1], pass: m[2], fp: m[3], write: m[4] || null };
}

export let hosted = () => { try { return JSON.parse(store.getItem(KEPT)); } catch { return null; } };

async function enter(roomId, pass) {
  let { joinRoom, selfId } = await import(TRYSTERO);
  let r = joinRoom({ appId: APP_ID, password: pass }, roomId);
  let [send, hear] = r.makeAction('sin');
  let [sendMedia, hearMedia] = r.makeAction('media');
  return { r, send, hear, sendMedia, hearMedia, selfId };
}

// Besides the song, everyone sees what the others have selected, each in their own color, and playback is shared:
// { t: 'tp', op: play|stop|seek|beat, at: ticks, when: the master's clock, by }. A peer's playback commands are signed
// like its edits; the master's clock is the one everyone goes by (see now()), and while it plays it sends a beat now
// and then, so pages that drifted catch up.
//
// on: { changed(), welcome({ v, song }), update(msg), refused({ id, why }), command(peerId, { id, ops }), snapshot(),
//       media(id) -> Blob, mediaIn(id, blob), ended(), people(list), transport(tp) }
// What peers can do to playback: play, pause or stop, move the playhead, press (on) and let go of (off) a key, try a
// chord. And what else those can say: the key's track, pitch and velocity; the chord, and the stretch it plays.
let PEER_OPS = ['play', 'stop', 'seek', 'on', 'off', 'try'];
let EXTRA = ['track', 'p', 'v', 'chord', 'len', 'style', 'from', 'end'];
let COLORS = ['#ff5fd2', '#4fc8ff', '#8cff5a', '#ffab4a', '#b294ff', '#ff6464', '#3cf0c0', '#ffe14a'];
export class Session {
  role = null; // master or peer
  status = 'off'; // master: hosting. peer: looking (for the master), joined, or ended
  rw = false; // Whether this peer can edit: it has the write key
  peers = new Map(); // On the master: peerId -> { rw: it has shown it has the write key }
  people = []; // Everyone in the session: { id, label, color, rw, sel: { notes, sections, track } }. 'host' is the master
  offset = 0; // A peer's estimate of how far the master's clock is ahead of its own, in ms
  guests = 0;
  seen = new Set(); // On the master: command ids already applied, so none is applied twice
  v = 0;
  // Messages are handled one at a time, in the order they came, though checking signatures takes a moment.
  inbox = Promise.resolve();
  outbox = Promise.resolve();

  constructor(on) { this.on = on; }

  links() {
    if (this.role !== 'master') return null;
    let base = location.origin + location.pathname + location.search + '#join=' + [this.keys.room, this.keys.pass, this.keys.fp].join('.');
    return { edit: base + '.' + this.keys.write, view: base };
  }

  listen(fn) {
    this.net.hear((msg, peer) => {
      this.inbox = this.inbox.then(() => (msg && typeof msg === 'object' ? fn(msg, peer) : null)).catch(err => console.error('Session', err));
    });
  }

  // Hosts a new session, or the one this browser was hosting before it was reloaded.
  async host(again = hosted()) {
    let keys = again;
    if (!keys?.write) {
      let pair = await crypto.subtle.generateKey(ECDSA, true, ['sign', 'verify']);
      let pub = await crypto.subtle.exportKey('raw', pair.publicKey);
      keys = { room: random(12), pass: random(16), write: random(32), pub: b64(pub), fp: await fingerprint(pub), key: await crypto.subtle.exportKey('jwk', pair.privateKey) };
    }
    this.signer = await crypto.subtle.importKey('jwk', keys.key, ECDSA, false, ['sign']);
    this.checker = await writeKey(keys.write, 'verify');
    this.keys = keys;
    try { store.setItem(KEPT, JSON.stringify(keys)); } catch (err) { console.warn('Not saved', err); }
    this.role = 'master';
    this.status = 'hosting';
    this.net = await enter(keys.room, keys.pass);
    this.listen((msg, peer) => this.master(msg, peer));
    this.net.r.onPeerLeave(peer => {
      this.peers.delete(peer);
      this.people = this.people.filter(x => x.id !== peer);
      this.tellPeople();
      this.on.changed();
    });
    this.people = [{ id: 'host', label: 'Host', color: COLORS[0], rw: true, sel: this.mySel || null }];
    this.tellPeople();
    this.on.changed();
  }

  get me() { return this.role === 'master' ? 'host' : this.net?.selfId; }

  // The master's clock: what the times in playback messages go by.
  now() { return Date.now() + (this.role === 'peer' ? this.offset : 0); }

  // Master: sends everyone the list of who's here, a moment after it changes.
  tellPeople() {
    this.on.people?.(this.people);
    if (this.peopleTimer) return;
    this.peopleTimer = setTimeout(() => {
      this.peopleTimer = null;
      let to = [...this.peers.keys()];
      if (to.length && this.net) this.net.send({ t: 'people', list: this.people }, to);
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
      let to = [...this.peers.keys()];
      if (to.length) this.net.send({ t: 'tp', ...tp }, to);
      return true;
    }
    if (!this.signer || !this.host_) return false;
    let to = this.host_;
    this.outbox = this.outbox.then(async () => {
      let token = await jwt(this.signer, { jti: 'tp-' + random(12), aud: this.parts.room, iat: Math.floor(Date.now() / 1000), transport: tp });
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

  async master(msg, peer) {
    let { net, keys } = this, known = this.peers.get(peer);
    if (msg.t === 'who' && typeof msg.nonce === 'string') {
      let sig = await crypto.subtle.sign(SIGN, this.signer, text(msg.nonce + '|' + peer));
      return net.send({ t: 'master', pub: keys.pub, sig: b64(sig) }, peer);
    }
    if (msg.t === 'hello') {
      let proof = await verified(this.checker, msg.proof), rw = proof?.sub === 'hello' && proof.aud === keys.room && proof.peer === peer;
      this.peers.set(peer, { rw });
      net.send({ t: 'welcome', v: this.v, song: this.on.snapshot() }, peer);
      if (!this.people.some(x => x.id === peer)) {
        let n = ++this.guests, name = typeof msg.name === 'string' ? msg.name.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
        this.people.push({ id: peer, label: name || 'Guest ' + n, color: COLORS[n % COLORS.length], rw, sel: null });
      }
      this.tellPeople();
      return this.on.changed();
    }
    if (!known) return;
    if (msg.t === 'ping' && typeof msg.a === 'number') return net.send({ t: 'pong', a: msg.a, m: Date.now() }, peer);
    if (msg.t === 'sel') {
      let x = this.people.find(x => x.id === peer);
      if (x && msg.sel && typeof msg.sel === 'object') {
        let { notes, sections, track } = msg.sel;
        x.sel = { notes: Array.isArray(notes) ? notes.slice(0, 2000) : [], sections: Array.isArray(sections) ? sections.slice(0, 200) : [], track: track ?? null };
        this.tellPeople();
      }
      return;
    }
    if (msg.t === 'tp') {
      let c = await verified(this.checker, msg.jwt), tp = c?.transport;
      if (!c || c.aud !== keys.room || !tp || this.seen.has(c.jti) || !PEER_OPS.includes(tp.op) || typeof tp.at !== 'number' || typeof tp.when !== 'number') return;
      this.seen.add(c.jti);
      let extra = Object.fromEntries(Object.entries(tp).filter(([k]) => EXTRA.includes(k)));
      tp = { ...extra, op: tp.op, at: tp.at, when: tp.when, by: peer };
      this.on.transport(tp);
      return net.send({ t: 'tp', ...tp }, [...this.peers.keys()].filter(x => x !== peer));
    }
    if (msg.t === 'cmd') {
      let c = await verified(this.checker, msg.jwt);
      let id = typeof msg.id === 'string' ? msg.id : c?.jti;
      if (!c || c.aud !== keys.room || typeof c.jti !== 'string' || !Array.isArray(c.ops)) return id && net.send({ t: 'nack', id, why: "That change wasn't signed with this session's write key" }, peer);
      if (this.seen.has(c.jti)) return id && net.send({ t: 'nack', id, why: 'That change was sent before' }, peer);
      this.seen.add(c.jti);
      return this.on.command(peer, { id: c.jti, ops: c.ops });
    }
    if (msg.t === 'sync') return net.send({ t: 'full', v: this.v, song: this.on.snapshot() }, peer);
    if (msg.t === 'media?' && msg.id) {
      let blob = await this.on.media(msg.id);
      if (blob) net.sendMedia(new Uint8Array(await blob.arrayBuffer()), peer, { id: msg.id, type: blob.type });
    }
  }

  // Master: tells every peer what changed, and which commands it was.
  broadcast(ops, acks = []) {
    if (this.role !== 'master' || (!ops.length && !acks.length)) return;
    this.v++;
    let to = [...this.peers.keys()];
    if (to.length) this.net.send({ t: 'up', v: this.v, ops, acks }, to);
  }

  // Joins a session as a peer.
  // name: what the others see next to this peer's selection.
  async join(link, name) {
    this.name = name;
    let parts = parseLink(link);
    if (!parts) throw new Error("That isn't a link to a Sin session");
    this.parts = parts;
    this.signer = parts.write ? await writeKey(parts.write, 'sign') : null;
    this.rw = !!this.signer;
    this.role = 'peer';
    this.status = 'looking';
    this.nonces = new Map();
    this.on.changed();
    this.net = await enter(parts.room, parts.pass);
    let { net } = this;
    net.r.onPeerJoin(peer => {
      let nonce = random(16);
      this.nonces.set(peer, nonce);
      net.send({ t: 'who', nonce }, peer);
    });
    net.r.onPeerLeave(peer => {
      if (peer !== this.host_) return;
      this.host_ = null;
      if (this.status === 'joined') this.status = 'looking';
      this.on.changed();
    });
    this.listen((msg, peer) => this.peer(msg, peer));
    net.hearMedia((data, peer, meta) => {
      if (peer === this.host_ && meta?.id) this.on.mediaIn(meta.id, new Blob([data], { type: meta.type || '' }));
    });
  }

  async peer(msg, peer) {
    if (msg.t === 'master') {
      let nonce = this.nonces.get(peer);
      if (!nonce || typeof msg.pub !== 'string' || typeof msg.sig !== 'string') return;
      let raw = unb64(msg.pub);
      if ((await fingerprint(raw)) !== this.parts.fp) return;
      let key = await crypto.subtle.importKey('raw', raw, ECDSA, false, ['verify']);
      if (!(await crypto.subtle.verify(SIGN, key, unb64(msg.sig), text(nonce + '|' + this.net.selfId)))) return;
      this.host_ = peer;
      let proof = this.signer && (await jwt(this.signer, { sub: 'hello', aud: this.parts.room, peer: this.net.selfId, iat: Math.floor(Date.now() / 1000) }));
      return this.net.send({ t: 'hello', name: this.name, ...(proof ? { proof } : {}) }, peer);
    }
    if (peer !== this.host_) return; // Only the proven master is listened to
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
    if (msg.t === 'pong' && typeof msg.a === 'number' && typeof msg.m === 'number') {
      let now = Date.now(), rtt = now - msg.a;
      (this.samples ||= []).push({ rtt, offset: msg.m + rtt / 2 - now });
      this.offset = this.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;
      return;
    }
    if (msg.t === 'people' && Array.isArray(msg.list)) {
      this.people = msg.list;
      return this.on.people?.(msg.list);
    }
    if (msg.t === 'tp' && typeof msg.at === 'number' && typeof msg.when === 'number') return this.on.transport(msg);
    if (msg.t === 'up') {
      if (msg.v !== this.v + 1) return this.net.send({ t: 'sync' }, peer); // Missed something: ask for all of it
      this.v = msg.v;
      return this.on.update(msg);
    }
    if (msg.t === 'nack') return this.on.refused(msg);
    if (msg.t === 'end') {
      this.status = 'ended';
      return this.on.ended();
    }
  }

  // Peer: a command for the master, signed with the write key. False if there's no master to send it to.
  send({ id, ops }) {
    if (this.role !== 'peer' || !this.host_) return false;
    let to = this.host_;
    this.outbox = this.outbox.then(async () => {
      let token = this.signer ? await jwt(this.signer, { jti: id, aud: this.parts.room, iat: Math.floor(Date.now() / 1000), ops }) : null;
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
    clearTimeout(this.peopleTimer);
    let r = this.net?.r;
    this.net = null;
    r?.leave();
  }

  async leave() {
    if (this.role === 'master') {
      try { store.setItem(KEPT, ''); } catch (err) { console.warn('Not saved', err); }
      if (this.peers.size) await this.net.send({ t: 'end' }, [...this.peers.keys()]).catch(() => {});
    }
    this.status = 'off';
    this.disconnect();
  }
}

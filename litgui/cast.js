'use strict';

/**
 * How loud a Google Cast speaker is, from the speaker itself: Volumio lists the speakers but often not their volume, and
 * refuses to change it for some (speakers.js).
 *
 * Where they are: mDNS, "_googlecast._tcp". A speaker's name there is its id at Volumio. Then one short TLS connection per
 * question. Apart from opening and closing the channel only these are ever sent: GET_STATUS to the speaker, and to a group for
 * how loud each of its speakers is; GET_APP_AVAILABILITY, whether it can play; GET_STATUS to the player for music that is open
 * on it, whether it plays; SET_VOLUME. So nothing here can start, stop or
 * change what a speaker plays.
 *
 * Whether it can play: one that has no player for music any more answers Volumio with an error, and that ends the whole of
 * Volumio (seen on 4.119). So it is asked before Volumio switches it on.
 *
 * Anything at home can answer, so: only ids the caller got from Volumio, only literal private IPv4 addresses, and a limit
 * on the size and time of everything. A speaker that doesn't answer is "silent"; nothing else gets out of here.
 */

const dgram = require('dgram');
const net = require('net');
const os = require('os');
const tls = require('tls');

const SERVICE = '_googlecast._tcp.local';
const GROUP = '224.0.0.251';
const MDNS_PORT = 5353;
const FACES = 4; // network connections of this player that are asked on
const ASK_MS = [0, 700]; // a lost packet is asked for again
const FIND_MS = 2500;
const FIND_AGAIN_MS = 60000; // addresses change
const LOST_AGAIN_MS = 15000; // ... and a speaker is missing or silent
const RECORDS = 200; // in one packet
const QUESTIONS = 4;
const SURE_MS = 5000; // before something is changed the address may be so old
const PLACES = 200; // speakers remembered
const NAMES = 3; // ... of one speaker: each is asked in turn, so a tap would take ever longer

const ANSWER_MS = 3000;
const SET_MS = 3000;
const SET_POLL_MS = 400;
const CAN_TRIES = 2; // a search or a question without an answer is tried once more
const FRAME_BYTES = 65536; // Google's own limit for one message
const ANSWER_BYTES = 262144; // in one connection
const AT_ONCE = 6; // connections
const ON_EVERY_MS = 2500; // a speaker that is on: whenever the open page asks (every 3 s)
const OFF_EVERY_MS = 15000;
const FRESH_MS = 40000; // an older number isn't shown

const CONNECTION = 'urn:x-cast:com.google.cast.tp.connection';
const RECEIVER = 'urn:x-cast:com.google.cast.receiver';
const ZONES = 'urn:x-cast:com.google.cast.multizone';
const MEDIA = 'urn:x-cast:com.google.cast.media';
const PLAYER = 'CC1AD845'; // the speaker's own player for music from anywhere, which Volumio starts
const MORE_MS = 1000; // for what is asked along with the volume
const IDLE_APP = 'E8C28D3C'; // the clock and pictures on a screen that nobody uses

class Silent extends Error {
  constructor() {
    super('silent');
    this.code = 'silent';
  }
}

/** A literal IPv4 address of a home network. */
function isHome(ip) {
  if (typeof ip !== 'string' || !net.isIPv4(ip)) return false;
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

const isGroup = (id) => id.startsWith('Google-Cast-Group-');

/** A speaker announced again gets a "-1" behind its id: the same one. */
const sameId = (id) => id.replace(/(-[0-9a-f]{32})-\d+$/i, '$1');

// -- mDNS --

function question() {
  const labels = SERVICE.split('.').map((l) => Buffer.concat([Buffer.from([l.length]), Buffer.from(l)]));
  return Buffer.concat([Buffer.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]), ...labels, Buffer.from([0, 0, 12, 0, 1])]); // PTR, IN
}

/** A name in a packet: { labels, next }. It can point back to an earlier one. Throws at the end of the packet. */
function nameAt(b, at) {
  const labels = [];
  let next = null;
  for (let steps = 0; steps < 64; steps++) {
    const n = b.readUInt8(at);
    if (n === 0) return { labels, next: next === null ? at + 1 : next };
    if (n >= 192) {
      if (next === null) next = at + 2;
      at = b.readUInt16BE(at) & 0x3fff;
    } else {
      if (n > 63 || at + 1 + n > b.length) break;
      labels.push(b.toString('utf8', at + 1, at + 1 + n));
      at += 1 + n;
    }
  }
  throw new Error('bad name');
}

/** The Cast speakers in an mDNS answer: [{ name, host, port }]; `port` 0: it says goodbye. Throws when it isn't one. */
function speakersIn(b) {
  if (!(b.readUInt16BE(2) & 0x8000)) return [];
  let at = 12;
  if (b.readUInt16BE(4) > QUESTIONS) return []; // an answer has none, or its own
  for (let i = b.readUInt16BE(4); i > 0; i--) at = nameAt(b, at).next + 4;
  const count = b.readUInt16BE(6) + b.readUInt16BE(8) + b.readUInt16BE(10);
  const places = [];
  const hosts = new Map();
  for (let i = 0; i < Math.min(count, RECORDS) && at < b.length; i++) {
    const { labels, next } = nameAt(b, at);
    const type = b.readUInt16BE(next);
    const ttl = b.readUInt32BE(next + 4);
    const data = next + 10;
    at = data + b.readUInt16BE(next + 8);
    if (at > b.length) break;
    if (type === 33 && labels.slice(1).join('.').toLowerCase() === SERVICE) {
      places.push({ name: labels[0], port: ttl ? b.readUInt16BE(data + 4) : 0, target: nameAt(b, data + 6).labels.join('.').toLowerCase() });
    } else if (type === 1 && at - data === 4) {
      const host = labels.join('.').toLowerCase();
      hosts.set(host, (hosts.get(host) || []).concat([...b.subarray(data, at)].join('.')));
    }
  }
  return places.map(({ name, port, target }) => ({ name, port, hosts: hosts.get(target) || [] }));
}

// -- the Cast channel: length, then a protobuf message of six fields --

function field(n, text) {
  const data = Buffer.from(text);
  const size = [];
  for (let v = data.length; ; v >>>= 7) {
    size.push(v > 127 ? (v & 127) | 128 : v);
    if (v < 128) break;
  }
  return Buffer.concat([Buffer.from([(n << 3) | 2, ...size]), data]);
}

function frame(namespace, message, to = 'receiver-0') {
  const body = Buffer.concat([Buffer.from([8, 0]), field(2, 'sender-0'), field(3, to), field(4, namespace), Buffer.from([40, 0]), field(6, JSON.stringify(message))]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(body.length);
  return Buffer.concat([size, body]);
}

/** { namespace, text } of a message. Throws when it isn't one. */
function parse(b) {
  let at = 0;
  const varint = () => {
    for (let v = 0, shift = 0; shift < 35; shift += 7) {
      const x = b.readUInt8(at++);
      v += (x & 127) * 2 ** shift;
      if (x < 128) return v;
    }
    throw new Error('bad number');
  };
  const out = {};
  while (at < b.length) {
    const key = varint();
    if ((key & 7) === 0) varint();
    else if ((key & 7) === 2) {
      const end = varint() + at;
      if (end > b.length) throw new Error('cut off');
      if (key >> 3 === 4) out.namespace = b.toString('utf8', at, end);
      if (key >> 3 === 6) out.text = b.toString('utf8', at, end);
      at = end;
    } else throw new Error('bad field');
  }
  return out;
}

/** A group's own number isn't its speakers': one said 15 while a speaker in it was at 44. So: the loudest of them. */
function loudest(status) {
  const devices = status && Array.isArray(status.devices) ? status.devices.slice(0, 100) : [];
  const levels = devices.map(levelOf);
  if (!levels.length || levels.some((l) => l.volume === null)) return null;
  return { volume: Math.max(...levels.map((l) => l.volume)), muted: levels.every((l) => l.muted) };
}

/**
 * { volume, muted, fixed, used, app } of a RECEIVER_STATUS; `volume` null: it doesn't say. `used`: something is open on it.
 * `app`: that is only the player that Volumio starts too, and this is its address on the speaker.
 */
function levelOf(status) {
  const v = (status && typeof status === 'object' && status.volume) || {};
  const apps = status && Array.isArray(status.applications) ? status.applications : [];
  const known = Number.isFinite(v.level) && v.level >= 0 && v.level <= 1;
  const open = apps.filter((a) => !!a && a.isIdleScreen !== true && a.appId !== IDLE_APP);
  const [{ appId, transportId } = {}] = open;
  return {
    volume: known ? Math.round(v.level * 100) : null, muted: v.muted === true, fixed: v.controlType === 'fixed', used: open.length > 0,
    app: open.length === 1 && appId === PLAYER && typeof transportId === 'string' && transportId.length <= 100 ? transportId : null
  };
}

/**
 * After Off, Volumio leaves its player open on the speaker for a while, with nothing in it: nobody is using that. True only
 * when it says so clearly; paused is used.
 */
const isEmpty = (status) => Array.isArray(status) && status.every((m) => !!m && m.playerState === 'IDLE' && !m.extendedStatus && !m.loadingItemId);

/** One connection. ask(message, ms) resolves the next status after it; rejects with Silent. close() always. */
class Talk {
  constructor({ host, port }) {
    this.over = false;
    this.more = new Map(); // what was asked along with it -> { asked, tell(answer) }
    this.waits = null;
    this.asked = 0;
    this.pieces = []; // joined only when they are enough for what comes next
    this.have = 0;
    this.need = 4;
    this.size = 0;
    // A speaker's certificate is its own, so it proves nothing; what is said here is no secret.
    this.socket = tls.connect({ host, port, rejectUnauthorized: false });
    this.socket.on('error', () => this.close());
    this.socket.on('close', () => this.close());
    this.socket.on('data', (d) => {
      try {
        this._take(d);
      } catch (e) {
        this.close();
      }
    });
    this.socket.write(frame(CONNECTION, { type: 'CONNECT' }));
  }

  _take(d) {
    this.size += d.length;
    if (this.size > ANSWER_BYTES) throw new Error('too much');
    this.pieces.push(d);
    this.have += d.length;
    if (this.have < this.need) return;
    let rest = Buffer.concat(this.pieces);
    this.need = 4;
    while (rest.length >= 4 && !this.over) {
      const n = rest.readUInt32BE(0);
      if (n > FRAME_BYTES) throw new Error('too long');
      if (rest.length < 4 + n) {
        this.need = 4 + n;
        break;
      }
      this._message(rest.subarray(4, 4 + n));
      rest = rest.subarray(4 + n);
    }
    this.pieces = [rest];
    this.have = rest.length;
  }

  _message(b) {
    const { namespace, text } = parse(b);
    if (namespace !== RECEIVER && namespace !== ZONES && namespace !== MEDIA) return;
    const message = JSON.parse(text);
    if (namespace === MEDIA) {
      if (message && message.type === 'MEDIA_STATUS') this._tell('empty', isEmpty(message.status), message.requestId || 0);
      return;
    }
    if (namespace === ZONES) {
      if (message && message.type === 'MULTIZONE_STATUS') this._tell('zones', loudest(message.status), message.requestId || 0);
      return;
    }
    const can = message && message.availability && message.availability[PLAYER];
    if (typeof can === 'string') this._tell('can', can === 'APP_AVAILABLE' ? true : can === 'APP_UNAVAILABLE' ? false : null, message.requestId || 0);
    if (message && message.type === 'RECEIVER_STATUS' && this.waits) this.waits(levelOf(message.status));
  }

  /** `asked`: the number of the question it answers. */
  _tell(what, answer, asked) {
    const m = this.more.get(what);
    if (m && (asked === undefined || asked === m.asked)) m.tell(answer);
  }

  /** Asks along with something else. Resolves its answer, or null after `ms`, or when the connection ends. */
  also(what, ms, to) {
    if (this.over) return Promise.resolve(null);
    return new Promise((resolve) => {
      const timer = setTimeout(() => this._tell(what, null), ms);
      this.asked += 1;
      this.more.set(what, { asked: this.asked, tell: (answer) => { clearTimeout(timer); this.more.delete(what); resolve(answer); } });
      if (what === 'empty') {
        this.socket.write(frame(CONNECTION, { type: 'CONNECT' }, to));
        this.socket.write(frame(MEDIA, { type: 'GET_STATUS', requestId: this.asked }, to));
      } else this.socket.write(what === 'zones' ? frame(ZONES, { type: 'GET_STATUS', requestId: this.asked }) : frame(RECEIVER, { type: 'GET_APP_AVAILABILITY', appId: [PLAYER], requestId: this.asked }));
    });
  }

  ask(message, ms) {
    return new Promise((resolve, reject) => {
      if (this.over) return reject(new Silent());
      const timer = setTimeout(() => this.waits(null), ms);
      this.waits = (level) => {
        clearTimeout(timer);
        this.waits = null;
        if (level) resolve(level);
        else reject(new Silent());
      };
      this.asked += 1;
      this.socket.write(frame(RECEIVER, Object.assign({ requestId: this.asked }, message)));
    });
  }

  close() {
    if (!this.over) {
      this.over = true;
      if (!this.socket.destroyed && !this.socket.connecting) this.socket.write(frame(CONNECTION, { type: 'CLOSE' }));
      this.socket.destroySoon();
      setTimeout(() => this.socket.destroy(), 500).unref(); // one that doesn't take the goodbye
    }
    if (this.waits) this.waits(null);
    [...this.more.keys()].forEach((what) => this._tell(what, null));
  }
}

class Cast {
  /** `log(text)`. The rest is for tests. */
  constructor({ log, now, isHome: home, group, port, bind, faces } = {}) {
    this.log = log || (() => {});
    this.now = now || Date.now;
    this.home = home || isHome;
    this.group = group || GROUP;
    this.port = port || MDNS_PORT;
    this.bind = bind === undefined ? this.port : bind;
    this.faces = faces || (() => [].concat(...Object.values(os.networkInterfaces())).filter((i) => i && !i.internal && isHome(i.address)).map((i) => i.address));
    this.places = new Map(); // the name it announces -> { host, port, at }
    this.levels = new Map(); // id -> { at, volume, muted, fixed }
    this.tried = new Map(); // id -> when it was asked last
    this.reading = new Map(); // id -> the promise of a question under way
    this.talks = new Set();
    this.queue = []; // waiting for a free connection
    this.free = AT_ONCE;
    this.finding = null; // the promise of the search for all
    this.searches = new Set(); // how to end each one under way
    this.found = -Infinity; // when it was looked for last
    this.stopped = false;
  }

  /** { volume, muted, fixed } as the speaker said lately, or null. */
  get(id) {
    const l = this.levels.get(id);
    const age = l ? this.now() - l.at : Infinity;
    return age >= 0 && age < FRESH_MS ? l : null;
  }

  /** The open page asks: reads what is due. `ids`: id -> is it on? Resolves when that is done; never rejects. */
  async look(ids) {
    if (this.stopped || !ids.size) return;
    const passed = (at) => at === undefined || this.now() - at < 0 || this.now() - at;
    const due = (at, ms) => passed(at) === true || passed(at) >= ms;
    [this.levels, this.tried].forEach((m) => m.forEach((v, id) => { if (!ids.has(id)) m.delete(id); }));
    const read = (id) => {
      if (!due(this.tried.get(id), ids.get(id) ? ON_EVERY_MS : OFF_EVERY_MS)) return this.reading.get(id);
      return this._read(id);
    };
    const there = new Set([...this.places.keys()].map(sameId));
    const lost = [...ids.keys()].some((id) => !there.has(id) || (this.tried.has(id) && !this.get(id)));
    const reads = [...ids.keys()].filter((id) => there.has(id)).map(read);
    if (this.finding || due(this.found, lost ? LOST_AGAIN_MS : FIND_AGAIN_MS)) {
      if (!this.finding) {
        this.found = this.now();
        this.finding = this._find(ids).then(() => { this.finding = null; });
      }
      reads.push(this.finding.then(() => Promise.all([...ids.keys()].filter((id) => this._at(id).length).map(read))));
    }
    await Promise.all(reads);
  }

  /** Where a speaker is, under any of its names. `sure`: only what was said just now. */
  _at(id, sure) {
    const young = (at) => this.now() - at >= 0 && this.now() - at < SURE_MS;
    return [...this.places].filter(([name, p]) => sameId(name) === id && (!sure || young(p.at))).map(([name, at]) => Object.assign({ name }, at));
  }

  /** Asks the network who is there; until every speaker of `ids` has answered, or FIND_MS. `exact`: under that very name. */
  _find(ids, exact = false) {
    const sockets = [];
    const timers = [];
    const missing = new Set(ids.keys());
    let end;
    const done = new Promise((resolve) => {
      end = () => {
        timers.forEach(clearTimeout);
        sockets.forEach((s) => { try { s.close(); } catch (e) { /* closed already */ } });
        this.searches.delete(end);
        resolve();
      };
    });
    this.searches.add(end);
    timers.push(setTimeout(end, FIND_MS));
    const listen = (face) => {
      const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      sockets.push(socket);
      socket.on('error', (e) => this._once('cast: can\'t ask the network: ' + e.message));
      socket.on('message', (b, from) => {
        if (from.port !== this.port || !this.home(from.address)) return;
        this._learn(b, from.address, ids).forEach((name) => missing.delete(exact ? name : sameId(name)));
        if (!missing.size) end();
      });
      socket.bind(this.bind, () => {
        try {
          if (this.group === GROUP) {
            socket.addMembership(this.group, face);
            socket.setMulticastInterface(face);
            socket.setMulticastTTL(255);
          }
          const ask = () => socket.send(question(), this.port, this.group, () => {});
          ASK_MS.forEach((ms) => (ms ? timers.push(setTimeout(ask, ms)) : ask()));
        } catch (e) {
          this._once('cast: can\'t ask the network: ' + e.message);
        }
      });
    };
    try {
      this.faces().slice(0, FACES).forEach(listen);
    } catch (e) {
      this._once('cast: can\'t ask the network: ' + e.message);
    }
    return done;
  }

  _once(text) {
    if (this.said !== text) this.log(text);
    this.said = text;
  }

  /** Takes what a packet says about the speakers in `ids`; the names it was about. A speaker tells only its own address: another one's isn't taken. */
  _learn(packet, from, ids) {
    let speakers = [];
    try {
      speakers = speakersIn(packet);
    } catch (e) {
      return []; // not for us, or broken
    }
    return speakers.filter(({ name }) => ids.has(name) || ids.has(sameId(name))).map(({ name, port, hosts }) => {
      const host = hosts.includes(from) && this.home(from) ? from : null;
      if (!port) this.places.delete(name);
      else if (host && (port === 8009 || port > 1023) && name.length <= 200) {
        this.places.delete(name);
        this.places.set(name, { host, port, at: this.now() }); // the latest is the last
        const same = [...this.places.keys()].filter((n) => sameId(n) === sameId(name));
        if (same.length > NAMES) this.places.delete(same.find((n) => !ids.has(n)));
        if (this.places.size > PLACES) this.places.delete(this.places.keys().next().value);
      }
      return host ? name : '';
    });
  }

  /** run(talk, level) with a speaker that has just said how loud it is. Of two places the one announced last is asked first.
   * `tap`: it changes something. It waits for no reading, and goes only to an address the speaker has told just now. */
  async _with(id, run, tap = false) {
    if (tap) {
      if (!this._at(id, true).length) await this._find(new Map([[id, true]]));
    } else if (!this.free) await new Promise((r) => this.queue.push(r));
    else this.free -= 1;
    try {
      for (const at of this._at(id, tap).reverse()) {
        if (this.stopped) break;
        const talk = new Talk(at);
        this.talks.add(talk);
        try {
          const level = await talk.ask({ type: 'GET_STATUS' }, ANSWER_MS).catch(() => null);
          if (level && isGroup(id)) Object.assign(level, { volume: null, muted: false }, await talk.also('zones', MORE_MS));
          if (level && tap && level.app && await talk.also('empty', MORE_MS, level.app)) level.used = false;
          if (level) return await run(talk, level);
        } finally {
          talk.close();
          this.talks.delete(talk);
        }
      }
      throw new Silent();
    } finally {
      if (!tap) {
        const next = this.queue.shift();
        if (next) next();
        else this.free += 1;
      }
    }
  }

  _read(id) {
    if (this.reading.has(id)) return this.reading.get(id);
    this.tried.set(id, this.now());
    const reading = this._with(id, async (talk, level) => { this._keep(id, Object.assign(level, { can: await talk.also('can', MORE_MS) })); }).catch(() => { this.levels.delete(id); }).then(() => { this.reading.delete(id); });
    this.reading.set(id, reading);
    return reading;
  }

  /** How loud it is, read now or by a question under way; null: it doesn't say. */
  read(id) {
    return this._read(id).then(() => this.get(id));
  }

  /**
   * `name`: as Volumio lists it, exactly. Resolves true or false as the speaker says, null when it isn't found or doesn't say.
   * `told(level)`: after a yes, how loud it is, in the same connection; null: it doesn't say.
   */
  async can(name, told) {
    let can = null;
    const here = () => this._at(sameId(name), true).find((at) => at.name === name);
    for (let n = 0; n < CAN_TRIES && can === null && !this.stopped; n++) {
      if (!here()) await this._find(new Set([name]), true);
      const at = here();
      if (!at || this.stopped) continue;
      const talk = new Talk(at);
      this.talks.add(talk);
      try {
        can = await talk.also('can', ANSWER_MS);
        if (can && told) {
          const status = () => talk.ask({ type: 'GET_STATUS' }, ANSWER_MS).catch(() => null);
          let level = await status();
          const { app } = level || {};
          if (app && await talk.also('empty', MORE_MS, app)) { // and the volume once more: it is the last word before On
            level = await status();
            if (level && level.app === app) level.used = false;
          }
          told(level);
        }
      } finally {
        talk.close();
        this.talks.delete(talk);
      }
    }
    return can;
  }

  /** Before something is changed: read now, at an address it has told just now. null: it doesn't say. */
  sure(id) {
    return this._with(id, async (talk, level) => {
      this._keep(id, level);
      return level;
    }, true).catch(() => null);
  }

  _keep(id, level) {
    this.levels.set(id, Object.assign({ at: this.now() }, level));
  }

  /**
   * change(level): what is to be set, { level: 0..1 } or { muted }, null for nothing; it can throw. is(level): is it done?
   * Resolves whether the speaker itself said so. Rejects with Silent when it didn't say how loud it is: then nothing was sent.
   */
  set(id, change, is) {
    return this._with(id, async (talk, before) => {
      const volume = change(before);
      if (!volume) return true;
      let now = before;
      const end = Date.now() + SET_MS;
      let message = { type: 'SET_VOLUME', volume };
      try {
        while (Date.now() < end) {
          now = await talk.ask(message, SET_MS);
          this._keep(id, now);
          if (is(now)) return true;
          message = { type: 'GET_STATUS' };
          await new Promise((r) => setTimeout(r, SET_POLL_MS));
        }
      } catch (e) {
        this.levels.delete(id); // gone after it was told: nobody knows
      }
      return false;
    }, true);
  }

  stop() {
    this.stopped = true;
    this.searches.forEach((end) => end());
    this.talks.forEach((t) => t.close());
  }
}

module.exports = { Cast, isGroup, isHome, sameId };

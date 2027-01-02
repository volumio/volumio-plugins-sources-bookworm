'use strict';

/**
 * Home Assistant devices in LitGUI: the player's side.
 *
 * Home Assistant connects to the player (LitGUI's integration, home_link.py), never the other way round,
 * and keeps all the rules: which devices, which operations, how loud (home_rules.py). This file only
 * passes on "do X on device number Y" from the player's own page and remembers the last list. It has no
 * login for Home Assistant, and nothing in it could be used as one.
 *
 * The connection, JSON messages:
 *   player  {type:"hello", v:1, nonce, id}            id: of the key it has, or null
 *   HA      {type:"hello", v:1, nonce, id, proof}     with a key; {type:"hello", v:1, nonce} asks for one
 *   player  {type:"wait"}                             asked: somebody at home has to press Allow
 *   player  {type:"key", id, key}                     after Allow, once; HA answers with its proof
 *   player  {type:"ok", proof}                        both have the key; only now HA sends names
 *   player  {type:"no", reason}                       and closes
 *   HA      {type:"list", t, boot, items, away} {type:"beat", t, boot} {type:"answer", id, outcome, reason, items, away}
 *   player  {type:"tap", tap}                        from the page at home
 *   player  {type:"away", tap}                       from away; only while Home Assistant says `away: true`
 *   either  {type:"forget"}                           the key is given up on both sides
 * proof = HMAC-SHA256(key, label NUL id NUL the other's nonce NUL own nonce), hex. Each side has its own label,
 * so that a proof can't be sent back as an answer.
 *
 * From away (Volumio's endpoint "litgui-home", away()): the switch is in Home Assistant, off by default, and Home Assistant
 * looks at it again for each tap. Here it only decides whether anything is told or passed on. Whatever comes in that way
 * goes out as "away", so nobody can make a tap from away look like one from home.
 *
 * The key guards against mix-ups (another device at the player's address, a second Home Assistant), not
 * against somebody who controls the player: they can read it, and reach the ticked devices with it.
 */

var crypto = require('crypto');
var fs = require('fs');
var path = require('path');

var PATH = '/api/home/link';
var LABEL_HA = 'litgui-home-ha-v1';
var LABEL_PLAYER = 'litgui-home-player-v1';
var ID_RE = /^[A-Za-z0-9_-]{22}$/;
var PROOF_RE = /^[0-9a-f]{64}$/;
var BOOT_RE = /^[0-9a-f]{8}$/;
var WORD_RE = /^[a-z_]{1,32}$/;

var HELLO_MAX = 4096;           // bytes of a message before the proof
var MESSAGE_MAX = 256 * 1024;   // 20 devices with 40 sources each
var UNPROVEN_MAX = 4;           // connections without a proof at a time ...
var UNPROVEN_EACH = 2;           // ... and of them from one address: a single device can't take all places
var HELLO_MS = 10000;
var ASK_MS = 10 * 60000;        // how long a request waits for Allow
var SILENT_MS = 15000;          // Home Assistant sends a sign of life every 5 s
var ANSWER_MS = 7000;
var KEEP_MS = 15000;            // a tap's number and its answer
var IDS_MAX = 200;
// From away: far below what makes Home Assistant or this end drop the connection, which the page at home needs too.
var AWAY_IN_10_S = 30;
var AWAY_AT_ONCE = 8;
var ITEMS_MAX = 20;
var SOURCES_MAX = 40;

var KIND = { on: 1, off: 1, run: 1, mute: 1, unmute: 1, source: 1, volume: 1 };
var OUTCOMES = ['ok', 'accepted', 'unchanged', 'stale', 'refused', 'expired', 'timeout'];
var CAN = ['on', 'off', 'run', 'source', 'mute', 'unmute', 'volume'];
var KINDS = ['media_player', 'switch', 'scene', 'script'];

function random(bytes) {
  return crypto.randomBytes(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function plainObject(o) {
  return !!o && typeof o === 'object' && !Array.isArray(o);
}

/** The proof of one side: `theirs` is the nonce it was given, `own` the one it made. */
function proof(key, label, id, theirs, own) {
  return crypto.createHmac('sha256', key).update([label, id, theirs, own].join('\u0000'), 'utf8').digest('hex');
}

function sameProof(a, b) {
  return typeof a === 'string' && PROOF_RE.test(a) && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/** The tap rebuilt from the fields it may have, or null (home_rules.py parse_tap has the same list). */
function parseTap(m) {
  if (!plainObject(m) || typeof m.do !== 'string' || !Object.prototype.hasOwnProperty.call(KIND, m.do)) return null;
  var fields = ['id', 'key', 'do', 'at', 'boot'];
  if (m.do === 'source') {
    fields.push('value');
    if (typeof m.value !== 'string' || m.value.length > 100) return null;
  }
  if (m.do === 'volume') {
    fields.push('value', 'seen');
    if (!Number.isInteger(m.value) || m.value === 0 || Math.abs(m.value) > 100) return null;
    if (m.seen !== null && !Number.isInteger(m.seen)) return null;
  }
  var tap = {};
  var keys = Object.keys(m);
  for (var i = 0; i < keys.length; i++) {
    if (fields.indexOf(keys[i]) < 0) return null;
    tap[keys[i]] = m[keys[i]];
  }
  if (typeof m.id !== 'string' || !ID_RE.test(m.id) || typeof m.key !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(m.key)) return null;
  if (!Number.isSafeInteger(m.at) || typeof m.boot !== 'string' || m.boot.length > 40) return null;
  return tap;
}

function text(v, max) {
  return typeof v === 'string' ? v.slice(0, max) : null;
}

function points(v) {
  return Number.isInteger(v) && v >= 0 && v <= 100 ? v : null;
}

/** The list for the page, rebuilt: only known fields of the known types. */
function cleanItems(items) {
  if (!Array.isArray(items)) return null;
  return items.slice(0, ITEMS_MAX).filter(function (i) {
    return plainObject(i) && typeof i.key === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(i.key) && KINDS.indexOf(i.kind) >= 0;
  }).map(function (i) {
    return {
      key: i.key,
      kind: i.kind,
      name: text(i.name, 60) || '',
      state: text(i.state, 40) || 'unavailable',
      can: Array.isArray(i.can) ? CAN.filter(function (c) { return i.can.indexOf(c) >= 0; }) : [],
      source: text(i.source, 100),
      sources: Array.isArray(i.sources) ? i.sources.slice(0, SOURCES_MAX).filter(function (s) { return typeof s === 'string'; }).map(function (s) { return s.slice(0, 100); }) : [],
      vol: points(i.vol),
      press: points(i.press),
      max: points(i.max),
      muted: typeof i.muted === 'boolean' ? i.muted : null,
      assumed: i.assumed === true
    };
  });
}

/**
 * The key, kept as the target text of a dangling symlink and never as a file: Volumio's web server runs as
 * the same user and hands files to anybody at home. Gone with an uninstall, kept over an update.
 */
function KeyStore(file) {
  this.file = file;
}

/** {id, key} or null. Anything that isn't exactly our link counts as no key. */
KeyStore.prototype.read = function () {
  try {
    var m = /^v1 ([A-Za-z0-9_-]{22}) ([A-Za-z0-9_-]{43})$/.exec(fs.readlinkSync(this.file));
    return m ? { id: m[1], key: m[2] } : null;
  } catch (e) {
    return null;
  }
};

KeyStore.prototype.write = function (k) {
  this.clear();
  fs.mkdirSync(path.dirname(this.file), { recursive: true });
  try {
    fs.symlinkSync('v1 ' + k.id + ' ' + k.key, this.file);
  } catch (e) {
    // never the message: it quotes the link's text, which is the key
    throw new Error((e && e.code) || 'could not be written');
  }
};

KeyStore.prototype.clear = function () {
  try {
    fs.unlinkSync(this.file);
  } catch (e) {
    if (e && e.code !== 'ENOENT') throw new Error(e.code || 'could not be removed');
  }
};

/**
 * @param {object} opts keyFile; supported (Volumio 4: false switches all of it off); log(msg);
 *   WebSocketServer (ws); now() ms that only counts up; times {hello, ask, silent, answer} for tests.
 */
function HomeLink(opts) {
  this.store = new KeyStore(opts.keyFile);
  this.log = opts.log || function () {};
  this.now = opts.now || function () { return Math.round(process.uptime() * 1000); };
  var t = opts.times || {};
  this.helloMs = t.hello || HELLO_MS;
  this.askMs = t.ask || ASK_MS;
  this.silentMs = t.silent || SILENT_MS;
  this.answerMs = t.answer || ANSWER_MS;
  this.wss = null;
  this.all = new Set();     // open connections
  this.ha = null;           // the one that has proven the key
  this.asking = null;       // the one that waits for Allow
  this.pending = null;      // {id, key, c}: given out, not proven yet
  this.waiting = new Map(); // tap id -> function (answer)
  this.seen = new Map();    // tap id -> {at, answer: promise}
  this.seenAway = new Map(); // tap id -> when, of those from away: they take no place from the page at home
  this.askingAway = 0;      // taps from away without an answer yet
  this.lastAway = null;     // {name, at}: the last device used from away, for the page at home; never written anywhere
  if (opts.supported) {
    this.wss = new opts.WebSocketServer({ noServer: true, maxPayload: MESSAGE_MAX, perMessageDeflate: false });
  }
}

/** The server's "upgrade" event. Everything that isn't Home Assistant's connection is refused. */
HomeLink.prototype.upgrade = function (req, socket, head) {
  var self = this;
  socket.on('error', function () {}); // a connection broken off before or after the refusal
  var address = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  var unproven = 0;
  var same = 0;
  self.all.forEach(function (c) {
    if (c.state === 'ok') return;
    unproven++;
    if (c.address === address) same++;
  });
  var status = 0;
  if (!self.wss || req.url !== PATH) status = 404;
  // Every browser sends an Origin. The Host isn't checked: a player may have a router name (volumio.lan).
  else if (req.headers.origin !== undefined) status = 403;
  else if (unproven >= UNPROVEN_MAX || same >= UNPROVEN_EACH) status = 503;
  if (status) return void socket.end('HTTP/1.1 ' + status + ' Refused\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
  self.wss.handleUpgrade(req, socket, head, function (ws) {
    self._connected(ws, address);
  });
};

HomeLink.prototype._connected = function (ws, address) {
  var self = this;
  var known = self.store.read();
  var c = { ws: ws, address: address, nonce: random(16), state: 'new', timer: null, askId: null, seen: self.now(), t: 0, at: 0, boot: '', items: [], away: null };
  self.all.add(c);
  self._timer(c, self.helloMs);
  ws.on('error', function () {});
  ws.on('close', function () {
    clearTimeout(c.timer);
    self.all.delete(c);
    if (self.asking === c) self.asking = null;
    if (self.pending && self.pending.c === c) self.pending = null;
    if (self.ha === c) {
      self.ha = null;
      self._lost();
    }
  });
  ws.on('message', function (data, isBinary) {
    var m = null;
    if (isBinary || (c.state !== 'ok' && data.length > HELLO_MAX)) return c.ws.terminate();
    try {
      m = JSON.parse(String(data));
    } catch (e) {
      return c.ws.terminate();
    }
    if (!plainObject(m)) return c.ws.terminate();
    self._message(c, m);
  });
  self._send(c, { type: 'hello', v: 1, nonce: c.nonce, id: known ? known.id : null });
};

HomeLink.prototype._timer = function (c, ms) {
  clearTimeout(c.timer);
  c.timer = setTimeout(function () { c.ws.terminate(); }, ms);
  if (c.timer.unref) c.timer.unref();
};

HomeLink.prototype._send = function (c, m) {
  if (c.ws.readyState === 1) c.ws.send(JSON.stringify(m));
};

HomeLink.prototype._no = function (c, reason) {
  this._send(c, { type: 'no', reason: reason });
  c.state = 'closing';
  c.ws.close();
  this._timer(c, 2000);
};

HomeLink.prototype._alive = function () {
  return !!this.ha && this.now() - this.ha.seen < this.silentMs;
};

HomeLink.prototype._message = function (c, m) {
  if (c.state === 'closing') return;
  if (c.state !== 'ok') {
    // Exactly one greeting is expected now, or after Allow the proof.
    if (m.type !== 'hello' || c.state === 'asked') return void c.ws.terminate();
    return this._hello(c, m);
  }
  c.seen = this.now();
  if (m.type === 'list' || m.type === 'beat') {
    if (Number.isSafeInteger(m.t) && typeof m.boot === 'string' && BOOT_RE.test(m.boot)) {
      c.t = m.t;
      c.at = c.seen;
      c.boot = m.boot;
    }
    if (m.type === 'list') {
      c.items = cleanItems(m.items) || [];
      this._away(c, m);
    }
  } else if (m.type === 'answer') {
    var done = typeof m.id === 'string' ? this.waiting.get(m.id) : null;
    var items = m.items === undefined ? null : cleanItems(m.items);
    if (items) c.items = items;
    this._away(c, m);
    if (done && OUTCOMES.indexOf(m.outcome) >= 0) {
      done({ id: m.id, outcome: m.outcome, reason: typeof m.reason === 'string' && WORD_RE.test(m.reason) ? m.reason : null });
    }
  } else if (m.type === 'forget') {
    this.disconnect();
  }
};

/** The switch "away from home too" in Home Assistant. null: one that doesn't know it, and then it is off. */
HomeLink.prototype._away = function (c, m) {
  c.away = typeof m.away === 'boolean' ? m.away : null;
};

HomeLink.prototype._hello = function (c, m) {
  if (m.v !== 1 || typeof m.nonce !== 'string' || !ID_RE.test(m.nonce)) return void c.ws.terminate();
  var known = this.store.read();
  if (m.proof === undefined) {
    if (known) return this._no(c, 'other');       // another Home Assistant has this player
    if (this.asking || this.pending) return this._no(c, 'waiting'); // one request at a time
    c.state = 'asked';
    c.askId = random(16);
    this.asking = c;
    this._timer(c, this.askMs);
    return this._send(c, { type: 'wait' });
  }
  var fresh = this.pending && this.pending.c === c ? this.pending : null;
  var k = fresh || known;
  if (!k || m.id !== k.id || !sameProof(m.proof, proof(k.key, LABEL_HA, k.id, c.nonce, m.nonce))) return this._no(c, 'wrong_key');
  if (this._alive()) return this._no(c, 'taken'); // a restored backup, a test system
  if (fresh) {
    try {
      this.store.write(k);
    } catch (e) {
      this.log('Home Assistant can\'t be connected, its key can\'t be kept: ' + e.message);
      return this._no(c, 'storage');
    }
    this.pending = null;
  }
  if (this.ha) this.ha.ws.terminate(); // silent for too long
  c.state = 'ok';
  c.seen = this.now();
  clearTimeout(c.timer);
  this.ha = c;
  this._send(c, { type: 'ok', proof: proof(k.key, LABEL_PLAYER, k.id, m.nonce, c.nonce) });
};

/** The connection ended: its open taps are never sent again. */
HomeLink.prototype._lost = function () {
  this.waiting.forEach(function (done, id) { done({ id: id, outcome: 'unknown', reason: 'ha_lost' }); });
};

HomeLink.prototype._forget = function () {
  try {
    this.store.clear();
  } catch (e) {
    this.log('The key for Home Assistant can\'t be removed: ' + e.message);
  }
  this.pending = null;
};

/** What the page shows. Home Assistant's clock goes with it: the page stamps each tap with it at the finger. */
HomeLink.prototype.status = function () {
  if (!this.wss) return { link: 'unsupported', items: [] };
  if (this._alive()) {
    if (!this.ha.boot) return { link: 'connecting', items: [] }; // its first list is on the way
    var s = { link: 'ok', items: this.ha.items, clock: this.ha.t + (this.now() - this.ha.at), boot: this.ha.boot };
    if (this.ha.away !== null) {
      s.away = this.ha.away;
      if (this.lastAway) s.lastAway = { name: this.lastAway.name, ago: Math.round((this.now() - this.lastAway.at) / 1000) };
    }
    return s;
  }
  if (this.store.read()) return { link: 'offline', items: [] };
  if (this.asking) return { link: 'asking', items: [], ask: { id: this.asking.askId, address: this.asking.address } };
  return { link: this.pending ? 'connecting' : 'none', items: [] };
};

/** One tap: sent to Home Assistant once, or not at all. Resolves with its answer. */
HomeLink.prototype.tap = function (body) {
  var self = this;
  var tap = parseTap(body);
  if (!tap) return Promise.resolve(null);
  var now = self.now();
  self.seen.forEach(function (s, id) { if (now - s.at > KEEP_MS) self.seen.delete(id); });
  var known = self.seen.get(tap.id);
  if (known) return known.answer;
  if (self.seen.size >= IDS_MAX) return Promise.resolve({ id: tap.id, outcome: 'refused', reason: 'too_many' });
  var answer = !self._alive()
    ? Promise.resolve({ id: tap.id, outcome: 'refused', reason: 'ha_offline' }) // nothing is kept for later
    : self._ask('tap', tap);
  self.seen.set(tap.id, { at: now, answer: answer });
  return answer;
};

/** `type`: "tap" or "away". Resolves with Home Assistant's answer, or with "unknown". */
HomeLink.prototype._ask = function (type, tap) {
  var self = this;
  if (self.waiting.has(tap.id)) return Promise.resolve({ id: tap.id, outcome: 'refused', reason: 'busy' }); // the same number from home and from away
  return new Promise(function (resolve) {
    var timer = setTimeout(function () { done({ id: tap.id, outcome: 'unknown', reason: 'no_answer' }); }, self.answerMs);
    var done = function (a) {
      clearTimeout(timer);
      self.waiting.delete(tap.id);
      resolve(a);
    };
    self.waiting.set(tap.id, done);
    self._send(self.ha, { type: type, tap: tap });
  });
};

// -- from away --

/** Is it switched on in Home Assistant, and is that connected? Anything unclear is no. */
HomeLink.prototype._isAway = function () {
  return !!this.wss && this._alive() && !!this.ha.boot && this.ha.away === true;
};

/** What somebody away gets to see: while it is off not even that there are devices. */
HomeLink.prototype._awayStatus = function () {
  if (!this._isAway()) return { ok: true, away: false };
  var s = this.status();
  return { ok: true, away: true, link: s.link, items: s.items, clock: s.clock, boot: s.boot };
};

/** One tap from away: sent once or not at all, and never answered from memory. */
HomeLink.prototype._awayTap = function (tap) {
  var self = this;
  var now = self.now();
  if (!self._isAway()) return Promise.resolve({ id: tap.id, outcome: 'refused', reason: 'away_off' });
  self.seenAway.forEach(function (at, id) { if (now - at > KEEP_MS) self.seenAway.delete(id); });
  if (self.seenAway.has(tap.id)) return Promise.resolve({ id: tap.id, outcome: 'unknown', reason: 'repeated' });
  var lately = 0;
  self.seenAway.forEach(function (at) { if (now - at < 10000) lately++; });
  if (lately >= AWAY_IN_10_S || self.askingAway >= AWAY_AT_ONCE) return Promise.resolve({ id: tap.id, outcome: 'refused', reason: 'too_many' });
  self.seenAway.set(tap.id, now);
  self.askingAway++;
  var item = self.ha.items.find(function (i) { return i.key === tap.key; });
  return self._ask('away', tap).then(function (a) {
    self.askingAway--;
    // (unknown: it may have happened)
    if (item && ['ok', 'accepted', 'timeout', 'unknown'].indexOf(a.outcome) >= 0) self.lastAway = { name: item.name, at: now };
    return a;
  });
};

/**
 * Volumio's endpoint "litgui-home", once the signature is right (home-sign.js): status and tap, nothing else. Resolves the
 * answer; rejects with "bad_request".
 */
HomeLink.prototype.away = function (b) {
  var self = this;
  var fields = plainObject(b) ? Object.keys(b).sort().join() : '';
  if (fields === 'op' && b.op === 'status') return Promise.resolve(self._awayStatus());
  var tap = fields === 'op,tap' && b.op === 'tap' ? parseTap(b.tap) : null; // (a field more in it, "away" too: no tap)
  if (!tap) return Promise.reject('bad_request');
  return self._awayTap(tap).then(function (a) {
    return { ok: true, id: a.id, outcome: a.outcome, reason: a.reason || null, state: self._awayStatus() };
  });
};

/** Allow for exactly the request the page showed. False when it is gone. */
HomeLink.prototype.allow = function (askId) {
  var c = this.asking;
  if (!c || typeof askId !== 'string' || c.askId !== askId || this.store.read()) return false;
  this.asking = null;
  this.pending = { id: random(16), key: random(32), c: c };
  c.state = 'new';
  this._timer(c, this.helloMs);
  this._send(c, { type: 'key', id: this.pending.id, key: this.pending.key });
  return true;
};

/** No to exactly the request the page showed. False when it is gone: somebody else may have allowed it meanwhile. */
HomeLink.prototype.decline = function (askId) {
  var c = this.asking;
  if (!c || typeof askId !== 'string' || c.askId !== askId) return false;
  this.asking = null;
  this._no(c, 'declined');
  return true;
};

/** The connection ends for good: both sides give the key up. */
HomeLink.prototype.disconnect = function () {
  this._forget();
  var c = this.ha;
  if (c) {
    this.ha = null; // from now on no tap goes out, however long the closing takes
    this._send(c, { type: 'forget' });
    c.state = 'closing';
    c.ws.close();
    this._timer(c, 2000);
    this._lost();
  }
};

/** POST /api/home. Resolves {status, body}. */
HomeLink.prototype.handle = function (b) {
  var self = this;
  var bad = { status: 400, body: { error: 'bad_request' } };
  if (!plainObject(b)) return Promise.resolve(bad);
  var fields = Object.keys(b).sort().join();
  if (b.op === 'status' && fields === 'op') return Promise.resolve({ status: 200, body: self.status() });
  if (!self.wss) return Promise.resolve({ status: 409, body: { error: 'unsupported' } });
  if (b.op === 'tap' && fields === 'op,tap') {
    return self.tap(b.tap).then(function (a) {
      return a ? { status: 200, body: { id: a.id, outcome: a.outcome, reason: a.reason || null, state: self.status() } } : bad;
    });
  }
  if (b.op === 'allow' && fields === 'ask,op') {
    return Promise.resolve(self.allow(b.ask) ? { status: 200, body: self.status() } : { status: 409, body: { error: 'changed' } });
  }
  if (b.op === 'decline' && fields === 'ask,op') {
    return Promise.resolve(self.decline(b.ask) ? { status: 200, body: self.status() } : { status: 409, body: { error: 'changed' } });
  }
  if (b.op === 'disconnect' && fields === 'op') {
    if (!self.store.read()) return Promise.resolve({ status: 409, body: { error: 'changed' } }); // nothing is connected
    self.disconnect();
    return Promise.resolve({ status: 200, body: self.status() });
  }
  return Promise.resolve(bad);
};

HomeLink.prototype.stop = function () {
  this.all.forEach(function (c) { c.ws.terminate(); });
};

/** HomeLink for this player; without the ws library it stays switched off. Only for Volumio 4: litgui.js. */
function create(opts) {
  var lib = null;
  try {
    lib = (opts.load || require)('ws');
  } catch (e) {
    opts.log('Home Assistant devices are off: ' + ((e && e.code) || e));
  }
  return new HomeLink(Object.assign({}, opts, { supported: !!lib, WebSocketServer: lib && lib.WebSocketServer }));
}

module.exports = { create: create, parseTap: parseTap, cleanItems: cleanItems, proof: proof, KeyStore: KeyStore, PATH: PATH, LABEL_HA: LABEL_HA, LABEL_PLAYER: LABEL_PLAYER };

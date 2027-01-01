'use strict';

/**
 * A PIN before LitGUI's page opens (POST /api/pin, litgui.js). One per player, off until somebody sets it.
 *
 * It is a speed bump for guests, not a barrier: the page asks, nothing else does. Volumio's pages, app and port 3000 stay as
 * they are, and anybody at home can take the PIN away at /remove-pin (litgui.js). So everything here opens when in doubt: a record
 * that is missing, broken or can't be read is no PIN for the page. An answer says so when a record is there and can't be
 * read: { set: true, unknown: true, ask: false }. Whoever reads only `set` then takes it for a PIN.
 *
 * { op: "status", token? }          every answer has: set, ask (show the prompt?), wait (seconds until the next try), key
 * { op: "enter", sealed }           the PIN is right: a token, by which the player remembers this browser
 * { op: "set", sealed }             the first one
 * { op: "change", sealed, token }   by a remembered browser, like
 * { op: "off", token }              no PIN any more
 * { op: "forget", token }           no browser is remembered any more
 *
 * `sealed` is the PIN encrypted to the player's key, like a pairing code: the page is plain http. The player's own screen
 * may have no keyboard: it is never asked and counts as remembered.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const RECORD = /^v1 ([\w-]{22}) ([\w-]{43})((?: [\w-]{43}){0,32})$/;
const BROWSERS = 32; // remembered at most; then the oldest one is asked again
const FREE = 5; // wrong tries before there is a wait
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }; // part of "v1"

const base64url = (bytes) => bytes.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = (bytes) => base64url(crypto.randomBytes(bytes));
const digest = (token) => base64url(crypto.createHash('sha256').update(token).digest());
const slowHash = (pin, salt) => new Promise((resolve, reject) => {
  crypto.scrypt(pin, salt, 32, SCRYPT, (e, key) => (e ? reject(e) : resolve(base64url(key))));
});
const waitAfter = (fails) => (fails < FREE ? 0 : Math.min(30 * Math.pow(2, fails - FREE), 900));

/** Is the browser on the player itself? The tunnel never comes here: it leads to Volumio's port 3000. */
function ownScreen(socket) {
  const from = String(socket.remoteAddress).replace(/^::ffff:/, '');
  return from === '::1' || from.startsWith('127.') || socket.remoteAddress === socket.localAddress;
}

class PagePin {
  /** `key()`: {modulus, open} of litgui.js makePairKey, or null without one. `uptime()`: seconds, for tests. */
  constructor(opts) {
    this.file = opts.file;
    this.key = opts.key;
    this.log = opts.log;
    this.uptime = opts.uptime || (() => process.uptime());
    this.fails = 0; // in a row. Not kept: everybody can remove the PIN anyway
    this.until = 0;
    this.busy = false; // one change or try at a time
  }

  /**
   * {salt, hash, browsers: hashes of their tokens} or null. The target text of a dangling symlink and never a file:
   * Volumio's web server runs as the same user and hands files to anybody at home.
   */
  read() {
    try {
      const m = RECORD.exec(fs.readlinkSync(this.file));
      return m && { salt: m[1], hash: m[2], browsers: m[3].split(' ').slice(1) };
    } catch (e) {
      return null;
    }
  }

  /** Is there a record, or can't that be told? */
  _isThere() {
    try {
      fs.lstatSync(this.file);
      return true;
    } catch (e) {
      return e.code !== 'ENOENT';
    }
  }

  _write(r) {
    const next = this.file + '.new';
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    this.remove(next);
    fs.symlinkSync(['v1', r.salt, r.hash].concat(r.browsers).join(' '), next);
    fs.renameSync(next, this.file);
  }

  remove(file = this.file) {
    try {
      fs.unlinkSync(file);
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }

  _answer(status, b, own, more) {
    const r = this.read();
    const key = this.key();
    const unknown = !r && this._isThere();
    return {
      status,
      body: Object.assign({
        set: !!r || unknown,
        ask: !!r && !!key && !this._knows(r, b, own), // without a key no PIN could be typed
        wait: Math.max(0, Math.ceil(this.until - this.uptime())),
        key: key && key.modulus
      }, unknown && { unknown }, more)
    };
  }

  _knows(r, b, own) {
    return own || (typeof b.token === 'string' && r.browsers.includes(digest(b.token)));
  }

  /**
   * May this browser do what costs the owner something (AI playlists)? Unlike the page itself this stays closed when in
   * doubt: a record that is there but can't be read isn't "no PIN" here.
   */
  lets(token, own) {
    if (own) return true;
    const r = this.read();
    return r ? this._knows(r, { token }, false) : !this._isThere();
  }

  /** Resolves { status, body }. `own`: from the player's own screen. */
  async handle(b, own) {
    const say = (status, error) => this._answer(status, b, own, error && { error });
    if (b.op === 'status') return say(200);
    if (!['enter', 'set', 'change', 'off', 'forget'].includes(b.op)) return say(400, 'bad_request');
    if (this.busy) return say(429, 'busy');
    this.busy = true;
    try {
      const r = this.read();
      if (b.op === 'set' ? r : !r) return say(409, 'changed');
      if (b.op === 'enter' && this.until > this.uptime()) return say(429, 'wait');
      if (r && b.op !== 'enter' && !this._knows(r, b, own)) return say(403, 'ask');
      if (b.op === 'off') {
        this.remove();
        return say(200);
      }
      if (b.op === 'forget') {
        this._write(Object.assign(r, { browsers: [] }));
        return say(200);
      }

      const key = this.key();
      const pin = key && typeof b.sealed === 'string' ? await key.open(b.sealed) : null;
      if (!/^\d{4,12}$/.test(pin)) return say(400, 'invalid');
      const salt = b.op === 'enter' ? r.salt : random(16);
      const hash = await slowHash(pin, salt);
      const now = this.read();
      if (!now !== !r) return say(409, 'changed'); // removed meanwhile
      if (b.op === 'enter' && hash !== r.hash) {
        this.fails += 1;
        this.until = this.uptime() + waitAfter(this.fails);
        return say(403, 'wrong');
      }
      this.fails = 0;
      this.until = 0;
      const token = b.op === 'change' ? b.token : random(32);
      this._write({ salt, hash, browsers: (r ? r.browsers : []).concat(b.op === 'change' ? [] : digest(token)).slice(-BROWSERS) });
      return this._answer(200, { token }, own, { token });
    } catch (e) {
      this.log('The PIN could not be kept: ' + ((e && e.code) || 'failed')); // never the message: it quotes the link's text
      return { status: 500, body: { error: 'failed' } };
    } finally {
      this.busy = false;
    }
  }
}

module.exports = { PagePin, ownScreen, waitAfter };

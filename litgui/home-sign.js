'use strict';

/**
 * Does a request for the Home Assistant devices from away (Volumio's endpoint "litgui-home") come from LitGUI's server?
 *
 * Volumio's port 3000 answers everybody at home, and any website open in a browser there. So only what LitGUI's server
 * has signed for this player counts: { v: 1, p, ts, nonce, sig }.
 *
 *   p      the request itself as JSON text, signed as it is and read only once the signature is right
 *   ts     seconds since 1970; within 5 minutes of this player's clock
 *   nonce  16 random bytes, base64url; each counts once
 *   sig    Ed25519 over "litgui-home-v1" NUL deviceId NUL ts NUL nonce NUL p, base64url
 */

const crypto = require('crypto');

// The public key of the server this player is linked to. Nobody can sign with it.
const KEYS = {
  'https://litgui.com': 'MCowBQYDK2VwAyEA++se97y1HjAMfvNQhPlFCW8kNekhDGEVyquw3NzwKHc=',
  'https://preview.litgui.com': 'MCowBQYDK2VwAyEAns+sxSaKGDyPJT0cLW8cJCTV/78M2jifLzl0zk9HRAg='
};
const FIELDS = 'nonce,p,sig,ts,v';
const P_MAX_BYTES = 2048;
const NEAR_S = 300;
const TELL_S = 3600;
const NONCES_MAX = 2500; // LitGUI's server lets fewer than that through in the 10 minutes one can be near enough

class HomeSigned {
  /** link(): { apiBase, deviceId } of this player. log(text). The rest is for tests. */
  constructor({ link, log, keys, now, uptime }) {
    this.link = link;
    this.log = log || (() => {});
    this.keys = keys || KEYS;
    this.now = now || Date.now;
    this.uptime = uptime || process.uptime; // seconds, whatever happens to the clock
    this.told = -Infinity;
    this.used = new Map(); // nonce -> its ts; for as long as that one is near enough
  }

  /** The signed request, or null: not from LitGUI's server, not for this player, too old, or not the first time. */
  open(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data) || Object.keys(data).sort().join() !== FIELDS) return null;
    const { v, p, ts, nonce, sig } = data;
    if (v !== 1 || typeof p !== 'string' || p.length > P_MAX_BYTES || Buffer.byteLength(p) > P_MAX_BYTES || !Number.isSafeInteger(ts)) return null;
    if (typeof nonce !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(nonce) || typeof sig !== 'string' || !/^[A-Za-z0-9_-]{86}$/.test(sig)) return null;
    const { apiBase, deviceId } = this.link() || {};
    if (!deviceId || typeof apiBase !== 'string' || !Object.prototype.hasOwnProperty.call(this.keys, apiBase)) return null;
    const now = this.now() / 1000;
    try {
      const key = crypto.createPublicKey({ key: Buffer.from(this.keys[apiBase], 'base64'), format: 'der', type: 'spki' });
      const text = ['litgui-home-v1', deviceId, ts, nonce, p].join('\0');
      if (!crypto.verify(null, Buffer.from(text, 'utf8'), key, Buffer.from(sig, 'base64url'))) return null;
      // Only now: how long a refusal takes mustn't tell whether the time was right, and nobody else can fill the log.
      if (Math.abs(now - ts) > NEAR_S) {
        this._tell();
        return null;
      }
      for (const [n, at] of this.used) if (now - at > NEAR_S) this.used.delete(n);
      if (this.used.has(nonce) || this.used.size >= NONCES_MAX) return null;
      this.used.set(nonce, ts);
      return JSON.parse(p);
    } catch (e) {
      return null;
    }
  }

  _tell() {
    const at = this.uptime();
    if (at - this.told < TELL_S) return;
    this.told = at;
    this.log('Home control away: the request\'s time doesn\'t match this player\'s clock.');
  }
}

module.exports = { HomeSigned };

'use strict';

/**
 * Does LitGUI's server pass anything on to this player's speakers right now (POST /__litgui/zones)? So that the player's
 * own page doesn't offer a switch that would do nothing.
 *
 * Asked at the player's own address away from home, with an empty request and nobody's sign-in: the server answers
 * "zones_off" while it is closed, and "bad_request" once it is open. Neither goes on to the player.
 */

const https = require('https');

// Where a player is reached, by the server it is linked to. Nothing else is ever asked.
const DOMAINS = { 'https://litgui.com': 'litgui.app', 'https://preview.litgui.com': 'litgui.dev' };
const PLAYER = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const OPEN_MS = 10 * 60000; // so long an answer counts
const CLOSED_MS = 60000;
const ANSWER_MS = 5000;
const MAX_BYTES = 2048;

/** Resolves { status, body } or null. */
function post(host) {
  return new Promise((resolve) => {
    const body = '{}';
    const headers = { Origin: 'https://' + host, 'Content-Type': 'application/json', 'Content-Length': body.length };
    let timer = null;
    const end = (answer) => {
      clearTimeout(timer);
      resolve(answer);
      req.destroy();
    };
    const req = https.request({ host, path: '/__litgui/zones', method: 'POST', headers, agent: false }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (d) => {
        text += d;
        if (text.length > MAX_BYTES) end(null);
      });
      res.on('end', () => {
        try {
          end({ status: res.statusCode, body: JSON.parse(text) });
        } catch (e) {
          end(null);
        }
      });
    });
    req.on('error', () => end(null));
    timer = setTimeout(() => end(null), ANSWER_MS);
    req.end(body);
  });
}

class AwayRoute {
  /** link(): { apiBase, deviceId } of this player, or null. changed(): the page should ask again. The rest is for tests. */
  constructor({ link, changed, now, ask }) {
    this.link = link;
    this.changed = changed || (() => {});
    this.now = now || Date.now;
    this.ask = ask || post;
    this.open = false;
    this.host = null; // the one `open` is about
    this.asked = -Infinity;
    this.asking = false;
  }

  /** As far as is known; asks again when that is old. */
  isOpen() {
    const { apiBase, deviceId } = this.link() || {};
    const domain = Object.prototype.hasOwnProperty.call(DOMAINS, String(apiBase)) ? DOMAINS[apiBase] : null;
    const host = domain && PLAYER.test(String(deviceId)) ? deviceId + '.' + domain : null;
    if (host !== this.host) Object.assign(this, { host, open: false, asked: -Infinity });
    const age = this.now() - this.asked;
    if (host && !this.asking && (age < 0 || age >= (this.open ? OPEN_MS : CLOSED_MS))) this._ask(host);
    return this.open;
  }

  async _ask(host) {
    this.asking = true;
    this.asked = this.now();
    try {
      const answer = await this.ask(host);
      if (host !== this.host) return;
      const open = !!answer && answer.status === 400 && !!answer.body && answer.body.error === 'bad_request';
      const other = open !== this.open;
      this.open = open;
      if (other) await this.changed();
    } catch (e) {
      // Volumio's own message failed: the page asks again anyway
    } finally {
      this.asking = false;
    }
  }
}

module.exports = { AwayRoute };

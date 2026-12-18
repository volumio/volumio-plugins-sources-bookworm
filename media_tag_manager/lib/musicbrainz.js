'use strict';

const { HttpError } = require('./fsutil');
const { get } = require('./httpget');

const API = 'https://musicbrainz.org/ws/2';
const COVER = 'https://coverartarchive.org/release';
const VERSION = require('../package.json').version;
const DEFAULT_CONTACT = 'https://volumio.com';
const MAX_ATTEMPTS = 4; // the first try and three retries
const MAX_WAIT_MS = 15000;

/**
 * MusicBrainz asks every application to identify itself: "Name/version ( contact )".
 * The contact (an email address or a web page) is the user's own, from the plugin settings.
 */
function userAgentFor(contact) {
  const c = String(contact || '').trim();
  const valid = /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(c) || /^https?:\/\/[^\s()]{3,200}$/.test(c);
  return 'VolumioMediaTagManager/' + VERSION + ' ( ' + (valid ? c : DEFAULT_CONTACT) + ' )';
}

/** Is this text an acceptable contact for the User-Agent (an email address or a web address)? */
function isValidContact(contact) {
  const c = String(contact || '').trim();
  return /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(c) || /^https?:\/\/[^\s()]{3,200}$/.test(c);
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIN_GAP_MS = 1100; // MusicBrainz allows about one request per second
const MAX_JSON = 2 * 1024 * 1024;
const MAX_IMAGE = 8 * 1024 * 1024;

/** Escape a value for a Lucene phrase query. */
function lucene(value) {
  return '"' + String(value).replace(/([+\-&|!(){}[\]^"~*?:\\/])/g, '\\$1').trim() + '"';
}

function credit(list) {
  if (!Array.isArray(list)) return '';
  return list.map((c) => (c.name || (c.artist && c.artist.name) || '') + (c.joinphrase || '')).join('').trim();
}

class MusicBrainz {
  /**
   * Pass fetchJson / fetchImage to replace the network (used by the tests).
   * getUserAgent() gives the User-Agent to send; sleep and throttle can be replaced to keep tests fast.
   */
  constructor({ logger, fetchJson, fetchImage, getUserAgent, httpGet, sleep, throttle } = {}) {
    this.logger = logger || { info() {}, warn() {}, error() {} };
    this.next = 0;
    this.releases = new Map();
    this.cache = new Map();
    this.inflight = new Map();
    this.getUserAgent = getUserAgent || (() => userAgentFor());
    this.httpGet = httpGet || get;
    this.sleep = sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.throttle = throttle || (() => this._throttle());
    this.fetchJson = fetchJson || ((url) => this._getJson(url));
    this.fetchImage = fetchImage || (async (url) => {
      const res = await this._withRetry('Cover Art Archive', () => this.httpGet(url, {
        maxBytes: MAX_IMAGE, allowHosts: ['archive.org', 'coverartarchive.org'], binary: true,
        userAgent: this.getUserAgent(), service: 'Cover Art Archive'
      }));
      return { data: res.body, mime: res.type.split(';')[0].trim() };
    });
  }

  _throttle() {
    const now = Date.now();
    const wait = Math.max(0, this.next - now);
    this.next = Math.max(now, this.next) + MIN_GAP_MS;
    return new Promise((resolve) => setTimeout(resolve, wait));
  }

  /**
   * MusicBrainz answers 503 (or 429) when a limit is reached: one request per second per address, or a limit
   * across all its users. The right reaction is to wait as long as it says (Retry-After) and try again.
   */
  async _withRetry(service, attempt) {
    for (let n = 1; ; n += 1) {
      await this.throttle();
      try {
        return await attempt();
      } catch (err) {
        if (!(err && err.busy)) throw err;
        if (n >= MAX_ATTEMPTS) {
          const final = new HttpError(503, service + ' is busy right now. It limits the requests of all its users, and the plugin already tried '
            + n + ' times. Wait a minute and try again.');
          throw final;
        }
        const backoff = 2000 * (2 ** (n - 1));
        const wait = Math.min(MAX_WAIT_MS, err.retryAfterMs || backoff) + Math.floor(Math.random() * 400);
        this.logger.info(service + ' is busy, waiting ' + Math.round(wait / 1000) + ' s (attempt ' + n + ' of ' + MAX_ATTEMPTS + ')');
        await this.sleep(wait);
      }
    }
  }

  async _getJson(url) {
    const res = await this._withRetry('MusicBrainz', () => this.httpGet(url, {
      maxBytes: MAX_JSON, allowHosts: ['musicbrainz.org'], userAgent: this.getUserAgent(), service: 'MusicBrainz'
    }));
    return JSON.parse(res.body.toString('utf8'));
  }

  /** Searches are remembered for ten minutes and the same request is never made twice at once. */
  _json(url) {
    const hit = this.cache.get(url);
    if (hit && Date.now() - hit.at < 10 * 60000) return Promise.resolve(hit.value);
    if (this.inflight.has(url)) return this.inflight.get(url);
    const request = this.fetchJson(url).then((value) => {
      if (this.cache.size >= 100) this.cache.delete(this.cache.keys().next().value);
      this.cache.set(url, { at: Date.now(), value });
      return value;
    }).finally(() => this.inflight.delete(url));
    this.inflight.set(url, request);
    return request;
  }

  async searchReleases(artist, album) {
    const parts = [];
    if (album) parts.push('release:' + lucene(album));
    if (artist) parts.push('artist:' + lucene(artist));
    if (!parts.length) throw new HttpError(400, 'Enter an artist or an album');
    const data = await this._json(`${API}/release?query=${encodeURIComponent(parts.join(' AND '))}&fmt=json&limit=15`);
    return (data.releases || []).map((r) => ({
      id: r.id,
      title: r.title,
      artist: credit(r['artist-credit']),
      date: r.date || '',
      country: r.country || '',
      tracks: r['track-count'] || (r.media || []).reduce((n, m) => n + (m['track-count'] || 0), 0),
      label: ((r['label-info'] || [])[0] && (r['label-info'][0].label || {}).name) || '',
      format: ((r.media || [])[0] || {}).format || '',
      score: r.score
    }));
  }

  async searchRecordings(artist, title) {
    const parts = [];
    if (title) parts.push('recording:' + lucene(title));
    if (artist) parts.push('artist:' + lucene(artist));
    if (!title) throw new HttpError(400, 'Enter a title');
    const data = await this._json(`${API}/recording?query=${encodeURIComponent(parts.join(' AND '))}&fmt=json&limit=12`);
    const rows = [];
    (data.recordings || []).forEach((rec) => {
      const releases = (rec.releases || []).slice(0, 3);
      (releases.length ? releases : [null]).forEach((rel) => rows.push({
        id: rec.id + (rel ? ':' + rel.id : ''),
        title: rec.title,
        artist: credit(rec['artist-credit']),
        album: rel ? rel.title : '',
        date: rel ? rel.date || '' : '',
        country: rel ? rel.country || '' : ''
      }));
    });
    return rows.slice(0, 30);
  }

  async getRelease(id) {
    if (!UUID.test(id || '')) throw new HttpError(400, 'Invalid MusicBrainz release id');
    if (this.releases.has(id)) return this.releases.get(id);
    const release = await this._json(`${API}/release/${id}?inc=recordings+artist-credits+genres&fmt=json`);
    if (this.releases.size >= 20) this.releases.delete(this.releases.keys().next().value);
    this.releases.set(id, release);
    return release;
  }

  /** Front cover from the Cover Art Archive as { data (base64), mime } or null. */
  async getCover(id) {
    if (!UUID.test(id || '')) throw new HttpError(400, 'Invalid MusicBrainz release id');
    try {
      const img = await this.fetchImage(`${COVER}/${id}/front-500`);
      if (!['image/jpeg', 'image/png'].includes(img.mime)) return null;
      return { data: img.data.toString('base64'), mime: img.mime };
    } catch (err) {
      if (err instanceof HttpError && err.status === 404) return null;
      throw err;
    }
  }
}

module.exports = { MusicBrainz, lucene, credit, userAgentFor, isValidContact };

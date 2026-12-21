'use strict';

const { HttpError } = require('../fsutil');
const { get } = require('../httpget');
const { Pacer, withRetry, fetchCover } = require('./common');

const API = 'https://api.discogs.com';
const MAX_JSON = 4 * 1024 * 1024;
const ID = /^\d{1,12}$/;

/** Discogs adds " (2)" to tell artists of the same name apart. */
function cleanName(name) {
  return String(name || '').replace(/\s*\(\d+\)$/, '').trim();
}

function artistsToString(artists) {
  if (!Array.isArray(artists)) return '';
  return artists.map((a) => {
    const join = a.join ? (a.join === ',' ? ', ' : ' ' + a.join + ' ') : '';
    return cleanName(a.anv || a.name) + join;
  }).join('').trim();
}

/**
 * Discogs positions: "1", "A1", "B", "1-3", "CD2-04", "2.05". Returns [{ disc, pos }].
 * Vinyl sides A/B are disc 1, C/D disc 2, ...; the numbers then run on across the sides of one record.
 */
function parsePositions(items) {
  const out = [];
  const highest = new Map();
  let disc = 1;
  let pos = 0;
  items.forEach((t) => {
    const raw = String(t.position || '').trim();
    let m = /^[A-Za-z]*\s*(\d+)\s*[-.:]\s*(\d+)$/.exec(raw);
    if (m) {
      disc = Number(m[1]);
      pos = Number(m[2]);
    } else if ((m = /^([A-Za-z])\d*$/.exec(raw))) {
      disc = Math.floor((m[1].toUpperCase().charCodeAt(0) - 65) / 2) + 1;
      pos = (highest.get(disc) || 0) + 1;
    } else if ((m = /^(\d+)$/.exec(raw))) {
      pos = Number(m[1]);
    } else {
      pos += 1;
    }
    highest.set(disc, Math.max(highest.get(disc) || 0, pos));
    out.push({ disc, pos });
  });
  return out;
}

function cleanDate(rel) {
  const released = String(rel.released || '').replace(/(-00)+$/, '');
  if (/^\d{4}(-\d{2}(-\d{2})?)?$/.test(released)) return released;
  return rel.year ? String(rel.year) : '';
}

function normalizeDiscogs(rel) {
  const albumArtist = artistsToString(rel.artists);
  const listed = (rel.tracklist || []).filter((t) => (t.type_ || 'track') === 'track' && t.title);
  const positions = parsePositions(listed);
  const tracks = listed.map((t, i) => ({
    disc: positions[i].disc, pos: positions[i].pos, title: t.title,
    artist: (Array.isArray(t.artists) && t.artists.length ? artistsToString(t.artists) : albumArtist)
  }));
  const images = rel.images || [];
  const cover = images.find((i) => i.type === 'primary') || images[0] || {};
  return {
    source: 'discogs', id: String(rel.id), title: rel.title || '', artist: albumArtist, date: cleanDate(rel),
    genres: [].concat(rel.genres || [], rel.styles || []), label: ((rel.labels || [])[0] || {}).name || '',
    coverUrl: cover.uri || '', tracks
  };
}

/** Discogs: needs a free token. Strong on exact CD and vinyl releases; 60 requests per minute with a token. */
class Discogs {
  constructor({ logger, httpGet, sleep, pacer, getUserAgent, getToken } = {}) {
    this.id = 'discogs';
    this.label = 'Discogs';
    this.logger = logger || { info() {}, warn() {}, error() {} };
    this.httpGet = httpGet || get;
    this.sleep = sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.pacer = pacer || new Pacer(1100);
    this.getUserAgent = getUserAgent || (() => 'VolumioMediaTagManager');
    this.getToken = getToken || (() => '');
  }

  _auth() {
    const token = this.getToken();
    if (!token) throw new HttpError(403, 'Discogs needs an access token. Add it in the plugin settings.');
    return { Authorization: 'Discogs token=' + token };
  }

  _retry(attempt) {
    return withRetry({ service: 'Discogs', attempt, pace: () => this.pacer.wait(), sleep: this.sleep, logger: this.logger });
  }

  async _json(url) {
    const headers = this._auth();
    const res = await this._retry(() => this.httpGet(url, {
      maxBytes: MAX_JSON, allowHosts: ['discogs.com'], userAgent: this.getUserAgent(), service: 'Discogs', headers, tokenHint: true
    }));
    try {
      return JSON.parse(res.body.toString('utf8'));
    } catch (err) {
      throw new HttpError(502, 'Discogs sent an answer that cannot be read');
    }
  }

  async searchReleases(artist, album) {
    const params = ['type=release', 'per_page=15'];
    if (String(artist || '').trim()) params.push('artist=' + encodeURIComponent(String(artist).trim()));
    if (String(album || '').trim()) params.push('release_title=' + encodeURIComponent(String(album).trim()));
    if (params.length === 2) throw new HttpError(400, 'Enter an artist or an album');
    const data = await this._json(`${API}/database/search?${params.join('&')}`);
    return (data.results || []).map((r) => {
      const [artistPart, ...rest] = String(r.title || '').split(' - ');
      return {
        id: String(r.id), title: rest.length ? rest.join(' - ') : String(r.title || ''), artist: rest.length ? cleanName(artistPart) : '',
        date: r.year ? String(r.year) : '', country: r.country || '', tracks: 0, label: (r.label || [])[0] || '',
        format: (r.format || []).join(', ')
      };
    });
  }

  async getRelease(id) {
    if (!ID.test(String(id || ''))) throw new HttpError(400, 'Invalid Discogs release id');
    return normalizeDiscogs(await this._json(`${API}/releases/${id}`));
  }

  getCover(release) {
    return fetchCover({
      url: release.coverUrl, hosts: ['discogs.com'], service: 'Discogs', httpGet: this.httpGet, userAgent: this.getUserAgent(),
      headers: this._auth(), retry: (attempt) => this._retry(attempt)
    });
  }
}

module.exports = { Discogs, normalizeDiscogs, parsePositions, artistsToString, cleanName };

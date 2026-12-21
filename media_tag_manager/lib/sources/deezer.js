'use strict';

const { HttpError } = require('../fsutil');
const { get } = require('../httpget');
const { Pacer, withRetry, fetchCover } = require('./common');

const API = 'https://api.deezer.com';
const MAX_JSON = 2 * 1024 * 1024;
const ID = /^\d{1,12}$/;

function normalizeDeezer(album, items) {
  const albumArtist = (album.artist && album.artist.name) || '';
  const tracks = items.map((t, i) => ({
    disc: t.disk_number || 1,
    pos: t.track_position || i + 1,
    title: t.title || t.title_short || '',
    artist: (t.artist && t.artist.name) || albumArtist
  }));
  const genres = ((album.genres && album.genres.data) || []).map((g) => g.name).filter(Boolean);
  return {
    source: 'deezer', id: String(album.id), title: album.title || '', artist: albumArtist, date: album.release_date || '',
    genres, label: album.label || '', coverUrl: album.cover_xl || album.cover_big || album.cover_medium || '', tracks
  };
}

/** Deezer: no key needed. Good for mainstream releases; about 50 requests per 5 seconds. */
class Deezer {
  constructor({ logger, httpGet, sleep, pacer, getUserAgent } = {}) {
    this.id = 'deezer';
    this.label = 'Deezer';
    this.logger = logger || { info() {}, warn() {}, error() {} };
    this.httpGet = httpGet || get;
    this.sleep = sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.pacer = pacer || new Pacer(250);
    this.getUserAgent = getUserAgent || (() => 'VolumioMediaTagManager');
  }

  _retry(attempt) {
    return withRetry({ service: 'Deezer', attempt, pace: () => this.pacer.wait(), sleep: this.sleep, logger: this.logger });
  }

  _json(url) {
    return this._retry(async () => {
      const res = await this.httpGet(url, { maxBytes: MAX_JSON, allowHosts: ['deezer.com'], userAgent: this.getUserAgent(), service: 'Deezer' });
      let data;
      try {
        data = JSON.parse(res.body.toString('utf8'));
      } catch (err) {
        throw new HttpError(502, 'Deezer sent an answer that cannot be read');
      }
      if (data && data.error) {
        const code = Number(data.error.code);
        if (code === 4 || code === 700) { // quota exceeded / service busy: Deezer answers 200 with an error object
          const busy = new HttpError(503, 'Deezer is busy and asked us to wait');
          busy.busy = true;
          throw busy;
        }
        if (code === 800) throw new HttpError(404, 'Not found on Deezer');
        throw new HttpError(502, 'Deezer: ' + (data.error.message || 'error'));
      }
      return data;
    });
  }

  async searchReleases(artist, album) {
    const clean = (v) => String(v || '').replace(/"/g, ' ').trim();
    const parts = [];
    if (clean(artist)) parts.push('artist:"' + clean(artist) + '"');
    if (clean(album)) parts.push('album:"' + clean(album) + '"');
    if (!parts.length) throw new HttpError(400, 'Enter an artist or an album');
    const data = await this._json(`${API}/search/album?q=${encodeURIComponent(parts.join(' '))}&limit=15`);
    return (data.data || []).map((a) => ({
      id: String(a.id), title: a.title || '', artist: (a.artist && a.artist.name) || '', date: '', country: '',
      tracks: a.nb_tracks || 0, label: '', format: a.record_type || ''
    }));
  }

  async getRelease(id) {
    if (!ID.test(String(id || ''))) throw new HttpError(400, 'Invalid Deezer album id');
    const album = await this._json(`${API}/album/${id}`);
    const items = [];
    for (let index = 0; index < 1000; index += 100) {
      const page = await this._json(`${API}/album/${id}/tracks?limit=100&index=${index}`);
      const rows = page.data || [];
      items.push(...rows);
      if (!rows.length || items.length >= (page.total || album.nb_tracks || 0)) break;
    }
    return normalizeDeezer(album, items);
  }

  getCover(release) {
    return fetchCover({
      url: release.coverUrl, hosts: ['dzcdn.net', 'deezer.com'], service: 'Deezer', httpGet: this.httpGet,
      userAgent: this.getUserAgent(), retry: (attempt) => this._retry(attempt)
    });
  }
}

module.exports = { Deezer, normalizeDeezer };

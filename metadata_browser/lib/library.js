'use strict';

const { parsePairs, parseSongs } = require('./mpd');

// Reads the library through MPD. Cached values are dropped whenever MPD
// reports a newer database update time.
class Library {
  constructor(client) {
    this.client = client;
    this.cache = new Map();
    this.dbUpdate = null;
  }

  async fresh() {
    const pairs = parsePairs(await this.client.run('stats'));
    const stamp = (pairs.find(([k]) => k === 'db_update') || [])[1] || null;
    if (stamp !== this.dbUpdate) {
      this.cache.clear();
      this.dbUpdate = stamp;
    }
  }

  async cached(key, load) {
    await this.fresh();
    if (!this.cache.has(key)) this.cache.set(key, await load());
    return this.cache.get(key);
  }

  // Tag names MPD reads, in MPD's own spelling.
  tagTypes() {
    return this.cached('tagtypes', async () =>
      parsePairs(await this.client.run('tagtypes'))
        .filter(([k]) => k === 'tagtype')
        .map(([, v]) => v));
  }

  async canonicalTag(tag) {
    const found = (await this.tagTypes()).find((t) => t.toLowerCase() === String(tag).toLowerCase());
    if (!found) throw new Error(`metadata_browser: MPD has no tag ${tag}`);
    return found;
  }

  async values(tag) {
    const name = await this.canonicalTag(tag);
    return this.cached(`values:${name}`, async () =>
      parsePairs(await this.client.run('list', [name]))
        .filter(([k]) => k === name)
        .map(([, v]) => v));
  }

  // [{ albumArtist, album }] for the songs a filter matches.
  async albums(filter) {
    const args = filter ? ['Album', filter, 'group', 'AlbumArtist'] : ['Album', 'group', 'AlbumArtist'];
    const albums = [];
    let albumArtist = '';
    for (const [key, value] of parsePairs(await this.client.run('list', args))) {
      if (key === 'AlbumArtist') albumArtist = value;
      else if (key === 'Album' && value !== '') albums.push({ albumArtist, album: value });
    }
    return albums;
  }

  async songs(filter) {
    return parseSongs(await this.client.run('find', [filter]));
  }

  close() {
    this.client.close();
    this.cache.clear();
  }
}

module.exports = { Library };

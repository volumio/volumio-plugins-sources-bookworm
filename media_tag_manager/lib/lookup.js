'use strict';

const { HttpError } = require('./fsutil');
const { normalizeMusicBrainz } = require('./release');
const { Deezer } = require('./sources/deezer');
const { Discogs } = require('./sources/discogs');

/** MusicBrainz, wrapped so it looks like the other sources. */
function musicbrainzSource(mb) {
  return {
    id: 'musicbrainz',
    label: 'MusicBrainz',
    searchReleases: (artist, album) => mb.searchReleases(artist, album),
    getRelease: async (id) => normalizeMusicBrainz(await mb.getRelease(id)),
    getCover: (release) => mb.getCover(release.id)
  };
}

/**
 * The places album information can come from. MusicBrainz is always on; Deezer needs no key and can be
 * switched off; Discogs is on once an access token is saved. `sources` replaces them (used by the tests).
 */
class Lookup {
  constructor({ mb, getConfig, logger, getUserAgent, sources }) {
    this.getConfig = getConfig;
    this.sources = sources || {
      musicbrainz: musicbrainzSource(mb),
      deezer: new Deezer({ logger, getUserAgent }),
      discogs: new Discogs({ logger, getUserAgent, getToken: () => String(getConfig().discogsToken || '') })
    };
  }

  list() {
    const cfg = this.getConfig();
    return [
      { id: 'musicbrainz', label: 'MusicBrainz', enabled: true, note: '' },
      { id: 'deezer', label: 'Deezer', enabled: cfg.useDeezer !== false, note: 'Switched off in the plugin settings' },
      { id: 'discogs', label: 'Discogs', enabled: !!String(cfg.discogsToken || '').trim(), note: 'Add a Discogs token in the plugin settings' }
    ].filter((s) => this.sources[s.id]);
  }

  get(id) {
    const info = this.list().find((s) => s.id === id);
    if (!info) throw new HttpError(400, 'Unknown source');
    if (!info.enabled) throw new HttpError(403, info.label + ' is not available: ' + info.note.toLowerCase());
    return this.sources[id];
  }
}

module.exports = { Lookup, musicbrainzSource };

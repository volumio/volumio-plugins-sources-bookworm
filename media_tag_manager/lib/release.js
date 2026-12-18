'use strict';

/**
 * The one release format every source is converted into, so matching and previews work the same for all:
 * { source, id, title, artist, date, genres: [..], label, coverUrl,
 *   tracks: [{ disc, pos, title, artist }] }
 */

function credit(list) {
  if (!Array.isArray(list)) return '';
  return list.map((c) => (c.name || (c.artist && c.artist.name) || '') + (c.joinphrase || '')).join('').trim();
}

function normalizeMusicBrainz(release) {
  const tracks = [];
  (release.media || []).forEach((medium) => (medium.tracks || []).forEach((t) => tracks.push({
    disc: medium.position || 1,
    pos: parseInt(t.number, 10) || t.position,
    title: t.title || (t.recording && t.recording.title) || '',
    artist: credit(t['artist-credit'] || (t.recording && t.recording['artist-credit']))
  })));
  const genres = (release.genres || []).slice().sort((a, b) => (b.count || 0) - (a.count || 0)).map((g) => g.name);
  return {
    source: 'musicbrainz', id: release.id, title: release.title || '', artist: credit(release['artist-credit']),
    date: release.date || '', genres, label: '', coverUrl: '', tracks
  };
}

function isNormalized(release) {
  return !!release && Array.isArray(release.tracks) && !release.media;
}

module.exports = { credit, normalizeMusicBrainz, isNormalized };

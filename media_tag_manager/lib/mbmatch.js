'use strict';

const { FIELDS } = require('./fsutil');
const { isNormalized, normalizeMusicBrainz } = require('./release');

function norm(text) {
  return String(text || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '');
}

function nameWithoutNumber(name) {
  return name.replace(/\.[^.]+$/, '').replace(/^\d+[\s.\-_]*/, '');
}

function leadingNumber(name) {
  const m = /^(\d{1,3})\b/.exec(name);
  return m ? parseInt(m[1], 10) : null;
}

/**
 * Match the selected files to the tracks of a MusicBrainz release and work
 * out the tag changes. groups: { titles, artists, album, numbers, genre }.
 * Matching order: same title, then same track (and disc) number, then list
 * order when the counts are equal.
 */
function plan(tracks, rawRelease, groups) {
  const g = Object.assign({ titles: true, artists: true, album: true, numbers: true, genre: false }, groups);
  // a MusicBrainz answer is converted; releases from the other sources are already in the common format
  const release = isNormalized(rawRelease) ? rawRelease : normalizeMusicBrainz(rawRelease);
  const flat = release.tracks.map((t) => ({ disc: t.disc || 1, pos: t.pos, title: t.title || '', artist: t.artist || '' }));
  const multi = new Set(flat.map((t) => t.disc)).size > 1;

  const used = new Set();
  const match = new Array(tracks.length).fill(null);
  const claim = (i, j) => { match[i] = flat[j]; used.add(j); };

  tracks.forEach((t, i) => {
    const wanted = norm((t.tags && t.tags.title) || nameWithoutNumber(t.name));
    if (!wanted) return;
    const j = flat.findIndex((f, k) => !used.has(k) && norm(f.title) === wanted);
    if (j >= 0) claim(i, j);
  });
  tracks.forEach((t, i) => {
    if (match[i]) return;
    const n = parseInt(t.tags && t.tags.tracknumber, 10) || leadingNumber(t.name);
    const d = parseInt(t.tags && t.tags.discnumber, 10);
    if (!n) return;
    const j = flat.findIndex((f, k) => !used.has(k) && f.pos === n && (!multi || (d && f.disc === d)));
    if (j >= 0) claim(i, j);
  });
  if (tracks.length === flat.length) {
    tracks.forEach((t, i) => { if (!match[i] && !used.has(i)) claim(i, i); });
  }

  const albumArtist = release.artist || '';
  const genres = (release.genres || []).slice(0, 2);

  return tracks.map((t, i) => {
    const before = {};
    FIELDS.forEach((f) => { before[f] = (t.tags && t.tags[f]) || ''; });
    const hit = match[i];
    const after = Object.assign({}, before);
    if (hit) {
      if (g.titles && hit.title) after.title = hit.title;
      if (g.artists && hit.artist) after.artist = hit.artist;
      if (g.album) {
        if (release.title) after.album = release.title;
        if (albumArtist) after.albumartist = albumArtist;
        if (release.date) after.date = release.date;
      }
      if (g.numbers) {
        if (hit.pos) after.tracknumber = String(hit.pos);
        if (multi) after.discnumber = String(hit.disc);
      }
      if (g.genre && genres.length) after.genre = genres.join('; ');
    }
    const changes = {};
    FIELDS.forEach((f) => { if (after[f] !== before[f]) changes[f] = after[f]; });
    return { path: t.path, name: t.name, before, changes, matched: !!hit, note: hit ? null : 'No matching track on this release' };
  });
}

module.exports = { plan, norm };

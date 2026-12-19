'use strict';

const path = require('path');

const ID = 'metadata_browser';
const ROOT = `music_service/${ID}`;

// Tags a user can switch on. MPD only offers the ones it was built with and
// configured to read, so the root page checks `tagtypes` before showing one.
const CANDIDATE_TAGS = [
  { tag: 'Composer', icon: 'fa fa-pencil', on: true },
  { tag: 'Conductor', icon: 'fa fa-music', on: true },
  { tag: 'Performer', icon: 'fa fa-user', on: true },
  { tag: 'Ensemble', icon: 'fa fa-users', on: false },
  { tag: 'Work', icon: 'fa fa-book', on: false },
  { tag: 'Genre', icon: 'fa fa-tags', on: true },
  { tag: 'Mood', icon: 'fa fa-smile-o', on: false },
  { tag: 'Date', icon: 'fa fa-calendar', on: true },
  { tag: 'OriginalDate', icon: 'fa fa-calendar-o', on: false },
  { tag: 'Label', icon: 'fa fa-building-o', on: true },
  { tag: 'Grouping', icon: 'fa fa-th-list', on: false },
  { tag: 'AlbumArtist', icon: 'fa fa-user-circle-o', on: false },
];

const DATE_TAGS = new Set(['date', 'originaldate']);
const GROUP_THRESHOLD = 100;
const MAX_ITEMS = 2000;

const isDateTag = (tag) => DATE_TAGS.has(String(tag).toLowerCase());

// ---- URIs -------------------------------------------------------------
// Every value goes through seg(): a leading "x" keeps an empty value from
// making an empty path segment, and encodeURIComponent keeps "/" out of it.
const seg = (value) => 'x' + encodeURIComponent(String(value));
const unseg = (segment) => decodeURIComponent(String(segment).slice(1));

const uris = {
  root: () => ROOT,
  recent: () => `${ROOT}/recent`,
  tag: (tag) => `${ROOT}/tag/${tag}`,
  group: (tag, key) => `${ROOT}/tag/${tag}/group/${seg(key)}`,
  value: (tag, value) => `${ROOT}/value/${tag}/${seg(value)}`,
  album: (albumArtist, album) => `${ROOT}/album/${seg(albumArtist)}/${seg(album)}`,
  track: (file) => `${ROOT}/track/${seg(file)}`,
};

function parseUri(uri) {
  const clean = String(uri || '').replace(/\/+$/, '');
  if (clean === ROOT) return { view: 'root' };
  if (!clean.startsWith(ROOT + '/')) return { view: 'unknown' };
  const p = clean.slice(ROOT.length + 1).split('/');
  try {
    if (p[0] === 'recent' && p.length === 1) return { view: 'recent' };
    if (p[0] === 'tag' && p.length === 2) return { view: 'tag', tag: p[1] };
    if (p[0] === 'tag' && p[2] === 'group' && p.length === 4) {
      return { view: 'group', tag: p[1], key: unseg(p[3]) };
    }
    if (p[0] === 'value' && p.length === 3) return { view: 'value', tag: p[1], value: unseg(p[2]) };
    if (p[0] === 'album' && p.length === 3) {
      return { view: 'album', albumArtist: unseg(p[1]), album: unseg(p[2]) };
    }
    if (p[0] === 'track' && p.length === 2) return { view: 'track', file: unseg(p[1]) };
  } catch (e) {
    return { view: 'unknown' };
  }
  return { view: 'unknown' };
}

// ---- MPD filter expressions ------------------------------------------
const filterString = (v) => String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"');

function valueFilter(tag, value) {
  if (isDateTag(tag) && /^\d{4}$/.test(value)) return `(${tag} =~ "^${value}")`;
  return `(${tag} == "${filterString(value)}")`;
}

const albumFilter = (albumArtist, album) =>
  `((AlbumArtist == "${filterString(albumArtist)}") AND (Album == "${filterString(album)}"))`;

const fileFilter = (file) => `(file == "${filterString(file)}")`;

const modifiedSinceFilter = (unixSeconds) => `(modified-since "${Math.floor(unixSeconds)}")`;

// ---- Sorting and grouping --------------------------------------------
function sortKey(text, ignoreArticles) {
  let s = String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  if (ignoreArticles) s = s.replace(/^(the|a|an)\s+/, '');
  return s;
}

function compareText(a, b, ignoreArticles) {
  const ka = sortKey(a, ignoreArticles);
  const kb = sortKey(b, ignoreArticles);
  if (ka < kb) return -1;
  if (ka > kb) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

// For date tags, reduce values such as "1959-08-17" to unique years.
function normalizeValues(tag, values) {
  if (!isDateTag(tag)) return Array.from(new Set(values.filter((v) => v !== '')));
  const years = new Set();
  for (const v of values) {
    const m = /^(\d{4})/.exec(v);
    if (m) years.add(m[1]);
  }
  return Array.from(years);
}

function groupKey(tag, value, ignoreArticles) {
  if (isDateTag(tag)) return value.slice(0, 3) + '0';
  const first = sortKey(value, ignoreArticles).charAt(0);
  return /[a-z]/.test(first) ? first.toUpperCase() : '#';
}

function sortValues(tag, values, ignoreArticles) {
  const out = values.slice();
  if (isDateTag(tag)) return out.sort().reverse();
  return out.sort((a, b) => compareText(a, b, ignoreArticles));
}

function groupLabel(tag, key) {
  return isDateTag(tag) ? `${key}s` : key;
}

// ---- Album art ---------------------------------------------------------
const enc = encodeURIComponent;

function albumArt(artist, album, file) {
  const web = `/albumart?web=${enc(artist || '')}/${enc(album || '')}/large`;
  if (!file) return web;
  return `${web}&path=${enc('/mnt/' + path.posix.dirname(file))}`;
}

// ---- Songs -------------------------------------------------------------
const num = (v) => {
  const n = parseInt(String(v || '0'), 10);
  return Number.isNaN(n) ? 0 : n;
};

function compareSongs(a, b) {
  return (
    compareText(a.albumartist || a.artist || '', b.albumartist || b.artist || '', true) ||
    compareText(a.album || '', b.album || '', true) ||
    num(a.disc) - num(b.disc) ||
    num(a.track) - num(b.track) ||
    (a.file < b.file ? -1 : a.file > b.file ? 1 : 0)
  );
}

function songTitle(song) {
  return song.title || path.posix.basename(song.file).replace(/\.[^.]+$/, '');
}

function songItem(song) {
  const seconds = Math.round(parseFloat(song.duration || song.time || '0')) || 0;
  return {
    service: ID,
    type: 'song',
    title: songTitle(song),
    artist: song.artist || song.albumartist || '',
    album: song.album || '',
    albumart: albumArt(song.albumartist || song.artist, song.album, song.file),
    uri: uris.track(song.file),
    duration: seconds,
    icon: 'fa fa-music',
  };
}

function queueItem(song) {
  const seconds = Math.round(parseFloat(song.duration || song.time || '0')) || 0;
  return {
    service: 'mpd',
    type: 'track',
    uri: song.file,
    name: songTitle(song),
    title: songTitle(song),
    artist: song.artist || song.albumartist || '',
    album: song.album || '',
    albumart: albumArt(song.albumartist || song.artist, song.album, song.file),
    duration: seconds,
    trackType: path.posix.extname(song.file).slice(1).toLowerCase(),
  };
}

module.exports = {
  ID,
  ROOT,
  CANDIDATE_TAGS,
  GROUP_THRESHOLD,
  MAX_ITEMS,
  isDateTag,
  seg,
  unseg,
  uris,
  parseUri,
  filterString,
  valueFilter,
  albumFilter,
  fileFilter,
  modifiedSinceFilter,
  sortKey,
  compareText,
  normalizeValues,
  groupKey,
  sortValues,
  groupLabel,
  albumArt,
  compareSongs,
  songItem,
  queueItem,
};

'use strict';

/*
 * Smart Playlist - Volumio plugin
 *
 * Builds a playlist from the MPD music library using rules:
 *   - genres to include / exclude (several, picked from a checkbox dropdown)
 *   - release year range (an "era", e.g. 1980-1989)
 *   - max tracks per artist, max tracks per album, max albums per artist
 *   - optional minimum track length, no same artist back to back
 *
 * The plugin serves its own small web page (default port 3410) with the controls, because Volumio's settings pages
 * have no multi-select. The page previews the tracks and only writes the playlist (/data/playlist/<name>) when you
 * click Save. The Volumio settings page just links to it.
 *
 * It is also a music_service plugin: it adds a "Smart Playlist" source to Volumio's Browse, where you can open a new
 * mix built from the saved rules, save it, and play or open the smart playlists saved earlier.
 */

var net = require('net');
var fs = require('fs');
var path = require('path');
var os = require('os');
var http = require('http');
var crypto = require('crypto');

// kew ships inside the plugin; v-conf (GPL-3.0) is taken from Volumio itself.
var libQ = require('kew');
var VConf = require('/volumio/node_modules/v-conf');

module.exports = ControllerSmartPlaylist;

var LOG = '[smart_playlist] ';
var PLAYLIST_DIR = '/data/playlist';
var PAGE_SIZE = 1000;                 // MPD results are fetched in pages to stay below MPD's output buffer limit
var GENRE_CACHE_MS = 10 * 60 * 1000;
var MAX_BODY = 200 * 1024;
var MAX_PREVIEWS = 10;
var HISTORY_MAX = 20;                // how many saved lists are remembered at most
var PLUGIN_ROUTE = '/plugin/music_service-smart_playlist';   // the plugin's settings page inside the Volumio web interface
var BROWSE_ROOT = 'music_service/smart_playlist';            // every URI this plugin hands to Volumio starts with this
var BROWSE_ICON = 'music_service/smart_playlist/smart_playlist.png';   // icon of the Browse source, relative to /data/plugins
var MAX_MIXES = 30;                  // mixes opened in Browse that are kept so their tracks can be played or saved
var SAVED_MAX = 200;                 // smart playlists remembered for the Browse list
var KEEP_TAGS = { file: 1, Artist: 1, AlbumArtist: 1, Album: 1, Title: 1, Track: 1, Date: 1,
  OriginalDate: 1, Genre: 1, Time: 1, duration: 1, songs: 1 };

var DEFAULTS = {
  genres: '',
  exclude_genres: '',
  genre_contains: false,
  year_from: 0,
  year_to: 0,
  original_year: true,
  track_count: 50,
  max_per_artist: 3,
  max_per_album: 2,
  max_albums_per_artist: 2,
  min_duration: 0,
  avoid_recent: 3,
  spread_artists: true,
  playlist_name: 'Smart Playlist',
  web_port: 3410
};

function ControllerSmartPlaylist(context) {
  this.context = context;
  this.commandRouter = context.coreCommand;
  this.logger = context.logger;
  this.config = new VConf();
  this.mpd = { host: '127.0.0.1', port: 6600 };
  this.playlistDir = PLAYLIST_DIR;
  this.last = null;
  this.busy = false;
  this.previews = {};
  this.mixes = {};
  this.saved = [];
  this.browseName = null;
  this.history = [];
  this.genreCache = null;
  this.genrePending = null;
  this.server = null;
  this.webError = null;
}

/* ---------- Volumio plugin lifecycle ---------- */

ControllerSmartPlaylist.prototype.onVolumioStart = function () {
  var configFile = this.commandRouter.pluginManager.getConfigurationFile(this.context, 'config.json');
  try { this.config.loadFile(configFile); } catch (e) { this.log('Could not load config, using defaults: ' + e); }
  this.loadLast();
  this.loadHistory();
  this.loadSaved();
  return libQ.resolve();
};

ControllerSmartPlaylist.prototype.onStart = function () {
  this.startWeb();
  this.addToBrowseSources();
  return libQ.resolve();
};

ControllerSmartPlaylist.prototype.onStop = function () {
  this.removeFromBrowseSources();
  this.stopWeb();
  return libQ.resolve();
};

ControllerSmartPlaylist.prototype.getConfigurationFiles = function () { return ['config.json']; };

/* ---------- Helpers: config, i18n, logging ---------- */

ControllerSmartPlaylist.prototype.cfg = function (key) {
  var v;
  try { v = this.config.get(key); } catch (e) { v = undefined; }
  return (v === undefined || v === null) ? DEFAULTS[key] : v;
};

ControllerSmartPlaylist.prototype.persistConfig = function () {
  if (typeof this.config.save === 'function') {
    try { this.config.save(); } catch (e) { /* autosave */ }
  }
};

// Language files are i18n/strings_<code>.json. A code like "pt_BR" or "zh-TW" falls back to its base language, and
// anything missing falls back to English. Only plain codes are accepted (the code ends up in a file name).
function langCandidates(code) {
  var c = String(code || '').trim();
  if (!/^[A-Za-z]{2,3}([_-][A-Za-z0-9]{2,8})?$/.test(c)) return ['en'];
  var out = [c, c.toLowerCase()];
  var base = c.toLowerCase().split(/[_-]/)[0];
  if (out.indexOf(base) < 0) out.push(base);
  if (out.indexOf('en') < 0) out.push('en');
  return out;
}

ControllerSmartPlaylist.prototype.strings = function (code) {
  var cands = langCandidates(code);
  var key = cands[0];
  this.stringCache = this.stringCache || {};
  if (this.stringCache[key]) return this.stringCache[key];
  var load = function (c) {
    try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'i18n', 'strings_' + c + '.json'), 'utf8')); }
    catch (e) { return null; }
  };
  var merged = load('en') || {};
  for (var i = 0; i < cands.length; i++) {
    var d = cands[i] === 'en' ? null : load(cands[i]);
    if (d) { merged = Object.assign({}, merged, d); break; }
  }
  this.stringCache[key] = merged;
  return merged;
};

ControllerSmartPlaylist.prototype.volumioLang = function () {
  try { return this.commandRouter.sharedVars.get('language_code') || 'en'; } catch (e) { return 'en'; }
};

ControllerSmartPlaylist.prototype.t = function (key, vars) {
  var text = this.strings(this.volumioLang())[key] || key;
  Object.keys(vars || {}).forEach(function (k) { text = text.split('{' + k + '}').join(String(vars[k])); });
  return text;
};

ControllerSmartPlaylist.prototype.log = function (msg) {
  try { this.logger.info(LOG + msg); } catch (e) { /* logger unavailable */ }
};

ControllerSmartPlaylist.prototype.toast = function (type, msg) {
  try { this.commandRouter.pushToastMessage(type, this.t('PLUGIN_NAME'), msg); } catch (e) { /* ignore */ }
};

ControllerSmartPlaylist.prototype.version = function () {
  try { return require('./package.json').version; } catch (e) { return ''; }
};

ControllerSmartPlaylist.prototype.dataDir = function () {
  try {
    return path.dirname(this.commandRouter.pluginManager.getConfigurationFile(this.context, 'config.json'));
  } catch (e) { return null; }
};

ControllerSmartPlaylist.prototype.loadLast = function () {
  var dir = this.dataDir();
  if (!dir) return;
  try { this.last = JSON.parse(fs.readFileSync(path.join(dir, 'last.json'), 'utf8')); } catch (e) { /* none yet */ }
};

// The tracks of the lists you saved recently, so new lists can steer clear of them. Stored in history.json.
ControllerSmartPlaylist.prototype.loadHistory = function () {
  var dir = this.dataDir();
  if (!dir) return;
  try {
    var h = JSON.parse(fs.readFileSync(path.join(dir, 'history.json'), 'utf8'));
    if (Array.isArray(h)) {
      this.history = h.filter(function (e) { return e && Array.isArray(e.files); }).slice(-HISTORY_MAX);
    }
  } catch (e) { /* none yet */ }
};

ControllerSmartPlaylist.prototype.saveHistory = function () {
  var dir = this.dataDir();
  if (!dir) return;
  try { fs.writeFileSync(path.join(dir, 'history.json'), JSON.stringify(this.history)); } catch (e) { /* ignore */ }
};

ControllerSmartPlaylist.prototype.recordHistory = function (name, tracks) {
  this.history.push({ at: Date.now(), name: name, files: tracks.map(function (t) { return t.file; }) });
  while (this.history.length > HISTORY_MAX) this.history.shift();
  this.saveHistory();
};

ControllerSmartPlaylist.prototype.clearHistory = function () {
  this.history = [];
  this.saveHistory();
};

// Set of files that were in the last `n` saved lists.
ControllerSmartPlaylist.prototype.recentFiles = function (n) {
  var set = {};
  this.history.slice(-n).forEach(function (e) { e.files.forEach(function (f) { set[f] = 1; }); });
  return set;
};

ControllerSmartPlaylist.prototype.saveLast = function () {
  var dir = this.dataDir();
  if (!dir) return;
  try { fs.writeFileSync(path.join(dir, 'last.json'), JSON.stringify(this.last)); } catch (e) { /* ignore */ }
};

// The names of the playlists this plugin saved, newest first (saved.json). The Browse source lists only these, so
// it doesn't repeat every playlist of Volumio. An older install has no saved.json yet: it is filled from the lists the
// plugin remembers (history.json and the last result).
ControllerSmartPlaylist.prototype.loadSaved = function () {
  var dir = this.dataDir();
  var names = [];
  var found = false;
  if (dir) {
    try {
      var list = JSON.parse(fs.readFileSync(path.join(dir, 'saved.json'), 'utf8'));
      if (Array.isArray(list)) { names = list.filter(function (n) { return typeof n === 'string' && n; }); found = true; }
    } catch (e) { /* none yet */ }
  }
  if (!found) {
    var seen = {};
    var add = function (n) { if (n && !seen[n.toLowerCase()]) { seen[n.toLowerCase()] = 1; names.push(n); } };
    if (this.last && this.last.name) add(this.last.name);
    this.history.slice().reverse().forEach(function (e) { add(e.name); });
  }
  this.saved = names.slice(0, SAVED_MAX);
};

ControllerSmartPlaylist.prototype.writeSaved = function () {
  var dir = this.dataDir();
  if (!dir) return;
  try { fs.writeFileSync(path.join(dir, 'saved.json'), JSON.stringify(this.saved)); } catch (e) { /* ignore */ }
};

ControllerSmartPlaylist.prototype.rememberSaved = function (name) {
  var key = name.toLowerCase();
  this.saved = this.saved.filter(function (n) { return n.toLowerCase() !== key; });
  this.saved.unshift(name);
  if (this.saved.length > SAVED_MAX) this.saved.length = SAVED_MAX;
  this.writeSaved();
};

// Saved smart playlists that still exist in Volumio (one you deleted there is skipped), newest first.
ControllerSmartPlaylist.prototype.savedLists = function () {
  var exist = {};
  this.listPlaylists().forEach(function (n) { exist[n.toLowerCase()] = n; });
  var out = [];
  this.saved.forEach(function (n) {
    var real = exist[n.toLowerCase()];
    if (real && out.indexOf(real) < 0) out.push(real);
  });
  return out;
};

/* ---------- Rules (what the page sends and what is stored) ---------- */

function splitList(text) {
  return String(text || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
}

function uniq(list) {
  var out = [];
  list.forEach(function (g) { if (g && out.indexOf(g) < 0) out.push(g); });
  return out;
}

// Genre lists are stored as a JSON array; plain "a, b" text from older versions is still understood.
function parseGenreList(v) {
  if (Array.isArray(v)) return uniq(v.map(function (x) { return String(x).trim(); }));
  var text = String(v || '').trim();
  if (!text) return [];
  if (text.charAt(0) === '[') {
    try { return uniq(JSON.parse(text).map(function (x) { return String(x).trim(); })); } catch (e) { /* fall through */ }
  }
  return uniq(splitList(text));
}

function toInt(v, def, min, max) {
  var n = parseInt(v, 10);
  if (isNaN(n)) n = def;
  return Math.min(Math.max(n, min), max);
}

function toBool(v, def) {
  if (v === true || v === 'true') return true;
  if (v === false || v === 'false') return false;
  return def;
}

// Cleans rules coming from the page (or the config). `base` supplies values missing from `input`.
function normalizeRules(input, base) {
  input = input || {};
  base = base || {};
  var pick = function (k) { return input[k] !== undefined ? input[k] : (base[k] !== undefined ? base[k] : DEFAULTS[k]); };
  var rules = {
    genres: parseGenreList(pick('genres')),
    exclude_genres: parseGenreList(pick('exclude_genres')),
    genre_contains: toBool(pick('genre_contains'), DEFAULTS.genre_contains),
    year_from: toInt(pick('year_from'), 0, 0, 3000),
    year_to: toInt(pick('year_to'), 0, 0, 3000),
    original_year: toBool(pick('original_year'), DEFAULTS.original_year),
    track_count: toInt(pick('track_count'), DEFAULTS.track_count, 1, 1000),
    max_per_artist: toInt(pick('max_per_artist'), DEFAULTS.max_per_artist, 0, 1000),
    max_per_album: toInt(pick('max_per_album'), DEFAULTS.max_per_album, 0, 1000),
    max_albums_per_artist: toInt(pick('max_albums_per_artist'), DEFAULTS.max_albums_per_artist, 0, 1000),
    min_duration: toInt(pick('min_duration'), 0, 0, 3600),
    avoid_recent: toInt(pick('avoid_recent'), DEFAULTS.avoid_recent, 0, HISTORY_MAX),
    spread_artists: toBool(pick('spread_artists'), DEFAULTS.spread_artists),
    playlist_name: String(pick('playlist_name') || DEFAULTS.playlist_name).trim() || DEFAULTS.playlist_name
  };
  if (rules.year_from && rules.year_to && rules.year_from > rules.year_to) {   // 1989..1980 -> 1980..1989
    var tmp = rules.year_from; rules.year_from = rules.year_to; rules.year_to = tmp;
  }
  return rules;
}

ControllerSmartPlaylist.prototype.rulesFromConfig = function () {
  var self = this;
  var raw = {};
  Object.keys(DEFAULTS).forEach(function (k) { raw[k] = self.cfg(k); });
  return normalizeRules(raw);
};

ControllerSmartPlaylist.prototype.saveRules = function (rules) {
  var self = this;
  Object.keys(rules).forEach(function (k) {
    if (!DEFAULTS.hasOwnProperty(k)) return;
    var v = rules[k];
    if (k === 'genres' || k === 'exclude_genres') v = JSON.stringify(v);
    self.config.set(k, v);
  });
  this.persistConfig();
};

/* ---------- MPD access ---------- */

function mpdQuote(arg) {
  return '"' + String(arg).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

// Runs one MPD command and returns the records. A new record starts at each line whose key equals startKey.
ControllerSmartPlaylist.prototype.mpdRun = function (command, startKey, timeoutMs) {
  var self = this;
  return new Promise(function (resolve, reject) {
    var records = [];
    var cur = null;
    var buf = '';
    var sent = false;
    var done = false;
    var s = net.connect({ host: self.mpd.host, port: self.mpd.port });
    s.setEncoding('utf8');
    var fin = function (err) {
      if (done) return;
      done = true;
      s.destroy();
      if (err) reject(err); else resolve(records);
    };
    s.setTimeout(timeoutMs || 60000, function () { fin(new Error('MPD timeout')); });
    s.on('error', fin);
    s.on('data', function (chunk) {
      buf += chunk;
      var idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        var line = buf.slice(0, idx);
        buf = buf.slice(idx + 1);
        if (!sent) {
          if (line.indexOf('OK MPD') === 0) { self.mpdVersion = line.slice(7); sent = true; s.write(command + '\n'); }
          continue;
        }
        if (line === 'OK') { if (cur) records.push(cur); return fin(); }
        if (line.indexOf('ACK') === 0) return fin(new Error(line));
        var i = line.indexOf(': ');
        if (i < 0) continue;
        var k = line.slice(0, i);
        var v = line.slice(i + 2);
        if (k === startKey) {
          if (cur) records.push(cur);
          cur = {};
        }
        if (!cur || !KEEP_TAGS[k] && k !== startKey) continue;
        if (cur[k] === undefined) cur[k] = v;
        else if (k === 'Genre' || k === 'Artist') cur[k] += ';' + v;   // multi-valued tags
      }
    });
  });
};

ControllerSmartPlaylist.prototype.listGenres = function () {
  return this.mpdRun('list genre', 'Genre', 30000).then(function (recs) {
    var seen = {};
    recs.forEach(function (r) { if (r.Genre && r.Genre.trim()) seen[r.Genre.trim()] = 1; });
    return Object.keys(seen).sort(function (a, b) { return a.toLowerCase() < b.toLowerCase() ? -1 : 1; });
  });
};

// Genres as Volumio's own Browse -> Genres screen lists them (independent of our MPD connection).
ControllerSmartPlaylist.prototype.volumioGenres = function () {
  var self = this;
  return new Promise(function (resolve) {
    try {
      var p = self.commandRouter.executeOnPlugin('music_service', 'mpd', 'handleBrowseUri', 'genres://');
      Promise.resolve(p).then(function (nav) {
        var names = [];
        var lists = (nav && nav.navigation && nav.navigation.lists) || [];
        lists.forEach(function (l) {
          (l.items || []).forEach(function (i) { if (i && i.title) names.push(String(i.title).trim()); });
        });
        resolve(names);
      }, function () { resolve([]); });
    } catch (e) { resolve([]); }
    setTimeout(function () { resolve([]); }, 20000);
  });
};

// Reads all genres from the library. Layered, because MPD versions differ:
//   1. "list genre"            - names (works everywhere)
//   2. Volumio's genre browser - if 1 gave nothing
//   3. paging through tracks   - if 1 and 2 gave nothing
//   4. "count ... group genre" - optional track counts
// Never throws; problems are logged and returned in .error so the page can show them.
ControllerSmartPlaylist.prototype.genreInfo = async function () {
  var info = { names: [], counts: {}, error: null };
  var seen = {};
  var add = function (n) { n = String(n || '').trim(); if (n && !seen[n]) { seen[n] = 1; info.names.push(n); } };

  try {
    (await this.listGenres()).forEach(add);
  } catch (e) {
    info.error = e.message || String(e);
    this.log('list genre failed: ' + info.error);
  }

  if (!info.names.length) {
    try {
      (await this.volumioGenres()).forEach(add);
      if (info.names.length) { info.error = null; this.log('Genres taken from Volumio browse (genres://)'); }
    } catch (e) { /* next fallback */ }
  }

  if (!info.names.length) {
    try {                                              // fallback: tally the genres of the tracks themselves
      var tally = {};
      for (var start = 0; start < 30000; start += PAGE_SIZE) {
        var page = await this.mpdRun('search ' + mpdQuote("(file contains '/')") + ' window ' + start + ':' + (start + PAGE_SIZE), 'file', 60000);
        page.forEach(function (r) { String(r.Genre || '').split(';').forEach(function (g) { g = g.trim(); if (g) tally[g] = (tally[g] || 0) + 1; }); });
        if (page.length < PAGE_SIZE) break;
      }
      Object.keys(tally).forEach(function (g) { add(g); info.counts[g] = tally[g]; });
      if (info.names.length) info.error = null;
    } catch (e) {
      info.error = info.error || e.message || String(e);
      this.log('genre scan failed: ' + (e.message || e));
    }
  }

  if (info.names.length && !Object.keys(info.counts).length) {
    try {                                              // optional: counts per genre
      var recs = await this.mpdRun('count ' + mpdQuote("(file contains '/')") + ' group genre', 'Genre', 30000);
      recs.forEach(function (r) { if (r.Genre && r.Genre.trim()) info.counts[r.Genre.trim()] = parseInt(r.songs, 10) || 0; });
    } catch (e) {
      this.log('genre counts not available: ' + (e.message || e));
    }
  }
  this.log('Genres found: ' + info.names.length + (info.error ? ' (error: ' + info.error + ')' : ''));
  return info;
};

ControllerSmartPlaylist.prototype.getGenreInfo = function (force) {
  var self = this;
  if (!force && this.genreCache && this.genreCache.info.names.length && Date.now() - this.genreCache.at < GENRE_CACHE_MS) {
    return Promise.resolve(this.genreCache.info);
  }
  if (!this.genrePending) {
    this.genrePending = this.genreInfo().then(function (info) {
      self.genreCache = { at: Date.now(), info: info };
      self.genrePending = null;
      return info;
    }, function (e) { self.genrePending = null; throw e; });
  }
  return this.genrePending;
};

function mpdEscape(v) {   // inside a '...' string of an MPD filter expression
  return String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

// MPD filter for ONE genre (or everything). Older MPD versions (e.g. 0.23) only understand AND in filter
// expressions, not OR, so several genres are fetched with separate queries and merged. Exclusions are applied
// afterwards in JavaScript, which keeps the expressions as simple as possible.
function buildFilter(genre, loose) {
  if (!genre) return "(file contains '/')";   // every library file lives in a sub folder
  return "(Genre " + (loose ? 'contains' : '==') + " '" + mpdEscape(genre) + "')";
}

function genreMatches(recGenre, name, loose) {
  var wanted = String(name).toLowerCase();
  return String(recGenre || '').split(';').some(function (g) {
    g = g.trim().toLowerCase();
    return loose ? g.indexOf(wanted) >= 0 : g === wanted;
  });
}

// Fetches every page of one MPD filter; adds new tracks to `all` (deduplicated through `seen`).
ControllerSmartPlaylist.prototype.fetchFilter = async function (expr, seen, all) {
  var added = 0;
  var take = function (page) {
    page.forEach(function (r) {
      if (r.file && !seen[r.file]) { seen[r.file] = 1; all.push(r); added++; }   // a track can match several genres
    });
  };
  for (var start = 0; ; start += PAGE_SIZE) {
    var page;
    try {
      page = await this.mpdRun('search ' + mpdQuote(expr) + ' window ' + start + ':' + (start + PAGE_SIZE), 'file', 120000);
    } catch (e) {
      if (start > 0) throw e;
      this.log('search with window failed (' + (e.message || e) + '), retrying without paging');
      take(await this.mpdRun('search ' + mpdQuote(expr), 'file', 180000));   // MPD without "window" support
      return added;
    }
    take(page);
    if (page.length < PAGE_SIZE) break;
  }
  return added;
};

ControllerSmartPlaylist.prototype.fetchCandidates = async function (rules) {
  var inc = rules.genres || [];
  var seen = {};
  var all = [];
  if (inc.length) {
    for (var q = 0; q < inc.length; q++) await this.fetchFilter(buildFilter(inc[q], rules.genre_contains), seen, all);
    return all;
  }
  // "All genres": one broad query; if this MPD doesn't answer it, fetch genre by genre instead.
  var got = 0;
  try { got = await this.fetchFilter(buildFilter(null), seen, all); } catch (e) { this.log('Broad query failed: ' + (e.message || e)); }
  if (!got) {
    var names = (await this.getGenreInfo(false)).names;
    for (var g = 0; g < names.length; g++) await this.fetchFilter(buildFilter(names[g], false), seen, all);
  }
  return all;
};

/* ---------- Selection rules ---------- */

function yearOf(rec, preferOriginal) {
  var d = (preferOriginal && rec.OriginalDate) ? rec.OriginalDate : rec.Date;
  var y = parseInt(String(d || '').slice(0, 4), 10);
  return isNaN(y) ? null : y;
}

function norm(s) { return String(s || '').toLowerCase().trim(); }

function toTrack(rec, rules) {
  var artistTag = rec.Artist || '';
  var albumArtist = rec.AlbumArtist || '';
  var various = /^(various( artists)?|va|compilation)$/i.test(albumArtist.trim());
  var artist = (albumArtist && !various) ? albumArtist : (artistTag || albumArtist || 'Unknown Artist');
  var album = rec.Album || '';
  var seconds = parseFloat(rec.duration || rec.Time || 0) || 0;
  return {
    file: rec.file,
    title: rec.Title || path.basename(rec.file),
    artist: artistTag || artist,
    album: album,
    seconds: seconds,
    year: yearOf(rec, rules.original_year),
    artistKey: norm(artist),
    albumKey: norm((albumArtist || artistTag)) + '|' + norm(album || '(no album)'),
    songKey: norm(artistTag || artist) + '|' + norm(rec.Title || rec.file)
  };
}

function shuffle(arr) {
  for (var i = arr.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
  }
  return arr;
}

function limit(v) { return v > 0 ? v : Infinity; }

// Picks tracks in random order while respecting the per-artist / per-album / albums-per-artist caps.
function selectTracks(tracks, rules) {
  var maxArtist = limit(rules.max_per_artist);
  var maxAlbum = limit(rules.max_per_album);
  var maxAlbums = limit(rules.max_albums_per_artist);
  var wanted = rules.track_count;
  var perArtist = {}, perAlbum = {}, albumsOf = {}, songs = {};
  var out = [];
  shuffle(tracks);
  if (rules.avoid_recent > 0) {         // fresh tracks first; tracks from recent lists only fill up what the fresh ones cannot
    var fresh = [], recent = [];
    tracks.forEach(function (t) { (t.recent ? recent : fresh).push(t); });
    tracks = fresh.concat(recent);
  }
  for (var i = 0; i < tracks.length && out.length < wanted; i++) {
    var t = tracks[i];
    if (songs[t.songKey]) continue;                                   // same song twice (single + album version)
    if ((perArtist[t.artistKey] || 0) >= maxArtist) continue;
    if ((perAlbum[t.albumKey] || 0) >= maxAlbum) continue;
    var albums = albumsOf[t.artistKey] || (albumsOf[t.artistKey] = {});
    var albumCount = Object.keys(albums).length;
    if (!albums[t.albumKey] && albumCount >= maxAlbums) continue;
    songs[t.songKey] = 1;
    perArtist[t.artistKey] = (perArtist[t.artistKey] || 0) + 1;
    perAlbum[t.albumKey] = (perAlbum[t.albumKey] || 0) + 1;
    albums[t.albumKey] = 1;
    out.push(t);
  }
  return out;
}

// Reorders so the same artist is not played twice in a row where possible.
function spreadArtists(tracks) {
  var pool = shuffle(tracks.slice());
  var out = [];
  var lastKey = null;
  while (pool.length) {
    var pick = 0;
    for (var i = 0; i < pool.length; i++) {
      if (pool[i].artistKey !== lastKey) { pick = i; break; }
    }
    var t = pool.splice(pick, 1)[0];
    out.push(t);
    lastKey = t.artistKey;
  }
  return out;
}

function statsOf(tracks, candidates) {
  var artists = {}, albums = {};
  tracks.forEach(function (t) { artists[t.artistKey] = 1; albums[t.albumKey] = 1; });
  return { tracks: tracks.length, artists: Object.keys(artists).length, albums: Object.keys(albums).length, candidates: candidates };
}

/* ---------- Build, save, play ---------- */

// Fetches the library tracks that match the rules and picks the playlist. Writes nothing.
ControllerSmartPlaylist.prototype.buildList = async function (rules) {
  var records = await this.fetchCandidates(rules);
  var excluded = rules.exclude_genres || [];
  var from = rules.year_from || 0;
  var to = rules.year_to || 0;
  var tracks = records.filter(function (r) {
    if (!r.file) return false;
    return !excluded.some(function (g) { return genreMatches(r.Genre, g, rules.genre_contains); });
  }).map(function (r) { return toTrack(r, rules); }).filter(function (t) {
    if (rules.min_duration > 0 && t.seconds < rules.min_duration) return false;
    if (from || to) {
      if (t.year === null) return false;
      if (from && t.year < from) return false;
      if (to && t.year > to) return false;
    }
    return true;
  });
  var candidates = tracks.length;
  var recentCount = 0;
  if (rules.avoid_recent > 0 && this.history.length) {
    var recent = this.recentFiles(rules.avoid_recent);
    tracks.forEach(function (t) { if (recent[t.file]) { t.recent = true; recentCount++; } });
  }
  var picked = selectTracks(tracks, rules);
  var recentUsed = picked.filter(function (t) { return t.recent; }).length;
  if (rules.spread_artists) picked = spreadArtists(picked);
  return {
    tracks: picked, stats: statsOf(picked, candidates), fetched: records.length,
    recent: { left: Math.max(0, recentCount - recentUsed), used: recentUsed }
  };
};

ControllerSmartPlaylist.prototype.safeName = function (name) {
  var n = String(name || '').replace(/[\/\\\0]/g, '-').trim();
  return n || DEFAULTS.playlist_name;
};

// Names of all saved playlists: the files in Volumio's playlist folder. Read fresh on every call, so playlists made
// elsewhere in Volumio show up too.
ControllerSmartPlaylist.prototype.listPlaylists = function () {
  var dir = this.playlistDir;
  var names = [];
  var add = function (n) { n = typeof n === 'string' ? n : (n && typeof n.name === 'string' ? n.name : ''); if (n && n.charAt(0) !== '.' && names.indexOf(n) < 0) names.push(n); };
  try {
    fs.readdirSync(dir).forEach(function (f) {
      try { if (fs.statSync(path.join(dir, f)).isFile()) add(f); } catch (e) { /* skip */ }
    });
  } catch (e) { /* folder not there yet */ }
  return names.sort(function (a, b) { return a.toLowerCase() < b.toLowerCase() ? -1 : 1; });
};

// A new name that already exists gets " (2)", " (3)", ... so nothing is overwritten by accident.
ControllerSmartPlaylist.prototype.uniqueName = function (base) {
  var existing = {};
  this.listPlaylists().forEach(function (n) { existing[n.toLowerCase()] = 1; });
  if (!existing[base.toLowerCase()]) return base;
  for (var i = 2; i < 1000; i++) {
    var candidate = base + ' (' + i + ')';
    if (!existing[candidate.toLowerCase()]) return candidate;
  }
  return base + ' (' + Date.now() + ')';
};

// Volumio's own album art address for a library track (Volumio finds the art itself).
ControllerSmartPlaylist.prototype.albumArt = function (t) {
  if (!t || !t.file) return undefined;
  var enc = encodeURIComponent;
  return '/albumart?web=' + enc(t.artist || '') + '/' + enc(t.album || '') + '/extralarge&path=' +
    enc('/' + path.dirname(t.file)) + '&metadata=false';
};

ControllerSmartPlaylist.prototype.writePlaylist = function (name, tracks) {
  var self = this;
  var items = tracks.map(function (t) {
    var item = { service: 'mpd', uri: t.file, title: t.title, artist: t.artist, album: t.album };
    var art = self.albumArt(t);
    if (art) item.albumart = art;
    return item;
  });
  fs.mkdirSync(this.playlistDir, { recursive: true });
  fs.writeFileSync(path.join(this.playlistDir, name), JSON.stringify(items));
};

// Saves the tracks as a playlist. An existing playlist is only replaced when `replace` is true,
// otherwise the new one gets a number added. Returns what actually happened.
ControllerSmartPlaylist.prototype.savePlaylist = function (tracks, wanted, replace, candidates) {
  var base = this.safeName(wanted);
  var match = this.listPlaylists().filter(function (n) { return n.toLowerCase() === base.toLowerCase(); })[0];
  var name = base, replaced = false, renamed = false;
  if (match && replace) { name = match; replaced = true; }
  else if (match) { name = this.uniqueName(base); renamed = true; }
  this.writePlaylist(name, tracks);
  this.recordHistory(name, tracks);
  this.rememberSaved(name);

  var st = statsOf(tracks, candidates || tracks.length);
  this.last = { name: name, tracks: st.tracks, artists: st.artists, albums: st.albums, candidates: st.candidates, at: Date.now() };
  this.saveLast();
  this.log('Saved "' + name + '": ' + st.tracks + ' tracks' + (replaced ? ' (replaced)' : '') + (renamed ? ' (renamed)' : ''));
  return { name: name, renamed: renamed, replaced: replaced };
};

// Plays a saved playlist through Volumio's REST API on this device (cmd=playplaylist). Fire and forget.
ControllerSmartPlaylist.prototype.playPlaylist = function (name) {
  var self = this;
  var req = http.get({
    host: '127.0.0.1', port: 3000, timeout: 10000,
    path: '/api/v1/commands/?cmd=playplaylist&name=' + encodeURIComponent(name)
  }, function (res) {
    res.resume();
    res.on('end', function () {
      if (res.statusCode >= 400) self.log('playPlaylist failed: HTTP ' + res.statusCode);
    });
  });
  req.on('timeout', function () { req.destroy(new Error('timeout')); });
  req.on('error', function (e) { self.log('playPlaylist failed: ' + (e && e.message || e)); });
  return true;
};

ControllerSmartPlaylist.prototype.storePreview = function (tracks, stats) {
  var self = this;
  var id = crypto.randomBytes(6).toString('hex');
  this.previews[id] = { tracks: tracks, stats: stats, at: Date.now() };
  var ids = Object.keys(this.previews).sort(function (a, b) { return self.previews[a].at - self.previews[b].at; });
  while (ids.length > MAX_PREVIEWS) delete this.previews[ids.shift()];
  return id;
};

/* ---------- Buttons on the Volumio settings page ---------- */

// "Generate again and play": builds a new list with the saved rules and refreshes the last playlist.
ControllerSmartPlaylist.prototype.generate = function () {
  var self = this;
  var defer = libQ.defer();
  if (this.busy) return libQ.resolve();
  this.busy = true;
  this.toast('info', this.t('TOAST_GENERATING'));

  (async function () {
    var rules = self.rulesFromConfig();
    var built = await self.buildList(rules);
    if (!built.tracks.length) {
      self.toast('warning', self.t('TOAST_NONE'));
      return;
    }
    var target = (self.last && self.last.name) || rules.playlist_name;
    var res = self.savePlaylist(built.tracks, target, !!self.last, built.stats.candidates);
    var vars = { name: res.name, tracks: built.tracks.length, artists: built.stats.artists, wanted: rules.track_count };
    self.toast(built.tracks.length < rules.track_count ? 'warning' : 'success',
      self.t(built.tracks.length < rules.track_count ? 'TOAST_FEW' : 'TOAST_DONE', vars));
    self.playPlaylist(res.name);
  })().catch(function (err) {
    self.log('Generate failed: ' + err);
    self.toast('error', self.t('TOAST_ERROR', { error: (err && err.message) || err }));
  }).then(function () {
    self.busy = false;
    defer.resolve();
  });

  return defer.promise;
};

ControllerSmartPlaylist.prototype.playLast = function () {
  if (!this.last) {
    this.toast('info', this.t('TOAST_NO_PLAYLIST'));
    return libQ.resolve();
  }
  this.playPlaylist(this.last.name);
  return libQ.resolve();
};

/* ---------- Diagnostics ---------- */

// Asks the MPD a few simple questions and returns the answers as one line of text.
ControllerSmartPlaylist.prototype.diagnoseText = async function () {
  var self = this;
  var lines = [];
  var probe = async function (label, fn) {
    try { lines.push(label + ': ' + await fn()); }
    catch (e) { lines.push(label + ': ERROR ' + (e.message || e)); }
  };
  await probe('list genre', async function () { return (await self.listGenres()).length + ' genres'; });
  await probe('count by genre', async function () {
    var r = await self.mpdRun('count ' + mpdQuote("(file contains '/')") + ' group genre', 'Genre', 30000);
    return r.length + ' genres counted';
  });
  var first = null;
  try { first = (await this.listGenres())[0]; } catch (e) { /* reported above */ }
  if (first) {
    await probe("search (Genre == '" + first + "')", async function () {
      return (await self.mpdRun('search ' + mpdQuote(buildFilter(first, false)) + ' window 0:5', 'file', 30000)).length + ' tracks (max 5 asked)';
    });
  }
  await probe("search (file contains '/')", async function () {
    return (await self.mpdRun('search ' + mpdQuote(buildFilter(null)) + ' window 0:5', 'file', 30000)).length + ' tracks (max 5 asked)';
  });
  var text = 'MPD ' + (this.mpdVersion || '?') + ' | ' + lines.join(' | ');
  this.log('Diagnostics: ' + text);
  return text;
};

ControllerSmartPlaylist.prototype.testLibrary = function () {
  var self = this;
  var defer = libQ.defer();
  this.diagnoseText().then(function (text) {
    self.toast(/ERROR/.test(text) ? 'warning' : 'info', text);
    defer.resolve();
  }, function () { defer.resolve(); });
  return defer.promise;
};

/* ---------- Volumio settings page (launcher for the web page) ---------- */

ControllerSmartPlaylist.prototype.addresses = function () {
  var port = this.cfg('web_port');
  var urls = [];
  var nets = os.networkInterfaces();
  Object.keys(nets).forEach(function (n) {
    (nets[n] || []).forEach(function (a) {
      if ((a.family === 'IPv4' || a.family === 4) && !a.internal) urls.push('http://' + a.address + ':' + port);
    });
  });
  var host = '';
  try { host = os.hostname(); } catch (e) { /* none */ }
  if (host) urls.push('http://' + host + '.local:' + port);
  return urls;
};

ControllerSmartPlaylist.prototype.getUIConfig = function () {
  var self = this;
  var defer = libQ.defer();
  var lang = this.commandRouter.sharedVars.get('language_code');

  this.volumioUiPort().then(function (uiPort) {
    self.commandRouter.i18nJson(
      __dirname + '/i18n/strings_' + lang + '.json',
      __dirname + '/i18n/strings_en.json',
      __dirname + '/UIConfig.json')
      .then(function (uiconf) {
        var urls = self.addresses();
        // The button opens the builder with the address of this settings page, so its Back button returns here.
        var openUrl = '';
        if (urls[0]) {
          var host = urls[0].replace(/^http:\/\//, '').replace(/:\d+$/, '');
          openUrl = urls[0] + '/?back=' + encodeURIComponent(self.settingsUrl(host, uiPort));
        }
        uiconf.sections.forEach(function (sec) {
          if (sec.id === 'section_web') {
            if (self.webError) sec.description = self.t('WEB_ERROR', { error: self.webError }) + ' ' + sec.description;
            // Also as plain text: some Volumio versions do not show the value of read-only boxes or open the button's link
            if (urls.length) sec.description = (sec.description || '') + ' ' + self.t('URL_LABEL') + ': ' + urls.join('   |   ');
          }
          sec.content.forEach(function (el) {
            if (el.id === 'builder_url') el.value = urls.join('   or   ');
            else if (el.id === 'open_builder') el.onClick = { type: 'openUrl', url: openUrl };
            else if (el.id === 'web_port') el.value = self.cfg('web_port');
            else if (el.id === 'last_summary') el.value = self.summaryText();
          });
        });
        defer.resolve(uiconf);
      })
      .fail(function () { defer.reject(new Error('Smart Playlist: UI config failed')); });
  });

  return defer.promise;
};

ControllerSmartPlaylist.prototype.summaryText = function () {
  var l = this.last;
  if (!l) return this.t('RESULT_NONE');
  return l.name + ': ' + l.tracks + ' tracks, ' + l.artists + ' artists, ' + l.albums + ' albums (' +
    l.candidates + ' matching tracks) - ' + new Date(l.at).toLocaleString();
};

// Only the port is configured here; all rules live on the playlist builder page.
ControllerSmartPlaylist.prototype.saveConfig = function (data) {
  data = data || {};
  if (data.web_port !== undefined) {
    var port = parseInt(data.web_port, 10);
    if (isNaN(port) || port < 1024 || port > 65535) {
      this.toast('error', this.t('TOAST_BAD_PORT'));
      return libQ.resolve();
    }
    var changed = port !== this.cfg('web_port');
    this.config.set('web_port', port);
    this.persistConfig();
    if (changed || !this.server) this.startWeb();
  }
  this.toast('success', this.t('TOAST_SAVED'));
  return libQ.resolve();
};

/* ---------- Web server for the playlist builder page ---------- */

ControllerSmartPlaylist.prototype.startWeb = function () {
  var self = this;
  this.stopWeb();
  var port = this.cfg('web_port');
  this.webError = null;
  var srv = http.createServer(function (req, res) {
    self.handleHttp(req, res).catch(function (err) {
      self.log('HTTP handler error: ' + (err && err.stack || err));
      try { sendJson(res, 500, { error: 'Internal error' }); } catch (e) { /* ignore */ }
    });
  });
  srv.on('error', function (e) {
    self.webError = e.code === 'EADDRINUSE' ? 'port ' + port + ' is already in use' : String(e.message || e);
    self.log('Playlist builder could not start: ' + self.webError);
  });
  srv.listen(port, '0.0.0.0', function () { self.log('Playlist builder page on port ' + port); });
  this.server = srv;
};

ControllerSmartPlaylist.prototype.stopWeb = function () {
  var srv = this.server;
  this.server = null;
  if (!srv) return;
  var shut = function () {
    try {
      srv.close();
      if (typeof srv.closeAllConnections === 'function') srv.closeAllConnections();
    } catch (e) { /* ignore */ }
  };
  // A server that is still starting up is closed as soon as it is listening, so it can never stay behind.
  if (srv.listening) shut();
  else srv.once('listening', shut);
};

function sendJson(res, status, obj) {
  var body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}

function readBody(req) {
  return new Promise(function (resolve, reject) {
    var chunks = [];
    var size = 0;
    req.on('data', function (c) {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error('Request too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', function () { resolve(Buffer.concat(chunks).toString('utf8')); });
    req.on('error', reject);
  });
}

ControllerSmartPlaylist.prototype.handleHttp = async function (req, res) {
  var u = new URL(req.url, 'http://localhost');
  var route = u.pathname;

  if (req.method === 'GET' && (route === '/' || route === '/index.html')) {
    var html = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
    res.end(html);
    return;
  }

  if (req.method === 'GET' && route === '/api/state') {
    var q = u.searchParams.get('lang');
    var lang = q && /^[A-Za-z]{2,3}([_-][A-Za-z0-9]{2,8})?$/.test(q) ? q : this.volumioLang();
    return sendJson(res, 200, await this.apiState(u.searchParams.get('refresh') === '1', req.headers.host, lang));
  }
  if (req.method === 'GET' && route === '/api/playlists') {
    return sendJson(res, 200, { playlists: this.listPlaylists() });
  }
  if (req.method === 'GET' && route === '/api/diagnose') {
    return sendJson(res, 200, { text: await this.diagnoseText() });
  }

  if (req.method === 'POST' && route.indexOf('/api/') === 0) {
    // Blocks requests from other web pages: they can't send JSON without a CORS preflight, which we never allow.
    if (!/^application\/json/i.test(req.headers['content-type'] || '')) return sendJson(res, 415, { error: 'JSON expected' });
    var origin = req.headers.origin;
    if (origin && origin.replace(/^https?:\/\//, '') !== req.headers.host) return sendJson(res, 403, { error: 'Forbidden' });
    var body;
    try { body = JSON.parse(await readBody(req) || '{}'); }
    catch (e) { return sendJson(res, e.status || 400, { error: e.status ? e.message : 'Invalid JSON' }); }

    try {
      if (route === '/api/generate') return sendJson(res, 200, await this.apiGenerate(body));
      if (route === '/api/save') return sendJson(res, 200, await this.apiSave(body));
      if (route === '/api/play') return sendJson(res, 200, this.apiPlay(body));
      if (route === '/api/history/clear') { this.clearHistory(); return sendJson(res, 200, { cleared: true }); }
    } catch (e) {
      this.log('API ' + route + ' failed: ' + (e.message || e));
      return sendJson(res, e.status || 500, { error: e.message || String(e), code: e.apiCode });
    }
  }
  sendJson(res, 404, { error: 'Not found' });
};

// Volumio's own web interface: port 80 when something answers there, otherwise 3000 (the port Volumio's node server uses).
ControllerSmartPlaylist.prototype.volumioUiPort = function () {
  var self = this;
  if (this.uiPortCache && Date.now() - this.uiPortCache.at < 5 * 60 * 1000) return Promise.resolve(this.uiPortCache.port);
  return new Promise(function (resolve) {
    var done = false;
    var finish = function (port) {
      if (done) return;
      done = true;
      self.uiPortCache = { port: port, at: Date.now() };
      resolve(port);
    };
    var s = net.connect({ host: '127.0.0.1', port: 80 });
    s.setTimeout(500, function () { s.destroy(); finish(3000); });
    s.once('connect', function () { s.destroy(); finish(80); });
    s.once('error', function () { finish(3000); });
  });
};

// Address of the plugin's settings page in Volumio for a given host, e.g. http://192.168.1.96/plugin/music_service-smart_playlist
ControllerSmartPlaylist.prototype.settingsUrl = function (hostname, uiPort) {
  return hostname ? 'http://' + hostname + (uiPort === 80 ? '' : ':' + uiPort) + PLUGIN_ROUTE : '';
};

// Texts for the builder page: W_* keys (prefix removed) and E_* error keys.
ControllerSmartPlaylist.prototype.pageStrings = function (lang) {
  var all = this.strings(lang);
  var out = {};
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('W_') === 0) out[k.slice(2)] = all[k];
    else if (k.indexOf('E_') === 0) out[k] = all[k];
  });
  return out;
};

ControllerSmartPlaylist.prototype.apiState = async function (refresh, host, lang) {
  var info = await this.getGenreInfo(!!refresh);
  var counts = info.counts;
  var rules = this.rulesFromConfig();
  var names = info.names.slice();
  rules.genres.concat(rules.exclude_genres).forEach(function (n) { if (names.indexOf(n) < 0) names.push(n); });
  names.sort(function (a, b) { return a.toLowerCase() < b.toLowerCase() ? -1 : 1; });
  return {
    version: this.version(),
    lang: lang,
    historyLists: this.history.length,
    strings: this.pageStrings(lang),
    settingsUrl: this.settingsUrl(String(host || '').replace(/:\d+$/, ''), await this.volumioUiPort()),
    rules: rules,
    genres: names.map(function (n) { return { name: n, count: counts[n] || 0 }; }),
    genreError: info.names.length ? null : (info.error || 'the library returned no genres'),
    playlists: this.listPlaylists(),
    last: this.last,
    mpd: this.mpdVersion || ''
  };
};

ControllerSmartPlaylist.prototype.apiGenerate = async function (body) {
  if (this.busy) throw Object.assign(new Error('Another playlist is being built, try again in a moment.'), { status: 409, apiCode: 'BUSY' });
  this.busy = true;
  try {
    var rules = normalizeRules(body && body.rules ? body.rules : body, this.rulesFromConfig());
    this.saveRules(rules);                                    // remembered for the Volumio "Generate again" button
    var built = await this.buildList(rules);
    var id = built.tracks.length ? this.storePreview(built.tracks, built.stats) : null;
    return {
      id: id,
      stats: built.stats,
      recent: built.recent,
      wanted: rules.track_count,
      tracks: built.tracks.map(function (t) {
        return { artist: t.artist, title: t.title, album: t.album, year: t.year, seconds: Math.round(t.seconds) };
      })
    };
  } finally {
    this.busy = false;
  }
};

ControllerSmartPlaylist.prototype.apiSave = async function (body) {
  var prev = this.previews[body && body.id];
  if (!prev) throw Object.assign(new Error('This preview has expired. Generate the playlist again.'), { status: 410, apiCode: 'EXPIRED' });
  var wanted = this.safeName(body.name);
  var res = this.savePlaylist(prev.tracks, wanted, !!body.replace, prev.stats.candidates);
  this.config.set('playlist_name', wanted);
  this.persistConfig();
  var played = body.play ? this.playPlaylist(res.name) : false;
  return { name: res.name, renamed: res.renamed, replaced: res.replaced, played: played, playlists: this.listPlaylists() };
};

ControllerSmartPlaylist.prototype.apiPlay = function (body) {
  var name = this.safeName(body && body.name);
  if (this.listPlaylists().indexOf(name) < 0) throw Object.assign(new Error('Playlist not found'), { status: 404, apiCode: 'NOT_FOUND' });
  return { played: this.playPlaylist(name) };
};

/* ---------- Browse source (Volumio: Browse -> Smart Playlist) ---------- */

// Plugin methods must return kew promises; this wraps a native one.
function toKew(promise) {
  var defer = libQ.defer();
  promise.then(function (v) { defer.resolve(v); }, function (e) { defer.reject(e); });
  return defer.promise;
}

// "music_service/smart_playlist/mix/ab12/3" -> ['mix', 'ab12', '3'] (parts are decoded); null when the URI isn't ours.
function browseParts(uri) {
  var u = String(uri || '').replace(/^\/+|\/+$/g, '');
  if (u !== BROWSE_ROOT && u.indexOf(BROWSE_ROOT + '/') !== 0) return null;
  var rest = u.slice(BROWSE_ROOT.length).replace(/^\/+/, '');
  if (!rest) return [];
  return rest.split('/').map(function (part) {
    try { return decodeURIComponent(part); } catch (e) { return part; }
  });
}

function browseUri() {
  var parts = Array.prototype.slice.call(arguments).map(function (p) { return encodeURIComponent(String(p)); });
  return [BROWSE_ROOT].concat(parts).join('/');
}

// What Volumio plays for one entry: the file goes to MPD, as in the playlists this plugin saves.
function explodeItem(e) {
  var service = e.service || 'mpd';
  var item = { service: service, type: 'track', uri: e.file, name: e.title, title: e.title, artist: e.artist, album: e.album };
  var ext = path.extname(String(e.file || '')).slice(1).toLowerCase();
  if (e.albumart) item.albumart = e.albumart;
  if (ext && service === 'mpd') item.trackType = ext;
  if (e.seconds > 0) item.duration = Math.round(e.seconds);
  return item;
}

function goneError(self) {
  return Object.assign(new Error(self.t('BR_GONE')), { status: 410, apiCode: 'GONE', userMessage: self.t('BR_GONE') });
}

ControllerSmartPlaylist.prototype.browseSource = function () {
  return {
    name: this.t('PLUGIN_NAME'),
    uri: BROWSE_ROOT,
    plugin_type: 'music_service',
    plugin_name: 'smart_playlist',
    albumart: '/albumart?sourceicon=' + BROWSE_ICON
  };
};

ControllerSmartPlaylist.prototype.addToBrowseSources = function () {
  try {
    var source = this.browseSource();
    this.commandRouter.volumioAddToBrowseSources(source);
    this.browseName = source.name;
  } catch (e) { this.log('Could not add the Browse source: ' + (e && e.message || e)); }
};

ControllerSmartPlaylist.prototype.removeFromBrowseSources = function () {
  if (!this.browseName) return;
  try { this.commandRouter.volumioRemoveToBrowseSources(this.browseName); }
  catch (e) { this.log('Could not remove the Browse source: ' + (e && e.message || e)); }
  this.browseName = null;
};

// The tracks of a saved playlist file, in the same shape as the tracks of a new mix.
ControllerSmartPlaylist.prototype.readPlaylist = function (name) {
  var real = this.listPlaylists().filter(function (n) { return n === name; })[0];
  if (!real) throw goneError(this);
  var items;
  try { items = JSON.parse(fs.readFileSync(path.join(this.playlistDir, real), 'utf8')); } catch (e) { throw goneError(this); }
  if (!Array.isArray(items)) throw goneError(this);
  return items.filter(function (i) { return i && typeof i.uri === 'string' && i.uri; }).map(function (i) {
    return { service: i.service || 'mpd', file: i.uri, title: i.title || i.name || path.basename(i.uri),
      artist: i.artist || '', album: i.album || '', albumart: i.albumart, seconds: 0 };
  });
};

ControllerSmartPlaylist.prototype.mixEntries = function (mix) {
  var self = this;
  return mix.tracks.map(function (t) {
    return { service: 'mpd', file: t.file, title: t.title, artist: t.artist, album: t.album,
      albumart: self.albumArt(t), seconds: t.seconds };
  });
};

// Builds a new mix with the rules last used in the playlist builder and keeps it so its tracks can be played or saved.
// Nothing is written to disk and nothing counts as "recent" until the mix is saved.
ControllerSmartPlaylist.prototype.newMix = async function () {
  var self = this;
  var rules = this.rulesFromConfig();
  var built = await this.buildList(rules);
  if (!built.tracks.length) return null;
  var id = crypto.randomBytes(6).toString('hex');
  var mix = { tracks: built.tracks, stats: built.stats, name: rules.playlist_name, at: Date.now(), savedAs: null };
  this.mixes[id] = mix;
  var ids = Object.keys(this.mixes).sort(function (a, b) { return self.mixes[a].at - self.mixes[b].at; });
  while (ids.length > MAX_MIXES) delete this.mixes[ids.shift()];
  return { id: id, mix: mix };
};

ControllerSmartPlaylist.prototype.browsePage = function (lists, prev) {
  return { navigation: { prev: { uri: prev || '/' }, lists: lists } };
};

// Entry page of the source: a new mix, and the smart playlists saved so far.
ControllerSmartPlaylist.prototype.browseRoot = function () {
  var self = this;
  var names = this.savedLists();
  var lists = [{
    title: this.t('PLUGIN_NAME'), icon: 'fa fa-random', availableListViews: ['list', 'grid'],
    items: [{ service: 'smart_playlist', type: 'folder', title: this.t('BR_NEW_MIX'), icon: 'fa fa-random', uri: browseUri('new') }]
  }];
  lists.push({
    title: names.length ? this.t('BR_SAVED') : this.t('BR_EMPTY'), icon: 'fa fa-list', availableListViews: ['list', 'grid'],
    items: names.map(function (name) {
      var entries = [];
      try { entries = self.readPlaylist(name); } catch (e) { /* unreadable: still listed */ }
      var item = { service: 'smart_playlist', type: 'playlist', title: name,
        artist: self.t('BR_TRACKS', { n: entries.length }), uri: browseUri('playlist', name) };
      if (entries.length && entries[0].albumart) item.albumart = entries[0].albumart;
      return item;
    })
  });
  return this.browsePage(lists, '/');
};

// A page with the tracks of a mix or a playlist. The first item plays the whole list: an item of type song is played
// through explodeUri, which returns every track of the list for the "play all" uri.
ControllerSmartPlaylist.prototype.tracksPage = function (title, entries, playUri, trackUri, saveUri) {
  var actions = [{ service: 'smart_playlist', type: 'song', title: this.t('BR_PLAY_ALL'), icon: 'fa fa-play',
    artist: this.t('BR_TRACKS', { n: entries.length }), uri: playUri }];
  if (saveUri) actions.push({ service: 'smart_playlist', type: 'folder', title: this.t('BR_SAVE_MIX'), icon: 'fa fa-floppy-o', uri: saveUri });
  var self = this;
  return this.browsePage([
    { title: title, availableListViews: ['list'], items: actions },
    { title: this.t('BR_TRACKS', { n: entries.length }), availableListViews: ['list'],
      items: entries.map(function (e, i) {
        var item = { service: 'smart_playlist', type: 'song', title: e.title, artist: e.artist, album: e.album, uri: trackUri(i) };
        if (e.albumart) item.albumart = e.albumart;
        return item;
      }) }
  ], BROWSE_ROOT);
};

ControllerSmartPlaylist.prototype.mixPage = function (id) {
  var mix = this.mixes[id];
  if (!mix) throw goneError(this);
  return this.tracksPage(this.t('BR_NEW_MIX'), this.mixEntries(mix), browseUri('mix', id),
    function (i) { return browseUri('mix', id, i); }, browseUri('mix', id, 'save'));
};

ControllerSmartPlaylist.prototype.playlistPage = function (name) {
  var entries = this.readPlaylist(name);
  return this.tracksPage(name, entries, browseUri('playlist', name), function (i) { return browseUri('playlist', name, i); });
};

// Opening "Save this mix" saves it once (opening it again shows the same playlist) and shows the saved playlist.
ControllerSmartPlaylist.prototype.saveMixPage = function (id) {
  var mix = this.mixes[id];
  if (!mix) throw goneError(this);
  if (!mix.savedAs || this.listPlaylists().indexOf(mix.savedAs) < 0) {
    var res = this.savePlaylist(mix.tracks, mix.name, false, mix.stats.candidates);
    mix.savedAs = res.name;
    this.toast('success', this.t('TOAST_DONE', { name: res.name, tracks: mix.stats.tracks, artists: mix.stats.artists }));
  }
  return this.playlistPage(mix.savedAs);
};

ControllerSmartPlaylist.prototype.browse = async function (uri) {
  var parts = browseParts(uri);
  if (!parts) throw new Error('Unknown address');
  if (!parts.length) return this.browseRoot();
  if (parts[0] === 'new' && parts.length === 1) {
    var made = await this.newMix();
    if (!made) return this.browsePage([{ title: this.t('BR_NO_TRACKS'), items: [] }], BROWSE_ROOT);
    return this.mixPage(made.id);
  }
  if (parts[0] === 'mix' && parts.length === 2) return this.mixPage(parts[1]);
  if (parts[0] === 'mix' && parts.length === 3 && parts[2] === 'save') return this.saveMixPage(parts[1]);
  if (parts[0] === 'playlist' && parts.length === 2) return this.playlistPage(parts[1]);
  throw new Error('Unknown address');
};

// Volumio calls this when the user opens a page of the Smart Playlist source in Browse.
ControllerSmartPlaylist.prototype.handleBrowseUri = function (uri) {
  var self = this;
  return toKew(this.browse(String(uri || '')).catch(function (e) {
    self.log('Browse ' + uri + ' failed: ' + (e && e.message || e));
    self.toast(e && e.userMessage ? 'warning' : 'error', (e && e.userMessage) || self.t('TOAST_ERROR', { error: (e && e.message) || e }));
    throw e;
  }));
};

ControllerSmartPlaylist.prototype.explode = async function (uri) {
  var parts = browseParts(uri);
  if (!parts || !parts.length) throw new Error('Unknown address');
  var entries;
  var index = null;
  if (parts[0] === 'new' && parts.length === 1) {
    var made = await this.newMix();
    entries = made ? this.mixEntries(made.mix) : [];
  } else if (parts[0] === 'mix' && (parts.length === 2 || parts.length === 3)) {
    var mix = this.mixes[parts[1]];
    if (!mix) throw goneError(this);
    entries = this.mixEntries(mix);
    if (parts.length === 3) index = parts[2];
  } else if (parts[0] === 'playlist' && (parts.length === 2 || parts.length === 3)) {
    entries = this.readPlaylist(parts[1]);
    if (parts.length === 3) index = parts[2];
  } else {
    throw new Error('Unknown address');
  }
  if (index !== null) {
    var i = /^\d+$/.test(index) ? parseInt(index, 10) : -1;
    if (i < 0 || i >= entries.length) throw goneError(this);
    entries = [entries[i]];
  }
  return entries.map(explodeItem);
};

// Volumio calls this when the user plays or queues an item of this source: it returns the tracks, which MPD plays.
ControllerSmartPlaylist.prototype.explodeUri = function (uri) {
  var self = this;
  return toKew(this.explode(String(uri || '')).catch(function (e) {
    self.log('Play ' + uri + ' failed: ' + (e && e.message || e));
    self.toast(e && e.userMessage ? 'warning' : 'error', (e && e.userMessage) || self.t('TOAST_ERROR', { error: (e && e.message) || e }));
    throw e;
  }));
};

// Volumio asks every music service for search results; this plugin has none to offer.
ControllerSmartPlaylist.prototype.search = function () {
  return libQ.resolve(null);
};

// Exposed for tests
ControllerSmartPlaylist._internals = { buildFilter: buildFilter, genreMatches: genreMatches, selectTracks: selectTracks,
  spreadArtists: spreadArtists, toTrack: toTrack, normalizeRules: normalizeRules, parseGenreList: parseGenreList,
  langCandidates: langCandidates, PLUGIN_ROUTE: PLUGIN_ROUTE, BROWSE_ROOT: BROWSE_ROOT, browseParts: browseParts,
  browseUri: browseUri, explodeItem: explodeItem };

'use strict';

// Monster Tube for Volumio 4
// Search and play YouTube (with yt-dlp) and Internet Archive (FLAC first, or MP3).
// Playback is handed to MPD (service 'mpd'), so pause, seek and the quality badge
// are Volumio's own. Streams go through a small local buffer that downloads each
// file in parallel pieces: archive.org and YouTube limit the speed of a single
// connection, which makes playback stutter.

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { execFile } = require('child_process');
const libQ = require('kew');

// v-conf is GPL-3.0: the plugin uses Volumio's own copy instead of shipping one.
const VConf = (() => {
  try {
    return require('/volumio/node_modules/v-conf');
  } catch (e) {
    return require('v-conf');
  }
})();

const ID = 'monster_tube';
const ROOT = 'music_service/' + ID;
const YT_WEB_VERSION = '2.20241120.01.00';
const YTM_CLIENT_VERSION = '1.20241120.01.00';
const YTM_ALBUMS_PARAMS = 'EgWKAQIYAWoKEAoQAxAEEAkQBQ==';
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const SEARCH_LIMIT_MS = 4200;      // Volumio waits about 5 s for each source
const REQUEST_TIMEOUT_MS = 15000;  // every network request has a time limit
const CHUNK = 1024 * 1024;         // buffer: 1 MB pieces
const WORKERS = 6;                 // buffer: parallel connections to archive.org
const CACHE_MAX_BYTES = 700 * 1024 * 1024;

// YouTube audio formats: 140 = AAC 128 kbps (plays everywhere), 251 = Opus ~160 kbps
const YT_FORMATS = {
  aac: '140/bestaudio[ext=m4a]/bestaudio[acodec^=mp4a]/bestaudio',
  opus: '251/bestaudio[acodec=opus]/bestaudio'
};

// ---------------------------------------------------------------- helpers

function textOf(t) {
  if (!t) return '';
  if (t.simpleText) return t.simpleText;
  return (t.runs || []).map((r) => r.text).join('');
}

function parseClock(s) {
  let n = 0;
  String(s || '').split(':').forEach((p) => { n = n * 60 + (parseFloat(p) || 0); });
  return Math.round(n);
}

function firstOf(v) {
  return Array.isArray(v) ? v[0] : v;
}

function cleanArtist(s) {
  return String(s || '').replace(/\s*-\s*Topic$/i, '').trim();
}

function findVideos(node, out) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach((n) => findVideos(n, out)); return out; }
  const v = node.videoRenderer;
  if (v && v.videoId) { out.push(v); return out; }
  Object.keys(node).forEach((k) => findVideos(node[k], out));
  return out;
}

function runsText(col) {
  const r = col && col.musicResponsiveListItemFlexColumnRenderer;
  return ((r && r.text && r.text.runs) || []).map((x) => x.text).join('');
}

function findAlbums(node, out) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach((n) => findAlbums(n, out)); return out; }
  const r = node.musicResponsiveListItemRenderer;
  if (r) {
    const be = r.navigationEndpoint && r.navigationEndpoint.browseEndpoint;
    if (be && /^MPRE/.test(be.browseId || '')) {
      const cols = r.flexColumns || [];
      const parts = runsText(cols[1]).split(' • ').map((s) => s.trim()).filter(Boolean);
      const kind = parts.length > 2 ? parts.shift() : '';
      const thumbs = (((r.thumbnail || {}).musicThumbnailRenderer || {}).thumbnail || {}).thumbnails || [];
      out.push({
        id: be.browseId,
        title: runsText(cols[0]) || be.browseId,
        kind,
        artist: parts[0] || '',
        year: parts[1] || '',
        albumart: thumbs.length ? thumbs[thumbs.length - 1].url : ''
      });
    }
    return out;
  }
  Object.keys(node).forEach((k) => findAlbums(node[k], out));
  return out;
}

function iaFormatRank(f) {
  f = String(f || '').toLowerCase();
  if (f.indexOf('flac') !== -1) return 4;
  if (f === 'vbr mp3') return 3;
  if (f.indexOf('mp3') !== -1) return 2;
  if (f.indexOf('ogg') !== -1) return 1;
  return 0;
}

// GET returning parsed JSON, with redirects and a time limit (kew promise)
function getJson(url, redirects) {
  const defer = libQ.defer();
  const hops = redirects || 0;
  const req = https.get(url, { headers: { 'User-Agent': 'MonsterTube-Volumio' }, timeout: REQUEST_TIMEOUT_MS }, (res) => {
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 5) {
      res.resume();
      getJson(new URL(res.headers.location, url).toString(), hops + 1).then((v) => defer.resolve(v), (e) => defer.reject(e));
      return;
    }
    if (res.statusCode !== 200) { res.resume(); defer.reject(new Error('HTTP ' + res.statusCode)); return; }
    let body = '';
    res.setEncoding('utf8');
    res.on('data', (c) => { body += c; });
    res.on('end', () => {
      try { defer.resolve(JSON.parse(body)); } catch (e) { defer.reject(new Error('invalid JSON')); }
    });
  });
  req.on('timeout', () => req.destroy(new Error('timeout')));
  req.on('error', (e) => defer.reject(e));
  return defer.promise;
}

// POST JSON (YouTube internal search API), with a time limit (kew promise)
function postJson(url, data, headers) {
  const defer = libQ.defer();
  const body = JSON.stringify(data);
  const u = new URL(url);
  const h = Object.assign({ 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'User-Agent': UA }, headers || {});
  const req = https.request({ method: 'POST', hostname: u.hostname, path: u.pathname + u.search, headers: h, timeout: 8000 }, (res) => {
    let out = '';
    res.setEncoding('utf8');
    res.on('data', (c) => { out += c; });
    res.on('end', () => {
      if (res.statusCode !== 200) { defer.reject(new Error('HTTP ' + res.statusCode)); return; }
      try { defer.resolve(JSON.parse(out)); } catch (e) { defer.reject(new Error('invalid JSON')); }
    });
  });
  req.on('timeout', () => req.destroy(new Error('timeout')));
  req.on('error', (e) => defer.reject(e));
  req.write(body);
  req.end();
  return defer.promise;
}

// ---------------------------------------------------------------- the plugin

module.exports = class MonsterTube {
  constructor(context) {
    this.context = context;
    this.commandRouter = context.coreCommand;
    this.logger = context.logger;
    this.ytdlp = path.join(__dirname, 'bin', 'yt-dlp');
    this.cache = {};        // video id -> { title, artist, album, albumart, duration }
    this.albumCache = {};   // YouTube Music album id -> album
    this.iaCache = {};      // Internet Archive id + quality -> tracks
    this.searchCache = {};
    this.buffer = null;     // local buffer for Internet Archive
    this.children = new Set(); // yt-dlp processes still running
    this.stopped = false;
    this.strings = {};
  }

  // ------------------------------------------------------------ lifecycle

  getConfigurationFiles() {
    return ['config.json'];
  }

  onVolumioStart() {
    this.config = new VConf();
    this.config.loadFile(this.commandRouter.pluginManager.getConfigurationFile(this.context, 'config.json'));
    return libQ.resolve();
  }

  onStart() {
    this.stopped = false;
    this.strings = this.loadStrings();
    this.commandRouter.volumioAddToBrowseSources(this.browseSource());
    this.buffer = new IaBuffer(this.logger);
    this.buffer.start();
    return libQ.resolve();
  }

  onStop() {
    this.stopped = true;
    this.children.forEach((child) => child.kill('SIGKILL'));
    this.children.clear();
    this.commandRouter.volumioRemoveToBrowseSources(this.browseSource().name);
    if (this.buffer) { this.buffer.stop(); this.buffer = null; }
    this.searchCache = {};
    return libQ.resolve();
  }

  browseSource() {
    return {
      name: 'Monster Tube',
      uri: ROOT,
      plugin_type: 'music_service',
      plugin_name: ID,
      albumart: '/albumart?sourceicon=music_service/' + ID + '/icon.png'
    };
  }

  t(key) {
    return this.strings[key] || key;
  }

  loadStrings() {
    const read = (lang) => {
      try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'i18n', 'strings_' + lang + '.json'), 'utf8')); } catch (e) { return {}; }
    };
    return Object.assign({}, read('en'), read(this.commandRouter.sharedVars.get('language_code')));
  }

  // ------------------------------------------------------------ settings

  maxResults() {
    const n = parseInt(this.config.get('max_results'), 10);
    return isNaN(n) ? 20 : Math.min(Math.max(n, 5), 50);
  }

  ytQuality() { return this.config.get('yt_quality') === 'opus' ? 'opus' : 'aac'; }
  iaEnabled() { const v = this.config.get('ia_enabled'); return v === undefined || v === null ? true : !!v; }
  iaPreferMp3() { return this.config.get('ia_quality') === 'mp3'; }
  bufferOn() { const v = this.config.get('ia_buffer'); return v === undefined || v === null ? true : !!v; }

  getUIConfig() {
    const defer = libQ.defer();
    const lang = this.commandRouter.sharedVars.get('language_code');
    this.commandRouter.i18nJson(
      path.join(__dirname, 'i18n', 'strings_' + lang + '.json'),
      path.join(__dirname, 'i18n', 'strings_en.json'),
      path.join(__dirname, 'UIConfig.json')
    ).then((uiconf) => {
      const c = uiconf.sections[0].content;
      const pick = (field, value) => { field.value = field.options.filter((o) => o.value === value)[0] || field.options[0]; };
      c[0].value = this.maxResults();
      pick(c[1], this.ytQuality());
      c[2].value = this.iaEnabled();
      pick(c[3], this.iaPreferMp3() ? 'mp3' : 'flac');
      c[4].value = this.bufferOn();
      defer.resolve(uiconf);
    }).fail((e) => {
      this.logger.error('[' + ID + '] settings page: ' + e);
      defer.reject(e);
    });
    return defer.promise;
  }

  saveSettings(data) {
    const val = (x) => (x && typeof x === 'object' && 'value' in x ? x.value : x);
    const n = parseInt(data.max_results, 10);
    this.config.set('max_results', isNaN(n) ? 20 : Math.min(Math.max(n, 5), 50));
    if (['aac', 'opus'].indexOf(val(data.yt_quality)) !== -1) this.config.set('yt_quality', val(data.yt_quality));
    if (data.ia_enabled !== undefined) this.config.set('ia_enabled', !!data.ia_enabled);
    if (['flac', 'mp3'].indexOf(val(data.ia_quality)) !== -1) this.config.set('ia_quality', val(data.ia_quality));
    if (data.ia_buffer !== undefined) this.config.set('ia_buffer', !!data.ia_buffer);
    this.searchCache = {};
    this.iaCache = {};
    this.commandRouter.pushToastMessage('success', 'Monster Tube', this.t('SAVED'));
    return libQ.resolve();
  }

  // ------------------------------------------------------------ yt-dlp

  runYtdlp(args, timeoutMs) {
    if (this.stopped) return libQ.reject(new Error('plugin stopped'));
    const defer = libQ.defer();
    const child = execFile(this.ytdlp, args.concat(['--no-warnings']), { maxBuffer: 20 * 1024 * 1024, timeout: timeoutMs || 60000 }, (err, stdout, stderr) => {
      if (err) defer.reject(new Error(String(stderr || err.message).trim().split('\n').pop()));
      else defer.resolve(String(stdout));
    });
    this.children.add(child);
    child.on('close', () => this.children.delete(child));
    child.on('error', () => this.children.delete(child));
    return defer.promise;
  }

  thumb(id) { return 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg'; }

  videoItem(id, info) {
    this.cache[id] = Object.assign(this.cache[id] || {}, info);
    return {
      service: ID,
      type: 'song',
      title: info.title,
      artist: info.artist,
      album: info.album || 'YouTube',
      albumart: info.albumart || this.thumb(id),
      duration: info.duration,
      uri: ROOT + '/video/' + id
    };
  }

  // ------------------------------------------------------------ YouTube search

  searchYoutube(query) {
    return this.searchYoutubeFast(query).then((items) => (items.length ? items : this.searchYoutubeYtdlp(query)), (e) => {
      this.logger.info('[' + ID + '] fast YouTube search failed (' + e.message + '), using yt-dlp');
      return this.searchYoutubeYtdlp(query);
    });
  }

  searchYoutubeFast(query) {
    return postJson('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
      context: { client: { clientName: 'WEB', clientVersion: YT_WEB_VERSION, hl: 'en', gl: 'US' } },
      query,
      params: 'EgIQAQ=='
    }, { 'Origin': 'https://www.youtube.com', 'X-YouTube-Client-Name': '1', 'X-YouTube-Client-Version': YT_WEB_VERSION }).then((json) => {
      const seen = {};
      return findVideos(json, []).filter((v) => (seen[v.videoId] ? false : (seen[v.videoId] = true)))
        .slice(0, this.maxResults())
        .map((v) => this.videoItem(v.videoId, {
          title: textOf(v.title) || v.videoId,
          artist: textOf(v.ownerText) || textOf(v.longBylineText) || 'YouTube',
          duration: parseClock(textOf(v.lengthText))
        }));
    });
  }

  searchYoutubeYtdlp(query) {
    return this.runYtdlp(['ytsearch' + this.maxResults() + ':' + query, '--flat-playlist', '-J'], 20000).then((out) => {
      const json = JSON.parse(out);
      return (json.entries || []).filter((e) => e && e.id).map((e) => this.videoItem(e.id, {
        title: e.title || e.id,
        artist: e.channel || e.uploader || 'YouTube',
        duration: Math.round(e.duration || 0)
      }));
    });
  }

  searchYtAlbums(query) {
    return postJson('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
      context: { client: { clientName: 'WEB_REMIX', clientVersion: YTM_CLIENT_VERSION, hl: 'en', gl: 'US' } },
      query,
      params: YTM_ALBUMS_PARAMS
    }, { 'Origin': 'https://music.youtube.com', 'X-YouTube-Client-Name': '67', 'X-YouTube-Client-Version': YTM_CLIENT_VERSION }).then((json) => {
      const seen = {};
      return findAlbums(json, []).filter((a) => (seen[a.id] ? false : (seen[a.id] = true)))
        .slice(0, this.maxResults())
        .map((a) => {
          this.albumCache[a.id] = Object.assign(this.albumCache[a.id] || {}, a);
          return {
            service: ID,
            type: 'folder',
            title: a.title,
            artist: [a.artist, a.year, a.kind && a.kind !== 'Album' ? a.kind : ''].filter(Boolean).join(' · '),
            album: a.title,
            albumart: a.albumart || '/albumart',
            uri: ROOT + '/ytalbum/' + a.id
          };
        });
    });
  }

  getYtAlbum(id) {
    const cached = this.albumCache[id] || {};
    if (cached.tracks) return libQ.resolve(cached);
    return this.runYtdlp(['--flat-playlist', '-J', 'https://music.youtube.com/browse/' + id], 30000).then((out) => {
      const j = JSON.parse(out);
      const title = cached.title || String(j.title || id).replace(/^Album\s*-\s*/i, '');
      const artist = cached.artist || cleanArtist(j.channel || j.uploader) || 'YouTube';
      const tracks = (j.entries || []).filter((e) => e && e.id).map((e) => this.videoItem(e.id, {
        title: e.title || e.id,
        artist: cleanArtist(e.channel || e.uploader) || artist,
        duration: Math.round(e.duration || 0),
        album: title,
        albumart: cached.albumart || this.thumb(e.id)
      }));
      const album = Object.assign(cached, { id, title, artist, tracks });
      this.albumCache[id] = album;
      return album;
    });
  }

  // Stream address of a YouTube video, in the chosen quality
  ytStream(id) {
    return this.runYtdlp([
      '-f', YT_FORMATS[this.ytQuality()],
      '--no-playlist',
      '--print', '%(acodec)s|%(abr)s|%(asr)s|%(url)s',
      'https://www.youtube.com/watch?v=' + id
    ], 45000).then((out) => {
      const parts = (out.trim().split('\n')[0] || '').split('|');
      const url = parts.slice(3).join('|');
      if (!url) throw new Error('no audio stream');
      return url;
    });
  }

  ytTrackFor(id) {
    const info = this.cache[id] || {};
    const toTrack = (meta) => this.ytStream(id).then((url) => ({
      service: 'mpd',
      type: 'track',
      uri: this.bufferOn() && this.buffer && this.buffer.ready() ? this.buffer.register(url, /mime=audio%2Fwebm/.test(url) ? '.webm' : '.m4a') : url,
      name: meta.title,
      title: meta.title,
      artist: meta.artist,
      album: meta.album || 'YouTube',
      albumart: meta.albumart || this.thumb(id),
      duration: meta.duration
    }));
    if (info.title) return toTrack(info);
    return this.runYtdlp(['--skip-download', '-J', 'https://www.youtube.com/watch?v=' + id], 45000).then((out) => {
      const j = JSON.parse(out);
      const meta = { title: j.title || id, artist: j.channel || j.uploader || 'YouTube', duration: Math.round(j.duration || 0) };
      this.cache[id] = meta;
      return toTrack(meta);
    });
  }

  // ------------------------------------------------------------ Internet Archive

  iaSearchUrl(query, onlyFlac) {
    let q = '(' + query + ') AND mediatype:(audio OR etree)';
    if (onlyFlac) q += ' AND format:(Flac OR "24bit Flac")';
    return 'https://archive.org/advancedsearch.php?q=' + encodeURIComponent(q) +
      '&fl[]=identifier&fl[]=title&fl[]=creator&sort[]=downloads+desc&rows=' + this.maxResults() + '&page=1&output=json';
  }

  searchArchive(query) {
    const safe = (p) => p.fail((e) => { this.logger.error('[' + ID + '] Internet Archive search: ' + e.message); return null; });
    return libQ.all([safe(getJson(this.iaSearchUrl(query, true))), safe(getJson(this.iaSearchUrl(query, false)))]).then((res) => {
      const seen = {};
      const items = [];
      const add = (docs, isFlac) => (docs || []).forEach((d) => {
        if (!d.identifier || seen[d.identifier] || items.length >= this.maxResults()) return;
        seen[d.identifier] = true;
        items.push({
          service: ID,
          type: 'folder',
          title: (isFlac ? '[FLAC] ' : '') + (firstOf(d.title) || d.identifier),
          artist: firstOf(d.creator) || 'Internet Archive',
          albumart: 'https://archive.org/services/img/' + d.identifier,
          uri: ROOT + '/ia/' + d.identifier
        });
      });
      add(res[0] && res[0].response && res[0].response.docs, true);
      add(res[1] && res[1].response && res[1].response.docs, false);
      return items;
    });
  }

  // Tracks of an Internet Archive item, in the best format (FLAC first) or in MP3
  getArchiveTracks(id) {
    const preferMp3 = this.iaPreferMp3();
    const key = id + (preferMp3 ? '|mp3' : '|best');
    if (this.iaCache[key]) return libQ.resolve(this.iaCache[key]);
    return getJson('https://archive.org/metadata/' + encodeURIComponent(id)).then((meta) => {
      const files = (meta.files || []).filter((f) => iaFormatRank(f.format) > 0);
      let best = files.reduce((m, f) => Math.max(m, iaFormatRank(f.format)), 0);
      if (preferMp3) {
        if (files.some((f) => iaFormatRank(f.format) === 3)) best = 3;
        else if (files.some((f) => iaFormatRank(f.format) === 2)) best = 2;
      }
      const md = meta.metadata || {};
      const album = firstOf(md.title) || id;
      const creator = firstOf(md.creator) || 'Internet Archive';
      const tracks = files.filter((f) => iaFormatRank(f.format) === best)
        .sort((a, b) => {
          const ta = parseInt(a.track, 10);
          const tb = parseInt(b.track, 10);
          if (!isNaN(ta) && !isNaN(tb) && ta !== tb) return ta - tb;
          return String(a.name).localeCompare(String(b.name));
        })
        .map((f) => ({
          service: ID,
          type: 'song',
          title: f.title || String(f.name).replace(/\.[^.]+$/, '').split('/').pop(),
          artist: f.creator || f.artist || creator,
          album,
          albumart: 'https://archive.org/services/img/' + id,
          duration: parseClock(f.length),
          uri: ROOT + '/iafile/' + id + '/' + encodeURIComponent(f.name),
          streamUrl: 'https://archive.org/download/' + encodeURIComponent(id) + '/' + String(f.name).split('/').map(encodeURIComponent).join('/')
        }));
      const result = { album, tracks };
      this.iaCache[key] = result;
      return result;
    });
  }

  // MPD track for an Internet Archive file: through the local buffer when it is on
  iaTrackFor(t) {
    let url = t.streamUrl;
    if (this.bufferOn() && this.buffer && this.buffer.ready()) url = this.buffer.register(t.streamUrl);
    return {
      service: 'mpd',
      type: 'track',
      uri: url,
      name: t.title,
      title: t.title,
      artist: t.artist,
      album: t.album,
      albumart: t.albumart,
      duration: t.duration
    };
  }

  // ------------------------------------------------------------ Browse

  handleBrowseUri(uri) {
    let m;
    const page = (title, icon, items, views) => ({
      navigation: { prev: { uri: ROOT }, lists: [{ title, icon, availableListViews: views || ['list'], items }] }
    });

    if (uri === ROOT) {
      return libQ.resolve({
        navigation: {
          prev: { uri: '/' },
          lists: [{ title: this.t('BROWSE_HINT'), icon: 'fa fa-search', availableListViews: ['list'], items: [] }]
        }
      });
    }
    if ((m = uri.match(/^music_service\/monster_tube\/ytalbum\/([\w-]+)$/))) {
      return this.getYtAlbum(m[1]).then((a) => page(a.title, 'fa fa-music', a.tracks));
    }
    if ((m = uri.match(/^music_service\/monster_tube\/ia\/([^/]+)$/))) {
      return this.getArchiveTracks(m[1]).then((r) => page(r.album, 'fa fa-archive', r.tracks.map((x) => {
        const it = Object.assign({}, x);
        delete it.streamUrl;
        return it;
      })));
    }
    if (uri.indexOf(ROOT + '/search/') === 0) {
      const q = decodeURIComponent(uri.substring((ROOT + '/search/').length));
      return this.searchAll(q).then((lists) => ({ navigation: { prev: { uri: '/' }, lists } }));
    }
    return libQ.reject(new Error(ID + ': no page for ' + uri));
  }

  // ------------------------------------------------------------ Search

  searchParts(q) {
    const c = this.searchCache[q];
    if (c && Date.now() - c.t < 10 * 60 * 1000) return c.parts;
    const part = (name, promise) => {
      const p = { name, done: false, items: [] };
      p.promise = promise.then((items) => { p.items = items || []; p.done = true; return p.items; }, (e) => {
        this.logger.error('[' + ID + '] search ' + name + ': ' + e.message);
        p.done = true;
        return [];
      });
      return p;
    };
    const parts = {
      albums: part(this.t('SRC_ALBUMS'), this.searchYtAlbums(q)),
      yt: part('YouTube', this.searchYoutube(q)),
      ia: this.iaEnabled() ? part('Internet Archive', this.searchArchive(q)) : null
    };
    this.searchCache[q] = { t: Date.now(), parts };
    return parts;
  }

  buildLists(parts) {
    const lists = [];
    if (parts.albums.items.length) lists.push({ title: 'Monster Tube · ' + this.t('LIST_ALBUMS'), icon: 'fa fa-folder-open', availableListViews: ['grid', 'list'], items: parts.albums.items });
    if (parts.yt.items.length) lists.push({ title: 'Monster Tube · ' + this.t('LIST_YOUTUBE'), icon: 'fa fa-youtube', availableListViews: ['list', 'grid'], items: parts.yt.items });
    if (parts.ia && parts.ia.items.length) lists.push({ title: 'Monster Tube · ' + this.t('LIST_IA'), icon: 'fa fa-archive', availableListViews: ['list', 'grid'], items: parts.ia.items });
    return lists;
  }

  searchAll(q) {
    const parts = this.searchParts(q);
    return libQ.all([parts.albums, parts.yt, parts.ia].filter(Boolean).map((p) => p.promise)).then(() => this.buildLists(parts));
  }

  // Volumio's search: never rejects, answers within the time limit with what is ready,
  // and adds a folder for the results still on their way.
  search(query) {
    const defer = libQ.defer();
    let finished = false;
    let timer = null;
    try {
      const q = String((query && query.value) || '').trim();
      if (!q) { defer.resolve(null); return defer.promise; }
      const parts = this.searchParts(q);
      const all = [parts.albums, parts.yt, parts.ia].filter(Boolean);
      const answer = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        const lists = this.buildLists(parts);
        const missing = all.filter((p) => !p.done);
        if (missing.length) {
          lists.push({
            title: 'Monster Tube · ' + this.t('LIST_MORE'),
            icon: 'fa fa-clock-o',
            availableListViews: ['list'],
            items: [{
              service: ID,
              type: 'folder',
              title: this.t('MORE_RESULTS').replace('{q}', q) + ' (' + missing.map((p) => p.name).join(', ') + ')',
              icon: 'fa fa-search',
              uri: ROOT + '/search/' + encodeURIComponent(q)
            }]
          });
        }
        defer.resolve(lists.length ? lists : null);
      };
      timer = setTimeout(answer, SEARCH_LIMIT_MS);
      libQ.all(all.map((p) => p.promise)).then(answer, answer);
    } catch (e) {
      this.logger.error('[' + ID + '] search: ' + e.message);
      if (!finished) { finished = true; clearTimeout(timer); defer.resolve(null); }
    }
    return defer.promise;
  }

  // ------------------------------------------------------------ Play

  explodeUri(uri) {
    let m;
    const wrap = (p) => {
      const defer = libQ.defer();
      p.then((v) => defer.resolve(v), (e) => {
        this.logger.error('[' + ID + '] play ' + uri + ': ' + e.message);
        this.commandRouter.pushToastMessage('error', 'Monster Tube', this.t('PLAY_ERROR'));
        defer.reject(e);
      });
      return defer.promise;
    };

    if ((m = uri.match(/^music_service\/monster_tube\/video\/([\w-]+)$/))) {
      return wrap(this.ytTrackFor(m[1]).then((t) => [t]));
    }
    if ((m = uri.match(/^music_service\/monster_tube\/ytalbum\/([\w-]+)$/))) {
      // Whole album: stream addresses resolved a few at a time
      return wrap(this.getYtAlbum(m[1]).then((a) => {
        const ids = a.tracks.map((t) => t.uri.split('/').pop());
        const out = new Array(ids.length);
        let next = 0;
        const worker = () => {
          if (next >= ids.length) return libQ.resolve();
          const i = next++;
          return this.ytTrackFor(ids[i]).then((t) => { out[i] = t; }, () => { out[i] = null; }).then(worker);
        };
        return libQ.all([worker(), worker(), worker()]).then(() => out.filter(Boolean));
      }));
    }
    if ((m = uri.match(/^music_service\/monster_tube\/ia\/([^/]+)$/))) {
      return wrap(this.getArchiveTracks(m[1]).then((r) => {
        const tracks = r.tracks.map((t) => this.iaTrackFor(t));
        if (this.buffer && this.buffer.ready()) this.buffer.warmUp(tracks.map((t) => t.uri));
        return tracks;
      }));
    }
    if ((m = uri.match(/^music_service\/monster_tube\/iafile\/([^/]+)\/(.+)$/))) {
      const id = m[1];
      const name = decodeURIComponent(m[2]);
      return wrap(this.getArchiveTracks(id).then((r) => {
        const t = r.tracks.filter((x) => decodeURIComponent(x.uri.split('/').pop()) === name)[0] || {
          title: name.replace(/\.[^.]+$/, ''),
          artist: 'Internet Archive',
          album: id,
          albumart: 'https://archive.org/services/img/' + id,
          streamUrl: 'https://archive.org/download/' + encodeURIComponent(id) + '/' + name.split('/').map(encodeURIComponent).join('/')
        };
        return [this.iaTrackFor(t)];
      }));
    }
    return libQ.reject(new Error(ID + ': nothing plays ' + uri));
  }
};

// ---------------------------------------------------------------- local buffer
// Downloads a YouTube or Internet Archive file in 1 MB pieces over several connections and
// serves it to MPD on 127.0.0.1 while it arrives (HTTP Range supported).

class IaBuffer {
  constructor(logger) {
    this.logger = logger;
    this.dir = path.join(os.tmpdir(), 'monster_tube_buffer');
    this.entries = {};
    this.server = null;
    this.port = 0;
    this.requests = new Set();
  }

  start() {
    try {
      fs.rmSync(this.dir, { recursive: true, force: true });
      fs.mkdirSync(this.dir, { recursive: true });
    } catch (e) {
      this.logger.error('[' + ID + '] buffer folder: ' + e.message);
      return;
    }
    this.server = http.createServer((req, res) => this.serve(req, res));
    this.server.on('error', (e) => this.logger.error('[' + ID + '] buffer server: ' + e.message));
    this.server.listen(0, '127.0.0.1', () => { this.port = this.server.address().port; });
  }

  stop() {
    Object.keys(this.entries).forEach((k) => { this.entries[k].aborted = true; });
    this.requests.forEach((r) => { try { r.destroy(); } catch (e) { /* already closed */ } });
    this.requests.clear();
    if (this.server) { this.server.close(); this.server = null; }
    this.entries = {};
    try { fs.rmSync(this.dir, { recursive: true, force: true }); } catch (e) { /* nothing to remove */ }
  }

  ready() { return !!(this.server && this.port); }

  register(url, ext) {
    const key = crypto.createHash('sha1').update(url).digest('hex').slice(0, 16) +
      (ext || (/\.flac/i.test(url) ? '.flac' : /\.ogg/i.test(url) ? '.ogg' : '.mp3'));
    if (!this.entries[key]) {
      this.entries[key] = {
        url, file: path.join(this.dir, key), total: -1, done: 0, started: false, finished: false, failed: false, aborted: false,
        mime: { flac: 'audio/flac', ogg: 'audio/ogg', mp3: 'audio/mpeg', m4a: 'audio/mp4', webm: 'audio/webm' }[key.split('.').pop()], waiters: [], used: Date.now()
      };
    }
    return 'http://127.0.0.1:' + this.port + '/b/' + key;
  }

  // Album: download the tracks one after another, so the next one is ready in time
  warmUp(localUrls) {
    const keys = localUrls.map((u) => u.split('/').pop()).filter((k) => this.entries[k]);
    const step = (i) => {
      if (i >= keys.length || !this.server) return;
      const e = this.entries[keys[i]];
      if (!e) return;
      this.ensure(e);
      this.waitFor(e, () => e.finished || e.failed || e.aborted, () => step(i + 1));
    };
    step(0);
  }

  notify(e) {
    const w = e.waiters;
    e.waiters = [];
    w.forEach((fn) => fn());
  }

  waitFor(e, cond, fn) {
    if (cond()) { fn(); return; }
    e.waiters.push(() => this.waitFor(e, cond, fn));
  }

  trimCache() {
    try {
      const files = fs.readdirSync(this.dir).map((f) => {
        const p = path.join(this.dir, f);
        return { f, p, st: fs.statSync(p) };
      }).sort((a, b) => a.st.mtimeMs - b.st.mtimeMs);
      let size = files.reduce((s, x) => s + x.st.size, 0);
      for (const x of files) {
        if (size <= CACHE_MAX_BYTES) break;
        const e = this.entries[x.f];
        if (e && !e.finished) continue;
        fs.unlinkSync(x.p);
        size -= x.st.size;
        delete this.entries[x.f];
      }
    } catch (err) {
      this.logger.error('[' + ID + '] buffer cleanup: ' + err.message);
    }
  }

  request(url, opts) {
    return new Promise((resolve, reject) => {
      const req = https.request(url, Object.assign({ headers: { 'User-Agent': 'MonsterTube-Volumio' }, timeout: 30000 }, opts || {}), (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          this.request(new URL(res.headers.location, url).toString(), opts).then(resolve, reject);
          return;
        }
        res.finalUrl = url;
        resolve(res);
      });
      this.requests.add(req);
      req.on('close', () => this.requests.delete(req));
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.on('error', reject);
      req.end();
    });
  }

  ensure(e) {
    if (e.started) return;
    e.started = true;
    this.trimCache();
    this.download(e).catch((err) => {
      this.logger.error('[' + ID + '] buffer download: ' + err.message);
      e.failed = true;
      this.notify(e);
    });
  }

  async download(e) {
    // size, final address after archive.org redirects, and support for pieces
    const head = await this.request(e.url, { method: 'HEAD' });
    head.resume();
    const finalUrl = head.finalUrl || e.url;
    const total = parseInt(head.headers['content-length'], 10);
    const ranges = /bytes/i.test(head.headers['accept-ranges'] || '');
    fs.writeFileSync(e.file, Buffer.alloc(0));
    if (!(total > CHUNK && ranges)) {
      await this.single(e, finalUrl);
      return;
    }
    fs.truncateSync(e.file, total);
    e.total = total;
    this.notify(e);
    const count = Math.ceil(total / CHUNK);
    const doneChunk = new Array(count).fill(false);
    let next = 0;
    const fd = fs.openSync(e.file, 'r+');
    const piece = async (i) => {
      const from = i * CHUNK;
      const to = Math.min(total, from + CHUNK) - 1;
      for (let attempt = 0; attempt < 4; attempt++) {
        if (e.aborted) throw new Error('stopped');
        try {
          const res = await this.request(finalUrl, { headers: { 'User-Agent': 'MonsterTube-Volumio', Range: 'bytes=' + from + '-' + to } });
          if (res.statusCode !== 206) { res.resume(); throw new Error('HTTP ' + res.statusCode); }
          let pos = from;
          await new Promise((resolve, reject) => {
            res.on('data', (c) => { fs.writeSync(fd, c, 0, c.length, pos); pos += c.length; });
            res.on('end', resolve);
            res.on('error', reject);
          });
          if (pos === to + 1) return;
        } catch (err) {
          await new Promise((r) => setTimeout(r, 500));
        }
      }
      throw new Error('piece ' + i + ' failed');
    };
    const worker = async () => {
      while (next < count) {
        const i = next++;
        await piece(i);
        doneChunk[i] = true;
        let k = Math.floor(e.done / CHUNK);
        while (k < count && doneChunk[k]) k++;
        e.done = Math.min(total, k * CHUNK);
        if (k >= count) e.finished = true;
        this.notify(e);
      }
    };
    try {
      await Promise.all(Array.from({ length: WORKERS }, worker));
    } finally {
      fs.closeSync(fd);
    }
  }

  async single(e, url) {
    const res = await this.request(url);
    if (res.statusCode !== 200) { res.resume(); throw new Error('HTTP ' + res.statusCode); }
    e.total = parseInt(res.headers['content-length'], 10) || -1;
    const out = fs.createWriteStream(e.file);
    await new Promise((resolve, reject) => {
      res.on('data', (c) => {
        if (e.aborted) { res.destroy(); reject(new Error('stopped')); return; }
        out.write(c);
        e.done += c.length;
        this.notify(e);
      });
      res.on('end', resolve);
      res.on('error', reject);
    });
    await new Promise((r) => out.end(r));
    if (e.total < 0) e.total = e.done;
    e.finished = true;
    this.notify(e);
  }

  serve(req, res) {
    const m = String(req.url || '').match(/^\/b\/([0-9a-f]{16}\.(?:flac|mp3|ogg|m4a|webm))$/);
    const e = m && this.entries[m[1]];
    if (!e) { res.writeHead(404); res.end(); return; }
    e.used = Date.now();
    this.ensure(e);
    this.waitFor(e, () => e.total > 0 || e.failed || e.aborted, () => {
      if (e.failed || e.aborted || e.total <= 0) { res.writeHead(502); res.end(); return; }
      let from = 0;
      let to = e.total - 1;
      const r = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
      if (r) {
        if (r[1]) from = parseInt(r[1], 10);
        if (r[2]) to = Math.min(e.total - 1, parseInt(r[2], 10));
      }
      const partial = !!r;
      res.writeHead(partial ? 206 : 200, Object.assign({
        'Content-Type': e.mime,
        'Accept-Ranges': 'bytes',
        'Content-Length': String(to - from + 1)
      }, partial ? { 'Content-Range': 'bytes ' + from + '-' + to + '/' + e.total } : {}));
      if (req.method === 'HEAD') { res.end(); return; }
      let pos = from;
      let fd = null;
      try { fd = fs.openSync(e.file, 'r'); } catch (err) { res.end(); return; }
      let closed = false;
      res.on('close', () => { closed = true; });
      const pump = () => {
        if (closed) { fs.closeSync(fd); return; }
        if (pos > to) { fs.closeSync(fd); res.end(); return; }
        if (e.done <= pos && !e.finished) {
          if (e.failed || e.aborted) { fs.closeSync(fd); res.end(); return; }
          this.waitFor(e, () => e.done > pos || e.finished || e.failed || e.aborted, pump);
          return;
        }
        const avail = Math.min(e.finished ? e.total : e.done, to + 1);
        const buf = Buffer.allocUnsafe(Math.min(65536, avail - pos));
        const n = fs.readSync(fd, buf, 0, buf.length, pos);
        if (n <= 0) { setTimeout(pump, 50); return; }
        pos += n;
        if (res.write(n === buf.length ? buf : buf.subarray(0, n))) setImmediate(pump);
        else res.once('drain', pump);
      };
      pump();
    });
  }
}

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
const BUFFER_PORT = 10026;         // fixed, so that tracks left in the queue still play after a restart
const YT_URL_MAX_AGE_MS = 4 * 3600 * 1000; // YouTube stream addresses expire after about 6 hours
const IA_DOWNLOAD = 'https://archive.org/download/';
const YTDLP_RELEASES = 'https://github.com/yt-dlp/yt-dlp/releases';
const SHARE = '/data/INTERNAL';     // the "Internal Storage" folder that Volumio shares on the network
const YTDLP_FIRST_CHECK_MS = 20 * 1000;
const YTDLP_CHECK_EVERY_MS = 24 * 3600 * 1000;
const YT_BLOCK_PAUSE_MS = 15 * 60 * 1000; // YouTube asked to stop: no requests for a while
const KNOWN_VIDEOS = 1000;                // titles kept on disk
const YTDLP_RETRY_AFTER_MS = 3600 * 1000; // after a failed track: at most one check an hour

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

// GET to a file or, without a file, to a string; follows redirects (native promise)
function download(url, file, hops) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'MonsterTube-Volumio' }, timeout: 30000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && (hops || 0) < 5) {
        res.resume();
        const next = new URL(res.headers.location, url);
        if (next.protocol !== 'https:') { reject(new Error('redirect without https')); return; }
        download(next.toString(), file, (hops || 0) + 1).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode)); return; }
      const parts = [];
      const out = file ? fs.createWriteStream(file) : null;
      res.on('error', reject);
      res.on('aborted', () => reject(new Error('download interrupted')));
      if (out) {
        out.on('error', reject);
        out.on('finish', () => resolve(file));
        res.pipe(out);
      } else {
        res.on('data', (c) => parts.push(c));
        res.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
      }
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

// Version of the latest yt-dlp release, from the redirect of releases/latest
function latestYtdlp() {
  return new Promise((resolve, reject) => {
    const req = https.request(YTDLP_RELEASES + '/latest', { method: 'HEAD', headers: { 'User-Agent': 'MonsterTube-Volumio' }, timeout: REQUEST_TIMEOUT_MS }, (res) => {
      res.resume();
      const m = /\/releases\/tag\/(\d{4}\.\d{2}\.\d{2}(?:\.\d+)?)$/.exec(res.headers.location || '');
      if (m) resolve(m[1]); else reject(new Error('latest version not found (HTTP ' + res.statusCode + ')'));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

function runFile(file, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: timeoutMs }, (err, stdout, stderr) => {
      if (err) reject(new Error(String(stderr || err.message).trim().split('\n').pop())); else resolve(String(stdout).trim());
    });
  });
}

// YouTube lines of a cookies.txt (Netscape format), or '' when they hold no login
function youtubeCookies(text) {
  const names = {};
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => {
    const f = l.split('\t');
    if (f.length !== 7 || !/^(#HttpOnly_)?\.?([\w-]+\.)*youtube\.com$/.test(f[0])) return false;
    names[f[5]] = !!f[6];
    return true;
  });
  const login = names.LOGIN_INFO && (names.SAPISID || names['__Secure-1PAPISID'] || names['__Secure-3PAPISID']);
  return login ? ['# Netscape HTTP Cookie File'].concat(lines, '').join('\n') : '';
}

function isNewer(a, b) {
  const x = String(a).split('.').map(Number);
  const y = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  }
  return false;
}

// ---------------------------------------------------------------- the plugin

module.exports = class MonsterTube {
  constructor(context) {
    this.context = context;
    this.commandRouter = context.coreCommand;
    this.logger = context.logger;
    this.ytdlp = path.join(__dirname, 'bin', 'yt-dlp');
    this.node = path.join(__dirname, 'bin', 'node'); // newer than Volumio's: yt-dlp needs it for YouTube's JavaScript
    this.share = SHARE;
    this.cookies = null;    // path of the YouTube cookies, in the plugin's configuration folder
    this.cache = {};        // video id -> { title, artist, album, albumart, duration }
    this.albumCache = {};   // YouTube Music album id -> album
    this.iaCache = {};      // Internet Archive id + quality -> tracks
    this.searchCache = {};
    this.buffer = null;     // local buffer for Internet Archive
    this.children = new Set(); // yt-dlp processes still running
    this.run = 0;              // changes at every stop: long jobs of an earlier run end
    this.updateTimer = null;
    this.updating = null;      // yt-dlp update in progress
    this.lastUpdateCheck = 0;
    this.ytTurn = libQ.resolve(); // yt-dlp asks YouTube for one track at a time
    this.ytBlockedUntil = 0;
    this.lastToast = { text: '', t: 0 };
    this.known = {};           // like cache, kept on disk: tracks played or queued
    this.strings = {};
  }

  // ------------------------------------------------------------ lifecycle

  getConfigurationFiles() {
    return ['config.json'];
  }

  onVolumioStart() {
    this.config = new VConf();
    this.config.loadFile(this.commandRouter.pluginManager.getConfigurationFile(this.context, 'config.json'));
    const folder = path.dirname(this.commandRouter.pluginManager.getConfigurationFile(this.context, 'config.json'));
    this.knownFile = path.join(folder, 'videos.json');
    this.cookies = path.join(folder, 'youtube-cookies.txt');
    try { this.known = JSON.parse(fs.readFileSync(this.knownFile, 'utf8')) || {}; } catch (e) { this.known = {}; }
    return libQ.resolve();
  }

  onStart() {
    this.strings = this.loadStrings();
    this.commandRouter.volumioAddToBrowseSources(this.browseSource());
    this.startBuffer();
    this.scheduleUpdate(YTDLP_FIRST_CHECK_MS);
    return libQ.resolve();
  }

  onStop() {
    this.run++;
    this.ytTurn = libQ.resolve();
    clearTimeout(this.knownTimer);
    if (this.knownFile && Object.keys(this.known).length) fs.writeFile(this.knownFile, JSON.stringify(this.known), () => {});
    clearTimeout(this.updateTimer);
    this.updateTimer = null;
    this.children.forEach((child) => child.kill('SIGKILL'));
    this.children.clear();
    this.commandRouter.volumioRemoveToBrowseSources(this.browseSource().name);
    if (this.buffer) { this.buffer.stop(); this.buffer = null; }
    this.searchCache = {};
    return libQ.resolve();
  }

  startBuffer() {
    this.buffer = new IaBuffer(this.logger, (key, wanted) => this.resolveKey(key, wanted), (e) => this.playError(e), () => this.bufferOn());
    this.buffer.start();
  }

  // Volumio stops a plugin to update it and does not start it again until the next
  // restart, but still asks it for tracks: the local server comes back when it is needed.
  serverReady() {
    if (!this.buffer) this.startBuffer();
    const defer = libQ.defer();
    this.buffer.whenReady((ok) => defer.resolve(ok));
    return defer.promise;
  }

  bufferReady() { return this.bufferOn() ? this.serverReady() : libQ.resolve(false); }

  playError(e) {
    const why = String((e && e.message) || e).replace(/^ERROR:\s*/, '').slice(0, 160);
    const text = e && e.blocked ? this.t(e.withCookies ? 'YT_COOKIES_REFUSED' : 'YT_BLOCKED').replace('{m}', Math.max(1, Math.ceil((this.ytBlockedUntil - Date.now()) / 60000)))
      : this.t('PLAY_ERROR') + ' (' + why + ')';
    // a whole queue can fail at once: say it once
    if (text === this.lastToast.text && Date.now() - this.lastToast.t < 20000) return;
    this.lastToast = { text, t: Date.now() };
    this.commandRouter.pushToastMessage('error', 'Monster Tube', text);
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
      uiconf.sections[2].description = this.t(!this.hasCookies() ? 'COOKIES_NONE' : this.hasNode() ? 'COOKIES_ON' : 'COOKIES_NO_NODE');
      const u = uiconf.sections[1];
      u.content[0].value = this.autoUpdate();
      this.ytdlpVersion().then((v) => v, () => '?').then((v) => {
        u.description = this.t('YTDLP_INSTALLED').replace('{v}', v);
        defer.resolve(uiconf);
      });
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

  saveUpdateSettings(data) {
    this.config.set('ytdlp_auto_update', !!data.ytdlp_auto_update);
    this.scheduleUpdate(YTDLP_FIRST_CHECK_MS);
    this.commandRouter.pushToastMessage('success', 'Monster Tube', this.t('SAVED'));
    return libQ.resolve();
  }

  // ------------------------------------------------------------ yt-dlp updates
  // YouTube changes often and an old yt-dlp stops working. A new release is used only
  // when its checksum list is signed with yt-dlp's own key (shipped in keys/), the file
  // matches the list and the new program starts. Otherwise the installed one stays.

  autoUpdate() { const v = this.config.get('ytdlp_auto_update'); return v === undefined || v === null ? true : !!v; }

  scheduleUpdate(delay) {
    clearTimeout(this.updateTimer);
    this.updateTimer = null;
    if (!this.autoUpdate()) return;
    this.updateTimer = setTimeout(() => {
      this.updateYtdlp().then((r) => {
        if (r.updated) this.logger.info('[' + ID + '] yt-dlp updated to ' + r.version);
      }, (e) => this.logger.error('[' + ID + '] yt-dlp update: ' + e.message)).then(() => {
        if (this.updateTimer) this.scheduleUpdate(YTDLP_CHECK_EVERY_MS);
      });
    }, delay);
  }

  ytdlpVersion() { return runFile(this.ytdlp, ['--version'], 30000); }

  // One update at a time; resolves { updated, version }
  updateYtdlp() {
    if (!this.updating) {
      this.lastUpdateCheck = Date.now();
      const done = () => { this.updating = null; };
      this.updating = this.installLatestYtdlp();
      this.updating.then(done, done);
    }
    return this.updating;
  }

  async installLatestYtdlp() {
    const latest = await latestYtdlp();
    const current = await this.ytdlpVersion().catch(() => '');
    if (current && !isNewer(latest, current)) return { updated: false, version: current };
    const bin = path.dirname(this.ytdlp);
    fs.mkdirSync(bin, { recursive: true });
    const dir = fs.mkdtempSync(path.join(bin, 'update-'));
    try {
      const base = YTDLP_RELEASES + '/download/' + latest + '/';
      const sums = await download(base + 'SHA2-256SUMS', path.join(dir, 'SUMS'));
      const sig = await download(base + 'SHA2-256SUMS.sig', path.join(dir, 'SUMS.sig'));
      await runFile('gpgv', ['--keyring', path.join(__dirname, 'keys', 'yt-dlp.gpg'), sig, sums], 30000);
      const line = fs.readFileSync(sums, 'utf8').split('\n').map((l) => l.trim().split(/\s+\*?/)).filter((l) => l[1] === 'yt-dlp')[0];
      if (!line) throw new Error('no checksum for yt-dlp');
      const file = await download(base + 'yt-dlp', path.join(dir, 'yt-dlp'));
      const digest = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
      if (digest !== line[0]) throw new Error('wrong checksum');
      fs.chmodSync(file, 0o755);
      const version = await runFile(file, ['--version'], 60000);
      if (current && !isNewer(version, current)) throw new Error('unexpected version ' + version);
      fs.renameSync(file, this.ytdlp);
      return { updated: true, version };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // Button in the settings page
  updateYtdlpNow() {
    const toast = (type, text) => this.commandRouter.pushToastMessage(type, 'Monster Tube', text);
    toast('info', this.t('YTDLP_CHECKING'));
    const defer = libQ.defer();
    this.updateYtdlp().then((r) => {
      toast('success', this.t(r.updated ? 'YTDLP_UPDATED' : 'YTDLP_CURRENT').replace('{v}', r.version));
      defer.resolve();
    }, (e) => {
      this.logger.error('[' + ID + '] yt-dlp update: ' + e.message);
      toast('error', this.t('YTDLP_FAILED') + ' (' + e.message + ')');
      defer.resolve();
    });
    return defer.promise;
  }

  // ------------------------------------------------------------ YouTube cookies (optional)
  // They are worth a password: they stay in a file only the volumio user can read, are
  // given to yt-dlp alone and never written to the log. They arrive through the shared
  // folder and not through the settings page, because Volumio logs what a page sends.

  hasNode() { return fs.existsSync(this.node); }
  hasCookies() { return !!this.cookies && fs.existsSync(this.cookies); }

  writeCookies(file, text) {
    fs.rmSync(file, { force: true });
    fs.writeFileSync(file, text, { mode: 0o600 });
  }

  // Button: takes the newest cookies*.txt from the shared folder and deletes it there
  importCookies() {
    const toast = (type, key) => this.commandRouter.pushToastMessage(type, 'Monster Tube', this.t(key));
    try {
      const files = fs.readdirSync(this.share).filter((n) => /cookie.*\.txt$/i.test(n)).map((n) => path.join(this.share, n))
        .map((f) => ({ f, s: fs.lstatSync(f) })).filter((x) => x.s.isFile() && x.s.size < 1024 * 1024)
        .sort((a, b) => b.s.mtimeMs - a.s.mtimeMs);
      if (!files.length) { toast('error', 'COOKIES_NOT_FOUND'); return libQ.resolve(); }
      const text = youtubeCookies(fs.readFileSync(files[0].f, 'utf8'));
      if (!text) { toast('error', 'COOKIES_NO_LOGIN'); return libQ.resolve(); }
      this.writeCookies(this.cookies, text);
      this.ytBlockedUntil = 0;
      this.logger.info('[' + ID + '] YouTube cookies imported');
      let left = false;
      try { fs.unlinkSync(files[0].f); } catch (e) { left = true; }
      if (left) toast('warning', 'COOKIES_LEFT');
      else toast(this.hasNode() ? 'success' : 'warning', this.hasNode() ? 'COOKIES_IMPORTED' : 'COOKIES_NO_NODE');
    } catch (e) {
      this.logger.error('[' + ID + '] cookies: ' + e.message);
      toast('error', 'COOKIES_FAILED');
    }
    return libQ.resolve();
  }

  // Button
  removeCookies() {
    if (this.cookies) fs.rmSync(this.cookies, { force: true });
    this.ytBlockedUntil = 0;
    this.commandRouter.pushToastMessage('success', 'Monster Tube', this.t('COOKIES_REMOVED'));
    return libQ.resolve();
  }

  // yt-dlp rewrites the cookies when YouTube renews them: it works on a copy, which
  // becomes the new file only if it is whole and the user has not changed the cookies.
  runWithCookies(args, timeoutMs) {
    if (!this.hasCookies()) return this.runYtdlp(args, timeoutMs);
    const copy = this.cookies + '.run';
    const before = fs.readFileSync(this.cookies, 'utf8');
    this.writeCookies(copy, before);
    const keep = () => {
      try {
        const after = youtubeCookies(fs.readFileSync(copy, 'utf8'));
        if (after && this.hasCookies() && fs.readFileSync(this.cookies, 'utf8') === before) {
          this.writeCookies(copy, after);
          fs.renameSync(copy, this.cookies);
        }
      } catch (e) { this.logger.error('[' + ID + '] cookies: ' + e.message); }
      fs.rmSync(copy, { force: true });
    };
    return this.runYtdlp(['--cookies', copy].concat(args), timeoutMs).then((out) => { keep(); return out; }, (e) => { keep(); throw e; });
  }

  // ------------------------------------------------------------ yt-dlp

  runYtdlp(args, timeoutMs) {
    const defer = libQ.defer();
    // 32-bit Node can misread the memory of the device and start with almost none
    const env = Object.assign({}, process.env, { NODE_OPTIONS: '--max-old-space-size=512' });
    const child = execFile(this.ytdlp, args.concat(['--no-warnings'], this.hasNode() ? ['--js-runtimes', 'node:' + this.node] : []), { maxBuffer: 20 * 1024 * 1024, timeout: timeoutMs || 60000, env }, (err, stdout, stderr) => {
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

  // Requests to YouTube for single tracks: one at a time, only if still wanted, and none
  // for a while after YouTube has said that there are too many
  askYoutube(args, wanted) {
    const run = this.run;
    const blocked = () => { const e = new Error('YouTube: too many requests'); e.blocked = true; e.withCookies = this.hasCookies(); return e; };
    const turn = this.ytTurn.then(() => {
      if (run !== this.run || (wanted && !wanted())) { const e = new Error('no longer needed'); e.cancelled = true; throw e; }
      if (Date.now() < this.ytBlockedUntil) throw blocked();
      return this.runWithCookies(args, 60000);
    }).fail((e) => {
      if (!e.blocked && /not a bot|HTTP Error 429|rate-limited by YouTube/i.test(e.message)) {
        this.logger.error('[' + ID + '] YouTube refuses requests from this connection: ' + e.message);
        this.ytBlockedUntil = Date.now() + YT_BLOCK_PAUSE_MS;
        throw blocked();
      }
      throw e;
    });
    this.ytTurn = turn.then(() => null, () => null);
    return turn;
  }

  // Stream address of a YouTube video, in the chosen quality
  ytStream(id, wanted) {
    return this.ytStreamOnce(id, wanted).fail((e) => {
      if (e.blocked || e.cancelled) throw e;
      this.logger.error('[' + ID + '] yt-dlp on ' + id + ': ' + e.message);
      if (!this.autoUpdate() || Date.now() - this.lastUpdateCheck < YTDLP_RETRY_AFTER_MS) throw e;
      // maybe YouTube changed something: try again if there is a newer yt-dlp
      const defer = libQ.defer();
      this.updateYtdlp().then((r) => {
        if (r.updated) this.ytStreamOnce(id, wanted).then((u) => defer.resolve(u), (e2) => defer.reject(e2));
        else defer.reject(e);
      }, () => defer.reject(e));
      return defer.promise;
    });
  }

  ytStreamOnce(id, wanted) {
    return this.askYoutube([
      '-f', YT_FORMATS[this.ytQuality()],
      '--no-playlist',
      '--print', '%(acodec)s|%(abr)s|%(asr)s|%(url)s',
      'https://www.youtube.com/watch?v=' + id
    ], wanted).then((out) => {
      const parts = (out.trim().split('\n')[0] || '').split('|');
      const url = parts.slice(3).join('|');
      if (!url) throw new Error('no audio stream');
      return url;
    });
  }

  ytMeta(id) {
    const info = this.cache[id] || this.known[id];
    if (info && info.title) return libQ.resolve(info);
    return this.askYoutube(['--skip-download', '-J', 'https://www.youtube.com/watch?v=' + id]).then((out) => {
      const j = JSON.parse(out);
      return { title: j.title || id, artist: j.channel || j.uploader || 'YouTube', duration: Math.round(j.duration || 0) };
    });
  }

  remember(id, meta) {
    this.cache[id] = meta;
    if (this.known[id] && this.known[id].title === meta.title) return;
    this.known[id] = meta;
    const ids = Object.keys(this.known);
    ids.slice(0, Math.max(0, ids.length - KNOWN_VIDEOS)).forEach((k) => delete this.known[k]);
    clearTimeout(this.knownTimer);
    this.knownTimer = setTimeout(() => {
      if (this.knownFile) fs.writeFile(this.knownFile, JSON.stringify(this.known), (e) => { if (e) this.logger.error('[' + ID + '] ' + e.message); });
    }, 2000);
  }

  // Volumio asks for every track of a list as soon as one is played. The track gets a
  // local address, and YouTube is asked only when the player opens it.
  ytTrackFor(id) {
    return this.ytMeta(id).then((meta) => this.serverReady().then((ok) => {
      this.remember(id, meta);
      if (ok) return this.buffer.localUrl('yt/' + id + (this.ytQuality() === 'opus' ? '.webm' : '.m4a'));
      return this.ytStream(id);
    }).then((uri) => ({
      service: 'mpd',
      type: 'track',
      uri,
      name: meta.title,
      title: meta.title,
      artist: meta.artist,
      album: meta.album || 'YouTube',
      albumart: meta.albumart || this.thumb(id),
      duration: meta.duration
    })));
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
          streamUrl: IA_DOWNLOAD + encodeURIComponent(id) + '/' + String(f.name).split('/').map(encodeURIComponent).join('/')
        }));
      const result = { album, tracks };
      this.iaCache[key] = result;
      return result;
    });
  }

  // MPD track for an Internet Archive file: through the local buffer when it is on
  iaTrackFor(t, buffered) {
    return {
      service: 'mpd',
      type: 'track',
      uri: buffered ? this.buffer.register('ia/' + t.streamUrl.slice(IA_DOWNLOAD.length), t.streamUrl) : t.streamUrl,
      name: t.title,
      title: t.title,
      artist: t.artist,
      album: t.album,
      albumart: t.albumart,
      duration: t.duration
    };
  }

  // Source of a track the local server is asked for: a YouTube one, or one left in the
  // queue before a restart
  resolveKey(key, wanted) {
    const yt = /^yt\/([\w-]+)\.(?:m4a|webm)$/.exec(key);
    if (yt) return this.ytStream(yt[1], wanted);
    if (/^ia\/[^/]+\/.+/.test(key)) return libQ.resolve(IA_DOWNLOAD + key.slice(3));
    return libQ.reject(new Error('unknown track'));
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
        this.playError(e);
        defer.reject(e);
      });
      return defer.promise;
    };

    if ((m = uri.match(/^music_service\/monster_tube\/video\/([\w-]+)$/))) {
      return wrap(this.ytTrackFor(m[1]).then((t) => [t]));
    }
    if ((m = uri.match(/^music_service\/monster_tube\/ytalbum\/([\w-]+)$/))) {
      return wrap(this.getYtAlbum(m[1]).then((a) => libQ.all(a.tracks.map((t) => this.ytTrackFor(t.uri.split('/').pop())))));
    }
    if ((m = uri.match(/^music_service\/monster_tube\/ia\/([^/]+)$/))) {
      return wrap(this.getArchiveTracks(m[1]).then((r) => this.bufferReady().then((ok) => {
        const tracks = r.tracks.map((t) => this.iaTrackFor(t, ok));
        if (ok) this.buffer.follow(tracks.map((t) => t.uri));
        return tracks;
      })));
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
          streamUrl: IA_DOWNLOAD + encodeURIComponent(id) + '/' + name.split('/').map(encodeURIComponent).join('/')
        };
        return this.bufferReady().then((ok) => [this.iaTrackFor(t, ok)]);
      }));
    }
    return libQ.reject(new Error(ID + ': nothing plays ' + uri));
  }
};

// ---------------------------------------------------------------- local buffer
// Downloads a YouTube or Internet Archive file in 1 MB pieces over several connections and
// serves it to MPD on 127.0.0.1 while it arrives (HTTP Range supported).

class IaBuffer {
  constructor(logger, resolveKey, onError, enabled) {
    this.logger = logger;
    this.resolveKey = resolveKey; // address of a track missing from entries
    this.onError = onError;
    this.enabled = enabled;       // off: the player is sent to the source
    this.after = {};              // album: key -> key of the next track
    this.pending = {};            // addresses being asked for
    this.dir = path.join(os.tmpdir(), 'monster_tube_buffer');
    this.entries = {};
    this.server = null;
    this.port = 0;
    this.requests = new Set();
    this.waitingReady = [];
    this.failedStart = false;
  }

  start() {
    try {
      fs.rmSync(this.dir, { recursive: true, force: true });
      fs.mkdirSync(this.dir, { recursive: true });
    } catch (e) {
      this.logger.error('[' + ID + '] buffer folder: ' + e.message);
      this.failedStart = true;
      return;
    }
    const server = http.createServer((req, res) => this.serve(req, res));
    this.server = server;
    const tell = () => {
      const w = this.waitingReady;
      this.waitingReady = [];
      w.forEach((fn) => fn(this.ready()));
    };
    let tries = 0;
    server.on('error', (e) => {
      if (this.server !== server) return;
      if (e.code === 'EADDRINUSE' && tries < 10) {
        // the port of an earlier run may still be closing; at the end, any free port
        tries++;
        setTimeout(() => { if (this.server === server) server.listen(tries < 10 ? BUFFER_PORT : 0, '127.0.0.1'); }, 200);
        return;
      }
      this.logger.error('[' + ID + '] buffer server: ' + e.message);
      this.failedStart = true;
      tell();
    });
    server.on('listening', () => {
      if (this.server !== server) { server.close(); return; }
      this.port = server.address().port;
      tell();
    });
    server.listen(BUFFER_PORT, '127.0.0.1');
  }

  whenReady(fn) {
    if (this.ready() || this.failedStart || !this.server) { fn(this.ready()); return; }
    this.waitingReady.push(fn);
  }

  stop() {
    Object.keys(this.entries).forEach((k) => { this.entries[k].aborted = true; this.notify(this.entries[k]); });
    this.requests.forEach((r) => { try { r.destroy(); } catch (e) { /* already closed */ } });
    this.requests.clear();
    if (this.server) { 
      const server = this.server;
      this.server = null;
      this.port = 0;
      server.close();
      if (server.closeAllConnections) server.closeAllConnections();
    }
    this.waitingReady.forEach((fn) => fn(false));
    this.waitingReady = [];
    this.entries = {};
    try { fs.rmSync(this.dir, { recursive: true, force: true }); } catch (e) { /* nothing to remove */ }
  }

  ready() { return !!(this.server && this.port); }

  // key: 'yt/<video id>.<ext>' or 'ia/<item>/<file>', each part already encoded
  register(key, url) {
    const old = this.entries[key];
    if (old && !old.failed && !old.aborted && (old.finished || !this.expired(old))) return this.localUrl(key);
    const webm = /mime=audio%2Fwebm/.test(url);
    const ext = webm ? 'webm' : (/\.(flac|ogg|mp3|m4a|webm)$/i.exec(key) || ['', 'mp3'])[1].toLowerCase();
    this.entries[key] = {
      key, url, born: Date.now(), file: path.join(this.dir, crypto.createHash('sha1').update(key + Date.now()).digest('hex').slice(0, 16)),
      total: -1, done: 0, started: false, finished: false, failed: false, aborted: false,
      mime: { flac: 'audio/flac', ogg: 'audio/ogg', mp3: 'audio/mpeg', m4a: 'audio/mp4', webm: 'audio/webm' }[ext], waiters: []
    };
    return this.localUrl(key);
  }

  localUrl(key) { return 'http://127.0.0.1:' + this.port + '/b/' + key; }

  expired(e) { return !e.started && /^yt\//.test(e.key) && Date.now() - e.born > YT_URL_MAX_AGE_MS; }

  // The entry of a key, asking for its address again when it is missing, failed or expired
  // (once, even if the player asks more than once)
  entryFor(key, client) {
    const e = this.entries[key];
    if (e && !e.failed && !e.aborted && !this.expired(e)) return Promise.resolve(e);
    if (this.pending[key]) { this.pending[key].clients.push(client); return this.pending[key].promise; }
    const p = { clients: [client] };
    this.pending[key] = p;
    p.promise = new Promise((resolve, reject) => {
      this.resolveKey(key, () => p.clients.some((c) => !c.gone)).then((url) => {
        this.register(key, url);
        resolve(this.entries[key]);
      }, reject);
    });
    const done = () => { if (this.pending[key] === p) delete this.pending[key]; };
    p.promise.then(done, done);
    return p.promise;
  }

  // Album: when a track has arrived, the one after it is downloaded too, so it is ready
  // in time. Only that one: an item of Internet Archive can hold hundreds of tracks.
  follow(localUrls) {
    this.after = {};
    const keys = localUrls.map((u) => u.split('/b/')[1]);
    keys.forEach((k, i) => { if (keys[i + 1]) this.after[k] = keys[i + 1]; });
  }

  prepareNext(e) {
    const key = this.after[e.key];
    if (!key || e.leads) return;
    e.leads = true;
    this.waitFor(e, () => e.finished || e.failed || e.aborted, () => {
      const n = this.entries[key];
      if (e.finished && n && !n.failed && this.after[e.key] === key) this.ensure(n);
    });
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
      const owner = {};
      Object.keys(this.entries).forEach((k) => { owner[path.basename(this.entries[k].file)] = k; });
      const disk = fs.statfsSync ? fs.statfsSync(this.dir) : null;
      const files = fs.readdirSync(this.dir).map((f) => {
        const p = path.join(this.dir, f);
        return { f, p, st: fs.statSync(p) };
      }).sort((a, b) => a.st.mtimeMs - b.st.mtimeMs);
      let size = files.reduce((s, x) => s + x.st.size, 0);
      // the folder is often in memory: never take more than half of what is free
      const limit = disk ? Math.min(CACHE_MAX_BYTES, (size + disk.bavail * disk.bsize) / 2) : CACHE_MAX_BYTES;
      for (const x of files) {
        if (size <= limit) break;
        const e = this.entries[owner[x.f]];
        if (e && !e.finished) continue;
        fs.unlinkSync(x.p);
        size -= x.st.size;
        if (owner[x.f]) delete this.entries[owner[x.f]];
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
      if (!e.aborted) {
        this.logger.error('[' + ID + '] buffer download ' + e.key + ': ' + err.message);
        if (e.done) this.onError(err);
      }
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
    // the folder is often in memory: a file that is too big for it goes straight to the player
    const disk = fs.statfsSync ? fs.statfsSync(this.dir) : null;
    if (disk && total > disk.bavail * disk.bsize / 2) throw new Error('file too big for the buffer');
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
      let last = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        if (e.aborted) throw new Error('stopped');
        if (e.failed) throw new Error('another piece failed');
        try {
          const res = await this.request(finalUrl, { headers: { 'User-Agent': 'MonsterTube-Volumio', Range: 'bytes=' + from + '-' + to } });
          if (res.statusCode !== 206) { res.resume(); throw new Error('HTTP ' + res.statusCode); }
          let pos = from;
          await new Promise((resolve, reject) => {
            res.on('data', (c) => {
              // an error here (disk full, stopped) must not reach Volumio's process
              if (e.aborted || e.failed) { res.destroy(new Error('stopped')); return; }
              try { fs.writeSync(fd, c, 0, c.length, pos); } catch (err) { reject(err); res.destroy(); return; }
              pos += c.length;
            });
            res.on('aborted', () => reject(new Error('interrupted')));
            res.on('end', resolve);
            res.on('error', reject);
          });
          if (pos === to + 1) return;
        } catch (err) {
          last = err;
          await new Promise((r) => setTimeout(r, 500));
        }
      }
      throw new Error('piece ' + i + ' failed' + (last ? ': ' + last.message : ''));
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
      // every worker ends before the file is closed
      const results = await Promise.all(Array.from({ length: WORKERS }, () => worker().catch((err) => { e.failed = true; return err; })));
      const bad = results.filter(Boolean)[0];
      if (bad) throw bad;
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
      out.on('error', reject);
      res.on('aborted', () => reject(new Error('interrupted')));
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
    const m = String(req.url || '').match(/^\/b\/((?:yt|ia)\/[^?#]+)$/);
    if (!m) { res.writeHead(404); res.end(); return; }
    const client = { gone: false };
    res.on('close', () => { client.gone = true; });
    this.entryFor(m[1], client).then((e) => {
      if (client.gone) return;
      if (this.enabled()) this.send(e, req, res);
      else { res.writeHead(302, { Location: e.url }); res.end(); }
    }).catch((err) => {
      if (client.gone || err.cancelled) { res.destroy(); return; }
      this.logger.error('[' + ID + '] buffer ' + m[1] + ': ' + err.message);
      this.onError(err);
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
  }

  send(e, req, res) {
    this.ensure(e);
    this.prepareNext(e);
    // answers when the first piece has arrived; if the buffer cannot get it, the player
    // is sent to the original address and downloads the track by itself
    this.waitFor(e, () => (e.total > 0 && e.done > 0) || e.finished || e.failed || e.aborted, () => {
      if (e.aborted) { res.writeHead(502); res.end(); return; }
      if (e.failed && !e.done) { res.writeHead(302, { Location: e.url }); res.end(); return; }
      if (e.total <= 0) { res.writeHead(502); res.end(); return; }
      let from = 0;
      let to = e.total - 1;
      const r = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
      if (r) {
        if (r[1]) from = parseInt(r[1], 10);
        if (r[2]) to = Math.min(e.total - 1, parseInt(r[2], 10));
      }
      if (from > to) { res.writeHead(416, { 'Content-Range': 'bytes */' + e.total }); res.end(); return; }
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

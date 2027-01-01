'use strict';

/**
 * AI playlists on the player.
 *
 * Volumio's POST /api/v1/pluginEndpoint {endpoint: "litgui-ai", data} reaches aiEndpoint(data)
 * in litgui.js, which calls AiRadio#handle(data). Only LitGUI's server can mint a request:
 * data = {auth: {ts, nonce, mac}, owner, op, ...op fields}, MACed under the day's route key that
 * the tunnel wrapper publishes at /run/litgui-ai/token. The answer resolves
 * with the minimal status / op answer, or rejects with a code string (Volumio answers
 * {success:false, error:<code>}); stale_gen rejects with {code:"stale_gen", gens}, so the server's
 * 409 carries the generations.
 *
 * Checks, in order, before any state is read or changed:
 *   1. data is a plain object                          else unauthorized
 *   2. serialised data <= 2048 bytes                   else bad_request
 *   3. the token file is valid (a symlink owned litgui-tunnel:volumio; the record is its target
 *      text, see _readTokenFile)                      else ai_not_ready
 *   4. auth: |localNow - skew - ts| <= 120 s; the MAC under today's / tomorrow's key of the current
 *      token file (or the previous file's keys for 10 min, same pairing only), constant time;
 *      owner == aiOwner; then the best-effort nonce journal (ts > horizon else replay_horizon,
 *      a known nonce -> unauthorized)                 else unauthorized
 *   5. owner is a UUID; 6. the op schema (unknown keys) else bad_request
 *   7. pairing identity: a changed token-file identity {sub, aiOwner, aiPairEpoch} wipes the state
 *      (new epoch); a request owner that differs from the token file was refused at 4 (no wipe)
 *   8. mutating ops: blocked while uncertain (ai_uncertain), then the generation compare-and-swap
 *      in the same atomic state write as the effect, else stale_gen.
 *
 * Durable state: ai-history.json holds {identity, gens, consent}. Every write is a full
 * atomic replacement (O_EXCL temp, fdatasync, rename, directory fsync), synchronous, so the state
 * lock is Node's single thread: the CAS, the state change and the generation bump are one write,
 * before any external effect. A failed temp write / fdatasync / rename -> ai_not_ready, no effect.
 * Rename ok + directory fsync failed -> ai_uncertain: the published state stays in memory, the op's
 * external effects are skipped, every further mutation answers ai_uncertain, and the directory
 * fsync is retried on every status and every 10 s.
 *
 * Builds: plan (LitGUI's server) -> gather (Volumio search/browse on 127.0.0.1:3000,
 * allowlisted URIs only) -> pick (LitGUI's server, ids only) -> Ready {count, stateToken, rev}. place is
 * single-use and token-bound; Add to queue is the default; Play now isn't offered (opts.playNow,
 * default off).
 *
 * Clear and add (choice "replace") leaves the song that is playing and the new list. Order: the new
 * songs are added first; only when they are in the queue do the old ones go, in one synchronous step
 * (litgui.js removeOld). A failed add therefore clears nothing, and an add whose clear could not run
 * ends as placed with error "not_cleared".
 */

var fs = require('fs');
var path = require('path');
var crypto = require('crypto');
var atHome = require('./ai-home.js');
var http = require('http');
var https = require('https');

var TOKEN_FILE = '/run/litgui-ai/token';
var DATA_DIR = '/data/configuration/user_interface/litgui';
var STATE_NAME = 'ai-history.json';
var JOURNAL_NAME = 'ai-nonces.log';
var CONSENT_VERSION = 6; // v6: each track's music service is sent too. Any change to the summary or /ai bumps it; older versions are refused
var DATA_MAX = 3072; // the page's 2048 (the server's limit) with what the server adds to it
var STATE_MAX = 2 * 1024 * 1024;
var JOURNAL_READ_MAX = 4 * 1024 * 1024;
var FRESH_S = 120;
var PREV_KEY_GRACE_S = 600;
var TOKEN_POLL_MS = 60000;
var STEP_WAIT_MS = 120000; // an AI step's answer
var UNCERTAIN_RETRY_MS = 10000;
var COMPACT_EVERY_S = 600;
var JOURNAL_MAX = 16384;
var READY_TTL_MS = 10 * 60 * 1000;
var CONFIRM_MS = 5000;
var CONFIRM_POLL_MS = 250;
// Clear and add: the whole placement answers within this (the server gives up on the device at 8 s).
var CLEAR_MS = 6500;
// An add Volumio hasn't finished holds back the next placement for at most this long. (Volumio 4 never
// finishes one with a track it can't load.)
var WRITE_MS = 60000;
// Clear and add: nothing playing counts only after this long. Volumio is "stop" for a moment in every
// skip (previous() waits 500 ms), with the position it goes to next still pending.
var IDLE_MS = 1000;
// What a Ready card can be placed as, told to the sheet: an older plugin names nothing (append only).
var CHOICES = ['append', 'replace'];
// A "current track" salt lives as long as a Ready (a seed confirmed minutes before Build must
// not read as "the starting track changed"); while the same item plays, the same salt is reused, so
// status polling doesn't churn the table.
var SALT_TTL_MS = READY_TTL_MS;
var SALT_MAX = 32;
var MIN_PICKS = 5;
var WANT_MAX = 5; // artists a plan can name, to hear and to compare to
var PER_QUERY_MAX = 25;
var CANDIDATES_MAX = 200;
var ALBUM_SONGS_MAX = 15;
// A finished list, by its length: at most so many songs of one album, and at least so many of the customer's own music
// and of the services each, as far as the searches found them (balance).
var ALBUM_MAX = { 10: 3, 25: 5 };
var SIDE_MIN = { 10: 3, 25: 7 };
var ARTIST_SHARE = 100; // candidates the artist queries of a plan share before the other queries get theirs
var YEARS_MAX = 2000; // album years one Build remembers
var COPY_ALBUMS_MAX = 8; // albums one song's year can come from
var PICK_BYTES_MAX = 20480 - 1024; // build pick byte cap less a margin for the server template
var YEAR_BYTES = ',"y":1998'.length; // what a year adds to a candidate
var SEARCH_CONCURRENCY = 3;
var PLAYER_READ_MS = 20000; // one search or browse, however it answers
var MAX_SAFE = 9007199254740991;

var HEX32 = /^[0-9a-f]{32}$/;
var HEX64 = /^[0-9a-f]{64}$/;
var HEX16 = /^[0-9a-f]{16}$/;
var HEX12 = /^[0-9a-f]{12}$/;
var NONCE_RE = /^[A-Za-z0-9_-]{22}$/;
var UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
var JOB_ID_RE = /^[0-9a-f]{32}:(0|[1-9][0-9]{0,15})$/;
var B64URL_SEG = /^[A-Za-z0-9_-]+$/;
var INT_RE = /^(0|[1-9][0-9]{0,15})$/;
var ORIGIN_RE = /^https:\/\/[A-Za-z0-9.-]+(:[0-9]{1,5})?$/;

// The URI allowlist per service, and album expansion.
var SONG_URI = {
  mpd: /^music-library\/[^\0]{1,1024}$/,
  qobuz: /^qobuz:\/\/song\/[0-9]{1,20}$/,
  tidal: /^tidal:\/\/song\/[0-9]{1,20}$/
};
var SOURCES = ['mpd', 'qobuz', 'tidal'];
var HAS_MS = 60000;             // Volumio is asked for its music services again after this
var HAS_SOON_MS = 5000;         // while it can still be loading them
var HAS_LOADING_MS = 120000;    // how long after the start that is
var HAS_WAIT_MS = 2000;         // status goes out without the sources rather than later
var SERVICE_RANK = { mpd: 0, qobuz: 1, tidal: 2 };
var ALBUM_URI = {
  mpd: /^albums:\/\/[^\0]{1,512}$/,
  qobuz: /^qobuz:\/\/album\/[A-Za-z0-9]{1,40}$/,
  tidal: /^tidal:\/\/album\/[0-9]{1,20}$/
};
// "Start AI Radio": the tapped song or album, as the page names it. The service is the one the URI belongs to.
var START_MAX = { uri: 1024, title: 256, artist: 256, album: 256 };
var START_COUNT = 25;
var START_TEXT = {
  song: 'Music like the seed track: the same genre, mood and era, from different artists.',
  album: 'Music like the seed track and its album: the same genre, mood and era, from different artists.'
};
var START_LOOK_MS = 1500; // how long a song of the customer's own waits for its genre and year
var END_LOOK_MS = 500; // how often it is looked whether the queue's last song has ended
var RAN_OUT_MS = 2000; // the end of a song isn't known more exactly
var GENRE_MAX = 40;
// A genre is part of the request, so none that would ask for something else: "Live", "Covers of Disney", "90s", "by Korn".
var GENRE_NOT = /\p{N}|(?:^|[^\p{L}])(?:live|covers?|by|versions?|remix(?:es)?|acoustic|demos?|karaoke|instrumentals?|tributes?|like|not?|only|without|except|unknown|other)(?:$|[^\p{L}])/iu;
// What a query from the server may look like, checked again on the player.
var QUERY_RE = /^(?!\p{M})[\p{L}\p{M}\p{N} '&.,:!?()/-]{1,60}$/u;

var LIVE = { planning: 1, searching: 1, choosing: 1 };

// ── small helpers ─────────────────────────────────────────────────────────────

function own(o, k) {
  return Object.prototype.hasOwnProperty.call(o, k);
}

function plainObject(o) {
  return !!o && typeof o === 'object' && !Array.isArray(o) && Object.getPrototypeOf(o) === Object.prototype;
}

function nonNegInt(v) {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
}

function exactKeys(o, required, optional) {
  if (!plainObject(o)) return false;
  var keys = Object.keys(o);
  for (var i = 0; i < required.length; i++) if (!own(o, required[i])) return false;
  for (var j = 0; j < keys.length; j++) {
    if (required.indexOf(keys[j]) === -1 && (!optional || optional.indexOf(keys[j]) === -1)) return false;
  }
  return true;
}

function hex(bytes) {
  return crypto.randomBytes(bytes).toString('hex');
}

function sha256hex(s) {
  return crypto.createHash('sha256').update(s, 'utf8').digest('hex');
}

/** Canonical JSON = keys sorted recursively (UTF-16 code-unit order), arrays in order, no whitespace. */
function canonicalJson(v) {
  if (Array.isArray(v)) return '[' + v.map(canonicalJson).join(',') + ']';
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v).sort().map(function (k) {
      return JSON.stringify(k) + ':' + canonicalJson(v[k]);
    }).join(',') + '}';
  }
  return JSON.stringify(v);
}

/** The op fields the MAC covers: every data key except auth and owner (op included). */
function macFields(data) {
  var out = {};
  Object.keys(data).forEach(function (k) {
    if (k !== 'auth' && k !== 'owner') out[k] = data[k];
  });
  return out;
}

/**
 * HMAC-SHA256(aiRouteKey (32 raw bytes), "litgui-ai-req-v1" 0 deviceId 0 owner 0 pairEpoch 0
 * ts 0 nonce 0 hex(sha256(canonical JSON))), 64 lowercase hex.
 */
function requestMac(keyHex, deviceId, owner, pairEpoch, ts, nonce, fields) {
  var msg = ['litgui-ai-req-v1', deviceId, owner, String(pairEpoch), String(ts), nonce, sha256hex(canonicalJson(fields))].join('\u0000');
  return crypto.createHmac('sha256', Buffer.from(keyHex, 'hex')).update(msg, 'utf8').digest('hex');
}

function constEq(a, b) {
  var x = Buffer.from(String(a), 'utf8');
  var y = Buffer.from(String(b), 'utf8');
  if (x.length !== y.length) {
    crypto.timingSafeEqual(x, x); // same work either way
    return false;
  }
  return crypto.timingSafeEqual(x, y);
}

// controls first, then NFC: a control between a base character and a combining mark would otherwise
// keep them from composing, and every user of the text (clip, the file-name check) must see one form
function stripControls(s) {
  return String(s).replace(/[\u0000-\u001f\u007f-\u009f]/g, '').normalize('NFC');
}

function clip(s, n) {
  if (typeof s !== 'string') return '';
  var t = stripControls(s).trim();
  return Array.from(t).slice(0, n).join('');
}

// ── song key ──────────────────────────────────────────────────────────────────

var FEAT_INLINE = /\s(?:feat\.?|ft\.?|featuring)\s.*$/;
var KEEP_WORDS = /\b(?:remix|acoustic|instrumental|demo|extended)\b/;
var QUALIFIER = new RegExp('^(?:' + [
  '(?:feat\\.?|ft\\.?|featuring)\\s.*',
  'remaster(?:ed)?(?:\\s\\d{4})?(?:\\s(?:version|edit|mix))?',
  '\\d{4}\\s(?:digital\\s)?remaster(?:ed)?(?:\\s(?:version|edit|mix))?',
  'live(?:\\s(?:at|from|in)\\s.*)?',
  '(?:album|single|radio|original|mono|stereo)(?:\\s(?:version|edit|mix))?',
  'version',
  'edit'
].join('|') + ')$');

function fold(s) {
  return String(s || '').normalize('NFKC').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');
}

function isQualifier(seg) {
  var t = seg.trim().replace(/\s+/g, ' ');
  return !!t && !KEEP_WORDS.test(t) && QUALIFIER.test(t);
}

function finish(s) {
  return s.replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();
}

function normTitle(title) {
  var t = fold(title);
  // bracketed qualifiers: "(feat. ...)", "[Remastered 2009]", "(Live at Knebworth)", "(Radio Edit)"
  t = t.replace(/\s*[(\[]([^()\[\]]*)[)\]]/g, function (m, inner) {
    return isQualifier(inner) ? '' : m;
  });
  // dash suffixes: "Here Comes the Sun - Remastered 2009"
  var parts = t.split(/\s+-\s+/);
  t = [parts[0]].concat(parts.slice(1).filter(function (p) { return !isQualifier(p); })).join(' - ');
  t = t.replace(FEAT_INLINE, '');
  return finish(t);
}

function normArtist(artist) {
  var a = fold(artist);
  a = a.replace(/\s*[(\[]\s*(?:feat\.?|ft\.?|featuring)\s[^()\[\]]*[)\]]/g, '');
  a = a.replace(FEAT_INLINE, '');
  a = a.trim().replace(/^the\s+/, '');
  a = a.replace(/&/g, ' and ');
  return finish(a);
}

// What stands between the names of a credit ("X & Y", "X feat. Y", "Y, X", "X (Y)").
var CREDIT_SPLIT = /[([]\s*(?:feat\.?|ft\.?|featuring|with)\s|[&+,;\/|()[\]]|\s(?:and|x|vs\.?|with|feat\.?|ft\.?|featuring)\s/;
// What a name keeps or loses from one release to the next: "Bill Evans Trio", "The Jimi Hendrix Experience".
var ENSEMBLE = /(\S)\s+(?:(?:big|jazz)\s+)?(?:trio|quartet|quintet|sextet|septet|octet|band|orchestra|ensemble|experience|group)$/;

/**
 * The names of a credit in order, normalised and without spaces, each {bare, full}: full keeps a leading
 * "the", which counts inside a name only ("Tyler, The Creator").
 */
function creditNames(artist) {
  return fold(artist).split(CREDIT_SPLIT).map(function (p) {
    var full = finish(p).replace(ENSEMBLE, '$1');
    return { bare: full.replace(/^the\s+/, '').replace(/\s/g, ''), full: full.replace(/\s/g, '') };
  }).filter(function (n) { return n.full; });
}

/** The names from the i-th on as one, up to `length` characters or a little more. */
function joinNames(names, i, length) {
  var run = names.length > i ? names[i].bare : '';
  for (var j = i + 1; j < names.length && run.length < length; j++) run += names[j].full;
  return run;
}

/** Whether a credit has the name (all of its creditNames as one): one or more of its whole names, never a word inside one. */
function isCredited(credit, name) {
  var names = creditNames(credit);
  return !!name && names.some(function (_, i) { return joinNames(names, i, name.length) === name; });
}

/** Whether a title marks a live recording, in a part normTitle takes off: "(Live at Reading)", "- Live". */
function isLive(title) {
  return fold(title).split(/[()[\]]|\s+-\s+/).slice(1).some(function (p) { return /^live\b/.test(p.trim()) && isQualifier(p); });
}

function songKey(artist, title) {
  return normArtist(artist) + '|' + normTitle(title);
}

/** One recording: the full title, so a live or remixed version is another song (want.versions). */
function recordingKey(artist, title) {
  return normArtist(artist) + '|' + finish(fold(title));
}

// ── default I/O (real filesystem; tests inject faults through opts.io) ─────────

var realIo = {
  open: function (p, flags, mode) { return fs.openSync(p, flags, mode); },
  fstat: function (fd) { return fs.fstatSync(fd); },
  read: function (fd, max) {
    var buf = Buffer.alloc(max);
    var n = 0;
    var r;
    while (n < max && (r = fs.readSync(fd, buf, n, max - n, null)) > 0) n += r;
    return buf.slice(0, n);
  },
  write: function (fd, data) {
    var buf = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8');
    var n = 0;
    while (n < buf.length) n += fs.writeSync(fd, buf, n, buf.length - n);
  },
  fdatasync: function (fd) { fs.fdatasyncSync(fd); },
  close: function (fd) { fs.closeSync(fd); },
  lstat: function (p) { return fs.lstatSync(p); },
  readlink: function (p) { return fs.readlinkSync(p); },
  rename: function (a, b) { fs.renameSync(a, b); },
  unlink: function (p) { fs.unlinkSync(p); },
  fsyncDir: function (dir) {
    var fd = fs.openSync(dir, 'r');
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  },
  mkdir: function (dir) { fs.mkdirSync(dir, { recursive: true, mode: 488 }); } // 0750
};

var C = fs.constants;
var O_NOFOLLOW = C.O_NOFOLLOW || 0;

/** uid of <name> in /etc/passwd, gid of <name> in /etc/group; null when absent. */
function lookupId(file, name) {
  try {
    var lines = fs.readFileSync(file, 'utf8').split('\n');
    for (var i = 0; i < lines.length; i++) {
      var f = lines[i].split(':');
      if (f[0] === name && INT_RE.test(f[2] || '')) return Number(f[2]);
    }
  } catch (e) {}
  return null;
}

// ── token file ─────────────────────────────────────────────────────────

/**
 * Parse "<exp> <aiToken> <aiRouteKey> <aiRouteKeyNext> <aiOwner> <aiPairEpoch> <aiIat>".
 * Returns the fields plus the JWT's sub (signature not checked here), or null.
 */
function parseToken(text) {
  if (typeof text !== 'string') return null;
  var f = text.split(' ');
  if (f.length !== 7) return null;
  if (!INT_RE.test(f[0]) || !INT_RE.test(f[5]) || !INT_RE.test(f[6])) return null;
  var segs = f[1].split('.');
  if (f[1].length > 2048 || segs.length !== 3 || !segs.every(function (s) { return B64URL_SEG.test(s); })) return null;
  if (!HEX64.test(f[2]) || !HEX64.test(f[3]) || !UUID_RE.test(f[4])) return null;
  var sub = null;
  var iss = null;
  try {
    var claims = JSON.parse(Buffer.from(segs[1], 'base64url').toString('utf8'));
    sub = claims && typeof claims.sub === 'string' && UUID_RE.test(claims.sub) ? claims.sub : null;
    // the issuer is where AI requests go: an https origin only
    iss = claims && typeof claims.iss === 'string' && ORIGIN_RE.test(claims.iss) ? claims.iss : null;
  } catch (e) {
    sub = null;
  }
  if (!sub || !iss) return null;
  return {
    raw: text,
    exp: Number(f[0]),
    token: f[1],
    key: f[2],
    keyNext: f[3],
    owner: f[4],
    pairEpoch: Number(f[5]),
    iat: Number(f[6]),
    sub: sub,
    iss: iss
  };
}

function sameIdentity(a, b) {
  return !!a && !!b && a.deviceId === b.deviceId && a.owner === b.owner && a.pairEpoch === b.pairEpoch;
}

function freshGens() {
  return { epoch: hex(16), consentGen: 0, historyGen: 0, radioGen: 0, stationsGen: 0, jobSeq: 0 };
}

function validState(s) {
  if (!plainObject(s) || s.v !== 1 || !plainObject(s.gens)) return false;
  var g = s.gens;
  if (!HEX32.test(g.epoch || '')) return false;
  if (!['consentGen', 'historyGen', 'radioGen', 'stationsGen', 'jobSeq'].every(function (k) { return nonNegInt(g[k]); })) return false;
  if (s.identity !== null) {
    if (!plainObject(s.identity) || !UUID_RE.test(s.identity.deviceId || '') || !UUID_RE.test(s.identity.owner || '') || !nonNegInt(s.identity.pairEpoch)) return false;
  }
  if (s.consent !== null) {
    if (!plainObject(s.consent) || !nonNegInt(s.consent.version) || typeof s.consent.owner !== 'string' || typeof s.consent.deviceId !== 'string') return false;
  }
  return true;
}

function copyGens(g) {
  return { epoch: g.epoch, consentGen: g.consentGen, historyGen: g.historyGen, radioGen: g.radioGen, stationsGen: g.stationsGen, jobSeq: g.jobSeq };
}

function AiError(code, extra) {
  this.aiCode = code;
  this.extra = extra || null;
}

function fail(code, extra) {
  throw new AiError(code, extra);
}

// ── op schema ──────────────────────────────────────────────────

var BASE_KEYS = ['auth', 'owner', 'op'];

function expectOk(e, required, optional) {
  if (!exactKeys(e, required, optional)) return false;
  return Object.keys(e).every(function (k) {
    return k === 'epoch' ? HEX32.test(typeof e.epoch === 'string' ? e.epoch : '') : nonNegInt(e[k]);
  });
}

/** consentMin, added by the server: the oldest version of AI's terms it accepts. */
function minOk(data) {
  return !own(data, 'consentMin') || nonNegInt(data.consentMin);
}

/** Different sources, any number of them. */
function sourceList(v) {
  return Array.isArray(v) && new Set(v).size === v.length && v.every(function (s) { return SOURCES.indexOf(s) !== -1; });
}

/** What a build starts from, {kind, service, uri, title, artist, album}, or null. */
function parseStart(v) {
  if (!exactKeys(v, ['kind', 'service', 'uri', 'title', 'artist', 'album'])) return null;
  if (v.kind !== 'song' && v.kind !== 'album') return null;
  var ok = Object.keys(START_MAX).every(function (k) {
    return typeof v[k] === 'string' && v[k].length <= START_MAX[k] && !/\p{Cs}/u.test(v[k]);
  });
  if (!ok || !stripControls(v.title).trim() || stripControls(v.uri) !== v.uri.normalize('NFC')) return null;
  if (!own(SONG_URI, v.service)) return null;
  // The queue names a local file mnt/<path>, a search music-library/<path> (itemKey).
  var uri = v.kind === 'song' && v.service === 'mpd' ? v.uri.replace(/^mnt\/(?![^]*(?:music-library|mnt)\/)/, 'music-library/') : v.uri;
  if (!(v.kind === 'song' ? SONG_URI : ALBUM_URI)[v.service].test(uri)) return null;
  if (v.service === 'mpd') {
    var parts = uri.slice(v.kind === 'album' ? 'albums://'.length : 0).split('/');
    if (v.kind === 'album' && (parts.length !== 2 || !parts[0] || !parts[1])) return null; // albums://artist/album
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i];
      if (v.kind === 'album') {
        try { part = decodeURIComponent(part); } catch (e) { return null; }
        if (/[\u0000-\u001f\u007f-\u009f]/.test(part)) return null;
      }
      if (/^(?:\.|%2e){1,2}$/i.test(part)) return null;
    }
  }
  return { kind: v.kind, service: v.service, uri: uri, title: v.title, artist: v.artist, album: v.album };
}

/** The validated op, or null. */
function parseOp(data) {
  var op = data.op;
  var k = function (extra, optional) { return exactKeys(data, BASE_KEYS.concat(extra), optional); };
  switch (op) {
    case 'status':
      if (!k([], ['consentMin', 'brief']) || !minOk(data) || (own(data, 'brief') && data.brief !== true)) return null;
      return { op: op, consentMin: data.consentMin, brief: data.brief === true };
    case 'build': {
      if (own(data, 'start')) {
        // the page names the song or album only; what is asked for is this plugin's (START_TEXT)
        if (!k(['start', 'count', 'expect'], ['consentMin']) || !minOk(data) || data.count !== START_COUNT) return null;
        var start = parseStart(data.start);
        if (!start || !expectOk(data.expect, ['epoch', 'jobSeq', 'consentGen', 'historyGen'])) return null;
        return { op: op, start: start, prompt: START_TEXT[start.kind], count: data.count, seedMarker: null, consentMin: data.consentMin, expect: data.expect };
      }
      if (!k(['prompt', 'count', 'expect'], ['seed', 'consentMin']) || !minOk(data)) return null;
      // ≤ 200 Unicode code points, the server's count
      if (typeof data.prompt !== 'string' || Array.from(data.prompt).length > 200) return null;
      var prompt = clip(data.prompt, 200);
      if (!prompt) return null;
      if ([10, 25].indexOf(data.count) === -1) return null;
      var seed = own(data, 'seed') ? data.seed : null;
      if (seed !== null && !(exactKeys(seed, ['marker']) && typeof seed.marker === 'string' && HEX12.test(seed.marker))) return null;
      if (!expectOk(data.expect, ['epoch', 'jobSeq', 'consentGen', 'historyGen'])) return null;
      return { op: op, prompt: prompt, count: data.count, seedMarker: seed ? seed.marker : null, consentMin: data.consentMin, expect: data.expect };
    }
    case 'place': {
      if (!k(['jobId', 'jobToken', 'choice', 'stateToken'], ['expect'])) return null;
      if (typeof data.jobId !== 'string' || !JOB_ID_RE.test(data.jobId)) return null;
      if (typeof data.jobToken !== 'string' || !HEX32.test(data.jobToken)) return null;
      if (['append', 'replace', 'playnow', 'discard'].indexOf(data.choice) === -1) return null;
      if (typeof data.stateToken !== 'string' || !HEX16.test(data.stateToken)) return null;
      if (own(data, 'expect') && !expectOk(data.expect, ['epoch', 'rev'])) return null;
      if (data.choice === 'playnow' && !own(data, 'expect')) return null; // Play now needs expect.rev
      return { op: op, jobId: data.jobId, jobToken: data.jobToken, choice: data.choice, stateToken: data.stateToken, expect: data.expect || null };
    }
    case 'cancel':
      if (!k(['jobId', 'jobToken'])) return null;
      if (typeof data.jobId !== 'string' || !JOB_ID_RE.test(data.jobId)) return null;
      if (typeof data.jobToken !== 'string' || !HEX32.test(data.jobToken)) return null;
      return { op: op, jobId: data.jobId, jobToken: data.jobToken };
    case 'consent':
      if (own(data, 'withdraw')) {
        if (!k(['withdraw', 'expect'], ['clear'])) return null;
        if (data.withdraw !== true) return null;
        if (own(data, 'clear') && typeof data.clear !== 'boolean') return null;
        var clear = data.clear === true;
        if (!expectOk(data.expect, clear ? ['epoch', 'consentGen', 'radioGen', 'historyGen'] : ['epoch', 'consentGen', 'radioGen'])) return null;
        return { op: 'withdraw', clear: clear, expect: data.expect };
      }
      if (!k(['version', 'expect'])) return null;
      // a newer text on the server needs no new plugin: it decides from status's consentVersion what is current
      if (!nonNegInt(data.version) || data.version < CONSENT_VERSION) return null;
      if (!expectOk(data.expect, ['epoch', 'consentGen'])) return null;
      return { op: 'consent', version: data.version, expect: data.expect };
    case 'clearHistory':
      if (!k(['expect'])) return null;
      if (!expectOk(data.expect, ['epoch', 'historyGen'])) return null;
      return { op: op, expect: data.expect };
    case 'home':
      if (!k(['on', 'expect']) || typeof data.on !== 'boolean' || !expectOk(data.expect, ['epoch', 'consentGen'])) return null;
      return { op: op, on: data.on, ts: data.auth && data.auth.ts, expect: data.expect };
    case 'sources':
      if (!k(['sources', 'was', 'expect'])) return null;
      if (!sourceList(data.sources) || !data.sources.length || !sourceList(data.was)) return null;
      if (!expectOk(data.expect, ['epoch', 'consentGen'])) return null;
      return { op: op, sources: data.sources, was: data.was, expect: data.expect };
    default:
      return null;
  }
}

// ── AiRadio ───────────────────────────────────────────────────────────────────

/**
 * @param {object} opts
 *   volumio   {readState(), addQueueItems(items), queueItems(), newItems(old), removeOld(old),
 *              replaceAndPlay(arg), search(q), browse(uri),
 *              transitionPending?()}  (litgui.js wires Volumio; tests inject a fake). readState() also
 *              says which item is `current` (-1: none) and whether Volumio has already handed the song
 *              after it to the player (`prefetched`)
 *   postStep  (body, bearer, origin) -> Promise<{status, body}>  the call to LitGUI's server, to the token's
 *             issuer, already checked equal to apiBase() (default: HTTPS to {origin}/api/ai/step)
 *   apiBase   () -> https origin or null (root's /etc/litgui-tunnel/api-base)
 *   io, now, setTimer, clearTimer, log, tokenFile, dataDir, tunnelUid, volumioGid, playNow
 */
function AiRadio(opts) {
  opts = opts || {};
  this.io = opts.io || realIo;
  this.now = opts.now || Date.now;
  // monotonic ms: deadlines that a wall-clock step must not stretch
  this.mono = opts.mono || function () { return Number(process.hrtime.bigint() / 1000000n); };
  var setTimer = opts.setTimer || function (fn, ms) { var t = setTimeout(fn, ms); if (t.unref) t.unref(); return t; };
  // An error in a timer would end Volumio, which runs the plugins in its own process.
  this.setTimer = function (fn, ms) {
    return setTimer(function () {
      try { fn(); } catch (e) { this.log('[LitGUI] ai-timer-error: ' + (e && e.message ? e.message : e)); }
    }.bind(this), ms);
  }.bind(this);
  this.clearTimer = opts.clearTimer || clearTimeout;
  this.log = opts.log || function () {};
  this.tokenFile = opts.tokenFile || TOKEN_FILE;
  this.dataDir = opts.dataDir || DATA_DIR;
  this.statePath = path.join(this.dataDir, STATE_NAME);
  this.journalPath = path.join(this.dataDir, JOURNAL_NAME);
  this.tunnelUid = opts.tunnelUid !== undefined ? opts.tunnelUid : lookupId('/etc/passwd', 'litgui-tunnel');
  this.volumioGid = opts.volumioGid !== undefined ? opts.volumioGid : lookupId('/etc/group', 'volumio');
  this.volumio = opts.volumio;
  this.apiBase = opts.apiBase || function () { return null; };
  this.postStep = opts.postStep || defaultPostStep(this);
  // Play now isn't offered. Default off.
  this.playNow = opts.playNow === true;

  this.atHome = new atHome.AiHome(this, { parse: parseOp, fail: fail });
  this.state = null;
  this.uncertain = false;
  this.tok = null;
  this.skew = 0;
  this.prevKeys = null; // {keys, until (monotonic ms), identity}
  this.job = null;
  this.rev = 0;
  this.lastSnapshot = null;
  this.startedAt = this.mono();
  this.has = null; // {list, until (monotonic ms)}: the sources this player has
  this.salts = []; // [{salt, at, position, uri, service}] issued in status (radio.current)
  this.reason = null; // sticky availability reason from LitGUI's server
  this.commitChain = Promise.resolve();
  this.write = null; // the last placement's Volumio call: {open, until (monotonic ms)}
  this.journal = { horizon: 0, nonces: new Set(), maxTs: 0, lastCompact: 0, ok: false };
  this.refusals = { windowStart: 0, n: 0, loggedAt: -Infinity };
  this.timers = { poll: null, uncertain: null, ready: null };
  this.started = false;
}

AiRadio.prototype._nowS = function () {
  return Math.floor(this.now() / 1000);
};

AiRadio.prototype.start = function () {
  this.startedAt = this.mono();
  // (paths resolved here: the controller's tests point dataDir / tokenFile at fixtures first)
  this.statePath = path.join(this.dataDir, STATE_NAME);
  this.journalPath = path.join(this.dataDir, JOURNAL_NAME);
  try { this.io.mkdir(this.dataDir); } catch (e) {}
  this._loadState();
  this._loadJournal();
  this.journal.lastCompact = this._nowS();
  this.started = true;
  this._poll();
};

AiRadio.prototype.stop = function () {
  this.started = false;
  var t = this.timers;
  Object.keys(t).forEach(function (k) { if (t[k]) this.clearTimer(t[k]); t[k] = null; }, this);
  if (this.job && (LIVE[this.job.phase] || this.job.phase === 'ready')) this._endJob(this.job, 'cancelled', 'cancelled');
};

/** Re-read the token file at least every 60 s (key refresh, re-pair detection). */
AiRadio.prototype._poll = function () {
  var self = this;
  var tok = this._token();
  if (tok) this._ensureIdentity(tok);
  if (this.started) this.timers.poll = this.setTimer(function () { self._poll(); }, TOKEN_POLL_MS);
};

// ── token file ────────────────────────────────────────────────────────────────

/**
 * The record is the target text of a dangling symlink, never file content: Volumio's web server
 * runs as the same user as this process and serves files to the home network. Nothing here opens
 * the path. An ordinary file (an older wrapper) is refused.
 */
AiRadio.prototype._readTokenFile = function () {
  var io = this.io;
  var p = this.tokenFile;
  var text;
  var st;
  if (this.tunnelUid === null || this.volumioGid === null) return null;
  try {
    // the text and the mtime must belong to the same link (the wrapper replaces it by rename)
    do {
      text = io.readlink(p);
      st = io.lstat(p);
    } while (io.readlink(p) !== text);
  } catch (e) {
    return null;
  }
  if (st.uid !== this.tunnelUid || st.gid !== this.volumioGid) return null;
  var t = parseToken(text);
  if (t) t.mtime = Math.floor(st.mtimeMs / 1000);
  return t;
};

/**
 * The current token file, or null (keys dropped at once). A refreshed file keeps the previous
 * file's keys for 10 minutes (monotonic) only when its pairing {sub, aiOwner, aiPairEpoch} is the
 * same. skew = mtime - aiIat, recorded when a new aiIat is first seen.
 * The aiToken's issuer must equal the active configured API origin (root's api-base); during
 * an install window (new api-base, old token file) the file is not usable: ai_not_ready.
 */
AiRadio.prototype._token = function () {
  var t = this._readTokenFile();
  var nowS = this._nowS();
  var mono = this.mono();
  if (t) {
    var base = this.apiBase();
    if (!base || t.iss !== base) t = null;
  }
  if (t) {
    var skew = this.tok && this.tok.iat === t.iat ? this.skew : t.mtime - t.iat;
    if (t.exp <= nowS - skew) t = null; // expired
    else this.skew = skew;
  }
  if (!t) {
    this.tok = null;
    this.prevKeys = null;
    return null;
  }
  var old = this.tok;
  if (old && old.raw !== t.raw) {
    if (old.sub === t.sub && old.owner === t.owner && old.pairEpoch === t.pairEpoch) {
      this.prevKeys = { keys: [old.key, old.keyNext], until: mono + PREV_KEY_GRACE_S * 1000, sub: t.sub, owner: t.owner, pairEpoch: t.pairEpoch };
    } else {
      this.prevKeys = null;
    }
  }
  if (this.prevKeys && (this.prevKeys.until < mono || this.prevKeys.sub !== t.sub || this.prevKeys.owner !== t.owner || this.prevKeys.pairEpoch !== t.pairEpoch)) {
    this.prevKeys = null;
  }
  this.tok = t;
  return t;
};

/** The server has AI on for this player (its keys are here and valid). */
AiRadio.prototype.isReady = function () {
  return this._token() !== null;
};

function tokIdentity(t) {
  return { deviceId: t.sub, owner: t.owner, pairEpoch: t.pairEpoch };
}

/** Only the token file's identity decides; a change wipes everything (logical replacement). */
AiRadio.prototype._ensureIdentity = function (tok) {
  var id = tokIdentity(tok);
  if (sameIdentity(this.state.identity, id)) return;
  if (this.state.identity) {
    this.log('[LitGUI] ai-identity-changed: AI state wiped');
    if (this.job) this._endJob(this.job, 'cancelled', 'auth');
    this.salts = [];
    this._resetJournal();
    this._replaceState(id, this.state.identity.owner === id.owner ? this._off() : []);
  } else {
    var next = this._clone();
    next.identity = id;
    this._commitBestEffort(next);
  }
};

// ── durable state ────────────────────────────────────────────

AiRadio.prototype._clone = function () {
  return JSON.parse(JSON.stringify(this.state));
};

AiRadio.prototype._loadState = function () {
  var s = null;
  var io = this.io;
  var fd;
  try {
    fd = io.open(this.statePath, C.O_RDONLY | O_NOFOLLOW);
    try {
      var st = io.fstat(fd);
      if (st.isFile() && st.size <= STATE_MAX) s = JSON.parse(io.read(fd, STATE_MAX + 1).toString('utf8'));
    } finally {
      io.close(fd);
    }
  } catch (e) {
    s = null;
  }
  if (validState(s)) {
    this.state = s;
    return;
  }
  // missing, unreadable, oversized or invalid -> recreated at start with a new epoch
  this._replaceState(null);
};

/** A logical replacement: new epoch, generations from zero, no consent. `off`: the sources that stay off. */
AiRadio.prototype._replaceState = function (identity, off) {
  var fresh = { v: 1, identity: identity, gens: freshGens(), consent: null };
  if (off && off.length) fresh.sourcesOff = off;
  this.state = fresh; // in memory even if the write fails: the next mutation writes it whole
  this._commitBestEffort(fresh);
};

AiRadio.prototype._commitBestEffort = function (next) {
  try {
    this._commit(next);
  } catch (e) {
    if (!(e instanceof AiError)) throw e;
    this.state = next;
    this.log('[LitGUI] ai-state-write-failed (retried with the next mutation)');
  }
};

/**
 * One atomic replacement of ai-history.json. Returns "ok" or "uncertain" (published, directory
 * fsync failed); throws ai_not_ready when nothing was published (temp write, fdatasync, rename).
 */
AiRadio.prototype._commit = function (next) {
  var io = this.io;
  var tmp = this.statePath + '.tmp-' + hex(6);
  var body = JSON.stringify(next);
  var fd = null;
  var published = false;
  try {
    fd = io.open(tmp, C.O_WRONLY | C.O_CREAT | C.O_EXCL | O_NOFOLLOW, 416);
    io.write(fd, body);
    io.fdatasync(fd);
    io.close(fd);
    fd = null;
    io.rename(tmp, this.statePath);
    published = true;
    io.fsyncDir(this.dataDir);
    this.state = next;
    return 'ok';
  } catch (e) {
    if (fd !== null) { try { io.close(fd); } catch (e2) {} }
    if (!published) {
      try { io.unlink(tmp); } catch (e3) {}
      this.log('[LitGUI] ai-state-write-failed before publication');
      fail('ai_not_ready');
    }
    this.state = next;
    this._enterUncertain();
    return 'uncertain';
  }
};

AiRadio.prototype._enterUncertain = function () {
  var self = this;
  if (!this.uncertain) this.log('[LitGUI] ai-state-uncertain: directory fsync failed; mutations blocked');
  this.uncertain = true;
  if (this.timers.uncertain) return;
  var tick = function () {
    self.timers.uncertain = null;
    if (!self.uncertain) return;
    self._retryUncertain();
    if (self.uncertain) self.timers.uncertain = self.setTimer(tick, UNCERTAIN_RETRY_MS);
  };
  this.timers.uncertain = this.setTimer(tick, UNCERTAIN_RETRY_MS);
};

AiRadio.prototype._retryUncertain = function () {
  if (!this.uncertain) return;
  try {
    this.io.fsyncDir(this.dataDir);
  } catch (e) {
    return;
  }
  this.uncertain = false;
  if (this.timers.uncertain) { this.clearTimer(this.timers.uncertain); this.timers.uncertain = null; }
  this.log('[LitGUI] ai-state-confirmed: directory fsync succeeded');
};

// ── nonce journal (best-effort filter) ────────────────────────────────────────

AiRadio.prototype._resetJournal = function () {
  this.journal.horizon = 0;
  this.journal.nonces = new Set();
  this.journal.maxTs = 0;
  this._writeJournal(0, []);
};

/** Missing, empty, torn or unreadable -> recreated; a torn last line is dropped. Never fail-closed. */
AiRadio.prototype._loadJournal = function () {
  var text = null;
  var io = this.io;
  var fd;
  try {
    fd = io.open(this.journalPath, C.O_RDONLY | O_NOFOLLOW);
    try {
      var st = io.fstat(fd);
      if (st.isFile() && st.size <= JOURNAL_READ_MAX) text = io.read(fd, JOURNAL_READ_MAX + 1).toString('utf8');
    } finally {
      io.close(fd);
    }
  } catch (e) {
    text = null;
  }
  var j = this.journal;
  j.horizon = 0;
  j.nonces = new Set();
  j.maxTs = 0;
  var lines = text ? text.split('\n') : [];
  var torn = lines.length > 0 && lines[lines.length - 1] !== '';
  if (!torn) lines.pop(); // the "" after the final newline
  var m = lines.length ? /^H (0|[1-9][0-9]{0,15})$/.exec(lines[0]) : null;
  if (!m) {
    if (text) this.log('[LitGUI] ai-journal-recreated');
    this._writeJournal(0, []);
    return;
  }
  var recs = [];
  var last = lines.length - 1;
  for (var i = 1; i < lines.length; i++) {
    var r = /^(0|[1-9][0-9]{0,15}) ([A-Za-z0-9_-]{22})$/.exec(lines[i]);
    if (!r) {
      if (i === last && torn) break; // torn final line: dropped
      this.log('[LitGUI] ai-journal-recreated');
      this._writeJournal(0, []);
      return;
    }
    recs.push([Number(r[1]), r[2]]);
  }
  j.horizon = Number(m[1]);
  recs.forEach(function (rec) {
    j.nonces.add(rec[1]);
    if (rec[0] > j.maxTs) j.maxTs = rec[0];
  });
  if (torn) this._writeJournal(j.horizon, recs);
  j.recs = recs;
};

/** Atomic rewrite (temp, fdatasync, rename, directory fsync). Returns true when published. */
AiRadio.prototype._writeJournal = function (horizon, recs) {
  var io = this.io;
  var tmp = this.journalPath + '.tmp-' + hex(6);
  var body = 'H ' + horizon + '\n' + recs.map(function (r) { return r[0] + ' ' + r[1] + '\n'; }).join('');
  var fd = null;
  try {
    fd = io.open(tmp, C.O_WRONLY | C.O_CREAT | C.O_EXCL | O_NOFOLLOW, 416);
    io.write(fd, body);
    io.fdatasync(fd);
    io.close(fd);
    fd = null;
    io.rename(tmp, this.journalPath);
    this.journal.recs = recs.slice();
    this.journal.ok = true;
    try { io.fsyncDir(this.dataDir); } catch (e) { /* best-effort filter: no durability claim */ }
    return true;
  } catch (e) {
    if (fd !== null) { try { io.close(fd); } catch (e2) {} }
    try { io.unlink(tmp); } catch (e3) {}
    this.journal.ok = false;
    this.log('[LitGUI] ai-journal-write-failed');
    return false;
  }
};

/**
 * Compaction, at most every 10 minutes: horizon' = max(horizon, min(serverNowEst, maxAcceptedTs)
 * - 600), bounded by server-signed timestamps, never lowered. Synchronous with the check-and-append
 * (one lock: Node's thread), from the snapshot through the rename and directory fsync.
 */
AiRadio.prototype._maybeCompact = function (force) {
  var j = this.journal;
  var nowS = this._nowS();
  if (!force && nowS - j.lastCompact < COMPACT_EVERY_S) return;
  j.lastCompact = nowS;
  var serverNow = nowS - this.skew;
  var h = Math.max(j.horizon, Math.min(serverNow, j.maxTs) - 600);
  var keep = (j.recs || []).filter(function (r) { return r[0] > h; });
  if (!this._writeJournal(h, keep)) return;
  j.horizon = h;
  j.nonces = new Set(keep.map(function (r) { return r[1]; }));
};

/** The last part of step 4 above. Throws replay_horizon / unauthorized / busy. */
AiRadio.prototype._journalFilter = function (ts, nonce, sync) {
  var j = this.journal;
  this._maybeCompact(false);
  if (!(ts > j.horizon)) fail('replay_horizon');
  if (j.nonces.has(nonce)) fail('unauthorized');
  if (j.nonces.size >= JOURNAL_MAX) {
    this._maybeCompact(true);
    if (j.nonces.size >= JOURNAL_MAX) fail('busy');
    if (!(ts > j.horizon)) fail('replay_horizon');
  }
  j.nonces.add(nonce);
  if (ts > j.maxTs) j.maxTs = ts;
  if (!j.recs) j.recs = [];
  j.recs.push([ts, nonce]);
  var io = this.io;
  var fd = null;
  try {
    if (!j.ok) {
      // not established (creation failed earlier): publish the whole journal instead
      if (!this._writeJournal(j.horizon, j.recs)) throw new Error('journal');
    } else {
      fd = io.open(this.journalPath, C.O_WRONLY | C.O_APPEND | O_NOFOLLOW);
      io.write(fd, ts + ' ' + nonce + '\n');
      if (sync) io.fdatasync(fd); // a status, asked every 1.5 s, changes nothing: not worth a write to the card
    }
  } catch (e) {
    // The filter is skipped for this request; the generation fences still hold.
    this.log('[LitGUI] ai-journal-append-failed');
  } finally {
    if (fd !== null) { try { io.close(fd); } catch (e2) {} }
  }
};

// ── request admission ─────────────────────────────────────────────────────────

AiRadio.prototype._refused = function () {
  var r = this.refusals;
  var nowS = this._nowS();
  if (nowS - r.windowStart >= 60) { r.windowStart = nowS; r.n = 0; }
  r.n++;
  if (r.n > 20 && nowS - r.loggedAt >= 3600) {
    r.loggedAt = nowS;
    this.log('[LitGUI] ai-route-refusals: more than 20 refused requests in a minute');
  }
};

/** Steps 1-6 (no state read before the MAC passes). Returns the parsed op and the token. */
AiRadio.prototype._admit = function (data) {
  if (!plainObject(data)) fail('unauthorized');
  var size;
  try { size = Buffer.byteLength(JSON.stringify(data), 'utf8'); } catch (e) { fail('bad_request'); }
  if (size > DATA_MAX) fail('bad_request');
  var tok = this._token();
  if (!tok) fail('ai_not_ready');
  var a = data.auth;
  if (!exactKeys(a, ['ts', 'nonce', 'mac']) || !nonNegInt(a.ts) || typeof a.nonce !== 'string' || !NONCE_RE.test(a.nonce) ||
      typeof a.mac !== 'string' || !HEX64.test(a.mac) || typeof data.owner !== 'string') {
    fail('unauthorized');
  }
  if (Math.abs(this._nowS() - this.skew - a.ts) > FRESH_S) fail('unauthorized');
  var fields = macFields(data);
  var keys = [tok.key, tok.keyNext];
  if (this.prevKeys && this.prevKeys.until >= this.mono()) keys = keys.concat(this.prevKeys.keys);
  var okMac = false;
  for (var i = 0; i < keys.length; i++) {
    // every candidate is compared, in constant time, whatever matched before
    if (constEq(requestMac(keys[i], tok.sub, data.owner, tok.pairEpoch, a.ts, a.nonce, fields), a.mac)) okMac = true;
  }
  if (!okMac) fail('unauthorized');
  if (!constEq(data.owner, tok.owner)) fail('unauthorized');
  this._journalFilter(a.ts, a.nonce, data.op !== 'status');
  if (!UUID_RE.test(data.owner)) fail('bad_request');
  var op = parseOp(data);
  if (!op) fail('bad_request');
  return { op: op, tok: tok };
};

/** Resolves with the answer; rejects with a code string, or {code:"stale_gen", gens}. */
AiRadio.prototype.handle = function (data) {
  var self = this;
  var r;
  try {
    r = this._admit(data);
    this._ensureIdentity(r.tok);
    this._keepMin(r.op);
    var out = this._dispatch(r.op, r.tok);
    return Promise.resolve(out).catch(function (e) { return Promise.reject(self._rejection(e)); });
  } catch (e) {
    return Promise.reject(this._rejection(e));
  }
};

/** The oldest version of the terms the server accepts: kept for the player's own page, where no server says it. */
AiRadio.prototype._keepMin = function (op) {
  if (op.consentMin === undefined || op.consentMin === this.state.consentMin || this.uncertain) return;
  var next = this._clone();
  next.consentMin = op.consentMin;
  this._commitBestEffort(next);
};

AiRadio.prototype._rejection = function (e) {
  if (!(e instanceof AiError)) {
    this.log('[LitGUI] ai-endpoint-error: ' + (e && e.message ? e.message : e));
    return 'device_error';
  }
  if (e.aiCode === 'unauthorized') this._refused();
  if (e.aiCode === 'stale_gen') return { code: 'stale_gen', gens: copyGens(this.state.gens) };
  return e.aiCode;
};

AiRadio.prototype._dispatch = function (op, tok) {
  if (op.op === 'status') {
    this._retryUncertain();
    var out = this._status(op.consentMin, op.brief);
    var self = this;
    return new Promise(function (resolve) {
      var t = self.setTimer(function () { resolve(null); }, HAS_WAIT_MS);
      self._sources().catch(function () { return null; }).then(function (s) { self.clearTimer(t); resolve(s); });
    }).then(function (s) { if (s) out.sources = s; return out; });
  }
  if (this.uncertain) {
    // A placement refused here kills the confirmation id it carried (when it names the live
    // Ready job with its token and its current id), so a replay can't place after recovery; a wrong
    // job token consumes nothing
    if (op.op === 'place') this._killReadyId(op);
    fail('ai_uncertain');
  }
  switch (op.op) {
    case 'build': return this._build(op, tok);
    case 'place': return this._place(op);
    case 'cancel': return this._cancel(op);
    case 'consent': return this._consent(op);
    case 'withdraw': return this._withdraw(op);
    case 'clearHistory': return this._clearHistory(op);
    case 'sources': return this._setSources(op);
    case 'home': return this._setHome(op);
  }
  fail('bad_request');
};

AiRadio.prototype._cas = function (expect) {
  var g = this.state.gens;
  var ok = Object.keys(expect).every(function (k) { return expect[k] === g[k]; });
  if (!ok) fail('stale_gen');
};

AiRadio.prototype._consentCurrent = function (min) {
  var c = this.state.consent;
  var id = this.state.identity;
  return !!c && !!id && c.version >= Math.max(CONSENT_VERSION, min || 0) && c.owner === id.owner && c.deviceId === id.deviceId;
};

/** Commit or answer: ok -> continue; uncertain -> ai_uncertain with the op's effects skipped. */
AiRadio.prototype._mutate = function (next) {
  if (this._commit(next) === 'uncertain') fail('ai_uncertain');
};

// ── status ────────────────────────────────────────────────────────────────────

/**
 * A salt for the item playing now, bound to that item: queue position, URI and source.
 * While the same item plays the salt is reused, and every status that hands it out renews
 * its lifetime (monotonic), so a seed confirmed from a status read always gets a full one.
 */
AiRadio.prototype._issueSalt = function (position, cur) {
  var nowMs = this.mono();
  this.salts = this.salts.filter(function (s) { return nowMs - s.at < SALT_TTL_MS; });
  var last = this.salts[this.salts.length - 1];
  if (last && last.position === position && last.uri === cur.uri && last.service === cur.service) {
    last.at = nowMs;
    return last.salt;
  }
  var salt = hex(16);
  this.salts.push({ salt: salt, at: nowMs, position: position, uri: cur.uri, service: cur.service });
  if (this.salts.length > SALT_MAX) this.salts.shift();
  return salt;
};

function marker(salt, uri) {
  return sha256hex(salt + uri).slice(0, 12);
}

// Sources with no stable per-track projection (live metadata changes under one queue row):
// Webradio, and any network stream URI whatever service queued it.
var STREAM_URI = /^(?:https?|mms|mmsh|mmst|rtsp|rtmp|icy):\/\//i;
// each field ≤ 256 UTF-16 units: the whole status stays well under the server's 16 KiB answer cap
var SEED_FIELD_MAX = 256;

/**
 * A title that is only the track's file name (Volumio shows the file name when a local file has no
 * title tag). Such a track never leaves the player: not as a candidate, not as a seed. The file name is
 * part of the track's file location, which AI requests never carry (/ai: "AI requests don't include a
 * track's file location"); real tags are sent as they are.
 */
function fileNameTitle(service, uri, title) {
  if (service !== 'mpd' || typeof uri !== 'string' || typeof title !== 'string') return false;
  // both sides as they would be sent (control characters stripped, NFC, trimmed) and case-folded
  var norm = function (s) { return stripControls(s).trim().toLowerCase(); };
  var t = norm(title);
  var base = norm(uri.slice(uri.lastIndexOf('/') + 1));
  var stem = norm(base.replace(/\.[^.]*$/, ''));
  return t !== '' && (t === base || t === stem);
}

function seedField(v) {
  var t = typeof v === 'string' ? v : (v === undefined || v === null ? '' : String(v));
  if (t.length <= SEED_FIELD_MAX) return t;
  t = t.slice(0, SEED_FIELD_MAX);
  var last = t.charCodeAt(t.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? t.slice(0, -1) : t; // never end on half a surrogate pair
}

/**
 * The one authoritative seed projection of a queue item: what status shows the sheet and what
 * Build verifies. null when the item can't seed a build. The URI is not part of it (it never leaves
 * the player): the sheet checks the URI it displays against the status marker hex(sha256(salt ‖ uri))
 * and hashes that displayed URI into the seed marker; Build recomputes with the playing item's URI.
 */
function seedProjection(cur) {
  // Only the services AI playlists use: no other one's titles are sent.
  if (!own(SONG_URI, cur.service) || STREAM_URI.test(cur.uri)) return null;
  if (fileNameTitle(cur.service, cur.uri, cur.title)) return null;
  var f = seedFields(cur);
  if (!f.title) return null;
  return { service: seedField(cur.service), title: f.title, artist: f.artist, album: f.album };
}

/**
 * The one clip of a seed's text (controls stripped, NFC, trimmed, 80/60/60 code points). Status
 * shows exactly these and Build sends exactly these, so what the sheet displayed is what the model sees.
 */
function seedFields(cur) {
  return { title: clip(cur.title, 80), artist: clip(cur.artist, 60), album: clip(cur.album, 60) };
}

/**
 * The seed marker a build carries, over the status salt, the position, the URI the sheet
 * displayed and the projection it displayed, in an unambiguous encoding:
 * hex(sha256(UTF-8(JSON.stringify(["litgui-ai-seed-v2", salt, position, uri, service, title, artist, album]))))[0:12].
 * The plugin recomputes it from the playing item (its URI + projection) at Build; any difference is
 * seed_changed.
 */
function seedMarker(salt, position, uri, p) {
  return sha256hex(JSON.stringify(['litgui-ai-seed-v2', salt, position, uri, p.service, p.title, p.artist, p.album])).slice(0, 12);
}

/** Replace the live Ready job's confirmation id if this request names it exactly. */
AiRadio.prototype._killReadyId = function (op) {
  var job = this._jobFor(op.jobId, op.jobToken);
  if (job && job.phase === 'ready' && job.ready && constEq(job.ready.stateToken, op.stateToken)) {
    job.ready = { count: job.ready.count, stateToken: hex(8), rev: job.ready.rev };
  }
};

AiRadio.prototype._readState = function () {
  var s = this.volumio.readState();
  // rev: monotonic; advanced by own commits and by any change seen in the authoritative state
  var snap = JSON.stringify([s.queue.map(function (q) { return q.uri; }), s.position, s.status, s.service]);
  if (this.lastSnapshot !== null && snap !== this.lastSnapshot) this.rev++;
  this.lastSnapshot = snap;
  return s;
};

/** hex(sha256(serialised queue URIs ‖ position ‖ status ‖ service))[0:16]. */
function stateToken(s) {
  return sha256hex(JSON.stringify([s.queue.map(function (q) { return q.uri; }), s.position, s.status, s.service])).slice(0, 16);
}

AiRadio.prototype._publicJob = function (job) {
  if (!job) return undefined;
  var out = { id: job.id, phase: job.phase };
  if (LIVE[job.phase] || job.phase === 'ready' || job.phase === 'placing') out.token = job.token;
  if (job.phase === 'placed') {
    out.added = job.added;
    if (job.at !== undefined) out.at = job.at; // the first new song's queue position
  }
  if (job.error) out.error = job.error;
  if (job.phase === 'ready' && job.ready) out.ready = { count: job.ready.count, stateToken: job.ready.stateToken, rev: job.ready.rev, choices: CHOICES };
  return out;
};

/** `brief`: the page asks in the background, so the answer says nothing about what is playing. */
AiRadio.prototype._status = function (consentMin, brief) {
  var consent = this._consentCurrent(consentMin);
  var out = {
    enabled: consent,
    consent: consent,
    consentVersion: this._consentCurrent() ? this.state.consent.version : 0,
    uncertain: this.uncertain,
    gens: copyGens(this.state.gens),
    radio: { on: false },
    home: this.atHome.on,
    starts: true // a build can start from a song or album (parseStart): the page offers it only then
  };
  if (!consent) out.reason = 'consent_required';
  else if (this.reason) out.reason = this.reason;
  this._expireReady();
  var job = this._publicJob(this.job);
  if (job) out.job = job;
  // Before a current consent (none, withdrawn, or an older version) status carries no track at all.
  if (consent && !brief) this._statusCurrent(out);
  return out;
};

/** radio.current for a consented status: the playing queue item's marker, salt and seed projection. */
AiRadio.prototype._statusCurrent = function (out) {
  try {
    var s = this._readState();
    var cur = s.queue[s.position];
    // only a queue item can seed a build: no marker while another source plays (volatile)
    // and nothing of a source the customer switched off
    if (cur && this._off().indexOf(cur.service) === -1 && typeof cur.uri === 'string' && cur.uri && s.status !== undefined && !s.volatile) {
      var salt = this._issueSalt(s.position, cur);
      out.radio.current = { position: s.position, marker: marker(salt, cur.uri), salt: salt };
      // The seed fields Build will verify, from this same snapshot; the sheet displays and
      // hashes exactly these. Absent: "Use current track" isn't offered for this item.
      var p = seedProjection(cur);
      if (p) out.radio.current.seed = p;
    }
  } catch (e) {}
};

// ── jobs ──────────────────────────────────────────────────────────────────────

AiRadio.prototype._endJob = function (job, phase, error) {
  job.phase = phase;
  if (error) job.error = error;
  job.items = null;
  job.tap = null;
  if (this.timers.ready && this.job === job) { this.clearTimer(this.timers.ready); this.timers.ready = null; }
};

AiRadio.prototype._expireReady = function () {
  var j = this.job;
  // One monotonic deadline for the timer and every check (a wall-clock step can't extend it)
  if (j && j.phase === 'ready' && this.mono() >= j.readyDeadline) this._endJob(j, 'expired', 'expired');
};

/**
 * What a radio compares the player with before its list takes the queue's place: the entries in their order, whether it
 * plays, and whether another source does (AirPlay, Bluetooth). Not the position: the list goes behind the song that is
 * playing then, whichever that is.
 */
function tapState(s) {
  return { queue: JSON.stringify(s.queue.map(function (q) { return [q.service, q.uri]; })), status: s.status, volatile: !!s.volatile };
}

/** The queue came to its end by itself since the tap, when it was due: nobody pressed Stop. */
function ranOut(tap, status) {
  return status === 'stop' && tap.stopped !== undefined && Math.abs(tap.stopped - tap.ends) <= RAN_OUT_MS;
}

function sameTap(tap, s) {
  var now = tapState(s);
  return now.queue === tap.queue && (now.status === tap.status || ranOut(tap, now.status)) && (!now.volatile || tap.volatile);
}

/** Notes when the music stops, if the last song of the queue was playing at the tap: a Stop comes before its end. */
AiRadio.prototype._watchEnd = function (job, left) {
  var self = this;
  var tap = job.tap;
  if (typeof left !== 'number') return;
  tap.ends = this.mono() + left;
  var look = function () {
    if (job.tap !== tap) return;
    if (self.volumio.readState().status === 'play') self.setTimer(look, END_LOOK_MS);
    else tap.stopped = self.mono();
  };
  this.setTimer(look, END_LOOK_MS);
};

AiRadio.prototype._build = function (op, tok) {
  this._cas(op.expect);
  if (!this._consentCurrent(op.consentMin)) fail('consent_required');
  if (this.job && LIVE[this.job.phase]) fail('busy');
  var tapped = op.start ? this._readState() : null; // (without it nothing begins)
  var next = this._clone();
  next.gens.jobSeq += 1;
  // jobSeq + 1 (= the job id) is durable before any search or model call. On
  // ai_uncertain the job never starts: _mutate throws before it is created.
  this._mutate(next);
  if (this.job && this.job.phase === 'ready') this._endJob(this.job, 'discarded', 'superseded');
  var g = this.state.gens;
  var job = {
    id: g.epoch + ':' + g.jobSeq,
    token: hex(16),
    phase: 'planning',
    prompt: op.prompt,
    count: op.count,
    consentGen: g.consentGen,
    historyGen: g.historyGen,
    identity: tokIdentity(tok),
    seed: null,
    start: op.start || null,
    page: op.page || null, // the page at home that asked for it (ai-home.js); null: from away
    counted: null, // the day this list counts for (ai-home.js), once it has asked the AI
    tap: tapped && tapState(tapped),
    first: null, // the song a radio starts with
    off: this._off(), // a change made during the build is for the next one
    items: null,
    ready: null,
    added: 0,
    error: null
  };
  this.job = job;
  if (tapped) this._watchEnd(job, tapped.queueLeft);
  if (op.seedMarker) {
    // The marker must be the one this plugin issued for the track playing at job start.
    job.seed = this._seedFor(op.seedMarker);
    if (!job.seed) this._endJob(job, 'failed', 'seed_changed');
    else if (job.off.indexOf(job.seed.service) !== -1) this._endJob(job, 'failed', 'seed_source_off');
  }
  if (job.start && job.off.indexOf(job.start.service) !== -1) this._endJob(job, 'failed', 'seed_source_off');
  // job.done settles when the pipeline stopped (Ready, failed or cancelled); it never rejects
  job.done = job.phase === 'planning' ? this._runJob(job) : Promise.resolve();
  return { job: this._publicJob(job), gens: copyGens(g) };
};

/**
 * The seed is the item the marker was issued for, and it must still be the item playing:
 * same queue position, URI and source, from the queue (not a volatile source). Otherwise null
 * (seed_changed: the sheet asks the user to confirm the track again; nothing is substituted).
 */
AiRadio.prototype._seedFor = function (m) {
  var s;
  try { s = this._readState(); } catch (e) { return null; }
  var cur = s.queue[s.position];
  if (!cur || typeof cur.uri !== 'string' || !cur.uri || s.volatile) return null;
  var p = seedProjection(cur);
  if (!p) return null;
  var nowMs = this.mono();
  var hit = this.salts.some(function (x) {
    return nowMs - x.at < SALT_TTL_MS && x.position === s.position && x.uri === cur.uri && x.service === cur.service &&
      constEq(seedMarker(x.salt, s.position, cur.uri, p), m);
  });
  if (!hit) return null;
  return { title: p.title, artist: p.artist, album: p.album, service: p.service };
};

function JobStop(code) {
  this.code = code;
}

/** Re-checked before every outbound step and after every answer. */
AiRadio.prototype._gate = function (job) {
  if (this.job !== job || job.phase === 'cancelled') throw new JobStop(null);
  var g = this.state.gens;
  if (!this._consentCurrent() || g.consentGen !== job.consentGen) throw new JobStop('consent_withdrawn');
  if (job.page && !this.atHome.open) throw new JobStop('home_off');
  if (g.historyGen !== job.historyGen) throw new JobStop('cleared');
  var tok = this._token();
  if (!tok || !sameIdentity(tokIdentity(tok), job.identity) || !sameIdentity(this.state.identity, job.identity)) throw new JobStop('auth');
  return tok;
};

/**
 * One call to LitGUI's server. The gate runs inside the callback, immediately before the dispatch, and
 * the request goes to the token's own checked issuer. Maps refusals to job errors.
 */
AiRadio.prototype._step = function (job, body) {
  var self = this;
  var first = false;
  return Promise.resolve()
    .then(function () {
      var tok = self._gate(job);
      if (job.page && job.counted === null) {
        try { job.counted = self.atHome.spend(); } catch (e) { throw e instanceof AiError ? new JobStop(e.aiCode) : e; }
        first = true;
      }
      return self.postStep(body, tok.token, tok.iss);
    })
    .then(function (r) {
      self._gate(job);
      var b = r && plainObject(r.body) ? r.body : {};
      var st = r ? r.status : 0;
      if (st === 200) return b;
      if (st === 402) {
        var c = ['subscription_required', 'device_limit', 'payment_grace'].indexOf(b.code) !== -1 ? b.code : 'subscription_required';
        self.reason = c;
        throw new JobStop(c);
      }
      if (st === 401) throw new JobStop('auth');
      if (st === 429) {
        throw new JobStop(['ai_busy', 'ai_daily_cap', 'ai_plan_cap', 'ai_global_cap', 'ai_rate'].indexOf(b.error) !== -1 ? b.error : 'ai_rate');
      }
      if (st === 503) { self.reason = 'unavailable'; throw new JobStop('unavailable'); }
      // The model's plan or picks were unusable (reword the request); any other 502 is an outage
      if (st === 502) throw new JobStop(['plan_invalid', 'pick_invalid'].indexOf(b.code) !== -1 ? b.code : 'ai_unavailable');
      if (st === 413) throw new JobStop('too_large');
      if (st === 403 && ['seed_service_off', 'service_off'].indexOf(b.error) !== -1) throw new JobStop(b.error);
      throw new JobStop('unreachable');
    }, function (e) {
      if (e instanceof JobStop) throw e;
      if (first && atHome.neverSent(e)) self.atHome.giveBack(job.counted);
      self._gate(job);
      throw new JobStop('unreachable');
    });
};

// ── sources: which music AI playlists may use, the customer's choice ──────────

/** The sources switched off. Only those are stored: a service added later is on. Missing or damaged: none. */
AiRadio.prototype._off = function () {
  var off = this.state.sourcesOff;
  return sourceList(off) && off.length < SOURCES.length ? off : [];
};

/** The sources this player has: the local music, and the streaming services among Volumio's sources. */
AiRadio.prototype._playerHas = function () {
  var self = this;
  return Promise.resolve()
    .then(function () { return self.volumio.browse(''); })
    .then(function (res) {
      var out = ['mpd'];
      var lists = res && res.navigation && Array.isArray(res.navigation.lists) ? res.navigation.lists : [];
      var seen = {};
      // Volumio 4 lists the sources themselves ({name, uri, plugin_name}), not lists with items.
      lists.forEach(function (l) {
        [l].concat(l && Array.isArray(l.items) ? l.items : []).forEach(function (it) {
          var u = it && typeof it.uri === 'string' ? it.uri : '';
          if (/^qobuz(:|$)/.test(u)) seen.qobuz = 1;
          if (/^tidal(:|$)/.test(u)) seen.tidal = 1;
        });
      });
      if (seen.qobuz) out.push('qobuz');
      if (seen.tidal) out.push('tidal');
      var loading = out.length === 1 || self.mono() - self.startedAt < HAS_LOADING_MS;
      self.has = { list: out, until: self.mono() + (loading ? HAS_SOON_MS : HAS_MS) };
      return out;
    });
};

/** For status: {has, on}. */
AiRadio.prototype._sources = function () {
  var off = this._off();
  var has = this.has && this.mono() < this.has.until ? Promise.resolve(this.has.list) : this._playerHas();
  return has.then(function (list) {
    return { has: list, on: list.filter(function (s) { return off.indexOf(s) === -1; }) };
  });
};

/** `was` = what the page showed: a second page, or the same request again, doesn't undo a later choice. */
AiRadio.prototype._setSources = function (op) {
  var self = this;
  this._cas(op.expect);
  return this._playerHas().then(function (has) {
    self._cas(op.expect);
    if (self.uncertain) fail('ai_uncertain');
    var off = self._off();
    var on = has.filter(function (s) { return off.indexOf(s) === -1; });
    if (op.was.length !== on.length || !on.every(function (s) { return op.was.indexOf(s) !== -1; })) fail('state_changed');
    if (!has.some(function (s) { return op.sources.indexOf(s) !== -1; })) fail('bad_request'); // one stays on
    var next = self._clone();
    // a service the player doesn't have now keeps its choice
    next.sourcesOff = SOURCES.filter(function (s) {
      return has.indexOf(s) !== -1 ? op.sources.indexOf(s) === -1 : off.indexOf(s) !== -1;
    });
    self._mutate(next);
    return self._sources().then(function (sources) {
      return { enabled: self._consentCurrent(), gens: copyGens(self.state.gens), sources: sources };
    });
  }, function () { fail('ai_not_ready'); });
};

/** What this Build may use. */
AiRadio.prototype._services = function (job) {
  var self = this;
  return Promise.resolve()
    .then(function () { self._gate(job); return self._playerHas(); })
    .catch(function (e) { throw e instanceof JobStop ? e : new JobStop('unreachable'); })
    .then(function (has) {
      var on = has.filter(function (s) { return job.off.indexOf(s) === -1; });
      if (!on.length) throw new JobStop('source_off');
      return on;
    });
};

/** The full (control-stripped, length-bounded) metadata a song key is computed from. */
function keyText(s) {
  return typeof s === 'string' ? stripControls(s).slice(0, 1024) : '';
}

/** The year of a song or album as Volumio gives it (1998, "1998-02-21"), or null. */
function yearOf(v) {
  var y = typeof v === 'number' ? v : (typeof v === 'string' && /^[0-9]{4}/.test(v) ? Number(v.slice(0, 4)) : null);
  return Number.isInteger(y) && y >= 1000 && y <= 2999 ? y : null;
}

/** The service whose album a URI is, or null. */
function albumService(uri) {
  return (typeof uri === 'string' && Object.keys(ALBUM_URI).find(function (s) { return ALBUM_URI[s].test(uri); })) || null;
}

/**
 * One album of one artist on one service, by its full title: a live or remastered edition is another
 * album. A name of symbols only ("÷") has no normalised form and stands for itself; '' = no album.
 */
function albumKey(service, artist, album) {
  var a = normArtist(artist) || fold(artist).trim();
  var t = finish(fold(album)) || fold(album).trim();
  return a && t ? [service, a, t].join('\u0000') : '';
}

/** Keeps the earliest year of a key. */
function keepEarliest(years, key, y) {
  if (!(years.get(key) <= y)) years.set(key, y);
}

/** Notes an album's year; of two different ones the earliest stays (a reissue under the same title). */
function noteYear(years, service, artist, album, year) {
  var key = albumKey(service, keyText(artist), keyText(album));
  var y = yearOf(year);
  if (key && y !== null && (years.has(key) || years.size < YEARS_MAX)) keepEarliest(years, key, y);
}

/** A validated candidate or null. `nameless`: also one without an artist, which can start a radio. */
function validSong(it, nameless) {
  if (!plainObject(it) || it.type !== 'song') return null;
  var service = it.service;
  if (!own(SONG_URI, service) || typeof it.uri !== 'string' || !SONG_URI[service].test(it.uri)) return null;
  if (service === 'mpd' && it.uri.split('/').some(function (seg) { return seg === '..'; })) return null;
  var title = clip(it.title, 80);
  var artist = clip(it.artist, 60);
  if (!title || !(artist || nameless)) return null;
  if (fileNameTitle(service, it.uri, it.title)) return null; // a file name never leaves the player
  // the model sees clipped text; dedup keys and queue writes use the bounded full metadata
  var c = { uri: it.uri, service: service, title: title, artist: artist, album: clip(it.album, 60) };
  c.full = { title: keyText(it.title).trim(), artist: keyText(it.artist).trim(), album: keyText(it.album).trim() };
  if (typeof it.albumart === 'string' && it.albumart.length <= 2048) c.albumart = it.albumart;
  var y = yearOf(it.year);
  if (y !== null) c.year = y;
  if (typeof it.duration === 'number' && it.duration > 0 && it.duration < 86400) c.duration = Math.round(it.duration);
  c.key = songKey(keyText(it.artist), keyText(it.title));
  return c;
}

/** A genre as it can stand in the request, or ''. */
function genreOf(v) {
  var g = clip(typeof v === 'string' ? v.replace(/[^\p{L}\p{M}\p{N}\s&\/-]/gu, ' ').replace(/\s+/g, ' ') : '', GENRE_MAX).trim();
  return /\p{L}/u.test(g) && !GENRE_NOT.test(g) ? g : '';
}

/** The request of a radio: the fixed text, and the genre and decade where Volumio has them. A year would be taken for the only one wanted. */
function startText(kind, info) {
  var genre = genreOf(info && info.genre);
  var y = yearOf(info && info.year);
  return START_TEXT[kind] + (genre ? ' Genre: ' + genre + '.' : '') + (y !== null ? ' Era: ' + Math.floor(y / 10) * 10 + 's.' : '');
}

// Clearly holiday music, as finish(fold()) leaves a title: streaming services put it on top of an artist's songs in
// December. Rather one too few than an ordinary song: no "winter", "snow", "december", "holiday" or "noel" alone.
var HOLIDAY = new RegExp('(?:^| )(?:' + [
  'christmas', 'xmas', 'weihnacht\\p{L}*', 'navidad', 'joyeux noel', 'buon natale', 'first noel', 'hanukkah', 'santa claus', 'santa baby',
  'jingle bells?', 'let it snow', 'baby its cold outside', 'winter wonderland', 'sleigh ride', 'silent night', 'stille nacht', 'o holy night',
  'deck the halls?', 'frosty the snowman', 'rudolph the red ?nosed', 'carol of the bells', 'little drummer boy', 'holly jolly'
].join('|') + ')(?: |$)', 'u');
// A request with one of these can be for it.
var HOLIDAY_ASKED = /(?:^| )(?:holidays?|santa|noel|natale|carols?|advent|winter|snow|december)(?: |$)/;

function isHoliday(text) {
  return HOLIDAY.test(finish(fold(text)));
}

/** Whether a build can be for holiday music: its request, what it starts from, or what the plan searches (in any language it was asked in). */
function wantsHoliday(job, queries) {
  var seed = job.seed || {};
  return isHoliday(job.prompt) || HOLIDAY_ASKED.test(finish(fold(job.prompt))) || isHoliday(seed.title) || isHoliday(seed.album) ||
    queries.some(function (x) { return isHoliday(x.q); });
}

function eachItem(res, fn) {
  var lists = res && res.navigation && Array.isArray(res.navigation.lists) ? res.navigation.lists : [];
  lists.forEach(function (l) { if (l && Array.isArray(l.items)) l.items.forEach(fn); });
}

/**
 * What a Build's searches found, in bounded memory: for each query up to PER_QUERY_MAX different songs, and as
 * many others: what a search for an artist found by someone else. No song that is queued. A song is one entry
 * {c, copies, names} wherever it was found: c = its best copy (local -> Qobuz -> Tidal) of those that credit every
 * artist whose list it is in (names), copies = where its year can come from.
 */
function SongPool(queries, queued) {
  this.queries = queries;
  this.queued = queued;
  this.lists = queries.map(function () { return []; });
  this.others = queries.map(function () { return []; });
  this.late = []; // holiday songs nobody asked for: only when there is too little else
  this.songs = new Map(); // song key -> entry
  this.tracks = new Map(); // service + URI of a best copy -> entry: one track can be listed under two titles
}

/** Whether a copy credits all of these names: "Jay-Z feat. Beyoncé" and "Jay-Z" are one song, but not both hers. */
function creditsAll(c, names) {
  return names.every(function (n) { return isCredited(c.full.artist, n); });
}

/** Puts a song into a list of at most PER_QUERY_MAX, as one by `name` if given. A copy of a song in the pool always counts. */
SongPool.prototype.add = function (list, c, name) {
  if (isQueued(c, this.queued)) return;
  var track = itemKey(c);
  var e = this.songs.get(c.key) || this.tracks.get(track);
  if (!e) {
    if (list.length >= PER_QUERY_MAX) return;
    e = { c: c, copies: {}, names: [] };
    this.songs.set(c.key, e);
    this.tracks.set(track, e);
  }
  var names = name && e.names.indexOf(name) === -1 && list.length < PER_QUERY_MAX ? e.names.concat(name) : e.names;
  if (e.c.key === c.key) {
    noteCopy(e, c);
    var better = SERVICE_RANK[c.service] < SERVICE_RANK[e.c.service] || !creditsAll(e.c, names);
    if (better && !this.tracks.has(track) && creditsAll(c, names)) {
      e.c = c;
      this.tracks.set(track, e);
    }
  }
  if (list.length >= PER_QUERY_MAX || list.indexOf(e) !== -1 || !creditsAll(e.c, names)) return;
  e.names = names;
  list.push(e);
};

/** Live recordings and other copies of a song don't share a year (one key covers both without want.versions). */
function copyKind(c) {
  return isLive(c.full.title) ? 'live' : 'other';
}

function noteCopy(e, c) {
  var k = copyKind(c);
  var from = e.copies[k] || (e.copies[k] = { year: null, albums: [] });
  if (c.year !== undefined) {
    if (from.year === null || c.year < from.year) from.year = c.year;
    return;
  }
  var album = albumKey(c.service, c.full.artist, c.full.album);
  if (album && from.albums.length < COPY_ALBUMS_MAX && from.albums.indexOf(album) === -1) from.albums.push(album);
}

/** The earliest year among the copies like the kept one, each copy's own or else its album's; or null. */
function songYear(e, years) {
  var from = e.copies[copyKind(e.c)];
  return from.albums.reduce(function (y, album) {
    var a = years.get(album);
    return a === undefined || (y !== null && y <= a) ? y : a;
  }, from.year);
}

/** The customer's own music, or a service's. */
function isOwn(c) {
  return c.service === 'mpd';
}

/** An artist and an album of theirs; '' = no album tag. (Two artists' "Greatest Hits" are two albums.) */
function artistOf(c) {
  return normArtist(c.full.artist) || fold(c.full.artist); // a name of symbols only ("!!!", "÷") has no normalised form
}
function albumOf(c) {
  var album = normTitle(c.full.album) || fold(c.full.album);
  return album && artistOf(c) + '\u0000' + album;
}

/** The songs in their order, but only so many of each album before the next ones have had theirs. */
function albumsInTurn(songs, most) {
  var seen = new Map();
  var rounds = [];
  songs.forEach(function (c) {
    var album = albumOf(c);
    var n = album ? seen.get(album) || 0 : 0;
    if (album) seen.set(album, n + 1);
    var round = Math.floor(n / most);
    (rounds[round] || (rounds[round] = [])).push(c);
  });
  return [].concat.apply([], rounds);
}

/**
 * Puts what a search found into its list: a song of the customer's own music and one of the services in turn, and when
 * one side has no more the other goes on. Volumio answers with the whole library first, folder by folder: in that
 * order a customer with 25 songs of an artist got none from a service. A song on both sides is the customer's.
 */
SongPool.prototype.addInTurn = function (list, songs, name, count) {
  var self = this;
  var mine = new Set(songs.filter(isOwn).map(function (c) { return c.key; }));
  var sides = [true, false].map(function (own) { return songs.filter(function (c) { return mine.has(c.key) === own; }); });
  sides[0] = albumsInTurn(sides[0], ALBUM_MAX[count]); // a service's order says what fits best, a folder's nothing
  var at = [0, 0];
  for (var side = 0; at[0] < sides[0].length || at[1] < sides[1].length; side = 1 - side) {
    var before = list.length;
    // the ones after a full list still count as copies
    while (at[side] < sides[side].length && list.length === before) self.add(list, sides[side][at[side]++], name);
  }
};

/**
 * The songs of one search and of one album it found; the years of the albums seen go into `years`. The search
 * is a plain word search, so a query for an artist keeps that artist's songs, wherever they stand in the
 * answer, and the others apart. The album is the first one found, or the artist's when the
 * search alone has enough of their songs for a Build (none then, when it found none of theirs); of the customer's own
 * music or of the services, whichever has fewer songs so far.
 */
AiRadio.prototype._gatherQuery = function (job, pool, n, years) {
  var self = this;
  var query = pool.queries[n];
  var list = pool.lists[n];
  var name = query.kind === 'artist' ? joinNames(creditNames(query.q), 0, Infinity) : '';
  var byArtist = function (artist) {
    return name ? isCredited(keyText(artist), name) : query.kind === 'artist' && fold(keyText(artist)).trim() === fold(query.q).trim(); // "!!!"
  };
  /** The song an item is, or null. */
  var songOf = function (it) {
    var c = validSong(it);
    if (!c || !isOn(job, c.service)) return null;
    if (job.versions) c.key = recordingKey(c.full.artist, c.full.title);
    return c;
  };
  var take = function (songs) {
    if (!job.holiday) {
      songs = songs.filter(function (c) {
        if (!isHoliday(c.full.title) && !isHoliday(c.full.album)) return true;
        pool.late.push(c);
        return false;
      });
    }
    var theirs = function (c) { return query.kind !== 'artist' || byArtist(c.full.artist); };
    pool.addInTurn(list, songs.filter(theirs), query.kind === 'artist' ? name : '', job.count);
    pool.addInTurn(pool.others[n], songs.filter(function (c) { return !theirs(c); }), '', job.count);
  };
  return Promise.resolve()
    .then(function () {
      self._gate(job); // right before this search, not when it was queued
      return self.volumio.search(query.q, job.services);
    })
    .then(function (res) {
      self._gate(job);
      var found = [];
      var albums = [];
      eachItem(res, function (it) {
        var c = songOf(it);
        if (c) { found.push(c); job.found[c.service]++; }
        var service = it && it.type !== 'song' ? albumService(it.uri) : null;
        if (!service || !isOn(job, service) || (!job.holiday && isHoliday(it.title))) return;
        albums.push({ service: service, uri: it.uri, theirs: byArtist(it.artist) });
        noteYear(years, service, it.artist, it.title, it.year);
      });
      take(found);
      if (query.kind === 'artist' && list.length >= MIN_PICKS) albums = albums.filter(function (a) { return a.theirs; });
      var album = albums[0];
      if (!album) return;
      var mine = list.filter(function (e) { return isOwn(e.c); }).length;
      var other = mine * 2 !== list.length && albums.find(function (a) {
        return isOwn(a) === (mine * 2 < list.length) && (a.theirs || !album.theirs);
      });
      if (other) album = other;
      return Promise.resolve()
        .then(function () {
          self._gate(job);
          return self.volumio.browse(album.uri);
        })
        .then(function (b) {
          self._gate(job);
          var info = b && b.navigation && b.navigation.info;
          if (info) noteYear(years, album.service, info.artist, info.album, info.year);
          var songs = [];
          eachItem(b, function (it) {
            var c = songs.length < ALBUM_SONGS_MAX ? songOf(it) : null;
            if (c) songs.push(c);
          });
          take(songs);
        }, function (e) { if (e instanceof JobStop) throw e; });
    }, function (e) { if (e instanceof JobStop) throw e; });
};

/**
 * Fills `body.candidates`, up to CANDIDATES_MAX and PICK_BYTES_MAX, and returns id -> song. First a song of each
 * query in turn, so that none is cut off, up to the artists' share; then more of the other queries. A search with
 * fewer than MIN_PICKS songs of its artist counts as one of those, and what it found by others follows its own: the
 * player may write the name differently. No candidate is left out for a year. What is left of the cap goes to more
 * songs of the artists, with their years. `queued` = the queue now.
 */
SongPool.prototype.fill = function (body, years, queued) {
  var rows = body.candidates;
  var map = new Map();
  var size = Buffer.byteLength(JSON.stringify(body), 'utf8');
  var done = new Set();
  var others = this.others;
  var artists = [];
  var rest = [];
  var asked = 0; // artist queries
  this.lists.forEach(function (l, i) {
    if (this.queries[i].kind !== 'artist') { rest.push(l); return; }
    asked++;
    var own = l.filter(function (e) { return !isQueued(e.c, queued); });
    if (own.length < MIN_PICKS) rest.push(own.concat(others[i]));
    else artists.push(l);
  }, this);
  var admit = function (e, dated) {
    if (!e || done.has(e) || rows.length >= CANDIDATES_MAX || isQueued(e.c, queued)) return;
    var c = e.c;
    var row = { id: 'c' + (rows.length + 1), t: c.title, a: c.artist, al: c.album };
    var y = c.year !== undefined ? c.year : (dated ? songYear(e, years) : null);
    if (y !== null) row.y = y;
    if (c.duration !== undefined) row.d = c.duration;
    var bytes = Buffer.byteLength(JSON.stringify(row), 'utf8') + (rows.length ? 1 : 0);
    if (size + bytes > PICK_BYTES_MAX) return;
    size += bytes;
    done.add(e);
    rows.push(row);
    map.set(row.id, e);
  };
  var inTurn = function (lists, from, to, dated) {
    for (var k = from; k < to; k++) lists.forEach(function (l) { admit(l[k], dated); });
  };
  var share = Math.min(PER_QUERY_MAX, Math.floor(ARTIST_SHARE / Math.max(1, asked)));
  inTurn(artists.concat(rest), 0, share, false);
  inTurn(rest, share, PER_QUERY_MAX + MIN_PICKS, false);
  rows.forEach(function (row) {
    if (row.y !== undefined || size + YEAR_BYTES > PICK_BYTES_MAX) return;
    var y = songYear(map.get(row.id), years);
    if (y !== null) { row.y = y; size += YEAR_BYTES; }
  });
  inTurn(artists, share, PER_QUERY_MAX, true);
  if (rows.length < body.count) {
    var late = [];
    this.late.forEach(function (c) { this.add(late, c); }, this);
    inTurn([late], 0, PER_QUERY_MAX, true);
  }
  map.forEach(function (e, id) { map.set(id, e.c); });
  return map;
};

/**
 * What is queued, by service + URI (one track can carry two titles) and by song; versions = by
 * recording instead of by song, as the candidates of a request for versions.
 */
function queueKeys(s, versions) {
  var keyOf = versions ? recordingKey : songKey;
  var set = new Set();
  s.queue.forEach(function (q) {
    if (q && typeof q.title === 'string' && typeof q.artist === 'string') set.add(keyOf(keyText(q.artist), keyText(q.title)));
    if (q) set.add(itemKey(q));
  });
  return set;
}

function isQueued(c, keys) {
  return keys.has(c.key) || keys.has(itemKey(c));
}

/** The candidates that `s`'s queue doesn't hold. */
function notQueued(items, s, versions) {
  var keys = queueKeys(s, versions);
  return items.filter(function (c) { return !isQueued(c, keys); });
}

/** Where `s`'s queue holds the candidates, one entry each (the current one, else the last), in queue order. */
function entriesOf(items, s, versions) {
  var keys = s.queue.map(function (q) { return queueKeys({ queue: [q] }, versions); });
  var at = [];
  items.forEach(function (c) {
    if (s.current !== -1 && at.indexOf(s.current) === -1 && isQueued(c, keys[s.current])) return at.push(s.current);
    for (var i = keys.length - 1; i >= 0; i--) {
      if (at.indexOf(i) === -1 && isQueued(c, keys[i])) return at.push(i);
    }
  });
  return at.sort(function (a, b) { return a - b; });
}

/**
 * What putting `key` next leads to, with `left` rows after it and `counts` (rows per key, this one
 * included): how many neighbours must share a key from here on, and how long one key's run gets.
 */
function spreadCost(counts, left, prev, run, key) {
  var same = key !== '' && key === prev;
  var runNow = same ? run + 1 : 1;
  var pairs = 0;
  var longest = runNow;
  counts.forEach(function (n, k) {
    var mine = k === key;
    if (mine) n--;
    var others = left - n;
    pairs = Math.max(pairs, n - others - (mine ? 0 : 1));
    longest = Math.max(longest, Math.ceil((n + (mine ? runNow : 0)) / (others + 1)));
  });
  return { pairs: pairs + (same ? 1 : 0), run: longest, runNow: runNow };
}

/**
 * The picks in the order they are placed: as few neighbours by one artist as the list allows, then as
 * few from one album of that artist (two artists' "Greatest Hits" are two albums), then the shortest
 * runs. The first pick stays first and otherwise the earliest pick that fits goes next, so a list that
 * is already spread keeps its order.
 */
function spread(items) {
  var rows = items.map(function (c) { return { c: c, keys: [artistOf(c), albumOf(c)] }; });
  var counts = [0, 1].map(function (i) {
    var m = new Map();
    rows.forEach(function (r) { if (r.keys[i] !== '') m.set(r.keys[i], (m.get(r.keys[i]) || 0) + 1); });
    return m;
  });
  var prev = ['', ''];
  var runs = [0, 0];
  var out = [];
  while (rows.length) {
    var best = null;
    for (var at = 0; at < (out.length ? rows.length : 1); at++) {
      var cost = [0, 1].map(function (i) { return spreadCost(counts[i], rows.length - 1, prev[i], runs[i], rows[at].keys[i]); });
      var rank = [cost[0].pairs, cost[1].pairs, cost[0].run, cost[1].run];
      var d = 0;
      for (var j = 0; best && !d && j < rank.length; j++) d = rank[j] - best.rank[j];
      if (!best || d < 0) best = { at: at, rank: rank, runs: [cost[0].runNow, cost[1].runNow] };
    }
    var row = rows.splice(best.at, 1)[0];
    out.push(row.c);
    prev = row.keys;
    runs = best.runs;
    counts.forEach(function (m, i) { if (row.keys[i] !== '') m.set(row.keys[i], m.get(row.keys[i]) - 1); });
  }
  return out;
}

var OTHER_VERSION = /\b(?:live|remix|acoustic|instrumental|demo|extended|karaoke)\b/;

// What a request for an artist's songs can say besides the name.
var PLAIN_WORDS = 'a an the some of by from and with feat featuring play me give make playlist list mix song songs music track tracks best great greatest good hits'.split(' ');

/** Whether the request says nothing but who to hear: with any other word only the model knows which songs fit it. */
function asksOnlyFor(prompt, items) {
  var text = finish(fold(prompt)).replace(/\b\d+ (?=(?:songs|tracks)\b)/g, '');
  if (/^(?:.* )?(\S.*) by \1$/.test(text)) return false; // "Metallica by Metallica" is an album
  var names = [].concat.apply([], items.map(function (c) { return finish(fold(c.full.artist)).split(' '); }));
  return text.split(' ').every(function (w) { return !w || names.indexOf(w) !== -1 || PLAIN_WORDS.indexOf(w) !== -1; });
}

/** Whether the request can mean the song's album: "Queen greatest hits". */
function isMeant(prompt, c) {
  return ['best', 'greatest', 'hits'].some(function (w) {
    return [prompt, c.full.album].every(function (text) { return finish(fold(text)).split(' ').indexOf(w) !== -1; });
  });
}

/**
 * The model's picks, with at most ALBUM_MAX of one album and at least SIDE_MIN of the customer's own music and of the
 * services. The model isn't told which is which, so it can't see to that. A pick over the limit makes way for a song the
 * model was offered too, always one by the same artist: how many songs each artist has stays the model's choice. The
 * later picks go first. Without such a song the pick stays, so a list never gets shorter. Only for a request that says
 * nothing but who to hear (asksOnlyFor), and no pick whose album it can mean. `offered` = songs in the order offered.
 */
function balance(items, offered, job) {
  if (job.versions || job.seed || !asksOnlyFor(job.prompt, items)) return items;
  items = items.slice();
  var most = ALBUM_MAX[job.count];
  var least = Math.min(SIDE_MIN[job.count], Math.floor(items.length / 2));
  var titleOf = function (c) { return normTitle(c.full.title); };
  var inAlbum = function (album, but) { return items.filter(function (c, i) { return i !== but && albumOf(c) === album; }).length; };
  var spare = offered.filter(function (c) { return !OTHER_VERSION.test(fold(c.full.title)); });
  /** Gives the place of pick i to another song, of one side if `own` is given. */
  var swap = function (i, own) {
    if (isMeant(job.prompt, items[i])) return false;
    var c = spare.find(function (x) {
      if ((own !== undefined && isOwn(x) !== own) || artistOf(x) !== artistOf(items[i])) return false;
      var album = albumOf(x);
      return !items.some(function (y) { return y === x || titleOf(y) === titleOf(x); }) && (!album || inAlbum(album, i) < most);
    });
    if (c) items[i] = c;
    return !!c;
  };
  var side = function (own) { return items.filter(function (c) { return isOwn(c) === own; }).length; };
  for (var i = items.length - 1; i > 0; i--) {
    var album = albumOf(items[i]);
    if (album && inAlbum(album) > most && !swap(i, side(true) * 2 < items.length)) swap(i);
  }
  [true, false].forEach(function (own) {
    for (var j = items.length - 1; j > 0 && side(own) < least; j--) if (isOwn(items[j]) !== own) swap(j, own);
  });
  return items;
}

/**
 * The services this Build searches: what the player has and the customer left on (`mine`, as Settings shows it), less
 * what the plan's answer takes out. Always named: a service that isn't shown is never used either.
 */
function planServices(b, mine) {
  return Array.isArray(b.services) ? mine.filter(function (s) { return b.services.indexOf(s) !== -1; }) : mine;
}

function isOn(job, service) {
  return job.services.indexOf(service) !== -1;
}

/** The plan's usable queries, {q, kind}, or null. */
function validPlan(b) {
  if (!plainObject(b) || !Array.isArray(b.queries)) return null;
  var seen = new Set();
  var qs = [];
  b.queries.forEach(function (x) {
    var q = x && typeof x.q === 'string' ? x.q : '';
    if (!QUERY_RE.test(q) || q.indexOf('://') !== -1 || /[0-9]{5}/.test(q) || q.indexOf('@') !== -1) return;
    var k = q.toLowerCase();
    if (seen.has(k) || qs.length >= 10) return;
    seen.add(k);
    qs.push({ q: q, kind: x.kind });
  });
  return qs.length ? qs : null;
}

/**
 * Who and what the request asks for, as the plan answered it (want {artists, versions, like}; like =
 * the artists it only compares to); goes back with the pick step, which refuses any other shape.
 * null = the server doesn't return it. A server that returns no like refuses one.
 */
function validWant(b) {
  if (!plainObject(b) || !plainObject(b.want)) return null;
  var names = function (list) {
    return (Array.isArray(list) ? list : [])
      .map(function (a) { return clip(a, 60); })
      .filter(function (a) { return a && !/\p{Cs}/u.test(a); }) // no half characters: the server refuses them
      .slice(0, WANT_MAX);
  };
  var want = { artists: names(b.want.artists), versions: b.want.versions === true };
  if (Array.isArray(b.want.like)) want.like = names(b.want.like);
  return want;
}

/** An album of the player, or null: it can't be read, or not within `ms`. */
AiRadio.prototype._album = function (uri, ms) {
  var self = this;
  return new Promise(function (resolve) {
    var t = self.setTimer(function () { resolve(null); }, ms);
    Promise.resolve().then(function () { return self.volumio.browse(uri); }).then(function (b) { return b; }, function () { return null; })
      .then(function (b) { self.clearTimer(t); resolve(b); });
  });
};

/**
 * What a radio starts with: the tapped song, or a song of the tapped album, the first one that isn't playing now. Sets
 * the job's first song, seed and request. The genre and year are the album's: the tapped one's, read anyway, or for a
 * song of the customer's own the one it is on. A streamed song has none here, and none is looked up.
 */
AiRadio.prototype._startFrom = function (job, services) {
  var self = this;
  var start = job.start;
  if (services.indexOf(start.service) === -1) throw new JobStop('seed_unavailable');
  var use = function (c, info) {
    self._gate(job);
    if (!c) throw new JobStop('seed_unavailable');
    job.first = c;
    job.seed = { title: c.title, artist: c.artist, album: c.album, service: c.service };
    job.prompt = startText(start.kind, info);
  };
  var infoOf = function (b) { return b && b.navigation && b.navigation.info; };
  if (start.kind === 'album') {
    return this._album(start.uri, PLAYER_READ_MS).then(function (b) {
      self._gate(job);
      var s = self._readState();
      var playing = s.current >= 0 && s.queue[s.current] ? itemKey(s.queue[s.current]) : null;
      var songs = [];
      eachItem(b, function (it) {
        var c = songs.length < ALBUM_SONGS_MAX ? validSong(it, true) : null;
        if (c && c.service === start.service) songs.push(c);
      });
      use(songs.find(function (c) { return itemKey(c) !== playing; }) || songs[0], infoOf(b));
    });
  }
  var song = validSong({ type: 'song', service: start.service, uri: start.uri, title: start.title, artist: start.artist, album: start.album }, true);
  if (!song || start.service !== 'mpd' || !song.artist || !song.album) return Promise.resolve().then(function () { use(song); });
  var uri = 'albums://' + encodeURIComponent(song.full.artist) + '/' + encodeURIComponent(song.full.album);
  return this._album(uri, START_LOOK_MS).then(function (b) {
    var on = false; // another album can have the same names
    eachItem(b, function (it) { if (it && itemKey(it) === itemKey(song)) on = true; });
    use(song, on ? infoOf(b) : null);
  });
};

AiRadio.prototype._runJob = function (job) {
  var self = this;
  var base = null;
  // A radio's list takes the queue's place, so only its own first song is in it already.
  var queueOf = function () {
    return job.first ? { queue: [{ service: job.first.service, uri: job.first.uri, title: job.first.full.title, artist: job.first.full.artist }] } : self._readState();
  };
  var want = null;
  var mine = null;
  var years = new Map(); // albumKey -> the album's year: Volumio's song items have none
  var found = job.found = {}; // service -> songs its searches gave
  return this._services(job)
    .then(function (services) {
      mine = services;
      return job.start ? self._startFrom(job, services) : null;
    })
    .then(function () {
      base = job.seed ? { prompt: job.prompt, seed: job.seed } : { prompt: job.prompt };
      return self._step(job, Object.assign({ stage: 'plan' }, base, { services: mine }));
    })
    .then(function (plan) {
      var qs = validPlan(plan);
      if (!qs) throw new JobStop('ai_unavailable');
      want = validWant(plan);
      job.versions = !!want && want.versions;
      job.services = planServices(plan, mine);
      job.services.forEach(function (s) { found[s] = 0; });
      job.holiday = wantsHoliday(job, qs);
      job.phase = 'searching';
      var songs = new SongPool(qs, queueKeys(queueOf(), job.versions));
      var i = 0;
      var worker = function () {
        if (i >= qs.length) return Promise.resolve();
        return self._gatherQuery(job, songs, i++, years).then(worker);
      };
      var pool = [];
      for (var w = 0; w < SEARCH_CONCURRENCY; w++) pool.push(worker());
      return Promise.all(pool).then(function () {
        self.log('[LitGUI] ai-build found job=' + job.id + ' queries=' + qs.length + job.services.map(function (s) { return ' ' + s + '=' + found[s]; }).join(''));
        return songs;
      });
    })
    .then(function (songs) {
      self._gate(job);
      var rows = [];
      var body = Object.assign({ stage: 'pick' }, base, want ? { want: want } : {}, { count: job.count, candidates: rows });
      var map = songs.fill(body, years, queueKeys(queueOf(), job.versions));
      if (rows.length < MIN_PICKS) throw new JobStop('not_enough_matches');
      // Which service a song is from: the server keeps a switched-off one out, the model never sees it. Not
      // part of the cap above; with all of them the body stays under the server's 24 KiB.
      rows.forEach(function (row) { row.v = map.get(row.id).service; });
      job.phase = 'choosing';
      return self._step(job, body).then(function (r) { return { r: r, map: map }; });
    })
    .then(function (x) {
      var picks = plainObject(x.r) && Array.isArray(x.r.picks) ? x.r.picks : null;
      if (!picks) throw new JobStop('ai_unavailable');
      var seenId = new Set();
      var seenKey = new Set();
      var items = [];
      picks.forEach(function (id) {
        if (typeof id !== 'string' || seenId.has(id) || !x.map.has(id) || items.length >= job.count) return;
        seenId.add(id);
        var c = x.map.get(id);
        if (!validSong({ type: 'song', service: c.service, uri: c.uri, title: c.title, artist: c.artist })) return;
        if (seenKey.has(c.key)) return;
        seenKey.add(c.key);
        items.push(c);
      });
      self._gate(job);
      var s = self._readState();
      var there = queueOf();
      items = notQueued(items, there, job.versions);
      if (items.length < MIN_PICKS) throw new JobStop('not_enough_matches');
      var queued = queueKeys(there, job.versions);
      // A service that LitGUI has switched off since the search is left out of the picks. Which ones are on the answer says;
      // one from an older server doesn't, and then a service that no pick is from gets no place.
      var on = Array.isArray(x.r.services) ? x.r.services : items.map(function (c) { return c.service; });
      items = balance(items, Array.from(x.map.values()).filter(function (c) {
        return !isQueued(c, queued) && (isOwn(c) || on.indexOf(c.service) !== -1);
      }), job);
      if (job.first) items = [job.first].concat(items).slice(0, job.count);
      job.items = items; // in the model's order; _place spreads what is left of them
      // The Ready's stateToken is a fresh random confirmation id; the state it was issued for
      // is kept beside it (readyHash) and compared at placement.
      job.ready = { count: items.length, stateToken: hex(8), rev: self.rev };
      job.readyHash = stateToken(s);
      job.readyDeadline = self.mono() + READY_TTL_MS;
      job.phase = 'ready';
      self.reason = null;
      self.timers.ready = self.setTimer(function () { self.timers.ready = null; self._expireReady(); }, READY_TTL_MS);
      self.log('[LitGUI] ai-build ready job=' + job.id + ' count=' + items.length + ' own=' + items.filter(isOwn).length);
    })
    .catch(function (e) {
      if (self.job !== job || !(LIVE[job.phase])) return;
      var code = e instanceof JobStop ? e.code : 'device_error';
      if (!(e instanceof JobStop)) self.log('[LitGUI] ai-build-error job=' + job.id + ': ' + (e && e.message ? e.message : e));
      if (code) self._endJob(job, 'failed', code);
      self.log('[LitGUI] ai-build failed job=' + job.id + ' reason=' + (code || 'cancelled'));
    });
};

/** A live job matching id + token (constant time), or null. A wrong token consumes nothing. */
AiRadio.prototype._jobFor = function (jobId, jobToken) {
  var j = this.job;
  if (!j) return null;
  var idOk = constEq(j.id, jobId);
  var tokOk = constEq(j.token, jobToken);
  return idOk && tokOk ? j : null;
};

AiRadio.prototype._place = function (op) {
  var self = this;
  var job = this._jobFor(op.jobId, op.jobToken);
  if (!job) fail('job_not_found');
  this._expireReady();
  if (job.phase === 'placing' || job.phase === 'placed' || job.phase === 'discarded') fail('already_placed');
  if (LIVE[job.phase]) fail('busy');
  if (job.phase !== 'ready') fail('job_not_found');
  if (op.choice === 'playnow' && !this.playNow) fail('bad_request'); // not offered
  // Only the current confirmation id is valid. An obsolete one (replaced by a refresh, or a
  // replay of an older card) is refused without refreshing the card or its expiry.
  if (!constEq(job.ready.stateToken, op.stateToken)) fail('state_changed');
  // Single use, before anything else.
  job.phase = 'placing';
  if (op.choice === 'discard') {
    this._endJob(job, 'discarded');
    return { job: this._publicJob(job) };
  }
  var skipBy = this.mono() + IDLE_MS;
  var run = function () {
    // One synchronous block: authoritative read, every check, then the Volumio call.
    if (self.job !== job) fail('job_not_found');
    var g = self.state.gens;
    var tok = self._token();
    if (!tok || !sameIdentity(tokIdentity(tok), job.identity) || !sameIdentity(self.state.identity, job.identity)) {
      self._endJob(job, 'failed', 'auth');
      fail('job_not_found');
    }
    if (!self._consentCurrent() || g.consentGen !== job.consentGen) {
      self._endJob(job, 'failed', 'consent_withdrawn');
      fail('consent_required');
    }
    if (job.page && !self.atHome.open) {
      self._endJob(job, 'cancelled', 'home_off');
      fail('job_not_found');
    }
    if (g.historyGen !== job.historyGen) {
      self._endJob(job, 'failed', 'cleared');
      fail('job_not_found');
    }
    // The original Ready deadline is rechecked here, at dispatch (a placement can wait behind
    // the commit chain past it)
    if (self.mono() >= job.readyDeadline) {
      self._endJob(job, 'expired', 'expired');
      fail('job_not_found');
    }
    if (self.uncertain) {
      // Back to Ready, but never with the id this request carried: it is dead for good, so a
      // replay of it can't place later (the card refreshes with a new id)
      job.ready = { count: job.items.length, stateToken: hex(8), rev: job.ready.rev };
      job.phase = 'ready';
      fail('ai_uncertain');
    }
    if (self.write && self.write.open && self.mono() < self.write.until) {
      // An earlier add is still loading: its songs would land behind these, repeats included. The card
      // stays (with a new id, as above); once the add is done the queue differs, so it is read again.
      job.ready = { count: job.ready.count, stateToken: hex(8), rev: job.ready.rev };
      job.phase = 'ready';
      fail('busy');
    }
    var s = self._readState();
    if (job.tap && job.tap.status === 'play' && s.status === 'stop' && !sameTap(job.tap, s) && self.mono() < skipBy) {
      // between two songs Volumio is "stop" for a moment: looked at again until that is over
      return new Promise(function (resolve) { self.setTimer(resolve, CONFIRM_POLL_MS); }).then(run);
    }
    var hashNow = stateToken(s);
    var changed = job.tap ? !sameTap(job.tap, s) : hashNow !== job.readyHash;
    if (op.choice === 'playnow') {
      var pending = typeof self.volumio.transitionPending === 'function' ? self.volumio.transitionPending() !== false : true;
      if (op.expect.epoch !== g.epoch || op.expect.rev !== job.ready.rev || self.rev !== job.ready.rev || pending) changed = true;
    }
    if (changed) {
      // the decision is not consumed: the card refreshes with a NEW confirmation id;
      // the old id is dead for good, and the expiry still counts from the first Ready
      job.ready = { count: notQueued(job.items, s, job.versions).length, stateToken: hex(8), rev: self.rev };
      job.readyHash = hashNow;
      job.tap = null; // what is chosen now is a person's choice for the queue as it is now
      job.phase = 'ready';
      fail('state_changed');
    }
    // Drop picks whose key is queued now; of a queue that is cleared only the song
    // that stays counts
    var replace = op.choice === 'replace';
    var stays = replace ? { queue: s.current === -1 ? [] : [s.queue[s.current]] } : s;
    var items = notQueued(job.items, stays, job.versions);
    items = job.first && items[0] === job.first ? [job.first].concat(spread(items.slice(1))) : spread(items);
    var clearBy = self.mono() + CLEAR_MS;
    // Every song of the card is queued (an earlier slow add landed): those entries are the list.
    // Volumio wouldn't add them again either when they are the end of the queue.
    if (op.choice !== 'playnow' && !notQueued(job.items, s, job.versions).length) {
      var kept = entriesOf(job.items, s, job.versions); // the playing one too: another may play at the cut
      if (!replace) {
        job.added = 0;
        job.at = kept[0];
        self._endJob(job, 'placed');
        self.log('[LitGUI] ai-build already queued job=' + job.id);
        return { job: self._publicJob(job) };
      }
      self.rev++;
      return self._clearAndEnd(job, kept.map(function (i) { return s.queue[i]; }),
        self.volumio.queueItems().filter(function (q, i) { return kept.indexOf(i) === -1; }), clearBy, true);
    }
    // The queue gets the bounded full metadata (only the model saw clipped text), so later
    // queue comparisons key the same way the candidates did
    var list = items.map(function (c) {
      var it = { uri: c.uri, service: c.service, title: c.full.title, name: c.full.title, artist: c.full.artist, album: c.full.album };
      if (c.albumart) it.albumart = c.albumart;
      if (c.duration !== undefined) it.duration = c.duration;
      return it;
    });
    // Additions are counted against the queue as it was before the call (Play now replaces it)
    var before = op.choice === 'playnow' ? [] : s.queue;
    var old = op.choice === 'playnow' ? null : self.volumio.queueItems(); // the queue the user saw: nothing added later
    self.rev++;
    var call;
    try {
      call = op.choice === 'playnow'
        ? self.volumio.replaceAndPlay({ item: list[0], list: list, index: 0 })
        : self.volumio.addQueueItems(list);
    } catch (e) {
      call = Promise.reject(e); // A synchronous throw is a rejection, never a stuck "placing"
    }
    var write = self.write = { open: true, until: self.mono() + WRITE_MS };
    var written = function () { write.open = false; };
    Promise.resolve(call).then(written, written);
    return self._confirmPlacement(list, before, call).then(function (r) {
      self.lastSnapshot = null;
      if (r.confirmed === 0) {
        self._endJob(job, 'failed', 'queue_failed');
        self.log('[LitGUI] ai-build unresolved job=' + job.id + ' n=' + list.length + (r.rejected ? ' (call refused)' : ''));
        self._watchLate(job, list, before, call, replace);
        fail('queue_failed');
      }
      if (r.confirmed < list.length) self.log('[LitGUI] ai-build unresolved job=' + job.id + ' n=' + (list.length - r.confirmed));
      if (replace) return self._clearAndEnd(job, list, old, clearBy, false);
      try { if (old) job.at = newPicks(list, self.volumio.newItems(old)).at; } catch (e) {}
      job.added = r.confirmed; // only what the authoritative queue shows
      self._endJob(job, 'placed');
      self.log('[LitGUI] ai-build placed job=' + job.id + ' n=' + job.added + ' choice=' + op.choice);
      return { job: self._publicJob(job) };
    });
  };
  // One promise chain per device for every AI commit.
  var p = this.commitChain.then(run);
  this.commitChain = p.catch(function () {});
  return p;
};

/**
 * One track, by service + URI. Volumio's search and browse name a local file
 * music-library/<path in MPD's /mnt>, and its queue mostly names the same file mnt/<path> (mpd plugin:
 * explodeUri -> scanFolder -> fromPathToUri); NAS, USB and INTERNAL are folders of that path. Only that
 * one leading prefix is equated, and only when neither text occurs again in the path: Volumio's
 * sanitizeUri removes the first of each wherever it is, so those can name different files.
 */
function itemKey(q) {
  var uri = String(q && q.uri);
  if (q && q.service === 'mpd') uri = uri.replace(/^music-library\/(?![^]*(?:music-library|mnt)\/)/, 'mnt/');
  return String(q && q.service) + '\u0000' + uri;
}

function multiset(items) {
  var m = new Map();
  items.forEach(function (q) { var k = itemKey(q); m.set(k, (m.get(k) || 0) + 1); });
  return m;
}

/** How many of `list` are among `items` (newItems), and where the first one is. */
function newPicks(list, items) {
  var want = multiset(list);
  var out = { n: 0, at: undefined };
  items.forEach(function (q) {
    var k = itemKey(q);
    if (!want.get(k)) return;
    want.set(k, want.get(k) - 1);
    if (!out.n++) out.at = q.at;
  });
  return out;
}

/**
 * After the Volumio call, confirm the items against the authoritative queue for
 * up to 5 s (monotonic). Each pick counts only as an addition the queue shows beyond the pre-call
 * queue `before`, by service + URI with multiplicity, wherever it landed; a missing pick (first,
 * middle or last) doesn't hide the others. A terminal timer takes one final sample. Resolves
 * {confirmed, rejected}; never rejects.
 */
AiRadio.prototype._confirmPlacement = function (list, before, call) {
  var self = this;
  var deadline = this.mono() + CONFIRM_MS;
  var base = multiset(before);
  var settled = false;
  var rejected = false;
  var done = false;
  return new Promise(function (resolve) {
    var count = function () {
      var now;
      try { now = multiset(self.volumio.readState().queue); } catch (e) { return 0; }
      var used = new Map();
      var n = 0;
      list.forEach(function (it) {
        var k = itemKey(it);
        var u = used.get(k) || 0;
        if ((now.get(k) || 0) - (base.get(k) || 0) - u > 0) { n++; used.set(k, u + 1); }
      });
      return n;
    };
    var finish = function () {
      if (done) return;
      done = true;
      resolve({ confirmed: count(), rejected: rejected });
    };
    var check = function () {
      if (done) return;
      if ((settled && count() === list.length) || self.mono() >= deadline) return finish();
      if (settled) self.setTimer(check, CONFIRM_POLL_MS);
    };
    Promise.resolve(call).then(function () { settled = true; check(); }, function () { settled = true; rejected = true; check(); });
    self.setTimer(finish, CONFIRM_MS); // terminal: one final sample whatever the clocks say
  });
};

/**
 * An add that Volumio finished after its answer was due (slow streaming services): the failed job
 * becomes the placed one it is, so that the sheet can say so. Nothing is cleared this late.
 */
AiRadio.prototype._watchLate = function (job, list, before, call, replace) {
  var self = this;
  Promise.resolve(call).then(function () {
    return self._confirmPlacement(list, before, null);
  }).then(function (r) {
    if (!r.confirmed) return;
    self.log('[LitGUI] ai-build late job=' + job.id + ' n=' + r.confirmed);
    job.phase = 'placed';
    job.added = r.confirmed;
    job.error = replace ? 'not_cleared' : undefined;
  }).catch(function () {}); // refused: nothing came
};

/**
 * Clear and add, once the new songs are in the queue: removes the `old` items around the current one,
 * in the same synchronous block as the read that allows it. That read also counts the new songs once
 * more: a queue is given up only for a playlist (MIN_PICKS), not for the few songs of it Volumio could
 * load or someone left in it meanwhile. Waits while the clear would leave Volumio pointing at a song
 * that is gone:
 *  - the song after the current one is already with the player: it plays whatever the queue says, so
 *    the clear follows once it is the current one;
 *  - nothing is current, but not for IDLE_MS yet: a skip may be on its way.
 * The first look comes one poll after the add, so that Volumio's two writes of its queue file don't
 * overlap. Resolves whether it cleared before `until` (monotonic); never rejects.
 * Not covered: another client's "add and play" that is still loading its song when the clear runs.
 * Volumio (addPlay) notes the song's position before it loads it and plays that position afterwards;
 * in the shorter queue that is past the end, and the music stops. The queue stays right.
 */
AiRadio.prototype._clearOld = function (list, old, until) {
  var self = this;
  var idleSince = null;
  return new Promise(function (resolve) {
    var check = function () {
      if (self.mono() >= until) return resolve(false); // (also when this timer ran late)
      try {
        if (newPicks(list, self.volumio.newItems(old)).n < Math.min(MIN_PICKS, list.length)) return resolve(false);
        var s = self.volumio.readState();
        if (s.current !== -1) idleSince = null;
        else if (idleSince === null) idleSince = self.mono();
        if (s.current !== -1 ? !s.prefetched : self.mono() - idleSince >= IDLE_MS) {
          self.volumio.removeOld(old);
          return resolve(true);
        }
      } catch (e) {
        self.log('[LitGUI] ai-build clear failed: ' + (e && e.message ? e.message : e));
        return resolve(false);
      }
      self.setTimer(check, CONFIRM_POLL_MS);
    };
    self.setTimer(check, CONFIRM_POLL_MS);
  });
};

/**
 * Clear and add's second half: clears, and ends the job with what the queue shows then (the clear can
 * have waited). `present`: the list was in the queue before, so a cleared one counts as 0 added.
 */
AiRadio.prototype._clearAndEnd = function (job, list, old, until, present) {
  var self = this;
  return this._clearOld(list, old, until).then(function (cleared) {
    self.lastSnapshot = null;
    var here = { n: 0, at: undefined };
    try { here = newPicks(list, self.volumio.newItems(old)); } catch (e) {}
    job.added = present && cleared ? 0 : here.n;
    job.at = here.at;
    self._endJob(job, 'placed', cleared ? undefined : 'not_cleared');
    self.log('[LitGUI] ai-build placed job=' + job.id + ' n=' + here.n + ' choice=replace' + (present ? ' (already queued)' : '') + (cleared ? '' : ' (not cleared)'));
    return { job: self._publicJob(job) };
  });
};

AiRadio.prototype._cancel = function (op) {
  var job = this._jobFor(op.jobId, op.jobToken);
  this._expireReady();
  if (!job || !(LIVE[job.phase] || job.phase === 'ready')) fail('job_not_found');
  this._endJob(job, 'cancelled', 'cancelled');
  return { job: this._publicJob(job) };
};

// ── consent and history ───────────────────────────────

AiRadio.prototype._consent = function (op) {
  this._cas(op.expect);
  if (this._consentCurrent() && op.version < this.state.consent.version) fail('bad_request');
  var next = this._clone();
  next.consent = { version: op.version, owner: next.identity ? next.identity.owner : '', deviceId: next.identity ? next.identity.deviceId : '' };
  next.gens.consentGen += 1;
  this._mutate(next);
  return { consent: this._consentCurrent(), gens: copyGens(this.state.gens) };
};

AiRadio.prototype._withdraw = function (op) {
  this._cas(op.expect);
  var next = this._clone();
  next.consent = null;
  delete next.home;
  next.gens.consentGen += 1;
  next.gens.radioGen += 1;
  if (op.clear) next.gens.historyGen += 1;
  var r = this._commit(next); // ai_not_ready propagates: no effect
  // jobs end after the write (their gate also sees the new consentGen in memory)
  if (this.job && (LIVE[this.job.phase] || this.job.phase === 'ready')) this._endJob(this.job, 'cancelled', 'consent_withdrawn');
  this.reason = null;
  if (r === 'uncertain') fail('ai_uncertain');
  return { consent: false, gens: copyGens(this.state.gens) };
};

/**
 * The owner's switch: may the player's own page make lists too (ai-home.js)? An older one that comes late doesn't undo a
 * newer one, and in the same second off stays.
 */
AiRadio.prototype._setHome = function (op) {
  this._cas(op.expect);
  if (op.on && !this._consentCurrent()) fail('consent_required');
  var last = this.state.homeTs || 0;
  if (op.ts < last || (op.ts === last && op.on)) fail('state_changed');
  var next = this._clone();
  if (op.on) next.home = true;
  else delete next.home;
  next.homeTs = op.ts;
  var r = this._commit(next);
  var job = this.job;
  if (!op.on && job && job.page && (LIVE[job.phase] || job.phase === 'ready')) this._endJob(job, 'cancelled', 'home_off');
  if (op.on) this.atHome.allowed();
  if (r === 'uncertain') fail('ai_uncertain');
  return { enabled: this._consentCurrent(), gens: copyGens(this.state.gens), home: this.atHome.on };
};

AiRadio.prototype._clearHistory = function (op) {
  this._cas(op.expect);
  var next = this._clone();
  next.gens.historyGen += 1; // no play history is kept; the generation fences running builds
  var r = this._commit(next);
  if (this.job && (LIVE[this.job.phase] || this.job.phase === 'ready')) this._endJob(this.job, 'cancelled', 'cleared');
  if (r === 'uncertain') fail('ai_uncertain');
  return { gens: copyGens(this.state.gens) };
};

// ── default network calls ─────────────────────────────────────────────────────

function readBounded(res, max, cb) {
  var chunks = [];
  var n = 0;
  var done = false;
  res.on('data', function (d) {
    if (done) return;
    n += d.length;
    if (n > max) { done = true; res.destroy(); cb(new Error('too_large')); return; }
    chunks.push(d);
  });
  res.on('end', function () { if (!done) { done = true; cb(null, Buffer.concat(chunks).toString('utf8')); } });
  res.on('error', function (e) { if (!done) { done = true; cb(e); } });
}

/**
 * POST {origin}/api/ai/step, bearer aiToken; no redirects; 64 KiB answer cap; STEP_WAIT_MS in all, which the
 * server is told, so it can allow a slow answer more time without a plugin update. `origin` is the
 * token's issuer, already checked against the configured api-base; re-checked here.
 */
function defaultPostStep(ai) {
  return function (body, bearer, origin) {
    return new Promise(function (resolve, reject) {
      var base = ai.apiBase();
      if (!base || origin !== base || !ORIGIN_RE.test(origin)) return reject(new Error('origin not bound'));
      var payload = JSON.stringify(body);
      var req = https.request(base + '/api/ai/step', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + bearer,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          'X-LitGUI-Wait-Ms': String(STEP_WAIT_MS)
        }
      }, function (res) {
        readBounded(res, 65536, function (err, text) {
          clearTimeout(timer);
          if (err) return reject(err);
          var json = null;
          try { json = JSON.parse(text); } catch (e) { json = null; }
          resolve({ status: res.statusCode, body: json });
        });
      });
      var timer = setTimeout(function () { req.destroy(new Error('timeout')); }, STEP_WAIT_MS);
      req.on('error', function (e) { clearTimeout(timer); reject(e); });
      req.end(payload);
    });
  };
}

/** GET http://127.0.0.1:3000<path> (fixed destination), 8 s of silence or 20 s in all, 4 MiB cap, JSON. */
/** `search`'s answer, or null when it fails or takes longer than any other read of the player may. */
function within(search) {
  var timer;
  return Promise.race([
    Promise.resolve().then(search),
    new Promise(function (resolve) { timer = setTimeout(resolve, PLAYER_READ_MS, null); })
  ]).catch(function () { return null; }).finally(function () { clearTimeout(timer); });
}

function localGet(pathAndQuery) {
  var timer;
  return new Promise(function (resolve, reject) {
    var req = http.get({ host: '127.0.0.1', port: 3000, path: pathAndQuery, timeout: 8000, headers: { Accept: 'application/json' } }, function (res) {
      if (res.statusCode !== 200) { reject(new Error('HTTP ' + res.statusCode)); req.destroy(); return; }
      readBounded(res, 4 * 1024 * 1024, function (err, text) {
        if (err) return reject(err);
        try { resolve(JSON.parse(text)); } catch (e) { reject(e); }
      });
    });
    req.on('timeout', function () { req.destroy(new Error('timeout')); });
    req.on('error', reject);
    // `timeout` only counts silence: an answer that keeps trickling ends here
    timer = setTimeout(function () { reject(new Error('timeout')); req.destroy(); }, PLAYER_READ_MS);
  }).finally(function () { clearTimeout(timer); });
}

module.exports = {
  AiRadio: AiRadio,
  canonicalJson: canonicalJson,
  songKey: songKey,
  parseToken: parseToken,
  localGet: localGet,
  within: within,
  CONSENT_VERSION: CONSENT_VERSION
};

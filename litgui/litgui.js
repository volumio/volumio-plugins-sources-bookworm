'use strict';

/**
 * LitGUI plugin controller.
 *
 * Volumio's plugin runtime instantiates this controller (through index.js), calls
 * onVolumioStart() during boot, then onStart() once the user enables
 * the plugin. On start the plugin does TWO independent things, each
 * isolated so one failing never prevents the other or stops the plugin:
 *
 *   1. Express server (port from config.json, default 7777) — the
 *      PRIMARY access path. Serves ./ui/ statically and is always
 *      reachable at http://<volumio>:<port> regardless of which UI is
 *      selected in Volumio's settings. A catch-all route returns
 *      index.html so the client-side-routed SPA works on deep links
 *      (e.g. /playback) just as it does under Volumio's own server.
 *
 *   2. registerThirdPartyUI — the DISCOVERY/kiosk path. Lists LitGUI in
 *      Settings → System → User Interface Style so users with an
 *      attached display can set it as the default UI at the root URL.
 *
 * Our own installer also serves Volumio 3 (Node 14), so this file uses
 * ES5 prototype style (var, function constructor). The bundled UI is ES
 * module syntax — that's served to the browser, not run in Node.
 */

var libQ = require('kew');
var express = require('express');
var path = require('path');
var fs = require('fs');
var crypto = require('crypto');
var net = require('net');
var os = require('os');
var TapHandler = require('./tap-command.js').TapHandler;
var songStart = require('./song-start.js');
var follow = songStart.follow;
var linking = require('./link-window.js');
var TunnelService = require('./tunnel-service.js').TunnelService;
// AI playlists are an extra: without them the page, pairing, taps and remote access work as before.
var aiRadio = null;
var aiError = null;
try {
  aiRadio = require('./ai-radio.js');
} catch (e) {
  aiError = e;
}
var NO_AI = {
  start: function () {},
  stop: function () {},
  isReady: function () { return false; },
  handle: function () { return Promise.reject('ai_not_ready'); }
};

var DEFAULT_PORT = 7777;
// Volumio's POST /api/v1/pluginEndpoint {endpoint: TAP_ENDPOINT, data} reaches
// tapEndpoint() (the cloud path through LitGUI's server); the LAN page posts to /api/tap.
var TAP_ENDPOINT = 'litgui-tap';
// POST /api/v1/pluginEndpoint {endpoint: AI_ENDPOINT, data} reaches aiEndpoint() (AI
// playlists; only LitGUI's server can mint a request, ai-radio.js).
var AI_ENDPOINT = 'litgui-ai';
// POST /api/v1/pluginEndpoint {endpoint: ZONES_ENDPOINT, data} reaches zonesEndpoint(): this player's speakers for
// someone away from home (zones.js away()).
var ZONES_ENDPOINT = 'litgui-zones';
// The same with HOME_ENDPOINT and homeEndpoint(): Home Assistant devices for someone away from home (home-link.js away()),
// only when LitGUI's server has signed the request (home-sign.js).
var HOME_ENDPOINT = 'litgui-home';

var PAIR_DIR = '/var/lib/litgui-pair';
var STATUS_FILE = '/run/litgui-tunnel/status.json';
// The tunnel service's API base (root-owned, written by install.sh).
// A queued code is tagged with it so the service never sends a code to
// a different API origin than the one it was entered for.
var API_BASE_FILE = '/etc/litgui-tunnel/api-base';

// The page encrypts a pairing code to this player (RSA-OAEP, SHA-256): the
// page is plain http, and a code belongs to whoever claims it first. The
// key pair is made at every plugin start and never leaves this process.
// The page gets the modulus (the exponent is always 65537).
// {modulus, open(sealed)}: open resolves with the code in a page's "sealed" field, or null for
// anything not encrypted to this key. WebCrypto works outside the event loop, which Volumio's
// playback shares (Node 15 or later: Volumio 4, which remote access needs anyway).
function makePairKey() {
  var subtle = crypto.webcrypto && crypto.webcrypto.subtle;
  if (!subtle) return Promise.reject(new Error('needs Volumio 4'));
  var alg = { name: 'RSA-OAEP', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };
  return subtle.generateKey(alg, false, ['encrypt', 'decrypt']).then(function (keys) {
    return subtle.exportKey('jwk', keys.publicKey).then(function (jwk) {
      return {
        modulus: Buffer.from(jwk.n, 'base64').toString('base64'),
        open: function (sealed) {
          return subtle.decrypt(alg, keys.privateKey, Buffer.from(sealed, 'base64')).then(function (plain) {
            return Buffer.from(plain).toString('utf8');
          }, function () {
            return null;
          });
        }
      };
    });
  });
}

// Base64 of the 256 bytes RSA-2048 makes. At most this many are opened a minute.
var SEALED_LENGTH = 344;
var OPENED_PER_MINUTE = 10;

// Linking switched off by hand. In LitGUI's folder with Volumio's settings: kept over an update, gone
// with an uninstall, and not served by any web server.
var LINKING_OFF_FILE = '/data/configuration/user_interface/litgui/linking-off';
// The queues that "Play here" replaced, for "Put back" (zones.js). Nothing secret: Volumio shows its queue to everyone at home.
var KEPT_QUEUES_FILE = '/data/configuration/user_interface/litgui/zones-queues.json';

// "Speakers away from home" (zones.js): there while it is on.
var ZONES_AWAY_FILE = '/data/configuration/user_interface/litgui/zones-away';
// The hash of the PIN before LitGUI's page, as the text of a link beside it (page-pin.js).
var PIN_FILE = '/data/configuration/user_interface/litgui/page-pin';
// The key shared with Home Assistant, as the text of a link beside it (home-link.js).
var HOME_KEY_FILE = '/data/configuration/user_interface/litgui/home-key';

var VERSION = require('./package.json').version; // of the program that runs, whatever lies in the folder by now

module.exports = ControllerLitGUI;

// Volumio's callMethod runs any method of this controller, for everybody at home. "constructor" would set up the running
// one again, and Volumio could no longer switch it off.
ControllerLitGUI.prototype.constructor = undefined;

// Exact-match Host allowlist for every /api route. A DNS
// rebinding page reaches this server under the ATTACKER's hostname, so
// the Host header is the signal: only IP literals, localhost, this
// machine's hostname and hostname + ".local" pass. No suffix matching
// and no trailing-dot normalisation. Accepted cost: router DNS
// names such as volumio.lan get 403. os.hostname() is read per request
// so a rename in Volumio's settings applies without a plugin restart.
// Parse an HTTP authority ("host[:port]", "[v6][:port]") into its
// lowercased host name, IPv6 without brackets; null when malformed.
// Used for BOTH the Host guard and the CORS same-host check, so the two
// can never disagree (e.g. on cross-port IPv6).
function parseAuthority(authority) {
  var a = String(authority || '').trim().toLowerCase();
  if (!a) return null;
  if (a.charAt(0) === '[') {
    var end = a.indexOf(']');
    if (end < 0) return null;
    var rest = a.slice(end + 1);
    if (rest && !/^:\d+$/.test(rest)) return null;
    var v6 = a.slice(1, end);
    return net.isIPv6(v6) ? v6 : null;
  }
  var m = /^([^:]+)(?::\d+)?$/.exec(a);
  return m ? m[1] : null;
}

function hostAllowed(hostHeader) {
  var name = parseAuthority(hostHeader);
  if (!name) return false;
  if (net.isIPv4(name) || net.isIPv6(name)) return true;
  var self = String(os.hostname() || '').toLowerCase();
  return name === 'localhost' ||
    (self !== '' && (name === self || name === self + '.local'));
}

// Hand the code to the tunnel service atomically and privately.
// The drop is the target text of a dangling symlink, not a file: Volumio's
// web server (same user as this process) serves the files this process can
// read, and a code belongs to whoever claims it first. Only readlink
// returns the text, and only group litgui-tunnel reaches PAIR_DIR (2770,
// install.sh). symlink(2) creates the entry complete or not at all, and
// never over an existing one: a code still waiting for the service is not
// replaced (EEXIST).
// Text: "origin <api-base>\n<code>" (the service discards a code whose
// tag differs from its api-base, and any untagged drop).
function writePairCode(dir, origin, code) {
  fs.symlinkSync('origin ' + origin + '\n' + code, path.join(dir, 'code'));
}

// The API base exactly as the service reads it (first line, whitespace
// removed); null when missing or not an https origin (install.sh's rule).
function readApiBase(file) {
  var v;
  try {
    v = fs.readFileSync(file, 'utf8').slice(0, 512).split('\n')[0].replace(/[ \t\n\v\f\r]/g, '');
  } catch (e) {
    return null;
  }
  return /^https:\/\/[A-Za-z0-9.-]+(:[0-9]{1,5})?$/.test(v) ? v : null;
}

/**
 * The queue item that is playing, paused or being started: its index, or -1. Volumio says "stop"
 * while it loads a track, with the playback timer already running (statemachine.js play() ->
 * startPlaybackTimer). A volatile source (AirPlay, Spotify Connect) or a UPnP sender plays outside
 * the queue.
 */
function currentItem(sm) {
  if (sm.isVolatile || sm.isUpnp) return -1;
  if (sm.currentStatus !== 'play' && sm.currentStatus !== 'pause' && sm.runPlaybackTimer !== true) return -1;
  return sm.playQueue.arrayQueue[sm.currentPosition] ? Number(sm.currentPosition) : -1;
}

/** ms until the music stops by itself: the last song of the queue plays, and nothing follows. null: not so, or not known. */
function queueLeft(sm) {
  var last = sm.playQueue.arrayQueue.length - 1;
  if (sm.currentStatus !== 'play' || last < 0 || currentItem(sm) !== last || sm.currentRepeat || sm.currentRandom) return null;
  if (sm.playQueue.arrayQueue[last].service === 'webradio') return null;
  var left = sm.currentSongDuration - sm.currentSeek;
  return sm.currentSongDuration > 0 && left >= 0 ? left : null;
}

function ControllerLitGUI(context) {
  this.context = context;
  this.commandRouter = this.context.coreCommand;
  this.logger = this.context.logger;
  this.configManager = this.context.configManager;

  this.port = DEFAULT_PORT;
  this.expressApp = null;
  this.expressServer = null;
  // Tunnel-service hand-off paths (instance properties so tests can
  // point them at fixtures).
  this.statusFile = STATUS_FILE;
  this.pairDir = PAIR_DIR;
  this.apiBaseFile = API_BASE_FILE;
  this.linkWindow = new linking.LinkWindow({ offFile: LINKING_OFF_FILE });
  this.homeKeyFile = HOME_KEY_FILE;
  this.nodeVersion = process.versions.node; // tests: Volumio 3's
  // Home Assistant devices. An object, not a method: Volumio's callMethod reaches every method of this
  // controller, and none of them may lead to Home Assistant without a request that LitGUI's server has signed (homeEndpoint).
  this.home = null;
  this.homeSigned = null;
  this.pairKey = null;
  this.pairOpening = false; // a code is being decrypted
  this.pairOpened = [];     // process.uptime() of the last minute's
  // The other players at home (zones.js). An object, not a method: Volumio's callMethod reaches every method of this
  // controller. Of these only zonesEndpoint() is one, for the speakers.
  this.zones = null;
  this.pin = null; // the PIN before LitGUI's page (page-pin.js)
  this.pinFile = PIN_FILE;
  this.keptQueuesFile = KEPT_QUEUES_FILE;
  this.zonesAwayFile = ZONES_AWAY_FILE;
  this.tunnel = new TunnelService();
  this.tunnelOff = false; // the service couldn't be started
  this.linkPollMs = 2000;
  this.linkPoll = null;
  // Device-checked player taps (tap-command.js), one handler for both paths.
  var logger = this.logger;
  this.isOwnPause = false; // Volumio's pause() is being called for a tap
  this.othersEnd = null;
  this.taps = new TapHandler({
    router: this._tapRouter(),
    log: function (m) { if (logger) logger.warn(m); }
  });
  var self = this;
  this.ai = NO_AI;
  try {
    if (aiError) throw aiError;
    this.ai = new aiRadio.AiRadio({
      volumio: this._aiVolumio(),
      apiBase: function () { return readApiBase(self.apiBaseFile); },
      log: function (m) { if (logger) logger.info(m); }
    });
  } catch (e) {
    if (logger) logger.warn('[LitGUI] AI playlists are off: ' + (e && e.message ? e.message : e));
  }
}

/**
 * What AI playlists read and call in Volumio (in-process state machine reads; search and
 * browse through Volumio's REST layer on 127.0.0.1:3000, fixed destination).
 */
ControllerLitGUI.prototype._aiVolumio = function () {
  var self = this;
  var r = function () { return self.commandRouter; };
  /** The queue's items that aren't `old`'s, by object: [{uri, service, at: queue position}]. */
  var newItems = function (old) {
    var left = old.slice();
    var out = [];
    r().stateMachine.playQueue.arrayQueue.forEach(function (q, i) {
      var o = left.indexOf(q);
      if (o !== -1) left.splice(o, 1);
      else if (q) out.push({ uri: q.uri, service: q.service, at: i });
    });
    return out;
  };
  return {
    newItems: newItems,
    readState: function () {
      var sm = r().stateMachine;
      if (!sm || !sm.playQueue || !Array.isArray(sm.playQueue.arrayQueue)) throw new Error('state machine unavailable');
      var queue = sm.playQueue.arrayQueue.map(function (q) {
        q = q || {};
        return { uri: q.uri, service: q.service, title: q.name !== undefined ? q.name : q.title, artist: q.artist, album: q.album };
      });
      var pos = sm.currentPosition;
      var cur = queue[pos];
      return {
        queue: queue, position: pos, status: sm.currentStatus, service: cur ? cur.service : undefined, volatile: !!sm.isVolatile,
        current: currentItem(sm),
        prefetched: sm.prefetchDone === true,
        queueLeft: queueLeft(sm)
      };
    },
    addQueueItems: function (items) { return r().addQueueItems(items); },
    // The queue's own item objects, for newItems and removeOld.
    queueItems: function () { return r().stateMachine.playQueue.arrayQueue.slice(); },
    /**
     * Clear and add: takes the `old` items out of the queue, except the current one. Not through
     * stateMachine.removeQueueItem: that shows a "removed from queue" toast, writes the queue file and
     * sends the whole queue to every client once per song, and clearQueue() stops the music. This is
     * the same bookkeeping (playQueue.removeQueueItem's splice, the shifted position) for all of them
     * in one synchronous step, so nothing sees a queue in between, followed by Volumio's own save and
     * push. The player itself isn't touched: it holds only the current song. Items that came after
     * `old` was read, the new list and anyone else's songs, stay. All or nothing: a Volumio without one
     * of the parts this uses throws here, with the queue untouched.
     */
    removeOld: function (old) {
      var router = r();
      var sm = router.stateMachine;
      [
        [sm.randomQueue, 'modifyQueueLength'], [sm.randomQueue, 'reset'], [sm, 'updateTrackBlock'], [sm, 'pushState'],
        [sm.playQueue, 'saveQueue'], [router, 'volumioPushQueue']
      ].forEach(function (p) {
        if (!p[0] || typeof p[0][p[1]] !== 'function') throw new Error('this Volumio has no ' + p[1]);
      });
      var cur = currentItem(sm);
      var stays = new Set(newItems(old).map(function (n) { return n.at; }));
      var position = 0;
      var queue = [];
      sm.playQueue.arrayQueue.forEach(function (q, i) {
        if (i !== cur && !stays.has(i)) return;
        if (i === cur) position = queue.length;
        queue.push(q);
      });
      if (queue.length === sm.playQueue.arrayQueue.length) return;
      sm.playQueue.arrayQueue = queue;
      sm.currentPosition = position;
      // Random play keeps indexes into the old queue; the next one past the end would stop the music.
      // A new order that starts at the current song (randomqueue.js next()).
      sm.nextRandomIndex = undefined;
      sm.randomQueue.queueMap = [];
      sm.randomQueue.modifyQueueLength(position);
      sm.randomQueue.reset();
      sm.updateTrackBlock();
      // the queue is cleared by now: a client that can't be told doesn't change that
      try {
        sm.playQueue.saveQueue();
        router.volumioPushQueue(queue);
        sm.pushState();
      } catch (e) {
        self.logger.warn('[LitGUI] queue push failed: ' + (e && e.message ? e.message : e));
      }
    },
    replaceAndPlay: function (arg) { return r().replaceAndPlay(arg); },
    /**
     * Searches `services` the way Volumio's own search does (musiclibrary.js), but only these. Each gives an array of lists,
     * or null after 5 s; one that fails, is signed out or isn't there leaves the others' results.
     */
    search: function (q, services) {
      return Promise.all(services.map(function (s) {
        return aiRadio.within(function () { return r().musicLibrary.searchOnPlugin('music_service', s, { value: q, uri: '/' }); });
      })).then(function (found) {
        return { navigation: { lists: [].concat.apply([], found.filter(Boolean)) } };
      });
    },
    browse: function (uri) {
      return aiRadio.localGet(uri ? '/api/v1/browse?uri=' + encodeURIComponent(uri) : '/api/v1/browse');
    }
  };
};

/**
 * AI playlists for the player's own page (ai-home.js). Only here, on LitGUI's own port: neither LitGUI's tunnel nor
 * Volumio's port 3000 leads to it (nor callMethod: it isn't a method). With a PIN set, only for a browser that has entered it.
 */
function aiAtHome(self, app, ownScreen) {
  if (!self.ai.atHome) return;
  var asked = []; // {at, from}, the last 10 seconds'
  app.post('/api/ai', function (req, res) {
    res.setHeader('Cache-Control', 'no-store');
    var mediaType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (mediaType !== 'application/json') return res.status(415).json({ error: 'content-type must be application/json' });
    var now = process.uptime();
    var from = req.socket.remoteAddress;
    asked = asked.filter(function (a) { return a.at > now - 10; });
    if (asked.length >= 120 || asked.filter(function (a) { return a.from === from; }).length >= 30) return res.status(429).json({ error: 'rate_limited' });
    asked.push({ at: now, from: from });
    var body = Object.assign({}, req.body);
    var token = body.pin;
    delete body.pin;
    if (!self.pin.lets(token, ownScreen(req.socket))) return res.status(403).json({ error: 'pin' });
    self.ai.atHome.handle(body).then(function (r) { res.status(r.status).json(r.body); });
  });
}

/** Volumio's pluginEndpoint answers {success:true, data} or {success:false, error}. */
ControllerLitGUI.prototype.aiEndpoint = function (data) {
  try {
    return this.ai.handle(data);
  } catch (e) {
    return Promise.reject('device_error');
  }
};

/**
 * The speakers from away: {success: true, data: {ok, ...}} or {success: false, error: "bad_request" | "not_ready"}. Also
 * within reach of any device at home, which can do all of it, and louder, in Volumio itself.
 */
ControllerLitGUI.prototype.zonesEndpoint = function (data) {
  return this.zones ? this.zones.away(data) : Promise.reject('not_ready');
};

/**
 * Home Assistant devices from away. Volumio lets every website that is open in a browser at home call this, so nothing
 * is looked at before the signature. Every fault gets the same answer.
 */
ControllerLitGUI.prototype.homeEndpoint = function (data) {
  var refused = { ok: false, reason: 'refused' };
  var request = this.home && this.homeSigned ? this.homeSigned.open(data) : null;
  if (!request) return Promise.resolve(refused);
  return this.home.away(request).then(null, function () { return refused; });
};

/** The Volumio calls a tap may make (CoreCommandRouter). */
ControllerLitGUI.prototype._followOthers = function (taps) {
  var self = this;
  return songStart.followOthers(self.commandRouter, self.commandRouter.stateMachine, function () { return self.isOwnPause; }, {
    ends: function () { taps.endsElsewhere(); },
    starts: function () { taps.startsElsewhere(); }
  });
};

ControllerLitGUI.prototype._tapRouter = function () {
  var self = this;
  var r = function () { return self.commandRouter; };
  var plugin = function (service) {
    var pm = r().pluginManager;
    return pm && service !== undefined ? pm.getPlugin('music_service', service) : undefined;
  };
  var has = function (o, method) { return !!o && typeof o[method] === 'function'; };
  var consumer = function (sm) { return sm.isConsume && sm.consumeState ? sm.consumeState.service : undefined; };
  /** Next would end the queue, while a streaming service plays (mpd is the one to follow then). */
  var endsQueue = function (sm) {
    return sm.currentStatus === 'play' && sm.isConsume && sm.consumeUpdateService === 'mpd' && !!sm.playQueue && Array.isArray(sm.playQueue.arrayQueue) &&
      !sm.currentRepeat && !sm.currentRandom && !sm.currentConsume && sm.currentPosition === sm.playQueue.arrayQueue.length - 1;
  };
  /**
   * Where Volumio's own next() / previous() goes nowhere although its queue owns the playback
   * (statemachine.js, the same file in 3.912 and 4.119):
   * - next() while paused or stopped: a streaming service (Qobuz) leaves mpd as the service to follow
   *   when it pauses or stops, so next() is handed to mpd. mpd has only this one song: it stops, and
   *   Volumio stays on the song, paused. From play the service itself gets it and it works.
   * - previous() while paused: moves the index, then calls the service's clearAddPlayTracks, which
   *   neither mpd nor a streaming service has: nothing plays, and Play resumes the old song.
   * - next() on the last song while a streaming service plays: it does work, but Volumio names the service as
   *   the one to follow, so the tap waited for a new song that never comes, and held every other tap for 30 s.
   *   What happens is the queue's own end: stopped, back at the first song.
   * Then the tap goes the way that works: the queue's own stop -> move -> play. Not for a volatile
   * source (AirPlay, Spotify Connect), a UPnP sender, webradio or a service that follows itself.
   */
  var direct = function (sm, isPrev) {
    if (sm.isVolatile || sm.isUpnp || !has(sm, 'getTrack')) return false;
    var track = sm.getTrack(sm.currentPosition);
    var follows = consumer(sm);
    if (!track || track.service === 'webradio') return false;
    if (!isPrev && endsQueue(sm)) return has(sm, 'stop') && has(sm, 'play') && has(sm, 'getNextIndex');
    if (follows !== undefined && follows !== 'mpd') return false;
    // (Previous from a song that couldn't start plays the one before it. From an ordinary stop Volumio only moves there.)
    if (isPrev && self.starts && self.starts.isOn()) return has(sm, 'stop') && has(sm, 'play');
    if (isPrev) return sm.currentStatus === 'pause' && !has(plugin(track.service), 'clearAddPlayTracks') && has(sm, 'stop') && has(sm, 'play');
    return (sm.currentStatus === 'pause' || sm.currentStatus === 'stop') && follows === 'mpd' && has(sm, 'stop') && has(sm, 'play') && has(sm, 'getNextIndex');
  };
  /**
   * Volumio's play(). Past the end of the queue it goes back to the first song, stopped, at once; its
   * promise (kew, rejected without a reason) never settles then.
   */
  var playHere = function (sm) {
    var there = !!sm.getTrack(sm.currentPosition);
    var played = sm.play();
    return there ? played : undefined;
  };
  /**
   * The queue's own branch of next() (stop -> getNextIndex -> play), returning the whole chain: while a
   * streaming service stops, Volumio's state shows nothing of it, so only the chain tells when it is done.
   */
  var nextByQueue = function (sm) {
    return sm.stop().then(function () { // (stop() also ends the following)
      sm.currentPosition = sm.getNextIndex();
      return playHere(sm);
    }).then(function () { return sm.updateTrackBlock(); });
  };
  /**
   * Next while a streaming service's song plays. Volumio asks the service, or mpd: after a pause mpd is the one to follow, as it
   * always is for a service that never tells Volumio to ignore mpd's titles. Some services (YouTube, SoundCloud, Bandcamp) only
   * hand it on to mpd. That stops, having only this song, and only its "stop" brings the next one. A Pause before that ends it
   * all: nothing plays, nothing comes, and "play" is shown.
   * So the service is always asked, and what it hands on to mpd goes to the queue instead, as Qobuz and TIDAL do it themselves.
   * One whose next() does something of its own (Pandora) keeps that. Not for a live stream: it has no length.
   */
  var askable = function (sm) {
    var follows = consumer(sm);
    if (sm.currentStatus !== 'play' || sm.isVolatile || sm.isUpnp || sm.consumeUpdateService !== 'mpd' || !has(sm, 'getTrack') || !has(sm, 'next')) return null;
    var track = sm.getTrack(sm.currentPosition);
    if (!track || track.service === 'mpd' || track.service === 'webradio' || (follows !== 'mpd' && follows !== track.service)) return null;
    return sm.consumeState.duration > 0 && has(plugin(track.service), 'next') && has(plugin('mpd'), 'next') ? track.service : null;
  };
  var nextByService = function (sm, service) {
    var mpd = plugin('mpd');
    var own = Object.getOwnPropertyDescriptor(mpd, 'next');
    sm.consumeState.service = service;
    mpd.next = function () {
      sm.setConsumeUpdateService(undefined);
      sm.next();
      return libQ.resolve(); // (as mpd's own: the service may wait for it)
    };
    try {
      return r().volumioNext();
    } finally { // (only for what is handed on at once: mpd's own next() is back before anything else runs)
      if (own) Object.defineProperty(mpd, 'next', own);
      else delete mpd.next;
    }
  };
  /** Volumio's previous() from pause as it is meant: one song back (the first one again), and play. */
  var previousFromPause = function (sm) {
    return sm.stop().then(function () { // (stop() also ends the following)
      var to = sm.currentPosition > 0 ? sm.currentPosition - 1 : 0;
      if (sm.currentRandom === true) {
        to = sm.randomQueue.prev();
        if (!sm.getTrack(to)) to = sm.currentPosition; // nothing before it in the random order
      }
      sm.currentPosition = to;
      return playHere(sm);
    }).then(function () { return sm.updateTrackBlock(); });
  };
  /** Volumio only logs a warning, or does nothing at all. */
  var ignored = function (sm, isPrev) {
    var follows = consumer(sm);
    if (sm.isVolatile) return !has(plugin(sm.volatileService), isPrev ? 'previous' : 'next');
    if (!isPrev) return follows !== undefined && follows !== 'webradio' && !has(plugin(follows), 'next');
    var track = has(sm, 'getTrack') ? sm.getTrack(sm.currentPosition) : null;
    return sm.currentStatus === 'pause' && !!track && !has(plugin(track.service), 'clearAddPlayTracks') &&
      sm.currentRandom !== true && sm.currentPosition === 0;
  };
  return {
    getState: function () { return r().volumioGetState(); },
    refused: function () { return self.starts ? self.starts.count() : 0; },
    plays: function () { var sm = r().stateMachine; return !!sm && !sm.isVolatile && !sm.isUpnp && sm.currentStatus === 'play'; },
    /**
     * Volumio's play() ends the session of another app (AirPlay, Spotify Connect, Qobuz or TIDAL Connect) and starts
     * its own queue. While there is one, its own play, as Volumio's toggle does; one that has none can't go on from
     * here. A session that is over leaves no service, even where the mode stays on: then the queue.
     */
    play: function () {
      var sm = r().stateMachine;
      if (!sm || !sm.isVolatile || sm.volatileService === undefined) {
        // The last song was taken out of the queue while it played: Volumio stands behind the end, where its play() does nothing
        // and never answers. The page shows the first song then.
        var isPastEnd = sm && has(sm, 'getTrack') && sm.playQueue && sm.playQueue.arrayQueue.length > 0 && !sm.getTrack(sm.currentPosition);
        return isPastEnd ? r().volumioPlay(0) : r().volumioPlay();
      }
      if (!has(plugin(sm.volatileService), 'play')) throw new Error('this source takes no play');
      return r().volumioVolatilePlay();
    },
    /** Volumio's pause(), which does nothing while a song loads; with `isUnderWay` that song is paused once it plays (song-start.js). */
    pause: function (isUnderWay) {
      var stock = function () {
        self.isOwnPause = true;
        try {
          return r().volumioPause();
        } finally {
          self.isOwnPause = false;
        }
      };
      return isUnderWay && self.starts ? self.starts.pause(isUnderWay, stock) : stock();
    },
    isStarting: function () { return !self.starts || self.starts.isOpen(); }, // (not known: yes)
    canPauseStart: function () { return !!self.starts; },
    letPlay: function () { if (self.starts) self.starts.letPlay(); },
    next: function () {
      var sm = r().stateMachine;
      if (sm && direct(sm, false)) return nextByQueue(sm);
      var service = sm ? askable(sm) : null;
      return service ? nextByService(sm, service) : r().volumioNext();
    },
    prev: function () { return r().volumioPrevious(); },
    // Volumio's previous() and its restart latch read in one synchronous block.
    // statemachine.js arms previousTrackonPrev (startTimerForPreviousTrack) inside the synchronous
    // previous() only when it restarts the track; off before and on after = restarted. Any promise
    // previous() returns is awaited by the caller afterwards.
    prevObserved: function () {
      var router = r();
      var sm = router.stateMachine;
      if (sm && direct(sm, true)) return { restarted: false, result: previousFromPause(sm) };
      var before = !!(sm && sm.previousTrackonPrev);
      var result = router.volumioPrevious();
      var after = !!(sm && sm.previousTrackonPrev);
      return { restarted: !!sm && !before && after, result: result };
    },
    // What Volumio's next() / previous() will do (statemachine.js):
    // read synchronously just before the call. null when the state machine isn't readable.
    // `direct`: the tap takes the queue's own way instead (above); `ignored`: nothing will happen.
    branchInfo: function (isPrev) {
      var sm = r().stateMachine;
      if (!sm || !sm.playQueue || !Array.isArray(sm.playQueue.arrayQueue)) return null;
      var track = null;
      try {
        track = typeof sm.getTrack === 'function' ? sm.getTrack(sm.currentPosition) : null;
      } catch (e) {
        track = null;
      }
      var own = direct(sm, isPrev);
      return {
        direct: own,
        ignored: !own && ignored(sm, isPrev),
        uri: track && typeof track.uri === 'string' ? track.uri : undefined, // a baseline when getState() fails
        status: sm.currentStatus,
        position: sm.currentPosition,
        queueLength: sm.playQueue.arrayQueue.length,
        random: sm.currentRandom === true,
        repeat: !!sm.currentRepeat,
        repeatSingle: !!(sm.currentRepeat && sm.currentRepeatSingleSong),
        consume: !!sm.currentConsume,
        volatile: !!sm.isVolatile,
        upnp: !!sm.isUpnp,
        consumeService: !own && !!(sm.isConsume && sm.consumeState && sm.consumeState.service !== undefined && sm.consumeState.service !== 'webradio')
      };
    },
    seek: function (sec) { return r().volumioSeek(sec); },
    volume: function (v) { return r().volumiosetvolume(v); },
    random: function (b) { return r().volumioRandom(b); },
    repeat: function (b) { return r().volumioRepeat(b, false); }
  };
};

/**
 * With a streaming service Volumio shows a copy of the queue's song (consumeState). When a song follows by itself, mpd
 * and Volumio's timer change to it up to half a second apart, and the copy stays the song before: the next Pause or Play
 * shows that one. The queue position doesn't tell what sounds (the timer can be early, a moved row can take the place).
 * mpd does: once it reports another stream address, the queue's item that Volumio handed to the service to follow is
 * what sounds, if the length fits too. Until mpd reports the next address or a stop, the copy is made from that item;
 * where anything is unsure, Volumio's answer stays. It is only what is shown.
 * Returns what ends it, or null: a Volumio that keeps this in another way is left as it is.
 */
function keepSongShown(sm) {
  if (!sm || typeof sm.setConsumeUpdateService !== 'function' || typeof sm.syncState !== 'function' || !('consumeIgnoreMetadata' in sm)) return null;
  var address = null; // of the stream mpd reported last
  var handed = [];    // what was given to follow it: {item: the queue's, or null if it isn't known what it follows, length}
  var comes = null;   // the one of them `address` has to be
  var sounds = null;  // the same once the length fits, with mpd's length
  var services = {};  // name -> {plugin, end}: whose prefetch is followed
  var made = null;    // the last corrected copy
  var stock = null;   // the one Volumio had there
  var FIELDS = ['title', 'artist', 'album', 'albumart', 'uri', 'duration'];
  var forget = function () {
    address = comes = sounds = null;
    handed = [];
  };
  // (after a pause the service may give mpd the same song again under a new address)
  var doubt = function () { handed.forEach(function (h) { h.item = null; }); };
  /** What Volumio itself would show: a correction isn't kept longer than it is sure. */
  var takeBack = function () {
    if (made) FIELDS.forEach(function (f) { made[f] = stock[f]; });
    made = stock = null;
  };
  var followPrefetch = function (name) {
    var plugin = sm.commandRouter.pluginManager.getPlugin('music_service', name);
    var known = services[name];
    if (!plugin || typeof plugin.prefetch !== 'function' || (known && known.plugin === plugin)) return;
    if (known) known.end();
    services[name] = { plugin: plugin, end: follow(plugin, 'prefetch', function (args) {
      var item = args[0] || null;
      handed.push({ item: address ? item : null, length: item && item.duration }); // (Volumio writes what mpd says over the item's)
    }) };
  };
  var ends = [follow(sm, 'syncState', function (args) {
    var report = args[0];
    if (report.status === 'stop' || sm.isVolatile) return forget();
    if (args[1] !== 'mpd') return;
    if (report.status === 'pause') doubt();
    if (report.uri !== address) comes = sounds = null;
    if (!report.uri) return;
    if (report.uri !== address) {
      if (typeof report.seek === 'number' && report.seek < 1500 && !sm.previousTrackonPrev) {
        // (given different ones, it isn't sure which of them mpd still has)
        if (handed.every(function (h) { return h.item === handed[0].item; })) comes = handed[0];
        if (address) handed.shift();
      } else {
        doubt(); // (further in than its start, or Previous has just restarted it: not the next song but the same one)
      }
      address = report.uri;
    }
    // (mpd is asked for the stream and its length one by one: the length can come later, or be the old one's first)
    if (comes && report.duration > 0 && Math.abs(report.duration - comes.length) <= 1) {
      sounds = { item: comes.item, length: report.duration };
    }
  }), follow(sm, 'setConsumeUpdateService', function () {
    takeBack();
    if (sm.currentStatus === 'stop' || sm.isVolatile || sm.isUpnp) forget();
    if (sm.currentStatus === 'pause') doubt(); // (mpd doesn't always report a short one)
    // While it plays, a service that doesn't ignore mpd's titles wants those shown. While paused no title comes from mpd: Volumio
    // only goes on showing its copy (4.267's Tidal plugin doesn't say so at Pause, only at Play).
    var isPaused = sm.currentStatus === 'pause' && sm.consumeUpdateService === 'mpd';
    if (!sm.isConsume || (sm.consumeIgnoreMetadata !== true && !isPaused)) return;
    var queue = sm.playQueue.arrayQueue;
    if (queue[sm.currentPosition]) followPrefetch(queue[sm.currentPosition].service);
    var song = sounds && sounds.item;
    if (!song || !song.name || !song.albumart || song.uri === sm.consumeState.uri || queue.indexOf(song) === -1) return;
    stock = sm.consumeState;
    made = sm.consumeState = Object.assign({}, stock, {
      title: song.name, artist: song.artist, album: song.album, albumart: song.albumart, uri: song.uri, duration: sounds.length
    });
  })];
  return function () {
    ends.forEach(function (end) { end(); });
    takeBack();
    Object.keys(services).forEach(function (name) { services[name].end(); });
  };
}

/**
 * An empty entry in the queue ends Volumio: the next song that replaces it reads its service (playqueue.js getTrackBlock).
 * A move of a place that isn't there makes one, whoever asks for it: LitGUI's older pages did. Such a move does nothing here.
 * The state machine's, not the queue's: it changes its position before it looks. Entries that are there from before are taken
 * out; nothing starts or stops.
 * Returns what ends the guard, or null: a Volumio that keeps this in another way is left as it is.
 */
function keepQueueWhole(sm, log) {
  if (!sm || typeof sm.moveQueueItem !== 'function' || !sm.playQueue || !Array.isArray(sm.playQueue.arrayQueue)) return null;
  var rows = sm.playQueue.arrayQueue;
  var whole = rows.filter(Boolean);
  if (whole.length < rows.length) {
    sm.playQueue.arrayQueue = whole;
    var was = sm.currentPosition;
    sm.currentPosition = Math.min(rows.slice(0, was).filter(Boolean).length, Math.max(0, whole.length - 1));
    log('[LitGUI] Empty entries taken out of the queue: ' + (rows.length - whole.length));
    sm.playQueue.saveQueue();
    sm.commandRouter.volumioPushQueue(whole);
    if (sm.currentPosition !== was) sm.pushState();
  }
  var stock = sm.moveQueueItem;
  var isOn = true;
  var ours = function (from, to) {
    var length = sm.playQueue.arrayQueue.length;
    var isPlace = function (n) { return Number.isInteger(n) && n >= 0 && n < length; };
    if (!isOn || (isPlace(from) && isPlace(to))) return stock.apply(this, arguments);
    log('[LitGUI] A move in the queue from ' + String(from).slice(0, 20) + ' to ' + String(to).slice(0, 20) + ' was left out: it has ' + length + ' songs');
    return libQ.resolve({});
  };
  sm.moveQueueItem = ours;
  return function () {
    isOn = false; // (another plugin's wrapper around ours keeps calling it)
    if (sm.moveQueueItem === ours) sm.moveQueueItem = stock;
  };
}

/**
 * Volumio's pluginEndpoint calls this with the request's `data` and answers
 * {"success": true, "data": <resolved value>} or {"success": false, "error": <rejection>}.
 * A bad tap rejects with "bad_command" (nothing runs).
 */
ControllerLitGUI.prototype.tapEndpoint = function (data) {
  return this.taps.handle(data).then(function (r) {
    if (r.status !== 200) throw r.body.error;
    return r.body;
  });
};

ControllerLitGUI.prototype.onVolumioStart = function () {
  // Read the Express port from config.json using plain fs — no external
  // config library needed for a single read-only value. config.json sits
  // next to this file. Any read/parse failure falls back to DEFAULT_PORT
  // so a missing or malformed config never stops the plugin from starting.
  this.port = DEFAULT_PORT;
  try {
    var raw = fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8');
    var cfg = JSON.parse(raw);
    var configured = cfg && cfg.port && cfg.port.value;
    if (typeof configured === 'number' && configured > 0) {
      this.port = configured;
    }
  } catch (e) {
    this.logger.warn(
      '[LitGUI] Could not read port from config.json, using default ' +
      DEFAULT_PORT + ': ' + (e && e.message ? e.message : e)
    );
  }
  return libQ.resolve();
};

ControllerLitGUI.prototype.onStart = function () {
  var self = this;
  if (self.expressServer) return libQ.resolve(); // it runs: a second one would stay when Volumio switches LitGUI off

  if (!self.queueEnd) {
    try {
      self.queueEnd = keepQueueWhole(self.commandRouter.stateMachine, function (m) { self.logger.warn(m); });
      if (!self.queueEnd) self.logger.warn('[LitGUI] The queue isn\'t guarded against empty entries: this Volumio keeps it in another way');
    } catch (e) {
      self.logger.warn('[LitGUI] The queue could not be looked at: ' + (e && e.message ? e.message : e));
    }
  }
  if (!self.songShownEnd) self.songShownEnd = keepSongShown(self.commandRouter.stateMachine);
  if (!self.starts) self.starts = songStart.watchStarts(self.commandRouter.stateMachine, self.logger, function (name) {
    return self.commandRouter.pluginManager.getPlugin('music_service', name);
  }, {
    onRefused: function () { self._tellEveryone('CANT_PLAY', 'error'); },
    onStarting: function (on) { self.commandRouter.broadcastMessage('pushLitguiStart', { on: on }); },
    log: function (m) { self.logger.warn(m); },
    router: self.commandRouter
  });
  if (!self.othersEnd) self.othersEnd = self._followOthers(self.taps);
  if (!self.songStopEnd) self.songStopEnd = songStart.tellStop(self.commandRouter.stateMachine);
  if (!self.radioEnd) self.radioEnd = songStart.tellRadio(self.commandRouter.stateMachine, function (m) { self.logger.info(m); });
  if (!self.songStartEnd) self.songStartEnd = songStart.tellStart(self.commandRouter.stateMachine, function () {
    return self.commandRouter.pluginManager.getPlugin('music_service', 'mpd');
  }, function (m) { self.logger.info(m); });

  // ── Path 1: Express server (primary access) ───────────────
  // Wrapped so a failure here (e.g. port in use) logs a warning but
  // does NOT prevent registerThirdPartyUI or stop the plugin.
  try {
    self._startExpress();
  } catch (e) {
    self.logger.warn(
      '[LitGUI] Express server failed to start: ' + (e && e.message ? e.message : e)
    );
  }

  // ── The tap endpoint on Volumio's pluginEndpoint ──
  try {
    self.commandRouter.addPluginRestEndpoint({
      endpoint: TAP_ENDPOINT,
      type: 'user_interface',
      name: 'litgui',
      method: 'tapEndpoint'
    });
  } catch (e) {
    self.logger.warn(
      '[LitGUI] addPluginRestEndpoint failed: ' + (e && e.message ? e.message : e)
    );
  }

  // ── AI playlists on Volumio's pluginEndpoint ──
  try {
    self.ai.start();
    self.commandRouter.addPluginRestEndpoint({
      endpoint: AI_ENDPOINT,
      type: 'user_interface',
      name: 'litgui',
      method: 'aiEndpoint'
    });
  } catch (e) {
    self.logger.warn(
      '[LitGUI] AI endpoint setup failed: ' + (e && e.message ? e.message : e)
    );
  }

  // ── The speakers on Volumio's pluginEndpoint ──
  try {
    self.commandRouter.addPluginRestEndpoint({
      endpoint: ZONES_ENDPOINT,
      type: 'user_interface',
      name: 'litgui',
      method: 'zonesEndpoint'
    });
  } catch (e) {
    self.logger.warn('[LitGUI] Zones endpoint setup failed: ' + (e && e.message ? e.message : e));
  }

  // ── Home Assistant devices on Volumio's pluginEndpoint ──
  try {
    self.commandRouter.addPluginRestEndpoint({
      endpoint: HOME_ENDPOINT,
      type: 'user_interface',
      name: 'litgui',
      method: 'homeEndpoint'
    });
  } catch (e) {
    self.logger.warn('[LitGUI] Home endpoint setup failed: ' + (e && e.message ? e.message : e));
  }

  // ── Remote access (tunnel-service.js); Volumio doesn't wait for it ──
  self.tunnel.set(true).then(function (why) {
    self.tunnelOff = why !== '';
    if (why) self.logger.warn('[LitGUI] Remote access could not be started: ' + why);
  });

  // ── Path 2: registerThirdPartyUI (discovery / kiosk) ──────
  // Independent of Express; isolated for the same reason.
  try {
    var uiData = {
      uiPrettyName: 'LitGUI',
      uiName: 'litgui',
      uiPath: __dirname + '/ui'
    };
    self.commandRouter.registerThirdPartyUI(uiData);
    self.logger.info('[LitGUI] Third Party UI registered at /litgui/');
  } catch (e) {
    self.logger.warn(
      '[LitGUI] registerThirdPartyUI failed: ' + (e && e.message ? e.message : e)
    );
  }

  return libQ.resolve();
};

// The text of a file the tunnel service writes. That user could put anything in its place: a link, a
// pipe (opening one would wait) or an endless file. Only a regular file of at most 64 KB is read.
var SERVICE_FILE_MAX = 65536;
function readServiceFile(file) {
  var fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    if (!fs.fstatSync(fd).isFile()) throw new Error('not a regular file');
    var buf = Buffer.alloc(SERVICE_FILE_MAX + 1);
    var length = 0;
    var n;
    while (length < buf.length && (n = fs.readSync(fd, buf, length, buf.length - length, null)) > 0) length += n;
    if (length > SERVICE_FILE_MAX) throw new Error('too large');
    return buf.toString('utf8', 0, length);
  } finally {
    fs.closeSync(fd);
  }
}

// The fields of status.json (litgui-tunnel-wrapper.sh status_write) and their types.
var STATUS_FIELDS = {
  state: 'string', detail: 'string', deviceId: 'string', name: 'string', origin: 'string',
  claimed: 'boolean', unlinked: 'string'
};

// The tunnel service's status, or null without a usable one. Nothing else in the file is passed on.
ControllerLitGUI.prototype._readStatus = function () {
  try {
    var raw = JSON.parse(readServiceFile(this.statusFile));
    var status = {};
    Object.keys(STATUS_FIELDS).forEach(function (key) {
      var v = raw[key];
      if (typeof v === STATUS_FIELDS[key] && !(v.length > 512)) status[key] = v;
    });
    return status.state ? status : null;
  } catch (e) {
    return null;
  }
};

/**
 * The switch on LitGUI's settings page in Volumio: linking on for 10 minutes ({open: true}) or off
 * ({open: false}). The button says which, so an outdated page can't do the opposite.
 */
ControllerLitGUI.prototype.setLinking = function (data) {
  var self = this;
  var open = data && data.open;
  if (open === true && linking.waitsForCode(self._readStatus())) {
    self.linkWindow.open();
    self._tellEveryone('LINKING_NOW_ON');
  } else if (open === false) {
    try {
      self.linkWindow.close();
    } catch (e) {
      self.logger.warn('[LitGUI] Linking is off only until the next restart: ' + e.message);
    }
    self._tellEveryone('LINKING_NOW_OFF');
  }
  return self.commandRouter.getUIConfigOnPlugin('user_interface', 'litgui', {}).then(function (config) {
    self.commandRouter.broadcastMessage('pushUiConfig', config);
  });
};

// A short message on every open Volumio page, so linking never goes unnoticed. Linking doesn't depend on it.
ControllerLitGUI.prototype._tellEveryone = function (key, type) {
  try {
    this.commandRouter.broadcastToastMessage(type || 'success', 'LitGUI', this._text(key));
  } catch (e) {
    this.logger.warn('[LitGUI] Could not show a message: ' + (e && e.message));
  }
};

// After the page handed over a code: tell every page once the service reports the link. For an hour
// at most; only a code starts it, so a restart of a linked player says nothing.
ControllerLitGUI.prototype._announceLink = function () {
  var self = this;
  var end = Date.now() + 3600 * 1000;
  clearInterval(self.linkPoll);
  self.linkPoll = setInterval(function () {
    var status = self._readStatus();
    var linked = linking.isLinked(status);
    if (!linked && Date.now() < end) return;
    clearInterval(self.linkPoll);
    self.linkWindow.secondsLeft(status); // sees the link
    if (linked) self._tellEveryone('NOW_LINKED');
  }, self.linkPollMs);
  self.linkPoll.unref();
};

ControllerLitGUI.prototype._text = function (key) {
  try {
    return JSON.parse(fs.readFileSync(__dirname + '/i18n/strings_en.json', 'utf8'))[key] || key;
  } catch (e) {
    return key;
  }
};

// Why the page may not hand over a code now (the reply's "state"), or null. ONE status snapshot
// decides both "waiting for a code" and the API origin the running service has published. It must
// equal root's api-base: during an api-base change the old service can still say idle for
// the old origin, and its code must not be tagged for the new one ("transition"). A client may send
// the origin it displayed; a different one is "stale".
ControllerLitGUI.prototype._pairRefusal = function (status, shownOrigin) {
  if (!linking.waitsForCode(status)) return (status && status.state) || 'unavailable';
  if (this.linkWindow.secondsLeft(status) <= 0) return 'closed';
  var origin = readApiBase(this.apiBaseFile);
  if (!origin) return 'unavailable';
  if (status.origin !== origin) return 'transition';
  if (shownOrigin !== undefined && shownOrigin !== origin) return 'stale';
  return null;
};

// `text` is ours and holds nothing that came with a request.
function sendRemovePage(res, status, text, button) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).type('html').send('<!doctype html><html lang="en"><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1"><title>LitGUI: Remove PIN</title>' +
    '<style>body{margin:0;min-height:100vh;display:grid;place-content:center;box-sizing:border-box;padding:24px;background:#0c0b09;color:#e0e0e0;font:16px/1.5 system-ui,sans-serif}' +
    'main{max-width:340px;overflow-wrap:anywhere}h1{font-size:24px;margin:0}button{width:100%;padding:12px;border:0;border-radius:8px;background:#ef9f27;color:#111;font:inherit;font-weight:600;cursor:pointer}</style>' +
    '<main><h1>LitGUI</h1><p>' + text + '</p>' + (button ? '<form method="post" action="/remove-pin"><button>Remove PIN</button></form>' : '') + '</main></html>');
}

/**
 * Gives each file of the page a date that comes from its content. Our server and Volumio's :3000 both tell a browser by
 * size and date whether its copy is still good, and every release's zip carries the same date: a new file as long as the
 * old one was taken for the old one. (A hash in index.html's link wouldn't do: index.html itself would stay "the same".)
 */
function datePage(dir) {
  fs.readdirSync(dir).forEach(function (name) {
    var file = path.join(dir, name);
    var n = crypto.createHash('sha256').update(fs.readFileSync(file)).digest().readUInt32BE(0);
    var date = 1e9 + n % 7e8; // seconds: 2001 to 2023, never in the future
    fs.utimesSync(file, date, date);
  });
}

ControllerLitGUI.prototype._startExpress = function () {
  var self = this;
  if (self.expressServer) return; // as in onStart

  var port = self.port || DEFAULT_PORT;

  var uiDir = path.join(__dirname, 'ui');

  // Discovery file: written at every start so a reconfigured port is
  // always current. Served statically by BOTH origins — this Express
  // server and Volumio's :3000 serve the same ui dir — so a page on
  // either can learn the Express port.
  try {
    fs.writeFileSync(
      path.join(uiDir, 'cloud-config.json'),
      JSON.stringify({ port: port }) + '\n'
    );
  } catch (e) {
    self.logger.warn(
      '[LitGUI] Could not write cloud-config.json: ' + (e && e.message ? e.message : e)
    );
  }

  try {
    datePage(uiDir);
  } catch (e) {
    self.logger.warn('[LitGUI] Could not date the page: ' + (e && e.message ? e.message : e));
  }

  makePairKey().then(function (pairKey) {
    self.pairKey = pairKey;
  }, function (err) {
    self.logger.warn('[LitGUI] No key for pairing codes: ' + err.message);
  });

  var app = express();

  // No other page may show this one in a frame: a framed page takes the
  // user's clicks and typing without them seeing what they act on. The copy
  // Volumio's :3000 serves can't carry these headers; there the panel
  // itself refuses to pair in a frame (settings-panel.js).
  app.use(function (req, res, next) {
    res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
    res.setHeader('X-Frame-Options', 'DENY');
    next();
  });

  // Serve static assets (index.html, litgui-panel.js, favicon.svg).
  app.use(express.static(uiDir));

  // Host allowlist on ALL /api routes (pair, cloud, unpair),
  // mounted ahead of body parsing and CORS so a rebinding request is
  // refused before either runs.
  app.use('/api', function (req, res, next) {
    if (hostAllowed(req.headers.host)) return next();
    res.status(403).json({ error: 'forbidden host' });
  });

  // CORS for the /api routes. The same ui dir is also served by Volumio
  // (:3000, and port 80 redirected to it), so a page from there must be
  // able to call these routes cross-origin -- whether the machine was
  // reached by IP or mDNS name. An Origin is accepted, and reflected
  // (never '*'), only when it is Volumio's page or this one, on the host
  // this request was addressed to; any other is refused before its body is
  // read: another service on this machine is not the player's page. No
  // Origin: not a browser, or this page's own GET.
  app.use('/api', function (req, res, next) {
    var origin = req.headers.origin;
    if (!origin) return next();

    var allowed = false;
    try {
      var url = new URL(origin);
      allowed = url.origin === origin && url.protocol === 'http:' &&
        ['', '3000', String(port)].indexOf(url.port) >= 0 &&
        parseAuthority(url.host) === parseAuthority(req.headers.host);
    } catch (e) {
      allowed = false;
    }
    if (!allowed) return res.status(403).json({ error: 'forbidden origin' });

    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return res.status(204).end();
    next();
  });

  // Parse JSON request bodies for the cloud API routes below. Mounted
  // before the routes (which read req.body) and before the SPA fallback.
  // Bodies are small (pair codes, taps); 4 KiB bounds /api/tap like the server's cap.
  app.use(express.json({ limit: '4kb' }));

  // Cloud routes. Registered ahead of the SPA fallback so GET
  // routes return JSON instead of index.html. pair and cloud are
  // implemented against the litgui-tunnel service (pairing code goes
  // into its drop-box file, status comes from its status file); unpair
  // is deliberately cloud-side — see its comment below.

  // Accept a pairing code and hand it to the tunnel service by writing
  // the drop-box file. Gated on the service's advertised state: only
  // "idle" and "error" mean it is waiting for a code. Anything else —
  // mid-claim, running, revoked, or "unavailable" (status file missing
  // or unreadable, i.e. the service isn't running to consume a code) —
  // is a 409. ("unsupported" -- no pinned cloudflared for this
  // architecture -- is therefore refused too.)
  app.post('/api/pair', function (req, res, next) {
    // JSON only. A cross-site form or text/plain "simple"
    // request can't send application/json without a CORS preflight.
    // The declared header itself is checked (req.is() returns null for
    // a bodiless request), so an empty JSON POST reaches the 400 below.
    var mediaType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (mediaType !== 'application/json') {
      return res.status(415).json({ error: 'content-type must be application/json' });
    }
    var refuse = function (state) {
      res.status(409).json({ error: 'pairing unavailable', state: state });
    };
    var body = req.body || {};
    var refused = self._pairRefusal(self._readStatus(), body.origin) || (self.pairKey ? null : 'starting');
    if (refused) return refuse(refused);
    if (typeof body.sealed !== 'string' || body.sealed.length !== SEALED_LENGTH) {
      return res.status(400).json({ error: 'invalid code' });
    }
    var now = process.uptime();
    self.pairOpened = self.pairOpened.filter(function (at) { return at > now - 60; });
    if (self.pairOpening || self.pairOpened.length >= OPENED_PER_MINUTE) return refuse('busy');
    self.pairOpened.push(now);
    self.pairOpening = true;

    self.pairKey.open(body.sealed).then(function (raw) {
      self.pairOpening = false;
      var code = String(raw || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      if (!code || code.length > 32) {
        return res.status(400).json({ error: 'invalid code' });
      }
      // The drop is tagged from the snapshot that allowed it.
      var status = self._readStatus();
      var refused = self._pairRefusal(status, body.origin);
      if (refused) return refuse(refused);
      try {
        writePairCode(self.pairDir, status.origin, code);
      } catch (e) {
        // The service takes a queued code within seconds; the first one stands.
        if (e && e.code === 'EEXIST') return refuse('queued');
        // Never the exception text: a symlink error quotes the link's target, which is the code.
        self.logger.warn('[LitGUI] Could not write pairing code (' + ((e && e.code) || 'unknown error') + ')');
        return res.status(500).json({ error: 'could not write pairing code' });
      }
      self._announceLink();
      res.status(200).json({ accepted: true });
    }).catch(next);
  });

  // A player tap from the LAN page (same handler as the pluginEndpoint path).
  // JSON only, like /api/pair (a cross-site form can't send it without a preflight); the Host
  // allowlist and the same-host CORS rule above apply.
  app.post('/api/tap', function (req, res) {
    var mediaType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (mediaType !== 'application/json') {
      return res.status(415).json({ error: 'content-type must be application/json' });
    }
    self.taps.handle(req.body).then(function (r) {
      res.status(r.status).json(r.body);
    }, function () {
      res.status(500).json({ error: 'tap failed' });
    });
  });

  // Zones and the Home Assistant devices: only on Volumio 4 (Node 20), until they have been tried on a real Volumio 3
  // (Node 14). Such a player can still be the other room of a Volumio 4 player: that needs nothing from LitGUI there.
  var volumio4 = Number(String(self.nodeVersion).split('.')[0]) >= 20;
  // Volumio's answer isn't needed (the speakers' own state shows what happened), but if it is a promise that fails,
  // nobody else catches it, and that could end Volumio.
  function quiet(answer) {
    if (answer && typeof answer.then === 'function') {
      answer.then(null, function (e) { self.logger.warn('[LitGUI] Audio output: ' + (e && e.message ? e.message : e)); });
    }
  }
  if (!volumio4) self.logger.info('[LitGUI] Zones and Home Assistant devices need Volumio 4.');

  // The other Volumio players at home and the speakers, for this player's own page (zones.js). Only here: LitGUI's tunnel
  // ends at Volumio's port 3000, not at this one. (Whoever controls the Cloudflare account could change that.) From away
  // there is zonesEndpoint(), with less. JSON only, like /api/pair.
  // Without it, and in spite of any fault in it, the rest of LitGUI works.
  if (volumio4) try {
    self.zones = new (require('./zones.js').Zones)({
      devices: function () { return self.commandRouter.pluginManager.getPlugin('system_controller', 'volumiodiscovery').getDevices(); },
      speakers: {
        outputs: function () { return self.commandRouter.getAudioOutputs(); },
        enable: function (d) { quiet(self.commandRouter.enableAudioOutput(d)); },
        disable: function (d) { quiet(self.commandRouter.disableAudioOutput(d)); },
        volume: function (d) { quiet(self.commandRouter.setAudioOutputVolume(d)); },
        account: function () { return self.commandRouter.getMyVolumioStatus(); },
        state: function () { return self.commandRouter.volumioGetState(); }
      },
      changed: function () { self.commandRouter.broadcastMessage('pushLitguiZones', {}); },
      awayRoute: new (require('./away-route.js').AwayRoute)({
        link: function () { return { apiBase: readApiBase(self.apiBaseFile), deviceId: (self._readStatus() || {}).deviceId }; },
        changed: function () { self.commandRouter.broadcastMessage('pushLitguiZones', {}); }
      }),
      cast: new (require('./cast.js').Cast)({ log: function (m) { self.logger.warn('[LitGUI] ' + m); } }),
      keepFile: self.keptQueuesFile,
      awayFile: self.zonesAwayFile,
      log: function (m) { self.logger.warn('[LitGUI] ' + m); }
    });
  } catch (e) {
    self.logger.warn('[LitGUI] Zones are off: ' + (e && e.message ? e.message : e));
  }
  var zones = self.zones;
  if (zones) {
    app.post('/api/zones', function (req, res) {
      var mediaType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (mediaType !== 'application/json') {
        return res.status(415).json({ error: 'content-type must be application/json' });
      }
      zones.handle(req.body).then(function (r) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(r.status).json(r.body);
      }, function () {
        res.status(500).json({ error: 'zones failed' });
      });
    });
  }

  // Home Assistant devices for this player's own page (home-link.js). Only here: LitGUI's tunnel ends
  // at Volumio's port 3000, not at this one. (Whoever controls the Cloudflare account could change that.) From away there
  // is HOME_ENDPOINT, with less. JSON only, like /api/pair.
  // Without it, and in spite of any fault in it, the rest of LitGUI works.
  if (volumio4) try {
    self.homeSigned = new (require('./home-sign.js').HomeSigned)({
      link: function () { return { apiBase: readApiBase(self.apiBaseFile), deviceId: (self._readStatus() || {}).deviceId }; },
      log: function (m) { self.logger.warn('[LitGUI] ' + m); }
    });
    self.home = require('./home-link.js').create({
      keyFile: self.homeKeyFile,
      log: function (m) { self.logger.warn('[LitGUI] ' + m); }
    });
  } catch (e) {
    self.logger.warn('[LitGUI] Home Assistant devices are off: ' + (e && e.message ? e.message : e));
  }
  var home = self.home;
  if (home) {
    app.post('/api/home', function (req, res) {
      var mediaType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (mediaType !== 'application/json') {
        return res.status(415).json({ error: 'content-type must be application/json' });
      }
      home.handle(req.body).then(function (r) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(r.status).json(r.body);
      }, function () {
        res.status(500).json({ error: 'home failed' });
      });
    });
  }

  // The PIN before LitGUI's page (page-pin.js), for the page at home. Only the page asks, and only when this says so:
  // without it, and with any fault in it, LitGUI opens as ever.
  if (volumio4) try {
    var pagePin = require('./page-pin.js');
    self.pin = new pagePin.PagePin({
      file: self.pinFile,
      key: function () { return self.pairKey; },
      log: function (m) { self.logger.warn('[LitGUI] ' + m); }
    });
    aiAtHome(self, app, pagePin.ownScreen);
    app.post('/api/pin', function (req, res) {
      self.pin.handle(req.body, pagePin.ownScreen(req.socket)).then(function (r) {
        r.body.address = self._removeAddress(req, port); // to keep, for a forgotten one
        res.setHeader('Cache-Control', 'no-store');
        res.status(r.status).json(r.body);
      }).catch(function () {
        res.status(500).json({ error: 'failed' });
      });
    });
  } catch (e) {
    self.logger.warn('[LitGUI] There is no PIN: ' + (e && e.message ? e.message : e));
  }

  // The way back for a forgotten PIN, for everybody at home: a page of its own, without LitGUI's bundle, on this port,
  // where the tunnel doesn't lead and Volumio's active interface doesn't matter. Opening it changes nothing; its button
  // is a form, and only this page may send it.
  app.get('/remove-pin', function (req, res) {
    if (!hostAllowed(req.headers.host)) {
      var address = self._removeAddress(req, port);
      return sendRemovePage(res, 403, 'Open this page at the player\'s IP address' + (address ? ': http://' + address : '.'));
    }
    if (!self.pin || !self.pin.read()) return sendRemovePage(res, 200, 'This player has no PIN. LitGUI opens without one.');
    sendRemovePage(res, 200, 'Everyone can then open LitGUI again. You can set a new PIN in LitGUI, under Settings.', true);
  });
  app.post('/remove-pin', function (req, res) {
    if (!hostAllowed(req.headers.host) || req.headers.origin !== 'http://' + req.headers.host) {
      return sendRemovePage(res, 403, 'The PIN was not removed. Open this page again and press the button there.');
    }
    try {
      if (self.pin) self.pin.remove();
    } catch (e) {
      self.logger.warn('[LitGUI] The PIN could not be removed: ' + (e && e.code));
      return sendRemovePage(res, 500, 'The PIN could not be removed. Restart the player and try again.');
    }
    sendRemovePage(res, 200, 'The PIN is removed. You can set a new one in LitGUI, under Settings.');
  });

  app.get('/api/version', function (req, res) {
    res.json({ version: VERSION });
  });

  // Report cloud/tunnel status: the service's status file, plus
  // `apiBase`. Absent, unreadable or not a JSON object is itself a state
  // ("unavailable"), not an error — this route never 404s or 500s, so
  // the UI can always render something.
  app.get('/api/cloud', function (req, res) {
    var status = self._readStatus();
    if (!status) {
      status = {
        state: 'unavailable',
        detail: 'cloud service not running',
        deviceId: ''
      };
    } else {
      // The UI's dashboard link comes from root's api-base
      // (root-owned 0644 in root-owned /etc/litgui-tunnel, the file
      // /api/pair already reads), never from the service-writable status
      // file: a compromised tunnel service must not choose where the LAN
      // page sends the user. Always set here, so a status file's own
      // `apiBase` never passes through; null when root's file is missing
      // or not an https origin.
      status.apiBase = readApiBase(self.apiBaseFile);
      // Whether the page may take a pairing code now, and the key to encrypt it to.
      status.linkOpen = self.linkWindow.secondsLeft(status) > 0 && linking.waitsForCode(status);
      status.pairKey = self.pairKey ? self.pairKey.modulus : null;
      // LitGUI's server gives this player its AI keys: without them the page doesn't lead to AI playlists.
      try { status.ai = self.ai.isReady(); } catch (e) { status.ai = false; }
      delete status.unlinked; // for linkOpen only
    }
    res.status(200).json(status);
  });

  // The page has led to the dashboard to remove this player: the service then asks LitGUI's server a few times earlier
  // whether the link still stands, instead of every 14 minutes. It takes this once in 15 minutes and only asks: nothing
  // here can end the link. The file is only the sign for that, with nothing in it.
  app.post('/api/recheck', function (req, res) {
    var mediaType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (mediaType !== 'application/json') {
      return res.status(415).json({ error: 'content-type must be application/json' });
    }
    if (!linking.isLinked(self._readStatus())) return res.status(409).json({ error: 'not linked' });
    try {
      fs.closeSync(fs.openSync(path.join(self.pairDir, 'recheck'), 'wx', 0o660));
    } catch (e) {
      if (!e || e.code !== 'EEXIST') {
        self.logger.warn('[LitGUI] The service could not be asked to check the link: ' + ((e && e.code) || 'unknown error'));
        return res.status(500).json({ error: 'could not ask' });
      }
    }
    res.status(202).json({ accepted: true });
  });

  // Unpair is a cloud-side revoke, not a device endpoint — this 501 is
  // deliberate, not unfinished.
  app.post('/api/unpair', function (req, res) {
    res.status(501).json({
      error: 'unpair is a cloud-side revoke, not a device endpoint'
    });
  });

  // SPA fallback: any GET that didn't match a static file returns
  // index.html so client-side routes (e.g. /playback) resolve. Using a
  // middleware (not app.get('*')) avoids path-pattern parsing quirks.
  app.use(function (req, res, next) {
    if (req.method !== 'GET') return next();
    res.sendFile(path.join(uiDir, 'index.html'));
  });

  self.expressApp = app;
  self.expressServer = app.listen(port, function () {
    self.logger.info('[LitGUI] Express serving UI on port ' + port);
  });

  // Home Assistant's connection. The checks on /api above are for requests and don't see it: it has its own.
  if (home) self.expressServer.on('upgrade', function (req, socket, head) { home.upgrade(req, socket, head); });

  self.expressServer.on('error', function (err) {
    self.logger.warn(
      '[LitGUI] Express server error: ' + (err && err.message ? err.message : err)
    );
  });
};

ControllerLitGUI.prototype.onStop = function () {
  var self = this;

  // First, whatever happens below. Not waited for: Volumio writes "off" only after this has resolved, over an "on" that
  // came meanwhile.
  self.tunnel.set(false).then(function (why) {
    if (!why) return;
    self.logger.warn('[LitGUI] Remote access could not be switched off: ' + why);
    self._tellEveryone('TUNNEL_STILL_ON', 'error');
  });

  clearInterval(self.linkPoll);

  if (self.songStartEnd) self.songStartEnd(); // (the one put on last first)
  self.songStartEnd = null;
  if (self.radioEnd) self.radioEnd();
  self.radioEnd = null;
  if (self.songStopEnd) self.songStopEnd();
  self.songStopEnd = null;
  if (self.othersEnd) self.othersEnd();
  self.othersEnd = null;
  if (self.starts) self.starts.end();
  self.starts = null;
  if (self.songShownEnd) self.songShownEnd();
  self.songShownEnd = null;
  if (self.queueEnd) self.queueEnd();
  self.queueEnd = null;

  try {
    if (self.home) self.home.stop(); // an open connection would keep the port
  } catch (e) {
    // ignore
  }
  self.home = null;

  // Close the Express server so the port is freed and the plugin can be
  // cleanly restarted. Guarded — onStop must resolve even if Express
  // never started.
  try {
    if (self.expressServer) {
      self.expressServer.close();
      self.expressServer = null;
      self.expressApp = null;
      self.logger.info('[LitGUI] Express server stopped');
    }
  } catch (e) {
    self.logger.warn(
      '[LitGUI] Error stopping Express server: ' + (e && e.message ? e.message : e)
    );
  }

  if (self.zones) self.zones.stop();
  self.zones = null;

  try {
    if (self.commandRouter.removePluginRestEndpoint) self.commandRouter.removePluginRestEndpoint({ endpoint: TAP_ENDPOINT });
  } catch (e) {
    // ignore
  }
  try {
    if (self.commandRouter.removePluginRestEndpoint) self.commandRouter.removePluginRestEndpoint({ endpoint: AI_ENDPOINT });
  } catch (e) {
    // ignore
  }
  try {
    if (self.commandRouter.removePluginRestEndpoint) self.commandRouter.removePluginRestEndpoint({ endpoint: ZONES_ENDPOINT });
  } catch (e) {
    // ignore
  }
  try {
    if (self.commandRouter.removePluginRestEndpoint) self.commandRouter.removePluginRestEndpoint({ endpoint: HOME_ENDPOINT });
  } catch (e) {
    // ignore
  }
  try {
    self.ai.stop();
  } catch (e) {
    // ignore
  }

  // Volumio exposes no deregister API for Third Party UIs in the public
  // commandRouter surface. The user's UI selection persists; disabling
  // or uninstalling the plugin makes the UI files unavailable but the
  // setting stays pointed at LitGUI until they switch back.
  this.logger.info('[LitGUI] Plugin stopped');

  return libQ.resolve();
};

ControllerLitGUI.prototype.getConfigurationFiles = function () {
  return ['config.json'];
};

// ── Settings page (cog) ──────────────────────────────────────────
// Volumio calls getUIConfig when the user opens the plugin's settings.
// We load the static UIConfig.json shell (via i18nJson for transl/label
// resolution) then inject ONE "Open LitGUI" button per usable network
// interface. Each button is an absolute http://<ip>:<port> openUrl,
// because the settings page is served by Volumio on :3000 — a relative
// URL cannot reach the plugin's own Express port, and Node cannot know
// which interface the browser used, so we list them all and let the user
// pick the address matching their network.
ControllerLitGUI.prototype.getUIConfig = function () {
  var self = this;
  var defer = libQ.defer();
  var lang_code = self.commandRouter.sharedVars.get('language_code');

  self.commandRouter.i18nJson(
    __dirname + '/i18n/strings_' + lang_code + '.json',
    __dirname + '/i18n/strings_en.json',
    __dirname + '/UIConfig.json'
  )
    .then(function (uiconf) {
      var port = self.port || DEFAULT_PORT;
      var ips = self._getUsableIPv4s();
      var labelBase = 'Open LitGUI';
      try {
        var s = JSON.parse(fs.readFileSync(__dirname + '/i18n/strings_en.json', 'utf8'));
        if (s && s.OPEN_BUTTON_LABEL) labelBase = s.OPEN_BUTTON_LABEL;
      } catch (e) { /* fall back to default label */ }

      var content = [];
      if (ips.length === 0) {
        // No usable interface detected — show a non-clickable hint instead
        // of a broken button.
        content.push({
          id: 'open_none',
          element: 'button',
          label: labelBase,
          description: self._text('OPEN_NO_ADDRESS').replace('%d', port),
          onClick: { type: 'openUrl', url: 'http://127.0.0.1:' + port }
        });
      } else {
        ips.forEach(function (nic, i) {
          content.push({
            id: 'open_' + i,
            element: 'button',
            label: labelBase,
            description: nic.iface + ' — ' + nic.address + ':' + port,
            onClick: { type: 'openUrl', url: 'http://' + nic.address + ':' + port }
          });
        });
      }

      content.push({
        id: 'standard',
        element: 'button',
        label: self._text('STANDARD_LABEL'),
        description: self._text('STANDARD_DESC'),
        onClick: { type: 'plugin', endpoint: 'user_interface/litgui', method: 'makeStandard', data: {} }
      });
      uiconf.sections[0].content = content;
      self._fillLinkingSection(uiconf.sections[1]);
      defer.resolve(uiconf);
    })
    .fail(function (e) {
      self.logger.error('[LitGUI] getUIConfig failed: ' + (e && e.message ? e.message : e));
      defer.reject(new Error());
    });

  return defer.promise;
};

// Volumio opens with LitGUI from now on, as when it is chosen under Settings, Appearance: Volumio says so and loads
// its pages again.
ControllerLitGUI.prototype.makeStandard = function () {
  this.commandRouter.executeOnPlugin('miscellanea', 'appearance', 'setVolumio3UI', { volumio3_ui: { value: 'litgui' } });
  return libQ.resolve();
};

// The switch, with what it is now; no switch while the service isn't waiting for a code.
ControllerLitGUI.prototype._fillLinkingSection = function (section) {
  var status = this._readStatus();
  if (!status && this.tunnelOff) {
    section.description = this._text('TUNNEL_NOT_STARTED');
    return;
  }
  if (!linking.waitsForCode(status)) {
    var needsV4 = status && status.state === 'unsupported' && status.detail === 'needs Volumio 4'; // the wrapper's detail
    section.description = this._text(linking.isLinked(status) ? 'LINKING_LINKED' : needsV4 ? 'LINKING_NEEDS_V4' : 'LINKING_NOT_NOW');
    return;
  }
  var minutes = Math.ceil(this.linkWindow.secondsLeft(status) / 60);
  section.content = [{
    id: 'linking',
    element: 'button',
    label: this._text(minutes > 0 ? 'LINKING_TURN_OFF' : 'LINKING_TURN_ON'),
    description: minutes > 0 ? this._text('LINKING_IS_ON').replace('%d', minutes) : this._text('LINKING_IS_OFF'),
    onClick: { type: 'plugin', endpoint: 'user_interface/litgui', method: 'setLinking', data: { open: minutes <= 0 } }
  }];
};

// Where a forgotten PIN is removed, "host:port/remove-pin": the host this browser reached the player with, else (on the
// player itself, or at a name that hostAllowed refuses) its first IPv4 address. "" without either.
ControllerLitGUI.prototype._removeAddress = function (req, port) {
  var host = hostAllowed(req.headers.host) ? parseAuthority(req.headers.host) : '';
  if (/^(localhost$|127\.|0\.|::1?$|::ffff:(127\.|7f))/.test(host)) host = '';
  if (!host) host = (this._getUsableIPv4s()[0] || {}).address;
  if (!host) return '';
  return (net.isIPv6(host) ? '[' + host + ']' : host) + ':' + port + '/remove-pin';
};

// Return usable non-internal IPv4 interfaces as {iface, address}.
// Skips loopback/internal and common virtual ranges (docker/veth/bridge)
// so the buttons point at real LAN addresses.
ControllerLitGUI.prototype._getUsableIPv4s = function () {
  var out = [];
  var ifaces = {};
  try { ifaces = os.networkInterfaces() || {}; } catch (e) { return out; }

  Object.keys(ifaces).forEach(function (name) {
    // Skip obvious virtual interfaces by name.
    if (/^(lo|docker|veth|br-|virbr|tun|tap)/i.test(name)) return;
    (ifaces[name] || []).forEach(function (addr) {
      if (!addr || addr.internal) return;
      var fam = addr.family;
      if (fam !== 'IPv4' && fam !== 4) return;
      // Skip docker's default 172.17/16 bridge range.
      if (/^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(addr.address)) return;
      out.push({ iface: name, address: addr.address });
    });
  });
  return out;
};

// -------------------------------------------------------------
// Cloud-state persistence (opaque): read/write/delete a JSON blob with no
// field assumptions. In the plugin's folder, so it resets on reinstall.
// Nothing calls these.
var CLOUD_STATE_PATH = path.join(__dirname, 'cloud-state.json');

function readCloudState() {
  try {
    return JSON.parse(fs.readFileSync(CLOUD_STATE_PATH, 'utf8'));
  } catch (e) {
    return null;
  }
}

function writeCloudState(state) {
  fs.writeFileSync(CLOUD_STATE_PATH, JSON.stringify(state, null, 2));
}

function deleteCloudState() {
  try {
    fs.unlinkSync(CLOUD_STATE_PATH);
  } catch (e) {}
}

'use strict';

/** `after` runs behind every call of `owner[name]`, which stays the owner's own; it gets what `before` gave, and the answer. Returns what ends that. */
function follow(owner, name, after, before) {
  var stock = owner[name];
  var ours = function () {
    var was;
    try {
      if (after && before) was = before(arguments);
    } catch (e) {
      // Volumio's own call comes all the same, below: once, whatever happens to ours
    }
    var answer = stock.apply(this, arguments);
    try {
      if (after) after(arguments, was, answer);
    } catch (e) {
      // Volumio's own answer stays
    }
    return answer;
  };
  owner[name] = ours;
  return function () {
    after = null; // (another plugin's wrapper around ours keeps calling it)
    if (owner[name] === ours) owner[name] = stock;
  };
}

var WAIT_MS = 500; // the second report comes within a few ms, when it comes

/** The queue's song that plays by MPD's word, or null. */
function playing(sm) {
  // A volatile source (AirPlay, Spotify Connect) and a UPnP sender say themselves what they play.
  if (sm.currentStatus !== 'play' || sm.isVolatile || sm.isUpnp) return null;
  var track = sm.getTrack(sm.currentPosition);
  return track && (sm.consumeUpdateService || track.service) === 'mpd' ? track : null;
}

/**
 * Volumio can miss that a song has started. Its mpd plugin hands each report of MPD to statemachine.js syncState(). On
 * top of a "stop", as between two songs, the first "play" only sets currentStatus and returns: nothing is sent to anyone,
 * and for a streaming service the state stays the one of the song before (consumeState). It relies on a second report.
 * When MPD gives only one, the music plays and every interface says "stopped", or goes back to the old song, until the
 * next one starts (4.119, 4.267). Whoever started the song: a tap, Volumio's own page, the end of the song before.
 *
 * So a "play" that came on top of a "stop" is followed by the missing second report, once: the mpd plugin reads MPD's state
 * again (`status`, `playlistinfo`) and hands it over, if MPD says that it plays and hasn't reported again by itself. On top
 * of a "play" that is news about the current song. No playback command is given, and the queue stays as it is.
 *
 *   sm: Volumio's state machine; mpd(): its mpd plugin; log(msg); waitMs (tests)
 * Returns what ends it, or null: a Volumio that keeps this in another way is left as it is.
 */
function tellStart(sm, mpd, log, waitMs) {
  if (!sm || typeof sm.syncState !== 'function' || typeof sm.setConsumeUpdateService !== 'function' || !('consumeIgnoreMetadata' in sm)) return null;
  var timer = null; // of the one start that is looked at
  var again = function (track) {
    var mine = timer;
    // Stopped, paused, another song or source, a report of MPD's own, LitGUI switched off: then it isn't due any more.
    var isDue = function () { return timer === mine && playing(sm) === track; };
    var failed = function (e) { log('[LitGUI] MPD\'s state could not be read: ' + (e && e.message ? e.message : e)); };
    try { // (in a timer: what is thrown here would end Volumio)
      if (!isDue()) return;
      var plugin = mpd();
      plugin.getState().then(function (state) {
        if (!isDue() || state.status !== 'play') return; // (a "stop" handed over would be the next song)
        log('[LitGUI] Volumio missed that a song had started: MPD\'s state is handed over again');
        plugin.pushState(state);
      }).then(null, failed);
    } catch (e) {
      failed(e);
    }
  };
  var end = follow(sm, 'syncState', function (args, was) {
    if (args[1] !== 'mpd') return;
    clearTimeout(timer);
    timer = null;
    var track = was === 'stop' ? playing(sm) : null;
    if (!track) return;
    timer = setTimeout(function () { again(track); }, waitMs || WAIT_MS);
    timer.unref();
  }, function () { return sm.currentStatus; });
  return function () {
    end();
    clearTimeout(timer);
    timer = null;
  };
}

/**
 * A radio station goes on after a pause, and Volumio stays on "pause". Its play() ends the following of mpd
 * (setConsumeUpdateService(undefined)); the webradio plugin starts it again when a station starts, but not in its resume().
 * So syncState() drops MPD's "play" as one of another service (4.119, 4.267). The following is started here, as the
 * webradio plugin does at the start, and the same report handed over once more: Volumio then takes it as from pause to play.
 * No playback command is given.
 *
 * It is due only when Volumio itself has just been told to play (its timer runs, a pause ends that), and MPD plays the
 * same stream as before the pause.
 */
function tellRadio(sm, log) {
  if (!sm || typeof sm.syncState !== 'function' || typeof sm.setConsumeUpdateService !== 'function' || !('consumeIgnoreMetadata' in sm)) return null;
  return follow(sm, 'syncState', function (args) {
    var report = args[0];
    if (args[1] !== 'mpd' || report.status !== 'play' || sm.currentStatus !== 'pause' || sm.runPlaybackTimer !== true) return;
    if (sm.isVolatile || sm.isUpnp || sm.consumeUpdateService !== undefined) return;
    var track = sm.getTrack(sm.currentPosition);
    if (!track || track.service !== 'webradio' || !sm.consumeState || !report.uri || sm.consumeState.uri !== report.uri) return;
    log('[LitGUI] Volumio missed that the radio goes on: MPD\'s state is handed over again');
    sm.setConsumeUpdateService('mpd');
    sm.syncState(report, 'mpd');
  });
}

/**
 * After Stop, Volumio 4.119 says "play" or "pause" again for a streaming song: its stop() leaves the copy it shows for one
 * (consumeState) as it was, and that comes back with MPD's next report. Volumio 4.267 sets the copy to "stop" at the end of
 * stop(); this does the same. It is only what is shown.
 */
function tellStop(sm) {
  if (!sm || typeof sm.stop !== 'function' || typeof sm.setConsumeUpdateService !== 'function' || !('consumeIgnoreMetadata' in sm)) return null;
  return follow(sm, 'stop', function (args, was) {
    if ((was === 'play' || was === 'pause') && sm.currentStatus === 'stop' && !sm.isVolatile && sm.consumeState) sm.consumeState.status = 'stop';
  }, function () { return sm.currentStatus; });
}

/** What Volumio's services write to its log when they get no stream for a song (journal of 2026-12-30: TIDAL, 401). */
var REFUSED = /stream url|failed to get stream/i;
var RETRY_MS = 1000; // they may try once more, as TIDAL does with a new token
var LATE_MS = 2500; // the line may be about the song before, whose start was still open
var SHOWN_MS = 7000; // a start is told as one for so long, as a tap waits at most (tap-command.js expireMs)
var PLAYS_MS = 1000; // Volumio's own "play" is out by then (tellStart: half a second)
var SETTLE_MS = 150; // MPD announces a start twice, nearly always: Volumio takes the second one after a pause for a new "play"

/**
 * A song that can't start: the service refuses the stream, or the file is gone. statemachine.js play() starts a song with the
 * service's clearAddPlayTrack(), or goes on with resume(), and doesn't look at what becomes of it (the same in 4.119 and
 * 4.267). So Volumio stays on "stop" at that song and says nothing, exactly as while a slow one loads. The difference: the
 * promise is rejected, or the service writes to Volumio's log that it got no stream. Time alone is never a reason. Such a line
 * doesn't say which song it is about. So it counts only for a streaming service, and only until that has the stream (it then
 * names the player to follow, setConsumeUpdateService()); later ones are about the next song, fetched ahead.
 *
 * Pause while a song starts: Volumio's pause() does nothing unless it is on "play" (the same in 4.119 and 4.267), so the song
 * would come all the same. Here the Pause is kept and given once the song plays: exactly once, since what Volumio sends to MPD
 * is a toggle. Any later play, song or skip ends that, also one from Volumio's own page.
 *
 * Volumio says "stop" while a song loads, also to the page: its button would turn to Play, and a tap meant as Pause would start
 * the music. So a start is told (onStarting), whoever made it, until it plays, is refused, stopped or paused, or for SHOWN_MS.
 *
 *   sm, logger: Volumio's own; plugin(name): its music service
 *   opts: onRefused(): such a song was found; onStarting(on); log(msg); router: Volumio's, for the plays, skips and stops of others;
 *         retryMs (tests: for RETRY_MS, the others in proportion)
 * Returns { count(): refused so far, isOpen(): a song was started and hasn't played yet, isOn(): Volumio still stands on the last refused one,
 * pause(isUnderWay, stock): stock() is Volumio's pause, isUnderWay() whether a tap may still bring a start; letPlay(), end() },
 * or null: a Volumio that keeps this in another way is left as it is.
 */
function watchStarts(sm, logger, plugin, opts) {
  if (!sm || typeof sm.syncState !== 'function' || typeof sm.setConsumeUpdateService !== 'function' || !('consumeIgnoreMetadata' in sm)) return null;
  if (typeof sm.startPlaybackTimer !== 'function' || typeof sm.getTrack !== 'function' || !logger || typeof logger.error !== 'function') return null;
  var router = opts.router;
  var ms = function (real) { return opts.retryMs ? real * opts.retryMs / RETRY_MS : real; };
  var start = null;    // the one under way: {track, timer, isFound: the service has the stream, isSecond: it replaced an open one}
  var refused = null;  // the last refused song
  var count = 0;
  var services = {};   // name -> {plugin, end}: whose starts are followed
  var kept = null;     // a Pause for the song that starts: {isUnderWay, stock, timer, track: the one refused meanwhile}
  var told = null;     // while a start is told: the timer that ends it
  var chosenUntil = -Infinity; // a song of the queue was chosen and Volumio still stops the old one: its start is to come
  var playsSince = -Infinity; // when the last start was first seen to play
  var stands = function (track) { return !!track && sm.currentStatus !== 'play' && !sm.isVolatile && sm.getTrack(sm.currentPosition) === track; };
  var forget = function () {
    if (start) clearTimeout(start.timer);
    start = null;
  };
  var letPlay = function () {
    if (kept) clearTimeout(kept.timer);
    kept = null;
  };
  // (what a timer calls: an error nobody catches ends Volumio)
  var failed = function (e) {
    if (opts.log) opts.log('[LitGUI] At the start of a song: ' + (e && e.message ? e.message : e));
  };
  var tell = function (on, forMs) {
    var was = told;
    clearTimeout(told);
    told = null;
    if (on) {
      told = setTimeout(function () { tell(false); }, ms(forMs || SHOWN_MS));
      told.unref();
    }
    if (!opts.onStarting || (on ? forMs : !was)) return;
    try {
      opts.onStarting(on);
    } catch (e) {
      failed(e);
    }
  };
  /** Somebody wants music after the Pause. */
  var playOn = function () {
    var was = kept;
    letPlay();
    if (was && start) tell(true);
  };
  /** Volumio's next() or previous() from play: does another song come? (Until its start there is only a "stop".) */
  var comes = function (isPrev) {
    if (sm.currentStatus !== 'play' || sm.isVolatile || sm.isUpnp || !sm.playQueue || !Array.isArray(sm.playQueue.arrayQueue)) return false;
    return isPrev ? sm.currentPosition > 0 : sm.currentPosition < sm.playQueue.arrayQueue.length - 1 || !!sm.currentRepeat || !!sm.currentRandom;
  };
  /** The song plays: the kept Pause, a moment later. */
  var pauseSoon = function (inMs) {
    var k = kept;
    clearTimeout(k.timer);
    k.timer = setTimeout(function () {
      k.timer = null;
      if (kept !== k || sm.currentStatus !== 'play') return;
      letPlay();
      try {
        var answer = k.stock();
        if (answer && typeof answer.then === 'function') answer.then(null, failed);
      } catch (e) {
        failed(e);
      }
    }, inMs);
    k.timer.unref();
  };
  /** Another app's playback: Volumio starts nothing itself there. */
  var isForeign = function () {
    var by = sm.isConsume ? sm.consumeUpdateService : undefined;
    return !!sm.isVolatile || (by !== undefined && by !== 'mpd' && by !== 'webradio' && by !== 'upnp');
  };
  var fail = function (s, isSure) {
    if (start !== s) return;
    forget();
    if (!stands(s.track)) return; // it plays after all, or Volumio is somewhere else
    if (isSure) letPlay();
    else if (kept) kept.track = s.track; // (should the line have been about another song, this one still comes)
    refused = s.track;
    count++;
    tell(false);
    opts.onRefused();
  };
  var isChosen = function () { return Date.now() < chosenUntil; };
  var begin = function () {
    var isSecond = !!start && !start.isFound;
    forget();
    refused = null;
    if (kept && !kept.isUnderWay() && !isChosen()) letPlay(); // not the start it was for
    chosenUntil = -Infinity;
    start = { track: sm.getTrack(sm.currentPosition), timer: null, isFound: false, isSecond: isSecond };
    if (!kept) tell(true);
    return start;
  };
  var watch = function (owner, name) {
    return typeof owner[name] !== 'function' ? function () {} : follow(owner, name, function (args, s, answer) {
      if (answer && typeof answer.then === 'function') answer.then(null, function () { fail(s, true); });
    }, begin);
  };
  var ends = [
    // Volumio calls this right before the service: its plugin may be another one since (an update).
    follow(sm, 'startPlaybackTimer', function () {
      var track = sm.getTrack(sm.currentPosition);
      var p = track && plugin(track.service);
      var known = track && services[track.service];
      if (!p || (known && known.plugin === p)) return;
      if (known) known.end();
      var both = [watch(p, 'clearAddPlayTrack'), watch(p, 'resume')];
      services[track.service] = { plugin: p, end: function () { both.forEach(function (end) { end(); }); } };
    }),
    // It plays: what the service writes from here on is about the next song, which it fetches ahead.
    follow(sm, 'syncState', function () {
      if (sm.currentStatus !== 'play') return;
      var s = start;
      forget();
      if (s) playsSince = Date.now();
      if (told && (s || sm.isVolatile)) tell(true, PLAYS_MS);
      if (!kept || kept.timer) return;
      var track = s ? s.track : kept.track;
      if (isForeign() ? kept.isUnderWay() : track && sm.getTrack(sm.currentPosition) === track) pauseSoon(SETTLE_MS);
    }),
    follow(sm, 'setConsumeUpdateService', function (args) {
      if (!start || args[0] === undefined) return;
      clearTimeout(start.timer);
      start.isFound = true;
    }),
    // A song that somebody chose. (Volumio's own way on, after a skip or at a song's end, is play() without one.)
    follow(sm, 'play', function () {}, function (args) { if (args[0] !== undefined) playOn(); }),
    follow(logger, 'error', function (args) {
      if (!start || start.isFound || !start.track || start.track.service === 'mpd' || start.track.service === 'webradio') return;
      if (!REFUSED.test(String(args[0]))) return;
      var s = start;
      clearTimeout(s.timer);
      s.timer = setTimeout(function () { fail(s, false); }, ms(s.isSecond ? LATE_MS : RETRY_MS));
      s.timer.unref();
    })
  ];
  if (router) {
    var before = function (name, act) {
      if (typeof router[name] === 'function') ends.push(follow(router, name, function () {}, act));
    };
    var skips = function (isPrev) {
      return function () {
        playOn();
        if (comes(isPrev)) tell(true);
      };
    };
    var ended = function () { tell(false); };
    before('volumioPlay', function (args) {
      playOn();
      // A song of the queue, as from its list: Volumio stops first, and says so, before that one starts.
      if (args[0] === undefined || sm.isVolatile || sm.isUpnp || !sm.getTrack(args[0])) return;
      chosenUntil = Date.now() + ms(SHOWN_MS);
      tell(true);
    });
    before('volumioVolatilePlay', playOn);
    before('volumioToggle', function () { if (sm.currentStatus === 'play') ended(); else playOn(); });
    before('volumioNext', skips(false));
    before('volumioPrevious', skips(true));
    before('volumioPause', ended);
    before('volumioStop', ended);
  }
  return {
    pause: function (isUnderWay, stock) {
      letPlay();
      tell(false);
      var k = { isUnderWay: isUnderWay, stock: stock, timer: null, track: null };
      var ago = Date.now() - playsSince;
      if (sm.currentStatus === 'play' && ago >= 0 && ago < SETTLE_MS) {
        kept = k;
        pauseSoon(SETTLE_MS - ago);
        return undefined;
      }
      if (start || isUnderWay() || isChosen()) kept = k;
      return stock();
    },
    letPlay: playOn,
    count: function () { return count; },
    isOpen: function () { return !!start; },
    isOn: function () { return !!refused && stands(refused); },
    end: function () {
      ends.forEach(function (end) { end(); });
      Object.keys(services).forEach(function (name) { services[name].end(); });
      forget();
      letPlay();
      tell(false);
      refused = null;
    }
  };
}

/**
 * What is asked of Volumio by others than LitGUI's taps: its own page and app, REST, another plugin. They all come through
 * Volumio's router; its next() and play() stop the old song without it. `isOwn()`: this call is a tap's.
 * on: ends() before a Stop or Pause, starts() before anything that makes music. Returns what ends it.
 */
function followOthers(router, sm, isOwn, on) {
  var ends = [];
  var before = function (name, act) {
    if (router && typeof router[name] === 'function') ends.push(follow(router, name, function () {}, function () { if (!isOwn()) act(); }));
  };
  before('volumioStop', on.ends);
  before('volumioPause', on.ends);
  before('volumioToggle', function () { if (sm && sm.currentStatus === 'play') on.ends(); else on.starts(); });
  ['volumioPlay', 'volumioVolatilePlay', 'volumioNext', 'volumioPrevious'].forEach(function (name) { before(name, on.starts); });
  return function () { ends.forEach(function (end) { end(); }); };
}

module.exports = { follow: follow, followOthers: followOthers, tellStart: tellStart, tellRadio: tellRadio, tellStop: tellStop, watchStarts: watchStarts };

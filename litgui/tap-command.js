'use strict';

/**
 * Player taps, checked on the player.
 *
 * One handler for every tap, reached two ways: Volumio's own
 * POST /api/v1/pluginEndpoint {endpoint: "litgui-tap", data} (cloud, through the
 * LitGUI's server) and the plugin's POST /api/tap (LAN). Body
 * { id, cmd, args?, at? }:
 *   id    client tap id, 128 random bits base64url (22 chars). A tap id runs at most once:
 *         a repeat of a pending id (queued or running) joins it, whatever else happened; a
 *         repeat of a finished id returns the stored answer (512 entries, 10 min since last use,
 *         LRU). An answer can't be evicted until 10 s after it was written (the client's
 *         8 s retry budget plus margin); when every slot holds such an answer, a new id is answered
 *         refused / "busy" (nothing ran, not remembered). Ids live in memory: a plugin restart
 *         forgets them. At most 16 taps pending (more -> refused / "overloaded", not queued,
 *         remembered, so a late attempt of that id never runs).
 *   cmd   play, pause, next, prev, seek, volume, mute, unmute, random, repeat.
 *   args  { value } for seek (seconds), volume (0-100), random / repeat (boolean); absent
 *         otherwise.
 *   at    seek only: the track identity the user saw when tapping { uri, position }: a non-empty
 *         uri and the queue position, or null when the track has none.
 * Commands run one at a time in effect order: the caller hears back within one 4 s
 * deadline (a Volumio call not settled by then -> timeout), but the next command starts only once
 * this one resolved: its Volumio call settled and, for next / prev (whose call returns before the
 * track moves), the transition resolved (valid state reads only; a settled status held
 * 1 s from the first reaction; known no-op branches at once; no reaction in 5 s -> released). A
 * hard 30 s cap releases the queue (logged; the next answer carries reason "after_uncertain").
 * Two kinds don't wait for that. Pause runs at once, whatever is unresolved (_pauseNow): it throws away the Play, Next and
 * Previous taps still waiting (expired / "paused": they never ran), and the song that is loading is paused as soon as it plays,
 * unless a newer Play, song or skip comes first. The next command waits for Volumio's answer to it. volume, mute and unmute
 * have a line of their own (among them the order counts), which no song holds up.
 * A Stop or Pause from elsewhere (Volumio's own page, REST) is newer than every tap that waits: those that would start music
 * are answered unchanged. So is a Next or Previous that comes within a second (graceMs) of it, or of the answer to the tap that
 * was under way: a page sends one tap at a time, that one was tapped before. The same for a Next after the end of the queue.
 * Each queued tap not started 7 s after admission answers "expired" and never runs (timer, and
 * rechecked when the queue reaches it). A Previous that Volumio turned into a restart of the track (observed inside the call) is
 * ok at once. A seek runs only if the track playing right then is `at`.
 * Answer { id, outcome, reason?, state }: outcome ok | unchanged | timeout | stale | refused |
 * expired; state = Volumio's state after the command.
 */

var ID_RE = /^[A-Za-z0-9_-]{22}$/;
var URI_MAX = 2048;
var COMMANDS = {
  play: { value: 'none', starts: true },
  pause: { value: 'none' },
  next: { value: 'none', starts: true },
  prev: { value: 'none', starts: true },
  seek: { value: 'int', max: 86400, at: true },
  volume: { value: 'int', max: 100, sound: true },
  mute: { value: 'none', sound: true },
  unmute: { value: 'none', sound: true },
  random: { value: 'bool' },
  repeat: { value: 'bool' }
};
var OUTCOMES = ['ok', 'unchanged', 'timeout', 'stale', 'refused', 'expired'];

function own(o, k) {
  return Object.prototype.hasOwnProperty.call(o, k);
}

function plainObject(o) {
  return !!o && typeof o === 'object' && !Array.isArray(o);
}

/** The validated tap, or null (unknown command, bad id / args / at, extra keys). */
function parseTap(body) {
  if (!plainObject(body)) return null;
  if (typeof body.id !== 'string' || !ID_RE.test(body.id)) return null;
  if (typeof body.cmd !== 'string' || !own(COMMANDS, body.cmd)) return null;
  var c = COMMANDS[body.cmd];
  var keys = Object.keys(body);
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (k === 'id' || k === 'cmd') continue;
    if (k === 'args' && c.value !== 'none') continue;
    if (k === 'at' && c.at) continue;
    return null;
  }
  var tap = { id: body.id, cmd: body.cmd };
  if (c.value !== 'none') {
    var a = body.args;
    if (!plainObject(a) || Object.keys(a).length !== 1 || !own(a, 'value')) return null;
    var v = a.value;
    var ok = c.value === 'bool' ? typeof v === 'boolean' : Number.isInteger(v) && v >= 0 && v <= c.max;
    if (!ok) return null;
    tap.value = v;
  }
  if (c.at) {
    var at = body.at;
    if (!plainObject(at) || Object.keys(at).length !== 2) return null;
    if (typeof at.uri !== 'string' || at.uri.length === 0 || at.uri.length > URI_MAX) return null;
    if (!own(at, 'position') || !(at.position === null || (Number.isInteger(at.position) && at.position >= 0))) return null;
    tap.at = { uri: at.uri, position: at.position };
  }
  return tap;
}

function identity(s) {
  return s ? String(s.uri === undefined || s.uri === null ? '' : s.uri) + '\u0000' + String(s.position) : '';
}

/** The track playing is the one tapped on (position compared only when both have one). */
function sameTrack(s, at) {
  if (!s || typeof s.uri !== 'string' || s.uri === '' || s.uri !== at.uri) return false;
  var pos = Number.isInteger(s.position) && s.position >= 0 ? s.position : null;
  return at.position === null || pos === null || pos === at.position;
}

/**
 * @param {object} opts
 *   router: { getState(), play(), pause(), next(), prev(), prevObserved()?, seek(sec), volume(v),
 *             random(b), repeat(b), plays()?, refused()?, isStarting()?, canPauseStart()?, letPlay()? } (Volumio's commandRouter, adapted by
 *             litgui.js).
 *             isStarting(): a song was started and hasn't played yet.
 *             canPauseStart(): pause(isUnderWay) also pauses a song that is still loading, once it plays; letPlay() ends that.
 *             Without it a Pause waits its turn like the others.
 *             refused(): how many songs couldn't start so far (song-start.js watchStarts).
 *             plays(): Volumio itself holds that it plays, whatever its state says (song-start.js).
 *             prevObserved() calls Volumio's previous() and returns { restarted, result }:
 *             restarted = Volumio armed its restart latch inside that synchronous call.
 *   now, sleep, setTimer, clearTimer: clock and timers (tests: a virtual clock); log(msg)
 */
function TapHandler(opts) {
  this.router = opts.router;
  this.now = opts.now || Date.now;
  this.sleep = opts.sleep || function (ms) {
    return new Promise(function (r) { setTimeout(r, ms); });
  };
  this.setTimer = opts.setTimer || setTimeout;
  this.clearTimer = opts.clearTimer || clearTimeout;
  this.log = opts.log || function () {};
  this.pollMs = opts.pollMs || 100;
  this.deadlineMs = opts.deadlineMs || 4000;    // the caller's answer: the Volumio call and its track-change wait
  this.ttlMs = opts.ttlMs || 600000;            // remembered answers
  this.maxIds = opts.maxIds || 512;
  this.protectMs = opts.protectMs || 10000;     // a remembered answer can't be evicted this long after it was written
  this.maxPending = opts.maxPending || 16;      // queued + running
  this.expireMs = opts.expireMs || 7000;        // a queued tap not started by then -> expired (inside the client's 8 s)
  this.settleCapMs = opts.settleCapMs || 30000; // the queue waits this long at most for a command to resolve
  this.steadyMs = opts.steadyMs || 1000;        // a transition resolves after a settled status held this long
  this.quietMs = opts.quietMs || 5000;          // no reaction at all this long after the call -> released
  this.pending = new Map();  // id -> promise (queued or running); never evicted
  this.seen = new Map();     // id -> { written, used, promise } finished; insertion order = last use
  this.writes = [];          // write times of remembered answers still inside protectMs, oldest first
  var line = function () {
    return {
      queue: [],             // entries waiting to start, FIFO
      running: null,         // the one running or with an unresolved effect
      uncertain: false       // the cap released the queue: the next command's answer says so
    };
  };
  this.graceMs = opts.graceMs || 1000;          // so long a tap can still be on its way that was made before a stop
  this.noNextUntil = -Infinity;
  this.noPrevUntil = -Infinity;
  this.isEnded = false;      // since the last skip somebody else stopped or paused, and started nothing
  this.main = line();
  this.sound = line();
  this.pausing = 0;          // Pauses that Volumio hasn't answered yet
  this.pauses = 0;           // Pauses so far
  this._lastCall = null;     // the record of the latest Volumio call (see _call)
  this._isRefused = false;   // the last next / prev led to a song that can't start
}

/** Resolves { status, body }: 400 { error: "bad_command" } or 200 { id, outcome, reason?, state }. */
TapHandler.prototype.handle = function (body) {
  var tap = parseTap(body);
  if (!tap) return Promise.resolve({ status: 400, body: { error: 'bad_command' } });
  var self = this;
  // Exactly once: a pending id is joined, a finished one answered from the store.
  var running = this.pending.get(tap.id);
  if (running) return running;
  this._prune();
  var hit = this.seen.get(tap.id);
  if (hit) {
    this.seen.delete(tap.id);
    hit.used = this.now(); // refreshed: insertion order stays the last-use order
    this.seen.set(tap.id, hit);
    return hit.promise;
  }
  if (!this._room()) {
    // Every slot holds an answer still inside its retry window. Nothing ran, nothing is
    // remembered: the same id may be admitted later.
    return Promise.resolve({ status: 200, body: { id: tap.id, outcome: 'refused', reason: 'busy', state: this._state() } });
  }
  if (this.pending.size >= this.maxPending) {
    // Not queued; remembered like any answer, so a late attempt of this id gets the
    // same refusal and never runs after the client was told "refused" (the user re-taps: a new id).
    var refused = Promise.resolve({ status: 200, body: { id: tap.id, outcome: 'refused', reason: 'overloaded', state: this._state() } });
    this._remember(tap.id, refused);
    return refused;
  }
  if ((tap.cmd === 'next' && this.now() < this.noNextUntil) || (tap.cmd === 'prev' && this.now() < this.noPrevUntil)) {
    var late = Promise.resolve({ status: 200, body: { id: tap.id, outcome: 'unchanged', reason: 'stopped', state: this._state() } });
    this._remember(tap.id, late);
    return late;
  }
  if (COMMANDS[tap.cmd].starts) this._letNext(); // what comes after this one was tapped after it
  // The absolute start deadline, also checked when the queue reaches the tap.
  var line = COMMANDS[tap.cmd].sound ? this.sound : this.main;
  var entry = { tap: tap, started: false, done: false, resolve: null, timer: null, deadline: this.now() + this.expireMs };
  var promise = new Promise(function (resolve) { entry.resolve = resolve; });
  // Each queued tap expires on its own timer, whatever the head of the queue is doing.
  entry.timer = this.setTimer(function () {
    if (entry.started || entry.done) return;
    var i = line.queue.indexOf(entry);
    if (i !== -1) line.queue.splice(i, 1);
    self._answer(entry, 'expired');
  }, this.expireMs);
  this.pending.set(tap.id, promise);
  promise.then(function () {
    self.pending.delete(tap.id);
    self._remember(tap.id, promise);
  });
  if (COMMANDS[tap.cmd].starts && this.router.letPlay) this.router.letPlay(); // newer than a Pause
  if (tap.cmd === 'pause' && this.router.canPauseStart && this.router.canPauseStart()) {
    this._pauseNow(entry);
  } else {
    line.queue.push(entry);
    this._pump(line);
  }
  return promise;
};

TapHandler.prototype._letNext = function () {
  this.noNextUntil = this.noPrevUntil = -Infinity;
  if (this.main.running) this.main.running.isOver = false;
};

TapHandler.prototype._noSkips = function () {
  this.noNextUntil = this.noPrevUntil = this.now() + this.graceMs;
};

/** Somebody else stops or pauses. */
TapHandler.prototype.endsElsewhere = function () {
  this.isEnded = true;
  this._noSkips();
  if (this.main.running && !this.main.running.done) this.main.running.isOver = true;
  this._dropStarts('unchanged', 'stopped');
};

/** Somebody else plays or skips. */
TapHandler.prototype.startsElsewhere = function () {
  this.isEnded = false;
  this._letNext();
};

/** The waiting taps that would start music are over. */
TapHandler.prototype._dropStarts = function (outcome, reason) {
  var self = this;
  var over = [];
  this.main.queue = this.main.queue.filter(function (e) {
    if (!COMMANDS[e.tap.cmd].starts) return true;
    over.push(e);
    return false;
  });
  over.forEach(function (e) {
    self.clearTimer(e.timer);
    self._answer(e, outcome, reason);
  });
};

/** Pause, past everything that waits or is unresolved. */
TapHandler.prototype._pauseNow = function (entry) {
  var self = this;
  var main = this.main;
  entry.started = true;
  this.clearTimer(entry.timer);
  this._dropStarts('expired', 'paused');
  var head = main.running;
  this.pauses++;
  this.pausing++;
  var router = this.router;
  var paused = this._call(function () {
    return router.pause(function () { return !!head && main.running === head && !!COMMANDS[head.tap.cmd].starts; });
  }, this.now() + this.deadlineMs);
  var call = this._lastCall;
  paused.then(function (outcome) {
    self._answer(entry, outcome);
    return self._drain(call, main);
  }).then(function () {
    self.pausing--;
    self._pump(main);
  });
};

TapHandler.prototype._answer = function (entry, outcome, reason) {
  if (entry.done) return;
  entry.done = true;
  if (entry.isOver) this._noSkips();
  var body = { id: entry.tap.id, outcome: outcome, state: this._state() };
  if (reason) body.reason = reason;
  entry.resolve({ status: 200, body: body });
};

/**
 * One command at a time, in effect order. The caller hears back within the deadline, but
 * the next command starts only once this one resolved (_drain), or the cap released the queue.
 */
TapHandler.prototype._pump = function (line) {
  if (line.running || (line === this.main && this.pausing)) return;
  var entry;
  while ((entry = line.queue.shift())) {
    if (entry.done) continue;
    // Past its start deadline (its timer may be late, e.g. a stalled event loop): never starts.
    if (this.now() >= entry.deadline) {
      this.clearTimer(entry.timer);
      this._answer(entry, 'expired');
      continue;
    }
    break;
  }
  if (!entry) return;
  var self = this;
  line.running = entry;
  entry.started = true;
  this.clearTimer(entry.timer);
  var reason = line.uncertain ? 'after_uncertain' : undefined;
  line.uncertain = false;
  this._lastCall = null;
  if (line === this.main) this._isRefused = false;
  var ran = this._run(entry.tap);
  var call = this._lastCall; // (made before _run returned; the other line may make one meanwhile)
  ran.catch(function () { return 'refused'; }).then(function (outcome) {
    self._answer(entry, outcome, outcome === 'refused' && self._isRefused ? 'cant_play' : reason);
    return self._drain(call, line).then(function () { if (call && call.ended) self._dropNexts(line); });
  }).then(function () {
    line.running = null;
    self._pump(line);
  });
};

/**
 * The queue is at its end, stopped, back at the first song. The Nexts tapped before that was so were for the last song: they
 * would start the second one, and so would one that a page still held. Up to a Play or Previous, which the ones after it
 * count from.
 */
TapHandler.prototype._dropNexts = function (line) {
  for (var i = 0; i < line.queue.length;) {
    var entry = line.queue[i];
    if (entry.tap.cmd === 'play' || entry.tap.cmd === 'prev') return;
    if (entry.tap.cmd !== 'next') { i++; continue; }
    line.queue.splice(i, 1);
    this.clearTimer(entry.timer);
    this._answer(entry, 'unchanged');
  }
  this.noNextUntil = this.now() + this.graceMs;
};

/**
 * A new answer may be admitted only while the store can take it without evicting an
 * answer inside its retry window: (answers written in the last protectMs) + pending < maxIds.
 */
TapHandler.prototype._room = function () {
  var limit = this.now() - this.protectMs;
  while (this.writes.length && this.writes[0] <= limit) this.writes.shift();
  return this.writes.length + this.pending.size < this.maxIds;
};

/** Remembers an answer; over maxIds, evicts the least recently used answer outside protectMs. */
TapHandler.prototype._remember = function (id, promise) {
  var now = this.now();
  this.seen.delete(id);
  this.seen.set(id, { written: now, used: now, promise: promise });
  this.writes.push(now);
  if (this.seen.size <= this.maxIds) return;
  var limit = now - this.protectMs;
  var it = this.seen.entries();
  for (var e = it.next(); !e.done; e = it.next()) {
    if (e.value[1].written <= limit) {
      this.seen.delete(e.value[0]);
      return;
    }
  }
};

/**
 * Resolves when a command's effect resolved (its call record settled), or after settleCapMs:
 * then the queue is released, logged, and the next command's answer carries after_uncertain.
 */
TapHandler.prototype._drain = function (call, line) {
  var self = this;
  if (!call || call.settled) return Promise.resolve();
  return new Promise(function (resolve) {
    var released = false;
    var release = function () {
      if (released) return;
      released = true;
      self.log('[LitGUI] tap queue released after ' + self.settleCapMs + ' ms: a Volumio command never resolved');
      line.uncertain = true;
      resolve();
    };
    var timer = self.setTimer(release, self.settleCapMs);
    call.promise.then(function () {
      self.clearTimer(timer);
      if (call.uncertain) return release(); // the transition watch gave up at the cap
      released = true;
      resolve();
    });
  });
};

/** Drops answers not used for ttlMs (insertion order = last-use order, see handle). */
TapHandler.prototype._prune = function () {
  var limit = this.now() - this.ttlMs;
  var it = this.seen.entries();
  for (var e = it.next(); !e.done; e = it.next()) {
    if (e.value[1].used >= limit) break;
    this.seen.delete(e.value[0]);
  }
};

TapHandler.prototype._state = function () {
  try {
    return this.router.getState() || null;
  } catch (e) {
    return null;
  }
};

/**
 * One Volumio call: 'ok', 'refused' (rejected / threw) or 'timeout' (not settled by `deadline`;
 * the call goes on). Its record (this._lastCall) settles when the call has settled and then
 * `after()` (the transition watch of next / prev) has resolved.
 */
TapHandler.prototype._call = function (fn, deadline, after) {
  var self = this;
  var timer;
  var record = { settled: false, uncertain: false, ended: false, promise: null };
  var call = new Promise(function (resolve) {
    try {
      Promise.resolve(fn()).then(function () { resolve('ok'); }, function () { resolve('refused'); });
    } catch (e) {
      resolve('refused');
    }
  });
  record.promise = call.then(function (r) { return r === 'ok' && after ? after() : null; })
    .then(function (v) {
      record.uncertain = v === 'uncertain';
      record.ended = v === 'stopped';
      record.settled = true;
    }, function () { record.settled = true; });
  this._lastCall = record;
  var bound = new Promise(function (resolve) {
    timer = self.setTimer(function () { resolve('timeout'); }, Math.max(0, deadline - self.now()));
  });
  return Promise.race([call, bound]).then(function (r) {
    self.clearTimer(timer);
    return r;
  });
};

TapHandler.prototype._run = function (tap) {
  var r = this.router;
  var deadline = this.now() + this.deadlineMs;
  switch (tap.cmd) {
    case 'play': return this._call(function () { return r.play(); }, deadline);
    case 'pause': return this._call(function () { return r.pause(); }, deadline);
    case 'volume': return this._call(function () { return r.volume(tap.value); }, deadline);
    case 'mute': return this._call(function () { return r.volume('mute'); }, deadline);
    case 'unmute': return this._call(function () { return r.volume('unmute'); }, deadline);
    case 'random': return this._call(function () { return r.random(tap.value); }, deadline);
    case 'repeat': return this._call(function () { return r.repeat(tap.value); }, deadline);
    case 'seek': return this._seek(tap, deadline);
    case 'next': return this._trackChange(false, deadline);
    case 'prev': return this._trackChange(true, deadline);
  }
  return Promise.resolve('refused');
};

TapHandler.prototype._refused = function () {
  return this.router.refused ? this.router.refused() : 0;
};

/** Seek only into the track the user tapped on, and inside it. */
TapHandler.prototype._seek = function (tap, deadline) {
  var s = this._state();
  if (!sameTrack(s, tap.at)) return Promise.resolve('stale');
  var duration = Number(s.duration);
  if (Number.isFinite(duration) && duration > 0 && tap.value > duration) return Promise.resolve('refused');
  var r = this.router;
  return this._call(function () { return r.seek(tap.value); }, deadline);
};

/**
 * A state snapshot good enough to judge a transition, or null ("unknown": the read threw
 * or gave nothing usable; retried, never taken as a change). A song that Volumio has started and still
 * calls stopped (song-start.js) plays: waiting for its state to say so could take the whole song.
 */
TapHandler.prototype._read = function () {
  var s = this._state();
  if (!s || typeof s !== 'object' || typeof s.status !== 'string') return null;
  return s.status === 'stop' && this.router.plays && this.router.plays() ? Object.assign({}, s, { status: 'play' }) : s;
};

/**
 * Volumio's no-op branches (statemachine.js): previous() while stopped
 * or playing (not the restart) at queue position 0 without random does nothing; next() in UPnP
 * mode only logs. Volatile / consume-service players are left to the transition watch, unless
 * branchInfo() saw that their service has no such command (`ignored`).
 */
function knownNoop(isPrev, info) {
  if (info && info.ignored) return true;
  if (!info || info.volatile || info.consumeService) return false;
  if (isPrev && info.direct) return false;
  if (isPrev) return (info.status === 'stop' || info.status === 'play') && !info.random && Number.isInteger(info.position) && info.position <= 0;
  return info.upnp === true;
}

/**
 * next() on the last track without repeat / random / consume: stop(), then play() of an
 * index past the queue rejects and resets the position to 0: the player ends stopped.
 */
function knownStops(info) {
  return !!info && !info.volatile && !info.consumeService && !info.upnp && !info.repeat && !info.random && !info.consume &&
    Number.isInteger(info.position) && info.position === info.queueLength - 1;
}

/**
 * The branch Volumio's call will take, from branchInfo() read before it:
 * 'stops'  next() on the last track without repeat / random / consume (see knownStops);
 * 'starts' next() from play or pause, next() from stop with a following track, previous() from play
 *          (the restart excluded: decided after the call) or from pause by the queue's own way
 *          (`direct`): the player ends playing;
 * null     anything else (volatile / consume-service / UPnP players): _watch's last rule.
 * expectNew: the branch moves to another queue entry (not repeat-single, not random, not a
 * one-entry queue with repeat or consume, not previous() from pause on the first track).
 * resumes: from pause; the player starts to play, so that is 'ok' also on the same track.
 * 'stops' from position 0 (a one-entry queue) can't show the end-of-queue reset: the
 * position is 0 before and after (sinceZero); by the queue's own way (`direct`) the call itself says when
 * it is done.
 */
function classify(isPrev, info) {
  if (!info || info.volatile || info.consumeService || info.upnp || !Number.isInteger(info.position)) return { kind: null, expectNew: false };
  if (!isPrev && knownStops(info)) return { kind: 'stops', expectNew: false, sinceZero: info.position === 0 && !info.direct };
  var expectNew = !info.random && !info.repeatSingle;
  if (isPrev && (info.status === 'pause' || info.status === 'stop') && info.direct) return { kind: 'starts', expectNew: !info.random && info.position > 0, resumes: true };
  if (!isPrev && (info.status === 'play' || info.status === 'pause' || (info.status === 'stop' && (info.position < info.queueLength - 1 || info.repeat || info.random || info.consume)))) {
    // A one-entry queue with repeat or consume wraps back to the same entry.
    return { kind: 'starts', expectNew: expectNew && !((info.repeat || info.consume) && info.queueLength === 1), resumes: info.status === 'pause' };
  }
  if (isPrev && info.status === 'play' && (info.position > 0 || info.random)) return { kind: 'starts', expectNew: expectNew };
  return { kind: null, expectNew: false };
}

/**
 * Next / prev. Volumio's call returns before its stop -> play chain moves the track.
 * The caller's answer, within one deadline: a Previous that Volumio turned into a restart of the
 * track -> ok at once (the router's prevObserved() reads Volumio's 3 s restart latch,
 * stateMachine.previousTrackonPrev, before and after the synchronous previous() call); a known
 * no-op branch -> unchanged at once; otherwise from the transition watch: another track in a
 * settled status -> ok; settled back on the same track -> unchanged; the last track's Next that
 * stops the player -> ok; not resolved by the deadline -> timeout (never unchanged
 * unless the device knows nothing happened).
 * The queue: the command resolves only when the transition did (_watch); a restart or a no-op
 * resolves when the call settles.
 */
TapHandler.prototype._trackChange = function (isPrev, deadline) {
  var self = this;
  var r = this.router;
  var pre = this._read();
  var info = null;
  try {
    info = typeof r.branchInfo === 'function' ? r.branchInfo(isPrev) : null;
  } catch (e) {
    info = null;
  }
  // The pre-tap state read failed: the state machine's own pre-call status, queue position
  // and (when readable) uri are the baseline. Only for queue-owned playback (not volatile
  // / delegated: AirPlay, a UPnP renderer, a consume-service stream) with an integer queue index;
  // compared only against snapshots that have one too (see _watch). Otherwise no baseline: the
  // last rule of _watch, timeout when unresolved at the deadline.
  var fromInfo = false;
  if (!pre && info && typeof info.status === 'string' && Number.isInteger(info.position) && info.position >= 0 &&
      !info.volatile && !info.upnp && !info.consumeService) {
    pre = { status: info.status, position: info.position, uri: info.uri };
    fromInfo = true;
  }
  var preId = pre ? identity(pre) : null;
  var restarted = false;
  var fn = !isPrev ? function () { return r.next(); } : function () {
    if (typeof r.prevObserved !== 'function') return r.prev();
    var o = r.prevObserved() || {};
    restarted = o.restarted === true;
    return o.result;
  };
  var noop = function () { return !restarted && knownNoop(isPrev, info); };
  var branch = classify(isPrev, info);
  branch.fromInfo = fromInfo;
  branch.refused = this._refused();
  branch.pauses = this.pauses;
  this.isEnded = false;
  var ctx = { result: null, listener: null };
  var report = function (v) {
    if (ctx.result === null) ctx.result = v;
    if (ctx.listener) ctx.listener(ctx.result);
  };
  var after = function () { return restarted || noop() ? null : self._watch(pre, preId, branch, report); };
  return this._call(fn, deadline, after).then(function (called) {
    if (called !== 'ok') return called; // refused, or not settled by the deadline: timeout
    if (restarted) return 'ok';
    if (noop()) return 'unchanged';
    if (ctx.result !== null) return ctx.result;
    return new Promise(function (resolve) {
      var timer = self.setTimer(function () {
        ctx.listener = null;
        resolve('timeout');
      }, Math.max(0, deadline - self.now()));
      ctx.listener = function (v) {
        ctx.listener = null;
        self.clearTimer(timer);
        resolve(v);
      };
    });
  });
};

/**
 * Resolves when a next / prev transition resolved, from valid snapshots only (a read that
 * throws or has no status is unknown and retried). Settle by the branch's expected end
 * state, which must then hold for steadyMs; an unknown read or any departure restarts that window
 * (time without observations never counts):
 * - 'starts': the player reacted and is playing (on another track when expectNew): 'changed' /
 *   'same'; a new queue index while still stopped never settles it;
 * - 'stops':  stopped with the queue position reset to 0 (Volumio's end-of-queue reset):
 *   'stopped' (the caller already got ok when the stop showed). Or it plays after that stop: 'changed', somebody
 *   started a song;
 * - otherwise: the player reacted and holds a settled status (play / pause, or stop if
 *   it was stopped before): 'changed' / 'same'.
 * After a Pause tapped meanwhile, 'starts' may end paused as well; and that another app's playback pauses is no reaction to
 * the skip.
 * Once the new song has played, a Stop or Pause from elsewhere that holds ends it too, unless a song was started since.
 * Also: no reaction in quietMs of continuous valid reads (an unknown read restarts
 * that window too): 'none' (nothing is in flight);
 * a song that can't start: 'refused', as soon as that is known (nothing is in flight then);
 * settleCapMs: 'uncertain' (the drain releases the queue as at its cap).
 * report(answer) gets 'ok' as soon as the expected end state first shows, then the final one.
 */
TapHandler.prototype._watch = function (pre, preId, branch, report) {
  var self = this;
  var kind = branch.kind;
  var start = this.now();
  var reactedAt = null;
  var holdKey = null;   // the end state being held (status + track)
  var holdSince = null; // since when, continuously observed
  var validSince = null; // the no-reaction window counts continuous valid reads only
  var hasPlayed = false; // the new song, or one started elsewhere, was seen to play: the skip itself is through
  var settledStatus = function (st) { return st === 'play' || st === 'pause' || (!!pre && pre.status === 'stop' && st === 'stop'); };
  function poll() {
    if (self._refused() !== branch.refused) {
      self._isRefused = true;
      report('refused');
      return 'refused';
    }
    var now = self.now();
    var s = self._read();
    if (!s) {
      validSince = null;
      holdSince = null; // an unknown read restarts the window
      holdKey = null;
    } else {
      if (validSince === null) validSince = now;
      var id = identity(s);
      var paused = self.pauses !== branch.pauses;
      // Against a branchInfo baseline, only a snapshot with an integer queue index can show a
      // change (a missing / null position never counts as one).
      var changed = preId !== null && (!branch.fromInfo ? id !== preId :
        Number.isInteger(s.position) && (s.position !== pre.position ||
          (typeof pre.uri === 'string' && typeof s.uri === 'string' && s.uri !== pre.uri))); // uri only when both have one
      if (reactedAt === null && (!pre || changed || (s.status !== pre.status && !(paused && kind === null)) ||
          (typeof s.seek === 'number' && typeof pre.seek === 'number' && s.seek + 1000 < pre.seek))) reactedAt = now;
      var end;
      if (hasPlayed && self.isEnded && (s.status === 'pause' || (s.status === 'stop' && self.router.isStarting && !self.router.isStarting()))) {
        end = true; // the skip was through, then somebody else stopped or paused
      } else if (kind === 'stops' && reactedAt !== null && s.status === 'play') {
        report('ok'); // somebody started a song after the stop
        end = hasPlayed = true;
      } else if (kind === 'stops') {
        if (s.status === 'stop') report('ok');
        end = s.status === 'stop' && s.position === 0;
        // From position 0 the reset is invisible and Volumio shows stop before its
        // service stop completes (stop() sets currentStatus and pushes state first; no completion
        // signal is exposed): hold the stop for quietMs instead of steadyMs.
      } else if (kind === 'starts') {
        end = reactedAt !== null && (s.status === 'play' || (paused && s.status === 'pause')) && (!branch.expectNew || changed);
        if (end && (changed || branch.resumes)) {
          report('ok');
          hasPlayed = hasPlayed || s.status === 'play';
        }
      } else {
        end = reactedAt !== null && settledStatus(s.status);
        if (changed && settledStatus(s.status)) {
          report('ok');
          hasPlayed = hasPlayed || s.status === 'play';
        }
      }
      var key = end ? s.status + '\u0000' + id : null;
      if (key !== holdKey) {
        holdKey = key;
        holdSince = key === null ? null : now;
      }
      var hold = kind === 'stops' && !hasPlayed && branch.sinceZero ? self.quietMs : self.steadyMs;
      if (holdSince !== null && now - holdSince >= hold) {
        if (!pre) return 'unknown';
        if (hasPlayed) return 'changed';
        if (kind === 'stops') return 'stopped';
        report(changed ? 'ok' : 'unchanged');
        return changed ? 'changed' : 'same';
      }
      if (reactedAt === null && now - validSince >= self.quietMs) {
        report('unchanged');
        return 'none';
      }
    }
    if (now - start >= self.settleCapMs) return 'uncertain';
    return self.sleep(self.pollMs).then(poll);
  }
  return poll();
};

module.exports = { TapHandler: TapHandler, parseTap: parseTap, OUTCOMES: OUTCOMES, COMMANDS: COMMANDS, sameTrack: sameTrack };

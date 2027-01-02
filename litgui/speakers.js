'use strict';

/**
 * The speakers this player can play on over the network (Google Cast): on, off, volume. Volumio calls them audio
 * outputs (audio_interface/outputs); the part that casts is closed and needs Volumio Premium.
 *
 * The page names a speaker by its id in the present list and asks for a volume step, never for a volume: Volumio's own
 * commands also take a `host` and call it, so nothing a page sends is passed on as it came.
 *
 * How loud a speaker is, and whether it can play, it says itself (cast.js), at home. One that doesn't answer has what Volumio knows, if anything.
 */

const { isGroup, sameId } = require('./cast.js');

const POLL_MS = 500;
const FIRST_LOOK_MS = 1500; // the open page waits at most so long for the speakers' own volumes
const ON_MS = 10000; // for each name a speaker has
const OFF_MS = 10000;
const VOLUME_MS = 3000;
// Volumio connects to a speaker only at the moment it is switched on, and only while music plays. Switched on before that it
// stays silent for good, whatever is played later. So such an On is kept here, and passed on once music plays.
const MUSIC_POLL_MS = 1000; // only while a speaker waits; it is a look at Volumio's state in memory
const MUSIC_MS = 1000; // playing for so long
const WAIT_MS = 12 * 3600 * 1000; // after that nobody expects it any more
// Volumio plays on one Cast speaker at a time: On stops everything else it plays on, and so does every Off, about 1.5 s later.
const SETTLE_MS = 2500; // after an Off from here nothing is switched on for so long, or that Off would end it
// One On, with all questions and names: the page waits 28 s. No On is sent when less than LEAST_MS are left.
const ALL_MS = 25000;
const LEAST_MS = 3000;
const LATE_MS = 10000; // one that was given up can still come on so much later: off again
const AGAIN_MS = 2000; // after Off, if it is still on
const LOOK_MS = 1000; // is a speaker whose volume is known still on?
const STEP_UP = 4; // at most, in one request
const STEP_DOWN = 10;
const SEEN = 5; // further than this from what the page showed, nothing happens
const STATUS_MS = 60000;
// Volumio itself needs a while after its start to know that someone is signed in; until then it says nobody is.
const EARLY_POLL_MS = 5000;
const EARLY_POLLS = 60; // five minutes; counted, because the clock of a Pi can jump just then
const ACCOUNT_MS = 1500; // the first list waits so long for the first answer about the account
// For someone away from home, who can't hear it
const LIMIT = 40; // the highest volume
const WATCH_MS = 60000; // so long after On a speaker that turns out louder is turned down
const WATCH_POLL_MS = 250;
const WATCH_EVERY_MS = 2500; // so often it is asked how loud it is
const UNKNOWN_MS = 10000; // on for so long without telling its volume: off again
// LitGUI's server waits 25 s for On
const AWAY_ALL_MS = 23000; // all of it, also these three
const QUIET_MS = 9000; // to be 40 or less before it is switched on
const AWAY_ON_MS = 10000; // for all its names
const FIRST_MS = 3500; // for the first look after that
const AWAY_LATE_MS = 60000; // nobody is there to switch it off
const TOLD_MS = 60000; // "was at 65" stays in the list
// "Someone at home may be using it. Switch it on anyway?"
const ANSWER_MS = 60000; // the answer counts for so long, once
const TAKE_MS = 60000; // a speaker is taken over once in this time ...
const TAKE_HOUR = 5; // ... and so often in an hour

class Trouble extends Error {
  constructor(code, more) {
    super(code);
    this.code = code;
    Object.assign(this, more);
  }
}

const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
// line breaks, other control characters, and those that change the direction of the text around them
const ODD = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g;
/** For people: Volumio itself passes on a missing artist or title as the word "undefined". */
const words = (v, max) => (/^\s*(undefined|null)?\s*$/.test(text(v, max)) ? '' : v.slice(0, max).replace(ODD, ' '));

/** "Google-Home-Mini-" and 32 hex digits: the name says what it is. */
function kindOf(id) {
  const m = /^([\w-]+)-[0-9a-f]{32}$/i.exec(id);
  if (!m) return 'Cast speaker';
  return isGroup(id) ? 'Speaker group' : m[1].replace(/-/g, ' ').slice(0, 60);
}

class Speakers {
  /** `volumio`: { outputs(), enable(data), disable(data), volume(data), account(), state() }. grouped(): is this player in a group?
   * changed(): the page should ask again. The rest is for tests. */
  constructor(volumio, { now, sleep, changed, grouped, cast, quietMs, log }) {
    this.log = log || (() => {});
    this.questions = new Map(); // id -> when someone away was told that somebody at home may be using it
    this.taken = new Map(); // id -> [{ at, on }], in the last hour: taken over from away; `on`: something was switched
    this.byAway = new Map(); // id -> when it came on from away; until it goes off
    this.grouped = grouped || (() => false);
    this.waiting = new Map(); // id -> { at, limit, nr }: On, and waits for music
    this.failed = new Map(); // id -> { at, reason }: it didn't come on when the music started
    this.awaiting = false;
    this.quietMs = quietMs || QUIET_MS;
    this.cast = cast || null; // cast.js; without it only what Volumio knows
    this.since = new Map(); // id -> when it was first seen on
    this.taps = 0; // each On gets a number: the last one tapped counts, not the one that answers first
    this.offAt = -Infinity; // the last Off from here
    this.given = new Map(); // id -> the output ids that got On from here and were given up, until they can't come on any more
    this.changed = changed || (() => {});
    this.stopped = false;
    this.early = EARLY_POLLS; // how often it is still asked whether someone is signed in, soon after the start
    this.asking = false;
    this.volumio = volumio;
    this.now = now;
    this.sleep = sleep;
    this.busy = new Map(); // id -> what is under way
    this.heard = new Set(); // output ids that have told a volume above 0 since they came on
    this.looking = null; // the timer that sees them go off, also while no page asks
    this.last = new Map(); // id -> the last volume it reported while it was on
    this.lowered = new Map(); // id -> { at, was }: it was turned down after On from away
    this.watched = new Map(); // id -> the watch after On from away
    this.signedIn = null; // null: not known
    this.told = undefined; // what the page was told last
    this.asked = null;
    this.first = null; // the first answer about the account, until it is waited for
  }

  /** id -> what Volumio lists under it, in Volumio's order. */
  _all() {
    const { availableOutputs } = this.volumio.outputs() || {};
    const all = new Map();
    (Array.isArray(availableOutputs) ? availableOutputs : []).forEach((o) => {
      if (!o || o.type !== 'cast' || typeof o.id !== 'string' || !o.id || o.id.length > 200) return;
      const id = sameId(o.id);
      all.set(id, (all.get(id) || []).concat(o));
    });
    this._hear(all);
    all.forEach((outputs, id) => {
      if (!outputs.some((o) => o.enabled === true)) {
        this.since.delete(id);
        this.byAway.delete(id);
      } else if (!this.since.has(id)) this.since.set(id, this.now());
    });
    this.since.forEach((at, id) => { if (!all.has(id)) this.since.delete(id); });
    if (this.since.size) this.waiting.clear(); // someone else has switched one on: that counts, and so does their Off
    return all;
  }

  /** Is it the one that plays? Volumio can still list the one before for a moment. */
  _counts(id) {
    for (const [other, task] of this.busy) if (task.sent && !task.stop) return other === id;
    return this.since.get(id) === Math.max(...this.since.values());
  }

  /** Someone away gets the question, not only a no. */
  ask(id) {
    this.questions.set(id, this.now());
  }

  /** Was it asked just now? The answer counts once, and only for this speaker. */
  answered(id) {
    const age = this.now() - this.questions.get(id);
    this.questions.delete(id);
    return age >= 0 && age < ANSWER_MS;
  }

  /**
   * Someone away takes `id` from somebody at home, after the question: for this one command, and not again and again. A try
   * counts for the hour, one that switched something for the minute too. Returns true, or the reason why not.
   */
  _take(id, task) {
    if (task.took.has(id)) return true;
    const age = (t) => this.now() - t.at;
    const before = (this.taken.get(id) || []).filter((t) => age(t) >= 0 && age(t) < 3600000);
    if (before.length >= TAKE_HOUR) return 'wait_hour';
    if (before.some((t) => t.on && age(t) < TAKE_MS)) return 'wait_minute';
    const take = { at: this.now(), on: false };
    this.taken.set(id, before.concat(take));
    task.took.set(id, take);
    this.log('zones: a speaker is switched from away although someone at home may be using it');
    return true;
  }

  /** The others that somebody at home has switched on, or waits for: they go off when this one comes on. */
  _homes(id) {
    const on = (other) => this._enabled(other).length > 0 && this._counts(other) && !this.byAway.has(other) && !this.watched.has(other) && !this._late(other).length;
    return [...new Set([...this._all().keys(), ...this.waiting.keys(), ...this.busy.keys()])].filter((other) => {
      if (other === id) return false;
      const task = this.busy.get(other);
      if (task && task.on && !task.stop) return !task.away;
      const w = this.waiting.get(other);
      return w ? w.limit === null : on(other);
    });
  }

  /** For someone away: throws when somebody at home would lose what they hear or wait for. */
  _askHomes(id, task, anyway) {
    this._homes(id).forEach((other) => {
      const ok = anyway ? this._take(other, task) : 'in_use';
      if (ok !== true) throw new Trouble(ok);
    });
  }

  /** The others, for one that is switched on: they no longer wait, and an On that was tapped earlier ends. */
  _takeOver(id, nr) {
    this.waiting.forEach((w, other) => { if (other !== id) this.waiting.delete(other); });
    this.busy.forEach((task, other) => {
      if (other === id || !task.on || task.stop || task.nr > nr) return;
      task.replaced = true;
      task.end();
    });
  }

  _of(id) {
    const outputs = this._all().get(id);
    if (!outputs) throw new Trouble('gone');
    return outputs;
  }

  /**
   * A speaker that is on has volume 0 at Volumio until it tells its own, and some never do: a Google Home Mini played
   * audibly at that 0, and Volumio refused every volume for it. So a 0 counts only after a number above it.
   */
  _hear(all) {
    const on = [].concat(...all.values()).filter((o) => o.enabled === true);
    this.heard.forEach((id) => { if (!on.some((o) => o.id === id)) this.heard.delete(id); });
    on.forEach((o) => { if (o.volumeAvailable !== false && o.volume > 0) this.heard.add(o.id); });
    if (this.heard.size && !this.looking && !this.stopped) {
      this.looking = setInterval(() => {
        try {
          this._all();
        } catch (e) {
          // a Volumio without outputs
        }
      }, LOOK_MS);
      this.looking.unref();
    } else if (!this.heard.size) this._lookNoMore();
  }

  _lookNoMore() {
    clearInterval(this.looking);
    this.looking = null;
  }

  /** null: not known. A Google group's number isn't its speakers': one took a new volume and passed it on to none of them. */
  _volume(o) {
    if (isGroup(sameId(o.id))) return null;
    return this.heard.has(o.id) && o.volumeAvailable !== false && Number.isFinite(o.volume) ? o.volume : null;
  }

  /** The name it is on under; of two the one that has told its volume. */
  _active(outputs) {
    const on = outputs.filter((o) => o.enabled === true);
    return on.find((o) => this.heard.has(o.id)) || on[0];
  }

  /** `direct`: what the speaker itself said. */
  _show(id, outputs, direct) {
    const on = this._counts(id) ? this._active(outputs) : undefined;
    const o = on || outputs[outputs.length - 1];
    // while it is off Volumio reports 0, whatever the speaker is set to
    const volume = direct ? direct.volume : on ? this._volume(on) : null;
    if (on && volume) this.last.set(id, volume);
    const lowered = this.lowered.get(id);
    const failed = this.failed.get(id);
    const waits = !on && this.waiting.has(id);
    const task = this.busy.get(id);
    return Object.assign({
      id, name: words(o.name, 100), kind: kindOf(id), on: !!on || waits, there: outputs.some((x) => x.available !== false),
      volume, last: this.last.has(id) ? this.last.get(id) : null, muted: direct ? direct.muted : !!on && on.mute === true
    }, on && this.byAway.has(id) ? { byAway: Math.max(0, Math.round((this.now() - this.byAway.get(id)) / 1000)) } : {}, direct && direct.fixed ? { fixed: true } : {}, direct && direct.can === false && !on ? { cant: true } : {},
    waits ? { waits: true } : {}, task && task.on && !on && !waits ? { starting: true } : {}, failed && this.now() - failed.at < TOLD_MS ? { failed: failed.reason } : {}, lowered && this.now() - lowered.at < TOLD_MS ? { was: lowered.was } : {});
  }

  /** The page is open: asks the speakers themselves, those that are shown. */
  async look() {
    if (!this.cast) return;
    const ids = new Map();
    try {
      this._all().forEach((outputs, id) => {
        const on = outputs.some((o) => o.enabled === true);
        if (on || this.signedIn !== false) ids.set(id, on);
      });
    } catch (e) {
      return; // a Volumio without outputs
    }
    let timer;
    await Promise.race([this.cast.look(ids), new Promise((r) => { timer = setTimeout(r, FIRST_LOOK_MS); })]);
    clearTimeout(timer);
  }

  /** `home`: with what the speakers said themselves. */
  list(home = false) {
    this._askAccount();
    let items = [];
    try {
      items = [...this._all()].map(([id, outputs]) => this._show(id, outputs, home && this.cast ? this.cast.get(id) : null));
    } catch (e) {
      // a Volumio without outputs
    }
    this.told = this.signedIn;
    return { signedIn: this.signedIn, items: items.sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1)) };
  }

  /** Volumio tells whether someone is signed in, not whether it is Premium. */
  _askAccount() {
    if (this.asked !== null && this.now() - this.asked < STATUS_MS) return;
    if (this.asked === null) this.began = this.now();
    this.asked = this.now();
    const answer = this._readAccount().then(() => { this._askEarly(); });
    if (this.asked === this.began) this.first = answer;
  }

  async _readAccount() {
    let a;
    try {
      a = await this.volumio.account();
    } catch (e) {
      return; // what was known stays
    }
    this.signedIn = a && typeof a.loggedIn === 'boolean' ? a.loggedIn : null;
    if (this.told !== undefined && this.told !== this.signedIn && !this.stopped) {
      this.told = this.signedIn;
      try {
        await this.changed();
      } catch (e) {
        // nobody waits for this: an error of Volumio's that got out here would end Volumio. The page asks again anyway
      }
    }
  }

  /** Nobody signed in, soon after the start: that needn't be true. Asked until someone is, or the start is over. */
  async _askEarly() {
    if (this.asking) return;
    this.asking = true;
    while (!this.stopped && this.signedIn !== true && this.early > 0) {
      this.early -= 1;
      await this.sleep(EARLY_POLL_MS);
      if (this.stopped) break;
      this.asked = this.now();
      await this._readAccount();
    }
    this.asking = false;
  }

  stop() {
    this.stopped = true;
    this.waiting.clear();
    this._lookNoMore();
    if (this.cast) this.cast.stop();
  }

  /** Right after a start: otherwise the page would offer speakers for a moment that can't be used. */
  async known() {
    this._askAccount();
    const { first } = this;
    this.first = null;
    if (first) await Promise.race([first, this.sleep(ACCOUNT_MS)]);
  }

  /** Does music play? Where Volumio doesn't say, as if it did. */
  _plays() {
    try {
      const state = this.volumio.state();
      return !state || typeof state.status !== 'string' || state.status === 'play';
    } catch (e) {
      return true;
    }
  }

  /**
   * Switching on a speaker that can't start its player for music ends the whole of Volumio. So nothing is switched on without
   * its yes, under exactly the name that is switched on. Resolves true, or the reason. An Off doesn't wait for it.
   * `limit`: it must also say, in the same connection, that it is no louder.
   */
  async _canPlay(name, task, limit = null, anyway = false) {
    let level = null;
    const can = this.cast ? await Promise.race([this.cast.can(name, limit === null ? undefined : (l) => { level = l; }).catch(() => null), task.stopped]) : null;
    if (can !== true) return can === false ? 'cant_play' : 'no_answer';
    if (limit === null) return true;
    if (!level || level.volume === null) return 'no_volume';
    if (level.used) {
      const ok = anyway ? this._take(sameId(name), task) : 'in_use';
      if (ok !== true) return ok;
    }
    return level.volume <= limit || 'limit';
  }

  _waitForMusic(id, limit, nr) {
    const w = this.waiting.get(id);
    if (!w || w.limit !== null) this.waiting.set(id, { at: this.now(), limit, nr }); // home's own wish isn't replaced
    if (!this.awaiting) this._startWithMusic();
  }

  /** Only this one waits, and what is on goes off: at Play it would start as well, and stop when this one does. */
  async _wait(id, limit, task, anyway) {
    if (task.away) this._askHomes(id, task, anyway);
    task.took.forEach((take) => { take.on = true; });
    this._takeOver(id, task.nr);
    const on = () => [].concat(...this._all().values()).filter((o) => o.enabled === true);
    if (on().length) {
      this._disable(on());
      if (!(await this._until(OFF_MS, () => !on().length, task)) && !task.stop) throw new Trouble('no_effect');
    }
    if (task.stop) throw new Trouble(task.why);
    this._waitForMusic(id, limit, task.nr);
  }

  async _startWithMusic() {
    this.awaiting = true;
    let since = null; // music plays
    while (this.waiting.size && !this.stopped) {
      await this.sleep(MUSIC_POLL_MS);
      const now = this.now();
      this.waiting.forEach((w, id) => { if (now - w.at > WAIT_MS) this.waiting.delete(id); });
      try {
        this._all(); // sees what was switched on elsewhere
      } catch (e) {
        // a Volumio without outputs
      }
      if (!this._plays()) since = null;
      else if (since === null) since = now;
      if (since === null || now - since < MUSIC_MS) continue;
      this.waiting.forEach((w, id) => { this._startWaiting(id, w); });
    }
    this.awaiting = false;
  }

  /** One try; what went wrong stands in the list for a while. Never rejects. */
  async _startWaiting(id, { limit, nr }) {
    if (this.stopped || this.busy.has(id) || !this.waiting.delete(id)) return;
    try {
      await this.turn(id, true, limit, false, nr);
    } catch (e) {
      if (!['off', 'away_off'].includes(e.code)) this.failed.set(id, { at: this.now(), reason: e instanceof Trouble ? e.code : 'failed' });
    }
    try {
      await this.changed();
    } catch (e) {
      // as in _readAccount
    }
  }

  /** `away`: for someone away. Ended by awayEnds(), it is never reported as done. */
  async _alone(id, run, away = false) {
    if (this.busy.has(id)) throw new Trouble('busy');
    const task = { stop: false, away, took: new Map() };
    task.stopped = new Promise((resolve) => { task.end = (why = 'off') => { Object.assign(task, { stop: true, why }); resolve(null); }; });
    this.busy.set(id, task);
    try {
      await run(task);
      if (task.stop && away) throw new Trouble(task.why);
      return { ok: true };
    } finally {
      this.busy.delete(id);
    }
  }

  /** Another one plays, and Volumio still lists this one: a tap on it now is for later, not already done. */
  async _gone(id, task) {
    if (!(await this._until(OFF_MS, () => !this._enabled(id).length || this._counts(id), task)) && !task.stop) throw new Trouble('no_effect');
  }

  async _until(ms, test, task = { stop: false }) {
    const end = this.now() + ms;
    while (!test()) {
      if (task.stop || this.now() >= end) return false;
      await this.sleep(POLL_MS);
    }
    return true;
  }

  _enabled(id) {
    return (this._all().get(id) || []).filter((o) => o.enabled === true);
  }

  _disable(outputs) {
    if (outputs.length) this.offAt = this.now();
    outputs.forEach((o) => {
      try {
        this.volumio.disable({ id: o.id });
      } catch (e) {
        // so does Volumio where the part that casts isn't there; whether it is off shows in the list
      }
    });
  }

  /** Nobody away may use the speakers any more: what they have asked for and isn't done yet isn't done. An Off still is. */
  awayEnds() {
    this.waiting.forEach((w, id) => { if (w.limit !== null) this.waiting.delete(id); });
    this.busy.forEach((task) => { if (task.away) task.end('away_off'); });
  }

  /** Off after an On that didn't come in time, or was cancelled. Volumio can still finish that On after this Off: then once more. */
  async _giveUp(id, o, ms) {
    const mine = { names: new Set([o.id, ...(this.given.has(id) ? this.given.get(id).names : [])]) };
    this.given.set(id, mine);
    this._disable([o]);
    const end = this.now() + ms;
    let sent = this.now();
    let seen = false;
    while (this.now() < end) {
      await this.sleep(POLL_MS);
      if (this.given.get(id) !== mine || this.stopped) return;
      let late = [];
      try {
        late = this._late(id);
      } catch (e) {
        // a Volumio without outputs
      }
      if (seen && !late.length) break; // it came, and is off
      if (!late.length || this.now() - sent < AGAIN_MS) continue;
      seen = true;
      this._disable(late);
      sent = this.now();
    }
    this.given.delete(id);
  }

  /** What is on only because of an On from here that was given up: not anybody's wish. */
  _late(id) {
    const mine = this.given.get(id);
    return mine ? this._enabled(id).filter((o) => mine.names.has(o.id)) : [];
  }

  /**
   * `limit`: for someone away. Then it is switched on only once it is known to be no louder than that.
   * `anyway`: they have been told that someone at home may be using it. For this one command, never for a later start.
   */
  async turn(id, on, limit = null, anyway = false, nr = ++this.taps) {
    this.failed.delete(id);
    if (!on) {
      const w = this.waiting.get(id);
      const task = this.busy.get(id);
      if (limit !== null && ((w && w.limit === null) || (task && task.on && !task.away))) { // home's own wish stays
        const took = new Map();
        const ok = anyway ? this._take(id, { took }) : 'in_use';
        if (ok !== true) throw new Trouble(ok);
        took.get(id).on = true;
      }
      if (this.waiting.delete(id) && !this._enabled(id).length) return { ok: true };
      if (task && task.on) { // Off doesn't wait for an On that is under way
        task.end();
        await this._until(ON_MS, () => this.busy.get(id) !== task);
      }
      return this._alone(id, () => this._off(id));
    }
    const ended = this.busy.get(id);
    if (limit === null && ended && ended.away && ended.stop) await this._until(ON_MS, () => this.busy.get(id) !== ended); // home's own wish comes after it
    return this._alone(id, async (task) => {
      Object.assign(task, { on: true, nr });
      const outputs = this._of(id);
      if (this._late(id).length) throw new Trouble('busy'); // it is going off
      if (this._enabled(id).length && this._counts(id)) {
        if (limit === null) [this.byAway, this.watched].forEach((m) => m.delete(id)); // home's from now on
        return;
      }
      await this._gone(id, task);
      if (limit !== null) this._askHomes(id, task, anyway);
      this.watched.delete(id);
      const end = this.now() + (limit === null ? ALL_MS : AWAY_ALL_MS);
      await this._until(this.offAt + SETTLE_MS - this.now(), () => false, task);
      const plays = this._plays();
      if (!plays || limit !== null) await this._anyCan(outputs, task); // said now, not only when the music starts
      if (limit !== null) {
        this.lowered.delete(id);
        await this._quiet(id, limit, task, false, plays ? anyway : null);
      }
      if (task.stop) throw new Trouble(task.why);
      if (this.now() >= end) throw new Trouble('no_answer'); // the one who asked has been told so by now
      if (!plays) return this._wait(id, limit, task, anyway);
      let sent;
      const watch = limit === null ? null : this._watch(id, limit, outputs);
      try {
        sent = await this._enable(id, outputs, limit === null ? ON_MS : AWAY_ON_MS / outputs.length, task, limit === null ? end : end - FIRST_MS, limit, anyway);
      } catch (e) {
        if (watch) watch[task.replaced ? 'replaced' : 'refuse'] = true;
        throw e;
      }
      if (sent === null) {
        this.watched.delete(id); // theirs, and as loud as they like
        return;
      }
      if (sent && limit !== null) this.byAway.set(id, this.now());
      if (!sent || !this._plays()) { // the music has ended just now: On can have come too late
        this.watched.delete(id);
        return this._wait(id, limit, task, anyway);
      }
      if (!watch) return;
      await this._until(FIRST_MS, () => watch.fine || watch.refuse || this.watched.get(id) !== watch, task);
      if (task.replaced) watch.replaced = true;
      else if (task.stop) {
        watch.refuse = true;
        this._giveUp(id, task.sent, AWAY_LATE_MS);
        throw new Trouble(task.why);
      }
      if (watch.refuse) throw new Trouble(watch.why);
    }, limit !== null);
  }

  /**
   * `anyway`: false, true, or null when nothing plays: then there is no anyway, because it would come on only later.
   *
   * For someone away, before a speaker makes a sound: it says how loud it is, is turned down to `limit` if it is louder,
   * and says so again. Otherwise this throws, and it isn't switched on. One that somebody is using is left alone (`mine`: it
   * is on already, so that is this player).
   */
  async _quiet(id, limit, task, mine = false, anyway = false) {
    if (!this.cast) throw new Trouble('no_volume');
    let late = false;
    const loud = (level) => {
      if (task.stop) throw new Trouble(task.why);
      if (late || this.stopped || !level) throw new Trouble('no_volume');
      if (level.used && !mine) {
        const ok = anyway === null ? 'play_first' : anyway ? this._take(id, task) : 'in_use';
        if (ok !== true) throw new Trouble(ok);
      }
      if (level.fixed) throw new Trouble('fixed');
      if (level.volume === null) throw new Trouble('no_volume');
      return level.volume > limit;
    };
    const work = async () => {
      const level = await this.cast.sure(id);
      if (!loud(level)) return;
      this.lowered.set(id, { at: this.now(), was: level.volume });
      if (!(await this._lower(id, limit, loud)) || loud(await this.cast.sure(id))) throw new Trouble('limit');
    };
    let timer;
    const end = new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Trouble('no_volume')), this.quietMs); });
    try {
      await Promise.race([work(), end]);
    } finally {
      clearTimeout(timer);
      late = true; // what is still under way changes nothing any more
    }
  }

  /** Down to `limit`, by the speaker itself. Resolves whether it says so. */
  _lower(id, limit, loud) {
    return this.cast.set(id, (level) => (loud(level) ? { level: limit / 100 } : null), (level) => level.volume !== null && level.volume <= limit)
      .catch((e) => { if (e.code === 'silent') return false; throw e; });
  }

  /** Rejects with the reason when none of its names says that it can play. */
  async _anyCan(outputs, task) {
    let why = 'no_answer';
    for (const o of outputs.slice().reverse()) {
      const can = await this._canPlay(o.id, task);
      if (task.stop) throw new Trouble(task.why);
      if (can === true) return;
      if (can === 'cant_play') why = can;
    }
    throw new Trouble(why);
  }

  /**
   * Of two names for the same speaker the one that was announced last, then the other; never both. Resolves true,
   * false when the music stopped before anything was sent, null when someone else has switched it on.
   */
  async _enable(id, outputs, ms, task, end, limit, anyway) {
    let why = null;
    for (const o of outputs.slice().reverse()) {
      await this._until(this.offAt + SETTLE_MS - this.now(), () => false, task); // after the Off for the other name
      const can = await this._canPlay(o.id, task, limit, anyway);
      if (task.stop) throw new Trouble(task.why);
      if (this.stopped) throw new Trouble('failed');
      if (can !== true) {
        if (why === null || can !== 'no_answer') why = can;
        continue;
      }
      // the question took time: what counts is how it is now
      if (this._late(id).length) throw new Trouble('no_effect'); // too late: _giveUp switches it off
      if (this._enabled(id).length && this._counts(id)) return null;
      if (this._enabled(id).length) throw new Trouble('busy'); // another one has come on just now
      if (this.grouped()) throw new Trouble(task.away ? 'grouped' : 'group_first');
      if (!this._plays()) return false;
      if (end - this.now() < LEAST_MS) {
        why = why || 'no_answer';
        break;
      }
      const given = this.given.get(id);
      if (given) given.names.delete(o.id); // wanted again
      if (task.away) this._askHomes(id, task, anyway);
      task.took.forEach((take) => { take.on = true; });
      this._takeOver(id, task.nr);
      task.sent = o;
      this.volumio.enable({ id: o.id });
      const came = await this._until(Math.min(ms, end - this.now()), () => this._enabled(id).length > 0, task);
      if (came && !task.stop) return true;
      if (task.replaced) throw new Trouble('off'); // no Off for this one: it would end the other
      this._giveUp(id, o, task.away ? AWAY_LATE_MS : LATE_MS); // so that it doesn't start to play later, after "didn't come on"
      if (task.stop) throw new Trouble(task.why);
      why = 'no_effect';
    }
    throw new Trouble(why);
  }

  async _off(id) {
    this._of(id);
    const watch = this.watched.get(id);
    if (watch) watch.refuse = true;
    this._disable(this._enabled(id));
    if (!(await this._until(OFF_MS, () => !this._enabled(id).length))) throw new Trouble('no_effect');
  }

  /**
   * After On from away, for a minute: it was quiet before, but what comes on can bring a volume of its own. Louder than
   * `limit`: down to it at once. Off again if it doesn't take that, or doesn't tell its volume any more: nobody would know
   * how loud it is. One that comes on after it was given up goes off too. `replaced`: another one was switched on instead, so Volumio
   * ends it; until then it is only turned down, because an Off would end the other one. A command from home ends the watch.
   */
  _watch(id, limit, outputs) {
    const watch = { fine: false, refuse: false, why: 'no_volume' };
    this.watched.set(id, watch);
    this._keepWatch(id, limit, watch).catch(() => { if (!watch.replaced) this._disable(outputs); }).then(() => {
      if (this.watched.get(id) === watch) this.watched.delete(id);
    });
    return watch;
  }

  async _keepWatch(id, limit, watch) {
    const end = this.now() + WATCH_MS;
    let asked = -Infinity;
    let unknown = null; // since when
    let loud = 0; // so many times in a row
    let seen = false;
    for (;;) {
      await this.sleep(WATCH_POLL_MS);
      if (this.watched.get(id) !== watch || this.stopped) return;
      const on = this._enabled(id);
      const over = this.now() >= end;
      if (watch.replaced) watch.refuse = false;
      if (watch.refuse) this._disable(on);
      if (over || (watch.replaced && seen && !on.length)) return;
      if (on.length) {
        seen = true;
        if (!this.byAway.has(id)) this.byAway.set(id, this.now());
      }
      if (watch.refuse || !on.length || this.now() - asked < WATCH_EVERY_MS) continue;
      asked = this.now();
      const level = await this.cast.read(id);
      if (this.watched.get(id) !== watch || watch.refuse) continue;
      const known = !!level && level.volume !== null;
      if (known) unknown = null;
      else if (unknown === null) unknown = asked;
      if (!known) {
        watch.refuse = this.now() - unknown >= UNKNOWN_MS;
        continue;
      }
      watch.fine = level.volume <= limit;
      if (watch.fine) {
        loud = 0;
        continue;
      }
      loud += 1;
      if (!this.lowered.has(id)) this.lowered.set(id, { at: this.now(), was: level.volume });
      // It took a volume before it came on, so one that doesn't now isn't tried again and again while it is loud.
      const done = await this._lower(id, limit, (l) => l.volume > limit && this.watched.get(id) === watch).catch(() => false);
      // and looks again, at once. Still loud after a yes, twice: its yes is worth nothing
      if (done && loud < 3) asked = -Infinity;
      else Object.assign(watch, { refuse: true, why: 'limit' });
    }
  }

  /** `name`: only under this one of its ids. */
  _on(id, name) {
    const outputs = this._of(id);
    const o = this._active(name === undefined ? outputs : outputs.filter((x) => x.id === name));
    if (!o) throw new Trouble('off');
    return o;
  }

  /** By the speaker itself. Resolves false when it doesn't answer: then nothing was sent. */
  async _direct(id, change, is) {
    if (isGroup(id)) throw new Trouble('group');
    if (!this.waiting.has(id)) this._on(id);
    if (!this.cast) return false;
    let done;
    try {
      done = await this.cast.set(id, (level) => {
        if (level.fixed) throw new Trouble('fixed');
        const volume = change(level);
        if (this.busy.get(id).away && this.waiting.has(id) && level.used) throw new Trouble('in_use'); // not by this player: Volumio isn't on it yet
        if (volume && !this.busy.get(id).away) this.watched.delete(id);
        return volume;
      }, is);
    } catch (e) {
      if (e.code === 'silent' && this.waiting.has(id)) throw new Trouble('no_volume'); // Volumio doesn't have it yet
      if (e.code === 'silent') return false;
      throw e;
    }
    if (!done) throw new Trouble('no_effect');
    return true;
  }

  /**
   * From away: to what the page showed plus `step`, never to where the speaker is now plus `step`. So a request that comes
   * twice, late, or from two phones at once goes to the same number and not past it.
   */
  _stepAway(id, step, seen, limit) {
    return this._alone(id, async (task) => {
      let before;
      const target = Math.min(limit, Math.max(0, Math.round(seen + step)));
      const done = await this._direct(id, (level) => {
        if (task.stop) throw new Trouble(task.why);
        before = level.volume;
        if (before === null) throw new Trouble('no_volume');
        if (step > 0 && before >= limit) throw new Trouble('limit');
        if (before === target || (step < 0 && before < target)) return null;
        if (step > 0 ? before < Math.floor(seen) || before > target : before > seen + SEEN) throw new Trouble('moved');
        return { level: target / 100 };
      }, (level) => level.volume !== null && (step > 0 ? level.volume > before && level.volume <= limit : level.volume < before));
      if (!done) throw new Trouble('no_volume');
    }, true);
  }

  /** From away: only by the speaker itself. Before it can be heard again it is turned down like before On. */
  _muteAway(id, muted, limit) {
    return this._alone(id, async (task) => {
      const waits = this.waiting.has(id);
      if (!waits) this._on(id);
      if (!muted) await this._quiet(id, limit, task, !waits);
      if (!(await this._direct(id, (level) => {
        if (task.stop) throw new Trouble(task.why);
        if (!muted && !(level.volume <= limit)) throw new Trouble('limit');
        return level.muted === muted ? null : { muted };
      }, (level) => level.muted === muted))) throw new Trouble('no_volume');
    }, true);
  }

  /** Quieter or louder than what the page showed. */
  step(id, step, seen, limit = null) {
    if (limit !== null) return this._stepAway(id, step, seen, limit);
    return this._alone(id, async () => {
      let before;
      if (await this._direct(id, (level) => {
        before = level.volume;
        if (before === null) throw new Trouble('no_volume');
        if (Math.abs(before - seen) > SEEN) throw new Trouble('moved');
        const volume = Math.min(100, Math.max(0, before + step));
        return volume === before ? null : { level: volume / 100 };
      }, (level) => level.volume !== null && level.volume !== before)) return;
      const o = this._on(id);
      const was = this._volume(o);
      if (was === null) throw new Trouble('no_volume');
      if (Math.abs(was - seen) > SEEN) throw new Trouble('moved');
      const volume = Math.round(Math.min(100, Math.max(0, was + step)));
      if (volume === was) return;
      this.watched.delete(id);
      this.volumio.volume({ id: o.id, volume, mute: o.mute === true });
      if (!(await this._until(VOLUME_MS, () => this._on(id, o.id).volume !== was))) throw new Trouble('no_effect');
    });
  }

  mute(id, muted, limit = null) {
    if (limit !== null) return this._muteAway(id, muted, limit);
    return this._alone(id, async () => {
      if (await this._direct(id, (level) => (level.muted === muted ? null : { muted }), (level) => level.muted === muted)) return;
      const o = this._on(id);
      if ((o.mute === true) === muted) return;
      if (this._volume(o) === null) throw new Trouble('no_volume'); // Volumio wants it along: its own 0 would become the volume
      this.watched.delete(id);
      this.volumio.volume({ id: o.id, volume: o.volume, mute: muted });
      if (!(await this._until(VOLUME_MS, () => (this._on(id, o.id).mute === true) === muted))) throw new Trouble('no_effect');
    });
  }
}

module.exports = { Speakers, Trouble, isGroup, text, words, STEP_UP, STEP_DOWN, LIMIT };

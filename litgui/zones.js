'use strict';

/**
 * Zones: the other Volumio players at home and this player's speakers, for its own page (POST /api/zones, litgui.js).
 *
 * { op: "list" }                 every player Volumio's own discovery knows, the speakers, and the move under way
 * { op: "look" }                 the same while the page shows it: the speakers are asked how loud they are (cast.js)
 * { op: "play" | "pause", id }   one player
 * { op: "check", from, to }      could `to` go on with what `from` plays? Changes nothing. Its answer has a `plan`
 * { op: "move", plan }           does it. `list` tells how it goes
 * { op: "putBack", id }          the queue that player had before a move
 * { op: "output", id, on }       a speaker on or off (speakers.js; On waits for music), its volume a step from what the page showed, mute
 * { op: "volume", id, step, seen }
 * { op: "mute", id, on }
 * { op: "away", on }             "Speakers away from home", off until someone at home switches it on
 *
 * Away from home (`away`, Volumio's pluginEndpoint "litgui-zones", which LitGUI's server calls through the tunnel): only this
 * player's own speakers, by "list", "output", "volume" and "mute", never louder than LIMIT, and only while that switch is on.
 * A speaker is turned down before it is switched on, by the speaker itself (speakers.js); if it doesn't say how loud it is, it
 * stays off. A group can only be switched off: its number is an average, and one of its speakers can be far louder.
 *
 * The page names players by id only. This talks to them over Volumio's REST (the same routes on Volumio 3 and 4), also
 * to its own player: one way for both directions.
 *
 * The rule of a move: `from` pauses only once `to` really plays, and plays again if `to` stops soon after. Until then
 * `from` isn't touched, and a failure gives `to` its own queue back. No volume is ever changed.
 *
 * Players grouped in Volumio itself are left alone: emptying or playing a member's queue could break the group.
 */

const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const { isHome } = require('./cast.js');
const { Speakers, Trouble, isGroup, text, words, STEP_UP, STEP_DOWN, LIMIT } = require('./speakers.js');

const PORT = 3000;
const CONNECT_MS = 3000;
const ANSWER_MS = 6000;
const ADD_MS = 45000; // Volumio answers once every song of the portion is looked up
const MAX_BYTES = 8 * 1024 * 1024;
const PORTION = 50;
const PORTION_BYTES = 60000; // Volumio takes no request over 100 KB
const POLL_MS = 500;
const STEADY_MS = 1000; // playing this long counts as playing
const START_MS = 20000; // a streaming service may take a while
const STOP_MS = 5000;
const FILL_MS = 4 * 60 * 1000;
const AFTER_MS = 10000; // so long after the pause the other player is watched
const AFTER_POLL_MS = 1000;
const GONE = 3; // so many looks without music in a row: it has stopped (between two songs it is only a moment)
const PLAN_MS = 2 * 60 * 1000;
const KEEP_MS = 12 * 3600 * 1000;
const SHOW_MS = 60 * 1000; // a finished move stays in the list's answer
const SHARES = 8;

const ID = /^[\w-]{1,64}$/;
const isId = (v) => typeof v === 'string' && ID.test(v);
const isSpeaker = (v) => typeof v === 'string' && /^[^\0-\x1f]{1,200}$/.test(v);
const isSwitch = (v) => typeof v === 'boolean';
const isStep = (v) => Number.isInteger(v) && v !== 0 && v >= -STEP_DOWN && v <= STEP_UP;
const isVolume = (v) => Number.isFinite(v) && v >= 0 && v <= 100;
const OPS = {
  list: {}, look: {}, play: { id: isId }, pause: { id: isId }, check: { from: isId, to: isId }, move: { plan: isId }, putBack: { id: isId },
  output: { id: isSpeaker, on: isSwitch }, volume: { id: isSpeaker, step: isStep, seen: isVolume }, mute: { id: isSpeaker, on: isSwitch },
  away: { on: isSwitch }
};
const AWAY = ['list', 'output', 'volume', 'mute'];
const AWAY_ITEMS = 100; // as many as LitGUI's server passes on
// These come with every Volumio; the others must be among the player's sources. A song of a service that isn't there
// takes Volumio down when it is played by its number (rest_api/playback.js: done() without fail()).
const CORE = ['mpd', 'webradio', 'upnp_browser'];
const FIELDS = ['uri', 'service', 'title', 'artist', 'album', 'albumart', 'type', 'duration', 'trackType'];

/**
 * Where a discovered player is, or null. Discovery takes any address a device at home announces, so: only a literal
 * private IPv4 address. There is no name to look up, so none can change to another address later.
 */
function addressOf(host) {
  const m = /^http:\/\/([\d.]{7,15})$/.exec(String(host));
  return m && isHome(m[1]) ? { host: m[1], port: PORT } : null;
}

/** One request; a redirect or anything else that isn't JSON is an error. Codes: "offline", "refused". */
function ask(address, method, path, body, ms) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const headers = { Accept: 'application/json' };
    if (payload) Object.assign(headers, { 'Content-Type': 'application/json', 'Content-Length': payload.length });
    let timer = null;
    let connecting = null;
    const end = (error, value) => {
      clearTimeout(timer);
      clearTimeout(connecting);
      if (error) reject(error);
      else resolve(value);
      req.destroy();
    };
    const offline = () => end(new Trouble('offline'));
    const req = http.request({ host: address.host, port: address.port, method, path, headers, agent: false }, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (d) => {
        size += d.length;
        if (size > MAX_BYTES) return end(new Trouble('refused'));
        chunks.push(d);
      });
      res.on('error', offline);
      res.on('aborted', offline);
      res.on('end', () => {
        if (res.statusCode !== 200) return end(new Trouble('refused'));
        try {
          end(null, JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch (e) {
          end(new Trouble('refused'));
        }
      });
    });
    req.on('error', offline);
    req.on('socket', (s) => {
      connecting = setTimeout(offline, CONNECT_MS);
      s.once('connect', () => clearTimeout(connecting));
    });
    timer = setTimeout(offline, ms);
    req.end(payload);
  });
}

const number = (v) => (Number.isFinite(Number(v)) && v !== null ? Number(v) : 0);
const isRadio = (s) => s.service === 'webradio' || s.trackType === 'webradio';

/** A Volumio, over its REST. Every error carries the player it came from. */
class Player {
  constructor(zone, address) {
    Object.assign(this, { id: zone.id, name: zone.name, isSelf: zone.isSelf, address });
  }

  async _ask(method, path, body, ms) {
    try {
      const answer = await ask(this.address, method, path, body, ms || ANSWER_MS);
      if (!answer || typeof answer !== 'object' || answer.Error || answer.error) throw new Trouble('refused');
      return answer;
    } catch (e) {
      e.who = this.id;
      throw e;
    }
  }

  /** Is this still the player that was chosen? A router can have given its address to another one. */
  async identify() {
    if (this.isSelf) return;
    const info = await this._ask('GET', '/api/v1/getSystemInfo');
    if (info.id !== this.id) throw new Trouble('offline', { who: this.id });
    this.version = parseInt(info.systemversion, 10) || 0;
  }

  async state() {
    const s = await this._ask('GET', '/api/v1/getState');
    return {
      status: s.status, position: Number.isInteger(s.position) ? s.position : 0, seek: number(s.seek), duration: number(s.duration),
      volume: number(s.volume), fixed: s.disableVolumeControl === true, muted: s.mute === true,
      random: s.random === true, repeat: s.repeat === true, single: s.repeatSingle === true, service: text(s.service, 64), trackType: s.trackType,
      member: s.service === 'multiroom', // plays along in a group, or did: see _left
      app: s.volatile === true || s.disableUiControls === true // AirPlay, a Connect, a UPnP sender: not its own queue
    };
  }

  async queue() {
    const q = (await this._ask('GET', '/api/v1/getQueue')).queue;
    if (!Array.isArray(q)) throw new Trouble('refused', { who: this.id });
    return q.map((it) => it || {});
  }

  command(cmd, ms) {
    return this._ask('GET', '/api/v1/commands/?cmd=' + cmd, undefined, ms);
  }

  /** The song at `place` of its queue. Looks again right before: a song of a service that isn't there takes Volumio down. */
  async playAt(place) {
    const [queue, services] = await Promise.all([this.queue(), this.services()]);
    const song = queue[place];
    if (!song || !titleOf(song) || !services.has(serviceOf(song))) throw new Trouble('no_song', { who: this.id, service: song && song.service });
    return this.command('play&N=' + place, START_MS);
  }

  add(items) {
    return this._ask('POST', '/api/v1/addToQueue', items, ADD_MS);
  }

  /** The names of its sources' services. */
  async services() {
    const lists = ((await this._ask('GET', '/api/v1/browse')).navigation || {}).lists;
    return new Set(CORE.concat((Array.isArray(lists) ? lists : []).map((s) => s && s.plugin_name).filter(Boolean)));
  }

  /** What is in a folder of its music library; [] when there is none. */
  async folder(path) {
    try {
      // encoded twice: Volumio decodes twice
      const answer = await this._ask('GET', '/api/v1/browse?uri=' + encodeURIComponent(encodeURIComponent('music-library/' + path)));
      const list = answer.navigation.lists[0];
      return list && Array.isArray(list.items) ? list.items.filter(Boolean) : [];
    } catch (e) {
      if (e.code === 'offline') throw e;
      return [];
    }
  }
}

/** "NAS/Music/a.flac" of an address in the music library, or null. */
function filePath(uri) {
  const m = /^(?:music-library\/|mnt\/|cue:\/\/)((?:NAS|USB|INTERNAL)\/.+)$/.exec(uri);
  return m ? (uri.startsWith('cue:') ? m[1].replace(/@\d+$/, '') : m[1]) : null;
}

const shareOf = (path) => (/^NAS\/[^/]+\//.exec(path) || [null])[0]; // "NAS/Music/"
const plainUri = (it) => text(it.uri, 4096).replace(/^(music-library|mnt)\//, '');
const titleOf = (it) => text(it.name || it.title, 1000); // as Volumio has it: without one the song isn't really there
const titleFor = (it) => words(it.name, 1000) || words(it.title, 1000) || text(it.uri, 1000);
const serviceOf = (it) => text(it.service, 64) || 'mpd';
/** What a file is called in a folder's list; a song of a cue sheet isn't in it by its own name. */
const fileTitle = (it) => (text(it.uri, 4).startsWith('cue:') ? '' : titleOf(it));
/** Players can be set to show "3 - Title". */
const sameTitle = (a, b) => !a || !b || a.endsWith(b) || b.endsWith(a);

/** The song as Volumio wants it added. `shares`: this player's name of a share -> the other one's. */
function songOf(item, shares) {
  const song = {};
  FIELDS.forEach((f) => { if (item[f] !== undefined && item[f] !== null) song[f] = typeof item[f] === 'string' ? item[f].slice(0, 4096) : item[f]; });
  song.title = titleFor(item);
  ['artist', 'album'].forEach((f) => { if (!words(song[f], 4096)) delete song[f]; });
  const path = filePath(item.uri);
  const share = path && shareOf(path);
  if (share && shares.has(share)) song.uri = item.uri.replace(share, () => shares.get(share));
  return song;
}

/** The path of the same file on `to`, whatever name it has for the share; null when there is none. */
async function findFile(to, path, title) {
  const at = async (p) => {
    const items = await to.folder(p.slice(0, p.lastIndexOf('/')));
    return items.find((i) => i.uri === 'music-library/' + p);
  };
  if (await at(path)) return path;
  const share = shareOf(path);
  if (!share) return null;
  const others = (await to.folder('NAS')).map((i) => /^music-library\/(NAS\/[^/]+)$/.exec(text(i.uri, 4096))).filter(Boolean)
    .map((m) => m[1] + '/').filter((s) => s !== share).slice(0, SHARES);
  for (const other of others) {
    const there = await at(other + path.slice(share.length));
    if (there && sameTitle(title, titleOf(there))) return other + path.slice(share.length);
  }
  return null;
}

/** Did `song` get into the queue, which had `before` items? Volumio doesn't add one that is its last already. */
function gotIn(queue, before, song) {
  const last = queue[queue.length - 1];
  return !!last && !!titleOf(last) && (queue.length > before || plainUri(last) === plainUri(song));
}

/** Is `list` the end of what is in the queue already? Then Volumio doesn't add it. */
const isEnd = (list, queued) => list.length <= queued.length && list.every((s, i) => plainUri(s) === plainUri(queued[queued.length - list.length + i]));

/** How much of `list` to send at once, so that songs that come again (an album twice) all get in. */
function howMany(list, queued) {
  if (!isEnd(list, queued)) return list.length;
  for (let n = list.length - 1; n > 0; n--) {
    const first = list.slice(0, n);
    if (!isEnd(first, queued) && !isEnd(list.slice(n), queued.concat(first))) return n;
  }
  return list.length; // the same song over and over
}

const louder = (then, now) => now.volume > then.volume || (then.muted && !now.muted) || then.fixed !== now.fixed;

// `leaving`: the move of an instance that was stopped (LitGUI switched off and on again) while it is being undone. This file
// is loaded again then (index.js forgetFiles): so it is kept with the process.
const KEPT = Symbol.for('litgui.zones');
const shared = process[KEPT] || (process[KEPT] = { leaving: null });

class Zones {
  /**
   * `devices`: Volumio's discovery, its getDevices(). `speakers`: Volumio's side of speakers.js. `keepFile`: where the
   * queues that moves replaced are kept over a restart. `awayFile`: is there while the speakers can be used from away.
   * The rest is for tests.
   */
  constructor(opts) {
    this.devices = opts.devices;
    this.log = opts.log || (() => {});
    this.addressOf = opts.addressOf || addressOf;
    this.selfAddress = opts.selfAddress || { host: '127.0.0.1', port: PORT };
    this.now = opts.now || Date.now;
    this.sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.changed = opts.changed || (() => {}); // something that Volumio tells the pages nothing about
    this.outputs = () => opts.speakers.outputs();
    this.cast = opts.cast || null;
    this.awayRoute = opts.awayRoute || null; // away-route.js
    this.quietMs = opts.quietMs; // for tests
    this.grouped = () => this._selfGrouped();
    this.speakers = new Speakers(opts.speakers, this);
    this.plans = new Map(); // id -> { from, to, at, volume, fixed, muted, songs, app }
    this.kept = new Map(); // player id -> { queue, state, at, sent }: what a move replaced, and what came instead
    this.awayFile = opts.awayFile || null;
    this.keepFile = opts.keepFile || null;
    this._load();
    this.job = null; // the last move or put back
    const { leaving } = shared;
    this.after = leaving && !leaving.outcome ? leaving : null; // it still writes what is kept
  }

  /** What is asked, or null: an operation of OPS with exactly its fields. */
  _parse(body) {
    const op = body && typeof body === 'object' && Object.prototype.hasOwnProperty.call(OPS, body.op) ? body.op : null;
    const keys = op ? Object.keys(OPS[op]) : [];
    return op && Object.keys(body).length === keys.length + 1 && keys.every((k) => OPS[op][k](body[k])) ? op : null;
  }

  /** From away. Resolves the answer; rejects with "bad_request" for anything but the four operations. */
  async away(body) {
    // On or Off although someone at home may be using it: only said with the command itself
    let anyway = !!body && body.op === 'output' && body.anyway === true;
    if (anyway) {
      body = Object.assign({}, body);
      delete body.anyway;
    }
    const op = this._parse(body);
    if (!AWAY.includes(op)) throw 'bad_request';
    const away = this._isAway();
    try {
      if (op === 'list') {
        if (!away) return { ok: true, away, speakers: { items: [] } };
        await this.speakers.look();
        return { ok: true, away, speakers: { items: this.speakers.list(true).items.slice(0, AWAY_ITEMS).map((i) => (i.fixed || isGroup(i.id) ? Object.assign(i, { volume: null }) : i)) } }; // (nothing to change)
      }
      if (!away) throw new Trouble('away_off');
      if (isGroup(body.id) && !(op === 'output' && !body.on)) throw new Trouble('group');
      switch (op) {
        case 'volume':
          return await this.speakers.step(body.id, body.step, body.seen, LIMIT);
        case 'mute': return await this.speakers.mute(body.id, body.on, LIMIT);
        default:
          anyway = anyway && this.speakers.answered(body.id);
          if (body.on && this._selfGrouped()) throw new Trouble('grouped'); // Volumio would end the group for it
          return await this.speakers.turn(body.id, body.on, LIMIT, anyway);
      }
    } catch (e) {
      const { reason } = this._refusal(e);
      if (reason === 'in_use' && op === 'output') this.speakers.ask(body.id);
      return { ok: false, reason };
    }
  }

  _isAway() {
    return !!this.awayFile && fs.existsSync(this.awayFile);
  }

  _setAway(on) {
    if (!this.awayFile) throw new Trouble('failed');
    if (on) fs.writeFileSync(this.awayFile, '');
    else {
      fs.rmSync(this.awayFile, { force: true });
      this.speakers.awayEnds();
    }
    return { ok: true };
  }

  /** From the player's own page at home. Resolves { status, body }. */
  async handle(body) {
    const op = this._parse(body);
    if (!op) return { status: 400, body: { error: 'bad_request' } };
    try {
      switch (op) {
        case 'look':
        case 'list':
          await this.speakers.known();
          if (op === 'look') await this.speakers.look();
          return { status: 200, body: this.list() };
        case 'check': return { status: 200, body: await this.check(body.from, body.to) };
        case 'move': return { status: 200, body: this.move(body.plan) };
        case 'putBack': return { status: 200, body: this.putBack(body.id) };
        case 'output':
          // Volumio would end the group for it without a word
          if (body.on && this._selfGrouped()) throw new Trouble('group_first');
          return { status: 200, body: await this.speakers.turn(body.id, body.on) };
        case 'volume': return { status: 200, body: await this.speakers.step(body.id, body.step, body.seen) };
        case 'mute': return { status: 200, body: await this.speakers.mute(body.id, body.on) };
        case 'away': return { status: 200, body: this._setAway(body.on) };
        default: return { status: 200, body: await this.setPlaying(body.id, op === 'play') };
      }
    } catch (e) {
      return { status: 200, body: this._refusal(e) };
    }
  }

  _refusal(e) {
    if (!(e instanceof Trouble)) this.log('zones: ' + (e && e.stack ? e.stack : e));
    return { ok: false, reason: e.code && e instanceof Trouble ? e.code : 'failed', who: e.who, service: e.service };
  }

  _load() {
    if (!this.keepFile) return;
    try {
      const kept = JSON.parse(fs.readFileSync(this.keepFile, 'utf8'));
      kept.forEach(([id, k]) => {
        if (!isId(id) || !Array.isArray(k.queue) || !Array.isArray(k.sent) || !k.state || !Number.isFinite(k.at)) return;
        k.at = Math.min(k.at, this.now()); // a Pi has no clock of its own: after a start it can be behind for a while
        this.kept.set(id, k);
      });
    } catch (e) {
      // none, or not readable
    }
    this._forget();
  }

  /** What was kept long enough. */
  _forget() {
    if (this.after && this.after.outcome) {
      this.after = null;
      this.kept.clear();
      this._load();
    }
    const { size } = this.kept;
    this.kept.forEach((k, id) => { if (this.now() - k.at > KEEP_MS) this.kept.delete(id); });
    if (this.kept.size < size) this._save();
  }

  /** Before a queue is emptied: this player can restart at any moment. */
  async _save() {
    if (!this.keepFile) return;
    try {
      await fs.promises.writeFile(this.keepFile + '.new', JSON.stringify([...this.kept]), { mode: 0o600 });
      await fs.promises.rename(this.keepFile + '.new', this.keepFile);
    } catch (e) {
      this.log('zones: the replaced queue is only in memory: ' + e.message);
    }
  }

  _zones() {
    const found = this.devices();
    const seen = new Set();
    return (found && Array.isArray(found.list) ? found.list : []).filter((d) => {
      if (!d || typeof d.id !== 'string' || !ID.test(d.id) || seen.has(d.id)) return false;
      return seen.add(d.id);
    });
  }

  list() {
    const now = this.now();
    this._forget();
    const job = this.job && (!this.job.outcome || now - this.job.ended < SHOW_MS) ? Object.assign({}, this.job) : null;
    return Object.assign({
      ok: true,
      zones: this._zones().map((d) => {
        const own = this._outputs().find((o) => o.id === d.id);
        const over = own && own.state && own.state.service === 'multiroom' && !this._group(d.id);
        const s = over ? { volume: (d.state || {}).volume, mute: (d.state || {}).mute, status: 'stop' } : d.state || {};
        const kept = this.kept.get(d.id);
        const group = this._group(d.id);
        return Object.assign({
          id: d.id, name: words(d.name, 100), isSelf: d.isSelf === true, status: text(s.status, 16),
          title: words(s.track, 500), artist: words(s.artist, 500), art: this._art(d, s.albumart),
          volume: number(s.volume), fixed: d.volumeAvailable === false, muted: s.mute === true,
          kept: kept ? { songs: kept.queue.length, plays: kept.state.status === 'play' && !kept.state.app } : null
        }, group ? { group } : {});
      }),
      speakers: this.speakers.list(true),
      away: this._isAway(),
      job
    }, this.awayRoute && this.awayRoute.isOpen() ? { awayOpen: true } : {}); // LitGUI's server passes it on
  }

  /** The page loads it: from the player itself or from the web, not from another address at home. */
  _art(d, url) {
    const m = /^https?:\/\/([^/:?#@\\]+)[:/]/.exec(text(url, 2048));
    return m && (d.host === 'http://' + m[1] || /\.[a-z]+$/i.test(m[1])) ? url : '';
  }

  _player(id) {
    const d = this._zones().find((z) => z.id === id);
    const address = d && (d.isSelf === true ? this.selfAddress : this.addressOf(d.host));
    if (!address) throw new Trouble('offline', { who: id });
    return new Player({ id, name: words(d.name, 100), isSelf: d.isSelf === true }, address);
  }

  /** What Volumio's list of outputs has about the players, by id. */
  _outputs() {
    try {
      const list = (this.outputs() || {}).availableOutputs;
      return (Array.isArray(list) ? list : []).filter((o) => o && o.type === 'multiroomSync');
    } catch (e) {
      return []; // a Volumio without outputs
    }
  }

  /** The id of the player that leads it, also its own; null: none. */
  _leader(id) {
    const own = this._outputs().find((o) => o.id === id);
    return own && own.enabled === true && typeof own.leader === 'string' && own.leader ? own.leader : null;
  }

  /**
   * Its part in a group made in Volumio: "leads", "member", or null. After a failed group a player can stay its own leader
   * for good: without a member that is no group.
   */
  _group(id) {
    if (this._outputs().some((o) => o.id !== id && this._leader(o.id) === id)) return 'leads';
    const leader = this._leader(id);
    return leader && leader !== id ? 'member' : null;
  }

  /**
   * A player that has left a group goes on saying in its own state that it plays along, with the group's last song and even
   * "play", though it is silent. So the list decides, and the state only for a player that isn't in it.
   */
  _left(id, state) {
    return state.member && this._outputs().some((o) => o.id === id) && !this._group(id);
  }

  _selfGrouped() {
    return this._zones().some((d) => d.isSelf === true && this._group(d.id));
  }

  /** Also for the one that leads: what a move or an empty queue does to its group isn't known. */
  _notGrouped(id, state) {
    if (this._group(id) || (state && state.member && !this._left(id, state))) throw new Trouble('grouped', { who: id });
  }

  get _running() {
    return [this.job, shared.leaving].find((j) => j && !j.outcome) || null;
  }

  get _busy() {
    return !!this._running;
  }

  async _until(ms, test) {
    const end = this.now() + ms;
    for (;;) {
      if (await test()) return true;
      if (this.now() >= end) return false;
      await this.sleep(POLL_MS);
    }
  }

  /** LitGUI is being switched off: a move under way is undone, one that is done isn't watched any more. */
  stop() {
    this.speakers.stop();
    if (!this.job || this.job.outcome) return;
    this.job.stop = true;
    shared.leaving = this.job;
  }

  // -- Play and Pause --

  async setPlaying(id, on) {
    const job = this._running;
    if (job && (job.from === id || job.to === id)) {
      if (job.step !== 'watching') throw new Trouble('busy');
      job.taken = true; // from here on it is as the user wants it
    }
    const member = () => { if (this._group(id) === 'member') throw new Trouble('grouped', { who: id }); };
    member();
    const p = this._player(id);
    await p.identify();
    const s = await p.state();
    if (s.member) {
      member();
      if (!this._left(id, s)) throw new Trouble('grouped', { who: id });
      if (on) await this._wake(p);
      return { ok: true };
    }
    if ((s.status === 'play') === on) return { ok: true };
    if (!on) {
      if (!(await this._quiet(p, s))) throw new Trouble('no_effect', { who: id });
      return { ok: true };
    }
    // Volumio's play ends the session of an app; its toggle lets the app go on
    if (!s.app && !(await p.queue()).length) throw new Trouble('empty', { who: id });
    await p.command(s.app ? 'toggle' : 'play');
    if (!(await this._until(STOP_MS, async () => (await p.state()).status === 'play'))) throw new Trouble('no_effect', { who: id });
    return { ok: true };
  }

  /**
   * Play on a player that has left a group. Volumio's "play" ends that state, but starts nothing while it is taken for
   * playing; only then it tells its place in the queue, and "play" with a place stops first and starts in any case.
   */
  async _wake(p) {
    if (!(await p.queue()).length) throw new Trouble('empty', { who: p.id });
    await p.command('play');
    if (!(await this._until(STOP_MS, async () => !(await p.state()).member))) throw new Trouble('no_effect', { who: p.id });
    const { position } = await p.state();
    await p.playAt(position);
    await this._plays(p, position);
  }

  /** Radio is stopped, as Volumio's own button does. Resolves whether it is quiet. */
  async _quiet(p, s) {
    await p.command(isRadio(s) && !s.app ? 'stop' : 'pause');
    return this._until(STOP_MS, async () => (await p.state()).status !== 'play');
  }

  // -- Play here --

  /** Both players as they are, and how `to` gets the song. Changes nothing; throws what is in the way. */
  async _examine(fromId, toId) {
    const from = this._player(fromId);
    const to = this._player(toId);
    if (from.isSelf === to.isSelf) throw new Trouble('failed');
    [from, to].forEach((p) => this._notGrouped(p.id));
    const look = async (p) => {
      await p.identify();
      if (!p.isSelf && p.version < 3) throw new Trouble('too_old', { who: p.id });
      const state = await p.state();
      return { state, queue: await p.queue() };
    };
    const [a, b] = await Promise.all([look(from), look(to)]);
    this._notGrouped(from.id, a.state);
    this._notGrouped(to.id, b.state);
    if (a.state.member) throw new Trouble('empty', { who: from.id });
    if (b.state.member) b.state.status = 'stop'; // what it says it plays is long over
    if (a.state.app) throw new Trouble('app', { who: from.id, service: a.state.service });
    const song = a.queue[a.state.position];
    if (!song || typeof song.uri !== 'string' || !song.uri) throw new Trouble('empty', { who: from.id });
    if (song.uri.startsWith('cdda:')) throw new Trouble('cd', { who: from.id });
    const services = await to.services();
    const service = serviceOf(song);
    if (!services.has(service)) throw new Trouble('no_service', { who: to.id, service });
    const shares = new Map();
    const path = filePath(song.uri);
    if (path) {
      const there = await findFile(to, path, fileTitle(song));
      if (!there) throw new Trouble('no_file', { who: to.id });
      if (shareOf(path)) shares.set(shareOf(path), shareOf(there));
    }
    return { from, to, a, b, song, services, shares };
  }

  async check(fromId, toId) {
    if (this._busy) throw new Trouble('busy');
    const { from, to, a, b, song } = await this._examine(fromId, toId);
    const now = this.now();
    this.plans.forEach((p, id) => { if (now - p.at > PLAN_MS) this.plans.delete(id); });
    const { volume, fixed, muted } = b.state;
    const app = b.state.app && b.state.status === 'play';
    const plan = crypto.randomBytes(16).toString('hex');
    this.plans.set(plan, { from: from.id, to: to.id, at: now, volume, fixed, muted, songs: b.queue.length, app });
    const older = this._earlier(to.id, b.queue);
    const radio = isRadio(song) || !(a.state.duration > 0);
    return {
      ok: true, plan, from: from.id, to: to.id, title: titleFor(song), songs: a.queue.length, radio,
      seconds: radio ? 0 : Math.floor(a.state.seek / 1000), volume, fixed, muted, replaces: b.queue.length,
      earlier: older && b.queue.length ? older.queue.length : null, // what Put back returns when these songs came with a move
      app: app ? b.state.service || 'app' : null
    };
  }

  move(planId) {
    if (this._busy) throw new Trouble('busy');
    const plan = this.plans.get(planId);
    this.plans.delete(planId);
    if (!plan || this.now() - plan.at > PLAN_MS) throw new Trouble('changed');
    return this._start({ kind: 'move', from: plan.from, to: plan.to }, (job) => this._move(plan, job));
  }

  /** What is kept for a room whose queue came with an earlier move, or is empty. */
  _earlier(id, queue) {
    this._forget();
    const older = this.kept.get(id);
    return older && queue.every((it) => older.sent.includes(plainUri(it))) ? older : null;
  }

  putBack(id) {
    if (this._busy) throw new Trouble('busy');
    this._forget();
    const kept = this.kept.get(id);
    if (!kept) throw new Trouble('changed');
    this._notGrouped(id);
    return this._start({ kind: 'putBack', from: null, to: id }, async (job) => {
      const to = this._player(id);
      await to.identify();
      job.leftOut = await this._restore(to, kept);
      if (job.leftOut) return; // still kept: a disk or a service may come back
      this.kept.delete(id);
      await this._save();
    });
  }

  _start(what, run) {
    const job = this.job = Object.assign({ id: crypto.randomBytes(8).toString('hex'), step: 'checking', done: 0, total: 0, outcome: null }, what);
    run(job).then(() => { job.outcome = 'ok'; }, (e) => {
      const { reason, who, service } = this._refusal(e);
      Object.assign(job, { outcome: 'failed', reason, who, service });
    }).then(() => { job.ended = this.now(); });
    return { ok: true, job: Object.assign({}, job) };
  }

  async _move(plan, job) {
    const go = () => { if (job.stop) throw new Trouble('stopped'); };
    const leader = this._leader(plan.to);
    const seen = await this._examine(plan.from, plan.to);
    const { from, to, a, b, services, shares } = seen;
    if (louder(plan, b.state) || (b.queue.length && !plan.songs) || (b.state.app && b.state.status === 'play' && !plan.app)) throw new Trouble('changed', { who: to.id });
    await this._otherShares(to, a.queue, shares);

    // What goes along, and where the song that plays is in it.
    const at = a.state.position;
    const goes = (it) => typeof it.uri === 'string' && !!it.uri && !it.uri.startsWith('cdda:') && services.has(serviceOf(it));
    const before = a.queue.slice(0, at).filter(goes).map((it) => songOf(it, shares));
    const after = a.queue.slice(at + 1).filter(goes).map((it) => songOf(it, shares));
    const song = songOf(seen.song, shares);
    Object.assign(job, { total: before.length + 1 + after.length, played: a.state.status === 'play' });

    // Can it play this song at all? Asked with the song alone, behind its own queue: a "no" changes nothing.
    go();
    try {
      await this._addOne(to, song, b.queue.length);
    } catch (e) {
      job.trial = e.code !== 'no_song'; // it can have got in all the same
      throw e;
    }

    // Looked at again right before its queue is emptied: someone can have made a group meanwhile.
    try {
      this._notGrouped(to.id, await to.state());
      // a new group: its leader is in the list a moment before the first member
      const now = this._leader(to.id);
      if (now && now !== leader) throw new Trouble('grouped', { who: to.id });
    } catch (e) {
      job.trial = true;
      throw e;
    }

    // Kept for "Put back": the other room's own queue, not what an earlier move put there.
    const own = { queue: b.queue, state: b.state, at: this.now(), sent: [] };
    const ours = this._earlier(to.id, b.queue);
    const kept = ours || own;
    kept.at = this.now();
    kept.sent = [...new Set(kept.sent.concat(before.concat(song, after).map(plainUri)))];
    if (kept.queue.length) this.kept.set(to.id, kept);
    else this.kept.delete(to.id);
    await this._save();
    try {
      job.step = 'sending';
      const end = this.now() + FILL_MS;
      await to.command('clearQueue');
      await this._fill(to, before, [], end, job);
      const place = (await this._addOne(to, song, (await to.queue()).length)) - 1;
      job.done++;
      await this._fill(to, after, before.concat(song), end, job);
      const queue = await to.queue();

      job.step = 'starting';
      // `from` plays on meanwhile: where its present song is on `to`. At its end it says "stop" and position 0.
      const placeOf = (s) => {
        if (s.status !== 'play') return place;
        const i = place + s.position - at;
        const there = queue[i];
        const here = a.queue[s.position];
        return !s.app && here && there && titleOf(there) && plainUri(there) && plainUri(there) === plainUri(songOf(here, shares)) ? i : place;
      };
      job.synced = await this._begin(to, from, placeOf, a.state, b.state, job);
      go();

      job.step = 'pausing';
      const paused = await this._hush(from);
      job.both = paused === false;
      job.leftOut = Math.max(0, a.queue.length - queue.length);
      job.step = 'watching';
      const stopped = await this._stops(to, queue.length, job);
      if (stopped) {
        if (paused !== null) job.silent = !(await this._playAgain(from));
        throw new Trouble(stopped, { who: to.id });
      }
    } catch (e) {
      // `to` gets its own back. If it can't be reached, what it had stays in `kept`.
      job.step = 'undoing';
      try {
        const missing = await this._restore(to, own);
        job.restored = true;
        job.missing = missing;
        if (!ours && !missing) this.kept.delete(to.id);
        await this._save();
      } catch (e2) {
        this._refusal(e2);
        job.restored = false;
      }
      throw e;
    }
  }

  /** Adds a song that has to get in. Resolves how long the queue is then. */
  async _addOne(to, song, before) {
    await to.add([song]).catch((e) => { if (e.code !== 'refused') throw e; });
    const queue = await to.queue();
    if (!gotIn(queue, before, song)) throw new Trouble('no_song', { who: to.id, service: song.service });
    return queue.length;
  }

  /** The names `to` has for the other shares in the queue. */
  async _otherShares(to, queue, shares) {
    const samples = new Map();
    queue.forEach((it) => {
      const path = filePath(text(it.uri, 4096));
      const share = path && shareOf(path);
      if (!share || shares.has(share)) return;
      if (!samples.has(share) && samples.size >= SHARES) return;
      const list = samples.get(share) || [];
      if (list.length < 3) samples.set(share, list.concat({ path, title: fileTitle(it) }));
    });
    for (const [share, list] of samples) {
      for (const { path, title } of list) {
        const there = await findFile(to, path, title);
        if (!there) continue;
        shares.set(share, shareOf(there));
        break;
      }
    }
  }

  /** Adds the songs in portions behind those in `queued`. One that Volumio can't take is left out: it refuses the whole portion then. */
  async _fill(to, songs, queued, end, job) {
    let portion = [];
    let bytes = 0;
    const send = async (list) => {
      if (!list.length) return;
      if (job && job.stop) throw new Trouble('stopped');
      if (this.now() > end) throw new Trouble('too_long', { who: to.id });
      try {
        await to.add(list);
      } catch (e) {
        if (e.code !== 'refused') throw e;
        if (list.length === 1) return;
        const half = list.length >> 1;
        await send(list.slice(0, half));
        await send(list.slice(half));
      }
    };
    const flush = async () => {
      const n = howMany(portion, queued);
      await send(portion.slice(0, n));
      await send(portion.slice(n));
      queued = queued.concat(portion);
      if (job) job.done += portion.length;
      portion = [];
      bytes = 0;
    };
    for (const song of songs) {
      const size = Buffer.byteLength(JSON.stringify(song));
      if (portion.length === PORTION || bytes + size > PORTION_BYTES) await flush();
      portion.push(song);
      bytes += size;
    }
    await flush();
  }

  /** Shuffle and Repeat as in `want`; `is`: as they are. */
  async _modes(p, want, is) {
    if (want.random !== is.random) await p.command('random&value=' + want.random);
    if (want.repeat !== is.repeat || is.single) await p.command('repeat&value=' + want.repeat); // (also ends "repeat one")
  }

  /** `to` starts where `from` is. Resolves whether it is at the same second. */
  async _begin(to, from, placeOf, want, is, job) {
    // while an app has the player, these two would go to the app
    if (!is.app) await this._modes(to, want, is);
    let place;
    let now = await from.state();
    for (let again = 1; ; again--) {
      place = placeOf(now);
      await to.playAt(place);
      await this._plays(to, place, job);
      now = await from.state();
      if (placeOf(now) === place || !again) break; // else `from` went on to the next song meanwhile
    }
    if (is.app) await this._modes(to, want, await to.state());
    if (placeOf(now) !== place) return false;
    if (isRadio(now) || !(now.duration > 0)) return true;
    return this._seek(to, place, now.seek);
  }

  /** Playing the song at `place`, for a while. One that can't be played is skipped by Volumio. */
  async _plays(p, place, job) {
    let since = null;
    let trouble = new Trouble('no_start', { who: p.id });
    const ok = await this._until(START_MS, async () => {
      if (job && job.stop) throw new Trouble('stopped');
      let s;
      try {
        s = await p.state();
      } catch (e) {
        trouble = e;
        since = null;
        return false;
      }
      if (s.position !== place) throw new Trouble('no_start', { who: p.id });
      if (s.status !== 'play') since = null;
      else if (since === null) since = this.now();
      return since !== null && this.now() - since >= STEADY_MS;
    });
    if (!ok) throw trouble;
  }

  async _seek(p, place, ms) {
    const seconds = Math.floor(ms / 1000);
    if (seconds < 2) return true;
    await p.command('seek&position=' + seconds);
    await this._plays(p, place);
    return (await p.state()).seek > (seconds - 2) * 1000;
  }

  /** Pauses the first player. true: it did; null: nothing to pause; false: it can't be told. */
  async _hush(from) {
    try {
      const s = await from.state();
      if (s.app || s.status !== 'play') return null;
      return await this._quiet(from, s);
    } catch (e) {
      return false;
    }
  }

  /** After the pause: why `to` doesn't play any more, or null. Not at the end of its queue: there it may stop. */
  async _stops(to, length, job) {
    const end = this.now() + AFTER_MS;
    let gone = 0;
    while ((this.now() < end || gone) && !job.taken && !job.stop) { // a bad look isn't left open
      const s = await to.state().catch(() => null);
      if (s && s.position === length - 1 && s.duration > 0 && s.duration * 1000 - s.seek < AFTER_MS + 5000) return null;
      gone = !s || s.status === 'stop' ? gone + 1 : 0;
      if (gone === GONE) return s ? 'no_start' : 'offline';
      await this.sleep(AFTER_POLL_MS);
    }
    return null;
  }

  /** Resolves whether it plays. */
  async _playAgain(p) {
    for (let i = 0; i < 5; i++) {
      try {
        if ((await p.state()).status !== 'play') await p.command('play');
        if (await this._until(3000, async () => (await p.state()).status === 'play')) return true;
      } catch (e) {
        await this.sleep(1000);
      }
    }
    return false;
  }

  /** The queue a player had before a move. It plays on only if it was playing then. Resolves how many songs are missing. */
  async _restore(p, kept) {
    const { queue, state } = kept;
    const songs = queue.filter((it) => it && typeof it.uri === 'string').map((it) => songOf(it, new Map()));
    const is = await p.state();
    this._notGrouped(p.id, is);
    await p.command('clearQueue');
    await this._fill(p, songs, [], this.now() + FILL_MS);
    if (!is.app) await this._modes(p, state, is);
    const now = await p.queue();
    const missing = Math.max(0, queue.length - now.length);
    const there = now[state.position];
    if (state.status !== 'play' || state.app || !there || plainUri(there) !== plainUri(queue[state.position])) return missing;
    try {
      await p.playAt(state.position);
      await this._plays(p, state.position);
      if (!isRadio(state) && state.duration > 0) await this._seek(p, state.position, state.seek);
    } catch (e) {
      this._refusal(e); // its songs are back; the list shows that it doesn't play
    }
    return missing;
  }
}

module.exports = { Zones, addressOf };

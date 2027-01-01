'use strict';

/**
 * AI playlists on the player's own page (POST /api/ai, litgui.js), for everybody at home. No signature here, so instead:
 *
 * - The owner has allowed it on litgui.com ("home" in ai-history.json, off by default) and has agreed to AI's terms as
 *   LitGUI's server asks for them now.
 * - Only looking, building, placing and cancelling. The owner's things (terms, sources, history, this switch) stay on
 *   litgui.com.
 * - At most DAY_MAX lists a day (UTC), counted here and kept over restarts. The account's own limits stay on top.
 * - Each page has a number of its own (`page`). A list is told, placed and cancelled only for the page that asked for it.
 *
 * It isn't a method of the plugin, so Volumio's pluginEndpoint and callMethod (port 3000, and the tunnel) don't reach it.
 */

const fs = require('fs');
const path = require('path');

const DAY_MAX = 10; // lists a day at home; the page has the same number
const DAY_MS = 86400000;
const MINUTE_MAX = 6; // builds a minute: one that fails before the first question to the AI isn't one of the ten
const CLOCK_S = 60;
const FILE = 'ai-home.json';
const PAGE = /^[0-9a-f]{32}$/;
const OPS = ['status', 'build', 'place', 'cancel'];
const HTTP = {
  bad_request: 400,
  home_off: 403,
  job_not_found: 404,
  consent_required: 409,
  state_changed: 409,
  already_placed: 409,
  home_waiting: 409,
  away_waiting: 409,
  stale_gen: 409,
  not_enough_matches: 422,
  busy: 429,
  rate_limited: 429,
  home_limit: 429,
  queue_failed: 502,
  clock: 503,
  ai_not_ready: 503,
  ai_uncertain: 503
};

class AiHome {
  /** ai: the AiRadio this belongs to; parse(data): its op or null; fail(code): throws its error. */
  constructor(ai, { parse, fail }) {
    this.ai = ai;
    this.parse = parse;
    this.fail = fail;
    this.builds = []; // when, in the last minute (monotonic ms)
  }

  get on() {
    return this.ai.state.home === true;
  }

  /** Allowed, and agreed to in the version the server wants? */
  get open() {
    const min = this.ai.state.consentMin;
    return this.on && this.ai._consentCurrent(Number.isSafeInteger(min) ? min : 0);
  }

  /** Resolves { status, body } like LitGUI's server does for the cloud player's page. */
  async handle(body) {
    try {
      return { status: 200, body: await this._run(body) };
    } catch (e) {
      const code = this.ai._rejection(e);
      const error = typeof code === 'string' ? code : code.code;
      return { status: HTTP[error] || 500, body: { error, ...(error === 'stale_gen' && { gens: code.gens }) } };
    }
  }

  _run(body) {
    const { ai, fail } = this;
    const { page, ...data } = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
    if (!OPS.includes(data.op) || typeof page !== 'string' || !PAGE.test(page) || 'auth' in data || 'owner' in data || 'consentMin' in data) fail('bad_request');
    const op = this.parse({ auth: null, owner: null, ...data });
    if (!op) fail('bad_request');
    const tok = ai._token();
    if (!tok) fail('ai_not_ready');
    ai._ensureIdentity(tok); // linked to another account: nothing the last owner allowed counts any more
    if (op.op === 'status') return this._status(op, tok, page);
    if (!this.on) fail('home_off');
    if (!this.open) fail('consent_required');
    if (op.op === 'build') return this._build(op, tok, page);
    const job = ai._jobFor(op.jobId, op.jobToken);
    if (!job || job.page !== page) fail('job_not_found');
    return ai._dispatch(op, tok);
  }

  /** Not allowed: only that, and nothing about the player. A list of another page isn't mentioned. */
  async _status(op, tok, page) {
    const { ai } = this;
    const open = this.open;
    const s = await ai._dispatch({ op: 'status', consentMin: ai.state.consentMin, brief: op.brief || !open }, tok);
    s.home = this.on;
    if (!open) return { enabled: false, consent: s.consent, home: s.home, uncertain: s.uncertain, gens: s.gens, radio: { on: false } };
    if (!ai.job || !s.job || s.job.id !== ai.job.id || ai.job.page !== page) delete s.job;
    return s;
  }

  _build(op, tok, page) {
    const { ai, fail } = this;
    const now = ai.mono();
    this.builds = this.builds.filter((at) => at > now - 60000);
    if (this.builds.length >= MINUTE_MAX) fail('rate_limited');
    this.builds.push(now); // the refused ones too, and for all pages together
    ai._expireReady();
    if (ai.job && ai.job.phase === 'ready' && ai.job.page !== page) fail(ai.job.page ? 'home_waiting' : 'away_waiting'); // somebody else's list
    if (this._used().n >= DAY_MAX) fail('home_limit');
    return ai._dispatch({ ...op, page, consentMin: ai.state.consentMin }, tok);
  }

  // -- the count --

  /**
   * Today by the server's time, as far as this player knows it. A player without a clock of its own starts in the past:
   * then nothing is counted, and no file is taken for a broken one.
   */
  _today() {
    const { ai, fail } = this;
    const now = ai.now() / 1000 - ai.skew;
    if (!ai.tok || now < ai.tok.iat - CLOCK_S) fail('clock');
    return Math.floor((now * 1000) / DAY_MS);
  }

  get _file() {
    return path.join(this.ai.dataDir, FILE);
  }

  /** { day, n, lost? } or null: missing, broken, or from more than a day ahead. */
  _read(today) {
    const { io } = this.ai;
    let fd = null;
    try {
      fd = io.open(this._file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
      const c = JSON.parse(io.read(fd, 256).toString('utf8'));
      return Number.isSafeInteger(c.day) && Number.isSafeInteger(c.n) && c.n >= 0 && c.day <= today + 1 ? c : null;
    } catch (e) {
      return null;
    } finally {
      if (fd !== null) io.close(fd);
    }
  }

  /** On the disk, or it throws. */
  _write(c) {
    const { io, dataDir } = this.ai;
    const next = this._file + '.new';
    const fd = io.open(next, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC | (fs.constants.O_NOFOLLOW || 0), 0o640);
    try {
      io.write(fd, JSON.stringify(c));
      io.fdatasync(fd);
    } finally {
      io.close(fd);
    }
    io.rename(next, this._file);
    io.fsyncDir(dataDir);
  }

  /** A count that is lost is used up for today; tomorrow it starts again by itself. */
  _used() {
    const today = this._today();
    const c = this._read(today);
    if (c) return c.day < today ? { day: today, n: 0 } : c;
    const lost = { day: today, n: DAY_MAX, lost: true };
    try {
      this._write(lost);
    } catch (e) {
      this.ai.log('[LitGUI] The count of AI playlists at home can\'t be kept: ' + e.code);
    }
    return lost;
  }

  /** One list more, right before the AI is asked for the first time. Kept first, or it isn't asked. Returns its day. */
  spend() {
    const c = this._used();
    if (c.n >= DAY_MAX) this.fail('home_limit');
    try {
      this._write({ day: c.day, n: c.n + 1 });
    } catch (e) {
      this.ai.log('[LitGUI] The count of AI playlists at home can\'t be kept: ' + e.code);
      this.fail('count_failed');
    }
    this.ai.log(`[LitGUI] AI playlist from the player's own page: ${c.n + 1} of ${DAY_MAX} today`);
    return c.day;
  }

  /**
   * The list counted on `day` doesn't count after all: the AI can't have been asked, because no connection was made
   * (neverSent). A count that is lost, or of another day by now, stays as it is.
   */
  giveBack(day) {
    try {
      const c = this._read(day);
      if (!c || c.lost || c.day !== day || c.n < 1) return;
      this._write({ day, n: c.n - 1 });
      this.ai.log('[LitGUI] No connection to LitGUI, so that list isn\'t counted');
    } catch (e) {
      // it stays counted
    }
  }

  /** The owner allows it: a count that was lost starts again. One that is there stays, also after off and on. */
  allowed() {
    try {
      const today = this._today();
      const c = this._read(today);
      if (!c || c.lost) this._write({ day: today, n: 0 });
    } catch (e) {
      // the first list says so
    }
  }
}

/**
 * Did the request surely never leave the player? Only when its name wasn't found or no connection was made. After that,
 * whatever happens and whatever comes back, the AI may have been asked. (Several addresses tried: all of them.)
 */
const neverSent = (e) => (Array.isArray(e?.errors) && e.errors.length ? e.errors.every(neverSent) : ['getaddrinfo', 'connect'].includes(e?.syscall));

module.exports = { AiHome, neverSent, DAY_MAX };

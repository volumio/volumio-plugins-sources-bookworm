'use strict';

const fs = require('fs');
const { spawn } = require('child_process');

const QUERY_TIMEOUT_MS = 120000;
const MAX_ERROR_LINES = 400;

/**
 * The library index: a SQLite database with every music file below the music folders (see libindex.py).
 *  - a scan runs in the background (one child process) and only reads files that are new or changed;
 *  - checks (queries) and status are short one-off calls;
 *  - refresh() updates a few files after this plugin changed them, so no full scan is needed.
 */
class LibraryIndex {
  constructor({ script, dbFile, getRoots, logger, python }) {
    this.script = script;
    this.dbFile = dbFile;
    this.getRoots = getRoots;
    this.logger = logger || { info() {}, warn() {}, error() {} };
    this.python = python || 'python3';
    this.job = null;       // the last or running scan
    this.child = null;     // the scan process
    this.children = new Set();
    this.refreshQueue = Promise.resolve();
    this.queryList = null;
    this.statusCache = null; // what the database said last; used while a scan runs
    this.stopped = false;
  }

  /** One short call: sends the request, returns the (last) JSON line of the answer. */
  _run(request, timeoutMs) {
    return new Promise((resolve, reject) => {
      if (this.stopped) {
        reject(new Error('The library index is stopped'));
        return;
      }
      const child = spawn(this.python, [this.script], { stdio: ['pipe', 'pipe', 'pipe'], env: process.env });
      this.children.add(child);
      const out = [];
      const err = [];
      const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs || QUERY_TIMEOUT_MS);
      child.stdout.on('data', (d) => out.push(d));
      child.stderr.on('data', (d) => err.push(d));
      child.on('error', (e) => {
        clearTimeout(timer);
        this.children.delete(child);
        reject(e);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        this.children.delete(child);
        const lines = Buffer.concat(out).toString('utf8').split('\n').filter((l) => l.trim());
        try {
          const reply = JSON.parse(lines[lines.length - 1]);
          if (reply.type === 'error') reject(new Error(reply.message));
          else resolve(reply);
        } catch (e) {
          const detail = Buffer.concat(err).toString('utf8').trim().split('\n').pop();
          reject(new Error(`Library index failed (exit ${code}): ${detail || 'no output'}`));
        }
      });
      child.stdin.on('error', () => {});
      child.stdin.end(JSON.stringify(request));
    });
  }

  hasIndex() {
    return fs.existsSync(this.dbFile);
  }

  // ------------------------------------------------------------ scan

  jobState() {
    if (!this.job) return { running: false };
    const state = Object.assign({}, this.job);
    // how long ago the scan last reported anything (a scan stuck on one file stops reporting)
    state.idleSeconds = state.running ? Math.round((Date.now() - state.updatedAt) / 1000) : 0;
    return state;
  }

  startScan(options) {
    const opts = options || {};
    if (this.stopped) throw new Error('The library index is stopped');
    if (this.job && this.job.running) throw new Error('A scan is already running');
    const roots = this.getRoots();
    if (!roots.length) throw new Error('No music folders are set');
    const job = {
      running: true, full: !!opts.full, phase: 'walk', files: 0, done: 0, total: 0, startedAt: Date.now(), updatedAt: Date.now(), current: '', finishedAt: null,
      status: 'running', result: null, error: null
    };
    this.job = job;
    const child = spawn(this.python, [this.script], { stdio: ['pipe', 'pipe', 'pipe'], env: process.env });
    this.child = child;
    let buffer = '';
    const errLines = [];
    child.stdout.on('data', (d) => {
      buffer += d.toString('utf8');
      let at;
      while ((at = buffer.indexOf('\n')) >= 0) {
        this._scanLine(job, buffer.slice(0, at));
        buffer = buffer.slice(at + 1);
      }
    });
    child.stderr.on('data', (d) => {
      errLines.push(...d.toString('utf8').split('\n').filter(Boolean));
      if (errLines.length > MAX_ERROR_LINES) errLines.splice(0, errLines.length - MAX_ERROR_LINES);
    });
    child.on('error', (e) => this._scanEnded(job, null, e.message));
    child.on('close', (code) => {
      job.stderr = errLines.slice();
      if (buffer.trim()) this._scanLine(job, buffer);
      this._scanEnded(job, code, errLines.length ? errLines[errLines.length - 1] : '');
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify({ op: 'scan', db: this.dbFile, roots, full: !!opts.full }));
    this.logger.info('library scan started (' + (opts.full ? 'full' : 'changed files only') + ')');
    return this.jobState();
  }

  _scanLine(job, line) {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch (e) {
      return;
    }
    job.updatedAt = Date.now();
    if (msg.type === 'progress') {
      job.phase = msg.phase;
      if (msg.current !== undefined) job.current = msg.current;
      if (msg.files !== undefined) job.files = msg.files;
      if (msg.done !== undefined) job.done = msg.done;
      if (msg.total !== undefined) job.total = msg.total;
    } else if (msg.type === 'done') {
      job.result = msg;
      job.status = msg.status;
    } else if (msg.type === 'error') {
      job.error = msg.message;
    }
  }

  _scanEnded(job, code, detail) {
    if (job.finishedAt) return;
    job.running = false;
    job.finishedAt = Date.now();
    if (job.status === 'running') {
      job.status = 'failed';
      job.error = job.error || ('The scan ended unexpectedly' + (code !== null && code !== undefined ? ' (exit ' + code + ')' : '') + (detail ? ': ' + detail : ''));
    }
    if (this.child && this.job === job) this.child = null;
    this.statusCache = null; // the scan changed what the database holds
    if (job.error) {
      this.logger.error('library scan: ' + job.error);
      (job.stderr || []).slice(-12).forEach((line) => this.logger.error('library scan: ' + line));
    }
    else this.logger.info('library scan ' + job.status + (job.result ? ': ' + job.result.scanned + ' files, ' + job.result.changed + ' read, ' + job.result.removed + ' removed' : ''));
  }

  stopScan() {
    if (!this.child || !this.job || !this.job.running) return false;
    this.job.stopping = true;
    this.child.kill('SIGTERM');
    return true;
  }

  // ------------------------------------------------------------ answers

  async status() {
    // While a scan runs the page asks every couple of seconds. Answering from memory keeps those requests cheap:
    // no extra process and no database access on a Pi that is busy reading tags.
    if (this.job && this.job.running && this.statusCache) {
      return Object.assign({}, this.statusCache, { job: this.jobState() });
    }
    const fresh = await this._statusFromDatabase();
    this.statusCache = fresh;
    return Object.assign({}, fresh, { job: this.jobState() });
  }

  async _statusFromDatabase() {
    const exists = this.hasIndex();
    const base = exists ? await this._run({ op: 'status', db: this.dbFile }) : { tracks: 0, folders: 0, unreadable: 0, db_bytes: 0, last_scan: null, history: [] };
    const job = this.jobState();
    let last = base.last_scan;
    if (last && last.status === 'running' && !job.running) last = Object.assign({}, last, { status: 'interrupted' });
    const status = {
      dbFile: this.dbFile, dbExists: exists, history: base.history || [], exclusions: base.exclusions || 0,
      tracks: base.tracks, folders: base.folders, unreadable: base.unreadable, dbBytes: base.db_bytes, lastScan: last,
      hasIndex: base.tracks > 0 || !!(last && last.status === 'finished')
    };
    delete status.job;
    return status;
  }

  // ------------------------------------------------------------ exclusions: results that are known to be fine

  _exclusionsChanged(reply) {
    if (this.statusCache && reply && reply.count !== undefined) this.statusCache.exclusions = reply.count;
    return reply;
  }

  async exclusions({ limit, offset } = {}) {
    if (!this.hasIndex()) return { ok: true, total: 0, offset: 0, limit: limit || 200, rows: [] };
    return this._run({ op: 'exclusions', db: this.dbFile, limit, offset });
  }

  async exclude({ scope, check, paths }) {
    return this._exclusionsChanged(await this._run({ op: 'exclude', db: this.dbFile, scope, check, paths }));
  }

  async unexclude(ids) {
    if (!this.hasIndex()) return { ok: true, count: 0 };
    return this._exclusionsChanged(await this._run({ op: 'unexclude', db: this.dbFile, ids }));
  }

  async resetExclusions() {
    if (!this.hasIndex()) return { ok: true, removed: 0, count: 0 };
    return this._exclusionsChanged(await this._run({ op: 'reset_exclusions', db: this.dbFile }));
  }

  async queries() {
    if (!this.queryList) this.queryList = (await this._run({ op: 'queries' })).queries;
    return this.queryList;
  }

  async summary() {
    if (!this.hasIndex()) return {};
    return (await this._run({ op: 'summary', db: this.dbFile })).counts;
  }

  async query({ id, params, limit, offset }) {
    if (!this.hasIndex()) return { id, kind: 'tracks', title: '', total: 0, offset: 0, limit: limit || 200, rows: [] };
    return this._run({ op: 'query', db: this.dbFile, id, params: params || {}, limit, offset });
  }

  /**
   * After the plugin changed files: read them again and store them (no full scan needed).
   * items: [{ path, readPath }]; removed: paths that do not exist any more (renamed files); moved: [[old, new]] of renamed
   * files, so that what was excluded for the old name stays excluded for the new one.
   * Never throws: the index is only a help, a failure must not break saving tags.
   */
  refresh({ items, removed, moved }) {
    if (!this.hasIndex() || this.stopped) return Promise.resolve();
    const request = { op: 'refresh', db: this.dbFile, roots: this.getRoots(), items: items || [], removed: removed || [], moved: moved || [] };
    this.refreshQueue = this.refreshQueue
      .then(() => this._run(request))
      .then((reply) => { this.statusCache = null; return reply; })
      .catch((err) => this.logger.warn('library index not updated: ' + err.message));
    return this.refreshQueue;
  }

  /** Resolves when the index has processed every refresh asked for so far. */
  settled() {
    return this.refreshQueue;
  }

  stop() {
    this.stopped = true;
    if (this.child) this.child.kill('SIGTERM');
    this.children.forEach((c) => c.kill('SIGTERM'));
  }
}

module.exports = { LibraryIndex };

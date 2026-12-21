'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const fsu = require('./fsutil');
const batch = require('./batch');
const mbmatch = require('./mbmatch');
const theme = require('./theme');
const { Prefs } = require('./prefs');
const mountsLib = require('./mounts');
const { MusicBrainz, userAgentFor } = require('./musicbrainz');
const { Lookup } = require('./lookup');

const { HttpError, FIELDS } = fsu;
const MAX_BODY = 16 * 1024 * 1024;
const MAX_ART_BASE64 = 12 * 1024 * 1024;
const MAX_FILES_PER_REQUEST = 5000;
const MAX_TREE_FILES = 5000;
const MAX_TAGS_PER_REQUEST = 300;
const FIX_LIMIT = 2000;   // titles fixed in one go: one undo step, and one write that stays well inside the time limit

const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/library.js': ['library.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8']
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'"
};

function clip(value) {
  return String(value || '').trim().slice(0, 200);
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  }, SECURITY_HEADERS));
  res.end(body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new HttpError(413, 'Request too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch (err) {
        reject(new HttpError(400, 'Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

/** Block DNS-rebinding: accept IP literals, localhost, *.local and single-label host names. */
function isAllowedHost(header) {
  if (!header) return false;
  const host = header.replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  if (host.includes(':')) return true; // IPv6 literal
  if (host === 'localhost' || host.endsWith('.local')) return true;
  return !host.includes('.');
}

class TagServer {
  /**
   * getConfig() -> { roots, readOnly, autoRescan }
   * onChanged(paths) is called after files were modified.
   */
  constructor({ getConfig, tags, journal, logger, onChanged, rescan, webDir, mb, themeOptions, prefs, readMounts, rw, lookupSources, library }) {
    this.getConfig = getConfig;
    this.tags = tags;
    this.journal = journal;
    this.logger = logger;
    this.onChanged = onChanged || (() => {});
    this.rescan = rescan || (() => {});
    this.webDir = webDir;
    this.mb = mb || new MusicBrainz({ logger, getUserAgent: () => userAgentFor(this.getConfig().mbContact) });
    this.lookup = new Lookup({
      mb: this.mb, getConfig, logger, sources: lookupSources, getUserAgent: () => userAgentFor(this.getConfig().mbContact)
    });
    this.themeOptions = themeOptions;
    this.prefs = prefs || new Prefs(null);
    this.readMounts = readMounts || (() => mountsLib.readMounts());
    this.rw = rw || null;
    this.library = library || null;
    this.server = null;
  }

  start(port) {
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        this._handle(req, res).catch((err) => this._fail(res, err));
      });
      const onError = (err) => reject(err);
      server.once('error', onError);
      server.listen(port, () => {
        server.removeListener('error', onError);
        server.on('error', (err) => this.logger.error('HTTP server error: ' + err.message));
        this.server = server;
        resolve();
      });
    });
  }

  stop() {
    return new Promise((resolve) => {
      const server = this.server;
      this.server = null;
      if (!server) {
        resolve();
        return;
      }
      server.close(() => resolve());
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    });
  }

  _fail(res, err) {
    const status = err instanceof HttpError ? err.status : 500;
    if (status === 500) this.logger.error('Request failed: ' + (err && err.message));
    if (res.headersSent) {
      res.end();
      return;
    }
    sendJson(res, status, { error: status === 500 ? 'Internal error: ' + err.message : err.message });
  }

  async _handle(req, res) {
    if (!isAllowedHost(req.headers.host)) throw new HttpError(403, 'Host not allowed');
    const url = new URL(req.url, 'http://localhost');
    const route = url.pathname;

    if (req.method === 'GET' && STATIC[route]) {
      const [file, type] = STATIC[route];
      const body = await fs.promises.readFile(path.join(this.webDir, file));
      res.writeHead(200, Object.assign({ 'Content-Type': type, 'Cache-Control': 'no-cache' }, SECURITY_HEADERS));
      res.end(body);
      return;
    }

    if (req.method === 'GET') {
      switch (route) {
        case '/api/config': return sendJson(res, 200, await this.apiConfig());
        case '/api/theme': return sendJson(res, 200, await this.apiTheme());
        case '/api/list': return sendJson(res, 200, await this.apiList(url.searchParams.get('path') || '', {
          recursive: url.searchParams.get('recursive') === '1', tags: url.searchParams.get('tags') !== '0'
        }));
        case '/api/prefs': return sendJson(res, 200, await this.prefs.get());
        case '/api/rw': return sendJson(res, 200, this.apiRw());
        case '/api/journal': return sendJson(res, 200, { entries: await this.journal.list() });
        case '/api/art': return this.apiArt(res, url.searchParams.get('path'));
        case '/api/lookup/sources': return sendJson(res, 200, { sources: this.lookup.list() });
        case '/api/library/status': return sendJson(res, 200, await this.apiLibraryStatus());
        case '/api/library/summary': return sendJson(res, 200, { counts: await this._library().summary() });
        case '/api/library/queries': return sendJson(res, 200, { queries: await this._library().queries() });
        case '/api/library/query': return sendJson(res, 200, await this.apiLibraryQuery(url.searchParams));
        case '/api/library/exclusions': return sendJson(res, 200, await this._library().exclusions({
          limit: Math.min(1000, Math.max(1, parseInt(url.searchParams.get('limit'), 10) || 200)),
          offset: Math.max(0, parseInt(url.searchParams.get('offset'), 10) || 0)
        }));
        case '/api/lookup/releases':
        case '/api/mb/releases': {
          const source = this.lookup.get(route === '/api/mb/releases' ? 'musicbrainz' : (url.searchParams.get('source') || 'musicbrainz'));
          return sendJson(res, 200, { source: source.id, releases: await source.searchReleases(clip(url.searchParams.get('artist')), clip(url.searchParams.get('album'))) });
        }
        case '/api/mb/recordings':
          return sendJson(res, 200, { recordings: await this.mb.searchRecordings(clip(url.searchParams.get('artist')), clip(url.searchParams.get('title'))) });
        default: throw new HttpError(404, 'Not found');
      }
    }

    if (req.method === 'POST') {
      // A custom header plus a JSON body cannot be sent by a cross-site form or simple request.
      if (req.headers['x-tagmanager'] !== '1' || !/application\/json/.test(req.headers['content-type'] || '')) {
        throw new HttpError(403, 'Missing request headers');
      }
      const body = await readJson(req);
      switch (route) {
        // display settings only: these never touch the music files, so read-only mode does not block them
        case '/api/prefs': {
          const patch = {};
          ['columns', 'patterns', 'toolsOpen', 'library'].forEach((key) => { if (body && Object.prototype.hasOwnProperty.call(body, key)) patch[key] = body[key]; });
          return sendJson(res, 200, await this.prefs.set(patch));
        }
        case '/api/rw/enable': return sendJson(res, 200, await this.apiRwEnable(body));
        case '/api/rw/release': return sendJson(res, 200, await this.apiRwRelease(body));
        case '/api/tags': return sendJson(res, 200, await this.apiTags(body));
        case '/api/write': return sendJson(res, 200, await this.apiWrite(body));
        case '/api/batch': return sendJson(res, 200, await this.apiBatch(body));
        case '/api/rename': return sendJson(res, 200, await this.apiRename(body));
        case '/api/lookup/apply':
        case '/api/mb/apply': return sendJson(res, 200, await this.apiLookupApply(body));
        case '/api/undo': return sendJson(res, 200, await this.apiUndo());
        case '/api/rescan': return sendJson(res, 200, await this.apiRescan());
        case '/api/library/scan': return sendJson(res, 200, await this.apiLibraryScan(body));
        case '/api/library/stop': return sendJson(res, 200, { stopped: this._library().stopScan() });
        case '/api/library/exclude': return sendJson(res, 200, await this.apiLibraryExclude(body));
        case '/api/library/fix': return sendJson(res, 200, await this.apiLibraryFix(body));
        case '/api/library/include': return sendJson(res, 200, await this._library().unexclude(Array.isArray(body && body.ids) ? body.ids.slice(0, 5000) : []));
        case '/api/library/reset-exclusions': return sendJson(res, 200, await this._library().resetExclusions());
        default: throw new HttpError(404, 'Not found');
      }
    }

    throw new HttpError(405, 'Method not allowed');
  }

  // ------------------------------------------------------------ helpers

  _requireWritable() {
    if (this.getConfig().readOnly) throw new HttpError(403, 'Read-only mode is enabled in the plugin settings');
  }

  async _paths(list, { editable } = {}) {
    if (!Array.isArray(list) || !list.length) throw new HttpError(400, 'No files given');
    if (list.length > MAX_FILES_PER_REQUEST) throw new HttpError(400, 'Too many files');
    const resolve = fsu.makeResolver(this.getConfig().roots);
    const out = [];
    for (const p of list) {
      const safe = await resolve(p);
      if (!fsu.isAudio(safe)) throw new HttpError(400, 'Not an audio file: ' + path.basename(safe));
      if (editable && !fsu.isEditable(safe)) {
        throw new HttpError(400, 'Editing is not supported for ' + path.extname(safe) + ' files: ' + path.basename(safe));
      }
      out.push(safe);
    }
    return out;
  }

  /** The path to use on disk: the same, unless a second read-write mount is in use. */
  _w(p) {
    return this.rw ? this.rw.translate(p) : p;
  }

  async _readTags(paths) {
    const files = await this.tags.read(paths.map((p) => this._w(p)));
    return files.map((f, i) => Object.assign({}, f, { path: paths[i] }));
  }

  async _readTracks(paths) {
    const files = await this._readTags(paths);
    return files.map((f) => ({ path: f.path, name: path.basename(f.path), tags: f.tags || {} }));
  }

  _cleanArt(art) {
    if (!art) return null;
    if (art.remove) return { remove: true };
    if (typeof art.data !== 'string' || art.data.length > MAX_ART_BASE64) throw new HttpError(400, 'Cover image is missing or too large');
    if (!['image/jpeg', 'image/png'].includes(art.mime)) throw new HttpError(400, 'Cover must be a JPEG or PNG image');
    return { data: art.data, mime: art.mime };
  }

  /** Check every path first: one clear answer instead of one error per file. */
  async _splitWritable(paths, knownMounts) {
    const mounts = knownMounts || await this.readMounts();
    const ok = [];
    const blocked = [];
    for (const p of paths) {
      const check = await mountsLib.checkWritable(this._w(p), mounts);
      if (check.ok) ok.push(p); else blocked.push({ path: p, check });
    }
    return { ok, blocked, rwErrors: new Map() };
  }

  /** Like _splitWritable, but first tries to switch read-only drives to read-write (when that is turned on). */
  async _prepareWrite(paths) {
    let split = await this._splitWritable(paths);
    if (split.blocked.length && this.rw && this.getConfig().autoRw !== false) {
      const rwErrors = new Map();
      const points = [...new Set(split.blocked
        .filter((b) => b.check.reason === 'readonly' && b.check.mount && this.rw.canEnable(b.check.mount))
        .map((b) => b.check.mount.point))];
      for (const point of points) {
        const result = await this.rw.enable(point);
        if (!result.ok) rwErrors.set(point, result.error);
      }
      if (points.length) {
        split = await this._splitWritable(paths);
        split.rwErrors = rwErrors;
      }
    }
    return split;
  }

  _explain(check, rwErrors) {
    let text = mountsLib.explain(check);
    const point = check.mount && check.mount.point;
    if (rwErrors && point && rwErrors.has(point)) {
      text = 'The plugin tried to switch this drive to read-write but could not: ' + rwErrors.get(point)
        + '. As an alternative, set "rw" in the drive\'s options under Volumio > Settings > Sources.';
    } else if (check.reason === 'readonly' && this.rw && this.rw.canEnable(check.mount) && this.getConfig().autoRw === false) {
      text = 'This drive is mounted read-only (' + check.mount.point + '). Use "Switch to read-write", or turn on automatic switching in the plugin settings.';
    }
    return text;
  }

  _blockedMessage(split) {
    return this._explain(split.blocked[0].check, split.rwErrors);
  }

  async _apply(items, label) {
    this._requireWritable();
    const split = await this._prepareWrite(items.map((i) => i.path));
    if (!split.ok.length) throw new HttpError(403, this._blockedMessage(split));
    const blockedResults = split.blocked.map((b) => ({ path: b.path, ok: false, error: this._explain(b.check, split.rwErrors), warnings: [] }));
    const todo = items.filter((i) => split.ok.includes(i.path));
    const written = await this.tags.write(todo.map((i) => Object.assign({}, i, { path: this._w(i.path) })));
    // results come back in the order of the items, under the path the user knows
    let results = written.map((r, k) => Object.assign({}, r, { path: todo[k].path }));
    results = results.map((r) => (r.ok ? r : Object.assign({}, r, { error: mountsLib.friendlyError(r.error) }))).concat(blockedResults);
    const journalItems = results
      .filter((r) => r.ok && r.before && Object.keys(r.before).length)
      .map((r) => ({ path: r.path, before: r.before }));
    await this.journal.add(label, journalItems);
    const changed = results.filter((r) => r.ok).map((r) => r.path);
    if (changed.length) {
      if (this.rw) changed.forEach((p) => this.rw.touch(p));
      this.onChanged(changed);
      this._indexRefresh(changed);
    }
    return results;
  }

  // ------------------------------------------------------------ API

  async apiTheme() {
    const cfg = this.getConfig();
    const key = JSON.stringify([cfg.themeMode, cfg.accent]);
    const now = Date.now();
    if (this.themeCache && this.themeCache.key === key && now - this.themeCache.at < 3000) return this.themeCache.value;
    const value = await theme.resolveTheme(cfg, this.themeOptions);
    this.themeCache = { key, at: now, value };
    return value;
  }

  async apiConfig() {
    const cfg = this.getConfig();
    return { readOnly: cfg.readOnly, roots: cfg.roots, fields: FIELDS };
  }

  async apiList(requested, opts) {
    const options = opts || {};
    const cfg = this.getConfig();
    if (!requested) {
      const dirs = [];
      for (const root of cfg.roots) {
        const exists = await fs.promises.stat(root).then((s) => s.isDirectory()).catch(() => false);
        dirs.push({ name: root, path: root, missing: !exists });
      }
      return { path: '', parent: null, dirs, tracks: [] };
    }
    const dir = await fsu.resolveSafe(cfg.roots, requested);
    const stat = await fs.promises.stat(dir);
    if (!stat.isDirectory()) throw new HttpError(400, 'Not a folder');
    const listed = await fsu.listDir(this._w(dir));
    const fix = (e) => Object.assign({}, e, { path: path.join(dir, e.name) });
    const dirs = listed.dirs.map(fix);
    let tracks;
    let tree = null;
    if (options.recursive) {
      // everything below this folder; the tags are loaded afterwards in batches (POST /api/tags)
      tree = await fsu.listTree(this._w(dir), { limit: MAX_TREE_FILES });
      tracks = tree.files.map((f) => ({
        path: path.join(dir, f.rel, f.name), name: f.name, folder: f.rel,
        editable: fsu.isEditable(f.name), loaded: false, tags: {}, info: {}, error: null
      }));
    } else {
      const files = listed.files.map(fix);
      const read = options.tags === false ? [] : await this._readTags(files.map((f) => f.path));
      const byPath = new Map(read.map((r) => [r.path, r]));
      tracks = files.map((f) => {
        const r = byPath.get(f.path) || {};
        return {
          path: f.path, name: f.name, size: f.size, mtime: f.mtime, loaded: options.tags !== false,
          editable: options.tags === false ? fsu.isEditable(f.name) : !!r.editable,
          tags: r.tags || {}, info: r.info || {}, error: r.error || null
        };
      });
    }
    const parent = cfg.roots.includes(dir) ? '' : path.dirname(dir);
    const check = await mountsLib.checkWritable(this._w(dir), await this.readMounts());
    const cfg2 = this.getConfig();
    const canEnable = !check.ok && check.reason === 'readonly' && !!this.rw && this.rw.canEnable(check.mount);
    const auto = cfg2.autoRw !== false;
    let note = null;
    if (!check.ok) {
      note = canEnable && auto
        ? 'This drive is mounted read-only. The plugin switches it to read-write when you save, and back to read-only '
          + (Number(cfg2.rwIdleMinutes) > 0 ? 'after ' + Number(cfg2.rwIdleMinutes) + ' minutes without changes, ' : '') + 'when the plugin stops or Volumio shuts down.'
        : this._explain(check, null);
    }
    return {
      path: dir, parent, dirs, tracks, writable: check.ok, canEnable, autoRw: auto, writableNote: note,
      recursive: !!tree, truncated: !!(tree && tree.truncated), folders: tree ? tree.folders : 0, limit: MAX_TREE_FILES
    };
  }

  /** Tags and audio info for a batch of files (the page loads a big folder tree in chunks and shows progress). */
  async apiTags(body) {
    const list = body && body.paths;
    if (!Array.isArray(list) || !list.length) throw new HttpError(400, 'No files given');
    if (list.length > MAX_TAGS_PER_REQUEST) throw new HttpError(400, 'Too many files in one request');
    const resolve = fsu.makeResolver(this.getConfig().roots);
    const paths = [];
    for (const p of list) {
      const safe = await resolve(p);
      if (!fsu.isAudio(safe)) throw new HttpError(400, 'Not an audio file: ' + path.basename(safe));
      paths.push(safe);
    }
    const files = await this._readTags(paths);
    return {
      tracks: files.map((f) => ({ path: f.path, editable: !!f.editable, loaded: true, tags: f.tags || {}, info: f.info || {}, error: f.error || null }))
    };
  }

  async apiArt(res, requested) {
    const file = await fsu.resolveSafe(this.getConfig().roots, requested);
    if (!fsu.isAudio(file)) throw new HttpError(400, 'Not an audio file');
    const art = await this.tags.art(this._w(file));
    if (!art) throw new HttpError(404, 'No cover art');
    res.writeHead(200, Object.assign({ 'Content-Type': art.mime, 'Cache-Control': 'no-store' }, SECURITY_HEADERS));
    res.end(Buffer.from(art.data, 'base64'));
  }

  async apiWrite(body) {
    this._requireWritable();
    if (!Array.isArray(body.items) || !body.items.length) throw new HttpError(400, 'No items given');
    const paths = await this._paths(body.items.map((i) => i && i.path), { editable: true });
    const items = body.items.map((item, i) => ({
      path: paths[i],
      tags: fsu.sanitizeTags(item.tags),
      art: this._cleanArt(item.art)
    }));
    return { results: await this._apply(items, 'Edit tags') };
  }

  async apiBatch(body) {
    const paths = await this._paths(body.paths, { editable: true });
    const spec = body.spec || {};
    const tracks = await this._readTracks(paths);
    const plan = batch.compute(tracks, spec);
    if (body.preview) return { plan };
    this._requireWritable();
    const art = this._cleanArt(spec.art);
    const items = plan
      .filter((p) => Object.keys(p.changes).length || art)
      .map((p) => ({ path: p.path, tags: fsu.sanitizeTags(p.changes), art }));
    if (!items.length) return { results: [] };
    return { results: await this._apply(items, 'Batch edit') };
  }

  async apiRename(body) {
    const paths = await this._paths(body.paths, { editable: false });
    const pattern = String(body.pattern || '').slice(0, 200);
    if (!pattern) throw new HttpError(400, 'Give a file name pattern');
    const tracks = await this._readTracks(paths);
    const taken = new Set();
    const plan = [];
    for (const track of tracks) {
      const ext = path.extname(track.path);
      const base = fsu.formatPattern(pattern, track.tags);
      const entry = { path: track.path, name: track.name, newName: null, conflict: null };
      if (!base) {
        entry.conflict = 'A tag used in the pattern is empty';
      } else {
        entry.newName = base + ext;
        const target = path.join(path.dirname(track.path), entry.newName);
        const key = target.toLowerCase();
        if (target === track.path) {
          entry.conflict = 'unchanged';
        } else if (taken.has(key)) {
          entry.conflict = 'Two files would get the same name';
        } else if (await fs.promises.access(this._w(target)).then(() => true, () => false)) {
          entry.conflict = 'A file with that name already exists';
        }
        taken.add(key);
      }
      plan.push(entry);
    }
    if (body.preview) return { plan };
    this._requireWritable();
    const split = await this._prepareWrite(plan.filter((p) => !p.conflict).map((p) => p.path));
    if (plan.some((p) => !p.conflict) && !split.ok.length) throw new HttpError(403, this._blockedMessage(split));
    split.blocked.forEach((b) => { const entry = plan.find((p) => p.path === b.path); if (entry) entry.conflict = this._explain(b.check, split.rwErrors); });
    const done = [];
    const journalItems = [];
    for (const entry of plan) {
      if (entry.conflict) {
        done.push({ path: entry.path, ok: entry.conflict === 'unchanged', error: entry.conflict === 'unchanged' ? undefined : entry.conflict });
        continue;
      }
      const target = path.join(path.dirname(entry.path), entry.newName);
      try {
        await fs.promises.rename(this._w(entry.path), this._w(target));
        if (this.rw) this.rw.touch(entry.path);
        journalItems.push({ path: target, renamedFrom: entry.path });
        done.push({ path: target, ok: true });
      } catch (err) {
        done.push({ path: entry.path, ok: false, error: err.message });
      }
    }
    await this.journal.add('Rename files', journalItems);
    if (journalItems.length) {
      this.onChanged(journalItems.map((i) => i.path));
      this._indexRefresh(journalItems.map((i) => i.path), journalItems.map((i) => i.renamedFrom), journalItems.map((i) => [i.renamedFrom, i.path]));
    }
    return { results: done };
  }

  /** Preview or apply an album from one of the sources (MusicBrainz, Deezer, Discogs) to the selected files. */
  async apiLookupApply(body) {
    const source = this.lookup.get(body.source || 'musicbrainz');
    const paths = await this._paths(body.paths, { editable: true });
    const release = await source.getRelease(body.releaseId);
    const tracks = await this._readTracks(paths);
    const plan = mbmatch.plan(tracks, release, body.groups || {});
    if (body.preview) {
      return { plan, release: { title: release.title, source: source.id }, cover: !!body.cover };
    }
    this._requireWritable();
    let art = null;
    let coverMissing = false;
    let coverNote = '';
    if (body.cover) {
      try {
        art = await source.getCover(release);
      } catch (err) {
        // a cover that cannot be fetched must not stop the tags from being written
        coverNote = err.message;
      }
      coverMissing = !art;
    }
    const items = plan
      .filter((p) => p.matched && (Object.keys(p.changes).length || art))
      .map((p) => ({ path: p.path, tags: fsu.sanitizeTags(p.changes), art }));
    if (!items.length) return { results: [], coverMissing, coverNote, source: source.id };
    return { results: await this._apply(items, source.label), coverMissing, coverNote, source: source.id };
  }

  apiRw() {
    const cfg = this.getConfig();
    return {
      available: !!this.rw,
      auto: cfg.autoRw !== false,
      idleMinutes: Number(cfg.rwIdleMinutes) || 0,
      sessions: this.rw ? this.rw.status() : []
    };
  }

  /** "Switch to read-write now" for the drive a folder is on. */
  async apiRwEnable(body) {
    if (!this.rw) throw new HttpError(404, 'Switching drives is not available');
    this._requireWritable();
    const dir = await fsu.resolveSafe(this.getConfig().roots, body.path);
    const mount = mountsLib.mountFor(await this.readMounts(), dir);
    if (!mount || !this.rw.canEnable(mount)) throw new HttpError(400, 'This folder is not on a drive the plugin can switch');
    const result = await this.rw.enable(mount.point);
    if (!result.ok) throw new HttpError(409, result.error);
    return Object.assign({ ok: true }, this.apiRw());
  }

  /** "Back to read-only": one drive (by its mount point) or all of them. */
  async apiRwRelease(body) {
    if (!this.rw) throw new HttpError(404, 'Switching drives is not available');
    const point = body && typeof body.point === 'string' ? body.point : null;
    if (point && !this.rw.status().some((s) => s.point === point)) throw new HttpError(404, 'That drive is not switched on');
    const result = await this.rw.release(point || undefined);
    if (!result.ok) throw new HttpError(409, 'Could not switch back yet (a file may still be open): ' + result.error);
    return Object.assign({ ok: true }, this.apiRw());
  }

  async apiUndo() {
    this._requireWritable();
    const next = await this.journal.peek();
    if (!next) throw new HttpError(404, 'Nothing to undo');
    // check first, so a drive that is read-only does not use up the saved history
    const split = await this._prepareWrite(next.items.map((i) => i.path));
    if (!split.ok.length) throw new HttpError(403, this._blockedMessage(split));
    const entry = await this.journal.pop();
    if (!entry) throw new HttpError(404, 'Nothing to undo');
    const roots = this.getConfig().roots;
    const writes = [];
    const errors = [];
    const renamedBack = [];   // [from (the name that is gone), to (the name the file has again)]
    for (const item of entry.items) {
      try {
        let target = item.path;
        if (item.renamedFrom) {
          await fsu.resolveSafe(roots, item.path);
          await fs.promises.rename(this._w(item.path), this._w(item.renamedFrom));
          target = item.renamedFrom;
          renamedBack.push([item.path, item.renamedFrom]);
        }
        if (item.before && Object.keys(item.before).length) {
          writes.push({ path: await fsu.resolveSafe(roots, target), tags: fsu.sanitizeTags(item.before, { exact: true }), art: null });
        }
      } catch (err) {
        errors.push(path.basename(item.path) + ': ' + err.message);
      }
    }
    if (writes.length) {
      const results = await this.tags.write(writes.map((w) => Object.assign({}, w, { path: this._w(w.path) })));
      results.filter((r) => !r.ok).forEach((r) => errors.push(path.basename(r.path) + ': ' + mountsLib.friendlyError(r.error)));
      if (this.rw) writes.forEach((w) => this.rw.touch(w.path));
      this.onChanged(writes.map((w) => w.path));
    }
    if (renamedBack.length) this.onChanged(renamedBack.map(([, to]) => to));
    const touched = writes.map((w) => w.path);
    renamedBack.forEach(([, to]) => { if (!touched.includes(to)) touched.push(to); });
    if (touched.length || renamedBack.length) this._indexRefresh(touched, renamedBack.map(([from]) => from), renamedBack);
    return { label: entry.label, restored: entry.items.length - errors.length, errors };
  }

  // ------------------------------------------------------------ library index

  _library() {
    if (!this.library) throw new HttpError(404, 'The library index is not available');
    return this.library;
  }

  /** Tell the library index that files changed (and which paths no longer exist). It never fails the request. */
  _indexRefresh(paths, removed, moved) {
    if (!this.library) return;
    const items = (paths || []).map((p) => ({ path: p, readPath: this._w(p) }));
    this.library.refresh({ items, removed: removed || [], moved: moved || [] }).catch(() => {});
  }

  async apiLibraryStatus() {
    return this._library().status();
  }

  async apiLibraryScan(body) {
    const library = this._library();
    try {
      return { job: library.startScan({ full: !!(body && body.full) }) };
    } catch (err) {
      throw new HttpError(409, err.message);
    }
  }

  /**
   * Fixes what a Library check found, in one go. Only "title_spaces" exists: the extra spaces in the title tag (at the
   * start, at the end, or two in a row) are removed. The file names are not touched. Without apply: true nothing is
   * written and the answer says what would change.
   */
  async apiLibraryFix(body) {
    const library = this._library();
    if (!body || body.fix !== 'title_spaces') throw new HttpError(400, 'Unknown fix');
    const apply = body.apply === true;
    if (apply) this._requireWritable();
    // the tracks of the check "extra spaces in the title" (what was excluded is not in it)
    const rows = [];
    let total = 0;
    while (rows.length < FIX_LIMIT + 500) {
      const page = await library.query({ id: 'titles_suspect', params: { reason: 'spaces' }, limit: 1000, offset: rows.length });
      total = page.total;
      rows.push(...page.rows);
      if (!page.rows.length || rows.length >= total) break;
    }
    // what is in the files now (the index can be a little behind), and only files that may be edited
    const resolve = fsu.makeResolver(this.getConfig().roots);
    const paths = [];
    let skipped = 0;
    for (const row of rows) {
      try {
        const safe = await resolve(row.path);
        if (fsu.isAudio(safe) && fsu.isEditable(safe)) paths.push(safe);
        else skipped += 1;
      } catch (err) {
        skipped += 1;
      }
    }
    const changes = [];
    for (let i = 0; i < paths.length && changes.length < FIX_LIMIT; i += MAX_TAGS_PER_REQUEST) {
      const files = await this._readTags(paths.slice(i, i + MAX_TAGS_PER_REQUEST));
      files.forEach((f) => {
        const title = f.tags && f.tags.title;
        if (typeof title !== 'string' || changes.length >= FIX_LIMIT) return;
        const cleaned = title.replace(/\s+/g, ' ').trim();
        if (cleaned && cleaned !== title) changes.push({ path: f.path, before: title, after: cleaned });
      });
    }
    const examples = changes.slice(0, 5).map((c) => ({ path: c.path, before: c.before, after: c.after }));
    if (!apply) return { count: changes.length, total, skipped, limit: FIX_LIMIT, examples };
    if (!changes.length) return { fixed: 0, failed: [], total, skipped, left: total, examples };
    const results = await this._apply(changes.map((c) => ({ path: c.path, tags: fsu.sanitizeTags({ title: c.after }) })), 'Fix extra spaces in titles');
    if (typeof library.settled === 'function') await library.settled().catch(() => {});   // so that the check is up to date when the page asks again
    const fixed = results.filter((r) => r.ok).length;
    return {
      fixed, failed: results.filter((r) => !r.ok).map((r) => ({ path: r.path, error: r.error })), total, skipped, left: Math.max(0, total - fixed), examples
    };
  }

  /** Marks results as fine: a track, an album (the folder) or a folder and everything below it, for one check or all. */
  async apiLibraryExclude(body) {
    const library = this._library();
    const scope = body && body.scope;
    const check = body && body.check;
    const paths = body && body.paths;
    if (!['track', 'folder', 'tree'].includes(scope)) throw new HttpError(400, 'Unknown scope');
    if (typeof check !== 'string' || !/^(\*|[a-z_]{3,40})$/.test(check)) throw new HttpError(400, 'Unknown check');
    if (!Array.isArray(paths) || !paths.length || paths.length > 500) throw new HttpError(400, 'Give 1 to 500 paths');
    const roots = this.getConfig().roots.map((r) => r.replace(/\/+$/, ''));
    paths.forEach((p) => {
      const inside = typeof p === 'string' && p.length < 4096 && !p.includes('\0') && roots.some((r) => p === r || p.startsWith(r + '/'));
      if (!inside) throw new HttpError(400, 'A path is not inside the music folders');
    });
    try {
      return await library.exclude({ scope, check, paths });
    } catch (err) {
      if (/unknown (check|scope)/i.test(err.message)) throw new HttpError(400, err.message);
      throw err;
    }
  }

  async apiLibraryQuery(search) {
    const params = {};
    ['reason', 'size'].forEach((name) => {
      const value = search.get(name);
      if (value) params[name] = String(value).slice(0, 40);
    });
    const id = String(search.get('id') || '');
    if (!/^[a-z_]{3,40}$/.test(id)) throw new HttpError(400, 'Unknown check');
    const limit = Math.min(1000, Math.max(1, parseInt(search.get('limit'), 10) || 200));
    const offset = Math.max(0, parseInt(search.get('offset'), 10) || 0);
    try {
      return await this._library().query({ id, params, limit, offset });
    } catch (err) {
      if (/unknown check/i.test(err.message)) throw new HttpError(400, 'Unknown check');
      throw err;
    }
  }

  async apiRescan() {
    this.rescan();
    return { ok: true };
  }
}

module.exports = { TagServer, isAllowedHost };

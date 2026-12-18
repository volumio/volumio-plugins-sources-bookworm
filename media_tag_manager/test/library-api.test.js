'use strict';

// The /api/library routes and the places where saving, renaming and undoing keep the index current.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { TagServer } = require('../lib/server');
const { Journal } = require('../lib/journal');
const { LibraryIndex } = require('../lib/library');
const { makeLibrary, SCRIPT, FAKE_READER } = require('./helpers/libfixture');

process.env.MTM_TAGTOOL = FAKE_READER;

class FakeTags {
  constructor() { this.db = new Map(); }
  async read(paths) { return paths.map((p) => ({ path: p, editable: /\.(mp3|flac)$/.test(p), tags: Object.assign({}, this.db.get(p)), info: {} })); }
  async write(items) {
    return items.map((item) => {
      const cur = Object.assign({}, this.db.get(item.path));
      const before = {};
      Object.entries(item.tags || {}).forEach(([k, v]) => { before[k] = cur[k] || null; if (v === null) delete cur[k]; else cur[k] = v; });
      this.db.set(item.path, cur);
      return { path: item.path, ok: true, before, warnings: [] };
    });
  }
  async art() { return null; }
}

/** A library that only records what it is asked. */
class SpyLibrary {
  constructor() { this.calls = []; this.error = null; }
  async status() { this.calls.push(['status']); return { tracks: 3, hasIndex: true, job: { running: false } }; }
  async queries() { this.calls.push(['queries']); return [{ id: 'missing_artist' }]; }
  async summary() { this.calls.push(['summary']); return { missing_artist: 2 }; }
  async query(args) {
    this.calls.push(['query', args]);
    if (this.error) throw new Error(this.error);
    if (this.rows) {   // a check with results, paged like the real one
      const offset = args.offset || 0;
      return { id: args.id, kind: 'tracks', total: this.rows.length, rows: this.rows.slice(offset, offset + args.limit) };
    }
    return { id: args.id, kind: 'tracks', total: 0, rows: [] };
  }
  settled() { this.settledCalls = (this.settledCalls || 0) + 1; return Promise.resolve(); }
  startScan(options) {
    this.calls.push(['startScan', options]);
    if (this.error) throw new Error(this.error);
    return { running: true };
  }
  stopScan() { this.calls.push(['stopScan']); return true; }
  refresh(args) { this.calls.push(['refresh', args]); return Promise.resolve(); }
  async exclusions(args) { this.calls.push(['exclusions', args]); return { ok: true, total: 1, rows: [{ id: 7, scope: 'track', check_id: '*', check_title: 'All checks', path: '/x' }] }; }
  async exclude(args) {
    this.calls.push(['exclude', args]);
    if (this.error) throw new Error(this.error);
    return { ok: true, added: args.paths.length, count: 3 };
  }
  async unexclude(ids) { this.calls.push(['unexclude', ids]); return { ok: true, count: 1 }; }
  async resetExclusions() { this.calls.push(['reset']); return { ok: true, removed: 4, count: 0 }; }
  last(kind) { return this.calls.filter((c) => c[0] === kind).pop(); }
}

function request(port, method, url, body, headers) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request({ port, method, path: url, headers: Object.assign(data ? { 'Content-Type': 'application/json', 'X-TagManager': '1' } : {}, headers) }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString();
        let json = null;
        try { json = JSON.parse(text); } catch (e) { /* not json */ }
        resolve({ status: res.statusCode, json, text });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function setup(t, options) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'libapi-'));
  const root = path.join(base, 'NAS');
  fs.mkdirSync(path.join(root, 'Album'), { recursive: true });
  const files = ['01 - A.mp3', '02 - B.mp3'].map((n) => path.join(root, 'Album', n));
  files.forEach((f) => fs.writeFileSync(f, 'x'));
  const tags = new FakeTags();
  tags.db.set(files[0], { title: 'A', tracknumber: '1' });
  tags.db.set(files[1], { title: 'B', tracknumber: '2' });
  const library = options && 'library' in options ? options.library : new SpyLibrary();
  const server = new TagServer({
    getConfig: () => ({ roots: options && options.roots ? options.roots : [root], readOnly: !!(options && options.readOnly), autoRescan: true }),
    tags, library, onChanged: options && options.onChanged, journal: new Journal(path.join(base, 'journal.json')),
    logger: { info() {}, warn() {}, error() {} }, webDir: path.join(__dirname, '..', 'web')
  });
  await server.start(0);
  t.after(() => server.stop());
  return { port: server.server.address().port, library, files, root, server, tags };
}

test('the page loads library.js, and nothing else is served by that route', async (t) => {
  const { port } = await setup(t);
  const script = await request(port, 'GET', '/library.js');
  assert.strictEqual(script.status, 200);
  assert.match(script.text, /Library check/);
  const page = await request(port, 'GET', '/');
  assert.match(page.text, /<script src="\/library\.js"><\/script>/);
  assert.match(page.text, /id="libbtn"/);
});

test('status, checks and summary come straight from the library', async (t) => {
  const { port, library } = await setup(t);
  assert.strictEqual((await request(port, 'GET', '/api/library/status')).json.tracks, 3);
  assert.deepStrictEqual((await request(port, 'GET', '/api/library/queries')).json.queries, [{ id: 'missing_artist' }]);
  assert.deepStrictEqual((await request(port, 'GET', '/api/library/summary')).json.counts, { missing_artist: 2 });
  assert.strictEqual(library.calls.length, 3);
});

test('a check: only known parameters pass, the page size is limited', async (t) => {
  const { port, library } = await setup(t);
  const res = await request(port, 'GET', '/api/library/query?id=titles_suspect&reason=mojibake&size=5&sql=drop&limit=99999&offset=-4');
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(library.last('query')[1], { id: 'titles_suspect', params: { reason: 'mojibake', size: '5' }, limit: 1000, offset: 0 });
  await request(port, 'GET', '/api/library/query?id=missing_artist');
  assert.deepStrictEqual(library.last('query')[1], { id: 'missing_artist', params: {}, limit: 200, offset: 0 });
  await request(port, 'GET', '/api/library/query?id=missing_artist&limit=50&offset=100&reason=' + 'x'.repeat(200));
  assert.strictEqual(library.last('query')[1].limit, 50);
  assert.strictEqual(library.last('query')[1].offset, 100);
  assert.strictEqual(library.last('query')[1].params.reason.length, 40);
  assert.strictEqual((await request(port, 'GET', '/api/library/query')).status, 400);
  assert.strictEqual((await request(port, 'GET', '/api/library/query?id=../etc/passwd')).status, 400);
  assert.strictEqual((await request(port, 'GET', '/api/library/query?id=Missing_Artist')).status, 400);
  library.error = 'unknown check: nope';
  assert.strictEqual((await request(port, 'GET', '/api/library/query?id=nope_nope')).status, 400);
  library.error = 'database is locked';
  assert.strictEqual((await request(port, 'GET', '/api/library/query?id=missing_artist')).status, 500);
});

test('starting and stopping a scan', async (t) => {
  const { port, library } = await setup(t);
  const started = await request(port, 'POST', '/api/library/scan', { full: true });
  assert.deepStrictEqual([started.status, started.json.job.running], [200, true]);
  assert.deepStrictEqual(library.last('startScan')[1], { full: true });
  await request(port, 'POST', '/api/library/scan', {});
  assert.deepStrictEqual(library.last('startScan')[1], { full: false });
  library.error = 'A scan is already running';
  const second = await request(port, 'POST', '/api/library/scan', {});
  assert.deepStrictEqual([second.status, second.json.error], [409, 'A scan is already running']);
  assert.strictEqual((await request(port, 'POST', '/api/library/stop', {})).json.stopped, true);
  // like every change, a scan cannot be started by a page from another site
  const noHeader = await new Promise((resolve) => {
    const req = http.request({ port, method: 'POST', path: '/api/library/scan', headers: { 'Content-Type': 'text/plain' } }, (res) => resolve(res.statusCode));
    req.end('{}');
  });
  assert.strictEqual(noHeader, 403);
});

test('without a library the routes say so', async (t) => {
  const { port } = await setup(t, { library: null });
  assert.strictEqual((await request(port, 'GET', '/api/library/status')).status, 404);
  assert.strictEqual((await request(port, 'POST', '/api/library/scan', {})).status, 404);
});

test('saving tags updates the index for the files that were saved', async (t) => {
  const { port, library, files } = await setup(t);
  const res = await request(port, 'POST', '/api/write', { items: [{ path: files[0], tags: { title: 'A!' } }] });
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(library.last('refresh')[1], { items: [{ path: files[0], readPath: files[0] }], removed: [], moved: [] });
  const before = library.calls.length;
  await request(port, 'POST', '/api/write', { items: [{ path: files[0], tags: { title: 'A!' } }], bogus: true });
  assert.ok(library.calls.length > before);
});

test('renaming files removes the old names from the index, undo puts them back', async (t) => {
  const { port, library, files, root } = await setup(t);
  const target = (n) => path.join(root, 'Album', n);
  const done = await request(port, 'POST', '/api/rename', { paths: files, pattern: 'Track %tracknumber' });
  assert.ok(done.json.results.every((r) => r.ok), JSON.stringify(done.json));
  assert.deepStrictEqual(library.last('refresh')[1], {
    items: [{ path: target('Track 01.mp3'), readPath: target('Track 01.mp3') }, { path: target('Track 02.mp3'), readPath: target('Track 02.mp3') }],
    removed: files,
    moved: [[files[0], target('Track 01.mp3')], [files[1], target('Track 02.mp3')]]
  });
  const undo = await request(port, 'POST', '/api/undo', {});
  assert.strictEqual(undo.status, 200);
  assert.deepStrictEqual(library.last('refresh')[1], {
    items: files.map((f) => ({ path: f, readPath: f })),
    removed: [target('Track 01.mp3'), target('Track 02.mp3')],
    moved: [[target('Track 01.mp3'), files[0]], [target('Track 02.mp3'), files[1]]]
  });
  assert.ok(files.every((f) => fs.existsSync(f)));
});

test('the paths given to the index are the ones on disk when a second mount is in use', async (t) => {
  const { server, library } = await setup(t);
  server.rw = { translate: (p) => p.replace('/NAS/', '/tagmanager-NAS/') };
  server._indexRefresh(['/x/NAS/a.flac'], ['/x/NAS/b.flac']);
  assert.deepStrictEqual(library.last('refresh')[1], { items: [{ path: '/x/NAS/a.flac', readPath: '/x/tagmanager-NAS/a.flac' }], removed: ['/x/NAS/b.flac'], moved: [] });
});

test('a library that fails never fails the save', async (t) => {
  const failing = { refresh: () => Promise.reject(new Error('disk full')) };
  const { port, files } = await setup(t, { library: failing });
  const res = await request(port, 'POST', '/api/write', { items: [{ path: files[0], tags: { title: 'Z' } }] });
  assert.strictEqual(res.status, 200);
  assert.ok(res.json.results[0].ok);
});

test('from a scan to a check, through the real index and the HTTP API', async (t) => {
  const lib = makeLibrary('libapi-real-');
  const good = { artist: 'Band', album: 'Album', albumartist: 'Band', date: '1999', genre: 'Rock' };
  lib.track('A/01 One.flac', Object.assign({ title: 'One', tracknumber: '1' }, good));
  lib.track('A/02 Two.flac', Object.assign({ title: '02 - Two', tracknumber: '2' }, good));
  lib.track('A/03 Three.flac', Object.assign({ title: 'Three', tracknumber: '3' }, good, { artist: '' }));
  const library = new LibraryIndex({ script: SCRIPT, dbFile: lib.db, getRoots: () => [lib.root], logger: { info() {}, warn() {}, error() {} } });
  const { port } = await setup(t, { library, roots: [lib.root] });
  const empty = await request(port, 'GET', '/api/library/status');
  assert.deepStrictEqual([empty.json.tracks, empty.json.hasIndex], [0, false]);
  assert.strictEqual((await request(port, 'POST', '/api/library/scan', {})).status, 200);
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 50));
    if (!(await request(port, 'GET', '/api/library/status')).json.job.running) break;
  }
  const status = (await request(port, 'GET', '/api/library/status')).json;
  assert.deepStrictEqual([status.tracks, status.hasIndex, status.lastScan.status], [3, true, 'finished']);
  const checks = (await request(port, 'GET', '/api/library/queries')).json.queries;
  assert.ok(checks.some((q) => q.id === 'folders_no_image' && q.kind === 'folders'));
  const titles = (await request(port, 'GET', '/api/library/query?id=titles_suspect')).json;
  assert.deepStrictEqual(titles.rows.map((r) => [r.name, r.reason]), [['02 Two.flac', 'Title starts with the track number']]);
  assert.strictEqual((await request(port, 'GET', '/api/library/query?id=missing_artist')).json.total, 1);
  assert.strictEqual((await request(port, 'GET', '/api/library/summary')).json.counts.missing_artist, 1);
  // exclude the one result that is fine as it is, see it go, include it again
  const third = lib.abs('A/03 Three.flac');
  const done = await request(port, 'POST', '/api/library/exclude', { scope: 'track', check: 'missing_artist', paths: [third] });
  assert.deepStrictEqual([done.status, done.json.added, done.json.count], [200, 1, 1]);
  assert.strictEqual((await request(port, 'GET', '/api/library/query?id=missing_artist')).json.total, 0);
  assert.strictEqual((await request(port, 'GET', '/api/library/summary')).json.counts.missing_artist, 0);
  assert.strictEqual((await request(port, 'GET', '/api/library/status')).json.exclusions, 1);
  const listed = (await request(port, 'GET', '/api/library/exclusions')).json;
  assert.deepStrictEqual([listed.total, listed.rows[0].path, listed.rows[0].check_title], [1, third, 'Missing artist']);
  assert.strictEqual((await request(port, 'POST', '/api/library/reset-exclusions', {})).json.removed, 1);
  assert.strictEqual((await request(port, 'GET', '/api/library/query?id=missing_artist')).json.total, 1);
});

test('excluding results: only valid requests inside the music folders reach the library', async (t) => {
  const { port, library, root, files } = await setup(t);
  const post = (body) => request(port, 'POST', '/api/library/exclude', body);
  const ok = await post({ scope: 'folder', check: 'titles_suspect', paths: [path.join(root, 'Album')] });
  assert.deepStrictEqual([ok.status, ok.json.count], [200, 3]);
  assert.deepStrictEqual(library.last('exclude')[1], { scope: 'folder', check: 'titles_suspect', paths: [path.join(root, 'Album')] });
  assert.strictEqual((await post({ scope: 'track', check: '*', paths: [files[0]] })).status, 200);
  assert.strictEqual((await post({ scope: 'tree', check: 'missing_artist', paths: [root] })).status, 200, 'a whole music folder');
  const before = library.calls.length;
  const refused = [
    { scope: 'everything', check: 'titles_suspect', paths: [files[0]] },
    { scope: 'track', check: 'Titles', paths: [files[0]] },
    { scope: 'track', check: "x'; drop", paths: [files[0]] },
    { scope: 'track', check: '*', paths: [] },
    { scope: 'track', check: '*', paths: 'x' },
    { scope: 'track', check: '*', paths: ['/etc/passwd'] },
    { scope: 'track', check: '*', paths: [root + '-other/x.flac'] },     // starts like the music folder, is not inside it
    { scope: 'track', check: '*', paths: [files[0], '/etc/passwd'] },
    { scope: 'track', check: '*', paths: [files[0] + '\u0000'] },
    { scope: 'track', check: '*', paths: Array.from({ length: 501 }, () => files[0]) },
    { scope: 'track', check: '*' },
    {}
  ];
  for (const body of refused) assert.strictEqual((await post(body)).status, 400, JSON.stringify(body).slice(0, 80));
  assert.strictEqual(library.calls.length, before, 'none of them reached the library');
  library.error = 'unknown check: nope';
  assert.strictEqual((await post({ scope: 'track', check: 'nope_nope', paths: [files[0]] })).status, 400);
  library.error = 'database is locked';
  assert.strictEqual((await post({ scope: 'track', check: '*', paths: [files[0]] })).status, 500);
});

test('the list of exclusions, including again and the reset', async (t) => {
  const { port, library } = await setup(t);
  const list = await request(port, 'GET', '/api/library/exclusions?limit=99999&offset=-3');
  assert.strictEqual(list.json.rows[0].check_title, 'All checks');
  assert.deepStrictEqual(library.last('exclusions')[1], { limit: 1000, offset: 0 });
  await request(port, 'GET', '/api/library/exclusions?limit=50&offset=100');
  assert.deepStrictEqual(library.last('exclusions')[1], { limit: 50, offset: 100 });
  const include = await request(port, 'POST', '/api/library/include', { ids: [3, 4] });
  assert.deepStrictEqual([include.status, include.json.count], [200, 1]);
  assert.deepStrictEqual(library.last('unexclude')[1], [3, 4]);
  await request(port, 'POST', '/api/library/include', { ids: 'all' });
  assert.deepStrictEqual(library.last('unexclude')[1], [], 'not a list: nothing is included');
  const reset = await request(port, 'POST', '/api/library/reset-exclusions', {});
  assert.deepStrictEqual([reset.json.removed, reset.json.count], [4, 0]);
  // like every change, these need the header that another website cannot send
  const noHeader = await new Promise((resolve) => {
    const req = http.request({ port, method: 'POST', path: '/api/library/reset-exclusions', headers: { 'Content-Type': 'text/plain' } }, (res) => resolve(res.statusCode));
    req.end('{}');
  });
  assert.strictEqual(noHeader, 403);
});

test('Volumio is told about every kind of change: saved tags, renamed files and an undone rename', async (t) => {
  const changed = [];
  const { port, files, root } = await setup(t, { onChanged: (paths) => changed.push(paths.slice()) });
  const target = (n) => path.join(root, 'Album', n);
  await request(port, 'POST', '/api/write', { items: [{ path: files[0], tags: { title: 'New' } }] });
  assert.deepStrictEqual(changed.pop(), [files[0]]);
  await request(port, 'POST', '/api/rename', { paths: files, pattern: 'Track %tracknumber' });
  assert.deepStrictEqual(changed.pop(), [target('Track 01.mp3'), target('Track 02.mp3')]);
  await request(port, 'POST', '/api/undo', {});
  assert.deepStrictEqual(changed.pop().sort(), files.slice().sort(), 'the old names are put back in Volumio\'s library too');
});

// ------------------------------------------------------------------ fixing the extra spaces in titles

const fixRequest = (port, body) => request(port, 'POST', '/api/library/fix', body);

test('fixing extra spaces in titles: the preview writes nothing and says what would change', async (t) => {
  const { port, library, files, tags } = await setup(t);
  tags.db.set(files[0], { title: '  Dreams  (live) ', artist: 'Band' });
  tags.db.set(files[1], { title: 'Already clean', artist: 'Band' });          // the index is a little behind: this one is fine now
  library.rows = files.map((f) => ({ path: f, name: path.basename(f) }));
  const preview = await fixRequest(port, { fix: 'title_spaces', apply: false });
  assert.strictEqual(preview.status, 200);
  assert.deepStrictEqual([preview.json.count, preview.json.total, preview.json.skipped, preview.json.limit], [1, 2, 0, 2000]);
  assert.deepStrictEqual(preview.json.examples, [{ path: files[0], before: '  Dreams  (live) ', after: 'Dreams (live)' }]);
  assert.deepStrictEqual(library.last('query')[1].params, { reason: 'spaces' }, 'it asks for the check "extra spaces in the title"');
  assert.strictEqual(tags.db.get(files[0]).title, '  Dreams  (live) ', 'nothing was written');
  const same = await fixRequest(port, { fix: 'title_spaces' });                  // no apply: still only a preview
  assert.strictEqual(same.json.count, 1);
  assert.strictEqual(tags.db.get(files[0]).title, '  Dreams  (live) ');
});

test('fixing extra spaces in titles: only the title tag changes, the file names stay, one undo brings it back', async (t) => {
  const { port, library, files, tags } = await setup(t);
  tags.db.set(files[0], { title: '  Dreams  (live) ', artist: 'Band', album: 'A' });
  tags.db.set(files[1], { title: 'Two\u00a0\u00a0Spaces', artist: 'Band' });
  library.rows = files.map((f) => ({ path: f, name: path.basename(f) }));
  const done = await fixRequest(port, { fix: 'title_spaces', apply: true });
  assert.strictEqual(done.status, 200);
  assert.deepStrictEqual([done.json.fixed, done.json.failed, done.json.left], [2, [], 0]);
  assert.deepStrictEqual(tags.db.get(files[0]), { title: 'Dreams (live)', artist: 'Band', album: 'A' }, 'other tags are untouched');
  assert.strictEqual(tags.db.get(files[1]).title, 'Two Spaces');
  assert.ok(files.every((f) => fs.existsSync(f)), 'the file names are as they were');
  assert.deepStrictEqual(fs.readdirSync(path.dirname(files[0])).sort(), files.map((f) => path.basename(f)).sort(), 'and nothing else was added or renamed');
  assert.strictEqual(library.settledCalls, 1, 'the page gets an up to date check');
  const undo = await request(port, 'POST', '/api/undo', {});
  assert.strictEqual(undo.json.restored, 2, 'both titles come back in one undo');
  assert.strictEqual(tags.db.get(files[0]).title, '  Dreams  (live) ');
  assert.strictEqual(tags.db.get(files[1]).title, 'Two\u00a0\u00a0Spaces');
});

test('fixing extra spaces in titles: read-only mode, unknown fixes, and files that must not be touched', async (t) => {
  const readOnly = await setup(t, { readOnly: true });
  readOnly.tags.db.set(readOnly.files[0], { title: ' x ' });
  readOnly.library.rows = [{ path: readOnly.files[0], name: 'a' }];
  assert.strictEqual((await fixRequest(readOnly.port, { fix: 'title_spaces', apply: false })).json.count, 1, 'looking is allowed');
  assert.strictEqual((await fixRequest(readOnly.port, { fix: 'title_spaces', apply: true })).status, 403, 'writing is not');
  assert.strictEqual(readOnly.tags.db.get(readOnly.files[0]).title, ' x ');

  const { port, library, files, tags, root } = await setup(t);
  assert.strictEqual((await fixRequest(port, { fix: 'everything', apply: true })).status, 400);
  assert.strictEqual((await fixRequest(port, {})).status, 400);
  const wav = path.join(root, 'Album', 'x.wav');
  fs.writeFileSync(wav, 'x');
  tags.db.set(files[0], { title: ' a ' });
  tags.db.set(wav, { title: ' b ' });
  library.rows = [files[0], wav, '/etc/passwd', path.join(root, 'Album', 'gone.mp3'), root + '-other/x.mp3'].map((p) => ({ path: p, name: path.basename(p) }));
  const preview = await fixRequest(port, { fix: 'title_spaces' });
  assert.deepStrictEqual([preview.json.count, preview.json.skipped], [1, 4], 'a format that cannot be edited, a path outside the music folders, a file that is gone');
  const done = await fixRequest(port, { fix: 'title_spaces', apply: true });
  assert.strictEqual(done.json.fixed, 1);
  assert.strictEqual(tags.db.get(wav).title, ' b ');
  const library2 = (await setup(t, { library: null })).port;
  assert.strictEqual((await fixRequest(library2, { fix: 'title_spaces' })).status, 404);
});

test('fixing extra spaces in titles: a big library is fixed in steps of 2000, in one undo step each', async (t) => {
  const { port, library, tags, root } = await setup(t);
  const dir = path.join(root, 'Big');
  fs.mkdirSync(dir);
  const files = Array.from({ length: 2100 }, (_, i) => path.join(dir, String(i).padStart(4, '0') + '.mp3'));
  files.forEach((f) => { fs.writeFileSync(f, 'x'); tags.db.set(f, { title: ' T ' + path.basename(f) }); });
  library.rows = files.map((f) => ({ path: f, name: path.basename(f) }));
  const preview = await fixRequest(port, { fix: 'title_spaces' });
  assert.deepStrictEqual([preview.json.count, preview.json.total, preview.json.limit], [2000, 2100, 2000]);
  const done = await fixRequest(port, { fix: 'title_spaces', apply: true });
  assert.deepStrictEqual([done.json.fixed, done.json.left], [2000, 100]);
  assert.strictEqual(files.filter((f) => tags.db.get(f).title === 'T ' + path.basename(f)).length, 2000);
  const undo = await request(port, 'POST', '/api/undo', {});
  assert.strictEqual(undo.json.restored, 2000);
  assert.ok(files.every((f) => tags.db.get(f).title === ' T ' + path.basename(f)));
});

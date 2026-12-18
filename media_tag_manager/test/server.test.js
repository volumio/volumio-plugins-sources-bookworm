'use strict';

// Exercises the HTTP API with an in-memory stand-in for tagtool.py.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { TagServer } = require('../lib/server');
const { Journal } = require('../lib/journal');

class FakeTags {
  constructor() { this.db = new Map(); }
  async read(paths) {
    return paths.map((p) => ({ path: p, editable: /\.(mp3|flac)$/.test(p), tags: Object.assign({}, this.db.get(p)), info: {} }));
  }
  async write(items) {
    return items.map((item) => {
      const cur = Object.assign({}, this.db.get(item.path));
      const before = {};
      Object.entries(item.tags || {}).forEach(([k, v]) => {
        before[k] = cur[k] || null;
        if (v === null) delete cur[k]; else cur[k] = v;
      });
      this.db.set(item.path, cur);
      return { path: item.path, ok: true, before, warnings: [] };
    });
  }
  async art() { return null; }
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
        resolve({ status: res.statusCode, json, text, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

test('API round trip', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'tms-'));
  const root = path.join(base, 'NAS');
  fs.mkdirSync(path.join(root, 'Album'), { recursive: true });
  ['01 - A.mp3', '02 - B.mp3'].forEach((n) => fs.writeFileSync(path.join(root, 'Album', n), 'x'));
  fs.writeFileSync(path.join(root, 'Album', 'cover.jpg'), 'x');

  const cfg = { roots: [root], readOnly: false, autoRescan: true };
  const changed = [];
  const server = new TagServer({
    getConfig: () => cfg,
    tags: new FakeTags(),
    journal: new Journal(path.join(base, 'journal.json')),
    logger: { info() {}, warn() {}, error() {} },
    onChanged: (p) => changed.push(...p),
    webDir: path.join(__dirname, '..', 'web')
  });
  await server.start(0);
  const port = server.server.address().port;
  t.after(() => server.stop());

  const page = await request(port, 'GET', '/');
  assert.strictEqual(page.status, 200);
  assert.match(page.headers['content-security-policy'], /script-src 'self'/);

  const album = path.join(root, 'Album');
  const list = await request(port, 'GET', '/api/list?path=' + encodeURIComponent(album));
  assert.deepStrictEqual(list.json.tracks.map((x) => x.name), ['01 - A.mp3', '02 - B.mp3']);
  assert.strictEqual(list.json.parent, root);
  const top = await request(port, 'GET', '/api/list?path=' + encodeURIComponent(root));
  assert.strictEqual(top.json.parent, '');

  assert.strictEqual((await request(port, 'GET', '/api/list?path=' + encodeURIComponent('/etc'))).status, 403);
  assert.strictEqual((await request(port, 'GET', '/api/list?path=' + encodeURIComponent(root + '/../x'))).status, 403);
  assert.strictEqual((await request(port, 'GET', '/', null, { Host: 'evil.example.com' })).status, 403);

  // POST without the custom header is refused
  const noHeader = await new Promise((resolve) => {
    const req = http.request({ port, method: 'POST', path: '/api/undo', headers: { 'Content-Type': 'text/plain' } }, (res) => resolve(res.statusCode));
    req.end('{}');
  });
  assert.strictEqual(noHeader, 403);

  const paths = list.json.tracks.map((x) => x.path);
  const spec = { fromFilename: '%tracknumber - %title', set: { album: 'Greatest' }, autoNumber: { start: 1, total: true } };
  const preview = await request(port, 'POST', '/api/batch', { paths, spec, preview: true });
  assert.strictEqual(preview.json.plan[1].changes.title, 'B');
  assert.strictEqual(changed.length, 0);

  const applied = await request(port, 'POST', '/api/batch', { paths, spec });
  assert.ok(applied.json.results.every((r) => r.ok));
  const after = await request(port, 'GET', '/api/list?path=' + encodeURIComponent(album));
  assert.strictEqual(after.json.tracks[0].tags.album, 'Greatest');
  assert.strictEqual(after.json.tracks[1].tags.tracknumber, '2/2');

  const rename = await request(port, 'POST', '/api/rename', { paths, pattern: '%tracknumber - %title', preview: true });
  assert.deepStrictEqual(rename.json.plan.map((p) => p.newName), ['01 - A.mp3', '02 - B.mp3'].map((n) => n)); // already matching names
  assert.ok(rename.json.plan.every((p) => p.conflict === 'unchanged'));

  const undo = await request(port, 'POST', '/api/undo', {});
  assert.strictEqual(undo.status, 200);
  const reverted = await request(port, 'GET', '/api/list?path=' + encodeURIComponent(album));
  assert.strictEqual(reverted.json.tracks[0].tags.album, undefined);

  cfg.readOnly = true;
  assert.strictEqual((await request(port, 'POST', '/api/batch', { paths, spec })).status, 403);
});

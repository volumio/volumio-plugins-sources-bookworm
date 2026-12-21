'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const fsu = require('../lib/fsutil');
const { sanitizeColumns } = require('../lib/prefs');
const { TagServer } = require('../lib/server');
const { Journal } = require('../lib/journal');

function makeTree() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'tree-'));
  const root = path.join(base, 'NAS');
  const add = (rel) => {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'x');
  };
  [
    'AC-DC/Highway to Hell/01 Highway to Hell.flac', 'AC-DC/Highway to Hell/02 Girls Got Rhythm.flac',
    'AC-DC/Back in Black/01 Hells Bells.flac', 'AC-DC/Back in Black/10 Back in Black.flac', 'AC-DC/Back in Black/2 Shoot to Thrill.flac',
    'AC-DC/Back in Black/cover.jpg', 'AC-DC/Back in Black/.hidden.flac', 'AC-DC/.hidden/01 no.flac',
    'AC-DC/single.mp3', 'AC-DC/Live/CD1/01 a.flac', 'AC-DC/Live/CD2/01 b.flac', 'Other/01 x.flac'
  ].forEach(add);
  return { base, root };
}

test('listTree finds everything below a folder, sorted by folder then name', async () => {
  const { root } = makeTree();
  const result = await fsu.listTree(path.join(root, 'AC-DC'));
  assert.strictEqual(result.truncated, false);
  assert.deepStrictEqual(result.files.map((f) => (f.rel ? f.rel + '/' : '') + f.name), [
    'single.mp3',
    'Back in Black/01 Hells Bells.flac', 'Back in Black/2 Shoot to Thrill.flac', 'Back in Black/10 Back in Black.flac', // numbers sort as numbers
    'Highway to Hell/01 Highway to Hell.flac', 'Highway to Hell/02 Girls Got Rhythm.flac',
    'Live/CD1/01 a.flac', 'Live/CD2/01 b.flac'
  ]);
  assert.strictEqual(result.folders, 6); // AC-DC, Back in Black, Highway to Hell, Live, CD1, CD2 (hidden ones are skipped)
});

test('listTree skips linked folders, honours the limit and the depth', async () => {
  const { base, root } = makeTree();
  fs.symlinkSync(path.join(root, 'Other'), path.join(root, 'AC-DC', 'link-to-other'));
  fs.symlinkSync(root, path.join(root, 'AC-DC', 'Live', 'loop')); // a loop back up
  const all = await fsu.listTree(path.join(root, 'AC-DC'));
  assert.ok(!all.files.some((f) => f.rel.includes('link-to-other') || f.rel.includes('loop')));
  const limited = await fsu.listTree(path.join(root, 'AC-DC'), { limit: 3 });
  assert.strictEqual(limited.files.length, 3);
  assert.strictEqual(limited.truncated, true);
  const shallow = await fsu.listTree(path.join(root, 'AC-DC'), { maxDepth: 1 });
  assert.ok(!shallow.files.some((f) => f.rel.startsWith('Live/CD')));
  assert.ok(shallow.files.some((f) => f.rel === 'Live') === false); // Live holds only CD folders
  assert.strictEqual((await fsu.listTree(path.join(base, 'does-not-exist'))).files.length, 0);
});

test('makeResolver is as strict as resolveSafe', async () => {
  const { root } = makeTree();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'out-'));
  fs.symlinkSync(outside, path.join(root, 'escape'));
  const resolve = fsu.makeResolver([root]);
  assert.strictEqual(await resolve(path.join(root, 'Other', '01 x.flac')), path.join(root, 'Other', '01 x.flac'));
  await assert.rejects(resolve(path.join(root, 'escape')), { status: 403 });
  await assert.rejects(resolve(root + '/../x'), { status: 403 });
  await assert.rejects(resolve('/etc/passwd'), { status: 403 });
  await assert.rejects(resolve(path.join(root, 'missing.flac')), { status: 404 });
  await assert.rejects(resolve(''), { status: 400 });
});

test('the folder column width can be stored', () => {
  assert.deepStrictEqual(sanitizeColumns({ folder: 300, bogus: 5 }), { folder: 300 });
});

test('API: a folder tree is listed first, the tags follow in batches', async (t) => {
  const { base, root } = makeTree();
  const reads = [];
  const tags = {
    read: async (ps) => { reads.push(ps.length); return ps.map((p) => ({ path: p, editable: true, tags: { title: path.basename(p, path.extname(p)), album: path.basename(path.dirname(p)) }, info: { codec: 'FLAC' } })); },
    write: async () => [], art: async () => null
  };
  const server = new TagServer({ getConfig: () => ({ roots: [root], readOnly: false }), tags, journal: new Journal(path.join(base, 'j.json')),
    readMounts: async () => [], logger: { info() {}, warn() {}, error() {} }, webDir: path.join(__dirname, '..', 'web') });
  await server.start(0);
  t.after(() => server.stop());
  const port = server.server.address().port;
  const call = (method, url, body) => new Promise((resolve, reject) => {
    const req = http.request({ port, method, path: url, headers: body ? { 'Content-Type': 'application/json', 'X-TagManager': '1' } : {} }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString()) }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });

  const acdc = path.join(root, 'AC-DC');
  const tree = await call('GET', '/api/list?recursive=1&path=' + encodeURIComponent(acdc));
  assert.strictEqual(tree.status, 200);
  assert.strictEqual(tree.json.recursive, true);
  assert.strictEqual(tree.json.truncated, false);
  assert.strictEqual(tree.json.tracks.length, 8);
  assert.deepStrictEqual(tree.json.tracks[0], {
    path: path.join(acdc, 'single.mp3'), name: 'single.mp3', folder: '', editable: true, loaded: false, tags: {}, info: {}, error: null
  });
  assert.strictEqual(tree.json.tracks[1].folder, 'Back in Black');
  assert.deepStrictEqual(reads, [], 'listing the tree reads no tags yet');
  assert.ok(tree.json.dirs.some((d) => d.name === 'Live'), 'the sub-folders stay available for navigation');

  const batch = await call('POST', '/api/tags', { paths: tree.json.tracks.slice(0, 3).map((x) => x.path) });
  assert.strictEqual(batch.status, 200);
  assert.deepStrictEqual(batch.json.tracks.map((x) => [x.name || path.basename(x.path), x.loaded, x.tags.album]), [
    ['single.mp3', true, 'AC-DC'], ['01 Hells Bells.flac', true, 'Back in Black'], ['2 Shoot to Thrill.flac', true, 'Back in Black']
  ]);

  // safety
  assert.strictEqual((await call('POST', '/api/tags', { paths: ['/etc/passwd'] })).status, 403);
  assert.strictEqual((await call('POST', '/api/tags', { paths: [path.join(acdc, 'Back in Black', 'cover.jpg')] })).status, 400);
  assert.strictEqual((await call('POST', '/api/tags', { paths: [] })).status, 400);
  assert.strictEqual((await call('POST', '/api/tags', { paths: Array(301).fill(path.join(acdc, 'single.mp3')) })).status, 400);
  assert.strictEqual((await call('GET', '/api/list?recursive=1&path=' + encodeURIComponent('/etc'))).status, 403);
  // the flat list still reads the tags itself, and tags=0 skips them
  const flat = await call('GET', '/api/list?path=' + encodeURIComponent(acdc));
  assert.strictEqual(flat.json.recursive, false);
  assert.ok(flat.json.tracks.every((x) => x.loaded === true));
  const quick = await call('GET', '/api/list?tags=0&path=' + encodeURIComponent(acdc));
  assert.ok(quick.json.tracks.every((x) => x.loaded === false && x.editable));
});

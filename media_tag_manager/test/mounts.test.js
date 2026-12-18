'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { parseMounts, mountFor, checkWritable, explain, friendlyError } = require('../lib/mounts');
const { TagServer } = require('../lib/server');
const { Journal } = require('../lib/journal');

const PROC = [
  'overlay / overlay rw,relatime 0 0',
  '//192.168.1.5/Music /mnt/NAS/QNAP cifs ro,relatime,vers=3.0,dir_mode=0777,file_mode=0777 0 0',
  '//192.168.1.5/My\\040Files /mnt/NAS/Files\\040Share cifs rw,relatime 0 0',
  '/dev/sda1 /media/usb ext4 rw,noatime 0 0'
].join('\n');

test('parseMounts and mountFor pick the right mount (also with spaces in the name)', () => {
  const mounts = parseMounts(PROC);
  assert.strictEqual(mounts.length, 4);
  assert.strictEqual(mountFor(mounts, '/mnt/NAS/QNAP/B/Bob Marley/x.flac').type, 'cifs');
  assert.strictEqual(mountFor(mounts, '/mnt/NAS/QNAP').point, '/mnt/NAS/QNAP');
  assert.strictEqual(mountFor(mounts, '/mnt/NAS/QNAP2/x').point, '/'); // not a prefix match of QNAP
  assert.strictEqual(mountFor(mounts, '/mnt/NAS/Files Share/a.mp3').point, '/mnt/NAS/Files Share');
});

test('checkWritable: read-only mount, writable mount, real permission problems', async () => {
  const mounts = parseMounts(PROC);
  const ro = await checkWritable('/mnt/NAS/QNAP/B/x.flac', mounts);
  assert.deepStrictEqual([ro.ok, ro.reason], [false, 'readonly']);
  assert.match(explain(ro), /mounted read-only \(cifs mount \/mnt\/NAS\/QNAP\).*replace "ro" with "rw"/s);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-'));
  assert.strictEqual((await checkWritable(dir, parseMounts('overlay / overlay rw 0 0'))).ok, true);
  assert.strictEqual((await checkWritable(dir, [{ device: 'x', point: dir, type: 'cifs', options: ['ro'] }])).reason, 'readonly');
  if (process.getuid && process.getuid() !== 0) {
    fs.chmodSync(dir, 0o500);
    assert.strictEqual((await checkWritable(dir, [])).reason, 'permission');
    fs.chmodSync(dir, 0o700);
  }
});

test('friendlyError turns the raw Python errors into advice', () => {
  assert.match(friendlyError("[Errno 30] Read-only file system: '/mnt/NAS/x.flac'"), /mounted read-only/);
  assert.match(friendlyError("[Errno 13] Permission denied: '/mnt/NAS/x.flac'"), /write access to the share/);
  assert.strictEqual(friendlyError('unsupported file'), 'unsupported file');
});

test('a read-only mount: one clear message, nothing written, history kept', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ro-'));
  const root = path.join(base, 'NAS');
  fs.mkdirSync(path.join(root, 'Album'), { recursive: true });
  const files = ['a.flac', 'b.flac', 'c.flac'].map((n) => path.join(root, 'Album', n));
  files.forEach((f) => fs.writeFileSync(f, 'x'));
  let writes = 0;
  const tags = {
    read: async (ps) => ps.map((p) => ({ path: p, editable: true, tags: { title: 'T' }, info: {} })),
    write: async (items) => { writes += items.length; return items.map((i) => ({ path: i.path, ok: true, before: { title: 'T' }, warnings: [] })); },
    art: async () => null
  };
  let readOnly = true;
  const mountFile = () => [{ device: '//nas/Music', point: root, type: 'cifs', options: readOnly ? ['ro'] : ['rw'] }];
  const journal = new Journal(path.join(base, 'j.json'));
  await journal.add('earlier change', [{ path: files[0], before: { title: 'Old' } }]);
  const server = new TagServer({
    getConfig: () => ({ roots: [root], readOnly: false }), tags, journal, readMounts: async () => mountFile(),
    logger: { info() {}, warn() {}, error() {} }, webDir: path.join(__dirname, '..', 'web')
  });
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

  const list = await call('GET', '/api/list?path=' + encodeURIComponent(path.join(root, 'Album')));
  assert.strictEqual(list.json.writable, false);
  assert.match(list.json.writableNote, /mounted read-only/);

  const write = await call('POST', '/api/write', { items: files.map((p) => ({ path: p, tags: { title: 'New' } })) });
  assert.strictEqual(write.status, 403);
  assert.match(write.json.error, /Settings > Sources/);
  assert.strictEqual(writes, 0);

  const rename = await call('POST', '/api/rename', { paths: files, pattern: '%title' });
  assert.ok(rename.status === 403 || rename.json.results.every((r) => !r.ok));
  assert.ok(fs.existsSync(files[0]));

  const undo = await call('POST', '/api/undo', {});
  assert.strictEqual(undo.status, 403);
  assert.strictEqual((await journal.list()).length, 1); // the history is still there

  readOnly = false; // the user switched the drive to "rw"
  const list2 = await call('GET', '/api/list?path=' + encodeURIComponent(path.join(root, 'Album')));
  assert.strictEqual(list2.json.writable, true);
  const ok = await call('POST', '/api/write', { items: files.map((p) => ({ path: p, tags: { title: 'New' } })) });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(writes, 3);
});

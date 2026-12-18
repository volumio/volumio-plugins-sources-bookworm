'use strict';

// The HTTP server with the real RwMounts, on a pretend mount table.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { TagServer } = require('../lib/server');
const { Journal } = require('../lib/journal');
const { RwMounts } = require('../lib/rwmount');

function setup({ autoRw = true, remountOk = true, idle = 5 } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'arw-'));
  const root = path.join(base, 'NAS', 'QNAP');
  const secondBase = path.join(base, 'tagmanager');
  fs.mkdirSync(path.join(root, 'Album'), { recursive: true });
  const files = ['01 a.flac', '02 b.flac'].map((n) => path.join(root, 'Album', n));
  files.forEach((f) => fs.writeFileSync(f, 'x'));
  const world = { mounts: [{ device: '//192.168.1.5/Music', point: root, type: 'cifs', options: ['ro', 'vers=3.0', 'username=bob'] }], commands: [], remountOk };
  const exec = async (cmd, args) => {
    const line = cmd === '/usr/bin/sudo' ? args.slice(1) : [cmd].concat(args); // drop "sudo -n"
    const [bin, ...rest] = line;
    world.commands.push(line.join(' '));
    if (bin === '/bin/mkdir') { fs.mkdirSync(rest[1], { recursive: true }); return { code: 0, stdout: '', stderr: '' }; }
    if (bin === '/bin/rmdir') { fs.rmSync(rest[0], { recursive: true, force: true }); return { code: 0, stdout: '', stderr: '' }; }
    if (bin === '/bin/mount' && rest[0] === '-o') {
      const m = world.mounts.find((x) => x.point === rest[2]);
      if (rest[1] === 'remount,rw') {
        if (!world.remountOk) return { code: 32, stdout: '', stderr: 'refused' };
        m.options = m.options.filter((o) => o !== 'ro').concat('rw');
      } else m.options = m.options.filter((o) => o !== 'rw').concat('ro');
      return { code: 0, stdout: '', stderr: '' };
    }
    if (bin === '/bin/mount' && rest[0] === '-t') { // the second mount shows the same files
      fs.cpSync(root, rest[3], { recursive: true });
      world.mounts.push({ device: rest[2], point: rest[3], type: rest[1], options: ['rw'] });
      return { code: 0, stdout: '', stderr: '' };
    }
    if (bin === '/bin/umount') { world.mounts = world.mounts.filter((m) => m.point !== rest[0]); return { code: 0, stdout: '', stderr: '' }; }
    return { code: 0, stdout: '', stderr: '' };
  };
  const readMounts = async () => world.mounts.map((m) => Object.assign({}, m, { options: m.options.slice() }));
  const cfg = { roots: [root], readOnly: false, autoRw, rwIdleMinutes: idle };
  const rw = new RwMounts({ getConfig: () => cfg, readMounts, exec, sleep: async () => {}, secondBase, networkConfigFile: path.join(base, 'net.json'), stateFile: path.join(base, 'state.json') });
  fs.writeFileSync(path.join(base, 'net.json'), JSON.stringify([{ name: 'QNAP', ip: '192.168.1.5', path: 'Music', password: 'pw' }]));
  const seen = { writes: [], reads: [] };
  const tags = {
    read: async (ps) => { seen.reads.push(...ps); return ps.map((p) => ({ path: p, editable: true, tags: { title: path.basename(p, '.flac') }, info: {} })); },
    write: async (items) => { seen.writes.push(...items.map((i) => i.path)); return items.map((i) => ({ path: i.path, ok: true, before: { title: 'T' }, warnings: [] })); },
    art: async () => null
  };
  const server = new TagServer({ getConfig: () => cfg, tags, journal: new Journal(path.join(base, 'j.json')), readMounts, rw,
    logger: { info() {}, warn() {}, error() {} }, webDir: path.join(__dirname, '..', 'web') });
  return { base, root, files, world, rw, server, cfg, seen, secondBase };
}

function caller(port) {
  return (method, url, body) => new Promise((resolve, reject) => {
    const req = http.request({ port, method, path: url, headers: body ? { 'Content-Type': 'application/json', 'X-TagManager': '1' } : {} }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString()) }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

test('automatic: saving on a read-only drive switches it to read-write, and it can be switched back', async (t) => {
  const s = setup();
  await s.server.start(0);
  t.after(() => s.server.stop());
  const call = caller(s.server.server.address().port);

  const list = await call('GET', '/api/list?path=' + encodeURIComponent(path.join(s.root, 'Album')));
  assert.strictEqual(list.json.writable, false);
  assert.strictEqual(list.json.canEnable, true);
  assert.strictEqual(list.json.autoRw, true);
  assert.match(list.json.writableNote, /switches it to read-write when you save.*after 5 minutes/s);

  const write = await call('POST', '/api/write', { items: s.files.map((p) => ({ path: p, tags: { title: 'New' } })) });
  assert.strictEqual(write.status, 200);
  assert.ok(write.json.results.every((r) => r.ok));
  assert.ok(s.world.commands.includes('/bin/mount -o remount,rw ' + s.root));
  assert.deepStrictEqual(s.seen.writes, s.files);

  const status = await call('GET', '/api/rw');
  assert.deepStrictEqual(status.json.sessions.map((x) => [x.point, x.mode]), [[s.root, 'remount']]);
  assert.strictEqual(status.json.idleMinutes, 5);
  const list2 = await call('GET', '/api/list?path=' + encodeURIComponent(path.join(s.root, 'Album')));
  assert.strictEqual(list2.json.writable, true);

  const released = await call('POST', '/api/rw/release', {});
  assert.strictEqual(released.status, 200);
  assert.deepStrictEqual(released.json.sessions, []);
  assert.ok(s.world.commands.includes('/bin/mount -o remount,ro ' + s.root));
  assert.ok(s.world.mounts[0].options.includes('ro'));
  assert.strictEqual((await call('POST', '/api/rw/release', { point: '/etc' })).status, 404);
});

test('manual: nothing is switched until you ask', async (t) => {
  const s = setup({ autoRw: false });
  await s.server.start(0);
  t.after(() => s.server.stop());
  const call = caller(s.server.server.address().port);
  const dir = path.join(s.root, 'Album');
  const list = await call('GET', '/api/list?path=' + encodeURIComponent(dir));
  assert.strictEqual(list.json.canEnable, true);
  assert.strictEqual(list.json.autoRw, false);

  const blocked = await call('POST', '/api/write', { items: [{ path: s.files[0], tags: { title: 'New' } }] });
  assert.strictEqual(blocked.status, 403);
  assert.match(blocked.json.error, /Switch to read-write/);
  assert.ok(!s.world.commands.some((c) => c.includes('remount')));
  assert.strictEqual(s.seen.writes.length, 0);

  assert.strictEqual((await call('POST', '/api/rw/enable', { path: dir })).status, 200);
  assert.strictEqual((await call('POST', '/api/write', { items: [{ path: s.files[0], tags: { title: 'New' } }] })).status, 200);
  assert.strictEqual((await call('POST', '/api/rw/enable', { path: '/etc' })).status, 403);
});

test('second mount: reads, writes and renames go through /mnt/tagmanager, results keep the usual paths', async (t) => {
  const s = setup({ remountOk: false });
  await s.server.start(0);
  t.after(() => s.server.stop());
  const call = caller(s.server.server.address().port);
  const write = await call('POST', '/api/write', { items: s.files.map((p) => ({ path: p, tags: { title: 'New' } })) });
  assert.strictEqual(write.status, 200, JSON.stringify(write.json));
  assert.ok(write.json.results.every((r) => r.ok && s.files.includes(r.path)), 'results use the paths the user knows');
  assert.ok(s.seen.writes.every((p) => p.startsWith(s.secondBase)), 'the files were written through the second mount: ' + s.seen.writes[0]);
  assert.strictEqual((await call('GET', '/api/rw')).json.sessions[0].mode, 'second');

  const list = await call('GET', '/api/list?path=' + encodeURIComponent(path.join(s.root, 'Album')));
  assert.strictEqual(list.json.writable, true);
  assert.deepStrictEqual(list.json.tracks.map((x) => x.path), s.files); // shown under the original path
  assert.ok(s.seen.reads.every((p) => p.startsWith(s.secondBase)));

  const rename = await call('POST', '/api/rename', { paths: s.files, pattern: 'renamed %title' });
  assert.strictEqual(rename.status, 200, JSON.stringify(rename.json));
  const mirrored = fs.readdirSync(path.join(s.secondBase, fs.readdirSync(s.secondBase)[0], 'Album'));
  assert.ok(mirrored.every((n) => n.startsWith('renamed ')), 'the rename happened on the second mount: ' + mirrored);

  await call('POST', '/api/rw/release', {});
  assert.ok(!s.world.mounts.some((m) => m.point.startsWith(s.secondBase)));
  assert.ok(!fs.existsSync(path.join(s.secondBase, 'x')) && fs.readdirSync(s.secondBase).length === 0, 'the temporary mount point is removed');
});

test('a drive that cannot be switched gives one message that says why', async (t) => {
  const s = setup({ remountOk: false });
  fs.writeFileSync(path.join(s.base, 'net.json'), '[]'); // no password known, so no second mount either
  await s.server.start(0);
  t.after(() => s.server.stop());
  const call = caller(s.server.server.address().port);
  const r = await call('POST', '/api/write', { items: s.files.map((p) => ({ path: p, tags: { title: 'New' } })) });
  assert.strictEqual(r.status, 403);
  assert.match(r.json.error, /tried to switch this drive to read-write but could not.*password of this drive was not found.*Settings > Sources/s);
  assert.strictEqual(s.seen.writes.length, 0);
});

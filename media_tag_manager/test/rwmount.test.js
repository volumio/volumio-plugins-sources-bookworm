'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const rwmount = require('../lib/rwmount');
const { RwMounts, pickSafeOptions, safeName } = rwmount;
const { readMounts } = require('../lib/mounts');

/** A small pretend operating system: a mount table and the commands that change it. */
function makeWorld(initial, opts) {
  const world = {
    mounts: initial.slice(),
    commands: [],
    remountOk: true,
    busy: false,
    secondOk: true,
    seenCredentials: null
  };
  world.exec = async (cmd, args) => {
    const line = [cmd].concat(args);
    // drop a leading sudo so tests also pass when run as a normal user
    if (cmd === '/usr/bin/sudo') line.splice(0, 2);
    world.commands.push(line.join(' '));
    const [bin, ...rest] = line;
    if (bin === '/bin/sync' || bin === '/bin/mkdir' || bin === '/bin/rmdir') return { code: 0, stdout: '', stderr: '' };
    if (bin === '/bin/mount' && rest[0] === '-o') {
      const point = rest[2];
      const m = world.mounts.find((x) => x.point === point);
      if (rest[1] === 'remount,rw') {
        if (!world.remountOk || !m) return { code: 32, stdout: '', stderr: 'remount refused' };
        m.options = m.options.filter((o) => o !== 'ro').concat('rw');
        return { code: 0, stdout: '', stderr: '' };
      }
      if (rest[1] === 'remount,ro') {
        if (world.busy) return { code: 32, stdout: '', stderr: 'mount point is busy' };
        m.options = m.options.filter((o) => o !== 'rw').concat('ro');
        return { code: 0, stdout: '', stderr: '' };
      }
    }
    if (bin === '/bin/mount' && rest[0] === '-t') {
      if (!world.secondOk) return { code: 32, stdout: '', stderr: 'mount error(13): Permission denied' };
      const optionList = rest[rest.indexOf('-o') + 1].split(',');
      const cred = optionList.find((o) => o.startsWith('credentials='));
      if (cred) world.seenCredentials = fs.readFileSync(cred.slice(12), 'utf8');
      world.mounts.push({ device: rest[2], point: rest[3], type: rest[1], options: optionList });
      return { code: 0, stdout: '', stderr: '' };
    }
    if (bin === '/bin/umount') {
      if (world.busy) return { code: 32, stdout: '', stderr: 'target is busy' };
      world.mounts = world.mounts.filter((m) => m.point !== rest[0]);
      return { code: 0, stdout: '', stderr: '' };
    }
    return { code: 1, stdout: '', stderr: 'unknown command ' + line.join(' ') };
  };
  world.readMounts = async () => world.mounts.map((m) => Object.assign({}, m, { options: m.options.slice() }));
  const cfg = Object.assign({ roots: ['/mnt/NAS', '/media'], rwIdleMinutes: 0 }, opts);
  world.rw = new RwMounts({
    getConfig: () => cfg, readMounts: world.readMounts, exec: world.exec, sleep: async () => {},
    stateFile: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rws-')), 'state.json'), secondBase: '/mnt/tagmanager',
    networkConfigFile: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rwn-')), 'network.json')
  });
  world.cfg = cfg;
  return world;
}

const QNAP = { device: '//192.168.1.5/Music', point: '/mnt/NAS/QNAP', type: 'cifs', options: ['ro', 'relatime', 'vers=3.0', 'username=bob', 'addr=192.168.1.5', 'file_mode=0777', 'dir_mode=0777'] };
const USB = { device: '/dev/sda1', point: '/media/usb', type: 'ext4', options: ['ro', 'noatime'] };

test('remount: a read-only drive becomes read-write and goes back', async () => {
  const w = makeWorld([QNAP, USB]);
  assert.deepStrictEqual(await w.rw.enable('/mnt/NAS/QNAP'), { ok: true, mode: 'remount' });
  assert.ok(w.commands.includes('/bin/mount -o remount,rw /mnt/NAS/QNAP'));
  assert.ok((await w.readMounts()).find((m) => m.point === '/mnt/NAS/QNAP').options.includes('rw'));
  assert.strictEqual(w.rw.translate('/mnt/NAS/QNAP/B/x.flac'), '/mnt/NAS/QNAP/B/x.flac'); // same path
  assert.deepStrictEqual(w.rw.status().map((s) => s.point), ['/mnt/NAS/QNAP']);
  // enabling twice does nothing new
  const before = w.commands.length;
  assert.strictEqual((await w.rw.enable('/mnt/NAS/QNAP')).ok, true);
  assert.strictEqual(w.commands.length, before);
  assert.deepStrictEqual(await w.rw.release('/mnt/NAS/QNAP'), { ok: true });
  assert.ok(w.commands.includes('/bin/sync'));
  assert.ok(w.commands.includes('/bin/mount -o remount,ro /mnt/NAS/QNAP'));
  assert.ok((await w.readMounts()).find((m) => m.point === '/mnt/NAS/QNAP').options.includes('ro'));
  assert.strictEqual(w.rw.status().length, 0);
});

test('only real drives inside the music folders are switched', async () => {
  const w = makeWorld([
    { device: 'overlay', point: '/', type: 'overlay', options: ['ro'] },
    { device: 'tmpfs', point: '/mnt/NAS/ram', type: 'tmpfs', options: ['ro'] },
    { device: '/dev/sdb1', point: '/data/INTERNAL', type: 'ext4', options: ['ro'] },
    QNAP
  ]);
  for (const p of ['/', '/mnt/NAS/ram', '/data/INTERNAL', '/etc', '/mnt/NAS/QNAP/../../..']) {
    const r = await w.rw.enable(p);
    assert.strictEqual(r.ok, false, p);
  }
  assert.ok(!w.commands.some((c) => c.includes('remount')), 'no mount command was run');
  assert.strictEqual(w.rw.canEnable(QNAP), true);
  assert.strictEqual(w.rw.canEnable({ point: '/mnt/NAS', type: 'cifs' }), true); // a root itself
  assert.strictEqual(w.rw.canEnable({ point: '/mnt/OTHER/x', type: 'cifs' }), false);
});

test('a drive that is already writable is left alone', async () => {
  const w = makeWorld([Object.assign({}, USB, { options: ['rw'] })]);
  assert.deepStrictEqual(await w.rw.enable('/media/usb'), { ok: true, mode: 'none' });
  assert.strictEqual(w.commands.length, 0);
});

test('a USB drive that refuses to remount gives a clear error (no second mount for block devices)', async () => {
  const w = makeWorld([USB]);
  w.remountOk = false;
  const r = await w.rw.enable('/media/usb');
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /Remounting read-write failed: remount refused/);
  assert.strictEqual(w.rw.status().length, 0);
});

test('second mount: network share that refuses a remount, with the password from Volumio', async () => {
  const w = makeWorld([QNAP]);
  w.remountOk = false;
  fs.writeFileSync(w.rw.networkConfigFile, JSON.stringify({ NasMounts: { type: 'array', value: [
    { name: 'Other', ip: '10.0.0.1', path: 'x', password: 'nope' },
    { name: 'QNAP', ip: '192.168.1.5', path: 'Music', fstype: 'cifs', username: 'bob', password: 'p@ss word' }
  ] } }));
  const r = await w.rw.enable('/mnt/NAS/QNAP');
  assert.deepStrictEqual(r, { ok: true, mode: 'second' });
  const mountCmd = w.commands.find((c) => c.startsWith('/bin/mount -t cifs'));
  assert.match(mountCmd, /^\/bin\/mount -t cifs \/\/192\.168\.1\.5\/Music \/mnt\/tagmanager\/mnt_NAS_QNAP -o rw,vers=3\.0,file_mode=0777,dir_mode=0777,credentials=/);
  assert.ok(!/addr=|username=|password|ro,/.test(mountCmd.replace(/credentials=\S+/, '')), 'only safe options are copied');
  assert.strictEqual(w.seenCredentials, 'username=bob\npassword=p@ss word\n');
  assert.ok(!fs.readdirSync(os.tmpdir()).some((f) => f.startsWith('mtm-') && f.endsWith('.cred')), 'the credentials file is removed');
  // files are now reached through the second mount
  assert.strictEqual(w.rw.translate('/mnt/NAS/QNAP/B/x.flac'), '/mnt/tagmanager/mnt_NAS_QNAP/B/x.flac');
  assert.strictEqual(w.rw.translate('/mnt/NAS/QNAPX/y'), '/mnt/NAS/QNAPX/y');
  assert.deepStrictEqual(await w.rw.release('/mnt/NAS/QNAP'), { ok: true });
  assert.ok(w.commands.includes('/bin/umount /mnt/tagmanager/mnt_NAS_QNAP'));
  assert.ok(w.commands.includes('/bin/rmdir /mnt/tagmanager/mnt_NAS_QNAP'));
  assert.ok(!(await w.readMounts()).some((m) => m.point.startsWith('/mnt/tagmanager')));
  assert.strictEqual(w.rw.translate('/mnt/NAS/QNAP/B/x.flac'), '/mnt/NAS/QNAP/B/x.flac');
});

test('second mount: a missing password, or a refused mount, is reported and cleaned up', async () => {
  const w = makeWorld([QNAP]);
  w.remountOk = false;
  let r = await w.rw.enable('/mnt/NAS/QNAP'); // no Volumio config file at all
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /password of this drive was not found/);
  fs.writeFileSync(w.rw.networkConfigFile, JSON.stringify([{ name: 'QNAP', ip: '192.168.1.5', path: 'Music', password: 'pw' }]));
  w.secondOk = false;
  r = await w.rw.enable('/mnt/NAS/QNAP');
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /second mount failed too .*Permission denied/);
  assert.ok(w.commands.includes('/bin/rmdir /mnt/tagmanager/mnt_NAS_QNAP'));
  assert.strictEqual(w.rw.status().length, 0);
});

test('guest shares need no password', async () => {
  const w = makeWorld([Object.assign({}, QNAP, { options: ['ro', 'vers=2.0', 'guest'] })]);
  w.remountOk = false;
  assert.strictEqual((await w.rw.enable('/mnt/NAS/QNAP')).mode, 'second');
  assert.match(w.commands.find((c) => c.startsWith('/bin/mount -t cifs')), /-o rw,vers=2\.0,guest$/);
});

test('busy drive: release reports it, keeps the session, and works once the drive is free', async () => {
  const w = makeWorld([USB]);
  await w.rw.enable('/media/usb');
  w.busy = true;
  const r = await w.rw.release('/media/usb');
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /busy/);
  assert.strictEqual(w.rw.status().length, 1); // still tracked, so it is tried again
  clearTimeout(w.rw.sessions.get('/media/usb').timer);
  w.busy = false;
  assert.deepStrictEqual(await w.rw.release('/media/usb'), { ok: true });
  assert.strictEqual(w.rw.status().length, 0);
});

test('idle timer switches the drive back, and activity restarts it', async () => {
  const w = makeWorld([USB], { rwIdleMinutes: 0.0005 }); // 30 ms
  await w.rw.enable('/media/usb');
  await new Promise((r) => setTimeout(r, 20));
  w.rw.touch('/media/usb/Album/a.flac'); // activity
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(w.rw.status().length, 1, 'still on, the timer was restarted');
  await new Promise((r) => setTimeout(r, 120));
  assert.strictEqual(w.rw.status().length, 0, 'switched back after the idle time');
  assert.ok((await w.readMounts())[0].options.includes('ro'));
});

test('releaseAll (stop, shutdown, reboot) puts every drive back once, without waiting on a busy one', async () => {
  const w = makeWorld([QNAP, USB]);
  await w.rw.enable('/mnt/NAS/QNAP');
  await w.rw.enable('/media/usb');
  assert.deepStrictEqual(await w.rw.releaseAll(), { ok: true });
  assert.strictEqual(w.rw.status().length, 0);
  await w.rw.enable('/media/usb');
  w.busy = true;
  const started = Date.now();
  const r = await w.rw.releaseAll();
  assert.strictEqual(r.ok, false);
  assert.ok(Date.now() - started < 1000);
  assert.strictEqual(w.rw.closing, false);
});

test('restore undoes what an earlier run left switched on', async () => {
  const w = makeWorld([Object.assign({}, USB, { options: ['rw'] }), { device: '//x/y', point: '/mnt/tagmanager/old', type: 'cifs', options: ['rw'] }]);
  fs.writeFileSync(w.rw.stateFile, JSON.stringify([
    { point: '/media/usb', mode: 'remount' },
    { point: '/mnt/NAS/Q', mode: 'second', secondPoint: '/mnt/tagmanager/old' },
    { point: '/etc', mode: 'second', secondPoint: '/etc' } // a bad entry in the file is ignored
  ]));
  await w.rw.restore();
  const mounts = await w.readMounts();
  assert.ok(mounts.find((m) => m.point === '/media/usb').options.includes('ro'));
  assert.ok(!mounts.some((m) => m.point === '/mnt/tagmanager/old'));
  assert.ok(!w.commands.some((c) => c.includes(' /etc')));
  assert.strictEqual(fs.readFileSync(w.rw.stateFile, 'utf8'), '[]');
});

test('helpers: only safe mount options are copied, names are safe', () => {
  assert.deepStrictEqual(
    pickSafeOptions(['ro', 'username=bob', 'password=x', 'vers=3.0', 'file_mode=0777', 'addr=1.2.3.4', 'sec=ntlmssp', 'uid=1000', 'cache=strict', 'iocharset=u;tf8', 'unc=//a/b']),
    ['vers=3.0', 'file_mode=0777', 'sec=ntlmssp', 'uid=1000', 'cache=strict']
  );
  assert.strictEqual(safeName('/mnt/NAS/My Share/../x'), 'mnt_NAS_My_Share_.._x');
});

// A real remount, when the system allows it (root with mount rights). Skipped otherwise.
test('REAL remount of a test filesystem (skipped when not allowed)', async (t) => {
  if (!process.getuid || process.getuid() !== 0) return t.skip('needs root');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'real-'));
  const { spawnSync } = require('child_process');
  if (spawnSync('mount', ['-t', 'tmpfs', '-o', 'ro', 'tmpfs', dir]).status !== 0) return t.skip('mount is not allowed here');
  t.after(() => spawnSync('umount', [dir]));
  rwmount.BLOCK_TYPES.add('tmpfs'); // tmpfs is not a supported drive type; allowed here for the test only
  t.after(() => rwmount.BLOCK_TYPES.delete('tmpfs'));
  const rw = new RwMounts({ getConfig: () => ({ roots: [os.tmpdir()], rwIdleMinutes: 0 }), stateFile: path.join(dir + '-state', 'state.json') });
  assert.throws(() => fs.writeFileSync(path.join(dir, 'a.txt'), 'x'), { code: 'EROFS' });
  assert.deepStrictEqual(await rw.enable(dir), { ok: true, mode: 'remount' });
  fs.writeFileSync(path.join(dir, 'a.txt'), 'written while read-write');
  assert.deepStrictEqual(await rw.release(dir), { ok: true });
  assert.throws(() => fs.writeFileSync(path.join(dir, 'b.txt'), 'x'), { code: 'EROFS' });
  assert.strictEqual(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'written while read-write');
  assert.ok((await readMounts()).find((m) => m.point === fs.realpathSync(dir)).options.includes('ro'));
});

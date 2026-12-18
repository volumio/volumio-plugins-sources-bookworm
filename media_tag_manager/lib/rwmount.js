'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const mountsLib = require('./mounts');
const { within } = require('./fsutil');

const NET_TYPES = new Set(['cifs', 'smb3', 'nfs', 'nfs4']);
const BLOCK_TYPES = new Set([
  'ext2', 'ext3', 'ext4', 'ntfs', 'ntfs3', 'fuseblk', 'exfat', 'vfat', 'msdos', 'f2fs', 'btrfs', 'xfs', 'hfsplus'
]);
const SECOND_BASE = '/mnt/tagmanager';
const NETWORK_CONFIG = '/data/configuration/system_controller/networkfs/config.json';

// Options that may be copied from the existing mount to a second one (everything else, such as the
// address, user and password, is rebuilt by the plugin).
const SAFE_OPTION_KEYS = new Set([
  'vers', 'sec', 'iocharset', 'uid', 'gid', 'dir_mode', 'file_mode', 'noperm', 'nounix', 'unix', 'noserverino',
  'serverino', 'cache', 'domain', 'soft', 'hard', 'nobrl', 'mfsymlinks', 'actimeo', 'rsize', 'wsize',
  'nfsvers', 'proto', 'port', 'timeo', 'retrans', 'nolock', 'noatime', 'minorversion'
]);

function sudoPrefix() {
  return process.getuid && process.getuid() === 0 ? [] : ['/usr/bin/sudo', '-n'];
}

/** Run a command (never through a shell). Resolves { code, stdout, stderr }, never rejects. */
function defaultExec(cmd, args, timeoutMs) {
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let done = false;
    const finish = (res) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(res);
    };
    let child;
    try {
      child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      resolve({ code: -1, stdout: '', stderr: e.message });
      return;
    }
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish({ code: -1, stdout: out, stderr: err + 'timed out' });
    }, timeoutMs || 20000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => finish({ code: -1, stdout: out, stderr: e.message }));
    child.on('close', (code) => finish({ code, stdout: out, stderr: err }));
  });
}

function safeName(point) {
  return point.replace(/^\/+/, '').replace(/[^A-Za-z0-9_.-]+/g, '_').slice(0, 80) || 'drive';
}

/** Every object in a parsed JSON document, depth first. */
function* walk(node) {
  if (Array.isArray(node)) {
    for (const item of node) yield* walk(item);
  } else if (node && typeof node === 'object') {
    yield node;
    for (const key of Object.keys(node)) yield* walk(node[key]);
  }
}

function pickSafeOptions(options) {
  const out = [];
  options.forEach((opt) => {
    const [key, value] = opt.split('=');
    if (!SAFE_OPTION_KEYS.has(key)) return;
    if (value !== undefined && !/^[A-Za-z0-9_.:-]+$/.test(value)) return;
    out.push(opt);
  });
  return out;
}

/**
 * Switches read-only drives to read-write while tags are edited, and back afterwards.
 *
 *  1. "remount": mount -o remount,rw on the existing mount point. Works for USB drives and usually for network shares.
 *  2. "second": for network shares that refuse a remount, a second read-write mount at /mnt/tagmanager/<name>.
 *     Files are then read and written through that path (see translate()).
 *
 * Sessions end after an idle time, on release(), when the plugin stops, and when Volumio shuts down or reboots.
 */
class RwMounts {
  constructor({ getConfig, readMounts, exec, logger, stateFile, networkConfigFile, secondBase, sleep }) {
    this.getConfig = getConfig;
    this.readMounts = readMounts || (() => mountsLib.readMounts());
    this.exec = exec || defaultExec;
    this.logger = logger || { info() {}, warn() {}, error() {} };
    this.stateFile = stateFile || null;
    this.networkConfigFile = networkConfigFile || NETWORK_CONFIG;
    this.secondBase = secondBase || SECOND_BASE;
    this.sleep = sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.sessions = new Map();
    this.queue = Promise.resolve();
    this.closing = false;
  }

  _serial(task) {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => {});
    return run;
  }

  async _sudo(args, timeoutMs) {
    const full = sudoPrefix().concat(args);
    const res = await this.exec(full[0], full.slice(1), timeoutMs);
    if (res.code !== 0) this.logger.warn('command failed: ' + args.join(' ') + ' -> ' + String(res.stderr || res.stdout).trim());
    return res;
  }

  // ------------------------------------------------------------ what may be switched

  roots() {
    return (this.getConfig().roots || []);
  }

  /** Only real drives inside the configured music folders; never "/" or system mounts. */
  canEnable(mount) {
    if (!mount || !mount.point || mount.point === '/') return false;
    if (!NET_TYPES.has(mount.type) && !BLOCK_TYPES.has(mount.type)) return false;
    return this.roots().some((root) => within(root, mount.point));
  }

  // ------------------------------------------------------------ paths

  /** The path to use on disk for a path the user sees (differs only for a second mount). */
  translate(p) {
    for (const s of this.sessions.values()) {
      if (s.mode !== 'second') continue;
      if (p === s.point) return s.secondPoint;
      if (p.startsWith(s.point + '/')) return s.secondPoint + p.slice(s.point.length);
    }
    return p;
  }

  _sessionFor(p) {
    let best = null;
    for (const s of this.sessions.values()) {
      if ((p === s.point || p.startsWith(s.point + '/')) && (!best || s.point.length > best.point.length)) best = s;
    }
    return best;
  }

  /** Call after a change: restarts the idle timer of the drive the path is on. */
  touch(p) {
    const s = this._sessionFor(p);
    if (s) this._arm(s);
  }

  status() {
    return [...this.sessions.values()].map((s) => ({
      point: s.point, mode: s.mode, since: s.since, secondPoint: s.secondPoint || null
    }));
  }

  _arm(session) {
    if (session.timer) clearTimeout(session.timer);
    session.timer = null;
    const minutes = Number(this.getConfig().rwIdleMinutes);
    if (!(minutes > 0) || this.closing) return;
    session.timer = setTimeout(() => {
      this.release(session.point).catch(() => {});
    }, minutes * 60000);
    if (session.timer.unref) session.timer.unref();
  }

  // ------------------------------------------------------------ enable

  /** Make the drive at this mount point writable. Resolves { ok, mode?, error? }. */
  enable(point) {
    return this._serial(() => this._enable(point));
  }

  async _enable(point) {
    const mounts = await this.readMounts();
    const mount = mounts.find((m) => m.point === point);
    if (!mount) return { ok: false, error: 'No drive is mounted at ' + point };
    if (!this.canEnable(mount)) return { ok: false, error: 'This kind of mount (' + mount.type + ' at ' + point + ') is not switched by the plugin' };
    const existing = this.sessions.get(point);
    if (existing) {
      this._arm(existing);
      return { ok: true, mode: existing.mode };
    }
    if (!mount.options.includes('ro')) return { ok: true, mode: 'none' };

    const remount = await this._sudo(['/bin/mount', '-o', 'remount,rw', point]);
    const after = (await this.readMounts()).find((m) => m.point === point);
    if (remount.code === 0 && after && !after.options.includes('ro')) {
      return this._started({ point, mode: 'remount' });
    }
    const remountError = String(remount.stderr || remount.stdout || 'remount refused').trim();

    if (NET_TYPES.has(mount.type)) {
      const second = await this._secondMount(mount);
      if (second.ok) return this._started({ point, mode: 'second', secondPoint: second.secondPoint });
      return { ok: false, error: 'Remounting read-write failed (' + remountError + '); a second mount failed too (' + second.error + ')' };
    }
    return { ok: false, error: 'Remounting read-write failed: ' + remountError };
  }

  async _started(base) {
    const session = Object.assign({ since: Date.now(), timer: null }, base);
    this.sessions.set(session.point, session);
    this._arm(session);
    await this._persist();
    this.logger.info('read-write access on for ' + session.point + ' (' + session.mode + ')');
    return { ok: true, mode: session.mode };
  }

  async _findPassword(mount) {
    let config;
    try {
      config = JSON.parse(await fs.promises.readFile(this.networkConfigFile, 'utf8'));
    } catch (err) {
      return null;
    }
    const wanted = mount.device.toLowerCase();
    const name = path.basename(mount.point).toLowerCase();
    for (const obj of walk(config)) {
      if (typeof obj.password !== 'string' && typeof obj.ip !== 'string') continue;
      const source = '//' + obj.ip + '/' + String(obj.path || '').replace(/^\/+/, '');
      const nameMatch = typeof obj.name === 'string' && obj.name.toLowerCase() === name;
      if (nameMatch || source.toLowerCase() === wanted) return typeof obj.password === 'string' ? obj.password : '';
    }
    return null;
  }

  async _secondMount(mount) {
    const secondPoint = path.join(this.secondBase, safeName(mount.point));
    const opts = pickSafeOptions(mount.options);
    let credFile = null;
    try {
      const mkdir = await this._sudo(['/bin/mkdir', '-p', secondPoint]);
      if (mkdir.code !== 0) return { ok: false, error: 'could not create ' + secondPoint };
      let args;
      if (mount.type === 'cifs' || mount.type === 'smb3') {
        const userOpt = mount.options.find((o) => o.startsWith('username='));
        const username = userOpt ? userOpt.slice(9) : 'guest';
        const cifsOpts = ['rw'].concat(opts);
        if (username === 'guest' || !username) {
          cifsOpts.push('guest');
        } else {
          const password = await this._findPassword(mount);
          if (password === null) return { ok: false, error: 'the password of this drive was not found in Volumio\'s settings' };
          credFile = path.join(os.tmpdir(), 'mtm-' + crypto.randomBytes(8).toString('hex') + '.cred');
          await fs.promises.writeFile(credFile, 'username=' + username + '\npassword=' + password + '\n', { mode: 0o600 });
          cifsOpts.push('credentials=' + credFile);
        }
        args = ['/bin/mount', '-t', mount.type, mount.device, secondPoint, '-o', cifsOpts.join(',')];
      } else {
        args = ['/bin/mount', '-t', mount.type, mount.device, secondPoint, '-o', ['rw'].concat(opts).join(',')];
      }
      const res = await this._sudo(args, 30000);
      const mounted = (await this.readMounts()).find((m) => m.point === secondPoint);
      if (res.code === 0 && mounted && !mounted.options.includes('ro')) return { ok: true, secondPoint };
      if (mounted) await this._sudo(['/bin/umount', secondPoint]);
      await this._sudo(['/bin/rmdir', secondPoint]);
      return { ok: false, error: String(res.stderr || res.stdout || 'mount failed').trim() };
    } finally {
      if (credFile) await fs.promises.unlink(credFile).catch(() => {});
    }
  }

  // ------------------------------------------------------------ release

  /** Back to read-only (or unmount the second mount). Pass no point to release every drive. */
  release(point) {
    return this._serial(async () => {
      const targets = point ? [this.sessions.get(point)].filter(Boolean) : [...this.sessions.values()];
      const errors = [];
      if (targets.length) await this.exec('/bin/sync', [], 30000);
      for (const s of targets) {
        const r = await this._release(s);
        if (!r.ok) errors.push(s.point + ': ' + r.error);
      }
      return errors.length ? { ok: false, error: errors.join('; ') } : { ok: true };
    });
  }

  async _release(session) {
    if (session.timer) clearTimeout(session.timer);
    session.timer = null;
    let res = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (session.mode === 'second') {
        res = await this._sudo(['/bin/umount', session.secondPoint]);
      } else {
        res = await this._sudo(['/bin/mount', '-o', 'remount,ro', session.point]);
      }
      if (res.code === 0) break;
      if (this.closing) break;
      await this.sleep(1000); // busy: a file may still be open
    }
    if (res.code !== 0) {
      const mounts = await this.readMounts();
      const stillThere = session.mode === 'second'
        ? mounts.some((m) => m.point === session.secondPoint)
        : (mounts.find((m) => m.point === session.point) || { options: ['ro'] }).options.includes('rw');
      if (stillThere) {
        this.logger.warn('could not switch back ' + session.point + ': ' + String(res.stderr || res.stdout).trim());
        if (!this.closing) this._retryLater(session);
        return { ok: false, error: String(res.stderr || res.stdout || 'busy').trim() };
      }
    }
    if (session.mode === 'second') await this._sudo(['/bin/rmdir', session.secondPoint]);
    this.sessions.delete(session.point);
    await this._persist();
    this.logger.info('read-only again for ' + session.point);
    return { ok: true };
  }

  _retryLater(session) {
    if (session.timer) clearTimeout(session.timer);
    session.timer = setTimeout(() => { this.release(session.point).catch(() => {}); }, 30000);
    if (session.timer.unref) session.timer.unref();
  }

  /** Plugin stop, shutdown and reboot: put everything back, once, without retries. */
  async releaseAll() {
    this.closing = true;
    try {
      return await this.release();
    } finally {
      this.closing = false;
    }
  }

  // ------------------------------------------------------------ state

  async _persist() {
    if (!this.stateFile) return;
    const data = [...this.sessions.values()].map((s) => ({ point: s.point, mode: s.mode, secondPoint: s.secondPoint || null }));
    try {
      await fs.promises.mkdir(path.dirname(this.stateFile), { recursive: true });
      const tmp = this.stateFile + '.tmp';
      await fs.promises.writeFile(tmp, JSON.stringify(data));
      await fs.promises.rename(tmp, this.stateFile);
    } catch (err) {
      this.logger.warn('could not save the read-write state: ' + err.message);
    }
  }

  /** On start: undo what an earlier run (crash, power cut of the plugin only) left switched on. */
  async restore() {
    let saved = [];
    if (this.stateFile) {
      try {
        saved = JSON.parse(await fs.promises.readFile(this.stateFile, 'utf8'));
      } catch (err) {
        saved = [];
      }
    }
    const mounts = await this.readMounts();
    const second = new Set(mounts.filter((m) => m.point !== this.secondBase && within(this.secondBase, m.point)).map((m) => m.point));
    (Array.isArray(saved) ? saved : []).forEach((s) => {
      if (s && s.mode === 'second' && typeof s.secondPoint === 'string' && within(this.secondBase, s.secondPoint)) second.add(s.secondPoint);
    });
    for (const point of second) {
      if (mounts.some((m) => m.point === point)) await this._sudo(['/bin/umount', point]);
      await this._sudo(['/bin/rmdir', point]);
    }
    for (const s of (Array.isArray(saved) ? saved : [])) {
      if (!s || s.mode !== 'remount' || typeof s.point !== 'string') continue;
      const mount = mounts.find((m) => m.point === s.point);
      if (mount && this.canEnable(mount) && !mount.options.includes('ro')) {
        await this._sudo(['/bin/mount', '-o', 'remount,ro', s.point]);
      }
    }
    if (this.stateFile && saved.length) await fs.promises.writeFile(this.stateFile, '[]').catch(() => {});
  }
}

module.exports = { RwMounts, defaultExec, pickSafeOptions, safeName, NET_TYPES, BLOCK_TYPES, SECOND_BASE, NETWORK_CONFIG };

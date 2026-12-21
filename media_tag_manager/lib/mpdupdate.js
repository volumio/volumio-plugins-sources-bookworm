'use strict';

const fs = require('fs');
const net = require('net');
const path = require('path');

const DEFAULT_CONF = '/etc/mpd.conf';
const DEFAULT_MUSIC_DIR = '/var/lib/mpd/music';
const MAX_UPDATES = 8;          // MPD keeps a queue of 16 update jobs: stay well below it
const MAPPING_TTL_MS = 60000;
const SESSION_TIMEOUT_MS = 10000;

/** What the plugin needs from mpd.conf: the music folder and where MPD listens. */
function parseMpdConf(text) {
  const wanted = {};
  String(text || '').split('\n').forEach((raw) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const m = line.match(/^(music_directory|bind_to_address|port)\s+"?([^"]*)"?\s*$/);
    if (m && wanted[m[1]] === undefined) wanted[m[1]] = m[2];
  });
  const listen = wanted.bind_to_address || 'localhost';
  const settings = { musicDir: wanted.music_directory || DEFAULT_MUSIC_DIR, port: parseInt(wanted.port, 10) || 6600 };
  if (listen.startsWith('/')) settings.socket = listen;
  else settings.host = listen === 'any' ? 'localhost' : listen;
  return settings;
}

const quote = (text) => '"' + text.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';

/** Folders without a folder that contains them as well: updating a folder already covers what is below it. */
function withoutNested(uris) {
  const list = Array.from(new Set(uris)).sort();
  return list.filter((uri) => !list.some((other) => other !== uri && (other === '' || uri.startsWith(other + '/'))));
}

function commonAncestor(uris) {
  const parts = uris.map((uri) => uri.split('/'));
  const first = parts[0];
  let length = first.length;
  parts.forEach((p) => {
    let i = 0;
    while (i < length && i < p.length && p[i] === first[i]) i += 1;
    length = i;
  });
  return first.slice(0, length).join('/');
}

/**
 * Tells MPD (Volumio's music database) about the folders that changed, so that Volumio only looks at those instead of
 * rescanning the whole library. MPD's own "update" notices changed files by their modified time, and only inside the
 * folder it is given; Volumio's "rescanDb" reads every file of the library again.
 */
class MpdUpdater {
  constructor({ confFile, musicDir, host, port, socket, logger, fallback }) {
    this.confFile = confFile || DEFAULT_CONF;
    this.override = { musicDir, host, port, socket };
    this.logger = logger || { info() {}, warn() {}, error() {} };
    this.fallback = fallback || (() => Promise.resolve());
    this.mapping = null;
    this.mappingAt = 0;
  }

  _settings() {
    let parsed = { musicDir: DEFAULT_MUSIC_DIR, port: 6600, host: 'localhost' };
    try {
      parsed = parseMpdConf(fs.readFileSync(this.confFile, 'utf8'));
    } catch (err) {
      // no readable mpd.conf: the usual Volumio values
    }
    const o = this.override;
    const settings = Object.assign({}, parsed);
    ['musicDir', 'host', 'port', 'socket'].forEach((key) => { if (o[key] !== undefined) settings[key] = o[key]; });
    return settings;
  }

  /** The drives MPD knows: Volumio puts links such as NAS, USB and INTERNAL in MPD's music folder. */
  async _mapping() {
    if (this.mapping && Date.now() - this.mappingAt < MAPPING_TTL_MS) return this.mapping;
    const dir = this._settings().musicDir;
    const mapping = [];
    let entries = [];
    try {
      entries = await fs.promises.readdir(dir);
    } catch (err) {
      entries = [];
    }
    for (const name of entries) {
      if (name.startsWith('.')) continue;
      const full = path.join(dir, name);
      const bases = new Set();
      try {
        bases.add(path.resolve(dir, await fs.promises.readlink(full)));
      } catch (err) {
        // not a link: a real folder inside MPD's music folder
      }
      try {
        bases.add(await fs.promises.realpath(full));
      } catch (err) {
        continue;
      }
      mapping.push({ name, bases: Array.from(bases) });
    }
    this.mapping = mapping;
    this.mappingAt = Date.now();
    return mapping;
  }

  /** The name MPD uses for a folder of this device (/mnt/NAS/QNAP/x becomes NAS/QNAP/x), or null. */
  async uriFor(folder) {
    const mapping = await this._mapping();
    const lexical = path.normalize(folder).replace(/\/+$/, '') || '/';
    let real = lexical;
    try {
      real = await fs.promises.realpath(folder);
    } catch (err) {
      // the folder is gone: use the name as it was given
    }
    let best = null;
    mapping.forEach((entry) => entry.bases.forEach((base) => [lexical, real].forEach((candidate) => {
      if ((candidate === base || candidate.startsWith(base + '/')) && (!best || base.length > best.base.length)) best = { name: entry.name, base, candidate };
    })));
    if (!best) return null;
    const rest = best.candidate.slice(best.base.length).replace(/^\/+/, '');
    return rest ? best.name + '/' + rest : best.name;
  }

  /** The "update" commands for these changed files: one per folder, fewer when there are many. '' means everything. */
  async plan(paths) {
    const uris = [];
    for (const p of paths) {
      const uri = typeof p === 'string' && !/[\n\r\0]/.test(p) ? await this.uriFor(path.dirname(p)) : null;
      if (uri === null) return ['']; // a file MPD does not know about: let MPD look at everything (it only reads what changed)
      uris.push(uri);
    }
    if (!uris.length) return [];
    let targets = withoutNested(uris);
    if (targets.length > MAX_UPDATES) targets = [commonAncestor(targets)];
    return targets;
  }

  /** Sends the commands over one connection to MPD and waits for each answer. */
  _session(commands) {
    const settings = this._settings();
    return new Promise((resolve, reject) => {
      const socket = settings.socket ? net.connect(settings.socket) : net.connect({ host: settings.host, port: settings.port });
      let buffer = '';
      let step = -1;               // -1: waiting for the greeting
      let done = false;
      const finish = (err) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (err) {
          socket.destroy();
          reject(err);
        } else {
          socket.end();                                  // lets the "close" that was just written arrive
          setTimeout(() => socket.destroy(), 1000).unref();
          resolve();
        }
      };
      const timer = setTimeout(() => finish(new Error('MPD did not answer')), SESSION_TIMEOUT_MS);
      const next = () => {
        step += 1;
        if (step >= commands.length) {
          socket.write('close\n');
          finish();
        } else {
          socket.write(commands[step] + '\n');
        }
      };
      socket.on('error', (err) => finish(err));
      socket.on('close', () => finish(new Error('MPD closed the connection')));
      socket.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        let at;
        while ((at = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, at);
          buffer = buffer.slice(at + 1);
          if (step === -1) {
            if (!line.startsWith('OK MPD')) return finish(new Error('not an MPD server'));
            next();
          } else if (line.startsWith('ACK')) {
            return finish(new Error(line));
          } else if (line === 'OK') {
            next();
          }
        }
      });
    });
  }

  /**
   * paths: the files that were changed. Resolves with what was done: { mode: 'folders', uris } or { mode: 'fallback' }.
   * When MPD cannot be reached, Volumio is asked for an update of everything: still not the forced rescan.
   */
  async update(paths) {
    const targets = await this.plan(paths || []);
    if (!targets.length) return { mode: 'none', uris: [] };
    const commands = targets.map((uri) => (uri === '' ? 'update' : 'update ' + quote(uri)));
    try {
      await this._session(commands);
      this.logger.info('Volumio library: updating ' + (targets[0] === '' ? 'everything that changed' : targets.length + ' folder(s): ' + targets.join(', ')));
      return { mode: 'folders', uris: targets };
    } catch (err) {
      this.logger.warn('Could not tell MPD which folders changed (' + err.message + '): asking Volumio for an update of everything that changed');
      await Promise.resolve(this.fallback());
      return { mode: 'fallback', uris: [] };
    }
  }
}

module.exports = { MpdUpdater, parseMpdConf, withoutNested, commonAncestor, quote, MAX_UPDATES };

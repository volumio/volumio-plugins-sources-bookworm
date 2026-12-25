'use strict';

// Monster EQ for Volumio: a 15 band graphic equalizer.
// The sound goes through a small filter (src/monster_eq.c) that ALSA loads into the player.
// This file keeps the settings, serves the page with the sliders (web/) and writes the gains
// to a small file in memory, which the filter reads while the music plays.

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const libQ = require('kew');
const eq = require('./eq');

// v-conf is GPL-3.0: the plugin loads Volumio's copy rather than ship one. The tests use the devDependency.
const VConf = (() => {
  try {
    return require('/volumio/node_modules/v-conf');
  } catch {
    return require('v-conf');
  }
})();

const ID = 'monster_eq';
const PORT = 10025;
const STATE_FILE = '/dev/shm/monster_eq.state'; // the same path as in src/monster_eq.c
const SAVE_DELAY_MS = 800; // a slider sends many values while it moves: only the last goes to the SD card
const MAX_BODY = 8192;
const PAGE = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};

module.exports = class MonsterEq {
  constructor(context) {
    this.context = context;
    this.commandRouter = context.coreCommand;
    this.logger = context.logger;
    this.port = PORT;
    this.stateFile = STATE_FILE;
  }

  // ------------------------------------------------------------ lifecycle

  getConfigurationFiles() {
    return ['config.json'];
  }

  onVolumioStart() {
    this.config = new VConf();
    this.config.loadFile(this.commandRouter.pluginManager.getConfigurationFile(this.context, 'config.json'));
    return libQ.resolve();
  }

  onStart() {
    this.strings = this.loadStrings();
    this.load();
    try {
      this.writeState();
    } catch (error) {
      return libQ.reject(error);
    }
    this.showInSignalPath();
    return this.startServer();
  }

  onStop() {
    this.save();
    this.config.save(); // now: v-conf by itself writes a second later
    this.commandRouter.removeDSPSignalPathElement({ id: ID });
    fs.rmSync(this.stateFile, { force: true }); // the filter goes flat until Volumio takes it out
    const defer = libQ.defer();
    if (!this.server) return libQ.resolve();
    this.server.close(() => defer.resolve());
    this.server.closeAllConnections();
    this.server = undefined;
    return defer.promise;
  }

  // ------------------------------------------------------------ settings

  load() {
    const parse = (key, fallback) => {
      try {
        return JSON.parse(this.config.get(key));
      } catch {
        return fallback;
      }
    };
    this.enabled = this.config.get('enabled') !== false;
    this.gains = eq.cleanGains(parse('gains')) || eq.PRESETS.flat.slice();
    this.mine = {};
    for (const [name, gains] of Object.entries(parse('presets', {}) || {})) {
      const clean = eq.cleanGains(gains);
      if (clean && eq.cleanName(name) === name) this.mine[name] = clean;
    }
    this.preset = this.config.get('preset') || '';
    if (!this.gainsOf(this.preset)) this.preset = '';
  }

  save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    this.config.set('enabled', this.enabled);
    this.config.set('gains', JSON.stringify(this.gains));
    this.config.set('preset', this.preset);
    this.config.set('presets', JSON.stringify(this.mine));
  }

  saveLater() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), SAVE_DELAY_MS);
  }

  // A preset is named 'flat' (one of the plugin's) or 'my:Living room' (one of the user's).
  gainsOf(preset) {
    const own = (object, key) => (Object.hasOwn(object, key) ? object[key] : undefined);
    return preset.startsWith('my:') ? own(this.mine, preset.slice(3)) : own(eq.PRESETS, preset);
  }

  presetLabel(preset) {
    if (!preset) return this.strings.PRESET_CUSTOM;
    return preset.startsWith('my:') ? preset.slice(3) : this.strings[`PRESET_${preset.toUpperCase()}`];
  }

  /** Applies { enabled, gains, preset }, each optional. Returns false, changing nothing, when one is not valid. */
  apply(change) {
    let { enabled, gains, preset } = this;
    if (change.enabled !== undefined) {
      if (typeof change.enabled !== 'boolean') return false;
      enabled = change.enabled;
    }
    if (change.preset !== undefined) {
      if (typeof change.preset !== 'string' || !this.gainsOf(change.preset)) return false;
      preset = change.preset;
      gains = this.gainsOf(preset).slice();
    } else if (change.gains !== undefined) {
      gains = eq.cleanGains(change.gains);
      if (!gains) return false;
      preset = '';
    }
    const shown = enabled !== this.enabled || preset !== this.preset;
    Object.assign(this, { enabled, gains, preset });
    this.writeState();
    this.saveLater();
    if (shown) this.showInSignalPath();
    return true;
  }

  // Written aside and renamed, so that the filter never reads half a file.
  writeState() {
    const aside = `${this.stateFile}.tmp`;
    fs.writeFileSync(aside, eq.stateText(this.enabled, this.gains), { mode: 0o644 });
    fs.renameSync(aside, this.stateFile);
  }

  showInSignalPath() {
    this.commandRouter.removeDSPSignalPathElement({ id: ID });
    if (!this.enabled) return;
    this.commandRouter.addDSPSignalPathElement({ id: ID, sub_type: 'dsp_plugin', preset: this.presetLabel(this.preset), quality: 'enhanced' });
  }

  // ------------------------------------------------------------ Volumio's settings page

  getUIConfig() {
    const lang = this.commandRouter.sharedVars.get('language_code');
    return this.commandRouter
      .i18nJson(this.file(`i18n/strings_${lang}.json`), this.file('i18n/strings_en.json'), this.file('UIConfig.json'))
      .then((uiconf) => {
        const [open, settings] = uiconf.sections;
        open.content[0].onClick.url = this.pageUrl();
        const [enabled, preset] = settings.content;
        enabled.value = this.enabled;
        const names = [...Object.keys(eq.PRESETS), ...Object.keys(this.mine).map((name) => `my:${name}`)];
        preset.options = names.map((value) => ({ value, label: this.presetLabel(value) }));
        if (!this.preset) preset.options.unshift({ value: '', label: this.presetLabel('') });
        preset.value = { value: this.preset, label: this.presetLabel(this.preset) };
        return uiconf;
      });
  }

  saveSettings(data) {
    const preset = data.preset && data.preset.value;
    const ok = this.apply({ enabled: Boolean(data.enabled), ...(preset && preset !== this.preset && { preset }) });
    if (ok) this.commandRouter.pushToastMessage('success', this.strings.PLUGIN_NAME, this.strings.SAVED);
    return libQ.resolve();
  }

  pageUrl() {
    const cached = this.commandRouter.executeOnPlugin('system_controller', 'network', 'getCachedIPAddresses', '') || {};
    const address = [cached.eth0, cached.wlan0].find((ip) => ip && ip !== '0.0.0.0');
    return `http://${address || `${os.hostname()}.local`}:${this.port}/`;
  }

  // ------------------------------------------------------------ the page with the sliders

  startServer() {
    const defer = libQ.defer();
    const server = http.createServer((req, res) => {
      this.answer(req, res).catch((error) => {
        this.logger.error(`${ID}: ${req.method} ${req.url}: ${error.message}`);
        if (!res.headersSent) this.send(res, 500, { error: 'error' });
      });
    });
    server.once('error', (error) => {
      this.logger.error(`${ID}: page with the sliders: ${error.message}`);
      defer.reject(error);
    });
    server.listen(this.port, () => {
      this.server = server;
      this.port = server.address().port;
      this.logger.info(`${ID}: page with the sliders on port ${this.port}`);
      defer.resolve();
    });
    return defer.promise;
  }

  async answer(req, res) {
    const url = req.url.split('?')[0];
    if (req.method === 'GET') {
      if (url === '/api/state') return this.send(res, 200, this.pageState());
      if (!Object.hasOwn(PAGE, url)) return this.send(res, 404, { error: 'not found' });
      const [name, type] = PAGE[url];
      const body = await fs.promises.readFile(this.file(`web/${name}`));
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' });
      return res.end(body);
    }
    if (req.method !== 'POST') return this.send(res, 405, { error: 'method' });
    // JSON only: a browser does not let another site send it here without asking first, and the answer is no.
    if (!/^application\/json\b/.test(req.headers['content-type'] || '')) return this.send(res, 415, { error: 'json' });
    const data = await this.readJson(req);
    if (!data) return this.send(res, 400, { error: 'invalid' });
    let ok = false;
    if (url === '/api/state') ok = this.apply(data);
    else if (url === '/api/presets/save') ok = this.savePreset(data.name);
    else if (url === '/api/presets/delete') ok = this.deletePreset(data.name);
    else return this.send(res, 404, { error: 'not found' });
    return ok ? this.send(res, 200, this.pageState()) : this.send(res, 400, { error: 'invalid' });
  }

  async readJson(req) {
    let text = '';
    req.setEncoding('utf8');
    for await (const chunk of req) {
      text += chunk;
      if (text.length > MAX_BODY) return undefined;
    }
    try {
      const data = JSON.parse(text);
      return data && typeof data === 'object' ? data : undefined;
    } catch {
      return undefined;
    }
  }

  send(res, status, data) {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(data));
  }

  pageState() {
    return {
      enabled: this.enabled,
      gains: this.gains,
      preset: this.preset,
      frequencies: eq.FREQUENCIES,
      q: eq.Q,
      maxGain: eq.MAX_GAIN,
      preamp: eq.preamp(this.gains),
      presets: Object.keys(eq.PRESETS).map((id) => ({ id, label: this.presetLabel(id) })),
      mine: Object.keys(this.mine),
      strings: this.strings,
      language: this.commandRouter.sharedVars.get('language_code'),
    };
  }

  savePreset(name) {
    const clean = eq.cleanName(name);
    if (!clean) return false;
    if (!Object.hasOwn(this.mine, clean) && Object.keys(this.mine).length >= eq.MAX_PRESETS) return false;
    this.mine[clean] = this.gains.slice();
    this.preset = `my:${clean}`;
    this.saveLater();
    this.showInSignalPath();
    return true;
  }

  deletePreset(name) {
    if (typeof name !== 'string' || !Object.hasOwn(this.mine, name)) return false;
    delete this.mine[name];
    if (this.preset === `my:${name}`) this.preset = '';
    this.saveLater();
    this.showInSignalPath();
    return true;
  }

  // ------------------------------------------------------------ text

  loadStrings() {
    const read = (lang) => {
      try {
        return JSON.parse(fs.readFileSync(this.file(`i18n/strings_${lang}.json`), 'utf8'));
      } catch {
        return {};
      }
    };
    return { ...read('en'), ...read(this.commandRouter.sharedVars.get('language_code')) };
  }

  file(name) {
    return path.join(__dirname, name);
  }
};

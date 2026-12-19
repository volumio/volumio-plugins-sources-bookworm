'use strict';

const libQ = require('kew');
const os = require('os');
const path = require('path');
// v-conf (GPL-3.0) is taken from Volumio itself, by its literal path.
const Config = require('/volumio/node_modules/v-conf');

const { TagTool } = require('./lib/tags');
const { LibraryIndex } = require('./lib/library');
const { MpdUpdater } = require('./lib/mpdupdate');
const { TagServer } = require('./lib/server');
const { Journal } = require('./lib/journal');
const { Prefs } = require('./lib/prefs');
const { RwMounts } = require('./lib/rwmount');
const { isValidContact } = require('./lib/musicbrainz');
const { parseRoots } = require('./lib/fsutil');
const { parseAccent, normaliseMode } = require('./lib/theme');

const RESCAN_DELAY_MS = 8000;
const LIBRARY_SCAN_DELAY_MS = 60000;

/** Turn a native promise into the kew promise Volumio expects from its callbacks. */
function toKew(promise) {
  const defer = libQ.defer();
  promise.then((value) => defer.resolve(value), (error) => defer.reject(error));
  return defer.promise;
}

class ControllerMediaTagManager {
  constructor(context) {
    this.context = context;
    this.commandRouter = context.coreCommand;
    this.logger = context.logger || this.commandRouter.logger;
    this.config = null;
    this.server = null;
    this.rw = null;
    this.tags = null;
    this.library = null;
    this.rescanTimer = null;
  }

  // ---------------------------------------------------------------- lifecycle

  getConfigurationFiles() {
    return ['config.json'];
  }

  onVolumioStart() {
    const configFile = this.commandRouter.pluginManager.getConfigurationFile(this.context, 'config.json');
    this.config = new Config();
    this.config.loadFile(configFile);
    this.dataDir = path.dirname(configFile);
    return libQ.resolve();
  }

  onStart() {
    return toKew(this._startServer().catch((err) => {
      this._log('error', 'Could not start the web interface: ' + err.message);
      this.commandRouter.pushToastMessage('error', 'Media Tag Manager', 'Could not start: ' + err.message);
      throw err;
    }));
  }

  onStop() {
    return toKew(this._stopServer());
  }

  /** Volumio calls these before it powers off or reboots: put every drive back to read-only first. */
  onVolumioShutdown() {
    return toKew(this._releaseDrives());
  }

  onVolumioReboot() {
    return toKew(this._releaseDrives());
  }

  // ---------------------------------------------------------------- settings

  getUIConfig() {
    const defer = libQ.defer();
    const lang = this.commandRouter.sharedVars.get('language_code');
    this.commandRouter.i18nJson(
      path.join(__dirname, 'i18n', 'strings_' + lang + '.json'),
      path.join(__dirname, 'i18n', 'strings_en.json'),
      path.join(__dirname, 'UIConfig.json')
    ).then((uiconf) => {
      const cfg = this._runtimeConfig();
      const general = uiconf.sections[0];
      const url = this._managerUrl(cfg.port);
      general.description = 'The tag manager runs at ' + url;
      this._field(general, 'openNewTab').onClick.url = url;
      this._field(general, 'port').value = cfg.port;
      this._field(general, 'roots').value = cfg.roots.join(',');
      this._field(general, 'readOnly').value = cfg.readOnly;
      this._field(general, 'autoRescan').value = cfg.autoRescan;
      this._field(general, 'libraryAutoScan').value = cfg.libraryAutoScan;
      this._field(general, 'autoRw').value = cfg.autoRw;
      this._field(general, 'rwIdleMinutes').value = cfg.rwIdleMinutes;
      const modeField = this._field(general, 'themeMode');
      modeField.value = modeField.options.find((o) => o.value === cfg.themeMode) || modeField.options[0];
      this._field(general, 'accentColor').value = cfg.accent;
      this._field(general, 'mbContact').value = cfg.mbContact;
      this._field(general, 'useDeezer').value = cfg.useDeezer;
      this._field(general, 'discogsToken').value = cfg.discogsToken;
      defer.resolve(uiconf);
    }).fail((err) => {
      this._log('error', 'Could not load the settings page: ' + err);
      defer.reject(err);
    });
    return defer.promise;
  }

  saveConfig(data) {
    const port = parseInt(data.port, 10);
    if (!(port >= 1024 && port <= 65535)) {
      this.commandRouter.pushToastMessage('error', 'Media Tag Manager', 'The port must be between 1024 and 65535.');
      return libQ.resolve();
    }
    const roots = parseRoots(data.roots);
    if (!roots.length) {
      this.commandRouter.pushToastMessage('error', 'Media Tag Manager', 'Give at least one music folder, for example /mnt/NAS');
      return libQ.resolve();
    }
    const modeValue = data.themeMode && typeof data.themeMode === 'object' ? data.themeMode.value : data.themeMode;
    const themeMode = normaliseMode(modeValue);
    const rawAccent = String(data.accentColor === undefined || data.accentColor === null ? '' : data.accentColor).trim();
    const accent = rawAccent ? parseAccent(rawAccent) : '';
    if (rawAccent && !accent) {
      this.commandRouter.pushToastMessage('error', 'Media Tag Manager', 'The accent colour must look like 84,198,136 or #54c688, or be empty.');
      return libQ.resolve();
    }
    const current = this._runtimeConfig();
    const idleGiven = data.rwIdleMinutes !== undefined && String(data.rwIdleMinutes).trim() !== '';
    const idle = idleGiven ? parseInt(data.rwIdleMinutes, 10) : current.rwIdleMinutes;
    if (!(idle >= 0 && idle <= 240)) {
      this.commandRouter.pushToastMessage('error', 'Media Tag Manager', 'Minutes until read-only again must be between 0 and 240.');
      return libQ.resolve();
    }
    const autoRw = data.autoRw === undefined ? current.autoRw : (data.autoRw === true || data.autoRw === 'true');
    const contactGiven = data.mbContact !== undefined;
    const contact = contactGiven ? String(data.mbContact || '').trim() : current.mbContact;
    if (contact && !isValidContact(contact)) {
      this.commandRouter.pushToastMessage('error', 'Media Tag Manager', 'The MusicBrainz contact must be an email address or a web address (https://...), or empty.');
      return libQ.resolve();
    }
    const useDeezer = data.useDeezer === undefined ? current.useDeezer : (data.useDeezer === true || data.useDeezer === 'true');
    const token = data.discogsToken === undefined ? current.discogsToken : String(data.discogsToken || '').trim();
    if (token && !/^[A-Za-z0-9]{16,64}$/.test(token)) {
      this.commandRouter.pushToastMessage('error', 'Media Tag Manager', 'The Discogs token looks wrong: it has only letters and digits, 16 to 64 characters. Leave it empty to switch Discogs off.');
      return libQ.resolve();
    }
    // every value is checked above; only now is anything written, so a rejected save changes nothing
    this._setConf('mbContact', 'string', contact);
    this._setConf('useDeezer', 'boolean', useDeezer);
    this._setConf('discogsToken', 'string', token);
    this._setConf('autoRw', 'boolean', autoRw);
    this._setConf('rwIdleMinutes', 'number', idle);
    this._setConf('themeMode', 'string', themeMode);
    this._setConf('accentColor', 'string', accent);
    this.config.set('port', port);
    this.config.set('roots', roots.join(','));
    this.config.set('readOnly', data.readOnly === true || data.readOnly === 'true');
    this.config.set('autoRescan', data.autoRescan === true || data.autoRescan === 'true');
    this._setConf('libraryAutoScan', 'boolean', data.libraryAutoScan === undefined ? current.libraryAutoScan : (data.libraryAutoScan === true || data.libraryAutoScan === 'true'));
    if (typeof this.config.save === 'function') this.config.save();

    return toKew(this._stopServer().then(() => this._startServer()).then(() => {
      this.commandRouter.pushToastMessage('success', 'Media Tag Manager', 'Settings saved.');
    }).catch((err) => {
      this.commandRouter.pushToastMessage('error', 'Media Tag Manager', 'Could not restart: ' + err.message);
    }));
  }

  /** Called by the settings page button and by the web interface. */
  rescanLibrary() {
    try {
      const result = this.commandRouter.executeOnPlugin('music_service', 'mpd', 'rescanDb');
      if (result && typeof result.fail === 'function') {
        result.fail((err) => this._log('warn', 'Library rescan failed: ' + err));
      }
      this.commandRouter.pushToastMessage('info', 'Media Tag Manager', 'Rescanning the music library.');
    } catch (err) {
      this._log('warn', 'Library rescan failed: ' + err.message);
    }
    return libQ.resolve();
  }

  // ---------------------------------------------------------------- internals

  _log(level, message) {
    this.logger[level]('[media_tag_manager] ' + message);
  }

  /** Set a value, adding the key first when an older config.json does not have it yet. */
  _setConf(key, type, value) {
    if (typeof this.config.has === 'function' && !this.config.has(key) && typeof this.config.addConfigValue === 'function') {
      this.config.addConfigValue(key, type, value);
    } else {
      this.config.set(key, value);
    }
  }

  _field(section, id) {
    return section.content.find((item) => item.id === id);
  }

  _runtimeConfig() {
    return {
      port: parseInt(this.config.get('port'), 10) || 6543,
      roots: parseRoots(this.config.get('roots')),
      readOnly: this.config.get('readOnly') === true,
      autoRescan: this.config.get('autoRescan') !== false,
      libraryAutoScan: this.config.get('libraryAutoScan') === true,
      autoRw: this.config.get('autoRw') !== false,
      mbContact: typeof this.config.get('mbContact') === 'string' ? this.config.get('mbContact') : '',
      useDeezer: this.config.get('useDeezer') !== false,
      discogsToken: typeof this.config.get('discogsToken') === 'string' ? this.config.get('discogsToken') : '',
      rwIdleMinutes: Number.isFinite(parseInt(this.config.get('rwIdleMinutes'), 10)) ? parseInt(this.config.get('rwIdleMinutes'), 10) : 5,
      themeMode: normaliseMode(this.config.get('themeMode')),
      accent: parseAccent(this.config.get('accentColor')) || ''
    };
  }

  _managerUrl(port) {
    return 'http://' + this._hostHint() + ':' + port;
  }

  _hostHint() {
    const nets = os.networkInterfaces();
    for (const name of Object.keys(nets)) {
      for (const net of nets[name]) {
        if (net.family === 'IPv4' && !net.internal) return net.address;
      }
    }
    return 'volumio.local';
  }

  /**
   * After changes: wait a few seconds for more changes, then tell Volumio's music database about the folders that
   * changed (not the whole library). paths: the files that were changed.
   */
  _scheduleRescan(paths) {
    if (!this._runtimeConfig().autoRescan) return;
    if (!this.changedPaths) this.changedPaths = new Set();
    (paths || []).forEach((p) => this.changedPaths.add(p));
    if (this.rescanTimer) clearTimeout(this.rescanTimer);
    this.rescanTimer = setTimeout(() => {
      this.rescanTimer = null;
      const changed = Array.from(this.changedPaths);
      this.changedPaths.clear();
      this._updateLibrary(changed);
    }, RESCAN_DELAY_MS);
  }

  _updater() {
    if (!this.mpdUpdater) {
      this.mpdUpdater = new MpdUpdater({
        logger: { info: (m) => this._log('info', m), warn: (m) => this._log('warn', m), error: (m) => this._log('error', m) },
        fallback: () => this._volumioUpdateAll()
      });
    }
    return this.mpdUpdater;
  }

  /** Updates Volumio's library for these changed files: only their folders, and only what changed in them. */
  _updateLibrary(paths) {
    return this._updater().update(paths).then((result) => {
      if (result.mode === 'folders') {
        const folders = result.uris[0] === '' ? 'the changed files' : result.uris.length + (result.uris.length === 1 ? ' folder' : ' folders');
        this.commandRouter.pushToastMessage('info', 'Media Tag Manager', 'Updating the music library for ' + folders + '.');
      }
    }).catch((err) => this._log('warn', 'Library update failed: ' + err.message));
  }

  /** Volumio's own "update": looks at everything, but only reads what changed (unlike "rescan", which reads everything). */
  _volumioUpdateAll() {
    const result = this.commandRouter.executeOnPlugin('music_service', 'mpd', 'updateDb', '');
    return result && typeof result.then === 'function' ? result : Promise.resolve();
  }

  _releaseDrives() {
    if (!this.rw) return Promise.resolve();
    return this.rw.releaseAll().then((result) => {
      if (result && !result.ok) this._log('warn', 'some drives could not be switched back: ' + result.error);
    }).catch((err) => this._log('warn', 'switching drives back failed: ' + err.message));
  }

  _startServer() {
    if (this.server) return Promise.resolve();
    this.tags = new TagTool({ script: path.join(__dirname, 'tagtool.py'), logger: this.logger });
    this.tags.start();
    const logger = {
      info: (m) => this._log('info', m),
      warn: (m) => this._log('warn', m),
      error: (m) => this._log('error', m)
    };
    this.library = new LibraryIndex({
      script: path.join(__dirname, 'libindex.py'),
      dbFile: path.join(this.dataDir, 'library.db'),
      getRoots: () => this._runtimeConfig().roots,
      logger
    });
    this.rw = new RwMounts({
      getConfig: () => this._runtimeConfig(),
      logger: {
        info: (m) => this._log('info', m),
        warn: (m) => this._log('warn', m),
        error: (m) => this._log('error', m)
      },
      stateFile: path.join(this.dataDir, 'rwstate.json')
    });
    const server = new TagServer({
      getConfig: () => this._runtimeConfig(),
      tags: this.tags,
      journal: new Journal(path.join(this.dataDir, 'journal.json')),
      prefs: new Prefs(path.join(this.dataDir, 'prefs.json')),
      rw: this.rw,
      library: this.library,
      logger,
      onChanged: (paths) => this._scheduleRescan(paths),
      rescan: () => this.rescanLibrary(),
      webDir: path.join(__dirname, 'web')
    });
    const port = this._runtimeConfig().port;
    return this.rw.restore().catch((err) => this._log('warn', 'restore failed: ' + err.message)).then(() => server.start(port)).then(() => {
      this.server = server;
      this._log('info', 'Web interface listening on port ' + port);
      this._logLibrary();
      this._scheduleLibraryScan();
    }).catch((err) => {
      this.tags.stop();
      throw err;
    });
  }

  /** One line in the log: where the library index is and what it holds (to see whether it survived a restart). */
  _logLibrary() {
    const library = this.library;
    if (!library) return;
    library.status().then((s) => {
      if (!s.dbExists) this._log('info', 'Library index: no file yet at ' + library.dbFile + ' (scan the library in the tag manager)');
      else this._log('info', 'Library index: ' + library.dbFile + ' holds ' + s.tracks + ' tracks in ' + s.folders + ' folders; last scan: ' + (s.lastScan ? s.lastScan.status + ' ' + new Date(s.lastScan.started * 1000).toISOString() : 'none'));
    }).catch((err) => this._log('warn', 'Library index at ' + library.dbFile + ' could not be read: ' + err.message));
  }

  /** Optional: look for files that changed outside this plugin, a minute after the plugin started. */
  _scheduleLibraryScan() {
    if (!this._runtimeConfig().libraryAutoScan || !this.library) return;
    if (this.libraryTimer) clearTimeout(this.libraryTimer);
    this.libraryTimer = setTimeout(() => {
      this.libraryTimer = null;
      try {
        if (this.library) this.library.startScan({ full: false });
      } catch (err) {
        this._log('warn', 'automatic library scan not started: ' + err.message);
      }
    }, LIBRARY_SCAN_DELAY_MS);
  }

  _stopServer() {
    if (this.rescanTimer) {
      clearTimeout(this.rescanTimer);
      this.rescanTimer = null;
    }
    if (this.changedPaths) this.changedPaths.clear();
    if (this.libraryTimer) {
      clearTimeout(this.libraryTimer);
      this.libraryTimer = null;
    }
    if (this.library) {
      this.library.stop();
      this.library = null;
    }
    const server = this.server;
    this.server = null;
    // finish writes first, then put the drives back to read-only
    const stopped = server ? server.stop() : Promise.resolve();
    return stopped.then(() => this._releaseDrives()).then(() => {
      if (this.tags) {
        this.tags.stop();
        this.tags = null;
      }
    });
  }
}

module.exports = ControllerMediaTagManager;

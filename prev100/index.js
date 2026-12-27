'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');
const libQ = require('kew');

const VConf = (() => {
  try {
    return require('/volumio/node_modules/v-conf');
  } catch {
    return require('v-conf');
  }
})();

const ROOT = 'music_service/prev100';
const DEFAULT_HISTORY_FILE = '/data/laststates.json';
const SESSION_TIMEOUT_MS = 60000;
const trackUri = (index) => `${ROOT}/track/${index}`;

module.exports = class Prev100 {
  constructor(context) {
    this.context = context;
    this.commandRouter = context.coreCommand;
    this.logger = context.logger;
    this.historyFile = DEFAULT_HISTORY_FILE;
    this.apiPort = 3000;
    this.sessionSnapshot = [];
    this.sessionIndex = 0;
    this.sessionUris = new Set();
    this.lastTriggeredAt = 0;
    this.stepCount = 0;
    this.atEndOfHistory = false;
    this.lastTriggeredTrack = null;
  }

  getConfigurationFiles() {
    return ['config.json'];
  }

  onVolumioStart() {
    this.config = new VConf();
    this.config.loadFile(this.commandRouter.pluginManager.getConfigurationFile(this.context, 'config.json'));
    if (this.commandRouter.addCallback) {
      this.commandRouter.addCallback('volumioPushState', (state) => this.onPushState(state));
    }
    return libQ.resolve();
  }

  onPushState(state) {
    if (!this.isStarted || !state || state.status !== 'play' || !state.uri) return;
    if (!this.lastTriggeredTrack) return;
    const sameUri = state.uri === this.lastTriggeredTrack.uri;
    const sameTitle = state.title && this.lastTriggeredTrack.title && state.title === this.lastTriggeredTrack.title;
    if (!sameUri && !sameTitle) {
      this.resetSession();
    }
  }

  onStart() {
    this.strings = this.loadStrings();
    this.isStarted = true;
    this.resetSession();
    this.commandRouter.volumioAddToBrowseSources(this.browseSource());
    return libQ.resolve();
  }

  onStop() {
    this.isStarted = false;
    this.resetSession();
    this.commandRouter.volumioRemoveToBrowseSources(this.browseSource().name);
    return libQ.resolve();
  }

  resetSession() {
    this.sessionSnapshot = [];
    this.sessionIndex = 0;
    this.sessionUris.clear();
    this.lastTriggeredAt = 0;
    this.stepCount = 0;
    this.atEndOfHistory = false;
  }

  browseSource() {
    return {
      name: this.config.get('browse_name'),
      uri: ROOT,
      plugin_type: 'music_service',
      plugin_name: 'prev100',
      albumart: '/albumart?sourceicon=music_service/prev100/icon.png',
    };
  }

  readHistory() {
    try {
      const raw = fs.readFileSync(this.historyFile, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((item) => item && item.uri) : [];
    } catch (error) {
      this.logger.warn(`prev100: could not read ${this.historyFile}: ${error.message}`);
      return [];
    }
  }

  getNextTrackFromSession() {
    const state = this.commandRouter.volumioGetState ? this.commandRouter.volumioGetState() : null;
    const currentUri = state && state.status !== 'stop' ? state.uri : null;
    const currentTitle = state && state.status !== 'stop' ? state.title : null;
    const now = Date.now();

    const withinWindow = this.sessionSnapshot.length > 0 && now - this.lastTriggeredAt < SESSION_TIMEOUT_MS;
    const stillInSession =
      !currentUri ||
      this.sessionUris.has(currentUri) ||
      (currentTitle && this.sessionSnapshot.some((t) => t.title === currentTitle));

    if ((!withinWindow && !this.atEndOfHistory) || !stillInSession) {
      const freshHistory = this.readHistory();
      if (!freshHistory.length) return null;

      this.sessionSnapshot = freshHistory;
      this.sessionUris.clear();
      this.stepCount = 0;
      this.atEndOfHistory = false;

      const firstIsCurrent =
        (currentUri && freshHistory[0].uri === currentUri) ||
        (currentTitle && freshHistory[0].title === currentTitle);

      this.sessionIndex = firstIsCurrent && freshHistory.length > 1 ? 1 : 0;
      if (currentUri) this.sessionUris.add(currentUri);
      this.sessionUris.add(freshHistory[0].uri);
    }

    if (this.atEndOfHistory || this.sessionIndex >= this.sessionSnapshot.length) {
      this.atEndOfHistory = true;
      this.lastTriggeredAt = now;
      return { endOfHistory: true };
    }

    const track = this.sessionSnapshot[this.sessionIndex];
    this.sessionIndex += 1;
    this.stepCount += 1;
    this.sessionUris.add(track.uri);
    this.lastTriggeredAt = now;
    this.lastTriggeredTrack = track;
    return { track, stepCount: this.stepCount };
  }

  apiRequest(method, apiPath, bodyObj = null) {
    const defer = libQ.defer();
    const payload = bodyObj ? JSON.stringify(bodyObj) : null;
    const headers = {};
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: this.apiPort,
        path: apiPath,
        method,
        headers,
        timeout: 4000,
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => { raw += chunk; });
        res.on('end', () => {
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            try {
              defer.resolve(raw ? JSON.parse(raw) : {});
            } catch {
              defer.resolve({});
            }
          } else {
            defer.reject(new Error(`HTTP ${res.statusCode}`));
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Request timed out'));
    });

    req.on('error', (error) => {
      defer.reject(error);
    });

    if (payload) req.write(payload);
    req.end();
    return defer.promise;
  }

  playWithoutClearingQueue(track) {
    return this.apiRequest('GET', '/api/v1/getQueue').then((queueData) => {
      const queue = Array.isArray(queueData?.queue) ? queueData.queue : [];
      const existingIndex = queue.findIndex(
        (item) =>
          item &&
          (item.uri === track.uri ||
            item.realUri === track.uri ||
            (track.title && item.title === track.title && item.artist === track.artist))
      );

      if (existingIndex >= 0) {
        return this.apiRequest('GET', `/api/v1/commands/?cmd=play&N=${existingIndex}`);
      }

      const itemPayload = {
        uri: track.uri,
        service: track.service || 'mpd',
        title: track.title || '',
        artist: track.artist || '',
        album: track.album || '',
        albumart: track.albumart || '',
        type: track.type || 'song',
      };

      return this.apiRequest('POST', '/api/v1/addPlay', itemPayload);
    });
  }

  previousTrack() {
    const result = this.getNextTrackFromSession();
    if (!result) {
      this.commandRouter.pushToastMessage('warning', this.strings.PLUGIN_NAME, this.strings.NO_PREVIOUS_TRACK);
      return libQ.resolve({ success: false });
    }
    if (result.endOfHistory) {
      this.commandRouter.pushToastMessage('info', this.strings.PLUGIN_NAME, this.strings.END_OF_HISTORY);
      return libQ.resolve({ success: false, endOfHistory: true });
    }
    const previous = result.track;

    this.logger.info(`prev100: playing previous track "${previous.title}" (${previous.uri})`);
    return this.playWithoutClearingQueue(previous)
      .then(() => {
        const label = previous.artist ? `${previous.title} - ${previous.artist}` : previous.title;
        this.commandRouter.pushToastMessage('info', `${this.strings.PLAYING_PREVIOUS} (${this.stepCount} ${this.strings.TRACKS_BACK})`, label);
        return { success: true, track: previous, stepCount: this.stepCount };
      })
      .fail((error) => {
        this.logger.error(`prev100: failed to play previous track: ${error.message}`);
        this.commandRouter.pushToastMessage('error', this.strings.PLUGIN_NAME, this.strings.PLAYBACK_FAILED);
        return { success: false, error: error.message };
      });
  }

  handleBrowseUri(uri) {
    if (uri !== ROOT && uri !== `${ROOT}/again`) return libQ.reject(new Error(`prev100: no page for ${uri}`));
    const showHistory = Boolean(this.config.get('show_history'));
    const history = showHistory ? this.readHistory() : [];
    return this.previousTrack().then((res) => {
      const track = res && res.track;
      const singleItem = track
        ? [{
            service: 'prev100',
            type: 'folder',
            title: `${this.strings.PLAYING_PREVIOUS} (${res.stepCount} ${this.strings.TRACKS_BACK}): ${track.title || track.uri}`,
            artist: track.artist || '',
            album: track.album || '',
            albumart: track.albumart || '/albumart?sourceicon=music_service/prev100/icon.png',
            uri: `${ROOT}/again`,
          }]
        : [];
      return {
        navigation: {
          prev: { uri: '/' },
          lists: showHistory
            ? [{ title: this.strings.PLUGIN_NAME, availableListViews: ['list', 'grid'], items: history.map((t, idx) => this.listItem(t, idx)) }]
            : [{ title: this.strings.PLUGIN_NAME, availableListViews: ['list'], items: singleItem }],
        },
      };
    });
  }

  explodeUri(uri) {
    const prefix = `${ROOT}/track/`;
    if (!uri.startsWith(prefix)) return libQ.reject(new Error(`prev100: nothing plays ${uri}`));
    const idx = Number.parseInt(uri.slice(prefix.length), 10);
    const history = this.readHistory();
    const track = Number.isInteger(idx) ? history[idx] : null;
    if (!track) return libQ.reject(new Error(`prev100: nothing plays ${uri}`));
    return libQ.resolve([
      {
        service: track.service || 'mpd',
        type: 'track',
        uri: track.uri,
        name: track.title,
        title: track.title,
        artist: track.artist,
        album: track.album,
        albumart: track.albumart,
      },
    ]);
  }

  search() {
    return libQ.resolve(null);
  }

  listItem(track, idx) {
    const item = {
      service: 'prev100',
      type: 'song',
      title: track.title || track.uri,
      artist: track.artist || '',
      album: track.album || '',
      uri: trackUri(idx),
    };
    if (track.albumart) {
      item.albumart = track.albumart;
    } else {
      item.icon = 'fa fa-music';
    }
    return item;
  }

  getUIConfig() {
    const lang = this.commandRouter.sharedVars.get('language_code');
    return this.commandRouter
      .i18nJson(this.file(`i18n/strings_${lang}.json`), this.file('i18n/strings_en.json'), this.file('UIConfig.json'))
      .then((uiconf) => {
        uiconf.sections[0].content[0].value = this.config.get('browse_name');
        uiconf.sections[0].content[1].value = Boolean(this.config.get('show_history'));
        return uiconf;
      });
  }

  clearHistory() {
    try {
      fs.writeFileSync(this.historyFile, "[]\n", "utf8");
      this.resetSession();
      this.logger.info("prev100: cleared Last 100 history");
      this.commandRouter.pushToastMessage("success", this.strings.PLUGIN_NAME, this.strings.HISTORY_CLEARED);
      return libQ.resolve({ success: true });
    } catch (error) {
      this.logger.error(`prev100: failed to clear history: ${error.message}`);
      this.commandRouter.pushToastMessage("error", this.strings.PLUGIN_NAME, error.message);
      return libQ.reject(error);
    }
  }

  saveSettings(data) {
    const previous = this.browseSource().name;
    this.config.set('browse_name', String(data.browse_name ?? '').trim() || this.strings.PLUGIN_NAME);
    this.config.set('show_history', Boolean(data.show_history));
    this.commandRouter.volumioUpdateToBrowseSources(previous, this.browseSource());
    this.commandRouter.pushToastMessage('success', this.strings.PLUGIN_NAME, this.strings.SAVED);
    return libQ.resolve();
  }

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

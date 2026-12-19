'use strict';

const fs = require('fs');
const path = require('path');
const libQ = require('kew');
const VConf = require('/volumio/node_modules/v-conf');

const { MpdClient } = require('./lib/mpd');
const { Library } = require('./lib/library');
const browse = require('./lib/browse');
const pages = require('./lib/pages');

const SEARCH_BUDGET_MS = 4500;

// Volumio chains .fail on what its methods return, and a native Promise has
// none: every method Volumio calls hands back a kew promise.
function toKew(promise) {
  const defer = libQ.defer();
  promise.then((value) => defer.resolve(value), (error) => defer.reject(error));
  return defer.promise;
}

function withTimeout(promise, ms, fallback) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return {};
  }
}

class ControllerMetadataBrowser {
  constructor(context) {
    this.context = context;
    this.commandRouter = context.coreCommand;
    this.logger = context.logger;
    this.library = null;
    this.registeredName = null;
  }

  file(relative) {
    return path.join(__dirname, relative);
  }

  getConfigurationFiles() {
    return ['config.json'];
  }

  onVolumioStart() {
    this.config = new VConf();
    this.config.loadFile(this.commandRouter.pluginManager.getConfigurationFile(this.context, 'config.json'));
    return libQ.resolve();
  }

  onStart() {
    this.library = new Library(
      new MpdClient({
        host: this.config.get('mpdHost'),
        port: this.config.get('mpdPort'),
        timeoutMs: 4000,
      }),
    );
    this.registeredName = this.config.get('browseName');
    this.commandRouter.volumioAddToBrowseSources(this.browseSource(this.registeredName));
    return libQ.resolve();
  }

  onStop() {
    if (this.registeredName !== null) {
      this.commandRouter.volumioRemoveToBrowseSources(this.registeredName);
      this.registeredName = null;
    }
    if (this.library) {
      this.library.close();
      this.library = null;
    }
    return libQ.resolve();
  }

  browseSource(name) {
    return {
      name,
      uri: browse.ROOT,
      plugin_type: 'music_service',
      plugin_name: browse.ID,
      albumart: `/albumart?sourceicon=music_service/${browse.ID}/icon.png`,
    };
  }

  // ---- settings -------------------------------------------------------
  getUIConfig() {
    const lang = this.commandRouter.sharedVars.get('language_code');
    return this.commandRouter
      .i18nJson(this.file(`i18n/strings_${lang}.json`), this.file('i18n/strings_en.json'), this.file('UIConfig.json'))
      .then((uiconf) => {
        for (const field of uiconf.sections[0].content) {
          field.value = this.config.get(field.id);
        }
        return uiconf;
      });
  }

  saveSettings(data) {
    const name = String(data.browseName || '').trim().slice(0, 40);
    const days = parseInt(data.recentDays, 10);
    if (!name) {
      this.commandRouter.pushToastMessage('error', this.t('PLUGIN_NAME'), this.t('ERR_NAME'));
      return libQ.resolve();
    }
    if (!(days >= 1 && days <= 3650)) {
      this.commandRouter.pushToastMessage('error', this.t('PLUGIN_NAME'), this.t('ERR_DAYS'));
      return libQ.resolve();
    }
    this.config.set('browseName', name);
    this.config.set('recentDays', days);
    this.config.set('ignoreArticles', Boolean(data.ignoreArticles));
    for (const c of browse.CANDIDATE_TAGS) {
      this.config.set(`tag_${c.tag}`, Boolean(data[`tag_${c.tag}`]));
    }
    if (this.registeredName !== null && this.registeredName !== name) {
      this.commandRouter.volumioUpdateToBrowseSources(this.registeredName, this.browseSource(name));
      this.registeredName = name;
    }
    this.commandRouter.pushToastMessage('success', this.t('PLUGIN_NAME'), this.t('SAVED'));
    return libQ.resolve();
  }

  // ---- Browse, play, search ------------------------------------------
  strings(lang) {
    if (!this.stringCache) this.stringCache = new Map();
    if (!this.stringCache.has(lang)) this.stringCache.set(lang, readJson(this.file(`i18n/strings_${lang}.json`)));
    return this.stringCache.get(lang);
  }

  t(key) {
    const lang = this.commandRouter.sharedVars.get('language_code');
    const local = lang && lang !== 'en' ? this.strings(lang) : {};
    return local[key] || this.strings('en')[key] || '';
  }

  viewContext() {
    return {
      library: this.library,
      t: (key) => this.t(key),
      browseName: this.config.get('browseName'),
      settings: {
        ignoreArticles: this.config.get('ignoreArticles'),
        recentDays: this.config.get('recentDays'),
        enabledTags: browse.CANDIDATE_TAGS.filter((c) => this.config.get(`tag_${c.tag}`)).map((c) => c.tag),
      },
    };
  }

  handleBrowseUri(uri) {
    if (!this.library) return libQ.reject(new Error('metadata_browser: not started'));
    return toKew(pages.browsePage(uri, this.viewContext()));
  }

  explodeUri(uri) {
    if (!this.library) return libQ.reject(new Error('metadata_browser: not started'));
    return toKew(pages.explode(uri, this.viewContext()));
  }

  // Never rejects: one rejected search can lose every other source's results.
  search(query) {
    if (!this.library) return libQ.resolve(null);
    const text = String((query && query.value) || '');
    const work = pages.search(text, this.viewContext()).catch((error) => {
      this.logger.error(`metadata_browser: search failed: ${error.message}`);
      return null;
    });
    return toKew(withTimeout(work, SEARCH_BUDGET_MS, null));
  }
}

module.exports = ControllerMetadataBrowser;

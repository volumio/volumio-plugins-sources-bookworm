'use strict';

// Monster Radio for Volumio
// Web radios that broadcast in FLAC (lossless). The list (stations.json) is built from
// Radio Browser (https://www.radio-browser.info), the free community directory of web
// radios, plus well-known FLAC radios; every stream is checked to really be FLAC.
// Stations are played by Volumio's own web radio player (MPD).

const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const libQ = require('kew');

// v-conf is GPL-3.0: the plugin uses Volumio's own copy instead of shipping one.
const VConf = (() => {
  try {
    return require('/volumio/node_modules/v-conf');
  } catch (e) {
    return require('v-conf');
  }
})();

const ID = 'monster_radio';
const ROOT = 'music_service/' + ID;
const UA = 'MonsterRadio-Volumio/1.0 (+https://github.com/ManuCW)';
const SERVERS = ['de1.api.radio-browser.info', 'de2.api.radio-browser.info', 'fi1.api.radio-browser.info', 'nl1.api.radio-browser.info'];
const TIMEOUT_MS = 10000;

// Well-known FLAC radios, shown first under "Recommended" when Radio Browser lists them
const RECOMMENDED = [
  'radio paradise', 'mother earth', 'naim', 'superstereo', 'jb radio', 'bluesflac',
  'cesky rozhlas jazz', 'radio swiss', 'linn', 'intense radio', 'audiophile', 'h2o'
];

// Genres offered in the browse page, with the Radio Browser tags that match them
const GENRES = [
  ['GENRE_JAZZ', ['jazz', 'smooth jazz', 'bebop']],
  ['GENRE_CLASSICAL', ['classical', 'classic', 'opera', 'baroque', 'klassik']],
  ['GENRE_ROCK', ['rock', 'classic rock', 'hard rock', 'indie rock']],
  ['GENRE_POP', ['pop', 'hits', 'top 40', '80s', '90s', 'oldies']],
  ['GENRE_ELECTRONIC', ['electronic', 'electro', 'trance', 'techno', 'house', 'dance', 'edm', 'chillout', 'ambient', 'lounge']],
  ['GENRE_BLUES', ['blues', 'soul', 'funk', 'r&b', 'rnb']],
  ['GENRE_ECLECTIC', ['eclectic', 'various', 'mixed', 'variety']],
  ['GENRE_TALK', ['news', 'talk', 'public radio', 'culture']]
];

function lower(s) {
  return String(s || '').toLowerCase();
}

// Address of a station that stays the same when the list is updated or reordered:
// its Radio Browser id, or a digest of its stream for the ones not listed there.
function stationId(st) {
  return st.uuid || 'u' + crypto.createHash('sha1').update(st.url).digest('hex').slice(0, 16);
}

function tagsOf(st) {
  return lower(st.tags).split(',').map((t) => t.trim()).filter(Boolean);
}

function getJson(host, pathAndQuery) {
  const defer = libQ.defer();
  const req = https.get({ host, path: pathAndQuery, headers: { 'User-Agent': UA }, timeout: TIMEOUT_MS }, (res) => {
    if (res.statusCode !== 200) { res.resume(); defer.reject(new Error('HTTP ' + res.statusCode)); return; }
    let body = '';
    res.setEncoding('utf8');
    res.on('data', (c) => { body += c; });
    res.on('end', () => {
      try { defer.resolve(JSON.parse(body)); } catch (e) { defer.reject(new Error('invalid JSON')); }
    });
  });
  req.on('timeout', () => req.destroy(new Error('timeout')));
  req.on('error', (e) => defer.reject(e));
  return defer.promise;
}

module.exports = class MonsterRadio {
  constructor(context) {
    this.context = context;
    this.commandRouter = context.coreCommand;
    this.logger = context.logger;
    this.stations = [];
    this.server = SERVERS[0];
    this.strings = {};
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
    this.commandRouter.volumioAddToBrowseSources(this.browseSource());
    return libQ.resolve();
  }

  onStop() {
    this.commandRouter.volumioRemoveToBrowseSources(this.browseSource().name);
    this.stations = [];
    return libQ.resolve();
  }

  browseSource() {
    return {
      name: 'Monster Radio',
      uri: ROOT,
      plugin_type: 'music_service',
      plugin_name: ID,
      albumart: '/albumart?sourceicon=music_service/' + ID + '/icon.png'
    };
  }

  t(key) {
    return this.strings[key] || key;
  }

  loadStrings() {
    const read = (lang) => {
      try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'i18n', 'strings_' + lang + '.json'), 'utf8')); } catch (e) { return {}; }
    };
    return Object.assign({}, read('en'), read(this.commandRouter.sharedVars.get('language_code')));
  }

  // ------------------------------------------------------------ settings

  maxResults() {
    const n = parseInt(this.config.get('max_results'), 10);
    return isNaN(n) ? 100 : Math.min(Math.max(n, 10), 300);
  }

  hiResOnly() { return !!this.config.get('hires_only'); }

  getUIConfig() {
    const defer = libQ.defer();
    const lang = this.commandRouter.sharedVars.get('language_code');
    this.commandRouter.i18nJson(
      path.join(__dirname, 'i18n', 'strings_' + lang + '.json'),
      path.join(__dirname, 'i18n', 'strings_en.json'),
      path.join(__dirname, 'UIConfig.json')
    ).then((uiconf) => {
      const c = uiconf.sections[0].content;
      c[0].value = this.maxResults();
      c[1].value = this.hiResOnly();
      defer.resolve(uiconf);
    }).fail((e) => {
      this.logger.error('[' + ID + '] settings page: ' + e);
      defer.reject(e);
    });
    return defer.promise;
  }

  saveSettings(data) {
    const n = parseInt(data.max_results, 10);
    this.config.set('max_results', isNaN(n) ? 100 : Math.min(Math.max(n, 10), 300));
    if (data.hires_only !== undefined) this.config.set('hires_only', !!data.hires_only);
    this.commandRouter.pushToastMessage('success', 'Monster Radio', this.t('SAVED'));
    return libQ.resolve();
  }

  // ------------------------------------------------------------ Radio Browser

  // Asks the servers one after another until one answers
  api(pathAndQuery) {
    const order = [this.server].concat(SERVERS.filter((s) => s !== this.server));
    const attempt = (i) => getJson(order[i], pathAndQuery).then((json) => {
      this.server = order[i];
      return json;
    }, (e) => {
      if (i + 1 >= order.length) throw e;
      return attempt(i + 1);
    });
    return attempt(0);
  }

  // The verified list shipped with the plugin (stations.json): every stream in it was
  // opened and checked to be FLAC when the plugin was built.
  loadStations() {
    if (this.stations.length) return libQ.resolve(this.stations);
    try {
      const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'stations.json'), 'utf8'));
      this.stations = (data.stations || []).filter((s) => s.url && s.name);
      this.stations.forEach((s) => { s.id = stationId(s); });
      return libQ.resolve(this.stations);
    } catch (e) {
      this.logger.error('[' + ID + '] stations.json: ' + e.message);
      return libQ.reject(e);
    }
  }

  isHiRes(s) {
    return (s.bits || 0) > 16 || (s.rate || 0) > 48000;
  }

  filtered(list) {
    return this.hiResOnly() ? list.filter((s) => this.isHiRes(s)) : list;
  }

  quality(s) {
    if (!s.bits || !s.rate) return 'FLAC';
    const khz = s.rate % 1000 ? (s.rate / 1000).toFixed(1) : String(s.rate / 1000);
    return 'FLAC ' + s.bits + ' bit / ' + khz + ' kHz';
  }

  stationItem(s) {
    const info = [this.quality(s)];
    if (s.country) info.push(s.country);
    const tags = tagsOf(s).slice(0, 3).join(', ');
    if (tags) info.push(tags);
    return {
      service: ID,
      type: 'webradio',
      title: String(s.name || '').trim() || 'Radio',
      artist: info.join(' · '),
      album: '',
      icon: s.favicon ? undefined : 'fa fa-microphone',
      albumart: s.favicon || undefined,
      uri: ROOT + '/station/' + s.id
    };
  }

  page(title, icon, items, prev) {
    if (!items.length) {
      // An empty page looks broken: say why it is empty and where to look instead
      items = [{
        service: ID,
        type: 'folder',
        title: this.t(this.hiResOnly() ? 'EMPTY_HIRES' : 'EMPTY'),
        icon: 'fa fa-info-circle',
        uri: ROOT + '/hires'
      }];
    }
    return {
      navigation: {
        prev: { uri: prev || ROOT },
        lists: [{ title, icon, availableListViews: ['list', 'grid'], items }]
      }
    };
  }

  folder(title, uri, icon) {
    return { service: ID, type: 'folder', title, uri, icon: icon || 'fa fa-folder-open-o' };
  }

  recommended(list) {
    return list.filter((s) => s.recommended || RECOMMENDED.some((name) => lower(s.name).indexOf(name) !== -1));
  }

  byGenre(list, key) {
    const g = GENRES.filter((x) => x[0] === key)[0];
    if (!g) return [];
    return list.filter((s) => tagsOf(s).some((t) => g[1].indexOf(t) !== -1));
  }

  countries(list) {
    const count = {};
    list.forEach((s) => {
      if (!s.countrycode) return;
      const c = count[s.countrycode] || (count[s.countrycode] = { code: s.countrycode, name: s.country || s.countrycode, n: 0 });
      c.n++;
    });
    return Object.keys(count).map((k) => count[k]).sort((a, b) => (a.code === 'IT' ? -1 : b.code === 'IT' ? 1 : b.n - a.n));
  }

  // ------------------------------------------------------------ Browse

  handleBrowseUri(uri) {
    let m;
    const fail = (e) => {
      this.logger.error('[' + ID + '] browse ' + uri + ': ' + e.message);
      this.commandRouter.pushToastMessage('error', 'Monster Radio', this.t('LIST_ERROR'));
      throw e;
    };

    if (uri === ROOT) {
      return libQ.resolve({
        navigation: {
          prev: { uri: '/' },
          lists: [{
            title: this.t('ROOT_TITLE'),
            icon: 'fa fa-podcast',
            availableListViews: ['list', 'grid'],
            items: [
              this.folder(this.t('RECOMMENDED'), ROOT + '/recommended', 'fa fa-star'),
              this.folder(this.t('MOST_VOTED'), ROOT + '/top', 'fa fa-trophy'),
              this.folder(this.t('HIRES'), ROOT + '/hires', 'fa fa-diamond'),
              this.folder(this.t('GENRES'), ROOT + '/genres', 'fa fa-music'),
              this.folder(this.t('COUNTRIES'), ROOT + '/countries', 'fa fa-globe')
            ]
          }]
        }
      });
    }

    const lists = this.loadStations().then((all) => this.filtered(all));
    const limit = (l) => l.slice(0, this.maxResults()).map((s) => this.stationItem(s));

    if (uri === ROOT + '/recommended') {
      return lists.then((l) => this.page(this.t('RECOMMENDED'), 'fa fa-star', limit(this.recommended(l)))).fail(fail);
    }
    if (uri === ROOT + '/top') {
      return lists.then((l) => this.page(this.t('MOST_VOTED'), 'fa fa-trophy', limit(l))).fail(fail);
    }
    if (uri === ROOT + '/hires') {
      return this.loadStations().then((l) => this.page(this.t('HIRES'), 'fa fa-diamond', limit(l.filter((s) => this.isHiRes(s))))).fail(fail);
    }
    if (uri === ROOT + '/genres') {
      return lists.then((l) => this.page(this.t('GENRES'), 'fa fa-music', GENRES
        .map((g) => ({ g, n: this.byGenre(l, g[0]).length }))
        .filter((x) => x.n > 0)
        .map((x) => this.folder(this.t(x.g[0]) + ' (' + x.n + ')', ROOT + '/genre/' + x.g[0], 'fa fa-music')))).fail(fail);
    }
    if ((m = uri.match(/^music_service\/monster_radio\/genre\/([A-Z_]+)$/))) {
      const key = m[1];
      return lists.then((l) => this.page(this.t(key), 'fa fa-music', limit(this.byGenre(l, key)), ROOT + '/genres')).fail(fail);
    }
    if (uri === ROOT + '/countries') {
      return lists.then((l) => this.page(this.t('COUNTRIES'), 'fa fa-globe', this.countries(l)
        .map((c) => this.folder(c.name + ' (' + c.n + ')', ROOT + '/country/' + c.code, 'fa fa-flag')))).fail(fail);
    }
    if ((m = uri.match(/^music_service\/monster_radio\/country\/([A-Za-z]{2})$/))) {
      const code = m[1].toUpperCase();
      return lists.then((l) => {
        const here = l.filter((s) => s.countrycode === code);
        return this.page(here.length ? here[0].country || code : code, 'fa fa-flag', limit(here), ROOT + '/countries');
      }).fail(fail);
    }
    return libQ.reject(new Error(ID + ': no page for ' + uri));
  }

  // ------------------------------------------------------------ Search

  // Volumio's search: never rejects, answers within 4 s
  search(query) {
    const defer = libQ.defer();
    let done = false;
    let timer = null;
    const finish = (value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      defer.resolve(value);
    };
    timer = setTimeout(() => finish(null), 4000);
    const q = lower((query && query.value) || '').trim();
    if (!q) { finish(null); return defer.promise; }
    this.loadStations().then((all) => {
      const words = q.split(/\s+/);
      const found = this.filtered(all).filter((s) => {
        const text = lower(s.name) + ' ' + lower(s.tags) + ' ' + lower(s.country);
        return words.every((w) => text.indexOf(w) !== -1);
      }).slice(0, 30).map((s) => this.stationItem(s));
      finish(found.length ? [{
        title: 'Monster Radio · ' + this.t('SEARCH_TITLE'),
        icon: 'fa fa-podcast',
        availableListViews: ['list', 'grid'],
        items: found
      }] : null);
    }, (e) => {
      this.logger.error('[' + ID + '] search: ' + e.message);
      finish(null);
    });
    return defer.promise;
  }

  // ------------------------------------------------------------ Play

  explodeUri(uri) {
    const m = uri.match(/^music_service\/monster_radio\/station\/([\w-]+)$/);
    if (!m) return libQ.reject(new Error(ID + ': nothing plays ' + uri));
    return this.loadStations().then((list) => {
      // Favourites saved up to 1.0.3 hold the position in the list instead of the id
      const st = /^\d{1,3}$/.test(m[1]) ? list[parseInt(m[1], 10)] : list.filter((s) => s.id === m[1])[0];
      if (!st) throw new Error('station not found');
      // Radio Browser asks players to report each play: it counts the click.
      if (st.uuid) this.api('/json/url/' + st.uuid).fail(() => null);
      return [{
        service: 'webradio',
        type: 'webradio',
        trackType: 'webradio',
        uri: st.url,
        name: st.name,
        title: st.name,
        artist: this.quality(st),
        // Quality checked when the list was built: Volumio shows it under the cover
        samplerate: st.rate ? (st.rate % 1000 ? (st.rate / 1000).toFixed(1) : String(st.rate / 1000)) + ' kHz' : undefined,
        bitdepth: st.bits ? st.bits + ' bit' : undefined,
        albumart: st.favicon || '/albumart?sourceicon=music_service/' + ID + '/cover.png'
      }];
    }).fail((e) => {
      this.logger.error('[' + ID + '] play ' + uri + ': ' + e.message);
      this.commandRouter.pushToastMessage('error', 'Monster Radio', this.t('PLAY_ERROR'));
      throw e;
    });
  }
};

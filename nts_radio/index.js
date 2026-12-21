'use strict';

const fs = require('fs');
const path = require('path');
const libQ = require('kew');

// v-conf is GPL-3.0: the plugin loads Volumio's copy rather than ship one. The tests use the devDependency.
const VConf = (() => {
  try {
    return require('/volumio/node_modules/v-conf');
  } catch {
    return require('v-conf');
  }
})();

// Every URI the plugin hands to Volumio starts with this.
const ROOT = 'music_service/nts_radio';
// The source's picture in Browse: Volumio serves it from the plugin's folder.
const SOURCE_ICON = '/albumart?sourceicon=music_service/nts_radio/icon.png';
const API = 'https://www.nts.live/api/v2';

// NTS's two live channels: fixed stream URLs, so they play even when the NTS API is down.
const CHANNELS = [
  { id: '1', stream: 'https://stream-relay-geo.ntslive.net/stream' },
  { id: '2', stream: 'https://stream-relay-geo.ntslive.net/stream2' },
];

const LIVE_TTL = 60 * 1000; // the show on air changes every hour or two
const MIXTAPES_TTL = 60 * 60 * 1000; // the mixtape list rarely changes
const TIMEOUT = 4000; // every request to NTS gives up after this many milliseconds

const channelUri = (channel) => `${ROOT}/live/${channel.id}`;
const mixtapeUri = (mixtape) => `${ROOT}/mixtape/${encodeURIComponent(mixtape.alias)}`;

// Volumio creates one instance with `new` and calls the methods below. Every method
// Volumio calls returns a kew promise (libQ); the async helpers stay inside the plugin.
module.exports = class NtsRadio {
  constructor(context) {
    this.context = context;
    this.commandRouter = context.coreCommand;
    this.logger = context.logger;
    this.cache = {};
  }

  getConfigurationFiles() {
    return ['config.json'];
  }

  onVolumioStart() {
    this.config = new VConf();
    this.config.loadFile(this.commandRouter.pluginManager.getConfigurationFile(this.context, 'config.json'));
    return libQ.resolve();
  }

  // Nothing is fetched here: NTS is asked only when the user opens Browse, plays or searches,
  // so the plugin starts at once, with or without a network.
  onStart() {
    this.strings = this.loadStrings();
    this.commandRouter.volumioAddToBrowseSources(this.browseSource());
    return libQ.resolve();
  }

  onStop() {
    this.commandRouter.volumioRemoveToBrowseSources(this.browseSource().name);
    this.cache = {};
    return libQ.resolve();
  }

  browseSource() {
    return { name: this.config.get('browse_name'), uri: ROOT, plugin_type: 'music_service', plugin_name: 'nts_radio', albumart: SOURCE_ICON };
  }

  // Browse: one page, with the live channels and the Infinite Mixtapes.
  handleBrowseUri(uri) {
    if (uri !== ROOT) return libQ.reject(new Error(`nts_radio: no page for ${uri}`));
    return this.kew(this.browseRoot());
  }

  async browseRoot() {
    const [live, mixtapes] = await Promise.all([this.settle(this.live(), {}), this.settle(this.mixtapes(), [])]);
    if (!live.ok || !mixtapes.ok) {
      this.commandRouter.pushToastMessage('error', this.strings.PLUGIN_NAME, this.strings.NTS_UNREACHABLE);
    }
    const lists = [
      { title: this.strings.LIVE, availableListViews: ['list', 'grid'], items: CHANNELS.map((c) => this.channelItem(c, live.value)) },
    ];
    if (mixtapes.value.length) {
      lists.push({ title: this.strings.MIXTAPES, availableListViews: ['list', 'grid'], items: mixtapes.value.map((m) => this.mixtapeItem(m)) });
    }
    return { navigation: { prev: { uri: '/' }, lists } };
  }

  // Play: MPD plays the stream URL, so pause, stop and the queue work as for any radio.
  explodeUri(uri) {
    return this.kew(this.explode(uri));
  }

  async explode(uri) {
    const channel = CHANNELS.find((c) => channelUri(c) === uri);
    if (channel) {
      const live = await this.settle(this.live(), {});
      const name = this.channelName(channel);
      const show = live.value[channel.id] || {};
      return [this.track(channel.stream, show.title || name, name, show.albumart)];
    }
    if (uri.startsWith(`${ROOT}/mixtape/`)) {
      const mixtape = (await this.mixtapes()).find((m) => mixtapeUri(m) === uri);
      if (mixtape) return [this.track(mixtape.stream, mixtape.title, this.strings.MIXTAPES, mixtape.albumart)];
    }
    throw new Error(`nts_radio: nothing plays ${uri}`);
  }

  track(stream, title, artist, albumart) {
    return { service: 'mpd', type: 'track', uri: stream, name: title, title, artist, album: this.strings.PLUGIN_NAME, albumart };
  }

  // Search: the channels, the shows on air now and the mixtapes. Never rejects: on any
  // error it logs and resolves null, and every request has a time limit.
  search(query) {
    const value = String(query?.value ?? '').trim().toLowerCase();
    if (!value) return libQ.resolve(null);
    const defer = libQ.defer();
    this.searchItems(value).then(
      (items) => defer.resolve(items.length ? { title: this.strings.PLUGIN_NAME, availableListViews: ['list', 'grid'], items } : null),
      (error) => {
        this.logger.error(`nts_radio: search failed: ${error.message}`);
        defer.resolve(null);
      }
    );
    return defer.promise;
  }

  async searchItems(value) {
    const [live, mixtapes] = await Promise.all([this.settle(this.live(), {}), this.settle(this.mixtapes(), [])]);
    const matches = (...fields) => fields.some((f) => String(f || '').toLowerCase().includes(value));
    return [
      ...CHANNELS.filter((c) => matches(this.channelName(c), live.value[c.id]?.title)).map((c) => this.channelItem(c, live.value)),
      ...mixtapes.value.filter((m) => matches(m.title, m.subtitle)).map((m) => this.mixtapeItem(m)),
    ];
  }

  channelName(channel) {
    return this.strings[`CHANNEL_${channel.id}`];
  }

  channelItem(channel, live) {
    const show = live[channel.id] || {};
    return this.item(this.channelName(channel), show.title || '', show.albumart, channelUri(channel));
  }

  mixtapeItem(mixtape) {
    return this.item(mixtape.title, mixtape.subtitle, mixtape.albumart, mixtapeUri(mixtape));
  }

  item(title, artist, albumart, uri) {
    const art = albumart ? { albumart } : { icon: 'fa fa-microphone' };
    return { service: 'nts_radio', type: 'song', title, artist, album: '', ...art, uri };
  }

  // The show on air on each channel: { '1': { title, albumart }, '2': ... }.
  async live() {
    const data = await this.cached('live', LIVE_TTL, () => this.getJson(`${API}/live`));
    const now = {};
    for (const result of data.results || []) {
      const show = result.now || {};
      const media = show.embeds?.details?.media || {};
      now[String(result.channel_name)] = {
        title: show.broadcast_title || '',
        albumart: media.picture_medium_large || media.background_medium_large || '',
      };
    }
    return now;
  }

  // The Infinite Mixtapes, each with its own stream.
  async mixtapes() {
    const data = await this.cached('mixtapes', MIXTAPES_TTL, () => this.getJson(`${API}/mixtapes`));
    return (data.results || [])
      .filter((m) => m.mixtape_alias && /^https:\/\//.test(m.audio_stream_endpoint || ''))
      .map((m) => {
        const media = m.media || m;
        return {
          alias: m.mixtape_alias,
          title: m.title || m.mixtape_alias,
          subtitle: m.subtitle || '',
          stream: m.audio_stream_endpoint,
          albumart: media.picture_medium_large || media.picture_large || '',
        };
      });
  }

  // Keeps an answer for `ttl` milliseconds; when NTS cannot be reached, an older answer
  // is better than none.
  async cached(key, ttl, load) {
    const hit = this.cache[key];
    if (hit && Date.now() - hit.at < ttl) return hit.value;
    try {
      const value = await load();
      this.cache[key] = { at: Date.now(), value };
      return value;
    } catch (error) {
      if (!hit) throw error;
      this.logger.warn(`nts_radio: ${error.message}, using the last answer`);
      return hit.value;
    }
  }

  async getJson(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT), headers: { accept: 'application/json' } });
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    return response.json();
  }

  // A result or a fallback, never a failure: one list missing must not hide the other.
  settle(promise, fallback) {
    return promise.then(
      (value) => ({ ok: true, value }),
      (error) => {
        this.logger.error(`nts_radio: ${error.message}`);
        return { ok: false, value: fallback };
      }
    );
  }

  // Turns a native promise from the helpers into the kew promise Volumio expects.
  kew(promise) {
    const defer = libQ.defer();
    promise.then((value) => defer.resolve(value), (error) => defer.reject(error));
    return defer.promise;
  }

  getUIConfig() {
    const lang = this.commandRouter.sharedVars.get('language_code');
    return this.commandRouter
      .i18nJson(this.file(`i18n/strings_${lang}.json`), this.file('i18n/strings_en.json'), this.file('UIConfig.json'))
      .then((uiconf) => {
        uiconf.sections[0].content[0].value = this.config.get('browse_name');
        return uiconf;
      });
  }

  // Save on the settings page renames the entry in Browse. An empty name goes back to the plugin's title.
  saveSettings(data) {
    const previous = this.browseSource().name;
    this.config.set('browse_name', String(data.browse_name ?? '').trim() || this.strings.PLUGIN_NAME);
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

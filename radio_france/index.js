'use strict';

// Radio France for Volumio 4 (plugin API 1).
// Based on the original radio_france plugin by balbuze.
//
// Volumio creates one instance, `new RadioFrance(context)`, and calls the
// methods below. Every method Volumio calls returns a kew promise: Volumio
// rejects async functions and native Promises.

const libQ = require('kew');
const fs = require('fs-extra');
const path = require('path');
const Metadata = require('./metadata');

// v-conf is GPL-3.0: the plugin loads Volumio's copy rather than ship one.
// The tests use the devDependency.
const VConf = (() => {
  try {
    return require('/volumio/node_modules/v-conf');
  } catch {
    return require('v-conf');
  }
})();

// Every URI the plugin hands to Volumio starts with this.
const ROOT = 'music_service/radio_france';

// The categories shown on the plugin's Browse page.
const STATION_CATEGORIES = [
  { id: 'national', title: 'Radios nationales', metadataType: 'national', coverStationId: 'france-inter' },
  { id: 'france-musique', title: 'France Musique', metadataType: 'webradio', coverStationId: 'france-musique' },
  { id: 'ici', title: 'ICI', metadataType: 'ici', coverStationId: 'ici-alsace' }
];

module.exports = class RadioFrance {
  constructor(context) {
    this.context = context;
    this.commandRouter = context.coreCommand;
    this.logger = context.logger;
    this.serviceName = 'radio_france';
    this.radioStations = [];
    this.lastMetadata = '';
    this.metadataTimer = null;
    this.state = {};
  }

  // Volumio copies these files to /data/configuration/<type>/<id>/ on first start.
  getConfigurationFiles() {
    return ['config.json'];
  }

  onVolumioStart() {
    this.config = new VConf();
    this.config.loadFile(this.commandRouter.pluginManager.getConfigurationFile(this.context, 'config.json'));
    this.loadRadioStations();
    this.logger.info('radio_france: configuration loaded');
    return libQ.resolve();
  }

  onStart() {
    this.commandRouter.volumioAddToBrowseSources(this.browseSource());
    // Follow the player: start the metadata timer when a station begins
    // playing, stop it when playback leaves this plugin.
    this.commandRouter.addCallback('volumioPushState', (state) => this.onPushState(state));
    this.logger.info('radio_france: started');
    return libQ.resolve();
  }

  onStop() {
    this.stopMetadataTimer();
    this.playingStationId = null;
    this.commandRouter.volumioRemoveToBrowseSources(this.browseSource().name);
    this.logger.info('radio_france: stopped');
    return libQ.resolve();
  }

  // The plugin's entry in Volumio's Browse page.
  browseSource() {
    return {
      name: 'Radio France',
      uri: ROOT,
      plugin_type: 'music_service',
      plugin_name: 'radio_france',
      albumart: '/albumart?sourceicon=music_service/radio_france/images/radio-france-logo.png'
    };
  }

  // ---------------------------------------------------------------- Browse

  // Browse: the lists to show for a URI.
  handleBrowseUri(uri) {
    if (uri === ROOT || uri === ROOT + '/') {
      return this.getRootContent();
    }
    const categoryPrefix = ROOT + '/category/';
    if (uri.indexOf(categoryPrefix) === 0) {
      return this.getCategoryContent(uri.substring(categoryPrefix.length));
    }
    if (uri.indexOf(ROOT + '/track/') === 0) {
      return this.getStationContent(uri);
    }
    return libQ.reject(new Error('radio_france: no page for ' + uri));
  }

  // The three station categories.
  getRootContent() {
    const items = STATION_CATEGORIES.map((category) => {
      const coverStation = this.radioStations.find((station) => station.id === category.coverStationId);
      return {
        service: this.serviceName,
        type: 'folder',
        title: category.title,
        uri: ROOT + '/category/' + category.id,
        albumart: this.stationAlbumart(coverStation)
      };
    });
    return libQ.resolve({
      navigation: {
        prev: { uri: '/' },
        lists: [{ availableListViews: ['grid', 'list'], items }]
      }
    });
  }

  // The station list for one category.
  getCategoryContent(categoryId) {
    const category = STATION_CATEGORIES.find((item) => item.id === categoryId);
    if (!category) {
      return libQ.reject(new Error('radio_france: no category ' + categoryId));
    }
    const items = this.radioStations
      .filter((station) => station.metadataType === category.metadataType)
      .map((station) => this.stationListItem(station));
    return libQ.resolve({
      navigation: {
        prev: { uri: ROOT },
        lists: [{ title: category.title, availableListViews: ['list'], items }]
      }
    });
  }

  // One station, as a page with a single playable item.
  getStationContent(uri) {
    const stationId = uri.substring(ROOT.length + '/track/'.length);
    const station = this.radioStations.find((item) => item.id === stationId);
    if (!station) {
      return libQ.reject(new Error('radio_france: no station ' + stationId));
    }
    return libQ.resolve({
      navigation: {
        prev: { uri: ROOT },
        lists: [{ availableListViews: ['list'], items: [this.stationListItem(station)] }]
      }
    });
  }

  // Builds the browse item for one station.
  stationListItem(station) {
    return {
      service: this.serviceName,
      type: 'song',
      title: station.title,
      artist: '',
      album: '',
      icon: 'fa fa-music',
      uri: ROOT + '/track/' + station.id,
      albumart: this.stationAlbumart(station)
    };
  }

  // ---------------------------------------------------------------- Play

  // Play: what a URI plays. The stream URL goes to MPD, which handles
  // pause, stop and seek; the plugin only pushes the live metadata.
  explodeUri(uri) {
    const stationId = uri.substring(ROOT.length + '/track/'.length);
    const station = this.radioStations.find((item) => item.id === stationId);
    if (!station) {
      return libQ.reject(new Error('radio_france: nothing plays ' + uri));
    }
    return libQ.resolve([{
      service: 'mpd',
      type: 'track',
      uri: station.stream,
      name: station.title,
      title: station.title,
      artist: '',
      album: '',
      albumart: this.stationAlbumart(station)
    }]);
  }

  // ---------------------------------------------------------------- Search

  // Search: Volumio asks every source at once. Resolve null when nothing
  // matches and on any error: never reject.
  search(query) {
    try {
      const value = query && query.value ? query.value : '';
      const words = this.normalizeSearchText(value).split(/\s+/).filter((word) => word.length > 0);
      if (words.length === 0) {
        return libQ.resolve(null);
      }
      const items = [];
      this.radioStations.forEach((station) => {
        const title = this.normalizeSearchText(station.title);
        if (words.every((word) => title.indexOf(word) !== -1)) {
          items.push(this.stationListItem(station));
        }
      });
      if (items.length === 0) {
        return libQ.resolve(null);
      }
      return libQ.resolve({
        title: 'Radio France',
        availableListViews: ['list'],
        items
      });
    } catch (err) {
      this.logger.error('radio_france: search error ' + err.message);
      return libQ.resolve(null);
    }
  }

  // Lowercases and strips accents, so "bearn" finds "ICI Béarn Bigorre".
  normalizeSearchText(text) {
    return String(text || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }

  // ---------------------------------------------------------------- Settings

  // The settings page: UIConfig.json, translated, with the saved values filled in.
  getUIConfig() {
    const lang = this.commandRouter.sharedVars.get('language_code');
    return this.commandRouter
      .i18nJson(
        this.file('i18n/strings_' + lang + '.json'),
        this.file('i18n/strings_en.json'),
        this.file('UIConfig.json')
      )
      .then((uiconf) => {
        uiconf.sections[0].content[0].value = this.config.get('apiDelay') || '5';
        return uiconf;
      });
  }

  // Called by the Save button of the settings page (onSave in UIConfig.json).
  updateConfig(data) {
    if (data && data.apiDelay !== undefined) {
      const delay = parseInt(data.apiDelay, 10);
      this.config.set('apiDelay', String(Number.isNaN(delay) || delay < 1 ? 5 : delay));
      // A running metadata timer keeps the new interval at its next start.
      this.logger.info('radio_france: apiDelay saved: ' + this.config.get('apiDelay'));
    }
    return libQ.resolve();
  }

  // ---------------------------------------------------------------- Metadata

  // Starts the periodic metadata updates for a playing station.
  startMetadataTimer(station) {
    this.stopMetadataTimer();
    if (!station || station.metadataId === undefined || station.metadataId === null) {
      return;
    }
    let apiDelay = parseInt(this.config.get('apiDelay'), 10);
    if (!apiDelay || apiDelay < 1) {
      apiDelay = 5;
    }
    this.updateMetadata(station);
    this.metadataTimer = setInterval(() => {
      try {
        this.updateMetadata(station);
      } catch (err) {
        this.logger.error('radio_france: metadata timer error ' + err.message);
      }
    }, apiDelay * 1000);
    this.logger.info('radio_france: metadata timer started for ' + station.title);
  }

  stopMetadataTimer() {
    if (this.metadataTimer) {
      clearInterval(this.metadataTimer);
      this.metadataTimer = null;
    }
  }

  // Called on every player state change: start the metadata timer for the
  // station that began playing, stop it when playback moves elsewhere.
  onPushState(state) {
    if (!state || !state.uri || state.status !== 'play') {
      this.stopMetadataTimer();
      this.playingStationId = null;
      return;
    }
    const station = this.radioStations.find((item) => item.stream === state.uri);
    if (!station) {
      this.stopMetadataTimer();
      this.playingStationId = null;
      return;
    }
    if (station.id === this.playingStationId) {
      return;
    }
    this.playingStationId = station.id;
    this.lastMetadata = '';
    this.startMetadataTimer(station);
  }

  // Fetches the metadata of a station and pushes the new state to Volumio.
  updateMetadata(station) {
    const defer = libQ.defer();
    const self = this;
    Metadata.getMetadata(station.metadataId, station.metadataType)
      .then(function (data) {
        try {
          self.applyMetadata(station, data);
        } catch (err) {
          self.logger.error('radio_france: metadata error ' + err.message);
        }
        defer.resolve();
      })
      .catch(function (err) {
        self.logger.error('radio_france: metadata error ' + err.message);
        defer.resolve();
      });
    return defer.promise;
  }

  applyMetadata(station, data) {
    if (!data || (!data.artist && !data.title)) {
      return;
    }
    const current = station.id + '|' + data.artist + '|' + data.title + '|' + data.album + '|' + data.albumart;
    if (current === this.lastMetadata) {
      return;
    }
    this.lastMetadata = current;
    this.state = Object.assign({}, this.state, {
      status: 'play',
      service: this.serviceName,
      stream: true,
      trackType: 'webradio',
      title: data.title,
      artist: data.artist,
      album: data.album,
      // Keep the station logo when the service sends no cover.
      albumart: data.albumart || this.stationAlbumart(station),
      uri: station.stream,
      disableUiControls: true,
      duration: 0,
      seek: 0
    });
    this.commandRouter.servicePushState(this.state, this.serviceName);
  }

  // ---------------------------------------------------------------- Helpers

  // Loads the station definitions from radio_stations.json.
  loadRadioStations() {
    try {
      const data = fs.readJsonSync(this.file('radio_stations.json'));
      this.radioStations = Array.isArray(data) ? data : data.stations;
    } catch (e) {
      this.logger.error('radio_france: stations error ' + e.message);
      this.radioStations = [];
    }
    this.logger.info('radio_france: loaded ' + this.radioStations.length + ' stations');
  }

  // Returns the station logo filename, with a default when missing.
  getStationLogo(station) {
    const defaultLogo = 'radio-france-logo.png';
    if (!station || !station.logo) {
      return defaultLogo;
    }
    if (fs.existsSync(this.file('images/' + station.logo))) {
      return station.logo;
    }
    this.logger.info('radio_france: missing logo ' + station.logo);
    return defaultLogo;
  }

  stationAlbumart(station) {
    return '/albumart?sourceicon=music_service/radio_france/images/' + this.getStationLogo(station);
  }

  file(name) {
    return path.join(__dirname, name);
  }
};
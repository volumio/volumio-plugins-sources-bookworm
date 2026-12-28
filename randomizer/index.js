'use strict';

const path = require('path');
const libQ = require('kew');
const fs = require('fs-extra');
const PLUGIN_DIR = __dirname;

module.exports = Randomizer;

function Randomizer(context) {
  this.context = context;
  this.commandRouter = context.coreCommand;
  this.logger = context.logger;
  this.configManager = context.configManager;
  this.isGenerating = false;
  this.recentUris = new Set();
  this.i18nStrings = {};
  this.i18nStringsDefaults = {};
}

Randomizer.prototype.onVolumioStart = function () {
  const configFile = this.commandRouter.pluginManager.getConfigurationFile(this.context, 'config.json');
  this.config = new (require('/volumio/node_modules/v-conf'))();
  this.config.loadFile(configFile);
  return libQ.resolve();
};

Randomizer.prototype.onStart = function () {
  const defer = libQ.defer();
  this.loadI18nStrings();

  this.commandRouter.volumioAddToBrowseSources({
    name: this.getI18nString('RANDOMIZER') || 'Randomizer',
    uri: 'randomizer',
    plugin_type: 'user_interface',
    plugin_name: 'randomizer',
    albumart: '/albumart?sourceicon=user_interface/randomizer/assets/randomizer.png'
  });

  defer.resolve();
  return defer.promise;
};

Randomizer.prototype.onStop = function () {
  const defer = libQ.defer();
  this.isGenerating = false;
  this.commandRouter.volumioRemoveToBrowseSources(this.getI18nString('RANDOMIZER') || 'Randomizer');
  defer.resolve();
  return defer.promise;
};


Randomizer.prototype.getTargetTrackCount = function () {
  const raw = parseInt(this.config.get('tracks'), 10);
  return Number.isInteger(raw) && raw > 0 ? raw : 25;
};

Randomizer.prototype.shuffleArray = function (arr) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
};

Randomizer.prototype.normalizeTrackKey = function (entry) {
  let cleanUri = String(entry.uri || '').trim();
  try {
    cleanUri = decodeURIComponent(cleanUri);
  } catch (e) {
    // Keep raw URI if not percent-encoded
  }
  const title = String(entry.title || '').trim().toLowerCase();
  const artist = String(entry.artist || '').trim().toLowerCase();
  return {
    uriKey: cleanUri,
    metaKey: title ? (artist + '::' + title) : cleanUri
  };
};

Randomizer.prototype.browseMpdUri = function (uri) {
  return this.commandRouter.executeOnPlugin('music_service', 'mpd', 'handleBrowseUri', uri);
};

Randomizer.prototype.getFilterOptions = function () {
  const enabled = Boolean(this.config.get('enable_filters'));
  const parseList = (raw) => String(raw || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return {
    enabled,
    source: enabled ? String(this.config.get('source_filter') || 'all').toLowerCase() : 'all',
    includeGenres: enabled ? parseList(this.config.get('include_genres')) : [],
    excludeGenres: enabled ? parseList(this.config.get('exclude_genres')) : [],
    appendQueue: enabled ? Boolean(this.config.get('append_queue')) : false
  };
};

Randomizer.prototype.matchesSource = function (uri, source) {
  if (!source || source === 'all') return true;
  let clean = String(uri || '');
  try { clean = decodeURIComponent(clean); } catch (e) {}
  clean = clean.toUpperCase();
  if (source === 'usb') return clean.includes('USB/') || clean.includes('/MNT/USB');
  if (source === 'nas') return clean.includes('NAS/') || clean.includes('/MNT/NAS');
  if (source === 'internal') return clean.includes('INTERNAL/') || clean.includes('/DATA/INTERNAL');
  return true;
};

Randomizer.prototype.isExcludedItem = function (item, excludeList) {
  if (!excludeList.length || !item) return false;
  const haystack = [item.genre, item.album, item.title, item.artist, item.uri].map((v) => String(v || '').toLowerCase()).join(' ');
  return excludeList.some((kw) => haystack.includes(kw));
};

Randomizer.prototype.albumKey = function (item) {
  if (!item) return '';
  const title = String(item.title || item.album || '').trim().toLowerCase();
  const artist = String(item.artist || '').trim().toLowerCase();
  return artist ? artist + '::' + title : title;
};

Randomizer.prototype.fetchExcludedAlbumKeys = function (excludeList) {
  const self = this;
  const excluded = new Set();
  if (!excludeList || !excludeList.length) return libQ.resolve(excluded);
  return this.browseMpdUri('genres://').then((gData) => {
    const genres = (gData?.navigation?.lists?.[0]?.items || []).filter((g) => g && g.title && excludeList.some((ex) => g.title.toLowerCase().includes(ex)));
    let chain = libQ.resolve();
    genres.forEach((g) => {
      chain = chain.then(() => self.browseMpdUri(g.uri).then((gd) => {
        const lists = gd?.navigation?.lists || [];
        lists.forEach((lst) => (lst.items || []).forEach((alb) => {
          const k = self.albumKey(alb);
          if (k) excluded.add(k);
        }));
      }).fail(() => {}));
    });
    return chain.then(() => excluded);
  }).fail(() => excluded);
};

Randomizer.prototype.matchesIncludeKeyword = function (item, includeList) {
  if (!includeList.length || !item) return false;
  const haystack = [item.genre, item.album, item.title, item.artist, item.uri].map((v) => String(v || '').toLowerCase()).join(' ');
  return includeList.some((kw) => haystack.includes(kw));
};

Randomizer.prototype.fetchCandidateAlbums = function (opts) {
  const self = this;
  return this.fetchExcludedAlbumKeys(opts.enabled ? opts.excludeGenres : []).then((excludedKeys) => {
    const filterList = (items) => (Array.isArray(items) ? items : []).filter((a) => {
      if (!a || !a.uri) return false;
      const k = self.albumKey(a);
      if (k && excludedKeys.has(k)) return false;
      return self.matchesSource(a.uri, opts.source) && !self.isExcludedItem(a, opts.excludeGenres);
    });
    if (!opts.enabled || !opts.includeGenres.length) {
      return self.browseMpdUri('albums://').then((d) => filterList(d?.navigation?.lists?.[0]?.items));
    }
    const seen = new Set();
    const collected = [];
    const addUnique = (alb) => {
      const k = self.albumKey(alb) || alb.uri;
      if (!seen.has(k)) { seen.add(k); collected.push(alb); }
    };
    const byGenre = self.browseMpdUri('genres://').then((gData) => {
      const genres = (gData?.navigation?.lists?.[0]?.items || []).filter((g) => g && g.title && opts.includeGenres.some((inc) => g.title.toLowerCase().includes(inc)));
      let chain = libQ.resolve();
      genres.forEach((g) => {
        chain = chain.then(() => self.browseMpdUri(g.uri).then((gd) => {
          (gd?.navigation?.lists || []).forEach((lst) => filterList(lst.items || []).forEach(addUnique));
        }).fail(() => {}));
      });
      return chain;
    }).fail(() => {});
    const byKeyword = self.browseMpdUri('albums://').then((d) => {
      filterList(d?.navigation?.lists?.[0]?.items).forEach((alb) => {
        if (self.matchesIncludeKeyword(alb, opts.includeGenres)) addUnique(alb);
      });
    }).fail(() => {});
    return byGenre.then(() => byKeyword).then(() => collected);
  });
};

Randomizer.prototype.enqueueAndPlayItems = function (items, appendQueue) {
  const self = this;
  if (!appendQueue) {
    this.commandRouter.volumioClearQueue();
    return this.commandRouter.addQueueItems(items).then(() => self.commandRouter.volumioPlay(0));
  }
  const startIdx = Array.isArray(this.commandRouter.volumioGetQueue?.()) ? this.commandRouter.volumioGetQueue().length : 0;
  return this.commandRouter.addQueueItems(items).then(() => self.commandRouter.volumioPlay(startIdx));
};
Randomizer.prototype.randomTracks = function () {
  const self = this;
  const defer = libQ.defer();

  if (this.isGenerating) {
    defer.resolve();
    return defer.promise;
  }

  this.isGenerating = true;
  const targetTracks = this.getTargetTrackCount();
  const opts = this.getFilterOptions();
  const pickedUris = new Set();
  const pickedMeta = new Set();
  const tracksToQueue = [];

  this.fetchCandidateAlbums(opts)
    .then(function (albums) {

      if (!Array.isArray(albums) || albums.length === 0) {
        self.commandRouter.pushToastMessage('error', self.getI18nString('ERROR_NO_LIBRARY_FOUND_TITLE'), opts.enabled ? self.getI18nString('ERROR_NO_FILTER_MATCH_MESSAGE') : self.getI18nString('ERROR_NO_TRACKS_LIBRARY_MESSAGE'));
        self.isGenerating = false;
        defer.resolve();
        return;
      }

      let shuffledAlbums = self.shuffleArray(albums);
      let albumIndex = 0;
      let addedInCurrentPass = 0;

      function finishQueueing() {
        if (tracksToQueue.length > 0) {
          self.enqueueAndPlayItems(tracksToQueue, opts.appendQueue)
            .then(function () {
              self.isGenerating = false;
              defer.resolve();
            })
            .fail(function (err) {
              self.logger.error('Randomizer addQueueItems error: ' + err);
              self.isGenerating = false;
              defer.reject(err);
            });
        } else {
          self.isGenerating = false;
          defer.resolve();
        }
      }

      function checkNextAlbum() {
        if (!self.isGenerating || tracksToQueue.length >= targetTracks) {
          finishQueueing();
          return;
        }

        if (albumIndex >= shuffledAlbums.length) {
          if (addedInCurrentPass === 0) {
            finishQueueing();
            return;
          }
          shuffledAlbums = self.shuffleArray(albums);
          albumIndex = 0;
          addedInCurrentPass = 0;
        }

        const album = shuffledAlbums[albumIndex++];

        self.browseMpdUri(album.uri)
          .then(function (albumData) {
            const items = (albumData && albumData.navigation && albumData.navigation.lists && albumData.navigation.lists[0])
              ? albumData.navigation.lists[0].items
              : [];

            const uniqueSongs = [];
            for (let i = 0; i < items.length; i++) {
              const entry = items[i];
              if (!entry || entry.type !== 'song' || !entry.uri || !self.matchesSource(entry.uri, opts.source) || self.isExcludedItem(entry, opts.excludeGenres)) {
                continue;
              }
              const keys = self.normalizeTrackKey(entry);
              if (!pickedUris.has(keys.uriKey) && !pickedMeta.has(keys.metaKey)) {
                uniqueSongs.push({ entry: entry, keys: keys });
              }
            }

            if (uniqueSongs.length > 0) {
              const shuffledSongs = self.shuffleArray(uniqueSongs);
              shuffledSongs.sort(function (a, b) {
                const aRecent = self.recentUris.has(a.keys.uriKey) ? 1 : 0;
                const bRecent = self.recentUris.has(b.keys.uriKey) ? 1 : 0;
                return aRecent - bRecent;
              });

              const chosen = shuffledSongs[0];
              pickedUris.add(chosen.keys.uriKey);
              pickedMeta.add(chosen.keys.metaKey);
              addedInCurrentPass++;
              self.recentUris.add(chosen.keys.uriKey);
              if (self.recentUris.size > 500) {
                const oldest = self.recentUris.values().next().value;
                self.recentUris.delete(oldest);
              }
              tracksToQueue.push({
                uri: chosen.entry.uri,
                service: chosen.entry.service || 'mpd',
                name: chosen.entry.title,
                artist: chosen.entry.artist,
                album: chosen.entry.album,
                albumart: chosen.entry.albumart
              });
            }

            checkNextAlbum();
          })
          .fail(function (err) {
            self.logger.error('Randomizer failed to browse album: ' + err);
            checkNextAlbum();
          });
      }

      checkNextAlbum();
    })
    .fail(function (err) {
      self.logger.error('Randomizer failed to browse albums: ' + err);
      self.isGenerating = false;
      defer.reject(err);
    });

  return defer.promise;
};
Randomizer.prototype.trackToAlbum = function () {
  const self = this;
  const defer = libQ.defer();
  const data = this.commandRouter.volumioGetState();

  if (!data || !data.uri || data.uri.length === 0) {
    this.commandRouter.pushToastMessage('error', this.getI18nString('ERROR_QUEUE_EMPTY_TITLE'), this.getI18nString('ERROR_QUEUE_EMPTY_MESSAGE'));
    defer.resolve();
    return defer.promise;
  }

  if (data.service !== 'mpd') {
    const serv = this.getI18nString('ERROR_NOT_MPD_TITLE').concat(' ', data.service, '.');
    this.commandRouter.pushToastMessage('error', serv, this.getI18nString('ERROR_NOT_MPD_MESSAGE'));
    defer.resolve();
    return defer.promise;
  }

  const lastSlash = data.uri.lastIndexOf('/');
  if (lastSlash <= 0) {
    defer.resolve();
    return defer.promise;
  }

  const albumUri = data.uri.substring(0, lastSlash);
  this.commandRouter.volumioClearQueue();
  this.commandRouter.addQueueItems([{ uri: albumUri, service: 'mpd' }])
    .then(function () {
      self.commandRouter.volumioPlay(0);
      defer.resolve();
    })
    .fail(function (err) {
      self.logger.error('Randomizer trackToAlbum error: ' + err);
      defer.reject(err);
    });

  return defer.promise;
};

Randomizer.prototype.randomAlbum = function () {
  const self = this;
  const defer = libQ.defer();
  const opts = this.getFilterOptions();

  this.fetchCandidateAlbums(opts)
    .then(function (list) {
      if (!Array.isArray(list) || list.length === 0) {
        self.commandRouter.pushToastMessage('error', self.getI18nString('ERROR_NO_LIBRARY_FOUND_TITLE'), opts.enabled ? self.getI18nString('ERROR_NO_FILTER_MATCH_MESSAGE') : self.getI18nString('ERROR_NO_ALBUM_LIBRARY_MESSAGE'));
        defer.resolve();
        return;
      }

      const selected = list[Math.floor(Math.random() * list.length)];
      const tidyUri = selected.uri.replace(/%20/g, ' ');

      self.enqueueAndPlayItems([{ uri: tidyUri, service: selected.service || 'mpd' }], opts.appendQueue)
        .then(function () {
          defer.resolve();
        })
        .fail(function (err) {
          self.logger.error('Randomizer randomAlbum error: ' + err);
          defer.reject(err);
        });
    })
    .fail(function (err) {
      self.logger.error('Randomizer randomAlbum error: ' + err);
      defer.reject(err);
    });

  return defer.promise;
};

Randomizer.prototype.truePrevious = function () {
  const data = this.commandRouter.volumioGetState();
  if (data && typeof data.position === 'number' && data.position >= 1) {
    this.commandRouter.volumioPlay(data.position - 1);
  } else {
    this.commandRouter.pushToastMessage('error', this.getI18nString('ERROR_START_OF_QUEUE_TITLE'), this.getI18nString('ERROR_START_OF_QUEUE_MESSAGE'));
  }
  return libQ.resolve();
};

Randomizer.prototype.saveSettings = function (data) {
  const parsedTracks = parseInt(data.tracks, 10);
  if (!Number.isInteger(parsedTracks) || parsedTracks <= 0) {
    this.commandRouter.pushToastMessage('error', this.getI18nString('ERROR_NUMBER_PLEASE_TITLE'), this.getI18nString('ERROR_NUMBER_PLEASE_MESSAGE'));
    return libQ.resolve();
  }
  this.config.set('tracks', parsedTracks);
  return this.saveFilterSettings(data);
};


Randomizer.prototype.appendGenreCsv = function (configKey, data, toastKey) {
  const self = this;
  const raw = data && data.genre_picker && typeof data.genre_picker === 'object' ? data.genre_picker.value : data?.genre_picker;
  const chosen = String(raw || '').trim();
  if (!chosen) {
    this.commandRouter.pushToastMessage('warning', this.getI18nString('RANDOMIZER'), this.getI18nString('SELECT_GENRE_FIRST'));
    return libQ.resolve();
  }
  const existing = String(this.config.get(configKey) || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!existing.some((g) => g.toLowerCase() === chosen.toLowerCase())) {
    existing.push(chosen);
    this.config.set(configKey, existing.join(', '));
  }
  this.commandRouter.pushToastMessage('success', this.getI18nString(toastKey), chosen);
  return this.getUIConfig().then((uiconf) => {
    self.commandRouter.broadcastMessage('pushUiConfig', uiconf);
  });
};

Randomizer.prototype.addIncludeGenre = function (data) {
  return this.appendGenreCsv('include_genres', data, 'GENRE_ADDED_INCLUDE');
};

Randomizer.prototype.addExcludeGenre = function (data) {
  return this.appendGenreCsv('exclude_genres', data, 'GENRE_ADDED_EXCLUDE');
};

Randomizer.prototype.clearGenreLists = function () {
  const self = this;
  this.config.set('enable_filters', true);
  this.config.set('include_genres', '');
  this.config.set('exclude_genres', '');
  this.commandRouter.pushToastMessage('success', this.getI18nString('RANDOMIZER'), this.getI18nString('GENRE_LISTS_CLEARED'));
  return this.getUIConfig().then((uiconf) => {
    self.commandRouter.broadcastMessage('pushUiConfig', uiconf);
  });
};

Randomizer.prototype.saveFilterSettings = function (data) {
  const self = this;
  this.config.set('enable_filters', Boolean(data.enable_filters));
  const srcVal = data.source_filter && typeof data.source_filter === 'object' ? data.source_filter.value : data.source_filter;
  this.config.set('source_filter', String(srcVal || 'all'));
  this.config.set('append_queue', Boolean(data.append_queue));

  const mergeCsv = (rawCsv, extra) => {
    const list = String(rawCsv || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (extra && !list.some((g) => g.toLowerCase() === extra.toLowerCase())) list.push(extra);
    return list.join(', ');
  };

  const picked = String(data.genre_picker?.value ?? data.genre_picker ?? '').trim();
  const action = String(data.genre_action?.value ?? data.genre_action ?? 'none');

  if (picked && action === 'none') {
    this.commandRouter.pushToastMessage('warning', this.getI18nString('RANDOMIZER'), this.getI18nString('PICK_ACTION_REMINDER'));
    return libQ.resolve();
  }

  const inc = mergeCsv(data.include_genres, action === 'include' ? picked : '');
  const exc = mergeCsv(data.exclude_genres, action === 'exclude' ? picked : '');
  this.config.set('include_genres', inc);
  this.config.set('exclude_genres', exc);

  this.commandRouter.pushToastMessage('success', this.getI18nString('SUCCESS_TITLE'), this.getI18nString('SUCCESS_MESSAGE'));
  return this.getUIConfig().then((uiconf) => {
    self.commandRouter.broadcastMessage('pushUiConfig', uiconf);
  });
};

Randomizer.prototype.getUIConfig = function () {
  const defer = libQ.defer();
  const self = this;
  const langCode = this.commandRouter.sharedVars.get('language_code');

  this.commandRouter.i18nJson(
    path.join(PLUGIN_DIR, 'i18n', 'strings_' + langCode + '.json'),
    path.join(PLUGIN_DIR, 'i18n', 'strings_en.json'),
    path.join(PLUGIN_DIR, 'UIConfig.json')
  )
    .then(function (uiconf) {
      const c = uiconf.sections[0].content;
      const srcMap = { all: 'SOURCE_ALL', usb: 'SOURCE_USB', nas: 'SOURCE_NAS', internal: 'SOURCE_INTERNAL' };
      const savedSrc = String(self.config.get('source_filter') || 'all');
      c[0].value = self.getTargetTrackCount();
      c[4].value = Boolean(self.config.get('enable_filters'));
      c[5].value = { value: savedSrc, label: self.getI18nString(srcMap[savedSrc] || 'SOURCE_ALL') };
      c[7].value = { value: 'none', label: self.getI18nString('GENRE_ACTION_NONE') };
      c[8].value = String(self.config.get('include_genres') || '');
      c[9].value = String(self.config.get('exclude_genres') || '');
      c[11].value = Boolean(self.config.get('append_queue'));

      self.browseMpdUri('genres://')
        .then(function (gData) {
          const items = gData?.navigation?.lists?.[0]?.items || [];
          const noneOpt = { value: '', label: self.getI18nString('GENRE_PICKER_NONE') };
          const genreOpts = items
            .filter((g) => g && g.title)
            .map((g) => ({ value: String(g.title).trim(), label: String(g.title).trim() }))
            .sort((a, b) => a.label.localeCompare(b.label));
          c[6].options = [noneOpt].concat(genreOpts);
          c[6].value = noneOpt;
          defer.resolve(uiconf);
        })
        .fail(function () {
          defer.resolve(uiconf);
        });
    })
    .fail(function (err) {
      self.logger.error('Randomizer getUIConfig error: ' + err);
      defer.reject(err);
    });

  return defer.promise;
};

Randomizer.prototype.loadI18nStrings = function () {
  const languageCode = this.commandRouter.sharedVars.get('language_code');
  this.i18nStringsDefaults = fs.readJsonSync(path.join(PLUGIN_DIR, 'i18n', 'strings_en.json'));
  try {
    this.i18nStrings = fs.readJsonSync(path.join(PLUGIN_DIR, 'i18n', 'strings_' + languageCode + '.json'));
  } catch (e) {
    this.i18nStrings = this.i18nStringsDefaults;
  }
};





Randomizer.prototype.getI18nString = function (key) {
  return this.i18nStrings[key] !== undefined ? this.i18nStrings[key] : this.i18nStringsDefaults[key];
};

Randomizer.prototype.getConfigurationFiles = function () {
  return ['config.json'];
};

Randomizer.prototype.handleBrowseUri = function (uri) {
  switch (uri) {
    case 'randomizer':
      break;
    case 'randomizer/randomTracks':
      this.randomTracks();
      break;
    case 'randomizer/trackToAlbum':
      this.trackToAlbum();
      break;
    case 'randomizer/randomAlbum':
      this.randomAlbum();
      break;
    default:
      return libQ.reject('Unknown Randomizer URI: ' + uri);
  }

  const tracks = this.getTargetTrackCount();

  return libQ.resolve({
    navigation: {
      prev: { uri: '/' },
      lists: [
        {
          title: this.getI18nString('RANDOMIZER'),
          availableListViews: ['list', 'grid'],
          items: [
            {
              service: 'randomizer',
              type: 'item-no-menu',
              title: this.getI18nString('RANDOMTRACKS_LBL_COUNT').replace('()', tracks),
              uri: 'randomizer/randomTracks',
              albumart: '/albumart?sourceicon=user_interface/randomizer/assets/random_tracks.png'
            },
            {
              service: 'randomizer',
              type: 'item-no-menu',
              title: this.getI18nString('RANDOMALBUM_LBL'),
              uri: 'randomizer/randomAlbum',
              albumart: '/albumart?sourceicon=user_interface/randomizer/assets/random_album.png'
            },
            {
              service: 'randomizer',
              type: 'item-no-menu',
              title: this.getI18nString('TRACKTOALBUM_LBL'),
              uri: 'randomizer/trackToAlbum',
              albumart: '/albumart?sourceicon=user_interface/randomizer/assets/track_to_album.png'
            }
          ]
        }
      ]
    }
  });
};
// Clears the queue (unless append mode is enabled), adds the selected items, and starts playback
Randomizer.prototype.enqueueAndPlayItems = function (items, appendQueue) {
  const self = this;
  if (!appendQueue) {
    this.commandRouter.volumioClearQueue();
    return this.commandRouter.addQueueItems(items).then(() => self.commandRouter.volumioPlay(0));
  }
  const startIdx = Array.isArray(this.commandRouter.volumioGetQueue?.()) ? this.commandRouter.volumioGetQueue().length : 0;
  return this.commandRouter.addQueueItems(items).then(() => self.commandRouter.volumioPlay(startIdx));
};

// Picks random tracks across candidate albums, avoids repeats, and queues them for playback
Randomizer.prototype.randomTracks = function () {
  const self = this;
  const defer = libQ.defer();

  // 1. Prevent overlapping runs if the user clicks Random Tracks twice quickly
  if (this.isGenerating) {
    defer.resolve();
    return defer.promise;
  }

  this.isGenerating = true;
  const targetTracks = this.getTargetTrackCount();
  const opts = this.getFilterOptions();
  const pickedUris = new Set();
  const pickedMeta = new Set();
  const tracksToQueue = [];

  // 2. Fetch all eligible albums matching the user's filter settings
  this.fetchCandidateAlbums(opts)
    .then(function (albums) {
      if (!Array.isArray(albums) || albums.length === 0) {
        self.commandRouter.pushToastMessage('error', self.getI18nString('ERROR_NO_LIBRARY_FOUND_TITLE'), opts.enabled ? self.getI18nString('ERROR_NO_FILTER_MATCH_MESSAGE') : self.getI18nString('ERROR_NO_TRACKS_LIBRARY_MESSAGE'));
        self.isGenerating = false;
        defer.resolve();
        return;
      }

      let shuffledAlbums = self.shuffleArray(albums);
      let albumIndex = 0;
      let addedInCurrentPass = 0;

      // Helper to add all collected tracks to the Volumio queue and start playing
      function finishQueueing() {
        if (tracksToQueue.length > 0) {
          self.enqueueAndPlayItems(tracksToQueue, opts.appendQueue)
            .then(function () {
              self.isGenerating = false;
              defer.resolve();
            })
            .fail(function (err) {
              self.logger.error('Randomizer addQueueItems error: ' + err);
              self.isGenerating = false;
              defer.reject(err);
            });
        } else {
          self.isGenerating = false;
          defer.resolve();
        }
      }

      // 3. Step through shuffled albums one by one, picking one unplayed track per album until target count is reached
      function checkNextAlbum() {
        if (!self.isGenerating || tracksToQueue.length >= targetTracks) {
          finishQueueing();
          return;
        }

        // Reshuffle and start another pass if we checked every album without hitting targetTracks
        if (albumIndex >= shuffledAlbums.length) {
          if (addedInCurrentPass === 0) {
            finishQueueing();
            return;
          }
          shuffledAlbums = self.shuffleArray(albums);
          albumIndex = 0;
          addedInCurrentPass = 0;
        }

        const album = shuffledAlbums[albumIndex++];

        self.browseMpdUri(album.uri)
          .then(function (albumData) {
            const items = (albumData && albumData.navigation && albumData.navigation.lists && albumData.navigation.lists[0])
              ? albumData.navigation.lists[0].items
              : [];

            // Filter album entries down to valid songs not already picked in this batch
            const uniqueSongs = [];
            for (let i = 0; i < items.length; i++) {
              const entry = items[i];
              if (!entry || entry.type !== 'song' || !entry.uri || !self.matchesSource(entry.uri, opts.source) || self.isExcludedItem(entry, opts.excludeGenres)) {
                continue;
              }
              const keys = self.normalizeTrackKey(entry);
              if (!pickedUris.has(keys.uriKey) && !pickedMeta.has(keys.metaKey)) {
                uniqueSongs.push({ entry: entry, keys: keys });
              }
            }

            // Prefer songs that haven't been played recently (tracked in recentUris up to 500 tracks)
            if (uniqueSongs.length > 0) {
              const shuffledSongs = self.shuffleArray(uniqueSongs);
              shuffledSongs.sort(function (a, b) {
                const aRecent = self.recentUris.has(a.keys.uriKey) ? 1 : 0;
                const bRecent = self.recentUris.has(b.keys.uriKey) ? 1 : 0;
                return aRecent - bRecent;
              });

              const chosen = shuffledSongs[0];
              pickedUris.add(chosen.keys.uriKey);
              pickedMeta.add(chosen.keys.metaKey);
              addedInCurrentPass++;
              self.recentUris.add(chosen.keys.uriKey);
              if (self.recentUris.size > 500) {
                const oldest = self.recentUris.values().next().value;
                self.recentUris.delete(oldest);
              }
              tracksToQueue.push({
                uri: chosen.entry.uri,
                service: chosen.entry.service || 'mpd',
                name: chosen.entry.title,
                artist: chosen.entry.artist,
                album: chosen.entry.album,
                albumart: chosen.entry.albumart
              });
            }

            checkNextAlbum();
          })
          .fail(function (err) {
            self.logger.error('Randomizer failed to browse album: ' + err);
            checkNextAlbum();
          });
      }

      checkNextAlbum();
    })
    .fail(function (err) {
      self.logger.error('Randomizer failed to browse albums: ' + err);
      self.isGenerating = false;
      defer.reject(err);
    });

  return defer.promise;
};

// Replaces the queue with the full album containing the currently playing MPD track
Randomizer.prototype.trackToAlbum = function () {
  const self = this;
  const defer = libQ.defer();
  const data = this.commandRouter.volumioGetState();

  // 1. Verify a track is currently loaded and comes from the local MPD service
  if (!data || !data.uri || data.uri.length === 0) {
    this.commandRouter.pushToastMessage('error', this.getI18nString('ERROR_QUEUE_EMPTY_TITLE'), this.getI18nString('ERROR_QUEUE_EMPTY_MESSAGE'));
    defer.resolve();
    return defer.promise;
  }

  if (data.service !== 'mpd') {
    const serv = this.getI18nString('ERROR_NOT_MPD_TITLE').concat(' ', data.service, '.');
    this.commandRouter.pushToastMessage('error', serv, this.getI18nString('ERROR_NOT_MPD_MESSAGE'));
    defer.resolve();
    return defer.promise;
  }

  // 2. Strip the filename off the track URI to get its parent album folder URI and play it
  const lastSlash = data.uri.lastIndexOf('/');
  if (lastSlash <= 0) {
    defer.resolve();
    return defer.promise;
  }

  const albumUri = data.uri.substring(0, lastSlash);
  this.commandRouter.volumioClearQueue();
  this.commandRouter.addQueueItems([{ uri: albumUri, service: 'mpd' }])
    .then(function () {
      self.commandRouter.volumioPlay(0);
      defer.resolve();
    })
    .fail(function (err) {
      self.logger.error('Randomizer trackToAlbum error: ' + err);
      defer.reject(err);
    });

  return defer.promise;
};

// Picks one random album from the filtered candidate list and queues it for playback
Randomizer.prototype.randomAlbum = function () {
  const self = this;
  const defer = libQ.defer();
  const opts = this.getFilterOptions();

  this.fetchCandidateAlbums(opts)
    .then(function (list) {
      if (!Array.isArray(list) || list.length === 0) {
        self.commandRouter.pushToastMessage('error', self.getI18nString('ERROR_NO_LIBRARY_FOUND_TITLE'), opts.enabled ? self.getI18nString('ERROR_NO_FILTER_MATCH_MESSAGE') : self.getI18nString('ERROR_NO_ALBUM_LIBRARY_MESSAGE'));
        defer.resolve();
        return;
      }

      const selected = list[Math.floor(Math.random() * list.length)];
      const tidyUri = selected.uri.replace(/%20/g, ' ');

      self.enqueueAndPlayItems([{ uri: tidyUri, service: selected.service || 'mpd' }], opts.appendQueue)
        .then(function () {
          defer.resolve();
        })
        .fail(function (err) {
          self.logger.error('Randomizer randomAlbum error: ' + err);
          defer.reject(err);
        });
    })
    .fail(function (err) {
      self.logger.error('Randomizer randomAlbum error: ' + err);
      defer.reject(err);
    });

  return defer.promise;
};

// Jumps back one position in the current Volumio queue (or warns if already at track 0)
Randomizer.prototype.truePrevious = function () {
  const data = this.commandRouter.volumioGetState();
  if (data && typeof data.position === 'number' && data.position >= 1) {
    this.commandRouter.volumioPlay(data.position - 1);
  } else {
    this.commandRouter.pushToastMessage('error', this.getI18nString('ERROR_START_OF_QUEUE_TITLE'), this.getI18nString('ERROR_START_OF_QUEUE_MESSAGE'));
  }
  return libQ.resolve();
};

// Validates and saves the track count setting, then saves all filter settings
Randomizer.prototype.saveSettings = function (data) {
  const parsedTracks = parseInt(data.tracks, 10);
  if (!Number.isInteger(parsedTracks) || parsedTracks <= 0) {
    this.commandRouter.pushToastMessage('error', this.getI18nString('ERROR_NUMBER_PLEASE_TITLE'), this.getI18nString('ERROR_NUMBER_PLEASE_MESSAGE'));
    return libQ.resolve();
  }
  this.config.set('tracks', parsedTracks);
  return this.saveFilterSettings(data);
};
// Appends the genre selected in the dropdown to either include_genres or exclude_genres and refreshes the UI
Randomizer.prototype.appendGenreCsv = function (configKey, data, toastKey) {
  const self = this;
  const raw = data && data.genre_picker && typeof data.genre_picker === 'object' ? data.genre_picker.value : data?.genre_picker;
  const chosen = String(raw || '').trim();
  if (!chosen) {
    this.commandRouter.pushToastMessage('warning', this.getI18nString('RANDOMIZER'), this.getI18nString('SELECT_GENRE_FIRST'));
    return libQ.resolve();
  }
  const existing = String(this.config.get(configKey) || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!existing.some((g) => g.toLowerCase() === chosen.toLowerCase())) {
    existing.push(chosen);
    this.config.set(configKey, existing.join(', '));
  }
  this.commandRouter.pushToastMessage('success', this.getI18nString(toastKey), chosen);
  return this.getUIConfig().then((uiconf) => {
    self.commandRouter.broadcastMessage('pushUiConfig', uiconf);
  });
};

// Button handler: adds the picked genre to the Include Genres list
Randomizer.prototype.addIncludeGenre = function (data) {
  return this.appendGenreCsv('include_genres', data, 'GENRE_ADDED_INCLUDE');
};

// Button handler: adds the picked genre to the Exclude Genres list
Randomizer.prototype.addExcludeGenre = function (data) {
  return this.appendGenreCsv('exclude_genres', data, 'GENRE_ADDED_EXCLUDE');
};

// Button handler: clears both the Include and Exclude genre lists and refreshes the settings UI
Randomizer.prototype.clearGenreLists = function () {
  const self = this;
  this.config.set('enable_filters', true);
  this.config.set('include_genres', '');
  this.config.set('exclude_genres', '');
  this.commandRouter.pushToastMessage('success', this.getI18nString('RANDOMIZER'), this.getI18nString('GENRE_LISTS_CLEARED'));
  return this.getUIConfig().then((uiconf) => {
    self.commandRouter.broadcastMessage('pushUiConfig', uiconf);
  });
};

// Saves filter toggles, storage source, queue append mode, and any newly selected genre action
Randomizer.prototype.saveFilterSettings = function (data) {
  const self = this;
  this.config.set('enable_filters', Boolean(data.enable_filters));
  const srcVal = data.source_filter && typeof data.source_filter === 'object' ? data.source_filter.value : data.source_filter;
  this.config.set('source_filter', String(srcVal || 'all'));
  this.config.set('append_queue', Boolean(data.append_queue));

  const mergeCsv = (rawCsv, extra) => {
    const list = String(rawCsv || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (extra && !list.some((g) => g.toLowerCase() === extra.toLowerCase())) list.push(extra);
    return list.join(', ');
  };

  const picked = String(data.genre_picker?.value ?? data.genre_picker ?? '').trim();
  const action = String(data.genre_action?.value ?? data.genre_action ?? 'none');

  // Warn the user if they picked a genre from the dropdown but forgot to choose Include or Exclude
  if (picked && action === 'none') {
    this.commandRouter.pushToastMessage('warning', this.getI18nString('RANDOMIZER'), this.getI18nString('PICK_ACTION_REMINDER'));
    return libQ.resolve();
  }

  const inc = mergeCsv(data.include_genres, action === 'include' ? picked : '');
  const exc = mergeCsv(data.exclude_genres, action === 'exclude' ? picked : '');
  this.config.set('include_genres', inc);
  this.config.set('exclude_genres', exc);

  this.commandRouter.pushToastMessage('success', this.getI18nString('SUCCESS_TITLE'), this.getI18nString('SUCCESS_MESSAGE'));
  return this.getUIConfig().then((uiconf) => {
    self.commandRouter.broadcastMessage('pushUiConfig', uiconf);
  });
};

// Builds the plugin's settings page, populates saved values, and fills the genre dropdown from MPD
Randomizer.prototype.getUIConfig = function () {
  const defer = libQ.defer();
  const self = this;
  const langCode = this.commandRouter.sharedVars.get('language_code');

  // 1. Load UIConfig.json with translated strings and populate saved settings
  this.commandRouter.i18nJson(
    path.join(PLUGIN_DIR, 'i18n', 'strings_' + langCode + '.json'),
    path.join(PLUGIN_DIR, 'i18n', 'strings_en.json'),
    path.join(PLUGIN_DIR, 'UIConfig.json')
  )
    .then(function (uiconf) {
      const c = uiconf.sections[0].content;
      const srcMap = { all: 'SOURCE_ALL', usb: 'SOURCE_USB', nas: 'SOURCE_NAS', internal: 'SOURCE_INTERNAL' };
      const savedSrc = String(self.config.get('source_filter') || 'all');
      c[0].value = self.getTargetTrackCount();
      c[4].value = Boolean(self.config.get('enable_filters'));
      c[5].value = { value: savedSrc, label: self.getI18nString(srcMap[savedSrc] || 'SOURCE_ALL') };
      c[7].value = { value: 'none', label: self.getI18nString('GENRE_ACTION_NONE') };
      c[8].value = String(self.config.get('include_genres') || '');
      c[9].value = String(self.config.get('exclude_genres') || '');
      c[11].value = Boolean(self.config.get('append_queue'));

      // 2. Query MPD for all available library genres to populate the genre picker dropdown
      self.browseMpdUri('genres://')
        .then(function (gData) {
          const items = gData?.navigation?.lists?.[0]?.items || [];
          const noneOpt = { value: '', label: self.getI18nString('GENRE_PICKER_NONE') };
          const genreOpts = items
            .filter((g) => g && g.title)
            .map((g) => ({ value: String(g.title).trim(), label: String(g.title).trim() }))
            .sort((a, b) => a.label.localeCompare(b.label));
          c[6].options = [noneOpt].concat(genreOpts);
          c[6].value = noneOpt;
          defer.resolve(uiconf);
        })
        .fail(function () {
          defer.resolve(uiconf);
        });
    })
    .fail(function (err) {
      self.logger.error('Randomizer getUIConfig error: ' + err);
      defer.reject(err);
    });

  return defer.promise;
};

// Loads English translation strings and overlays the user's active Volumio language if available
Randomizer.prototype.loadI18nStrings = function () {
  const languageCode = this.commandRouter.sharedVars.get('language_code');
  this.i18nStringsDefaults = fs.readJsonSync(path.join(PLUGIN_DIR, 'i18n', 'strings_en.json'));
  try {
    this.i18nStrings = fs.readJsonSync(path.join(PLUGIN_DIR, 'i18n', 'strings_' + languageCode + '.json'));
  } catch (e) {
    this.i18nStrings = this.i18nStringsDefaults;
  }
};

// Looks up a translated UI string by key, falling back to English if missing
Randomizer.prototype.getI18nString = function (key) {
  return this.i18nStrings[key] !== undefined ? this.i18nStrings[key] : this.i18nStringsDefaults[key];
};

// Tells Volumio which configuration file(s) this plugin uses
Randomizer.prototype.getConfigurationFiles = function () {
  return ['config.json'];
};

// Handles Browse menu clicks (runs the selected action and displays the 3 Randomizer menu options)
Randomizer.prototype.handleBrowseUri = function (uri) {
  // 1. Trigger the corresponding playback action when a sub-item is clicked
  switch (uri) {
    case 'randomizer':
      break;
    case 'randomizer/randomTracks':
      this.randomTracks();
      break;
    case 'randomizer/trackToAlbum':
      this.trackToAlbum();
      break;
    case 'randomizer/randomAlbum':
      this.randomAlbum();
      break;
    default:
      return libQ.reject('Unknown Randomizer URI: ' + uri);
  }

  const tracks = this.getTargetTrackCount();

  // 2. Return the 3 clickable Randomizer menu items (Random Tracks, Random Album, Track to Album)
  return libQ.resolve({
    navigation: {
      prev: { uri: '/' },
      lists: [
        {
          title: this.getI18nString('RANDOMIZER'),
          availableListViews: ['list', 'grid'],
          items: [
            {
              service: 'randomizer',
              type: 'item-no-menu',
              title: this.getI18nString('RANDOMTRACKS_LBL_COUNT').replace('()', tracks),
              uri: 'randomizer/randomTracks',
              albumart: '/albumart?sourceicon=user_interface/randomizer/assets/random_tracks.png'
            },
            {
              service: 'randomizer',
              type: 'item-no-menu',
              title: this.getI18nString('RANDOMALBUM_LBL'),
              uri: 'randomizer/randomAlbum',
              albumart: '/albumart?sourceicon=user_interface/randomizer/assets/random_album.png'
            },
            {
              service: 'randomizer',
              type: 'item-no-menu',
              title: this.getI18nString('TRACKTOALBUM_LBL'),
              uri: 'randomizer/trackToAlbum',
              albumart: '/albumart?sourceicon=user_interface/randomizer/assets/track_to_album.png'
            }
          ]
        }
      ]
    }
  });
};

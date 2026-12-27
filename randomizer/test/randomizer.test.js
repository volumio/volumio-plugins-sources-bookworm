'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const libQ = require('kew');
const Randomizer = require('../index');

function createMockPlugin() {
  const browseSources = [];
  const toasts = [];
  const queuedItems = [];
  let cleared = 0;
  let playedIndex = null;
  const configStore = { tracks: 3 };

  const context = {
    pluginPath: path.resolve(__dirname, '..'),
    logger: { info() {}, error() {}, warn() {} },
    configManager: {},
    coreCommand: {
      pluginManager: { getConfigurationFile: () => '' },
      sharedVars: { get: () => 'en' },
      pushToastMessage: (type, title, msg) => toasts.push({ type, title, msg }),
      volumioAddToBrowseSources: (src) => browseSources.push(src),
      volumioRemoveToBrowseSources: (name) => {
        const idx = browseSources.findIndex((s) => s.name === name);
        if (idx >= 0) browseSources.splice(idx, 1);
      },
      volumioGetState: () => ({
        service: 'mpd',
        uri: 'music-library/Artist/Album/track01.flac',
        position: 1
      }),
      volumioClearQueue: () => {
        cleared++;
        queuedItems.length = 0;
      },
      addQueueItems: (items) => {
        queuedItems.push(...items);
        return libQ.resolve();
      },
      volumioPlay: (idx) => {
        playedIndex = idx;
      },
      executeOnPlugin: (type, name, method, uri) => {
        if (uri === 'albums://') {
          return libQ.resolve({
            navigation: {
              lists: [{
                items: [
                  { type: 'folder', uri: 'albums://Album1' },
                  { type: 'folder', uri: 'albums://Album2' }
                ]
              }]
            }
          });
        }
        if (uri === 'albums://Album1') {
          return libQ.resolve({
            navigation: {
              lists: [{
                items: [
                  { type: 'song', uri: 'music-library/Album1/song1.flac', title: 'Song 1', artist: 'Artist 1' },
                  { type: 'song', uri: 'music-library/Album1/song2.flac', title: 'Song 2', artist: 'Artist 1' }
                ]
              }]
            }
          });
        }
        return libQ.resolve({
          navigation: {
            lists: [{
              items: [
                { type: 'song', uri: 'music-library/Album2/song3.flac', title: 'Song 3', artist: 'Artist 2' }
              ]
            }]
          }
        });
      },
      i18nJson: () => ({ then: (cb) => { cb({ sections: [{ content: [{}] }] }); return { fail() {} }; } })
    }
  };

  const plugin = new Randomizer(context);
  plugin.config = {
    get: (k) => configStore[k],
    set: (k, v) => { configStore[k] = v; }
  };

  return { plugin, browseSources, queuedItems, getCleared: () => cleared, getPlayedIndex: () => playedIndex };
}

test('onStart registers browse source and onStop removes it', async () => {
  const { plugin, browseSources } = createMockPlugin();
  await new Promise((res) => plugin.onStart().then(res));
  assert.equal(browseSources.length, 1);

  await new Promise((res) => plugin.onStop().then(res));
  assert.equal(browseSources.length, 0);
});

test('randomTracks queues unique tracks without duplicates', async () => {
  const { plugin, queuedItems, getCleared, getPlayedIndex } = createMockPlugin();
  await new Promise((res) => plugin.onStart().then(res));
  await new Promise((res) => plugin.randomTracks().then(res));

  assert.equal(getCleared(), 1);
  assert.equal(queuedItems.length, 3);
  assert.equal(new Set(queuedItems.map((i) => i.uri)).size, 3);
  assert.equal(getPlayedIndex(), 0);
});

test('trackToAlbum queues parent album folder for mpd track', async () => {
  const { plugin, queuedItems, getPlayedIndex } = createMockPlugin();
  await new Promise((res) => plugin.onStart().then(res));
  await new Promise((res) => plugin.trackToAlbum().then(res));

  assert.equal(queuedItems.length, 1);
  assert.equal(queuedItems[0].uri, 'music-library/Artist/Album');
  assert.equal(getPlayedIndex(), 0);
});

'use strict';

// Browse, play and search as Volumio calls them: `npm test`.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Plugin = require('..');
const stations = require('../radio_stations.json');
const { fakeVolumio, isKew } = require('./volumio');

const started = () => {
  const volumio = fakeVolumio();
  const plugin = new Plugin(volumio.context);
  plugin.onVolumioStart();
  plugin.onStart();
  return { plugin, volumio };
};

test('the root lists the three categories, each opening its stations', async () => {
  const { plugin } = started();
  const root = plugin.handleBrowseUri('music_service/radio_france');
  assert.ok(isKew(root));
  const categories = (await root).navigation.lists[0].items;
  assert.deepEqual(categories.map((c) => c.uri), [
    'music_service/radio_france/category/national',
    'music_service/radio_france/category/france-musique',
    'music_service/radio_france/category/ici'
  ]);

  const national = stations.filter((s) => s.metadataType === 'national');
  const page = await plugin.handleBrowseUri(categories[0].uri);
  const items = page.navigation.lists[0].items;
  assert.equal(items.length, national.length);
  assert.deepEqual(items.map((i) => i.uri), national.map((s) => 'music_service/radio_france/track/' + s.id));
});

test('a station page plays its stream through MPD', async () => {
  const { plugin } = started();
  const station = stations[0];
  const [played, ...rest] = await plugin.explodeUri('music_service/radio_france/track/' + station.id);
  assert.deepEqual(rest, []);
  // service 'mpd' hands the stream URL to MPD, which handles pause, stop and seek.
  assert.equal(played.service, 'mpd');
  assert.equal(played.uri, station.stream);
  assert.equal(played.title, station.title);
});

test('an unknown URI is rejected', async () => {
  const { plugin } = started();
  // assert.rejects takes native Promises only: the async function wraps the kew one.
  await assert.rejects(async () => plugin.handleBrowseUri('music_service/radio_france/nowhere'));
  await assert.rejects(async () => plugin.handleBrowseUri('music_service/radio_france/category/nowhere'));
  await assert.rejects(async () => plugin.handleBrowseUri('music_service/radio_france/track/nowhere'));
  await assert.rejects(async () => plugin.explodeUri('music_service/radio_france/track/nowhere'));
});

test('search finds by title without accents, and resolves null when nothing matches', async () => {
  const { plugin } = started();
  const found = await plugin.search({ value: 'ICI BEARN' });
  assert.equal(found.items.length, 1);
  assert.equal(found.items[0].uri, 'music_service/radio_france/track/' + stations.find((s) => s.id === 'ici-bearn-bigorre').id);

  assert.equal(await plugin.search({ value: 'no such station' }), null);
  assert.equal(await plugin.search({}), null);
});

test('the metadata timer starts when a station plays and stops when it leaves', async () => {
  const { plugin, volumio } = started();
  const station = stations.find((s) => s.metadataId !== undefined && s.metadataId !== null);
  volumio.pushState({ status: 'play', uri: station.stream });
  assert.ok(plugin.metadataTimer, 'timer started');
  plugin.stopMetadataTimer();
  assert.equal(plugin.metadataTimer, null);

  // A stream that is not a Radio France station leaves no timer behind.
  volumio.pushState({ status: 'play', uri: 'https://example.com/other.mp3' });
  assert.equal(plugin.metadataTimer, null);
});
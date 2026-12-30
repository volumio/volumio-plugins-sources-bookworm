'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const Plugin = require('..');
const { fakeVolumio, isKew } = require('./volumio');

const stations = require('../radio_stations.json');

const FRANCE_INTER = stations.find((s) => s.id === 'france-inter');
const countByType = (type) => stations.filter((s) => s.metadataType === type).length;

// Build a plugin instance wired to the fake Volumio, run the lifecycle
// up to onStart, and return both so tests can assert on recorded calls.
function setup(options = {}) {
  const fake = fakeVolumio(options);
  const plugin = new Plugin(fake.context);
  return { plugin, fake };
}

async function started(options = {}) {
  const fake = fakeVolumio(options);
  const plugin = new Plugin(fake.context);
  await plugin.onVolumioStart(fake.context);
  await plugin.onStart();
  return { plugin, fake };
}

test('getConfigurationFiles returns the plain config list', () => {
  const { plugin } = setup();
  assert.deepStrictEqual(plugin.getConfigurationFiles(), ['config.json']);
});

test('lifecycle methods return kew promises', async () => {
  const { plugin, fake } = setup();
  const p = plugin.onVolumioStart(fake.context);
  assert.ok(isKew(p), 'onVolumioStart must return a kew promise');
  await p;
  assert.ok(isKew(plugin.onStart()), 'onStart must return a kew promise');
  await plugin.onStart();
  assert.ok(isKew(plugin.getUIConfig()), 'getUIConfig must return a kew promise');
  assert.ok(isKew(plugin.updateConfig({ apiDelay: '7' })), 'updateConfig must return a kew promise');
  assert.ok(isKew(plugin.onRestart()), 'onRestart must return a kew promise');
  await plugin.onRestart();
  assert.ok(isKew(plugin.onStop()), 'onStop must return a kew promise');
  await plugin.onStop();
  assert.ok(isKew(plugin.onRemove()), 'onRemove must return a kew promise');
  await plugin.onRemove();
});

test('onStart registers the Radio France browse source', async () => {
  const { plugin, fake } = setup();
  await plugin.onVolumioStart(fake.context);
  await plugin.onStart();
  assert.strictEqual(fake.browseSources.length, 1);
  assert.deepStrictEqual(fake.browseSources[0], {
    name: 'Radio France',
    uri: 'france-radio',
    plugin_type: 'music_service',
    plugin_name: 'radio_france',
    albumart: '/albumart?sourceicon=music_service/radio_france/images/radio-france-logo.png',
  });
  await plugin.onStop();
  assert.strictEqual(fake.browseSources.length, 0);
});

test('root browse lists the three categories', async () => {
  const { plugin } = await started();
  for (const uri of ['', 'france-radio', 'france-radio/']) {
    const nav = await plugin.handleBrowseUri(uri);
    const list = nav.navigation.lists[0];
    assert.deepStrictEqual(list.availableListViews, ['grid', 'list']);
    assert.strictEqual(list.items.length, 3);
    assert.deepStrictEqual(
      list.items.map((i) => i.uri),
      [
        'france-radio/category/national',
        'france-radio/category/france-musique',
        'france-radio/category/ici',
      ]
    );
    for (const item of list.items) {
      assert.strictEqual(item.type, 'item-no-menu');
      assert.strictEqual(item.service, 'radio_france');
    }
  }
});

test('category browse lists stations with the category title', async () => {
  const { plugin } = await started();
  const cases = [
    ['france-radio/category/national', 'Radios nationales', countByType('national')],
    ['france-radio/category/france-musique', 'France Musique', countByType('webradio')],
    ['france-radio/category/ici', 'ICI', countByType('ici')],
  ];
  for (const [uri, title, expected] of cases) {
    const nav = await plugin.handleBrowseUri(uri);
    const list = nav.navigation.lists[0];
    assert.strictEqual(list.title, title);
    assert.deepStrictEqual(list.availableListViews, ['list']);
    assert.strictEqual(list.items.length, expected);
    for (const item of list.items) {
      assert.strictEqual(item.type, 'mywebradio');
      assert.strictEqual(item.icon, 'fa fa-music');
      assert.ok(item.uri.startsWith('france-radio/'));
    }
  }
});

test('unknown category resolves an empty list', async () => {
  const { plugin } = await started();
  const nav = await plugin.handleBrowseUri('france-radio/category/nope');
  assert.deepStrictEqual(nav.navigation.lists[0].items, []);
});

test('station browse returns the stream item', async () => {
  const { plugin } = await started();
  const nav = await plugin.handleBrowseUri('france-radio/france-inter');
  const item = nav.navigation.lists[0].items[0];
  assert.strictEqual(item.title, 'France Inter');
  assert.strictEqual(item.name, 'France Inter');
  assert.strictEqual(item.uri, FRANCE_INTER.stream);
  assert.strictEqual(item.type, 'mywebradio');
});

test('unknown station browse resolves an empty list', async () => {
  const { plugin } = await started();
  const nav = await plugin.handleBrowseUri('france-radio/does-not-exist');
  assert.deepStrictEqual(nav.navigation.lists[0].items, []);
});

test('unknown browse uri resolves an empty navigation', async () => {
  const { plugin } = await started();
  const nav = await plugin.handleBrowseUri('some-other-plugin');
  assert.deepStrictEqual(nav.navigation.lists[0].items, []);
});

test('explodeUri returns a track for a known station', async () => {
  const { plugin } = await started();
  const tracks = await plugin.explodeUri('france-radio/france-inter');
  assert.strictEqual(tracks.length, 1);
  assert.strictEqual(tracks[0].service, 'radio_france');
  assert.strictEqual(tracks[0].type, 'track');
  assert.strictEqual(tracks[0].trackType, 'webradio');
  assert.strictEqual(tracks[0].uri, FRANCE_INTER.stream);
  assert.strictEqual(tracks[0].stationId, 'france-inter');
});

test('explodeUri resolves an empty list for an unknown station', async () => {
  const { plugin } = await started();
  assert.deepStrictEqual(await plugin.explodeUri('france-radio/nope'), []);
});

test('search matches station titles, accent-insensitive', async () => {
  const { plugin } = await started();
  assert.deepStrictEqual(await plugin.search({ value: '' }), []);
  assert.deepStrictEqual(await plugin.search({ value: 'xyzzy' }), []);
  const result = await plugin.search({ value: 'bearn' });
  assert.strictEqual(result.title, 'Radio France');
  assert.strictEqual(result.icon, 'fa fa-music');
  assert.deepStrictEqual(result.availableListViews, ['list']);
  assert.strictEqual(result.items.length, 1);
  assert.strictEqual(result.items[0].title, 'ICI Béarn Bigorre');
  assert.ok(result.items.every((i) => i.type === 'mywebradio'));
});

test('getUIConfig fills the apiDelay value from config', async () => {
  const { plugin, fake } = setup();
  await plugin.onVolumioStart(fake.context);
  const uiconf = await plugin.getUIConfig();
  assert.strictEqual(uiconf.sections[0].content[0].id, 'apiDelay');
  assert.strictEqual(uiconf.sections[0].content[0].value, '5');
});

test('clearAddPlayTrack drives MPD and pushes state', async () => {
  // Avoid live network calls from the metadata timer.
  const metadata = require('../metadata');
  const original = metadata.getMetadata;
  metadata.getMetadata = async () => ({ title: '', artist: '', album: '', label: '', albumart: '' });
  let plugin;
  let fake;
  try {
    ({ plugin, fake } = await started());
    const result = await plugin.clearAddPlayTrack({ uri: FRANCE_INTER.stream });
    assert.strictEqual(result, true);
    assert.deepStrictEqual(
      fake.mpdCommands.map((c) => c.cmd),
      ['stop', 'clear', `add "${FRANCE_INTER.stream}"`, 'play']
    );
    assert.strictEqual(fake.pushedStates.length, 1);
    const { state, service } = fake.pushedStates[0];
    assert.strictEqual(service, 'radio_france');
    assert.strictEqual(state.status, 'play');
    assert.strictEqual(state.uri, FRANCE_INTER.stream);
    assert.strictEqual(state.title, 'France Inter');
    assert.strictEqual(state.streaming, true);
    assert.strictEqual(state.disableUiControls, true);
    assert.strictEqual(fake.stateMachine.currentService, 'radio_france');
  } finally {
    metadata.getMetadata = original;
    // Release the metadata interval so the test process can exit.
    await plugin.onStop();
  }
});

test('clearAddPlayTrack rejects when MPD is unavailable', async () => {
  const { plugin, fake } = await started({ noMpd: true });
  await assert.rejects(
    async () => plugin.clearAddPlayTrack({ uri: FRANCE_INTER.stream }),
    /MPD plugin unavailable/
  );
});
'use strict';

// Browse, play and search as Volumio calls them, against a fake NTS: `npm test`.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Plugin = require('..');
const { fakeVolumio, isKew } = require('./volumio');
const { fakeNts } = require('./nts');

const ROOT = 'music_service/nts_radio';

const started = (options) => {
  const nts = fakeNts(options);
  const volumio = fakeVolumio();
  const plugin = new Plugin(volumio.context);
  plugin.onVolumioStart();
  plugin.onStart();
  return { plugin, volumio, nts };
};

test('the plugin is in Browse while it runs, and asks NTS nothing at start', () => {
  const { plugin, volumio, nts } = started();
  assert.deepEqual(volumio.browseSources.map((s) => s.uri), [ROOT]);
  assert.equal(nts.requests.length, 0);
  plugin.onStop();
  assert.deepEqual(volumio.browseSources, []);
});

test('the source in Browse shows the NTS logo that ships with the plugin', () => {
  const { volumio } = started();
  const icon = volumio.browseSources[0].albumart;
  assert.equal(icon, '/albumart?sourceicon=music_service/nts_radio/icon.png');
  assert.ok(require('fs').existsSync(require('path').join(__dirname, '..', 'icon.png')), 'icon.png is missing from the plugin folder');
});

test('Browse shows both live channels with the show on air, and the mixtapes', async () => {
  const { plugin } = started();
  const browse = plugin.handleBrowseUri(ROOT);
  assert.ok(isKew(browse));
  const [live, mixtapes] = (await browse).navigation.lists;
  assert.deepEqual(live.items.map((i) => [i.title, i.artist]), [['NTS 1', 'Trevor Jackson'], ['NTS 2', 'Jonny Mons']]);
  assert.equal(live.items[0].albumart, 'https://media2.ntslive.co.uk/resize/800x800/one.jpeg');
  // The mixtape without an https stream is left out.
  assert.deepEqual(mixtapes.items.map((i) => i.title), ['Poolside', 'Slow Focus']);
  assert.equal(mixtapes.items[1].icon, 'fa fa-microphone');
});

test('a live channel plays its NTS stream through MPD', async () => {
  const { plugin } = started();
  const tracks = await plugin.explodeUri(`${ROOT}/live/2`);
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].service, 'mpd');
  assert.equal(tracks[0].uri, 'https://stream-relay-geo.ntslive.net/stream2');
  assert.equal(tracks[0].title, 'Jonny Mons');
});

test('a mixtape plays its own stream, also from Favourites after a restart', async () => {
  const { plugin } = started();
  const explode = plugin.explodeUri(`${ROOT}/mixtape/poolside`);
  assert.ok(isKew(explode));
  const [track] = await explode;
  assert.equal(track.uri, 'https://stream-mixtape-geo.ntslive.net/mixtape4');
  assert.equal(track.title, 'Poolside');
});

test('an unknown URI is rejected', async () => {
  const { plugin } = started();
  await assert.rejects(async () => plugin.handleBrowseUri(`${ROOT}/nowhere`));
  await assert.rejects(async () => plugin.explodeUri(`${ROOT}/mixtape/nowhere`));
  await assert.rejects(async () => plugin.explodeUri(`${ROOT}/live/3`));
});

test('every request to NTS has a time limit, and answers are kept for a while', async () => {
  const { plugin, nts } = started();
  await plugin.handleBrowseUri(ROOT);
  await plugin.handleBrowseUri(ROOT);
  await plugin.explodeUri(`${ROOT}/mixtape/poolside`);
  assert.equal(nts.requests.length, 2);
  for (const r of nts.requests) assert.ok(r.options.signal instanceof AbortSignal);
});

test('when NTS cannot be reached, the live channels still show and play, with a warning', async () => {
  const { plugin, volumio } = started({ down: true });
  const lists = (await plugin.handleBrowseUri(ROOT)).navigation.lists;
  assert.equal(lists.length, 1);
  assert.deepEqual(lists[0].items.map((i) => i.title), ['NTS 1', 'NTS 2']);
  assert.equal(volumio.toasts[0].type, 'error');
  const [track] = await plugin.explodeUri(`${ROOT}/live/1`);
  assert.equal(track.uri, 'https://stream-relay-geo.ntslive.net/stream');
  assert.equal(track.title, 'NTS 1');
  await assert.rejects(async () => plugin.explodeUri(`${ROOT}/mixtape/poolside`));
});

test('when NTS goes down later, the last answer is used', async () => {
  const { plugin, nts } = started();
  await plugin.handleBrowseUri(ROOT);
  nts.goDown();
  plugin.cache.mixtapes.at = 0; // as if the hour had passed
  const [track] = await plugin.explodeUri(`${ROOT}/mixtape/poolside`);
  assert.equal(track.uri, 'https://stream-mixtape-geo.ntslive.net/mixtape4');
});

test('search finds mixtapes, channels and the shows on air', async () => {
  const { plugin } = started();
  const search = plugin.search({ value: 'AMBIENT' });
  assert.ok(isKew(search));
  assert.deepEqual((await search).items.map((i) => i.title), ['Slow Focus']);
  assert.deepEqual((await plugin.search({ value: 'trevor' })).items.map((i) => i.title), ['NTS 1']);
  assert.deepEqual((await plugin.search({ value: 'nts 2' })).items.map((i) => i.title), ['NTS 2']);
  assert.equal(await plugin.search({ value: 'no such thing' }), null);
  assert.equal(await plugin.search({}), null);
});

test('search resolves null, never rejects, when NTS cannot be reached', async () => {
  const { plugin } = started({ down: true });
  assert.equal(await plugin.search({ value: 'poolside' }), null);
});

'use strict';

// Browse, play and search as Volumio calls them, against a fake archive.org: `npm test`.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Plugin = require('..');
const { fakeVolumio, isKew } = require('./volumio');
const { fakeArchive } = require('./archive');
const strings = require('../i18n/strings_en.json');

const ROOT = 'music_service/internet_archive';
const SHOW = 'gd1977-05-08.sbd.flac16';

const started = (options) => {
  const archive = fakeArchive(options);
  const volumio = fakeVolumio();
  const plugin = new Plugin(volumio.context);
  plugin.onVolumioStart();
  plugin.onStart();
  return { plugin, volumio, archive };
};
const items = (page, list = 0) => page.navigation.lists[list].items;

test('the plugin is in Browse while it runs, and starting asks nothing of archive.org', () => {
  const { plugin, volumio, archive } = started();
  assert.deepEqual(volumio.browseSources.map((s) => s.uri), [ROOT]);
  assert.match(volumio.browseSources[0].albumart, /sourceicon=music_service\/internet_archive\/icon\.png$/);
  assert.equal(archive.requests.length, 0);
  plugin.onStop();
  assert.deepEqual(volumio.browseSources, []);
});

test('the first page shows the shelves, with the Live Music Archive first', async () => {
  const { plugin, archive } = started();
  const page = plugin.handleBrowseUri(ROOT);
  assert.ok(isKew(page));
  const shelves = items(await page);
  assert.deepEqual(shelves.map((s) => s.title), [strings.LIVE_MUSIC_ARCHIVE, strings.GREAT_78, strings.NETLABELS, strings.OLD_TIME_RADIO, strings.AUDIOBOOKS]);
  assert.equal(shelves[0].uri, `${ROOT}/lma`);
  assert.equal(shelves[1].uri, `${ROOT}/collection/georgeblood`);
  assert.ok(shelves.every((s) => s.type === 'folder' && s.uri.startsWith(ROOT)));
  assert.equal(archive.requests.length, 0);
});

test('the Live Music Archive lists artists, with a next page when there are more', async () => {
  const { plugin } = started();
  const artists = items(await plugin.handleBrowseUri(`${ROOT}/lma`));
  assert.deepEqual(artists.slice(0, 2).map((a) => a.uri), [`${ROOT}/artist/GratefulDead`, `${ROOT}/artist/SmallBand`]);
  assert.equal(artists.at(-1).title, strings.NEXT_PAGE);
  assert.equal(artists.at(-1).uri, `${ROOT}/lma/2`);
  assert.equal((await plugin.handleBrowseUri(`${ROOT}/lma/2`)).navigation.prev.uri, `${ROOT}/lma/1`);
});

test('an artist with few shows lists them; one with many lists the years', async () => {
  const { plugin } = started();
  const small = await plugin.handleBrowseUri(`${ROOT}/artist/SmallBand`);
  assert.deepEqual(items(small).map((s) => s.uri), [`${ROOT}/artist/SmallBand/item/sb2020-01-01`, `${ROOT}/artist/SmallBand/item/sb2019-01-01`]);
  assert.equal(items(small)[0].artist, 'Small Band');
  assert.equal(items(small)[0].album, '2020-01-01');

  const years = items(await plugin.handleBrowseUri(`${ROOT}/artist/GratefulDead`));
  assert.equal(years.length, 1995 - 1965 + 1);
  assert.deepEqual([years[0].title, years.at(-1).title], ['1995', '1965']);

  const shows = await plugin.handleBrowseUri(`${ROOT}/artist/GratefulDead/year/1977`);
  assert.equal(items(shows)[0].uri, `${ROOT}/artist/GratefulDead/year/1977/item/${SHOW}`);
  assert.equal(shows.navigation.prev.uri, `${ROOT}/artist/GratefulDead`);
});

test('a collection lists its sub-collections and its recordings, with a next page', async () => {
  const { plugin } = started();
  const page = await plugin.handleBrowseUri(`${ROOT}/collection/georgeblood`);
  assert.equal(page.navigation.lists[0].title, strings.COLLECTIONS);
  assert.equal(items(page, 0)[0].uri, `${ROOT}/collection/georgeblood-jazz`);
  assert.equal(page.navigation.lists[1].title, strings.RECORDINGS);
  assert.equal(items(page, 1)[0].uri, `${ROOT}/collection/georgeblood/item/78_some-song`);
  assert.equal(items(page, 1).at(-1).uri, `${ROOT}/collection/georgeblood/2`);

  const second = await plugin.handleBrowseUri(`${ROOT}/collection/georgeblood/2`);
  assert.equal(second.navigation.lists.length, 1);
  assert.equal(second.navigation.prev.uri, `${ROOT}/collection/georgeblood`);
});

test('a recording lists its FLAC tracks in order, and Back returns where the user came from', async () => {
  const { plugin } = started();
  const from = `${ROOT}/artist/GratefulDead/year/1977`;
  const page = await plugin.handleBrowseUri(`${from}/item/${SHOW}`);
  assert.equal(page.navigation.prev.uri, from);
  const tracks = items(page);
  assert.deepEqual(tracks.map((t) => t.title), ['New Minglewood Blues', 'Jack Straw']);
  assert.deepEqual(tracks.map((t) => t.duration), [312, 312]);
  assert.ok(tracks.every((t) => t.type === 'song' && t.artist === 'Grateful Dead'));
});

test('with lossless off, the MP3s are listed instead', async () => {
  const { plugin } = started();
  plugin.saveSettings({ browse_name: '', lossless: false });
  const page = await plugin.handleBrowseUri(`${ROOT}/item/${SHOW}`);
  assert.ok(items(page).every((t) => t.uri.endsWith('.mp3')));
});

test('a recording plays all its tracks through MPD, and a track plays itself', async () => {
  const { plugin } = started();
  const all = await plugin.explodeUri(`${ROOT}/artist/GratefulDead/item/${SHOW}`);
  assert.equal(all.length, 2);
  assert.ok(all.every((t) => t.service === 'mpd' && t.type === 'track'));
  assert.equal(all[0].uri, `https://archive.org/download/${SHOW}/gd77-05-08%20d1t01.flac`);
  assert.equal(all[0].albumart, `https://archive.org/services/img/${SHOW}`);

  const tracks = items(await plugin.handleBrowseUri(`${ROOT}/item/${SHOW}`));
  const [one, ...rest] = await plugin.explodeUri(tracks[1].uri);
  assert.deepEqual(rest, []);
  assert.equal(one.title, 'Jack Straw');
  assert.equal(one.uri, `https://archive.org/download/${SHOW}/gd77-05-08%20d1t02.flac`);
});

test('unknown URIs, bad identifiers and items with no audio are rejected', async () => {
  const { plugin } = started();
  // assert.rejects takes native Promises only: the async function wraps the kew one.
  await assert.rejects(async () => plugin.handleBrowseUri(`${ROOT}/nowhere`));
  await assert.rejects(async () => plugin.handleBrowseUri(`${ROOT}/artist/bad id`));
  await assert.rejects(async () => plugin.handleBrowseUri(`${ROOT}/artist/x/year/abc`));
  await assert.rejects(async () => plugin.handleBrowseUri(`${ROOT}/lma/0`));
  await assert.rejects(async () => plugin.explodeUri(`${ROOT}/somewhere`));
  await assert.rejects(async () => plugin.explodeUri(`${ROOT}/item/only-text`));
  await assert.rejects(async () => plugin.explodeUri(`${ROOT}/item/no-such-item`));
});

test('when archive.org cannot be reached, Browse fails with a message and Play fails', async () => {
  const { plugin, volumio } = started({ down: true });
  await assert.rejects(async () => plugin.handleBrowseUri(`${ROOT}/lma`));
  assert.deepEqual(volumio.toasts.at(-1), { type: 'error', title: strings.PLUGIN_NAME, message: strings.UNREACHABLE });
  await assert.rejects(async () => plugin.explodeUri(`${ROOT}/item/${SHOW}`));
});

test('every request has a time limit, and pages already seen are not asked again', async () => {
  const { plugin, archive } = started();
  await plugin.handleBrowseUri(`${ROOT}/lma`);
  await plugin.handleBrowseUri(`${ROOT}/lma`);
  assert.equal(archive.requests.length, 1);
  assert.ok(archive.requests.every((r) => r.options.signal instanceof AbortSignal));
  plugin.onStop();
  plugin.onStart();
  await plugin.handleBrowseUri(`${ROOT}/lma`);
  assert.equal(archive.requests.length, 2);
});

test('search finds artists and recordings, and resolves null when nothing matches', async () => {
  const { plugin } = started();
  const result = plugin.search({ value: 'dead' });
  assert.ok(isKew(result));
  const list = await result;
  assert.deepEqual(list.items.map((i) => i.uri), [`${ROOT}/artist/GratefulDead`, `${ROOT}/item/${SHOW}`]);
  assert.equal(await plugin.search({ value: 'nothing like it' }), null);
  assert.equal(await plugin.search({ value: '  ' }), null);
  assert.equal(await plugin.search({}), null);
});

test('search keeps query syntax out of what it sends', async () => {
  const { plugin, archive } = started();
  await plugin.search({ value: 'dead AND title:(x) OR "y"*' });
  for (const q of archive.queries()) {
    const typed = q.slice(q.indexOf('(') + 1, q.indexOf(')'));
    assert.equal(typed, 'dead and title x or y');
  }
});

test('search never rejects, even with archive.org down', async () => {
  const { plugin } = started({ down: true });
  assert.equal(await plugin.search({ value: 'dead' }), null);
});

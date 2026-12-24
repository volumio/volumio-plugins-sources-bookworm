'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { makeContext, TMP } = require('./volumio');

const Plugin = require('../index.js');
const I = Plugin._internals;

function newPlugin() {
  const ctx = makeContext();
  const p = new Plugin(ctx);
  p.config.set('web_port', 0);                       // let the OS pick a free port
  p.playlistDir = fs.mkdtempSync(path.join(TMP, 'playlists-'));
  return { p, ctx, cr: ctx.coreCommand };
}

function track(artist, album, n) {
  return { file: 'USB/' + artist + '/' + album + '/' + n + '.flac', title: 'T' + n, artist, album, seconds: 200,
    year: 1985, artistKey: artist.toLowerCase(), albumKey: artist.toLowerCase() + '|' + album.toLowerCase(),
    songKey: artist.toLowerCase() + '|t' + n };
}

const RULES = I.normalizeRules({ track_count: 50 });

test('lifecycle methods return kew promises, not native ones', async () => {
  const { p } = newPlugin();
  for (const name of ['onVolumioStart', 'onStart', 'onStop']) {
    const r = p[name]();
    assert.ok(r && typeof r.then === 'function' && typeof r.fail === 'function', name + ' must return a kew promise');
    assert.ok(!(r instanceof Promise), name + ' must not return a native Promise');
  }
});

test('getConfigurationFiles lists config.json', () => {
  const { p } = newPlugin();
  assert.deepStrictEqual(p.getConfigurationFiles(), ['config.json']);
});

test('onStart serves the builder page and onStop closes the server', async () => {
  const { p } = newPlugin();
  p.onStart();
  const srv = p.server;
  try {
  await new Promise((r) => (srv.listening ? r() : srv.once('listening', r)));
  const port = srv.address().port;
  const body = await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/', agent: false }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, data }));
    }).on('error', reject);
  });
  assert.strictEqual(body.status, 200);
  assert.ok(/<html/i.test(body.data));
  } finally {
    p.onStop();
  }
  assert.strictEqual(p.server, null);
  await new Promise((r) => (srv.listening ? srv.once('close', r) : r()));
});

test('stopping right after starting never leaves a server listening', async () => {
  const { p } = newPlugin();
  p.onStart();
  const srv = p.server;
  p.onStop();
  await new Promise((r) => setTimeout(r, 100));
  assert.strictEqual(srv.listening, false);
});

test('rules are cleaned: ranges, swapped years, genre lists', () => {
  const r = I.normalizeRules({ year_from: '1989', year_to: '1980', track_count: '5000', genres: 'Rock, Pop, Rock' });
  assert.strictEqual(r.year_from, 1980);
  assert.strictEqual(r.year_to, 1989);
  assert.strictEqual(r.track_count, 1000);
  assert.deepStrictEqual(r.genres, ['Rock', 'Pop']);
});

test('genre filters are escaped and genre matching handles multi-genre tags', () => {
  assert.strictEqual(I.buildFilter("Rock'n'Roll", false), "(Genre == 'Rock\\'n\\'Roll')");
  assert.strictEqual(I.buildFilter(null), "(file contains '/')");
  assert.ok(I.genreMatches('Rock; Pop', 'pop', false));
  assert.ok(!I.genreMatches('Hip Hop', 'pop', false));
  assert.ok(I.genreMatches('Progressive Rock', 'rock', true));
});

test('selectTracks respects the caps per artist and per album', () => {
  const tracks = [];
  for (let i = 0; i < 20; i++) tracks.push(track('A', 'Album' + (i % 5), i));
  for (let i = 0; i < 20; i++) tracks.push(track('B', 'Other' + (i % 5), 100 + i));
  const rules = I.normalizeRules({ track_count: 50, max_per_artist: 3, max_per_album: 2, max_albums_per_artist: 2 });
  const out = I.selectTracks(tracks, rules);
  const perArtist = {};
  out.forEach((t) => { perArtist[t.artistKey] = (perArtist[t.artistKey] || 0) + 1; });
  assert.ok(out.length <= 6);
  Object.values(perArtist).forEach((n) => assert.ok(n <= 3));
});

test('spreadArtists avoids the same artist twice in a row when it can', () => {
  const tracks = [];
  for (let i = 0; i < 4; i++) tracks.push(track('A', 'X', i));
  for (let i = 0; i < 4; i++) tracks.push(track('B', 'Y', 10 + i));
  const out = I.spreadArtists(tracks);
  for (let i = 1; i < out.length; i++) assert.notStrictEqual(out[i].artistKey, out[i - 1].artistKey);
});

test('a new name that exists gets a number; replace keeps the name', () => {
  const { p } = newPlugin();
  const t = [track('A', 'X', 1)];
  assert.strictEqual(p.savePlaylist(t, 'Mix', false, 1).name, 'Mix');
  const second = p.savePlaylist(t, 'Mix', false, 1);
  assert.strictEqual(second.name, 'Mix (2)');
  assert.strictEqual(second.renamed, true);
  const third = p.savePlaylist(t, 'Mix', true, 1);
  assert.strictEqual(third.name, 'Mix');
  assert.strictEqual(third.replaced, true);
  assert.deepStrictEqual(p.listPlaylists(), ['Mix', 'Mix (2)']);
});

test('a saved playlist is a JSON list of mpd items with Volumio album art', () => {
  const { p } = newPlugin();
  p.savePlaylist([track('A', 'X', 1)], 'Mix', false, 1);
  const items = JSON.parse(fs.readFileSync(path.join(p.playlistDir, 'Mix'), 'utf8'));
  assert.strictEqual(items.length, 1);
  assert.strictEqual(items[0].service, 'mpd');
  assert.strictEqual(items[0].uri, 'USB/A/X/1.flac');
  assert.ok(items[0].albumart.indexOf('/albumart?web=A/X/extralarge') === 0);
});

test('playlist names cannot contain path separators', () => {
  const { p } = newPlugin();
  assert.strictEqual(p.safeName('../../etc/passwd'), '..-..-etc-passwd');
  assert.strictEqual(p.safeName('   '), 'Smart Playlist');
});

test('saveConfig rejects a bad port and keeps the old one', () => {
  const { p, cr } = newPlugin();
  p.config.set('web_port', 3410);
  p.saveConfig({ web_port: '80' });
  assert.strictEqual(p.config.get('web_port'), 3410);
  assert.strictEqual(cr.calls.toasts[0].type, 'error');
});

test('toasts use the translated plugin name', () => {
  const { p, cr } = newPlugin();
  p.toast('info', 'hello');
  assert.strictEqual(cr.calls.toasts[0].title, 'Smart Playlist');
});

test('the settings page shows the builder address as plain text too', async () => {
  const { p } = newPlugin();
  p.config.set('web_port', 3410);
  const ui = await p.getUIConfig();
  const web = ui.sections.filter((s) => s.id === 'section_web')[0];
  assert.ok(/http:\/\/[^ ]+:3410/.test(web.description), web.description);
});

test('every language file has the same keys as English', () => {
  const dir = path.join(__dirname, '..', 'i18n');
  const en = Object.keys(JSON.parse(fs.readFileSync(path.join(dir, 'strings_en.json'), 'utf8'))).sort();
  for (const f of fs.readdirSync(dir)) {
    const keys = Object.keys(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))).sort();
    assert.deepStrictEqual(keys, en, f);
  }
});

/* ---------- Browse source ---------- */

const ROOT = 'music_service/smart_playlist';
const THREE = [track('A', 'X', 1), track('B', 'Y', 2), track('C', 'Z', 3)];

function withBuilder(p) {   // no MPD in the tests: the builder returns three fixed tracks
  p.buildList = async () => ({ tracks: THREE.slice(), stats: { tracks: 3, artists: 3, albums: 3, candidates: 3 },
    fetched: 3, recent: { left: 0, used: 0 } });
  return p;
}

function isKew(r) { return r && typeof r.then === 'function' && typeof r.fail === 'function' && !(r instanceof Promise); }

function allUris(page) {
  const out = [];
  page.navigation.lists.forEach((l) => l.items.forEach((i) => out.push(i.uri)));
  return out;
}

test('onStart adds the Browse source and onStop removes it again', () => {
  const { p, cr } = newPlugin();
  p.onStart();
  try {
    assert.strictEqual(cr.calls.sources.length, 1);
    const src = cr.calls.sources[0];
    assert.strictEqual(src.name, 'Smart Playlist');
    assert.strictEqual(src.uri, ROOT);
    assert.strictEqual(src.plugin_type, 'music_service');
    assert.strictEqual(src.plugin_name, 'smart_playlist');
  } finally {
    p.onStop();
  }
  assert.deepStrictEqual(cr.calls.removed, ['Smart Playlist']);
  p.onStop();                                          // a second stop removes nothing twice
  assert.strictEqual(cr.calls.removed.length, 1);
});

test('the Browse icon and the manifest match what the code uses', () => {
  const root = path.join(__dirname, '..');
  assert.ok(fs.existsSync(path.join(root, 'smart_playlist.png')));
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'volumio-plugin.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.strictEqual(manifest.type, 'music_service');
  assert.strictEqual(pkg.volumio_info.plugin_type, 'music_service');
  assert.strictEqual(manifest.version, pkg.version);
  assert.ok(manifest.permissions.indexOf('browse-source') >= 0);
  const ui = fs.readFileSync(path.join(root, 'UIConfig.json'), 'utf8');
  assert.ok(ui.indexOf('"endpoint": "music_service/smart_playlist"') > 0);
  assert.ok(ui.indexOf('miscellanea') < 0);
  assert.strictEqual(I.PLUGIN_ROUTE, '/plugin/music_service-smart_playlist');
});

test('browse addresses: parts are decoded, foreign addresses are refused', () => {
  assert.deepStrictEqual(I.browseParts(ROOT), []);
  assert.deepStrictEqual(I.browseParts(ROOT + '/'), []);
  assert.deepStrictEqual(I.browseParts(I.browseUri('playlist', 'Jazz / 80s', 2)), ['playlist', 'Jazz / 80s', '2']);
  assert.strictEqual(I.browseParts('music_service/other'), null);
  assert.strictEqual(I.browseParts('music_service/smart_playlist_evil/x'), null);
});

test('handleBrowseUri and explodeUri return kew promises', async () => {
  const { p } = newPlugin();
  assert.ok(isKew(p.handleBrowseUri(ROOT)));
  assert.ok(isKew(p.explodeUri(ROOT + '/new')));
  assert.ok(isKew(p.search('x')));
  assert.strictEqual(await p.search('x'), null);
  await p.handleBrowseUri(ROOT + '/nonsense').then(() => assert.fail('should reject'), () => {});
});

test('the entry page offers a new mix and lists only the smart playlists this plugin saved', async () => {
  const { p } = newPlugin();
  let page = await p.handleBrowseUri(ROOT);
  assert.strictEqual(page.navigation.lists[0].items[0].uri, ROOT + '/new');
  assert.strictEqual(page.navigation.lists[0].items[0].type, 'folder');
  assert.strictEqual(page.navigation.lists[1].items.length, 0);
  assert.strictEqual(page.navigation.lists[1].title, p.t('BR_EMPTY'));

  p.savePlaylist(THREE, 'Mix', false, 3);
  fs.writeFileSync(path.join(p.playlistDir, 'Somebody elses list'), '[]');     // made in Volumio, not by this plugin
  page = await p.handleBrowseUri(ROOT);
  const items = page.navigation.lists[1].items;
  assert.strictEqual(items.length, 1);
  assert.strictEqual(items[0].title, 'Mix');
  assert.strictEqual(items[0].type, 'playlist');
  assert.strictEqual(items[0].service, 'smart_playlist');
  assert.strictEqual(items[0].uri, ROOT + '/playlist/Mix');
  assert.strictEqual(items[0].artist, '3 tracks');
  allUris(page).forEach((u) => assert.ok(u === ROOT || u.indexOf(ROOT + '/') === 0, u));
});

test('a deleted playlist disappears from the list; old installs are filled from their history', () => {
  const { p } = newPlugin();
  p.savePlaylist(THREE, 'One', false, 3);
  p.savePlaylist(THREE, 'Two', false, 3);
  assert.deepStrictEqual(p.savedLists(), ['Two', 'One']);
  fs.unlinkSync(path.join(p.playlistDir, 'Two'));
  assert.deepStrictEqual(p.savedLists(), ['One']);

  const old = newPlugin().p;                           // no saved.json yet, but a history and a last result
  old.dataDir = () => fs.mkdtempSync(path.join(TMP, 'fresh-'));
  old.history = [{ name: 'Old A', files: [] }, { name: 'Old B', files: [] }, { name: 'Old A', files: [] }];
  old.last = { name: 'Old C' };
  old.loadSaved();
  assert.deepStrictEqual(old.saved, ['Old C', 'Old A', 'Old B']);
});

test('a new mix is shown, played as a whole or track by track, and saved only when asked', async () => {
  const { p, cr } = newPlugin();
  withBuilder(p);
  const page = await p.handleBrowseUri(ROOT + '/new');
  assert.strictEqual(p.listPlaylists().length, 0, 'opening a mix writes nothing');
  assert.strictEqual(p.history.length, 0, 'and does not count as a recent list');
  const [actions, tracks] = page.navigation.lists;
  assert.strictEqual(page.navigation.prev.uri, ROOT);
  assert.strictEqual(actions.items[0].type, 'song');                    // "Play all"
  assert.strictEqual(actions.items[1].type, 'folder');                  // "Save this mix"
  assert.strictEqual(tracks.items.length, 3);
  tracks.items.forEach((i) => { assert.strictEqual(i.type, 'song'); assert.strictEqual(i.service, 'smart_playlist'); });
  allUris(page).forEach((u) => assert.ok(u.indexOf(ROOT + '/mix/') === 0, u));

  const all = await p.explodeUri(actions.items[0].uri);
  assert.deepStrictEqual(all.map((t) => t.uri), THREE.map((t) => t.file));
  assert.strictEqual(all[0].service, 'mpd');
  assert.strictEqual(all[0].type, 'track');
  assert.strictEqual(all[0].trackType, 'flac');
  assert.strictEqual(all[0].duration, 200);
  assert.strictEqual(all[0].name, 'T1');
  assert.ok(all[0].albumart.indexOf('/albumart?web=A/X/extralarge') === 0);

  const second = await p.explodeUri(tracks.items[1].uri);
  assert.deepStrictEqual(second.map((t) => t.uri), [THREE[1].file]);

  const saved = await p.handleBrowseUri(actions.items[1].uri);          // save, and show the saved playlist
  assert.deepStrictEqual(p.listPlaylists(), ['Smart Playlist']);
  assert.strictEqual(saved.navigation.lists[1].items.length, 3);
  assert.strictEqual(cr.calls.toasts[cr.calls.toasts.length - 1].type, 'success');
  await p.handleBrowseUri(actions.items[1].uri);                        // opening it again saves nothing more
  assert.deepStrictEqual(p.listPlaylists(), ['Smart Playlist']);
  assert.strictEqual(p.history.length, 1);
  assert.deepStrictEqual(p.savedLists(), ['Smart Playlist']);
});

test('playing "New mix" from its menu builds and returns a fresh mix', async () => {
  const { p } = newPlugin();
  withBuilder(p);
  const items = await p.explodeUri(ROOT + '/new');
  assert.strictEqual(items.length, 3);
  assert.strictEqual(p.listPlaylists().length, 0);
});

test('a mix with no matching tracks shows a message instead of failing', async () => {
  const { p } = newPlugin();
  p.buildList = async () => ({ tracks: [], stats: { tracks: 0, artists: 0, albums: 0, candidates: 0 }, fetched: 0, recent: { left: 0, used: 0 } });
  const page = await p.handleBrowseUri(ROOT + '/new');
  assert.strictEqual(page.navigation.lists[0].title, p.t('BR_NO_TRACKS'));
  assert.deepStrictEqual(await p.explodeUri(ROOT + '/new'), []);
});

test('a saved playlist opens, plays as a whole and plays one track', async () => {
  const { p } = newPlugin();
  p.savePlaylist(THREE, 'Jazz / 80s', false, 3);
  const name = p.listPlaylists()[0];
  assert.strictEqual(name, 'Jazz - 80s');
  const page = await p.handleBrowseUri(I.browseUri('playlist', name));
  assert.strictEqual(page.navigation.lists[1].items.length, 3);
  assert.strictEqual(page.navigation.lists[1].items[2].uri, I.browseUri('playlist', name, 2));
  assert.strictEqual((await p.explodeUri(I.browseUri('playlist', name))).length, 3);
  const one = await p.explodeUri(I.browseUri('playlist', name, 2));
  assert.strictEqual(one.length, 1);
  assert.strictEqual(one[0].uri, THREE[2].file);
  assert.strictEqual(one[0].service, 'mpd');
});

test('expired mixes, missing playlists and bad numbers are refused, never guessed', async () => {
  const { p, cr } = newPlugin();
  p.savePlaylist(THREE, 'Mix', false, 3);
  for (const uri of [ROOT + '/mix/deadbeef', ROOT + '/mix/deadbeef/save', ROOT + '/mix/deadbeef/0',
    ROOT + '/playlist/Nope', I.browseUri('playlist', 'Mix', 7), I.browseUri('playlist', 'Mix', 'x'),
    I.browseUri('playlist', '../../etc/passwd'), 'music_service/other/new']) {
    await p.explodeUri(uri).then(() => assert.fail('explode should reject: ' + uri), () => {});
    if (uri.indexOf('/save') < 0) await p.handleBrowseUri(uri).then(() => assert.fail('browse should reject: ' + uri), () => {});
  }
  assert.ok(cr.calls.toasts.some((t) => t.msg === p.t('BR_GONE')));
});

test('an old mix is dropped once more than 30 are open', async () => {
  const { p } = newPlugin();
  withBuilder(p);
  const first = await p.newMix();
  for (let i = 0; i < 30; i++) await p.newMix();
  assert.strictEqual(Object.keys(p.mixes).length, 30);
  assert.strictEqual(p.mixes[first.id], undefined);
});

// SDK rules: no Volumio internals, only allowed command router calls, nothing replaced.
const ALLOWED = new Set(['pushToastMessage', 'sharedVars', 'volumiosetvolume', 'pluginManager', 'i18nJson',
  'executeOnPlugin', 'broadcastMessage', 'volumioAddToBrowseSources', 'volumioRemoveToBrowseSources',
  'volumioUpdateToBrowseSources', 'servicePushState', 'addDSPSignalPathElement', 'removeDSPSignalPathElement',
  'registerThirdPartyUI', 'rebuildALSAConfiguration', 'volumioGetState', 'addCallback']);

test('index.js only calls allowed commandRouter methods and never replaces one', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
  const used = new Set();
  src.replace(/\b(?:cr|this\.commandRouter|self\.commandRouter)\.([A-Za-z0-9]+)/g, (m, name) => used.add(name));
  for (const name of used) assert.ok(ALLOWED.has(name), 'not allowed: commandRouter.' + name);
  assert.ok(!/\b(?:cr|commandRouter)\s*(?:\.\w+|\[[^\]]+\])\s*=[^=]/.test(src));
  assert.ok(!/console\./.test(src));
});

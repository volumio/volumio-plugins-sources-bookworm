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

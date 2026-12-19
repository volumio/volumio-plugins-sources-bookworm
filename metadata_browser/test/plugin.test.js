'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { fakeMpd, installFakes } = require('./helpers');

const restore = installFakes();
const Controller = require('../index.js');
const b = require('../lib/browse');
test.after(restore);

const read = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'));

// A small library: composers, a label and an album, answered like MPD would.
function libraryHandler(log) {
  return (cmd) => {
    log.push(cmd);
    if (cmd === 'stats') return ['db_update: 100'];
    if (cmd === 'tagtypes') return ['tagtype: Artist', 'tagtype: Composer', 'tagtype: Label', 'tagtype: Date', 'tagtype: Genre'];
    if (cmd === 'list "Composer"') return ['Composer: The Composer', 'Composer: Bach', 'Composer: Dvořák'];
    if (cmd === 'list "Label"') return ['Label: ECM'];
    if (cmd === 'list "Date"') return ['Date: 1959-08-17', 'Date: 1971'];
    if (cmd === 'list "Genre"') return [];
    if (cmd.startsWith('list "Album"')) return ['AlbumArtist: Gould', 'Album: Goldberg Variations', 'AlbumArtist: ', 'Album: Loose Tracks'];
    if (cmd.startsWith('find')) {
      return [
        'file: INTERNAL/Gould/Goldberg/02 Var 1.flac', 'Title: Var 1', 'Artist: Gould', 'AlbumArtist: Gould', 'Album: Goldberg Variations', 'Track: 2', 'duration: 60.5',
        'file: INTERNAL/Gould/Goldberg/01 Aria.flac', 'Title: Aria', 'Artist: Gould', 'AlbumArtist: Gould', 'Album: Goldberg Variations', 'Track: 1', 'duration: 120',
      ];
    }
    return { ack: 'unknown command' };
  };
}

const running = [];
test.afterEach(() => {
  while (running.length) {
    const { plugin, mpd } = running.pop();
    if (plugin.library) plugin.library.close();
    mpd.close();
  }
});

async function started(handler) {
  const log = [];
  const mpd = await fakeMpd(handler(log));
  const calls = { added: [], removed: [], updated: [], toasts: [] };
  const router = {
    logger: null,
    sharedVars: { get: () => 'en' },
    pluginManager: { getConfigurationFile: (ctx, name) => path.join(__dirname, '..', name) },
    volumioAddToBrowseSources: (s) => calls.added.push(s),
    volumioRemoveToBrowseSources: (n) => calls.removed.push(n),
    volumioUpdateToBrowseSources: (n, s) => calls.updated.push([n, s]),
    pushToastMessage: (...a) => calls.toasts.push(a),
    i18nJson: (lang, en, ui) => Promise.resolve(JSON.parse(fs.readFileSync(ui, 'utf8'))),
  };
  const errors = [];
  const plugin = new Controller({ coreCommand: router, logger: { error: (m) => errors.push(m), info() {}, warn() {}, debug() {} } });
  await plugin.onVolumioStart();
  plugin.config.set('mpdPort', mpd.port);
  await plugin.onStart();
  running.push({ plugin, mpd });
  return { plugin, calls, log, errors, mpd };
}

test('manifest, config and settings page agree', () => {
  const manifest = read('volumio-plugin.json');
  assert.strictEqual(manifest.id, b.ID);
  assert.ok(manifest.permissions.includes('browse-source'));
  const config = read('config.json');
  const ui = read('UIConfig.json');
  const ids = ui.sections[0].content.map((c) => c.id);
  assert.deepStrictEqual(ui.sections[0].saveButton.data, ids);
  const strings = read('i18n/strings_en.json');
  for (const c of b.CANDIDATE_TAGS) {
    assert.ok(`tag_${c.tag}` in config, `config has tag_${c.tag}`);
    assert.ok(ids.includes(`tag_${c.tag}`), `settings page has tag_${c.tag}`);
    assert.ok(strings[`TAG_${c.tag}`], `strings has TAG_${c.tag}`);
  }
  for (const id of ids) assert.ok(id in config, `config has ${id}`);
  const label = (s) => s.replace('TRANSLATE.', '');
  for (const f of ui.sections[0].content) assert.ok(strings[label(f.label)], `string for ${f.id}`);
});

test('lifecycle: onStart adds one Browse entry, onStop removes it and closes MPD', async () => {
  const { plugin, calls, mpd } = await started(libraryHandler);
  assert.strictEqual(calls.added.length, 1);
  assert.strictEqual(calls.added[0].uri, b.ROOT);
  assert.strictEqual(calls.added[0].plugin_name, 'metadata_browser');
  await plugin.onStop();
  assert.deepStrictEqual(calls.removed, ['Metadata Browser']);
  assert.strictEqual(plugin.library, null);
  await assert.rejects(plugin.handleBrowseUri(b.ROOT));
  mpd.close();
});

test('root lists only tags MPD has values for, plus Recently added', async () => {
  const { plugin, mpd } = await started(libraryHandler);
  const page = await plugin.handleBrowseUri(b.ROOT);
  const titles = page.navigation.lists[0].items.map((i) => i.title);
  assert.deepStrictEqual(titles, ['Composers', 'Years', 'Labels', 'Recently added']); // Genre has no values, Performer is unknown to MPD
  assert.strictEqual(page.navigation.prev.uri, '/');
  await plugin.onStop();
  mpd.close();
});

test('a tag page sorts "The Composer" under C and strips accents', async () => {
  const { plugin, mpd } = await started(libraryHandler);
  const page = await plugin.handleBrowseUri(b.uris.tag('Composer'));
  assert.deepStrictEqual(page.navigation.lists[0].items.map((i) => i.title), ['Bach', 'The Composer', 'Dvořák']);
  await plugin.onStop();
  mpd.close();
});

test('a value page lists albums, and an unknown tag is rejected before MPD sees it', async () => {
  const { plugin, log, mpd } = await started(libraryHandler);
  const page = await plugin.handleBrowseUri(b.uris.value('Composer', 'Bach'));
  const items = page.navigation.lists[0].items;
  assert.deepStrictEqual(items.map((i) => [i.title, i.artist]), [['Goldberg Variations', 'Gould'], ['Loose Tracks', '']]);
  assert.ok(log.some((c) => c === 'list "Album" "(Composer == \\"Bach\\")" "group" "AlbumArtist"'));
  await assert.rejects(plugin.handleBrowseUri(b.uris.value('Bogus', 'x')));
  await plugin.onStop();
  mpd.close();
});

test('an album page lists tracks in order; explodeUri hands MPD file paths', async () => {
  const { plugin, mpd } = await started(libraryHandler);
  const page = await plugin.handleBrowseUri(b.uris.album('Gould', 'Goldberg Variations'));
  assert.deepStrictEqual(page.navigation.lists[0].items.map((i) => i.title), ['Aria', 'Var 1']);
  const queue = await plugin.explodeUri(b.uris.album('Gould', 'Goldberg Variations'));
  assert.deepStrictEqual(queue.map((q) => q.uri), ['INTERNAL/Gould/Goldberg/01 Aria.flac', 'INTERNAL/Gould/Goldberg/02 Var 1.flac']);
  assert.ok(queue.every((q) => q.service === 'mpd'));
  assert.deepStrictEqual(await plugin.explodeUri(b.uris.tag('Composer')), []);
  await plugin.onStop();
  mpd.close();
});

test('search finds values across tags and never rejects', async () => {
  const { plugin, mpd } = await started(libraryHandler);
  const hit = await plugin.search({ value: 'dvorak' });
  assert.deepStrictEqual(hit.items.map((i) => [i.title, i.artist]), [['Dvořák', 'Composers']]);
  assert.strictEqual(await plugin.search({ value: 'zzz' }), null);
  assert.strictEqual(await plugin.search({ value: 'a' }), null);
  mpd.close();
  await plugin.onStop();
});

test('search resolves null when MPD is down, and logs it', async () => {
  const { plugin, errors, mpd } = await started(libraryHandler);
  mpd.close();
  plugin.library.client.port = 1;
  assert.strictEqual(await plugin.search({ value: 'bach' }), null);
  assert.ok(errors.length >= 1);
  await plugin.onStop();
});

test('saveSettings validates, renames the Browse entry and toasts', async () => {
  const { plugin, calls, mpd } = await started(libraryHandler);
  await plugin.saveSettings({ browseName: '  ', recentDays: 30 });
  assert.strictEqual(calls.toasts.at(-1)[0], 'error');
  await plugin.saveSettings({ browseName: 'My Tags', recentDays: '14', ignoreArticles: false, tag_Composer: true });
  assert.strictEqual(plugin.config.get('browseName'), 'My Tags');
  assert.strictEqual(plugin.config.get('recentDays'), 14);
  assert.strictEqual(plugin.config.get('tag_Genre'), false);
  assert.deepStrictEqual(calls.updated[0][0], 'Metadata Browser');
  assert.strictEqual(calls.updated[0][1].name, 'My Tags');
  await plugin.onStop();
  assert.deepStrictEqual(calls.removed, ['My Tags']);
  mpd.close();
});

test('getUIConfig fills every field from the saved settings', async () => {
  const { plugin, mpd } = await started(libraryHandler);
  const ui = await plugin.getUIConfig();
  const byId = Object.fromEntries(ui.sections[0].content.map((f) => [f.id, f.value]));
  assert.strictEqual(byId.browseName, 'Metadata Browser');
  assert.strictEqual(byId.tag_Composer, true);
  assert.strictEqual(byId.tag_Mood, false);
  await plugin.onStop();
  mpd.close();
});

test('the cache is dropped when MPD reports a new database', async () => {
  let stamp = 100;
  const { plugin, log, mpd } = await started((l) => {
    const h = libraryHandler(l);
    return (cmd) => (cmd === 'stats' ? (l.push(cmd), [`db_update: ${stamp}`]) : h(cmd));
  });
  await plugin.handleBrowseUri(b.uris.tag('Composer'));
  const before = log.filter((c) => c === 'list "Composer"').length;
  await plugin.handleBrowseUri(b.uris.tag('Composer'));
  assert.strictEqual(log.filter((c) => c === 'list "Composer"').length, before);
  stamp = 200;
  await plugin.handleBrowseUri(b.uris.tag('Composer'));
  assert.strictEqual(log.filter((c) => c === 'list "Composer"').length, before + 1);
  await plugin.onStop();
  mpd.close();
});

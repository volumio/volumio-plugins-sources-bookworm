'use strict';

// Loads index.js against small stand-ins for Volumio (v-conf, kew, command router).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const wrap = (p) => ({ then: (a, b) => wrap(p.then(a, b)), fail: (f) => wrap(p.catch(f)), promise: p });
const kewShim = {
  resolve: (v) => wrap(Promise.resolve(v)),
  reject: (e) => wrap(Promise.reject(e)),
  defer: () => {
    let resolve; let reject;
    const p = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { resolve, reject, promise: wrap(p) };
  }
};

class FakeConf {
  loadFile(file) { this.file = file; this.data = JSON.parse(fs.readFileSync(file, 'utf8')); }
  has(key) { return key in this.data; }
  get(key) { return this.data[key] && this.data[key].value; }
  set(key, value) { this.data[key].value = value; }
  addConfigValue(key, type, value) { this.data[key] = { type, value }; }
  save() {}
}

const originalLoad = Module._load;
Module._load = function load(request, ...rest) {
  if (request === 'kew') return kewShim;
  if (request === '/volumio/node_modules/v-conf') return FakeConf;
  return originalLoad.call(this, request, ...rest);
};
const Plugin = require('../index.js');
Module._load = originalLoad;

function makePlugin() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plg-'));
  const configFile = path.join(dir, 'config.json');
  // an older install: the new keys are missing
  fs.writeFileSync(configFile, JSON.stringify({
    port: { type: 'number', value: 6543 }, roots: { type: 'string', value: '/mnt/NAS,/media' },
    readOnly: { type: 'boolean', value: false }, autoRescan: { type: 'boolean', value: true }
  }));
  const strings = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'i18n', 'strings_en.json'), 'utf8'));
  const sent = { toasts: [], modals: [] };
  const translate = (node) => {
    if (typeof node === 'string') return node.startsWith('TRANSLATE.') ? (strings[node.slice(10)] || node) : node;
    if (Array.isArray(node)) return node.map(translate);
    if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, translate(v)]));
    return node;
  };
  const core = {
    logger: { info() {}, warn() {}, error() {}, debug() {} },
    pluginManager: { getConfigurationFile: () => configFile },
    sharedVars: { get: () => 'en' },
    i18nJson: (a, b, ui) => kewShim.resolve(translate(JSON.parse(fs.readFileSync(ui, 'utf8')))),
    pushToastMessage: (...a) => sent.toasts.push(a),
    broadcastMessage: (event, payload) => sent.modals.push([event, payload]),
    executeOnPlugin: () => {}
  };
  const plugin = new Plugin({ coreCommand: core, logger: core.logger });
  plugin.onVolumioStart();
  return { plugin, sent };
}

// Node 20.5 only takes a list of timers here; newer Node takes { apis }.
function enableTimers(t, apis) {
  try {
    t.mock.timers.enable({ apis });
  } catch (err) {
    if (!(err instanceof TypeError)) throw err;
    t.mock.timers.enable(apis);
  }
}

test('settings page has the open-in-new-tab button, a theme select and an optional accent', async () => {
  const { plugin } = makePlugin();
  const ui = await plugin.getUIConfig().promise;
  const general = ui.sections[0];
  const byId = (id) => general.content.find((c) => c.id === id);
  assert.strictEqual(byId('openNewTab').onClick.type, 'openUrl');
  assert.match(byId('openNewTab').onClick.url, /^http:\/\/[^/]+:6543$/);
  assert.strictEqual(byId('openThisTab'), undefined);
  assert.deepStrictEqual(byId('themeMode').options.map((o) => o.value), ['auto', 'manifest', 'contemporary', 'classic', 'nova', 'light', 'browser']);
  assert.strictEqual(byId('themeMode').value.value, 'auto');
  assert.strictEqual(byId('accentColor').value, '');
  assert.ok(general.saveButton.data.includes('themeMode') && general.saveButton.data.includes('accentColor'));
  assert.strictEqual(byId('autoRw').value, true);
  assert.strictEqual(byId('rwIdleMinutes').value, 5);
  assert.strictEqual(byId('mbContact').value, '');
  assert.strictEqual(byId('useDeezer').value, true);
  assert.strictEqual(byId('discogsToken').value, '');
  assert.strictEqual(byId('discogsToken').type, 'password');
  assert.ok(general.saveButton.data.includes('useDeezer') && general.saveButton.data.includes('discogsToken'));
  assert.ok(general.saveButton.data.includes('mbContact'));
  assert.ok(general.saveButton.data.includes('autoRw') && general.saveButton.data.includes('rwIdleMinutes'));
  assert.match(general.description, /6543/);
});

test('saveConfig stores the look and accent (adding keys an old config lacks)', async () => {
  const { plugin, sent } = makePlugin();
  plugin._stopServer = async () => {};
  plugin._startServer = async () => {};
  await plugin.saveConfig({ port: '6543', roots: '/mnt/NAS', readOnly: false, autoRescan: true,
    themeMode: { value: 'classic', label: 'Classic' }, accentColor: '#54c688' }).promise;
  assert.strictEqual(plugin._runtimeConfig().themeMode, 'classic');
  assert.strictEqual(plugin._runtimeConfig().accent, '84,198,136');

  await plugin.saveConfig({ port: '6543', roots: '/mnt/NAS', themeMode: 'dark', accentColor: '' }).promise;
  assert.strictEqual(plugin._runtimeConfig().themeMode, 'manifest'); // the old "dark" value
  assert.strictEqual(plugin._runtimeConfig().accent, '');

  // the new drive-switching settings (an older settings page may not send them: they keep their value)
  assert.strictEqual(plugin._runtimeConfig().autoRw, true);
  assert.strictEqual(plugin._runtimeConfig().rwIdleMinutes, 5);
  await plugin.saveConfig({ port: '6543', roots: '/mnt/NAS', themeMode: 'dark', accentColor: '', autoRw: false, rwIdleMinutes: '12' }).promise;
  assert.strictEqual(plugin._runtimeConfig().autoRw, false);
  assert.strictEqual(plugin._runtimeConfig().rwIdleMinutes, 12);
  await plugin.saveConfig({ port: '6543', roots: '/mnt/NAS', themeMode: 'dark', accentColor: '' }).promise;
  assert.strictEqual(plugin._runtimeConfig().autoRw, false);
  assert.strictEqual(plugin._runtimeConfig().rwIdleMinutes, 12);
  const toastsBefore = sent.toasts.length;
  await plugin.saveConfig({ port: '6543', roots: '/mnt/NAS', themeMode: 'dark', accentColor: '', rwIdleMinutes: '999' }).promise;
  assert.strictEqual(sent.toasts[toastsBefore][0], 'error');
  assert.strictEqual(plugin._runtimeConfig().rwIdleMinutes, 12);

  // the MusicBrainz contact: an email or web address, or empty; an invalid one is refused
  await plugin.saveConfig({ port: '6543', roots: '/mnt/NAS', themeMode: 'dark', accentColor: '', mbContact: ' me@example.org ' }).promise;
  assert.strictEqual(plugin._runtimeConfig().mbContact, 'me@example.org');
  const contactToasts = sent.toasts.length;
  await plugin.saveConfig({ port: '6543', roots: '/mnt/NAS', themeMode: 'dark', accentColor: '', mbContact: 'not a contact' }).promise;
  assert.strictEqual(sent.toasts[contactToasts][0], 'error');
  assert.strictEqual(plugin._runtimeConfig().mbContact, 'me@example.org');
  await plugin.saveConfig({ port: '6543', roots: '/mnt/NAS', themeMode: 'dark', accentColor: '' }).promise; // not sent: unchanged
  assert.strictEqual(plugin._runtimeConfig().mbContact, 'me@example.org');
  await plugin.saveConfig({ port: '6543', roots: '/mnt/NAS', themeMode: 'dark', accentColor: '', mbContact: '' }).promise;
  assert.strictEqual(plugin._runtimeConfig().mbContact, '');

  // the extra lookup sources: Deezer on or off, and a Discogs token (letters and digits only)
  assert.strictEqual(plugin._runtimeConfig().useDeezer, true);
  await plugin.saveConfig({ port: '6543', roots: '/mnt/NAS', themeMode: 'dark', accentColor: '', useDeezer: false, discogsToken: ' abcdefghij0123456789 ' }).promise;
  assert.strictEqual(plugin._runtimeConfig().useDeezer, false);
  assert.strictEqual(plugin._runtimeConfig().discogsToken, 'abcdefghij0123456789');
  const tokenToasts = sent.toasts.length;
  await plugin.saveConfig({ port: '6543', roots: '/mnt/NAS', themeMode: 'dark', accentColor: '', discogsToken: 'bad token!' }).promise;
  assert.strictEqual(sent.toasts[tokenToasts][0], 'error');
  assert.strictEqual(plugin._runtimeConfig().discogsToken, 'abcdefghij0123456789');
  await plugin.saveConfig({ port: '6543', roots: '/mnt/NAS', themeMode: 'dark', accentColor: '' }).promise; // not sent: unchanged
  assert.strictEqual(plugin._runtimeConfig().useDeezer, false);
  assert.strictEqual(plugin._runtimeConfig().discogsToken, 'abcdefghij0123456789');
  await plugin.saveConfig({ port: '6543', roots: '/mnt/NAS', themeMode: 'dark', accentColor: '', useDeezer: true, discogsToken: '' }).promise;
  assert.strictEqual(plugin._runtimeConfig().useDeezer, true);
  assert.strictEqual(plugin._runtimeConfig().discogsToken, '');

  const before = sent.toasts.length;
  await plugin.saveConfig({ port: '6543', roots: '/mnt/NAS', themeMode: 'auto', accentColor: 'green' }).promise;
  assert.strictEqual(sent.toasts[before][0], 'error');
  assert.strictEqual(plugin._runtimeConfig().themeMode, 'manifest'); // unchanged by the rejected save
});

// ------------------------------------------------------------------ the library index after a restart

test('the log says where the library index is and what it holds, also after a restart', async () => {
  const { makeLibrary, scan } = require('./helpers/libfixture');
  process.env.MTM_TAGTOOL = require('./helpers/libfixture').FAKE_READER;
  const { plugin } = makePlugin();
  plugin.config.set('port', 47000 + Math.floor(Math.random() * 2000));
  const logs = [];
  plugin._log = (level, message) => logs.push([level, message]);
  const waitLog = async (pattern) => {
    for (let i = 0; i < 100 && !logs.some(([, m]) => pattern.test(m)); i++) await new Promise((r) => setTimeout(r, 50));
    assert.ok(logs.some(([, m]) => pattern.test(m)), 'log: ' + JSON.stringify(logs));
  };
  await plugin.onStart().promise;
  await waitLog(/Library index: no file yet at .*library\.db/);
  await plugin.onStop().promise;

  // a scan made while the plugin was running (here: by hand, into the plugin's own data folder)
  const lib = makeLibrary('plg-lib-');
  ['A/01.flac', 'A/02.flac', 'B/01.flac'].forEach((f) => lib.track(f, { title: 'x', artist: 'a', album: 'b' }));
  lib.db = path.join(plugin.dataDir, 'library.db');
  assert.strictEqual(scan(lib).status, 'finished');

  logs.length = 0;
  await plugin.onStart().promise; // "after a reboot": a new LibraryIndex, the same file
  await waitLog(/Library index: .*library\.db holds 3 tracks in 2 folders; last scan: finished/);
  await plugin.onStop().promise;
});

// ------------------------------------------------------------------ after a save: only the changed folders

test('after a save the changed folders are updated in Volumio once the changes have stopped, and never a forced rescan', async (t) => {
  const { plugin, sent } = makePlugin();
  const volumio = [];
  plugin.commandRouter.executeOnPlugin = (...args) => { volumio.push(args); };
  const updates = [];
  plugin.mpdUpdater = { update: async (paths) => { updates.push(paths.slice().sort()); return { mode: 'folders', uris: ['NAS/A', 'NAS/B'] }; } };
  enableTimers(t, ['setTimeout']);
  plugin._scheduleRescan(['/mnt/NAS/A/1.flac']);
  t.mock.timers.tick(5000);
  plugin._scheduleRescan(['/mnt/NAS/A/2.flac', '/mnt/NAS/B/1.flac', '/mnt/NAS/A/1.flac']);   // more changes: the wait starts again
  t.mock.timers.tick(7999);
  assert.deepStrictEqual(updates, []);
  t.mock.timers.tick(1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepStrictEqual(updates, [['/mnt/NAS/A/1.flac', '/mnt/NAS/A/2.flac', '/mnt/NAS/B/1.flac']]);
  assert.deepStrictEqual(volumio, [], 'Volumio was not asked to rescan');
  assert.ok(sent.toasts.some((a) => /Updating the music library for 2 folders/.test(a[2])));
  // the next change starts from nothing
  plugin._scheduleRescan(['/mnt/NAS/C/1.flac']);
  t.mock.timers.tick(8000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepStrictEqual(updates[1], ['/mnt/NAS/C/1.flac']);
  // switched off in the settings: nothing is scheduled
  plugin.config.set('autoRescan', false);
  plugin._scheduleRescan(['/mnt/NAS/D/1.flac']);
  t.mock.timers.tick(20000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.strictEqual(updates.length, 2);
});

test('the fallback asks Volumio for an update of what changed; the button still rescans', () => {
  const { plugin } = makePlugin();
  const volumio = [];
  plugin.commandRouter.executeOnPlugin = (...args) => { volumio.push(args); };
  plugin._volumioUpdateAll();
  assert.deepStrictEqual(volumio, [['music_service', 'mpd', 'updateDb', '']]);
  plugin.rescanLibrary();                       // the explicit button: the forced rescan the user asked for
  assert.deepStrictEqual(volumio[1], ['music_service', 'mpd', 'rescanDb']);
});

test('a failing update is only logged', async () => {
  const { plugin } = makePlugin();
  const logs = [];
  plugin._log = (level, message) => logs.push([level, message]);
  plugin.mpdUpdater = { update: async () => { throw new Error('socket exploded'); } };
  await plugin._updateLibrary(['/mnt/NAS/A/1.flac']);
  assert.ok(logs.some(([level, m]) => level === 'warn' && /Library update failed: socket exploded/.test(m)));
});

// ------------------------------------------------------------------ after a save: only the changed folders

test('after a save the changed folders are updated in Volumio once the changes have stopped, and never a forced rescan', async (t) => {
  const { plugin, sent } = makePlugin();
  const volumio = [];
  plugin.commandRouter.executeOnPlugin = (...args) => { volumio.push(args); };
  const updates = [];
  plugin.mpdUpdater = { update: async (paths) => { updates.push(paths.slice().sort()); return { mode: 'folders', uris: ['NAS/A', 'NAS/B'] }; } };
  enableTimers(t, ['setTimeout']);
  plugin._scheduleRescan(['/mnt/NAS/A/1.flac']);
  t.mock.timers.tick(5000);
  plugin._scheduleRescan(['/mnt/NAS/A/2.flac', '/mnt/NAS/B/1.flac', '/mnt/NAS/A/1.flac']);   // more changes: the wait starts again
  t.mock.timers.tick(7999);
  assert.deepStrictEqual(updates, []);
  t.mock.timers.tick(1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepStrictEqual(updates, [['/mnt/NAS/A/1.flac', '/mnt/NAS/A/2.flac', '/mnt/NAS/B/1.flac']]);
  assert.deepStrictEqual(volumio, [], 'Volumio was not asked to rescan');
  assert.ok(sent.toasts.some((a) => /Updating the music library for 2 folders/.test(a[2])));
  // the next change starts from nothing
  plugin._scheduleRescan(['/mnt/NAS/C/1.flac']);
  t.mock.timers.tick(8000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepStrictEqual(updates[1], ['/mnt/NAS/C/1.flac']);
  // switched off in the settings: nothing is scheduled
  plugin.config.set('autoRescan', false);
  plugin._scheduleRescan(['/mnt/NAS/D/1.flac']);
  t.mock.timers.tick(20000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.strictEqual(updates.length, 2);
});

test('the fallback asks Volumio for an update of what changed; the button still rescans', () => {
  const { plugin } = makePlugin();
  const volumio = [];
  plugin.commandRouter.executeOnPlugin = (...args) => { volumio.push(args); };
  plugin._volumioUpdateAll();
  assert.deepStrictEqual(volumio, [['music_service', 'mpd', 'updateDb', '']]);
  plugin.rescanLibrary();                       // the explicit button: the forced rescan the user asked for
  assert.deepStrictEqual(volumio[1], ['music_service', 'mpd', 'rescanDb']);
});

test('a failing update is only logged', async () => {
  const { plugin } = makePlugin();
  const logs = [];
  plugin._log = (level, message) => logs.push([level, message]);
  plugin.mpdUpdater = { update: async () => { throw new Error('socket exploded'); } };
  await plugin._updateLibrary(['/mnt/NAS/A/1.flac']);
  assert.ok(logs.some(([level, m]) => level === 'warn' && /Library update failed: socket exploded/.test(m)));
});

// ------------------------------------------------------------------ after a save: only the changed folders

test('after a save the changed folders are updated in Volumio once the changes have stopped, and never a forced rescan', async (t) => {
  const { plugin, sent } = makePlugin();
  const volumio = [];
  plugin.commandRouter.executeOnPlugin = (...args) => { volumio.push(args); };
  const updates = [];
  plugin.mpdUpdater = { update: async (paths) => { updates.push(paths.slice().sort()); return { mode: 'folders', uris: ['NAS/A', 'NAS/B'] }; } };
  enableTimers(t, ['setTimeout']);
  plugin._scheduleRescan(['/mnt/NAS/A/1.flac']);
  t.mock.timers.tick(5000);
  plugin._scheduleRescan(['/mnt/NAS/A/2.flac', '/mnt/NAS/B/1.flac', '/mnt/NAS/A/1.flac']);   // more changes: the wait starts again
  t.mock.timers.tick(7999);
  assert.deepStrictEqual(updates, []);
  t.mock.timers.tick(1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepStrictEqual(updates, [['/mnt/NAS/A/1.flac', '/mnt/NAS/A/2.flac', '/mnt/NAS/B/1.flac']]);
  assert.deepStrictEqual(volumio, [], 'Volumio was not asked to rescan');
  assert.ok(sent.toasts.some((a) => /Updating the music library for 2 folders/.test(a[2])));
  // the next change starts from nothing
  plugin._scheduleRescan(['/mnt/NAS/C/1.flac']);
  t.mock.timers.tick(8000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepStrictEqual(updates[1], ['/mnt/NAS/C/1.flac']);
  // switched off in the settings: nothing is scheduled
  plugin.config.set('autoRescan', false);
  plugin._scheduleRescan(['/mnt/NAS/D/1.flac']);
  t.mock.timers.tick(20000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.strictEqual(updates.length, 2);
});

test('the fallback asks Volumio for an update of what changed; the button still rescans', () => {
  const { plugin } = makePlugin();
  const volumio = [];
  plugin.commandRouter.executeOnPlugin = (...args) => { volumio.push(args); };
  plugin._volumioUpdateAll();
  assert.deepStrictEqual(volumio, [['music_service', 'mpd', 'updateDb', '']]);
  plugin.rescanLibrary();                       // the explicit button: the forced rescan the user asked for
  assert.deepStrictEqual(volumio[1], ['music_service', 'mpd', 'rescanDb']);
});

test('a failing update is only logged', async () => {
  const { plugin } = makePlugin();
  const logs = [];
  plugin._log = (level, message) => logs.push([level, message]);
  plugin.mpdUpdater = { update: async () => { throw new Error('socket exploded'); } };
  await plugin._updateLibrary(['/mnt/NAS/A/1.flac']);
  assert.ok(logs.some(([level, m]) => level === 'warn' && /Library update failed: socket exploded/.test(m)));
});

test('a save that fails validation changes no stored value', async () => {
  const { plugin, sent } = makePlugin();
  await plugin.saveConfig({ port: '6543', roots: '/mnt/NAS', themeMode: 'dark', accentColor: '', mbContact: 'me@example.org' }).promise;
  assert.strictEqual(plugin.config.get('mbContact'), 'me@example.org');
  const toasts = sent.toasts.length;
  await plugin.saveConfig({ port: '6543', roots: '/mnt/NAS', themeMode: 'dark', accentColor: '', mbContact: 'other@example.org', discogsToken: 'bad token' }).promise;
  assert.strictEqual(sent.toasts.length, toasts + 1);
  assert.strictEqual(sent.toasts.at(-1)[0], 'error');
  assert.strictEqual(plugin.config.get('mbContact'), 'me@example.org'); // was changed before the token check
  await plugin.onStop().promise; // the first, valid save started the web server
});

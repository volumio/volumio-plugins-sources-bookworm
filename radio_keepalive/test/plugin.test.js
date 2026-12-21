'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { makeContext } = require('./volumio');

const Plugin = require('../index.js');

const RADIO = { status: 'play', service: 'webradio', uri: 'http://radio.example.com/live', title: 'Test FM' };

function newPlugin(state) {
  const ctx = makeContext(state);
  const p = new Plugin(ctx);
  return { p, ctx, cr: ctx.coreCommand };
}

test('lifecycle methods return kew promises, not native ones', () => {
  const { p } = newPlugin();
  p.config.set('enabled', false);
  for (const name of ['onVolumioStart', 'onStart', 'onStop', 'onRestart']) {
    const r = p[name]();
    assert.ok(r && typeof r.then === 'function' && typeof r.fail === 'function', name + ' must return a kew promise');
    assert.ok(!(r instanceof Promise), name + ' must not return a native Promise');
  }
});

test('getConfigurationFiles lists config.json', () => {
  const { p } = newPlugin();
  assert.deepStrictEqual(p.getConfigurationFiles(), ['config.json']);
});

test('onStop releases all timers', () => {
  const { p } = newPlugin();
  p.onVolumioStart();
  p.startMonitoring();
  assert.strictEqual(p.timers.length, 3);
  p.onStop();
  assert.strictEqual(p.timers.length, 0);
  assert.strictEqual(p.active, false);
});

// Plays the radio, then stops it; the stub makes MPD report `mpd` as its status.
async function playThenStop(p, cr, mpd) {
  p.active = true;
  p.mpdStatus = () => Promise.resolve(mpd);
  p.tick();                       // sees the radio playing
  cr.state = { status: 'stop', service: 'webradio', uri: RADIO.uri };
  p.tick();                       // sees the stop and asks MPD why
  await new Promise((r) => setImmediate(r));
}

test('a stop with an MPD stream error is a drop and starts recovery', async () => {
  const { p, cr } = newPlugin(Object.assign({}, RADIO));
  p.online = true;
  await playThenStop(p, cr, { state: 'stop', error: 'Failed to open stream' });
  assert.strictEqual(p.stats.drops, 1);
  assert.ok(p.recovery, 'recovery should be running');
  assert.strictEqual(p.recovery.attempts, 0);
});

test('a stop while the network is down is a drop even without an MPD error', async () => {
  const { p, cr } = newPlugin(Object.assign({}, RADIO));
  p.online = false;
  await playThenStop(p, cr, { state: 'stop' });
  assert.strictEqual(p.stats.drops, 1);
  assert.ok(p.recovery);
});

test('a stop right after the network was down is a drop', async () => {
  const { p, cr } = newPlugin(Object.assign({}, RADIO));
  p.online = true;
  p.lastOfflineAt = Date.now() - 10000;
  await playThenStop(p, cr, { state: 'stop' });
  assert.strictEqual(p.stats.drops, 1);
});

test('a plain stop with a healthy network is left alone', async () => {
  const { p, cr } = newPlugin(Object.assign({}, RADIO));
  p.online = true;
  await playThenStop(p, cr, { state: 'stop' });
  assert.strictEqual(p.stats.drops, 0);
  assert.strictEqual(p.stats.ignored, 1);
  assert.strictEqual(p.recovery, null);
  assert.strictEqual(p.lastRadio, null);
});

test('a pause is never treated as a drop, even with an MPD error', async () => {
  const { p, cr } = newPlugin(Object.assign({}, RADIO));
  p.online = false;
  p.active = true;
  p.mpdStatus = () => Promise.resolve({ state: 'pause', error: 'x' });
  p.tick();
  cr.state = { status: 'pause', service: 'webradio', uri: RADIO.uri };
  p.tick();
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(p.stats.drops, 0);
  assert.strictEqual(p.stats.ignored, 1);
});

test('a stop that turns back into play by itself is not counted', async () => {
  const { p, cr } = newPlugin(Object.assign({}, RADIO));
  p.online = false;
  p.active = true;
  p.mpdStatus = () => { cr.state = Object.assign({}, RADIO); return Promise.resolve({ error: 'x' }); };
  p.tick();
  cr.state = { status: 'stop', service: 'webradio', uri: RADIO.uri };
  p.tick();
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(p.stats.drops, 0);
  assert.strictEqual(p.stats.ignored, 0);
});

test('recovery first asks MPD to play, then re-adds the saved station through its own plugin', async () => {
  const { p, cr } = newPlugin(Object.assign({}, RADIO));
  p.online = true;
  await playThenStop(p, cr, { error: 'x' });
  p.runRecovery(p.recovery.nextAt + 1, cr.state);
  assert.deepStrictEqual(cr.calls.executed[0], { type: 'music_service', name: 'mpd', method: 'play', data: undefined });
  p.runRecovery(p.recovery.nextAt + 1, cr.state);
  const second = cr.calls.executed[1];
  assert.strictEqual(second.name, 'webradio');
  assert.strictEqual(second.method, 'clearAddPlayTrack');
  assert.strictEqual(second.data.uri, RADIO.uri);
});

test('recovery is cancelled when the user pauses or switches during it', async () => {
  const { p, cr } = newPlugin(Object.assign({}, RADIO));
  p.online = true;
  await playThenStop(p, cr, { error: 'x' });
  cr.state = { status: 'pause', service: 'webradio', uri: RADIO.uri };
  p.runRecovery(p.recovery.nextAt + 1, cr.state);
  assert.strictEqual(p.recovery, null);
  assert.strictEqual(cr.calls.executed.length, 0);
});

test('recovery waits while the network is down', async () => {
  const { p, cr } = newPlugin(Object.assign({}, RADIO));
  p.online = false;
  await playThenStop(p, cr, { state: 'stop' });
  p.runRecovery(p.recovery.nextAt + 1, cr.state);
  assert.strictEqual(cr.calls.executed.length, 0);
});

test('recovery gives up after max_attempts and tells the user', async () => {
  const { p, cr } = newPlugin(Object.assign({}, RADIO));
  p.config.set('max_attempts', 1);
  p.online = true;
  await playThenStop(p, cr, { error: 'x' });
  p.runRecovery(p.recovery.nextAt + 1, cr.state);
  p.runRecovery(p.recovery.nextAt + 1, cr.state);
  assert.strictEqual(p.recovery, null);
  assert.strictEqual(cr.calls.toasts.length, 1);
  assert.strictEqual(cr.calls.toasts[0].type, 'warning');
});

test('getTargets probes the stream host, or the custom host when set', () => {
  const { p } = newPlugin();
  p.lastRadio = { uri: 'https://stream.example.com:8443/live' };
  assert.deepStrictEqual(p.getTargets(), [['stream.example.com', 8443]]);
  p.config.set('check_host', 'example.org');
  p.config.set('check_port', 80);
  assert.deepStrictEqual(p.getTargets(), [['example.org', 80]]);
});

test('saveConfig clamps numbers and keeps booleans', () => {
  const { p, cr } = newPlugin();
  p.config.set('enabled', false);
  p.saveConfig({ check_interval: '-4', max_attempts: '0', stall_watchdog: 'true', enabled: false });
  assert.strictEqual(p.config.get('check_interval'), 1);
  assert.strictEqual(p.config.get('max_attempts'), 0);
  assert.strictEqual(p.config.get('stall_watchdog'), true);
  assert.strictEqual(cr.calls.toasts.length, 1);
});

test('translated text exists in English for every key the code uses', () => {
  const en = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'i18n', 'strings_en.json'), 'utf8'));
  const src = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
  const keys = new Set();
  src.replace(/\bt\('([A-Z_]+)'\)/g, (m, k) => keys.add(k));
  src.replace(/this\.t\('([A-Z_]+)'\)/g, (m, k) => keys.add(k));
  for (const k of keys) assert.ok(en[k], 'missing i18n key ' + k);
});

test('every language file has the same keys as English', () => {
  const dir = path.join(__dirname, '..', 'i18n');
  const en = Object.keys(JSON.parse(fs.readFileSync(path.join(dir, 'strings_en.json'), 'utf8'))).sort();
  for (const f of fs.readdirSync(dir)) {
    const keys = Object.keys(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))).sort();
    assert.deepStrictEqual(keys, en, f);
  }
});

test('Refresh shows a toast and pushes the rebuilt settings page', async () => {
  const { p, cr } = newPlugin();
  await p.refreshStatus();
  assert.strictEqual(cr.calls.toasts.length, 1);
  assert.strictEqual(cr.calls.broadcasts[0].name, 'pushUiConfig');
});

// Rules from the SDK: only these commandRouter methods may be used, and none may be replaced.
const ALLOWED = new Set(['pushToastMessage', 'sharedVars', 'volumiosetvolume', 'pluginManager', 'i18nJson',
  'executeOnPlugin', 'broadcastMessage', 'volumioAddToBrowseSources', 'volumioRemoveToBrowseSources',
  'volumioUpdateToBrowseSources', 'servicePushState', 'addDSPSignalPathElement', 'removeDSPSignalPathElement',
  'registerThirdPartyUI', 'rebuildALSAConfiguration', 'volumioGetState', 'addCallback']);

test('index.js only calls allowed commandRouter methods', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
  const used = new Set();
  src.replace(/\b(?:cr|this\.commandRouter|self\.commandRouter)\.([A-Za-z0-9]+)/g, (m, name) => used.add(name));
  for (const name of used) assert.ok(ALLOWED.has(name), 'not allowed: commandRouter.' + name);
});

test('index.js never replaces a Volumio method', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
  assert.ok(!/\b(?:cr|commandRouter)\s*(?:\.\w+|\[[^\]]+\])\s*=[^=]/.test(src));
});

test('every button and Save in the settings page calls this plugin under its manifest type', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'volumio-plugin.json'), 'utf8'));
  const ui = fs.readFileSync(path.join(__dirname, '..', 'UIConfig.json'), 'utf8');
  const endpoints = [...ui.matchAll(/"endpoint":\s*"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(endpoints.length >= 2);
  endpoints.forEach((e) => assert.strictEqual(e, manifest.type + '/' + manifest.id));
});

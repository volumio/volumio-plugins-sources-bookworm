'use strict';

// Runs the plugin as Volumio does, with a fake Volumio around it: `npm test`.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Plugin = require('..');
const eq = require('../eq');
const { fakeVolumio, isKew } = require('./volumio');

async function started(t, volumio = fakeVolumio()) {
  const plugin = new Plugin(volumio.context);
  plugin.port = 0;
  plugin.stateFile = path.join(volumio.dir, 'state');
  await plugin.onVolumioStart();
  await plugin.onStart();
  let running = true;
  const stop = async () => { if (running) { running = false; await plugin.onStop(); } };
  t.after(stop);
  const post = (url, data, type = 'application/json') =>
    fetch(`http://127.0.0.1:${plugin.port}/api/${url}`, { method: 'POST', headers: { 'content-type': type }, body: JSON.stringify(data) });
  return { plugin, volumio, post, stop, state: () => fs.readFileSync(plugin.stateFile, 'utf8') };
}
const gains = (changes) => eq.FREQUENCIES.map((f) => changes[f] || 0);

test('every lifecycle method returns a kew promise', async () => {
  const volumio = fakeVolumio();
  const plugin = new Plugin(volumio.context);
  plugin.port = 0;
  plugin.stateFile = path.join(volumio.dir, 'state');
  for (const method of ['onVolumioStart', 'onStart', 'getUIConfig', 'onStop']) {
    const promise = plugin[method]();
    assert.ok(isKew(promise), method);
    await promise;
  }
});

test('it starts flat, and stopping leaves nothing behind', async (t) => {
  const { plugin, volumio, state, stop } = await started(t);
  assert.match(state(), /^MEQ1 1 0 15\n25 0 2145\n/);
  assert.equal(volumio.signalPath.length, 1);
  await stop();
  assert.equal(fs.existsSync(plugin.stateFile), false);
  assert.equal(volumio.signalPath.length, 0);
});

test('moving a slider reaches the filter at once and is kept after a restart', async (t) => {
  const { volumio, post, state, stop } = await started(t);
  const answer = await post('state', { gains: gains({ 100: 6 }) });
  assert.equal(answer.status, 200);
  assert.equal((await answer.json()).preset, '');
  assert.match(state(), /^MEQ1 1 -\d+ 15\n[^]*\n100 600 2145\n/);
  await stop();
  const again = await started(t, volumio);
  assert.equal(again.plugin.gains[3], 6);
});

test('switched off, the filter is told to pass the sound', async (t) => {
  const { volumio, post, state } = await started(t);
  await post('state', { enabled: false });
  assert.match(state(), /^MEQ1 0 /);
  assert.equal(volumio.signalPath.length, 0);
});

test('the volume goes down enough for no frequency to exceed the original level', () => {
  for (const g of [eq.PRESETS.bass, gains({ 1000: 12, 1600: 12 }), eq.FREQUENCIES.map(() => 12)]) {
    for (const rate of [44100, 48000, 96000, 192000]) {
      for (let f = 10; f < 22000; f *= 1.01) assert.ok(eq.response(g, f, rate) + eq.preamp(g) < 0.05, `${f} Hz at ${rate}`);
    }
  }
  assert.equal(eq.preamp(eq.PRESETS.flat), 0);
  assert.equal(eq.preamp(gains({ 100: -6 })), 0);
});

test('a preset can be saved, chosen, and deleted', async (t) => {
  const { plugin, post } = await started(t);
  await post('state', { gains: gains({ 63: 4 }) });
  let news = await (await post('presets/save', { name: '  Il mio <salotto> ' })).json();
  assert.equal(news.preset, 'my:Il mio <salotto>');
  await post('state', { preset: 'flat' });
  assert.equal(plugin.gains[2], 0);
  await post('state', { preset: 'my:Il mio <salotto>' });
  assert.equal(plugin.gains[2], 4);
  news = await (await post('presets/delete', { name: 'Il mio <salotto>' })).json();
  assert.deepEqual([news.mine, news.preset], [[], '']);
});

test('what makes no sense is refused and changes nothing', async (t) => {
  const { post, state } = await started(t);
  const before = state();
  for (const bad of [{ gains: [1] }, { gains: gains({}).map(() => 'x') }, { preset: 'nope' }, { preset: 'constructor' }, { preset: 'my:toString' }, { enabled: 'yes' }]) {
    assert.equal((await post('state', bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await post('presets/save', { name: '   ' })).status, 400);
  assert.equal((await post('presets/save', { name: '__proto__' })).status, 400);
  assert.equal((await post('state', { enabled: false }, 'text/plain')).status, 415);
  assert.equal(state(), before);
  await post('state', { gains: gains({ 100: 99 }) });
  assert.match(state(), /\n100 1200 /);
});

test('the page is served, and nothing else in the folder is', async (t) => {
  const { plugin } = await started(t);
  const get = (url) => fetch(`http://127.0.0.1:${plugin.port}${url}`);
  for (const url of ['/', '/app.js', '/style.css']) assert.equal((await get(url)).status, 200, url);
  for (const url of ['/index.js', '/..%2fconfig.json', '/constructor']) assert.equal((await get(url)).status, 404, url);
});

test("Volumio's settings page opens the sliders and lists the presets", async (t) => {
  const { plugin, volumio, post } = await started(t, fakeVolumio({ language: 'it' }));
  await post('presets/save', { name: 'Salotto' });
  await plugin.saveSettings({ enabled: true, preset: { value: 'night', label: 'Notte' } });
  const { sections } = await plugin.getUIConfig();
  assert.equal(sections[0].content[0].onClick.url, `http://192.168.1.20:${plugin.port}/`);
  assert.deepEqual(sections[1].content[1].value, { value: 'night', label: 'Notte' });
  assert.ok(sections[1].content[1].options.some((o) => o.value === 'my:Salotto'));
  assert.equal(volumio.toasts[0].message, 'Impostazioni salvate');
});

test('every language has the same texts', () => {
  const keys = (lang) => Object.keys(JSON.parse(fs.readFileSync(path.join(__dirname, `../i18n/strings_${lang}.json`), 'utf8'))).sort();
  assert.deepEqual(keys('it'), keys('en'));
});

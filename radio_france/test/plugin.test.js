'use strict';

// Runs the plugin as Volumio does, with a fake Volumio around it: `npm test`.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Plugin = require('..');
const { fakeVolumio, isKew } = require('./volumio');

const started = () => {
  const volumio = fakeVolumio();
  const plugin = new Plugin(volumio.context);
  plugin.onVolumioStart();
  plugin.onStart();
  return { plugin, volumio };
};

test('every lifecycle method returns a kew promise', () => {
  const plugin = new Plugin(fakeVolumio().context);
  for (const method of ['onVolumioStart', 'onStart', 'onStop']) assert.ok(isKew(plugin[method]()), method);
});

test('the plugin is in Browse while it runs', () => {
  const { plugin, volumio } = started();
  assert.deepEqual(volumio.browseSources.map((s) => s.uri), ['music_service/radio_france']);
  assert.ok(volumio.browseSources[0].albumart.startsWith('/albumart?sourceicon=music_service/radio_france/'));
  plugin.onStop();
  assert.deepEqual(volumio.browseSources, []);
});

test('the settings page shows the saved delay, and Save stores a new one', async () => {
  const { plugin } = started();
  const uiconf = await plugin.getUIConfig();
  assert.equal(uiconf.sections[0].content[0].value, '5');

  assert.ok(isKew(plugin.updateConfig({ apiDelay: '10' })));
  assert.equal((await plugin.getUIConfig()).sections[0].content[0].value, '10');

  // An invalid or too-small delay goes back to the default.
  plugin.updateConfig({ apiDelay: '0' });
  assert.equal((await plugin.getUIConfig()).sections[0].content[0].value, '5');
});
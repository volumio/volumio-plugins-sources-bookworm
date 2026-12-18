'use strict';

// Runs the plugin as Volumio does, with a fake Volumio around it: `npm test`.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Plugin = require('..');
const { fakeVolumio, isKew } = require('./volumio');
const { PLUGIN_NAME } = require('../i18n/strings_en.json');

const field = (uiconf, id) => uiconf.sections[0].content.find((f) => f.id === id);

test('every lifecycle method returns a kew promise', () => {
  const plugin = new Plugin(fakeVolumio().context);
  for (const method of ['onVolumioStart', 'onStart', 'onStop']) assert.ok(isKew(plugin[method]()), method);
});

test('the settings page shows the name in Browse, and Save renames the entry', async () => {
  const volumio = fakeVolumio();
  const plugin = new Plugin(volumio.context);
  plugin.onVolumioStart();
  plugin.onStart();
  assert.equal(field(await plugin.getUIConfig(), 'browse_name').value, PLUGIN_NAME);
  assert.equal(volumio.browseSources[0].name, PLUGIN_NAME);

  assert.ok(isKew(plugin.saveSettings({ browse_name: ' My music ' })));
  assert.deepEqual(volumio.browseSources.map((s) => s.name), ['My music']);
  assert.equal(volumio.toasts[0].type, 'success');

  plugin.saveSettings({ browse_name: '' });
  assert.deepEqual(volumio.browseSources.map((s) => s.name), [PLUGIN_NAME]);
});

test('lossless is on by default, and Save turns it off', async () => {
  const plugin = new Plugin(fakeVolumio().context);
  plugin.onVolumioStart();
  plugin.onStart();
  assert.equal(field(await plugin.getUIConfig(), 'lossless').value, true);
  plugin.saveSettings({ browse_name: PLUGIN_NAME, lossless: false });
  assert.equal(field(await plugin.getUIConfig(), 'lossless').value, false);
});

test('every English text has an Italian one', () => {
  const en = require('../i18n/strings_en.json');
  const it = require('../i18n/strings_it.json');
  assert.deepEqual(Object.keys(it).sort(), Object.keys(en).sort());
});

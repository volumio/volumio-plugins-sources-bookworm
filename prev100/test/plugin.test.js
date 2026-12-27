'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Plugin = require('..');
const { fakeVolumio, isKew } = require('./volumio');
const { PLUGIN_NAME } = require('../i18n/strings_en.json');

test('every lifecycle method returns a kew promise', () => {
  const plugin = new Plugin(fakeVolumio().context);
  for (const method of ['onVolumioStart', 'onStart', 'onStop']) assert.ok(isKew(plugin[method]()), method);
});

test('the settings page shows Browse name and show_history switch, and Save updates both', async () => {
  const volumio = fakeVolumio();
  const plugin = new Plugin(volumio.context);
  plugin.onVolumioStart();
  plugin.onStart();

  const ui = await plugin.getUIConfig();
  assert.equal(ui.sections[0].content[0].value, PLUGIN_NAME);
  assert.equal(ui.sections[0].content[1].value, false);
  assert.equal(volumio.browseSources[0].name, PLUGIN_NAME);

  assert.ok(isKew(plugin.saveSettings({ browse_name: ' My music ', show_history: true })));
  assert.deepEqual(volumio.browseSources.map((s) => s.name), ['My music']);
  assert.equal(plugin.config.get('show_history'), true);
  assert.equal(volumio.toasts[0].type, 'success');

  plugin.saveSettings({ browse_name: '', show_history: false });
  assert.deepEqual(volumio.browseSources.map((s) => s.name), [PLUGIN_NAME]);
  assert.equal(plugin.config.get('show_history'), false);
});

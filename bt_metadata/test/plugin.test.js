'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('events');
const Plugin = require('..');
const { fakeVolumio, isKew } = require('./volumio');
const { parseAvrcpEventNodes } = require('../lib/avrcp-input');

function createMockDbus() {
  const calls = [];
  const signals = [];
  const registeredObjects = new Map();

  class MockDbus extends EventEmitter {
    async connect() {}
    registerObject(p, fn) { registeredObjects.set(p, fn); }
    unregisterObject(p) { registeredObjects.delete(p); }
    async call(msg) { calls.push(msg); }
    sendSignal(sig) { signals.push(sig); }
    disconnect() {}
  }

  return { MockDbus, calls, signals, registeredObjects };
}

function createPlugin(volumioContext, MockDbus) {
  const plugin = new Plugin(volumioContext);
  plugin.createDbusClient = () => new MockDbus();
  plugin.createInputWatcher = () => ({ start() {}, stop() {} });
  return plugin;
}

test('every lifecycle method returns a kew promise', async () => {
  const { MockDbus } = createMockDbus();
  const plugin = createPlugin(fakeVolumio().context, MockDbus);

  for (const method of ['onVolumioStart', 'onStart', 'onStop']) {
    const res = plugin[method]();
    assert.ok(isKew(res), method);
    await res;
  }
});

test('registers MPRIS player and updates metadata including album art', async () => {
  const { MockDbus, calls, signals, registeredObjects } = createMockDbus();
  const volumio = fakeVolumio({
    status: 'play',
    title: 'Teardrop',
    artist: 'Massive Attack',
    album: 'Mezzanine',
    albumart: '/albumart?cacheid=1',
    duration: 330,
    seek: 12000
  });

  const plugin = createPlugin(volumio.context, MockDbus);

  await plugin.onVolumioStart();
  await plugin.onStart();

  assert.ok(registeredObjects.has('/org/volumio/btmetadata/player'));
  assert.ok(calls.some((c) => c.member === 'RequestName'));
  assert.ok(calls.some((c) => c.member === 'RegisterPlayer'));
  assert.equal(plugin.playerState.PlaybackStatus, 'Playing');
  assert.equal(plugin.getMetadataDict()['mpris:artUrl'].val, 'http://127.0.0.1:3000/albumart?cacheid=1');
  assert.equal(signals.length, 1);

  await plugin.onStop();
  assert.ok(calls.some((c) => c.member === 'UnregisterPlayer'));
  assert.equal(registeredObjects.size, 0);
});
test('Play and PlayPause buttons start when stopped and toggle when paused', async () => {
  const { MockDbus } = createMockDbus();
  const volumio = fakeVolumio({ status: 'stop', title: 'Track 1' });
  const plugin = createPlugin(volumio.context, MockDbus);

  await plugin.onVolumioStart();
  await plugin.onStart();

  plugin.handleRemoteControl('PlayPause');
  assert.deepEqual(volumio.commands[0], { method: 'volumioPlay', args: [undefined] });

  volumio.pushState({ status: 'pause', title: 'Track 1' });
  plugin.handleRemoteControl('Play');
  assert.deepEqual(volumio.commands[1], { method: 'volumioPlay', args: [undefined] });

  volumio.pushState({ status: 'play', title: 'Track 1' });
  plugin.handleRemoteControl('PlayPause');
  assert.deepEqual(volumio.commands[2], { method: 'volumioPause', args: [] });

  await plugin.onStop();
});

test('parses AVRCP input device nodes from /proc/bus/input/devices', () => {
  const sampleProc = [
    'N: Name="vc4-hdmi-0"',
    'H: Handlers=event0',
    '',
    'N: Name="Inster (AVRCP)"',
    'H: Handlers=kbd event1'
  ].join('\n');

  assert.deepEqual(parseAvrcpEventNodes(sampleProc), ['/dev/input/event1']);
});

test('UIConfig and saveSettings toggle album art metadata on and off', async () => {
  const { MockDbus } = createMockDbus();
  const volumio = fakeVolumio({ status: 'play', title: 'Teardrop', albumart: '/albumart?test=1' });
  const plugin = createPlugin(volumio.context, MockDbus);

  await plugin.onVolumioStart();
  await plugin.onStart();

  assert.ok(plugin.getMetadataDict()['mpris:artUrl']);
  await plugin.saveSettings({ albumart: false });
  assert.equal(plugin.getMetadataDict()['mpris:artUrl'], undefined);
  assert.equal(volumio.toasts.length, 1);

  const uiconf = await plugin.getUIConfig();
  assert.equal(uiconf.sections[0].content.length, 1);
  assert.equal(uiconf.sections[0].content[0].id, 'albumart');
  assert.equal(uiconf.sections[0].content[0].value, false);

  await plugin.onStop();
});

'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('fs-extra');
const Plugin = require('..');
const { fakeVolumio, isKew } = require('./volumio');

test('lifecycle and configuration methods return kew promises', () => {
  const plugin = new Plugin(fakeVolumio().context);
  plugin.onVolumioStart();
  assert.deepEqual(plugin.getConfigurationFiles(), ['config.json']);
  assert.ok(isKew(plugin.onStop()));
});

test('configuration file provides DSP defaults', () => {
  const volumio = fakeVolumio();
  const plugin = new Plugin(volumio.context);
  plugin.onVolumioStart();
  assert.equal(plugin.config.get('selectedsp'), 'EQ3');
  assert.equal(plugin.config.get('purecgui'), true);
});

test('public filter conversion method returns a kew promise', () => {
  const plugin = new Plugin(fakeVolumio().context);
  plugin.onVolumioStart();
  plugin.config.set('filetoconvert', 'choose a file');
  assert.ok(isKew(plugin.convert()));
});

test('sample-rate update is replayed when CamillaDSP becomes ready', async () => {
  const plugin = new Plugin(fakeVolumio().context);
  plugin.onVolumioStart();

  const streamParamsPath = '/tmp/fusiondsp_stream_params.log';
  const originalWatch = fs.watch;
  const originalReadFileSync = fs.readFileSync;
  const watcher = new EventEmitter();
  let watcherClosed = false;
  let startCount = 0;
  watcher.close = () => {
    watcherClosed = true;
  };

  fs.watch = () => watcher;
  fs.readFileSync = (file, ...args) => file === streamParamsPath
    ? Buffer.from('44100,S32_LE,2,32')
    : originalReadFileSync(file, ...args);

  try {
    plugin.checksamplerate();
    watcher.emit('change');
    await new Promise((resolve) => setTimeout(resolve, 250));

    assert.equal(plugin._pendingStreamParams, true);
    assert.equal(plugin.pushstateSamplerate, null);

    plugin.camillaProcess = {
      isRunning: () => false,
      stop: () => {},
      start: () => {
        startCount += 1;
      }
    };
    plugin.createCamilladspfile = (callback) => {
      callback();
      return Promise.resolve();
    };

    plugin.readStreamParams();
    await new Promise((resolve) => setTimeout(resolve, 250));

    assert.equal(startCount, 1);
    assert.equal(plugin.pushstateSamplerate, '44100');
    assert.equal(plugin._pendingStreamParams, false);

    plugin._stopSampleRateWatcher();
    assert.equal(watcherClosed, true);
  } finally {
    plugin._stopSampleRateWatcher?.();
    fs.watch = originalWatch;
    fs.readFileSync = originalReadFileSync;
  }
});

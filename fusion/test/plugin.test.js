'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const http = require('node:http');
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

test('adding a PEQ filter returns its assigned index and scope', async () => {
  const plugin = new Plugin(fakeVolumio().context);
  plugin.onVolumioStart();
  plugin.config.set('selectedsp', 'PEQ');
  plugin.config.set('address', '127.0.0.1');
  plugin.config.set('nbreq', 2);
  plugin.config.set('mergedeq', 'Eq1|Peaking|L+R|1000,0,1|Eq4|None|L+R|1000,0,1|');
  plugin.createCamilladspfile = () => {};
  plugin.refreshUI = () => {};
  plugin.startPeqGraphServer();

  try {
    await new Promise((resolve, reject) => {
      if (plugin.peqGraphServer.listening) return resolve();
      plugin.peqGraphServer.once('listening', resolve);
      plugin.peqGraphServer.once('error', reject);
    });

    const response = await new Promise((resolve, reject) => {
      const request = http.request({
        hostname: '127.0.0.1',
        port: 10015,
        path: '/api/peq/add',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://127.0.0.1:10015'
        }
      }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, body }));
      });
      request.on('error', reject);
      request.end('{}');
    });

    assert.equal(response.status, 200);
    assert.deepEqual(JSON.parse(response.body), { ok: true, index: 5, scope: 'L+R' });
  } finally {
    plugin.stopPeqGraphServer();
  }
});

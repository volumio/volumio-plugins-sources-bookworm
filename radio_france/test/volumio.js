'use strict';

// A fake Volumio around the plugin, recording what the plugin asks of it.
const fs = require('fs');
const os = require('os');
const path = require('path');
const libQ = require('kew');

exports.fakeVolumio = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'radio_france-test-'));
  fs.copyFileSync(path.join(__dirname, '..', 'config.json'), path.join(dir, 'config.json'));
  const toasts = [];
  const logs = [];
  const browseSources = [];
  const states = [];
  const stateCallbacks = [];
  const playerState = { status: 'stop', uri: '', position: 0 };
  const queue = { arrayQueue: [] };
  const coreCommand = {
    pluginManager: { getConfigurationFile: (context, name) => path.join(dir, name) },
    sharedVars: { get: (key) => (key === 'language_code' ? 'en' : undefined) },
    pushToastMessage: (type, title, message) => toasts.push({ type, title, message }),
    i18nJson: (dictionary, fallback, file) => libQ.resolve(JSON.parse(fs.readFileSync(file, 'utf8'))),
    volumioAddToBrowseSources: (source) => browseSources.push(source),
    volumioRemoveToBrowseSources: (name) => {
      const index = browseSources.findIndex((s) => s.name === name);
      if (index !== -1) browseSources.splice(index, 1);
    },
    volumioUpdateToBrowseSources: (name, source) => browseSources.forEach((s, i) => { if (s.name === name) browseSources[i] = source; }),
    servicePushState: (state) => states.push(state),
    volumioGetState: () => Object.assign({}, playerState),
    addCallback: (event, callback) => { if (event === 'volumioPushState') stateCallbacks.push(callback); },
    stateMachine: { playQueue: queue },
  };
  const context = { coreCommand, logger: { info: (m) => logs.push(m), warn: () => {}, error: (m) => logs.push('ERROR ' + m) } };
  const volumio = { context, toasts, logs, browseSources, states, queue };
  // Pushes a new player state, as Volumio does when playback changes.
  volumio.pushState = (state) => {
    Object.assign(playerState, state);
    const snapshot = coreCommand.volumioGetState();
    stateCallbacks.forEach((callback) => callback(snapshot));
  };
  return volumio;
};

// kew promises are objects with then and fail; native Promises are not.
exports.isKew = (p) => typeof p?.then === 'function' && typeof p.fail === 'function';
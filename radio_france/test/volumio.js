'use strict';

// A fake Volumio around the plugin, recording what the plugin asks of it.
const fs = require('fs');
const os = require('os');
const path = require('path');
const libQ = require('kew');

exports.fakeVolumio = (options = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'radio-france-test-'));
  fs.copyFileSync(path.join(__dirname, '..', 'config.json'), path.join(dir, 'config.json'));
  const toasts = [];
  const logs = [];
  const browseSources = [];
  const pushedStates = [];
  const mpdCommands = [];
  const mpdPlugin = options.noMpd
    ? null
    : { sendMpdCommand: (cmd, args) => { mpdCommands.push({ cmd, args }); return libQ.resolve(); } };
  const stateMachine = {
    currentService: '',
    playQueue: { arrayQueue: options.arrayQueue || [] },
    getState: () => ({ status: 'stopped', position: 0 }),
    setConsumeUpdateService: () => {},
  };
  const coreCommand = {
    pluginManager: {
      getConfigurationFile: (context, name) => path.join(dir, name),
      getPlugin: (type, name) => (name === 'mpd' ? mpdPlugin : null),
    },
    sharedVars: { get: (key) => (key === 'language_code' ? 'en' : undefined) },
    pushToastMessage: (type, title, message) => toasts.push({ type, title, message }),
    i18nJson: (dictionary, fallback, file) => libQ.resolve(JSON.parse(fs.readFileSync(file, 'utf8'))),
    volumioAddToBrowseSources: (source) => browseSources.push(source),
    volumioRemoveToBrowseSources: (name) => {
      const i = browseSources.findIndex((s) => s.name === name);
      if (i >= 0) browseSources.splice(i, 1);
    },
    volumioUpdateToBrowseSources: (name, source) => browseSources.forEach((s, i) => { if (s.name === name) browseSources[i] = source; }),
    volumioGetBrowseSources: () => browseSources.slice(),
    servicePushState: (state, service) => pushedStates.push({ state, service }),
    stateMachine,
  };
  const context = { coreCommand, logger: { info: (m) => logs.push(m), warn: () => {}, error: () => {} } };
  return { context, toasts, logs, browseSources, pushedStates, mpdCommands, stateMachine };
};

// kew promises are objects with then and fail; native Promises are not.
exports.isKew = (p) => typeof p?.then === 'function' && typeof p.fail === 'function';
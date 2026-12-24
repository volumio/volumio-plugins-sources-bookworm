'use strict';

// Minimal fake Volumio for the tests.
const Module = require('module');
const path = require('path');
const os = require('os');
const fs = require('fs');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'smart_playlist-test-'));

const realLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === '/volumio/node_modules/v-conf') return FakeVConf;
  return realLoad.call(this, request, parent, isMain);
};

function FakeVConf() { this.data = {}; }
FakeVConf.prototype.loadFile = function () {};
FakeVConf.prototype.get = function (k) { return this.data[k]; };
FakeVConf.prototype.set = function (k, v) { this.data[k] = v; };
FakeVConf.prototype.save = function () {};

function makeContext() {
  const calls = { toasts: [], sources: [], removed: [] };
  const commandRouter = {
    calls,
    sharedVars: { get: () => 'en' },
    pluginManager: { getConfigurationFile: () => path.join(TMP, 'config.json') },
    pushToastMessage: (type, title, msg) => calls.toasts.push({ type, title, msg }),
    executeOnPlugin: () => ({ fail() {} }),
    volumioAddToBrowseSources: (source) => calls.sources.push(source),
    volumioRemoveToBrowseSources: (name) => calls.removed.push(name),
    i18nJson: (langFile, enFile, uiFile) => {
      const ui = JSON.parse(fs.readFileSync(uiFile, 'utf8'));
      return { then(cb) { cb(ui); return { fail() {} }; } };
    }
  };
  const logs = [];
  const logger = { info: (m) => logs.push(m), error: (m) => logs.push(m), warn: (m) => logs.push(m) };
  return { coreCommand: commandRouter, logger, configManager: {}, logs };
}

module.exports = { makeContext, TMP };

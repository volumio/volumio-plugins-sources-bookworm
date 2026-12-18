'use strict';

// Minimal fake Volumio for the tests. Replace with the SDK's version if volumio-plugin init creates one.
const Module = require('module');
const path = require('path');
const os = require('os');
const fs = require('fs');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'radio_keepalive-test-'));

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

function makeContext(state) {
  const calls = { toasts: [], executed: [], broadcasts: [] };
  const commandRouter = {
    state: state || { status: 'stop' },
    calls,
    sharedVars: { get: () => 'en' },
    pluginManager: { getConfigurationFile: () => path.join(TMP, 'config.json') },
    i18nJson: () => ({
      then(cb) { cb({ sections: [] }); return { fail() {} }; }
    }),
    pushToastMessage: (type, title, msg) => calls.toasts.push({ type, title, msg }),
    broadcastMessage: (name, data) => calls.broadcasts.push({ name, data }),
    executeOnPlugin: (type, name, method, data) => { calls.executed.push({ type, name, method, data }); return { fail() {} }; },
    volumioGetState() { return this.state; }
  };
  const logs = [];
  const logger = { info: (m) => logs.push(m), error: (m) => logs.push(m), warn: (m) => logs.push(m) };
  return { coreCommand: commandRouter, logger, configManager: {}, logs };
}

module.exports = { makeContext };

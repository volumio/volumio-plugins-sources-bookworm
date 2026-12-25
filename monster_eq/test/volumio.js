'use strict';

// A fake Volumio around the plugin, recording what the plugin asks of it.
const fs = require('fs');
const os = require('os');
const path = require('path');
const libQ = require('kew');

exports.fakeVolumio = ({ language = 'en', address = { eth0: '192.168.1.20' } } = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-test-'));
  fs.copyFileSync(path.join(__dirname, '..', 'config.json'), path.join(dir, 'config.json'));
  const toasts = [];
  const signalPath = [];
  const coreCommand = {
    pluginManager: { getConfigurationFile: (context, name) => path.join(dir, name) },
    sharedVars: { get: (key) => (key === 'language_code' ? language : undefined) },
    pushToastMessage: (type, title, message) => toasts.push({ type, title, message }),
    i18nJson: (dictionary, fallback, file) => libQ.resolve(JSON.parse(fs.readFileSync(file, 'utf8'))),
    executeOnPlugin: (type, name, method) => (method === 'getCachedIPAddresses' ? address : undefined),
    addDSPSignalPathElement: (element) => signalPath.push(element),
    removeDSPSignalPathElement: ({ id }) => {
      const i = signalPath.findIndex((e) => e.id === id);
      if (i >= 0) signalPath.splice(i, 1);
    },
  };
  const context = { coreCommand, logger: { info: () => {}, warn: () => {}, error: () => {} } };
  return { context, dir, toasts, signalPath };
};

// kew promises are objects with then and fail; native Promises are not.
exports.isKew = (p) => typeof p?.then === 'function' && typeof p.fail === 'function';

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const libQ = require('kew');

exports.fakeVolumio = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fusiondsp-test-'));
  fs.copyFileSync(path.join(__dirname, '..', 'config.json'), path.join(dir, 'config.json'));
  const toasts = [];
  const logs = [];
  const coreCommand = {
    pluginManager: {
      getConfigurationFile: (context, name) => path.join(dir, name)
    },
    sharedVars: {
      get: (key) => key === 'language_code' ? 'en' : undefined
    },
    pushToastMessage: (type, title, message) => toasts.push({ type, title, message }),
    getI18nString: (key) => key,
    loadI18nStrings: () => {},
    executeOnPlugin: () => libQ.resolve(),
    broadcastMessage: () => {},
    i18nJson: (dictionary, fallback, file) => libQ.resolve(
      JSON.parse(fs.readFileSync(file, 'utf8'))
    )
  };
  const context = {
    coreCommand,
    logger: {
      info: (message) => logs.push(message),
      warn: () => {},
      error: () => {}
    },
    configManager: {}
  };
  return { context, toasts, logs };
};

exports.isKew = (promise) => typeof promise?.then === 'function' &&
  typeof promise?.fail === 'function';

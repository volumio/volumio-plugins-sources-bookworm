'use strict';

const fs = require('fs');
const path = require('path');
const Module = require('module');

function installVconfMock() {
  const vconfPath = '/volumio/node_modules/v-conf';
  if (fs.existsSync(vconfPath)) return;
  const origLoad = Module._load;
  Module._load = function (request) {
    if (request === vconfPath) {
      return class FakeVConf {
        constructor() { this.data = {}; }
        loadFile(filePath) {
          const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
          for (const [k, entry] of Object.entries(raw)) this.data[k] = entry.value;
        }
        get(key) { return this.data[key]; }
        set(key, val) { this.data[key] = val; }
      };
    }
    return origLoad.apply(this, arguments);
  };
}

installVconfMock();

function isKew(val) {
  return Boolean(val && typeof val.then === 'function' && typeof val.fail === 'function');
}

function fakeVolumio(initialState) {
  const callbacks = {};
  const toasts = [];
  const commands = [];
  let state = initialState || { status: 'stop', title: '', artist: '', album: '', albumart: '', duration: 0, seek: 0 };

  const context = {
    coreCommand: {
      sharedVars: {
        get(key) {
          if (key === 'language_code') return 'en';
          if (key === 'system.name') return 'Volumio';
          return null;
        },
        registerCallback() {}
      },
      pluginManager: {
        getConfigurationFile(_ctx, fileName) { const tmp = '/tmp/bt_metadata_' + fileName; fs.copyFileSync(path.join(__dirname, '..', fileName), tmp); return tmp; }
      },
      pushToastMessage(type, title, message) { toasts.push({ type, title, message }); },
      addCallback(event, cb) {
        if (!callbacks[event]) callbacks[event] = [];
        callbacks[event].push(cb);
      },
      volumioGetState() { return state; },
      volumioPlay(index) { commands.push({ method: 'volumioPlay', args: [index] }); },
      volumioPause() { commands.push({ method: 'volumioPause', args: [] }); },
      volumioToggle() { commands.push({ method: 'volumioToggle', args: [] }); },
      volumioStop() { commands.push({ method: 'volumioStop', args: [] }); },
      volumioNext() { commands.push({ method: 'volumioNext', args: [] }); },
      volumioPrevious() { commands.push({ method: 'volumioPrevious', args: [] }); },
      i18nJson(_langFile, _enFile, uiConfigFile) {
        const libQ = require('kew');
        return libQ.resolve(JSON.parse(fs.readFileSync(uiConfigFile, 'utf8')));
      }
    },
    logger: { info() {}, warn() {}, error() {} }
  };

  return {
    context,
    toasts,
    commands,
    pushState(nextState) {
      state = nextState;
      for (const cb of callbacks.volumioPushState || []) cb(state);
    }
  };
}

module.exports = { fakeVolumio, isKew };


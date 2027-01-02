/*--------------------
// FusionDsp plugin for volumio 4. By balbuze November 2026
Camilladsp v4.1.3
contribution : Nerd, Paolo Sabatino, squadgazzz
Multi Dsp features
Based on CamillaDsp
----------------------
*/

'use strict';

const fs = require('fs-extra');
const execFile = require('child_process').execFile;
const spawn = require('child_process').spawn;
const libQ = require('kew');
const net = require('net');
const path = require('path');
const http = require('http');
const WebSocket = require('ws');
const { CamillaDsp } = require('./camilladsp-js');
const crossover = require('./crossover');
const url = 'ws://localhost:9876';

//---global Eq Variables
const tnbreq = 50// Nbre total of Eq
const filterfolder = "/data/INTERNAL/FusionDsp/filters/";
const filtersource = "/data/INTERNAL/FusionDsp/filter-sources/";
const tccurvepath = "/data/INTERNAL/FusionDsp/target-curves/";
const hrtffilterpath = "/data/plugins/audio_interface/fusiondsp/hrtf-filters/";
const toolspath = "INTERNAL/FusionDsp/tools/";
const presetFolder = "/data/INTERNAL/FusionDsp/presets/";
const eq15range = [25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000]//freq for graphic eq
const defaultEq15Gains = eq15range.map(() => 0).join(',');
const baseQ = 1.4
//const coefQ = [baseQ + 0.5, baseQ + 0.5, baseQ + 0.5, baseQ + 0.5, baseQ + 0.5, baseQ + 0.40, baseQ + 0.40, baseQ + 0.28, baseQ + 0.28, baseQ + 0.38, baseQ + 0.38, baseQ + 0.38, baseQ + 0.49, baseQ + 0.49, baseQ + 0.49]//Q for graphic EQ
//const coefQ = [1.85, 1.85, 1.85, 1.85, 1.85, 1.85, 1.85, 1.85, 1.85, 1.85, 1.85, 1.85, 1.85, 1.85, 1.85]
//const coefQ = [1.53, 1.53, 1.53, 1.53, 1.53, 1.53, 1.53, 1.53, 1.53, 1.53, 1.56, 1.5, 1.21, 1, 0.7]
const coefQ = [
  1.45, 1.45, 1.45, 1.45, 1.45,
  1.45, 1.45, 1.45, 1.45, 1.45,
  1.40, 1.35, 1.25, 1.10, 0.90
]
const eq3range = [185, 1300, 5500]// freq for Eq3
const coefQ3 = [0.82, 0.4, 0.82]//Q for graphic EQ3
const eq3type = ["Lowshelf2", "Peaking", "Highshelf2"] //Filter type for EQ3
const getEq15FilterType = (index) => {
  if (index === 0) return 'Lowshelf2';
  if (index === eq15range.length - 1) return 'Highshelf2';
  return 'Peaking';
};
const buildEq15Filters = (gains, scope, mutes, bypassed) => {
  const gainValues = Array.isArray(gains) ? gains : String(gains).split(',');
  return gainValues.map((gain, index) => {
    const eqval = (bypassed || mutes[index] === '1') ? 0 : gain;
    return `Eq${index}|${getEq15FilterType(index)}|${scope}|${eq15range[index]},${eqval},${coefQ[index]}|`;
  }).join('');
};
const sv = 34300 // sound velocity cm/s
const logPrefix = "FusionDsp - "
const fileStreamParams = "/tmp/fusiondsp_stream_params.log";
const peqGraphPort = 10015;
const startupDelayMs = 500;

const configReloadDebounceMs = 250;
const camillaReloadTimeoutMs = 10000;
const maxPeqRequestBodyBytes = 32 * 1024;

const { computePeakCombinedGain } = require('./biquad-utils');

function runFile(command, args, options) {
  return new Promise((resolve, reject) => {
    execFile(command, args, options || {}, (error, stdout, stderr) => {
      if (error) {
        error.stderr = stderr;
        reject(error);
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

function waitForStartupDelay(plugin, delayMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      plugin._startupDelayTimer = null;
      plugin._resolveStartupDelay = null;
      resolve(true);
    }, delayMs);
    plugin._startupDelayTimer = timer;
    plugin._resolveStartupDelay = () => {
      clearTimeout(timer);
      plugin._startupDelayTimer = null;
      plugin._resolveStartupDelay = null;
      resolve(false);
    };
  });
}

function isSameOriginRequest(req, configuredAddress, port) {
  const requestOrigin = req.headers.origin;
  try {
    const requestUrl = new URL(`http://${req.headers.host}`);
    const configuredHost = new URL(`http://${configuredAddress}`).hostname.toLowerCase();
    const requestHost = requestUrl.hostname.toLowerCase();
    const socketAddress = req.socket && req.socket.localAddress;
    const normalizedSocketAddress = socketAddress
      ? socketAddress.toLowerCase().replace(/^::ffff:/, '')
      : '';
    const socketHost = normalizedSocketAddress.indexOf(':') !== -1
      ? `[${normalizedSocketAddress}]`
      : normalizedSocketAddress;
    const isTrustedHost = requestHost === configuredHost ||
      requestHost === socketHost ||
      requestHost === 'localhost' ||
      requestHost === '127.0.0.1' ||
      requestHost === '[::1]';
    if (!isTrustedHost || Number(requestUrl.port || 80) !== port ||
      requestUrl.username !== '' || requestUrl.password !== '') {
      return false;
    }

    if (!requestOrigin) return req.method !== 'POST';

    const originUrl = new URL(requestOrigin);
    return originUrl.protocol === 'http:' &&
      originUrl.origin === requestUrl.origin &&
      originUrl.username === '' &&
      originUrl.password === '';
  } catch (error) {
    return false;
  }
}

function readPeqRequestBody(req, res, callback) {
  const contentLength = Number(req.headers['content-length']);
  if (Number.isFinite(contentLength) && contentLength > maxPeqRequestBodyBytes) {
    res.writeHead(413, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Request body too large' }));
    req.resume();
    return;
  }

  let bodyBytes = 0;
  let tooLarge = false;
  const chunks = [];
  req.on('data', (chunk) => {
    bodyBytes += chunk.length;
    if (bodyBytes > maxPeqRequestBodyBytes) {
      tooLarge = true;
      chunks.length = 0;
      if (!res.headersSent) {
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Request body too large' }));
      }
      return;
    }
    if (!tooLarge) chunks.push(chunk);
  });
  req.on('end', () => {
    if (!tooLarge && !res.writableEnded) {
      callback(Buffer.concat(chunks).toString('utf8'));
    }
  });
}

// Define the Parameq class
module.exports = FusionDsp;

function FusionDsp(context) {
  const self = this;
  self.context = context;
  self.commandRouter = self.context.coreCommand;
  self.logger = self.commandRouter.logger;
  this.context = context;
  this.commandRouter = this.context.coreCommand;
  this.logger = this.context.logger;
  this.configManager = this.context.configManager;
};

FusionDsp.prototype.onVolumioStart = function () {
  const self = this;
  let configFile = this.commandRouter.pluginManager.getConfigurationFile(this.context, 'config.json');
  let VConf;
  try {
    VConf = require('/volumio/node_modules/v-conf');
  } catch (error) {
    VConf = require('v-conf');
  }
  this.config = new VConf();
  this.config.loadFile(configFile);
  return libQ.resolve();
};

FusionDsp.prototype.onStart = function () {
  const self = this;

  if (self._startupPromise) {
    return libQ.resolve(self._startupPromise);
  }
  try {
    self._isStopping = false;
    self.isStopping = false;
    if (!self.checkCamillaBinary()) {
      const error = new Error(logPrefix + " CamillaDSP binary check failed. Plugin startup aborted.");
      self.logger.error(logPrefix + error.message);
      return libQ.reject(error);
    }
    self.config.set('testclipping', false);

    self.commandRouter.loadI18nStrings();
    crossover.startServer(self); // page available from startup
    self.commandRouter.executeOnPlugin('audio_interface', 'alsa_controller', 'updateALSAConfigFile');

    // if mixer set to none, do not show loudness settings
    var mixt = this.getAdditionalConf('audio_interface', 'alsa_controller', 'mixer_type');

    self.logger.info(logPrefix + ' mixtype--------------------- ' + mixt)
    if (mixt == 'None') {
      self.config.set('loudness', false)
      self.config.set('showloudness', false)

    } else {
      self.config.set('showloudness', true)
    }
  } catch (error) {
    return libQ.reject(error);
  }

  const startupPromise = (async function () {
    try {
      await self.loadalsastuff();
      if (self._isStopping) return;

      await self._doCreateCamilladspfile(null, true);
      if (self._isStopping) return;

      // Returns false until checksamplerate is set up, so CamillaDSP
      // falls back to a plain respawn.
      self.camillaProcess = new CamillaDsp(self.logger, function () {
        if (!self.readStreamParams) return false;
        self.readStreamParams();
        return true;
      });
      // Starting now would use a guessed rate, and a waiting stream would
      // make CamillaDSP grab the DAC before hwinfo probes it. checksamplerate
      // starts it once a stream reports its rate.
      self.camillaProcess.waitForStream();

      await self.hwinfo();
      if (self._isStopping) return;

      await self.purecamillagui();
      if (self._isStopping) return;

      self.getIP();
      if (['PEQ', 'EQ15', '2XEQ15'].includes(self.config.get('selectedsp'))) {
        self.startPeqGraphServer();
      }
      self.volumioState();
      self.reportFusionEnabled();
      self.checksamplerate();
      // A player may already be streaming, e.g. when Volumio restarts mid-track.
      if (self._pendingStreamParams ||
        (self.camillaProcess && self.camillaProcess.streamIsOpen())) {
        self.readStreamParams();
      }

      if (self.config.get('loudness')) {
        self.sendvolumelevel();
      }
    } catch (error) {
      self.logger.error(logPrefix + ' Startup failed: ' + error.message);
      if (self.camillaProcess) {
        self.camillaProcess.stop();
        self.camillaProcess = null;
      }
      self.stopPeqGraphServer();
      try {
        await runFile('/usr/bin/sudo', ['/bin/systemctl', 'stop', 'fusiondsp.service'], {
          uid: 1000,
          gid: 1000
        });
      } catch (stopError) {
        self.logger.error(logPrefix + ' Failed to stop FusionDsp service after startup error: ' + stopError.message);
      }
      throw error;
    }
  })();
  self._startupPromise = startupPromise;

  return libQ.resolve(startupPromise.finally(() => {
    if (self._startupPromise === startupPromise) {
      self._startupPromise = null;
    }
  }));
};

FusionDsp.prototype.onStop = function () {
  const self = this;

  return libQ.resolve((async function () {
    self._isStopping = true;
    if (self._stopSampleRateWatcher) {
      self._stopSampleRateWatcher();
    }
    crossover.stopServer();
    if (self._configReloadDebounceTimeout) {
      clearTimeout(self._configReloadDebounceTimeout);
      self._configReloadDebounceTimeout = null;
      const error = new Error('Plugin stopped before the pending CamillaDSP reload completed');
      (self._configReloadWaiters || []).forEach((waiter) => waiter.reject(error));
      self._configReloadWaiters = [];
    }
    if (self._resolveStartupDelay) {
      self._resolveStartupDelay();
    }

    if (self._startupPromise) {
      try {
        await self._startupPromise;
      } catch (error) {
        self.logger.error(logPrefix + ' Startup did not complete before shutdown: ' + error.message);
      }
    }

    self.commandRouter.executeOnPlugin('music_service', 'mpd', 'pause');
    // Stop WebSocket monitoring and clear intervals
    if (self.stopClippedSamplesMonitor) {
      self.logger.info(logPrefix + ' Stopping clipped samples monitor');
      self.stopClippedSamplesMonitor();
    }

    self._volumioStateHandler = null;
    self._lastVolumioState = null;

    self.logger.info(logPrefix + ' Stopping FusionDsp service');
    if (self.camillaProcess) {
      self.camillaProcess.stop();
      self.camillaProcess = null;
    }

    self.stopPeqGraphServer();

    try {
      await runFile('/usr/bin/sudo', ['/bin/systemctl', 'stop', 'fusiondsp.service'], {
        uid: 1000,
        gid: 1000
      });
      self.reportFusionDisabled();
    } catch (error) {
      self.logger.error(logPrefix + ' Error in stopping FusionDsp service: ' + error.message);
    }
  })());
};

FusionDsp.prototype.checkCamillaBinary = function () {
  const self = this
  const binary = "/data/plugins/audio_interface/fusiondsp/camilladsp";

  if (!fs.existsSync(binary)) {
    self.logger.error(logPrefix + " CamillaDSP binary NOT found. DSP disabled.");
    setTimeout(function () {

      self.commandRouter.pushToastMessage(
        'error',
        'FusionDsp',
        '❌ The plugin is installed but CamillaDSP binary is missing. DSP disabled, Please reinstall the plugin!'
      );
    }, 2200);
    // self.onStop();  
    //    self.commandRouter.disableAndStopPlugin('audio_interface', 'fusiondsp');
    // self.refreshUI()

    return false;
  } else {

    this.logger.info(logPrefix + " CamillaDSP binary found.");
    return true;
  }
};


FusionDsp.prototype.onRestart = function () {
  const self = this;
};

FusionDsp.prototype.onInstall = function () {
  const self = this;
};

FusionDsp.prototype.onUninstall = function () {
  const self = this;
};

FusionDsp.prototype.getI18nFile = function (langCode) {
  const i18nFiles = fs.readdirSync(path.join(__dirname, 'i18n'));
  const langFile = 'strings_' + langCode + '.json';

  // check for i18n file fitting the system language
  if (i18nFiles.some(function (i18nFile) { return i18nFile === langFile; })) {
    return path.join(__dirname, 'i18n', langFile);
  }
  // return default i18n file
  return path.join(__dirname, 'i18n', 'strings_en.json');
}

FusionDsp.prototype.loadalsastuff = function () {
  const self = this;
  return (async function () {
    try {
      await fs.ensureFile(fileStreamParams);
      await fs.chmod(fileStreamParams, 0o666);
      await fs.ensureFile('/tmp/camilladsp.log');
      await fs.chmod('/tmp/camilladsp.log', 0o666);
      const fifoPath = '/tmp/fusiondspfifo';
      let fifoStats;

      try {
        fifoStats = await fs.lstat(fifoPath);
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;

        try {
          await runFile('/usr/bin/mkfifo', ['-m', '646', fifoPath], {
            uid: 1000,
            gid: 1000
          });
        } catch (createError) {
          // Another plugin process may have created it between lstat and mkfifo.
          try {
            fifoStats = await fs.lstat(fifoPath);
          } catch {
            throw createError;
          }
          if (!fifoStats.isFIFO()) throw createError;
        }
        if (!fifoStats) {
          fifoStats = await fs.lstat(fifoPath);
        }
      }

      if (!fifoStats.isFIFO()) {
        throw new Error(fifoPath + ' exists but is not a FIFO');
      }
      await fs.chmod(fifoPath, 0o646);
    } catch (err) {
      self.logger.error(logPrefix + ' ----failed to create fusiondspfifo :' + err);
      throw err;
    }
  })();
};
//------------------Hw detection--------------------

//here we detect hw info
FusionDsp.prototype.hwinfo = function () {
  const self = this;

  return runFile('/data/plugins/audio_interface/fusiondsp/hw_params', ['volumioHw'], {
    uid: 1000,
    gid: 1000,
    encoding: 'utf8'
  }).then(async function (result) {
    const hwinfo = result.stdout;
    await fs.writeFile('/data/configuration/audio_interface/fusiondsp/hwinfo.json', hwinfo, 'utf8');
    try {
      const hwinfoJSON = JSON.parse(hwinfo);
      const samplerates = hwinfoJSON.samplerates.value;
      self.logger.info(logPrefix + ' Detected hardware sample rates: ' + samplerates);
      self.config.set('probesmplerate', samplerates);
    } catch (err) {
      self.logger.error(logPrefix + ' Error reading hwinfo.json, detection failed :', err);
    }
  }).catch((err) => {
    self.logger.error(logPrefix + ' ----Hw detection failed :' + err);
    throw err;
  });
};

FusionDsp.prototype.stopClippedSamplesMonitor = function () {
  // Set a flag to indicate stopping
  this.isStopping = true;
  this._clippingMonitorState = 'stopped';
  this._clippingMonitorRequested = false;

  // Clear any pending reconnect timer
  if (this.monitorReconnectTimer) {
    clearTimeout(this.monitorReconnectTimer);
    this.monitorReconnectTimer = null;
  }

  // Clear the interval for periodic commands
  if (this.monitorIntervalId) {
    clearInterval(this.monitorIntervalId);
    this.monitorIntervalId = null; // Ensure it's reset
  }

  // Close the WebSocket connection if it's open
  if (this.monitorConnection) {
    try {
      this.monitorConnection.close();
    } catch (e) {
      // ignore
    }
    this.monitorConnection = null; // Reset the connection
  }

  // Log that the monitor has been stopped
  this.logger.info(logPrefix + ' Clipped samples monitor stopped');
};

FusionDsp.prototype.volumioState = function () {
  const self = this;
  if (self._volumioStateHandler) {
    return;
  }

  self._volumioStateHandler = function (data) {
    const status = data && data.status;

    if (self._lastVolumioState === status) {
      return;
    }
    self._lastVolumioState = status;

    // Check if the state is "play"
    if (status === 'play') {
      self.logger.info(logPrefix + ' Volumio is playing');
      self.monitorClippedSamples(); // Start monitoring clipped samples
    } else {
      self.logger.info(logPrefix + ' Volumio is not playing');
      if (self.stopClippedSamplesMonitor) {
        self.stopClippedSamplesMonitor(); // Stop monitoring if not playing
      }
    }
  };

  self.commandRouter.addCallback('volumioPushState', self._volumioStateHandler);
  const state = self.commandRouter.volumioGetState();
  if (state) self._volumioStateHandler(state);
};

// Configuration methods------------------------------------------------------------------------

FusionDsp.prototype.getUIConfig = function () {
  const self = this;
  let defer = libQ.defer();
  const langCode = this.commandRouter.sharedVars.get('language_code');

  self.commandRouter.i18nJson(path.join(__dirname, 'i18n', 'strings_' + langCode + '.json'),
    path.join(__dirname, 'i18n', 'strings_en.json'),
    path.join(__dirname, 'UIConfig.json'))


    .then(function (uiconf) {

      try {
        const ncontent = self.config.get('nbreq');
        const effect = self.config.get('effect');
        const selectedsp = self.config.get('selectedsp');

        // Section 0: DSP Options
        configureDspOptions(self, uiconf, selectedsp);

        // Section 1: Main Configuration
        configureSection1(self, uiconf, selectedsp, ncontent, effect);

        // Section 2: Preset Selection
        configurePresetSelection(self, uiconf, selectedsp);

        // Section 3: Manage Preset (rename)
        // Section 4: Preset Actions (duplicate/delete)
        configureManagePreset(self, uiconf);

        // Section 5: Save Preset
        uiconf.sections[5].content[0].value = self.config.get('renpreset');

        // Section 6: Import EQ
        configureImportEq(self, uiconf);

        // Section 7: Local EQ Import
        configureLocalEqImport(self, uiconf);

        // Section 8: Resampling
        configureResampling(self, uiconf);

        // Section 9: DRC Configuration
        configureDrc(self, uiconf);

        // Section 9: Tools
        configureTools(self, uiconf);

        // Section 10: VeryAdvSet
        configureVeryAdvSet(self, uiconf);


        crossover.configureUI(self, uiconf);

        defer.resolve(uiconf);
      } catch (e) {
        self.logger.error(logPrefix + ' Error: ' + e);
        defer.reject(new Error());
      }
    }).fail(function (e) {
      self.logger.error(logPrefix + ' Error: ' + e);
      defer.reject(new Error());
    });

  return defer.promise;
};

// Helper Functions
function configureDspOptions(self, uiconf, selectedsp) {
  const dsplabel = getDspLabel(self, selectedsp);
  const isArmv6l = fs.existsSync('/data/plugins/audio_interface/fusiondsp/cpuarmv6l');
  const dspOptions = getDspOptions(self, isArmv6l);

  self.configManager.setUIConfigParam(uiconf, 'sections[0].content[0].value.value', selectedsp);
  self.configManager.setUIConfigParam(uiconf, 'sections[0].content[0].value.label', dsplabel);
  dspOptions.forEach(option => {
    self.configManager.pushUIConfigParam(uiconf, 'sections[0].content[0].options', option);
  });
}

function getDspLabel(self, selectedsp) {
  const labels = {
    'EQ3': 'EQ3_LABEL',
    'EQ15': 'EQ15_LABEL',
    '2XEQ15': '2XEQ15_LABEL',
    'PEQ': 'PEQ_LABEL',
    'convfir': 'CONV_LABEL',
    'purecgui': 'Pure CamillaDsp gui'
  };
  if (selectedsp === 'crossover') return self.commandRouter.getI18nString('XO_LABEL');
  return labels[selectedsp] ? self.commandRouter.getI18nString(labels[selectedsp]) : 'EQ15';
}

function getDspOptions(self, isArmv6l) {
  const baseOptions = [
    { value: 'EQ3', label: self.commandRouter.getI18nString('EQ3_LABEL') },
    { value: 'EQ15', label: self.commandRouter.getI18nString('EQ15_LABEL') },
    { value: '2XEQ15', label: self.commandRouter.getI18nString('2XEQ15_LABEL') },
    { value: 'PEQ', label: self.commandRouter.getI18nString('PEQ_LABEL') }
  ];

  if (!isArmv6l) baseOptions.push({ value: 'crossover', label: self.commandRouter.getI18nString('XO_LABEL') });

  if (!isArmv6l) {
    baseOptions.push(
      { value: 'convfir', label: self.commandRouter.getI18nString('CONV_LABEL') },
      { value: 'purecgui', label: 'Pure CamillaDsp Gui' }
    );
  }
  return baseOptions;
}

function configureSection1(self, uiconf, selectedsp, ncontent, effect) {
  // Hide default content
  for (let i = 0; i < 5; i++) {
    uiconf.sections[1].content[i].hidden = true;
  }

  switch (selectedsp) {
    case 'PEQ':
      configurePeqSection(self, uiconf, ncontent);
      break;
    case 'EQ15':
    case '2XEQ15':
      configureEq15Section(self, uiconf, selectedsp);
      break;
    case 'EQ3':
      configureEq3Section(self, uiconf);
      break;
    case 'convfir':
      configureConvfirSection(self, uiconf);
      break;
    case 'purecgui':
      configurePureCamillaSection(self, uiconf);
      break;
  }

  configureMoreSettings(self, uiconf, selectedsp, effect);
}

function configurePeqSection(self, uiconf, ncontent) {
  uiconf.sections[9].hidden = true;
  uiconf.sections[11].hidden = true;

  const eqval = self.config.get('mergedeq') || '';
  const subtypex = eqval.toString().split('|');
  // const tnbreq = 10; // Assuming this is a constant from the original code

  for (let n = 1; n <= ncontent; n++) {
    const typeinui = subtypex[((n - 1) * 4) + 1] || 'None';
    const peqlabel = getPeqLabel(typeinui);
    const scopeinui = subtypex[((n - 1) * 4) + 2] || 'L+R';
    const eqinui = subtypex[((n - 1) * 4) + 3] || '0,0,0';

    const options = getPeqOptions(self);
    pushPeqConfig(self, uiconf, n, typeinui, peqlabel, scopeinui, eqinui, options);
  }

  if (ncontent <= tnbreq) addPeqButtons(self, uiconf, ncontent);
}

function getPeqLabel(typeinui) {
  const labelMap = {
    'None': 'None',
    'Peaking': 'Peaking Hz,dB,Q',
    'Peaking2': 'Peaking Hz,dB,bandwidth Octave',
    'Lowshelf': 'Lowshelf Hz,dB,slope dB/Octave',
    'Lowshelf2': 'Lowshelf Hz,dB,Q',
    'Highshelf': 'Highshelf Hz,dB,slope dB/Octave',
    'Highshelf2': 'Highshelf Hz,dB,Q',
    'Highpass': 'Highpass Hz,Q',
    'Lowpass': 'Lowpass Hz,Q',
    'LowpassFO': 'LowpassFO Hz',
    'HighpassFO': 'HighpassFO Hz',
    'LowshelfFO': 'LowshelfFO Hz,dB',
    'HighshelfFO': 'HighshelfFO Hz,dB',
    'Notch': 'Notch Hz,Q',
    'Notch2': 'Notch Hz,bandwidth Octave',
    'LinkwitzTransform': 'LinkwitzTransform Fa Hz,Qa,FT Hz,Qt',
    'ButterworthHighpass': 'ButterworthHighpass Hz, order',
    'ButterworthLowpass': 'ButterworthLowpass Hz, order',
    'Tilt': 'Tilt dB'
  };
  return labelMap[typeinui] || 'None';
}

function getPeqOptions(self) {
  return [
    { value: 'None', label: 'None' },
    { value: 'Peaking', label: 'Peaking Hz,dB,Q' },
    { value: 'Peaking2', label: 'Peaking Hz,dB,bandwidth Octave' },
    { value: 'Lowshelf', label: 'Lowshelf Hz,dB,slope dB/Octave' },
    { value: 'Lowshelf2', label: 'Lowshelf Hz,dB,Q' },
    { value: 'Highshelf', label: 'Highshelf Hz,dB,slope dB/Octave' },
    { value: 'Highshelf2', label: 'Highshelf Hz,dB,Q' },
    { value: 'LowshelfFO', label: 'LowshelfFO Hz,dB' },
    { value: 'HighshelfFO', label: 'HighshelfFO Hz,dB' },
    { value: 'Notch', label: 'Notch Hz,Q' },
    { value: 'Notch2', label: 'Notch Hz,bandwidth Octave' },
    { value: 'Highpass', label: 'Highpass Hz,Q' },
    { value: 'Lowpass', label: 'Lowpass Hz,Q' },
    { value: 'HighpassFO', label: 'HighpassFO Hz' },
    { value: 'LowpassFO', label: 'LowpassFO Hz' },
    { value: 'LinkwitzTransform', label: 'Linkwitz Transform Fa Hz,Qa,FT Hz,Qt' },
    { value: 'ButterworthHighpass', label: 'ButterworthHighpass Hz, order' },
    { value: 'ButterworthLowpass', label: 'ButterworthLowpass Hz, order' },
    { value: 'Tilt', label: 'Tilt dB' },
    { value: 'Remove', label: 'Remove' }
  ];
}

function pushPeqConfig(self, uiconf, n, typeinui, peqlabel, scopeinui, eqinui, options) {
  uiconf.sections[1].content.push({
    id: `type${n}`,
    element: 'select',
    label: `Type Eq${n}`,
    doc: self.commandRouter.getI18nString('TYPEEQ_DOC'),
    value: { value: typeinui, label: peqlabel },
    options: options,
    visibleIf: { field: 'showeq', value: true }
  }, {
    id: `scope${n}`,
    element: 'select',
    doc: self.commandRouter.getI18nString('EQSCOPE_DOC'),
    label: `${self.commandRouter.getI18nString('EQSCOPE')}${n}`,
    value: { value: scopeinui, label: scopeinui },
    options: [{ value: 'L+R', label: 'L+R' }, { value: 'L', label: 'L' }, { value: 'R', label: 'R' }],
    visibleIf: { field: 'showeq', value: true }
  }, {
    id: `eq${n}`,
    element: 'input',
    doc: self.commandRouter.getI18nString('EQ_DOC'),
    label: `Eq ${n}`,
    value: eqinui,
    visibleIf: { field: 'showeq', value: true }
  });

  uiconf.sections[1].saveButton.data.push(`eq${n}`, `type${n}`, `scope${n}`);
}

function addPeqButtons(self, uiconf, ncontent) {
  const buttons = [{
    id: 'addeq',
    element: 'button',
    label: self.commandRouter.getI18nString('ADD_EQ'),
    doc: self.commandRouter.getI18nString('ADD_EQ_DESC'),
    onClick: { type: 'plugin', endpoint: 'audio_interface/fusiondsp', method: 'addeq', data: [] },
    visibleIf: { field: 'showeq', value: true }
  }];

  if (ncontent > 1) {
    buttons.push({
      id: 'removeeq',
      element: 'button',
      label: self.commandRouter.getI18nString('REMOVE_EQ'),
      doc: self.commandRouter.getI18nString('REMOVE_EQ_DESC'),
      onClick: { type: 'plugin', endpoint: 'audio_interface/fusiondsp', method: 'removeeq', data: [] },
      visibleIf: { field: 'showeq', value: true }
    }, {
      id: 'removealleq',
      element: 'button',
      label: self.commandRouter.getI18nString('REMOVEALL_EQ'),
      doc: self.commandRouter.getI18nString('REMOVEALL_EQ_DESC'),
      onClick: { type: 'plugin', endpoint: 'audio_interface/fusiondsp', method: 'removealleq', data: [] },
      visibleIf: { field: 'showeq', value: true }
    });
  }

  const IPaddress = self.config.get('address');
  const showPeqCurveButton = {

    id: 'showpeqcurve',
    element: 'button',
    label: self.commandRouter.getI18nString('SHOW_PEQ_CURVE'),
    doc: self.commandRouter.getI18nString('SHOW_PEQ_CURVE_DOC'),
    onClick: { type: 'openUrl', url: `http://${IPaddress}:10015` }

  };

  buttons.push({
    id: 'resetpeq',
    element: 'button',
    label: self.commandRouter.getI18nString('RESET_PEQ'),
    doc: self.commandRouter.getI18nString('RESET_PEQ_DOC'),
    onClick: { type: 'plugin', endpoint: 'audio_interface/fusiondsp', method: 'resetPeqToSaved', data: [] },
    visibleIf: { field: 'showeq', value: true }
  }, showPeqCurveButton);

  uiconf.sections[1].content.push(...buttons.filter(button => button.id !== 'showpeqcurve'));
  uiconf.sections[1].content.unshift(showPeqCurveButton);
}

function configureEq15Section(self, uiconf, selectedsp) {
  uiconf.sections[11].hidden = true;
  uiconf.sections[6].hidden = true;
  uiconf.sections[7].hidden = true;
  uiconf.sections[9].hidden = true;
  const IPaddress = self.config.get('address');

  const listeq = selectedsp === 'EQ15' ? ['geq15'] : ['geq15', 'x2geq15'];
  const eqtext = selectedsp === 'EQ15'
    ? self.commandRouter.getI18nString('LANDRCHAN')
    : `${self.commandRouter.getI18nString('LEFTCHAN')},${self.commandRouter.getI18nString('RIGHTCHAN')}`;
  uiconf.sections[1].content.push({
    id: 'showpeqcurve',
    element: 'button',
    label: self.commandRouter.getI18nString('SHOW_PEQ_CURVE'),
    doc: self.commandRouter.getI18nString('SHOW_PEQ_CURVE_DOC'),
    onClick: { type: 'openUrl', url: `http://${IPaddress}:10015` }

    // visibleIf: { field: 'showeq', value: true }
  });

  listeq.forEach((eq, i) => {
    const neq = eqtext.split(',')[i];
    const geq15 = self.config.get(eq).split(',');
    const muteKey = eq === 'x2geq15' ? 'x2geq15mute' : 'geq15mute';
    const mutedBands = (self.config.get(muteKey) || '0,0,0,0,0,0,0,0,0,0,0,0,0,0,0').split(',');

    const bars = eq15range.map((label, idx) => ({
      min: -10,
      max: 10,
      step: '0.5',
      value: geq15[idx],
      ticksLabels: [mutedBands[idx] === '1' ? label + ' [M]' : label],
      tooltip: 'show',
      muted: mutedBands[idx] === '1'
    }));

    uiconf.sections[1].content.push({
      id: eq,
      element: 'equalizer',
      label: neq,
      description: '',
      doc: self.commandRouter.getI18nString('DOCEQ'),
      visibleIf: { field: 'showeq', value: true },
      config: { orientation: 'vertical', bars }
    });
    uiconf.sections[1].saveButton.data.push(eq);
  });

  uiconf.sections[1].content.push({
    id: 'reset',
    element: 'button',
    label: self.commandRouter.getI18nString('RESETEQ'),
    doc: self.commandRouter.getI18nString('RESETEQ_DOC'),
    onClick: { type: 'plugin', endpoint: 'audio_interface/fusiondsp', method: 'reseteq', data: [] },
    visibleIf: { field: 'showeq', value: true }
  });
}

function configureEq3Section(self, uiconf) {
  for (let i = 2; i <= 12; i++) uiconf.sections[i].hidden = true;

  const geq3 = self.config.get('geq3').split(',');
  const mutedBands = (self.config.get('geq3mute') || '0,0,0').split(',');
  const eq3Labels = [self.commandRouter.getI18nString('EQ3_LOW'), self.commandRouter.getI18nString('EQ3_MID'), self.commandRouter.getI18nString('EQ3_HIGH')];
  const bars = [
    { min: -10, max: 10, step: '0.5', value: geq3[0], ticksLabels: [mutedBands[0] === '1' ? eq3Labels[0] + ' [M]' : eq3Labels[0]], tooltip: 'show', muted: mutedBands[0] === '1' },
    { min: -10, max: 10, step: '0.5', value: geq3[1], ticksLabels: [mutedBands[1] === '1' ? eq3Labels[1] + ' [M]' : eq3Labels[1]], tooltip: 'show', muted: mutedBands[1] === '1' },
    { min: -10, max: 10, step: '0.5', value: geq3[2], ticksLabels: [mutedBands[2] === '1' ? eq3Labels[2] + ' [M]' : eq3Labels[2]], tooltip: 'show', muted: mutedBands[2] === '1' }
  ];

  uiconf.sections[1].content.push({
    id: 'geq3',
    element: 'equalizer',
    label: self.commandRouter.getI18nString('LANDRCHAN'),
    description: '',
    doc: self.commandRouter.getI18nString('DOCEQ'),
    config: { orientation: 'vertical', bars }
  });
  uiconf.sections[1].saveButton.data.push('geq3');
}
function configureConvfirSection(self, uiconf) {
  // self.logger.info(logPrefix + 'Configuring convfir section');

  // Ensure section 1 is visible and reset content
  uiconf.sections[1].hidden = false;
  uiconf.sections[6].hidden = true;
  uiconf.sections[7].hidden = true;
  uiconf.sections[11].hidden = true;

  // Clear existing content to avoid conflicts
  uiconf.sections[1].content = [];
  uiconf.sections[1].saveButton = uiconf.sections[1].saveButton || { data: [] };

  // Left Filter
  const leftFilterValue = self.config.get('leftfilter') || 'None';
  const leftFilterLabel = leftFilterValue.replace('$samplerate$', 'variable samplerate');
  uiconf.sections[1].content.push({
    id: 'leftfilter',
    element: 'select',
    label: self.commandRouter.getI18nString('LEFT_FILTER') || 'Left Filter',
    doc: self.commandRouter.getI18nString('DOC_LFILTER') || 'Select left channel convolution filter',
    value: { value: leftFilterValue, label: leftFilterLabel },
    options: []
  });

  // Left Attenuation
  const leftAttValue = self.config.get('attenuationl') || 0;
  uiconf.sections[1].content.push({
    id: 'attenuationl',
    element: 'select',
    label: self.commandRouter.getI18nString('L_ATTENUATION') || 'Left Attenuation',
    doc: self.commandRouter.getI18nString('DOC_LATT') || 'Set left channel attenuation (dB)',
    value: { value: leftAttValue, label: leftAttValue.toString() },
    options: []
  });

  // Right Filter
  const rightFilterValue = self.config.get('rightfilter') || 'None';
  const rightFilterLabel = rightFilterValue.replace('$samplerate$', 'variable samplerate');
  uiconf.sections[1].content.push({
    id: 'rightfilter',
    element: 'select',
    label: self.commandRouter.getI18nString('RIGHT_FILTER') || 'Right Filter',
    doc: self.commandRouter.getI18nString('DOC_RFILTER') || 'Select right channel convolution filter',
    value: { value: rightFilterValue, label: rightFilterLabel },
    options: []
  });

  // Right Attenuation
  const rightAttValue = self.config.get('attenuationr') || 0;
  uiconf.sections[1].content.push({
    id: 'attenuationr',
    element: 'select',
    label: self.commandRouter.getI18nString('R_ATTENUATION') || 'Right Attenuation',
    doc: self.commandRouter.getI18nString('DOC_LATT') || 'Set right channel attenuation (dB)',
    value: { value: rightAttValue, label: rightAttValue.toString() },
    options: []
  });

  // Enable Clip Detection
  uiconf.sections[1].content.push({
    id: 'enableclipdetect',
    element: 'switch',
    label: self.commandRouter.getI18nString('DETECT_CLIPPING') || 'Enable Clip Detection',
    doc: self.commandRouter.getI18nString('DOC_DETECT_CLIPPING') || 'Enable clipping detection',
    value: self.config.get('enableclipdetect') || false
  });

  // Populate attenuation options (0 to 21.5 dB in 0.5 steps)
  for (let n = 0; n < 22; n += 0.5) {
    const option = { value: n, label: n.toString() };
    self.configManager.pushUIConfigParam(uiconf, 'sections[1].content[1].options', option); // Left attenuation
    self.configManager.pushUIConfigParam(uiconf, 'sections[1].content[3].options', option); // Right attenuation
  }

  // Populate filter options
  const filterfolder = self.filterfolder || '/data/INTERNAL/FusionDsp/filters'; // Define default if not set
  try {
    const items = fs.readdirSync(filterfolder).length > 0 ? fs.readdirSync(filterfolder) : [];
    const filterOptions = ['None', ...items].map(item => ({ value: item, label: item }));
    filterOptions.forEach(option => {
      self.configManager.pushUIConfigParam(uiconf, 'sections[1].content[0].options', option); // Left filter
      self.configManager.pushUIConfigParam(uiconf, 'sections[1].content[2].options', option); // Right filter
    });
  } catch (e) {
    self.logger.error(logPrefix + ' Cannot read filter folder: ' + e);
    const defaultOption = { value: 'None', label: 'None' };
    self.configManager.pushUIConfigParam(uiconf, 'sections[1].content[0].options', defaultOption);
    self.configManager.pushUIConfigParam(uiconf, 'sections[1].content[2].options', defaultOption);
  }

  // Update save button data
  uiconf.sections[1].saveButton.data = [
    'leftfilter',
    'attenuationl',
    'rightfilter',
    'attenuationr',
    'enableclipdetect'
  ];
}

function configurePureCamillaSection(self, uiconf) {
  for (let i = 1; i <= 10; i++) uiconf.sections[i].hidden = true;

  const IPaddress = self.config.get('address');
  const purecamillainstalled = self.config.get('purecgui');

  if (purecamillainstalled) {
    uiconf.sections[11].content.push({
      id: 'camillagui',
      element: 'button',
      label: 'Access to Camilla Gui',
      doc: 'CamillaGui',
      onClick: { type: 'openUrl', url: `http://${IPaddress}:5011` }
    });
  } else {
    uiconf.sections[11].content.push({
      id: 'installcamillagui',
      element: 'button',
      label: 'First use. Install Camilla GUI',
      doc: 'First use. Install Camilla GUI',
      onClick: { type: 'plugin', endpoint: 'audio_interface/fusiondsp', method: 'installcamillagui', data: [] }
    });
  }
}

function configureMoreSettings(self, uiconf, selectedsp, effect) {
  const moresettings = self.config.get('moresettings');
  if (selectedsp !== 'EQ3') {
    uiconf.sections[1].content.push({
      id: moresettings ? 'lesssettings' : 'moresettings',
      element: 'button',
      label: self.commandRouter.getI18nString(moresettings ? 'LESS_SETTINGS' : 'MORE_SETTINGS'),
      doc: self.commandRouter.getI18nString(moresettings ? 'LESS_SETTINGS_DOC' : 'MORE_SETTINGS_DOC'),
      onClick: { type: 'plugin', endpoint: 'audio_interface/fusiondsp', method: moresettings ? 'lesssettings' : 'moresettings', data: [] },
      visibleIf: { field: 'showeq', value: true }
    });
  }

  if (moresettings) configureAdvancedSettings(self, uiconf, selectedsp);

  configureEffectControls(self, uiconf, effect);
  if (selectedsp !== 'EQ3') configureFinalSettings(self, uiconf);
}

function configureAdvancedSettings(self, uiconf, selectedsp) {


  const controls = [
    ...(selectedsp !== 'convfir' ? [{
      id: 'autoatt',
      element: 'switch',
      doc: self.commandRouter.getI18nString('AUTO_ATT_DOC'),
      label: self.commandRouter.getI18nString('AUTO_ATT') + ' (' + ((Number(self.config.get('gainapplied')) || 0).toFixed(1)) + '\u200CdB)',
      // label: self.commandRouter.getI18nString('AUTO_ATT') + ' (' + (Number(self.config.get('gainapplied')) || 0) + ' dB)',
      value: self.config.get('autoatt'),
  //    visibleIf: { field: 'showeq', value: true }
    }] : []),
    { id: 'monooutput', element: 'switch', doc: self.commandRouter.getI18nString('MONOOUTPUT_DOC'), label: self.commandRouter.getI18nString('MONOOUTPUT'), value: self.config.get('monooutput'), visibleIf: { field: 'showeq', value: true } },
    { id: 'permutchannel', element: 'switch', doc: self.commandRouter.getI18nString('PERMUT_CHANNEL_DOC'), label: self.commandRouter.getI18nString('PERMUT_CHANNEL'), value: self.config.get('permutchannel'), visibleIf: { field: 'showeq', value: true } },
    { id: 'muteleft', element: 'switch', doc: self.commandRouter.getI18nString('MUTE_LEFT_DOC'), label: self.commandRouter.getI18nString('MUTE_LEFT'), value: self.config.get('muteleft'), visibleIf: { field: 'showeq', value: true } },
    { id: 'muteright', element: 'switch', doc: self.commandRouter.getI18nString('MUTE_RIGHT_DOC'), label: self.commandRouter.getI18nString('MUTE_RIGHT'), value: self.config.get('muteright'), visibleIf: { field: 'showeq', value: true } },
    { id: 'crossfeed', element: 'select', doc: self.commandRouter.getI18nString('CROSSFEED_DOC'), label: self.commandRouter.getI18nString('CROSSFEED'), value: getCrossfeedValue(self), options: getCrossfeedOptions(), visibleIf: { field: 'showeq', value: true } },
    { id: 'crosstalkstrength', element: 'equalizer', label: self.commandRouter.getI18nString('CROSSTALK_STRENGTH'), doc: self.commandRouter.getI18nString('CROSSTALK_STRENGTH_DOC'), visibleIf: { field: 'crossfeed', value: 'cross_talk-can' }, config: { orientation: 'horizontal', bars: [{ value: getCrossfeedStrength(self), ticks: [0, 1, 2], ticksLabels: ['Large---->Extra large', 'Very Large', 'Extra Large'], tooltip: 'hide' }] } }

  ];

  if (self.config.get('showloudness')) {
    controls.push(
      { id: 'loudness', element: 'switch', doc: self.commandRouter.getI18nString('LOUDNESS_DOC'), label: self.commandRouter.getI18nString('LOUDNESS'), value: self.config.get('loudness'), visibleIf: { field: 'showeq', value: true } },
      { id: 'loudnessthreshold', element: 'equalizer', label: self.commandRouter.getI18nString('LOUDNESS_THRESHOLD'), doc: self.commandRouter.getI18nString('LOUDNESS_THRESHOLD_DOC'), visibleIf: { field: 'showeq', value: true }, config: { orientation: 'horizontal', bars: [{ min: 10, max: 100, step: '1', value: self.config.get('loudnessthreshold'), ticksLabels: ['%'], tooltip: 'always' }] } },
      //{ id: 'loudnessstrength', element: 'equalizer', label: self.commandRouter.getI18nString('LOUDNESS_STRENGTH'), doc: self.commandRouter.getI18nString('LOUDNESS_STRENGTH_DOC'), visibleIf: { field: 'showeq', value: true }, config: { orientation: 'horizontal', bars: [{ min: 0, max: 2, step: '1', value: self.config.get('loudnessstrength'), ticks: [0, 1, 2], ticksLabels: ['Min', 'Medium', 'Max'], tooltip: 'show' }] } }
      { id: 'loudnessstrength', element: 'equalizer', label: self.commandRouter.getI18nString('LOUDNESS_STRENGTH'), doc: self.commandRouter.getI18nString('LOUDNESS_STRENGTH_DOC'), visibleIf: { field: 'showeq', value: true }, config: { orientation: 'horizontal', bars: [{ value: self.config.get('loudnessstrength'), ticks: [0, 1, 2, 3], ticksLabels: ['Min', 'Low', 'Medium', 'Max'], tooltip: 'hide' }] } }

    );
  }

  configureDelaySettings(self, uiconf);
  uiconf.sections[1].content.push(...controls);
}

function getCrossfeedValue(self) {
  let crossconfig = self.config.get('crossfeed');
  if (Array.isArray(crossconfig)) {
    crossconfig = crossconfig[0];
  }
  const labels = {
    'None': 'None',
    '-------headphone-----': '-------headphone-----',
    'bauer': 'Bauer 700Hz/4.5dB',
    'chumoy': 'Chu Moy 700Hz/6dB',
    'jameier': 'Jan Meier 650Hz/9.5dB',
    'linkwitz': 'Linkwitz 700Hz/2dB',
    'nc_11_30': 'Natural Crossfeed 1.1, 30 deg',
    'nc_11_50': 'Natural Crossfeed 1.1, 50 deg',
    'sadie_d1': 'SADIE D1 HRTF (KU100 Dummy Head)',
    'sadie_h15m': 'SADIE H15m HRTF (Human Subject)',
    '-------speakers-----': '-------speakers-----',
    'cross_talk-can': 'Cross Talk-Cancellation'

  };
  return { value: crossconfig, label: labels[crossconfig] || 'None' };
}

function isCrossfeedCrossTalkCan(self) {
  const crossconfig = self.config.get('crossfeed');
  return Array.isArray(crossconfig) ? crossconfig[0] === 'cross_talk-can' : crossconfig === 'cross_talk-can';
}

function getCrossfeedStrength(self) {
  const crossconfig = self.config.get('crossfeed');
  if (Array.isArray(crossconfig)) {
    return crossconfig[1] ?? 0;
  }
  return self.config.get('crosstalkstrength') ?? 0;
}

function getCrossfeedOptions() {
  return [
    { value: 'None', label: 'None' },
    { value: '-------headphone-----', label: '-------headphone-----' },
    { value: 'bauer', label: 'Bauer 700Hz/4.5dB' },
    { value: 'chumoy', label: 'Chu Moy 700Hz/6dB' },
    { value: 'jameier', label: 'Jan Meier 650Hz/9.5dB' },
    { value: 'linkwitz', label: 'Linkwitz 700Hz/2dB' },
    { value: 'nc_11_30', label: 'Natural Crossfeed 1.1, 30 deg' },
    { value: 'nc_11_50', label: 'Natural Crossfeed 1.1, 50 deg' },
    { value: 'sadie_d1', label: 'SADIE D1 HRTF (KU100 Dummy Head)' },
    { value: 'sadie_h15m', label: 'SADIE H15m HRTF (Human Subject)' },
    { value: '-------speakers-----', label: '-------speakers-----' },
    { value: 'cross_talk-can', label: 'Cross Talk-Cancellation' }
  ];
}

function configureDelaySettings(self, uiconf) {
  const manualdelay = self.config.get('manualdelay');
  const delayControls = manualdelay ? [
    { id: 'speakerdistance', element: 'button', label: self.commandRouter.getI18nString('DELAY_AUTO'), doc: self.commandRouter.getI18nString('DELAY_AUTO_DOC'), onClick: { type: 'plugin', endpoint: 'audio_interface/fusiondsp', method: 'speakerdistance', data: [] }, visibleIf: { field: 'showeq', value: true } },
    { id: 'delayscope', element: 'select', doc: self.commandRouter.getI18nString('DELAY_SCOPE_DOC'), label: self.commandRouter.getI18nString('DELAY_SCOPE'), value: { value: self.config.get('delayscope'), label: self.config.get('delayscope') }, options: [{ value: 'None', label: 'None' }, { value: 'L', label: 'L' }, { value: 'R', label: 'R' }, { value: 'L+R', label: 'L+R' }], visibleIf: { field: 'showeq', value: true } },
    { id: 'delay', element: 'input', type: 'number', label: self.commandRouter.getI18nString('DELAY_VALUE'), doc: self.commandRouter.getI18nString('DELAY_VALUE_DOC'), attributes: [{ placeholder: '0ms' }, { maxlength: 4 }, { min: 0 }, { max: 1000.1 }, { step: 1 }], value: self.config.get('delay'), visibleIf: { field: 'showeq', value: true } }
  ] : [
    { id: 'manualdelay', element: 'button', label: self.commandRouter.getI18nString('DELAY_MANUAL'), doc: self.commandRouter.getI18nString('DELAY_MANUAL_DOC'), onClick: { type: 'plugin', endpoint: 'audio_interface/fusiondsp', method: 'manualdelay', data: [] }, visibleIf: { field: 'showeq', value: true } },
    { id: 'ldistance', element: 'input', type: 'number', label: self.commandRouter.getI18nString('DELAY_LEFT_SPEAKER_DIST'), doc: self.commandRouter.getI18nString('DELAY_LEFT_SPEAKER_DIST_DOC'), attributes: [{ placeholder: '0 centimeter' }, { maxlength: 5 }, { min: 0 }, { step: 1 }], value: self.config.get('ldistance'), visibleIf: { field: 'showeq', value: true } },
    { id: 'rdistance', element: 'input', type: 'number', label: self.commandRouter.getI18nString('DELAY_RIGHT_SPEAKER_DIST'), doc: self.commandRouter.getI18nString('DELAY_RIGHT_SPEAKER_DIST_DOC'), attributes: [{ placeholder: '0 centimeter' }, { maxlength: 5 }, { min: 0 }, { step: 1 }], value: self.config.get('rdistance'), visibleIf: { field: 'showeq', value: true } }
  ];

  uiconf.sections[1].content.push(...delayControls);
  uiconf.sections[1].saveButton.data.push(...(manualdelay ? ['delay', 'delayscope'] : ['ldistance', 'rdistance']));
}

function configureEffectControls(self, uiconf, effect) {
  uiconf.sections[1].content.push({
    id: effect ? 'disableeffect' : 'enableeffect',
    element: 'button',
    label: self.commandRouter.getI18nString(effect ? 'DISABLE_EFFECT' : 'ENABLE_EFFECT'),
    doc: self.commandRouter.getI18nString(effect ? 'DISABLE_EFFECT_DESC' : 'ENABLE_EFFECT_DESC'),
    onClick: { type: 'plugin', endpoint: 'audio_interface/fusiondsp', method: effect ? 'disableeffect' : 'enableeffect', data: [] }
  });
}

function configureFinalSettings(self, uiconf) {
  if (self.config.get('moresettings')) {
    uiconf.sections[1].content.push({
      id: 'leftlevel',
      element: 'input',
      type: 'number',
      label: self.commandRouter.getI18nString('LEFTLEVEL'),
      doc: self.commandRouter.getI18nString('LEFTLEVEL_DESC'),
      visibleIf: { field: 'showeq', value: true },
      attributes: [{ placeholder: {} }, { maxlength: {} }, { min: -20 }, { max: 0 }, { step: 0.5 }],
      value: self.config.get('leftlevel')
    }, {
      id: 'rightlevel',
      element: 'input',
      type: 'number',
      label: self.commandRouter.getI18nString('RIGHTLEVEL'),
      doc: self.commandRouter.getI18nString('RIGHTLEVEL_DESC'),
      visibleIf: { field: 'showeq', value: true },
      attributes: [{ placeholder: {} }, { maxlength: {} }, { min: -20 }, { max: 0 }, { step: 0.5 }],
      value: self.config.get('rightlevel')
    });
  }

  uiconf.sections[1].content.push({
    id: 'showeq',
    element: 'switch',
    doc: self.commandRouter.getI18nString('SHOW_SETTINGS_DOC'),
    label: self.commandRouter.getI18nString('SHOW_SETTINGS'),
    value: self.config.get('showeq')
  });

  const saveData = ['autoatt', 'leftlevel', 'rightlevel', 'crossfeed', 'crosstalkstrength', 'monooutput', 'muteleft', 'muteright', 'permutchannel', 'showeq'];
  if (self.config.get('showloudness')) saveData.push('loudness', 'loudnessthreshold', 'loudnessstrength');
  uiconf.sections[1].saveButton.data.push(...saveData);
}

function configurePresetSelection(self, uiconf, selectedsp) {
  const value = self.config.get('usethispreset');
  const pFolder = `${presetFolder}/${selectedsp}`;
  const plabel = (self.config.get(`${selectedsp}preset`) || '').replace(/^\./, '').replace(/\.json$/, '');

  self.configManager.setUIConfigParam(uiconf, 'sections[2].content[0].value.value', value);
  self.configManager.setUIConfigParam(uiconf, 'sections[2].content[0].value.label', plabel);
  if (selectedsp != 'EQ3' && selectedsp != 'purecgui' && selectedsp != 'crossover') {
    try {
      const items = fs.readdirSync(pFolder);
      const itemsf = items.map(item => item.replace(/^\./, '').replace(/\.json$/, ''));

      if (items.length === 0) {
        // Default to 'No preset' if no items are found
        self.configManager.pushUIConfigParam(uiconf, 'sections[2].content[0].options', { value: 'No preset', label: 'No preset' });
      } else {
        items.forEach((item, i) => {
          self.configManager.pushUIConfigParam(uiconf, 'sections[2].content[0].options', { value: item, label: itemsf[i] });
        });
      }
    } catch (e) {
      self.logger.error(`${logPrefix} failed to read local file for preset: ${e}`);
    }
  }
}

function configureManagePreset(self, uiconf) {
  const selectedsp = self.config.get('selectedsp');
  const currentPreset = (self.config.get(selectedsp + 'preset') || '').replace(/^\./, '').replace(/\.json$/, '');
  if (currentPreset && currentPreset !== 'nopreset' && currentPreset !== 'no preset' && currentPreset !== 'no preset used') {
    uiconf.sections[3].content[0].value = currentPreset;
  } else {
    uiconf.sections[3].content[0].value = '';
  }
  if (selectedsp === 'EQ3' || selectedsp === 'purecgui') {
    uiconf.sections[3].hidden = true;
    uiconf.sections[4].hidden = true;
  }
}

function configureImportEq(self, uiconf) {
  const value = self.config.get('importeq');
  self.configManager.setUIConfigParam(uiconf, 'sections[6].content[0].value.value', value);
  self.configManager.setUIConfigParam(uiconf, 'sections[6].content[0].value.label', value);

  try {
    const listf = fs.readFileSync('/data/plugins/audio_interface/fusiondsp/downloadedlist.txt', 'utf8').split('\n');
    listf.slice(15).forEach((line, i) => {
      const [namel, linkl] = line.replace(/- \[/g, '').replace('](.', ',').slice(0, -1).split(',');
      self.configManager.pushUIConfigParam(uiconf, 'sections[6].content[0].options', { value: linkl, label: `${i + 1}  ${namel}` });
    });
  } catch (e) {
    self.logger.error(logPrfix + ' failed to read downloadedlist.txt: ' + e);
  }
}

function configureLocalEqImport(self, uiconf) {
  const value = self.config.get('importlocal');
  self.configManager.setUIConfigParam(uiconf, 'sections[7].content[0].value.value', value);
  self.configManager.setUIConfigParam(uiconf, 'sections[7].content[0].value.label', self.commandRouter.getI18nString('CHOOSE_LOCALEQ'));

  try {
    fs.readdirSync('/data/INTERNAL/FusionDsp/peq').forEach(item => {
      self.configManager.pushUIConfigParam(uiconf, 'sections[7].content[0].options', { value: item, label: item });
    });
  } catch (e) {
    self.logger.error(logPrefix + ' failed to read local file: ' + e);
  }

  const localscope = self.config.get('localscope');
  self.configManager.setUIConfigParam(uiconf, 'sections[7].content[1].value.value', localscope);
  self.configManager.setUIConfigParam(uiconf, 'sections[7].content[1].value.label', localscope);
  ['L', 'R', 'L+R'].forEach(item => {
    self.configManager.pushUIConfigParam(uiconf, 'sections[7].content[1].options', { value: item, label: item });
  });

  uiconf.sections[7].content[2].value = self.config.get('addreplace');
}

function configureResampling(self, uiconf) {
  uiconf.sections[8].content[0].value = self.config.get('enableresampling');

  const resamplingSet = self.config.get('resamplingset');
  self.configManager.setUIConfigParam(uiconf, 'sections[8].content[1].value.value', resamplingSet);
  self.configManager.setUIConfigParam(uiconf, 'sections[8].content[1].value.label', resamplingSet);
  self.config.get('probesmplerate').split(' ').forEach(rate => {
    self.configManager.pushUIConfigParam(uiconf, 'sections[8].content[1].options', { value: rate, label: rate });
  });

  const resamplingQ = self.config.get('resamplingq');
  self.configManager.setUIConfigParam(uiconf, 'sections[8].content[2].value.value', resamplingQ);
  self.configManager.setUIConfigParam(uiconf, 'sections[8].content[2].value.label', resamplingQ);
  ['+', '++', '+++', '++++'].forEach(q => {
    self.configManager.pushUIConfigParam(uiconf, 'sections[8].content[2].options', { value: q, label: q });
  });

}

function configureDrc(self, uiconf) {
  const filetoconvertl = self.config.get('filetoconvert');
  self.configManager.setUIConfigParam(uiconf, 'sections[9].content[0].value.value', filetoconvertl);
  self.configManager.setUIConfigParam(uiconf, 'sections[9].content[0].value.label', filetoconvertl);
  try {
    fs.readdirSync(filtersource).forEach(item => {
      self.configManager.pushUIConfigParam(uiconf, 'sections[9].content[0].options', { value: item, label: item });
    });
  } catch (e) {
    self.logger.error(logPrefix + ' Could not read file: ' + e);
  }

  const drcSampleRate = self.config.get('drc_sample_rate');
  self.configManager.setUIConfigParam(uiconf, 'sections[9].content[1].value.value', drcSampleRate);
  self.configManager.setUIConfigParam(uiconf, 'sections[9].content[1].value.label', self.getLabelForSelect(self.configManager.getValue(uiconf, 'sections[9].content[1].options'), drcSampleRate));

  const tc = self.config.get('tc');
  self.configManager.setUIConfigParam(uiconf, 'sections[9].content[2].value.value', tc);
  self.configManager.setUIConfigParam(uiconf, 'sections[9].content[2].value.label', tc);
  try {
    fs.readdirSync(tccurvepath).forEach(item => {
      self.configManager.pushUIConfigParam(uiconf, 'sections[9].content[2].options', { value: item, label: item });
    });
  } catch (e) {
    self.logger.error(logPrefix + ' Could not read file: ' + e);
  }

  const drcconfig = self.config.get('drcconfig');
  self.configManager.setUIConfigParam(uiconf, 'sections[9].content[3].value.value', drcconfig);
  self.configManager.setUIConfigParam(uiconf, 'sections[9].content[3].value.label', self.getLabelForSelect(self.configManager.getValue(uiconf, 'sections[9].content[3].options'), drcconfig));
  uiconf.sections[9].content[4].value = self.config.get('outputfilename');
}

function configureTools(self, uiconf) {
  const ttools = self.config.get('toolsinstalled');
  const toolsfiletoplay = self.config.get('toolsfiletoplay');
  self.configManager.setUIConfigParam(uiconf, 'sections[10].content[0].value.value', toolsfiletoplay);
  self.configManager.setUIConfigParam(uiconf, 'sections[10].content[0].value.label', toolsfiletoplay);

  try {
    fs.readdirSync('/data/' + toolspath).filter(item => item !== 'folder.png').forEach(item => {
      self.configManager.pushUIConfigParam(uiconf, 'sections[10].content[0].options', { value: item, label: item });
    });
  } catch (e) {
    self.logger.error(logPrefix + ' Could not read file: ' + e);
  }

  uiconf.sections[10].content[0].hidden = !ttools;
  uiconf.sections[10].content[1].hidden = !ttools;
  uiconf.sections[10].content[2].hidden = ttools;
}


function configureVeryAdvSet(self, uiconf) {
  const chunksizeValue = self.config.get('chunksizeauto') ? 'AUTO' : self.config.get('chunksize');
  self.configManager.setUIConfigParam(uiconf, 'sections[12].content[0].value.value', chunksizeValue);
  self.configManager.setUIConfigParam(uiconf, 'sections[12].content[0].value.label', chunksizeValue);
  ['AUTO', '128', '256', '512', '1024', '2048', '3200', '4096', '4800', '9600'].forEach(item => {
    self.configManager.pushUIConfigParam(uiconf, 'sections[12].content[0].options', { value: item, label: item });
  });
}

FusionDsp.prototype.isTrustedRequest = function (req, port) {
  return isSameOriginRequest(req, this.config.get('address'), port);
};

FusionDsp.prototype.savexofir = function (data) {
  crossover.save(this, data);
};

FusionDsp.prototype.refreshUI = function () {
  const self = this;

  setTimeout(function () {
    var respconfig = self.commandRouter.getUIConfigOnPlugin('audio_interface', 'fusiondsp', {});
    respconfig.then(function (config) {
      self.commandRouter.broadcastMessage('pushUiConfig', config);
    });
    self.commandRouter.closeModals();
  }, 510);
}

FusionDsp.prototype.choosedsp = function (data) {
  const self = this;
  let selectedsp = (data['selectedsp'].value)

  if (selectedsp === 'EQ3') {
    self.config.set('nbreq', 3)
    if
      (self.config.get('savedmergedgeqx3') == undefined) {
      self.config.set('mergedeq', '0,0,0')
    } else {
      self.config.set('mergedeq', self.config.get('savedmergedgeqx3'))
    }
    if
      (self.config.get('savedgeq3') == undefined) {
      self.config.set('geq3', '0,0,0')
    } else {
      self.config.set('geq3', self.config.get('savedgeq3'))
    }
    // self.config.set('geq3', self.config.get('savedgeq3'))
    self.config.set('crossfeed', "None")
    self.config.set('monooutput', false)
    self.config.set('loudness', false)
    self.config.set('loudnessthreshold', 50)
    self.config.set('loudnessstrength', 2)
    self.config.set('leftlevel', 0)
    self.config.set('rightlevel', 0)
    self.config.set('delay', 0)
    self.config.set('delayscope', "None")
    self.config.set('autoatt', true)
    self.config.set('muteleft', false)
    self.config.set('muteright', false)
    self.config.set('ldistance', 0)
    self.config.set('rdistance', 0)
    self.config.set('permutchannel', false)
    self.config.set('moresettings', false)

  } else if (selectedsp === 'EQ15') {
    self.config.set("showeq", false)

    self.config.set('nbreq', 15)
    self.config.set('mergedeq', self.config.get('savedmergedgeq15'))
    self.config.set('geq15', self.config.get('savedgeq15'))

  } else if (selectedsp === '2XEQ15') {
    self.config.set("showeq", false)
    self.config.set('nbreq', 30)
    self.config.set('geq15', self.config.get('savedx2geq15l'))
    self.config.set('mergedeq', self.config.get('savedmergedeqx2geq15'))
    self.config.set('x2geq15', self.config.get('savedx2geq15r'))

  } else if (selectedsp === 'PEQ') {
    self.config.set("showeq", false)
    self.config.set('nbreq', self.config.get('savednbreq'))
    self.config.set('mergedeq', self.config.get('savedmergedeq'))

  } else if (selectedsp === 'convfir') {
    self.config.set("showeq", true)
    self.config.set('nbreq', 2),
      self.config.set('mergedeq', self.config.get('savedmergedeqfir'))

  } else if (selectedsp === 'purecgui') {
    self.logger.info(logPrefix + ' Launching CamillaDsp GUI')
    self.purecamillagui().catch((error) => {
      self.commandRouter.pushToastMessage('error', 'Failed to start CamillaDSP GUI: ' + error.message);
    });
  }

  if (selectedsp == 'PEQ' || selectedsp == 'EQ15' || selectedsp == '2XEQ15') {
    self.startPeqGraphServer();
    self.logger.info(logPrefix + ' Starting PEQ Graph server for PEQ or EQ15 or 2XEQ15');
  } else {
    self.stopPeqGraphServer();
    self.logger.info(logPrefix + ' Stoping PEQ Graph server for PEQ or EQ15 or 2XEQ15');
  }
  self.config.set('effect', true)
  self.config.set('selectedsp', selectedsp)
  // Clear bypass state when switching modes to prevent stale bypass in the new mode
  self.config.set('eqbypass', false)
  setTimeout(function () {
    self.configureVeryAdvSet()
    self.createCamilladspfile()
  }, 500);

  self.logger.info(logPrefix + ' Selected DSP type is : ' + selectedsp);

  self.refreshUI();
};

FusionDsp.prototype.getIP = function () {
  const self = this;
  var address
  var iPAddresses = self.commandRouter.executeOnPlugin('system_controller', 'network', 'getCachedIPAddresses', '');
  self.logger.info(logPrefix + ' --' + iPAddresses);
  if (iPAddresses && iPAddresses.eth0 && iPAddresses.eth0 != '') {
    address = iPAddresses.eth0;
  } else if (iPAddresses && iPAddresses.wlan0 && iPAddresses.wlan0 != '' && iPAddresses.wlan0 !== '192.168.211.1') {
    address = iPAddresses.wlan0;
  } else {
    address = '127.0.0.1';
  }
  self.config.set('address', address)
};

FusionDsp.prototype.purecamillagui = function () {
  const self = this;
  return runFile('/usr/bin/sudo', ['/bin/systemctl', 'start', 'fusiondsp.service'], {
    uid: 1000,
    gid: 1000
  }).then(() => {
    self.commandRouter.pushConsoleMessage('FusionDsp loaded');
  }).catch((err) => {
    self.logger.error(logPrefix + ' failed to load Camilla Gui: ' + err.message);
    throw err;
  });
};

FusionDsp.prototype.configureVeryAdvSet = function (data) {
  const self = this;
  var selectedsp = self.config.get('selectedsp');
  var chunksizeC = data && data['chunksize'] ? data['chunksize'].value : (self.config.get('chunksizeauto') ? 'AUTO' : self.config.get('chunksize'));
  var chunksize;
  if (chunksizeC == 'AUTO') {
    if (selectedsp !== 'convfir') {
      chunksize = 1024;
    }
    else {
      chunksize = 4800;
    }
  }
  else {
    chunksize = chunksizeC;
  }
  self.config.set('chunksize', chunksize);
  self.config.set('chunksizeauto', chunksizeC == 'AUTO');
  setTimeout(function () {
    self.createCamilladspfile()
  }, 100);
  self.logger.info(logPrefix + ' Chunksise set to ' + chunksize);
  self.commandRouter.pushToastMessage('success', 'Chunksise set to ' + chunksizeC);

  self.refreshUI();
};


FusionDsp.prototype.startPeqGraphServer = function () {
  const self = this;
  if (self.peqGraphServer) return;

  self.peqGraphServer = http.createServer(function (req, res) {
    if (!isSameOriginRequest(req, self.config.get('address'), peqGraphPort)) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Cross-origin requests are not allowed' }));
      return;
    }

    if (req.method === 'POST' && req.url.startsWith('/api/peq')) {
      const contentType = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (contentType !== 'application/json') {
        res.writeHead(415, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Content-Type must be application/json' }));
        return;
      }
    }

    if (req.method === 'GET' && req.url === '/') {
      fs.readFile(path.join(__dirname, 'peq-graph.html'), function (err, data) {
        if (err) {
          res.writeHead(500, { 'Content-Type': 'text/plain' });
          res.end('Error loading page');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(data);
      });
    } else if (req.method === 'GET' && req.url === '/api/peq') {
      var sampleRate = self.pushstateSamplerate || 44100;
      var mergedeq = self.config.get('mergedeq') || '';
      var parts = mergedeq.toString().split('|');
      var filters = [];
      var mode = self.config.get('selectedsp');

      // Load mute state
      var mutedBands = null;
      var mutedBandsR = null;
      var peqMutes = null;
      if (mode === 'EQ15') {
        mutedBands = (self.config.get('geq15mute') || '').split(',');
      } else if (mode === '2XEQ15') {
        mutedBands = (self.config.get('geq15mute') || '').split(',');
        mutedBandsR = (self.config.get('x2geq15mute') || '').split(',');
      } else if (mode === 'EQ3') {
        mutedBands = (self.config.get('geq3mute') || '').split(',');
      } else if (mode === 'PEQ') {
        var peqmuteStr = self.config.get('peqmute') || '';
        peqMutes = peqmuteStr ? peqmuteStr.split(',') : [];
      }

      for (var i = 0; i + 3 < parts.length; i += 4) {
        var indexMatch = parts[i].match(/\d+/);
        var filterIndex = indexMatch ? parseInt(indexMatch[0]) : i / 4;
        var type = parts[i + 1];
        var scope = parts[i + 2];
        var paramStr = parts[i + 3];
        if (!type || type === 'None' || type === 'undefined') continue;
        var params = paramStr.split(',').map(Number);
        var filterObj = {
          index: filterIndex,
          type: type,
          scope: scope,
          params: params
        };
        // Add muted state
        if (mutedBands) {
          if (mode === '2XEQ15' && scope === 'R') {
            filterObj.muted = (mutedBandsR && mutedBandsR[filterIndex] === '1');
          } else {
            filterObj.muted = (mutedBands[filterIndex] === '1');
          }
        } else if (peqMutes) {
          filterObj.muted = (peqMutes[filters.length] === '1');
        }
        filters.push(filterObj);
      }

      var result = {
        sampleRate: sampleRate,
        mode: mode,
        autoatt: self.config.get('autoatt') === true,
        eqbypass: self.config.get('eqbypass') || false,
        filters: filters
      };

      res.writeHead(200, {
        'Content-Type': 'application/json'
      });
      res.end(JSON.stringify(result));

    } else if (req.method === 'POST' && req.url === '/api/peq') {
      readPeqRequestBody(req, res, function (body) {
        var corsHeaders = {
          'Content-Type': 'application/json'
        };

        var mode = self.config.get('selectedsp');
        if (mode !== 'PEQ' && mode !== 'EQ15' && mode !== '2XEQ15') {
          res.writeHead(400, corsHeaders);
          res.end(JSON.stringify({ error: 'PEQ mode is not active' }));
          return;
        }

        var payload;
        try {
          payload = JSON.parse(body);
        } catch (e) {
          res.writeHead(400, corsHeaders);
          res.end(JSON.stringify({ error: 'Invalid JSON' }));
          return;
        }

        if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
          !Array.isArray(payload.filters) || payload.filters.length === 0 ||
          payload.filters.length > tnbreq) {
          res.writeHead(400, corsHeaders);
          res.end(JSON.stringify({ error: 'Invalid filters array' }));
          return;
        }

        // Parse current mergedeq into slot array (groups of 4 pipe-delimited parts)
        var mergedeq = self.config.get('mergedeq') || '';
        var rawParts = mergedeq.toString().split('|');
        // Build array of slots: each slot = { label, type, scope, paramStr }
        var slots = [];
        for (var si = 0; si + 3 < rawParts.length; si += 4) {
          slots.push({
            label: rawParts[si],
            type: rawParts[si + 1],
            scope: rawParts[si + 2],
            paramStr: rawParts[si + 3]
          });
        }

        // Validate and patch each requested filter
        for (var fi = 0; fi < payload.filters.length; fi++) {
          var upd = payload.filters[fi];
          if (!upd || typeof upd !== 'object' || Array.isArray(upd)) {
            res.writeHead(400, corsHeaders);
            res.end(JSON.stringify({ error: 'Invalid filter update' }));
            return;
          }
          var idx = upd.index;
          var newParams = upd.params;

          if (!Array.isArray(newParams) || newParams.length === 0) {
            res.writeHead(400, corsHeaders);
            res.end(JSON.stringify({ error: 'Invalid params for filter index ' + idx }));
            return;
          }

          // Find matching slot by index number (and matchScope for disambiguation in 2XEQ15)
          var slotIdx = -1;
          var matchScope = upd.matchScope || null;
          for (var si = 0; si < slots.length; si++) {
            var m = slots[si].label.match(/\d+/);
            if (m && parseInt(m[0]) === idx) {
              if (matchScope && slots[si].scope !== matchScope) continue;
              slotIdx = si; break;
            }
          }
          if (slotIdx === -1) {
            res.writeHead(400, corsHeaders);
            res.end(JSON.stringify({ error: 'Filter index ' + idx + ' not found' }));
            return;
          }

          // In EQ15/2XEQ15 mode, only gain (params[1]) can be changed
          if (mode === 'EQ15' || mode === '2XEQ15') {
            if (upd.type) {
              res.writeHead(400, corsHeaders);
              res.end(JSON.stringify({ error: 'Cannot change filter type in EQ15 mode' }));
              return;
            }
            if (upd.scope) {
              res.writeHead(400, corsHeaders);
              res.end(JSON.stringify({ error: 'Cannot change scope in EQ15 mode' }));
              return;
            }
            var originalParams = slots[slotIdx].paramStr.split(',').map(Number);
            newParams[0] = originalParams[0];
            if (newParams.length > 2) newParams[2] = originalParams[2];
            upd.params = newParams;
          }

          // Allow type change if provided
          if (upd.type && typeof upd.type === 'string') {
            slots[slotIdx].type = upd.type;
          }

          // Allow scope change if provided
          if (upd.scope && ['L+R', 'L', 'R'].indexOf(upd.scope) !== -1) {
            slots[slotIdx].scope = upd.scope;
          }

          var typer = slots[slotIdx].type;

          // Validate frequency (param 0 for all types except None and Tilt)
          if (typer !== 'None' && typer !== 'Tilt') {
            var freq = Number(newParams[0]);
            if (!isFinite(freq) || freq <= 0 || freq >= 22050) {
              res.writeHead(400, corsHeaders);
              res.end(JSON.stringify({ error: 'Frequency out of range for Eq' + idx }));
              return;
            }
          }

          // Validate gain for types that have it at param index 1
          if (typer === 'Peaking' || typer === 'Peaking2' || typer === 'Highshelf' || typer === 'Highshelf2' ||
            typer === 'Lowshelf' || typer === 'Lowshelf2' || typer === 'LowshelfFO' || typer === 'HighshelfFO') {
            var g = Number(newParams[1]);
            var gainLimit = (mode === 'EQ15' || mode === '2XEQ15') ? 10.1 : 20.1;
            if (!isFinite(g) || g <= -gainLimit || g >= gainLimit) {
              var limitLabel = (mode === 'EQ15' || mode === '2XEQ15') ? '10' : '20';
              res.writeHead(400, corsHeaders);
              res.end(JSON.stringify({ error: 'Gain must be between -' + limitLabel + ' and ' + limitLabel + ' dB for Eq' + idx }));
              return;
            }
          }

          // Validate Q for Peaking, Highshelf2, Lowshelf2
          if (typer === 'Peaking' || typer === 'Highshelf2' || typer === 'Lowshelf2') {
            var q = Number(newParams[2]);
            if (!isFinite(q) || q <= 0 || q >= 40.1) {
              res.writeHead(400, corsHeaders);
              res.end(JSON.stringify({ error: 'Q out of range for Eq' + idx }));
              return;
            }
          }

          // Validate bandwidth for Peaking2
          if (typer === 'Peaking2') {
            var bw = Number(newParams[2]);
            if (!isFinite(bw) || bw <= 0 || bw >= 8) {
              res.writeHead(400, corsHeaders);
              res.end(JSON.stringify({ error: 'Bandwidth out of range for Eq' + idx }));
              return;
            }
          }

          // Validate Q for Highpass, Lowpass, Notch
          if (typer === 'Highpass' || typer === 'Lowpass' || typer === 'Notch') {
            var q = Number(newParams[1]);
            if (!isFinite(q) || q <= 0 || q >= 40.1) {
              res.writeHead(400, corsHeaders);
              res.end(JSON.stringify({ error: 'Q out of range for Eq' + idx }));
              return;
            }
          }

          // Validate bandwidth for Highpass2, Lowpass2, Notch2
          if (typer === 'Highpass2' || typer === 'Lowpass2' || typer === 'Notch2') {
            var bw = Number(newParams[1]);
            if (!isFinite(bw) || bw <= 0 || bw >= 25.1) {
              res.writeHead(400, corsHeaders);
              res.end(JSON.stringify({ error: 'Bandwidth out of range for Eq' + idx }));
              return;
            }
          }

          // Validate slope for Highshelf, Lowshelf
          if (typer === 'Highshelf' || typer === 'Lowshelf') {
            var s = Number(newParams[2]);
            if (!isFinite(s) || s <= 0 || s >= 13) {
              res.writeHead(400, corsHeaders);
              res.end(JSON.stringify({ error: 'Slope out of range for Eq' + idx }));
              return;
            }
          }

          // Validate order for Butterworth types
          if (typer === 'ButterworthHighpass' || typer === 'ButterworthLowpass') {
            var order = Number(newParams[1]);
            if ([2, 4, 6, 8].indexOf(order) === -1) {
              res.writeHead(400, corsHeaders);
              res.end(JSON.stringify({ error: 'Invalid order for Eq' + idx }));
              return;
            }
          }

          // Validate LinkwitzTransform
          if (typer === 'LinkwitzTransform') {
            var qa = Number(newParams[1]);
            var ft = Number(newParams[2]);
            var qt = Number(newParams[3]);
            if (!isFinite(qa) || qa <= 0 || qa >= 40.1 || !isFinite(qt) || qt <= 0 || qt >= 40.1) {
              res.writeHead(400, corsHeaders);
              res.end(JSON.stringify({ error: 'Q out of range for Eq' + idx }));
              return;
            }
            if (!isFinite(ft) || ft <= 0 || ft >= 22050) {
              res.writeHead(400, corsHeaders);
              res.end(JSON.stringify({ error: 'Target frequency out of range for Eq' + idx }));
              return;
            }
          }

          // Validate Tilt
          if (typer === 'Tilt') {
            var g = Number(newParams[0]);
            if (!isFinite(g) || g <= -100.1 || g >= 100.1) {
              res.writeHead(400, corsHeaders);
              res.end(JSON.stringify({ error: 'Tilt gain out of range for Eq' + idx }));
              return;
            }
          }

          // Patch the slot params
          slots[slotIdx].paramStr = newParams.join(',');
        }

        // Reconstruct mergedeq string
        var newMergedeq = '';
        for (var si = 0; si < slots.length; si++) {
          newMergedeq += slots[si].label + '|' + slots[si].type + '|' + slots[si].scope + '|' + slots[si].paramStr + '|';
        }

        self.config.set('mergedeq', newMergedeq);

        // Sync geq15/x2geq15 config from updated mergedeq so UI sliders stay in sync
        if (mode === 'EQ15' || mode === '2XEQ15') {
          var updatedSlots = newMergedeq.split('|');
          var lGains = [];
          var rGains = [];
          for (var si = 0; si + 3 < updatedSlots.length; si += 4) {
            var scope = updatedSlots[si + 2];
            var gain = updatedSlots[si + 3].split(',')[1] || '0';
            if (scope === 'L+R' || scope === 'L') lGains.push(gain);
            if (scope === 'R') rGains.push(gain);
          }
          if (mode === 'EQ15') {
            self.config.set('geq15', lGains.join(','));
          } else {
            self.config.set('geq15', lGains.join(','));
            self.config.set('x2geq15', rGains.join(','));
          }
        }

        setTimeout(function () {
          self.refreshUI();
          self.createCamilladspfile();
        }, 100);

        res.writeHead(200, corsHeaders);
        res.end(JSON.stringify({ ok: true }));
      });

    } else if (req.method === 'POST' && req.url === '/api/peq/reset') {
      var corsHeaders = {
        'Content-Type': 'application/json'
      };

      if (self.config.get('selectedsp') !== 'PEQ') {
        res.writeHead(400, corsHeaders);
        res.end(JSON.stringify({ error: 'PEQ mode is not active' }));
        return;
      }

      var savedmergedeq = self.config.get('savedmergedeq');
      var savednbreq = self.config.get('savednbreq');
      self.config.set('mergedeq', savedmergedeq);
      self.config.set('nbreq', savednbreq);
      // Clear mute and bypass state on reset
      self.config.set('peqmute', '');
      self.config.set('eqbypass', false);

      setTimeout(function () {
        self.createCamilladspfile();
        self.refreshUI();
      }, 100);

      res.writeHead(200, corsHeaders);
      res.end(JSON.stringify({ ok: true }));

    } else if (req.method === 'POST' && req.url === '/api/peq/save') {
      var corsHeaders = {
        'Content-Type': 'application/json'
      };

      if (self.config.get('selectedsp') !== 'PEQ') {
        res.writeHead(400, corsHeaders);
        res.end(JSON.stringify({ error: 'PEQ mode is not active' }));
        return;
      }

      self.config.set('savedmergedeq', self.config.get('mergedeq'));
      self.config.set('savednbreq', self.config.get('nbreq'));

      res.writeHead(200, corsHeaders);
      res.end(JSON.stringify({ ok: true }));

    } else if (req.method === 'POST' && req.url === '/api/peq/add') {
      readPeqRequestBody(req, res, function (body) {
        var corsHeaders = {
          'Content-Type': 'application/json'
        };

        if (self.config.get('selectedsp') !== 'PEQ') {
          res.writeHead(400, corsHeaders);
          res.end(JSON.stringify({ error: 'PEQ mode is not active' }));
          return;
        }

        var nbreq = self.config.get('nbreq');
        if (nbreq >= tnbreq) {
          res.writeHead(400, corsHeaders);
          res.end(JSON.stringify({ error: 'Maximum number of filters reached' }));
          return;
        }

        var scope = 'L+R';
        try {
          var payload = JSON.parse(body);
          if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
            res.writeHead(400, corsHeaders);
            res.end(JSON.stringify({ error: 'Invalid request body' }));
            return;
          }
          if (payload.scope && ['L+R', 'L', 'R'].indexOf(payload.scope) !== -1) {
            scope = payload.scope;
          }
        } catch (e) {
          res.writeHead(400, corsHeaders);
          res.end(JSON.stringify({ error: 'Invalid JSON' }));
          return;
        }

        var mergedeq = (self.config.get('mergedeq') || '').toString();
        var rawParts = mergedeq.split('|');

        // Find the max EqN index in existing slots
        var maxIndex = 0;
        for (var si = 0; si + 3 < rawParts.length; si += 4) {
          var m = rawParts[si].match(/\d+/);
          if (m) {
            var idx = parseInt(m[0]);
            if (idx > maxIndex) maxIndex = idx;
          }
        }

        var newIndex = maxIndex + 1;
        mergedeq += 'Eq' + newIndex + '|Peaking|' + scope + '|1000,0,1|';
        self.config.set('mergedeq', mergedeq);
        self.config.set('nbreq', nbreq + 1);
        self.config.set('effect', true);

        // Extend peqmute for the new filter (unmuted by default)
        var peqmuteStr = self.config.get('peqmute') || '';
        var peqmutes = peqmuteStr ? peqmuteStr.split(',') : [];
        peqmutes.push('0');
        self.config.set('peqmute', peqmutes.join(','));

        setTimeout(function () {
          self.createCamilladspfile();
          self.refreshUI();
        }, 100);

        res.writeHead(200, corsHeaders);
        res.end(JSON.stringify({ ok: true, index: newIndex, scope: scope }));
      });

    } else if (req.method === 'POST' && req.url === '/api/peq/remove') {
      readPeqRequestBody(req, res, function (body) {
        var corsHeaders = {
          'Content-Type': 'application/json'
        };

        var mode = self.config.get('selectedsp');
        if (mode !== 'PEQ' && mode !== 'EQ15' && mode !== '2XEQ15') {
          res.writeHead(400, corsHeaders);
          res.end(JSON.stringify({ error: 'PEQ mode is not active' }));
          return;
        }

        var nbreq = self.config.get('nbreq');
        if (nbreq <= 1) {
          res.writeHead(400, corsHeaders);
          res.end(JSON.stringify({ error: 'Cannot remove the last filter' }));
          return;
        }

        var payload;
        try {
          payload = JSON.parse(body);
        } catch (e) {
          res.writeHead(400, corsHeaders);
          res.end(JSON.stringify({ error: 'Invalid JSON' }));
          return;
        }

        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
          res.writeHead(400, corsHeaders);
          res.end(JSON.stringify({ error: 'Invalid request body' }));
          return;
        }

        var removeIndex = payload.index;
        if (!Number.isSafeInteger(removeIndex)) {
          res.writeHead(400, corsHeaders);
          res.end(JSON.stringify({ error: 'Invalid index' }));
          return;
        }

        var mergedeq = (self.config.get('mergedeq') || '').toString();
        var rawParts = mergedeq.split('|');
        var slots = [];
        for (var si = 0; si + 3 < rawParts.length; si += 4) {
          slots.push({
            label: rawParts[si],
            type: rawParts[si + 1],
            scope: rawParts[si + 2],
            paramStr: rawParts[si + 3]
          });
        }

        // Find and remove the slot matching the requested index
        var found = false;
        var removedPosition = -1;
        var visiblePos = 0;
        for (var si = 0; si < slots.length; si++) {
          var slotType = slots[si].type;
          var isVisible = slotType && slotType !== 'None' && slotType !== 'undefined';
          var m = slots[si].label.match(/\d+/);
          if (m && parseInt(m[0]) === removeIndex) {
            if (isVisible) removedPosition = visiblePos;
            slots.splice(si, 1);
            found = true;
            break;
          }
          if (isVisible) visiblePos++;
        }

        if (!found) {
          res.writeHead(400, corsHeaders);
          res.end(JSON.stringify({ error: 'Filter index ' + removeIndex + ' not found' }));
          return;
        }

        // Rebuild mergedeq string
        var newMergedeq = '';
        for (var si = 0; si < slots.length; si++) {
          newMergedeq += slots[si].label + '|' + slots[si].type + '|' + slots[si].scope + '|' + slots[si].paramStr + '|';
        }

        self.config.set('mergedeq', newMergedeq);
        self.config.set('nbreq', nbreq - 1);

        // Remove corresponding peqmute entry
        if (mode === 'PEQ' && removedPosition >= 0) {
          var peqmuteStr = self.config.get('peqmute') || '';
          var peqmutes = peqmuteStr ? peqmuteStr.split(',') : [];
          if (removedPosition < peqmutes.length) {
            peqmutes.splice(removedPosition, 1);
          }
          self.config.set('peqmute', peqmutes.join(','));
        }

        setTimeout(function () {
          self.createCamilladspfile();
          self.refreshUI();
        }, 100);

        res.writeHead(200, corsHeaders);
        res.end(JSON.stringify({ ok: true }));
      });

    } else if (req.method === 'POST' && req.url === '/api/peq/mute') {
      readPeqRequestBody(req, res, function (body) {
        var corsHeaders = {
          'Content-Type': 'application/json'
        };

        var mode = self.config.get('selectedsp');
        if (mode !== 'EQ15' && mode !== '2XEQ15' && mode !== 'EQ3' && mode !== 'PEQ') {
          res.writeHead(400, corsHeaders);
          res.end(JSON.stringify({ error: 'Mute is not available in this mode' }));
          return;
        }

        var payload;
        try {
          payload = JSON.parse(body);
        } catch (e) {
          res.writeHead(400, corsHeaders);
          res.end(JSON.stringify({ error: 'Invalid JSON' }));
          return;
        }

        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
          res.writeHead(400, corsHeaders);
          res.end(JSON.stringify({ error: 'Invalid request body' }));
          return;
        }

        var bandIndex = payload.bandIndex;
        var scope = payload.scope || 'L';
        if (!Number.isSafeInteger(bandIndex) || !['L', 'R'].includes(scope)) {
          res.writeHead(400, corsHeaders);
          res.end(JSON.stringify({ error: 'Invalid band index or scope' }));
          return;
        }

        if (mode === 'PEQ') {
          // PEQ: mute by position (find position from Eq number)
          var mergedeq = (self.config.get('mergedeq') || '').toString();
          var rawParts = mergedeq.split('|');
          var nfilters = 0;
          var targetPos = -1;
          for (var si = 0; si + 3 < rawParts.length; si += 4) {
            var m = rawParts[si].match(/\d+/);
            var eqNum = m ? parseInt(m[0]) : si / 4;
            var ftype = rawParts[si + 1];
            if (ftype && ftype !== 'None' && ftype !== 'undefined') {
              if (eqNum === bandIndex) targetPos = nfilters;
              nfilters++;
            }
          }
          if (targetPos < 0) {
            res.writeHead(400, corsHeaders);
            res.end(JSON.stringify({ error: 'Filter index not found' }));
            return;
          }
          var peqmuteStr = self.config.get('peqmute') || '';
          var mutes = peqmuteStr ? peqmuteStr.split(',') : [];
          // Extend array if needed
          while (mutes.length < nfilters) mutes.push('0');
          mutes[targetPos] = mutes[targetPos] === '1' ? '0' : '1';
          self.config.set('peqmute', mutes.join(','));

          setTimeout(function () {
            self.createCamilladspfile();
          }, 100);

          res.writeHead(200, corsHeaders);
          res.end(JSON.stringify({ ok: true, muted: mutes[targetPos] === '1' }));
          return;
        }

        // Graphic EQ modes
        var muteKey, nbands;
        if (mode === 'EQ3') {
          muteKey = 'geq3mute';
          nbands = 3;
        } else if (mode === 'EQ15') {
          muteKey = 'geq15mute';
          nbands = 15;
        } else if (mode === '2XEQ15') {
          muteKey = (scope === 'R') ? 'x2geq15mute' : 'geq15mute';
          nbands = 15;
        }

        var defaultMute = Array(nbands).fill('0').join(',');
        var mutes = (self.config.get(muteKey) || defaultMute).split(',');

        if (bandIndex < 0 || bandIndex >= mutes.length) {
          res.writeHead(400, corsHeaders);
          res.end(JSON.stringify({ error: 'Band index out of range' }));
          return;
        }

        mutes[bandIndex] = mutes[bandIndex] === '1' ? '0' : '1';
        self.config.set(muteKey, mutes.join(','));

        self.rebuildGraphicEqMergedeq();

        setTimeout(function () {
          self.createCamilladspfile();
          self.refreshUI();
        }, 100);

        res.writeHead(200, corsHeaders);
        res.end(JSON.stringify({ ok: true, muted: mutes[bandIndex] === '1' }));
      });

    } else if (req.method === 'POST' && req.url === '/api/peq/autoatt') {
      readPeqRequestBody(req, res, function (body) {
        var corsHeaders = {
          'Content-Type': 'application/json'
        };
        var payload;

        try {
          payload = JSON.parse(body);
        } catch (e) {
          res.writeHead(400, corsHeaders);
          res.end(JSON.stringify({ error: 'Invalid JSON' }));
          return;
        }

        var mode = self.config.get('selectedsp');
        if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
          typeof payload.autoatt !== 'boolean' ||
          (mode !== 'PEQ' && mode !== 'EQ15' && mode !== '2XEQ15' && mode !== 'EQ3')) {
          res.writeHead(400, corsHeaders);
          res.end(JSON.stringify({ error: 'Invalid auto pre-amp setting or unsupported mode' }));
          return;
        }

        self.config.set('autoatt', payload.autoatt);
        setTimeout(function () {
          self.createCamilladspfile();
          self.refreshUI();
        }, 100);

        res.writeHead(200, corsHeaders);
        res.end(JSON.stringify({ ok: true, autoatt: payload.autoatt }));
      });

    } else if (req.method === 'POST' && req.url === '/api/peq/bypass') {
      var corsHeaders = {
        'Content-Type': 'application/json'
      };

      var mode = self.config.get('selectedsp');
      if (mode !== 'EQ15' && mode !== '2XEQ15' && mode !== 'EQ3') {
        res.writeHead(400, corsHeaders);
        res.end(JSON.stringify({ error: 'Bypass is only available in graphic EQ modes' }));
        return;
      }

      var bypassed = !self.config.get('eqbypass');
      self.config.set('eqbypass', bypassed);

      self.rebuildGraphicEqMergedeq();

      setTimeout(function () {
        self.createCamilladspfile();
        self.refreshUI();
      }, 100);

      res.writeHead(200, corsHeaders);
      res.end(JSON.stringify({ ok: true, bypassed: bypassed }));

    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
    }
  });

  self.peqGraphServer.on('error', function (err) {
    self.logger.info(logPrefix + ' PEQ graph server error: ' + err.message);
  });

  self.peqGraphServer.listen(peqGraphPort, function () {
    self.logger.info(logPrefix + ' PEQ graph server listening on port ' + peqGraphPort);
  });
};

FusionDsp.prototype.showPeqGraph = function () {
  var self = this;
  var url = 'http://' + self.config.get('address') + ':' + peqGraphPort;
  var modalData = {
    title: self.commandRouter.getI18nString('SHOW_PEQ_CURVE'),
    message: self.commandRouter.getI18nString('SHOW_PEQ_CURVE_DOC'),
    size: 'lg',
    buttons: [{
      name: self.commandRouter.getI18nString('SHOW_PEQ_CURVE'),
      class: 'btn btn-info',
      url: url
    }, {
      name: 'Close',
      class: 'btn btn-warning',
      emit: 'closeModals',
      payload: ''
    }]
  };
  self.commandRouter.broadcastMessage('openModal', modalData);
};

FusionDsp.prototype.stopPeqGraphServer = function () {
  const self = this;
  if (self.peqGraphServer) {
    self.peqGraphServer.close();
    self.peqGraphServer = null;
    self.logger.info(logPrefix + ' PEQ graph server stopped');
  }
};

FusionDsp.prototype.addeq = function (data) {
  const self = this;
  var n = self.config.get('nbreq');
  if (n >= tnbreq) {
    self.logger.info(logPrefix + ' Max eq reached!')
    return
  }

  if (self.config.get('selectedsp') === 'PEQ') {
    var mergedeq = (self.config.get('mergedeq') || '').toString();
    var parts = mergedeq.split('|');
    var maxIndex = -1;
    var slotCount = 0;

    for (var i = 0; i + 3 < parts.length; i += 4) {
      slotCount++;
      var match = parts[i].match(/\d+/);
      if (match) {
        maxIndex = Math.max(maxIndex, parseInt(match[0], 10));
      }
    }

    if (mergedeq && !mergedeq.endsWith('|')) {
      mergedeq += '|';
    }

    while (slotCount < n) {
      maxIndex++;
      mergedeq += 'Eq' + maxIndex + '|None|L+R|0,0,0|';
      slotCount++;
    }

    mergedeq += 'Eq' + (maxIndex + 1) + '|Peaking|L+R|1000,0,1|';
    self.config.set('mergedeq', mergedeq);

    var peqmutes = (self.config.get('peqmute') || '').toString();
    self.config.set('peqmute', peqmutes ? peqmutes + ',0' : '0');
  }

  n = n + 1;
  self.config.set('nbreq', n)
  self.config.set('effect', true)
  self.logger.info(logPrefix + ' nbre eq ' + n)

  setTimeout(function () {
    self.createCamilladspfile()
  }, 100);
  self.refreshUI();
};

FusionDsp.prototype.removeeq = function () {
  const self = this;
  var n = self.config.get('nbreq')
  n = n - 1;
  if (n < 1) {
    self.logger.info(logPrefix + ' Min eq reached!')
    return
  }
  self.config.set('effect', true)
  self.config.set('nbreq', n)

  setTimeout(function () {
    self.createCamilladspfile()
  }, 100);
  self.refreshUI();
};

FusionDsp.prototype.removealleq = function () {
  const self = this;
  let selectedsp = self.config.get("selectedsp")
  self.config.set('effect', true)
  self.config.set('nbreq', 1)
  self.config.set('mergedeq', "Eq0|None|L+R|0,0,0|")
  self.config.set('savedmergedeq', "Eq0|None|L+R|0,0,0|")
  self.config.set('savednbreq', 1)
  self.config.set('peqmute', '')
  self.config.set('usethispreset', 'no preset used');
  self.config.set(selectedsp + "preset", "no preset used");

  setTimeout(function () {
    self.createCamilladspfile()
  }, 300);
  self.refreshUI();
};

FusionDsp.prototype.resetPeqToSaved = function () {
  const self = this;
  var savedmergedeq = self.config.get('savedmergedeq');
  var savednbreq = self.config.get('savednbreq');
  self.config.set('mergedeq', savedmergedeq);
  self.config.set('nbreq', savednbreq);
  self.config.set('peqmute', '');
  self.config.set('eqbypass', false);

  setTimeout(function () {
    self.createCamilladspfile();
  }, 100);
  self.refreshUI();
};

FusionDsp.prototype.reseteq = function () {
  const self = this;
  const selectedsp = self.config.get("selectedsp");

  const defaultEQ15 = "0,0,0,0,0,0,0,0,0,0,0,0,0,0,0";
  const defaultMergedEQ15 = eq15range.map((frequency, index) =>
    `Eq${index}|${getEq15FilterType(index)}|L+R|${frequency},0,1.85|`
  ).join('');
  const defaultMerged2XEQ15 = ['L', 'R'].map((scope) =>
    eq15range.map((frequency, index) =>
      `Eq${index}|${getEq15FilterType(index)}|${scope}|${frequency},0,1.85|`
    ).join('')
  ).join('');

  self.config.set('eqbypass', false);

  if (selectedsp === 'EQ15') {
    self.config.set('usethispreset', 'no preset used');
    self.config.set(`${selectedsp}preset`, 'no preset used');
    self.config.set("geq15", defaultEQ15);
    self.config.set("savedgeq15", defaultEQ15);
    self.config.set("geq15mute", defaultEQ15);
    self.config.set('nbreq', 15);
    self.config.set('mergedeq', defaultMergedEQ15);
    self.config.set('savedmergedgeq15', defaultMergedEQ15);
  } else if (selectedsp === '2XEQ15') {
    self.config.set(`${selectedsp}preset`, 'no preset used');
    self.config.set('usethispreset', 'no preset used');
    self.config.set("x2geq15", defaultEQ15);
    self.config.set("geq15", defaultEQ15);
    self.config.set("geq15mute", defaultEQ15);
    self.config.set("x2geq15mute", defaultEQ15);
    self.config.set('nbreq', 30);
    self.config.set('mergedeq', defaultMerged2XEQ15);
    self.config.set('savedmergedeqx2geq15', defaultMerged2XEQ15);
    self.config.set('savedx2geq15l', defaultEQ15);
    self.config.set('savedx2geq15r', defaultEQ15);
  }

  setTimeout(() => {
    self.createCamilladspfile();
  }, 300);

  self.refreshUI();
};


FusionDsp.prototype.toggleMuteBand = function (data) {
  const self = this;
  const selectedsp = self.config.get('selectedsp');
  const bandIndex = data.bandIndex;
  const channel = data.channel || 'L'; // 'L' or 'R', only relevant for 2XEQ15

  let muteKey, gainsKey, nbands;
  if (selectedsp === 'EQ3') {
    muteKey = 'geq3mute';
    gainsKey = 'geq3';
    nbands = 3;
  } else if (selectedsp === 'EQ15') {
    muteKey = 'geq15mute';
    gainsKey = 'geq15';
    nbands = 15;
  } else if (selectedsp === '2XEQ15') {
    muteKey = channel === 'R' ? 'x2geq15mute' : 'geq15mute';
    gainsKey = channel === 'R' ? 'x2geq15' : 'geq15';
    nbands = 15;
  } else {
    return;
  }

  const defaultMute = Array(nbands).fill('0').join(',');
  const mutes = (self.config.get(muteKey) || defaultMute).split(',');
  if (bandIndex < 0 || bandIndex >= mutes.length) return;

  mutes[bandIndex] = mutes[bandIndex] === '1' ? '0' : '1';
  self.config.set(muteKey, mutes.join(','));

  // Rebuild mergedeq from stored gains + updated mute state
  self.rebuildGraphicEqMergedeq();

  setTimeout(function () {
    self.createCamilladspfile();
  }, 100);
  self.refreshUI();
};

FusionDsp.prototype.toggleEqBypass = function () {
  const self = this;
  const bypassed = !self.config.get('eqbypass');
  self.config.set('eqbypass', bypassed);

  self.rebuildGraphicEqMergedeq();

  setTimeout(function () {
    self.createCamilladspfile();
  }, 100);
  self.refreshUI();
};

FusionDsp.prototype.rebuildGraphicEqMergedeq = function () {
  const self = this;
  const selectedsp = self.config.get('selectedsp');
  const eqbypass = self.config.get('eqbypass');
  let test = '';

  if (selectedsp === 'EQ3') {
    const geq3 = self.config.get('geq3').split(',');
    const mutes = (self.config.get('geq3mute') || '0,0,0').split(',');
    for (let o = 0; o < geq3.length; o++) {
      let eqval = (eqbypass || mutes[o] === '1') ? 0 : geq3[o];
      test += ('Eq' + o + '|' + eq3type[o] + '|L+R|' + eq3range[o] + ',' + eqval + ',' + coefQ3[o] + '|');
    }
    self.config.set('mergedeq', test);
    self.config.set('savedmergedgeqx3', test);

  } else if (selectedsp === 'EQ15') {
    const geq15 = (self.config.get('geq15') || defaultEq15Gains).split(',');
    const mutes = (self.config.get('geq15mute') || '0,0,0,0,0,0,0,0,0,0,0,0,0,0,0').split(',');
    test = buildEq15Filters(geq15, 'L+R', mutes, eqbypass);
    self.config.set('mergedeq', test);
    self.config.set('savedmergedgeq15', test);

  } else if (selectedsp === '2XEQ15') {
    const geq15 = (self.config.get('geq15') || defaultEq15Gains).split(',');
    const x2geq15 = (self.config.get('x2geq15') || defaultEq15Gains).split(',');
    const lmutes = (self.config.get('geq15mute') || '0,0,0,0,0,0,0,0,0,0,0,0,0,0,0').split(',');
    const rmutes = (self.config.get('x2geq15mute') || '0,0,0,0,0,0,0,0,0,0,0,0,0,0,0').split(',');
    const ltest = buildEq15Filters(geq15, 'L', lmutes, eqbypass);
    const rtest = buildEq15Filters(x2geq15, 'R', rmutes, eqbypass);
    test = ltest + rtest;
    self.config.set('mergedeq', test);
    self.config.set('savedmergedeqx2geq15', test);
  }
};

FusionDsp.prototype.moresettings = function () {
  const self = this;
  self.config.set('moresettings', true)
  setTimeout(function () {
    self.createCamilladspfile()
  }, 100);
  self.refreshUI();

};

FusionDsp.prototype.lesssettings = function () {
  const self = this;
  self.config.set('moresettings', false)
  setTimeout(function () {
    self.createCamilladspfile()
  }, 100);
  self.refreshUI();

};

FusionDsp.prototype.enableeffect = function () {
  const self = this;
  self.config.set('effect', true)
  setTimeout(function () {
    self.createCamilladspfile()
  }, 100);
  self.refreshUI();

};

FusionDsp.prototype.disableeffect = function () {
  const self = this;
  self.config.set('effect', false)
  setTimeout(function () {
    self.createCamilladspfile()
  }, 100);
  self.refreshUI();

};

FusionDsp.prototype.speakerdistance = function () {
  const self = this;
  self.config.set('manualdelay', false)
  self.refreshUI();

};

FusionDsp.prototype.manualdelay = function () {
  const self = this;
  self.config.set('manualdelay', true)
  self.refreshUI();

};

FusionDsp.prototype.autocalculdelay = function () {
  const self = this;
  const sldistance = self.config.get('ldistance');
  const srdistance = self.config.get('rdistance');
  let cdelay;
  let delay;

  if (sldistance > srdistance) {
    cdelay = ((sldistance - srdistance) * 1000 / sv).toFixed(4);
    delay = `0,${cdelay}`;
    self.logger.info(`${logPrefix} l>r ${delay}`);
    self.config.set('delayscope', 'R');
  } else if (sldistance < srdistance) {
    cdelay = ((srdistance - sldistance) * 1000 / sv).toFixed(4);
    delay = `${cdelay},0`;
    self.logger.info(`${logPrefix} l<r ${delay}`);
    self.config.set('delayscope', 'L');
  } else {
    self.logger.info(`${logPrefix} no delay needed`);
    delay = '0,0';
    self.config.set('delayscope', 'None');
    cdelay = 0;
  }

  self.config.set('delay', cdelay);

  if (sldistance === srdistance) {
    self.config.set('ldistance', 0);
    self.config.set('rdistance', 0);
  }
};


FusionDsp.prototype.autocaldistancedelay = function () {
  const self = this;
  let delays = self.config.get('delay');
  let delayscopes = self.config.get('delayscope');
  let cdistance


  if (delayscopes == "R") {
    cdistance = (delays * 1000000 / sv).toFixed(0)
    self.config.set('ldistance', cdistance)
    self.config.set('rdistance', 0)
  }
  if (delayscopes == "L") {
    cdistance = (delays * 1000000 / sv).toFixed(0)
    self.config.set('rdistance', cdistance)
    self.config.set('ldistance', 0)
  }
  if (delayscopes == "None") {
    self.config.set('ldistance', 0)
    self.config.set('rdistance', 0)
  }
};

FusionDsp.prototype.getConfigurationFiles = function () {
  return ['config.json'];
};

FusionDsp.prototype.setUIConfig = function (data) {
  const self = this;
};

FusionDsp.prototype.getConf = function (varName) {
  const self = this;
  //Perform your installation tasks here
};

FusionDsp.prototype.setConf = function (varName, varValue) {
  const self = this;
  //Perform your installation tasks here
};

FusionDsp.prototype.getLabelForSelect = function (options, key) {
  let n = options.length;
  for (let i = 0; i < n; i++) {
    if (options[i].value == key)
      return options[i].label;
  }
  return 'VALUE NOT FOUND BETWEEN SELECT OPTIONS!';
};

FusionDsp.prototype.getAdditionalConf = function (type, controller, data) {
  const self = this;
  return self.commandRouter.executeOnPlugin(type, controller, 'getConfigParam', data);
}
// Plugin methods -----------------------------------------------------------------------------
//------------Here we define a function to reload the CamillaDSP configuration---------------------
FusionDsp.prototype.sendCommandToCamilla = function (callback) {
  const self = this;
  if (self.camillaProcess && typeof self.camillaProcess.reload === 'function') {
    const reloadPromise = self.camillaProcess.reload();
    if (callback) {
      return reloadPromise.then((result) => {
        callback(null);
        return result;
      }, (error) => {
        callback(error);
        throw error;
      });
    }
    return reloadPromise;
  }

  const commands = {
    reload: '"Reload"'
  };

  if (self._camillaReloadPromise) {
    if (callback) {
      self._camillaReloadPromise.then((result) => {
        try {
          callback(null, result);
        } catch (callbackError) {
          self.logger.error(logPrefix + ' Reload callback failed: ' + callbackError.message);
        }
      }, (error) => {
        try {
          callback(error);
        } catch (callbackError) {
          self.logger.error(logPrefix + ' Reload callback failed: ' + callbackError.message);
        }
      });
    }
    return self._camillaReloadPromise;
  }

  const reloadPromise = new Promise((resolve, reject) => {
    let finished = false;
    let connection = this.reloadConnection;
    let timeout;
    let retryTimeout;
    let connectionAttempts = 0;
    let lastConnectionError = null;

    const finish = (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      clearTimeout(retryTimeout);

      if (callback) {
        try {
          callback(error || null);
        } catch (callbackError) {
          self.logger.error(logPrefix + ' Reload callback failed: ' + callbackError.message);
          reject(callbackError);
          return;
        }
      }

      if (error) {
        if (lastConnectionError && error.message.includes('timed out')) {
          error.message += ` (${connectionAttempts} connection attempts; last error: ${lastConnectionError.message})`;
        }
        self.logger.error(logPrefix + ' CamillaDSP reload failed: ' + (error && error.message ? error.message : String(error)));
        reject(error);
        return;
      }

      resolve();
    };

    const clearCurrentConnection = (targetConnection) => {
      if (self.reloadConnection === targetConnection) {
        self.reloadConnection = null;
      }
    };

    const toError = (event) => {
      const cause = event && event.error ? event.error : event;
      if (cause instanceof Error) return cause;
      const error = new Error((cause && cause.message) || 'CamillaDSP WebSocket connection failed');
      if (cause && cause.code) error.code = cause.code;
      return error;
    };

    const connect = () => {
      if (finished) return;

      try {
        connectionAttempts++;
        connection = new WebSocket(url);
        self.reloadConnection = connection;
      } catch (cause) {
        const error = toError(cause);
        lastConnectionError = error;
        if (error.code === 'ECONNREFUSED') {
          retryTimeout = setTimeout(connect, 250);
        } else {
          finish(error);
        }
        return;
      }

      const attemptConnection = connection;
      let reloadIssued = false;
      let retryScheduled = false;
      let connectionError = null;

      attemptConnection.onopen = () => {
        reloadIssued = true;
        try {
          attemptConnection.send(commands.reload);
          self.logger.debug(logPrefix + ' Reload command sent to CamillaDSP');
        } catch (cause) {
          clearCurrentConnection(attemptConnection);
          finish(toError(cause));
        }
      };

      attemptConnection.onerror = (event) => {
        const error = toError(event);
        lastConnectionError = error;
        connectionError = error;
        if (!reloadIssued && error.code === 'ECONNREFUSED' && !retryScheduled) {
          retryScheduled = true;
          clearCurrentConnection(attemptConnection);
          try {
            attemptConnection.close();
          } catch (closeError) {
            self.logger.debug(logPrefix + ' Could not close failed reload connection: ' + closeError.message);
          }
          retryTimeout = setTimeout(connect, 250);
          return;
        }
        clearCurrentConnection(attemptConnection);
        finish(error);
      };

      attemptConnection.onmessage = (event) => {
        self.logger.debug(logPrefix + ' Reload response: ' + Buffer.from(event.data).toString());
        finish();
      };

      attemptConnection.onclose = () => {
        clearCurrentConnection(attemptConnection);
        if (retryScheduled || finished) return;
        finish(connectionError || new Error(reloadIssued
          ? 'CamillaDSP reload connection closed before replying'
          : 'CamillaDSP reload connection closed before opening'));
      };
    };

    timeout = setTimeout(() => {
      const error = new Error(`CamillaDSP reload timed out after ${camillaReloadTimeoutMs} ms`);
      clearCurrentConnection(connection);
      if (connection && connection.readyState !== WebSocket.CLOSED) {
        try {
          connection.close();
        } catch (closeError) {
          self.logger.warn(logPrefix + ' Could not close timed-out reload connection: ' + closeError.message);
        }
      }
      finish(error);
    }, camillaReloadTimeoutMs);

    const sendReload = () => {
      try {
        connection.send(commands.reload);
        self.logger.debug(logPrefix + ' Reload command sent to CamillaDSP');
      } catch (error) {
        clearCurrentConnection(connection);
        finish(error);
      }
    };

    if (connection && connection.readyState === WebSocket.OPEN) {
      connection.onmessage = (event) => {
        self.logger.info(logPrefix + ' Reload response: ' + Buffer.from(event.data).toString());
        finish();
      };
      connection.onerror = (error) => {
        const normalizedError = toError(error);
        self.logger.error(logPrefix + ' Reload WebSocket error: ' + normalizedError.message);
        clearCurrentConnection(connection);
        finish(normalizedError);
      };
      connection.onclose = () => {
        clearCurrentConnection(connection);
        finish(new Error('CamillaDSP reload connection closed before replying'));
      };
      sendReload();
      return;
    }

    if (connection) {
      try {
        connection.close();
      } catch (error) {
        self.logger.warn(logPrefix + ' Could not close stale reload connection: ' + error.message);
      }
      this.reloadConnection = null;
    }

    connect();
  });

  const pendingReloadPromise = reloadPromise.finally(() => {
    if (self._camillaReloadPromise === pendingReloadPromise) {
      self._camillaReloadPromise = null;
    }
  });
  self._camillaReloadPromise = pendingReloadPromise;
  return pendingReloadPromise;
};

FusionDsp.prototype.resetClippedSamples = function () {
  if (this.monitorConnection && this.monitorConnection.readyState === WebSocket.OPEN) {
    this.monitorConnection.send('"ResetClippedSamples"');
    this.logger.info(logPrefix + ' Sent ResetClippedSamples command');
  } else {
    this.logger.warn(logPrefix + ' Monitor WebSocket not open, cannot send ResetClippedSamples');
  }
};

// Clipping Monitor reconnect backoff settings
const monitorReconnectBaseMs = 2000;
const monitorReconnectMaxMs = 30000;
const monitorReconnectResetMs = 30000; // Reset delay if connected for this long

FusionDsp.prototype.monitorClippedSamples = function () {
  const self = this;
  const commands = {
    getClippedSamples: '"GetClippedSamples"'
  };

  self.lastClippedSamples = 0;
  self.isStopping = false;

  // Initialize backoff state if not set
  if (typeof self.monitorReconnectDelay === 'undefined') {
    self.monitorReconnectDelay = monitorReconnectBaseMs;
  }

  if (self.isStopping) return;

  if (self._clippingMonitorState === 'starting' || self._clippingMonitorState === 'running') {
    return;
  }

  if (self.monitorReconnectTimer) {
    return;
  }

  self._clippingMonitorState = 'starting';
  self._clippingMonitorRequested = true;

  // Create a new WebSocket connection if not already open
  if (!this.monitorConnection || this.monitorConnection.readyState !== WebSocket.OPEN) {
    self.monitorConnectionGeneration = (self.monitorConnectionGeneration || 0) + 1;
    this.monitorConnection = new WebSocket(url);
    this.monitorConnection.__fusionDspConnectionId = self.monitorConnectionGeneration;
    this.monitorConnection.__fusionDspHasLoggedOpen = false;
    setupMonitorConnection(this.monitorConnection);
  }

  function setupMonitorConnection(connection) {
    let connectionOpenTime = null;

    connection.onopen = () => {
      if (connection !== self.monitorConnection) {
        return;
      }

      if (self.monitorReconnectTimer) {
        clearTimeout(self.monitorReconnectTimer);
        self.monitorReconnectTimer = null;
      }

      self._clippingMonitorState = 'running';

      if (!connection.__fusionDspHasLoggedOpen) {
        connection.__fusionDspHasLoggedOpen = true;
        self.logger.info(logPrefix + ' Clipping Monitor started');
      }

      connectionOpenTime = Date.now();
      // Reset reconnect delay on successful connection that stays open
      setTimeout(() => {
        if (connection.readyState === WebSocket.OPEN) {
          self.monitorReconnectDelay = monitorReconnectBaseMs;
        }
      }, monitorReconnectResetMs);
    };

    connection.onerror = (error) => {
      if (connection !== self.monitorConnection) {
        return;
      }
      self.logger.error(logPrefix + ` Monitor WebSocket error: ${error}`);
    };

    connection.onmessage = (event) => {
      if (connection !== self.monitorConnection) {
        return;
      }

      if (self.isStopping) return; // Exit if stopping

      const replyString = Buffer.from(event.data).toString();

      let parsed;
      try {
        parsed = JSON.parse(replyString);
      } catch (err) {
        self.logger.error(logPrefix + ' Parse error: ' + err);
        return;
      }

      if (parsed.hasOwnProperty('GetClippedSamples')) {
        const clippedSamples = parsed.GetClippedSamples.value;
        self.lastClippedSamples = clippedSamples;  // Store clipped sample value

        if (clippedSamples >= 100) {  // Clipping threshold
          self.logger.info(logPrefix + ' Clipped samples detected: ' + clippedSamples);
          self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('CLIPPING_WARNING'));
          self.resetClippedSamples();  // Reset clipped samples
        }
      }
    };

    connection.onclose = () => {
      if (connection !== self.monitorConnection) {
        return;
      }

      self.monitorConnection = null;
      self._clippingMonitorState = 'stopped';

      if (!self.isStopping) {
        // Check if connection was up long enough to reset delay
        if (connectionOpenTime && (Date.now() - connectionOpenTime) >= monitorReconnectResetMs) {
          self.monitorReconnectDelay = monitorReconnectBaseMs;
        }

        let currentDelay = self.monitorReconnectDelay;
        self.logger.info(logPrefix + ` Clipping Monitor reconnecting in ${currentDelay}ms`);

        if (self.monitorReconnectTimer) {
          clearTimeout(self.monitorReconnectTimer);
        }

        self.monitorReconnectTimer = setTimeout(() => {
          self.monitorReconnectTimer = null;
          if (!self.isStopping) {
            self.monitorClippedSamples(); // Reconnect and restart monitoring
          }
        }, currentDelay);

        // Increase delay for next time (exponential backoff, capped)
        self.monitorReconnectDelay = Math.min(self.monitorReconnectDelay * 2, monitorReconnectMaxMs);
      }
    };
  }
  // Periodically send commands to get clipped samples
  const sendPeriodicCommands = () => {
    if (self.isStopping) return;

    if (self.monitorConnection && self.monitorConnection.readyState === WebSocket.OPEN) {
      self.monitorConnection.send(commands.getClippedSamples);

      setTimeout(() => {
        if (!self.isStopping && self.lastClippedSamples > 0) {
          self.resetClippedSamples();  // Reset only if clippedSamples > 0
        }
      }, 100);
    } else {
      self.logger.warn(logPrefix + ' Monitor WebSocket not open, skipping commands');
    }
  };

  // Start periodic monitoring if not already running
  if (!this.monitorIntervalId) {
    this.monitorIntervalId = setInterval(sendPeriodicCommands, 20000);
    sendPeriodicCommands();
  }
};

//------------Fir features----------------

//-----------here we define how to swap filters----------------------

FusionDsp.prototype.areSampleswitch = function () {
  const self = this;
  const leftFilter1 = self.config.get('leftfilter');
  const rightFilter1 = self.config.get('rightfilter');

  const supportedRates = [
    '8000', '11025', '12000', '16000', '22050', '24000', '32000',
    '44100', '48000', '88200', '96000', '176400', '192000', '384000'
  ];
  const sampleRateRegex = new RegExp(`(?:${supportedRates.join('|')})`, 'i');

  const buildPlaceholderInfo = (filterName) => {
    if (!filterName || filterName === 'None') {
      return null;
    }

    if (filterName.includes('$samplerate$')) {
      return {
        placeholder: filterName,
        sampleRate: '$samplerate$'
      };
    }

    const match = sampleRateRegex.exec(filterName);
    if (!match) {
      return null;
    }

    const sampleRateToken = match[0];
    const placeholder = filterName.replace(sampleRateRegex, '$samplerate$');
    return {
      placeholder,
      sampleRate: sampleRateToken
    };
  };

  const getSwappableFilter = (filterName) => {
    const info = buildPlaceholderInfo(filterName);
    if (!info) {
      return null;
    }

    let files = [];
    try {
      files = fs.readdirSync(filterfolder);
    } catch (err) {
      self.logger.error(logPrefix + ' Error reading filter folder: ' + err.message);
      return null;
    }

    const matchingSamplerates = new Set();
    files.forEach((file) => {
      const candidateInfo = buildPlaceholderInfo(file);
      if (candidateInfo && candidateInfo.placeholder === info.placeholder) {
        matchingSamplerates.add(candidateInfo.sampleRate.toLowerCase());
      }
    });

    if (matchingSamplerates.size >= 2) {
      return {
        placeholder: info.placeholder,
        samplerates: Array.from(matchingSamplerates)
      };
    }

    return null;
  };

  const leftSwap = getSwappableFilter(leftFilter1);
  const rightSwap = getSwappableFilter(rightFilter1);

  if (leftSwap && rightSwap) {
    self.logger.info(logPrefix + ' sample switch possible for both filters');
    self.config.set('leftfilter', leftSwap.placeholder);
    self.config.set('rightfilter', rightSwap.placeholder);
    self.config.set('autoswitchsamplerate', true);
  } else {
    self.config.set('autoswitchsamplerate', false);
    self.logger.info(logPrefix + ' sample switch not possible');

  }

  self.refreshUI();
};

//------------Here we detect if clipping occurs while playing ------
FusionDsp.prototype.testclipping = function () {
  const self = this;
  let defer = libQ.defer();
  let messageDisplayed;
  let arrreduced;
  let arr = [];
  let filelength = self.config.get('filter_size');
  let track = '/data/plugins/audio_interface/fusiondsp/testclipping/testclipping.wav';

  const setState = function () {
    return new Promise((resolve, reject) => {
      self.commandRouter.executeOnPlugin('music_service', 'mpd', 'pause');

      self.config.set('loudness', false);
      self.config.set('monooutput', false);
      self.config.set('crossfeed', 'None');
      self.config.set('attenuationl', 0);
      self.config.set('attenuationr', 0);
      self.config.set('muteleft', false);
      self.config.set('muteright', false);
      self.config.set('leftlevel', 0);
      self.config.set('rightlevel', 0);
      self.config.set('testclipping', true);



      try {

        new Promise((delayResolve) => setTimeout(delayResolve, 4000))
          .then(() => self._doCreateCamilladspfile(null))
          .then(() => resolve())
          .catch((error) => {
            self.logger.error(logPrefix + ' Failed to prepare CamillaDSP before clipping test: ' + error.message);
            reject(error);
          });
      } catch (error) {
        self.logger.error(logPrefix + ' Failed to prepare CamillaDSP before clipping test: ' + error.message);
        reject(error);
      }
    });
  };

  // Ignore clipping entries left by a previous test run.
  const clearClippingLog = function () {
    try {
      fs.truncateSync('/tmp/camilladsp.log', 0);
    } catch (error) {
      self.logger.warn(logPrefix + ' Could not clear clipping log: ' + error.message);
    }
  };
  const launchAplay = function () {
    self.commandRouter.pushToastMessage('info', '⏳⌛⏳⌛');

    return new Promise((resolve, reject) => {
      self.logger.info(logPrefix + ' Waiting 2s before starting clipping test tone via aplay on device=volumio');
      setTimeout(() => {
        const player = spawn('/usr/bin/aplay', ['-c2', '--device=volumio', track]);
        player.stdout.on('data', (output) => {
          self.logger.info(logPrefix + ' aplay stdout: ' + output.toString());
        });
        player.stderr.on('data', (output) => {
          self.logger.warn(logPrefix + ' aplay stderr: ' + output.toString());
        });
        player.once('error', (error) => {
          self.logger.error(logPrefix + ' Error in clipping detection: ' + error.message);
          reject(error);
        });
        player.once('spawn', () => {
          self.logger.info(logPrefix + ' aplay is playing test file');
          resolve();
        });
        player.once('close', (code, signal) => {
          if (code !== 0) {
            self.logger.error(logPrefix + ` aplay exited with code ${code}, signal ${signal}`);
          }
        });
      }, 2000);
    });
  };

  const getAttenuation = function () {
    return new Promise((resolve) => {
      let rawlog;
      try {
        rawlog = fs.readFileSync('/tmp/camilladsp.log', 'utf8');
        var o = 0;
        var result = (rawlog.split('\n'));
        for (o; o < result.length; o++) {
          if (result[o].indexOf('Clipping detected') != -1) {
            let filteredMessage = result[o].replace(' dB', ',').replace('peak +', '').split(',');
            let attcalculated = filteredMessage[2];
            messageDisplayed = Number(attcalculated);
            self.logger.info(logPrefix + ' clipping detection gives values in line ' + o + ' ' + messageDisplayed);
            arr.push(messageDisplayed);
          }
        }
      } catch (err) {
        self.logger.error(logPrefix + ' An error occurs while reading file');
      }

      arr.sort((a, b) => {
        if (a > b) return 1;
        if (a < b) return -1;
        return 0;
      });
      /*
            if (arr.length === 0) {
              self.logger.warn(logPrefix + ' No clipping result found in the current test log');
              self.config.set('testclipping', false);
              resolve();
              return;
            }
      */
      let offset = 1; // 3.8;
      let arrreducedr = ((arr.toString().split(',')).pop());
      arrreduced = (+arrreducedr + offset).toFixed(2);

      self.config.set('attenuationl', arrreduced);
      self.config.set('attenuationr', arrreduced);
      self.config.set('testclipping', false);
      self.commandRouter.pushToastMessage('success', self.commandRouter.getI18nString('AUTO_ATTENUATION_SET') + arrreduced + ' dB', self.commandRouter.getI18nString('FILTER_LENGTH') + filelength);
      resolve();
    });
  };

  const restoreState = function () {
    let ltest, rtest, cleftfilter, crightfilter, test;

    cleftfilter = filterfolder + self.config.get('leftfilter');
    crightfilter = filterfolder + self.config.get('rightfilter');

    ltest = ('Eq1' + '|' + 'Conv' + '|L' + cleftfilter + '|' + arrreduced + '|');
    rtest = ('Eq2' + '|' + 'Conv' + '|R' + crightfilter + '|' + arrreduced + '|');
    test = ltest + rtest;
    self.config.set('mergedeq', test);
    self.config.set('savedmergedeqfir', test);

    let restoreState4Clipping = self.config.get('state4Clipping');
    const state = restoreState4Clipping;

    self.config.set('crossfeed', state.crossfeed || 'None');
    self.config.set('monooutput', state.monooutput || false);
    self.config.set('loudness', state.loudness || false);
    self.config.set('leftlevel', state.leftlevel || 0);
    self.config.set('rightlevel', state.rightlevel || 0);
    self.config.set('delay', state.delay || 0);
    self.config.set('delayscope', state.delayscope || 'None');
    self.config.set('muteleft', state.muteleft || false);
    self.config.set('muteright', state.muteright || false);
    self.config.set('ldistance', state.ldistance || 0);
    self.config.set('rdistance', state.rdistance || 0);
    self.config.set('permutchannel', state.permutchannel || false);

    self.config.set('muteleft', false);
    self.config.set('muteright', false);
    self.config.set('leftlevel', state.leftlevel || 0);
    self.config.set('rightlevel', state.rightlevel || 0);
    self.logger.info(logPrefix + ' Restored State4Clipping: ' + JSON.stringify(restoreState4Clipping, null, 2));

    // self.refreshUI();
    //  self.createCamilladspfile();
    defer.resolve();
  };

  setState()
    .then(() => launchAplay())
    .then(() => new Promise((resolve) => setTimeout(resolve, 2000)))
    .then(() => getAttenuation())
    .then(() => restoreState())
    .then(() => clearClippingLog())

    .then(() => {
      self.createCamilladspfile();
      self.refreshUI();

    })
    .catch((error) => {
      self.logger.error(logPrefix + ' Clipping test failed: ' + error.message);
      defer.reject(error);
    });
  return defer.promise;
};

FusionDsp.prototype.dfiltertype = function (data) {
  const self = this;
  let skipvalue = '';
  const filtername = self.config.get('leftfilterlabel');
  const filext = filtername.split('.').pop().toString();
  let auto_filter_format;
  let filelength;
  let convtype = "Raw";

  const fileExtensions = {
    pcm: { format: 'F32_LE', sizeDivisor: 4 },
    txt: { format: 'TEXT', lineCount: true, sizeDivisor: 1 },
    raw: { format: 'F32_LE', sizeDivisor: 4 },
    dbl: { format: 'F64_LE', sizeDivisor: 8 },
    wav: { convtype: "Wav" },
    None: { format: 'TEXT' }
  };

  const extensionData = fileExtensions[filext];

  if (extensionData) {
    auto_filter_format = extensionData.format;
    convtype = extensionData.convtype || convtype;

    if (extensionData.sizeDivisor) {
      try {
        const filterPath = path.join(filterfolder, filtername);
        const stat = fs.statSync(filterPath);
        if (extensionData.lineCount) {
          const contents = fs.readFileSync(filterPath, 'utf8');
          filelength = (contents.match(/\n/g) || []).length;
        } else {
          filelength = stat.size / extensionData.sizeDivisor;
        }
        self.config.set('filter_size', filelength);
      } catch (err) {
        self.logger.error(`${logPrefix} An error occurs while reading file: ${err.message}`);
      }
    }
  } else {
    const modalData = {
      title: self.commandRouter.getI18nString('FILTER_FORMAT_TITLE'),
      message: self.commandRouter.getI18nString('FILTER_FORMAT_MESS'),
      size: 'lg',
      buttons: [{
        name: 'CloseModals',
        class: 'btn btn-warning'
      }]
    };
    self.commandRouter.broadcastMessage("openModal", modalData);
  }

  filelength = self.config.get('filter_size');
  self.config.set('filter_format', auto_filter_format);
  self.config.set('convtype', convtype);

  const validSizes = [2048, 4096, 8192, 16384, 32768, 65536, 131072, 262144];
  const valfound = validSizes.includes(Number(filelength));

  if (valfound) {
    self.logger.info(`${logPrefix} File size found in array!`);
  } else {
    self.logger.error(`${logPrefix} File size not found in array!`);
  }

  return { skipvalue, valfound };
};


// Guard against multiple samplerate change events in short amount of time
let isSamplerateUpdating = false;
const SAMPLERATE_UPDATE_IN_PROGRESS = "SAMPLERATE_UPDATE_IN_PROGRESS";
const streamWatcherDebounceMs = 200;

FusionDsp.prototype.checksamplerate = function () {

  const self = this;

  if (self._stopSampleRateWatcher) {
    self._stopSampleRateWatcher();
  }
  self.pushstateSamplerate = null;
  self._pendingStreamParams = false;

  let debounceTimeout = null;
  let watcher = null;
  let watcherActive = true;

  self._stopSampleRateWatcher = function () {
    watcherActive = false;
    if (debounceTimeout) {
      clearTimeout(debounceTimeout);
      debounceTimeout = null;
    }
    if (watcher) {
      watcher.close();
      watcher = null;
    }
    if (self.readStreamParams === debouncedCallbackRead) {
      self.readStreamParams = null;
    }
    self._pendingStreamParams = false;
    isSamplerateUpdating = false;
  };

  /**
   * Callback invoked when fileStreamParams changes. In this callback
   * we read the stream parameters, validate them and update camilladsp
   * configuration file to accomodate changes. Debounced to avoid
   * multiple restarts from a single ALSA write (fs.watch can fire multiple times).
   */
  let callbackRead = function () {

    let hcurrentsamplerate;
    let hformat;
    let hchannels;
    let hbitdepth;
    let needRestart = false;

    try {

      let content = fs.readFileSync(fileStreamParams).toString();

      self.logger.info(logPrefix + " ---- read samplerate, raw: " + content);

      [hcurrentsamplerate, hformat, hchannels, hbitdepth] = content.split(",");

      if (!hcurrentsamplerate)
        throw "invalid sample rate";

      if (isSamplerateUpdating === true) {
        self.logger.info(logPrefix + " ---- read samplerate skipped, rate is already updating; keeping " + self.pushstateSamplerate);
        throw SAMPLERATE_UPDATE_IN_PROGRESS;
      }

      isSamplerateUpdating = true;

      // Not running means the last stream ended and CamillaDSP is waiting
      // for this one, so start it even if the rate is unchanged.
      if (self.pushstateSamplerate != hcurrentsamplerate ||
        (self.camillaProcess && !self.camillaProcess.isRunning()))
        needRestart = true;

      if (!self.camillaProcess) {
        self.logger.warn(logPrefix + ' CamillaDSP instance is not ready while reading sample rate');
        self._pendingStreamParams = true;
        isSamplerateUpdating = false;
        return;
      }

      if (needRestart === true) {
        self.logger.info(logPrefix + " ---- read samplerate from file: " + hcurrentsamplerate);
        self.pushstateSamplerate = hcurrentsamplerate;

        // Synchronous stop, the function will return only when the process has been
        // really terminated
        self.camillaProcess.stop();

        const configPromise = self.createCamilladspfile(function () {
          if (self._isStopping || !self.camillaProcess) {
            self._pendingStreamParams = !self._isStopping;
            isSamplerateUpdating = false;
            return;
          }
          self.camillaProcess.start();
          self._pendingStreamParams = false;
          isSamplerateUpdating = false;
        });
        configPromise.then(
          () => {},
          (error) => {
            self._pendingStreamParams = !self._isStopping;
            isSamplerateUpdating = false;
            if (!self._isStopping) {
              self.logger.error(logPrefix + ' Failed to apply stream sample rate: ' + error.message);
            }
          }
        );

      } else {

        self.logger.info(logPrefix + " ---- read samplerate from file: " + hcurrentsamplerate);
        self.pushstateSamplerate = hcurrentsamplerate;
        self._pendingStreamParams = false;
        self.createCamilladspfile().then(
          () => {
            isSamplerateUpdating = false;
          },
          (error) => {
            self._pendingStreamParams = !self._isStopping;
            isSamplerateUpdating = false;
            if (!self._isStopping) {
              self.logger.error(logPrefix + ' Failed to reload stream sample rate: ' + error.message);
            }
          }
        );

      }

    } catch (e) {

      // Only clear lock on real errors; skip clear when update already in progress
      if (e !== SAMPLERATE_UPDATE_IN_PROGRESS) {
        isSamplerateUpdating = false;
        self.logger.error(logPrefix + e);
      }

    }

  };

  let debouncedCallbackRead = function () {
    if (!watcherActive) return;
    if (debounceTimeout) clearTimeout(debounceTimeout);
    debounceTimeout = setTimeout(function () {
      debounceTimeout = null;
      if (watcherActive) callbackRead();
    }, streamWatcherDebounceMs);
  };

  // camilladsp-js calls this when CamillaDSP exits while a stream is open
  self.readStreamParams = debouncedCallbackRead;

  // Install a file watcher over fileStreamParams
  // when the file changes, read the content and update the samplerate (debounced)
  try {
    watcher = fs.watch(fileStreamParams);
    watcher.on("change", debouncedCallbackRead);
    self.logger.info(logPrefix + " ---- installed callbackRead (debounced " + streamWatcherDebounceMs + "ms)");
  } catch (e) {
    self.logger.error(logPrefix + " ### ERROR: could not watch file " + fileStreamParams + " for sampling rate check");
  }

};

FusionDsp.prototype.getCamillaFiltersConfig = function (selectedsp, chunksize, hcurrentsamplerate) {
  const self = this;

  var pipeliner, pipelines, pipelinelr, pipelinerr = '';
  var eqo, eqc, eqv, eqa
  var typec, typer;
  var result = '';
  var gainmaxused = [];
  let scopec, scoper;
  var nbreq = (self.config.get('nbreq'))
  var effect = self.config.get('effect')
  var leftlevel = self.config.get('leftlevel')
  var rightlevel = self.config.get('rightlevel')
  //----fIr VARIABLES----
  let leftfilter = self.config.get('leftfilter');
  let filter1 = leftfilter
  let rightfilter = self.config.get('rightfilter');
  let filter2 = rightfilter
  var attenuation = self.config.get('attenuationl');
  var testclipping = self.config.get('testclipping')

  // var smpl_rate = self.config.get('smpl_rate')
  var filter_format = self.config.get('filter_format')
  if (selectedsp == "convfir") {
    let val = self.dfiltertype();
    let skipval = val.skipvalue
  }
  var channels = 2;
  var filterr;
  let convatt
  var gainresult, gainclipfree
  let eqval = self.config.get('mergedeq')
  let subtypex = eqval.toString().split('|')
  let resulttype = ''
  let crossatt, crossfreq
  let loudnessGain = self.config.get('loudnessGain')

  // Load PEQ mute state
  let peqMutedFilters = null;
  if (selectedsp === 'PEQ') {
    var peqmuteStr = self.config.get('peqmute') || '';
    peqMutedFilters = peqmuteStr ? peqmuteStr.split(',') : [];
  }

  let enableresampling = self.config.get('enableresampling')
  let resamplingq = self.config.get('resamplingq')
  let resamplingset = self.config.get('resamplingset')
  let allowdownsamplig = true
  let autoatt = self.config.get('autoatt')

  //----compose output----
  // the crossover needs one output pair per way, other modes stay stereo
  const outchannels = selectedsp === 'crossover' ? crossover.outputChannels(self) : 2;
  if (testclipping) {
    self.logger.info(logPrefix + ' Clipping test mode enabled, output will be sent to /dev/null in camilla');

    var composeout = ''
    composeout += '  playback:' + '\n';
    composeout += '    type: File' + '\n';
    composeout += '    channels: ' + outchannels + '\n';
    composeout += '    filename: "/dev/null"' + '\n';
    composeout += '    format: S32_LE' + '\n';

  } else if (testclipping == false) {
    //  self.logger.info(logPrefix + ' Clipping test mode disabled, output will be sent to postDsp in camilla');

    var composeout = ''
    composeout += '  playback:' + '\n';
    composeout += '    type: Alsa' + '\n';
    composeout += '    channels: ' + outchannels + '\n';
    composeout += '    device: "postDsp"' + '\n';
    composeout += '    format: S32_LE' + '\n';
  }
  //------resampling section-----

  var composeddevice = '';
  let capturesamplerate = hcurrentsamplerate;
  let outputsamplerate = capturesamplerate;
  if (enableresampling) {
    let profile
    switch (resamplingq) {
      case ("+"):
        profile = 'VeryFast'
        break;
      case ("++"):
        profile = 'Fast'
        break;
      case ("+++"):
        profile = 'Balanced'
        break;
      case ("++++"):
        profile = 'Accurate'
        break;
      default: "+++"
    }

    composeddevice += '  resampler:\n';
    composeddevice += '    type: ' + 'AsyncSinc' + '\n';
    composeddevice += '    profile: ' + profile + '\n';
    composeddevice += '  capture_samplerate: ' + capturesamplerate;
    outputsamplerate = resamplingset;
  } else if (enableresampling == false) {
    composeddevice += '  capture_samplerate: ' + capturesamplerate;
    composeddevice = '\n';
  }
  // crossover: same devices section as above, only filters, mixer and pipeline differ
  if (selectedsp === 'crossover') {
    const xo = crossover.sections(self, outputsamplerate);
    return fs.readFileSync(__dirname + "/camilladsp.conf.yml", 'utf8')
      .replace("${chunksize}", () => chunksize)
      .replace("${resampling}", () => composeddevice)
      .replace("${outputsamplerate}", () => outputsamplerate)
      .replace("${composeout}", () => composeout)
      .replace("${resulteq}", () => xo.filters)
      .replace("${mixers}", () => xo.mixers)
      .replace("${composedpipeline}", () => xo.pipeline);
  }

  //------crossfeed section------

  var crossconfig = self.config.get('crossfeed')
  const crossfeedValue = Array.isArray(crossconfig) ? crossconfig[0] : (crossconfig || 'None');
  const crossfeedStrength = Number(getCrossfeedStrength(self)) || 0;
  var is_natural = (crossfeedValue || '').includes("nc_") || (crossfeedValue || '').includes("sadie_")
  if ((crossfeedValue != 'None') && (!is_natural) && (crossfeedValue !== 'cross_talk-can')) {
    var composedeq = '';

    self.logger.info(logPrefix + ' Crossfeed selected : ' + crossfeedValue)
    switch (crossfeedValue) {
      case ("bauer"):
        crossfreq = 700
        crossatt = 4.5
        break;
      case ("chumoy"):
        crossfreq = 700
        crossatt = 6
        break;
      case ("jameier"):
        crossfreq = 650
        crossatt = 9.5
        break;
      case ("linkwitz"):
        crossfreq = 700
        crossatt = 2
        break;
      case ("None"):
        crossatt = 0
        //   composedeq += ''
        break;
      default: "None"

    }

    composedeq += '  highcross:\n'
    composedeq += '    type: Biquad\n'
    composedeq += '    parameters:\n'
    composedeq += '      type: Highshelf\n'
    composedeq += '      freq: ' + crossfreq + '\n'
    composedeq += '      slope: 6\n'
    composedeq += '      gain: ' + crossatt + '\n'
    composedeq += '\n'
    composedeq += '  lpcross:\n'
    composedeq += '    type: Biquad\n'
    composedeq += '    parameters:\n'
    composedeq += '      type: LowpassFO\n'
    composedeq += '      freq: ' + crossfreq + '\n'
    composedeq += '\n'
    composedeq += '  delay:\n'
    composedeq += '    type: Delay\n'
    composedeq += '    parameters:\n'
    composedeq += '      delay: 0.32\n'
    composedeq += '      unit: ms\n'
    composedeq += '      subsample: false\n'
    composedeq += '      \n'
    result += composedeq


  }

  if (crossfeedValue === 'cross_talk-can') {
    var composedeq = '';

    self.logger.info(logPrefix + ' Crossfeed selected : ' + crossfeedValue)


    composedeq += '  highpass_lower:\n'
    composedeq += '    type: BiquadCombo\n'
    composedeq += '    parameters:\n'
    composedeq += '      type: LinkwitzRileyHighpass\n'
    composedeq += '      freq: 250\n'
    composedeq += '      order: 4\n'
    composedeq += '\n'
    composedeq += '  lowpass_lower:\n'
    composedeq += '    type: BiquadCombo\n'
    composedeq += '    parameters:\n'
    composedeq += '      type: LinkwitzRileyLowpass\n'
    composedeq += '      freq: 250\n'
    composedeq += '      order: 4\n'
    composedeq += '\n'
    composedeq += '  highpass_upper:\n'
    composedeq += '    type: BiquadCombo\n'
    composedeq += '    parameters:\n'
    composedeq += '      type: LinkwitzRileyHighpass\n'
    composedeq += '      freq: 5000\n'
    composedeq += '      order: 4\n'
    composedeq += '\n'
    composedeq += '  lowpass_upper:\n'
    composedeq += '    type: BiquadCombo\n'
    composedeq += '    parameters:\n'
    composedeq += '      type: LinkwitzRileyLowpass\n'
    composedeq += '      freq: 5000\n'
    composedeq += '      order: 4\n'
    result += composedeq

  }

  if ((crossfeedValue != 'None') && (is_natural) && (effect)) {
    var composedeq = '';

    let hrtf_filterl = '';
    let hrtf_filterr = '';
    crossatt = 3;

    self.logger.info(logPrefix + ' crossfeed  ' + crossfeedValue)
    switch (crossfeedValue) {
      case ("nc_11_30"):
        hrtf_filterl = "NC_11_30/NC_11_30_Left_$samplerate$.wav";
        hrtf_filterr = "NC_11_30/NC_11_30_Right_$samplerate$.wav";
        break;
      case ("nc_11_50"):
        hrtf_filterl = "NC_11_50/NC_11_50_Left_$samplerate$.wav";
        hrtf_filterr = "NC_11_50/NC_11_50_Right_$samplerate$.wav";
        break;
      case ("sadie_d1"):
        hrtf_filterl = "SADIE_D1/SADIE_D1_Left_30deg_$samplerate$.wav";
        hrtf_filterr = "SADIE_D1/SADIE_D1_Right_30deg_$samplerate$.wav";
        break;
      case ("sadie_h15m"):
        hrtf_filterl = "SADIE_H15/SADIE_H15_mod_Left_30deg_$samplerate$.wav";
        hrtf_filterr = "SADIE_H15/SADIE_H15_mod_Right_30deg_$samplerate$.wav";
        break;
    }

    composedeq += '  hrtf_conv_ll:\n';
    composedeq += '    type: Conv' + '\n';
    composedeq += '    parameters:' + '\n';
    composedeq += '      type: Wav' + '\n';
    composedeq += '      filename: ' + hrtffilterpath + hrtf_filterl + '\n';
    composedeq += '      channel: 0\n';
    composedeq += '      \n'
    composedeq += '  hrtf_conv_lr:\n';
    composedeq += '    type: Conv' + '\n';
    composedeq += '    parameters:' + '\n';
    composedeq += '      type: Wav' + '\n';
    composedeq += '      filename: ' + hrtffilterpath + hrtf_filterl + '\n';
    composedeq += '      channel: 1\n';
    composedeq += '      \n'
    composedeq += '  hrtf_conv_rl:\n';
    composedeq += '    type: Conv' + '\n';
    composedeq += '    parameters:' + '\n';
    composedeq += '      type: Wav' + '\n';
    composedeq += '      filename: ' + hrtffilterpath + hrtf_filterr + '\n';
    composedeq += '      channel: 0\n';
    composedeq += '      \n'
    composedeq += '  hrtf_conv_rr:\n';
    composedeq += '    type: Conv' + '\n';
    composedeq += '    parameters:' + '\n';
    composedeq += '      type: Wav' + '\n';
    composedeq += '      filename: ' + hrtffilterpath + hrtf_filterr + '\n';
    composedeq += '      channel: 1\n';
    composedeq += '      \n'
    result += composedeq

  } else {
    crossatt = 0
    composedeq += ''
  }

  //------end crossfeed section

  //------delay
  let delayscope = self.config.get('delayscope')
  if (delayscope != 'None') {
    var composedeq = '';
    var pipelineL = '';
    var pipelineR = '';
    composedeq += '  delayG' + ':\n';
    composedeq += '    type: Delay' + '\n';
    composedeq += '    parameters:' + '\n';
    composedeq += '      delay: ' + self.config.get("delay") + '\n';
    composedeq += '      unit: ms' + '\n';
    composedeq += '      subsample: false' + '\n';
    composedeq += '' + '\n';
    result += composedeq

  }
  //-----end delay

  //------volume loudness section---

  let loudness = self.config.get('loudness')
  if ((loudness) && (effect)) {
    self.logger.info(logPrefix + ' Loudness is ON ' + loudness)
    var composedeq = '';
    var pipelineL = '';
    var pipelineR = '';

    composedeq += '  highshelf:\n'
    composedeq += '    type: Biquad\n'
    composedeq += '    parameters:\n'
    composedeq += '      type: Highshelf\n'
    composedeq += '      freq: 10620\n'
    composedeq += '      q: 1.38\n'
    composedeq += '      gain: ' + ((loudnessGain * 0.2811168954093706)).toFixed(2) + '\n'
    composedeq += '' + '\n'
    composedeq += '  lowshelf:\n';
    composedeq += '    type: Biquad' + '\n';
    composedeq += '    parameters:' + '\n';
    composedeq += '      type: LowshelfFO\n';
    composedeq += '      freq: 120\n';
    composedeq += '      gain: ' + loudnessGain + '\n';
    composedeq += '' + '\n'
    composedeq += '  peakloudness:\n';
    composedeq += '    type: Biquad' + '\n';
    composedeq += '    parameters:' + '\n';
    composedeq += '      type: Peaking\n';
    composedeq += '      freq: 2000\n';
    composedeq += '      q: 0.6\n';
    composedeq += '      gain: ' + ((loudnessGain * -0.061050638902035)).toFixed(2) + '\n';
    composedeq += '' + '\n'
    composedeq += '  peakloudness2:\n';
    composedeq += '    type: Biquad' + '\n';
    composedeq += '    parameters:' + '\n';
    composedeq += '      type: Peaking\n';
    composedeq += '      freq: 4000\n';
    composedeq += '      q: 0.8\n';
    composedeq += '      gain: ' + ((loudnessGain * -0.0274491244675816)).toFixed(2) + '\n';
    composedeq += '' + '\n'
    composedeq += '  peakloudness3:\n';
    composedeq += '    type: Biquad' + '\n';
    composedeq += '    parameters:' + '\n';
    composedeq += '      type: Peaking\n';
    composedeq += '      freq: 8000\n';
    composedeq += '      q: 2.13\n';
    composedeq += '      gain: ' + ((loudnessGain * 0.0709891150023663)).toFixed(2) + '\n';
    composedeq += '' + '\n'

    result += composedeq
    //-----loudness pipeline

    // gainmaxused += loudnessGain
  }
  else {
    loudnessGain = 0
  }

  for (let o = 1; o < (nbreq + 1); o++) {

    typec = subtypex[((o - 1) * 4) + 1];
    resulttype += typec
  }
  if (resulttype.indexOf('None') == -1) {
    //self.logger.info(logPrefix+' resultype dif from None ' + resulttype)
  } else {
    //self.logger.info(logPrefix+' Resultype only None ' + resulttype)
    var composedeq = '';
    composedeq += '  nulleq:' + '\n';
    composedeq += '    type: Conv' + '\n';
    composedeq += '    parameters:' + '\n';
    composedeq += '      type: Values' + '\n';
    composedeq += '      values: [1]' + '\n';
    pipeliner = '      - nulleq';
    result += composedeq
    pipelinelr = pipeliner.slice(8)
    pipelinerr = pipeliner.slice(8)

    self.logger.info(logPrefix + ' Nulleq applied')

    gainresult = 0
    gainclipfree = 0
  }


  if (effect == false) {
    var composedeq = '';
    composedeq += '  nulleq:' + '\n';
    composedeq += '    type: Conv' + '\n';

    //self.logger.info(logPrefix + ' Effects disabled')
    gainresult = 0
    gainclipfree = self.config.get('gainapplied')

  } else {

    for (let o = 1; o < (nbreq + 1); o++) {
      // Skip muted PEQ filters
      if (peqMutedFilters && peqMutedFilters[o - 1] === '1') {
        continue;
      }

      eqo = ("eq" + o + "c");
      eqa = subtypex[((o - 1) * 4) + 3]//("eq" + o);
      typec = subtypex[((o - 1) * 4) + 1];
      scoper = subtypex[((o - 1) * 4) + 2]//("scope" + o);
      convatt = subtypex[((o - 1) * 4) + 3]//("scope" + o);

      var composedeq = '';
      var gainmax;
      var pipelineL = '';
      var pipelineR = '';

      typer = typec//self.config.get(typec);
      if (eqa == undefined) {
        throw new Error(logPrefix + ' Error in eqv! Cannot split values for Eq' + o);
      }
      eqv = eqa.split(',');
      var coef;
      var eqc = 'eq' + o;

      if (eqv[0] < hcurrentsamplerate / 2) {

        if ((typer == 'Highshelf' || typer == 'Lowshelf')) {

          composedeq += '  ' + eqc + ':\n';
          composedeq += '    type: Biquad' + '\n';
          composedeq += '    parameters:' + '\n';
          composedeq += '      type: ' + typer + '\n';
          composedeq += '      freq: ' + eqv[0] + '\n';
          composedeq += '      slope: ' + eqv[2] + '\n';
          composedeq += '      gain: ' + eqv[1] + '\n';
          composedeq += '' + '\n';
          gainmax = ',' + eqv[1];
          if (scoper == 'L') {
            pipelineL = '      - ' + eqc + '\n';

          } else if (scoper == 'R') {
            pipelineR = '      - ' + eqc + '\n';

          } else if (scoper == 'L+R') {
            pipelineL = '      - ' + eqc + '\n';
            pipelineR = '      - ' + eqc + '\n';
          }
        }
        if ((typer == 'Highshelf2' || typer == 'Lowshelf2')) {

          composedeq += '  ' + eqc + ':\n';
          composedeq += '    type: Biquad' + '\n';
          composedeq += '    parameters:' + '\n';
          composedeq += '      type: ' + typer.slice(0, -1) + '\n';
          composedeq += '      freq: ' + eqv[0] + '\n';
          composedeq += '      q: ' + eqv[2] + '\n';
          composedeq += '      gain: ' + eqv[1] + '\n';
          composedeq += '' + '\n';
          gainmax = ',' + eqv[1];
          if (scoper == 'L') {
            pipelineL = '      - ' + eqc + '\n';

          } else if (scoper == 'R') {
            pipelineR = '      - ' + eqc + '\n';

          } else if (scoper == 'L+R') {
            pipelineL = '      - ' + eqc + '\n';
            pipelineR = '      - ' + eqc + '\n';
          }
        } else if (typer == 'Peaking') {

          composedeq += '  ' + eqc + ':\n';
          composedeq += '    type: Biquad' + '\n';
          composedeq += '    parameters:' + '\n';
          composedeq += '      type: ' + typer + '\n';
          composedeq += '      freq: ' + eqv[0] + '\n';
          composedeq += '      q: ' + eqv[2] + '\n';
          composedeq += '      gain: ' + eqv[1] + '\n';
          composedeq += '' + '\n';
          gainmax = ',' + eqv[1];
          if (scoper == 'L') {
            pipelineL = '      - ' + eqc + '\n';

          } else if (scoper == 'R') {
            pipelineR = '      - ' + eqc + '\n';

          } else if (scoper == 'L+R') {
            pipelineL = '      - ' + eqc + '\n';
            pipelineR = '      - ' + eqc + '\n';
          }

        } else if (typer == 'Peaking2') {

          composedeq += '  ' + eqc + ':\n';
          composedeq += '    type: Biquad' + '\n';
          composedeq += '    parameters:' + '\n';
          composedeq += '      type: ' + typer.slice(0, -1) + '\n';
          composedeq += '      freq: ' + eqv[0] + '\n';
          composedeq += '      bandwidth: ' + eqv[2] + '\n';
          composedeq += '      gain: ' + eqv[1] + '\n';
          composedeq += '' + '\n';
          gainmax = ',' + eqv[1];
          if (scoper == 'L') {
            pipelineL = '      - ' + eqc + '\n';

          } else if (scoper == 'R') {
            pipelineR = '      - ' + eqc + '\n';

          } else if (scoper == 'L+R') {
            pipelineL = '      - ' + eqc + '\n';
            pipelineR = '      - ' + eqc + '\n';
          }

        } else if (typer == 'Conv') {
          var convtype = self.config.get('convtype')
          filterr = eval('filter' + o)

          var composedeq = '';
          composedeq += '  conv' + [o] + ':\n';
          composedeq += '    type: Conv' + '\n';
          composedeq += '    parameters:' + '\n';
          composedeq += '      type: ' + convtype + '\n';
          composedeq += '      filename: ' + filterfolder + filterr + '\n';
          if (convtype != 'Wav') {
            composedeq += '      format: ' + self.config.get("filter_format") + '\n';
          }
          //composedeq += '      ' + skipval + '\n';
          composedeq += '' + '\n';
          gainmax = ',' + convatt

          if (testclipping) {
            gainmax = ',0'
          }

          if (o == 1) {
            pipelineL = '      - conv1\n'
          }
          if (o == 2) {
            pipelineR = '      - conv2\n'
          }

          //result += composedeq

        } else if ((typer == 'Lowpass' || typer == 'Highpass' || typer == 'Notch')) {

          composedeq += '  ' + eqc + ':\n';
          composedeq += '    type: Biquad' + '\n';
          composedeq += '    parameters:' + '\n';
          composedeq += '      type: ' + typer + '\n';
          composedeq += '      freq: ' + eqv[0] + '\n';
          composedeq += '      q: ' + eqv[1] + '\n';
          composedeq += '' + '\n';
          gainmax = ',' + 0
          if (scoper == 'L') {
            pipelineL = '      - ' + eqc + '\n';

          } else if (scoper == 'R') {
            pipelineR = '      - ' + eqc + '\n';

          } else if (scoper == 'L+R') {
            pipelineL = '      - ' + eqc + '\n';
            pipelineR = '      - ' + eqc + '\n';

          }

        } else if ((typer == 'Notch2')) {

          composedeq += '  ' + eqc + ':\n';
          composedeq += '    type: Biquad' + '\n';
          composedeq += '    parameters:' + '\n';
          composedeq += '      type: ' + typer.slice(0, -1) + '\n';
          composedeq += '      freq: ' + eqv[0] + '\n';
          composedeq += '      bandwidth: ' + eqv[1] + '\n';
          composedeq += '' + '\n';
          gainmax = ',' + 0
          if (scoper == 'L') {
            pipelineL = '      - ' + eqc + '\n';

          } else if (scoper == 'R') {
            pipelineR = '      - ' + eqc + '\n';

          } else if (scoper == 'L+R') {
            pipelineL = '      - ' + eqc + '\n';
            pipelineR = '      - ' + eqc + '\n';

          }

        } else if (typer == 'LowshelfFO' || typer == 'HighshelfFO') {

          composedeq += '  ' + eqc + ':\n';
          composedeq += '    type: Biquad' + '\n';
          composedeq += '    parameters:' + '\n';
          composedeq += '      type: ' + typer + '\n';
          composedeq += '      freq: ' + eqv[0] + '\n';
          composedeq += '      gain: ' + eqv[1] + '\n';
          composedeq += '' + '\n';
          gainmax = ',' + eqv[1]
          if (scoper == 'L') {
            pipelineL = '      - ' + eqc + '\n';

          } else if (scoper == 'R') {
            pipelineR = '      - ' + eqc + '\n';

          } else if (scoper == 'L+R') {
            pipelineL = '      - ' + eqc + '\n';
            pipelineR = '      - ' + eqc + '\n';

          }

        } else if ((typer == 'LowpassFO' || typer == 'HighpassFO')) {

          composedeq += '  ' + eqc + ':\n';
          composedeq += '    type: Biquad' + '\n';
          composedeq += '    parameters:' + '\n';
          composedeq += '      type: ' + typer + '\n';
          composedeq += '      freq: ' + eqv[0] + '\n';
          composedeq += '' + '\n';
          gainmax = ',' + 0
          if (scoper == 'L') {
            pipelineL = '      - ' + eqc + '\n';

          } else if (scoper == 'R') {
            pipelineR = '      - ' + eqc + '\n';

          } else if (scoper == 'L+R') {
            pipelineL = '      - ' + eqc + '\n';
            pipelineR = '      - ' + eqc + '\n';

          }
        } else if (typer == 'LinkwitzTransform') {

          composedeq += '  ' + eqc + ':\n';
          composedeq += '    type: Biquad' + '\n';
          composedeq += '    parameters:' + '\n';
          composedeq += '      type: ' + typer + '\n';
          composedeq += '      freq_act: ' + eqv[0] + '\n';
          composedeq += '      q_act: ' + eqv[1] + '\n';
          composedeq += '      freq_target: ' + eqv[2] + '\n';
          composedeq += '      q_target: ' + eqv[3] + '\n';
          composedeq += '' + '\n';
          gainmax = ',' + 0
          if (scoper == 'L') {
            pipelineL = '      - ' + eqc + '\n';

          } else if (scoper == 'R') {
            pipelineR = '      - ' + eqc + '\n';

          } else if (scoper == 'L+R') {
            pipelineL = '      - ' + eqc + '\n';
            pipelineR = '      - ' + eqc + '\n';

          }

        } else if (typer == 'ButterworthHighpass' || typer == 'ButterworthLowpass') {

          composedeq += '  ' + eqc + ':\n';
          composedeq += '    type: BiquadCombo' + '\n';
          composedeq += '    parameters:' + '\n';
          composedeq += '      type: ' + typer + '\n';
          composedeq += '      freq: ' + eqv[0] + '\n';
          composedeq += '      order: ' + eqv[1] + '\n';
          composedeq += '' + '\n';
          gainmax = ',' + 0
          if (scoper == 'L') {
            pipelineL = '      - ' + eqc + '\n';

          } else if (scoper == 'R') {
            pipelineR = '      - ' + eqc + '\n';

          } else if (scoper == 'L+R') {
            pipelineL = '      - ' + eqc + '\n';
            pipelineR = '      - ' + eqc + '\n';

          }

        } else if (typer == 'Tilt') {

          composedeq += '  ' + eqc + ':\n';
          composedeq += '    type: BiquadCombo' + '\n';
          composedeq += '    parameters:' + '\n';
          composedeq += '      type: Tilt' + '\n';
          composedeq += '      gain: ' + eqv[0] + '\n';
          composedeq += '' + '\n';
          gainmax = ',' + (Math.abs(Number(eqv[0])) / 2);

          //gainmax = ',' + eqv[0];
          if (scoper == 'L') {
            pipelineL = '      - ' + eqc + '\n';

          } else if (scoper == 'R') {
            pipelineR = '      - ' + eqc + '\n';

          } else if (scoper == 'L+R') {
            pipelineL = '      - ' + eqc + '\n';
            pipelineR = '      - ' + eqc + '\n';

          }

        } else if (typer == 'None') {

          composedeq = ''
          pipelineL = ''
          pipelineR = ''
          gainmax = ',' + 0

        }


        var outlpipeline, outrpipeline;
        result += composedeq
        outlpipeline += pipelineL
        outrpipeline += pipelineR
        pipelinelr = outlpipeline.slice(17)
        pipelinerr = outrpipeline.slice(17)
        if (loudness == false) {

          if (pipelinelr == '') {
            pipelinelr = 'nulleq'
          }

          if (pipelinerr == '') {
            pipelinerr = 'nulleq'
          }
        }
        gainmaxused += gainmax
        if (self.config.get('loudness') && effect) {
          pipelinelr += '      - highshelf\n';
          pipelinelr += '      - peakloudness\n';
          pipelinelr += '      - peakloudness2\n';
          pipelinelr += '      - peakloudness3\n';
          pipelinelr += '      - lowshelf\n';
          pipelinerr += '      - highshelf\n';
          pipelinerr += '      - peakloudness\n';
          pipelinerr += '      - peakloudness2\n';
          pipelinerr += '      - peakloudness3\n';
          pipelinerr += '      - lowshelf\n';
        }
        if (delayscope != 'None') {
          if (delayscope == 'L') {
            pipelinelr += '' + '\n';

            pipelinelr += '      - delayG' + '\n';

          } else if (delayscope == 'R') {
            pipelinerr += '' + '\n';
            pipelinerr += '      - delayG' + '\n';

          } else if (delayscope == 'L+R') {
            pipelinelr += '' + '\n';
            pipelinelr += '      - delayG' + '\n';
            pipelinerr += '' + '\n';
            pipelinerr += '      - delayG' + '\n';
          }

        }
      }
    };

  };

  let monooutput = self.config.get('monooutput')

  if (effect) {

    if (selectedsp == "convfir") {
      // FIR convolution: attenuation is stored in gainmaxused, not computable via biquad math
      gainmaxused += ',' + (Number(loudnessGain) || 0);
      gainresult = Number((gainmaxused.toString().split(',').slice(1).sort((a, b) => a - b)).pop()) || 0;
    } else {
      // Build combined EQ string including loudness filters for accurate peak computation
      var eqForPeak = self.config.get('mergedeq') || '';
      if (self.config.get('loudness') && Number(loudnessGain) > 0) {
        var lg = Number(loudnessGain);
        eqForPeak += 'Lhs|Highshelf2|L+R|10620,' + (lg * 0.2811168954093706).toFixed(2) + ',1.38|';
        eqForPeak += 'Lls|LowshelfFO|L+R|120,' + lg + '|';
        eqForPeak += 'Lp1|Peaking|L+R|2000,' + (lg * -0.061050638902035).toFixed(2) + ',0.6|';
        eqForPeak += 'Lp2|Peaking|L+R|4000,' + (lg * -0.0274491244675816).toFixed(2) + ',0.8|';
        eqForPeak += 'Lp3|Peaking|L+R|8000,' + (lg * 0.0709891150023663).toFixed(2) + ',2.13|';
      }
      // Compute peak of the combined frequency response (EQ + loudness filters)
      var combinedPeakDb = computePeakCombinedGain(eqForPeak, hcurrentsamplerate || 44100);
      gainresult = combinedPeakDb;
    }

    const withNegativeValues = gainmaxused.split(',').some((val) => val < 0);

    //    self.logger.info(logPrefix + ' gainmaxused ' + gainmaxused + ' ' + typeof (withNegativeValues) + withNegativeValues)

    if (+gainresult == 0 && !withNegativeValues) {
      gainclipfree = -0.005
    } else if (+gainresult == 0 && withNegativeValues) {
      gainclipfree = -1
      self.logger.info(logPrefix + ' else 1  ' + gainclipfree)
    } else if (+gainresult > 0 && (selectedsp != "convfir")) {
      gainclipfree = ('-' + ((parseFloat(Number(gainresult).toFixed(2))) + 1))
    } else if (+gainresult > 0 && (selectedsp == "convfir")) {
      gainclipfree = ('-' + (parseFloat(Number(gainresult))))
    }
    if ((gainclipfree === undefined) || ((autoatt == false) && (selectedsp != "convfir"))) {
      gainclipfree = 0
    }
    self.config.set('gainapplied', gainclipfree)

  }
  gainclipfree = self.config.get('gainapplied')
  let leftgain = (+gainclipfree + +leftlevel - +crossatt)
  let rightgain = (+gainclipfree + +rightlevel - +crossatt);
  let leftgainmono = (+gainclipfree + +leftlevel - 6.1)
  let rightgainmono = (+gainclipfree + +rightlevel - 6.1);
  let permutchannel = self.config.get('permutchannel')
  var c0 = "0"
  var c1 = "1"
  if (permutchannel) {
    c0 = "1"
    c1 = "0"
  }

  ///----mixers and pipelines generation
  var composedmixer = ''
  var composedpipeline = ''
  let muteleft = self.config.get('muteleft')
  let muteright = self.config.get('muteright')

  if ((crossconfig == 'None') && (effect)) {
    if (monooutput) {
      composedmixer += 'mixers:\n'
      composedmixer += '  mono:\n'
      composedmixer += '    channels:\n'
      composedmixer += '      in: 2\n'
      composedmixer += '      out: 2\n'
      composedmixer += '    mapping:\n'
      composedmixer += '      - dest: 0\n'
      composedmixer += '        sources:\n'
      composedmixer += '          - channel: 0\n'
      composedmixer += '            gain: ' + +leftgainmono + '\n'
      composedmixer += '            inverted: false\n'
      composedmixer += '            mute: ' + muteleft + '\n'
      composedmixer += '          - channel: 1\n'
      composedmixer += '            gain: ' + +leftgainmono + '\n'
      composedmixer += '            inverted: false\n'
      composedmixer += '            mute: ' + muteright + '\n'
      composedmixer += '      - dest: 1\n'
      composedmixer += '        sources:\n'
      composedmixer += '          - channel: 0\n'
      composedmixer += '            gain: ' + +rightgainmono + '\n'
      composedmixer += '            inverted: false\n'
      composedmixer += '            mute: ' + muteleft + '\n'
      composedmixer += '          - channel: 1\n'
      composedmixer += '            gain: ' + +rightgainmono + '\n'
      composedmixer += '            inverted: false\n'
      composedmixer += '            mute: ' + muteright + '\n'
      composedmixer += '\n'

      composedpipeline += '\n'
      composedpipeline += 'pipeline:\n'
      composedpipeline += '  - type: Mixer\n'
      composedpipeline += '    name: mono\n'
      composedpipeline += '  - type: Filter\n'
      composedpipeline += '    channels: [0]\n'
      composedpipeline += '    names:\n'
      composedpipeline += '      - ' + pipelinelr + '\n'
      composedpipeline += '  - type: Filter\n'
      composedpipeline += '    channels: [1]\n'
      composedpipeline += '    names:\n'
      composedpipeline += '      - ' + pipelinerr + '\n'
      composedpipeline += '\n'
    } else {
      composedmixer += 'mixers:\n'
      composedmixer += '  stereo:\n'
      composedmixer += '    channels:\n'
      composedmixer += '      in: 2\n'
      composedmixer += '      out: 2\n'
      composedmixer += '    mapping:\n'
      composedmixer += '      - dest: 0\n'
      composedmixer += '        sources:\n'
      composedmixer += '          - channel: ' + c0 + '\n'
      composedmixer += '            gain: ' + leftgain + '\n'
      composedmixer += '            inverted: false\n'
      composedmixer += '            mute: ' + muteleft + '\n'
      composedmixer += '      - dest: 1\n'
      composedmixer += '        sources:\n'
      composedmixer += '          - channel: ' + c1 + '\n'
      composedmixer += '            gain: ' + rightgain + '\n'
      composedmixer += '            inverted: false\n'
      composedmixer += '            mute: ' + muteright + '\n'
      composedmixer += '\n'

      composedpipeline += '\n'
      composedpipeline += 'pipeline:\n'
      composedpipeline += '  - type: Mixer\n'
      composedpipeline += '    name: stereo\n'
      composedpipeline += '  - type: Filter\n'
      composedpipeline += '    channels: [0]\n'
      composedpipeline += '    names:\n'
      composedpipeline += '      - ' + pipelinelr + '\n'
      composedpipeline += '  - type: Filter\n'
      composedpipeline += '    channels: [1]\n'
      composedpipeline += '    names:\n'
      composedpipeline += '      - ' + pipelinerr + '\n'
      composedpipeline += '\n'
    }

  } else if ((crossfeedValue !== 'None') && (!is_natural) && effect && (crossfeedValue !== 'cross_talk-can')) {
    // -- if a crossfeed is used
    composedmixer += 'mixers:\n'
    composedmixer += '  2to4:\n'
    composedmixer += '    channels:\n'
    composedmixer += '      in: 2\n'
    composedmixer += '      out: 4\n'
    composedmixer += '    mapping:\n'
    composedmixer += '      - dest: 0\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: 0\n'
    composedmixer += '            gain: ' + leftgain + '\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '            mute: false\n'
    composedmixer += '      - dest: 1\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: 0\n'
    composedmixer += '            gain: ' + leftgain + '\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '            mute: false\n'
    composedmixer += '      - dest: 2\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: 1\n'
    composedmixer += '            gain: ' + rightgain + '\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '            mute: false\n'
    composedmixer += '      - dest: 3\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: 1\n'
    composedmixer += '            gain: ' + rightgain + '\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '            mute: false\n'
    composedmixer += '  stereo:\n'
    composedmixer += '    channels:\n'
    composedmixer += '      in: 4\n'
    composedmixer += '      out: 2\n'
    composedmixer += '    mapping:\n'
    composedmixer += '      - dest: 0\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: ' + c0 + '\n'
    composedmixer += '            gain: 0\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '            mute: ' + muteleft + '\n'
    composedmixer += '          - channel: 2\n'
    composedmixer += '            gain: 0\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '            mute: ' + muteleft + '\n'
    composedmixer += '      - dest: 1\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: ' + c1 + '\n'
    composedmixer += '            gain: 0\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '            mute: ' + muteright + '\n'
    composedmixer += '          - channel: 3\n'
    composedmixer += '            gain: 0\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '            mute: ' + muteright + '\n'

    composedpipeline += '\n'
    composedpipeline += 'pipeline:\n'
    composedpipeline += '   - type: Mixer\n'
    composedpipeline += '     name: 2to4\n'
    composedpipeline += '   - type: Filter\n'
    composedpipeline += '     channels: [0]\n'
    composedpipeline += '     names:\n'
    composedpipeline += '       - highcross\n'
    composedpipeline += '   - type: Filter\n'
    composedpipeline += '     channels: [1]\n'
    composedpipeline += '     names:\n'
    composedpipeline += '       - lpcross\n'
    composedpipeline += '   - type: Filter\n'
    composedpipeline += '     channels: [1]\n'
    composedpipeline += '     names:\n'
    composedpipeline += '       - delay\n'
    composedpipeline += '   - type: Filter\n'
    composedpipeline += '     channels: [2]\n'
    composedpipeline += '     names:\n'
    composedpipeline += '       - lpcross\n'
    composedpipeline += '   - type: Filter\n'
    composedpipeline += '     channels: [2]\n'
    composedpipeline += '     names:\n'
    composedpipeline += '       - delay\n'
    composedpipeline += '   - type: Filter\n'
    composedpipeline += '     channels: [3]\n'
    composedpipeline += '     names:\n'
    composedpipeline += '       - highcross\n'
    composedpipeline += '   - type: Mixer\n'
    composedpipeline += '     name: stereo\n'
    composedpipeline += '   - type: Filter\n'
    composedpipeline += '     channels: [0]\n'
    composedpipeline += '     names:\n'
    composedpipeline += '      - ' + pipelinelr + '\n'
    composedpipeline += '   - type: Filter\n'
    composedpipeline += '     channels: [1]\n'
    composedpipeline += '     names:\n'
    composedpipeline += '      - ' + pipelinerr + '\n'


  } else if ((crossfeedValue === 'cross_talk-can') && effect) {

    // determine width/strength for cross_talk-can (0..2)
    const width = crossfeedStrength;
    let cattenuation = 3.1;
    let cdelay = 0.075;
    if (width === 1) {
      cattenuation = 3.05;
      cdelay = 0.082;
    } else if (width === 2) {
      cattenuation = 3;
      cdelay = 0.095;
    }

    self.logger.info(logPrefix + ' cross_talk-can selected: width=' + width + ' attenuation=' + cattenuation + ' delay=' + cdelay);

    composedmixer += 'mixers:\n'
    composedmixer += '  2to6:\n'
    composedmixer += '    channels:\n'
    composedmixer += '       in: 2\n'
    composedmixer += '       out: 6\n'
    composedmixer += '    mapping:\n'
    composedmixer += '      - dest: 0\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: 0\n'
    composedmixer += '            gain: ' + leftgain + '\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '      - dest: 1\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: 1\n'
    composedmixer += '            gain: ' + rightgain + '\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '      - dest: 2\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: 0\n'
    composedmixer += '            gain: ' + leftgain + '\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '      - dest: 3\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: 1\n'
    composedmixer += '            gain: ' + rightgain + '\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '      - dest: 4\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: 0\n'
    composedmixer += '            gain: ' + leftgain + '\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '      - dest: 5\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: 1\n'
    composedmixer += '            gain: ' + rightgain + '\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '  6to2:\n'
    composedmixer += '    channels:\n'
    composedmixer += '        in: 6\n'
    composedmixer += '        out: 2\n'
    composedmixer += '    mapping:\n'
    composedmixer += '      - dest: 0\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: 0\n'
    composedmixer += '            gain: -3\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '          - channel: 2\n'
    composedmixer += '            gain: -3\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '          - channel: 4\n'
    composedmixer += '            gain: -3\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '      - dest: 1\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: 1\n'
    composedmixer += '            gain: -3\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '          - channel: 3\n'
    composedmixer += '            gain: -3\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '          - channel: 5\n'
    composedmixer += '            gain: -3\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '  stereo2:\n'
    composedmixer += '    channels:\n'
    composedmixer += '      in: 2\n'
    composedmixer += '      out: 2\n'
    composedmixer += '    mapping:\n'
    composedmixer += '      - dest: 0\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: ' + c0 + '\n'
    composedmixer += '            gain: 0\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '            mute: ' + muteleft + '\n'
    composedmixer += '      - dest: 1\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: ' + c1 + '\n'
    composedmixer += '            gain: 0\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '            mute: ' + muteright + '\n'

    composedpipeline += '\n'
    composedpipeline += 'processors:\n'
    composedpipeline += '  race:\n'
    composedpipeline += '    type: RACE\n'
    composedpipeline += '    parameters:\n'
    composedpipeline += '      channels: 6\n'
    composedpipeline += '      channel_a: 2\n'
    composedpipeline += '      channel_b: 3\n'
    composedpipeline += '      attenuation: ' + cattenuation + '\n'
    composedpipeline += '      delay: ' + cdelay + '\n'
    composedpipeline += 'pipeline:\n'
    composedpipeline += '  - type: Mixer\n'
    composedpipeline += '    name: 2to6\n'
    composedpipeline += '  - type: Filter\n'
    composedpipeline += '    channels: [0, 1]\n'
    composedpipeline += '    names:\n'
    composedpipeline += '      - lowpass_lower\n'
    composedpipeline += '  - type: Filter\n'
    composedpipeline += '    channels: [2, 3]\n'
    composedpipeline += '    names:\n'
    composedpipeline += '      - highpass_lower\n'
    composedpipeline += '      - lowpass_upper\n'
    composedpipeline += '  - type: Filter\n'
    composedpipeline += '    channels: [4, 5]\n'
    composedpipeline += '    names:\n'
    composedpipeline += '      - highpass_upper\n'
    composedpipeline += '  - type: Processor\n'
    composedpipeline += '    name: race\n'
    composedpipeline += '  - type: Mixer\n'
    composedpipeline += '    name: 6to2\n'
    composedpipeline += '  - type: Filter\n'
    composedpipeline += '    channels: [0]\n'
    composedpipeline += '    names:\n'
    composedpipeline += '      - ' + pipelinelr + '\n'
    composedpipeline += '  - type: Filter\n'
    composedpipeline += '    channels: [1]\n'
    composedpipeline += '    names:\n'
    composedpipeline += '      - ' + pipelinerr + '\n'

  } else if ((crossconfig != 'None') && (is_natural) && (effect)) {
    // -- if a crossfeed is used
    composedmixer += 'mixers:\n'
    composedmixer += '  2to4:\n'
    composedmixer += '    channels:\n'
    composedmixer += '      in: 2\n'
    composedmixer += '      out: 4\n'
    composedmixer += '    mapping:\n'
    composedmixer += '      - dest: 0\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: 0\n'
    composedmixer += '            gain: ' + leftgain + '\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '            mute: false\n'
    composedmixer += '      - dest: 1\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: 0\n'
    composedmixer += '            gain: ' + leftgain + '\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '            mute: false\n'
    composedmixer += '      - dest: 2\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: 1\n'
    composedmixer += '            gain: ' + rightgain + '\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '            mute: false\n'
    composedmixer += '      - dest: 3\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: 1\n'
    composedmixer += '            gain: ' + rightgain + '\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '            mute: false\n'
    composedmixer += '  stereo:\n'
    composedmixer += '    channels:\n'
    composedmixer += '      in: 4\n'
    composedmixer += '      out: 2\n'
    composedmixer += '    mapping:\n'
    composedmixer += '      - dest: 0\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: ' + c0 + '\n'
    composedmixer += '            gain: 0\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '            mute: ' + muteleft + '\n'
    composedmixer += '          - channel: 2\n'
    composedmixer += '            gain: 0\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '            mute: ' + muteleft + '\n'
    composedmixer += '      - dest: 1\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: ' + c1 + '\n'
    composedmixer += '            gain: 0\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '            mute: ' + muteright + '\n'
    composedmixer += '          - channel: 3\n'
    composedmixer += '            gain: 0\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '            mute: ' + muteright + '\n'

    composedpipeline += '\n'
    composedpipeline += 'pipeline:\n'
    composedpipeline += '   - type: Mixer\n'
    composedpipeline += '     name: 2to4\n'
    composedpipeline += '   - type: Filter\n'
    composedpipeline += '     channels: [0]\n'
    composedpipeline += '     names:\n'
    composedpipeline += '       - hrtf_conv_ll\n'
    composedpipeline += '   - type: Filter\n'
    composedpipeline += '     channels: [1]\n'
    composedpipeline += '     names:\n'
    composedpipeline += '       - hrtf_conv_lr\n'
    composedpipeline += '   - type: Filter\n'
    composedpipeline += '     channels: [2]\n'
    composedpipeline += '     names:\n'
    composedpipeline += '       - hrtf_conv_rl\n'
    composedpipeline += '   - type: Filter\n'
    composedpipeline += '     channels: [3]\n'
    composedpipeline += '     names:\n'
    composedpipeline += '       - hrtf_conv_rr\n'
    composedpipeline += '   - type: Mixer\n'
    composedpipeline += '     name: stereo\n'
    composedpipeline += '   - type: Filter\n'
    composedpipeline += '     channels: [0]\n'
    composedpipeline += '     names:\n'
    composedpipeline += '      - ' + pipelinelr + '\n'
    composedpipeline += '   - type: Filter\n'
    composedpipeline += '     channels: [1]\n'
    composedpipeline += '     names:\n'
    composedpipeline += '      - ' + pipelinerr + '\n'


  } else if (effect == false) {

    self.logger.info(logPrefix + ' Effects disabled')
    gainresult = 0
    //   gainclipfree = self.config.get('gainapplied')

    composedmixer += 'mixers:\n'
    composedmixer += '  stereo:\n'
    composedmixer += '    channels:\n'
    composedmixer += '      in: 2\n'
    composedmixer += '      out: 2\n'
    composedmixer += '    mapping:\n'
    composedmixer += '      - dest: 0\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: ' + c0 + '\n'
    composedmixer += '            gain: ' + leftgain + '\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '            mute: false\n'
    composedmixer += '      - dest: 1\n'
    composedmixer += '        sources:\n'
    composedmixer += '          - channel: ' + c1 + '\n'
    composedmixer += '            gain: ' + rightgain + '\n'
    composedmixer += '            inverted: false\n'
    composedmixer += '            mute: false'
    composedmixer += '\n'

    pipeliner = '      - nulleq';
    pipelinelr = pipeliner.slice(8)
    pipelinerr = pipeliner.slice(8)

    composedpipeline += '\n'
    composedpipeline += 'pipeline:\n'
    composedpipeline += '  - type: Mixer\n'
    composedpipeline += '    name: stereo\n'
    /*    composedpipeline += '  - type: Filter\n'
        composedpipeline += '    channel: 0\n'
        composedpipeline += '    names:\n'
        composedpipeline += '      - ' + pipelinelr + '\n'
        composedpipeline += '  - type: Filter\n'
        composedpipeline += '    channel: 1\n'
        composedpipeline += '    names:\n'
        composedpipeline += '      - ' + pipelinerr + '\n'
        //   composedpipeline += '\n'
      */
  }

  let data = fs.readFileSync(__dirname + "/camilladsp.conf.yml", 'utf8');

  let strConfig = data.replace("${resulteq}", result)
    .replace("${chunksize}", (chunksize))
    .replace("${resampling}", (composeddevice))
    .replace("${outputsamplerate}", (outputsamplerate))

    .replace("${composeout}", (composeout))
    .replace("${mixers}", composedmixer)
    .replace("${composedpipeline}", composedpipeline.replace(/-       - /g, '- '))
    //  .replace("${pipelineR}", pipelinerr)
    ;

  self.logger.debug(logPrefix + result);
  return strConfig;

}

FusionDsp.prototype.getCamillaPureGuiConfig = function (chunksize, samplerate) {
  const self = this;

  let strConfig;

  try {

    /*
     * Read the existing camilladsp.yml configuration file and replace chunksize and capture samplerate.
     * If capture samplerate is not present in the configuration file (for example, due to an upgrade
     * of the plugin from a previous version), then append it after "samplerate" to make it compliant.
     *
     * If a camilladsp.yml file does not exist, handle the exception and use a vanilla configuration
     * from the template file.
     */

    let regexChunksize = /(chunksize): \d+/;
    let regexCapturesamplerate = /(capture_samplerate): \d+/;
    let regexSamplerate = /(\s+)(samplerate)(: \d+)/;
    let regexIsResamplingEnabled = /enable_resampling: true/;

    strConfig = fs.readFileSync("/data/configuration/audio_interface/fusiondsp/camilladsp.yml", "utf-8");

    // If resampling is active, don't alter the "samplerate" parameter
    // otherwise make it equal as "capture_samplerate" parameter
    let isResamplingActive = strConfig.search(regexIsResamplingEnabled) !== -1;

    if (isResamplingActive === false)
      strConfig = strConfig.replace(regexSamplerate, `$1$2: ${samplerate}`);

    // Modify chunksize and capture_samplerate parameters with those coming from stream
    strConfig = strConfig
      .replace(regexCapturesamplerate, `$1: ${samplerate}`)
      .replace(regexChunksize, `$1: ${chunksize}`);
    // In case capture_samplerate is not present, add it right after samplerate
    if (strConfig.search(regexCapturesamplerate) === -1) {
      // FIX: Added \n for a new line and $1 to reuse the same indentation
      strConfig = strConfig.replace(regexSamplerate, `$1$2$3\n$1capture_samplerate: ${samplerate}`);
    }


  } catch (err) {

    self.logger.warning("camilladsp.yml configuration does not exist, providing bare default from camilladsp-pure.conf.yml");
    strConfig = fs.readFileSync(__dirname + "/camilladsp-pure.conf.yml", 'utf8');

    strConfig = strConfig.replace("${chunksize}", chunksize)
      .replace("${outputsamplerate}", samplerate)
      .replace("${capturesamplerate}", samplerate);

  }

  return strConfig;

}

//------------Here we build CmaillaDsp config file----------------------------------------------

/**
 * Internal function that does the actual config build, write, and optional callback/reload.
 * Called directly when callback is provided (immediate), or via debounce when no callback.
 */
FusionDsp.prototype._doCreateCamilladspfile = function (callback, writeOnly) {
  const self = this;
  var hcurrentsamplerate = 44100;
  let selectedsp = self.config.get('selectedsp')
  let chunksize = self.config.get('chunksize') || 4800;

  if (selectedsp === 'EQ15' || selectedsp === '2XEQ15') {
    self.rebuildGraphicEqMergedeq();
  }

  let strCamillaConf;

  /*
   * Read the sampling rate, format, channels and bitdepth from ALSA provided
   * hook, then check if we received sample rate from pushstate and prefer the
   * latter in case
   */
  if (self.pushstateSamplerate)
    hcurrentsamplerate = self.pushstateSamplerate;

  if (selectedsp != 'convfir')
    self.logger.info(logPrefix + ' If filter freq >samplerate/2 then disable it');

  try {

    if (selectedsp === "purecgui") {

      strCamillaConf = self.getCamillaPureGuiConfig(chunksize, hcurrentsamplerate);

    } else {

      strCamillaConf = self.getCamillaFiltersConfig(selectedsp, chunksize, hcurrentsamplerate);

    }

    fs.writeFileSync("/data/configuration/audio_interface/fusiondsp/camilladsp.yml", strCamillaConf, 'utf8');

    if (callback) {
      callback(strCamillaConf);
      return Promise.resolve(strCamillaConf);
    }

    if (writeOnly) {
      return Promise.resolve(strCamillaConf);
    }

    return self.sendCommandToCamilla().then(() => strCamillaConf);

  } catch (err) {

    self.logger.error(err);
    return Promise.reject(err);

  }
};

/**
 * Public API: creates CamillaDSP config file and either calls callback (for restart path)
 * or sends Reload command (debounced for rapid UI changes).
 */
FusionDsp.prototype.createCamilladspfile = function (callback) {
  const self = this;
  const reportError = (error) => {
    self.logger.error(logPrefix + ' Failed to create or reload CamillaDSP configuration: ' + error.message);
  };

  if (callback) {
    // Callback path (e.g. restart): run immediately, no debounce
    const immediate = self._doCreateCamilladspfile(callback);
    immediate.catch(reportError);
    return immediate;
  }

  const completion = new Promise((resolve, reject) => {
    if (!self._configReloadWaiters) {
      self._configReloadWaiters = [];
    }
    self._configReloadWaiters.push({ resolve, reject });

    if (self._configReloadDebounceTimeout) {
      clearTimeout(self._configReloadDebounceTimeout);
    }
    self._configReloadDebounceTimeout = setTimeout(function () {
      self._configReloadDebounceTimeout = null;
      const waiters = self._configReloadWaiters || [];
      self._configReloadWaiters = [];

      self._doCreateCamilladspfile(null).then((result) => {
        waiters.forEach((waiter) => waiter.resolve(result));
      }, (error) => {
        waiters.forEach((waiter) => waiter.reject(error));
      });
    }, configReloadDebounceMs);
  });

  completion.catch(reportError);
  return completion;
};

//----------------------here we save eqs config.json
FusionDsp.prototype.saveparameq = function (data, obj) {
  const self = this;
  let defer = libQ.defer();
  let test = '';
  const selectedsp = self.config.get('selectedsp');

  if (selectedsp == 'PEQ') {
    var nbreq = self.config.get('nbreq')
    for (var o = 1; o < (nbreq + 1); o++) {
      var typec = 'type' + o;
      var scopec = 'scope' + o;
      var eqc = 'eq' + o;
      var typer = (data[typec].value)
      var eqr = (data[eqc]).split(',')
      var veq = Number(eqr[0]);

      if (typer !== 'None' && typer !== 'Remove' && typer !== 'Tilt') {
        //  self.logger.info(logPrefix + ' Type is ' + typer)

        if (Number.parseFloat(veq) && (veq > 0 && veq < 22050)) {
          //  self.logger.info(logPrefix+' value ok ')

        } else {

          self.logger.error(logPrefix + ' wrong value in ' + eqc)
          self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('FREQUENCY_RANGE') + eqc)
          return;
        }
      }
      if (typer == 'Peaking' || typer == 'Highshelf2' || typer == 'Lowshelf2') {

        var q = Number(eqr[2]);
        if ((Number.parseFloat(q)) && (q > 0 && q < 40.1)) {

        } else {
          self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('Q_RANGE') + eqc)
          return;
        }

      }

      if (typer == 'Peaking2') {

        var q = Number(eqr[2]);
        if ((Number.parseFloat(q)) && (q > 0 && q < 8)) {

        } else {
          self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('BANDWIDTH_RANGE') + eqc)
          return;
        }

      }

      if (typer == 'Highpass' || typer == 'Lowpass' || typer == 'Notch') {

        var q = Number(eqr[1]);
        if ((Number.parseFloat(q)) && (q > 0 && q < 40.1)) {

        } else {
          self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('Q_RANGE') + eqc)
          return;
        }

      }
      if (typer == 'LinkwitzTransform') {

        var qa = Number(eqr[1])
        var qt = Number(eqr[3])
        if ((Number.parseFloat(qa)) && (qa > 0 && qa < 40.1) && (Number.parseFloat(qt)) && (qt > 0 && qt < 40.1)) {

        } else {
          self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('Q_RANGE') + eqc)
          return;
        }
        var ft = Number(eqr[2]);
        if (Number.parseFloat(veq) && (veq > 0 && veq < 22050)) {

        } else {
          self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('FREQUENCY_RANGE') + eqc)
          return;
        }

      }

      if (typer == 'ButterworthHighpass' || typer == 'ButterworthLowpass') {
        var order = Number(eqr[1]);
        var arr = [2, 4, 6, 8];
        if (arr.indexOf(order) > -1) {
        } else {
          self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('BIQUAD_COMBO_ORDER') + eqc)
          return;

        }

      }

      if (typer == 'Tilt') {
        var g = Number(eqr[0]);
        if ((Number.parseFloat(g)) && (g > -100.1 && g < 100.1)) {
          // valid tilt gain
        } else {
          self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('TILT_GAIN_RANGE') + eqc)
          return;
        }
        var secondParam = eqr[1];
        if (secondParam != undefined) {
          self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('TILT_ONLY_GAIN') + eqc)
          return;
        }

      }

      if (typer == 'Highpass2' || typer == 'Lowpass2' || typer == 'Notch2') {

        var q = Number(eqr[1]);
        if ((Number.parseFloat(q)) && (q > 0 && q < 25.1)) {

        } else {
          self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('BANDWIDTH_RANGE') + eqc)
          return;
        }

      }
      if (typer == 'Peaking' || typer == 'Highshelf' || typer == 'Lowshelf' || typer == 'LowshelfFO' || typer == 'HighshelfFO') {

        var g = Number(eqr[1]);
        if ((Number.parseFloat(g)) && (g > -20.1 && g < 20.1)) {

        } else {
          self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('GAIN_RANGE') + eqc)
          return;
        }

      }
      if (typer == 'Highshelf' || typer == 'Lowshelf') {

        var s = Number(eqr[2]);
        if ((Number.parseFloat(s)) && (s > 0 && s < 13)) {

        } else {
          self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('SLOPE_RANGE') + eqc)
          return;
        }
      }

      if (typer == 'Highpass' || typer == 'Lowpass' || typer == 'Notch' || typer == 'Highpass2' || typer == 'Lowpass2' || typer == 'Notch2' || typer == 'ButterworthHighpass' || typer == 'ButterworthLowpass' || typer == 'LowshelfFO' || typer == 'HighshelfFO') {

        var q = eqr[2];
        if (q != undefined) {
          self.logger.info(logPrefix + ' last value ' + q)

          self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('NO_THIRDCOEFF') + eqc)
          return;
        } else {
          //do nthing
        }
      }

      if (typer == 'HighpassFO' || typer == 'LowpassFO') {

        var q = eqr[1];
        self.logger.info(logPrefix + ' last value ' + q)
        if (q != undefined) {
          self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('ONLY_FREQ') + eqc)
          return;
        } else {
          //do nthing
        }
      } else {
        // self.logger.info(logPrefix + ' nothing todo');
      }
    }

    let skipeqn = 0;
    var peqmuteStr = self.config.get('peqmute') || '';
    var oldPeqmutes = peqmuteStr ? peqmuteStr.split(',') : [];
    var newPeqmutes = [];
    for (var xo = 1; xo < (nbreq + 1); xo++) {
      var o = xo
      var typec = 'type' + o;
      var scopec = 'scope' + o;
      var eqc = 'eq' + o;
      //--- skip PEQ if set to REMOVE
      if (((data[typec].value) != 'Remove')) {
        test += ('Eq' + o + '|' + data[typec].value + '|' + data[scopec].value + '|' + data[eqc] + '|');
        newPeqmutes.push(oldPeqmutes[xo - 1] || '0');
      } else if (((data[typec].value) == 'Remove') && (nbreq == 1)) {
        self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('CANT_REMOVE_LAST_PEQ'))
      } else if (((data[typec].value) == 'Remove') && (nbreq != 1)) {
        skipeqn = skipeqn + 1
        self.logger.info(logPrefix + ' skipeqn ' + skipeqn)
      }
    }
    self.config.set('nbreq', nbreq - skipeqn)
    self.config.set('savednbreq', nbreq - skipeqn)
    self.config.set('savedmergedeq', test)
    self.config.set('peqmute', newPeqmutes.join(','))

  } else if (selectedsp == 'EQ3') {
    let geq3 = (data['geq3'])
    self.config.set('geq3', geq3);

    const eqbypass = self.config.get('eqbypass');
    const geq3mute = (self.config.get('geq3mute') || '0,0,0').split(',');
    eqr = geq3
    //self.logger.info(logPrefix + ' setting EQ3 values ' + eqr)
    for (let o in eqr) {
      let eqval = (eqbypass || geq3mute[o] === '1') ? 0 : geq3[o];
      test += ('Eq' + o + '|' + eq3type[o] + '|L+R|' + eq3range[o] + ',' + eqval + ',' + coefQ3[o] + '|');
    }
    self.config.set('savedmergedgeqx3', test)
    self.config.set('savedgeq3', self.config.get('geq3'))

  } else if (selectedsp == 'EQ15') {
    let geq15 = (data['geq15'])
    self.config.set('geq15', geq15);
    self.config.set('x2geq15', geq15);

    const eqbypass = self.config.get('eqbypass');
    const geq15mute = (self.config.get('geq15mute') || '0,0,0,0,0,0,0,0,0,0,0,0,0,0,0').split(',');
    test = buildEq15Filters(geq15, 'L+R', geq15mute, eqbypass);
    self.config.set('savedmergedgeq15', test)
    self.config.set('savedgeq15', self.config.get('geq15'))

  } else if (selectedsp == '2XEQ15') {
    let geq15 = (data['geq15'])
    let x2geq15 = (data['x2geq15'])
    let ltest, rtest
    self.config.set('geq15', geq15);
    self.config.set('x2geq15', x2geq15);
    const eqbypass = self.config.get('eqbypass');
    const geq15mute = (self.config.get('geq15mute') || '0,0,0,0,0,0,0,0,0,0,0,0,0,0,0').split(',');
    const x2geq15mute = (self.config.get('x2geq15mute') || '0,0,0,0,0,0,0,0,0,0,0,0,0,0,0').split(',');
    ltest = buildEq15Filters(geq15, 'L', geq15mute, eqbypass);
    rtest = buildEq15Filters(x2geq15, 'R', x2geq15mute, eqbypass);
    test = ltest + rtest
    self.config.set('savedmergedeqx2geq15', test)
    self.config.set('savedx2geq15l', self.config.get('geq15'))
    self.config.set('savedx2geq15r', self.config.get('x2geq15'))

  } else if (selectedsp == 'convfir') {
    let attenuationl = (data['attenuationl'].value);
    let attenuationr = (data['attenuationr'].value);
    let leftfilter = (data['leftfilter'].value);
    let rightfilter = (data['rightfilter'].value);

    //    self.checkconvexist()

    if (leftfilter != "None" || rightfilter != "None") {
      //we check if the file for filter still exists
      try {
        const leftFilterSkippable = leftfilter.includes('$samplerate$');
        const rightFilterSkippable = rightfilter.includes('$samplerate$');

        const leftFilterExists = leftfilter === 'None' || leftFilterSkippable || fs.existsSync(path.join(filterfolder, leftfilter));
        const rightFilterExists = rightfilter === 'None' || rightFilterSkippable || fs.existsSync(path.join(filterfolder, rightfilter));
        //   return new Promise((resolve, reject) => {
        if (leftFilterExists && rightFilterExists) {
          self.logger.info(logPrefix + ' Ok! Convolution files exist');

        } else {
          self.logger.error(logPrefix + ' Nok! Convolution files missing');
          self.commandRouter.pushToastMessage('error', "One filter file is missing!, please reselect it! ");
          self.config.set("leftfilter", "None")
          // self.config.set("leftfilterlabel", "None")
          self.config.set("rightfilter", "None")
          self.config.set("filter_format", "TEXT")
          self.config.set('attenuationl', 0);
          self.config.set('attenuationr', 0);
          self.config.set("savedmergedeqfir", "Eq1|None|L/data/INTERNAL/FusionDsp/filters/None|0|Eq2|None|R/data/INTERNAL/FusionDsp/filters/None|0|");
          self.config.set("mergedeq", "Eq1|None|L/data/INTERNAL/FusionDsp/filters/None|0|Eq2|None|R/data/INTERNAL/FusionDsp/filters/None|0|");
          setTimeout(function () {
            self.createCamilladspfile()
          }, 100);
          self.logger.error(logPrefix + ' __________________STOP NOW__');
          self.refreshUI();
          return [false, null];
        }
      } catch (e) {
        self.logger.error(logPrefix + e);
      }
    }


    let filtername //= self.config.get('leftfilterlabel');
    let filext = (data['leftfilter'].value).split('.').pop().toString();

    if ((leftfilter.split('.').pop().toString()) != (rightfilter.split('.').pop().toString())) {

      self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('DIFF_FILTER_TYPE_MESS'));
      self.logger.error(logPrefix + ' All filter must be of the same type')
      return;
    }

    if (((data['leftfilter'].value).includes(' ')) || ((data['rightfilter'].value).includes(' '))) {
      self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('WARN_SPACE_INFILTER'));
      self.logger.error(logPrefix + ' SPACE NOT ALLOWED in file name')
      return;

    } else {

      self.dfiltertype(data);

      let val = self.dfiltertype(obj);
      let valfound = val.valfound
      self.config.set('leftfilterlabel', leftfilter);
      self.config.set('leftfilter', leftfilter);
      self.config.set('rightfilter', rightfilter);
      let enableclipdetect = data['enableclipdetect'];
      if (leftfilter.includes('$samplerate$') || rightfilter.includes('$samplerate$')) {
        enableclipdetect = false;
      }
      /*
      if (leftfilter === self.config.get('leftfilter') && rightfilter === self.config.get('rightfilter')) {
        enableclipdetect = false;
      }
      */
      self.config.set('attenuationl', attenuationl);
      self.config.set('attenuationr', attenuationr);
      self.config.set('enableclipdetect', enableclipdetect);
      if (enableclipdetect && ((rightfilter != 'None') || (leftfilter != 'None'))) {

        let state4Clipping = {
          crossfeed: data['crossfeed']?.value || "None", // Default: "None"
          monooutput: data['monooutput'] || false, // Default: false
          loudness: data['loudness'] || false, // Default: false
          loudnessthreshold: data['loudnessthreshold']?.[0] || 50, // Default: 0 (first element of array)
          leftlevel: data.leftlevel || 0, // Default: 0
          rightlevel: data.rightlevel || 0, // Default: 0
          delay: data['delay'] || 0, // Default: 0
          delayscope: data['delayscope']?.value || "None", // Default: "None"
          muteleft: data['muteleft'] || false, // Default: false
          muteright: data['muteright'] || false, // Default: false
          ldistance: data['ldistance'] || 0, // Default: 0
          rdistance: data['rdistance'] || 0, // Default: 0
          permutchannel: data['permutchannel'] || false, // Default: false
          loudnessstrength: data['loudnessstrength']
        };
        self.config.set("state4Clipping", state4Clipping)
        self.logger.info(logPrefix + ' State4Clipping saved: ' + JSON.stringify(state4Clipping, null, 2));
        self.commandRouter.pushToastMessage('info', 'Clipping detection in progress. Please wait!');
        setTimeout(function () {
          self.testclipping();

        }, 10);

      }
      setTimeout(function () {

        self.areSampleswitch();
      }, 3500);

      let ltest, rtest, cleftfilter, crightfilter

      cleftfilter = filterfolder + leftfilter
      crightfilter = filterfolder + rightfilter
      let typerl = 'Conv'
      let typerr = 'Conv'
      if (leftfilter == 'None') {
        typerl = 'None'
        attenuationl = 0
        self.config.set('attenuationl', attenuationl);
      }
      if (rightfilter == 'None') {
        typerr = 'None'
        attenuationr = 0
        self.config.set('attenuationr', attenuationr);
      }
      ltest = ('Eq1' + '|' + typerl + '|L' + cleftfilter + '|' + attenuationl + '|');
      rtest = ('Eq2' + '|' + typerr + '|R' + crightfilter + '|' + attenuationr + '|');
      test = ltest + rtest
      self.logger.info(logPrefix + ' Test ' + test)

      self.config.set('savedmergedeqfir', test)

    }
  }


  if (self.config.get('moresettings')) {
    let delaymode = self.config.get('manualdelay')

    if (delaymode == true) {

      var value = data['delay']
      const num = Number.parseFloat(value);
      if (!Number.isNaN(num) && num >= 0 && num < 1000) {
        self.config.set('delay', data["delay"]);
        self.config.set('delayscope', (data["delayscope"].value));

        self.logger.info(logPrefix + ' value delay ------- ' + value + ' scope ' + (data['delayscope'].value))
        self.autocaldistancedelay()
      } else {
        self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('DELAY_ERROR'))

        return;
      }
    }

    if (delaymode == false) {
      var valuel = data['ldistance']
      var valuer = data['rdistance']

      if ((valuel >= 0 && valuel < 2500) && (valuer >= 0 && valuer < 2500)) {

        self.config.set('ldistance', valuel);
        self.config.set('rdistance', valuer);
        self.logger.info(logPrefix + ' value distance L------- ' + valuel + ' R ' + valuer);
        self.autocalculdelay()
      } else {
        self.commandRouter.pushToastMessage('error', 'DELAY_ERROR')
        return;
      }
    }

    let monooutput = data["monooutput"]
    if (monooutput) {
      self.config.set('crossfeed', 'None');
    }
    const crossfeedValue = data['crossfeed']?.value ?? data['crossfeed'];
    if ((crossfeedValue !== '-------speakers-----') && (crossfeedValue !== '-------headphone-----') && (crossfeedValue !== 'None')) {
      if (crossfeedValue === 'cross_talk-can') {
        let crosstalkstrength = data['crosstalkstrength'];
        if (crosstalkstrength && typeof crosstalkstrength === 'object' && 'value' in crosstalkstrength) {
          crosstalkstrength = crosstalkstrength.value;
        }
        if (Array.isArray(crosstalkstrength)) {
          crosstalkstrength = crosstalkstrength[0];
        }
        if (crosstalkstrength == null) {
          crosstalkstrength = self.config.get('crosstalkstrength');
        }
        if (crosstalkstrength == null) {
          crosstalkstrength = 0;
        }
        self.config.set('crossfeed', [crossfeedValue, Number(crosstalkstrength) || 0]);
      } else {
        self.config.set('crossfeed', crossfeedValue);
      }
    } else {
      self.config.set('crossfeed', 'None');
    }
    let loudness = data["loudness"]
    if (loudness) {
      self.config.set('loudnessthreshold', data.loudnessthreshold)
      /*
      let loudnessstrength = data.loudnessstrength

      while (Array.isArray(loudnessstrength)) loudnessstrength = loudnessstrength[0]

      self.config.set('loudnessstrength', [0, 1, 2].includes(loudnessstrength) ? loudnessstrength : 2)
      */
      self.config.set('loudnessstrength', data.loudnessstrength)
      self.commandRouter.executeOnPlugin('music_service', 'mpd', 'volumeUp');
      setTimeout(function () {

        self.sendvolumelevel()
      }, 900);

      self.commandRouter.executeOnPlugin('music_service', 'mpd', 'volumeDown');
    } else {
    }
    if (selectedsp === 'PEQ' || selectedsp === 'EQ15' || selectedsp === '2XEQ15') {
      let llevel = data.leftlevel
      let rlevel = data.rightlevel

      if ((Number.parseFloat(llevel) <= 0 && Number.parseFloat(llevel) > -20) && (Number.parseFloat(rlevel) <= 0 && Number.parseFloat(rlevel) > -20)) {
        //  self.logger.info(logPrefix + ' value ok ' + llevel + rlevel);
      }
      else {
        self.logger.error(logPrefix + ' wrong value in  level ' + llevel + ' or ' + rlevel)
        self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('ATT_VALUE_WARN'));
        return;
      }
    }
    self.config.set('leftlevel', data.leftlevel);
    self.config.set('rightlevel', data.rightlevel);
    self.config.set('monooutput', data["monooutput"]);
    self.config.set('autoatt', data["autoatt"]);
    self.config.set('muteleft', data["muteleft"]);
    self.config.set('muteright', data["muteright"]);
    if (self.config.get('showloudness')) {
      self.config.set('loudness', loudness);
    }
  }
  self.config.set('permutchannel', data["permutchannel"]);

  self.config.set('effect', true);
  self.config.set('showeq', data["showeq"]);
  self.config.set(selectedsp + "preset", 'no preset used')//preset);
  self.config.set('mergedeq', test);
  self.config.set('importeq', self.commandRouter.getI18nString('CHOOSE_HEADPHONE'));
  self.commandRouter.pushToastMessage('info', self.commandRouter.getI18nString('VALUE_SAVED_APPLIED'))

  // self.testclipping();
  setTimeout(function () {
    self.refreshUI();
    self.createCamilladspfile();
    self.resetClippedSamples();
    // self.volumioState();
  }, 800);
  return defer.promise;
};


FusionDsp.prototype.saveequalizerpreset = function (data) {
  const self = this;
  const dynamicKey = data['renpreset'];
  let selectedsp = self.config.get('selectedsp');
  const fileName = `${dynamicKey}.json`;
  const filePath = `${presetFolder}${selectedsp}/${fileName}`;

  // Check if the file already exists
  if (fs.existsSync(filePath)) {
    var responseData = {
      title: `A file ${dynamicKey} already exists!`,//self.commandRouter.getI18nString('SAMPLE_WARNING_TITLE'),
      message: "Overwrite this file?",//self.commandRouter.getI18nString('SAMPLE_WARNING_MESS'),
      size: 'lg',
      buttons: [
        {
          name: "Ok",//self.commandRouter.getI18nString('GET_IT'),
          class: 'btn btn-cancel',
          emit: 'callMethod',
          payload: { 'endpoint': 'audio_interface/fusiondsp', 'method': 'saveequalizerpresetv' }
        },
        {
          name: "No",
          class: 'btn btn-info',
          emit: 'closeModals',
          payload: ""
        }
      ]
    }
    self.commandRouter.broadcastMessage("openModal", responseData);
    self.logger.warn(logPrefix + ` File "${filePath}" already exists. Overwriting...`);
    self.config.set("renpreset", dynamicKey)

  } else {
    self.config.set("renpreset", dynamicKey)
    self.saveequalizerpresetv();
  }
};

FusionDsp.prototype.saveequalizerpresetv = function (data) {
  const self = this;
  let defer = libQ.defer();
  let selectedsp = self.config.get('selectedsp');
  let parameters;
  let crossfeedState = self.config.get('crossfeed');
  if (Array.isArray(crossfeedState) && crossfeedState[0] === 'cross_talk-can') {
    let crosstalkstrength = crossfeedState[1];
    if (crosstalkstrength == null) {
      crosstalkstrength = self.config.get('crosstalkstrength');
    }
    if (crosstalkstrength == null) {
      crosstalkstrength = 0;
    }
    crossfeedState = [crossfeedState[0], Number(crosstalkstrength) || 0];
  }
  let state4preset = [
    crossfeedState,
    self.config.get('monooutput'),
    self.config.get('loudness'),
    self.config.get('loudnessthreshold'),
    self.config.get('leftlevel'),
    self.config.get('rightlevel'),
    self.config.get('delay'),
    self.config.get('delayscope'),
    self.config.get('autoatt'),
    self.config.get('muteleft'),
    self.config.get('muteright'),
    self.config.get('ldistance'),
    self.config.get('rdistance'),
    self.config.get('permutchannel'),
    self.config.get('loudnessstrength', 2)
  ];

  var nbreq = self.config.get('nbreq');

  if (selectedsp == 'PEQ') {
    parameters = {
      spreset: nbreq,
      mergedeq: self.config.get('mergedeq'),
      state4preset: state4preset
    };
  } else if (selectedsp == 'EQ15') {
    parameters = {
      geq15: self.config.get('geq15'),
      x2geq15: self.config.get('geq15'),
      state4preset: state4preset
    };
  } else if (selectedsp == '2XEQ15') {
    parameters = {
      geq15: self.config.get('geq15'),
      x2geq15: self.config.get('x2geq15'),
      state4preset: state4preset
    };
  } else if (selectedsp == 'convfir') {
    parameters = {
      leftfilter: self.config.get('leftfilter'),
      attenuationl: self.config.get('attenuationl'),
      attenuationr: self.config.get('attenuationr'),
      rightfilter: self.config.get('rightfilter'),
      leftfilterlabel: self.config.get('leftfilterlabel'),
      filter_format: self.config.get('filter_format'),
      mergedeq: self.config.get('mergedeq'),
      savedmergedeqfir: self.config.get('savedmergedeqfir') || self.config.get('mergedeq'),
      state4preset: state4preset
    };
  }

  const dynamicKey = self.config.get('renpreset');
  const fileContent = JSON.stringify({ "parameters": parameters }, null, 2);
  const fileName = `${dynamicKey}.json`;
  const filePath = `${presetFolder}${selectedsp}/${fileName}`;

  // Write the file
  fs.writeFile(filePath, fileContent, 'utf8', (err) => {
    if (err) {
      self.logger.error(logPrefix + " Error writing file:", err);
      defer.reject(err);
      return;
    }
    self.logger.info(logPrefix + ` File "${filePath}" created successfully.`);
    self.commandRouter.pushToastMessage('success', `Preset ${dynamicKey} saved successfully`);
    self.config.set("renpreset", "");

    setTimeout(() => {
      self.refreshUI();
    }, 500);
    defer.resolve(); // Resolve the promise on success
  });

  return defer.promise;
};

FusionDsp.prototype.duplicatepreset = function () {
  const self = this;
  const selectedsp = self.config.get('selectedsp');
  const preset = self.config.get(selectedsp + 'preset');

  if (!preset || preset === 'nopreset' || preset === 'no preset' || preset === 'no preset used' || preset === 'Choose a preset') {
    self.commandRouter.pushToastMessage('warning', self.commandRouter.getI18nString('NO_PRESET_USED'));
    return libQ.resolve();
  }

  const presetName = preset.replace(/^\./, '').replace(/\.json$/, '');
  const newName = presetName + ' Copy';
  const oldPath = presetFolder + selectedsp + '/' + preset;
  const newFileName = newName + '.json';
  const newPath = presetFolder + selectedsp + '/' + newFileName;

  try {
    fs.copySync(oldPath, newPath);
    self.config.set(selectedsp + 'preset', newFileName);
    self.commandRouter.pushToastMessage('success',
      self.commandRouter.getI18nString('PRESET_DUPLICATED').replace('{0}', newName));
    setTimeout(function () { self.refreshUI(); }, 500);
  } catch (e) {
    self.logger.error(logPrefix + ' failed to duplicate preset: ' + e);
    self.commandRouter.pushToastMessage('error', 'Failed to duplicate preset');
  }
  return libQ.resolve();
};

FusionDsp.prototype.deletepreset = function () {
  const self = this;
  const selectedsp = self.config.get('selectedsp');
  const preset = self.config.get(selectedsp + 'preset');

  if (!preset || preset === 'nopreset' || preset === 'no preset' || preset === 'no preset used' || preset === 'Choose a preset') {
    self.commandRouter.pushToastMessage('warning', self.commandRouter.getI18nString('NO_PRESET_USED'));
    return libQ.resolve();
  }

  const presetName = preset.replace(/^\./, '').replace(/\.json$/, '');
  var responseData = {
    title: self.commandRouter.getI18nString('DELETE_PRESET_CONFIRM_TITLE'),
    message: self.commandRouter.getI18nString('DELETE_PRESET_CONFIRM_MSG').replace('{0}', presetName),
    size: 'lg',
    buttons: [
      {
        name: self.commandRouter.getI18nString('DELETE'),
        class: 'btn btn-cancel',
        emit: 'callMethod',
        payload: { 'endpoint': 'audio_interface/fusiondsp', 'method': 'deletepresetconfirm' }
      },
      {
        name: self.commandRouter.getI18nString('CANCEL'),
        class: 'btn btn-info',
        emit: 'closeModals',
        payload: ''
      }
    ]
  };
  self.commandRouter.broadcastMessage('openModal', responseData);
};

FusionDsp.prototype.deletepresetconfirm = function () {
  const self = this;
  const selectedsp = self.config.get('selectedsp');
  const preset = self.config.get(selectedsp + 'preset');

  // Prevent deleting factory presets
  if (!preset || preset.startsWith('.')) {
    self.commandRouter.pushToastMessage(
      'error',
      self.commandRouter.getI18nString('NOT_POSSIBLE_DELETE_FACTORY_PRESET')
    );
    return libQ.resolve();
  }

  const filePath = presetFolder + selectedsp + '/' + preset;

  try {
    fs.unlinkSync(filePath);
    self.config.set(selectedsp + 'preset', '');
    self.commandRouter.pushToastMessage(
      'success',
      self.commandRouter.getI18nString('PRESET_DELETED')
    );
    setTimeout(function () { self.refreshUI(); }, 500);

  } catch (e) {
    self.logger.error(logPrefix + ' failed to delete preset: ' + e);
    self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('FAIL_TO_DEL_PRESET'));
  };

  return libQ.resolve();
};

FusionDsp.prototype.renamepreset = function (data) {
  const self = this;
  const selectedsp = self.config.get('selectedsp');
  const preset = self.config.get(selectedsp + 'preset');

  // No preset selected
  if (!preset || preset === 'nopreset' || preset === 'no preset' || preset === 'no preset used' || preset === 'Choose a preset') {
    self.commandRouter.pushToastMessage('warning', self.commandRouter.getI18nString('NO_PRESET_USED'));
    return libQ.resolve();
  }

  // Prevent renaming factory presets
  if (preset.trim().startsWith('.')) {
    self.commandRouter.pushToastMessage(
      'error',
      self.commandRouter.getI18nString('NOT_POSSIBLE_RENAME_FACTORY_PRESET')
    );
    return libQ.resolve();
  }

  const newName = data['newpresetname'];

  if (!newName || newName.trim() === '') {
    self.commandRouter.pushToastMessage('warning', self.commandRouter.getI18nString('RENAME_PRESET_EMPTY'));
    return libQ.resolve();
  }

  if (newName.trim().startsWith('.')) {
    self.commandRouter.pushToastMessage('warning', self.commandRouter.getI18nString('WRONG_PRESET_NAME'));
    return libQ.resolve();
  }

  const oldPath = presetFolder + selectedsp + '/' + preset;
  const newFileName = newName.trim() + '.json';
  const newPath = presetFolder + selectedsp + '/' + newFileName;

  try {
    fs.renameSync(oldPath, newPath);
    self.config.set(selectedsp + 'preset', newFileName);

    self.commandRouter.pushToastMessage(
      'success',
      self.commandRouter.getI18nString('PRESET_RENAMED').replace('{0}', newName.trim())
    );

    setTimeout(function () { self.refreshUI(); }, 500);

  } catch (e) {
    self.logger.error(logPrefix + ' failed to rename preset: ' + e);
    self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('FAIL_RENAME_PRESET'));
  }

  return libQ.resolve();
};

FusionDsp.prototype.usethispreset = function (data) {
  const self = this;
  let test = '';
  let geq15, x2geq15;
  let preset = (data['usethispreset'].value);

  const selectedsp = self.config.get('selectedsp');
  const usedpreset = presetFolder + selectedsp + "/" + preset;

  self.logger.info(logPrefix + " Value for usedpreset: " + usedpreset);

  return fs.readFile(usedpreset, 'utf8').then((data) => {
    const jsonData = JSON.parse(data);
    const value = jsonData.parameters;
    if (!value || typeof value !== 'object') {
      throw new Error('Preset is missing its parameters object');
    }
    if (!Array.isArray(value.state4preset)) {
      throw new Error('Preset is missing its state settings');
    }

    self.logger.info(logPrefix + " Value reading JSON file: " + JSON.stringify(value));
    const eqrx = value.geq15;
    const x2eqrx = value.x2geq15;
    const state4preset = value.state4preset;

    if (selectedsp == 'EQ15') {
      geq15 = eqrx.split(',');
      self.logger.info(logPrefix + ' geq15 ' + geq15);

      test = buildEq15Filters(geq15, 'L+R', [], false);
      self.config.set('mergedeq', test);
      self.config.set("nbreq", 15);

    } else if (selectedsp == '2XEQ15') {
      geq15 = eqrx.split(',');
      x2geq15 = x2eqrx.split(',');

      self.logger.info(logPrefix + ' geq15 ' + geq15);
      const ltest = buildEq15Filters(geq15, 'L', [], false);
      const rtest = buildEq15Filters(x2geq15, 'R', [], false);
      test = ltest + rtest;

      self.config.set('mergedeq', test);
      self.config.set("nbreq", 30);

    }

    if ((selectedsp == 'EQ15') || (selectedsp == '2XEQ15')) {
      self.config.set('geq15', eqrx);
      self.config.set('x2geq15', x2eqrx);
      // Reset mute state when loading a preset
      const defaultMute15 = '0,0,0,0,0,0,0,0,0,0,0,0,0,0,0';
      self.config.set('geq15mute', defaultMute15);
      self.config.set('x2geq15mute', defaultMute15);

    } else if (selectedsp == 'PEQ') {
      var nbreqc = value.spreset;
      self.config.set("nbreq", nbreqc);
      self.config.set('mergedeq', value.mergedeq);

    } else if (selectedsp == 'convfir') {
      self.config.set("usethispreset", preset);
      self.config.set("leftfilter", value.leftfilter);
      self.config.set("rightfilter", value.rightfilter);
      self.config.set('leftfilterlabel', value.leftfilterlabel);
      const filterFormat = (value.filter_format === undefined || value.filter_format === 'undefined') ? self.config.get('filter_format') : value.filter_format;
      self.config.set('filter_format', filterFormat);
      self.config.set('mergedeq', value.savedmergedeqfir ?? value.mergedeq);
      self.config.set("attenuationl", value.attenuationl);
      self.config.set("attenuationr", value.attenuationr);
    }

    self.logger.info(logPrefix + ' value state4preset ' + state4preset);

    const state4crossfeed = state4preset[0];
    if (Array.isArray(state4crossfeed)) {
      const crosstalkstrength = state4crossfeed[1] ?? self.config.get('crosstalkstrength') ?? 0;
      const normalizedCrossfeed = [state4crossfeed[0], Number(crosstalkstrength) || 0];
      self.config.set('crossfeed', normalizedCrossfeed);
      self.config.set('crosstalkstrength', normalizedCrossfeed[1]);
    } else {
      self.config.set('crossfeed', state4crossfeed);
    }
    self.config.set('monooutput', state4preset[1]);
    self.config.set('loudness', state4preset[2]);
    self.config.set('loudnessthreshold', state4preset[3]);
    self.config.set('leftlevel', state4preset[4]);
    self.config.set('rightlevel', state4preset[5]);
    self.config.set('delay', state4preset[6]);
    self.config.set('delayscope', state4preset[7]);
    self.config.set('autoatt', state4preset[8]);
    self.config.set('muteleft', state4preset[9]);
    self.config.set('muteright', state4preset[10]);

    self.config.set('ldistance', state4preset[11] ?? 0);
    self.config.set('rdistance', state4preset[12] ?? 0);
    self.config.set('permutchannel', state4preset[13]);
    self.config.set('loudnessstrength', state4preset[14] ?? 0);

    self.config.set(selectedsp + "preset", preset);
    self.config.set('effect', true);

    self.refreshUI();
    return self.createCamilladspfile().then((result) => {
      self.commandRouter.pushToastMessage('info', preset.replace(".json", "").replace(/^\./, "") + self.commandRouter.getI18nString('PRESET_LOADED_USED'));
      return result;
    });
  }).catch((err) => {
    self.logger.error(logPrefix + ' failed loading preset ' + usedpreset + ': ' + err);
    self.commandRouter.pushToastMessage('error', 'Failed to load preset: ' + err.message);
    throw err;
  });
};

FusionDsp.prototype.importeq = function (data) {
  const self = this;
  const path = 'https://raw.githubusercontent.com/jaakkopasanen/AutoEq/master/results';
  const nameh = data['importeq'].label;
  const name = nameh.split('  ').slice(1).toString();
  const namepath = data['importeq'].value;
  const suffix = "%20ParametricEQ.txt";
  self.logger.info(logPrefix + ' namepath ' + namepath + ' name ' + name);

  self.config.set('addreplace', true);
  self.config.set('nbreq', 1);
  const toDownload = `${path}${namepath}/${encodeURIComponent(name)}${suffix}`;
  self.logger.info(logPrefix + ' wget \'' + toDownload);

  return runFile('/usr/bin/wget', ['-O', '/tmp/EQfile.txt', toDownload], {
    uid: 1000,
    gid: 1000
  }).then(() => {
    self.config.set('eqfrom', 'autoeq');
    self.config.set('importeq', nameh);
    return self.convertimportedeq();
  }, (err) => {
    self.logger.error(logPrefix + ' failed to download Eq' + err);
    self.commandRouter.pushToastMessage('error', 'Failed to download EQ: ' + err);
    throw err;
  });
};

FusionDsp.prototype.importlocal = function (data) {
  const self = this;
  let defer = libQ.defer();
  let file = data['importlocal'].value;
  let localscope;
  if ((file == '') || (file == 'select a file')) {
    self.commandRouter.pushToastMessage('error', 'Choose a file')
    return;
  }
  if (file.includes(' ')) {
    self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('WARN_SPACE_INFILTER'));
    self.logger.error(logPrefix + " File name can't contains a space!")
    return;
  }
  self.config.set('eqfrom', data['importlocal'].value);
  self.config.set('localscope', data['localscope'].value);
  self.config.set('addreplace', data['addreplace']);
  self.config.set('importeq', self.commandRouter.getI18nString('CHOOSE_HEADPHONE'));

  self.convertimportedeq();
  return defer.promise;
};

//----------------here we convert imported file

FusionDsp.prototype.convertimportedeq = function () {
  const self = this;
  let defer = libQ.defer();
  var filepath;
  let localscope;
  var EQfile;
  let test;

  var EQfilef = self.config.get('eqfrom')
  var addreplace = self.config.get('addreplace');
  if (EQfilef == 'autoeq') {
    filepath = ('/tmp/EQfile.txt');
  } else {
    filepath = ('/data/INTERNAL/FusionDsp/peq/' + EQfilef);
  }
  try {
    EQfile = fs.readFileSync(filepath, "utf8");
    //let nbreq = 1;
    if (EQfilef == 'autoeq') {
      // EQfile = EQfile.replace(/LS/g, "LSQ")
      // EQfile = EQfile.replace(/HS/g, "HSQ")
      var EQfile = EQfile
        .replace(/LSC/g, "LSQ")
        .replace(/HSC/g, "HSQ")
    }
    var o = 0;
    if (addreplace) {

      var nbreq = 1;
    } else {
      test = self.config.get('mergedeq')
      var nbreq = self.config.get('nbreq') + 1;
    }
    //var EQfileR = EQfile.replace(/S /g, 'S')
    var result = (EQfile.split('\n'));
    // self.logger.info(result)

    for (o; o < result.length; o++) {
      if (nbreq < tnbreq) {
        if ((result[o].indexOf("Filter") != -1) && (result[o].indexOf("None") == -1) && ((result[o].indexOf("PK") != -1) || (result[o].indexOf("LPQ") != -1) || (result[o].indexOf("HPQ") != -1) || (result[o].indexOf("LP1") != -1) || (result[o].indexOf("HP1") != -1) || (result[o].indexOf("LS ") != -1) || (result[o].indexOf("HS ") != -1) || (result[o].indexOf("NO") != -1) || (result[o].indexOf("LP ") != -1) || (result[o].indexOf("HP ") != -1) || (result[o].indexOf("LS 6dB") != -1) || (result[o].indexOf("HS 6dB") != -1) || (result[o].indexOf("LS 12dB") != -1) || (result[o].indexOf("HS 12dB") != -1) || (result[o].indexOf("LSQ") != -1) || (result[o].indexOf("LSC") != -1) || (result[o].indexOf("HSQ") != -1) || (result[o].indexOf("HSC") != -1)) && (result[o].indexOf('Gain   0.00 dB') == -1)) {

          var lresult = result[o]
            .replace(/\s\s+/g, ' ')
            .replace(/ Hz Gain | dB Q | Hz Q | Hz |:| Q | dB |Fc /g, ',')
            .replace(/ dB/g, ',');

          let eqv = (lresult);
          var param = eqv.split(',')
          //var typeconv //= param[0]
          var correctedfreq = param[2]
          if (correctedfreq >= 22050) {
            correctedfreq = 22049
          }

          if (result[o].indexOf("PK ") != -1) {
            var paramx = lresult.replace(/ ON PK /g, 'Peaking')//Hz,db,Q
            var param = paramx.split(',')
            var typeconv = param[1]
            var eqs = (correctedfreq + ',' + param[3] + ',' + param[4])

            // self.logger.info(logPrefix+' filter in line ' + o + " PK " + typeconv + " vvv " + eqs)
            //     self.logger.info(logPrefix+' filter in line ' + o + " 0 " + param[0] + " 1 " + param[1] + " 2 " + param[2] + " 3 " + param[3] + " 4 " + param[4] + " 5 " + param[5] + " coee " + correctedfreq)
          }

          if (result[o].indexOf("LP ") != -1) {
            var paramx = lresult.replace(/ ON LP /g, 'Lowpass')//Hz,Q
            var param = paramx.split(',')
            var typeconv = param[1]
            var eqs = (correctedfreq + ',' + "0.7071")
            // self.logger.info(logPrefix+' filter in line ' + o + " LP " + typeconv + " vvv " + eqs)

          }
          if (result[o].indexOf("HP ") != -1) {
            var paramx = lresult.replace(/ ON HP /g, 'Highpass')//Hz,Q
            var param = paramx.split(',')
            var typeconv = param[1]
            var eqs = (correctedfreq + ',' + "0.7071")
            //  self.logger.info(logPrefix+' filter in line ' + o + " HP " + paramx)

          }

          if (result[o].indexOf("LS ") != -1) {
            var paramx = lresult.replace(/ ON LS /g, 'Lowshelf')//Hz,dB,S=0.9
            var param = paramx.split(',')
            var typeconv = param[1]
            var eqs = (correctedfreq + "," + param[3] + ",0.9")
            // self.logger.info(logPrefix+' filter in line ' + o + " LS " + typeconv + " vvv " + eqs)

          }

          if (result[o].indexOf("HS ") != -1) {
            var paramx = lresult.replace(/ ON HS /g, 'Highshelf')//Hz,dB,S=0.9
            var param = paramx.split(',')
            var typeconv = param[1]
            var eqs = (correctedfreq + "," + param[3] + ",0.9")
            // self.logger.info(logPrefix+' filter in line ' + o + " HS " + typeconv + " vvv " + eqs)

          }

          if (result[o].indexOf("NO ") != -1) {
            var paramx = lresult.replace(/ ON NO /g, 'Notch')//Hz
            var param = paramx.split(',')
            var typeconv = param[1]
            var eqs = (correctedfreq + ",1")
            // self.logger.info(logPrefix+' filter in line ' + o + " NO " + typeconv + " vvv " + eqs)

          }

          if (result[o].indexOf("LS 6dB ") != -1) {
            var paramx = lresult.replace(/ ON LS 6dB /g, 'Lowshelf')//Hz,dB,S=0.5
            var param = paramx.split(',')
            var typeconv = param[1]
            var eqs = (correctedfreq + "," + param[3] + ",0.5")
            // self.logger.info(logPrefix+' filter in line ' + o + " LS " + typeconv + " vvv " + eqs)

          }

          if (result[o].indexOf("HS 6dB ") != -1) {
            var paramx = lresult.replace(/ ON HS 6dB /g, 'Highshelf')//Hz,dB,S=0.5
            var param = paramx.split(',')
            var typeconv = param[1]
            var eqs = (correctedfreq + "," + param[3] + ",0.5")
            // self.logger.info(logPrefix+' filter in line ' + o + " HS " + typeconv + " vvv " + eqs)

          }

          if (result[o].indexOf("LS 12dB ") != -1) {
            var paramx = lresult.replace(/ ON LS 12dB /g, 'Lowshelf')//Hz,dB,S=1
            var param = paramx.split(',')
            var typeconv = param[1]
            var eqs = (correctedfreq + "," + param[3] + ",1")
            // self.logger.info(logPrefix+' filter in line ' + o + " LS " + typeconv + " vvv " + eqs)

          }

          if (result[o].indexOf("HS 12dB ") != -1) {
            var paramx = lresult.replace(/ ON HS 12dB /g, 'Highshelf')//Hz,dB,S=1
            var param = paramx.split(',')
            var typeconv = param[1]
            var eqs = (correctedfreq + "," + param[3] + ",1")
            // self.logger.info(logPrefix+' filter in line ' + o + " HS " + typeconv + " vvv " + eqs)

          }

          if (result[o].indexOf("LP1") != -1) {
            var paramx = lresult.replace(/ ON LP1 /g, 'LowpassFO')//Hz
            var param = paramx.split(',')
            var typeconv = param[1]
            var eqs = (correctedfreq)
            // self.logger.info(logPrefix+' filter in line ' + o + " LP1 " + typeconv + " vvv " + eqs)

          }

          if (result[o].indexOf("HP1") != -1) {
            var paramx = lresult.replace(/ ON HP1 /g, 'HighpassFO')//Hz
            var param = paramx.split(',')
            var typeconv = param[1]
            var eqs = (correctedfreq)
            // self.logger.info(logPrefix+' filter in line ' + o + " HP1 " + typeconv + " vvv " + eqs)

          }

          if (result[o].indexOf("LPQ ") != -1) {
            var paramx = lresult.replace(/ ON LPQ /g, 'Lowpass')//12dB,Hz,Q
            var param = paramx.split(',')
            var typeconv = param[1]
            var eqs = (correctedfreq + ',' + param[3])
            // self.logger.info(logPrefix+' filter in line ' + o + " LPQ " + typeconv + " vvv " + eqs)

          }
          if (result[o].indexOf("HPQ ") != -1) {
            var paramx = lresult.replace(/ ON HPQ /g, 'Highpass')//12dB,/Hz,Q
            var param = paramx.split(',')
            var typeconv = param[1]
            var eqs = (correctedfreq + ',' + param[3])
            // self.logger.info(logPrefix+' filter in line ' + o + " HPQ " + typeconv + " vvv " + eqs)

          }

          if (result[o].indexOf("LSQ") != -1) {
            var paramx = lresult.replace(/ ON LSQ /g, 'Lowshelf2')//Hz,dB,q
            var param = paramx.split(',')
            var typeconv = param[1]
            var eqs = (correctedfreq + "," + param[3] + "," + param[4])
            // self.logger.info(logPrefix+' filter in line ' + o + " LSQ " + typeconv + " vvv " + eqs)

          }

          if (result[o].indexOf("LSC") != -1) {
            var paramx = lresult.replace(/ ON LSC /g, 'Lowshelf2')//Hz,dB,q
            var param = paramx.split(',')
            var typeconv = param[1]
            var eqs = (correctedfreq + "," + param[3] + "," + param[4])
            // self.logger.info(logPrefix+' filter in line ' + o + " LSQ " + typeconv + " vvv " + eqs)

          }

          if (result[o].indexOf("HSQ") != -1) {
            var paramx = lresult.replace(/ ON HSQ /g, 'Highshelf2')//Hz,dB,q
            var param = paramx.split(',')
            var typeconv = param[1]
            var eqs = (correctedfreq + "," + param[3] + "," + param[4])
            // self.logger.info(logPrefix+' filter in line ' + o + " HSQ " + typeconv + " vvv " + eqs)

          }

          if (result[o].indexOf("HSC") != -1) {
            var paramx = lresult.replace(/ ON HSC /g, 'Highshelf2')//Hz,dB,q
            var param = paramx.split(',')
            var typeconv = param[1]
            var eqs = (correctedfreq + "," + param[3] + "," + param[4])
            // self.logger.info(logPrefix+' filter in line ' + o + " HSQ " + typeconv + " vvv " + eqs)

          }

          var typec = 'type' + nbreq;
          var scopec = 'scope' + nbreq;
          var eqc = 'eq' + nbreq;
          nbreq = nbreq + 1;
          if (EQfilef == 'autoeq') {
            localscope = 'L+R';
          } else {
            localscope = self.config.get('localscope');
          }
          test += ('Eq' + o + '|' + typeconv + '|' + localscope + '|' + eqs + '|');
          //self.logger.info(test)
          self.config.set("nbreq", nbreq - 1);
          self.config.set('effect', true)
          self.config.set('usethispreset', 'no preset used');

          setTimeout(function () {
            self.refreshUI();
            self.createCamilladspfile()
            self.commandRouter.pushToastMessage('info', self.commandRouter.getI18nString('EQ_LOADED_USED'))
          }, 300);
        } else {
          //nothing to do...
        }
      } else {
        self.logger.info(logPrefix + ' Max eq reached')
        self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('MAX_EQ_REACHED'));
      }
    }
    self.config.set('mergedeq', test);
    self.config.set('savednbreq', nbreq - 1)
    self.config.set('savedmergedeq', test)
    self.config.set('autoatt', true)

  } catch (err) {
    self.logger.error(logPrefix + ' failed to read EQ file ' + err);
  }
  return defer.promise;
};

FusionDsp.prototype.updatelist = function (data) {
  const self = this;
  const downloadUrl = 'https://raw.githubusercontent.com/jaakkopasanen/AutoEq/master/results/README.md';
  const listPath = '/data/plugins/audio_interface/fusiondsp/downloadedlist.txt';
  self.logger.info(logPrefix + ' Downloading updated AutoEq list');
  return runFile('/usr/bin/wget', ['-O', listPath, downloadUrl], {
    uid: 1000,
    gid: 1000
  }).then(() => {
    self.commandRouter.pushToastMessage('info', self.commandRouter.getI18nString('LIST_SUCCESS_UPDATED'))
    self.preporcessingfile();
    self.refreshUI();
  }).catch((err) => {
    self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('LIST_FAIL_UPDATE'))
    self.logger.error(logPrefix + ' failed to  download file ' + err);
    throw err;
  });
}

FusionDsp.prototype.preporcessingfile = function () {
  const self = this;
  function preprocessHeadphoneList(inputFile, outputFile) {
    try {
      const listf = fs.readFileSync(inputFile, 'utf8');
      const lines = listf.split('\n').slice(15); // Skip first 15 lines

      const headphoneOptions = lines.map((line, index) => {
        // Match - [name](link) pattern
        const match = line.match(/^- \[(.+?)\]\((.+?)\)$/);
        if (!match) return null; // Skip malformed lines

        const [, name, link] = match; // name is between [], link is between ()
        return {
          value: link.trim().replace(/^\./, ''), // Remove only the leading .
          label: `${index + 1}  ${name.trim()}`
        };
      }).filter(Boolean); // Remove null entries

      fs.writeFileSync(outputFile, JSON.stringify(headphoneOptions, null, 2), 'utf8');
      self.logger.info(`${logPrefix} Preprocessed ${headphoneOptions.length} lines into ${outputFile}`);
    } catch (err) {
      self.logger.error(`${logPrefix} Failed to preprocess ${inputFile}: ${err}`);
    }
  }

  // Run the preprocessing
  preprocessHeadphoneList(
    '/data/plugins/audio_interface/fusiondsp/downloadedlist.txt',
    '/data/plugins/audio_interface/fusiondsp/headphone_options.json'
  );

}


FusionDsp.prototype.resampling = function (data) {
  const self = this;
  let defer = libQ.defer();
  var mpdresample = this.getAdditionalConf('audio_interface', 'alsa_controller', 'resampling');
  if (mpdresample) {
    self.logger.error(logPrefix + ' Resampling must be disabled in playback settings in order to enable this feature');
    self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('RESAMPLING_WARN'));
    self.refreshUI();
    return;
  } else {
    let selectedsp = self.config.get('selectedsp')
    if (selectedsp == "convfir") {
      var responseData = {
        title: self.commandRouter.getI18nString('SAMPLE_WARNING_TITLE'),
        message: self.commandRouter.getI18nString('SAMPLE_WARNING_MESS'),
        size: 'lg',
        buttons: [
          {
            name: self.commandRouter.getI18nString('GET_IT'),
            class: 'btn btn-cancel',
            emit: 'closeModals',
            payload: ''
          },
        ]
      }
      self.commandRouter.broadcastMessage("openModal", responseData);
    }

    self.config.set('enableresampling', data['enableresampling'])
    self.config.set('resamplingset', data['resamplingset'].value)
    self.config.set('resamplingq', data['resamplingq'].value)
    if (data['enableresampling']) {
      self.commandRouter.pushToastMessage('info', data['resamplingset'].value + 'Hz ' + data['resamplingq'].value + ' ' + self.commandRouter.getI18nString('VALUE_SAVED_APPLIED'))
      self.logger.info(logPrefix + ' Resampling ' + data['resamplingset'].value + 'Hz ' + data['resamplingq'].value);
    } else {
      self.commandRouter.pushToastMessage('info', self.commandRouter.getI18nString('VALUE_SAVED_APPLIED'))
      self.logger.info(logPrefix + ' Resampling disabled');
    }
    self.createCamilladspfile()
  }
  return defer.promise;
};
//-----------DRC-FIR section----------------

//here we save value for converted file
FusionDsp.prototype.fileconvert = function (data) {
  const self = this;
  if (data['filetoconvert'].value.includes(' ')) {
    self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('WARN_SPACE_INFILTER'));
    self.logger.error(logPrefix + " File name can't contains a space!")
    return;
  }
  if (data['tc'].value.includes(' ')) {
    self.commandRouter.pushToastMessage('error', 'No space allowed in Target curve name');
    self.logger.error(logPrefix + " Target curve name can't contains a space!")
    return;
  }
  self.config.set('filetoconvert', data['filetoconvert'].value);
  self.config.set('tc', data['tc'].value);
  self.config.set('drcconfig', data['drcconfig'].value);
  self.config.set('drc_sample_rate', data['drc_sample_rate'].value);
  self.config.set('outputfilename', data['outputfilename'].value || data['outputfilename']);
  return self.convert();
};

//here we convert file using sox and generate filter with DRC-FIR
FusionDsp.prototype.convert = function (data) {
  const self = this;
  const defer = libQ.defer();
  (async function () {
    const drcconfig = self.config.get('drcconfig');
    const infile = self.config.get('filetoconvert');
    const outSampleRate = Number(self.config.get('drc_sample_rate'));
    const tc = self.config.get('tc');

    if (!infile || infile === 'choose a file') {
      self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('FILTER_GENE_FAIL_FILE'));
      return;
    }
    if (!tc || tc === 'choose a file') {
      self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('FILTER_GENE_FAIL_TC'));
      return;
    }

    const sampleRateConfig = {
      44100: { curve: '44.1', directory: '44.1 kHz' },
      48000: { curve: '48.0', directory: '48.0 kHz' },
      88200: { curve: '88.2', directory: '88.2 kHz' },
      96000: { curve: '96.0', directory: '96.0 kHz' }
    }[outSampleRate];
    if (!sampleRateConfig) {
      self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('FILTER_GENE_FAIL_RATE'));
      return;
    }

    const safePath = (root, filename) => {
      if (typeof filename !== 'string' || !filename || path.basename(filename) !== filename || filename === '.' || filename === '..') {
        throw new Error('Invalid filename');
      }
      return path.join(root, filename);
    };

    const inputPath = safePath(filtersource, infile);
    const targetCurvePath = safePath(tccurvepath, tc);
    const configuredOutput = self.config.get('outputfilename');
    let outputName = (configuredOutput || '').replace(/ /g, '-');
    if (!outputName || outputName === 'Empty=name-of-file-to-convert') {
      outputName = infile.replace(/ /g, '-').replace(/\.wav$/i, '');
    }
    const targetCurveName = tc.replace(/\.txt$/i, '');
    const outputPath = safePath(filterfolder, `${outputName}-${drcconfig}-${targetCurveName}-${outSampleRate}.pcm`);
    const drcConfigPath = safePath(path.join('/usr/share/drc/config', sampleRateConfig.directory),
      `${drcconfig}-${sampleRateConfig.curve}.drc`);

    self.commandRouter.loadI18nStrings();
    await runFile('/usr/bin/sox', [
      inputPath, '-t', 'f32', '/tmp/tempofilter.pcm', 'rate', '-v', '-s', String(outSampleRate)
    ]);

    const modalData = {
      title: self.commandRouter.getI18nString('FILTER_GENE_TITLE') + outputPath,
      message: self.commandRouter.getI18nString('FILTER_GENE_MESS'),
      size: 'lg'
    };
    self.commandRouter.broadcastMessage('openModal', modalData);

    await runFile('/usr/bin/drc', [
      '--BCInFile=/tmp/tempofilter.pcm',
      '--PTType=N',
      '--PLMaxGain=1.0',
      `--PSPointsFile=${targetCurvePath}`,
      `--PSOutFile=${outputPath}`,
      drcConfigPath
    ], {
      uid: 1000,
      gid: 1000
    });
    self.commandRouter.pushToastMessage('success', 'Filter ' + outputPath + ' generated, Refresh the page to see it');
    self.refreshUI();
  })().then(
    () => defer.resolve(),
    (error) => {
      self.logger.error(logPrefix + ' Filter conversion failed: ' + error.message);
      self.commandRouter.pushToastMessage('error', self.commandRouter.getI18nString('FILTER_GENE_FAIL') + error.message);
      defer.reject(error);
    }
  );
  return defer.promise;
};

//--------------Tools Section----------------

//here we download and install tools
FusionDsp.prototype.installtools = function (data) {
  const self = this;
  const archivePath = '/tmp/tools.tar.xz';
  const toolsDirectory = path.resolve('/data', toolspath);
  const downloadUrl = 'https://raw.githubusercontent.com/balbuze/volumio-plugins/97a80ad8ae225c1b721a2cce6739fd755791f559/plugins/audio_interface/FusionDsp/tools/tools.tar.xz';
  const archiveSha256 = 'b5b69fdce5d84c30ae8445c0f655ad8e3b16b7ad067084a169e0787d11aa44f7';
  const defer = libQ.defer();
  const modalData = {
    title: self.commandRouter.getI18nString('TOOLS_INSTALL_TITLE'),
    message: self.commandRouter.getI18nString('TOOLS_INSTALL_WAIT'),
    size: 'lg'
  };
  self.commandRouter.broadcastMessage('openModal', modalData);

  (async function () {
    await runFile('/usr/bin/wget', ['-O', archivePath, downloadUrl]);
    const checksum = await runFile('/usr/bin/sha256sum', [archivePath]);
    if (checksum.stdout.trim().split(/\s+/)[0] !== archiveSha256) {
      throw new Error('Tools archive checksum mismatch');
    }
    await runFile('/bin/tar', ['-xf', archivePath, '-C', toolsDirectory]);
    self.config.set('toolsfiletoplay', self.commandRouter.getI18nString('TOOLS_CHOOSE_FILE'));
    self.config.set('toolsinstalled', true);
    self.refreshUI();
    setTimeout(function () {
      self.commandRouter.executeOnPlugin('music_service', 'mpd', 'updateMpdDB');
      self.logger.info(logPrefix + ' Updating database for tools');
    }, 1500);
  })().then(
    () => defer.resolve(),
    (err) => {
    self.logger.error(logPrefix + ' An error occurred while downloading or installing tools: ' + err.message);
    self.commandRouter.pushToastMessage('error', 'An error occurred while downloading or installing tools');
      defer.reject(err);
    }
  ).fin(() => {
    fs.remove(archivePath).catch((cleanupError) => {
      self.logger.warn(logPrefix + ' Could not remove temporary tools archive: ' + cleanupError.message);
    });
    self.commandRouter.broadcastMessage('closeModal');
  });
  return defer.promise;
};

//here we remove tools
FusionDsp.prototype.removetools = function (data) {
  const self = this;
  const defer = libQ.defer();
  self.commandRouter.pushToastMessage('info', self.commandRouter.getI18nString('TOOLS_REMOVE'));
  const toolsDirectory = path.resolve('/data', toolspath);
  (async function () {
    const entries = await fs.readdir(toolsDirectory);
    await Promise.all(entries.map((entry) => fs.remove(path.join(toolsDirectory, entry))));
    self.config.set('toolsinstalled', false);
    self.config.set('toolsfiletoplay', self.commandRouter.getI18nString('TOOLS_NO_FILE'));
    self.refreshUI();
    self.commandRouter.executeOnPlugin('music_service', 'mpd', 'updateMpdDB');
  })().then(
    () => defer.resolve(),
    (err) => {
      self.logger.error(logPrefix + ' An error occurs while removing tools: ' + err.message);
      self.commandRouter.pushToastMessage('error', 'An error occurs while removing tools');
      defer.reject(err);
    }
  );
  return defer.promise;
};
//------ actions tools------------

FusionDsp.prototype.playToolsFile = function (data) {
  const self = this;
  self.config.set('toolsfiletoplay', data['toolsfiletoplay'].value);
  let toolsfile = self.config.get("toolsfiletoplay");
  let track = toolspath + toolsfile;
  self.commandRouter.replaceAndPlay({ uri: track });
  self.commandRouter.volumioClearQueue();
};

FusionDsp.prototype.sendvolumelevel = function () {
  const self = this;
  const handler = function (data) {
    let loudnessVolumeThreshold = self.config.get('loudnessthreshold')
    let loudnessMaxGain = 23 //15
    let loudnessLowThreshold = 5 //10
    let loudnessRange = loudnessVolumeThreshold - loudnessLowThreshold
    let ratio = loudnessMaxGain / loudnessRange
    let loudnessGain

    let loudnessstrength = self.config.get('loudnessstrength')
    loudnessstrength = [0, 1, 2, 3].includes(loudnessstrength) ? loudnessstrength : 2

    const profiles = [0.25, 0.5, 0.75, 1]
    let profile = profiles[loudnessstrength]

    if (data.volume > loudnessLowThreshold && data.volume < loudnessVolumeThreshold) {
      loudnessGain = ratio * (loudnessVolumeThreshold - data.volume)
    } else if (data.volume <= loudnessLowThreshold) {
      loudnessGain = loudnessMaxGain
    } else if (data.volume >= loudnessVolumeThreshold) {
      loudnessGain = 0
    }

    self.logger.info(logPrefix + ' volume level for loudness ' + data.volume + ' gain applied ' + Number.parseFloat(loudnessGain).toFixed(2) * profile)
    self.config.set('loudnessGain', Number.parseFloat(loudnessGain).toFixed(2) * profile)
    self.createCamilladspfile();
  };
  self.commandRouter.addCallback('volumioPushState', handler);
  const state = self.commandRouter.volumioGetState();
  if (state) handler(state);
}

FusionDsp.prototype.reportFusionEnabled = function () {
  const self = this;

  self.logger.info(logPrefix + ' Reporting Fusion DSP Enabled');
  var fusionDSPElementsData = { "id": "fusiondspeq", "sub_type": "dsp_plugin", "preset": "FusionDSP", "quality": "enhanced" };
  try {
    self.commandRouter.addDSPSignalPathElement(fusionDSPElementsData);
  } catch (e) { }
}

FusionDsp.prototype.reportFusionDisabled = function () {
  const self = this;

  self.logger.info(logPrefix + ' Reporting Fusion DSP Disabled');
  try {
    self.commandRouter.removeDSPSignalPathElement({ "id": "fusiondspeq" });
  } catch (e) { }
}

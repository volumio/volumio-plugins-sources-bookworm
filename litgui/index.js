'use strict';

/**
 * Loads LitGUI (litgui.js) for Volumio, so that a LitGUI that can't be loaded never takes Volumio down.
 *
 * Volumio catches an error here, but keeps `null` as the plugin (pluginmanager.js loadCorePlugin), and its next message to
 * all interfaces ends Volumio: at every start again, since the plugin stays switched on. So this file needs nothing
 * but Node, and always gives Volumio an object. An error in onVolumioStart or onStop isn't caught by Volumio at all.
 *
 * ES5, as litgui.js: our own installer also serves Volumio 3.
 */

var path = require('path');

var AGAIN = 'Install LitGUI again: https://litgui.com/install';

/**
 * Node loads a file once. Without this, Volumio would start the old program again after an update, until it is
 * restarted itself (after-update.js).
 */
function forgetFiles() {
  Object.keys(require.cache).forEach(function (file) {
    if (file.indexOf(__dirname + path.sep) === 0) delete require.cache[file];
  });
}

function reason(e) {
  return String(e && e.message ? e.message : e).split('\n')[0];
}

/** Tells every open page of Volumio. */
function tell(context, text) {
  try {
    context.coreCommand.pushToastMessage('error', 'LitGUI', text);
  } catch (e) {
    // it is in the log
  }
}

var kew = null;
var Program = null;
var error = null;
try {
  kew = require('kew');
  Program = require('./litgui.js');
} catch (e) {
  error = e;
  forgetFiles();
}

/** What Volumio gets instead of a LitGUI that can't be loaded. Without onStart: one that gives no answer holds up Volumio's start for 30 s. */
function standIn(logger) {
  return {
    // Remote access is a service of its own and may still run: it goes with the switch here too.
    onStop: function () {
      try {
        var TunnelService = require('./tunnel-service.js').TunnelService;
        new TunnelService().set(false).then(function (why) {
          if (why) logger.error('[LitGUI] Remote access could not be switched off: ' + why);
        });
      } catch (e) {
        logger.error('[LitGUI] Remote access could not be switched off: ' + reason(e));
      }
      forgetFiles();
    },
    getUIConfig: function () {
      return require.main.require('kew').resolve({ // (Volumio's own; without it Volumio says that there are no settings)
        page: { label: 'LitGUI' },
        sections: [{ id: 'broken', element: 'section', label: 'LitGUI can\'t start', icon: 'fa-exclamation-triangle', description: 'Some of its files are missing or damaged. ' + AGAIN, content: [] }]
      });
    }
  };
}

function LitGUI(context) {
  var logger = context.logger;
  var program;
  try {
    if (error) throw error;
    program = new Program(context);
  } catch (e) {
    forgetFiles();
    logger.error('[LitGUI] LitGUI can\'t be loaded and stays off; Volumio runs on without it. ' + AGAIN + '. Reason: ' + reason(e));
    tell(context, 'LitGUI can\'t start. ' + AGAIN);
    return standIn(logger);
  }
  // An error in one of these is told here, and Volumio goes on as if there were none: so LitGUI can still be switched off.
  ['onVolumioStart', 'onStart', 'onStop'].forEach(function (name) {
    var run = program[name];
    program[name] = function () {
      try {
        return run.apply(program, arguments);
      } catch (e) {
        logger.error('[LitGUI] ' + name + ' failed: ' + (e && e.stack ? e.stack : e));
        if (name !== 'onStop') tell(context, 'LitGUI didn\'t start properly. Restart the player. If that doesn\'t help: ' + AGAIN);
        return kew.resolve();
      } finally {
        if (name === 'onStop') forgetFiles();
      }
    };
  });
  return program;
}

module.exports = LitGUI;

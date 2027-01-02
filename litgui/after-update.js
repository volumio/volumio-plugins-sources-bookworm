'use strict';

/**
 * Run once by install.sh, a few seconds after Volumio's own "Update" (pluginmanager.js updatePlugin). That stops
 * LitGUI, puts the new files in place and marks it as switched on, whatever it was; it never starts it.
 *
 *   node after-update.js on     LitGUI was on: Volumio is asked to start it, as its switch does. Music plays on.
 *   node after-update.js off    LitGUI was off: Volumio is asked to switch it off again, until its settings say so.
 *                               Otherwise LitGUI, and remote access with it, would be back when Volumio starts next
 *
 * Node keeps a program it has loaded once. LitGUI makes it forget itself when it stops (index.js forgetFiles), so
 * the start brings the new version. One older than 0.2.4 doesn't (0.2.3 is 0.2.0 with one fix): then the old one answers, and Volumio is
 * restarted. That ends the music, but only on the way from such a version.
 */

var execFile = require('child_process').execFile;
var http = require('http');
var fs = require('fs');
var path = require('path');
var WebSocket = require('ws');

var VOLUMIO = 'ws://127.0.0.1:3000/socket.io/?EIO=3&transport=websocket'; // as every page of Volumio connects
var PLUGINS = '/data/configuration/plugins.json'; // Volumio writes it a second after a change

/** Sends the switch. Resolves with whether Volumio took it; it doesn't while it is starting. */
function flip(action, url, ms) {
  return new Promise(function (resolve) {
    var socket = new WebSocket(url);
    var end = function (sent) {
      clearTimeout(timer);
      socket.terminate();
      resolve(sent);
    };
    var timer = setTimeout(end, ms, false);
    socket.on('error', function () { end(false); });
    socket.on('message', function (data) {
      if (String(data) !== '40') return; // connected
      var request = { category: 'user_interface', name: 'litgui', action: action };
      socket.send('42' + JSON.stringify(['pluginManager', request]), function (error) {
        if (error) return end(false);
        clearTimeout(timer);
        timer = setTimeout(end, 1000, true);
      });
    });
  });
}

/** The version of the LitGUI that runs: "" when nothing answers, "older" for one that can't say. */
function running(port) {
  return new Promise(function (resolve) {
    var req = http.get({ host: '127.0.0.1', port: port, path: '/api/version', timeout: 2000 }, function (res) {
      var text = '';
      res.on('data', function (d) { if (text.length < 1000) text += d; });
      res.on('end', function () {
        try {
          resolve(JSON.parse(text).version || 'older');
        } catch (e) {
          resolve('older');
        }
      });
      res.on('error', function () { resolve(''); });
    });
    req.on('timeout', function () { req.destroy(); });
    req.on('error', function () { resolve(''); });
  });
}

function wait(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

/** Do Volumio's settings say that LitGUI is off? */
function isOff(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')).user_interface.litgui.enabled.value === false;
  } catch (e) {
    return false;
  }
}

async function switchOff(o) {
  for (var until = Date.now() + o.waitMs; Date.now() < until;) {
    var taken = await flip('disable', o.url, 5000);
    await wait(o.writtenMs);
    if (taken && isOff(o.plugins)) return 'off';
  }
  return 'failed';
}

/** Resolves with what was done: "off", "on", "restarted" or "failed". */
async function afterUpdate(want, o) {
  if (want === 'off') return switchOff(o);
  // (Volumio's update leaves it marked as on: "off" there is the owner's, of the seconds since)
  if (isOff(o.plugins)) return 'off';
  await flip('enable', o.url, 5000);
  // Nothing answers while Volumio itself starts, which brings the new version too: that is waited for.
  for (var until = Date.now() + o.waitMs; Date.now() < until; await wait(o.lookMs)) {
    var version = await running(o.port);
    if (version === o.version) return 'on';
    if (version) break;
  }
  if (isOff(o.plugins)) return 'off'; // nothing answers because it was switched off
  await o.restart();
  return 'restarted';
}

module.exports = afterUpdate;

if (require.main === module) {
  var read = function (name) { return JSON.parse(fs.readFileSync(path.join(__dirname, name), 'utf8')); };
  afterUpdate(process.argv[2], {
    url: VOLUMIO,
    port: read('config.json').port.value,
    version: read('package.json').version,
    plugins: PLUGINS,
    waitMs: 120000,
    lookMs: 1000,
    writtenMs: 3000,
    restart: function () {
      return new Promise(function (resolve, reject) {
        execFile('/usr/bin/sudo', ['-n', '/bin/systemctl', 'restart', 'volumio.service'], function (e) { if (e) reject(e); else resolve(); });
      });
    }
  }).then(function (done) {
    if (done === 'failed') {
      process.stderr.write('LitGUI after the update: failed. LitGUI was off, but Volumio could not be told: it will be on when Volumio starts next\n');
      process.exitCode = 1;
      return;
    }
    process.stdout.write('LitGUI after the update: ' + done + '\n');
  }, function (e) {
    process.stderr.write('LitGUI after the update: Volumio could not be restarted: ' + e.message + '\n');
    process.exitCode = 1;
  });
}

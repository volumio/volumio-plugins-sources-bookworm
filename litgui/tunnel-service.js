'use strict';

/**
 * Remote access goes with LitGUI's switch in Volumio: onStart starts the tunnel service, onStop stops it, and nothing
 * else starts it at boot (install.sh). A player that is linked stays linked: the service's files aren't touched.
 *
 * Volumio 4 calls onStop when the user switches the plugin off, and before it updates or uninstalls it; not when
 * Volumio restarts, crashes, or the player shuts down. The service then goes on, or comes back with the next onStart.
 *
 * The volumio user may run systemctl without a password; where that was changed, the caller is told.
 */

var execFile = require('child_process').execFile;

var SUDO = '/usr/bin/sudo';
var SYSTEMCTL = '/bin/systemctl';
var UNIT = 'litgui-tunnel.service';
var WAIT_MS = 30000; // the service takes up to 15 s to stop

// One command after the other, also across a quick off and on. Volumio makes a new plugin object each time, and this
// file is loaded again (index.js forgetFiles): so it is kept with the process.
var KEPT = Symbol.for('litgui.tunnel-service');
var kept = process[KEPT] || (process[KEPT] = { last: Promise.resolve(), wanted: null }); // wanted: what was asked for last

function TunnelService(run, waitMs) {
  this.run = run || execFile;
  this.waitMs = waitMs || WAIT_MS;
}

/**
 * Switches the service on or off. Resolves with "" once systemd has taken that, or the opposite was asked for
 * meanwhile; else with why not. Never rejects.
 */
TunnelService.prototype.set = function (on) {
  var self = this;
  // Without waiting for the start: that waits for the network. A stop is over when it returns.
  var args = ['-n', SYSTEMCTL].concat(on ? ['start', '--no-block'] : ['stop'], UNIT);
  kept.wanted = on;
  kept.last = kept.last.then(function () { return self._call(SUDO, args); }).then(function (r) {
    if (!r.why) return '';
    return self._call(SYSTEMCTL, ['show', '-p', 'ActiveState', UNIT]).then(function (now) {
      var state = now.why ? '' : now.out.trim().replace('ActiveState=', '');
      return (on ? ['active', 'activating'] : ['inactive', 'failed']).indexOf(state) >= 0 ? '' : r.why;
    });
  }).then(function (why) { return kept.wanted === on ? why : ''; });
  return kept.last;
};

/** { out, why }: why = "" when the command succeeded. sudo runs as root and can't be ended from here: it isn't waited for. */
TunnelService.prototype._call = function (file, args) {
  var self = this;
  return new Promise(function (resolve) {
    var timer = setTimeout(function () { resolve({ out: '', why: 'no answer' }); }, self.waitMs);
    var done = function (error, out, err) {
      clearTimeout(timer);
      resolve({ out: String(out || ''), why: error ? String(err || error.message).trim().split('\n')[0] || 'failed' : '' });
    };
    try {
      self.run(file, args, { encoding: 'utf8' }, done);
    } catch (e) { // no memory for a process: that throws. Rejected, it would hold up every later on and off.
      done(e);
    }
  });
};

module.exports = { TunnelService: TunnelService };

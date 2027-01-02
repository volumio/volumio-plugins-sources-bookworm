'use strict';

var libQ = require('kew');
var fs = require('fs-extra');
var childProcess = require('child_process');
var execFile = childProcess.execFile;
var http = require('http');
var path = require('path');
var os = require('os');
var settings = require('./settings');

var CONFIG_TOML = '/data/configuration/user_interface/vinyltron/config.toml';
var BUNDLED_CONFIG_TOML = __dirname + '/vinyltron/config.toml';
var DEFAULT_IDLE_FOLDER = '/data/INTERNAL/Vinyltron/idle-images';
var DEFAULT_PLACES_FOLDER = '/data/INTERNAL/Vinyltron/places';
var MAX_PLAIN_REQUEST_BYTES = 64 * 1024;  // requests that carry no photo
var CONVERSION_TIMEOUT_MS = 180000;  // HEIC is slow to decode on a Pi 3B
var UPLOAD_STALL_MS = 60000;         // an upload that stops sending gives up its turn
// Time to receive a whole request, which for a queued upload includes waiting its turn.
var REQUEST_TIMEOUT_MS = 15 * 60 * 1000;
var IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.bmp', '.gif', '.webp'];
// -n: fail at once instead of waiting for a password
function systemctl(action, done) {
    execFile('/usr/bin/sudo', ['-n', '/bin/systemctl', action, 'vinyltron'], done);
}
// Binds to all interfaces — designed for trusted home LAN use, no authentication
var PHOTO_MANAGER_HOST = '0.0.0.0';
var PHOTO_MANAGER_PORT_DEFAULT = 3018;
var PHOTO_MANAGER_PORT_MIN = 1024;
var PHOTO_MANAGER_PORT_MAX = 65535;
// Upload limits come from [photo_manager] in config.toml, kept within these bounds.
var UPLOAD_LIMITS = {
    max_upload_mb: {fallback: 24, low: 1, high: 64},
    max_megapixels: {fallback: 24, low: 4, high: 100},
    max_waiting: {fallback: 3, low: 0, high: 16}
};

module.exports = ControllerVinyltron;

function ControllerVinyltron(context) {
    this.context = context;
    this.commandRouter = this.context.coreCommand;
    this.logger = this.context.logger;
    this.configManager = this.context.configManager;
    this.photoServer = null;
    this.photoManagerError = null;
    this.version = this._installedVersion();
}

ControllerVinyltron.prototype._installedVersion = function() {
    try {
        return fs.readJsonSync(__dirname + '/package.json').version;
    } catch (e) {
        return null;
    }
};

ControllerVinyltron.prototype.onVolumioStart = function() {
    var configFile = this.commandRouter.pluginManager.getConfigurationFile(this.context, 'config.json');
    this.config = new (require('v-conf'))();
    this.config.loadFile(configFile);
    this._ensureDaemonConfig();
    this._syncVConfFromToml();
    return libQ.resolve();
};

ControllerVinyltron.prototype.onStart = function() {
    this.logger.info('Vinyltron: plugin ' + this.version + ' started');
    this._startPhotoManager();
    return this._service('start', 'plugin start', true);
};

ControllerVinyltron.prototype.onStop = function() {
    if (this._bookReloadTimer) clearTimeout(this._bookReloadTimer);
    this._stopPhotoManager();
    return this._service('stop', 'plugin stop');
};

ControllerVinyltron.prototype.onRestart = function() {
    return this._service('restart', 'plugin restart', true);
};

ControllerVinyltron.prototype.onInstall = function() {
    return libQ.resolve();
};

ControllerVinyltron.prototype.onUninstall = function() {
    return libQ.resolve();
};

ControllerVinyltron.prototype.setUIConfig = function(data) {
    return libQ.resolve();
};

ControllerVinyltron.prototype.getAdditionalConf = function() {
    var self = this;
    var defer = libQ.defer();
    systemctl('is-active', function(error, stdout) {
        defer.resolve({
            service_active: !error && stdout && stdout.trim() === 'active',
            config_path: CONFIG_TOML,
            photo_manager_url: self._photoManagerUrl(),
            photo_manager_error: self.photoManagerError,
            pwm_status: self._pwmStatusText()
        });
    });
    return defer.promise;
};

ControllerVinyltron.prototype._pwmStatusText = function() {
    var setup = null;
    var status = null;
    var moduleLoaded = false;
    var protectedModule = false;
    try { setup = JSON.parse(fs.readFileSync('/data/configuration/user_interface/vinyltron/pwm-setup.json', 'utf8')); } catch (e) {}
    if (setup && setup.conflict) return 'Audio conflict: ' + setup.conflict;
    try { moduleLoaded = /^snd_bcm2835\s/m.test(fs.readFileSync('/proc/modules', 'utf8')); } catch (e) {}
    try {
        var rule = fs.readFileSync('/etc/modprobe.d/vinyltron-matrix.conf', 'utf8');
        protectedModule = /^blacklist snd_bcm2835$/m.test(rule) && /^install snd_bcm2835 \/bin\/false$/m.test(rule);
    } catch (e) {}
    try {
        var candidate = JSON.parse(fs.readFileSync('/run/vinyltron/pwm.json', 'utf8'));
        if (!Number.isInteger(candidate.pid) || candidate.pid <= 0) throw new Error('invalid PID');
        var boot = fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
        var stat = fs.readFileSync('/proc/' + candidate.pid + '/stat', 'utf8');
        var ticks = stat.slice(stat.lastIndexOf(')') + 1).trim().split(/\s+/)[19];
        if (candidate.boot_id === boot && candidate.start_ticks === ticks) status = candidate;
    } catch (e) {}
    if (status && status.mode === 'hardware') {
        return 'Hardware PWM active.' + (protectedModule ? ' Persistent audio protection installed.' : ' Persistent protection missing; reinstall/update Vinyltron.');
    }
    if (status && status.mode === 'software') {
        return 'Software PWM active (may flicker): ' + status.reason + (protectedModule ? '.' : '. Reinstall/update Vinyltron to restore persistent protection.');
    }
    if (moduleLoaded) return protectedModule ? 'Reboot required to enable hardware PWM. Onboard audio is still loaded.' : 'Onboard audio is loaded; reinstall/update Vinyltron, then reboot for hardware PWM.';
    if (setup && setup.changed) {
        try {
            if (setup.boot_id === fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim()) return 'Reboot required to apply PWM boot protection.';
        } catch (e) {}
    }
    return status ? 'Waiting for display initialization (schedule off or Volumio starting). Refresh settings afterward to see actual PWM mode.' : 'PWM status unavailable. Start Vinyltron and refresh settings.';
};

// Photo Manager and settings page both save through here. Returns false when nothing could be written.
ControllerVinyltron.prototype._patchConfigToml = function(fields) {
    try {
        var content = fs.readFileSync(CONFIG_TOML, 'utf8');
        // Written beside the file and then moved over it, so a power cut cannot leave half a file.
        fs.writeFileSync(CONFIG_TOML + '.part', settings.writeToml(content, fields), 'utf8');
        fs.renameSync(CONFIG_TOML + '.part', CONFIG_TOML);
        this.logger.info('Vinyltron: updated config.toml fields: ' + Object.keys(fields).join(', '));
        return true;
    } catch (e) {
        this.logger.error('Vinyltron: failed to update config.toml: ' + e);
        return false;
    }
};

// config.toml is what counts: it may have been edited by hand since the plugin last looked.
ControllerVinyltron.prototype._syncVConfFromToml = function() {
    var self = this;
    try {
        var found = settings.readToml(fs.readFileSync(CONFIG_TOML, 'utf8'));
        Object.keys(found).forEach(function(id) {
            if (self.config.get(id) !== found[id]) self.config.set(id, found[id]);
        });
    } catch (e) {
        self.logger.error('Vinyltron: failed to read settings from config.toml: ' + e);
    }
};

ControllerVinyltron.prototype._page = function() {
    var self = this;
    self._syncVConfFromToml();
    return settings.toPage(function(id) { return self._setting(id); });
};

// A stored setting. One added since the player was set up has its default until it is first saved.
ControllerVinyltron.prototype._setting = function(id) {
    var value = this.config.get(id);
    if (value !== undefined && value !== null) return value;
    if (!this.defaults) this.defaults = fs.readJsonSync(__dirname + '/config.json');
    return this.defaults[id] && this.defaults[id].value;
};

ControllerVinyltron.prototype.getUIConfig = function() {
    var defer = libQ.defer();
    var self = this;

    try {
        // Volumio keeps the old code running after an update. UIConfig.json is what to show until the
        // player restarts; its hidden sections are there for versions before 0.5.0, which fill in by position.
        if (self._installedVersion() !== self.version) {
            defer.resolve(fs.readJsonSync(__dirname + '/UIConfig.json'));
            return defer.promise;
        }
        var uiconf = fs.readJsonSync(__dirname + '/settings-page.json');
        var page = self._page();
        page.pwm_status = self._pwmStatusText();
        page.photo_manager_port = self._photoManagerPort();
        page.photo_manager_problem = self.photoManagerError || '';

        uiconf.sections.forEach(function(section) {
            section.content.forEach(function(item) {
                var value = page[item.id];
                if (item.id === 'photo_manager_open') {
                    item.onClick.url = self._photoManagerUrl();
                    item.doc += ' Address: ' + item.onClick.url;
                    item.hidden = !!self.photoManagerError;
                } else if (item.id === 'photo_manager_problem') {
                    item.hidden = !self.photoManagerError;
                } else if (item.id === 'photo_manager_port') {
                    item.hidden = !self.photoManagerError && value === PHOTO_MANAGER_PORT_DEFAULT;
                } else if (item.id === 'fallback_selected_image') {
                    item.options = self._idleImageOptions(self.config.get('fallback_image_folder') || DEFAULT_IDLE_FOLDER);
                }
                if (item.element === 'switch') {
                    item.value = String(value) === 'true';
                } else if (item.element === 'input') {
                    item.value = value === undefined || value === null ? '' : String(value);
                } else if (item.element === 'select') {
                    value = value === undefined || value === null ? '' : String(value);
                    var option = item.options.filter(function(o) { return o.value === value; })[0];
                    item.value = {value: value, label: option ? option.label : value ? 'Custom (' + value + ')' : 'Choose'};
                }
            });
        });
        defer.resolve(uiconf);
    } catch (e) {
        self.logger.error('Vinyltron: getUIConfig failed: ' + e);
        defer.reject(new Error(e));
    }

    return defer.promise;
};

ControllerVinyltron.prototype.getConfigurationFiles = function() {
    return ['config.json'];
};

ControllerVinyltron.prototype._ensureDaemonConfig = function() {
    try {
        if (fs.existsSync(CONFIG_TOML)) return;
        fs.ensureDirSync(path.dirname(CONFIG_TOML));
        fs.copySync(BUNDLED_CONFIG_TOML, CONFIG_TOML);
        this.logger.info('Vinyltron: created daemon config at ' + CONFIG_TOML);
    } catch (e) {
        this.logger.error('Vinyltron: failed to create daemon config: ' + e);
    }
};

ControllerVinyltron.prototype._service = function(action, reason, rejectOnError) {
    var self = this;
    var defer = libQ.defer();
    var allowed = ['start', 'stop', 'restart', 'reload'];
    if (allowed.indexOf(action) === -1) {
        defer.reject(new Error('Unsupported service action: ' + action));
        return defer.promise;
    }

    systemctl(action, function(error) {
        if (error) {
            self.logger.error('Vinyltron: service ' + action + ' failed after ' + reason + ': ' + error);
            if (rejectOnError) {
                defer.reject(error);
                return;
            }
        } else {
            self.logger.info('Vinyltron: service ' + action + ' requested after ' + reason);
        }
        defer.resolve();
    });
    return defer.promise;
};

// Save idle image settings — hot via SIGHUP, no restart needed
// One Save button per section of the settings page.
[
    ['savePower', 'section_power'],
    ['saveMusic', 'section_music'],
    ['saveIdle', 'section_idle'],
    ['saveScreensaver', 'section_screensaver'],
    ['saveWeather', 'section_weather'],
    ['saveOverlays', 'section_overlays'],
    ['saveHardware', 'section_hardware']
].forEach(function(entry) {
    ControllerVinyltron.prototype[entry[0]] = function(data) {
        return this._saveSection(entry[1], data || {});
    };
});

ControllerVinyltron.prototype._saveSection = function(id, data) {
    var self = this;
    var get = function(key) { return self._setting(key); };
    var toast = function(type, message) { self.commandRouter.pushToastMessage(type, 'Vinyltron', message); };

    self._syncVConfFromToml();
    var section = fs.readJsonSync(__dirname + '/settings-page.json').sections.filter(function(s) { return s.id === id; })[0];
    var change = settings.fromPage(section, data, get);
    // Only these are read when the matrix is set up; everything else is applied by a reload.
    var restart = ['rotation', 'hardware_mapping', 'limit_refresh_rate_hz'].some(function(key) {
        return change.fields[key] !== undefined && change.fields[key] !== get(key);
    });

    if (!self._patchConfigToml(change.fields)) {
        toast('error', 'The settings could not be saved.');
        return libQ.resolve();
    }
    [change.fields, change.remember].forEach(function(values) {
        Object.keys(values).forEach(function(key) { self.config.set(key, values[key]); });
    });
    if (id === 'section_idle') self._savePhotoManagerPort(settings.plain(data.photo_manager_port));
    self.logger.info('Vinyltron: saved ' + id + ': ' + JSON.stringify(change.fields));

    return self._service(restart ? 'restart' : 'reload', id + ' save', true).then(function() {
        if (change.problems.length) toast('warning', 'Please check: ' + change.problems.join(', ') + '. The rest was saved.');
        else toast('success', section.label + ': saved');
    }, function() {
        toast('error', 'Saved, but the display did not respond. Restart the plugin.');
    });
};

ControllerVinyltron.prototype._savePhotoManagerPort = function(value) {
    if (value === undefined) return;
    var port = this._validPhotoManagerPort(value);
    if (port === this._photoManagerPort()) return;
    this.config.set('photo_manager_port', port);
    this.logger.info('Vinyltron: restarting photo manager on port ' + port);
    this._stopPhotoManager();
    this._startPhotoManager();
};

// Save screensaver settings — hot via SIGHUP, no restart needed
// Save weather settings — hot via SIGHUP, no restart needed
// Save display settings — hot via SIGHUP, no restart needed
// Scrolling info settings, each brought into range; read(key) gives the raw value
// Save scrolling info settings — hot via SIGHUP, no restart needed
// Clock and temperature settings on the page; the rest of [ambient] is only in config.toml
// Save clock and temperature settings — hot via SIGHUP, no restart needed
// Save hardware settings — requires service restart (rotation changes matrix geometry)
// Toggle display on/off — hot via SIGHUP, no restart needed
ControllerVinyltron.prototype._startPhotoManager = function() {
    var self = this;
    if (self.photoServer) return;

    self.photoManagerError = null;
    self.photoServer = http.createServer(function(req, res) {
        // This runs inside Volumio's own process: a bad request must never throw out of here.
        try {
            self._handlePhotoManagerRequest(req, res);
        } catch (e) {
            self.logger.error('Vinyltron: photo manager request failed: ' + e);
            if (!res.headersSent) self._json(res, 400, {ok: false, error: 'Bad request'});
            else res.end();
        }
    });
    self.photoServer.requestTimeout = REQUEST_TIMEOUT_MS;
    self.photoServer.on('error', function(e) {
        self.logger.error('Vinyltron: photo manager server failed: ' + e);
        self.photoManagerError = e.message || String(e);
        var failedServer = self.photoServer;
        self.photoServer = null;
        try {
            failedServer.close();
        } catch (closeErr) {
            // already not listening after a bind error — nothing to clean up
        }
    });
    var port = self._photoManagerPort();
    self.photoServer.listen(port, PHOTO_MANAGER_HOST, function() {
        self.logger.info('Vinyltron: photo manager listening on port ' + port);
    });
};

ControllerVinyltron.prototype._stopPhotoManager = function() {
    if (!this.photoServer) return;
    try {
        this.photoServer.close();
    } catch (e) {
        this.logger.warn('Vinyltron: photo manager close failed: ' + e);
    }
    this.photoServer = null;
};

ControllerVinyltron.prototype._handlePhotoManagerRequest = function(req, res) {
    var self = this;
    var parsed = new URL(req.url || '/', 'http://localhost');
    var pathname = parsed.pathname || '/';

    // A page on another website can make a browser send a request here. Browsers say which
    // site did it; only pages served by this manager itself may change anything.
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers.origin) {
        // Scheme, host and port must all be the manager's own.
        var theirs = null, own = '';
        try {
            theirs = new URL(req.headers.origin).origin;
            own = new URL('http://' + req.headers.host).origin;
        } catch (e) { /* not a URL */ }
        if (theirs !== own) {
            self._json(res, 403, {ok: false, error: 'Request came from another site'});
            return;
        }
    }

    if (req.method === 'GET' && (pathname === '/' || pathname === '/photos' || pathname === '/photo-manager.html')) {
        self._sendFile(res, path.join(__dirname, 'photo-manager.html'), 'text/html; charset=utf-8');
        return;
    }

    if (req.method === 'GET' && pathname === '/api/images') {
        self._json(res, 200, {ok: true, images: self._idleImages()});
        return;
    }

    if (req.method === 'GET' && pathname.indexOf('/image/') === 0) {
        var imageName = decodeURIComponent(pathname.slice('/image/'.length));
        var imagePath = self._safeIdleImagePath(imageName);
        if (!imagePath) {
            self._json(res, 404, {ok: false, error: 'Image not found'});
            return;
        }
        self._sendFile(res, imagePath, self._imageContentType(imagePath));
        return;
    }

    if (req.method === 'POST' && pathname === '/api/upload') {
        self._uploadTurn(req, res, function(finished) {
            self._readJsonBody(req, res, function(body) {
                self._uploadIdleImage(body, res, finished);
            }, finished, true);
        });
        return;
    }

    if (req.method === 'POST' && pathname === '/api/delete') {
        self._readJsonBody(req, res, function(body) {
            self._deleteIdleImage(body, res);
        });
        return;
    }

    if (req.method === 'POST' && pathname === '/api/select') {
        self._readJsonBody(req, res, function(body) {
            self._selectIdleImage(body, res);
        });
        return;
    }

    if (req.method === 'POST' && pathname === '/api/random') {
        self._readJsonBody(req, res, function() {
            self._setRandomIdleMode(res);
        });
        return;
    }

    // Globe photo book
    if (req.method === 'GET' && pathname === '/api/places') {
        self._photoBook('list', {query: parsed.searchParams.get('q') || '',
            offset: parseInt(parsed.searchParams.get('offset'), 10) || 0,
            album: parsed.searchParams.get('album') || ''}, res);
        return;
    }

    if (req.method === 'GET' && pathname === '/api/places/cities') {
        self._photoBook('cities', {query: parsed.searchParams.get('q') || ''}, res);
        return;
    }

    if (req.method === 'GET' && pathname.indexOf('/places/photo/') === 0) {
        var photoPath = self._safePlacesPhotoPath(pathname.slice('/places/photo/'.length));
        if (!photoPath) {
            self._json(res, 404, {ok: false, error: 'Image not found'});
            return;
        }
        self._sendFile(res, photoPath, self._imageContentType(photoPath));
        return;
    }

    if (req.method === 'POST' && pathname.indexOf('/api/places/') === 0) {
        // Other websites cannot send this content type without the browser asking first.
        if (String(req.headers['content-type'] || '').indexOf('application/json') !== 0) {
            self._json(res, 415, {ok: false, error: 'Expected JSON'});
            return;
        }
        var action = pathname.slice('/api/places/'.length);
        if (action === 'add') {
            self._uploadTurn(req, res, function(finished) {
                self._readJsonBody(req, res, function(body) {
                    self._addToPhotoBook(body, res, finished);
                }, finished, true);
            });
            return;
        }
        if (action === 'update' || action === 'delete' || action === 'show') {
            self._readJsonBody(req, res, function(body) {
                if (action === 'show') {
                    // Reload so the globe changes album straight away.
                    self._photoBook(action, {album: body.album}, res, function() {
                        self._service('reload', 'globe album');
                    });
                } else self._photoBook(action, {id: body.id, changes: body.changes}, res);
            });
            return;
        }
    }

    self._json(res, 404, {ok: false, error: 'Not found'});
};

// The Python helpers read the photo size limit from here, not from the config file.
ControllerVinyltron.prototype._helperEnv = function() {
    return Object.assign({}, process.env, {VINYLTRON_MAX_MEGAPIXELS: String(this._uploadLimits().max_megapixels)});
};

ControllerVinyltron.prototype._photoBook = function(command, request, res, done) {
    var self = this;
    var script = path.join(__dirname, 'vinyltron', 'photo_book.py');
    if (!fs.existsSync(script)) script = path.join(__dirname, '..', 'photo_book.py');
    var child = execFile('/usr/bin/python3', [script, '--config', CONFIG_TOML, command],
        {timeout: CONVERSION_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, env: self._helperEnv()}, function(error, stdout, stderr) {
            if (done) done();
            var reply = null;
            if (!error) {
                try {
                    reply = JSON.parse(stdout);
                } catch (e) {
                    reply = null;
                }
            }
            if (!reply) {
                self.logger.error('Vinyltron: photo book ' + command + ' failed: ' + error + ' ' + stderr);
                self._json(res, 500, {ok: false, error: 'The photo book could not be updated'});
                return;
            }
            if (reply.ok && (reply.place || command === 'delete') && command !== 'show') self._scheduleBookReload();
            self._json(res, reply.ok ? 200 : 400, reply);
        });
    // A helper that exits early must not turn into an unhandled error in Volumio's process.
    child.stdin.on('error', function(e) {
        self.logger.warn('Vinyltron: photo book ' + command + ' did not take its input: ' + e);
    });
    child.stdin.end(JSON.stringify(request));
};

// A running globe only re-reads the book when it restarts, so once edits stop (a batch of
// uploads counts as one) the daemon is asked to reload.
ControllerVinyltron.prototype._scheduleBookReload = function() {
    var self = this;
    if (self._bookReloadTimer) clearTimeout(self._bookReloadTimer);
    self._bookReloadTimer = setTimeout(function() {
        self._bookReloadTimer = null;
        self._service('reload', 'photo book changed');
    }, 8000);
};

// `finished` gives up the upload's turn; it is called on every path once the upload is dealt with.
ControllerVinyltron.prototype._addToPhotoBook = function(body, res, finished) {
    var self = this;
    var filename = this._sanitizeFilename(body.filename || 'photo') || 'photo';
    var buffer = Buffer.from(String(body.data || ''), 'base64');
    if (!buffer.length || buffer.length > this._uploadLimits().maxPhotoBytes) {
        if (!buffer.length) this._json(res, 400, {ok: false, error: 'No image data received'});
        else this._json(res, 413, {ok: false, error: 'Upload is too large'});
        finished();
        return;
    }

    var tmpDir, tmpPath;
    var done = function() {
        if (tmpDir) fs.remove(tmpDir, function() {});
        finished();
    };
    try {
        tmpDir = fs.mkdtempSync('/tmp/vinyltron-upload-');
        tmpPath = path.join(tmpDir, filename);
        fs.writeFileSync(tmpPath, buffer);
        self._photoBook('add', {file: tmpPath, source_name: filename, chosen: body.chosen || null,
            album: body.album || ''}, res, done);
    } catch (e) {
        this.logger.error('Vinyltron: photo book upload failed: ' + e);
        this._json(res, 500, {ok: false, error: 'Could not save upload'});
        done();
    }
};

ControllerVinyltron.prototype._placesFolder = function() {
    try {
        var content = fs.readFileSync(CONFIG_TOML, 'utf8');
        var raw = settings.tomlValue(content, 'globe', 'data_dir');
        var match = raw && /^\s*["']([^"']+)["']/.exec(raw);
        if (match) return match[1];
    } catch (e) {
        this.logger.warn('Vinyltron: could not read the photo book folder: ' + e);
    }
    return DEFAULT_PLACES_FOLDER;
};

ControllerVinyltron.prototype._safePlacesPhotoPath = function(encoded) {
    var filename;
    try {
        filename = this._sanitizeFilename(decodeURIComponent(encoded));
    } catch (e) {
        return null;
    }
    if (!filename || filename.charAt(0) === '.' ||
        IMAGE_EXTENSIONS.indexOf(path.extname(filename).toLowerCase()) === -1) return null;
    var photoPath = path.join(this._placesFolder(), 'photos', filename);
    try {
        // lstat: a link inside the folder must not lead to some other file
        return fs.lstatSync(photoPath).isFile() ? photoPath : null;
    } catch (e) {
        return null;
    }
};

// What a photo upload may cost this player. A Pi 3B has under 1 GB for everything, so the
// defaults are cautious: one photo of up to 24 MB and 24 megapixels converted at a time, and
// a few more allowed to wait their turn.
ControllerVinyltron.prototype._uploadLimits = function() {
    var content = '';
    try {
        content = fs.readFileSync(CONFIG_TOML, 'utf8');
    } catch (e) { /* the defaults apply */ }
    var limits = {};
    Object.keys(UPLOAD_LIMITS).forEach(function(key) {
        var rule = UPLOAD_LIMITS[key];
        var value = parseFloat(settings.tomlValue(content, 'photo_manager', key));
        if (key === 'max_waiting') value = Math.floor(value);
        limits[key] = isNaN(value) ? rule.fallback : Math.min(rule.high, Math.max(rule.low, value));
    });
    // The page sends a photo as base64 text inside JSON: a third larger, plus a little more.
    limits.maxPhotoBytes = Math.floor(limits.max_upload_mb * 1024 * 1024);
    limits.maxRequestBytes = Math.ceil(limits.maxPhotoBytes * 4 / 3) + 16384;
    return limits;
};

// Photos are dealt with one at a time, from reading the upload to the end of its conversion,
// so only one is ever in memory. `job(finished)` runs when it is this one's turn. Until then
// its body is left unread; when too many are already waiting it is turned away.
ControllerVinyltron.prototype._uploadTurn = function(req, res, job) {
    var self = this;
    var queue = self._uploadQueue = self._uploadQueue || [];
    var turn = function() {
        self._uploading = true;
        var over = false;
        var finished = function() {
            if (over) return;
            over = true;
            self._uploading = false;
            var next = queue.shift();
            if (next) next();
        };
        if (req.socket && req.socket.destroyed) return finished();  // gave up while waiting
        try {
            job(finished);
        } catch (e) {
            self.logger.error('Vinyltron: photo upload failed: ' + e);
            if (!res.headersSent) self._json(res, 500, {ok: false, error: 'Could not save upload'});
            finished();
        }
    };
    if (!self._uploading) {
        turn();
    } else if (queue.length >= self._uploadLimits().max_waiting) {
        self._json(res, 503, {ok: false, error: 'The player is busy with other photos. Try again in a moment.'});
        req.resume();  // throw the photo away as it arrives
    } else {
        queue.push(turn);
        res.on('close', function() {  // gave up while waiting: leave the place to another
            var place = queue.indexOf(turn);
            if (place !== -1) queue.splice(place, 1);
        });
    }
};

// `callback(body)` runs once the whole body is in. Otherwise `failed()` runs, once.
ControllerVinyltron.prototype._readJsonBody = function(req, res, callback, failed, isUpload) {
    var self = this;
    var chunks = [];
    var total = 0;
    var settled = false;
    var limit = isUpload ? self._uploadLimits().maxRequestBytes : MAX_PLAIN_REQUEST_BYTES;

    var stalled = null;
    function give_up(code, message) {
        if (settled) return;
        settled = true;
        clearTimeout(stalled);
        chunks = [];
        if (code) self._json(res, code, {ok: false, error: message});
        if (failed) failed();
    }

    if (Number(req.headers['content-length']) > limit) {
        give_up(413, 'Upload is too large');
        req.resume();
        return;
    }

    function watch() {
        clearTimeout(stalled);
        stalled = setTimeout(function() {
            give_up(408, 'The upload stopped part way');
            req.destroy();
        }, self._uploadStallMs || UPLOAD_STALL_MS);
    }
    if (isUpload) watch();

    req.on('data', function(chunk) {
        if (settled) return;
        if (isUpload) watch();
        total += chunk.length;
        if (total > limit) {
            give_up(413, 'Upload is too large');  // and keep discarding, so the answer arrives
            return;
        }
        chunks.push(chunk);
    });
    req.on('end', function() {
        if (settled) return;
        clearTimeout(stalled);
        var body;
        try {
            var text = Buffer.concat(chunks).toString('utf8');
            chunks = [];
            body = text ? JSON.parse(text) : {};
        } catch (e) {
            give_up(400, 'Invalid JSON');
            return;
        }
        settled = true;
        try {
            callback(body);
        } catch (e) {
            self.logger.error('Vinyltron: photo manager request failed: ' + e);
            if (!res.headersSent) self._json(res, 500, {ok: false, error: 'Request failed'});
            if (failed) failed();
        }
    });
    req.on('error', function(e) {
        self.logger.warn('Vinyltron: photo manager request failed: ' + e);
        give_up(0);
    });
    req.on('close', function() {
        if (!req.complete) give_up(0);  // the upload was abandoned part way
    });
};

ControllerVinyltron.prototype._uploadIdleImage = function(body, res, finished) {
    var self = this;
    var filename = self._sanitizeFilename(body.filename || 'photo') || 'photo';
    var buffer = Buffer.from(String(body.data || ''), 'base64');
    if (!buffer.length || buffer.length > self._uploadLimits().maxPhotoBytes) {
        if (!buffer.length) self._json(res, 400, {ok: false, error: 'No image data received'});
        else self._json(res, 413, {ok: false, error: 'Upload is too large'});
        finished();
        return;
    }

    var tmpDir;
    var done = function() {
        if (tmpDir) fs.remove(tmpDir, function() {});
        finished();
    };
    var fail = function(e) {
        self.logger.error('Vinyltron: photo upload failed: ' + e);
        self._json(res, 500, {ok: false, error: 'Could not save upload'});
        done();
    };
    try {
        var folder = self._idleFolder();
        tmpDir = fs.mkdtempSync('/tmp/vinyltron-upload-');
        var tmpPath = path.join(tmpDir, filename);
        fs.ensureDirSync(folder);
        fs.writeFileSync(tmpPath, buffer);
        execFile('/usr/bin/python3', [
            self._photoConverterPath(),
            tmpPath,
            folder,
            '--source-name',
            filename
        ], {timeout: CONVERSION_TIMEOUT_MS, maxBuffer: 1024 * 1024, env: self._helperEnv()}, function(error, stdout, stderr) {
            done();
            if (error) {
                self.logger.error('Vinyltron: photo upload conversion failed: ' + error + ' ' + stderr);
                var tooBig = /megapixels/.test(String(stderr));
                self._json(res, tooBig ? 413 : 500, {ok: false,
                    error: tooBig ? 'This photo has too many pixels for the player' : 'Could not convert image'});
                return;
            }

            try {
                var result = JSON.parse(stdout);
                self._service('reload', 'idle photo upload');
                self._json(res, 200, {ok: true, image: result, images: self._idleImages()});
            } catch (e) {
                self.logger.error('Vinyltron: photo upload returned invalid JSON: ' + stdout);
                self._json(res, 500, {ok: false, error: 'Could not read conversion result'});
            }
        });
    } catch (e) {
        fail(e);
    }
};

ControllerVinyltron.prototype._deleteIdleImage = function(body, res) {
    var filename = this._sanitizeFilename(body.filename || '');
    var imagePath = this._safeIdleImagePath(filename);
    if (!imagePath) {
        this._json(res, 404, {ok: false, error: 'Image not found'});
        return;
    }

    fs.removeSync(imagePath);
    if ((this.config.get('fallback_selected_image') || '') === filename) {
        this.config.set('fallback_selected_image', '');
        this._patchConfigToml({fallback_selected_image: ''});
    }
    this._service('reload', 'idle photo delete');
    this._json(res, 200, {ok: true, images: this._idleImages()});
};

ControllerVinyltron.prototype._selectIdleImage = function(body, res) {
    var filename = this._sanitizeFilename(body.filename || '');
    if (!this._safeIdleImagePath(filename)) {
        this._json(res, 404, {ok: false, error: 'Image not found'});
        return;
    }

    this.config.set('fallback_mode', 'selected');
    this.config.set('fallback_selected_image', filename);
    this._patchConfigToml({fallback_mode: 'selected', fallback_selected_image: filename});
    this._service('reload', 'idle photo select');
    this._json(res, 200, {ok: true, images: this._idleImages()});
};

ControllerVinyltron.prototype._setRandomIdleMode = function(res) {
    this.config.set('fallback_mode', 'random_folder');
    this._patchConfigToml({fallback_mode: 'random_folder'});
    this._service('reload', 'idle random photo mode');
    this._json(res, 200, {ok: true, images: this._idleImages()});
};

ControllerVinyltron.prototype._idleImages = function() {
    var self = this;
    // While another idle mode is on no photo is "selected", so that each can be chosen again.
    var selected = self.config.get('fallback_mode') === 'selected' && self.config.get('fallback_selected_image') || '';
    return self._idleImageOptions(self._idleFolder()).filter(function(option) {
        return option.value;
    }).map(function(option) {
        var imagePath = path.join(self._idleFolder(), option.value);
        var stat = fs.lstatSync(imagePath);
        return {
            name: option.value,
            selected: option.value === selected,
            size: stat.size,
            modified: stat.mtime.toISOString()
        };
    });
};

ControllerVinyltron.prototype._idleFolder = function() {
    return this.config.get('fallback_image_folder') || DEFAULT_IDLE_FOLDER;
};

ControllerVinyltron.prototype._safeIdleImagePath = function(filename) {
    filename = this._sanitizeFilename(filename);
    if (!filename) return null;
    var ext = path.extname(filename).toLowerCase();
    if (IMAGE_EXTENSIONS.indexOf(ext) === -1) return null;
    var imagePath = path.join(this._idleFolder(), filename);
    try {
        // lstat: a link inside the folder must not lead to some other file
        if (!fs.lstatSync(imagePath).isFile()) return null;
    } catch (e) {
        return null;
    }
    return imagePath;
};

ControllerVinyltron.prototype._photoConverterPath = function() {
    var bundled = path.join(__dirname, 'vinyltron', 'photo_upload_convert.py');
    if (fs.existsSync(bundled)) return bundled;
    return path.join(__dirname, '..', 'photo_upload_convert.py');
};

ControllerVinyltron.prototype._sendFile = function(res, filePath, contentType) {
    // O_NOFOLLOW: a file swapped for a link after it was checked is not followed either.
    fs.readFile(filePath, {flag: fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW}, function(error, data) {
        if (error) {
            res.writeHead(404, {'Content-Type': 'application/json'});
            res.end(JSON.stringify({ok: false, error: 'Not found'}));
            return;
        }
        res.writeHead(200, {
            'Content-Type': contentType,
            'Cache-Control': 'no-store'
        });
        res.end(data);
    });
};

ControllerVinyltron.prototype._imageContentType = function(filePath) {
    var ext = path.extname(filePath).toLowerCase();
    if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
    if (ext === '.gif') return 'image/gif';
    if (ext === '.webp') return 'image/webp';
    if (ext === '.bmp') return 'image/bmp';
    return 'image/png';
};

ControllerVinyltron.prototype._json = function(res, status, data) {
    res.writeHead(status, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store'
    });
    res.end(JSON.stringify(data));
};

ControllerVinyltron.prototype._photoManagerHostLabel = function() {
    // Use this device's own mDNS name; Volumio's hostname is not always "volumio".
    var name = '';
    try {
        name = String(os.hostname() || '').split('.')[0].trim();
    } catch (e) {}
    if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(name)) return 'volumio.local';
    return name + '.local';
};

ControllerVinyltron.prototype._photoManagerUrl = function() {
    return 'http://' + this._photoManagerHostLabel() + ':' + this._photoManagerPort() + '/photos';
};

ControllerVinyltron.prototype._photoManagerPort = function() {
    return this._validPhotoManagerPort(this.config.get('photo_manager_port'));
};

ControllerVinyltron.prototype._validPhotoManagerPort = function(value) {
    value = parseInt(value);
    if (isNaN(value) || value < PHOTO_MANAGER_PORT_MIN || value > PHOTO_MANAGER_PORT_MAX) return PHOTO_MANAGER_PORT_DEFAULT;
    return value;
};

// Patch specific keys in config.toml without touching unmanaged values
ControllerVinyltron.prototype._idleImageOptions = function(folder) {
    var options = [];
    try {
        var files = fs.readdirSync(folder).filter(function(name) {
            var ext = path.extname(name).toLowerCase();
            return name[0] !== '.' && IMAGE_EXTENSIONS.indexOf(ext) !== -1 && fs.lstatSync(path.join(folder, name)).isFile();
        }).sort();
        options = files.map(function(name) {
            return {value: name, label: name};
        });
    } catch (e) {
        this.logger.warn('Vinyltron: could not scan idle image folder ' + folder + ': ' + e);
    }

    if (options.length === 0) {
        options.push({value: '', label: 'No image found'});
    }
    return options;
};

ControllerVinyltron.prototype._sanitizeFilename = function(value) {
    if (!value) return '';
    return path.basename(value.toString());
};

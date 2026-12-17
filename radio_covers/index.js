/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright 2026 The Radio Covers contributors
 *
 * Radio Covers for Volumio: the album cover of the song a web radio station plays, instead of
 * the station logo, and the stream title split into artist and title.
 *
 * Volumio shows a web radio stream with the station logo and the stream title ("Artist - Title")
 * as it comes. This plugin sits where Volumio hands the player state to the interfaces
 * (commandRouter.volumioPushState and volumioGetState) and, for web radio only:
 *   - splits the stream title into artist and title, also for stations that send
 *     "Title - ARTIST" (e.g. Qmusic), with the station name as album;
 *   - looks the cover up (iTunes, then Deezer; artist and title only) and shows it once found;
 *   - leaves ads, news, jingles and cue names such as "dynamic_break_1" alone: the station
 *     logo stays.
 * The state machine itself is not changed; stopping the plugin restores both functions.
 */
'use strict';

const libQ = require('kew');
const path = require('path');

// lib/ afresh: Volumio keeps a plugin's index.js loaded until it restarts, but this file loads the
// plugin's logic (lib/core.js and what it uses) again each time the plugin is switched on, so
// switching it off and on after an update is enough
function loadCore() {
	const lib = path.join(__dirname, 'lib') + path.sep;
	for (const file of Object.keys(require.cache)) {
		if (file.startsWith(lib)) { delete require.cache[file]; }
	}
	return require('./lib/core');
}

module.exports = RadioCovers;

function RadioCovers(context) {
	this.context = context;
	this.commandRouter = context.coreCommand;
	this.logger = context.logger;
	this.configManager = context.configManager;
	this.cache = new Map();       // "artist|title" -> cover object, or null when none was found
	this.pending = new Map();     // "artist|title" -> promise of a lookup that runs
	this.stations = new Map();    // stream URL -> station name, as the queue had it
	this.original = null;         // Volumio's own functions while the plugin runs
}

RadioCovers.prototype.onVolumioStart = function () {
	const configFile = this.commandRouter.pluginManager.getConfigurationFile(this.context, 'config.json');
	this.config = new (require('v-conf'))();
	this.config.loadFile(configFile);
	return libQ.resolve();
};

RadioCovers.prototype.getConfigurationFiles = function () {
	return ['config.json'];
};

RadioCovers.prototype.setting = function (key, dflt) {
	const v = this.config ? this.config.get(key) : undefined;
	return v === undefined ? dflt : v;
};

RadioCovers.prototype.onStart = function () {
	const self = this;
	const cr = this.commandRouter;
	// The logic of the files as they are now, and covers looked up again with it
	Object.assign(this, loadCore().methods);
	this.cache.clear();
	this.pending.clear();
	// Each wrapper keeps the functions it wraps, and passes the state on unchanged once it is no
	// longer ours: when another plugin wrapped it and stays, and this plugin is stopped or restarted
	const push = cr.volumioPushState;
	const get = cr.volumioGetState;
	const ours = () => self.active && self.pushWrapper === pushWrapper;
	const pushWrapper = function (state) { return push.call(cr, ours() ? self.transform(state) : state); };
	const getWrapper = function () { const state = get.call(cr); return ours() ? self.transform(state) : state; };
	this.original = { push, get };
	this.pushWrapper = pushWrapper;
	this.getWrapper = getWrapper;
	this.active = true;
	cr.volumioPushState = pushWrapper;
	cr.volumioGetState = getWrapper;
	this.logger.info('[RadioCovers] started');
	return libQ.resolve();
};

RadioCovers.prototype.onStop = function () {
	const cr = this.commandRouter;
	// Back to Volumio's own functions, unless another plugin has wrapped ours meanwhile
	if (this.original) {
		if (cr.volumioPushState === this.pushWrapper) { cr.volumioPushState = this.original.push; }
		if (cr.volumioGetState === this.getWrapper) { cr.volumioGetState = this.original.get; }
		if (cr.volumioPushState === Object.getPrototypeOf(cr).volumioPushState) { delete cr.volumioPushState; }
		if (cr.volumioGetState === Object.getPrototypeOf(cr).volumioGetState) { delete cr.volumioGetState; }
	}
	this.active = false;
	this.original = null;
	this.logger.info('[RadioCovers] stopped');
	return libQ.resolve();
};

RadioCovers.prototype.onRestart = function () {};

// Settings ------------------------------------------------------------------------------------

RadioCovers.prototype.getUIConfig = function () {
	const self = this;
	const defer = libQ.defer();
	const lang = this.commandRouter.sharedVars.get('language_code');
	this.commandRouter.i18nJson(__dirname + '/i18n/strings_' + lang + '.json', __dirname + '/i18n/strings_en.json', __dirname + '/UIConfig.json')
		.then(function (uiconf) {
			uiconf.sections[0].content[0].value = self.setting('covers', true);
			uiconf.sections[0].content[1].value = self.setting('split_title', true);
			const place = self.setting('station_place', 'below');
			const sel = uiconf.sections[0].content[2];
			sel.value = sel.options.find((o) => o.value === place) || sel.options[0];
			defer.resolve(uiconf);
		})
		.fail(function (e) { defer.reject(e); });
	return defer.promise;
};

RadioCovers.prototype.saveSettings = function (data) {
	this.config.set('covers', !!data.covers);
	this.config.set('split_title', !!data.split_title);
	const place = data.station_place && typeof data.station_place === 'object' ? data.station_place.value : data.station_place;
	this.config.set('station_place', place === 'split' ? 'split' : 'below');
	this.commandRouter.pushToastMessage('success', 'Extended Cover Finder', 'Settings saved');
	if (this.commandRouter.stateMachine) { this.commandRouter.stateMachine.pushState(); }
	return libQ.resolve();
};

RadioCovers.prototype.clearCache = function () {
	this.cache.clear();
	this.commandRouter.pushToastMessage('success', 'Extended Cover Finder', 'Covers will be looked up again');
	return libQ.resolve();
};

// For the tests
const core = require('./lib/core');
RadioCovers.isWebRadio = core.isWebRadio;
RadioCovers.isCueName = core.isCueName;
RadioCovers.shownNames = core.shownNames;

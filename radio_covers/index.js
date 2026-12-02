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
const { isSong, isAdBreak, splitStreamTitle, cleanForSearch } = require('./lib/meta');
const { lookupCover, norm } = require('./lib/lookup');

// The title during ads, as Volumio itself shows it
const AD_BREAK = 'Ad break';

const CACHE_MAX = 300;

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
	this.original = { push: cr.volumioPushState, get: cr.volumioGetState };
	this.pushWrapper = function (state) { return self.original.push.call(cr, self.transform(state)); };
	this.getWrapper = function () { return self.transform(self.original.get.call(cr)); };
	cr.volumioPushState = this.pushWrapper;
	cr.volumioGetState = this.getWrapper;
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
	this.original = null;
	this.logger.info('[RadioCovers] stopped');
	return libQ.resolve();
};

RadioCovers.prototype.onRestart = function () {};

// Web radio as Volumio's state machine reports it (Webradio section, or a stream added to the queue)
function isWebRadio(state) {
	if (!state || state.volatile) { return false; }
	if (state.service === 'webradio' || state.trackType === 'webradio') { return true; }
	return state.service === 'mpd' && /^https?:\/\//i.test(state.uri || '') && !Number(state.duration);
}

// Artist and title as shown: the stream's words, in the catalogue's order and spelling where they
// are the same words (so a wrong guess of the order is corrected), but never the catalogue's longer
// or shorter names ("Mas Que Nada (feat. The Black Eyed Peas)", "Zoë Livay" for "Zoë Livay & Snelle")
function shownNames(song, found) {
	if (!found) { return { title: song.title, artist: song.artist }; }
	const same = (x, y) => norm(x) === norm(y);
	const near = (x, y) => { const p = norm(x), q = norm(y); return !!p && !!q && (p.includes(q) || q.includes(p)); };
	// The catalogue matched the other order: the guess was wrong
	const swapped = !near(found.artist, song.artist) && near(found.artist, song.title);
	const title = swapped ? song.artist : song.title;
	const artist = swapped ? song.title : song.artist;
	return { title: same(found.title, title) ? found.title : title, artist: same(found.artist, artist) ? found.artist : artist };
}

// A stream title that is a code of the station's automation, not words: "dynamic_break_1", "commercial-in"
function isCueName(raw) {
	const t = String(raw || '').trim();
	return !t || (!t.includes(' ') && (t.includes('_') || (t.includes('-') && t === t.toLowerCase())));
}

// A title that can be the station's name: no "Artist - Title", no cue name, no ad or news word
function looksLikeStation(raw) {
	return !raw.includes(' - ') && !isCueName(raw) && !/^(reclame|reklame|werbung|commercials?|advertisement|ad|news|nieuws|jingle|promo)\b/i.test(raw.trim());
}

// The station's name: the queue item of the stream (Volumio's queue keeps the station's name;
// in consume mode, Volumio's default, it is never replaced). Without consume mode Volumio puts the
// stream title in the queue item, so the name is then remembered from the first state of a stream,
// before the stream title arrives. Otherwise the name the stream sends itself (icy-name, in artist).
RadioCovers.prototype.station = function (state, raw) {
	const uri = String(state.uri || '');
	const queued = this.queueName(uri);
	if (queued && queued !== raw && looksLikeStation(queued)) { return queued; }
	// Only the first state of a stream counts: later titles without " - " are ads or news.
	// When the plugin starts while a song plays, the name stays unknown ('').
	if (uri && !this.stations.has(uri)) {
		if (this.stations.size >= CACHE_MAX) { this.stations.delete(this.stations.keys().next().value); }
		this.stations.set(uri, looksLikeStation(raw) ? raw : '');
	}
	return this.stations.get(uri) || (state.artist && state.artist !== raw ? String(state.artist) : '');
};

// The name of the queue item with this stream URL, if any
RadioCovers.prototype.queueName = function (uri) {
	try {
		const sm = this.commandRouter.stateMachine;
		const q = sm && sm.playQueue && Array.isArray(sm.playQueue.arrayQueue) ? sm.playQueue.arrayQueue : [];
		const item = uri ? q.find((it) => it && it.uri === uri) : null;
		return item && item.name ? String(item.name) : '';
	} catch (e) {
		return '';
	}
};

// A copy of the state with the song's artist, title and cover; anything else unchanged
RadioCovers.prototype.transform = function (state) {
	try {
		if (!isWebRadio(state) || !state.title) { return state; }
		const raw = String(state.title);
		const station = this.station(state, raw);
		const out = Object.assign({}, state);
		if (!isSong(raw, station)) {
			// Not a song: the station logo; the station's name where it always is, and as title
			// "Ad break" (as Volumio itself) during ads and cue names, or what the station sends (news, jingles, ...)
			if (!this.setting('split_title', true) || !station || raw === station) { return out; }
			this.place(out, isAdBreak(raw) ? AD_BREAK : raw, '', station);
			return out;
		}
		const song = splitStreamTitle(raw);
		if (!song) { return state; }
		const key = (cleanForSearch(song.artist) + '|' + cleanForSearch(song.title)).toLowerCase();
		const found = this.cache.get(key);
		if (this.setting('split_title', true)) {
			// The catalogue's spelling and order once found, the stream's until then
			const names = shownNames(song, found);
			this.place(out, names.title, names.artist, station);
		}
		if (found && found.url && this.setting('covers', true)) {
			out.albumart = found.url;
		} else if (!this.cache.has(key) && this.setting('covers', true)) {
			this.find(key, song, raw);
		}
		return out;
	} catch (e) {
		this.logger.error('[RadioCovers] ' + e.message);
		return state;
	}
};

// Title, artist and station where the setting wants them
RadioCovers.prototype.place = function (out, title, artist, station) {
	const line = artist ? title + ' - ' + artist : title;
	switch (this.setting('station_place', 'below')) {
		case 'split':   // title and artist apart, the station as album
			out.title = title;
			out.artist = artist;
			if (station) { out.album = station; }
			break;
		default:        // "Title - Artist", the station on the line below (Volumio's artist line)
			out.title = line;
			out.artist = station;
	}
};

// Look the cover up once per song; when found while the song still plays, push the state again
RadioCovers.prototype.find = function (key, song, raw) {
	if (this.pending.has(key)) { return; }
	const self = this;
	const p = lookupCover(cleanForSearch(song.artist), cleanForSearch(song.title))
		.then(function (hit) {
			self.remember(key, hit);
			self.logger.info('[RadioCovers] ' + (hit ? hit.source + ': "' + hit.artist + ' - ' + hit.title + '" (' + hit.album + ')' : 'no cover for "' + raw + '"'));
			const now = self.original ? self.original.get.call(self.commandRouter) : null;
			if (hit && now && now.title === raw && self.commandRouter.stateMachine) {
				const r = self.commandRouter.stateMachine.pushState();
				if (r && typeof r.fail === 'function') { r.fail(function () {}); }
			}
		})
		.catch(function (e) { self.logger.error('[RadioCovers] lookup: ' + e.message); })
		.then(function () { self.pending.delete(key); });
	this.pending.set(key, p);
};

RadioCovers.prototype.remember = function (key, hit) {
	if (this.cache.size >= CACHE_MAX) { this.cache.delete(this.cache.keys().next().value); }
	this.cache.set(key, hit || null);
};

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
	this.commandRouter.pushToastMessage('success', 'Radio Covers', 'Settings saved');
	if (this.commandRouter.stateMachine) { this.commandRouter.stateMachine.pushState(); }
	return libQ.resolve();
};

RadioCovers.prototype.clearCache = function () {
	this.cache.clear();
	this.commandRouter.pushToastMessage('success', 'Radio Covers', 'Covers will be looked up again');
	return libQ.resolve();
};

// For the tests
RadioCovers.isWebRadio = isWebRadio;
RadioCovers.isCueName = isCueName;
RadioCovers.shownNames = shownNames;

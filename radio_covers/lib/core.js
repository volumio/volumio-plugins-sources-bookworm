/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright 2026 The Radio Covers contributors
 *
 * What the plugin does with Volumio's player state: the station's name, the song's title and
 * artist, the cover lookup. index.js loads this file (and the rest of lib/) afresh each time the
 * plugin is switched on, so after an update switching it off and on is enough: Volumio itself
 * keeps index.js loaded until it restarts.
 */
'use strict';

const { isSong, isAdBreak, splitStreamTitle, cleanForSearch, niceCase, isUpper } = require('./meta');
const { lookupCover, norm } = require('./lookup');

// The title during ads, as Volumio itself shows it
const AD_BREAK = 'Ad break';

const CACHE_MAX = 300;

// Methods of the plugin instance (this = the plugin)
const methods = {};

// Web radio as Volumio's state machine reports it (Webradio section, or a stream added to the queue)
function isWebRadio(state) {
	if (!state || state.volatile) { return false; }
	if (state.service === 'webradio' || state.trackType === 'webradio') { return true; }
	return state.service === 'mpd' && /^https?:\/\//i.test(state.uri || '') && !Number(state.duration);
}

// AirPlay as Volumio reports it (from an iPhone, a Mac, or Music Assistant): artist and title
// arrive apart; Volumio looks a cover up by artist and album, which a radio stream usually lacks
function isAirPlay(state) {
	return !!state && (state.service === 'airplay_emulation' || state.trackType === 'airplay');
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
methods.station = function (state, raw) {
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
methods.queueName = function (uri) {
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
methods.transform = function (state) {
	try {
		if (isAirPlay(state)) { return this.airplay(state); }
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

// AirPlay: the cover of the song by artist and title, and names in capitals tidied
// ("MARTIN GARRIX"); Volumio's own cover stays until one is found, and when none is.
// A sender that split a "Title - ARTIST" radio title the wrong way round (Music Assistant does
// with Qmusic) gives the artist in capitals as title: then the two are swapped, and the lookup
// confirms or corrects the order, as for web radio.
methods.airplay = function (state) {
	const artist = String(state.artist || '').trim();
	const title = String(state.title || '').trim();
	if (!artist || !title || isAdBreak(title) || isAdBreak(artist)) { return state; }
	const swapped = isUpper(title) && !isUpper(artist);
	const song = swapped
		? { artist: niceCase(title), title: artist, guessed: true }
		: { artist: niceCase(artist), title: niceCase(title), guessed: false };
	const key = (cleanForSearch(song.artist) + '|' + cleanForSearch(song.title)).toLowerCase();
	const found = this.cache.get(key);
	const out = Object.assign({}, state);
	if (this.setting('split_title', true)) {
		const names = shownNames(song, found);
		out.title = names.title;
		out.artist = names.artist;
	}
	if (found && found.url && this.setting('covers', true)) {
		out.albumart = found.url;
	} else if (!this.cache.has(key) && this.setting('covers', true)) {
		this.find(key, song, state.title);
	}
	return out;
};

// Title, artist and station where the setting wants them
methods.place = function (out, title, artist, station) {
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
methods.find = function (key, song, raw) {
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

methods.remember = function (key, hit) {
	if (this.cache.size >= CACHE_MAX) { this.cache.delete(this.cache.keys().next().value); }
	this.cache.set(key, hit || null);
};

module.exports = { methods, isWebRadio, isAirPlay, isCueName, shownNames, looksLikeStation };

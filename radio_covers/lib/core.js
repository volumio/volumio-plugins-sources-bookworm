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
const { lookupCover, lookupAlbumCover, norm } = require('./lookup');

// The title during ads, as Volumio itself shows it
const AD_BREAK = 'Ad break';

const CACHE_MAX = 300;

// The order a station sends ("Artist - Title" or the other way round) counts once this many songs
// the catalogue confirmed agree, at least ORDER_SHARE of them
const ORDER_MIN = 3;
const ORDER_SHARE = 0.8;
const ORDERS_MAX = 200;

// iTunes store by Volumio's language (an English Volumio uses the default, US store)
const COUNTRY = { nl: 'NL', de: 'DE', fr: 'FR', es: 'ES', ca: 'ES', it: 'IT', pt: 'PT', sv: 'SE', da: 'DK', no: 'NO', fi: 'FI',
	pl: 'PL', cs: 'CZ', sk: 'SK', hu: 'HU', hr: 'HR', sr: 'RS', lt: 'LT', ru: 'RU', ua: 'UA', tr: 'TR', gr: 'GR',
	ja: 'JP', ko: 'KR', zh: 'CN', zh_TW: 'TW', vi: 'VN', th: 'TH', si: 'LK' };

// What Volumio's albumart service sends when it has no cover
const DEFAULT_ART = '/volumio/app/plugins/miscellanea/albumart/default.jpg';
const LOCAL = 'http://127.0.0.1:3000';

const near = (x, y) => { const p = norm(x), q = norm(y); return !!p && !!q && (p.includes(q) || q.includes(p)); };

// The song the other way round: artist and title swapped, a name in capitals tidied
const swapped = (song) => ({ artist: niceCase(song.title), title: song.artist, guessed: !song.guessed });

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
		this.songChanged(state);
		if (isAirPlay(state)) { return this.airplay(state); }
		if (!isWebRadio(state)) { return this.otherSource(state); }
		if (!state.title) { return state; }
		const raw = String(state.title);
		const station = this.station(state, raw);
		const out = Object.assign({}, state);
		// Not a song: the station logo; the station's name where it always is, and as title
		// "Ad break" (as Volumio itself) during ads and cue names, or what the station sends (news, jingles, ...)
		const notSong = () => {
			if (this.setting('split_title', true) && station && raw !== station) { this.place(out, isAdBreak(raw) ? AD_BREAK : raw, '', station); }
			return out;
		};
		const sure = isSong(raw, station);
		if (!sure && !isSong(raw, station, true)) { return notSong(); }
		const split = splitStreamTitle(raw);
		if (!split) { return sure ? state : notSong(); }
		const orderKey = 'radio:' + (station || state.uri || '');
		const song = this.inOrder(split, orderKey);
		const key = (cleanForSearch(song.artist) + '|' + cleanForSearch(song.title)).toLowerCase();
		const found = this.cache.get(key);
		if (!sure && !(found && found.url)) {
			// A weather, traffic or news word: a song only once the catalogue knows it
			if (!this.cache.has(key) && this.setting('covers', true)) { this.find(key, song, raw, orderKey); }
			return notSong();
		}
		if (this.setting('split_title', true)) {
			// The catalogue's spelling and order once found, the stream's until then
			const names = shownNames(song, found);
			this.place(out, names.title, names.artist, station);
		}
		if (found && found.url && this.setting('covers', true)) {
			out.albumart = found.url;
		} else if (!this.cache.has(key) && this.setting('covers', true)) {
			this.find(key, song, raw, orderKey);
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
	if (isAdBreak(title) || isAdBreak(artist)) { return this.airplayAdBreak(state); }
	if (!artist || !title) { return state; }
	const asSent = { artist: niceCase(artist), title: niceCase(title), guessed: false };
	const orderKey = state.album ? 'airplay:' + String(state.album).trim() : '';
	const song = this.inOrder(isUpper(title) && !isUpper(artist) ? swapped(asSent) : asSent, orderKey);
	const key = (cleanForSearch(song.artist) + '|' + cleanForSearch(song.title)).toLowerCase();
	const found = this.cache.get(key);
	const out = Object.assign({}, state);
	// Both fields as sent: the artist is one of them, which one does not matter for "do they change"
	this.noteAlbumArtist(state.album, isUpper(title) && !isUpper(artist) ? title : artist);
	if (this.setting('split_title', true)) {
		const names = shownNames(song, found);
		const station = String(state.album || '').trim();
		if (station && this.isStationAlbum(station)) {
			// Radio sent over AirPlay (Music Assistant names the station as album): shown as web radio
			this.place(out, names.title, names.artist, station);
			if (this.setting('station_place', 'below') !== 'split') { out.album = ''; }
		} else {
			out.title = names.title;
			out.artist = names.artist;
		}
	}
	if (found && found.url && this.setting('covers', true)) {
		out.albumart = found.url;
	} else if (!this.cache.has(key) && this.setting('covers', true)) {
		this.find(key, song, state.title, orderKey, state.album);
	}
	return out;
};

// Own music files from the library (MPD, not a stream)
function isOwnFile(state) {
	return !!state && !state.volatile && state.service === 'mpd' && !/^https?:\/\//i.test(state.uri || '');
}

// Any other source: own music files, Bluetooth, DLNA/UPnP, ... Only the cover, and only when
// Volumio's own albumart service has none (Volumio looks in the music folder, in the file and
// online by artist and album first): this fills in, it never replaces. Own files are looked up
// by artist and album, so every track of an album gets the same cover; other sources by artist
// and title. Artist, title and album stay as they are.
methods.otherSource = function (state) {
	if (!state || !this.setting('covers', true)) { return state; }
	const artist = String(state.artist || '').trim();
	const title = String(state.title || '').trim();
	const album = String(state.album || '').trim();
	if (!artist || !title || isAdBreak(title)) { return state; }
	// Own files by album; by song when there is no album or the album was not found
	const albumKey = isOwnFile(state) && album ? 'album|' + norm(artist) + '|' + norm(album) : '';
	const songKey = 'other|' + norm(artist) + '|' + norm(title);
	const byAlbum = !!albumKey && this.cache.get(albumKey) !== null;
	const key = byAlbum ? albumKey : songKey;
	const found = this.cache.get(key);
	if (found && found.url) { return Object.assign({}, state, { albumart: found.url }); }
	if (!this.checking) { this.checking = new Set(); }
	if (this.cache.has(key) || this.checking.has(key) || this.pending.has(key)) { return state; }
	const self = this;
	this.checking.add(key);
	this.volumioHasCover(state.albumart)
		.then(function (has) {
			if (has) { self.remember(key, { url: '' }); return; } // Volumio's own cover: keep it
			if (byAlbum) { self.findAlbum(key, artist, album, title, songKey); } else { self.find(key, { artist, title, guessed: false }, title); }
		})
		.catch(function () { /* leave it */ })
		.then(function () { self.checking.delete(key); });
	return state;
};

// Does this albumart give a real cover? Asks Volumio's own albumart service on this player and
// compares its answer with the default picture it sends when it has none. A source's icon, no
// albumart or the bare /albumart count as none; a service's own address (http) as a cover.
methods.volumioHasCover = async function (albumart) {
	const url = String(albumart || '');
	if (!url || url === '/albumart' || /[?&](sourceicon|icon)=/.test(url)) { return false; }
	if (/^https?:\/\//i.test(url) || !url.startsWith('/albumart')) { return true; }
	const fetchFn = this.fetch || globalThis.fetch;
	const ctrl = new AbortController();
	const timer = setTimeout(() => ctrl.abort(), 5000);
	try {
		const r = await fetchFn(LOCAL + url, { signal: ctrl.signal });
		if (!r.ok) { return false; }
		const body = Buffer.from(await r.arrayBuffer());
		const dflt = this.defaultArt();
		return !(dflt.length && body.equals(dflt));
	} catch (e) {
		return true; // no answer: leave Volumio's cover alone
	} finally {
		clearTimeout(timer);
	}
};

methods.defaultArt = function () {
	if (!this.defaultArtBytes) {
		try {
			this.defaultArtBytes = require('fs').readFileSync(DEFAULT_ART);
		} catch (e) {
			// Then every albumart counts as a cover: own files are left as they are
			this.defaultArtBytes = Buffer.alloc(0);
			this.logger.error('[RadioCovers] Volumio\'s default cover not found (' + DEFAULT_ART + '): own files are not filled in');
		}
	}
	return this.defaultArtBytes;
};

// Look an album's cover up once; when found while one of its tracks plays, push the state again
methods.findAlbum = function (key, artist, album, title, songKey) {
	if (this.pending.has(key)) { return; }
	const self = this;
	const p = lookupAlbumCover(cleanForSearch(artist), album, { country: this.country() })
		.then(function (hit) {
			self.remember(key, hit);
			self.logger.info('[RadioCovers] ' + (hit ? hit.source + ': album "' + hit.artist + ' - ' + hit.album + '"' : 'no cover for album "' + artist + ' - ' + album + '"'));
			if (!hit && songKey) { self.find(songKey, { artist, title, guessed: false }, title); return; }
			const now = self.original ? self.original.get.call(self.commandRouter) : null;
			if (hit && now && now.title === title && self.commandRouter.stateMachine) {
				const r = self.commandRouter.stateMachine.pushState();
				if (r && typeof r.fail === 'function') { r.fail(function () {}); }
			}
		})
		.catch(function (e) { self.logger.error('[RadioCovers] album lookup: ' + e.message); })
		.then(function () { self.pending.delete(key); });
	this.pending.set(key, p);
};

// iTunes store for Volumio's language
methods.country = function () {
	try { return COUNTRY[String(this.commandRouter.sharedVars.get('language_code') || '')]; } catch (e) { return undefined; }
};

// An ad break sent over AirPlay: Music Assistant sends the cue name ("dynamic_break_1") as title
// and keeps the previous song's artist. Shown as for web radio: "Ad break", with the station below
// once the "album" is known to be a station, and no stale artist. Volumio's cover stays.
methods.airplayAdBreak = function (state) {
	if (!this.setting('split_title', true)) { return state; }
	const out = Object.assign({}, state);
	const station = String(state.album || '').trim();
	if (station && this.isStationAlbum(station)) {
		this.place(out, AD_BREAK, '', station);
		if (this.setting('station_place', 'below') !== 'split') { out.album = ''; }
	} else {
		out.title = AD_BREAK;
		out.artist = '';
	}
	return out;
};

// Is this AirPlay "album" a radio station? Music Assistant sends the station's name as album, an
// iPhone the real album. The catalogue tells: when the songs it finds keep coming from other
// albums than the one sent, the "album" is a station. Learned like the order, kept in the settings.
methods.albumStats = function () {
	if (!this.albums) {
		this.albums = new Map();
		try {
			const saved = JSON.parse((this.config && this.config.get('airplay_albums')) || '{}');
			for (const [k, v] of Object.entries(saved)) {
				if (v && Number.isInteger(v.same) && Number.isInteger(v.other)) {
					this.albums.set(k, { same: v.same, other: v.other, artists: Array.isArray(v.artists) ? v.artists.filter((x) => typeof x === 'string').slice(0, 5) : [] });
				}
			}
		} catch (e) { /* none saved yet */ }
	}
	return this.albums;
};

// Two signals: the "album" stays while the artists change (three different artists under it, and
// the catalogue never found a song on it, which a compilation from an iPhone would show), or the
// songs the catalogue finds keep coming from other albums
methods.isStationAlbum = function (album) {
	const a = this.albumStats().get(album);
	if (!a) { return false; }
	if (a.artists.length >= ORDER_MIN && a.same === 0) { return true; }
	const total = a.same + a.other;
	return total >= ORDER_MIN && a.other / total >= ORDER_SHARE;
};

// Each song under an AirPlay "album": remember its artist (up to five different ones)
methods.noteAlbumArtist = function (album, artist) {
	album = String(album || '').trim();
	const who = norm(artist);
	if (!album || !who) { return; }
	const stats = this.albumStats();
	const a = stats.get(album) || { same: 0, other: 0, artists: [] };
	if (a.artists.includes(who) || a.artists.length >= 5) { if (!stats.has(album)) { stats.set(album, a); } return; }
	a.artists.push(who);
	stats.delete(album);
	stats.set(album, a);
	this.saveAlbums();
};

methods.saveAlbums = function () {
	const stats = this.albumStats();
	while (stats.size > ORDERS_MAX) { stats.delete(stats.keys().next().value); }
	try { if (this.config) { this.config.set('airplay_albums', JSON.stringify(Object.fromEntries(stats))); } } catch (e) { /* kept in memory */ }
};

methods.learnAlbum = function (album, hit) {
	album = String(album || '').trim();
	if (!album || !hit.album) { return; }
	const before = this.isStationAlbum(album);
	const stats = this.albumStats();
	const a = stats.get(album) || { same: 0, other: 0, artists: [] };
	if (near(hit.album, album)) { a.same++; } else { a.other++; }
	if (a.same + a.other > 40) { a.same = Math.floor(a.same / 2); a.other = Math.floor(a.other / 2); }
	stats.delete(album);
	stats.set(album, a);
	// As for the order: saved while still being learned or when the verdict changes
	if (before && this.isStationAlbum(album)) { return; }
	this.saveAlbums();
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
methods.find = function (key, song, raw, orderKey, airplayAlbum) {
	if (this.pending.has(key)) { return; }
	const self = this;
	const p = lookupCover(cleanForSearch(song.artist), cleanForSearch(song.title), { country: this.country() })
		.then(function (hit) {
			self.remember(key, hit);
			if (hit) {
				self.learnOrder(orderKey, song, hit);
				if (airplayAlbum !== undefined) { self.learnAlbum(airplayAlbum, hit); }
			}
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

// Per station: how often the catalogue found the song as sent (artist where the station puts the
// artist) and how often the other way round. Kept in the plugin's settings, so it survives restarts.
methods.orderStats = function () {
	if (!this.orders) {
		this.orders = new Map();
		try {
			const saved = JSON.parse((this.config && this.config.get('station_orders')) || '{}');
			for (const [k, v] of Object.entries(saved)) {
				if (v && Number.isInteger(v.asSent) && Number.isInteger(v.reversed)) { this.orders.set(k, { asSent: v.asSent, reversed: v.reversed }); }
			}
		} catch (e) { /* none saved yet */ }
	}
	return this.orders;
};

// 'asSent', 'reversed', or null while the station has too few confirmed songs or mixes both
methods.learnedOrder = function (orderKey) {
	const o = orderKey ? this.orderStats().get(orderKey) : null;
	const total = o ? o.asSent + o.reversed : 0;
	if (total < ORDER_MIN) { return null; }
	if (o.reversed / total >= ORDER_SHARE) { return 'reversed'; }
	if (o.asSent / total >= ORDER_SHARE) { return 'asSent'; }
	return null;
};

// The song in the station's learned order; the guess from capitals until that is known.
// song.guessed says whether its artist and title are the other way round from what was sent.
methods.inOrder = function (song, orderKey) {
	const order = this.learnedOrder(orderKey);
	if ((order === 'reversed' && !song.guessed) || (order === 'asSent' && song.guessed)) { return swapped(song); }
	return song;
};

methods.learnOrder = function (orderKey, song, hit) {
	if (!orderKey) { return; }
	const artistFits = near(hit.artist, song.artist), titleFits = near(hit.artist, song.title);
	if (artistFits === titleFits) { return; } // not telling
	const reversed = artistFits ? song.guessed : !song.guessed;
	const before = this.learnedOrder(orderKey);
	const stats = this.orderStats();
	const o = stats.get(orderKey) || { asSent: 0, reversed: 0 };
	if (reversed) { o.reversed++; } else { o.asSent++; }
	// Recent behaviour counts: halve old counts now and then, so a station that changes is relearned
	if (o.asSent + o.reversed > 40) { o.asSent = Math.floor(o.asSent / 2); o.reversed = Math.floor(o.reversed / 2); }
	stats.delete(orderKey);
	stats.set(orderKey, o);
	while (stats.size > ORDERS_MAX) { stats.delete(stats.keys().next().value); }
	// Saved only while the station is still being learned or when its order changes: once known,
	// the counts go on in memory without writing to the player's SD card or USB stick every song
	const after = this.learnedOrder(orderKey);
	if (after !== null && after === before) { return; }
	try { if (this.config) { this.config.set('station_orders', JSON.stringify(Object.fromEntries(stats))); } } catch (e) { /* kept in memory */ }
};

// A new song: forget the songs for which nothing was found, so each is looked up again when it
// comes by later (the catalogue may have it by then). While a song plays it is looked up only
// once, however often Volumio pushes the state (volume, pause, every screen that opens).
methods.songChanged = function (state) {
	const id = state ? String(state.service || '') + '|' + String(state.title || '') + '|' + String(state.artist || '') : '';
	if (id === this.playingId) { return; }
	this.playingId = id;
	for (const [k, v] of this.cache) {
		if (v === null && !this.pending.has(k)) { this.cache.delete(k); }
	}
};

methods.remember = function (key, hit) {
	if (this.cache.size >= CACHE_MAX) { this.cache.delete(this.cache.keys().next().value); }
	this.cache.set(key, hit || null);
};

module.exports = { methods, isWebRadio, isAirPlay, isOwnFile, isCueName, shownNames, looksLikeStation };

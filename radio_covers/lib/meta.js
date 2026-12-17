/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright 2026 The Radio Covers contributors
 *
 * What a radio stream title says: a song ("Artist - Title", or "Title - ARTIST" as some stations
 * such as Qmusic send it) or something else (ads, news, jingles, cue names of the station's
 * automation). The noise rules follow moOde's Radio Cover+ (is_noise() in radiocover_plus.py),
 * with the cue names, "Commercial" and "spot" as a whole word added.
 */
'use strict';

const WEATHER = ['meteo', 'weather', 'wetter', 'météo', 'previsioni'];
const TRAFFIC = ['traffico', 'traffic', 'verkehr', 'trafic', 'viabilità', 'viabilita'];
const NEWS = ['news', 'notizie', 'nachrichten', 'actualités', 'noticias', 'nieuws'];
const ADS = ['adbreak', 'ad break', 'advert', 'pubblicita', 'pubblicità', 'werbung', 'publicité', 'publicidad', 'reklame', 'reclame', 'commercial'];
const FUNDRAISING = ['fund raising', 'fund raiser', 'pledge drive'];
const PURE_NOISE = ['jingle', 'promo', 'stationid', 'oroscopo', 'bollettino'];
const has = (text, words) => words.some((w) => text.includes(w));

// True when the stream title is a song, not an ad break, news, a jingle or the station name.
// lenient: weather, traffic, news and sport words do not count; the caller asks the catalogue
// instead ("Crowded House - Weather With You", "Mac Miller - Good News", the band Traffic)
function isSong(raw, station, lenient) {
	const t = String(raw || '').trim();
	const ti = t.toLowerCase();
	const st = String(station || '').trim().toLowerCase();
	if (t.length < 3 || /^[-–—\s.]*$/.test(t)) { return false; }
	if (ti === 'ad' || ti.endsWith(' ad') || (st && ti === st)) { return false; }
	// Segments after " - ", so "Good News - Artist" stays a song
	const seg = ti.includes(' - ') ? ti.split(' - ').slice(1).join(' - ').trim() : (ti.startsWith('- ') ? ti.slice(2).trim() : '');
	if (!lenient && seg && (has(seg, WEATHER) || has(seg, TRAFFIC) || has(seg, NEWS) || /\bsport\b/.test(seg))) { return false; }
	if (!lenient && (has(ti, WEATHER) || has(ti, TRAFFIC))) { return false; }
	if (seg && (has(seg, ADS) || /\bspots?\b/.test(seg) || has(seg, FUNDRAISING))) { return false; }
	if (has(ti, ['adbreak', 'ad break', 'advert', 'commercial']) || has(ti, FUNDRAISING)) { return false; }
	if (!ti.includes(' - ') && /^(reclame|reklame|werbung|commercials?( break)?|advertisement)$/.test(ti)) { return false; }
	// The station name in most of the title (60 % of its words)
	const parts = st.split(/\s+/).filter(Boolean);
	if (parts.length && parts.filter((p) => ti.includes(p)).length >= parts.length * 0.6) { return false; }
	// "Artist - 2024"
	if (/^(.+)\s-\s(\d{4})$/.test(t)) { return false; }
	if (ti.includes('~~~') || PURE_NOISE.some((w) => ti.startsWith(w))) { return false; }
	// Cue names: one word with underscores, or in lower case with hyphens ("dynamic_break_1", "commercial-in")
	if (!t.includes(' ') && (t.includes('_') || (t.includes('-') && t === ti))) { return false; }
	// A song needs an artist and a title
	return / [-–] /.test(t);
}

// An ad break: advertising words, or a cue name of the station's automation
// ("dynamic_break_1", "commercial-in", "ADBREAK_END")
function isAdBreak(raw) {
	const t = String(raw || '').trim();
	const ti = t.toLowerCase();
	if (!t.includes(' ') && (t.includes('_') || (t.includes('-') && t === ti))) { return true; }
	if (ti === 'ad' || ti.endsWith(' ad') || has(ti, ['adbreak', 'ad break', 'advert', 'commercial'])) { return true; }
	const seg = ti.includes(' - ') ? ti.split(' - ').slice(1).join(' - ') : ti;
	return has(seg, ADS) || /\bspots?\b/.test(seg);
}

const isUpper = (s) => /[A-Z]{2}/.test(s) && s === s.toUpperCase();

// "ED SHEERAN" -> "Ed Sheeran"; text not in capitals stays as it is
function niceCase(s) {
	if (!isUpper(s)) { return s; }
	return s.toLowerCase().replace(/(^|[\s(&/-])(\p{L})/gu, (m, p, c) => p + c.toUpperCase())
		// Scottish and Irish names: McCartney, O'Connor (not "Mac": Macklemore, Fleetwood Mac)
		.replace(/\b(Mc)(\p{L})/gu, (m, a, c) => a + c.toUpperCase())
		.replace(/\b([OD]')(\p{L})/gu, (m, a, c) => a + c.toUpperCase());
}

// { artist, title, guessed }: guessed when "Title - ARTIST" was assumed (the lookup tries both orders)
function splitStreamTitle(raw) {
	const m = /^(.*?)\s[-–]\s(.*)$/.exec(String(raw || '').trim());
	if (!m) { return null; }
	const a = m[1].trim(), b = m[2].trim();
	if (!a || !b) { return null; }
	const guessed = isUpper(b) && !isUpper(a);
	if (!guessed) { return { artist: a, title: b, guessed }; }
	// Capitals as the station's style for the artist: "ED SHEERAN" -> "Ed Sheeran" (ABBA stays ABBA otherwise)
	return { artist: niceCase(b), title: a, guessed };
}

// For the search: without "(Radio Edit)", "[Live]", "feat. ..."
function cleanForSearch(s) {
	return String(s || '').replace(/\s*[([].*?[)\]]/g, '').replace(/\s+(feat\.?|ft\.?|featuring|met|with)\s.*$/i, '').trim();
}

module.exports = { isSong, isAdBreak, isUpper, niceCase, splitStreamTitle, cleanForSearch };

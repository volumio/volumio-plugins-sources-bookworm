/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright 2026 The Radio Covers contributors
 *
 * The album cover of a song, from the iTunes catalogue and then Deezer (no account or key
 * needed for either). iTunes first: its covers are the labels' full artwork, where Deezer's are
 * sometimes cropped at the sides (e.g. U2's The Joshua Tree). Only artist and title are sent. A result counts only when its artist
 * and title both match the song, in either order, so a wrong guess of the order is corrected
 * and an unrelated album is never shown.
 */
'use strict';

const TIMEOUT_MS = 6000;
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const like = (x, y) => !!x && !!y && (x === y || (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x))));

async function getJson(url, fetchFn) {
	const ctrl = new AbortController();
	const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
	try {
		const r = await fetchFn(url, { signal: ctrl.signal, headers: { 'Accept': 'application/json' } });
		return r.ok ? await r.json() : null;
	} catch (e) {
		return null;
	} finally {
		clearTimeout(timer);
	}
}

// The best result whose artist and title match the song: the given order first, then the
// other way round (the order of a stream title is sometimes a guess)
// The hit carries its rank (0 = the song itself on its own album; higher = a live version, a
// remix, a compilation ...), so the caller can ask another catalogue for something better
function best(results, artist, title) {
	const match = (list, a, t) => {
		const hit = list.find((x) => like(norm(x.artist), norm(a)) && like(norm(x.title), norm(t)));
		return hit ? Object.assign({}, hit, { rank: rank(hit, t, a) }) : null;
	};
	return match(ranked(results, title, artist), artist, title) || match(ranked(results, artist, title), title, artist) || null;
}

async function deezer(artist, title, fetchFn) {
	const q = 'artist:"' + artist + '" track:"' + title + '"';
	const seen = [];
	for (const query of [q, 'artist:"' + title + '" track:"' + artist + '"', artist + ' ' + title]) {
		const j = await getJson('https://api.deezer.com/search?limit=10&q=' + encodeURIComponent(query), fetchFn);
		for (const d of (j && Array.isArray(j.data) ? j.data : [])) {
			if (d.album && (d.album.cover_xl || d.album.cover_big)) {
				seen.push({ artist: d.artist && d.artist.name, title: d.title, album: d.album.title, url: d.album.cover_xl || d.album.cover_big });
			}
		}
		const hit = best(seen, artist, title);
		if (hit) { return Object.assign(hit, { source: 'Deezer' }); }
	}
	return null;
}

// From this rank on, a hit is another recording than the song asked for (see rank())
const OTHER_RECORDING = 3;

// Lower is better: the song itself (not a live version or remix) by the artist alone (not a
// duet or a cover with others), on its own album (not a singles collection, best-of or
// compilation; a plain album before a deluxe edition)
function rank(r, title, artist) {
	let n = 0;
	if (norm(plainTitle(r.title)) !== norm(plainTitle(title))) { n += 4; }
	if (artist && norm(r.artist) !== norm(artist)) { n += 3; }
	if (/\b(singles|best of|greatest|hits|collection|anthology|essentials?|top \d+|live)\b/i.test(r.album || '') || r.compilation) { n += 2; }
	if (/\b(deluxe|anniversary|remaster(ed)?|expanded|edition)\b/i.test(r.album || '')) { n += 1; }
	return n;
}
// Equal ranks: the catalogue's own order (its relevance, i.e. the best-known version)
const ranked = (results, title, artist) => results.map((r, i) => [rank(r, title, artist), i, r]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);

// The title without a featured artist or a neutral version note: "(Full Length Version)",
// "(Edited Version)", "(Single Version)", "(Radio Edit)", "(Remastered 2009)", "- 2011 Remaster".
// Live versions, remixes and acoustic versions stay different songs.
const plainTitle = (t) => withoutFeat(t)
	.replace(/\s*[([]([^)\]]*\b(version|edit|remaster(ed)?|mono|stereo)\b[^)\]]*)[)\]]/ig, (m, inner) => (/\b(live|remix|acoustic|demo|instrumental|mix)\b/i.test(inner) ? m : ''))
	.replace(/\s+-\s+[^-]*\b(remaster(ed)?|version|edit|mono|stereo)\b[^-]*$/i, (m) => (/\b(live|remix|acoustic|demo|instrumental|mix)\b/i.test(m) ? m : ''))
	.trim();

// A title without a featured artist: "Mas Que Nada (feat. The Black Eyed Peas)" -> "Mas Que Nada"
const withoutFeat = (t) => String(t || '').replace(/\s*[([](feat\.?|ft\.?|featuring|with)\s[^)\]]*[)\]]/ig, '').replace(/\s+(feat\.?|ft\.?|featuring)\s.*$/i, '').trim();

async function itunes(artist, title, fetchFn, country) {
	const store = /^[A-Z]{2}$/.test(country || '') ? '&country=' + country : '';
	const j = await getJson('https://itunes.apple.com/search?media=music&entity=song&limit=10' + store + '&term=' + encodeURIComponent(artist + ' ' + title), fetchFn);
	const results = (j && Array.isArray(j.results) ? j.results : []).filter((x) => x.artworkUrl100)
		.map((x) => ({ artist: x.artistName, title: x.trackName, album: x.collectionName, url: x.artworkUrl100.replace(/\/\d+x\d+bb\./, '/1000x1000bb.'),
			compilation: !!x.collectionArtistName && x.collectionArtistName !== x.artistName}));
	const hit = best(results, artist, title);
	return hit ? Object.assign(hit, { source: 'iTunes' }) : null;
}

// { url, artist, title, album, source } or null
async function lookupCover(artist, title, opts) {
	const fetchFn = (opts && opts.fetch) || globalThis.fetch;
	if (!artist || !title || typeof fetchFn !== 'function') { return null; }
	// iTunes first (the labels' full artwork), in the store of the listener's country, where the
	// catalogue of that country's artists is complete (the US store lacks many Dutch songs). When
	// iTunes has only another recording (a live version, a remix, another artist), Deezer may have
	// the song itself. Not for a mere album kind (a deluxe edition, a "collection"): Deezer does not
	// mark compilations, so its answer would not be better there.
	const it = await itunes(artist, title, fetchFn, opts && opts.country);
	if (it && it.rank < OTHER_RECORDING) { return it; }
	const dz = await deezer(artist, title, fetchFn);
	if (!it) { return dz; }
	return dz && dz.rank < it.rank ? dz : it;
}

// The cover of an album (own music files): by artist and album, iTunes first in the listener's
// store, then Deezer. A result counts only when its artist and album both match; an album with
// exactly that name wins over a deluxe edition or a reissue with a longer name.
async function lookupAlbumCover(artist, album, opts) {
	const fetchFn = (opts && opts.fetch) || globalThis.fetch;
	if (!artist || !album || typeof fetchFn !== 'function') { return null; }
	const country = opts && opts.country;
	const store = /^[A-Z]{2}$/.test(country || '') ? '&country=' + country : '';
	const j = await getJson('https://itunes.apple.com/search?media=music&entity=album&limit=10' + store + '&term=' + encodeURIComponent(artist + ' ' + album), fetchFn);
	const fromItunes = (j && Array.isArray(j.results) ? j.results : []).filter((x) => x.artworkUrl100)
		.map((x) => ({ artist: x.artistName, album: x.collectionName, url: x.artworkUrl100.replace(/\/\d+x\d+bb\./, '/1000x1000bb.'), source: 'iTunes' }));
	const hit = bestAlbum(fromItunes, artist, album);
	if (hit) { return hit; }
	const d = await getJson('https://api.deezer.com/search/album?limit=10&q=' + encodeURIComponent('artist:"' + artist + '" album:"' + album + '"'), fetchFn);
	const fromDeezer = (d && Array.isArray(d.data) ? d.data : []).filter((x) => x.cover_xl || x.cover_big)
		.map((x) => ({ artist: x.artist && x.artist.name, album: x.title, url: x.cover_xl || x.cover_big, source: 'Deezer' }));
	return bestAlbum(fromDeezer, artist, album);
}

function bestAlbum(results, artist, album) {
	const na = norm(artist), nb = norm(plainTitle(album));
	const fits = results.filter((x) => like(norm(x.artist), na) && like(norm(plainTitle(x.album)), nb));
	return fits.find((x) => norm(plainTitle(x.album)) === nb) || fits[0] || null;
}

module.exports = { lookupCover, lookupAlbumCover, norm };

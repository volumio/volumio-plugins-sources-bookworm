'use strict';

const test = require('node:test');
const assert = require('node:assert');
const https = require('https');
const { EventEmitter } = require('events');
const { Deezer, normalizeDeezer } = require('../lib/sources/deezer');
const { Discogs, normalizeDiscogs, parsePositions, artistsToString, cleanName } = require('../lib/sources/discogs');
const { Lookup } = require('../lib/lookup');
const { plan } = require('../lib/mbmatch');
const { HttpError } = require('../lib/fsutil');
const { get } = require('../lib/httpget');

const json = (obj) => ({ body: Buffer.from(JSON.stringify(obj)), type: 'application/json' });
const noWait = { wait: async () => {} };

/** A fake network: routes by a piece of the address; records every call. */
function network(routes) {
  const calls = [];
  const httpGet = async (url, options) => {
    calls.push({ url, options });
    for (const [part, answer] of routes) {
      if (url.includes(part)) {
        const value = typeof answer === 'function' ? answer(calls.filter((c) => c.url.includes(part)).length) : answer;
        if (value instanceof Error) throw value;
        return value;
      }
    }
    throw new HttpError(404, 'no route for ' + url);
  };
  return { calls, httpGet };
}

function busy(ms) {
  const e = new HttpError(503, 'busy');
  e.busy = true;
  if (ms !== undefined) e.retryAfterMs = ms;
  return e;
}

// ------------------------------------------------------------------ Deezer

const deezerAlbum = {
  id: 302127, title: 'Discovery', release_date: '2001-03-07', label: 'Daft Life Ltd.', nb_tracks: 3,
  genres: { data: [{ name: 'Electro' }, { name: 'Dance' }, { name: 'Pop' }] }, artist: { name: 'Daft Punk' },
  cover_xl: 'https://cdn-images.dzcdn.net/images/cover/93b5/1000x1000-000000-80-0-0.jpg'
};
const deezerTracks = { total: 3, data: [
  { title: 'One More Time', track_position: 1, disk_number: 1, artist: { name: 'Daft Punk' } },
  { title: 'Aerodynamic', track_position: 2, disk_number: 1, artist: { name: 'Daft Punk' } },
  { title: 'Digital Love', track_position: 3, disk_number: 1, artist: { name: 'Daft Punk' } }
] };

test('Deezer: search builds an advanced query and returns plain rows', async () => {
  const net = network([['/search/album', json({ data: [{ id: 302127, title: 'Discovery', nb_tracks: 14, record_type: 'album', artist: { name: 'Daft Punk' } }], total: 1 })]]);
  const dz = new Deezer({ httpGet: net.httpGet, pacer: noWait, sleep: async () => {} });
  const rows = await dz.searchReleases('Daft "Punk"', 'Discovery');
  assert.deepStrictEqual(rows, [{ id: '302127', title: 'Discovery', artist: 'Daft Punk', date: '', country: '', tracks: 14, label: '', format: 'album' }]);
  const url = decodeURIComponent(net.calls[0].url);
  assert.match(url, /^https:\/\/api\.deezer\.com\/search\/album\?q=artist:"Daft  Punk" album:"Discovery"&limit=15$/);
  assert.deepStrictEqual(net.calls[0].options.allowHosts, ['deezer.com']);
  await assert.rejects(dz.searchReleases('', ''), { status: 400 });
});

test('Deezer: the release is the album plus its pages of tracks, in the common format', async () => {
  const page2 = { total: 150, data: Array.from({ length: 50 }, (_, i) => ({ title: 'T' + (i + 101), track_position: i + 101, disk_number: 2, artist: { name: 'Daft Punk' } })) };
  const page1 = { total: 150, data: Array.from({ length: 100 }, (_, i) => ({ title: 'T' + (i + 1), track_position: i + 1, disk_number: 1, artist: { name: 'Daft Punk' } })) };
  const net = network([['index=100', json(page2)], ['index=0', json(page1)], ['/album/302127', json(Object.assign({}, deezerAlbum, { nb_tracks: 150 }))]]);
  const dz = new Deezer({ httpGet: net.httpGet, pacer: noWait, sleep: async () => {} });
  const release = await dz.getRelease('302127');
  assert.strictEqual(release.tracks.length, 150);
  assert.deepStrictEqual(release.tracks[100], { disc: 2, pos: 101, title: 'T101', artist: 'Daft Punk' });
  assert.deepStrictEqual([release.source, release.id, release.title, release.artist, release.date, release.label], ['deezer', '302127', 'Discovery', 'Daft Punk', '2001-03-07', 'Daft Life Ltd.']);
  assert.deepStrictEqual(release.genres, ['Electro', 'Dance', 'Pop']);
  assert.match(release.coverUrl, /1000x1000/);
  await assert.rejects(dz.getRelease('../../x'), { status: 400 });
  // tracks without positions keep the order of the list
  const plain = normalizeDeezer(deezerAlbum, [{ title: 'A' }, { title: 'B' }]);
  assert.deepStrictEqual(plain.tracks.map((t) => [t.disc, t.pos, t.artist]), [[1, 1, 'Daft Punk'], [1, 2, 'Daft Punk']]);
});

test('Deezer: a quota error inside a normal answer is retried; "no data" is a 404', async () => {
  const sleeps = [];
  const net = network([['/album/1', (n) => (n < 3 ? json({ error: { type: 'Exception', message: 'Quota limit exceeded', code: 4 } }) : json(deezerAlbum))],
    ['/album/1/tracks', json(deezerTracks)], ['/album/2', json({ error: { type: 'DataException', message: 'no data', code: 800 } })]]);
  // "/album/1/tracks" also contains "/album/1": the first route that matches is the one for the album
  const dz = new Deezer({ httpGet: async (url, o) => (url.endsWith('/album/1') ? net.httpGet(url, o) : url.includes('/tracks') ? json(deezerTracks) : net.httpGet(url, o)), pacer: noWait, sleep: async (ms) => { sleeps.push(ms); } });
  const release = await dz.getRelease('1');
  assert.strictEqual(release.title, 'Discovery');
  assert.strictEqual(sleeps.length, 2, 'it waited twice for the quota to recover');
  await assert.rejects(dz.getRelease('2'), { status: 404 });
});

test('Deezer: the cover must come from a Deezer address', async () => {
  const net = network([['dzcdn.net', { body: Buffer.from('jpegdata'), type: 'image/jpeg' }]]);
  const dz = new Deezer({ httpGet: net.httpGet, pacer: noWait, sleep: async () => {} });
  const cover = await dz.getCover({ coverUrl: deezerAlbum.cover_xl });
  assert.deepStrictEqual(cover, { data: Buffer.from('jpegdata').toString('base64'), mime: 'image/jpeg' });
  assert.deepStrictEqual(net.calls[0].options.allowHosts, ['dzcdn.net', 'deezer.com']);
  assert.strictEqual(await dz.getCover({ coverUrl: '' }), null);
  assert.strictEqual(await new Deezer({ httpGet: async () => ({ body: Buffer.from('x'), type: 'text/html' }), pacer: noWait }).getCover({ coverUrl: deezerAlbum.cover_xl }), null);
});

// ------------------------------------------------------------------ Discogs

test('Discogs positions: plain, sides of a record, discs, and odd forms', () => {
  const pos = (list) => parsePositions(list.map((position) => ({ position }))).map((p) => p.disc + ':' + p.pos);
  assert.deepStrictEqual(pos(['1', '2', '3']), ['1:1', '1:2', '1:3']);
  assert.deepStrictEqual(pos(['A1', 'A2', 'B1', 'B2']), ['1:1', '1:2', '1:3', '1:4'], 'one record: numbers run on across the sides');
  assert.deepStrictEqual(pos(['A', 'B']), ['1:1', '1:2']);
  assert.deepStrictEqual(pos(['A1', 'B1', 'C1', 'D1', 'D2']), ['1:1', '1:2', '2:1', '2:2', '2:3'], 'sides C and D are the second record');
  assert.deepStrictEqual(pos(['1-1', '1-2', '2-1', '2-2']), ['1:1', '1:2', '2:1', '2:2']);
  assert.deepStrictEqual(pos(['CD1-1', 'CD1-2', 'CD2-01']), ['1:1', '1:2', '2:1']);
  assert.deepStrictEqual(pos(['2.05', '2.06']), ['2:5', '2:6']);
  assert.deepStrictEqual(pos(['', '', '']), ['1:1', '1:2', '1:3'], 'no positions: the order of the list');
});

test('Discogs names: disambiguation numbers and join words', () => {
  assert.strictEqual(cleanName('Madonna (2)'), 'Madonna');
  assert.strictEqual(artistsToString([{ name: 'Simon (3)', join: '&' }, { name: 'Garfunkel' }]), 'Simon & Garfunkel');
  assert.strictEqual(artistsToString([{ name: 'A', join: ',' }, { name: 'B' }]), 'A, B');
  assert.strictEqual(artistsToString([{ name: 'Name', anv: 'Alias' }]), 'Alias');
});

const discogsRelease = {
  id: 249504, title: 'Never Gonna Give You Up', artists: [{ name: 'Rick Astley', join: '' }], released: '1987-00-00', year: 1987,
  genres: ['Electronic', 'Pop'], styles: ['Synth-pop'], labels: [{ name: 'RCA' }],
  tracklist: [
    { position: '', type_: 'heading', title: 'Side one' },
    { position: 'A', type_: 'track', title: 'Never Gonna Give You Up' },
    { position: 'B', type_: 'track', title: 'Never Gonna Give You Up (Instrumental)', artists: [{ name: 'Rick Astley (2)' }] }
  ],
  images: [{ type: 'secondary', uri: 'https://i.discogs.com/second.jpeg' }, { type: 'primary', uri: 'https://i.discogs.com/abc/R-249504.jpeg' }]
};

test('Discogs: a release in the common format (headings skipped, clean dates, styles after genres)', () => {
  const r = normalizeDiscogs(discogsRelease);
  assert.deepStrictEqual([r.source, r.id, r.title, r.artist, r.date, r.label], ['discogs', '249504', 'Never Gonna Give You Up', 'Rick Astley', '1987', 'RCA']);
  assert.deepStrictEqual(r.genres, ['Electronic', 'Pop', 'Synth-pop']);
  assert.deepStrictEqual(r.tracks.map((t) => [t.disc, t.pos, t.title, t.artist]), [
    [1, 1, 'Never Gonna Give You Up', 'Rick Astley'], [1, 2, 'Never Gonna Give You Up (Instrumental)', 'Rick Astley']
  ]);
  assert.strictEqual(r.coverUrl, 'https://i.discogs.com/abc/R-249504.jpeg');
  assert.strictEqual(normalizeDiscogs(Object.assign({}, discogsRelease, { released: '1987-07-27' })).date, '1987-07-27');
  assert.strictEqual(normalizeDiscogs(Object.assign({}, discogsRelease, { released: 'garbage' })).date, '1987');
});

test('Discogs: every request carries the token and a User-Agent; without a token nothing is sent', async () => {
  const net = network([
    ['/database/search', json({ results: [
      { id: 249504, title: 'Rick Astley - Never Gonna Give You Up', year: '1987', country: 'UK', label: ['RCA'], format: ['Vinyl', '7"'] },
      { id: 5, title: 'Madonna (2) - Like a Prayer - Remastered', year: '1989', country: 'US', label: [], format: ['CD'] }] })],
    ['/releases/249504', json(discogsRelease)]]);
  const dg = new Discogs({ httpGet: net.httpGet, pacer: noWait, sleep: async () => {}, getUserAgent: () => 'Agent/1 ( me@example.org )', getToken: () => 'abcdefghij0123456789' });
  const rows = await dg.searchReleases('Rick Astley', 'Never Gonna Give You Up');
  assert.deepStrictEqual(rows[0], { id: '249504', title: 'Never Gonna Give You Up', artist: 'Rick Astley', date: '1987', country: 'UK', tracks: 0, label: 'RCA', format: 'Vinyl, 7"' });
  assert.deepStrictEqual([rows[1].artist, rows[1].title], ['Madonna', 'Like a Prayer - Remastered']);
  assert.match(net.calls[0].url, /^https:\/\/api\.discogs\.com\/database\/search\?type=release&per_page=15&artist=Rick%20Astley&release_title=Never%20Gonna%20Give%20You%20Up$/);
  assert.strictEqual(net.calls[0].options.headers.Authorization, 'Discogs token=abcdefghij0123456789');
  assert.strictEqual(net.calls[0].options.userAgent, 'Agent/1 ( me@example.org )');
  assert.deepStrictEqual(net.calls[0].options.allowHosts, ['discogs.com']);
  assert.strictEqual((await dg.getRelease('249504')).title, 'Never Gonna Give You Up');
  await assert.rejects(dg.getRelease('x1'), { status: 400 });

  const none = new Discogs({ httpGet: net.httpGet, pacer: noWait, getToken: () => '' });
  const before = net.calls.length;
  await assert.rejects(none.searchReleases('a', 'b'), { status: 403, message: /needs an access token/ });
  assert.strictEqual(net.calls.length, before, 'no request without a token');
});

test('Discogs: a 429 is retried; the cover is fetched with the token and only from discogs.com', async () => {
  const sleeps = [];
  const net = network([['/releases/1', (n) => (n === 1 ? busy(2000) : json(discogsRelease))], ['discogs.com/abc', { body: Buffer.from('png'), type: 'image/png' }]]);
  const dg = new Discogs({ httpGet: net.httpGet, pacer: noWait, sleep: async (ms) => { sleeps.push(ms); }, getToken: () => 'abcdefghij0123456789' });
  assert.strictEqual((await dg.getRelease('1')).id, '249504');
  assert.ok(sleeps[0] >= 2000 && sleeps[0] < 2400);
  const cover = await dg.getCover({ coverUrl: 'https://i.discogs.com/abc/R-249504.jpeg' });
  assert.strictEqual(cover.mime, 'image/png');
  const call = net.calls.find((c) => c.url.includes('/abc/'));
  assert.strictEqual(call.options.headers.Authorization, 'Discogs token=abcdefghij0123456789');
  assert.deepStrictEqual(call.options.allowHosts, ['discogs.com']);
});

// ------------------------------------------------------------------ the shared download code

function stubHttps(handler) {
  const original = https.get;
  const seen = [];
  https.get = (target, options, cb) => {
    seen.push({ target: target.toString(), headers: options.headers });
    const req = new EventEmitter();
    process.nextTick(() => {
      const res = new EventEmitter();
      res.resume = () => {};
      handler(res, seen.length, target);
      cb(res);
      if (res.statusCode === 200) { res.emit('data', Buffer.from('{}')); res.emit('end'); }
    });
    return req;
  };
  return { seen, restore: () => { https.get = original; } };
}

test('the download code: only https, only allowed hosts, token kept off other hosts after a redirect', async () => {
  await assert.rejects(get('http://api.discogs.com/x', { maxBytes: 10, allowHosts: ['discogs.com'] }), /Only https/);
  await assert.rejects(get('https://evil.example.com/x', { maxBytes: 10, allowHosts: ['discogs.com'], service: 'Discogs' }), /Unexpected address from Discogs/);
  const stub = stubHttps((res, n) => {
    if (n === 1) { res.statusCode = 302; res.headers = { location: 'https://img.discogs.com/pic' }; } // same family, other host
    else if (n === 2) { res.statusCode = 302; res.headers = { location: 'https://evil.example.com/pic' }; }
    else { res.statusCode = 200; res.headers = {}; }
  });
  try {
    await assert.rejects(get('https://api.discogs.com/x', { maxBytes: 10, allowHosts: ['discogs.com'], headers: { Authorization: 'Discogs token=secret' } }), /Unexpected address/);
    assert.strictEqual(stub.seen[0].headers.Authorization, 'Discogs token=secret');
    assert.strictEqual(stub.seen[1].headers.Authorization, undefined, 'the token is not sent to a different host');
    assert.strictEqual(stub.seen.length, 2, 'the redirect to a stranger was never requested');
  } finally {
    stub.restore();
  }
});

test('the download code: 401 and 403 give a message that points at the token', async () => {
  const stub = stubHttps((res) => { res.statusCode = 401; res.headers = {}; });
  try {
    await assert.rejects(get('https://api.discogs.com/x', { maxBytes: 10, allowHosts: ['discogs.com'], service: 'Discogs', tokenHint: true }),
      { status: 502, message: /Discogs refused the request \(status 401\)\. Check the access token in the plugin settings/ });
  } finally {
    stub.restore();
  }
});

// ------------------------------------------------------------------ the registry and the matching

test('Lookup: MusicBrainz always, Deezer unless switched off, Discogs once there is a token', () => {
  let cfg = { useDeezer: true, discogsToken: '' };
  const fake = (id) => ({ id, label: id });
  const lookup = new Lookup({ getConfig: () => cfg, sources: { musicbrainz: fake('musicbrainz'), deezer: fake('deezer'), discogs: fake('discogs') } });
  assert.deepStrictEqual(lookup.list().map((s) => [s.id, s.enabled]), [['musicbrainz', true], ['deezer', true], ['discogs', false]]);
  assert.strictEqual(lookup.get('deezer').id, 'deezer');
  assert.throws(() => lookup.get('discogs'), { status: 403, message: /Discogs is not available: add a discogs token/ });
  assert.throws(() => lookup.get('spotify'), { status: 400 });
  cfg = { useDeezer: false, discogsToken: 'abcdefghij0123456789' };
  assert.deepStrictEqual(lookup.list().map((s) => [s.id, s.enabled]), [['musicbrainz', true], ['deezer', false], ['discogs', true]]);
  assert.throws(() => lookup.get('deezer'), { status: 403 });
});

test('matching works the same for a release from Deezer or Discogs, including several discs', () => {
  const release = {
    source: 'discogs', id: '1', title: 'Live', artist: 'The Band', date: '1999', genres: ['Rock', 'Live', 'Blues'], coverUrl: '',
    tracks: [{ disc: 1, pos: 1, title: 'Intro', artist: 'The Band' }, { disc: 1, pos: 2, title: 'Song Two', artist: 'The Band' },
      { disc: 2, pos: 1, title: 'Encore', artist: 'The Band feat. X' }]
  };
  const files = [
    { path: '/a/1.flac', name: '1.flac', tags: { title: 'encore' } },                                   // by title
    { path: '/a/2.flac', name: '02 something.flac', tags: { discnumber: '1' } },                         // by number and disc
    { path: '/a/3.flac', name: 'unknown.flac', tags: {} }
  ];
  const result = plan(files, release, { genre: true });
  assert.deepStrictEqual(result[0].changes, { title: 'Encore', artist: 'The Band feat. X', album: 'Live', albumartist: 'The Band', date: '1999', tracknumber: '1', discnumber: '2', genre: 'Rock; Live' });
  assert.strictEqual(result[1].changes.title, 'Song Two');
  assert.strictEqual(result[1].changes.discnumber, undefined, 'disc 1 is already right, so it is not touched');
  assert.strictEqual(result[1].changes.tracknumber, '2');
  assert.strictEqual(result[2].matched, false);
});

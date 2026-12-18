'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { TagServer } = require('../lib/server');
const { Journal } = require('../lib/journal');
const { Prefs } = require('../lib/prefs');

const TOKEN = 'SECRETtoken0123456789abcd';

function fakeSource(id, label, release, opts) {
  const o = opts || {};
  return {
    id, label, calls: [],
    searchReleases: async function search(artist, album) { this.calls.push(['search', artist, album]); return [{ id: '42', title: release.title, artist: release.artist, date: release.date, country: '', tracks: release.tracks.length, label: '', format: '' }]; },
    getRelease: async function getRelease(rid) { this.calls.push(['release', rid]); return release; },
    getCover: async function getCover() { if (o.coverError) throw new Error(o.coverError); return o.cover || null; }
  };
}

async function setup(cfg, sources) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'lk-'));
  const root = path.join(base, 'NAS');
  fs.mkdirSync(path.join(root, 'Album'), { recursive: true });
  const files = ['01 a.flac', '02 b.flac'].map((n) => path.join(root, 'Album', n));
  files.forEach((f) => fs.writeFileSync(f, 'x'));
  const written = [];
  const tags = {
    read: async (ps) => ps.map((p) => ({ path: p, editable: true, tags: { title: path.basename(p, '.flac').slice(3) === 'a' ? 'Intro' : 'Song Two' }, info: {} })),
    write: async (items) => { written.push(...items); return items.map((i) => ({ path: i.path, ok: true, before: { title: 'x' }, warnings: [] })); },
    art: async () => null
  };
  const config = Object.assign({ roots: [root], readOnly: false, useDeezer: true, discogsToken: '' }, cfg);
  const server = new TagServer({ getConfig: () => config, tags, journal: new Journal(path.join(base, 'j.json')), prefs: new Prefs(null),
    readMounts: async () => [], lookupSources: sources, logger: { info() {}, warn() {}, error() {} }, webDir: path.join(__dirname, '..', 'web') });
  await server.start(0);
  const port = server.server.address().port;
  const call = (method, url, body) => new Promise((resolve, reject) => {
    const req = http.request({ port, method, path: url, headers: body ? { 'Content-Type': 'application/json', 'X-TagManager': '1' } : {} }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString()), text: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
  return { server, call, files, written, config };
}

const release = (source) => ({
  source, id: '42', title: 'Live', artist: 'The Band', date: '1999', genres: ['Rock', 'Live'], coverUrl: '',
  tracks: [{ disc: 1, pos: 1, title: 'Intro', artist: 'The Band' }, { disc: 1, pos: 2, title: 'Song Two', artist: 'The Band' }]
});

test('the list of sources follows the settings and never contains the token', async (t) => {
  const sources = { musicbrainz: fakeSource('musicbrainz', 'MusicBrainz', release('musicbrainz')), deezer: fakeSource('deezer', 'Deezer', release('deezer')), discogs: fakeSource('discogs', 'Discogs', release('discogs')) };
  const s = await setup({}, sources);
  t.after(() => s.server.stop());
  let list = await s.call('GET', '/api/lookup/sources');
  assert.deepStrictEqual(list.json.sources.map((x) => [x.id, x.enabled]), [['musicbrainz', true], ['deezer', true], ['discogs', false]]);
  s.config.discogsToken = TOKEN;
  s.config.useDeezer = false;
  list = await s.call('GET', '/api/lookup/sources');
  assert.deepStrictEqual(list.json.sources.map((x) => [x.id, x.enabled]), [['musicbrainz', true], ['deezer', false], ['discogs', true]]);
  for (const url of ['/api/lookup/sources', '/api/config', '/api/theme', '/api/rw', '/api/prefs']) {
    assert.ok(!(await s.call('GET', url)).text.includes(TOKEN), url + ' must not show the token');
  }
});

test('searching a chosen source; unknown, switched-off and tokenless sources are refused', async (t) => {
  const sources = { musicbrainz: fakeSource('musicbrainz', 'MusicBrainz', release('musicbrainz')), deezer: fakeSource('deezer', 'Deezer', release('deezer')), discogs: fakeSource('discogs', 'Discogs', release('discogs')) };
  const s = await setup({}, sources);
  t.after(() => s.server.stop());
  const q = '&artist=The%20Band&album=Live';
  const dz = await s.call('GET', '/api/lookup/releases?source=deezer' + q);
  assert.strictEqual(dz.status, 200);
  assert.strictEqual(dz.json.source, 'deezer');
  assert.deepStrictEqual(sources.deezer.calls[0], ['search', 'The Band', 'Live']);
  assert.strictEqual(sources.musicbrainz.calls.length, 0);
  assert.strictEqual((await s.call('GET', '/api/lookup/releases?source=musicbrainz' + q)).json.source, 'musicbrainz');
  assert.strictEqual((await s.call('GET', '/api/lookup/releases?' + q)).json.source, 'musicbrainz', 'no source means MusicBrainz');
  assert.strictEqual((await s.call('GET', '/api/mb/releases?source=deezer' + q)).json.source, 'musicbrainz', 'the old route is MusicBrainz only');
  const noToken = await s.call('GET', '/api/lookup/releases?source=discogs' + q);
  assert.strictEqual(noToken.status, 403);
  assert.match(noToken.json.error, /Discogs is not available: add a discogs token/i);
  assert.strictEqual(sources.discogs.calls.length, 0);
  assert.strictEqual((await s.call('GET', '/api/lookup/releases?source=spotify' + q)).status, 400);
  s.config.useDeezer = false;
  assert.strictEqual((await s.call('GET', '/api/lookup/releases?source=deezer' + q)).status, 403);
});

test('applying an album from Deezer: preview first, then the tags are written and the cover is set', async (t) => {
  const cover = { data: Buffer.from('img').toString('base64'), mime: 'image/jpeg' };
  const sources = { musicbrainz: fakeSource('musicbrainz', 'MusicBrainz', release('musicbrainz')), deezer: fakeSource('deezer', 'Deezer', release('deezer'), { cover }) };
  const s = await setup({}, sources);
  t.after(() => s.server.stop());
  const body = { source: 'deezer', paths: s.files, releaseId: '42', groups: { genre: true }, cover: true };
  const preview = await s.call('POST', '/api/lookup/apply', Object.assign({ preview: true }, body));
  assert.strictEqual(preview.status, 200);
  assert.strictEqual(preview.json.release.source, 'deezer');
  assert.strictEqual(preview.json.plan[0].changes.album, 'Live');
  assert.strictEqual(preview.json.plan[0].changes.genre, 'Rock; Live');
  assert.strictEqual(s.written.length, 0);
  const done = await s.call('POST', '/api/lookup/apply', body);
  assert.strictEqual(done.status, 200);
  assert.strictEqual(done.json.source, 'deezer');
  assert.strictEqual(done.json.coverMissing, false);
  assert.strictEqual(s.written.length, 2);
  assert.strictEqual(s.written[0].art.mime, 'image/jpeg');
  assert.strictEqual(s.written[1].tags.tracknumber, '2');
});

test('a cover that cannot be fetched does not stop the tags from being written', async (t) => {
  const sources = { musicbrainz: fakeSource('musicbrainz', 'MusicBrainz', release('musicbrainz')),
    deezer: fakeSource('deezer', 'Deezer', release('deezer'), { coverError: 'Deezer is busy right now.' }) };
  const s = await setup({}, sources);
  t.after(() => s.server.stop());
  const done = await s.call('POST', '/api/lookup/apply', { source: 'deezer', paths: s.files, releaseId: '42', cover: true });
  assert.strictEqual(done.status, 200);
  assert.strictEqual(done.json.coverMissing, true);
  assert.match(done.json.coverNote, /busy/);
  assert.strictEqual(s.written.length, 2);
  assert.strictEqual(s.written[0].art, null);
});

test('applying from a source that is off or needs a token is refused and writes nothing', async (t) => {
  const sources = { musicbrainz: fakeSource('musicbrainz', 'MusicBrainz', release('musicbrainz')), discogs: fakeSource('discogs', 'Discogs', release('discogs')) };
  const s = await setup({}, sources);
  t.after(() => s.server.stop());
  const r = await s.call('POST', '/api/lookup/apply', { source: 'discogs', paths: s.files, releaseId: '42' });
  assert.strictEqual(r.status, 403);
  assert.strictEqual(s.written.length, 0);
  // the old MusicBrainz route still works
  const old = await s.call('POST', '/api/mb/apply', { paths: s.files, releaseId: '42', preview: true });
  assert.strictEqual(old.status, 200);
  assert.strictEqual(old.json.release.source, 'musicbrainz');
});

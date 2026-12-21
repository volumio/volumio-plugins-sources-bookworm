'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { MusicBrainz, lucene } = require('../lib/musicbrainz');
const { plan } = require('../lib/mbmatch');
const { TagServer } = require('../lib/server');
const { Journal } = require('../lib/journal');

const ID = '11111111-2222-3333-4444-555555555555';
const release = {
  id: ID, title: 'Greatest Hits', date: '1999-05-01',
  'artist-credit': [{ name: 'The Band', joinphrase: '' }],
  genres: [{ name: 'rock', count: 3 }, { name: 'pop', count: 5 }, { name: 'folk', count: 1 }],
  media: [{ position: 1, tracks: [
    { position: 1, number: '1', title: 'First Song', 'artist-credit': [{ name: 'The Band', joinphrase: '' }] },
    { position: 2, number: '2', title: 'Second Song', 'artist-credit': [{ name: 'The Band', joinphrase: ' feat. ' }, { name: 'Guest' }] },
    { position: 3, number: '3', title: 'Third Song', 'artist-credit': [{ name: 'The Band' }] }
  ] }]
};

test('lucene escapes special characters', () => {
  assert.strictEqual(lucene('AC/DC: "Live" (1)'), '"AC\\/DC\\: \\"Live\\" \\(1\\)"');
});

test('plan matches by title, number, then order', () => {
  const tracks = [
    { path: '/a/x.mp3', name: 'x.mp3', tags: { title: 'second song' } },          // by title
    { path: '/a/03 whatever.mp3', name: '03 whatever.mp3', tags: {} },              // by file name number
    { path: '/a/unknown.mp3', name: 'unknown.mp3', tags: { tracknumber: '9' } }     // no match
  ];
  const result = plan(tracks, release, { genre: true });
  assert.strictEqual(result[0].changes.title, 'Second Song');
  assert.strictEqual(result[0].changes.artist, 'The Band feat. Guest');
  assert.strictEqual(result[0].changes.tracknumber, '2');
  assert.strictEqual(result[0].changes.genre, 'pop; rock');
  assert.strictEqual(result[0].changes.albumartist, 'The Band');
  assert.strictEqual(result[1].changes.title, 'Third Song');
  assert.strictEqual(result[2].matched, false);
  assert.deepStrictEqual(result[2].changes, {});
});

test('search and cover use the injected network', async () => {
  const urls = [];
  const mb = new MusicBrainz({
    fetchJson: async (url) => {
      urls.push(url);
      return { releases: [{ id: ID, title: 'Greatest Hits', 'artist-credit': [{ name: 'The Band' }], date: '1999', 'track-count': 3, 'label-info': [{ label: { name: 'Label' } }] }] };
    },
    fetchImage: async () => ({ data: Buffer.from('img'), mime: 'image/jpeg' })
  });
  const found = await mb.searchReleases('The Band', 'Greatest Hits');
  assert.strictEqual(found[0].label, 'Label');
  assert.match(urls[0], /release%3A%22Greatest%20Hits%22%20AND%20artist%3A%22The%20Band%22/);
  assert.deepStrictEqual(await mb.getCover(ID), { data: Buffer.from('img').toString('base64'), mime: 'image/jpeg' });
  await assert.rejects(mb.getCover('not-an-id'), { status: 400 });
});

test('POST /api/mb/apply previews and writes', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'mbs-'));
  const root = path.join(base, 'NAS');
  fs.mkdirSync(root);
  ['a.mp3', 'b.mp3'].forEach((n) => fs.writeFileSync(path.join(root, n), 'x'));
  const written = [];
  const tags = {
    read: async (paths) => paths.map((p) => ({ path: p, editable: true, tags: { title: path.basename(p) === 'a.mp3' ? 'First Song' : 'Third Song' }, info: {} })),
    write: async (items) => { written.push(...items); return items.map((i) => ({ path: i.path, ok: true, before: { title: 'old' }, warnings: [] })); },
    art: async () => null
  };
  const mb = new MusicBrainz({ fetchJson: async () => release, fetchImage: async () => ({ data: Buffer.from('img'), mime: 'image/png' }) });
  const server = new TagServer({
    getConfig: () => ({ roots: [root], readOnly: false }), tags, mb,
    journal: new Journal(path.join(base, 'j.json')), logger: { info() {}, warn() {}, error() {} },
    webDir: path.join(__dirname, '..', 'web')
  });
  await server.start(0);
  t.after(() => server.stop());
  const port = server.server.address().port;
  const post = (body) => new Promise((resolve, reject) => {
    const req = http.request({ port, method: 'POST', path: '/api/mb/apply', headers: { 'Content-Type': 'application/json', 'X-TagManager': '1' } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(JSON.parse(Buffer.concat(chunks).toString())));
    });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
  const paths = [path.join(root, 'a.mp3'), path.join(root, 'b.mp3')];

  const preview = await post({ paths, releaseId: ID, preview: true });
  assert.strictEqual(preview.plan[0].changes.album, 'Greatest Hits');
  assert.strictEqual(written.length, 0);

  const done = await post({ paths, releaseId: ID, cover: true });
  assert.strictEqual(done.results.length, 2);
  assert.strictEqual(written[0].tags.tracknumber, '1');
  assert.strictEqual(written[1].tags.tracknumber, '3');
  assert.strictEqual(written[0].art.mime, 'image/png');
});

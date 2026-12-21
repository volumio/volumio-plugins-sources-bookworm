'use strict';

const test = require('node:test');
const assert = require('node:assert');
const b = require('../lib/browse');

test('seg round-trips slashes, quotes, unicode and the empty string', () => {
  for (const v of ['', 'AC/DC', 'He said "hi"', 'Dvořák', '100%', 'a b']) {
    assert.strictEqual(b.unseg(b.seg(v)), v);
    assert.ok(!b.seg(v).includes('/'));
  }
});

test('parseUri reads back every URI the plugin builds', () => {
  assert.deepStrictEqual(b.parseUri(b.uris.root()), { view: 'root' });
  assert.deepStrictEqual(b.parseUri(b.uris.recent()), { view: 'recent' });
  assert.deepStrictEqual(b.parseUri(b.uris.tag('Composer')), { view: 'tag', tag: 'Composer' });
  assert.deepStrictEqual(b.parseUri(b.uris.group('Composer', 'B')), { view: 'group', tag: 'Composer', key: 'B' });
  assert.deepStrictEqual(b.parseUri(b.uris.value('Label', 'Blue Note/EMI')), { view: 'value', tag: 'Label', value: 'Blue Note/EMI' });
  assert.deepStrictEqual(b.parseUri(b.uris.album('', 'Kind of Blue')), { view: 'album', albumArtist: '', album: 'Kind of Blue' });
  assert.deepStrictEqual(b.parseUri(b.uris.track('INTERNAL/a/b.flac')), { view: 'track', file: 'INTERNAL/a/b.flac' });
});

test('parseUri rejects foreign and malformed URIs', () => {
  assert.strictEqual(b.parseUri('albums://x').view, 'unknown');
  assert.strictEqual(b.parseUri(b.ROOT + '/nope').view, 'unknown');
  assert.strictEqual(b.parseUri(b.ROOT + '/value/Label/x%E0%A4%A').view, 'unknown');
});

test('filters escape quotes and backslashes', () => {
  assert.strictEqual(b.valueFilter('Composer', 'A "B" \\ C'), '(Composer == "A \\"B\\" \\\\ C")');
  assert.strictEqual(b.valueFilter('Date', '1959'), '(Date =~ "^1959")');
  assert.strictEqual(b.valueFilter('Date', '1959") OR (x'), '(Date == "1959\\") OR (x")');
});

test('sortKey drops accents and, when asked, leading articles', () => {
  assert.strictEqual(b.sortKey('The Beatles', true), 'beatles');
  assert.strictEqual(b.sortKey('The Beatles', false), 'the beatles');
  assert.strictEqual(b.sortKey('Dvořák', true), 'dvorak');
  assert.strictEqual(b.sortKey('Theodore', true), 'theodore');
});

test('date tags reduce to unique years, newest first, grouped by decade', () => {
  const years = b.normalizeValues('Date', ['1959-08-17', '1959', '1971', 'n/a', '']);
  assert.deepStrictEqual(b.sortValues('Date', years, true), ['1971', '1959']);
  assert.strictEqual(b.groupKey('Date', '1959', true), '1950');
  assert.strictEqual(b.groupLabel('Date', '1950'), '1950s');
});

test('letters group ignoring articles; digits and symbols go under #', () => {
  assert.strictEqual(b.groupKey('Composer', 'The Who', true), 'W');
  assert.strictEqual(b.groupKey('Composer', 'The Who', false), 'T');
  assert.strictEqual(b.groupKey('Composer', '2Pac', true), '#');
});

test('compareSongs orders by disc then track number, numerically', () => {
  const songs = [
    { file: 'c', album: 'A', albumartist: 'X', disc: '1', track: '10/12' },
    { file: 'b', album: 'A', albumartist: 'X', disc: '1', track: '2' },
    { file: 'd', album: 'A', albumartist: 'X', disc: '2', track: '1' },
  ];
  assert.deepStrictEqual(songs.sort(b.compareSongs).map((s) => s.file), ['b', 'c', 'd']);
});

test('queueItem hands MPD the file path; songItem points back at the plugin', () => {
  const song = { file: 'INTERNAL/Jazz/Kind of Blue/01 So What.flac', title: 'So What', artist: 'Miles Davis', album: 'Kind of Blue', duration: '562.4' };
  const q = b.queueItem(song);
  assert.strictEqual(q.service, 'mpd');
  assert.strictEqual(q.uri, song.file);
  assert.strictEqual(q.trackType, 'flac');
  assert.strictEqual(q.duration, 562);
  const s = b.songItem(song);
  assert.strictEqual(s.service, 'metadata_browser');
  assert.ok(s.uri.startsWith(b.ROOT + '/track/'));
  assert.ok(s.albumart.includes(encodeURIComponent('/mnt/INTERNAL/Jazz/Kind of Blue')));
});

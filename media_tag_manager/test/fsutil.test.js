'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fsu = require('../lib/fsutil');
const batch = require('../lib/batch');
const { isAllowedHost } = require('../lib/server');

test('parseRoots normalises, dedupes and drops "/"', () => {
  assert.deepStrictEqual(fsu.parseRoots('/mnt/NAS, /media/ ,/mnt/NAS,/'), ['/mnt/NAS', '/media']);
});

test('resolveSafe blocks traversal and symlink escapes', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-'));
  const root = path.join(base, 'music');
  const outside = path.join(base, 'secret');
  fs.mkdirSync(root);
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(root, 'a.mp3'), 'x');
  fs.symlinkSync(outside, path.join(root, 'link'));
  assert.strictEqual(await fsu.resolveSafe([root], path.join(root, 'a.mp3')), path.join(root, 'a.mp3'));
  await assert.rejects(fsu.resolveSafe([root], root + '/../secret'), { status: 403 });
  await assert.rejects(fsu.resolveSafe([root], path.join(root, 'link')), { status: 403 });
  await assert.rejects(fsu.resolveSafe([root], '/etc/passwd'), { status: 403 });
  await assert.rejects(fsu.resolveSafe([root], path.join(root, 'missing.mp3')), { status: 404 });
});

test('parsePattern extracts tags from file names', () => {
  assert.deepStrictEqual(
    fsu.parsePattern('%tracknumber - %artist - %title', '07 - Some Band - A Song - Live.flac'.replace('07', '07')),
    { tracknumber: '07', artist: 'Some Band', title: 'A Song - Live' }
  );
  assert.strictEqual(fsu.parsePattern('%tracknumber - %title', 'no-match.mp3'), null);
  assert.deepStrictEqual(fsu.parsePattern('%ignore_ - %title', 'x.mp3'), null);
});

test('formatPattern pads numbers, sanitises and reports missing tags', () => {
  assert.strictEqual(fsu.formatPattern('%tracknumber - %title', { tracknumber: '3/12', title: 'AC/DC: Live?' }), '03 - AC_DC_ Live_');
  assert.strictEqual(fsu.formatPattern('%tracknumber - %title', { title: 'x' }), null);
  assert.strictEqual(fsu.formatPattern('%bogus', { title: 'x' }), null);
});

test('sanitizeTags keeps known fields and maps empty to null', () => {
  assert.deepStrictEqual(
    fsu.sanitizeTags({ title: ' Hi\u0000 ', album: '', evil: 'x', artist: 5, genre: null }),
    { title: 'Hi', album: null, genre: null }
  );
});

test('batch.compute applies operations and reports only real changes', () => {
  const tracks = [
    { path: '/a/1.mp3', name: '1.mp3', tags: { title: ' One ', album: 'Old' } },
    { path: '/a/2.mp3', name: '2.mp3', tags: { title: 'Two', album: 'Old' } }
  ];
  const plan = batch.compute(tracks, {
    trim: true, set: { album: 'New' }, autoNumber: { start: 5, total: true },
    replace: { field: 'title', find: 'o', with: '0', regex: false }
  });
  assert.deepStrictEqual(plan[0].changes, { title: 'One'.replace('o', '0'), album: 'New', tracknumber: '5/2' });
  assert.deepStrictEqual(plan[1].changes, { title: 'Tw0', album: 'New', tracknumber: '6/2' });
  assert.throws(() => batch.compute(tracks, { replace: { field: 'title', find: '(', regex: true } }), { status: 400 });
});

test('isAllowedHost rejects public names (DNS rebinding)', () => {
  assert.ok(isAllowedHost('192.168.1.20:6543'));
  assert.ok(isAllowedHost('volumio.local:6543'));
  assert.ok(isAllowedHost('volumio'));
  assert.ok(isAllowedHost('[::1]:6543'));
  assert.ok(!isAllowedHost('evil.example.com'));
  assert.ok(!isAllowedHost(undefined));
});

// ------------------------------------------------------------------ disc and track numbers in file names

test('parsePattern: a disc and a track number written together are split sensibly', () => {
  const p = (pattern, name) => fsu.parsePattern(pattern, name);
  const both = '%discnumber%tracknumber - %artist - %title';
  assert.deepStrictEqual(p(both, '0101 - The Cranberries - I Still Do.flac'), { discnumber: '01', tracknumber: '01', artist: 'The Cranberries', title: 'I Still Do' });
  assert.deepStrictEqual(p(both, '0110 - The Cranberries - I Will Always.flac'), { discnumber: '01', tracknumber: '10', artist: 'The Cranberries', title: 'I Will Always' });
  assert.deepStrictEqual(p(both, '0261 - The Cranberries - Last One.flac'), { discnumber: '02', tracknumber: '61', artist: 'The Cranberries', title: 'Last One' });
  // without a width the track gets the last two digits and the disc the digits before them: 1 to 4 digits
  const two = (name) => { const r = p('%discnumber%tracknumber - %title', name); return r && [r.discnumber, r.tracknumber]; };
  assert.deepStrictEqual([two('12 - x.flac'), two('212 - x.flac'), two('1005 - x.flac'), two('12003 - x.flac'), two('100101 - x.flac')],
    [['1', '2'], ['2', '12'], ['10', '05'], ['120', '03'], ['1001', '01']]);
  assert.strictEqual(two('5 - x.flac'), null, 'one digit cannot be two numbers');
  assert.strictEqual(two('AB - x.flac'), null, 'letters are not a number');
  assert.strictEqual(two('01-07 - x.flac'), null, 'a dash is not part of the run');
});

test('parsePattern: the number of digits can be given', () => {
  const p = (pattern, name) => fsu.parsePattern(pattern, name);
  assert.deepStrictEqual(p('%discnumber:1%tracknumber:3 - %title', '1101 - Song.flac'), { discnumber: '1', tracknumber: '101', title: 'Song' });
  assert.deepStrictEqual(p('%discnumber:2%tracknumber:2 - %title', '0101 - Song.flac'), { discnumber: '01', tracknumber: '01', title: 'Song' });
  assert.deepStrictEqual(p('%discnumber:3%tracknumber:1 - %title', '0105 - Song.flac'), { discnumber: '010', tracknumber: '5', title: 'Song' });
  assert.deepStrictEqual(p('%discnumber:2%tracknumber - %title', '0101 - Song.flac'), { discnumber: '01', tracknumber: '01', title: 'Song' }, 'the other number takes the rest');
  assert.deepStrictEqual(p('%discnumber:2%tracknumber - %title', '01234 - Song.flac'), { discnumber: '01', tracknumber: '234', title: 'Song' });
  assert.strictEqual(p('%discnumber:2%tracknumber:2 - %title', '012 - Song.flac'), null, 'too few digits');
  assert.strictEqual(p('%discnumber:2%tracknumber:2 - %title', '01234 - Song.flac'), null, 'too many digits');
  assert.deepStrictEqual(p('%tracknumber:3 - %title', '007 - Song.flac'), { tracknumber: '007', title: 'Song' }, 'a single number with a width');
  assert.strictEqual(p('%tracknumber:3 - %title', '07 - Song.flac'), null);
  assert.deepStrictEqual(p('%title:2', 'Song.flac'), null, 'a width means nothing for text: it stays part of the pattern');
  assert.deepStrictEqual(p('%title:2', 'Song:2.flac'), { title: 'Song' });
});

test('parsePattern: everything that worked before still works', () => {
  const p = (pattern, name) => fsu.parsePattern(pattern, name);
  assert.deepStrictEqual(p('%tracknumber - %title', '07 - Song.flac'), { tracknumber: '07', title: 'Song' });
  assert.deepStrictEqual(p('%tracknumber - %title', 'A1 - Song.flac'), { tracknumber: 'A1', title: 'Song' }, 'vinyl style numbers');
  assert.deepStrictEqual(p('%discnumber-%tracknumber - %title', '01-07 - Song.flac'), { discnumber: '01', tracknumber: '07', title: 'Song' });
  assert.deepStrictEqual(p('%tracknumber%title', '01Song.flac'), { tracknumber: '01', title: 'Song' }, 'digits, then the title');
  assert.deepStrictEqual(p('%tracknumber. %ignore - %title', '3. Band - Song.flac'), { tracknumber: '3', title: 'Song' });
  assert.deepStrictEqual(p('%artist - %title', 'Some - Band - Song.flac'), { artist: 'Some', title: 'Band - Song' });
  assert.strictEqual(p('%tracknumber - %title', 'nothing.flac'), null);
});

test('formatPattern: numbers get two digits, or the width that is asked for', () => {
  const tags = { discnumber: '1/2', tracknumber: '7', title: 'X' };
  assert.strictEqual(fsu.formatPattern('%discnumber%tracknumber - %title', tags), '0107 - X');
  assert.strictEqual(fsu.formatPattern('%tracknumber:3 - %title', tags), '007 - X');
  assert.strictEqual(fsu.formatPattern('%discnumber:1%tracknumber:3 - %title', tags), '1007 - X');
  assert.strictEqual(fsu.formatPattern('%tracknumber:1 - %title', { tracknumber: '12', title: 'X' }), '12 - X', 'a width never cuts digits off');
  assert.strictEqual(fsu.formatPattern('%discnumber%tracknumber - %title', { tracknumber: '7', title: 'X' }), null, 'no disc number: skipped');
  // and what is written can be read back
  const name = fsu.formatPattern('%discnumber:2%tracknumber:3 - %title', tags);
  assert.deepStrictEqual(fsu.parsePattern('%discnumber:2%tracknumber:3 - %title', name + '.flac'), { discnumber: '01', tracknumber: '007', title: 'X' });
});

test('sanitizeTags: new values are trimmed, values that undo puts back are kept exactly', () => {
  assert.deepStrictEqual(fsu.sanitizeTags({ title: '  Dreams  (live) \u0001', artist: '   ' }), { title: 'Dreams  (live)', artist: null });
  assert.deepStrictEqual(fsu.sanitizeTags({ title: '  Dreams  (live) \u0001', artist: '   ' }, { exact: true }), { title: '  Dreams  (live) ', artist: '   ' });
  assert.deepStrictEqual(fsu.sanitizeTags({ title: '', album: null, genre: 5 }, { exact: true }), { title: null, album: null });
});

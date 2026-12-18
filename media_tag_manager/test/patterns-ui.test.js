'use strict';

// The ready-made patterns and the live example of the page (web/app.js) are checked against the server's own file naming.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const fsu = require('../lib/fsutil');

const source = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
const start = source.indexOf("const DEFAULT_PATTERN = ");
const end = source.indexOf('/**\n * The pattern field with two dropdowns');
assert.ok(start > 0 && end > start, 'the pattern code was found in app.js');
const page = new Function(source.slice(start, end) + '\nreturn { DEFAULT_PATTERN, RENAME_PRESETS, FROM_NAME_PRESETS, PATTERN_TAGS, exampleName };')();

const KNOWN = page.PATTERN_TAGS.map(([key]) => key);

test('every ready-made pattern uses only tags the plugin knows', () => {
  [...page.RENAME_PRESETS, ...page.FROM_NAME_PRESETS].forEach((pattern) => {
    const used = [...pattern.matchAll(/%([a-z]+)/g)].map((m) => m[1]);
    assert.ok(used.length > 0, pattern);
    used.forEach((name) => assert.ok(KNOWN.includes(name), `${pattern}: %${name} is not a tag`));
  });
  assert.strictEqual(new Set(page.RENAME_PRESETS).size, page.RENAME_PRESETS.length);
  assert.strictEqual(new Set(page.FROM_NAME_PRESETS).size, page.FROM_NAME_PRESETS.length);
});

test('the default pattern is the first ready-made one, and every tag of the dropdown is one the server fills in', () => {
  assert.strictEqual(page.DEFAULT_PATTERN, page.RENAME_PRESETS[0]);
  assert.strictEqual(page.DEFAULT_PATTERN, page.FROM_NAME_PRESETS[0]);
  assert.deepStrictEqual(KNOWN.slice().sort(), ['album', 'albumartist', 'artist', 'comment', 'composer', 'date', 'discnumber', 'genre', 'title', 'tracknumber']);
});

test('the example in the page is the same as the file name the server makes', () => {
  const tagSets = [
    { title: 'Hells Bells', artist: 'AC/DC', album: 'Back in Black', albumartist: 'AC/DC', tracknumber: '3/10', discnumber: '1', date: '1980' },
    { title: 'What is love?', artist: 'Haddaway', album: 'The Album: Part "1"', tracknumber: '12' },
    { title: 'No numbers', artist: 'A' },
    { title: 'Long', artist: 'B', tracknumber: '123/150', discnumber: '12' },
    { title: '  spaced   out  ', artist: 'B', tracknumber: 'x', discnumber: '' },
    {}
  ];
  const patterns = page.RENAME_PRESETS.concat(page.FROM_NAME_PRESETS, ['%title', '%bogus - %title', '%title %title', '  ', '%artist/%title', '%tracknumber:3 - %title', '%discnumber:1%tracknumber:3 %title', '%title:2', '%tracknumber:1']);
  tagSets.forEach((tags) => patterns.forEach((pattern) => {
    assert.strictEqual(page.exampleName(pattern, tags), fsu.formatPattern(pattern, tags), `${pattern} with ${JSON.stringify(tags)}`);
  }));
  assert.strictEqual(page.exampleName('%tracknumber - %title', tagSets[0]), '03 - Hells Bells');
  assert.strictEqual(page.exampleName('%artist - %title', tagSets[0]), 'AC_DC - Hells Bells');
});

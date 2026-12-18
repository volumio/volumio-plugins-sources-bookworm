'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { spawnSync } = require('child_process');

const run = spawnSync('python3', [path.join(__dirname, 'helpers', 'probe_cases.py')], { encoding: 'utf8' });
if (run.status !== 0) throw new Error('probe cases failed: ' + run.stderr);
const found = JSON.parse(run.stdout);

const expect = (name, want) => test('probe: ' + name, () => {
  const got = found[name];
  assert.ok(got, 'no result for ' + name);
  Object.entries(want).forEach(([key, value]) => assert.strictEqual(got[key], value, `${name}: ${key} is ${got[key]}`));
});

// MP3 (ID3)
expect('mp3_v23_utf16_no_cover.mp3', { has_art: 0, id3_version: 'v2.3', latin1_nonascii: 0, id3v1_only: 0 });
expect('mp3_v23_latin1_accent.mp3', { latin1_nonascii: 1, has_art: 0 });
expect('mp3_v23_latin1_ascii.mp3', { latin1_nonascii: 0 });
expect('mp3_v24_cover_and_latin1.mp3', { has_art: 1, id3_version: 'v2.4', latin1_nonascii: 1 });
expect('mp3_v22.mp3', { has_art: 1, id3_version: 'v2.2', latin1_nonascii: 1 });
expect('mp3_v23_unsynchronised.mp3', { has_art: null, id3_version: 'v2.3', latin1_nonascii: 0 });
expect('mp3_truncated_frame.mp3', { id3_version: 'v2.3', latin1_nonascii: 0 });
expect('mp3_v24_extended_header.mp3', { has_art: 1, id3_version: 'v2.4' });
expect('mp3_v23_comment_latin1.mp3', { latin1_nonascii: 1 });
expect('mp3_many_tiny_frames.mp3', { id3_version: 'v2.3', latin1_nonascii: 0 });
expect('mp3_v1_only.mp3', { id3v1_only: 1, id3_version: 'v1', has_art: 0 });
expect('mp3_v2_and_v1.mp3', { id3v1_only: 0, id3_version: 'v2.3' });
expect('mp3_no_tags.mp3', { id3v1_only: 0, id3_version: '', has_art: 0 });
expect('mp3_empty.mp3', { id3v1_only: 0, has_art: 0 });
// FLAC
expect('flac_no_picture.flac', { has_art: 0 });
expect('flac_picture.flac', { has_art: 1 });
expect('flac_picture_after_comments.flac', { has_art: 1 });
expect('flac_blocks_without_picture.flac', { has_art: 0 });
expect('flac_not_flac.flac', { has_art: null });
// MP4
expect('m4a_cover.m4a', { has_art: 1 });
expect('m4a_cover_moov_last.m4a', { has_art: 1 });
expect('m4a_no_cover.m4a', { has_art: 0 });
expect('m4a_no_tags.m4a', { has_art: 0 });
// Ogg
expect('ogg_picture.opus', { has_art: 1 });
expect('ogg_picture_lowercase.ogg', { has_art: 1 });
expect('ogg_no_picture.ogg', { has_art: 0 });
// other
expect('wave.wav', { has_art: null, id3_version: '' });
expect('missing.mp3', { has_art: null, id3_version: '' });

test('probe: real files made by ffmpeg (skipped when ffmpeg is not installed)', (t) => {
  if (found.real.skipped) return t.skip('ffmpeg is not installed');
  const r = found.real;
  assert.deepStrictEqual([r['real_v23_no_cover.mp3'].has_art, r['real_v23_no_cover.mp3'].id3_version], [0, 'v2.3']);
  assert.deepStrictEqual([r['real_v24_cover.mp3'].has_art, r['real_v24_cover.mp3'].id3_version], [1, 'v2.4']);
  assert.strictEqual(r['real_no_cover.flac'].has_art, 0);
  assert.strictEqual(r['real_cover.flac'].has_art, 1);
  assert.strictEqual(r['real_no_cover.m4a'].has_art, 0);
  assert.strictEqual(r['real_cover.m4a'].has_art, 1);
  assert.strictEqual(r['real_no_cover.opus'].has_art, 0);
});

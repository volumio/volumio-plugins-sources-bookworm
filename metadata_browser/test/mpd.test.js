'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { MpdClient, buildCommand, parsePairs, parseSongs } = require('../lib/mpd');
const { fakeMpd } = require('./helpers');

test('buildCommand quotes arguments and strips line breaks', () => {
  assert.strictEqual(buildCommand('list', ['Composer']), 'list "Composer"');
  assert.strictEqual(buildCommand('find', ['(a == "b")']), 'find "(a == \\"b\\")"');
  assert.ok(!buildCommand('find', ['x\nclear']).includes('\n'));
});

test('parsePairs keeps empty values; parseSongs splits on file lines', () => {
  assert.deepStrictEqual(parsePairs(['Album: ', 'Album: Foo: Bar']), [['Album', ''], ['Album', 'Foo: Bar']]);
  const songs = parseSongs(['file: a.flac', 'Title: A', 'file: b.flac', 'Title: B', 'Title: ignored']);
  assert.strictEqual(songs.length, 2);
  assert.strictEqual(songs[1].title, 'B');
});

test('run returns reply lines and does not leave sockets open', async () => {
  const mpd = await fakeMpd((cmd) => (cmd === 'tagtypes' ? ['tagtype: Artist', 'tagtype: Composer'] : { ack: 'unknown' }));
  const client = new MpdClient({ port: mpd.port });
  assert.deepStrictEqual(await client.run('tagtypes'), ['tagtype: Artist', 'tagtype: Composer']);
  assert.strictEqual(client.sockets.size, 0);
  mpd.close();
});

test('an ACK rejects with the MPD message', async () => {
  const mpd = await fakeMpd(() => ({ ack: 'nope' }));
  const client = new MpdClient({ port: mpd.port });
  await assert.rejects(client.run('list', ['Bogus']), /ACK/);
  mpd.close();
});

test('a silent server times out instead of hanging', async () => {
  const mpd = await fakeMpd(() => 'hang');
  const client = new MpdClient({ port: mpd.port, timeoutMs: 150 });
  await assert.rejects(client.run('stats'), /timeout/);
  mpd.close();
});

test('a refused connection rejects', async () => {
  const client = new MpdClient({ port: 1, timeoutMs: 500 });
  await assert.rejects(client.run('stats'));
});

test('a value with a newline cannot start a second command', async () => {
  const mpd = await fakeMpd(() => []);
  const client = new MpdClient({ port: mpd.port });
  await client.run('find', ['(Artist == "x")\nclear']);
  assert.strictEqual(mpd.received.length, 1);
  mpd.close();
});

test('close() rejects a call in flight and refuses new ones', async () => {
  const mpd = await fakeMpd(() => 'hang');
  const client = new MpdClient({ port: mpd.port, timeoutMs: 5000 });
  const pending = client.run('stats');
  await new Promise((r) => setTimeout(r, 50));
  client.close();
  await assert.rejects(pending);
  await assert.rejects(client.run('stats'), /closed/);
  assert.strictEqual(client.sockets.size, 0);
  mpd.close();
});

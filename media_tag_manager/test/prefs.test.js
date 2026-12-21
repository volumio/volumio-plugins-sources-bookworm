'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { Prefs, sanitizeColumns, sanitizePatterns, sanitizeTools } = require('../lib/prefs');
const { TagServer } = require('../lib/server');
const { Journal } = require('../lib/journal');

test('sanitizeColumns keeps known columns and clamps the width', () => {
  assert.deepStrictEqual(
    sanitizeColumns({ title: 300.4, artist: 5, album: 99999, bogus: 100, genre: 'wide', date: null }),
    { title: 300, artist: 40, album: 1200 }
  );
  assert.deepStrictEqual(sanitizeColumns(undefined), {});
});

test('Prefs survive a restart (a new instance reads the same file) and can be reset', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pf-')), 'sub', 'prefs.json');
  const first = new Prefs(file);
  assert.deepStrictEqual(await first.get(), { columns: {}, patterns: {}, toolsOpen: [], library: {} });
  await first.set({ columns: { title: 321, bogus: 1 } });
  const second = new Prefs(file); // as after a reboot
  assert.deepStrictEqual(await second.get(), { columns: { title: 321 }, patterns: {}, toolsOpen: [], library: {} });
  await second.set({ columns: {}, patterns: {}, toolsOpen: [], library: {} });
  assert.deepStrictEqual(await new Prefs(file).get(), { columns: {}, patterns: {}, toolsOpen: [], library: {} });
  fs.writeFileSync(file, '{ broken');
  assert.deepStrictEqual(await new Prefs(file).get(), { columns: {}, patterns: {}, toolsOpen: [], library: {} });
});

test('the API stores column widths, also in read-only mode', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-'));
  const prefsFile = path.join(base, 'prefs.json');
  const make = () => new TagServer({
    getConfig: () => ({ roots: [base], readOnly: true }), tags: {}, journal: new Journal(path.join(base, 'j.json')),
    logger: { info() {}, warn() {}, error() {} }, webDir: path.join(__dirname, '..', 'web'), prefs: new Prefs(prefsFile)
  });
  const call = (port, method, body) => new Promise((resolve, reject) => {
    const req = http.request({ port, method, path: '/api/prefs', headers: body ? { 'Content-Type': 'application/json', 'X-TagManager': '1' } : {} }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString()) }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });

  let server = make();
  await server.start(0);
  let port = server.server.address().port;
  assert.deepStrictEqual((await call(port, 'GET')).json, { columns: {}, patterns: {}, toolsOpen: [], library: {} });
  assert.deepStrictEqual((await call(port, 'POST', { columns: { title: 400, album: 10 } })).json, { columns: { title: 400, album: 40 }, patterns: {}, toolsOpen: [], library: {} });
  await server.stop();

  server = make(); // restart
  await server.start(0);
  port = server.server.address().port;
  t.after(() => server.stop());
  assert.deepStrictEqual((await call(port, 'GET')).json, { columns: { title: 400, album: 40 }, patterns: {}, toolsOpen: [], library: {} });
});

test('patterns: only known ones, as clean text, empty means the default', () => {
  assert.deepStrictEqual(sanitizePatterns({ rename: '  %tracknumber - %title ', fromFilename: '%artist - %title', bogus: 'x' }), { rename: '%tracknumber - %title', fromFilename: '%artist - %title' });
  assert.deepStrictEqual(sanitizePatterns({ rename: '   ', fromFilename: 5 }), {});
  assert.deepStrictEqual(sanitizePatterns({ rename: '%title\u0000\n%artist' }), { rename: '%title%artist' });
  assert.strictEqual(sanitizePatterns({ rename: 'x'.repeat(500) }).rename.length, 200);
  assert.deepStrictEqual(sanitizePatterns(null), {});
  assert.deepStrictEqual(sanitizePatterns(['rename']), {});
  assert.deepStrictEqual(sanitizeTools(['rename', 'bogus', 'trim', 'rename']), ['trim', 'rename']);
  assert.deepStrictEqual(sanitizeTools('rename'), []);
});

test('patterns and open tool boxes survive a restart, and a change to one thing leaves the rest alone', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pt-')), 'prefs.json');
  const first = new Prefs(file);
  await first.set({ columns: { title: 321 } });
  await first.set({ patterns: { rename: '%albumartist - %album - %tracknumber - %title' } });
  await first.set({ toolsOpen: ['rename', 'fromName'], library: {} });
  const after = await new Prefs(file).get(); // as after a reboot
  assert.deepStrictEqual(after, { columns: { title: 321 }, patterns: { rename: '%albumartist - %album - %tracknumber - %title' }, toolsOpen: ['fromName', 'rename'], library: {} });
  await first.set({ columns: {} }); // resetting the widths keeps the pattern
  assert.strictEqual((await new Prefs(file).get()).patterns.rename, '%albumartist - %album - %tracknumber - %title');
  await first.set({ patterns: {} }); // an empty pattern goes back to the default
  assert.deepStrictEqual((await new Prefs(file).get()).patterns, {});
  // a prefs.json from an earlier version has only the widths
  fs.writeFileSync(file, JSON.stringify({ columns: { artist: 200 } }));
  assert.deepStrictEqual(await new Prefs(file).get(), { columns: { artist: 200 }, patterns: {}, toolsOpen: [], library: {} });
});

test('the API keeps what a request does not mention', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-'));
  const server = new TagServer({
    getConfig: () => ({ roots: [base], readOnly: true }), tags: {}, journal: new Journal(path.join(base, 'j.json')),
    logger: { info() {}, warn() {}, error() {} }, webDir: path.join(__dirname, '..', 'web'), prefs: new Prefs(path.join(base, 'prefs.json'))
  });
  await server.start(0);
  t.after(() => server.stop());
  const port = server.server.address().port;
  const call = (method, body) => new Promise((resolve, reject) => {
    const req = http.request({ port, method, path: '/api/prefs', headers: body ? { 'Content-Type': 'application/json', 'X-TagManager': '1' } : {} }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(JSON.parse(Buffer.concat(chunks).toString())));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
  await call('POST', { columns: { title: 400 } });
  await call('POST', { patterns: { rename: '%title' }, toolsOpen: ['rename', 'nope'], library: {} });
  assert.deepStrictEqual(await call('GET'), { columns: { title: 400 }, patterns: { rename: '%title' }, toolsOpen: ['rename'], library: {} });
  await call('POST', { columns: { artist: 90 } }); // the widths change, the pattern stays
  assert.deepStrictEqual(await call('GET'), { columns: { artist: 90 }, patterns: { rename: '%title' }, toolsOpen: ['rename'], library: {} });
  await call('POST', {}); // an empty request changes nothing
  assert.strictEqual((await call('GET')).patterns.rename, '%title');
});

test('the Library check that was open last is kept, and only valid values', async () => {
  const { sanitizeView } = require('../lib/prefs');
  assert.deepStrictEqual(sanitizeView({ check: 'titles_suspect', params: { reason: 'mojibake', size: '5', match: 'loose', evil: 'x' } }), { check: 'titles_suspect', params: { reason: 'mojibake', size: '5', match: 'loose' } });
  assert.deepStrictEqual(sanitizeView({ check: '../etc', params: {} }), {});
  assert.deepStrictEqual(sanitizeView({ check: 'missing_artist', params: { reason: "x' OR 1=1", size: 5 } }), { check: 'missing_artist', params: {} });
  assert.deepStrictEqual(sanitizeView(null), {});
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pv-')), 'prefs.json');
  const prefs = new Prefs(file);
  await prefs.set({ library: { check: 'albums_typos', params: { match: 'loose' } } });
  await prefs.set({ columns: { title: 300 } });           // another change leaves it alone
  assert.deepStrictEqual((await new Prefs(file).get()).library, { check: 'albums_typos', params: { match: 'loose' } });
});

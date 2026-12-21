'use strict';

const test = require('node:test');
const assert = require('node:assert');
const https = require('https');
const { EventEmitter } = require('events');
const { MusicBrainz, userAgentFor, isValidContact } = require('../lib/musicbrainz');
const { HttpError } = require('../lib/fsutil');
const pkg = require('../package.json');

function busy(retryAfterMs) {
  const err = new HttpError(503, 'MusicBrainz is busy and asked us to wait');
  err.busy = true;
  if (retryAfterMs !== undefined) err.retryAfterMs = retryAfterMs;
  return err;
}

const releaseAnswer = { releases: [{ id: 'r1', title: 'Born to Run', 'artist-credit': [{ name: 'Bruce Springsteen' }] }] };
const body = (obj) => ({ body: Buffer.from(JSON.stringify(obj)), type: 'application/json' });

function client(script, extra) {
  const calls = [];
  const sleeps = [];
  const mb = new MusicBrainz(Object.assign({
    httpGet: async (url, options) => {
      calls.push({ url, options });
      const step = script[Math.min(calls.length - 1, script.length - 1)];
      if (step instanceof Error) throw step;
      return step;
    },
    sleep: async (ms) => { sleeps.push(ms); },
    throttle: async () => {}
  }, extra));
  return { mb, calls, sleeps };
}

test('the User-Agent carries the contact of the user, and falls back for bad input', () => {
  assert.strictEqual(userAgentFor('me@example.org'), `VolumioMediaTagManager/${pkg.version} ( me@example.org )`);
  assert.strictEqual(userAgentFor('https://example.org/me'), `VolumioMediaTagManager/${pkg.version} ( https://example.org/me )`);
  assert.strictEqual(userAgentFor(''), `VolumioMediaTagManager/${pkg.version} ( https://volumio.com )`);
  assert.strictEqual(userAgentFor('x) evil ('), `VolumioMediaTagManager/${pkg.version} ( https://volumio.com )`);
  assert.ok(isValidContact('a.b+c@mail.example.com') && isValidContact('http://example.org'));
  assert.ok(!isValidContact('not a contact') && !isValidContact('ftp://example.org') && !isValidContact('a@b'));
});

test('a busy answer is retried, waiting as long as MusicBrainz says', async () => {
  const { mb, calls, sleeps } = client([busy(3000), busy(), body(releaseAnswer)]);
  const found = await mb.searchReleases('Bruce Springsteen', 'Born to Run');
  assert.strictEqual(found[0].title, 'Born to Run');
  assert.strictEqual(calls.length, 3);
  assert.ok(sleeps[0] >= 3000 && sleeps[0] < 3400, 'first wait follows Retry-After: ' + sleeps[0]);
  assert.ok(sleeps[1] >= 4000 && sleeps[1] < 4400, 'second wait backs off: ' + sleeps[1]);
});

test('it gives up after four tries with a helpful message, and long waits are capped', async () => {
  const { mb, calls, sleeps } = client([busy(120000)]);
  await assert.rejects(mb.searchReleases('a', 'b'), (err) => {
    assert.strictEqual(err.status, 503);
    assert.match(err.message, /busy right now.*limits the requests of all its users.*already tried 4 times.*Wait a minute/s);
    return true;
  });
  assert.strictEqual(calls.length, 4);
  assert.strictEqual(sleeps.length, 3);
  assert.ok(sleeps.every((ms) => ms >= 15000 && ms < 15400), 'capped at 15 s: ' + sleeps);
});

test('other errors are not retried', async () => {
  const { mb, calls } = client([new HttpError(502, 'MusicBrainz answered with status 500')]);
  await assert.rejects(mb.searchReleases('a', 'b'), { status: 502 });
  assert.strictEqual(calls.length, 1);
});

test('the request carries the configured User-Agent and only goes to musicbrainz.org', async () => {
  const { mb, calls } = client([body(releaseAnswer)], { getUserAgent: () => userAgentFor('me@example.org') });
  await mb.searchReleases('a', 'b');
  assert.strictEqual(calls[0].options.userAgent, `VolumioMediaTagManager/${pkg.version} ( me@example.org )`);
  assert.deepStrictEqual(calls[0].options.allowHosts, ['musicbrainz.org']);
  assert.match(calls[0].url, /^https:\/\/musicbrainz\.org\/ws\/2\/release\?/);
});

test('the same search is answered from memory, and never sent twice at once', async () => {
  const { mb, calls } = client([body(releaseAnswer)]);
  const [first, second] = await Promise.all([mb.searchReleases('a', 'b'), mb.searchReleases('a', 'b')]);
  assert.deepStrictEqual(first, second);
  assert.strictEqual(calls.length, 1, 'two clicks at once make one request');
  await mb.searchReleases('a', 'b');
  assert.strictEqual(calls.length, 1, 'a repeat is remembered');
  await mb.searchReleases('a', 'other');
  assert.strictEqual(calls.length, 2, 'a different search is a new request');
});

test('the cover download is retried too and names the Cover Art Archive', async () => {
  const id = '11111111-2222-3333-4444-555555555555';
  const cover = { body: Buffer.from('img'), type: 'image/jpeg' };
  const ok = client([busy(), cover]);
  assert.strictEqual((await ok.mb.getCover(id)).mime, 'image/jpeg');
  assert.strictEqual(ok.calls.length, 2);
  assert.strictEqual(ok.calls[0].options.service, 'Cover Art Archive');
  const never = client([busy(1)]);
  await assert.rejects(never.mb.getCover(id), /Cover Art Archive is busy right now/);
});

test('REAL http code: a 503 with Retry-After is understood (https.get stubbed)', async () => {
  const original = https.get;
  let calls = 0;
  https.get = (target, options, cb) => {
    calls += 1;
    const req = new EventEmitter();
    process.nextTick(() => {
      const res = new EventEmitter();
      res.resume = () => {};
      if (calls === 1) {
        res.statusCode = 503;
        res.headers = { 'retry-after': '7' };
        cb(res);
      } else {
        res.statusCode = 200;
        res.headers = { 'content-type': 'application/json' };
        cb(res);
        res.emit('data', Buffer.from(JSON.stringify(releaseAnswer)));
        res.emit('end');
      }
    });
    return req;
  };
  try {
    const sleeps = [];
    const mb = new MusicBrainz({ sleep: async (ms) => { sleeps.push(ms); }, throttle: async () => {} });
    const found = await mb.searchReleases('a', 'b');
    assert.strictEqual(found[0].id, 'r1');
    assert.strictEqual(calls, 2);
    assert.ok(sleeps[0] >= 7000 && sleeps[0] < 7400, 'waited the 7 seconds MusicBrainz asked for: ' + sleeps[0]);
  } finally {
    https.get = original;
  }
});

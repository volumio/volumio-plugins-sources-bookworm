'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { makeLibrary, py, scan, query, status, pyEval, SCRIPT, env } = require('./helpers/libfixture');

const GOOD = { artist: 'Band', album: 'Album', albumartist: 'Band', date: '1999', genre: 'Rock' };
const names = (result) => result.rows.map((r) => r.name);

// ------------------------------------------------------------------ the heuristics

test('title checks: what is flagged and what is not', () => {
  const cases = [
    // [title, file name, artist, track number]
    ['Hells Bells', '01 Hells Bells.flac', 'AC/DC', '1'],
    ['01 - Hells Bells', '01 Hells Bells.flac', 'AC/DC', '1'],
    ['1. Hells Bells', '01 Hells Bells.flac', 'AC/DC', '1'],
    ['(01) Hells Bells', '01 Hells Bells.flac', 'AC/DC', '1'],
    ['99 Luftballons', '05 99 Luftballons.mp3', 'Nena', '5'],
    ['7 Rings', '03 7 Rings.mp3', 'Ariana', '3'],
    ['1999', '01 1999.mp3', 'Prince', '1'],
    ['Track04', 'Track04.flac', '', '4'],
    ['Untitled 3', 'x.flac', 'A', '3'],
    ['', '01 A.flac', 'A', '1'],
    ['  Song ', '01 Song.flac', 'A', '1'],
    ['Song.mp3', '01 Song.mp3', 'A', '1'],
    ['AC/DC - Hells Bells', '01 Hells Bells.flac', 'AC/DC', '1'],
    ['Hells_Bells', '01 Hells Bells.flac', 'AC/DC', '1'],
    ['www.example.com - Song', '01 Song.flac', 'A', '1'],
    ['Audiotrack5', 'Audiotrack5.flac', 'A', '5'],
    ['Hells Bells', 'Hells Bells.flac', 'A', ''],
    ['SOME LOUD SONG', '01 Some Loud Song.flac', 'A', '1'],
    ['Is This Love', '0101 - Bob Marley & The Wailers - Is This Love.flac', 'Bob Marley', '1'],
    ['Completely Different', '01 Hells Bells.flac', 'A', '1']
  ];
  const result = pyEval('print(json.dumps([[L.title_problems(*c)[0], L.title_problems(*c)[1]] for c in data]))', cases);
  const expected = [
    [[], []], [['has_track_number'], []], [['has_track_number'], []], [['has_track_number'], []],
    [[], []], [[], []], [[], []],
    [['placeholder'], []], [['placeholder'], ['not_in_filename']],
    [['empty'], []], [['spaces'], []], [['has_extension'], ['not_in_filename']],
    [['has_artist_prefix'], ['not_in_filename']], [['underscores'], []],
    [['website'], ['not_in_filename']], [['same_as_filename'], []], [[], []],
    [[], ['all_caps']], [[], []], [[], ['not_in_filename']]
  ];
  cases.forEach((c, i) => assert.deepStrictEqual(result[i], expected[i], JSON.stringify(c)));
});

test('encoding checks: garbled accents, lost accents and the rest', () => {
  const cases = [
    [['CafÃ© del Mar'], {}, '01 Cafe.flac'],
    [['It’s'], {}, '01 Its.flac'],
    [['Itâ€™s'], {}, '01 Its.flac'],
    [['Café del Mar'], {}, '01 Cafe.flac'],
    [['Caf\ufffd'], {}, '01 Cafe.flac'],
    [['a\u0001b'], {}, '01 ab.flac'],
    [['Caf?s'], {}, '01 Cafes.flac'],
    [['What is love?'], {}, '01 What is love.flac'],
    [['Beyonce'], {}, '01 Beyoncé - Halo.mp3'],
    [['Halo'], {}, '01 Beyoncé - Halo.mp3'],
    [['Beyoncé'], {}, '01 Beyoncé - Halo.mp3'],
    [['Song'], { latin1_nonascii: 2 }, '01 Song.mp3'],
    [['Song'], { id3v1_only: 1 }, '01 Song.mp3'],
    [['Привет'], {}, '01 Привет.flac'],
    [['Ð\u009fÑ\u0080Ð¸Ð²ÐµÑ\u0082'], {}, '01 x.flac']
  ];
  const result = pyEval('print(json.dumps([L.encoding_problems(c[0], c[1], c[2]) for c in data]))', cases);
  const expected = [
    ['mojibake'], [], ['mojibake'], [], ['replacement_char'], ['control_chars'], ['question_mark_in_word'], [],
    ['ascii_folded'], [], [], ['latin1_frames'], ['id3v1_only'], [], ['mojibake']
  ];
  cases.forEach((c, i) => assert.deepStrictEqual(result[i], expected[i], JSON.stringify(c)));
});

test('Volumio folder images: the exact, case sensitive names', () => {
  const folder = (names, insensitive) => ({ names, insensitive: !!insensitive });
  const cases = [
    folder([['folder.jpg', 100]]), folder([['Folder.jpg', 100]]), folder([['cover.JPG', 100]]), folder([['Cover.png', 100]]),
    folder([['coverart.jpg', 100]]), folder([['albumart.png', 100]]),
    folder([['COVER.jpg', 100]]), folder([['front.jpg', 100]]), folder([['album.jpg', 100]]), folder([['cover.jpeg', 100]]),
    folder([['folder.jpg', 100], ['coverart.jpg', 200]]),
    folder([['FOLDER.JPG', 100]], true), folder([['Front.jpg', 100]], true), folder([['FOLDER.JPG', 100]], false), folder([])
  ];
  const result = pyEval('print(json.dumps([[x["name"] for x in L.folder_info("/x", [tuple(n) for n in c["names"]], c["insensitive"])[0]] + [L.folder_info("/x", [tuple(n) for n in c["names"]], c["insensitive"])[1]] for c in data]))', cases);
  const chosen = result.map((r) => r[r.length - 1]);
  assert.deepStrictEqual(chosen, ['folder.jpg', 'Folder.jpg', 'cover.JPG', 'Cover.png', 'coverart.jpg', 'albumart.png',
    '', '', '', '', 'coverart.jpg', 'FOLDER.JPG', '', '', '']);
});

// ------------------------------------------------------------------ scanning

function sample() {
  const lib = makeLibrary('libidx-');
  lib.track('Band/(1999) One/01 Hells Bells.flac', Object.assign({ title: 'Hells Bells', tracknumber: '1' }, GOOD));
  lib.track('Band/(1999) One/02 Back in Black.flac', Object.assign({ title: '02 - Back in Black', tracknumber: '2' }, GOOD));
  lib.track('Band/(1999) One/03 Cafe.flac', Object.assign({ title: 'CafÃ© del Mar', tracknumber: '3' }, GOOD));
  lib.track('Band/(1999) One/Track04.flac', Object.assign({ title: 'Track04', tracknumber: '4' }, GOOD, { artist: '' }), { has_art: 0 });
  lib.image('Band/(1999) One/folder.jpg', 1000);
  lib.track('Band/(2001) Two/01 Beyoncé - Halo.mp3', Object.assign({}, GOOD, { title: 'Halo', artist: 'Beyonce', album: 'Two', tracknumber: '1' }), { has_art: 0 });
  lib.track('Band/(2001) Two/02 Old.mp3', Object.assign({}, GOOD, { title: 'Old Song', album: 'Two', tracknumber: '2' }), { id3v1_only: 1, has_art: 0 });
  lib.image('Band/(2001) Two/front.jpg', 500);
  lib.track('Other/song.flac', { title: 'SOME LOUD SONG', artist: 'Someone', album: '', tracknumber: '', date: '' });
  lib.raw('Other/broken.flac', 'BROKEN');
  lib.raw('Other/notes.txt', 'not music');
  lib.track('.hidden/secret.flac', Object.assign({ title: 'Secret' }, GOOD));
  lib.track('@eaDir/junk.flac', Object.assign({ title: 'Junk' }, GOOD));
  return lib;
}

test('a scan reads every music file once and builds the folder list', () => {
  const lib = sample();
  const done = scan(lib);
  assert.strictEqual(done.status, 'finished');
  assert.strictEqual(done.scanned, 8); // hidden and @eaDir folders and the .txt file are left out
  assert.strictEqual(done.changed, 8);
  const s = status(lib);
  assert.strictEqual(s.tracks, 8);
  assert.strictEqual(s.folders, 3);
  assert.strictEqual(s.unreadable, 1);
  assert.strictEqual(s.last_scan.status, 'finished');
});

test('later scans only read what is new, changed or gone', () => {
  const lib = sample();
  scan(lib);
  assert.strictEqual(scan(lib).changed, 0);
  lib.track('Band/(1999) One/01 Hells Bells.flac', Object.assign({ title: 'Hells Bells (live)', tracknumber: '1' }, GOOD));
  lib.touch('Band/(1999) One/01 Hells Bells.flac');
  lib.track('Other/new.flac', Object.assign({ title: 'New' }, GOOD));
  fs.rmSync(lib.abs('Other/song.flac'));
  const done = scan(lib);
  assert.deepStrictEqual([done.changed, done.removed, done.scanned], [2, 1, 8]);
  const row = query(lib, 'missing_artist').rows;
  assert.deepStrictEqual(row.map((r) => r.name), ['Track04.flac']);
  assert.strictEqual(scan(lib, { full: true }).changed, 8);
});

test('a drive that is not mounted does not wipe what the index knows', () => {
  const lib = sample();
  const other = makeLibrary('libidx-other-');
  other.track('Music/a.flac', Object.assign({ title: 'A' }, GOOD));
  const both = { op: 'scan', db: lib.db, roots: [lib.root, other.root] };
  assert.strictEqual(py(both).lines.find((l) => l.type === 'done').scanned, 9);
  fs.rmSync(other.root, { recursive: true });           // gone ...
  let done = py(both).lines.find((l) => l.type === 'done');
  assert.deepStrictEqual([done.removed, done.skipped_roots], [0, [other.root]]);
  fs.mkdirSync(other.root);                              // ... or mounted but empty
  done = py(both).lines.find((l) => l.type === 'done');
  assert.deepStrictEqual([done.removed, done.skipped_roots], [0, [other.root]]);
  assert.strictEqual(status(lib).tracks, 9);
  // a music folder that is taken out of the settings is forgotten
  py({ op: 'scan', db: lib.db, roots: [lib.root] });
  assert.strictEqual(status(lib).tracks, 8);
});

test('a scan that is stopped keeps what it read and a later scan finishes the job', async () => {
  const lib = makeLibrary('libidx-stop-');
  for (let i = 0; i < 300; i++) lib.raw(`Slow/${String(i).padStart(3, '0')}.flac`, 'SLOW');
  const child = spawn('python3', [SCRIPT], { env: env(), stdio: ['pipe', 'pipe', 'pipe'] });
  const lines = [];
  let buffer = '';
  let stopped = false;
  child.stdout.on('data', (d) => {
    buffer += d.toString();
    let at;
    while ((at = buffer.indexOf('\n')) >= 0) {
      const line = JSON.parse(buffer.slice(0, at));
      buffer = buffer.slice(at + 1);
      lines.push(line);
      if (line.type === 'progress' && line.phase === 'read' && !stopped) {
        stopped = true;
        setTimeout(() => child.kill('SIGTERM'), 400);
      }
    }
  });
  child.stdin.end(JSON.stringify({ op: 'scan', db: lib.db, roots: [lib.root] }));
  await new Promise((resolve) => child.on('close', resolve));
  const done = lines.find((l) => l.type === 'done');
  assert.strictEqual(done.status, 'cancelled');
  assert.ok(done.changed > 0 && done.changed < 300, 'read ' + done.changed);
  assert.strictEqual(status(lib).tracks, done.changed);
  const rest = scan(lib);
  assert.strictEqual(rest.status, 'finished');
  assert.strictEqual(rest.changed, 300 - done.changed);
  assert.strictEqual(status(lib).tracks, 300);
});

// ------------------------------------------------------------------ the checks

test('every check finds what it should', () => {
  const lib = sample();
  scan(lib);
  const q = (id, params) => query(lib, id, params);
  assert.deepStrictEqual(names(q('titles_suspect')), ['02 Back in Black.flac', 'Track04.flac']);
  assert.deepStrictEqual(q('titles_suspect').rows.map((r) => r.reason), ['Title starts with the track number', 'Placeholder such as "Track 01"']);
  assert.deepStrictEqual(names(q('titles_suspect', { reason: 'all_caps' })), ['song.flac']);
  assert.deepStrictEqual(names(q('titles_suspect', { reason: 'placeholder' })), ['Track04.flac']);
  assert.deepStrictEqual(names(q('encoding_problems')), ['03 Cafe.flac', '01 Beyoncé - Halo.mp3', '02 Old.mp3']);
  assert.deepStrictEqual(names(q('encoding_problems', { reason: 'mojibake' })), ['03 Cafe.flac']);
  assert.deepStrictEqual(names(q('encoding_problems', { reason: 'ascii_folded' })), ['01 Beyoncé - Halo.mp3']);
  assert.deepStrictEqual(names(q('encoding_problems', { reason: 'id3v1_only' })), ['02 Old.mp3']);
  assert.deepStrictEqual(names(q('missing_artist')), ['Track04.flac']);
  assert.deepStrictEqual(names(q('missing_album')), ['song.flac']);
  assert.deepStrictEqual(names(q('missing_tracknumber')), ['song.flac']);
  assert.deepStrictEqual(names(q('missing_albumartist')), ['song.flac']);
  assert.deepStrictEqual(q('missing_title').total, 0);
  assert.deepStrictEqual(names(q('tracks_no_embedded_cover')), ['Track04.flac', '01 Beyoncé - Halo.mp3', '02 Old.mp3']);
  const folders = (id, params) => q(id, params).rows.map((r) => path.relative(lib.root, r.path));
  assert.deepStrictEqual(folders('folders_no_image'), [path.join('Band', '(2001) Two'), 'Other']);
  assert.deepStrictEqual(folders('folders_wrong_image_name'), [path.join('Band', '(2001) Two')]);
  assert.match(q('folders_wrong_image_name').rows[0].reason, /front\.jpg/);
  assert.deepStrictEqual(folders('folders_embedded_only'), ['Other']);
  assert.deepStrictEqual(folders('folders_image_not_embedded'), [path.join('Band', '(1999) One')]);
  assert.strictEqual(q('folders_image_not_embedded').rows[0].reason, '1 of 4 tracks have no cover in the tags');
});

test('a folder image that may be too big', () => {
  const lib = makeLibrary('libidx-big-');
  lib.track('A/01.flac', Object.assign({ title: 'One' }, GOOD));
  lib.image('A/folder.jpg', 1500000);
  lib.track('B/01.flac', Object.assign({ title: 'One' }, GOOD));
  fs.writeFileSync(lib.abs('B/cover.png'), '');
  fs.truncateSync(lib.abs('B/cover.png'), 5200000);
  scan(lib);
  assert.deepStrictEqual(query(lib, 'folders_image_big').rows.map((r) => path.basename(r.path)), ['A', 'B']);
  assert.deepStrictEqual(query(lib, 'folders_image_big', { size: '5' }).rows.map((r) => path.basename(r.path)), ['B']);
  assert.match(query(lib, 'folders_image_big').rows[0].reason, /folder\.jpg is 1\.5 MB/);
});

test('the same title twice on one disc of a folder', () => {
  const lib = makeLibrary('libidx-dup-');
  lib.track('A/01.flac', Object.assign({ title: 'Intro', discnumber: '1' }, GOOD));
  lib.track('A/02.flac', Object.assign({ title: 'intro', discnumber: '1' }, GOOD));
  lib.track('A/03.flac', Object.assign({ title: 'Intro', discnumber: '2' }, GOOD));
  lib.track('A/04.flac', Object.assign({ title: 'Outro', discnumber: '1' }, GOOD));
  scan(lib);
  assert.deepStrictEqual(names(query(lib, 'titles_duplicate')), ['01.flac', '02.flac']);
});

test('paging, the totals, the summary and wrong input', () => {
  const lib = makeLibrary('libidx-page-');
  for (let i = 1; i <= 25; i++) lib.track(`A/${String(i).padStart(2, '0')}.flac`, Object.assign({ title: 'Song ' + i }, GOOD, { artist: '' }));
  scan(lib);
  const first = query(lib, 'missing_artist', {}, 10, 0);
  const second = query(lib, 'missing_artist', {}, 10, 10);
  const last = query(lib, 'missing_artist', {}, 10, 20);
  assert.deepStrictEqual([first.total, first.rows.length, second.rows.length, last.rows.length], [25, 10, 10, 5]);
  assert.notStrictEqual(first.rows[0].path, second.rows[0].path);
  const summary = py({ op: 'summary', db: lib.db }).last.counts;
  assert.strictEqual(summary.missing_artist, 25);
  assert.strictEqual(Object.keys(summary).length, py({ op: 'queries' }).last.queries.length);
  // a reason that is not in the list falls back to "any", and nothing can be injected through it
  const odd = query(lib, 'titles_suspect', { reason: "x' OR 1=1 --" });
  assert.strictEqual(odd.ok, true);
  assert.strictEqual(odd.total, 0);
  const unknown = py({ op: 'query', db: lib.db, id: 'nope' });
  assert.strictEqual(unknown.last.type, 'error');
});

test('without a scan there is nothing, and no error', () => {
  const lib = makeLibrary('libidx-none-');
  assert.deepStrictEqual([status(lib).tracks, status(lib).empty], [0, true]);
  assert.deepStrictEqual(py({ op: 'summary', db: lib.db }).last.counts, {});
});

// ------------------------------------------------------------------ after the plugin changed files

test('refresh updates single files, the folder images and removed files', () => {
  const lib = sample();
  scan(lib);
  const file = 'Band/(1999) One/02 Back in Black.flac';
  lib.track(file, Object.assign({ title: 'Back in Black', tracknumber: '2' }, GOOD));
  lib.image('Band/(2001) Two/folder.jpg', 800);
  fs.renameSync(lib.abs('Other/song.flac'), lib.abs('Other/renamed.flac'));
  const answer = py({
    op: 'refresh', db: lib.db, roots: [lib.root],
    items: [{ path: lib.abs(file) }, { path: lib.abs('Band/(2001) Two/02 Old.mp3') }, { path: lib.abs('Other/renamed.flac') }],
    removed: [lib.abs('Other/song.flac')]
  }).last;
  assert.deepStrictEqual([answer.ok, answer.changed, answer.removed], [true, 3, 1]);
  assert.deepStrictEqual(names(query(lib, 'titles_suspect')), ['Track04.flac']);
  assert.strictEqual(status(lib).tracks, 8);
  assert.ok(!query(lib, 'folders_no_image').rows.some((r) => r.path.endsWith('(2001) Two')), 'the new folder.jpg is known');
  // a file that is gone is dropped
  fs.rmSync(lib.abs(file));
  py({ op: 'refresh', db: lib.db, roots: [lib.root], items: [{ path: lib.abs(file) }], removed: [] });
  assert.strictEqual(status(lib).tracks, 7);
  // a file read from another place (a second mount) is stored under the path the user knows
  lib.track('Band/(1999) One/03 Cafe.flac', Object.assign({ title: 'Cafe del Mar', tracknumber: '3' }, GOOD));
  py({ op: 'refresh', db: lib.db, roots: [lib.root], items: [{ path: lib.abs('Band/(1999) One/03 Cafe.flac'), readPath: lib.abs('Band/(1999) One/03 Cafe.flac') }], removed: [] });
  assert.strictEqual(query(lib, 'encoding_problems', { reason: 'mojibake' }).total, 0);
});

test('a file outside the music folders is ignored by refresh', () => {
  const lib = sample();
  scan(lib);
  const stray = path.join(lib.base, 'stray.flac');
  fs.writeFileSync(stray, JSON.stringify({ tags: { title: 'x' } }));
  py({ op: 'refresh', db: lib.db, roots: [lib.root], items: [{ path: stray }], removed: [] });
  assert.strictEqual(status(lib).tracks, 8);
});

// ------------------------------------------------------------------ the real tag tool

const FAKE_MUTAGEN = path.join(__dirname, 'helpers', 'fake_mutagen');

function bytesOf(...parts) { return Buffer.concat(parts.map((p) => (Buffer.isBuffer(p) ? p : Buffer.from(p)))); }
const synchsafe = (n) => Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]);
function id3v23(frames) {
  const body = bytesOf(...frames.map(([id, data]) => bytesOf(id, Buffer.from([0, 0, 0, data.length]), Buffer.from([0, 0]), data)));
  return bytesOf('ID3', Buffer.from([3, 0, 0]), synchsafe(body.length), body);
}

test('libindex works together with the real tagtool.py (read_deep and the probes)', () => {
  const lib = makeLibrary('libidx-wire-');
  const audio = Buffer.alloc(600, 0x55);
  lib.raw('A/01 Cover.mp3', bytesOf(id3v23([['APIC', bytesOf('\0image/jpeg\0\x03\0', Buffer.alloc(40, 0x4a))], ['TPE1', bytesOf('\0Beyonc\xe9', '')]]), audio));
  lib.raw('A/02 Bare.mp3', audio);
  lib.raw('A/03 Old.mp3', bytesOf(audio, 'TAG', Buffer.alloc(125)));
  lib.raw('A/04 Song.flac', bytesOf('fLaC', Buffer.from([0x80, 0, 0, 34]), Buffer.alloc(34), audio));
  lib.image('A/folder.jpg', 100);
  const environment = Object.assign({}, process.env, { PYTHONPATH: FAKE_MUTAGEN });
  delete environment.MTM_TAGTOOL;
  const run = spawnSync('python3', [SCRIPT], { input: JSON.stringify({ op: 'scan', db: lib.db, roots: [lib.root] }), env: environment, encoding: 'utf8' });
  const done = run.stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((l) => l.type === 'done');
  assert.deepStrictEqual([done.status, done.scanned, done.errors], ['finished', 4, 0]);
  assert.deepStrictEqual(names(query(lib, 'tracks_no_embedded_cover')), ['02 Bare.mp3', '03 Old.mp3', '04 Song.flac']);
  assert.deepStrictEqual(names(query(lib, 'encoding_problems', { reason: 'id3v1_only' })), ['03 Old.mp3']);
  assert.deepStrictEqual(names(query(lib, 'encoding_problems', { reason: 'latin1_frames' })), ['01 Cover.mp3']);
  const row = query(lib, 'tracks_no_embedded_cover').rows[0];
  assert.strictEqual(row.title, 'Title of 02 Bare.mp3'); // the tags come from mutagen's reader
  assert.deepStrictEqual(query(lib, 'folders_no_image').total, 0);
});

test('without python3-mutagen the scan says so', () => {
  const lib = makeLibrary('libidx-nomutagen-');
  lib.raw('A/01.mp3', 'x');
  const code = `import sys, runpy\nsys.modules['mutagen'] = None\nsys.argv = ['libindex.py']\nrunpy.run_path(${JSON.stringify(SCRIPT)}, run_name='__main__')`;
  const environment = Object.assign({}, process.env);
  delete environment.MTM_TAGTOOL;
  const run = spawnSync('python3', ['-c', code], { input: JSON.stringify({ op: 'scan', db: lib.db, roots: [lib.root] }), env: environment, encoding: 'utf8' });
  assert.strictEqual(run.status, 1);
  assert.deepStrictEqual(JSON.parse(run.stdout.trim().split('\n').pop()), { type: 'error', message: 'python3-mutagen is not installed' });
});

// ------------------------------------------------------------------ track numbers, missing tracks, album name typos

test('track and disc numbers are read from "3", "03" and "3/12"', () => {
  const cases = ['3', '03', '3/12', ' 7 / 9 ', '3 of 12', '', 'A1', '0', '5/0', '1/2/3', '12'];
  const result = pyEval('print(json.dumps([L.parse_pair(c) for c in data]))', cases);
  assert.deepStrictEqual(result, [[3, null], [3, null], [3, 12], [7, 9], [3, 12], [null, null], [null, null], [null, null], [5, null], [null, null], [12, null]]);
});

function album(lib, folder, name, numbers, extra) {
  const options = Object.assign({ artist: 'Band', total: null, disc: null, who: 'Band' }, extra || {});
  numbers.forEach((n, i) => {
    const tags = { title: 'T' + n, artist: options.artist, albumartist: options.who, album: name, tracknumber: options.total ? `${n}/${options.total}` : String(n) };
    if (options.disc) tags.discnumber = String(options.disc);
    lib.track(`${folder}/${String(i).padStart(2, '0')} ${n}.flac`, tags);
  });
}

test('missing tracks: gaps, albums that are shorter than their total, numbers used twice', () => {
  const lib = makeLibrary('libidx-missing-');
  album(lib, 'Full', 'Full Album', [1, 2, 3, 4, 5], { total: 5 });
  album(lib, 'Gap', 'Gap Album', [1, 2, 4, 5, 9]);
  album(lib, 'Short', 'Short Album', [1, 2, 3], { total: 6 });
  album(lib, 'Dupe', 'Dupe Album', [1, 2, 2, 3]);
  album(lib, 'Single', 'Single Track', [7]);                  // one track of a bigger album: nothing to compare with
  album(lib, 'Start2', 'Starts At Two', [2, 3, 4, 5]);        // the first track is missing
  album(lib, 'Start5', 'Starts At Five', [5, 6, 7]);          // probably a part of an album on purpose
  album(lib, 'Disc', 'Two Discs', [1, 2, 3], { disc: 1 });
  album(lib, 'Disc', 'Two Discs', [1, 2, 3], { disc: 2 });
  album(lib, 'Disc2', 'Disc Two Short', [1, 2, 4], { disc: 2 });
  lib.track('Untitled/01.flac', { title: 'x', artist: 'A', album: '', tracknumber: '3' }); // no album name: cannot say
  lib.track('Books/01.flac', { title: 'x', artist: 'A', album: 'Audio book', tracknumber: '1/900' }); // far too many for an album
  scan(lib);
  const found = (params) => query(lib, 'albums_missing_tracks', params).rows.map((r) => [r.album, r.missing, r.have, r.declared]);
  assert.deepStrictEqual(found({}), [
    ['Disc Two Short', '3', 3, null], ['Dupe Album', '', 3, null], ['Gap Album', '3, 6-8', 5, null],
    ['Short Album', '4-6', 3, 6], ['Starts At Two', '1', 4, null]
  ]);
  assert.deepStrictEqual(found({ reason: 'gaps' }).map((r) => r[0]), ['Disc Two Short', 'Gap Album']);
  assert.deepStrictEqual(found({ reason: 'incomplete' }).map((r) => r[0]), ['Short Album']);
  assert.deepStrictEqual(found({ reason: 'duplicates' }).map((r) => r[0]), ['Dupe Album']);
  assert.deepStrictEqual(found({ reason: 'nonsense' }).length, 5);
  const row = query(lib, 'albums_missing_tracks').rows.find((r) => r.album === 'Short Album');
  assert.deepStrictEqual([row.disc, row.reason, path.basename(row.path)], [null, 'missing 4-6 (has 3 of 6)', 'Short']);
  assert.match(query(lib, 'albums_missing_tracks').rows.find((r) => r.album === 'Dupe Album').reason, /used twice/);
  assert.strictEqual(query(lib, 'albums_missing_tracks').kind, 'albums');
});

test('album name typos: a spelling that differs from the usual one, for the same artist or in one folder', () => {
  const lib = makeLibrary('libidx-typo-');
  const nums = (n) => Array.from({ length: n }, (_, i) => i + 1);
  album(lib, 'Road', 'Abbey Road', nums(10), { artist: 'Fab', who: 'Fab' });
  album(lib, 'Road2', 'Abbey Raod', nums(2), { artist: 'Fab', who: 'Fab' });
  album(lib, 'Moon', 'Dark Side of the Moon', nums(12), { artist: 'Floyd', who: 'Floyd' });
  album(lib, 'Moon2', 'Dark Side Of The Moon', nums(2), { artist: 'Floyd', who: 'Floyd' });
  // these are different albums, not typos
  [['Greatest Hits', 5], ['Greatest Hits 2', 5], ['Greatest Hits (Deluxe Edition)', 5], ['Volume I', 3], ['Volume II', 3], ['Live in Rome', 2], ['Live in Paris', 2]].forEach(([n, c]) => album(lib, 'Queen/' + n, n, nums(c), { artist: 'Queen', who: 'Queen' }));
  // one folder, two spellings, and no album artist on the odd one
  album(lib, 'Mixed', 'Live in Amsterdam', nums(8), { artist: 'Someone', who: 'Someone' });
  album(lib, 'Mixed', 'Live in Amsterdm', nums(1), { artist: 'Someone', who: '' });
  scan(lib);
  const typos = () => query(lib, 'albums_typos');
  const byAlbum = {};
  typos().rows.forEach((r) => { byAlbum[r.album] = (byAlbum[r.album] || 0) + 1; });
  assert.deepStrictEqual(byAlbum, { 'Abbey Raod': 2, 'Dark Side Of The Moon': 2, 'Live in Amsterdm': 1 });
  const reasons = Object.fromEntries(typos().rows.map((r) => [r.album, r.reason]));
  assert.match(reasons['Abbey Raod'], /looks like "Abbey Road" \(10 tracks\): differs by a letter or two/);
  assert.match(reasons['Dark Side Of The Moon'], /apart from capitals/);
  assert.strictEqual(typos().kind, 'tracks');
  assert.ok(typos().rows[0].path && typos().rows[0].editable !== undefined, 'the rows can be shown in the main list');
  // "Abbey Rd" is only found when the matching is loose
  album(lib, 'Road3', 'Abbey Rd', nums(1), { artist: 'Fab', who: 'Fab' });
  scan(lib);
  assert.ok(!typos().rows.some((r) => r.album === 'Abbey Rd'));
  assert.ok(query(lib, 'albums_typos', { match: 'loose' }).rows.some((r) => r.album === 'Abbey Rd'));
});

test('an artist with very many album names is skipped, not slowed down', () => {
  const lib = makeLibrary('libidx-various-');
  for (let i = 0; i < 270; i++) lib.track(`V/${i}.flac`, { title: 'x', artist: 'Various Artists', albumartist: 'Various Artists', album: 'Compilation number ' + String.fromCharCode(97 + (i % 26)) + i, tracknumber: '1' });
  scan(lib);
  const started = Date.now();
  assert.strictEqual(query(lib, 'albums_typos').total, 0);
  assert.ok(Date.now() - started < 5000);
});

test('an index from an older layout is built again instead of failing', () => {
  const lib = sample();
  spawnSync('python3', ['-c', `import sqlite3; c = sqlite3.connect(${JSON.stringify(lib.db)}); c.executescript("CREATE TABLE tracks (path TEXT PRIMARY KEY, junk TEXT); CREATE TABLE scans (id INTEGER PRIMARY KEY); PRAGMA user_version = 1;"); c.commit()`]);
  const before = py({ op: 'status', db: lib.db }).last;
  assert.strictEqual(before.tracks, 0);
  const done = scan(lib);
  assert.deepStrictEqual([done.status, done.changed], ['finished', 8]);
  assert.strictEqual(query(lib, 'missing_artist').total, 1);
});

test('summary counts the computed checks too', () => {
  const lib = makeLibrary('libidx-sum-');
  album(lib, 'Gap', 'Gap Album', [1, 2, 4, 5]);
  scan(lib);
  const counts = py({ op: 'summary', db: lib.db }).last.counts;
  assert.deepStrictEqual([counts.albums_missing_tracks, counts.albums_typos], [1, 0]);
  const page = query(lib, 'albums_missing_tracks', {}, 10, 5);
  assert.deepStrictEqual([page.total, page.rows.length], [1, 0]);
});

// ------------------------------------------------------------------ a scan must never just stop

test('file and folder names that are not valid UTF-8 are skipped and reported, the scan carries on', () => {
  const lib = makeLibrary('libidx-badnames-');
  const dir = Buffer.from(lib.abs('A'));
  fs.mkdirSync(dir, { recursive: true });
  const content = JSON.stringify({ tags: { title: 'x', artist: 'a', album: 'b' } });
  fs.writeFileSync(Buffer.concat([dir, Buffer.from('/01 good.flac')]), content);
  fs.writeFileSync(Buffer.concat([dir, Buffer.from('/02 bad'), Buffer.from([0xe9]), Buffer.from('name.flac')]), content);   // Latin-1 e-acute
  fs.writeFileSync(Buffer.concat([dir, Buffer.from('/03 good.flac')]), content);
  const odd = Buffer.concat([Buffer.from(lib.abs('B')), Buffer.from([0xff]), Buffer.from(' dir')]);
  fs.mkdirSync(odd);
  fs.writeFileSync(Buffer.concat([odd, Buffer.from('/01.flac')]), content);
  const done = scan(lib);
  assert.deepStrictEqual([done.status, done.scanned, done.bad_names, done.errors], ['finished', 2, 2, 0]);
  assert.strictEqual(status(lib).tracks, 2);
  assert.match(status(lib).last_scan.message, /2 files or folders were skipped because their names are not valid UTF-8/);
});

test('a crash is written to the scan record and reported, not a silent stop', () => {
  const lib = makeLibrary('libidx-crash-');
  lib.track('A/01.flac', { title: 'ok' });
  lib.raw('A/02.flac', 'CRASH');
  const run = py({ op: 'scan', db: lib.db, roots: [lib.root] });
  assert.strictEqual(run.status, 1);
  assert.deepStrictEqual(run.last, { type: 'error', message: 'GeneratorExit: this is not an Exception' });
  assert.match(run.stderr, /Traceback/);
  const last = status(lib).last_scan;
  assert.deepStrictEqual([last.status, last.message], ['failed', 'GeneratorExit: this is not an Exception']);
});

test('a file that stalls is skipped after the time limit and the scan goes on', () => {
  const lib = makeLibrary('libidx-hang-');
  lib.track('A/01.flac', { title: 'one' });
  lib.raw('A/02.flac', 'HANG');
  lib.track('A/03.flac', { title: 'three' });
  const started = Date.now();
  const run = spawnSync('python3', [SCRIPT], {
    input: JSON.stringify({ op: 'scan', db: lib.db, roots: [lib.root] }), encoding: 'utf8', env: Object.assign({}, env(), { MTM_READ_TIMEOUT: '1' })
  });
  const done = run.stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((l) => l.type === 'done');
  assert.ok(Date.now() - started < 15000, 'it did not wait for the 30 second file');
  assert.deepStrictEqual([done.status, done.scanned, done.errors], ['finished', 3, 1]);
  assert.deepStrictEqual(names(query(lib, 'missing_title')), []);
  const stalled = py({ op: 'status', db: lib.db }).last;
  assert.strictEqual(stalled.unreadable, 1);
});

test('one file that cannot be stored does not end the scan', () => {
  const lib = makeLibrary('libidx-store-');
  lib.track('A/01.flac', { title: 'one' });
  lib.raw('A/02.flac', JSON.stringify({ tags: { title: 'two' }, has_art: { not: 'a number' } })); // sqlite cannot store this
  lib.track('A/03.flac', { title: 'three' });
  const done = scan(lib);
  assert.deepStrictEqual([done.status, done.scanned, done.errors], ['finished', 3, 1]);
  assert.strictEqual(status(lib).tracks, 3);
  assert.strictEqual(status(lib).unreadable, 1);
});

// ------------------------------------------------------------------ speed: several files at a time

test('files are read several at a time, and the scan says how long each part took', () => {
  const lib = makeLibrary('libidx-fast-');
  for (let i = 0; i < 60; i++) lib.raw(`Slow/${String(i).padStart(2, '0')}.flac`, 'SLOW');   // 50 ms each: 3 seconds one by one
  const run = (threads, db) => {
    const started = Date.now();
    const out = spawnSync('python3', [SCRIPT], { input: JSON.stringify({ op: 'scan', db, roots: [lib.root] }), encoding: 'utf8', env: Object.assign({}, env(), { MTM_SCAN_THREADS: String(threads) }) });
    return { seconds: (Date.now() - started) / 1000, done: out.stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((l) => l.type === 'done') };
  };
  const one = run(1, path.join(lib.base, 'one.db'));
  const many = run(6, path.join(lib.base, 'many.db'));
  assert.deepStrictEqual([one.done.scanned, many.done.scanned, many.done.errors, many.done.threads, one.done.threads], [60, 60, 0, 6, 1]);
  assert.ok(one.seconds > 2.5, 'one by one: ' + one.seconds);
  assert.ok(many.seconds < one.seconds / 2, `six at a time ${many.seconds}s against ${one.seconds}s`);
  assert.ok(many.done.read_seconds > 0 && many.done.walk_seconds >= 0);
  const last = py({ op: 'status', db: path.join(lib.base, 'many.db') }).last.last_scan;
  assert.deepStrictEqual([last.threads, last.read_seconds > 0], [6, true]);
  // the result is the same as when reading one by one
  assert.strictEqual(py({ op: 'status', db: path.join(lib.base, 'one.db') }).last.tracks, 60);
});

test('the number of files read at a time is limited to a sensible range', () => {
  const lib = makeLibrary('libidx-threads-');
  lib.track('A/01.flac', { title: 'x' });
  const threads = (value) => {
    const out = spawnSync('python3', [SCRIPT], { input: JSON.stringify({ op: 'scan', db: path.join(lib.base, value + '.db'), roots: [lib.root] }), encoding: 'utf8', env: Object.assign({}, env(), { MTM_SCAN_THREADS: value }) });
    return out.stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((l) => l.type === 'done').threads;
  };
  assert.deepStrictEqual([threads('0'), threads('3'), threads('99')], [1, 3, 16]);
});

test('an index made by an earlier 0.10 version keeps its data and gains the timing columns', () => {
  const lib = sample();
  scan(lib);
  spawnSync('python3', ['-c', `import sqlite3; c = sqlite3.connect(${JSON.stringify(lib.db)}); [c.execute("ALTER TABLE scans DROP COLUMN " + n) for n in ("walk_seconds", "read_seconds", "threads")]; c.commit()`]);
  const again = scan(lib);                      // opens the old layout, adds the columns, keeps the 8 tracks
  assert.deepStrictEqual([again.status, again.changed, status(lib).tracks], ['finished', 0, 8]);
  assert.strictEqual(status(lib).last_scan.threads, 6);
});

// ------------------------------------------------------------------ the index is kept

test('the status keeps the last scans, and a stopped scan leaves the one file complete', async () => {
  const lib = sample();
  for (let i = 0; i < 6; i++) scan(lib, { full: i === 5 });
  const s = status(lib);
  assert.strictEqual(s.history.length, 5, 'the five newest scans');
  assert.ok(s.history[0].id > s.history[1].id);
  assert.deepStrictEqual([s.history[0].status, s.history[0].changed, s.history[1].changed], ['finished', 8, 0]);
  assert.strictEqual(s.last_scan.id, s.history[0].id);
  // after a stopped scan nothing is left behind in a separate log file: library.db alone has everything
  const slow = makeLibrary('libidx-wal-');
  for (let i = 0; i < 300; i++) slow.raw(`S/${String(i).padStart(3, '0')}.flac`, 'SLOW');
  const child = spawn('python3', [SCRIPT], { env: env(), stdio: ['pipe', 'pipe', 'pipe'] });
  let sentTerm = false;
  child.stdout.on('data', (d) => {
    if (!sentTerm && d.toString().includes('"read"')) { sentTerm = true; setTimeout(() => child.kill('SIGTERM'), 500); }
  });
  child.stdin.end(JSON.stringify({ op: 'scan', db: slow.db, roots: [slow.root] }));
  await new Promise((resolve) => child.on('close', resolve));
  const wal = slow.db + '-wal';
  assert.ok(!fs.existsSync(wal) || fs.statSync(wal).size === 0, 'no unwritten data in the log file');
  const copy = path.join(slow.base, 'copy.db');
  fs.copyFileSync(slow.db, copy);                         // only the one file is copied
  assert.ok(py({ op: 'status', db: copy }).last.tracks > 0);
});

// ------------------------------------------------------------------ asking while a scan writes

test('a status, a check or a summary does not wait for a scan that is writing', async () => {
  const lib = sample();
  scan(lib);
  // another process holds the write lock for a few seconds, like a scan in the middle of a batch
  const holder = spawn('python3', ['-c', `import sqlite3, time, sys
c = sqlite3.connect(${JSON.stringify(lib.db)}, timeout=30)
c.execute("BEGIN IMMEDIATE")
c.execute("INSERT OR REPLACE INTO rootinfo (root, insensitive) VALUES ('/held', 0)")
print("locked", flush=True)
time.sleep(5)
c.commit()`], { stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve) => holder.stdout.once('data', resolve));
  const started = Date.now();
  const answers = [status(lib), query(lib, 'missing_artist'), py({ op: 'summary', db: lib.db }).last, query(lib, 'albums_typos')];
  const took = Date.now() - started;
  assert.ok(answers.every((a) => a && a.ok), JSON.stringify(answers));
  assert.strictEqual(answers[0].tracks, 8);
  assert.ok(took < 3500, `the answers took ${took} ms: they waited for the writer`);
  await new Promise((resolve) => holder.on('close', resolve));
});

test('an index that is already in the current layout is opened without writing to it', () => {
  const lib = sample();
  scan(lib);
  const before = fs.statSync(lib.db).mtimeMs;
  const walBefore = fs.existsSync(lib.db + '-wal') ? fs.statSync(lib.db + '-wal').size : 0;
  for (let i = 0; i < 3; i++) status(lib);
  assert.strictEqual(fs.statSync(lib.db).mtimeMs, before);
  assert.strictEqual(fs.existsSync(lib.db + '-wal') ? fs.statSync(lib.db + '-wal').size : 0, walBefore);
});

// ------------------------------------------------------------------ exclusions: results that are known to be fine

const exclude = (lib, scope, check, paths) => py({ op: 'exclude', db: lib.db, scope, check, paths }).last;
const listExcluded = (lib) => py({ op: 'exclusions', db: lib.db }).last;
const where = (lib, rows) => rows.map((r) => path.relative(lib.root, r.path));

function exclusionLibrary() {
  const lib = makeLibrary('libidx-excl-');
  const bad = (n) => ({ title: `0${n} - Song`, artist: 'Band', album: 'Album', albumartist: 'Band', tracknumber: String(n), date: '1999', genre: 'Rock' });
  // "Band" and "Band2" start the same: excluding one must not hide the other
  ['Band/One', 'Band/One/Bonus', 'Band2/One', 'Other'].forEach((dir) => [1, 2].forEach((n) => lib.track(`${dir}/0${n}.flac`, bad(n))));
  lib.track('Band/Two/01.flac', Object.assign(bad(1), { artist: '' }));
  scan(lib);
  return lib;
}

test('excluding a track leaves it out of that check only', () => {
  const lib = exclusionLibrary();
  assert.strictEqual(query(lib, 'titles_suspect').total, 9);
  const answer = exclude(lib, 'track', 'titles_suspect', [lib.abs('Band/One/01.flac')]);
  assert.deepStrictEqual([answer.ok, answer.added, answer.count], [true, 1, 1]);
  const rows = query(lib, 'titles_suspect');
  assert.strictEqual(rows.total, 8);
  assert.ok(!where(lib, rows.rows).includes(path.join('Band', 'One', '01.flac')));
  assert.ok(where(lib, rows.rows).includes(path.join('Band', 'One', '02.flac')), 'the other tracks stay');
  assert.strictEqual(query(lib, 'missing_artist').total, 1, 'another check is not affected');
  assert.strictEqual(py({ op: 'summary', db: lib.db }).last.counts.titles_suspect, 8);
});

test('excluding for all checks leaves it out everywhere', () => {
  const lib = exclusionLibrary();
  assert.deepStrictEqual(where(lib, query(lib, 'missing_artist').rows), [path.join('Band', 'Two', '01.flac')]);
  exclude(lib, 'track', '*', [lib.abs('Band/Two/01.flac')]);
  assert.strictEqual(query(lib, 'missing_artist').total, 0);
  assert.ok(!where(lib, query(lib, 'titles_suspect').rows).includes(path.join('Band', 'Two', '01.flac')));
  assert.ok(py({ op: 'summary', db: lib.db }).last.counts.missing_artist === 0);
});

test('an album (the folder) and a folder with everything below it', () => {
  const lib = exclusionLibrary();
  exclude(lib, 'folder', 'titles_suspect', [lib.abs('Band/One')]);
  let left = where(lib, query(lib, 'titles_suspect', {}, 1000).rows);
  assert.ok(!left.some((p) => p.startsWith(path.join('Band', 'One') + path.sep) && !p.includes('Bonus')), 'the folder itself is out');
  assert.ok(left.some((p) => p.includes('Bonus')), 'a sub-folder is not part of the album');
  exclude(lib, 'tree', 'titles_suspect', [lib.abs('Band')]);
  left = where(lib, query(lib, 'titles_suspect', {}, 1000).rows);
  assert.deepStrictEqual(left.sort(), [path.join('Band2', 'One', '01.flac'), path.join('Band2', 'One', '02.flac'), path.join('Other', '01.flac'), path.join('Other', '02.flac')],
    'everything below Band is out, and Band2 and Other are not');
});

test('exclusions work for folder results, album results and the computed checks', () => {
  const lib = makeLibrary('libidx-excl-kinds-');
  [1, 2, 4, 5].forEach((n) => lib.track(`Gap/0${n}.flac`, { title: 'T' + n, artist: 'A', albumartist: 'A', album: 'Gap Album', tracknumber: String(n) }));
  [1, 2, 4, 5].forEach((n) => lib.track(`Other/Gap2/0${n}.flac`, { title: 'T' + n, artist: 'A', albumartist: 'A', album: 'Gap Album 2', tracknumber: String(n) }));
  [1, 2, 3].forEach((n) => lib.track(`Road/0${n}.flac`, { title: 'T' + n, artist: 'Fab', albumartist: 'Fab', album: 'Abbey Road', tracknumber: String(n) }));
  [1, 2].forEach((n) => lib.track(`Road2/0${n}.flac`, { title: 'T' + n, artist: 'Fab', albumartist: 'Fab', album: 'Abbey Raod', tracknumber: String(n) }));
  [1, 2, 3, 4, 5].forEach((n) => lib.track(`Road3/0${n}.flac`, { title: 'T' + n, artist: 'Fab', albumartist: 'Fab', album: 'Abbey Road', tracknumber: String(n) }));
  lib.image('Road/folder.jpg', 100);
  scan(lib);
  const albums = () => query(lib, 'albums_missing_tracks').rows.map((r) => r.album);
  assert.deepStrictEqual(albums(), ['Gap Album', 'Gap Album 2']);
  exclude(lib, 'folder', 'albums_missing_tracks', [lib.abs('Gap')]);
  assert.deepStrictEqual(albums(), ['Gap Album 2']);
  exclude(lib, 'tree', 'albums_missing_tracks', [lib.abs('Other')]);
  assert.deepStrictEqual(albums(), []);
  assert.strictEqual(py({ op: 'summary', db: lib.db }).last.counts.albums_missing_tracks, 0);

  const noImage = () => query(lib, 'folders_no_image').rows.map((r) => path.relative(lib.root, r.path)).sort();
  assert.deepStrictEqual(noImage(), ['Gap', 'Other/Gap2', 'Road2', 'Road3']);
  exclude(lib, 'folder', 'folders_no_image', [lib.abs('Road2')]);
  exclude(lib, 'tree', 'folders_no_image', [lib.abs('Other')]);
  assert.deepStrictEqual(noImage(), ['Gap', 'Road3']);
  assert.strictEqual(query(lib, 'folders_no_image').total, 2);

  const typos = () => where(lib, query(lib, 'albums_typos').rows);
  assert.deepStrictEqual(typos(), [path.join('Road2', '01.flac'), path.join('Road2', '02.flac')]);
  exclude(lib, 'track', 'albums_typos', [lib.abs('Road2/01.flac')]);
  assert.deepStrictEqual(typos(), [path.join('Road2', '02.flac')]);
  exclude(lib, 'folder', '*', [lib.abs('Road2')]);
  assert.deepStrictEqual(typos(), []);
});

test('exclusions are kept when the library is scanned again, also when everything is read again', () => {
  const lib = exclusionLibrary();
  exclude(lib, 'folder', 'titles_suspect', [lib.abs('Other')]);
  exclude(lib, 'track', 'titles_suspect', [lib.abs('Band2/One/01.flac')]);
  const before = query(lib, 'titles_suspect').total;
  scan(lib);
  scan(lib, { full: true });
  assert.strictEqual(query(lib, 'titles_suspect').total, before);
  assert.strictEqual(listExcluded(lib).total, 2);
  // and when a file is changed or removed: the exclusion simply no longer matches anything
  fs.rmSync(lib.abs('Band2/One/01.flac'));
  scan(lib);
  assert.strictEqual(query(lib, 'titles_suspect').total, before, 'the file was excluded, so one file less changes nothing');
});

test('what is excluded can be listed, included again one by one, or reset', () => {
  const lib = exclusionLibrary();
  exclude(lib, 'track', 'titles_suspect', [lib.abs('Band/One/01.flac'), lib.abs('Band/One/02.flac')]);
  exclude(lib, 'tree', '*', [lib.abs('Other')]);
  exclude(lib, 'folder', 'missing_artist', [lib.abs('Band/Two')]);
  assert.strictEqual(exclude(lib, 'track', 'titles_suspect', [lib.abs('Band/One/01.flac')]).added, 0, 'the same exclusion is only stored once');
  const list = listExcluded(lib);
  assert.deepStrictEqual([list.total, list.rows.length], [4, 4]);
  assert.deepStrictEqual(list.rows.map((r) => [r.scope, r.check_title]), [['folder', 'Missing artist'], ['tree', 'All checks'], ['track', 'Possible wrong track titles'], ['track', 'Possible wrong track titles']], 'newest first, with the name of the check');
  assert.strictEqual(py({ op: 'status', db: lib.db }).last.exclusions, 4);
  const hidden = query(lib, 'titles_suspect').total;
  const one = py({ op: 'unexclude', db: lib.db, ids: [list.rows[2].id] }).last;
  assert.deepStrictEqual([one.ok, one.count], [true, 3]);
  assert.strictEqual(query(lib, 'titles_suspect').total, hidden + 1);
  const reset = py({ op: 'reset_exclusions', db: lib.db }).last;
  assert.deepStrictEqual([reset.removed, reset.count], [3, 0]);
  assert.strictEqual(listExcluded(lib).total, 0);
  assert.strictEqual(query(lib, 'titles_suspect').total, 9);
  assert.strictEqual(query(lib, 'missing_artist').total, 1);
});

test('a track that this plugin renamed keeps its exclusion', () => {
  const lib = exclusionLibrary();
  exclude(lib, 'track', 'titles_suspect', [lib.abs('Band/One/01.flac')]);
  fs.renameSync(lib.abs('Band/One/01.flac'), lib.abs('Band/One/Renamed.flac'));
  py({ op: 'refresh', db: lib.db, roots: [lib.root], items: [{ path: lib.abs('Band/One/Renamed.flac') }], removed: [lib.abs('Band/One/01.flac')], moved: [[lib.abs('Band/One/01.flac'), lib.abs('Band/One/Renamed.flac')]] });
  assert.ok(!where(lib, query(lib, 'titles_suspect', {}, 1000).rows).includes(path.join('Band', 'One', 'Renamed.flac')));
  assert.strictEqual(listExcluded(lib).rows[0].path, lib.abs('Band/One/Renamed.flac'));
});

test('wrong exclusion requests are refused', () => {
  const lib = exclusionLibrary();
  const bad = (request) => py(Object.assign({ op: 'exclude', db: lib.db, scope: 'track', check: 'titles_suspect', paths: [lib.abs('Other/01.flac')] }, request)).last;
  assert.match(bad({ scope: 'everything' }).message, /unknown scope/);
  assert.match(bad({ check: 'nonsense' }).message, /unknown check/);
  assert.match(bad({ paths: [] }).message, /nothing to exclude/);
  assert.strictEqual(bad({ paths: ['relative/path.flac', '', 5, 'x\0y'] }).added, 0);
  assert.strictEqual(listExcluded(lib).total, 0);
  assert.strictEqual(bad({}).added, 1);
});

test('an index from before the exclusions existed gets the table and keeps its tracks', () => {
  const lib = sample();
  scan(lib);
  spawnSync('python3', ['-c', `import sqlite3; c = sqlite3.connect(${JSON.stringify(lib.db)}); c.execute("DROP TABLE exclusions"); c.commit()`]);
  const answer = exclude(lib, 'track', '*', [lib.abs('Other/song.flac')]);   // opens the old layout, adds the table
  assert.deepStrictEqual([answer.ok, answer.added, status(lib).tracks], [true, 1, 8]);
  assert.strictEqual(scan(lib).changed, 0, 'no rebuild');
});

test('recycle bins, snapshots and transcodes of QNAP, Synology and Windows are not music', () => {
  const lib = makeLibrary('libidx-nas-');
  lib.track('Band/01.flac', { title: 'Real', artist: 'a', album: 'b' });
  ['@Recycle', '@Recently-Snapshot', '@Transcode', '@eaDir', '#recycle', '#snapshot', '$RECYCLE.BIN', '.@__thumb'].forEach((dir) => {
    lib.track(`${dir}/Band/01.flac`, { title: 'Deleted copy', artist: 'a', album: 'b' });
    lib.track(`Band/${dir}/02.flac`, { title: 'Hidden inside an album folder', artist: 'a', album: 'b' });
  });
  lib.track('Recycle/01.flac', { title: 'A folder that only has Recycle in its name', artist: 'a', album: 'b' });
  const done = scan(lib);
  assert.deepStrictEqual([done.status, done.scanned], ['finished', 2]);
  assert.deepStrictEqual(names(query(lib, 'missing_genre', {}, 100)).sort(), ['01.flac', '01.flac']);
  // files of such a folder that were indexed before are dropped by the next scan
  lib.track('@Recycle/Old/09.flac', { title: 'x', artist: 'a', album: 'b' });
  fs.rmSync(lib.abs('Band/01.flac'));
  assert.strictEqual(scan(lib).removed, 1);
});

test('recycle bins, snapshots and transcodes of QNAP, Synology and Windows are not music', () => {
  const lib = makeLibrary('libidx-nas-');
  lib.track('Band/01.flac', { title: 'Real', artist: 'a', album: 'b' });
  ['@Recycle', '@Recently-Snapshot', '@Transcode', '@eaDir', '#recycle', '#snapshot', '$RECYCLE.BIN', '.@__thumb'].forEach((dir) => {
    lib.track(`${dir}/Band/01.flac`, { title: 'Deleted copy', artist: 'a', album: 'b' });
    lib.track(`Band/${dir}/02.flac`, { title: 'Hidden inside an album folder', artist: 'a', album: 'b' });
  });
  lib.track('Recycle/01.flac', { title: 'A folder that only has Recycle in its name', artist: 'a', album: 'b' });
  const done = scan(lib);
  assert.deepStrictEqual([done.status, done.scanned], ['finished', 2]);
  assert.deepStrictEqual(names(query(lib, 'missing_genre', {}, 100)).sort(), ['01.flac', '01.flac']);
  // files of such a folder that were indexed before are dropped by the next scan
  lib.track('@Recycle/Old/09.flac', { title: 'x', artist: 'a', album: 'b' });
  fs.rmSync(lib.abs('Band/01.flac'));
  assert.strictEqual(scan(lib).removed, 1);
});

test('recycle bins, snapshots and transcodes of QNAP, Synology and Windows are not music', () => {
  const lib = makeLibrary('libidx-nas-');
  lib.track('Band/01.flac', { title: 'Real', artist: 'a', album: 'b' });
  ['@Recycle', '@Recently-Snapshot', '@Transcode', '@eaDir', '#recycle', '#snapshot', '$RECYCLE.BIN', '.@__thumb'].forEach((dir) => {
    lib.track(`${dir}/Band/01.flac`, { title: 'Deleted copy', artist: 'a', album: 'b' });
    lib.track(`Band/${dir}/02.flac`, { title: 'Hidden inside an album folder', artist: 'a', album: 'b' });
  });
  lib.track('Recycle/01.flac', { title: 'A folder that only has Recycle in its name', artist: 'a', album: 'b' });
  const done = scan(lib);
  assert.deepStrictEqual([done.status, done.scanned], ['finished', 2]);
  assert.deepStrictEqual(names(query(lib, 'missing_genre', {}, 100)).sort(), ['01.flac', '01.flac']);
  // files of such a folder that were indexed before are dropped by the next scan
  lib.track('@Recycle/Old/09.flac', { title: 'x', artist: 'a', album: 'b' });
  fs.rmSync(lib.abs('Band/01.flac'));
  assert.strictEqual(scan(lib).removed, 1);
});

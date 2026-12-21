'use strict';

// Telling Volumio's MPD about the folders that changed, instead of a rescan of the whole library.
const test = require('node:test');
const { after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { MpdUpdater, parseMpdConf, withoutNested, commonAncestor, quote, MAX_UPDATES } = require('../lib/mpdupdate');

const quiet = () => ({ lines: [], info(m) { this.lines.push(['info', m]); }, warn(m) { this.lines.push(['warn', m]); }, error(m) { this.lines.push(['error', m]); } });

/** A small MPD: says hello, records every command and answers "update" like MPD does. */
const opened = [];
after(() => Promise.all(opened.map((mpd) => mpd.close())));   // also when a test failed halfway

function fakeMpd(options) {
  const opts = options || {};
  const commands = [];
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.write(opts.greeting || 'OK MPD 0.23.5\n');
    let buffer = '';
    socket.on('data', (chunk) => {
      buffer += chunk.toString();
      let at;
      while ((at = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 1);
        commands.push(line);
        if (line === 'close') socket.end();
        else if (opts.ack) socket.write('ACK [54@0] {update} ' + opts.ack + '\n');
        else socket.write('updating_db: ' + commands.length + '\nOK\n');
      }
    });
    socket.on('error', () => {});
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    let closing = null;
    const mpd = {
      port: server.address().port, commands, updates: () => commands.filter((c) => c !== 'close'),
      close: () => {
        if (!closing) {
          sockets.forEach((socket) => socket.destroy());
          closing = new Promise((r) => server.close(r));
        }
        return closing;
      }
    };
    opened.push(mpd);
    resolve(mpd);
  }));
}

/** The folders of a Volumio device in a temporary place: drives under /mnt and /media, linked into MPD's music folder. */
function device() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mpd-')));
  const nas = path.join(base, 'mnt', 'NAS');
  const usb = path.join(base, 'media');
  const music = path.join(base, 'music');
  fs.mkdirSync(path.join(nas, 'QNAP', 'D', 'Depeche Mode'), { recursive: true });
  fs.mkdirSync(path.join(usb, 'STICK', 'Rock'), { recursive: true });
  fs.mkdirSync(music);
  fs.symlinkSync(nas, path.join(music, 'NAS'));
  fs.symlinkSync(usb, path.join(music, 'USB'));
  fs.symlinkSync(path.join(base, 'elsewhere'), path.join(music, 'BROKEN')); // a link to nothing must not matter
  return { base, nas, usb, music };
}

test('what the plugin reads from mpd.conf', () => {
  const conf = '# music\nmusic_directory "/var/lib/mpd/music"\nbind_to_address "localhost"\nport "6600"\naudio_output {\n  type "alsa"\n}\nbind_to_address "/run/mpd.sock"\n';
  assert.deepStrictEqual(parseMpdConf(conf), { musicDir: '/var/lib/mpd/music', port: 6600, host: 'localhost' });
  assert.deepStrictEqual(parseMpdConf('music_directory "/data/music"\nbind_to_address "/run/mpd/socket"\nport "6601"\n'), { musicDir: '/data/music', port: 6601, socket: '/run/mpd/socket' });
  assert.deepStrictEqual(parseMpdConf('#music_directory "/no"\nbind_to_address any\n'), { musicDir: '/var/lib/mpd/music', port: 6600, host: 'localhost' });
  assert.deepStrictEqual(parseMpdConf(''), { musicDir: '/var/lib/mpd/music', port: 6600, host: 'localhost' });
});

test('helpers: folders inside folders, a common parent, quoting', () => {
  assert.deepStrictEqual(withoutNested(['NAS/A/B', 'NAS/A', 'NAS/C', 'NAS/A', 'NAS/AB']), ['NAS/A', 'NAS/AB', 'NAS/C']);
  assert.deepStrictEqual(withoutNested(['NAS/A', '']), ['']);
  assert.strictEqual(commonAncestor(['NAS/QNAP/D/x', 'NAS/QNAP/E/y']), 'NAS/QNAP');
  assert.strictEqual(commonAncestor(['NAS/a', 'USB/b']), '');
  assert.strictEqual(commonAncestor(['NAS/QNAP/D']), 'NAS/QNAP/D');
  assert.strictEqual(quote('NAS/Rock "n" Roll\\'), '"NAS/Rock \\"n\\" Roll\\\\"');
});

test('a folder of this device gets the name that MPD knows it by', async () => {
  const d = device();
  const updater = new MpdUpdater({ musicDir: d.music, confFile: '/nonexistent' });
  assert.strictEqual(await updater.uriFor(path.join(d.nas, 'QNAP', 'D', 'Depeche Mode')), 'NAS/QNAP/D/Depeche Mode');
  assert.strictEqual(await updater.uriFor(path.join(d.nas, 'QNAP', 'D', 'Depeche Mode') + '/'), 'NAS/QNAP/D/Depeche Mode', 'trailing slash');
  assert.strictEqual(await updater.uriFor(path.join(d.usb, 'STICK', 'Rock')), 'USB/STICK/Rock');
  assert.strictEqual(await updater.uriFor(d.nas), 'NAS', 'a whole drive');
  assert.strictEqual(await updater.uriFor(path.join(d.nas, 'QNAP', 'Gone', 'Album')), 'NAS/QNAP/Gone/Album', 'a folder that is not there any more');
  const alias = path.join(d.base, 'alias');                                           // another way to the same folder
  fs.symlinkSync(path.join(d.nas, 'QNAP'), alias);
  assert.strictEqual(await updater.uriFor(path.join(alias, 'D')), 'NAS/QNAP/D');
  assert.strictEqual(await updater.uriFor('/etc'), null);
  assert.strictEqual(await updater.uriFor(d.nas + '-other/x'), null, 'a name that only starts like the drive');
});

test('one update per changed folder, nothing twice, nothing inside another', async () => {
  const d = device();
  const mpd = await fakeMpd();
  const logger = quiet();
  const updater = new MpdUpdater({ musicDir: d.music, confFile: '/nonexistent', host: '127.0.0.1', port: mpd.port, logger, fallback: () => assert.fail('no fallback needed') });
  const depeche = path.join(d.nas, 'QNAP', 'D', 'Depeche Mode');
  const result = await updater.update([
    path.join(depeche, '01.flac'), path.join(depeche, '02.flac'), path.join(depeche, '03.flac'),   // one folder, three files
    path.join(d.usb, 'STICK', 'Rock', 'a.mp3'),
    path.join(depeche, 'Live', '01.flac')                                                          // inside the folder above
  ]);
  assert.deepStrictEqual(result, { mode: 'folders', uris: ['NAS/QNAP/D/Depeche Mode', 'USB/STICK/Rock'] });
  assert.deepStrictEqual(mpd.updates(), ['update "NAS/QNAP/D/Depeche Mode"', 'update "USB/STICK/Rock"']);
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.ok(mpd.commands.includes('close'), 'the connection is closed again, politely');
  assert.ok(logger.lines.some(([level, m]) => level === 'info' && /updating 2 folder\(s\)/.test(m)));
  await mpd.close();
});

test('names with quotes and backslashes reach MPD intact', async () => {
  const d = device();
  const odd = path.join(d.nas, 'Rock "n" Roll\\Best');
  fs.mkdirSync(odd, { recursive: true });
  const mpd = await fakeMpd();
  const updater = new MpdUpdater({ musicDir: d.music, confFile: '/nonexistent', host: '127.0.0.1', port: mpd.port });
  await updater.update([path.join(odd, '01.flac')]);
  assert.deepStrictEqual(mpd.updates(), ['update "NAS/Rock \\"n\\" Roll\\\\Best"']);
  await mpd.close();
});

test('many folders become one update of their common parent, so MPD\'s queue does not overflow', async () => {
  const d = device();
  const mpd = await fakeMpd();
  const updater = new MpdUpdater({ musicDir: d.music, confFile: '/nonexistent', host: '127.0.0.1', port: mpd.port });
  const files = Array.from({ length: MAX_UPDATES + 1 }, (_, i) => path.join(d.nas, 'QNAP', 'D', 'Album ' + i, '01.flac'));
  const result = await updater.update(files);
  assert.deepStrictEqual(result.uris, ['NAS/QNAP/D']);
  assert.deepStrictEqual(mpd.updates(), ['update "NAS/QNAP/D"']);
  const few = await updater.update(files.slice(0, MAX_UPDATES));
  assert.strictEqual(few.uris.length, MAX_UPDATES, 'exactly the limit is still one update per folder');
  await mpd.close();
});

test('a file that MPD does not know about makes MPD look at what changed anywhere, not at everything', async () => {
  const d = device();
  const mpd = await fakeMpd();
  const updater = new MpdUpdater({ musicDir: d.music, confFile: '/nonexistent', host: '127.0.0.1', port: mpd.port });
  const result = await updater.update([path.join(d.nas, 'QNAP', 'a.flac'), '/somewhere/else/b.flac']);
  assert.deepStrictEqual(result, { mode: 'folders', uris: [''] });
  assert.deepStrictEqual(mpd.updates(), ['update'], '"update" without a folder: MPD only reads files whose modified time changed');
  await updater.update([path.join(d.nas, 'bad\nname', 'x.flac')]);
  assert.deepStrictEqual(mpd.updates().slice(1), ['update']);
  assert.ok(!mpd.commands.some((c) => c.startsWith('rescan')), 'a forced rescan is never sent');
  await mpd.close();
});

test('nothing changed, nothing sent', async () => {
  const d = device();
  const mpd = await fakeMpd();
  const updater = new MpdUpdater({ musicDir: d.music, confFile: '/nonexistent', host: '127.0.0.1', port: mpd.port, fallback: () => assert.fail('no fallback') });
  assert.deepStrictEqual(await updater.update([]), { mode: 'none', uris: [] });
  assert.deepStrictEqual(mpd.commands, []);
  await mpd.close();
});

test('when MPD cannot be told, Volumio is asked for an update (never a rescan)', async () => {
  const d = device();
  const file = path.join(d.nas, 'QNAP', 'D', 'Depeche Mode', '01.flac');
  const cases = [
    ['MPD refuses', await fakeMpd({ ack: 'Database update queue is full' }), /queue is full/],
    ['not MPD at all', await fakeMpd({ greeting: 'HTTP/1.1 400 Bad Request\n' }), /not an MPD server/]
  ];
  for (const [name, mpd, pattern] of cases) {
    const logger = quiet();
    let asked = 0;
    const updater = new MpdUpdater({ musicDir: d.music, confFile: '/nonexistent', host: '127.0.0.1', port: mpd.port, logger, fallback: async () => { asked += 1; } });
    assert.deepStrictEqual(await updater.update([file]), { mode: 'fallback', uris: [] }, name);
    assert.strictEqual(asked, 1, name);
    assert.ok(logger.lines.some(([level, m]) => level === 'warn' && pattern.test(m)), name + ': ' + JSON.stringify(logger.lines));
    await mpd.close();
  }
  // nobody listens on the port
  const closed = await fakeMpd();
  const port = closed.port;
  await closed.close();
  let asked = 0;
  const updater = new MpdUpdater({ musicDir: d.music, confFile: '/nonexistent', host: '127.0.0.1', port, fallback: async () => { asked += 1; } });
  assert.strictEqual((await updater.update([file])).mode, 'fallback');
  assert.strictEqual(asked, 1);
});

test('without a readable mpd.conf the usual Volumio values are used', async () => {
  const d = device();
  const conf = path.join(d.base, 'mpd.conf');
  fs.writeFileSync(conf, `music_directory "${d.music}"\nbind_to_address "127.0.0.1"\nport "1"\n`);
  const updater = new MpdUpdater({ confFile: conf });
  assert.deepStrictEqual([updater._settings().musicDir, updater._settings().host, updater._settings().port], [d.music, '127.0.0.1', 1]);
  assert.strictEqual(await updater.uriFor(path.join(d.nas, 'QNAP')), 'NAS/QNAP');
  const none = new MpdUpdater({ confFile: path.join(d.base, 'missing.conf') });
  assert.deepStrictEqual([none._settings().musicDir, none._settings().port], ['/var/lib/mpd/music', 6600]);
});

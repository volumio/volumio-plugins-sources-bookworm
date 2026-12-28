'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Plugin = require('..');
const { fakeVolumio, isKew } = require('./volumio');

const sampleHistory = [
  { uri: 'music-library/USB/Song4.flac', service: 'mpd', title: 'Song 4', artist: 'Artist D', album: 'Album 4', type: 'song' },
  { uri: 'music-library/USB/Song3.flac', service: 'mpd', title: 'Song 3', artist: 'Artist C', album: 'Album 3', type: 'song' },
  { uri: 'music-library/USB/Song2.flac', service: 'mpd', title: 'Song 2', artist: 'Artist B', album: 'Album 2', type: 'song' },
  { uri: 'music-library/USB/Song1.flac', service: 'mpd', title: 'Song 1', artist: 'Artist A', album: 'Album 1', type: 'song' },
];

const startTestServer = (queueItems = []) => {
  const requests = [];
  const queue = [...queueItems];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const parsed = body ? JSON.parse(body) : null;
      requests.push({ method: req.method, url: req.url, body: parsed });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (req.url === '/api/v1/getQueue') {
        res.end(JSON.stringify({ queue }));
      } else if (req.url === '/api/v1/addPlay') {
        queue.push(parsed);
        res.end(JSON.stringify({ response: 'success' }));
      } else {
        res.end(JSON.stringify({ response: 'success' }));
      }
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port, requests, queue });
    });
  });
};

const started = (initialState) => {
  const volumio = fakeVolumio(initialState);
  const historyPath = path.join(volumio.dir, 'laststates.json');
  fs.writeFileSync(historyPath, JSON.stringify(sampleHistory));
  const plugin = new Plugin(volumio.context);
  plugin.historyFile = historyPath;
  plugin.onVolumioStart();
  plugin.onStart();
  return { plugin, volumio, historyPath };
};

test('the plugin is in Browse while it runs', () => {
  const { plugin, volumio } = started();
  assert.deepEqual(volumio.browseSources.map((s) => s.uri), ['user_interface/prev100']);
  plugin.onStop();
  assert.deepEqual(volumio.browseSources, []);
});

test('plays track at its existing queue position or via addPlay without clearing queue', async () => {
  const initialQueue = [
    { uri: 'music-library/USB/Song1.flac', title: 'Song 1', artist: 'Artist A' },
    { uri: 'music-library/USB/Song3.flac', title: 'Song 3', artist: 'Artist C' },
    { uri: 'music-library/USB/Song4.flac', title: 'Song 4', artist: 'Artist D' },
  ];
  const { server, port, requests } = await startTestServer(initialQueue);
  try {
    const { plugin, volumio } = started({ status: 'play', uri: 'mnt/USB/Song4.flac', title: 'Song 4' });
    plugin.apiPort = port;

    await plugin.previousTrack();
    assert.equal(volumio.toasts[0].title, "Playing previous track (1 back)");
    assert.deepEqual(
      requests.map((r) => `${r.method} ${r.url}`),
      ['GET /api/v1/getQueue', 'GET /api/v1/commands/?cmd=play&N=1']
    );

    volumio.setState({ status: 'play', uri: 'mnt/USB/Song3.flac', title: 'Song 3' });
    await plugin.previousTrack();
    assert.equal(requests[3].url, '/api/v1/addPlay');
    assert.equal(requests[3].body.uri, 'music-library/USB/Song2.flac');

    volumio.setState({ status: 'play', uri: 'mnt/USB/Song2.flac', title: 'Song 2' });
    await plugin.previousTrack();
    assert.equal(requests[5].url, '/api/v1/commands/?cmd=play&N=0');
  } finally {
    server.close();
  }
});

test('Browse respects show_history switch (hides list when false, shows list when true)', async () => {
  const { server, port, requests } = await startTestServer();
  try {
    const { plugin } = started({ status: 'play', uri: 'music-library/USB/Song4.flac', title: 'Song 4' });
    plugin.apiPort = port;

    const browseHidden = plugin.handleBrowseUri('user_interface/prev100');
    assert.ok(isKew(browseHidden));
    const hiddenNav = await browseHidden;
    assert.equal(hiddenNav.navigation.lists[0].items.length, 1);
    assert.ok(hiddenNav.navigation.lists[0].items[0].title.includes("(1 back)"));
    assert.equal(requests[1].body.uri, 'music-library/USB/Song3.flac');

    plugin.saveSettings({ browse_name: 'Prev100', show_history: true });
    const browseShown = await plugin.handleBrowseUri('user_interface/prev100');
    assert.equal(browseShown.navigation.lists[0].items.length, sampleHistory.length);
    const [played] = await plugin.explodeUri('user_interface/prev100/track/2');
    assert.equal(played.uri, sampleHistory[2].uri);
  } finally {
    server.close();
  }
});

test('an unknown URI is rejected and search resolves null', async () => {
  const { plugin } = started();
  await assert.rejects(async () => plugin.handleBrowseUri('music_service/prev100/nowhere'));
  await assert.rejects(async () => plugin.explodeUri('music_service/prev100/track/999'));
  assert.equal(await plugin.search({ value: 'Song' }), null);
});

test('stops at end of history and clearHistory empties the file', async () => {
  const { server, port } = await startTestServer();
  try {
    const { plugin, volumio } = started({ status: 'play', uri: 'music-library/USB/Song4.flac', title: 'Song 4' });
    plugin.apiPort = port;
    await plugin.previousTrack();
    await plugin.previousTrack();
    await plugin.previousTrack();
    const atEnd = await plugin.previousTrack();
    assert.equal(atEnd.endOfHistory, true);
    assert.equal(volumio.toasts.at(-1).message, 'Reached the oldest track in Last 100 history');
    await plugin.clearHistory();
    assert.equal(fs.readFileSync(plugin.historyFile, 'utf8').trim(), '[]');
  } finally { server.close(); }
});

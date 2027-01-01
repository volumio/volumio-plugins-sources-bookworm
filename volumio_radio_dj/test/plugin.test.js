'use strict';

// Runs the plugin as Volumio does, with a fake Volumio around it: `npm test`.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Plugin = require('..');
const { fakeVolumio, isKew } = require('./volumio');

function makePcmWav(samples = Buffer.from([1, 0, 2, 0]), sampleRate = 8000) {
  const format = Buffer.alloc(16);
  format.writeUInt16LE(1, 0);
  format.writeUInt16LE(1, 2);
  format.writeUInt32LE(sampleRate, 4);
  format.writeUInt32LE(sampleRate * 2, 8);
  format.writeUInt16LE(2, 12);
  format.writeUInt16LE(16, 14);

  const wav = Buffer.alloc(12 + 8 + format.length + 8 + samples.length);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVE', 8);
  wav.write('fmt ', 12);
  wav.writeUInt32LE(format.length, 16);
  format.copy(wav, 20);
  wav.write('data', 36);
  wav.writeUInt32LE(samples.length, 40);
  samples.copy(wav, 44);
  return wav;
}

test('every lifecycle method returns a kew promise', () => {
  const plugin = new Plugin(fakeVolumio().context);
  for (const method of ['onVolumioStart', 'onStart', 'onStop']) assert.ok(isKew(plugin[method]()), method);
});

test('the settings page shows station, group, reminder, voice, and callout settings', async () => {
  const volumio = fakeVolumio();
  const plugin = new Plugin(volumio.context);
  plugin.onVolumioStart();
  plugin.onStart();
  const fields = (await plugin.getUIConfig()).sections[0].content;
  const field = (id) => fields.find((item) => item.id === id);
  assert.equal(field('pluginVersion').value, '1.0.0');
  assert.equal(field('stationName').value, 'Christmas Radio');
  assert.equal(field('minimumTracksBetweenBreaks').value, 3);
  assert.equal(field('maximumTracksBetweenBreaks').value, 6);
  assert.deepEqual(field('stationReminderIntervalMinutes').value, {
    value: 30,
    label: 'TRANSLATE.REMINDER_INTERVAL_30',
  });
  assert.deepEqual(field('voiceMode').value, {
    value: 'alternate',
    label: 'TRANSLATE.VOICE_ALTERNATE',
  });
  assert.deepEqual(field('ttsEngine').value, {
    value: 'piper',
    label: 'TRANSLATE.TTS_ENGINE_PIPER',
  });
  assert.equal(field('googleMonthlyCharacterLimit'), undefined);
  assert.equal(field('provenanceCalloutsEnabled').value, true);
  assert.deepEqual(
    field('stationReminderIntervalMinutes').options.map((option) => option.value),
    [0, 15, 30, 45, 60],
  );

  assert.ok(isKew(plugin.saveSettings({
    stationName: 'Jazz Radio',
    minimumTracksBetweenBreaks: 2,
    maximumTracksBetweenBreaks: 5,
    stationReminderIntervalMinutes: { value: 15, label: '15 minutes' },
    voiceMode: { value: 'male', label: 'Male voice' },
    ttsEngine: { value: 'piper', label: 'Piper (offline)' },
    googleMonthlyCharacterLimit: 250000,
    provenanceCalloutsEnabled: false,
  })));
  assert.equal(plugin.config.get('stationName'), 'Jazz Radio');
  assert.equal(plugin.config.get('minimumTracksBetweenBreaks'), 2);
  assert.equal(plugin.config.get('maximumTracksBetweenBreaks'), 5);
  assert.equal(plugin.config.get('stationReminderIntervalMinutes'), 15);
  assert.equal(plugin.config.get('voiceMode'), 'male');
  assert.equal(plugin.config.get('ttsEngine'), 'piper');
  assert.equal(plugin.config.get('googleMonthlyCharacterLimit'), 250000);
  assert.equal(plugin.config.get('provenanceCalloutsEnabled'), false);

  const savedFields = (await plugin.getUIConfig()).sections[0].content;
  assert.deepEqual(
    savedFields.find((item) => item.id === 'stationReminderIntervalMinutes').value,
    { value: 15, label: 'TRANSLATE.REMINDER_INTERVAL_15' },
  );
  assert.deepEqual(
    savedFields.find((item) => item.id === 'voiceMode').value,
    { value: 'male', label: 'TRANSLATE.VOICE_MALE' },
  );
  assert.deepEqual(
    savedFields.find((item) => item.id === 'ttsEngine').value,
    { value: 'piper', label: 'TRANSLATE.TTS_ENGINE_PIPER' },
  );
  assert.equal(volumio.toasts[0].type, 'success');
});

test('station reminder settings accept only off or supported intervals', async () => {
  const plugin = new Plugin(fakeVolumio().context);
  plugin.onVolumioStart();
  plugin.onStart();
  const settings = {
    stationName: 'Jazz Radio',
    minimumTracksBetweenBreaks: 3,
    maximumTracksBetweenBreaks: 6,
  };

  for (const interval of [0, 15, 30, 45, 60]) {
    assert.ok(isKew(plugin.saveSettings({
      ...settings,
      stationReminderIntervalMinutes: interval,
    })));
    assert.equal(plugin.config.get('stationReminderIntervalMinutes'), interval);
  }

  await assert.rejects(Promise.resolve(plugin.saveSettings({
    ...settings,
    stationReminderIntervalMinutes: { value: 20, label: '20 minutes' },
  })));
  assert.equal(plugin.config.get('stationReminderIntervalMinutes'), 60);
});

test('existing TTS settings migrate to Piper unless Google was explicitly selected', () => {
  const volumio = fakeVolumio();
  const configurationFile = volumio.context.coreCommand.pluginManager.getConfigurationFile(
    volumio.context,
    'config.json',
  );
  const legacySettings = JSON.parse(fs.readFileSync(configurationFile, 'utf8'));
  delete legacySettings.ttsEngine;
  delete legacySettings.ttsEngineMigrationVersion;
  fs.writeFileSync(configurationFile, JSON.stringify(legacySettings));

  const instance = new Plugin(volumio.context);
  instance.onVolumioStart();
  assert.equal(instance.getTtsEngine(), 'piper');
  assert.equal(instance.config.get('ttsEngineMigrationVersion'), 1);
  assert.equal(instance.config.has('googleApiKey'), false);

  const explicitGoogleSettings = JSON.parse(JSON.stringify(legacySettings));
  explicitGoogleSettings.ttsEngine = { type: 'string', value: 'google' };
  explicitGoogleSettings.ttsEngineMigrationVersion = { type: 'number', value: 0 };
  explicitGoogleSettings.googleApiKey = { type: 'string', value: 'legacy-secret' };
  fs.writeFileSync(configurationFile, JSON.stringify(explicitGoogleSettings));

  const explicitGoogleInstance = new Plugin(volumio.context);
  explicitGoogleInstance.onVolumioStart();
  assert.equal(explicitGoogleInstance.getTtsEngine(), 'google');
  assert.equal(explicitGoogleInstance.config.has('googleApiKey'), false);
});

test('Google settings are hidden for Piper and contain no credential value', async () => {
  const volumio = fakeVolumio();
  const plugin = new Plugin(volumio.context);
  plugin.onVolumioStart();
  plugin.onStart();
  plugin.config.set('ttsEngine', 'piper');
  let fields = (await plugin.getUIConfig()).sections[0].content;
  assert.equal(fields.find((item) => item.id === 'googleCredentialStatus'), undefined);
  assert.equal(fields.find((item) => item.id === 'googleMonthlyCharacterLimit'), undefined);
  assert.equal(fields.find((item) => item.id === 'googleApiKey'), undefined);
  assert.equal(fields.find((item) => item.id === 'testGoogleConnection'), undefined);

  plugin.config.set('ttsEngine', 'google');
  fields = (await plugin.getUIConfig()).sections[0].content;
  assert.ok(fields.find((item) => item.id === 'googleCredentialStatus'));
  assert.ok(fields.find((item) => item.id === 'googleMonthlyCharacterLimit'));
  assert.ok(fields.find((item) => item.id === 'testGoogleConnection'));
  assert.ok(fields.find((item) => item.id === 'testGoogleKore'));
  assert.ok(fields.find((item) => item.id === 'testGoogleCharon'));
  assert.ok(fields.find((item) => item.id === 'testPiperVoice') === undefined);
  assert.equal(fields.find((item) => item.id === 'googleApiKey'), undefined);
});

test('the selected TTS engine exposes immediate test buttons instead of save switches', async () => {
  const plugin = new Plugin(fakeVolumio().context);
  plugin.onVolumioStart();
  plugin.onStart();
  plugin.config.set('ttsEngine', 'piper');
  let fields = (await plugin.getUIConfig()).sections[0].content;
  const piperTest = fields.find((item) => item.id === 'testPiperVoice');
  assert.equal(piperTest.element, 'button');
  assert.equal(piperTest.onClick.method, 'testPiperVoice');
  assert.equal(fields.find((item) => item.id === 'testGoogleConnection'), undefined);

  plugin.config.set('ttsEngine', 'google');
  fields = (await plugin.getUIConfig()).sections[0].content;
  assert.equal(fields.find((item) => item.id === 'testPiperVoice'), undefined);
  for (const [id, method] of [
    ['testGoogleConnection', 'testGoogleConnection'],
    ['testGoogleKore', 'testGoogleKore'],
    ['testGoogleCharon', 'testGoogleCharon'],
  ]) {
    const button = fields.find((item) => item.id === id);
    assert.equal(button.element, 'button');
    assert.equal(button.onClick.method, method);
  }
});

test('Google usage accounting persists, rolls over by UTC month, and exposes warnings', () => {
  const plugin = new Plugin(fakeVolumio().context);
  plugin.onVolumioStart();
  plugin.config.set('googleMonthlyCharacterLimit', 1000);
  plugin.config.set('googleFallbackThresholdPercent', 95);
  plugin.now = () => Date.UTC(2027, 0, 15, 12);
  plugin.recordGoogleCharacters(800);
  assert.equal(plugin.getGoogleCharactersUsed(), 800);
  assert.equal(plugin.getGoogleUsageSummary().warning, '80_percent');

  plugin.recordGoogleCharacters(100);
  assert.equal(plugin.getGoogleUsageSummary().warning, '90_percent');
  assert.equal(plugin.getGoogleUsageSummary().remaining, 100);

  plugin.now = () => Date.UTC(2027, 1, 1, 0);
  assert.equal(plugin.getGoogleCharactersUsed(), 0);
  assert.equal(plugin.getGoogleUsageSummary().month, '2027-02');
});

test('Google fallback threshold prevents proposed requests from crossing the local ceiling', () => {
  const plugin = new Plugin(fakeVolumio().context);
  plugin.onVolumioStart();
  plugin.config.set('googleMonthlyCharacterLimit', 1000);
  plugin.config.set('googleFallbackThresholdPercent', 95);
  plugin.recordGoogleCharacters(949);
  assert.equal(plugin.canUseGoogleCharacters(1), true);
  assert.equal(plugin.canUseGoogleCharacters(2), false);
});

test('Google authentication failure reports a local Piper fallback', async () => {
  const plugin = new Plugin(fakeVolumio().context);
  plugin.onVolumioStart();
  plugin.config.set('ttsEngine', 'google');
  plugin.googleCredentialsAvailable = () => false;
  plugin.synthesizeLocally = (defer, text, outputFile, cachePath) => {
    assert.equal(text, 'Fallback test');
    assert.match(cachePath, /cache/);
    defer.resolve(outputFile);
  };
  const outputFile = await plugin.synthesizeText('Fallback test');
  assert.equal(plugin.lastSynthesisFallback, 'Google credentials are not configured');
  assert.ok(outputFile);
});

test('voice tests prevent duplicate clicks and do not advance regular alternation', async () => {
  const plugin = new Plugin(fakeVolumio().context);
  plugin.onVolumioStart();
  plugin.onStart();
  plugin.testActionInProgress = true;
  await assert.rejects(Promise.resolve(plugin.testPiperVoice()));
  plugin.testActionInProgress = false;
  assert.equal(plugin.piperVoiceIndex, 0);
  assert.equal(plugin.googleVoiceIndex, 0);

  const originalSynth = plugin.synthesizeText;
  plugin.synthesizeText = (text, options) => {
    assert.equal(options.test, true);
    return require('kew').resolve('/tmp/test-voice.wav');
  };
  plugin.mixAnnouncement = () => Promise.resolve(true);
  plugin.removeLatestAnnouncement = () => {};
  const result = plugin.testPiperVoice();
  assert.ok(isKew(result));
  await Promise.resolve(result);
  assert.equal(plugin.piperVoiceIndex, 0);
  assert.equal(plugin.googleVoiceIndex, 0);
  plugin.synthesizeText = originalSynth;
});

test('Google voice tests recover from native authentication promise boundaries', async () => {
  const plugin = new Plugin(fakeVolumio().context);
  plugin.onVolumioStart();
  plugin.onStart();
  plugin.checkGoogleAuthentication = async () => 'configured';
  plugin.synthesizeText = (text, options) => {
    assert.equal(options.engine, 'google');
    assert.equal(options.voice.name, 'en-US-Chirp3-HD-Kore');
    return require('kew').resolve('/tmp/test-kore.wav');
  };
  plugin.mixAnnouncement = () => Promise.resolve(true);
  plugin.removeLatestAnnouncement = () => {};
  await Promise.resolve(plugin.testGoogleKore());
  assert.equal(plugin.testActionInProgress, false);
});

test('it logs the current track and later track changes, but ignores duplicate state updates', () => {
  const volumio = fakeVolumio();
  const plugin = new Plugin(volumio.context);
  const libQ = require('kew');

  plugin.onVolumioStart();
  plugin.loadMPDMetadata = () => libQ.resolve({});
  plugin.synthesizeText = () => libQ.resolve('/tmp/test-announcement.wav');
  plugin.mixAnnouncement = () => libQ.resolve();
  volumio.setPlaybackState({
    status: 'play',
    title: 'Winter Wonderland',
    artist: 'The Partridge Family',
    album: 'A Partridge Family Christmas Card',
    uri: 'mnt/INTERNAL/Music/winter-wonderland.flac',
    service: 'mpd',
    duration: 140,
    seek: 97474,
  });

  plugin.onStart();
  assert.equal(volumio.logs.filter((line) => line.includes('track_changed')).length, 1);

  volumio.setPlaybackState({
    status: 'pause',
    title: 'Winter Wonderland',
    artist: 'The Partridge Family',
    album: 'A Partridge Family Christmas Card',
    uri: 'mnt/INTERNAL/Music/winter-wonderland.flac',
    service: 'mpd',
    duration: 140,
    seek: 100000,
  });
  assert.equal(volumio.logs.filter((line) => line.includes('track_changed')).length, 1);

  volumio.setPlaybackState({
    status: 'play',
    title: 'Frosty the Snowman',
    artist: 'The Ronettes',
    album: 'Christmas Songs',
    uri: 'mnt/INTERNAL/Music/frosty.flac',
    service: 'mpd',
    duration: 155,
    seek: 0,
  });
  assert.equal(volumio.logs.filter((line) => line.includes('track_changed')).length, 2);
});

test('it ignores playback callbacks after onStop', () => {
  const volumio = fakeVolumio();
  const plugin = new Plugin(volumio.context);

  plugin.onVolumioStart();
  plugin.onStart();
  plugin.onStop();

  volumio.setPlaybackState({
    status: 'play',
    title: 'Stopped Plugin Track',
    artist: 'Test Artist',
    album: 'Test Album',
    uri: 'mnt/INTERNAL/Music/stopped-plugin-track.flac',
  });

  assert.equal(volumio.logs.filter((line) => line.includes('track_changed')).length, 0);
});

test('it builds a full spoken announcement from track metadata', () => {
  const volumio = fakeVolumio();
  const plugin = new Plugin(volumio.context);
  plugin.onVolumioStart();
  plugin.onStart();

  assert.equal(
    plugin.buildAnnouncement({
      title: 'Winter Wonderland',
      artist: 'The Partridge Family',
      album: 'A Partridge Family Christmas Card',
    }),
    'Now playing Winter Wonderland by The Partridge Family. From the album A Partridge Family Christmas Card.',
  );
});

test('it provides a useful fallback when metadata is incomplete', () => {
  const volumio = fakeVolumio();
  const plugin = new Plugin(volumio.context);
  plugin.onVolumioStart();
  plugin.onStart();

  assert.equal(plugin.buildAnnouncement({}), 'Now playing the next track.');
});

test('it includes year, album artist, publisher, and CD mastering details', () => {
  const volumio = fakeVolumio();
  const plugin = new Plugin(volumio.context);
  plugin.onVolumioStart();
  plugin.onStart();

  assert.equal(
    plugin.buildAnnouncement({
      title: 'White Christmas',
      artist: 'Norah Jones',
      albumArtist: 'Norah Jones',
      album: 'I Dream of Christmas Deluxe 2 Disc Edition (CD, Lossless, 16-44)',
      year: '2021',
      publisher: 'Blue Note',
    }),
    'Now playing White Christmas by Norah Jones. From the 2021 album I Dream of Christmas Deluxe 2 Disc Edition. Released by Blue Note. This is a CD-quality recording.',
  );
});

test('it describes vinyl and reel-to-reel transfers with their digitization resolution', () => {
  const volumio = fakeVolumio();
  const plugin = new Plugin(volumio.context);
  plugin.onVolumioStart();
  plugin.onStart();

  const describe = (album) => plugin.formatRecordingDescription(
    plugin.parseRecordingDetails(album),
  );

  assert.equal(
    describe('Album Name (LP, 24-96)'),
    'an LP transfer in high-definition audio',
  );
  assert.equal(
    describe('Album Name (Reel-to-Reel, 24, 96)'),
    'a reel-to-reel transfer in high-definition audio',
  );
  assert.equal(
    describe('Album Name (78 RPM, 24-192)'),
    'a 78 RPM record transfer in high-definition audio',
  );
  assert.equal(
    describe('Album Name (45 RPM, 16-44)'),
    'a 45 RPM record transfer in CD-quality audio',
  );
});

test('it identifies HDtracks, MP3, and compact high-definition notation', () => {
  const volumio = fakeVolumio();
  const plugin = new Plugin(volumio.context);
  plugin.onVolumioStart();
  plugin.onStart();

  const describe = (album) => plugin.formatRecordingDescription(
    plugin.parseRecordingDetails(album),
  );

  assert.equal(
    describe('Album Name (HDTracks, 24/192)'),
    'an HDtracks release in high-definition audio',
  );
  assert.equal(
    describe('Album Name (MP3, 320)'),
    'an MP3 release',
  );
  assert.equal(
    describe('Album Name (LP, 24096)'),
    'an LP transfer in high-definition audio',
  );
});

test('it loads detailed metadata from the matching current MPD track', async () => {
  const volumio = fakeVolumio();
  const plugin = new Plugin(volumio.context);
  plugin.onVolumioStart();

  plugin.execFile = (command, args, options, callback) => {
    assert.equal(command, 'mpc');
    assert.equal(args[2], 'current');
    callback(
      null,
      [
        '2',
        'White Christmas',
        'Norah Jones',
        'Norah Jones',
        'I Dream of Christmas Deluxe 2 Disc Edition (CD, Lossless, 16-44)',
        '2021-11-15',
        'Blue Note',
        'INTERNAL/Music/Norah Jones/white-christmas.flac',
      ].join('\n'),
    );
  };

  const metadata = await plugin.loadMPDMetadata({
    service: 'mpd',
    title: 'White Christmas',
    artist: 'Norah Jones',
    album: 'I Dream of Christmas Deluxe 2 Disc Edition (CD, Lossless, 16-44)',
    uri: 'music-library/INTERNAL/Music/Norah Jones/white-christmas.flac',
  });

  assert.deepEqual(metadata, {
    queuePosition: 2,
    title: 'White Christmas',
    artist: 'Norah Jones',
    albumArtist: 'Norah Jones',
    album: 'I Dream of Christmas Deluxe 2 Disc Edition (CD, Lossless, 16-44)',
    year: '2021',
    publisher: 'Blue Note',
  });
});

test('it pauses, plays, resumes, and seeks MPD around an announcement', async () => {
  const volumio = fakeVolumio();
  const plugin = new Plugin(volumio.context);
  plugin.onVolumioStart();
  const calls = [];

  plugin.execFile = (command, args, options, callback) => {
    calls.push({ command, args, options });
    callback(null);
  };

  await plugin.mixAnnouncement('/tmp/test-announcement.wav', 26500);

  assert.deepEqual(
    calls.map((call) => [call.command, call.args]),
    [
      ['mpc', ['pause']],
      ['aplay', ['-q', '/tmp/test-announcement.wav']],
      ['mpc', ['play']],
      ['mpc', ['seek', '26']],
    ],
  );
});

test('it sends Piper announcement text through stdin', () => {
  const outputPath = path.join(os.tmpdir(), `test-piper-${process.pid}-${Date.now()}.wav`);
  const volumio = fakeVolumio();
  const plugin = new Plugin(volumio.context);
  const child = new EventEmitter();
  child.stdin = new EventEmitter();
  child.stdin.end = (text) => {
    child.stdinText = text;
  };
  child.stderr = new EventEmitter();
  child.kill = () => {};

  let spawnOptions;
  plugin.spawn = (command, args, options) => {
    spawnOptions = { command, args, options };
    return child;
  };

  const libQ = require('kew');
  const defer = libQ.defer();
  plugin.synthesizeWithPiper(
    defer,
    'You just heard Test Track.',
    outputPath,
    '/opt/volumio-radio-dj/piper/piper/piper',
    '/opt/volumio-radio-dj/piper/voices/en_US-lessac-medium.onnx',
    '/opt/volumio-radio-dj/piper/voices/en_US-lessac-medium.onnx.json',
    '/opt/volumio-radio-dj/piper',
  );

  fs.writeFileSync(outputPath, makePcmWav());
  child.emit('close', 0);

  assert.equal(child.stdinText, 'You just heard Test Track.');
  assert.equal(spawnOptions.command, '/opt/volumio-radio-dj/piper/piper/piper');
  assert.equal(spawnOptions.args.includes('--model'), true);
  assert.equal(spawnOptions.options.stdio[0], 'pipe');
  assert.equal(plugin.activeSynthesis, null);
  assert.equal(fs.readFileSync(outputPath).readUInt32LE(40), 8004);
  fs.unlinkSync(outputPath);
});

test('it adds a short silent lead-in to PCM announcements', () => {
  const instance = new Plugin(fakeVolumio().context);
  const samples = Buffer.from([1, 0, 2, 0]);
  const outputPath = path.join(os.tmpdir(), `announcement-${process.pid}-${Date.now()}.wav`);
  fs.writeFileSync(outputPath, makePcmWav(samples));

  try {
    instance.addAnnouncementLeadIn(outputPath);
    const padded = fs.readFileSync(outputPath);

    assert.equal(padded.readUInt32LE(4), padded.length - 8);
    assert.equal(padded.readUInt32LE(40), samples.length + 8000);
    assert.deepEqual(padded.subarray(44, 44 + 8000), Buffer.alloc(8000));
    assert.deepEqual(padded.subarray(44 + 8000), samples);
  } finally {
    fs.unlinkSync(outputPath);
  }
});

test('it does not process a track while playback is stopped', () => {
  const volumio = fakeVolumio();
  const plugin = new Plugin(volumio.context);
  plugin.onVolumioStart();
  plugin.onStart();

  let processed = false;
  plugin.processTrackChange = () => {
    processed = true;
  };

  volumio.setPlaybackState({
    status: 'stop',
    title: 'Stopped Track',
    artist: 'Test Artist',
    uri: 'mnt/INTERNAL/Music/stopped-track.flac',
  });

  assert.equal(processed, false);
});

test('it chooses an inclusive randomized group size and welcomes the configured station', async () => {
  const instance = new Plugin(fakeVolumio().context);
  const spoken = [];
  const libQ = require('kew');
  instance.onVolumioStart();
  instance.onStart();

  instance.random = () => 0;
  assert.equal(instance.chooseNextBreakSize(), 3);
  instance.random = () => 0.999999;
  assert.equal(instance.chooseNextBreakSize(), 6);

  instance.config.set('stationName', 'Jazz Radio');
  instance.welcomePending = true;
  instance.loadMPDMetadata = () => libQ.resolve({});
  instance.queueSpeech = (text) => {
    spoken.push(text);
    return libQ.resolve();
  };
  await instance.processTrackChange({
    status: 'play',
    title: 'First Song',
    uri: 'music-library/first.flac',
    service: 'mpd',
  });

  assert.deepEqual(spoken, ['Welcome to Jazz Radio.']);
  assert.equal(instance.tracksSinceBreak, 1);
});

test('it recaps completed tracks and only previews actual queued tracks after the current song', () => {
  const instance = new Plugin(fakeVolumio().context);
  instance.onVolumioStart();
  instance.onStart();

  const completed = [
    { title: 'First Song', artist: 'First Artist', album: 'First Album (LP, 24-96)', year: '1970' },
    { title: 'Second Song', artist: 'First Artist', album: 'First Album (LP, 24-96)', year: '1970' },
  ];
  const current = { uri: 'mnt/INTERNAL/Music/current.flac' };
  const queue = [
    { uri: 'INTERNAL/Music/current.flac', title: 'Current Song', artist: 'Current Artist' },
    { uri: 'INTERNAL/Music/next.flac', title: 'Next Song', artist: 'Next Artist' },
    { uri: 'INTERNAL/Music/later.flac', title: 'Later Song', artist: 'Later Artist' },
  ];

  const withPreview = instance.buildGroupBreak(completed, queue, current);
  assert.match(withPreview, /That was First Song and Second Song by First Artist from the 1970 album First Album/);
  assert.equal((withPreview.match(/First Artist/g) || []).length, 1);
  assert.match(withPreview, /Coming up, more music from Next Artist and Later Artist/);
  assert.doesNotMatch(withPreview, /Current Song/);

  const withoutPreview = instance.buildGroupBreak(completed, [], current);
  assert.match(withoutPreview, /Coming up, more music from the library/);

  const duplicateQueue = [
    { position: 0, uri: 'INTERNAL/Music/current.flac', title: 'Earlier occurrence' },
    { position: 1, uri: 'INTERNAL/Music/other.flac', title: 'Already played' },
    { position: 2, uri: 'INTERNAL/Music/current.flac', title: 'Current occurrence' },
    { position: 3, uri: 'INTERNAL/Music/next.flac', title: 'Truly next', artist: 'Next Artist' },
  ];
  const duplicatePreview = instance.buildGroupBreak(
    completed,
    duplicateQueue,
    { ...current, position: 2 },
  );
  assert.match(duplicatePreview, /Coming up, Truly next by Next Artist/);
  assert.doesNotMatch(duplicatePreview, /Already played/);

  assert.equal(
    instance.buildUpcomingPreview([
      { title: 'One', artist: 'Louis Armstrong' },
      { title: 'Two', artist: 'Louis Armstrong' },
      { title: 'Three', artist: 'Louis Armstrong' },
    ]),
    'Coming up, more from Louis Armstrong.',
  );
});

test('it mentions provenance sparingly instead of repeating it at every break', () => {
  const instance = new Plugin(fakeVolumio().context);
  instance.onVolumioStart();
  instance.onStart();
  instance.random = () => 0;
  const group = [
    { title: 'Tape Song', artist: 'Tape Artist', album: 'Tape Album (Reel-to-Reel, 24-96)' },
  ];

  assert.equal(instance.buildProvenanceCallout(group), '');
  assert.equal(instance.buildProvenanceCallout(group), '');
  assert.equal(
    instance.buildProvenanceCallout(group),
    'One of those tracks was a reel-to-reel transfer in high-definition audio.',
  );
  assert.equal(instance.buildProvenanceCallout(group), '');

  instance.breaksSinceProvenance = 2;
  instance.lastProvenanceCallout = null;
  assert.equal(
    instance.buildProvenanceCallout([
      { title: 'Digital Song', album: 'Digital Album (Lossless, 24-96)' },
    ]),
    'One of those tracks was a lossless digital recording.',
  );
});

test('provenance callouts can be disabled and re-enabled in settings', () => {
  const instance = new Plugin(fakeVolumio().context);
  instance.onVolumioStart();
  instance.onStart();
  instance.random = () => 0;
  const group = [
    { title: 'Tape Song', album: 'Tape Album (Reel-to-Reel, 24-96)' },
  ];

  instance.config.set('provenanceCalloutsEnabled', false);
  instance.breaksSinceProvenance = 2;
  assert.equal(instance.buildProvenanceCallout(group), '');
  assert.equal(instance.breaksSinceProvenance, 2);

  instance.config.set('provenanceCalloutsEnabled', true);
  instance.breaksSinceProvenance = 0;
  assert.equal(instance.buildProvenanceCallout(group), '');
  assert.equal(instance.buildProvenanceCallout(group), '');
  assert.equal(
    instance.buildProvenanceCallout(group),
    'One of those tracks was a reel-to-reel transfer in high-definition audio.',
  );
});

test('it includes station identification and local time at the 30-minute break interval', () => {
  let currentTime = Date.UTC(2026, 0, 1, 13, 5);
  const instance = new Plugin(fakeVolumio().context);
  instance.now = () => currentTime;
  instance.onVolumioStart();
  instance.onStart();
  currentTime += 30 * 60 * 1000;

  const expectedTime = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(currentTime));
  const spokenBreak = instance.buildGroupBreak(
    [{ title: 'Station Song', artist: 'Station Artist' }],
    [
      { uri: 'current.flac', title: 'Station Song', artist: 'Station Artist' },
      { uri: 'next.flac', title: 'Next Song', artist: 'Next Artist' },
    ],
    { uri: 'current.flac' },
  );
  assert.match(spokenBreak, /You're listening to Christmas Radio/);
  assert.ok(spokenBreak.includes(`It's ${expectedTime}.`));
  assert.equal(instance.buildStationTimeAnnouncement(), '');
});

test('station reminders support a 15-minute interval and can be disabled', () => {
  let currentTime = Date.UTC(2026, 0, 1, 13, 5);
  const instance = new Plugin(fakeVolumio().context);
  instance.now = () => currentTime;
  instance.onVolumioStart();
  instance.onStart();
  instance.config.set('stationReminderIntervalMinutes', 15);

  currentTime += 14 * 60 * 1000;
  assert.equal(instance.buildStationTimeAnnouncement(), '');

  currentTime += 60 * 1000;
  const reminder = instance.buildStationTimeAnnouncement();
  assert.match(reminder, /You're listening to Christmas Radio/);
  assert.match(reminder, /It's /);
  assert.equal(instance.buildStationTimeAnnouncement(), '');

  instance.config.set('stationReminderIntervalMinutes', 0);
  currentTime += 60 * 60 * 1000;
  assert.equal(instance.buildStationTimeAnnouncement(), '');
});

test('it alternates between the female and male Piper voices by announcement', () => {
  const instance = new Plugin(fakeVolumio().context);
  assert.deepEqual(
    [
      instance.getNextPiperVoice().name,
      instance.getNextPiperVoice().name,
      instance.getNextPiperVoice().name,
      instance.getNextPiperVoice().name,
    ],
    [
      'en_US-lessac-medium',
      'en_US-bryce-medium',
      'en_US-lessac-medium',
      'en_US-bryce-medium',
    ],
  );
});

test('the configured voice mode selects female, male, or alternating voices', () => {
  const instance = new Plugin(fakeVolumio().context);
  instance.onVolumioStart();
  instance.config.set('voiceMode', 'female');
  assert.equal(instance.getNextPiperVoice().name, 'en_US-lessac-medium');
  assert.equal(instance.getNextPiperVoice().name, 'en_US-lessac-medium');

  instance.config.set('voiceMode', 'male');
  assert.equal(instance.getNextPiperVoice().name, 'en_US-bryce-medium');
  assert.equal(instance.getNextPiperVoice().name, 'en_US-bryce-medium');

  instance.config.set('voiceMode', 'alternate');
  assert.equal(instance.getNextPiperVoice().name, 'en_US-lessac-medium');
  assert.equal(instance.getNextPiperVoice().name, 'en_US-bryce-medium');
});

test('Google Chirp 3 HD selects Charon and Kore and preserves a consistent voice per announcement', () => {
  const instance = new Plugin(fakeVolumio().context);
  instance.onVolumioStart();
  instance.config.set('voiceMode', 'male');
  assert.equal(instance.getSelectedGoogleVoice().name, 'en-US-Chirp3-HD-Charon');
  assert.equal(instance.getSelectedGoogleVoice().name, 'en-US-Chirp3-HD-Charon');

  instance.config.set('voiceMode', 'female');
  assert.equal(instance.getSelectedGoogleVoice().name, 'en-US-Chirp3-HD-Kore');
  assert.equal(instance.getSelectedGoogleVoice().name, 'en-US-Chirp3-HD-Kore');

  instance.config.set('voiceMode', 'alternate');
  assert.equal(instance.getSelectedGoogleVoice().name, 'en-US-Chirp3-HD-Charon');
  assert.equal(instance.getSelectedGoogleVoice().name, 'en-US-Chirp3-HD-Charon');
});

test('voice alternation advances only after successful playback', async () => {
  const instance = new Plugin(fakeVolumio().context);
  instance.onVolumioStart();
  instance.config.set('ttsEngine', 'google');
  instance.config.set('voiceMode', 'alternate');
  instance.synthesizedAnnouncementVoice = instance.getSelectedGoogleVoice();
  instance.synthesizeText = () => require('kew').resolve('/tmp/announcement.wav');
  instance.removeLatestAnnouncement = () => {};

  instance.mixAnnouncement = () => Promise.resolve(false);
  instance.queueSpeech('test announcement', 0);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(instance.googleVoiceIndex, 0);

  instance.synthesizedAnnouncementVoice = instance.getSelectedGoogleVoice();
  instance.mixAnnouncement = () => Promise.resolve(true);
  instance.queueSpeech('test announcement', 0);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(instance.googleVoiceIndex, 1);
});

test('it prepares spoken pronunciation without changing the original metadata text', () => {
  const instance = new Plugin(fakeVolumio().context);
  const original = 'Ringo Starr - Beaucoups Of Blues';
  assert.equal(instance.prepareAnnouncementText(original, 'piper'), 'Ringo Starr - boo-KOO Of Blues');
  assert.equal(instance.prepareAnnouncementText(original, 'google'), original);
  assert.equal(original, 'Ringo Starr - Beaucoups Of Blues');
});

test('Google TTS requests the selected Chirp 3 HD voice and records character usage', async () => {
  const instance = new Plugin(fakeVolumio().context);
  instance.onVolumioStart();
  instance.config.set('ttsEngine', 'google');
  instance.config.set('voiceMode', 'female');
  instance.googleCredentialsAvailable = () => true;
  instance.getGoogleAccessToken = async () => 'test-access-token';
  const calls = [];

  instance.httpsRequest = (endpoint, options, callback) => {
    calls.push({ endpoint, options });
    const request = new EventEmitter();
    request.setTimeout = () => {};
    request.write = (body) => {
      calls.push({ body: JSON.parse(body) });
    };
    request.end = () => {
      const response = new EventEmitter();
      response.statusCode = 200;
      callback(response);
      response.emit('data', Buffer.from(JSON.stringify({
        audioContent: makePcmWav().toString('base64'),
      })));
      response.emit('end');
    };
    return request;
  };

  const text = `Google Chirp test announcement ${process.pid}`;
  const outputFile = await instance.synthesizeText(text);
  assert.match(calls[0].endpoint, /texttospeech\.googleapis\.com/);
  assert.equal(calls[1].body.voice.name, 'en-US-Chirp3-HD-Kore');
  assert.equal(calls[1].body.voice.ssmlGender, 'FEMALE');
  assert.equal(instance.config.get('googleCharactersUsed'), text.length);
  assert.ok(fs.existsSync(outputFile));
  instance.removeLatestAnnouncement();

  const cachedOutputFile = await instance.synthesizeText(text);
  assert.equal(calls.length, 2);
  assert.equal(instance.config.get('googleCharactersUsed'), text.length);
  assert.ok(fs.existsSync(cachedOutputFile));
  instance.removeLatestAnnouncement();
});

test('it starts the station welcome when a stopped current track begins playing', async () => {
  const volumio = fakeVolumio();
  const instance = new Plugin(volumio.context);
  instance.onVolumioStart();
  let processed = 0;
  instance.processTrackChange = () => {
    processed += 1;
    return require('kew').resolve();
  };
  volumio.setPlaybackState({
    status: 'stop',
    title: 'Waiting Track',
    uri: 'music-library/waiting.flac',
    service: 'mpd',
  });

  instance.onStart();
  volumio.setPlaybackState({
    status: 'play',
    title: 'Waiting Track',
    uri: 'music-library/waiting.flac',
    service: 'mpd',
  });
  await instance.trackProcessing;
  assert.equal(processed, 1);
});

test('it reads the MPD queue into real, position-aware track entries', async () => {
  const instance = new Plugin(fakeVolumio().context);
  instance.onVolumioStart();
  instance.execFile = (command, args, options, callback) => {
    assert.equal(command, 'mpc');
    assert.equal(args[2], 'playlist');
    callback(null, [
      ['1', 'Current', 'Artist', 'Artist', 'Album', '1970-01-01', 'Label', 'current.flac'],
      ['2', 'Next', 'Next Artist', 'Next Artist', 'Next Album', '1980-01-01', '', 'next.flac'],
    ].map((fields) => fields.join('~~VOLUMIO_RADIO_DJ~~')).join('\n'));
  };

  assert.deepEqual(await instance.loadMPDQueue({ service: 'mpd' }), [
    {
      position: 1,
      title: 'Current',
      artist: 'Artist',
      albumArtist: 'Artist',
      album: 'Album',
      year: '1970',
      publisher: 'Label',
      uri: 'current.flac',
    },
    {
      position: 2,
      title: 'Next',
      artist: 'Next Artist',
      albumArtist: 'Next Artist',
      album: 'Next Album',
      year: '1980',
      publisher: '',
      uri: 'next.flac',
    },
  ]);
});

test('it reads Volumio’s playlist queue and maps its track names for previews', async () => {
  const instance = new Plugin(fakeVolumio().context);
  instance.commandRouter.volumioGetQueue = () => Promise.resolve([
    { uri: 'current.flac', name: 'Current Song', artist: 'Current Artist' },
    { uri: 'next.flac', name: 'Next Song', artist: 'Next Artist' },
  ]);

  assert.deepEqual(await instance.loadUpcomingQueue({ service: 'mpd' }), [
    {
      uri: 'current.flac',
      name: 'Current Song',
      artist: 'Current Artist',
      title: 'Current Song',
      position: 0,
    },
    {
      uri: 'next.flac',
      name: 'Next Song',
      artist: 'Next Artist',
      title: 'Next Song',
      position: 1,
    },
  ]);
});

test('it triggers a recap exactly when the selected group size has been reached', async () => {
  const instance = new Plugin(fakeVolumio().context);
  const spoken = [];
  const libQ = require('kew');
  instance.onVolumioStart();
  instance.onStart();
  instance.playbackMonitoringActive = true;
  instance.welcomePending = false;
  instance.groupHistory = [
    { title: 'One', artist: 'Artist One' },
    { title: 'Two', artist: 'Artist Two' },
    { title: 'Three', artist: 'Artist Three' },
  ];
  instance.tracksSinceBreak = 3;
  instance.nextBreakSize = 3;
  instance.loadMPDMetadata = () => libQ.resolve({});
  instance.loadUpcomingQueue = () => libQ.resolve([]);
  instance.queueSpeech = (text) => {
    spoken.push(text);
    return libQ.resolve();
  };
  let randomCalls = 0;
  instance.random = () => {
    randomCalls += 1;
    return 0;
  };

  await instance.processTrackChange({
    status: 'play',
    title: 'Four',
    artist: 'Artist Four',
    uri: 'music-library/four.flac',
    service: 'mpd',
  });

  assert.equal(spoken.length, 1);
  assert.match(spoken[0], /That was One by Artist One/);
  assert.match(spoken[0], /Coming up, more music from the library/);
  assert.equal(instance.tracksSinceBreak, 1);
  assert.deepEqual(instance.groupHistory.map((track) => track.title), ['Four']);
  assert.equal(instance.nextBreakSize, 3);
  assert.equal(randomCalls, 1);
});

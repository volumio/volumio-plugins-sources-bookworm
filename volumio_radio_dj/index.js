'use strict';

const fs = require('fs');
const crypto = require('crypto');
const https = require('https');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');
const libQ = require('kew');
const { GoogleAuth } = require('google-auth-library');
const PLUGIN_VERSION = require('./volumio-plugin.json').version;

const MPD_METADATA_FORMAT = [
  '%position%',
  '%title%',
  '%artist%',
  '%albumartist%',
  '%album%',
  '%date%',
  '%label%',
  '%file%',
].join('\\n');
const MPD_QUEUE_DELIMITER = '~~VOLUMIO_RADIO_DJ~~';
const MPD_QUEUE_FORMAT = [
  '%position%',
  '%title%',
  '%artist%',
  '%albumartist%',
  '%album%',
  '%date%',
  '%label%',
  '%file%',
].join(MPD_QUEUE_DELIMITER);
const MAX_TRACKS_BETWEEN_BREAKS = 12;
const DEFAULT_STATION_REMINDER_INTERVAL_MINUTES = 30;
const STATION_REMINDER_INTERVALS_MINUTES = [0, 15, 30, 45, 60];
const VOICE_MODES = ['alternate', 'female', 'male'];
const TTS_ENGINES = ['google', 'piper'];
const GOOGLE_VOICES = [
  { name: 'en-US-Chirp3-HD-Charon', gender: 'MALE', provider: 'google' },
  { name: 'en-US-Chirp3-HD-Kore', gender: 'FEMALE', provider: 'google' },
];
const GOOGLE_MONTHLY_CHARACTER_LIMIT = 1000000;
const GOOGLE_FALLBACK_THRESHOLD_PERCENT = 95;
const GOOGLE_CREDENTIAL_PATH = '/data/volumio-radio-dj/google-service-account.json';
const GOOGLE_CREDENTIAL_DIRECTORY = path.dirname(GOOGLE_CREDENTIAL_PATH);
const GOOGLE_AUTH_SCOPES = ['https://www.googleapis.com/auth/cloud-platform'];
const TTS_ENGINE_MIGRATION_VERSION = 1;
const ANNOUNCEMENT_CACHE_MAX_ENTRIES = 100;
const ANNOUNCEMENT_CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const PRONUNCIATION_RULE_VERSION = 'piper-pronunciation-v1';
const ANNOUNCEMENT_LEAD_IN_MS = 500;
const PROVENANCE_BREAK_COOLDOWN = 2;
const PROVENANCE_CALLOUT_CHANCE = 0.35;
const PIPER_VOICES = [
  { name: 'en_US-lessac-medium', provider: 'piper' },
  { name: 'en_US-bryce-medium', provider: 'piper' },
];
const PRONUNCIATION_SUBSTITUTIONS = [
  ['Beaucoups', 'boo-KOO'],
  ['Muldaur', 'mul-DOR'],
  ['Satchmo', 'SATCH-mo'],
  ['Alain', 'ah-LAHN'],
  ['Boublil', 'boo-BLEEL'],
  ['Claude-Michel', 'CLOHD mee-SHELL'],
  ['Schönberg', 'SHURN-burg'],
  ['Les Misérables', 'lay mee-zay-RAHB'],
];

// v-conf is GPL-3.0: the plugin loads Volumio's copy rather than ship one.
const VConf = (() => {
  try {
    return require('/volumio/node_modules/v-conf');
  } catch {
    return require('v-conf');
  }
})();

module.exports = class VolumioRadioDj {
  constructor(context) {
    this.context = context;
    this.commandRouter = context.coreCommand;
    this.logger = context.logger;
    this.lastTrackKey = null;
    this.playbackMonitoringActive = false;
    this.latestAnnouncementFile = null;
    this.announcementMixActive = false;
    this.execFile = execFile;
    this.spawn = spawn;
    this.activeSynthesis = null;
    this.random = Math.random;
    this.httpsRequest = https.request;
    this.googleAuth = null;
    this.googleCredentialStatus = 'not_configured';
    this.trackProcessing = libQ.resolve();
    this.groupHistory = [];
    this.tracksSinceBreak = 0;
    this.nextBreakSize = 3;
    this.welcomePending = true;
    this.now = Date.now;
    this.lastStationReminderAt = 0;
    this.breaksSinceProvenance = 0;
    this.lastProvenanceCallout = null;
    this.piperVoiceIndex = 0;
    this.googleVoiceIndex = 0;
    this.synthesizedAnnouncementVoice = null;
    this.testActionInProgress = false;
    this.lastSynthesisFallback = null;
  }

  getConfigurationFiles() {
    return ['config.json'];
  }

  onVolumioStart() {
    this.config = new VConf();
    this.config.loadFile(
      this.commandRouter.pluginManager.getConfigurationFile(this.context, 'config.json'),
    );
    this.migrateTtsSettings();

    // The callback cannot be removed, so onStop disables processing instead.
    this.commandRouter.addCallback('volumioPushState', (state) => {
      this.handlePlaybackState(state);
    });

    return libQ.resolve();
  }

  migrateTtsSettings() {
    const migrationVersion = Number(this.config.get('ttsEngineMigrationVersion'));
    if (migrationVersion >= TTS_ENGINE_MIGRATION_VERSION) {
      return;
    }

    const configurationFile = this.commandRouter.pluginManager.getConfigurationFile(
      this.context,
      'config.json',
    );
    let hasExplicitEngine = false;
    let hasExplicitGoogleCredential = false;
    try {
      const saved = JSON.parse(fs.readFileSync(configurationFile, 'utf8'));
      hasExplicitEngine = Object.hasOwn(saved, 'ttsEngine');
      const storedApiKey = saved.googleApiKey &&
        (Object.hasOwn(saved.googleApiKey, 'value')
          ? saved.googleApiKey.value
          : saved.googleApiKey);
      hasExplicitGoogleCredential = typeof storedApiKey === 'string' &&
        storedApiKey.trim().length > 0;
    } catch (error) {
      this.logger.warn(`volumio_radio_dj: tts_settings_migration_read_failed ${error.message}`);
    }

    if (!hasExplicitEngine) {
      this.config.set('ttsEngine', hasExplicitGoogleCredential ? 'google' : 'piper');
    }
    if (this.config.has && this.config.has('googleApiKey')) {
      this.config.delete('googleApiKey');
    }
    this.config.set('ttsEngineMigrationVersion', TTS_ENGINE_MIGRATION_VERSION);
  }

  onStart() {
    this.strings = this.loadStrings();
    this.lastTrackKey = null;
    this.groupHistory = [];
    this.tracksSinceBreak = 0;
    this.nextBreakSize = this.chooseNextBreakSize();
    this.welcomePending = true;
    this.trackProcessing = libQ.resolve();
    this.lastStationReminderAt = this.now();
    this.breaksSinceProvenance = 0;
    this.lastProvenanceCallout = null;
    this.piperVoiceIndex = 0;
    this.googleVoiceIndex = 0;
    this.logger.info(`volumio_radio_dj: station_started ${this.getStationName()}`);
    this.playbackMonitoringActive = true;
    this.handlePlaybackState(this.commandRouter.volumioGetState());
    return libQ.resolve();
  }

  onStop() {
    this.playbackMonitoringActive = false;
    this.announcementMixActive = false;
    this.groupHistory = [];
    this.tracksSinceBreak = 0;
    this.removeLatestAnnouncement();
    if (this.activeSynthesis) {
      this.activeSynthesis.kill();
      this.activeSynthesis = null;
    }
    return libQ.resolve();
  }

  handlePlaybackState(state) {
    if (!this.playbackMonitoringActive || !state) {
      return;
    }

    const trackKey = state.uri ||
      [state.title, state.artist, state.album].filter((value) => value).join('|');

    const isNewTrack = trackKey !== this.lastTrackKey;
    if (!trackKey || (!isNewTrack && !(state.status === 'play' && this.welcomePending))) {
      return;
    }

    if (isNewTrack) {
      this.lastTrackKey = trackKey;
      this.logger.info(`volumio_radio_dj: track_changed ${JSON.stringify({
        status: state.status,
        title: state.title || null,
        artist: state.artist || null,
        album: state.album || null,
        year: state.year || null,
        uri: state.uri || null,
        service: state.service || null,
        durationSeconds: state.duration || null,
        seekMilliseconds: state.seek || null,
      })}`);
    }

    if (state.status !== 'play') {
      return;
    }

    this.trackProcessing = this.trackProcessing
      .then(() => this.processTrackChange(state))
      .fail((error) => {
        this.logger.error(`volumio_radio_dj: track_processing_failed ${error.message}`);
      });
  }

  getStationName() {
    return String(this.config.get('stationName') || '').trim() || 'Christmas Radio';
  }

  getBreakRange() {
    const minimum = Number(this.config.get('minimumTracksBetweenBreaks'));
    const maximum = Number(this.config.get('maximumTracksBetweenBreaks'));
    const validMinimum = Number.isInteger(minimum) && minimum >= 1 &&
      minimum <= MAX_TRACKS_BETWEEN_BREAKS;
    const validMaximum = Number.isInteger(maximum) && maximum >= 1 &&
      maximum <= MAX_TRACKS_BETWEEN_BREAKS;
    if (!validMinimum || !validMaximum || minimum > maximum) {
      return { minimum: 3, maximum: 6 };
    }
    return { minimum, maximum };
  }

  getStationReminderIntervalMinutes() {
    const interval = Number(this.config.get('stationReminderIntervalMinutes'));
    return STATION_REMINDER_INTERVALS_MINUTES.includes(interval)
      ? interval
      : DEFAULT_STATION_REMINDER_INTERVAL_MINUTES;
  }

  getVoiceMode() {
    const mode = this.config ? this.config.get('voiceMode') : null;
    return VOICE_MODES.includes(mode) ? mode : 'alternate';
  }

  getTtsEngine() {
    const engine = this.config ? this.config.get('ttsEngine') : null;
    return TTS_ENGINES.includes(engine) ? engine : 'piper';
  }

  getGoogleMonthlyCharacterLimit() {
    if (!this.config) {
      return GOOGLE_MONTHLY_CHARACTER_LIMIT;
    }
    const limit = Number(this.config.get('googleMonthlyCharacterLimit'));
    if (!Number.isInteger(limit) || limit < 0) {
      return GOOGLE_MONTHLY_CHARACTER_LIMIT;
    }
    return limit;
  }

  getGoogleFallbackThresholdPercent() {
    if (!this.config) {
      return GOOGLE_FALLBACK_THRESHOLD_PERCENT;
    }
    const threshold = Number(this.config.get('googleFallbackThresholdPercent'));
    return Number.isInteger(threshold) && threshold >= 1 && threshold <= 100
      ? threshold
      : GOOGLE_FALLBACK_THRESHOLD_PERCENT;
  }

  getGoogleUsageSummary() {
    const used = this.getGoogleCharactersUsed();
    const allowance = this.getGoogleMonthlyCharacterLimit();
    const remaining = Math.max(0, allowance - used);
    const percentage = allowance > 0
      ? Math.min(100, (used / allowance) * 100)
      : 100;
    return {
      month: this.getGoogleUsageMonth(),
      used,
      allowance,
      remaining,
      percentage: Number(percentage.toFixed(1)),
      effectiveEngine: this.getEffectiveTtsEngine(),
      fallbackThresholdPercent: this.getGoogleFallbackThresholdPercent(),
      warning: percentage >= 90
        ? '90_percent'
        : percentage >= 80 ? '80_percent' : null,
    };
  }

  getEffectiveTtsEngine() {
    if (this.getTtsEngine() !== 'google') {
      return 'piper';
    }
    if (this.googleCredentialStatus === 'authentication_failed') {
      return 'piper';
    }
    const usage = this.getGoogleCharactersUsed();
    const allowance = this.getGoogleMonthlyCharacterLimit();
    const threshold = this.getGoogleFallbackThresholdPercent();
    if (!this.googleCredentialsAvailable()) {
      return 'piper';
    }
    if (allowance > 0 && usage >= Math.floor(allowance * threshold / 100)) {
      return 'piper';
    }
    return 'google';
  }

  getGoogleCredentialStatus() {
    return this.googleCredentialStatus;
  }

  getGoogleCredentialStatusLabel() {
    const labels = {
      not_configured: this.strings.GOOGLE_CREDENTIAL_NOT_CONFIGURED,
      configured: this.strings.GOOGLE_CREDENTIAL_CONFIGURED,
      authentication_failed: this.strings.GOOGLE_CREDENTIAL_AUTHENTICATION_FAILED,
    };
    return labels[this.googleCredentialStatus] || labels.not_configured;
  }

  googleCredentialsAvailable() {
    return fs.existsSync(GOOGLE_CREDENTIAL_PATH);
  }

  getPiperStatus() {
    const piperDirectory = '/opt/volumio-radio-dj/piper';
    const executable = path.join(piperDirectory, 'piper', 'piper');
    const availableVoices = PIPER_VOICES.filter((voice) => (
      fs.existsSync(path.join(piperDirectory, 'voices', `${voice.name}.onnx`)) &&
      fs.existsSync(path.join(piperDirectory, 'voices', `${voice.name}.onnx.json`))
    ));
    return {
      executableAvailable: fs.existsSync(executable),
      voices: availableVoices.map((voice) => voice.name),
    };
  }

  getPiperStatusLabel() {
    const status = this.getPiperStatus();
    if (!status.executableAvailable) {
      return this.strings.PIPER_STATUS_EXECUTABLE_MISSING;
    }
    if (!status.voices.length) {
      return this.strings.PIPER_STATUS_VOICES_MISSING;
    }
    return this.strings.PIPER_STATUS_READY.replace(
      '{voices}',
      status.voices.join(', '),
    );
  }

  async checkGoogleAuthentication() {
    if (!this.googleCredentialsAvailable()) {
      this.googleCredentialStatus = 'not_configured';
      return this.googleCredentialStatus;
    }
    try {
      const auth = new GoogleAuth({
        keyFilename: GOOGLE_CREDENTIAL_PATH,
        scopes: GOOGLE_AUTH_SCOPES,
      });
      const client = await auth.getClient();
      const accessToken = await client.getAccessToken();
      if (!accessToken || !accessToken.token) {
        throw new Error('Google did not return an access token');
      }
      this.googleAuth = auth;
      this.googleCredentialStatus = 'configured';
    } catch (error) {
      this.googleAuth = null;
      this.googleCredentialStatus = 'authentication_failed';
      this.logger.warn(`volumio_radio_dj: google_authentication_failed ${error.message}`);
    }
    return this.googleCredentialStatus;
  }

  removeGoogleCredentials() {
    try {
      fs.unlinkSync(GOOGLE_CREDENTIAL_PATH);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    }
    this.googleAuth = null;
    this.googleCredentialStatus = 'not_configured';
  }

  getGoogleUsageMonth() {
    const now = new Date(this.now());
    return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  }

  getGoogleCharactersUsed() {
    if (!this.config) {
      return 0;
    }
    const storedMonth = this.config.get('googleCharacterUsageMonth');
    if (storedMonth !== this.getGoogleUsageMonth()) {
      return 0;
    }
    const characters = Number(this.config.get('googleCharactersUsed'));
    return Number.isInteger(characters) && characters >= 0 ? characters : 0;
  }

  getProvenanceCalloutsEnabled() {
    if (!this.config) {
      return true;
    }
    const enabled = this.config.get('provenanceCalloutsEnabled');
    return typeof enabled === 'boolean' ? enabled : true;
  }

  chooseNextBreakSize() {
    const { minimum, maximum } = this.getBreakRange();
    if (minimum > maximum) {
      return minimum;
    }
    return minimum + Math.floor(this.random() * (maximum - minimum + 1));
  }

  processTrackChange(state) {
    return this.loadMPDMetadata(state).then((metadata) => {
      if (!this.playbackMonitoringActive) {
        return libQ.resolve();
      }

      const track = { ...state, ...metadata };
      if (this.welcomePending) {
        this.welcomePending = false;
        this.groupHistory.push(track);
        this.tracksSinceBreak = 1;
        const welcome = this.interpolate(this.strings.WELCOME_ANNOUNCEMENT, {
          stationName: this.getStationName(),
        });
        return this.queueSpeech(welcome, state.seek || 0);
      }

      if (this.tracksSinceBreak >= this.nextBreakSize) {
        const completedGroup = this.groupHistory;
        this.groupHistory = [track];
        this.tracksSinceBreak = 1;
        this.nextBreakSize = this.chooseNextBreakSize();

        return this.loadUpcomingQueue(track).then((queue) => (
          this.queueSpeech(this.buildGroupBreak(completedGroup, queue, track), state.seek || 0)
        ));
      }

      this.groupHistory.push(track);
      this.tracksSinceBreak += 1;
      return libQ.resolve();
    });
  }

  queueSpeech(text, seekMilliseconds) {
    if (this.announcementMixActive) {
      this.logger.info('volumio_radio_dj: announcement_skipped_mixing');
      return libQ.resolve();
    }

    this.announcementMixActive = true;
    const announcement = this.synthesizeText(text);

    announcement.then(
      (outputFile) => {
        this.mixAnnouncement(outputFile, seekMilliseconds).then(
          (playbackSucceeded) => {
            if (playbackSucceeded) {
              this.advanceAnnouncerVoice();
            }
            this.removeLatestAnnouncement();
            this.announcementMixActive = false;
          },
          (error) => {
            this.logger.error(`volumio_radio_dj: announcement_mixing_failed ${error.message}`);
            this.removeLatestAnnouncement();
            this.announcementMixActive = false;
          },
        );
      },
      (error) => {
        this.announcementMixActive = false;
        this.logger.error(`volumio_radio_dj: announcement_failed ${error.message}`);
      },
    );

    return announcement;
  }

  loadMPDMetadata(state) {
    if (state.service !== 'mpd') {
      return libQ.resolve({});
    }

    const defer = libQ.defer();
    this.execFile(
      'mpc',
      ['-f', MPD_METADATA_FORMAT, 'current'],
      { timeout: 5000, windowsHide: true },
      (error, stdout) => {
        if (error) {
          this.logger.warn(`volumio_radio_dj: mpd_metadata_unavailable ${error.message}`);
          defer.resolve({});
          return;
        }

        const fields = stdout.replace(/\r/g, '').replace(/\n$/, '').split('\n');
        if (fields.length !== 8) {
          this.logger.warn('volumio_radio_dj: mpd_metadata_incomplete');
          defer.resolve({});
          return;
        }

        const [position, title, artist, albumArtist, album, date, publisher, file] = fields;
        const expectedFile = (state.uri || '').replace(/^(?:mnt|music-library)\//, '');
        if (expectedFile && file && expectedFile !== file) {
          this.logger.warn('volumio_radio_dj: mpd_metadata_track_mismatch');
          defer.resolve({});
          return;
        }

        const year = date.match(/\b(?:19|20)\d{2}\b/);
        defer.resolve({
          queuePosition: Number(position),
          title: title || state.title,
          artist: artist || state.artist,
          albumArtist: albumArtist || null,
          album: album || state.album,
          year: year ? year[0] : state.year || null,
          publisher: publisher || null,
        });
      },
    );
    return defer.promise;
  }

  loadMPDQueue(currentTrack) {
    if (currentTrack.service !== 'mpd') {
      return libQ.resolve([]);
    }

    const defer = libQ.defer();
    this.execFile(
      'mpc',
      ['-f', MPD_QUEUE_FORMAT, 'playlist'],
      { timeout: 5000, windowsHide: true },
      (error, stdout) => {
        if (error) {
          this.logger.warn(`volumio_radio_dj: mpd_queue_unavailable ${error.message}`);
          defer.resolve([]);
          return;
        }

        const lines = stdout.replace(/\r/g, '').trimEnd().split('\n').filter((line) => line);
        const tracks = [];
        for (const line of lines) {
          const fields = line.split(MPD_QUEUE_DELIMITER);
          if (fields.length !== 8) {
            this.logger.warn('volumio_radio_dj: mpd_queue_entry_incomplete');
            defer.resolve([]);
            return;
          }

          const [position, title, artist, albumArtist, album, date, publisher, file] = fields;
          const year = date.match(/\b(?:19|20)\d{2}\b/);
          tracks.push({
            position: Number(position),
            title,
            artist,
            albumArtist,
            album,
            year: year ? year[0] : null,
            publisher,
            uri: file,
          });
        }

        defer.resolve(tracks);
      },
    );
    return defer.promise;
  }

  loadUpcomingQueue(currentTrack) {
    if (typeof this.commandRouter.volumioGetQueue !== 'function') {
      return this.loadMPDQueue(currentTrack);
    }

    try {
      return Promise.resolve(this.commandRouter.volumioGetQueue())
        .then((queue) => {
          if (!Array.isArray(queue)) {
            throw new Error('Volumio returned an invalid queue');
          }
          return queue.map((track, position) => ({
            ...track,
            title: track.title || track.name || '',
            uri: track.uri || '',
            position,
          }));
        })
        .catch((error) => {
          this.logger.warn(`volumio_radio_dj: volumio_queue_unavailable ${error.message}`);
          return this.loadMPDQueue(currentTrack);
        });
    } catch (error) {
      this.logger.warn(`volumio_radio_dj: volumio_queue_unavailable ${error.message}`);
      return this.loadMPDQueue(currentTrack);
    }
  }

  buildGroupBreak(completedGroup, queue, currentTrack) {
    const announcements = [this.buildConciseRecap(completedGroup)];
    const provenance = this.buildProvenanceCallout(completedGroup);
    if (provenance) {
      announcements.push(provenance);
    }

    const currentFile = this.normalizeMPDFile(currentTrack.uri || '');
    const position = currentTrack.position;
    const positionUriMatches = Boolean(currentFile) &&
      Number.isInteger(position) && position >= 0 &&
      queue[position] &&
      this.normalizeMPDFile(queue[position].uri) === currentFile;
    const currentIndex = !currentFile
      ? -1
      : positionUriMatches
        ? position
        : queue.findIndex((track) => this.normalizeMPDFile(track.uri) === currentFile);
    const upcoming = currentIndex >= 0
      ? queue.slice(currentIndex + 1, currentIndex + 4)
      : [];
    const preview = upcoming.length
      ? this.buildUpcomingPreview(upcoming)
      : this.strings.COMING_UP_GENERIC;
    announcements.push(preview);

    const stationInfo = this.buildStationTimeAnnouncement();
    if (stationInfo) {
      announcements.push(stationInfo);
    }
    return announcements.join(' ');
  }

  buildConciseRecap(group) {
    const tracks = group.map((track) => {
      const recording = this.parseRecordingDetails(track.album || '');
      return {
        title: track.title || this.strings.UNKNOWN_TRACK,
        artist: track.artist || track.albumArtist || '',
        album: recording.album || '',
        year: track.year || '',
      };
    });

    const artistGroups = [];
    for (const track of tracks) {
      const key = track.artist.trim().toLowerCase();
      let artistGroup = artistGroups.find((item) => item.key === key);
      if (!artistGroup) {
        artistGroup = { key, artist: track.artist, titles: [] };
        artistGroups.push(artistGroup);
      }
      artistGroup.titles.push(track.title);
    }

    const summaries = artistGroups.map((artistGroup) => {
      const titles = this.formatTrackTitles(artistGroup.titles);
      return artistGroup.artist
        ? this.interpolate(this.strings.GROUP_TRACKS_BY_ARTIST, {
          tracks: titles,
          artist: artistGroup.artist,
        })
        : titles;
    });

    const albums = [...new Set(tracks.map((track) => track.album).filter((album) => album))];
    let albumSuffix = '';
    if (albums.length === 1 && tracks.every((track) => track.album)) {
      const years = [...new Set(tracks.map((track) => track.year).filter((year) => year))];
      const albumTemplate = years.length === 1
        ? this.strings.GROUP_FROM_ALBUM_YEAR
        : this.strings.GROUP_FROM_ALBUM;
      albumSuffix = this.interpolate(albumTemplate, {
        year: years[0] || '',
        album: albums[0],
      });
    }

    return this.interpolate(this.strings.GROUP_RECAP, {
      tracks: this.formatTrackList(summaries),
      album: albumSuffix,
    });
  }

  formatTrackTitles(titles) {
    if (titles.length <= 4) {
      return this.formatTrackList(titles);
    }
    return this.interpolate(this.strings.TRACKS_AND_MORE, {
      tracks: this.formatTrackList(titles.slice(0, 3)),
      count: titles.length - 3,
    });
  }

  buildProvenanceCallout(group) {
    if (!this.getProvenanceCalloutsEnabled()) {
      return '';
    }
    this.breaksSinceProvenance += 1;
    const allowedSources = new Set([
      'RECORDING_SOURCE_REEL_TO_REEL',
      'RECORDING_SOURCE_78_RPM',
      'RECORDING_SOURCE_45_RPM',
    ]);
    const candidates = [...new Set(group.map((track) => {
      const recording = this.parseRecordingDetails(track.album || '');
      if (recording.lossless && !recording.sourceKey) {
        return this.strings.RECORDING_LOSSLESS;
      }
      return allowedSources.has(recording.sourceKey)
        ? this.formatRecordingDescription(recording)
        : null;
    }).filter(Boolean))].filter((detail) => detail !== this.lastProvenanceCallout);

    if (!candidates.length || this.breaksSinceProvenance <= PROVENANCE_BREAK_COOLDOWN ||
        this.random() >= PROVENANCE_CALLOUT_CHANCE) {
      return '';
    }

    const detail = candidates[Math.floor(this.random() * candidates.length)];
    this.breaksSinceProvenance = 0;
    this.lastProvenanceCallout = detail;
    return this.interpolate(this.strings.PROVENANCE_CALLOUT, { detail });
  }

  buildUpcomingPreview(upcoming) {
    const artists = [...new Set(upcoming
      .map((track) => track.artist || track.albumArtist || '')
      .map((artist) => artist.trim())
      .filter((artist) => artist))];

    if (artists.length === 1 && upcoming.length > 1) {
      return this.interpolate(this.strings.COMING_UP_MORE_FROM, {
        artist: artists[0],
      });
    }
    if (artists.length > 1) {
      return this.interpolate(this.strings.COMING_UP_ARTISTS, {
        artists: this.formatTrackList(artists),
      });
    }

    return this.interpolate(this.strings.COMING_UP, {
      tracks: this.formatTrackList(upcoming.map((track) => this.buildUpcomingTrackSummary(track))),
    });
  }

  buildUpcomingTrackSummary(track) {
    const title = track.title || track.name || this.strings.UNKNOWN_TRACK;
    const artist = track.artist || track.albumArtist;
    if (!artist) {
      return title;
    }
    return `${title} ${this.interpolate(
      this.strings.ANNOUNCEMENT_BY_ARTIST,
      { artist },
    )}`;
  }

  buildStationTimeAnnouncement() {
    const intervalMinutes = this.getStationReminderIntervalMinutes();
    if (intervalMinutes === 0) {
      return '';
    }

    const now = this.now();
    const intervalMilliseconds = intervalMinutes * 60 * 1000;
    if (now - this.lastStationReminderAt < intervalMilliseconds) {
      return '';
    }

    const time = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(now));
    this.lastStationReminderAt = now;
    return [
      this.interpolate(this.strings.STATION_IDENTIFICATION, {
        stationName: this.getStationName(),
      }),
      this.interpolate(this.strings.TIME_ANNOUNCEMENT, { time }),
    ].join(' ');
  }

  formatTrackList(tracks) {
    if (tracks.length < 2) {
      return tracks[0] || '';
    }
    if (tracks.length === 2) {
      return this.interpolate(this.strings.TRACK_LIST_PAIR, {
        first: tracks[0],
        second: tracks[1],
      });
    }
    return this.interpolate(this.strings.TRACK_LIST_MANY, {
      items: tracks.slice(0, -1).join(', '),
      last: tracks[tracks.length - 1],
    });
  }

  normalizeMPDFile(uri) {
    return uri.replace(/^(?:mnt|music-library)\//, '');
  }

  buildAnnouncement(state) {
    const title = state.title || this.strings.UNKNOWN_TRACK;
    const artist = state.artist || null;
    const albumArtist = state.albumArtist || null;
    const recording = this.parseRecordingDetails(state.album || '');
    const clauses = [this.interpolate(this.strings.ANNOUNCEMENT_NOW_PLAYING, { title })];

    if (artist) {
      clauses[0] += ` ${this.interpolate(this.strings.ANNOUNCEMENT_BY_ARTIST, { artist })}`;
    } else if (albumArtist) {
      clauses[0] += ` ${this.interpolate(this.strings.ANNOUNCEMENT_BY_ARTIST, { artist: albumArtist })}`;
    }
    clauses[0] += '.';

    if (recording.album) {
      const albumTemplate = state.year
        ? this.strings.ANNOUNCEMENT_FROM_ALBUM_YEAR
        : this.strings.ANNOUNCEMENT_FROM_ALBUM;
      clauses.push(this.interpolate(albumTemplate, {
        year: state.year || '',
        album: recording.album,
      }));
    }
    if (albumArtist && artist && albumArtist.toLowerCase() !== artist.toLowerCase()) {
      clauses.push(this.interpolate(this.strings.ANNOUNCEMENT_ALBUM_ARTIST, { albumArtist }));
    }
    if (state.publisher) {
      clauses.push(this.interpolate(this.strings.ANNOUNCEMENT_PUBLISHER, {
        publisher: state.publisher,
      }));
    }
    const recordingDescription = this.formatRecordingDescription(recording);
    if (recordingDescription) {
      clauses.push(this.interpolate(this.strings.ANNOUNCEMENT_RECORDING_SOURCE, {
        recordingDescription,
      }));
    }

    return clauses.join(' ');
  }

  parseRecordingDetails(album) {
    const suffix = album.match(/\s*\(([^()]*)\)\s*$/);
    if (!suffix) {
      return { album, description: null };
    }

    const descriptor = suffix[1];
    const hasSource = /\b(?:LP|vinyl|reel[- ]to[- ]reel|78\s*RPM|45\s*RPM|HD\s*Tracks?|MP3|CD)\b/i
      .test(descriptor);
    const resolution = this.readAudioResolution(descriptor);
    const lossless = /\blossless\b/i.test(descriptor);

    if (!hasSource && !resolution && !lossless) {
      return { album, sourceKey: null, resolution: null, lossless: false, bitrate: null };
    }

    let sourceKey = null;
    if (/reel[- ]to[- ]reel/i.test(descriptor)) {
      sourceKey = 'RECORDING_SOURCE_REEL_TO_REEL';
    } else if (/\b78\s*RPM\b/i.test(descriptor)) {
      sourceKey = 'RECORDING_SOURCE_78_RPM';
    } else if (/\b45\s*RPM\b/i.test(descriptor)) {
      sourceKey = 'RECORDING_SOURCE_45_RPM';
    } else if (/\b(?:LP|vinyl)\b/i.test(descriptor)) {
      sourceKey = 'RECORDING_SOURCE_LP';
    } else if (/\bHD\s*Tracks?\b/i.test(descriptor)) {
      sourceKey = 'RECORDING_SOURCE_HDTRACKS';
    } else if (/\bMP3\b/i.test(descriptor)) {
      sourceKey = 'RECORDING_SOURCE_MP3';
    } else if (/\bCD\b/i.test(descriptor)) {
      sourceKey = 'RECORDING_SOURCE_CD';
    }

    return {
      album: album.slice(0, suffix.index).trim(),
      sourceKey,
      resolution,
      lossless,
    };
  }

  formatRecordingDescription(recording) {
    let source = recording.sourceKey
      ? this.strings[recording.sourceKey]
      : null;

    if (recording.resolution) {
      const quality = this.getAudioQuality(recording.resolution);
      if (recording.sourceKey === 'RECORDING_SOURCE_CD' && quality === 'cd') {
        return this.strings.RECORDING_CD_QUALITY;
      }
      if (recording.sourceKey === 'RECORDING_SOURCE_MP3') {
        return source;
      }
      if (source && quality) {
        return this.interpolate(this.strings.RECORDING_SOURCE_AUDIO_QUALITY, {
          source,
          quality: this.strings[`RECORDING_QUALITY_${quality.toUpperCase()}`],
        });
      }
      if (!source && quality) {
        return this.interpolate(this.strings.RECORDING_DIGITAL_QUALITY, {
          quality: this.strings[`RECORDING_QUALITY_${quality.toUpperCase()}`],
        });
      }
    } else if (!source && recording.lossless) {
      return this.strings.RECORDING_LOSSLESS;
    }

    return source;
  }

  getAudioQuality(resolution) {
    if (resolution.bits === '16' && resolution.rate === '44.1') {
      return 'cd';
    }
    if (Number(resolution.bits) >= 24 || Number(resolution.rate) >= 88.2) {
      return 'high_definition';
    }
    return null;
  }

  readAudioResolution(descriptor) {
    const compact = descriptor.match(/\b(24096|24192|16044)\b/);
    const standard = descriptor.match(
      /\b(16|24)\s*(?:[-,/]\s*|\s+bit\s*[, ]+)(44(?:\.1)?|48|88(?:\.2)?|96|176(?:\.4)?|192)\b/i,
    );
    if (!standard && !compact) {
      return null;
    }

    const bits = standard
      ? standard[1]
      : compact[0].startsWith('16') ? '16' : '24';
    const rawRate = standard
      ? standard[2]
      : compact[0].endsWith('044') ? '44'
        : compact[0].endsWith('192') ? '192' : '96';
    const rate = rawRate.replace(/^44$/, '44.1').replace(/^88$/, '88.2').replace(/^176$/, '176.4');
    return { bits, rate };
  }

  interpolate(template, values) {
    return Object.keys(values).reduce(
      (text, key) => text.replaceAll(`{${key}}`, String(values[key])),
      template,
    );
  }

  synthesizeAnnouncement(state) {
    return this.synthesizeText(this.buildAnnouncement(state));
  }

  getSelectedPiperVoice() {
    const mode = this.getVoiceMode();
    if (mode === 'female') {
      return PIPER_VOICES[0];
    }
    if (mode === 'male') {
      return PIPER_VOICES[1];
    }
    return PIPER_VOICES[this.piperVoiceIndex % PIPER_VOICES.length];
  }

  getNextPiperVoice() {
    const voice = this.getSelectedPiperVoice();
    this.piperVoiceIndex += 1;
    return voice;
  }

  getSelectedGoogleVoice() {
    const mode = this.getVoiceMode();
    if (mode === 'female') {
      return GOOGLE_VOICES[1];
    }
    if (mode === 'male') {
      return GOOGLE_VOICES[0];
    }
    return GOOGLE_VOICES[this.googleVoiceIndex % GOOGLE_VOICES.length];
  }

  getSelectedAnnouncementVoice() {
    return this.getTtsEngine() === 'google'
      ? this.getSelectedGoogleVoice()
      : this.getSelectedPiperVoice();
  }

  advanceAnnouncerVoice() {
    if (this.getVoiceMode() !== 'alternate' || !this.synthesizedAnnouncementVoice) {
      return;
    }
    if (this.synthesizedAnnouncementVoice.provider === 'google') {
      this.googleVoiceIndex += 1;
    } else if (this.synthesizedAnnouncementVoice.provider === 'piper') {
      this.piperVoiceIndex += 1;
    }
  }

  prepareAnnouncementText(text, engine = this.getTtsEngine()) {
    let prepared = String(text);
    if (engine !== 'piper') {
      return prepared;
    }
    for (const [source, replacement] of PRONUNCIATION_SUBSTITUTIONS) {
      prepared = prepared.replaceAll(source, replacement);
    }
    return prepared;
  }

  synthesizeText(text, options = {}) {
    const defer = libQ.defer();
    const outputDirectory = path.join(os.tmpdir(), 'volumio-radio-dj');
    const outputFile = path.join(outputDirectory, `announcement-${Date.now()}.wav`);
    fs.mkdirSync(outputDirectory, { recursive: true });

    const engine = options.engine || this.getTtsEngine();
    const selectedVoice = options.voice || this.getSelectedAnnouncementVoice();
    const spokenText = this.prepareAnnouncementText(text, engine);
    if (!options.test) {
      this.synthesizedAnnouncementVoice = selectedVoice;
    }
    const cachePath = this.getAnnouncementCachePath(spokenText, selectedVoice);

    if (fs.existsSync(cachePath)) {
      try {
        fs.copyFileSync(cachePath, outputFile);
        this.removeLatestAnnouncement();
        this.latestAnnouncementFile = outputFile;
        this.logger.info(`volumio_radio_dj: announcement_cache_hit ${JSON.stringify({
          engine,
          voice: selectedVoice.name,
        })}`);
        defer.resolve(outputFile);
      } catch (error) {
        this.logger.warn(`volumio_radio_dj: announcement_cache_read_failed ${error.message}`);
        defer.reject(error);
      }
      return defer.promise;
    }

    if (engine === 'google') {
      if (!this.googleCredentialsAvailable()) {
        this.googleCredentialStatus = 'not_configured';
        this.lastSynthesisFallback = 'Google credentials are not configured';
        this.logger.warn('volumio_radio_dj: google_credentials_missing');
        this.synthesizeLocally(
          defer,
          spokenText,
          outputFile,
          this.getAnnouncementCachePath(spokenText, this.getSelectedPiperVoice()),
        );
        return defer.promise;
      }
      if (!this.canUseGoogleCharacters(spokenText.length)) {
        this.logger.warn('volumio_radio_dj: google_character_limit_reached');
        this.lastSynthesisFallback = 'Google character fallback threshold or limit reached';
        this.synthesizeLocally(
          defer,
          spokenText,
          outputFile,
          this.getAnnouncementCachePath(spokenText, this.getSelectedPiperVoice()),
        );
        return defer.promise;
      }
      this.synthesizeWithGoogle(
        defer,
        spokenText,
        outputFile,
        cachePath,
        selectedVoice,
        () => this.synthesizeLocally(
          defer,
          spokenText,
          outputFile,
          this.getAnnouncementCachePath(spokenText, this.getSelectedPiperVoice()),
        ),
      );
      return defer.promise;
    }

    this.lastSynthesisFallback = null;
    this.synthesizeLocally(defer, spokenText, outputFile, cachePath);
    return defer.promise;
  }

  synthesizeLocally(defer, text, outputFile, cachePath) {
    const piperDirectory = '/opt/volumio-radio-dj/piper';
    const piperExecutable = path.join(piperDirectory, 'piper', 'piper');
    const selectedVoice = this.getSelectedPiperVoice();
    this.synthesizedAnnouncementVoice = selectedVoice;
    const voicePath = (voice) => path.join(
      piperDirectory,
      'voices',
      `${voice.name}.onnx`,
    );
    const availableVoice = (voice) => fs.existsSync(voicePath(voice)) &&
      fs.existsSync(`${voicePath(voice)}.json`);

    if (fs.existsSync(piperExecutable) && availableVoice(selectedVoice)) {
      this.synthesizeWithPiper(
        defer,
        text,
        outputFile,
        piperExecutable,
        voicePath(selectedVoice),
        `${voicePath(selectedVoice)}.json`,
        piperDirectory,
        selectedVoice.name,
        cachePath,
        text,
      );
      return;
    }

    const fallbackVoice = PIPER_VOICES.find(availableVoice);
    if (fs.existsSync(piperExecutable) && fallbackVoice) {
      this.logger.warn(`volumio_radio_dj: piper_voice_unavailable ${selectedVoice.name}`);
      this.synthesizeWithPiper(
        defer,
        text,
        outputFile,
        piperExecutable,
        voicePath(fallbackVoice),
        `${voicePath(fallbackVoice)}.json`,
        piperDirectory,
        fallbackVoice.name,
        cachePath,
        text,
      );
      return;
    }

    this.execFile(
      'espeak-ng',
      ['-v', 'en-us', '-w', outputFile, text],
      { timeout: 15000, windowsHide: true },
      (error) => {
        if (error) {
          this.logger.error(`volumio_radio_dj: announcement_synthesis_failed ${error.message}`);
          defer.reject(error);
          return;
        }

        try {
          this.addAnnouncementLeadIn(outputFile);
          this.cacheAnnouncement(outputFile, cachePath);
        } catch (preparationError) {
          this.logger.error(`volumio_radio_dj: announcement_audio_preparation_failed ${preparationError.message}`);
          defer.reject(preparationError);
          return;
        }

        this.removeLatestAnnouncement();
        this.latestAnnouncementFile = outputFile;
        this.logger.info(`volumio_radio_dj: announcement_created ${JSON.stringify({
          text,
          file: outputFile,
          engine: 'espeak-ng',
          voice: 'en-us',
        })}`);
        defer.resolve(outputFile);
      },
    );
  }

  synthesizeWithPiper(
    defer,
    text,
    outputFile,
    executable,
    model,
    config,
    piperDirectory,
    voiceName = PIPER_VOICES[0].name,
    cachePath,
    spokenText,
  ) {
    const environment = { ...process.env };
    environment.LD_LIBRARY_PATH = path.join(piperDirectory, 'piper');

    const child = this.spawn(
      executable,
      [
        '--model',
        model,
        '--config',
        config,
        '--output_file',
        outputFile,
      ],
      {
        env: environment,
        stdio: ['pipe', 'ignore', 'pipe'],
        windowsHide: true,
      },
    );
    this.activeSynthesis = child;

    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.stdin.on('error', (error) => {
      this.logger.error(`volumio_radio_dj: piper_input_failed ${error.message}`);
    });
    child.stdin.end(text);

    child.on('error', (error) => {
      this.activeSynthesis = null;
      this.logger.error(`volumio_radio_dj: piper_synthesis_failed ${error.message}`);
      defer.reject(error);
    });
    child.on('close', (code) => {
      this.activeSynthesis = null;
      if (code !== 0) {
        const error = new Error(stderr.trim() || `Piper exited with code ${code}`);
        this.logger.error(`volumio_radio_dj: piper_synthesis_failed ${error.message}`);
        defer.reject(error);
        return;
      }

      try {
        this.addAnnouncementLeadIn(outputFile);
        this.cacheAnnouncement(outputFile, cachePath);
      } catch (preparationError) {
        this.removeLatestAnnouncement();
        this.logger.error(`volumio_radio_dj: announcement_audio_preparation_failed ${preparationError.message}`);
        defer.reject(preparationError);
        return;
      }

      this.removeLatestAnnouncement();
      this.latestAnnouncementFile = outputFile;
      this.logger.info(`volumio_radio_dj: announcement_created ${JSON.stringify({
        text: spokenText,
        file: outputFile,
        engine: 'piper',
        voice: voiceName,
      })}`);
      defer.resolve(outputFile);
    });
  }

  synthesizeWithGoogle(
    defer,
    text,
    outputFile,
    cachePath,
    voice,
    fallback,
  ) {
    const requestBody = JSON.stringify({
      input: { text },
      voice: {
        languageCode: 'en-US',
        name: voice.name,
        ssmlGender: voice.gender,
      },
      audioConfig: {
        audioEncoding: 'LINEAR16',
        speakingRate: 1,
        pitch: 0,
      },
    });
    this.getGoogleAccessToken().then(
      (accessToken) => {
        this.reserveGoogleCharacters(text.length);
        const endpoint = 'https://texttospeech.googleapis.com/v1/text:synthesize';
        const request = this.httpsRequest(
          endpoint,
          {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(requestBody),
            },
          },
          (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => {
          const responseText = Buffer.concat(chunks).toString('utf8');
          if (response.statusCode < 200 || response.statusCode >= 300) {
            this.logger.warn(`volumio_radio_dj: google_tts_failed ${response.statusCode}`);
            fallback();
            return;
          }
          try {
            const result = JSON.parse(responseText);
            if (!result.audioContent) {
              throw new Error('Google TTS returned no audio content');
            }
            fs.writeFileSync(outputFile, Buffer.from(result.audioContent, 'base64'));
            this.addAnnouncementLeadIn(outputFile);
            this.cacheAnnouncement(outputFile, cachePath);
            this.removeLatestAnnouncement();
            this.latestAnnouncementFile = outputFile;
            this.logger.info(`volumio_radio_dj: announcement_created ${JSON.stringify({
              text,
              file: outputFile,
              engine: 'google',
              voice: voice.name,
            })}`);
            this.lastSynthesisFallback = null;
            defer.resolve(outputFile);
          } catch (error) {
            this.logger.warn(`volumio_radio_dj: google_tts_audio_failed ${error.message}`);
            fallback();
          }
        });
          },
        );
        request.on('error', (error) => {
          this.logger.warn(`volumio_radio_dj: google_tts_request_failed ${error.message}`);
          fallback();
        });
        request.setTimeout(15000, () => {
          request.destroy(new Error('Google TTS request timed out'));
        });
        request.write(requestBody);
        request.end();
      },
      (error) => {
        this.googleCredentialStatus = 'authentication_failed';
        this.logger.warn(`volumio_radio_dj: google_authentication_failed ${error.message}`);
        fallback();
      },
    );
  }

  async getGoogleAccessToken() {
    if (!this.googleCredentialsAvailable()) {
      throw new Error('Google credentials are not configured');
    }
    const auth = this.googleAuth || new GoogleAuth({
      keyFilename: GOOGLE_CREDENTIAL_PATH,
      scopes: GOOGLE_AUTH_SCOPES,
    });
    this.googleAuth = auth;
    const client = await auth.getClient();
    const accessToken = await client.getAccessToken();
    if (!accessToken || !accessToken.token) {
      throw new Error('Google did not return an access token');
    }
    this.googleCredentialStatus = 'configured';
    return accessToken.token;
  }

  getAnnouncementCachePath(text, voice) {
    const key = crypto
      .createHash('sha256')
      .update(JSON.stringify({
        provider: voice.provider,
        voice: voice.name,
        text,
        pronunciationRuleVersion: PRONUNCIATION_RULE_VERSION,
        audioEncoding: voice.provider === 'google' ? 'LINEAR16' : 'WAV_PCM',
        speakingRate: voice.provider === 'google' ? 1 : null,
        pitch: voice.provider === 'google' ? 0 : null,
        cacheVersion: 2,
      }))
      .digest('hex');
    const cacheDirectory = this.getAnnouncementCacheDirectory();
    return path.join(cacheDirectory, `${key}.wav`);
  }

  getAnnouncementCacheDirectory() {
    const cacheDirectory = path.join(GOOGLE_CREDENTIAL_DIRECTORY, 'cache');
    fs.mkdirSync(cacheDirectory, { recursive: true, mode: 0o700 });
    fs.chmodSync(cacheDirectory, 0o700);
    return cacheDirectory;
  }

  cacheAnnouncement(outputFile, cachePath) {
    if (!cachePath) {
      return;
    }
    fs.copyFileSync(outputFile, cachePath);
    fs.chmodSync(cachePath, 0o600);
    this.cleanupAnnouncementCache();
  }

  cleanupAnnouncementCache() {
    const cacheDirectory = this.getAnnouncementCacheDirectory();
    const entries = fs.readdirSync(cacheDirectory, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.wav'))
      .map((entry) => {
        const filePath = path.join(cacheDirectory, entry.name);
        const stat = fs.statSync(filePath);
        return { filePath, modifiedAt: stat.mtimeMs };
      })
      .sort((left, right) => right.modifiedAt - left.modifiedAt);
    const now = this.now();
    entries.forEach((entry, index) => {
      if (index >= ANNOUNCEMENT_CACHE_MAX_ENTRIES ||
          now - entry.modifiedAt > ANNOUNCEMENT_CACHE_MAX_AGE_MS) {
        try {
          fs.unlinkSync(entry.filePath);
        } catch (error) {
          if (error.code !== 'ENOENT') {
            this.logger.warn(`volumio_radio_dj: announcement_cache_cleanup_failed ${error.message}`);
          }
        }
      }
    });
  }

  canUseGoogleCharacters(characterCount) {
    const limit = this.getGoogleMonthlyCharacterLimit();
    if (limit === 0) {
      return true;
    }
    const threshold = this.getGoogleFallbackThresholdPercent();
    const fallbackCeiling = Math.floor(limit * threshold / 100);
    return this.getGoogleCharactersUsed() + characterCount <= fallbackCeiling;
  }

  recordGoogleCharacters(characterCount) {
    const month = this.getGoogleUsageMonth();
    const used = this.getGoogleCharactersUsed();
    this.config.set('googleCharacterUsageMonth', month);
    this.config.set('googleCharactersUsed', used + characterCount);
  }

  reserveGoogleCharacters(characterCount) {
    this.recordGoogleCharacters(characterCount);
  }

  addAnnouncementLeadIn(outputFile) {
    const wav = fs.readFileSync(outputFile);
    const format = { audioFormat: null, sampleRate: null, blockAlign: null };
    let dataOffset = null;
    let dataSizeOffset = null;
    let dataSize = null;

    if (wav.length < 12 || wav.toString('ascii', 0, 4) !== 'RIFF' ||
        wav.toString('ascii', 8, 12) !== 'WAVE') {
      throw new Error('Announcement audio is not a RIFF/WAVE file');
    }

    for (let offset = 12; offset + 8 <= wav.length;) {
      const chunkSize = wav.readUInt32LE(offset + 4);
      const chunkDataOffset = offset + 8;
      if (chunkSize > wav.length - chunkDataOffset) {
        throw new Error('Announcement WAV contains a truncated chunk');
      }

      const chunkId = wav.toString('ascii', offset, offset + 4);
      if (chunkId === 'fmt ') {
        if (chunkSize < 16) {
          throw new Error('Announcement WAV has an incomplete format chunk');
        }
        format.audioFormat = wav.readUInt16LE(chunkDataOffset);
        format.sampleRate = wav.readUInt32LE(chunkDataOffset + 4);
        format.blockAlign = wav.readUInt16LE(chunkDataOffset + 12);
      } else if (chunkId === 'data') {
        dataOffset = chunkDataOffset;
        dataSizeOffset = offset + 4;
        dataSize = chunkSize;
      }

      offset = chunkDataOffset + chunkSize + (chunkSize % 2);
    }

    if (format.audioFormat !== 1 || !format.sampleRate || !format.blockAlign ||
        dataOffset === null || dataSizeOffset === null || dataSize === null) {
      throw new Error('Announcement WAV must contain PCM format and audio data');
    }

    const silenceFrames = Math.round(format.sampleRate * ANNOUNCEMENT_LEAD_IN_MS / 1000);
    const silence = Buffer.alloc(silenceFrames * format.blockAlign);
    const paddedWav = Buffer.concat([
      wav.subarray(0, dataOffset),
      silence,
      wav.subarray(dataOffset),
    ]);
    paddedWav.writeUInt32LE(dataSize + silence.length, dataSizeOffset);
    paddedWav.writeUInt32LE(paddedWav.length - 8, 4);
    fs.writeFileSync(outputFile, paddedWav);
  }

  async mixAnnouncement(outputFile, seekMilliseconds) {
    const pause = await this.runExecFile('mpc', ['pause']);
    if (!pause.success) {
      this.logger.warn(`volumio_radio_dj: mpd_pause_failed ${pause.error.message}`);
    }

    const playback = await this.runExecFile('aplay', ['-q', outputFile], 90000);
    if (!playback.success) {
      this.logger.error(`volumio_radio_dj: announcement_playback_failed ${playback.error.message}`);
    }

    const resume = await this.runExecFile('mpc', ['play']);
    if (!resume.success) {
      this.logger.warn(`volumio_radio_dj: mpd_resume_failed ${resume.error.message}`);
    }

    const seekSeconds = Math.max(0, Math.floor(seekMilliseconds / 1000));
    if (seekSeconds > 0) {
      await this.runExecFile('mpc', ['seek', String(seekSeconds)]);
    }

    this.logger.info(`volumio_radio_dj: announcement_playback_complete ${JSON.stringify({
      file: outputFile,
      resumeSeekSeconds: seekSeconds,
    })}`);
    return playback.success;
  }

  runExecFile(command, args, timeout = 15000) {
    return new Promise((resolve) => {
      this.execFile(
        command,
        args,
        { timeout, windowsHide: true },
        (error) => resolve(error
          ? { success: false, error }
          : { success: true }),
      );
    });
  }

  removeLatestAnnouncement() {
    if (!this.latestAnnouncementFile) {
      return;
    }

    try {
      fs.unlinkSync(this.latestAnnouncementFile);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        this.logger.warn(`volumio_radio_dj: announcement_cleanup_failed ${error.message}`);
      }
    }
    this.latestAnnouncementFile = null;
  }

  getUIConfig() {
    const lang = this.commandRouter.sharedVars.get('language_code');
    return this.commandRouter
      .i18nJson(
        this.file(`i18n/strings_${lang}.json`),
        this.file('i18n/strings_en.json'),
        this.file('UIConfig.json'),
      )
      .then((uiconf) => {
        return this.checkGoogleAuthentication().then(() => uiconf);
      })
      .then((uiconf) => {
        const values = {
          pluginVersion: PLUGIN_VERSION,
          stationName: this.getStationName(),
          minimumTracksBetweenBreaks: this.getBreakRange().minimum,
          maximumTracksBetweenBreaks: this.getBreakRange().maximum,
          stationReminderIntervalMinutes: this.getStationReminderIntervalMinutes(),
          voiceMode: this.getVoiceMode(),
          ttsEngine: this.getTtsEngine(),
          googleMonthlyCharacterLimit: this.getGoogleMonthlyCharacterLimit(),
          googleFallbackThresholdPercent: this.getGoogleFallbackThresholdPercent(),
          googleCredentialStatus: this.getGoogleCredentialStatusLabel(),
          piperStatus: this.getPiperStatusLabel(),
          removeGoogleCredentials: false,
          provenanceCalloutsEnabled: this.getProvenanceCalloutsEnabled(),
        };
        const usage = this.getGoogleUsageSummary();
        values.googleUsageConsumed = usage.used.toLocaleString();
        values.googleUsageAllowance = usage.allowance.toLocaleString();
        values.googleUsageRemaining = usage.remaining.toLocaleString();
        values.googleUsagePercentage = `${usage.percentage}%`;
        values.googleEffectiveEngine = usage.effectiveEngine === 'google'
          ? 'Google Chirp 3 HD'
          : 'Piper (offline fallback)';
        values.googleUsageStatus = usage.warning === '90_percent'
          ? this.strings.GOOGLE_USAGE_WARNING_90
          : usage.warning === '80_percent'
            ? this.strings.GOOGLE_USAGE_WARNING_80
            : this.strings.GOOGLE_USAGE_STATUS_NORMAL;
        if (this.getTtsEngine() !== 'google') {
          uiconf.sections.forEach((section) => {
            section.content = section.content.filter((field) => ![
              'googleCredentialStatus',
              'removeGoogleCredentials',
              'googleMonthlyCharacterLimit',
              'googleFallbackThresholdPercent',
              'testGoogleConnection',
              'testGoogleKore',
              'testGoogleCharon',
              'googleUsageConsumed',
              'googleUsageAllowance',
              'googleUsageRemaining',
              'googleUsagePercentage',
              'googleUsageStatus',
              'googleEffectiveEngine',
            ].includes(field.id));
          });
        } else {
          uiconf.sections.forEach((section) => {
            section.content = section.content.filter((field) => field.id !== 'testPiperVoice');
          });
        }
        for (const section of uiconf.sections) {
          for (const field of section.content) {
            if (Object.hasOwn(values, field.id)) {
              if (field.element === 'select') {
                const option = field.options.find((item) => item.value === values[field.id]);
                if (!option) {
                  throw new Error(`No UI option configured for ${field.id}`);
                }
                field.value = option;
              } else {
                field.value = values[field.id];
              }
            }
          }
        }
        return uiconf;
      });
  }

  saveSettings(data) {
    const settings = data || {};
    const stationName = typeof settings.stationName === 'string'
      ? settings.stationName.trim()
      : '';
    const minimum = Number(settings.minimumTracksBetweenBreaks);
    const maximum = Number(settings.maximumTracksBetweenBreaks);
    const selectedValue = (value) => (
      value && typeof value === 'object' && Object.hasOwn(value, 'value')
        ? value.value
        : value
    );
    const stationReminderIntervalMinutes = Object.hasOwn(
      settings,
      'stationReminderIntervalMinutes',
    )
      ? Number(selectedValue(settings.stationReminderIntervalMinutes))
      : this.getStationReminderIntervalMinutes();
    const voiceMode = Object.hasOwn(settings, 'voiceMode')
      ? selectedValue(settings.voiceMode)
      : this.getVoiceMode();
    const ttsEngine = Object.hasOwn(settings, 'ttsEngine')
      ? selectedValue(settings.ttsEngine)
      : this.getTtsEngine();
    const googleMonthlyCharacterLimit = Object.hasOwn(settings, 'googleMonthlyCharacterLimit')
      ? Number(settings.googleMonthlyCharacterLimit)
      : this.getGoogleMonthlyCharacterLimit();
    const googleFallbackThresholdPercent = Object.hasOwn(
      settings,
      'googleFallbackThresholdPercent',
    )
      ? Number(settings.googleFallbackThresholdPercent)
      : this.getGoogleFallbackThresholdPercent();
    const removeGoogleCredentials = Object.hasOwn(settings, 'removeGoogleCredentials')
      ? settings.removeGoogleCredentials
      : false;
    const provenanceCalloutsEnabled = Object.hasOwn(settings, 'provenanceCalloutsEnabled')
      ? settings.provenanceCalloutsEnabled
      : this.getProvenanceCalloutsEnabled();
    if (!stationName || !Number.isInteger(minimum) || !Number.isInteger(maximum) ||
        minimum < 1 || maximum > MAX_TRACKS_BETWEEN_BREAKS || minimum > maximum ||
        !STATION_REMINDER_INTERVALS_MINUTES.includes(stationReminderIntervalMinutes) ||
        !VOICE_MODES.includes(voiceMode) || !TTS_ENGINES.includes(ttsEngine) ||
        !Number.isInteger(googleMonthlyCharacterLimit) ||
        googleMonthlyCharacterLimit < 0 ||
        !Number.isInteger(googleFallbackThresholdPercent) ||
        googleFallbackThresholdPercent < 1 || googleFallbackThresholdPercent > 100 ||
        typeof removeGoogleCredentials !== 'boolean' ||
        typeof provenanceCalloutsEnabled !== 'boolean') {
      this.commandRouter.pushToastMessage(
        'error',
        this.strings.PLUGIN_NAME,
        this.strings.INVALID_SETTINGS,
      );
      return libQ.reject(new Error(this.strings.INVALID_SETTINGS));
    }

    this.config.set('stationName', stationName);
    this.config.set('minimumTracksBetweenBreaks', minimum);
    this.config.set('maximumTracksBetweenBreaks', maximum);
    if (stationReminderIntervalMinutes !== this.getStationReminderIntervalMinutes()) {
      this.lastStationReminderAt = this.now();
    }
    if (voiceMode !== this.getVoiceMode()) {
      this.piperVoiceIndex = 0;
      this.googleVoiceIndex = 0;
    }
    if (provenanceCalloutsEnabled !== this.getProvenanceCalloutsEnabled()) {
      this.breaksSinceProvenance = 0;
    }
    this.config.set('stationReminderIntervalMinutes', stationReminderIntervalMinutes);
    this.config.set('voiceMode', voiceMode);
    this.config.set('ttsEngine', ttsEngine);
    this.config.set('googleMonthlyCharacterLimit', googleMonthlyCharacterLimit);
    this.config.set('googleFallbackThresholdPercent', googleFallbackThresholdPercent);
    this.config.set('provenanceCalloutsEnabled', provenanceCalloutsEnabled);
    if (removeGoogleCredentials) {
      try {
        this.removeGoogleCredentials();
      } catch (error) {
        this.logger.error(`volumio_radio_dj: google_credentials_remove_failed ${error.message}`);
        this.commandRouter.pushToastMessage(
          'error',
          this.strings.PLUGIN_NAME,
          this.strings.GOOGLE_CREDENTIAL_REMOVE_FAILED,
        );
        return libQ.reject(error);
      }
    }
    this.nextBreakSize = this.chooseNextBreakSize();
    this.commandRouter.pushToastMessage(
      'success',
      this.strings.PLUGIN_NAME,
      this.strings.SAVED,
    );
    return libQ.resolve();
  }

  runGoogleConnectionTest() {
    const defer = libQ.defer();
    this.checkGoogleAuthentication()
      .then((status) => {
        if (status !== 'configured') {
          throw new Error(this.strings.GOOGLE_CONNECTION_TEST_FAILED);
        }
        return this.synthesizeText('Google API connection test.', {
          engine: 'google',
          voice: GOOGLE_VOICES[0],
          test: true,
        });
      })
      .then((outputFile) => {
        fs.unlinkSync(outputFile);
        this.removeLatestAnnouncement();
        this.commandRouter.pushToastMessage(
          'success',
          this.strings.PLUGIN_NAME,
          this.strings.GOOGLE_CONNECTION_TEST_SUCCESS,
        );
        defer.resolve();
      })
      .catch((error) => {
        this.removeLatestAnnouncement();
        this.commandRouter.pushToastMessage(
          'error',
          this.strings.PLUGIN_NAME,
          this.strings.GOOGLE_CONNECTION_TEST_FAILED,
        );
        defer.reject(error);
      });
    return defer.promise;
  }

  testGoogleConnection() {
    if (this.testActionInProgress) {
      return libQ.reject(new Error(this.strings.TEST_ACTION_IN_PROGRESS));
    }
    this.testActionInProgress = true;
    const promise = this.runGoogleConnectionTest();
    promise.fin(() => {
      this.testActionInProgress = false;
    });
    return promise;
  }

  testPiperVoice() {
    return this.runVoiceTest('piper', this.getSelectedPiperVoice());
  }

  testGoogleKore() {
    return this.runVoiceTest('google', GOOGLE_VOICES[1]);
  }

  testGoogleCharon() {
    return this.runVoiceTest('google', GOOGLE_VOICES[0]);
  }

  runVoiceTest(engine, voice) {
    const defer = libQ.defer();
    if (this.testActionInProgress) {
      defer.reject(new Error(this.strings.TEST_ACTION_IN_PROGRESS));
      return defer.promise;
    }
    const playbackState = this.commandRouter.volumioGetState();
    if (playbackState && playbackState.status === 'play') {
      defer.reject(new Error(this.strings.TEST_VOICE_MUSIC_ACTIVE));
      return defer.promise;
    }
    this.testActionInProgress = true;
    const text = 'Neil Diamond, Love at the Greek. Recorded live at the Greek Theatre.';
    const startedEngine = engine;
    const startedVoice = voice;
    const synthesis = (async () => {
      if (engine === 'google') {
        const status = await this.checkGoogleAuthentication();
        if (status !== 'configured') {
          this.lastSynthesisFallback = 'Google authentication is unavailable';
          return this.synthesizeText(text, {
            engine: 'piper',
            voice: this.getSelectedPiperVoice(),
            test: true,
          });
        }
        return this.synthesizeText(text, { engine, voice, test: true });
      }
      return this.synthesizeText(text, { engine, voice, test: true });
    })();

    synthesis.then(async (outputFile) => {
      this.commandRouter.pushToastMessage(
        'success',
        this.strings.PLUGIN_NAME,
        this.strings.VOICE_SYNTHESIS_TEST_SUCCESS,
      );
      const playbackSucceeded = await this.mixAnnouncement(outputFile, 0);
      this.removeLatestAnnouncement();
      if (!playbackSucceeded) {
        throw new Error(this.strings.VOICE_PLAYBACK_TEST_FAILED);
      }
      const effective = this.lastSynthesisFallback
        ? `Piper (fallback: ${this.lastSynthesisFallback})`
        : `${startedEngine === 'google' ? 'Google Chirp 3 HD' : 'Piper'} ${startedVoice.name}`;
      this.commandRouter.pushToastMessage(
        'success',
        this.strings.PLUGIN_NAME,
        this.strings.VOICE_PLAYBACK_TEST_SUCCESS.replace('{engine}', effective),
      );
      defer.resolve();
    }).catch((error) => {
      this.removeLatestAnnouncement();
      this.commandRouter.pushToastMessage(
        'error',
        this.strings.PLUGIN_NAME,
        error.message || this.strings.VOICE_PLAYBACK_TEST_FAILED,
      );
      defer.reject(error);
    }).finally(() => {
      this.testActionInProgress = false;
    });
    return defer.promise;
  }

  loadStrings() {
    const read = (lang) => {
      try {
        return JSON.parse(fs.readFileSync(this.file(`i18n/strings_${lang}.json`), 'utf8'));
      } catch {
        return {};
      }
    };
    return {
      ...read('en'),
      ...read(this.commandRouter.sharedVars.get('language_code')),
    };
  }

  file(name) {
    return path.join(__dirname, name);
  }
};

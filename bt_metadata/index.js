'use strict';

const fs = require('fs');
const path = require('path');
const libQ = require('kew');
const { SystemDbusClient, DbusWriter } = require('./lib/dbus-client');
const { AvrcpInputWatcher } = require('./lib/avrcp-input');



const BUS_NAME = 'org.volumio.btmetadata';
const PLAYER_PATH = '/org/volumio/btmetadata/player';
const MPRIS_PLAYER_IFACE = 'org.mpris.MediaPlayer2.Player';
const BLUEZ_SERVICE = 'org.bluez';
const ADAPTER_PATH = '/org/bluez/hci0';
const VCONF_PATH = '/volumio/node_modules/v-conf';

class BtMetadataPlugin {
  constructor(context) {
    this.context = context;
    this.commandRouter = this.context.coreCommand;
    this.logger = this.context.logger;
    this.config = null;
    this.dbus = null;
    this.inputWatcher = null;
    this.registered = false;
    this.started = false;
    this.retryTimer = null;
    this.lastPosSignalAt = 0;
    this.trackCounter = 1;
    this.stateCallback = this.onVolumioPushState.bind(this);
    this.playerState = {
      PlaybackStatus: 'Stopped',
      Position: 0,
      Track: {
        Title: '',
        Artist: '',
        Album: '',
        AlbumArt: '',
        LengthUs: 0,
        TrackId: '/org/volumio/btmetadata/track/1'
      }
    };
  }

  onVolumioStart() {
    const configFile = this.commandRouter.pluginManager.getConfigurationFile(this.context, 'config.json');
    const Config = require(VCONF_PATH);
    this.config = new Config();
    this.config.loadFile(configFile);
    this.commandRouter.addCallback('volumioPushState', this.stateCallback);
    return libQ.resolve();
  }

  getConfigurationFiles() {
    return ['config.json'];
  }

  isAlbumArtEnabled() {
    if (!this.config) return true;
    const val = this.config.get('albumart');
    return val === undefined ? true : Boolean(val);
  }

  resolveAlbumArtUrl(rawArt) {
    if (!this.isAlbumArtEnabled() || !rawArt) return '';
    const art = String(rawArt).trim();
    if (!art) return '';
    if (art.startsWith('http://') || art.startsWith('https://') || art.startsWith('file://')) {
      return art;
    }
    const base = 'http://127.0.0.1:3000';
    return art.startsWith('/') ? base + art : base + '/' + art;
  }

  onStart() {
    this.started = true;
    this.inputWatcher = this.createInputWatcher();
    this.inputWatcher.start();
    const current = this.commandRouter.volumioGetState();
    if (current) this.updateFromVolumioState(current);
    this.setupDbus().catch((err) => {
      this.logger.warn('[bt_metadata] BlueZ registration failed, retrying: ' + err.message);
      this.scheduleRetry();
    });
    return libQ.resolve();
  }

  async setupDbus() {
    if (!this.dbus) {
      this.dbus = this.createDbusClient();
      this.dbus.on('error', (err) => this.logger.warn('[bt_metadata] D-Bus error: ' + err.message));
      this.dbus.on('close', () => {
        this.dbus = null;
        this.registered = false;
        if (this.started) this.scheduleRetry();
      });
      await this.dbus.connect();

      const reqBody = new DbusWriter();
      reqBody.writeString(BUS_NAME);
      reqBody.writeUint32(0);
      await this.dbus.call({
        destination: 'org.freedesktop.DBus',
        path: '/org/freedesktop/DBus',
        interface: 'org.freedesktop.DBus',
        member: 'RequestName',
        bodyWriter: reqBody,
        bodySig: 'su'
      });

      this.dbus.registerObject(PLAYER_PATH, (h, body, reply, replyErr) => {
        this.handleDbusCall(h, body, reply, replyErr);
      });
    }

    const regBody = new DbusWriter();
    regBody.writeString(PLAYER_PATH);
    regBody.writeDictStringVariant({});
    await this.dbus.call({
      destination: BLUEZ_SERVICE,
      path: ADAPTER_PATH,
      interface: 'org.bluez.Media1',
      member: 'RegisterPlayer',
      bodyWriter: regBody,
      bodySig: 'oa{sv}'
    });

    this.registered = true;
    this.logger.info('[bt_metadata] Registered MPRIS MediaPlayer2.Player with BlueZ');
    this.emitCurrentProperties();
  }

  createDbusClient() {
    return new SystemDbusClient();
  }

  createInputWatcher() {
    return new AvrcpInputWatcher({
      onCommand: (cmd) => this.handleRemoteControl(cmd),
      logger: this.logger
    });
  }

  scheduleRetry() {
    if (this.retryTimer || !this.started) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.setupDbus().catch((err) => {
        this.logger.warn('[bt_metadata] BlueZ retry failed: ' + err.message);
        this.scheduleRetry();
      });
    }, 10000);
  }
  getMetadataDict() {
    const t = this.playerState.Track;
    const meta = {
      'mpris:trackid': { sig: 'o', val: t.TrackId },
      'xesam:title': { sig: 's', val: t.Title },
      'xesam:album': { sig: 's', val: t.Album },
      'mpris:length': { sig: 'x', val: t.LengthUs }
    };
    if (t.Artist) meta['xesam:artist'] = { sig: 'as', val: [t.Artist] };
    if (t.AlbumArt && this.isAlbumArtEnabled()) meta['mpris:artUrl'] = { sig: 's', val: t.AlbumArt };
    return meta;
  }

  getAllPropertiesDict() {
    return {
      PlaybackStatus: { sig: 's', val: this.playerState.PlaybackStatus },
      Position: { sig: 'x', val: this.playerState.Position },
      Metadata: { sig: 'a{sv}', val: this.getMetadataDict() },
      Rate: { sig: 'd', val: 1.0 },
      CanGoNext: { sig: 'b', val: true },
      CanGoPrevious: { sig: 'b', val: true },
      CanPlay: { sig: 'b', val: true },
      CanPause: { sig: 'b', val: true },
      CanSeek: { sig: 'b', val: false },
      CanControl: { sig: 'b', val: true }
    };
  }

  handleRemoteControl(member) {
    this.logger.info('[bt_metadata] Received AVRCP command: ' + member + ' (status=' + this.playerState.PlaybackStatus + ')');
    if (member === 'Play' || member === 'PlayPause') {
      if (this.playerState.PlaybackStatus === 'Playing') {
        if (typeof this.commandRouter.volumioPause === 'function') this.commandRouter.volumioPause();
      } else if (typeof this.commandRouter.volumioPlay === 'function') {
        this.commandRouter.volumioPlay();
      }
      return;
    }
    const cmdMap = {
      Pause: 'volumioPause',
      Stop: 'volumioStop',
      Next: 'volumioNext',
      Previous: 'volumioPrevious'
    };
    const fn = cmdMap[member];
    if (fn && typeof this.commandRouter[fn] === 'function') this.commandRouter[fn]();
  }



  handleDbusCall(h, body, reply, replyErr) {
    if (h.interface === 'org.freedesktop.DBus.Properties') {
      if (h.member === 'GetAll') {
        if (body.readString() !== MPRIS_PLAYER_IFACE) {
          return replyErr('org.freedesktop.DBus.Error.InvalidArgs', 'Unknown interface');
        }
        const props = this.getAllPropertiesDict();
        delete props.Rate;
        const out = new DbusWriter();
        out.writeDictStringVariant(props);
        return reply(out, 'a{sv}');
      }
      if (h.member === 'Get') {
        const iface = body.readString();
        const prop = body.readString();
        const props = this.getAllPropertiesDict();
        if (iface !== MPRIS_PLAYER_IFACE || !props[prop]) {
          return replyErr('org.freedesktop.DBus.Error.InvalidArgs', 'Unknown property');
        }
        const out = new DbusWriter();
        out.writeVariant(props[prop].sig, props[prop].val);
        return reply(out, 'v');
      }
      if (h.member === 'Set') return reply(null, '');
    }
    if (h.interface === MPRIS_PLAYER_IFACE) {
      this.handleRemoteControl(h.member);
      return reply(null, '');
    }
    replyErr('org.freedesktop.DBus.Error.UnknownMethod', 'Unknown method');
  }

  emitCurrentProperties() {
    if (!this.dbus) return;
    this.sendPropertiesChanged({
      PlaybackStatus: { sig: 's', val: this.playerState.PlaybackStatus },
      Position: { sig: 'x', val: this.playerState.Position },
      Metadata: { sig: 'a{sv}', val: this.getMetadataDict() }
    });
  }

  sendPropertiesChanged(changed) {
    if (!this.dbus) return;
    const sigBody = new DbusWriter();
    sigBody.writeString(MPRIS_PLAYER_IFACE);
    sigBody.writeDictStringVariant(changed);
    sigBody.writeUint32(0);
    this.dbus.sendSignal({
      path: PLAYER_PATH,
      interface: 'org.freedesktop.DBus.Properties',
      member: 'PropertiesChanged',
      bodyWriter: sigBody,
      bodySig: 'sa{sv}as'
    });
  }

  onVolumioPushState(state) {
    if (this.started) this.updateFromVolumioState(state);
  }

  updateFromVolumioState(state) {
    if (!state) return;
    const statusMap = { play: 'Playing', pause: 'Paused', stop: 'Stopped' };
    const nextStatus = statusMap[state.status] || 'Stopped';
    const nextPosUs = Math.max(0, Math.round(Number(state.seek) || 0)) * 1000;
    const nextLengthUs = Math.max(0, Math.round((Number(state.duration) || 0) * 1000000));
    const nextTitle = state.title ? String(state.title) : '';
    const nextArtist = state.artist ? String(state.artist) : '';
    const nextAlbum = state.album ? String(state.album) : '';
    const nextAlbumArt = this.resolveAlbumArtUrl(state.albumart);

    const changed = {};
    let immediate = false;

    if (nextStatus !== this.playerState.PlaybackStatus) {
      this.playerState.PlaybackStatus = nextStatus;
      changed.PlaybackStatus = { sig: 's', val: nextStatus };
      immediate = true;
    }

    const prev = this.playerState.Track;
    if (
      nextTitle !== prev.Title ||
      nextArtist !== prev.Artist ||
      nextAlbum !== prev.Album ||
      nextAlbumArt !== prev.AlbumArt ||
      nextLengthUs !== prev.LengthUs
    ) {
      this.trackCounter += 1;
      this.playerState.Track = {
        Title: nextTitle,
        Artist: nextArtist,
        Album: nextAlbum,
        AlbumArt: nextAlbumArt,
        LengthUs: nextLengthUs,
        TrackId: '/org/volumio/btmetadata/track/' + this.trackCounter
      };
      changed.Metadata = { sig: 'a{sv}', val: this.getMetadataDict() };
      immediate = true;
    }

    const now = Date.now();
    if (nextPosUs !== this.playerState.Position) {
      this.playerState.Position = nextPosUs;
      if (immediate || now - this.lastPosSignalAt >= 1000) changed.Position = { sig: 'x', val: nextPosUs };
    }

    if (this.dbus && Object.keys(changed).length > 0) {
      this.lastPosSignalAt = now;
      this.sendPropertiesChanged(changed);
    }
  }
  onStop() {
    const defer = libQ.defer();
    this.started = false;
    if (this.inputWatcher) {
      this.inputWatcher.stop();
      this.inputWatcher = null;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.cleanupDbus().catch(() => {}).finally(() => defer.resolve());
    return defer.promise;
  }

  async cleanupDbus() {
    if (this.registered && this.dbus) {
      try {
        const unreg = new DbusWriter();
        unreg.writeString(PLAYER_PATH);
        await this.dbus.call({
          destination: BLUEZ_SERVICE,
          path: ADAPTER_PATH,
          interface: 'org.bluez.Media1',
          member: 'UnregisterPlayer',
          bodyWriter: unreg,
          bodySig: 'o'
        });
      } catch (e) {}
      this.registered = false;
    }
    if (this.dbus) {
      try {
        this.dbus.unregisterObject(PLAYER_PATH);
        this.dbus.disconnect();
      } catch (e) {}
      this.dbus = null;
    }
  }

  getUIConfig() {
    const defer = libQ.defer();
    const lang = this.commandRouter.sharedVars.get('language_code');
    this.commandRouter
      .i18nJson(
        path.join(__dirname, 'i18n', 'strings_' + lang + '.json'),
        path.join(__dirname, 'i18n', 'strings_en.json'),
        path.join(__dirname, 'UIConfig.json')
      )
      .then((uiconf) => {
        if (uiconf && Array.isArray(uiconf.sections) && uiconf.sections[0] && Array.isArray(uiconf.sections[0].content)) {
          const artItem = uiconf.sections[0].content.find((item) => item.id === 'albumart');
          if (artItem) artItem.value = this.isAlbumArtEnabled();
        }
        defer.resolve(uiconf);
      })
      .fail((e) => defer.reject(e));
    return defer.promise;
  }

  saveSettings(data) {
    const enabled = Boolean(data && data.albumart);
    if (this.config) this.config.set('albumart', enabled);

    if (this.started) {
      const current = this.commandRouter.volumioGetState();
      if (current) {
        this.updateFromVolumioState(current);
      } else if (this.dbus) {
        this.sendPropertiesChanged({
          Metadata: { sig: 'a{sv}', val: this.getMetadataDict() }
        });
      }
    }

    const lang = this.commandRouter.sharedVars.get('language_code');
    const langFile = path.join(__dirname, 'i18n', 'strings_' + lang + '.json');
    const enFile = path.join(__dirname, 'i18n', 'strings_en.json');
    let strings = {};
    try {
      strings = JSON.parse(fs.readFileSync(fs.existsSync(langFile) ? langFile : enFile, 'utf8'));
    } catch (e) {}

    this.commandRouter.pushToastMessage(
      'success',
      strings.PLUGIN_NAME || 'Bluetooth Track Metadata',
      strings.SAVED || 'Settings saved'
    );
    return libQ.resolve();
  }

  setUIConfig() { return libQ.resolve(); }
  getConf() { return libQ.resolve(); }
  setConf() { return libQ.resolve(); }
}

module.exports = BtMetadataPlugin;

'use strict';

const fs = require('fs');
const path = require('path');
const libQ = require('kew');

// v-conf is GPL-3.0: the plugin loads Volumio's copy rather than ship one. The tests use the devDependency.
const VConf = (() => {
  try {
    return require('/volumio/node_modules/v-conf');
  } catch {
    return require('v-conf');
  }
})();

const ID = 'internet_archive';
// Every URI the plugin hands to Volumio starts with this.
const ROOT = `music_service/${ID}`;
const SOURCE_ICON = `/albumart?sourceicon=music_service/${ID}/icon.png`;
const ARCHIVE = 'https://archive.org';

const TIMEOUT = 4000; // every request to archive.org gives up after this many milliseconds
const CACHE_TTL = 10 * 60 * 1000; // pages and item details are kept this long
const CACHE_SIZE = 200; // and at most this many of them
const PAGE = 100; // recordings per Browse page
const USER_AGENT = 'Volumio-InternetArchive-Plugin';

// The shelves on the plugin's first page: archive.org collections of audio.
// The Live Music Archive (etree) has its own pages: artists, then years, then shows.
const SHELVES = [
  { key: 'LIVE_MUSIC_ARCHIVE', id: 'etree', uri: `${ROOT}/lma` },
  { key: 'GREAT_78', id: 'georgeblood' },
  { key: 'NETLABELS', id: 'netlabels' },
  { key: 'OLD_TIME_RADIO', id: 'oldtimeradio' },
  { key: 'AUDIOBOOKS', id: 'librivoxaudio' },
];

// The audio formats MPD plays, in the order the plugin picks them for an item.
const LOSSLESS = ['Flac', '24bit Flac'];
const LOSSY = ['VBR MP3', '320Kbps MP3', '256Kbps MP3', '128Kbps MP3', '64Kbps MP3', 'MP3', 'Ogg Vorbis'];

const ITEM_FIELDS = ['identifier', 'title', 'creator', 'date', 'year'];
const COLLECTION_FIELDS = ['identifier', 'title'];

// archive.org identifiers: letters, digits, dot, dash and underscore. Anything else is refused
// before it reaches a query.
const IDENTIFIER = /^[A-Za-z0-9._-]+$/;

const first = (value) => (Array.isArray(value) ? value[0] : value) ?? '';
const image = (id) => `${ARCHIVE}/services/img/${id}`;
const yearOf = (doc) => Number.parseInt(first(doc.year) || String(first(doc.date)).slice(0, 4), 10);

// What a user types, made safe for an archive.org query: no query syntax, no operators.
const cleanQuery = (value) =>
  String(value ?? '')
    .replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, ' ')
    .replace(/\b(AND|OR|NOT|TO)\b/g, (word) => word.toLowerCase())
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);

// A file's length, given by archive.org in seconds ("312.45") or as "mm:ss" or "hh:mm:ss".
const seconds = (length) => {
  if (!length) return undefined;
  const parts = String(length).split(':').map(Number);
  if (parts.some(Number.isNaN)) return undefined;
  return Math.round(parts.reduce((total, part) => total * 60 + part, 0));
};

const byTrack = (a, b) => {
  const ta = Number.parseInt(a.track, 10);
  const tb = Number.parseInt(b.track, 10);
  if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) return ta - tb;
  return a.name.localeCompare(b.name, undefined, { numeric: true });
};

// Volumio creates one instance with `new` and calls the methods below. Every method
// Volumio calls returns a kew promise (libQ); the async helpers stay inside the plugin.
module.exports = class InternetArchive {
  constructor(context) {
    this.context = context;
    this.commandRouter = context.coreCommand;
    this.logger = context.logger;
    this.cache = new Map();
  }

  getConfigurationFiles() {
    return ['config.json'];
  }

  onVolumioStart() {
    this.config = new VConf();
    this.config.loadFile(this.commandRouter.pluginManager.getConfigurationFile(this.context, 'config.json'));
    return libQ.resolve();
  }

  // Nothing is fetched here: archive.org is asked only when the user opens Browse, plays or
  // searches, so the plugin starts at once, with or without a network.
  onStart() {
    this.strings = this.loadStrings();
    this.commandRouter.volumioAddToBrowseSources(this.browseSource());
    return libQ.resolve();
  }

  onStop() {
    this.commandRouter.volumioRemoveToBrowseSources(this.browseSource().name);
    this.cache.clear();
    return libQ.resolve();
  }

  browseSource() {
    return { name: this.config.get('browse_name'), uri: ROOT, plugin_type: 'music_service', plugin_name: ID, albumart: SOURCE_ICON };
  }

  // Browse. The URIs:
  //   ROOT                                  the shelves
  //   ROOT/lma[/<page>]                     Live Music Archive artists
  //   ROOT/artist/<id>                      an artist's shows, or their years when there are many
  //   ROOT/artist/<id>/year/<year>          an artist's shows in one year
  //   ROOT/collection/<id>[/<page>]         a collection: its sub-collections and its recordings
  //   <any of the above>/item/<id>          a recording: its tracks. The part before /item/ is
  //                                         where the user came from, so Back returns there.
  handleBrowseUri(uri) {
    const defer = libQ.defer();
    this.browse(String(uri)).then(
      (page) => defer.resolve(page),
      (error) => {
        this.logger.error(`${ID}: cannot browse ${uri}: ${error.message}`);
        if (error.network) this.commandRouter.pushToastMessage('error', this.strings.PLUGIN_NAME, this.strings.UNREACHABLE);
        defer.reject(error);
      }
    );
    return defer.promise;
  }

  async browse(uri) {
    const item = uri.match(/^(music_service\/internet_archive.*)\/item\/([^/]+)$/);
    if (item) return this.itemPage(item[2], item[1]);
    if (uri === ROOT) return this.page('/', [{ title: this.strings.PLUGIN_NAME, items: this.shelves() }]);
    if (!uri.startsWith(`${ROOT}/`)) throw new Error(`no page for ${uri}`);

    const [kind, id, ...rest] = uri.slice(ROOT.length + 1).split('/');
    if (kind === 'lma' && rest.length === 0) return this.artistsPage(this.pageNumber(id ?? '1'));
    if (kind === 'artist' && rest.length === 0) return this.artistPage(this.identifier(id));
    if (kind === 'artist' && rest.length === 2 && rest[0] === 'year') return this.yearPage(this.identifier(id), this.year(rest[1]));
    if (kind === 'collection' && rest.length <= 1) return this.collectionPage(this.identifier(id), this.pageNumber(rest[0] ?? '1'));
    throw new Error(`no page for ${uri}`);
  }

  shelves() {
    return SHELVES.map((shelf) => ({
      service: ID,
      type: 'folder',
      title: this.strings[shelf.key],
      albumart: image(shelf.id),
      uri: shelf.uri ?? `${ROOT}/collection/${shelf.id}`,
    }));
  }

  async artistsPage(page) {
    const found = await this.query({ q: 'collection:etree AND mediatype:collection', fields: COLLECTION_FIELDS, sort: 'downloads desc', rows: PAGE, page });
    const here = `${ROOT}/lma`;
    const items = found.docs.map((doc) => this.collectionFolder(doc, `${ROOT}/artist/${doc.identifier}`));
    if (found.numFound > page * PAGE) items.push(this.nextPage(`${here}/${page + 1}`));
    return this.page(page > 1 ? `${here}/${page - 1}` : ROOT, [{ title: this.strings.ARTISTS, items }]);
  }

  // An artist with up to one page of shows lists them; one with more lists the years from
  // their newest show back to their oldest.
  async artistPage(id) {
    const here = `${ROOT}/artist/${id}`;
    const q = `collection:${id} AND mediatype:etree`;
    const newest = await this.query({ q, fields: ITEM_FIELDS, sort: 'date desc', rows: PAGE });
    if (newest.numFound <= PAGE) {
      return this.page(`${ROOT}/lma`, [{ title: this.strings.SHOWS, items: newest.docs.map((doc) => this.itemFolder(doc, here)) }]);
    }
    const oldest = await this.query({ q, fields: ['date', 'year'], sort: 'date asc', rows: 1 });
    const to = yearOf(newest.docs[0] ?? {});
    const from = yearOf(oldest.docs[0] ?? {});
    if (Number.isNaN(to) || Number.isNaN(from) || to < from) {
      return this.page(`${ROOT}/lma`, [{ title: this.strings.SHOWS, items: newest.docs.map((doc) => this.itemFolder(doc, here)) }]);
    }
    const years = [];
    for (let year = to; year >= Math.max(from, to - 120); year -= 1) {
      years.push({ service: ID, type: 'folder', title: String(year), icon: 'fa fa-calendar', uri: `${here}/year/${year}` });
    }
    return this.page(`${ROOT}/lma`, [{ title: this.strings.YEARS, items: years }]);
  }

  async yearPage(id, year) {
    const here = `${ROOT}/artist/${id}/year/${year}`;
    const found = await this.query({ q: `collection:${id} AND mediatype:etree AND year:${year}`, fields: ITEM_FIELDS, sort: 'date asc', rows: 500 });
    return this.page(`${ROOT}/artist/${id}`, [{ title: this.strings.SHOWS, items: found.docs.map((doc) => this.itemFolder(doc, here)) }]);
  }

  // A collection: its sub-collections on the first page, then its most downloaded recordings.
  async collectionPage(id, page) {
    const base = `${ROOT}/collection/${id}`;
    const here = page > 1 ? `${base}/${page}` : base;
    const [collections, recordings] = await Promise.all([
      page === 1 ? this.query({ q: `collection:${id} AND mediatype:collection`, fields: COLLECTION_FIELDS, sort: 'downloads desc', rows: 50 }) : { docs: [] },
      this.query({ q: `collection:${id} AND mediatype:(audio OR etree)`, fields: ITEM_FIELDS, sort: 'downloads desc', rows: PAGE, page }),
    ]);
    const lists = [];
    if (collections.docs.length) {
      lists.push({ title: this.strings.COLLECTIONS, items: collections.docs.map((doc) => this.collectionFolder(doc, `${ROOT}/collection/${doc.identifier}`)) });
    }
    const items = recordings.docs.map((doc) => this.itemFolder(doc, here));
    if (recordings.numFound > page * PAGE) items.push(this.nextPage(`${base}/${page + 1}`));
    lists.push({ title: this.strings.RECORDINGS, items });
    return this.page(page > 1 ? (page === 2 ? base : `${base}/${page - 1}`) : ROOT, lists);
  }

  async itemPage(id, back) {
    const item = await this.item(this.identifier(id));
    const items = item.tracks.map((track) => ({
      service: ID,
      type: 'song',
      title: track.title,
      artist: track.artist,
      album: track.album,
      albumart: track.albumart,
      duration: track.duration,
      uri: track.browseUri,
    }));
    return this.page(back, [{ title: item.title, items }]);
  }

  // Play: a recording plays all its tracks, a track plays itself. MPD streams each file
  // from archive.org and handles pause, stop and seek.
  explodeUri(uri) {
    const defer = libQ.defer();
    this.explode(String(uri)).then(
      (tracks) => defer.resolve(tracks),
      (error) => {
        this.logger.error(`${ID}: cannot play ${uri}: ${error.message}`);
        if (error.network) this.commandRouter.pushToastMessage('error', this.strings.PLUGIN_NAME, this.strings.UNREACHABLE);
        defer.reject(error);
      }
    );
    return defer.promise;
  }

  async explode(uri) {
    const track = uri.match(/^music_service\/internet_archive\/track\/([^/]+)\/(.+)$/);
    const recording = uri.match(/^music_service\/internet_archive.*\/item\/([^/]+)$/);
    let tracks;
    if (track) {
      const name = decodeURIComponent(track[2]);
      tracks = (await this.item(this.identifier(track[1]))).tracks.filter((t) => t.file === name);
    } else if (recording) {
      tracks = (await this.item(this.identifier(recording[1]))).tracks;
    } else {
      throw new Error(`nothing plays ${uri}`);
    }
    if (!tracks.length) throw new Error(`no audio in ${uri}`);
    return tracks.map(({ title, artist, album, albumart, duration, streamUrl }) => ({
      service: 'mpd',
      type: 'track',
      uri: streamUrl,
      name: title,
      title,
      artist,
      album,
      albumart,
      duration,
    }));
  }

  // Search: Live Music Archive artists whose name matches, then the most downloaded
  // recordings. Never rejects: on any error it logs and resolves null.
  search(query) {
    const value = cleanQuery(query?.value);
    if (!value) return libQ.resolve(null);
    const defer = libQ.defer();
    this.searchArchive(value).then(
      (list) => defer.resolve(list),
      (error) => {
        this.logger.error(`${ID}: search failed: ${error.message}`);
        defer.resolve(null);
      }
    );
    return defer.promise;
  }

  async searchArchive(value) {
    const none = { docs: [] };
    const [artists, recordings] = await Promise.all([
      this.query({ q: `title:(${value}) AND collection:etree AND mediatype:collection`, fields: COLLECTION_FIELDS, sort: 'downloads desc', rows: 5 }).catch(() => none),
      this.query({ q: `(${value}) AND mediatype:(audio OR etree)`, fields: ITEM_FIELDS, sort: 'downloads desc', rows: 30 }).catch(() => none),
    ]);
    const items = [
      ...artists.docs.map((doc) => this.collectionFolder(doc, `${ROOT}/artist/${doc.identifier}`)),
      ...recordings.docs.map((doc) => this.itemFolder(doc, ROOT)),
    ];
    if (!items.length) return null;
    return { title: this.strings.PLUGIN_NAME, availableListViews: ['list', 'grid'], items };
  }

  // A recording's details and the tracks to play, in the format the settings prefer.
  async item(id) {
    const details = await this.get(`${ARCHIVE}/metadata/${id}`);
    if (!details?.metadata) throw new Error(`no recording ${id}`);
    const meta = details.metadata;
    const title = first(meta.title) || id;
    const artist = first(meta.creator);
    const albumart = image(id);
    const files = this.pickFiles(details.files ?? []);
    const tracks = files.map((file) => ({
      file: file.name,
      title: first(file.title) || path.basename(file.name).replace(/\.[^.]+$/, ''),
      artist: first(file.creator) || artist,
      album: first(file.album) || title,
      albumart,
      duration: seconds(file.length),
      browseUri: `${ROOT}/track/${id}/${encodeURIComponent(file.name)}`,
      streamUrl: `${ARCHIVE}/download/${id}/${file.name.split('/').map(encodeURIComponent).join('/')}`,
    }));
    return { title, tracks };
  }

  // Of the formats an item has, the first one in the preferred order: lossless first when
  // the setting is on, MP3 first when it is off.
  pickFiles(files) {
    const order = this.config.get('lossless') ? [...LOSSLESS, ...LOSSY] : [...LOSSY, ...LOSSLESS];
    for (const format of order) {
      const chosen = files.filter((file) => file.format === format && typeof file.name === 'string');
      if (chosen.length) return chosen.sort(byTrack);
    }
    return [];
  }

  // archive.org's advanced search. Resolves { numFound, docs }.
  async query({ q, fields, sort, rows, page = 1 }) {
    const params = new URLSearchParams({ q, rows: String(rows), page: String(page), output: 'json' });
    for (const field of fields) params.append('fl[]', field);
    if (sort) params.append('sort[]', sort);
    const body = await this.get(`${ARCHIVE}/advancedsearch.php?${params}`);
    return { numFound: Number(body?.response?.numFound ?? 0), docs: (body?.response?.docs ?? []).filter((doc) => IDENTIFIER.test(doc.identifier ?? '')) };
  }

  // A GET to archive.org, kept for CACHE_TTL. A failure to connect is marked `network`.
  async get(url) {
    const kept = this.cache.get(url);
    if (kept && kept.until > Date.now()) return kept.body;
    let response;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT), headers: { accept: 'application/json', 'user-agent': USER_AGENT } });
    } catch (error) {
      throw Object.assign(new Error(`archive.org did not answer: ${error.message}`), { network: true });
    }
    if (!response.ok) throw new Error(`archive.org answered ${response.status} for ${url}`);
    const body = await response.json();
    this.cache.set(url, { body, until: Date.now() + CACHE_TTL });
    while (this.cache.size > CACHE_SIZE) this.cache.delete(this.cache.keys().next().value);
    return body;
  }

  itemFolder(doc, back) {
    return {
      service: ID,
      type: 'folder',
      title: first(doc.title) || doc.identifier,
      artist: first(doc.creator),
      album: String(first(doc.date)).slice(0, 10),
      albumart: image(doc.identifier),
      uri: `${back}/item/${doc.identifier}`,
    };
  }

  collectionFolder(doc, uri) {
    return { service: ID, type: 'folder', title: first(doc.title) || doc.identifier, albumart: image(doc.identifier), uri };
  }

  nextPage(uri) {
    return { service: ID, type: 'folder', title: this.strings.NEXT_PAGE, icon: 'fa fa-arrow-right', uri };
  }

  page(prev, lists) {
    return { navigation: { prev: { uri: prev }, lists: lists.map((list) => ({ availableListViews: ['list', 'grid'], ...list })) } };
  }

  identifier(id) {
    if (!IDENTIFIER.test(id ?? '')) throw new Error(`not an archive.org identifier: ${id}`);
    return id;
  }

  pageNumber(value) {
    const page = Number(value);
    if (!Number.isInteger(page) || page < 1 || page > 1000) throw new Error(`not a page: ${value}`);
    return page;
  }

  year(value) {
    const year = Number(value);
    if (!Number.isInteger(year) || year < 1800 || year > 2200) throw new Error(`not a year: ${value}`);
    return year;
  }

  // The settings page: UIConfig.json, translated, with the saved values filled in.
  getUIConfig() {
    const lang = this.commandRouter.sharedVars.get('language_code');
    return this.commandRouter
      .i18nJson(this.file(`i18n/strings_${lang}.json`), this.file('i18n/strings_en.json'), this.file('UIConfig.json'))
      .then((uiconf) => {
        const fields = uiconf.sections[0].content;
        fields.find((f) => f.id === 'browse_name').value = this.config.get('browse_name');
        fields.find((f) => f.id === 'lossless').value = Boolean(this.config.get('lossless'));
        return uiconf;
      });
  }

  // Called by the Save button of the settings page. An empty name goes back to the plugin's title.
  saveSettings(data) {
    const previous = this.browseSource().name;
    this.config.set('browse_name', String(data.browse_name ?? '').trim() || this.strings.PLUGIN_NAME);
    if (data.lossless !== undefined) this.config.set('lossless', Boolean(data.lossless));
    this.commandRouter.volumioUpdateToBrowseSources(previous, this.browseSource());
    this.commandRouter.pushToastMessage('success', this.strings.PLUGIN_NAME, this.strings.SAVED);
    return libQ.resolve();
  }

  // The plugin's own strings in the user's language, English for any missing key.
  loadStrings() {
    const read = (lang) => {
      try {
        return JSON.parse(fs.readFileSync(this.file(`i18n/strings_${lang}.json`), 'utf8'));
      } catch {
        return {};
      }
    };
    return { ...read('en'), ...read(this.commandRouter.sharedVars.get('language_code')) };
  }

  file(name) {
    return path.join(__dirname, name);
  }
};

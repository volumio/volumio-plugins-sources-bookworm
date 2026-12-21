'use strict';

const b = require('./browse');

// ctx: { library, t(key), settings: { ignoreArticles, recentDays, enabledTags } }
// Plain async functions: the controller turns their results into kew promises.

const tagTitle = (ctx, tag) => ctx.t(`TAG_${tag}`) || tag;

function page(prev, lists) {
  return { navigation: { prev: { uri: prev }, lists } };
}

function folder(title, uri, extra) {
  return Object.assign({ service: b.ID, type: 'folder', title, uri, icon: 'fa fa-folder-open-o' }, extra);
}

async function supportedTags(ctx) {
  const mpdTags = new Set((await ctx.library.tagTypes()).map((t) => t.toLowerCase()));
  return b.CANDIDATE_TAGS.filter(
    (c) => ctx.settings.enabledTags.includes(c.tag) && mpdTags.has(c.tag.toLowerCase()),
  );
}

async function rootPage(ctx) {
  const tags = await supportedTags(ctx);
  const counts = await Promise.all(
    tags.map(async (c) => b.normalizeValues(c.tag, await ctx.library.values(c.tag)).length),
  );
  const items = [];
  tags.forEach((c, i) => {
    if (counts[i] > 0) items.push(folder(tagTitle(ctx, c.tag), b.uris.tag(c.tag), { icon: c.icon }));
  });
  items.push(folder(ctx.t('RECENT'), b.uris.recent(), { icon: 'fa fa-clock-o' }));
  return page('/', [{ availableListViews: ['list', 'grid'], items }]);
}

async function sortedValues(ctx, tag) {
  const name = await ctx.library.canonicalTag(tag);
  const values = b.normalizeValues(name, await ctx.library.values(name));
  return { name, values: b.sortValues(name, values, ctx.settings.ignoreArticles) };
}

function valueItems(ctx, name, values) {
  return values.slice(0, b.MAX_ITEMS).map((v) => folder(v, b.uris.value(name, v)));
}

async function tagPage(ctx, tag) {
  const { name, values } = await sortedValues(ctx, tag);
  if (values.length <= b.GROUP_THRESHOLD) {
    return page(b.uris.root(), [
      { title: tagTitle(ctx, name), availableListViews: ['list', 'grid'], items: valueItems(ctx, name, values) },
    ]);
  }
  const groups = new Map();
  for (const v of values) {
    const key = b.groupKey(name, v, ctx.settings.ignoreArticles);
    groups.set(key, (groups.get(key) || 0) + 1);
  }
  const keys = Array.from(groups.keys()).sort();
  if (b.isDateTag(name)) keys.reverse();
  const items = keys.map((k) =>
    folder(`${b.groupLabel(name, k)} (${groups.get(k)})`, b.uris.group(name, k)),
  );
  return page(b.uris.root(), [{ title: tagTitle(ctx, name), availableListViews: ['list'], items }]);
}

async function groupPage(ctx, tag, key) {
  const { name, values } = await sortedValues(ctx, tag);
  const inGroup = values.filter((v) => b.groupKey(name, v, ctx.settings.ignoreArticles) === key);
  return page(b.uris.tag(name), [
    { title: `${tagTitle(ctx, name)}: ${b.groupLabel(name, key)}`, availableListViews: ['list', 'grid'], items: valueItems(ctx, name, inGroup) },
  ]);
}

function albumItems(ctx, albums) {
  const unique = new Map();
  for (const a of albums) unique.set(`${a.albumArtist}\u0000${a.album}`, a);
  return Array.from(unique.values())
    .sort((x, y) => b.compareText(x.album, y.album, ctx.settings.ignoreArticles))
    .slice(0, b.MAX_ITEMS)
    .map((a) =>
      folder(a.album, b.uris.album(a.albumArtist, a.album), {
        artist: a.albumArtist,
        albumart: b.albumArt(a.albumArtist, a.album),
      }),
    );
}

async function valuePage(ctx, tag, value) {
  const name = await ctx.library.canonicalTag(tag);
  const albums = await ctx.library.albums(b.valueFilter(name, value));
  return page(b.uris.tag(name), [
    { title: value, availableListViews: ['list', 'grid'], items: albumItems(ctx, albums) },
  ]);
}

async function recentPage(ctx) {
  const since = Date.now() / 1000 - ctx.settings.recentDays * 86400;
  const albums = await ctx.library.albums(b.modifiedSinceFilter(since));
  return page(b.uris.root(), [
    { title: ctx.t('RECENT'), availableListViews: ['list', 'grid'], items: albumItems(ctx, albums) },
  ]);
}

async function albumPage(ctx, albumArtist, album) {
  const songs = (await ctx.library.songs(b.albumFilter(albumArtist, album))).sort(b.compareSongs);
  return page(b.uris.root(), [
    { title: album, availableListViews: ['list'], items: songs.slice(0, b.MAX_ITEMS).map(b.songItem) },
  ]);
}

async function browsePage(uri, ctx) {
  const r = b.parseUri(uri);
  switch (r.view) {
    case 'root': return rootPage(ctx);
    case 'recent': return recentPage(ctx);
    case 'tag': return tagPage(ctx, r.tag);
    case 'group': return groupPage(ctx, r.tag, r.key);
    case 'value': return valuePage(ctx, r.tag, r.value);
    case 'album': return albumPage(ctx, r.albumArtist, r.album);
    default: throw new Error(`metadata_browser: no page for ${uri}`);
  }
}

// What a URI plays: a list of queue items, even for one track.
async function explode(uri, ctx) {
  const r = b.parseUri(uri);
  let filter;
  if (r.view === 'track') filter = b.fileFilter(r.file);
  else if (r.view === 'album') filter = b.albumFilter(r.albumArtist, r.album);
  else if (r.view === 'value') filter = b.valueFilter(await ctx.library.canonicalTag(r.tag), r.value);
  else if (r.view === 'recent') {
    filter = b.modifiedSinceFilter(Date.now() / 1000 - ctx.settings.recentDays * 86400);
  } else return [];
  const songs = (await ctx.library.songs(filter)).sort(b.compareSongs);
  return songs.slice(0, b.MAX_ITEMS).map(b.queueItem);
}

// One list of matching values, or null. Never rejects.
async function search(text, ctx) {
  const needle = b.sortKey(text, false);
  if (needle.length < 2) return null;
  const tags = await supportedTags(ctx);
  const found = await Promise.all(
    tags.map(async (c) => {
      const values = b.normalizeValues(c.tag, await ctx.library.values(c.tag));
      return values
        .filter((v) => b.sortKey(v, false).includes(needle))
        .sort((x, y) => b.compareText(x, y, ctx.settings.ignoreArticles))
        .slice(0, 25)
        .map((v) => folder(v, b.uris.value(c.tag, v), { artist: tagTitle(ctx, c.tag), icon: c.icon }));
    }),
  );
  const items = [].concat(...found);
  return items.length ? { title: ctx.browseName, availableListViews: ['list', 'grid'], items } : null;
}

module.exports = { browsePage, explode, search };

'use strict';

// A fake archive.org: replaces the global fetch the plugin uses, and records each request.
const metadata = {
  'gd1977-05-08.sbd.flac16': {
    metadata: { identifier: 'gd1977-05-08.sbd.flac16', title: 'Grateful Dead Live at Barton Hall on 1977-05-08', creator: 'Grateful Dead' },
    files: [
      { name: 'gd77-05-08 d1t02.flac', source: 'original', format: 'Flac', title: 'Jack Straw', track: '02', length: '5:12' },
      { name: 'gd77-05-08 d1t01.flac', source: 'original', format: 'Flac', title: 'New Minglewood Blues', track: '01', length: '312.4' },
      { name: 'gd77-05-08 d1t01.mp3', source: 'derivative', format: 'VBR MP3', title: 'New Minglewood Blues', track: '01' },
      { name: 'gd77-05-08 d1t02.mp3', source: 'derivative', format: 'VBR MP3', title: 'Jack Straw', track: '02' },
      { name: 'gd77-05-08.txt', source: 'original', format: 'Text' },
      { name: '__ia_thumb.jpg', source: 'original', format: 'Item Tile' },
    ],
  },
  'only-text': { metadata: { identifier: 'only-text', title: 'Notes' }, files: [{ name: 'notes.txt', format: 'Text' }] },
};

const docs = {
  artists: [
    { identifier: 'GratefulDead', title: 'Grateful Dead' },
    { identifier: 'SmallBand', title: 'Small Band' },
  ],
  newestDead: { identifier: 'gd1995-07-09', title: 'Grateful Dead Live at Soldier Field on 1995-07-09', creator: 'Grateful Dead', date: '1995-07-09T00:00:00Z', year: '1995' },
  oldestDead: { identifier: 'gd1965-12-04', date: '1965-12-04T00:00:00Z', year: '1965' },
  dead1977: [{ identifier: 'gd1977-05-08.sbd.flac16', title: 'Grateful Dead Live at Barton Hall on 1977-05-08', creator: 'Grateful Dead', date: '1977-05-08T00:00:00Z' }],
  small: [
    { identifier: 'sb2020-01-01', title: 'Small Band Live 2020', creator: ['Small Band'], date: '2020-01-01T00:00:00Z' },
    { identifier: 'sb2019-01-01', title: 'Small Band Live 2019', creator: 'Small Band', date: '2019-01-01T00:00:00Z' },
  ],
  records78: [{ identifier: '78_some-song', title: 'Some Song', creator: 'Some Singer', date: '1928' }],
  subcollections: [{ identifier: 'georgeblood-jazz', title: 'Jazz 78s' }],
};

const found = (numFound, list) => ({ response: { numFound, start: 0, docs: list } });

const answerSearch = (params) => {
  const q = params.get('q');
  const sort = params.get('sort[]');
  if (q === 'collection:etree AND mediatype:collection') return found(250, docs.artists);
  if (q.startsWith('title:(') && q.endsWith('AND collection:etree AND mediatype:collection')) return q.includes('dead') ? found(1, [docs.artists[0]]) : found(0, []);
  if (q === 'collection:GratefulDead AND mediatype:etree AND year:1977') return found(1, docs.dead1977);
  if (q === 'collection:GratefulDead AND mediatype:etree') return found(2000, [sort === 'date asc' ? docs.oldestDead : docs.newestDead]);
  if (q === 'collection:SmallBand AND mediatype:etree') return found(2, docs.small);
  if (q === 'collection:georgeblood AND mediatype:collection') return found(1, docs.subcollections);
  if (q === 'collection:georgeblood AND mediatype:(audio OR etree)') return found(150, docs.records78);
  if (q.endsWith(') AND mediatype:(audio OR etree)')) return q.includes('dead') ? found(1, docs.dead1977) : found(0, []);
  return found(0, []);
};

exports.fakeArchive = ({ down = false } = {}) => {
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    if (down) throw new Error('getaddrinfo ENOTFOUND archive.org');
    const { pathname, searchParams } = new URL(url);
    let body;
    if (pathname === '/advancedsearch.php') body = answerSearch(searchParams);
    else if (pathname.startsWith('/metadata/')) body = metadata[pathname.slice('/metadata/'.length)] ?? {};
    if (body === undefined) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(body)) };
  };
  return {
    requests,
    queries: () => requests.map((r) => new URL(r.url).searchParams.get('q')).filter(Boolean),
    goDown: () => {
      down = true;
    },
  };
};

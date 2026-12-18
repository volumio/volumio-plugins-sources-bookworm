'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'i18n');
const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
const english = read('strings_en.json');
const packs = fs.readdirSync(dir).filter((f) => /^strings_.+\.json$/.test(f) && f !== 'strings_en.json').sort();

// Words that are the same in English and in a language (not a missing translation)
const SAME_AS_ENGLISH = { es: ['GENERAL'], fr: ['ACTIONS'] };
// Names and example values that must stay as they are in every language
const KEEP = {
  ROOTS_DOC: ['/mnt/NAS,/media'], ACCENT_DOC: ['84,198,136', '#54c688'], MB_CONTACT_DOC: ['User-Agent', 'MusicBrainz'],
  DISCOGS_TOKEN_DOC: ['discogs.com', 'Settings > Developers > Generate new token', 'Discogs'],
  THEME_DOC: ['Manifest', 'Contemporary', 'Classic', 'Nova', 'Volumio'], RW_IDLE_DOC: ['0 =', 'Volumio'],
  AUTO_RW_DOC: ['Volumio'], AUTO_RESCAN: ['Volumio'], THEME_AUTO: ['Volumio'], MB_CONTACT: ['MusicBrainz'],
  USE_DEEZER: ['Deezer'], LIBRARY_AUTO_SCAN_DOC: ['Library check'], USE_DEEZER_DOC: ['MusicBrainz'], DISCOGS_TOKEN: ['Discogs'], PAGE_TITLE: ['Media Tag Manager'],
  THEME_MANIFEST: ['Manifest'], THEME_CONTEMPORARY: ['Contemporary'], THEME_CLASSIC: ['Classic'], THEME_NOVA: ['Nova']
};

test('there are language packs, named strings_<code>.json', () => {
  assert.ok(packs.length >= 20, 'packs found: ' + packs.length);
  ['nl', 'de', 'fr', 'es', 'it', 'pt', 'pt_BR', 'pl', 'ru', 'ja', 'ko', 'zh_CN', 'zh_TW'].forEach((code) => {
    assert.ok(packs.includes(`strings_${code}.json`), 'missing ' + code);
  });
});

for (const pack of packs) {
  const code = pack.slice(8, -5);
  test(`${code}: the same keys as English, in the same order, nothing empty`, () => {
    const data = read(pack);
    assert.deepStrictEqual(Object.keys(data), Object.keys(english));
    Object.entries(data).forEach(([key, value]) => {
      assert.strictEqual(typeof value, 'string', key);
      assert.ok(value.trim() === value && value.length > 0 && !value.includes('  '), key + ' has stray or missing text');
    });
  });

  test(`${code}: names, paths and examples are kept, and every key is translated`, () => {
    const data = read(pack);
    Object.entries(KEEP).forEach(([key, pieces]) => pieces.forEach((piece) => {
      assert.ok(data[key].includes(piece), `${key} lost "${piece}"`);
    }));
    const untouched = Object.keys(english).filter((k) => data[k] === english[k] && !['PAGE_TITLE', 'THEME_MANIFEST', 'THEME_CONTEMPORARY', 'THEME_CLASSIC', 'THEME_NOVA'].includes(k));
    assert.deepStrictEqual(untouched, SAME_AS_ENGLISH[code] || [], 'still English');
  });
}

test('the settings page only uses keys that every language pack has', () => {
  const ui = fs.readFileSync(path.join(__dirname, '..', 'UIConfig.json'), 'utf8');
  const used = [...new Set([...ui.matchAll(/TRANSLATE\.([A-Z_]+)/g)].map((m) => m[1]))];
  assert.ok(used.length > 15);
  [['en', english]].concat(packs.map((p) => [p, read(p)])).forEach(([name, data]) => {
    used.forEach((key) => assert.ok(key in data, `${name} lacks ${key}`));
  });
});

test('translating the settings page the way Volumio does leaves no TRANSLATE. text, in any language', () => {
  const ui = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'UIConfig.json'), 'utf8'));
  const translate = (node, strings) => {
    if (typeof node === 'string') return node.startsWith('TRANSLATE.') ? (strings[node.slice(10)] || node) : node;
    if (Array.isArray(node)) return node.map((n) => translate(n, strings));
    if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, translate(v, strings)]));
    return node;
  };
  packs.forEach((pack) => {
    const merged = Object.assign({}, english, read(pack)); // a language file first, English for anything missing
    assert.ok(!JSON.stringify(translate(ui, merged)).includes('TRANSLATE.'), pack);
  });
});

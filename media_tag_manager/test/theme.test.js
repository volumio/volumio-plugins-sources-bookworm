'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseAccent, normaliseMode, detectUi, detectFromServedUi, detectFromActiveFile, classifyCss, resolveTheme } = require('../lib/theme');

test('parseAccent accepts hex and rgb forms', () => {
  assert.strictEqual(parseAccent('#54c688'), '84,198,136');
  assert.strictEqual(parseAccent('54c688'), '84,198,136');
  assert.strictEqual(parseAccent(' 84, 198 ,136 '), '84,198,136');
  assert.strictEqual(parseAccent('rgb(1,2,3)'), '1,2,3');
  assert.strictEqual(parseAccent('300,0,0'), null);
  assert.strictEqual(parseAccent('green'), null);
  assert.strictEqual(parseAccent(''), null);
});

test('normaliseMode keeps known looks and maps the old "dark"', () => {
  assert.strictEqual(normaliseMode('dark'), 'manifest');
  assert.strictEqual(normaliseMode('classic'), 'classic');
  assert.strictEqual(normaliseMode('nova'), 'nova');
  assert.strictEqual(normaliseMode('nonsense'), 'auto');
  assert.strictEqual(normaliseMode(undefined), 'auto');
});

test('detectUi reads the Volumio flag files', async () => {
  const make = (names) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-'));
    names.forEach((n) => fs.writeFileSync(path.join(dir, n), ''));
    return dir;
  };
  assert.strictEqual((await detectUi(make([]))).ui, 'manifest');
  assert.strictEqual((await detectUi(make(['manifestUI']))).ui, 'manifest');
  assert.strictEqual((await detectUi(make(['volumio2ui', 'disableManifestUI']))).ui, 'classic');
  assert.strictEqual((await detectUi(make(['disableManifestUI']))).ui, 'contemporary');
  assert.strictEqual((await detectUi(make(['manifestUI', 'disableManifestUI']))).ui, 'contemporary');
});

test('resolveTheme: auto follows the UI, other looks are forced, accent is optional', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-'));
  fs.writeFileSync(path.join(dir, 'disableManifestUI'), '');
  const auto = await resolveTheme({ themeMode: 'auto', accent: '' }, dir);
  assert.strictEqual(auto.mode, 'contemporary');
  assert.strictEqual(auto.accent, null);
  assert.strictEqual(auto.detected.files.disableManifestUI, true);
  assert.strictEqual((await resolveTheme({ themeMode: 'light' }, dir)).mode, 'light');
  assert.strictEqual((await resolveTheme({ themeMode: 'browser' }, dir)).mode, 'browser');
  assert.strictEqual((await resolveTheme({ themeMode: 'classic', accent: '#ff0000' }, dir)).accent, '255,0,0');
});

test('classifyCss recognises the three Volumio interfaces by their content', () => {
  assert.strictEqual(classifyCss('a{color:#68C28D}'), 'manifest');
  assert.strictEqual(classifyCss("a{color:#54c688}@font-face{font-family:'Material Icons'}"), 'contemporary');
  assert.strictEqual(classifyCss('a{color:#54c688}'), 'classic');
});

test('the served style sheet decides; flag files are only a fallback', async () => {
  const pages = {
    'http://v/': '<link rel="stylesheet" href="styles/vendor-aa5c8b9861.css"><link rel="stylesheet" href="styles/app-f53f580639.css">',
    'http://w/': '<link rel="stylesheet" href="/styles/app-9999999999.css">',
    'http://w/styles/app-9999999999.css': "@font-face{font-family:'Material Icons'}"
  };
  const get = async (url) => { if (!(url in pages)) throw new Error('404'); return pages[url]; };
  assert.deepStrictEqual(await detectFromServedUi('http://v/', get), { ui: 'manifest', stylesheet: 'app-f53f580639.css' });
  assert.deepStrictEqual(await detectFromServedUi('http://w/', get), { ui: 'contemporary', stylesheet: 'app-9999999999.css' });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-'));
  fs.writeFileSync(path.join(dir, 'volumio2ui'), '');
  fs.writeFileSync(path.join(dir, 'disableManifestUI'), '');
  // served page says Manifest while stale flag files say Classic: the served page wins
  const served = await detectUi({ activeFile: '/nonexistent', flagDir: dir, baseUrl: 'http://v/', fetchText: get });
  assert.strictEqual(served.ui, 'manifest');
  assert.strictEqual(served.source, 'stylesheet');
  assert.strictEqual(served.flagGuess, 'classic');
  // Volumio's page cannot be read: fall back to the flags
  const fallback = await detectUi({ activeFile: '/nonexistent', flagDir: dir, baseUrl: 'http://nope/', fetchText: get });
  assert.strictEqual(fallback.ui, 'classic');
  assert.strictEqual(fallback.source, 'flags');
});

test('detectUi tries several addresses, then the Appearance setting, then the flags', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-'));
  const appearance = path.join(dir, 'appearance.json');
  const page = '<link rel="stylesheet" href="styles/app-d6bc26aea4.css">'; // the Classic sheet
  const get = async (url) => {
    if (url === 'http://127.0.0.1:3000/') return page;
    throw new Error('ECONNREFUSED');
  };
  // port 80 refused, port 3000 answers: the served page is found
  const r = await detectUi({ activeFile: '/nonexistent', flagDir: dir, appearanceFile: appearance, fetchText: get });
  assert.strictEqual(r.ui, 'classic');
  assert.strictEqual(r.source, 'stylesheet');
  assert.strictEqual(r.url, 'http://127.0.0.1:3000/');

  // nothing answers: the Appearance setting is next
  const none = async () => { throw new Error('ECONNREFUSED'); };
  fs.writeFileSync(appearance, JSON.stringify({ language: { value: 'en' }, ui_layout: { type: 'string', value: { value: 'contemporary', label: 'Contemporary' } } }));
  const a = await detectUi({ activeFile: '/nonexistent', flagDir: dir, appearanceFile: appearance, fetchText: none });
  assert.strictEqual(a.ui, 'contemporary');
  assert.strictEqual(a.source, 'appearance');
  assert.ok(a.tried.length >= 3 && a.tried[0].includes('127.0.0.1:3000'));

  // no setting either: the flag files, then the Manifest default
  fs.writeFileSync(appearance, JSON.stringify({ language: { value: 'en' } }));
  const f = await detectUi({ activeFile: '/nonexistent', flagDir: dir, appearanceFile: appearance, fetchText: none });
  assert.strictEqual(f.source, 'flags');
  assert.strictEqual(f.ui, 'manifest');
});

test('/data/active_volumio_ui decides: all four interfaces, and unknown names fall through', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'act-'));
  const file = path.join(dir, 'active_volumio_ui');
  const samples = [
    ['{"uiPrettyName":"Contemporary","uiName":"contemporary","uiPath":"/volumio/http/www3"}', 'contemporary'],
    ['{"uiPrettyName":"Classic","uiName":"classic","uiPath":"/volumio/http/www"}', 'classic'],
    ['{"uiPrettyName":"Manifest","uiName":"manifest","uiPath":"/volumio/http/www4"}', 'manifest'],
    ['{"uiName":"nova","uiPath":"/data/nova/current","uiPrettyName":"Nova"}', 'nova']
  ];
  const none = async () => { throw new Error('ECONNREFUSED'); };
  for (const [json, expected] of samples) {
    fs.writeFileSync(file, json);
    const r = await detectUi({ activeFile: file, flagDir: dir, appearanceFile: '/nonexistent', fetchText: none });
    assert.strictEqual(r.ui, expected);
    assert.strictEqual(r.source, 'active');
    // the served page is not even asked when the file is clear
    assert.deepStrictEqual(r.tried, []);
    assert.strictEqual((await resolveTheme({ themeMode: 'auto' }, { activeFile: file, flagDir: dir, fetchText: none })).mode, expected);
  }
  // a name this plugin does not know: the other sources take over
  fs.writeFileSync(file, '{"uiName":"aurora","uiPrettyName":"Aurora"}');
  assert.strictEqual((await detectFromActiveFile(file)).ui, null);
  const r = await detectUi({ activeFile: file, flagDir: dir, appearanceFile: '/nonexistent', fetchText: none });
  assert.strictEqual(r.source, 'flags');
  assert.ok(r.tried[0].includes('Aurora'));
  // no file at all
  assert.strictEqual(await detectFromActiveFile(path.join(dir, 'missing')), null);
});

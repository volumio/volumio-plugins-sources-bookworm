'use strict';

const fs = require('fs');
const http = require('http');
const os = require('os');

const UI_FLAG_DIR = '/data';
const APPEARANCE_FILE = '/data/configuration/miscellanea/appearance/config.json';
// Volumio writes the interface it serves here: {"uiName":"manifest","uiPath":"/volumio/http/www4","uiPrettyName":"Manifest"}
const ACTIVE_UI_FILE = '/data/active_volumio_ui';
// "auto" follows the Volumio user interface that is switched on; the rest force one look.
const MODES = ['auto', 'manifest', 'contemporary', 'classic', 'nova', 'light', 'browser'];
const UIS = ['manifest', 'contemporary', 'classic', 'nova'];

/** Accepts "#54c688", "54c688" or "84,198,136" and returns "r,g,b", or null. */
function parseAccent(input) {
  const text = String(input === undefined || input === null ? '' : input).trim();
  let m = /^#?([0-9a-f]{6})$/i.exec(text);
  if (m) {
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].join(',');
  }
  m = /^(?:rgb\()?\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)?$/i.exec(text);
  if (m && [m[1], m[2], m[3]].every((v) => Number(v) <= 255)) return [m[1], m[2], m[3]].map(Number).join(',');
  return null;
}

/** Older versions stored "dark": that was the Manifest look. */
function normaliseMode(value) {
  if (value === 'dark') return 'manifest';
  return MODES.includes(value) ? value : 'auto';
}

function exists(file) {
  return fs.promises.access(file).then(() => true, () => false);
}

/** Small GET for Volumio's own web server on this device (follows a few redirects, size and time limited). */
function fetchText(url, maxBytes, redirects) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: 2500 }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && (redirects || 0) < 3) {
        res.resume();
        resolve(fetchText(new URL(res.headers.location, url).toString(), maxBytes, (redirects || 0) + 1));
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error('status ' + res.statusCode));
        return;
      }
      res.setEncoding('utf8');
      let text = '';
      res.on('data', (chunk) => {
        text += chunk;
        if (text.length > maxBytes) {
          req.destroy();
          reject(new Error('too large'));
        }
      });
      res.on('end', () => resolve(text));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

// The three Volumio style sheets differ in ways that survive version updates.
function classifyCss(css) {
  if (/#68c28d/i.test(css)) return 'manifest';
  if (/Material Icons/.test(css)) return 'contemporary';
  return 'classic';
}

const KNOWN_SHEETS = { 'app-f53f580639': 'manifest', 'app-fc04fba2e8': 'contemporary', 'app-d6bc26aea4': 'classic' };
const sheetCache = new Map();

/**
 * Ask Volumio's web server which interface it serves: find the app style sheet in the start page
 * and recognise it (known file name first, then by what is inside it).
 */
async function detectFromServedUi(baseUrl, get) {
  const html = await get(baseUrl, 600 * 1024);
  const m = /(?:href|src)=["']([^"']*\bapp-[0-9a-f]+\.css)["']/i.exec(html);
  if (!m) return null;
  const sheetUrl = new URL(m[1], baseUrl).toString();
  const name = /(app-[0-9a-f]+)\.css/i.exec(sheetUrl)[1].toLowerCase();
  if (KNOWN_SHEETS[name]) return { ui: KNOWN_SHEETS[name], stylesheet: name + '.css' };
  if (sheetCache.has(sheetUrl)) return { ui: sheetCache.get(sheetUrl), stylesheet: name + '.css' };
  const css = await get(sheetUrl, 3 * 1024 * 1024);
  const ui = classifyCss(css);
  sheetCache.set(sheetUrl, ui);
  return { ui, stylesheet: name + '.css' };
}

/** Fallback: the flag files Volumio keeps in /data (manifestUI, volumio2ui, disableManifestUI). */
async function detectFromFlags(dir) {
  const base = dir || UI_FLAG_DIR;
  const files = {
    manifestUI: await exists(base + '/manifestUI'),
    disableManifestUI: await exists(base + '/disableManifestUI'),
    volumio2ui: await exists(base + '/volumio2ui')
  };
  let ui = 'manifest';
  if (files.manifestUI && !files.disableManifestUI) ui = 'manifest';
  else if (files.volumio2ui) ui = 'classic';
  else if (files.disableManifestUI) ui = 'contemporary';
  return { ui, files };
}

function unwrap(value) {
  let v = value;
  while (v && typeof v === 'object' && 'value' in v) v = v.value;
  return v;
}

/** Where Volumio's web interface might answer from this device. Port 3000 is Volumio's own server. */
function candidateUrls() {
  const urls = ['http://127.0.0.1:3000/', 'http://127.0.0.1/', 'http://localhost/'];
  const nets = os.networkInterfaces();
  Object.keys(nets).forEach((name) => (nets[name] || []).forEach((net) => {
    if (net.family === 'IPv4' && !net.internal) urls.push('http://' + net.address + '/', 'http://' + net.address + ':3000/');
  }));
  return urls;
}

/** The interface Volumio says it serves (/data/active_volumio_ui). */
async function detectFromActiveFile(file) {
  try {
    const info = JSON.parse(await fs.promises.readFile(file || ACTIVE_UI_FILE, 'utf8'));
    const name = String(info.uiName || '').toLowerCase();
    if (!UIS.includes(name)) return { ui: null, name: info.uiPrettyName || info.uiName || 'unknown' };
    return { ui: name, name: info.uiPrettyName || name, path: info.uiPath };
  } catch (err) {
    return null;
  }
}

/** The "UI layout" choice in Volumio's Appearance settings, when it is stored there as text. */
async function detectFromAppearance(file) {
  let config;
  try {
    config = JSON.parse(await fs.promises.readFile(file || APPEARANCE_FILE, 'utf8'));
  } catch (err) {
    return null;
  }
  for (const key of Object.keys(config || {})) {
    if (!/(layout|^ui|_ui|interface|design)/i.test(key)) continue;
    const value = unwrap(config[key]);
    if (typeof value !== 'string') continue;
    if (/manifest/i.test(value)) return { ui: 'manifest', key, value };
    if (/contemporary|modern/i.test(value)) return { ui: 'contemporary', key, value };
    if (/classic|volumio2|legacy/i.test(value)) return { ui: 'classic', key, value };
  }
  return null;
}

/**
 * Which Volumio web interface is active. opts: { flagDir, baseUrl, fetchText, appearanceFile }.
 * 1. /data/active_volumio_ui, where Volumio records the interface it serves;
 * 2. the interface Volumio serves (its start page and style sheet), tried on several addresses;
 * 3. the UI layout stored in the Appearance settings;
 * 4. the flag files in /data.
 * baseUrl: a single address to use instead of the list, or null to skip step 1.
 */
async function detectUi(opts) {
  const o = typeof opts === 'string' ? { flagDir: opts, baseUrl: null, appearanceFile: '/nonexistent', activeFile: '/nonexistent' } : (opts || {});
  const get = o.fetchText || ((url, max) => fetchText(url, max));
  const tried = [];
  const active = await detectFromActiveFile(o.activeFile);
  let served = null;
  if (active && !active.ui) tried.push('active_volumio_ui names an interface this plugin has no look for: ' + active.name);
  const needServed = !(active && active.ui);
  if (needServed && o.baseUrl !== null) {
    const urls = o.baseUrl ? [o.baseUrl] : candidateUrls();
    for (const url of urls) {
      try {
        served = await detectFromServedUi(url, get);
        if (served) {
          served.url = url;
          break;
        }
        tried.push(url + ' (no style sheet found)');
      } catch (err) {
        tried.push(url + ' (' + err.message + ')');
      }
    }
  }
  const flags = await detectFromFlags(o.flagDir);
  const appearance = await detectFromAppearance(o.appearanceFile);
  const common = { files: flags.files, flagGuess: flags.ui, tried };
  if (active && active.ui) return Object.assign({ ui: active.ui, source: 'active', name: active.name, path: active.path }, common);
  if (served) return Object.assign({ ui: served.ui, source: 'stylesheet', stylesheet: served.stylesheet, url: served.url }, common);
  if (appearance) return Object.assign({ ui: appearance.ui, source: 'appearance', setting: appearance.key + '=' + appearance.value }, common);
  return Object.assign({ ui: flags.ui, source: 'flags' }, common);
}

/**
 * Decide how the page should look.
 * cfg: { themeMode, accent } where accent ("r,g,b" or "") overrides the accent colour of the look.
 * opts: see detectUi (a string is taken as the flag directory).
 */
async function resolveTheme(cfg, opts) {
  const accent = parseAccent(cfg && cfg.accent);
  let mode = normaliseMode(cfg && cfg.themeMode);
  let detected = null;
  if (mode === 'auto') {
    detected = await detectUi(opts);
    mode = detected.ui;
  }
  return { mode, accent, detected };
}

module.exports = { parseAccent, normaliseMode, detectUi, detectFromServedUi, detectFromActiveFile, detectFromAppearance, candidateUrls, classifyCss, resolveTheme, MODES, UIS, UI_FLAG_DIR };

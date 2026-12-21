'use strict';

const fs = require('fs');
const path = require('path');

const COLUMN_KEYS = ['name', 'folder', 'discnumber', 'tracknumber', 'title', 'artist', 'albumartist', 'album', 'date', 'genre', 'format'];
// the two file name patterns the user types, and the tool boxes that were left open
const PATTERN_KEYS = ['rename', 'fromFilename'];
const TOOL_KEYS = ['lookup', 'track', 'trim', 'number', 'replace', 'fromName', 'rename'];
const MAX_PATTERN = 200;
const VIEW_PARAMS = ['reason', 'size', 'match'];
const MIN_WIDTH = 40;
const MAX_WIDTH = 1200;

/** Keep only known columns with a sensible pixel width. */
function sanitizeColumns(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  COLUMN_KEYS.forEach((key) => {
    const raw = input[key];
    if (typeof raw !== 'number' && !(typeof raw === 'string' && raw.trim() !== '')) return; // not null, '' or booleans
    const n = Math.round(Number(raw));
    if (Number.isFinite(n)) out[key] = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, n));
  });
  return out;
}

/** Known patterns only, as plain text without control characters; an empty one means "use the default". */
function sanitizePatterns(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  PATTERN_KEYS.forEach((key) => {
    if (typeof input[key] !== 'string') return;
    const text = input[key].replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_PATTERN);
    if (text) out[key] = text;
  });
  return out;
}

/** The Library check that was open last: { check: 'missing_artist', params: { reason: 'any' } }. */
function sanitizeView(input) {
  if (!input || typeof input !== 'object' || typeof input.check !== 'string' || !/^[a-z_]{3,40}$/.test(input.check)) return {};
  const params = {};
  VIEW_PARAMS.forEach((key) => {
    const value = input.params && input.params[key];
    if (typeof value === 'string' && /^[A-Za-z0-9_.-]{1,40}$/.test(value)) params[key] = value;
  });
  return { check: input.check, params };
}

function sanitizeTools(input) {
  return Array.isArray(input) ? TOOL_KEYS.filter((key) => input.includes(key)) : [];
}

const copy = (data) => ({ columns: Object.assign({}, data.columns), patterns: Object.assign({}, data.patterns), toolsOpen: data.toolsOpen.slice(), library: JSON.parse(JSON.stringify(data.library || {})) });

/**
 * Small settings kept next to the plugin's configuration: the column widths of the file list, the file name
 * patterns the user typed and the tool boxes that are open.
 * With no file the values live in memory only.
 */
class Prefs {
  constructor(file) {
    this.file = file || null;
    this.data = null;
    this.queue = Promise.resolve();
  }

  _serialise(task) {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => {});
    return run;
  }

  async _load() {
    if (this.data) return this.data;
    let parsed = {};
    if (this.file) {
      try {
        parsed = JSON.parse(await fs.promises.readFile(this.file, 'utf8'));
      } catch (err) {
        parsed = {};
      }
    }
    this.data = { columns: sanitizeColumns(parsed.columns), patterns: sanitizePatterns(parsed.patterns), toolsOpen: sanitizeTools(parsed.toolsOpen), library: sanitizeView(parsed.library) };
    return this.data;
  }

  get() {
    return this._serialise(async () => {
      const data = await this._load();
      return copy(data);
    });
  }

  /** patch: any of { columns, patterns, toolsOpen }; what is not in the patch stays as it is. An empty object or list resets that part. */
  set(patch) {
    return this._serialise(async () => {
      const data = await this._load();
      const has = (key) => patch && Object.prototype.hasOwnProperty.call(patch, key);
      if (has('columns')) data.columns = sanitizeColumns(patch.columns);
      if (has('patterns')) data.patterns = sanitizePatterns(patch.patterns);
      if (has('toolsOpen')) data.toolsOpen = sanitizeTools(patch.toolsOpen);
      if (has('library')) data.library = sanitizeView(patch.library);
      if (this.file) {
        await fs.promises.mkdir(path.dirname(this.file), { recursive: true });
        const tmp = this.file + '.tmp';
        await fs.promises.writeFile(tmp, JSON.stringify(data));
        await fs.promises.rename(tmp, this.file);
      }
      return copy(data);
    });
  }
}

module.exports = { Prefs, sanitizeColumns, sanitizePatterns, sanitizeTools, sanitizeView, COLUMN_KEYS, PATTERN_KEYS, TOOL_KEYS, MIN_WIDTH, MAX_WIDTH, MAX_PATTERN };

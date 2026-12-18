'use strict';

const fs = require('fs');
const path = require('path');

const FIELDS = [
  'title', 'artist', 'album', 'albumartist', 'composer',
  'genre', 'date', 'tracknumber', 'discnumber', 'comment'
];

const AUDIO_EXT = new Set([
  '.mp3', '.flac', '.ogg', '.oga', '.opus', '.m4a', '.mp4', '.m4b', '.aac',
  '.wav', '.aiff', '.aif', '.wma', '.dsf', '.dff', '.ape', '.wv', '.alac'
]);
const EDITABLE_EXT = new Set(['.mp3', '.flac', '.ogg', '.oga', '.opus', '.m4a', '.mp4', '.m4b']);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function isAudio(name) {
  return AUDIO_EXT.has(path.extname(name).toLowerCase());
}

function isEditable(name) {
  return EDITABLE_EXT.has(path.extname(name).toLowerCase());
}

function parseRoots(value) {
  const seen = new Set();
  const roots = [];
  String(value || '').split(/[,;\n]/).forEach((raw) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const abs = path.resolve('/', trimmed);
    if (abs === '/' || seen.has(abs)) return;
    seen.add(abs);
    roots.push(abs);
  });
  return roots;
}

function within(root, target) {
  const base = root.endsWith('/') ? root : root + '/';
  return target === root || target.startsWith(base);
}

/**
 * Validate a client-supplied path. It must sit inside a configured root both
 * lexically (blocks "..") and after symlinks are resolved (blocks escapes).
 * Returns the normalised absolute path.
 */
async function resolveSafe(roots, input) {
  if (typeof input !== 'string' || !input || input.includes('\0')) {
    throw new HttpError(400, 'Invalid path');
  }
  const lexical = path.resolve('/', input);
  if (!roots.some((r) => within(r, lexical))) {
    throw new HttpError(403, 'Path is outside the configured music folders');
  }
  let real;
  try {
    real = await fs.promises.realpath(lexical);
  } catch (err) {
    throw new HttpError(404, 'Not found');
  }
  const realRoots = (await Promise.all(
    roots.map((r) => fs.promises.realpath(r).catch(() => null))
  )).filter(Boolean);
  if (!realRoots.some((r) => within(r, real))) {
    throw new HttpError(403, 'Path resolves outside the configured music folders');
  }
  return lexical;
}

async function listDir(dir) {
  const entries = await fs.promises.readdir(dir, { withFileTypes: true });
  const dirs = [];
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    let isDir = entry.isDirectory();
    let isFile = entry.isFile();
    if (entry.isSymbolicLink()) {
      try {
        const st = await fs.promises.stat(full);
        isDir = st.isDirectory();
        isFile = st.isFile();
      } catch (err) {
        continue;
      }
    }
    if (isDir) {
      dirs.push({ name: entry.name, path: full });
    } else if (isFile && isAudio(entry.name)) {
      let size = 0;
      let mtime = 0;
      try {
        const st = await fs.promises.stat(full);
        size = st.size;
        mtime = st.mtimeMs;
      } catch (err) {
        continue;
      }
      files.push({ name: entry.name, path: full, size, mtime });
    }
  }
  dirs.sort((a, b) => collator.compare(a.name, b.name));
  files.sort((a, b) => collator.compare(a.name, b.name));
  return { dirs, files };
}

/**
 * Every audio file in a folder and all folders below it. Hidden entries are skipped and linked folders
 * are not followed (no loops, no way out of the music folders). Stops at `limit` files.
 * Returns { files: [{ name, rel }], truncated, folders, skipped } sorted by folder, then name.
 */
async function listTree(dir, { limit = 5000, maxDepth = 12 } = {}) {
  const files = [];
  let truncated = false;
  let skipped = 0;
  let folders = 1;
  async function walk(current, rel, depth) {
    let entries;
    try {
      entries = await fs.promises.readdir(current, { withFileTypes: true });
    } catch (err) {
      skipped += 1;
      return;
    }
    entries.sort((a, b) => collator.compare(a.name, b.name));
    for (const entry of entries) {
      if (truncated) return;
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory()) {
        if (depth < maxDepth) {
          folders += 1;
          await walk(path.join(current, entry.name), rel ? rel + '/' + entry.name : entry.name, depth + 1);
        }
      } else if ((entry.isFile() || entry.isSymbolicLink()) && isAudio(entry.name)) {
        if (entry.isSymbolicLink()) {
          const ok = await fs.promises.stat(path.join(current, entry.name)).then((st) => st.isFile(), () => false);
          if (!ok) continue;
        }
        if (files.length >= limit) {
          truncated = true;
          return;
        }
        files.push({ name: entry.name, rel });
      }
    }
  }
  await walk(dir, '', 0);
  files.sort((a, b) => collator.compare(a.rel, b.rel) || collator.compare(a.name, b.name));
  return { files, truncated, folders, skipped };
}

/** resolveSafe for many paths: the real paths of the roots are looked up once. */
function makeResolver(roots) {
  let realRoots = null;
  return async function resolve(input) {
    if (typeof input !== 'string' || !input || input.includes('\0')) throw new HttpError(400, 'Invalid path');
    const lexical = path.resolve('/', input);
    if (!roots.some((r) => within(r, lexical))) throw new HttpError(403, 'Path is outside the configured music folders');
    let real;
    try {
      real = await fs.promises.realpath(lexical);
    } catch (err) {
      throw new HttpError(404, 'Not found');
    }
    if (!realRoots) {
      realRoots = (await Promise.all(roots.map((r) => fs.promises.realpath(r).catch(() => null)))).filter(Boolean);
    }
    if (!realRoots.some((r) => within(r, real))) throw new HttpError(403, 'Path resolves outside the configured music folders');
    return lexical;
  };
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const NUMERIC_FIELDS = ['tracknumber', 'discnumber'];
const PLACEHOLDER = /(%[a-z]+(?::[1-9])?)/;

/**
 * Break a pattern into text and fields. A field is "%name" or, for the numeric fields, "%name:N" (N digits).
 * Returns [{ text } | { field, width }].
 */
function tokenize(pattern) {
  const tokens = [];
  String(pattern).split(PLACEHOLDER).forEach((part) => {
    const m = /^%([a-z]+)(?::([1-9]))?$/.exec(part);
    if (m && (FIELDS.includes(m[1]) || m[1] === 'ignore')) {
      const numeric = NUMERIC_FIELDS.includes(m[1]);
      tokens.push({ field: m[1], width: numeric && m[2] ? Number(m[2]) : 0 });
      if (m[2] && !numeric) tokens.push({ text: ':' + m[2] });   // a width means nothing for text: it stays as typed
    } else if (part) {
      tokens.push({ text: part });
    }
  });
  return tokens;
}

/**
 * Split a run of digits over the numbers written directly after each other ("0101" for %discnumber%tracknumber).
 * Numbers with a width take exactly that many digits; the others share what is left. Without any width the last
 * number gets two digits and the first one the digits before them (a disc number can have 1 to 4 digits).
 * Returns the values in order, or null when the digits do not fit.
 */
function splitDigits(digits, widths) {
  const known = widths.reduce((sum, w) => sum + w, 0);
  const free = widths.filter((w) => !w).length;
  if (digits.length < known + free) return null;
  const sizes = widths.slice();
  if (free === 0) {
    if (digits.length !== known) return null;
  } else if (free === 1) {
    sizes[widths.indexOf(0)] = digits.length - known;
  } else {
    // two numbers without a width: the last one gets two digits (one when there are only two digits in all)
    const last = Math.min(2, digits.length - 1);
    sizes[sizes.length - 1] = last;
    sizes[0] = digits.length - last;
  }
  const out = [];
  let at = 0;
  sizes.forEach((size) => {
    out.push(digits.slice(at, at + size));
    at += size;
  });
  return out;
}

/**
 * Pull tag values out of a file name. "%tracknumber - %title" style, using the field names (%title, %artist,
 * %album, %tracknumber, ...) or %ignore. Disc and track numbers can follow each other ("%discnumber%tracknumber"
 * reads 0101 as disc 01, track 01) and can be given a number of digits ("%discnumber:1%tracknumber:3").
 * Returns null when the name does not match.
 */
function parsePattern(pattern, fileName) {
  const base = fileName.replace(/\.[^.]+$/, '');
  const tokens = tokenize(pattern);
  const groups = [];     // what each capture group stands for: { fields: [{ name, width }] }
  let source = '^';
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.text !== undefined) {
      source += escapeRegex(token.text);
      continue;
    }
    const numeric = NUMERIC_FIELDS.includes(token.field);
    const next = tokens[i + 1];
    if (numeric && next && next.field && NUMERIC_FIELDS.includes(next.field)) {
      // numbers directly after each other: one run of digits, split afterwards
      const run = [token];
      while (tokens[i + 1] && tokens[i + 1].field && NUMERIC_FIELDS.includes(tokens[i + 1].field)) {
        run.push(tokens[i + 1]);
        i += 1;
      }
      const widths = run.map((t) => t.width);
      source += widths.every((w) => w) ? `(\\d{${widths.reduce((a, b) => a + b, 0)}})` : '(\\d+)';
      groups.push({ run });
    } else if (numeric && token.width) {
      source += `(\\d{${token.width}})`;
      groups.push({ run: [token] });
    } else if (numeric && next && next.field) {
      source += '(\\d+)';                      // "01Song": the digits are the number
      groups.push({ run: [token] });
    } else {
      source += '(.+?)';
      groups.push({ run: [token] });
    }
  }
  source += '$';
  let match;
  try {
    match = new RegExp(source).exec(base);
  } catch (err) {
    return null;
  }
  if (!match) return null;
  const out = {};
  for (let g = 0; g < groups.length; g++) {
    const run = groups[g].run;
    const text = match[g + 1].trim();
    if (run.length === 1) {
      if (run[0].field !== 'ignore') out[run[0].field] = text;
      continue;
    }
    const parts = splitDigits(text, run.map((t) => t.width));
    if (!parts) return null;
    run.forEach((t, k) => { out[t.field] = parts[k]; });
  }
  return out;
}

function cleanFileName(text) {
  return text
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 180);
}

/**
 * Build a file name (without extension) from tags. Returns null when a
 * referenced tag is empty or the pattern names an unknown field.
 */
function formatPattern(pattern, tags) {
  let missing = false;
  const text = String(pattern).replace(/%([a-z]+)(?::([1-9]))?/g, (whole, name, width) => {
    if (!FIELDS.includes(name)) {
      missing = true;
      return whole;
    }
    let value = String(tags[name] || '');
    if (NUMERIC_FIELDS.includes(name)) {
      const n = parseInt(value.split('/')[0], 10);
      value = Number.isFinite(n) ? String(n).padStart(width ? Number(width) : 2, '0') : '';
    }
    if (!value) missing = true;
    return cleanFileName(value) + (width && !NUMERIC_FIELDS.includes(name) ? ':' + width : '');
  });
  const result = cleanFileName(text);
  return missing || !result ? null : result;
}

/** exact: keep the spaces at the start and the end (what undo puts back is what was there). */
function sanitizeTagValue(value, exact) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return undefined;
  const stripped = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  const cleaned = (exact ? stripped : stripped.trim()).slice(0, 4000);
  return cleaned === '' ? null : cleaned;
}

function sanitizeTags(tags, options) {
  const out = {};
  if (!tags || typeof tags !== 'object') return out;
  FIELDS.forEach((field) => {
    if (Object.prototype.hasOwnProperty.call(tags, field)) {
      const value = sanitizeTagValue(tags[field], !!(options && options.exact));
      if (value !== undefined) out[field] = value;
    }
  });
  return out;
}

module.exports = {
  FIELDS, HttpError, isAudio, isEditable, parseRoots, within, resolveSafe,
  listDir, listTree, makeResolver, parsePattern, formatPattern, sanitizeTags, collator
};

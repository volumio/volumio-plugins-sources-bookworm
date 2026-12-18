'use strict';

const FIELDS = [
  ['title', 'Title'], ['artist', 'Artist'], ['album', 'Album'], ['albumartist', 'Album artist'],
  ['composer', 'Composer'], ['genre', 'Genre'], ['date', 'Year / date'],
  ['tracknumber', 'Track'], ['discnumber', 'Disc'], ['comment', 'Comment']
];
const COLUMNS = [
  ['name', 'File'], ['discnumber', 'Disc'], ['tracknumber', 'Track'], ['title', 'Title'],
  ['artist', 'Artist'], ['albumartist', 'Album artist'], ['album', 'Album'],
  ['date', 'Year'], ['genre', 'Genre'], ['format', 'Format']
];
const FOLDER_COLUMN = ['folder', 'Folder'];
const ALL_COLUMNS = COLUMNS.concat([FOLDER_COLUMN]);
const TAG_CHUNK = 100;
const NARROW = new Set(['discnumber', 'tracknumber', 'date']);
const PLACEHOLDER = new Set(['title', 'artist', 'albumartist', 'album']);
const DEFAULT_WIDTHS = {
  name: 300, folder: 220, discnumber: 60, tracknumber: 64, title: 260, artist: 200,
  albumartist: 200, album: 240, date: 70, genre: 140, format: 170
};
const CHECK_WIDTH = 40;
const MIN_COL = 40;
const MAX_COL = 1200;

const state = {
  cfg: { readOnly: false, roots: [] },
  path: '', parent: null, dirs: [], tracks: [],
  selected: new Set(), anchor: null, dirty: new Set(), artVersion: 0,
  folderWritable: true, folderNote: null, canEnable: false, autoRw: true, rw: { sessions: [] },
  preview: null, // { rows: Map(path -> { changes, before, newName, note, cover }) }
  sources: [{ id: 'musicbrainz', label: 'MusicBrainz', enabled: true, note: '' }], lookupSource: 'musicbrainz',
  virtual: null, // set while the list shows the result of a library check: { query, title, total }
  recursive: false, truncated: false, limit: 5000, loadToken: 0, loading: null, collapsed: new Set(),
  patterns: {}, // the file name patterns the user typed: { rename, fromFilename }
  toolsOpen: [], // the tool boxes that are open
  colWidths: {} // widths the user changed, in pixels; the rest use DEFAULT_WIDTHS
};

const $ = (selector) => document.querySelector(selector);

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  Object.entries(attrs || {}).forEach(([key, value]) => {
    if (key === 'class') el.className = value;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (value === true) el.setAttribute(key, '');
    else if (value !== false && value != null) el.setAttribute(key, value);
  });
  kids.flat().forEach((kid) => {
    if (kid !== null && kid !== undefined && kid !== false) {
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
  });
  return el;
}

function toast(message, kind) {
  const el = h('div', { class: kind || '' }, message);
  $('#toast').append(el);
  setTimeout(() => el.remove(), kind === 'error' ? 7000 : 3500);
}

async function api(url, body) {
  const options = body === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-TagManager': '1' },
    body: JSON.stringify(body)
  };
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || response.statusText);
  return data;
}

function guard(fn) {
  return async (...args) => {
    try {
      await fn(...args);
    } catch (err) {
      toast(err.message, 'error');
    }
  };
}

// ------------------------------------------------------------------ loading

const isSelectable = (track) => track.editable && track.loaded !== false;

async function load(folder, keepSelection, recursive) {
  const token = ++state.loadToken;
  state.loading = null;
  const keep = keepSelection ? new Set(state.selected) : new Set();
  const wantTree = !!recursive && !!folder;
  const data = await api('/api/list?path=' + encodeURIComponent(folder || '') + (wantTree ? '&recursive=1' : ''));
  if (token !== state.loadToken) return; // another folder was opened meanwhile
  state.virtual = null;
  state.path = data.path;
  state.parent = data.parent;
  state.dirs = data.dirs;
  state.tracks = data.tracks;
  state.recursive = !!data.recursive;
  state.collapsed = new Set();
  state.truncated = !!data.truncated;
  state.limit = data.limit || state.limit;
  state.folderWritable = data.writable !== false;
  state.folderNote = data.writableNote || null;
  state.canEnable = !!data.canEnable;
  state.autoRw = data.autoRw !== false;
  state.selected = new Set(data.tracks.filter((t) => keep.has(t.path) && isSelectable(t)).map((t) => t.path));
  state.anchor = null;
  state.dirty.clear();
  state.preview = null;
  state.artVersion += 1;
  render();
  refreshRw();
  if (state.recursive) await loadAllTags(token);
}

/** A folder tree is listed first (fast); the tags of its files then arrive in chunks, with progress. */
async function loadAllTags(token) {
  const pending = state.tracks.filter((t) => t.loaded === false);
  if (!pending.length) return;
  state.loading = { done: 0, total: pending.length };
  updateLoadBar();
  for (let i = 0; i < pending.length; i += TAG_CHUNK) {
    if (token !== state.loadToken || !state.loading) return; // stopped or another folder opened
    const chunk = pending.slice(i, i + TAG_CHUNK);
    let data;
    try {
      data = await api('/api/tags', { paths: chunk.map((t) => t.path) });
    } catch (err) {
      if (token === state.loadToken) {
        toast(err.message, 'error');
        state.loading = null;
        render();
      }
      return;
    }
    if (token !== state.loadToken || !state.loading) return;
    const byPath = new Map(data.tracks.map((t) => [t.path, t]));
    chunk.forEach((track) => {
      const fresh = byPath.get(track.path);
      if (fresh) Object.assign(track, fresh);
      patchRow(track);
    });
    state.loading.done += chunk.length;
    updateLoadBar();
  }
  if (token === state.loadToken) {
    state.loading = null;
    render();
  }
}

function stopLoading() {
  state.loading = null;
  render();
}

/** After a change, only the selected tracks of a folder tree are read again (not the whole tree). */
async function refreshSelected() {
  const token = state.loadToken;
  const selection = orderedSelection();
  for (let i = 0; i < selection.length; i += 300) {
    const chunk = selection.slice(i, i + 300);
    const data = await api('/api/tags', { paths: chunk.map((t) => t.path) });
    const byPath = new Map(data.tracks.map((t) => [t.path, t]));
    chunk.forEach((track) => { const fresh = byPath.get(track.path); if (fresh) Object.assign(track, fresh); });
  }
  if (!state.virtual) {
    try {
      const meta = await api('/api/list?path=' + encodeURIComponent(state.path) + '&tags=0');
      state.folderWritable = meta.writable !== false;
      state.folderNote = meta.writableNote || null;
      state.canEnable = !!meta.canEnable;
      state.autoRw = meta.autoRw !== false;
    } catch (err) {
      // keep what is shown
    }
  }
  if (token !== state.loadToken) return;
  state.dirty.clear();
  state.preview = null;
  state.artVersion += 1;
  render();
  refreshRw();
}

const reload = (keep) => (state.recursive && keep ? refreshSelected() : (state.virtual ? libReloadView() : load(state.path, keep, state.recursive)));

function orderedSelection() {
  return state.tracks.filter((t) => state.selected.has(t.path));
}

// ------------------------------------------------------------------ rendering

function render() {
  updateBanner();
  updateLoadBar();
  renderCrumbs();
  renderBrowser();
  renderPanel();
}

function renderCrumbs() {
  const nav = $('#crumbs');
  nav.replaceChildren(h('button', { class: 'link', onclick: guard(() => load('')) }, 'Storage'));
  if (state.virtual) {
    nav.append(' / ', h('span', {}, 'Library check: ' + state.virtual.title));
    return;
  }
  if (!state.path) return;
  const root = state.cfg.roots.find((r) => state.path === r || state.path.startsWith(r + '/')) || '';
  let current = root;
  nav.append(' / ', h('button', { class: 'link', onclick: guard(() => load(root)) }, root));
  state.path.slice(root.length).split('/').filter(Boolean).forEach((part) => {
    current += '/' + part;
    const target = current;
    nav.append(' / ', h('button', { class: 'link', onclick: guard(() => load(target)) }, part));
  });
}

/** New value with the changed part highlighted and the removed part struck through. */
function diffNode(oldValue, newValue) {
  const before = oldValue || '';
  const after = newValue || '';
  if (!after) return h('del', {}, before ? '(cleared) ' + before : '(empty)');
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1;
  let end = 0;
  while (end < before.length - start && end < after.length - start
    && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1;
  const removed = before.slice(start, before.length - end);
  const added = after.slice(start, after.length - end);
  return h('span', { title: before ? 'was: ' + before : 'was empty' },
    after.slice(0, start),
    removed ? h('del', {}, removed) : null,
    added ? h('mark', {}, added) : null,
    after.slice(after.length - end));
}

function previewRow(track, row) {
  const hasChange = !!(row.newName || row.cover || (row.changes && Object.keys(row.changes).length));
  const cells = columns().map(([key]) => {
    let content = null;
    if (key === 'name') {
      const parts = [];
      if (row.newName) parts.push(h('mark', { title: 'was: ' + track.name }, row.newName));
      if (row.note) parts.push('⚠ ' + row.note);
      if (row.cover) parts.push('🖼 new cover');
      content = parts.length ? parts.flatMap((p, i) => (i ? [' · ', p] : [p])) : null;
    } else if (row.changes && Object.prototype.hasOwnProperty.call(row.changes, key)) {
      content = diffNode((row.before || {})[key], row.changes[key]);
    }
    return h('td', { class: NARROW.has(key) ? 'num' : '' }, content);
  });
  return h('tr', { class: 'previewrow' + (hasChange ? '' : ' warn') }, h('td', { class: 'arrow' }, '↳'), cells);
}

function formatCell(track, key) {
  if (key === 'name') return track.name;
  if (key === 'folder') return track.folder || '.';
  if (key === 'format') {
    const info = track.info || {};
    const bits = [track.name.split('.').pop().toUpperCase()];
    if (info.bitrate) bits.push(Math.round(info.bitrate / 1000) + 'k');
    if (info.sampleRate) bits.push((info.sampleRate / 1000) + 'kHz');
    return bits.join(' ');
  }
  return (track.tags && track.tags[key]) || '';
}

// ------------------------------------------------------------------ column widths

const widthOf = (key) => state.colWidths[key] || DEFAULT_WIDTHS[key];
const clampWidth = (n) => Math.min(MAX_COL, Math.max(MIN_COL, Math.round(n)));

function columns() {
  return state.recursive ? [COLUMNS[0], FOLDER_COLUMN].concat(COLUMNS.slice(1)) : COLUMNS;
}

function cleanWidths(input) {
  const out = {};
  ALL_COLUMNS.forEach(([key]) => {
    const raw = input && input[key];
    if (typeof raw !== 'number' && !(typeof raw === 'string' && raw.trim() !== '')) return;
    const n = Number(raw);
    if (Number.isFinite(n)) out[key] = clampWidth(n);
  });
  return out;
}

let saveTimer = null;
function saveColumns() {
  try { localStorage.setItem('mtm.columns', JSON.stringify(state.colWidths)); } catch (err) { /* private mode */ }
  clearTimeout(saveTimer);
  // kept on the device, so the widths survive a reboot and are the same in every browser
  saveTimer = setTimeout(() => {
    api('/api/prefs', { columns: state.colWidths }).catch(() => toast('Could not save the column widths', 'error'));
  }, 400);
}

const DEFAULT_PATTERN = '%tracknumber - %title';

// ready-made patterns for the dropdowns of "Tags → file name" and "File name → tags"
const RENAME_PRESETS = [
  '%tracknumber - %title', '%tracknumber %title', '%tracknumber. %title', '%title',
  '%artist - %title', '%tracknumber - %artist - %title', '%album - %tracknumber - %title',
  '%artist - %album - %tracknumber - %title', '%albumartist - %album - %tracknumber - %title', '%discnumber-%tracknumber - %title',
  '%discnumber%tracknumber - %title'
];
const FROM_NAME_PRESETS = [
  '%tracknumber - %title', '%tracknumber %title', '%tracknumber. %title', '%title',
  '%artist - %title', '%tracknumber - %artist - %title', '%artist - %album - %tracknumber - %title', '%discnumber-%tracknumber - %title',
  '%discnumber%tracknumber - %title', '%discnumber%tracknumber - %artist - %title'
];
const PATTERN_TAGS = [
  ['title', 'Title'], ['artist', 'Artist'], ['album', 'Album'], ['albumartist', 'Album artist'], ['tracknumber', 'Track number'],
  ['discnumber', 'Disc number'], ['date', 'Year / date'], ['genre', 'Genre'], ['composer', 'Composer'], ['comment', 'Comment']
];

/** The same cleaning of file names as lib/fsutil.js (cleanFileName). */
function cleanName(text) {
  return text
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 180);
}

/** What a pattern gives for these tags (as the plugin builds file names), or null when a tag is empty. */
function exampleName(pattern, tags) {
  let missing = false;
  const text = String(pattern).replace(/%([a-z]+)(?::([1-9]))?/g, (whole, name, width) => {
    if (!PATTERN_TAGS.some(([key]) => key === name)) {
      missing = true;
      return whole;
    }
    const numeric = name === 'tracknumber' || name === 'discnumber';
    let value = String((tags && tags[name]) || '');
    if (numeric) {
      const n = parseInt(value.split('/')[0], 10);
      value = Number.isFinite(n) ? String(n).padStart(width ? Number(width) : 2, '0') : '';
    }
    if (!value) missing = true;
    return cleanName(value) + (width && !numeric ? ':' + width : '');
  });
  const result = cleanName(text);
  return missing || !result ? null : result;
}

/**
 * The pattern field with two dropdowns: ready-made patterns (with an example from the first selected track)
 * and "Add a tag", which puts a placeholder where the cursor is. What is typed is kept on the device.
 */
function patternForm(input, presets, first, withExample, allowIgnore) {
  const custom = '__custom';
  const label = (pattern) => {
    const example = withExample && first ? exampleName(pattern, first.tags) : null;
    return example ? example + '   (' + pattern + ')' : pattern;
  };
  const picker = h('select', { 'aria-label': 'Ready-made patterns' },
    presets.map((p) => h('option', { value: p }, label(p))), h('option', { value: custom }, 'Custom pattern…'));
  const tagPicker = h('select', { 'aria-label': 'Add a tag to the pattern' }, h('option', { value: '' }, 'Add a tag…'),
    PATTERN_TAGS.map(([key, name]) => h('option', { value: key }, name + '  (%' + key + ')')),
    allowIgnore ? h('option', { value: 'ignore' }, 'Skip a part of the name  (%ignore)') : null);
  const example = withExample ? h('p', { class: 'hint' }) : null;
  const sync = () => {
    const text = input.value.trim();
    picker.value = presets.includes(text) ? text : custom;
    if (!example) return;
    const name = first ? exampleName(text, first.tags) : null;
    const ext = first && first.name.includes('.') ? first.name.slice(first.name.lastIndexOf('.')) : '';
    example.textContent = first
      ? (name ? 'Example for “' + first.name + '”: ' + name + ext : 'No example: a tag used in the pattern is empty for “' + first.name + '” (such tracks are skipped).')
      : '';
  };
  picker.addEventListener('change', () => {
    if (picker.value === custom) {
      input.focus();
      input.select();
      return;
    }
    input.value = picker.value;
    input.dispatchEvent(new Event('input'));
  });
  tagPicker.addEventListener('change', () => {
    if (!tagPicker.value) return;
    const token = '%' + tagPicker.value;
    const start = input.selectionStart === null || input.selectionStart === undefined ? input.value.length : input.selectionStart;
    const end = input.selectionEnd === null || input.selectionEnd === undefined ? start : input.selectionEnd;
    input.value = input.value.slice(0, start) + token + input.value.slice(end);
    input.focus();
    input.setSelectionRange(start + token.length, start + token.length);
    tagPicker.value = '';
    input.dispatchEvent(new Event('input'));
  });
  input.addEventListener('input', sync);
  sync();
  return h('div', { class: 'form' }, h('label', {}, 'Ready-made patterns', picker), h('label', {}, 'Pattern', input),
    h('label', {}, 'Add a tag', tagPicker), example);
}

/** Kept on the device with the column widths (and in the browser as a copy), so they survive a reboot. */
let prefsTimer = null;
function savePrefs() {
  try { localStorage.setItem('mtm.tools', JSON.stringify({ patterns: state.patterns, toolsOpen: state.toolsOpen })); } catch (err) { /* private mode */ }
  clearTimeout(prefsTimer);
  prefsTimer = setTimeout(() => {
    api('/api/prefs', { patterns: state.patterns, toolsOpen: state.toolsOpen }).catch(() => toast('Could not save your pattern', 'error'));
  }, 400);
}

function rememberPattern(key, value) {
  const text = String(value || '').trim();
  if (text) state.patterns[key] = text;
  else delete state.patterns[key];
  savePrefs();
}

function rememberTool(key, open) {
  const has = state.toolsOpen.includes(key);
  if (open && !has) state.toolsOpen = state.toolsOpen.concat(key);
  else if (!open && has) state.toolsOpen = state.toolsOpen.filter((k) => k !== key);
  else return;
  savePrefs();
}

/** A tool box (details) that stays open or closed the way you left it. */
function toolBox(key, title, ...kids) {
  const box = h('details', { open: state.toolsOpen.includes(key) }, h('summary', {}, title), ...kids);
  box.addEventListener('toggle', () => rememberTool(key, box.open));
  return box;
}

const SOURCE_HINTS = {
  musicbrainz: 'The open music database: best structured data; limits requests, so it can be busy.',
  deezer: 'Mainstream releases, no account needed, generous limits.',
  discogs: 'Exact CD and vinyl releases, deluxe editions, genre and style. Needs your token.'
};

async function loadSources() {
  try {
    const data = await api('/api/lookup/sources');
    if (Array.isArray(data.sources) && data.sources.length) state.sources = data.sources;
  } catch (err) {
    // keep MusicBrainz only
  }
  let saved = '';
  try { saved = localStorage.getItem('mtm.source') || ''; } catch (err) { saved = ''; }
  const wanted = state.lookupSource === 'musicbrainz' && saved ? saved : state.lookupSource;
  const info = state.sources.find((s) => s.id === wanted);
  state.lookupSource = info && info.enabled ? wanted : 'musicbrainz';
}

async function loadColumns() {
  let stored = {};
  let tools = null;
  try {
    const prefs = await api('/api/prefs');
    stored = prefs.columns || {};
    tools = { patterns: prefs.patterns || {}, toolsOpen: prefs.toolsOpen || [] };
  } catch (err) { /* use the browser copy */ }
  if (!Object.keys(stored).length) {
    try { stored = JSON.parse(localStorage.getItem('mtm.columns') || '{}'); } catch (err) { stored = {}; }
  }
  state.colWidths = cleanWidths(stored);
  if (!tools || (!Object.keys(tools.patterns).length && !tools.toolsOpen.length)) {
    try { tools = JSON.parse(localStorage.getItem('mtm.tools') || 'null') || tools; } catch (err) { /* nothing saved */ }
  }
  if (tools) {
    state.patterns = {};
    ['rename', 'fromFilename'].forEach((key) => { if (tools.patterns && typeof tools.patterns[key] === 'string' && tools.patterns[key]) state.patterns[key] = tools.patterns[key]; });
    state.toolsOpen = Array.isArray(tools.toolsOpen) ? tools.toolsOpen.filter((k) => typeof k === 'string') : [];
  }
}

/** Drag, arrow keys or double-click (reset) on a header handle. */
function attachResize(handle, key, colEl, updateTableWidth) {
  const apply = (width) => {
    state.colWidths[key] = clampWidth(width);
    colEl.style.width = widthOf(key) + 'px';
    updateTableWidth();
  };
  handle.addEventListener('click', (e) => e.stopPropagation());
  handle.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = widthOf(key);
    handle.setPointerCapture(e.pointerId);
    handle.classList.add('active');
    const move = (ev) => apply(startWidth + ev.clientX - startX);
    const done = () => {
      handle.classList.remove('active');
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', done);
      handle.removeEventListener('pointercancel', done);
      saveColumns();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', done);
    handle.addEventListener('pointercancel', done);
  });
  handle.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    delete state.colWidths[key];
    colEl.style.width = widthOf(key) + 'px';
    updateTableWidth();
    saveColumns();
  });
  handle.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    apply(widthOf(key) + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 50 : 10));
    saveColumns();
  });
}

const rowMap = new Map();

function buildRow(track, index) {
  const selectable = isSelectable(track);
  const box = h('input', { type: 'checkbox', disabled: !selectable });
  box.checked = state.selected.has(track.path);
  return h('tr', {
    hidden: state.recursive && state.collapsed.has(track.folder),
    class: 'track' + (state.selected.has(track.path) ? ' selected' : '') + (selectable ? '' : ' locked') + (track.loaded === false ? ' pending' : ''),
    title: !track.editable ? 'Tag editing is not supported for this format' : (track.loaded === false ? 'The tags are still loading' : ''),
    onclick: (e) => selectRow(e, track, index)
  }, h('td', {}, box), columns().map(([key]) => {
    const text = formatCell(track, key);
    return h('td', { class: (text ? '' : 'empty') + (NARROW.has(key) ? ' num' : ''), title: text }, text || (PLACEHOLDER.has(key) ? '—' : ''));
  }));
}

/** Redraw one row in place (used while the tags of a big folder tree arrive). */
function patchRow(track) {
  const entry = rowMap.get(track.path);
  if (!entry || !entry.tr.isConnected) return;
  const fresh = buildRow(track, entry.index);
  entry.tr.replaceWith(fresh);
  rowMap.set(track.path, { tr: fresh, index: entry.index });
}

function updateLoadBar() {
  const bar = $('#loadbar');
  if (!bar) return;
  bar.replaceChildren();
  bar.hidden = !state.recursive && !state.loading;
  if (bar.hidden) return;
  if (state.virtual) {
    const folders = new Set(state.tracks.map((t) => t.folder)).size;
    let text = 'Library check “' + state.virtual.title + '”: ' + state.tracks.length + ' tracks in ' + folders + (folders === 1 ? ' folder.' : ' folders.');
    if (state.truncated) text += ' Only the first ' + state.limit + ' of ' + state.virtual.total + ' are shown.';
    bar.append(text, ' ',
      h('button', { title: 'Run the check again: tracks you fixed drop out of the list', onclick: guard(libReloadView) }, 'Run the check again'), ' ',
      h('button', { onclick: guard(libOpen) }, 'Other checks'), ' ',
      h('button', { onclick: guard(libBackToFolders) }, 'Back to the folders'), ' ',
      h('button', { title: 'Hide the tracks of every folder', onclick: () => { state.collapsed = new Set(state.tracks.map((t) => t.folder)); renderBrowser(); } }, 'Collapse all'), ' ',
      h('button', { title: 'Show the tracks of every folder', onclick: () => { state.collapsed = new Set(); renderBrowser(); } }, 'Expand all'));
  } else if (state.recursive) {
    const folders = new Set(state.tracks.map((t) => t.folder)).size;
    const name = state.path.split('/').filter(Boolean).pop() || state.path;
    let text = 'Showing everything in ' + name + ': ' + state.tracks.length + ' tracks in ' + folders + (folders === 1 ? ' folder.' : ' folders.');
    if (state.truncated) text += ' Only the first ' + state.limit + ' tracks are shown; open a subfolder to see the rest.';
    bar.append(text, ' ', h('button', { onclick: guard(() => load(state.path)) }, 'Only this folder'), ' ',
      h('button', { title: 'Hide the tracks of every album', onclick: () => { state.collapsed = new Set(state.tracks.map((t) => t.folder)); renderBrowser(); } }, 'Collapse all'), ' ',
      h('button', { title: 'Show the tracks of every album', onclick: () => { state.collapsed = new Set(); renderBrowser(); } }, 'Expand all'));
  }
  if (state.loading) {
    const progress = h('progress', { max: String(state.loading.total), value: String(state.loading.done) });
    bar.append(h('div', { class: 'loadprogress' }, 'Loading tags ' + state.loading.done + ' / ' + state.loading.total + ' ', progress, ' ',
      h('button', { onclick: stopLoading }, 'Stop loading')));
  }
}

function selectionChanged() {
  state.anchor = null;
  state.dirty.clear();
  state.preview = null;
  render();
}

/** A header row above every album of a folder tree: select or collapse the whole album at once. */
function groupRow(folder, members, cols) {
  const selectable = members.filter(isSelectable);
  const selectedCount = members.filter((t) => state.selected.has(t.path)).length;
  const allLoaded = members.every((t) => t.loaded !== false);
  const collapsed = state.collapsed.has(folder);
  const box = h('input', {
    type: 'checkbox', disabled: !selectable.length || !allLoaded,
    title: allLoaded ? 'Add this whole album to the selection, or take it out again' : 'The tags of this album are still loading'
  });
  box.checked = selectable.length > 0 && selectable.every((t) => state.selected.has(t.path));
  box.indeterminate = selectedCount > 0 && !box.checked;
  box.addEventListener('click', (e) => e.stopPropagation());
  box.addEventListener('change', () => {
    selectable.forEach((t) => { if (box.checked) state.selected.add(t.path); else state.selected.delete(t.path); });
    selectionChanged();
  });
  const toggle = h('button', {
    class: 'grouptoggle', title: collapsed ? 'Show the tracks of this album' : 'Hide the tracks of this album',
    onclick: (e) => {
      e.stopPropagation();
      if (collapsed) state.collapsed.delete(folder); else state.collapsed.add(folder);
      renderBrowser();
    }
  }, collapsed ? '▸' : '▾');
  const name = h('button', {
    class: 'groupname', title: 'Select only this album (Ctrl/Cmd-click adds it to the selection)',
    onclick: (e) => {
      if (!allLoaded) { toast('The tags of this album are still loading', 'error'); return; }
      if (e.ctrlKey || e.metaKey) selectable.forEach((t) => state.selected.add(t.path));
      else state.selected = new Set(selectable.map((t) => t.path));
      selectionChanged();
    }
  }, folder || '(this folder)');
  const info = members.length + (members.length === 1 ? ' track' : ' tracks') + (selectedCount ? ', ' + selectedCount + ' selected' : '');
  return h('tr', { class: 'group' + (selectedCount ? ' has-selection' : '') },
    h('td', {}, box), h('td', { colspan: cols.length }, toggle, name, h('span', { class: 'groupinfo' }, info)));
}

function renderBrowser() {
  const dirs = $('#dirs');
  dirs.replaceChildren();
  dirs.hidden = !!state.virtual;
  if (state.path && state.parent !== null) {
    dirs.append(h('button', { onclick: guard(() => load(state.parent)) }, '↰ Up'));
  }
  if (state.path && !state.recursive) {
    dirs.append(h('button', {
      class: 'loadall wide', title: 'Show every track in this folder and in all folders below it',
      onclick: guard(() => load(state.path, false, true))
    }, '⤓ Load everything in this folder'));
  }
  state.dirs.forEach((d) => {
    dirs.append(h('span', { class: 'dirgroup' },
      h('button', {
        class: d.missing ? 'missing' : '',
        title: d.missing ? 'This folder does not exist or is not mounted' : d.path,
        onclick: guard(() => load(d.path))
      }, '📁 ' + d.name),
      d.missing ? null : h('button', {
        class: 'loadall', title: 'Load everything in ' + d.name + ' and all folders below it',
        onclick: guard(() => load(d.path, false, true))
      }, '⤓')));
  });
  updateLoadBar();

  const table = $('#tracks');
  table.replaceChildren();
  rowMap.clear();
  const frame = table.parentElement; // the scrolling frame around the list
  if (!state.path && !state.virtual) {
    table.hidden = true;
    frame.hidden = true;
    return;
  }
  table.hidden = false;
  frame.hidden = false;
  const cols = columns();
  const allSelectable = state.tracks.filter(isSelectable);
  const master = h('input', {
    type: 'checkbox', title: 'Select all',
    onchange: (e) => {
      state.selected = e.target.checked ? new Set(allSelectable.map((t) => t.path)) : new Set();
      state.dirty.clear();
      state.preview = null;
      render();
    }
  });
  master.checked = allSelectable.length > 0 && allSelectable.every((t) => state.selected.has(t.path));
  const colEls = {};
  const updateTableWidth = () => {
    table.style.width = (CHECK_WIDTH + cols.reduce((sum, [key]) => sum + widthOf(key), 0)) + 'px';
  };
  const checkCol = h('col');
  checkCol.style.width = CHECK_WIDTH + 'px';
  table.append(h('colgroup', {}, checkCol, cols.map(([key]) => {
    const el = h('col');
    el.style.width = widthOf(key) + 'px';
    colEls[key] = el;
    return el;
  })));
  updateTableWidth();
  table.append(h('thead', {}, h('tr', {}, h('th', {}, master), cols.map(([key, label]) => {
    const handle = h('div', {
      class: 'resizer', role: 'separator', 'aria-orientation': 'vertical', tabindex: '0',
      'aria-label': 'Resize the ' + label + ' column', title: 'Drag to resize, double-click to reset'
    });
    attachResize(handle, key, colEls[key], updateTableWidth);
    return h('th', { title: label }, label, handle);
  }))));

  const body = h('tbody');
  if (!state.tracks.length) {
    body.append(h('tr', {}, h('td', { colspan: cols.length + 1, class: 'empty' }, 'No audio files in this folder.')));
  }
  const albums = new Map();
  if (state.recursive) {
    state.tracks.forEach((t) => {
      if (!albums.has(t.folder)) albums.set(t.folder, []);
      albums.get(t.folder).push(t);
    });
  }
  let lastFolder = null;
  state.tracks.forEach((track, index) => {
    if (state.recursive && track.folder !== lastFolder) {
      lastFolder = track.folder;
      body.append(groupRow(track.folder, albums.get(track.folder), cols));
    }
    const row = buildRow(track, index);
    rowMap.set(track.path, { tr: row, index });
    body.append(row);
    const pending = state.preview && state.preview.rows.get(track.path);
    if (pending) {
      const extra = previewRow(track, pending);
      extra.hidden = state.recursive && state.collapsed.has(track.folder);
      body.append(extra);
    }
  });
  table.append(body);
}

function selectRow(event, track, index) {
  if (!isSelectable(track)) return;
  if (event.shiftKey && state.anchor !== null) {
    const [from, to] = [Math.min(state.anchor, index), Math.max(state.anchor, index)];
    state.selected = new Set(state.tracks.slice(from, to + 1)
      .filter((t) => isSelectable(t) && !(state.recursive && state.collapsed.has(t.folder))).map((t) => t.path));
  } else if (event.ctrlKey || event.metaKey || event.target.type === 'checkbox') {
    if (state.selected.has(track.path)) state.selected.delete(track.path);
    else state.selected.add(track.path);
    state.anchor = index;
  } else {
    state.selected = new Set([track.path]);
    state.anchor = index;
  }
  state.dirty.clear();
  state.preview = null;
  render();
}

// ------------------------------------------------------------------ side panel

function reportResults(results) {
  const failed = results.filter((r) => !r.ok);
  const warned = results.filter((r) => r.ok && r.warnings && r.warnings.length);
  const okCount = results.length - failed.length;
  if (okCount) toast('Updated ' + okCount + (okCount === 1 ? ' file' : ' files'));
  // one message per kind of problem, not one per file
  const group = (list, text) => {
    const counts = new Map();
    list.forEach((r) => { const t = text(r); counts.set(t, (counts.get(t) || 0) + 1); });
    [...counts].slice(0, 3).forEach(([t, n]) => toast((n > 1 ? n + ' files: ' : '') + t, 'error'));
    if (counts.size > 3) toast('...and ' + (counts.size - 3) + ' more kinds of problems', 'error');
  };
  group(failed, (r) => (failed.length === 1 ? (r.path || '').split('/').pop() + ': ' : '') + (r.error || 'failed'));
  group(warned, (r) => r.warnings.join('; '));
}

function folderReadOnly() {
  // a drive the plugin may switch to read-write is not "read-only" while automatic switching is on
  return state.cfg.readOnly || (!state.folderWritable && !(state.canEnable && state.autoRw));
}

function updateBanner() {
  const banner = $('#banner');
  banner.replaceChildren();
  let text = '';
  let action = null;
  if (state.cfg.readOnly) {
    text = 'Read-only mode is on: editing is disabled in the plugin settings.';
  } else if (!state.folderWritable && state.path) {
    text = state.folderNote || '';
    if (state.canEnable && !state.autoRw) {
      action = h('button', { class: 'primary', onclick: guard(async () => {
        await api('/api/rw/enable', { path: state.path });
        toast('Switched to read-write');
        await reload(true);
      }) }, 'Switch to read-write now');
    }
  }
  banner.hidden = !text;
  if (text) banner.append(...[text, action ? ' ' : '', action].filter((x) => x !== null && x !== ''));
}

async function refreshRw() {
  try {
    state.rw = await api('/api/rw');
  } catch (err) {
    state.rw = { sessions: [] };
  }
  updateRwInfo();
}

function updateRwInfo() {
  const el = $('#rwinfo');
  if (!el) return;
  el.replaceChildren();
  const sessions = (state.rw && state.rw.sessions) || [];
  el.hidden = !sessions.length;
  if (!sessions.length) return;
  const names = sessions.map((s) => s.point).join(', ');
  const idle = state.rw.idleMinutes > 0 ? ' Back to read-only after ' + state.rw.idleMinutes + ' minutes without changes.' : '';
  el.title = 'These drives are switched to read-write while you edit.' + idle + ' They are also switched back when the plugin stops or Volumio shuts down or reboots.';
  el.append('Read-write: ' + names + ' ', h('button', { onclick: guard(async () => {
    await api('/api/rw/release', {});
    toast('Back to read-only');
    await reload(true);
  }) }, 'Back to read-only'));
}

function renderPanel() {
  const panel = $('#panel');
  panel.replaceChildren();
  const selection = orderedSelection();
  const readOnly = folderReadOnly();

  if (!selection.length) {
    panel.append(h('p', { class: 'hint' }, state.path || state.virtual
      ? 'Select one or more tracks to edit their tags. Shift-click selects a range, Ctrl/Cmd-click adds single tracks.'
      : 'Pick a storage folder to start.'));
    return;
  }

  const previewBox = h('div', { class: 'preview' });
  const clearPreview = () => {
    state.preview = null;
    previewBox.replaceChildren();
    renderBrowser();
  };
  // rows: [{ path, changes, before, newName, note, cover }] - shown in green under each track in the list
  const showPlan = (rows, apply) => {
    previewBox.replaceChildren();
    const effective = rows.filter((r) => r.newName || r.cover || (r.changes && Object.keys(r.changes).length));
    const warnings = rows.filter((r) => r.note && !r.newName && !r.cover && !(r.changes && Object.keys(r.changes).length));
    if (!effective.length) {
      state.preview = null;
      previewBox.append(h('p', { class: 'hint' }, 'Nothing would change.' + (warnings.length ? ' ' + warnings.length + ' track(s) have a warning: ' + warnings[0].note : '')));
      renderBrowser();
      return;
    }
    state.preview = { rows: new Map(rows.map((r) => [r.path, r])) };
    previewBox.append(
      h('h3', {}, 'Preview: ' + effective.length + (effective.length === 1 ? ' file changes' : ' files change')),
      h('p', { class: 'hint' }, 'The green rows in the list show the new values. Highlighted = added, struck through = removed.'),
      warnings.length ? h('p', { class: 'hint' }, '⚠ ' + warnings.length + ' selected track(s) will be left unchanged.') : '',
      h('div', { class: 'btnrow' },
        h('button', { class: 'primary', disabled: readOnly, onclick: guard(apply) }, 'Apply'),
        h('button', { onclick: clearPreview }, 'Cancel'))
    );
    renderBrowser();
  };

  panel.append(h('h2', {}, selection.length === 1 ? selection[0].name : selection.length + ' tracks selected'));

  // ---- tag form (shared for one or many tracks)
  const inputs = {};
  const saveButton = h('button', { class: 'primary', disabled: true }, 'Save changes');
  const form = h('div', { class: 'form' });
  FIELDS.forEach(([key, label]) => {
    const values = new Set(selection.map((t) => t.tags[key] || ''));
    const mixed = values.size > 1;
    const input = key === 'comment' ? h('textarea', { rows: 2 }) : h('input', { type: 'text' });
    input.value = mixed ? '' : [...values][0];
    if (mixed) input.placeholder = '‹ different values ›';
    input.disabled = readOnly;
    input.addEventListener('input', () => {
      state.dirty.add(key);
      input.classList.add('dirty');
      saveButton.disabled = readOnly;
    });
    inputs[key] = input;
    form.append(h('label', {}, label, input));
  });
  saveButton.addEventListener('click', guard(async () => {
    const tags = {};
    state.dirty.forEach((key) => { tags[key] = inputs[key].value.trim() || null; });
    const data = await api('/api/write', { items: selection.map((t) => ({ path: t.path, tags })) });
    reportResults(data.results);
    await reload(true);
  }));
  panel.append(form, h('div', { class: 'btnrow' }, saveButton,
    h('button', { onclick: () => { state.preview = null; render(); }, disabled: readOnly }, 'Reset')));

  // ---- cover art
  const fileInput = h('input', { type: 'file', accept: 'image/jpeg,image/png' });
  const cover = h('div', { class: 'cover' });
  const img = h('img', { alt: 'Cover', src: '/api/art?path=' + encodeURIComponent(selection[0].path) + '&v=' + state.artVersion });
  const none = h('div', { class: 'none', hidden: true }, 'No cover');
  img.addEventListener('error', () => { img.hidden = true; none.hidden = false; });
  const applyArt = (art) => guard(async () => {
    const data = await api('/api/write', { items: selection.map((t) => ({ path: t.path, tags: {}, art })) });
    reportResults(data.results);
    await reload(true);
  });
  cover.append(img, none, h('div', {},
    h('div', { class: 'form' }, fileInput),
    h('div', { class: 'btnrow' },
      h('button', {
        disabled: readOnly,
        onclick: guard(async () => {
          const file = fileInput.files[0];
          if (!file) throw new Error('Choose a JPEG or PNG image first');
          if (file.size > 8 * 1024 * 1024) throw new Error('Image is larger than 8 MB');
          const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(new Error('Could not read the image'));
            reader.readAsDataURL(file);
          });
          await applyArt({ data: dataUrl.split(',')[1], mime: file.type })();
        })
      }, 'Set cover'),
      h('button', { disabled: readOnly, onclick: applyArt({ remove: true }) }, 'Remove cover'))));
  panel.append(h('h3', {}, 'Cover art' + (selection.length > 1 ? ' (applies to all selected)' : '')), cover);

  // ---- MusicBrainz lookup
  const common = (key) => {
    const values = new Set(selection.map((t) => t.tags[key] || ''));
    return values.size === 1 ? [...values][0] : '';
  };
  const check = (label, checked) => {
    const box = h('input', { type: 'checkbox' });
    box.checked = checked;
    return { box, el: h('label', {}, box, label) };
  };
  const mbArtist = h('input', { type: 'text' });
  const mbAlbum = h('input', { type: 'text' });
  mbArtist.value = common('albumartist') || common('artist');
  mbAlbum.value = common('album');
  const gTitles = check('Titles', true);
  const gArtists = check('Track artists', true);
  const gAlbum = check('Album, album artist, date', true);
  const gNumbers = check('Track / disc numbers', true);
  const gGenre = check('Genre', false);
  const gCover = check('Cover art', false);
  const releaseResults = h('div', { class: 'mbresults' });

  // which source to search: MusicBrainz always, Deezer and Discogs when they are switched on in the settings
  const sourceSelect = h('select', {});
  state.sources.forEach((src) => {
    const option = h('option', { value: src.id }, src.label + (src.enabled ? '' : ' (' + String(src.note || 'not available').toLowerCase() + ')'));
    option.disabled = !src.enabled;
    sourceSelect.append(option);
  });
  sourceSelect.value = state.lookupSource;
  const sourceLabel = () => (state.sources.find((s) => s.id === sourceSelect.value) || {}).label || 'MusicBrainz';
  const sourceHint = h('p', { class: 'hint' }, SOURCE_HINTS[sourceSelect.value] || '');
  sourceSelect.addEventListener('change', () => {
    state.lookupSource = sourceSelect.value;
    try { localStorage.setItem('mtm.source', sourceSelect.value); } catch (err) { /* private mode */ }
    sourceHint.textContent = SOURCE_HINTS[sourceSelect.value] || '';
    releaseResults.replaceChildren();
  });

  let previewing = false;
  const previewRelease = guard(async (release) => {
    if (previewing) return;
    previewing = true;
    try {
    const spec = {
      source: sourceSelect.value,
      paths: selection.map((t) => t.path),
      releaseId: release.id,
      cover: gCover.box.checked,
      groups: {
        titles: gTitles.box.checked, artists: gArtists.box.checked, album: gAlbum.box.checked,
        numbers: gNumbers.box.checked, genre: gGenre.box.checked
      }
    };
    const data = await api('/api/lookup/apply', Object.assign({ preview: true }, spec));
    const rows = data.plan.map((p) => ({
      path: p.path, changes: p.changes, before: p.before,
      note: p.matched ? null : p.note, cover: spec.cover && p.matched
    }));
    showPlan(rows, async () => {
      const result = await api('/api/lookup/apply', spec);
      reportResults(result.results);
      if (result.coverMissing) toast(result.coverNote ? 'Cover art not set: ' + result.coverNote : 'No cover art found on ' + sourceLabel(), 'error');
      await reload(true);
    });
    } finally {
      previewing = false;
    }
  });

  const releaseButton = h('button', {}, 'Search releases');
  const searchReleases = guard(async () => {
    releaseButton.disabled = true;
    const label = sourceLabel();
    releaseResults.replaceChildren(h('p', { class: 'hint' }, 'Searching ' + label + '… when a source is busy the plugin waits and tries again by itself, so this can take a few seconds.'));
    let data;
    try {
      data = await api('/api/lookup/releases?source=' + encodeURIComponent(sourceSelect.value)
        + '&artist=' + encodeURIComponent(mbArtist.value) + '&album=' + encodeURIComponent(mbAlbum.value));
    } catch (err) {
      // offer the other sources that are switched on
      const others = state.sources.filter((s) => s.enabled && s.id !== sourceSelect.value);
      releaseResults.replaceChildren(h('p', { class: 'hint' }, err.message),
        others.length ? h('div', { class: 'btnrow' }, others.map((s) => h('button', {
          onclick: () => { sourceSelect.value = s.id; sourceSelect.dispatchEvent(new Event('change')); searchReleases(); }
        }, 'Search ' + s.label + ' instead'))) : '');
      throw err;
    } finally {
      releaseButton.disabled = false;
    }
    releaseResults.replaceChildren();
    if (!data.releases.length) releaseResults.append(h('p', { class: 'hint' }, 'No releases found on ' + label + '.'));
    data.releases.forEach((r) => releaseResults.append(h('button', { class: 'mbrow', onclick: () => previewRelease(r) },
      r.title + (r.artist ? ' — ' + r.artist : ''),
      h('small', {}, [r.date, r.country, r.tracks ? r.tracks + ' tracks' : '', r.label, r.format].filter(Boolean).join(' · ')))));
  });

  const recTitle = h('input', { type: 'text' });
  const recArtist = h('input', { type: 'text' });
  recTitle.value = common('title') || (selection.length === 1 ? selection[0].name.replace(/\.[^.]+$/, '').replace(/^\d+[\s.\-_]*/, '') : '');
  recArtist.value = common('artist');
  const recResults = h('div', { class: 'mbresults' });
  const fillForm = (values) => {
    ['title', 'artist', 'album', 'date'].forEach((key) => {
      if (!values[key]) return;
      inputs[key].value = values[key];
      inputs[key].classList.add('dirty');
      state.dirty.add(key);
    });
    saveButton.disabled = readOnly;
    toast('Fields filled in. Check them, then press Save changes.');
  };
  const recordingButton = h('button', { disabled: selection.length > 1 }, 'Search recordings');
  const searchRecordings = guard(async () => {
    recordingButton.disabled = true;
    recResults.replaceChildren(h('p', { class: 'hint' }, 'Searching… when MusicBrainz is busy the plugin waits and tries again by itself, so this can take a few seconds.'));
    let data;
    try {
      data = await api('/api/mb/recordings?artist=' + encodeURIComponent(recArtist.value) + '&title=' + encodeURIComponent(recTitle.value));
    } catch (err) {
      recResults.replaceChildren(h('p', { class: 'hint' }, err.message));
      throw err;
    } finally {
      recordingButton.disabled = selection.length > 1;
    }
    recResults.replaceChildren();
    if (!data.recordings.length) recResults.append(h('p', { class: 'hint' }, 'No recordings found.'));
    data.recordings.forEach((r) => recResults.append(h('button', { class: 'mbrow', onclick: () => fillForm(r) },
      r.title + ' — ' + r.artist,
      h('small', {}, [r.album, r.date, r.country].filter(Boolean).join(' · ')))));
  });

  releaseButton.addEventListener('click', searchReleases);
  recordingButton.addEventListener('click', searchRecordings);

  panel.append(h('h3', {}, 'Online lookup'),
    toolBox('lookup', 'Find the album and tag all selected tracks',
      h('p', { class: 'hint' }, 'Tracks are matched by title, then by track number, then by order. You always see a preview first.'),
      h('div', { class: 'form' }, h('label', {}, 'Source', sourceSelect), sourceHint, h('label', {}, 'Artist', mbArtist), h('label', {}, 'Album', mbAlbum)),
      h('div', { class: 'checks' }, [gTitles, gArtists, gAlbum, gNumbers, gGenre, gCover].map((g) => g.el)),
      h('div', { class: 'btnrow' }, releaseButton),
      releaseResults),
    toolBox('track', 'Look up a single track (MusicBrainz)',
      selection.length > 1 ? h('p', { class: 'hint' }, 'Select one track to use this.') : null,
      h('div', { class: 'form' }, h('label', {}, 'Title', recTitle), h('label', {}, 'Artist', recArtist)),
      h('div', { class: 'btnrow' }, recordingButton),
      recResults));

  // ---- batch tools
  const runBatch = guard(async (spec) => {
    const paths = selection.map((t) => t.path);
    const data = await api('/api/batch', { paths, spec, preview: true });
    const rows = data.plan.filter((p) => Object.keys(p.changes).length).map((p) => ({ path: p.path, changes: p.changes, before: p.before }));
    showPlan(rows, async () => {
      const result = await api('/api/batch', { paths, spec });
      reportResults(result.results);
      await reload(true);
    });
  });

  const tools = h('div', {}, h('h3', {}, 'Tools for the selected tracks'));

  tools.append(toolBox('trim', 'Clean up whitespace',
    h('p', { class: 'hint' }, 'Trims leading/trailing spaces and collapses repeated spaces in every tag.'),
    h('div', { class: 'btnrow' }, h('button', { onclick: () => runBatch({ trim: true }) }, 'Preview'))));

  const startInput = h('input', { type: 'number', min: '0', value: '1' });
  const totalBox = h('input', { type: 'checkbox' });
  tools.append(toolBox('number', 'Number tracks in list order',
    h('div', { class: 'form' }, h('label', {}, 'First track number', startInput),
      h('label', {}, h('span', {}, totalBox, ' Write as n/total'))),
    h('div', { class: 'btnrow' }, h('button', { onclick: () => runBatch({ autoNumber: { start: startInput.value, total: totalBox.checked } }) }, 'Preview'))));

  const replaceField = h('select', {}, FIELDS.map(([key, label]) => h('option', { value: key }, label)));
  const findInput = h('input', { type: 'text' });
  const withInput = h('input', { type: 'text' });
  const regexBox = h('input', { type: 'checkbox' });
  tools.append(toolBox('replace', 'Find and replace',
    h('div', { class: 'form' }, h('label', {}, 'In tag', replaceField), h('label', {}, 'Find', findInput),
      h('label', {}, 'Replace with', withInput), h('label', {}, h('span', {}, regexBox, ' Regular expression'))),
    h('div', { class: 'btnrow' }, h('button', {
      onclick: () => runBatch({ replace: { field: replaceField.value, find: findInput.value, with: withInput.value, regex: regexBox.checked } })
    }, 'Preview'))));

  const fromName = h('input', { type: 'text', value: state.patterns.fromFilename || DEFAULT_PATTERN, onchange: () => rememberPattern('fromFilename', fromName.value), oninput: () => rememberPattern('fromFilename', fromName.value) });
  tools.append(toolBox('fromName', 'File name → tags',
    h('p', { class: 'hint' }, 'Placeholders: %title %artist %album %albumartist %tracknumber %discnumber %date %genre %composer %comment, and %ignore to skip a part. Disc and track number can follow each other: with %discnumber%tracknumber the name 0101 gives disc 01 and track 01 (the track gets the last two digits). To choose the number of digits add :N, for example %discnumber:1%tracknumber:3.'),
    patternForm(fromName, FROM_NAME_PRESETS, null, false, true),
    h('div', { class: 'btnrow' }, h('button', { onclick: () => runBatch({ fromFilename: fromName.value }) }, 'Preview'))));

  const renamePattern = h('input', { type: 'text', value: state.patterns.rename || DEFAULT_PATTERN, onchange: () => rememberPattern('rename', renamePattern.value), oninput: () => rememberPattern('rename', renamePattern.value) });
  tools.append(toolBox('rename', 'Tags → file name',
    h('p', { class: 'hint' }, 'Renames the files in place (extension is kept). Track and disc numbers are zero-padded.'),
    patternForm(renamePattern, RENAME_PRESETS, selection[0], true, false),
    h('div', { class: 'btnrow' }, h('button', {
      onclick: guard(async () => {
        const paths = selection.map((t) => t.path);
        const pattern = renamePattern.value;
        const data = await api('/api/rename', { paths, pattern, preview: true });
        const rows = data.plan.filter((p) => p.conflict !== 'unchanged').map((p) => ({
          path: p.path, changes: {}, before: {}, newName: p.conflict ? null : p.newName, note: p.conflict || null
        }));
        showPlan(rows, async () => {
          const result = await api('/api/rename', { paths, pattern });
          reportResults(result.results);
          await reload(false);
        });
      })
    }, 'Preview'))));

  panel.append(tools, previewBox);
}

// ------------------------------------------------------------------ start

$('#resetcols').addEventListener('click', () => {
  state.colWidths = {};
  saveColumns();
  renderBrowser();
});

$('#undo').addEventListener('click', guard(async () => {
  const result = await api('/api/undo', {});
  toast('Undid “' + result.label + '” (' + result.restored + ' files)');
  result.errors.forEach((e) => toast(e, 'error'));
  await reload(false);
}));

$('#rescan').addEventListener('click', guard(async () => {
  await api('/api/rescan', {});
  toast('Library rescan requested');
}));

const LOOK_NAMES = { manifest: 'Manifest', contemporary: 'Contemporary', classic: 'Classic', nova: 'Nova', light: 'Light', browser: 'Browser' };

async function applyTheme() {
  try {
    const theme = await api('/api/theme');
    const root = document.documentElement;
    const looks = Object.keys(LOOK_NAMES);
    root.dataset.theme = looks.includes(theme.mode) ? theme.mode : 'manifest';
    if (theme.accent) root.style.setProperty('--accent', 'rgb(' + theme.accent + ')');
    else root.style.removeProperty('--accent');
    const info = $('#lookinfo');
    if (info) {
      const d = theme.detected;
      let how = 'set in the plugin settings';
      info.title = '';
      if (d) {
        if (d.source === 'active') how = 'following Volumio (' + (d.name || d.ui) + ')';
        else if (d.source === 'stylesheet') how = 'following Volumio (' + d.stylesheet + ')';
        else if (d.source === 'appearance') how = 'following the Volumio Appearance setting (' + d.setting + ')';
        else how = 'guessed from files in /data (could not read Volumio\'s interface)';
        info.title = (d.tried || []).join('\n');
      }
      info.textContent = 'Look: ' + (LOOK_NAMES[root.dataset.theme] || root.dataset.theme) + ' - ' + how;
    }
  } catch (err) {
    // keep the current look
  }
}

// follow Volumio again when the user comes back to this tab (for example after switching Volumio's interface)
window.addEventListener('focus', () => { applyTheme(); loadSources(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) applyTheme(); });

guard(async () => {
  await applyTheme();
  await loadColumns();
  await loadSources();
  state.cfg = await api('/api/config');
  if (state.cfg.readOnly) $('#undo').disabled = true;
  await load('');
})();

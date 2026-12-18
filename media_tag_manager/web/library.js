'use strict';

/* Library check: the index of all music files (a SQLite database on this device) and the checks on it.
   Loaded after app.js, which provides state, h(), api(), toast(), guard(), load(), render() and the list. */

const LIB_PAGE = 200;
const LIB_MAX_IN_LIST = 5000;

const lib = {
  allChecks: false, showExclusions: false, exclusionCount: 0, exclusionRows: null, exclusionTotal: 0, error: null, view: {}, open: false, status: null, queries: [], counts: {}, current: null, params: {}, timer: null, running: null
};

const libFmt = (n) => Number(n || 0).toLocaleString();

function libBytes(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}

function libWhen(seconds) {
  return seconds ? new Date(seconds * 1000).toLocaleString() : '';
}

function libDuration(from, to) {
  const s = Math.max(0, Math.round((to || from) - from));
  if (s < 90) return s + ' seconds';
  if (s < 5400) return Math.round(s / 60) + ' minutes';
  return (s / 3600).toFixed(1) + ' hours';
}

/** A folder path without the music folder in front of it. */
function libRelative(folder, root) {
  if (root && folder.startsWith(root)) return folder.slice(root.length).replace(/^\//, '') || root;
  return folder;
}

/** parent.append that leaves out null, undefined and false: the browser's own append would print the word "null". */
function libAppend(parent, ...kids) {
  kids.flat().forEach((kid) => {
    if (kid !== null && kid !== undefined && kid !== false) parent.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  });
}

// ------------------------------------------------------------------ the panel

function libBuildShell() {
  $('#libpanel').replaceChildren(
    h('div', { class: 'libhead' },
      h('h2', {}, 'Library check'),
      h('span', { class: 'hint' }, 'Find tracks and folders that need attention, in the whole library at once.'),
      h('button', { id: 'libexcl', title: 'Results that you marked as fine', onclick: guard(libShowExclusions) }, 'Excluded items'),
      h('button', { class: 'libclose', onclick: libClose }, 'Close')),
    h('div', { id: 'libstatus', class: 'libstatus' }),
    h('div', { class: 'libbody' },
      h('nav', { id: 'libchecks', class: 'libchecks', 'aria-label': 'Checks' }),
      h('section', { id: 'libresults', class: 'libresults', 'aria-label': 'Results' })));
}

async function libOpen() {
  lib.open = true;
  const panel = $('#libpanel');
  panel.style.top = Math.round($('header').getBoundingClientRect().bottom) + 'px';
  panel.hidden = false;
  libBuildShell();
  libRenderStatus();
  // loaded one by one: when one fails, the others are still shown, and the reason is shown too
  const [queries, status, prefs] = await Promise.allSettled([api('/api/library/queries'), api('/api/library/status'), api('/api/prefs')]);
  const problems = [];
  if (queries.status === 'fulfilled') lib.queries = queries.value.queries;
  else problems.push('The list of checks could not be loaded: ' + queries.reason.message);
  if (status.status === 'fulfilled') lib.status = status.value;
  else {
    lib.status = null;
    problems.push('The library index could not be read: ' + status.reason.message);
  }
  lib.view = prefs.status === 'fulfilled' && prefs.value.library ? prefs.value.library : {};
  lib.error = problems.length ? problems.join(' ') : null;
  lib.exclusionCount = lib.status ? lib.status.exclusions || 0 : 0;
  libRenderExclusionButton();
  libRenderStatus();
  libRenderChecks();
  libRenderResults();
  libLoadCounts();
  libPoll();
  libReopen();
}

/** The check that was open last time is shown again, with the answer straight from the stored index. */
async function libReopen() {
  const view = lib.view || {};
  if (lib.current || !view.check || !lib.status || !lib.status.hasIndex) return;
  const q = lib.queries.find((x) => x.id === view.check);
  if (!q) return;
  if (q.param && view.params && q.param.options.some((o) => o.value === view.params[q.param.name])) lib.params[q.id] = { [q.param.name]: view.params[q.param.name] };
  await libRun(q.id, 0);
}

function libRemember(id, params) {
  const same = lib.view && lib.view.check === id && JSON.stringify(lib.view.params || {}) === JSON.stringify(params || {});
  if (same) return;
  lib.view = { check: id, params: Object.assign({}, params) };
  api('/api/prefs', { library: lib.view }).catch(() => {});
}

function libClose() {
  lib.open = false;
  clearTimeout(lib.timer);
  lib.timer = null;
  $('#libpanel').hidden = true;
}

async function libLoadCounts() {
  try {
    lib.counts = (await api('/api/library/summary')).counts || {};
  } catch (err) {
    lib.counts = {};
  }
  if (lib.open) libRenderChecks();
}

const LIB_POLL_MS = 2000;
const LIB_LOST_AFTER = 5; // answers in a row that did not come before the page says it lost contact

/** Asks for the status while a scan runs: one question at a time, the next one only after the answer (or the failure). */
function libPoll() {
  clearTimeout(lib.timer);
  lib.timer = null;
  if (!lib.open || !lib.status || !lib.status.job || !lib.status.job.running) return;
  const tick = async () => {
    lib.timer = null;
    try {
      lib.status = await api('/api/library/status');
      lib.failures = 0;
      lib.lostContact = false;
      lib.lastError = '';
    } catch (err) {
      lib.failures = (lib.failures || 0) + 1;
      lib.lastError = err.message || 'no answer';
      if (lib.failures >= LIB_LOST_AFTER) lib.lostContact = true;
    }
    if (!lib.open) return;
    libRenderStatus();
    const running = lib.status && lib.status.job && lib.status.job.running;
    if (running || lib.failures) {
      lib.timer = setTimeout(tick, LIB_POLL_MS);
      return;
    }
    libLoadCounts();
    if (lib.current) libRun(lib.current.id, 0);
  };
  lib.timer = setTimeout(tick, LIB_POLL_MS);
}

// ------------------------------------------------------------------ status and scanning

async function libScan(full) {
  if (full && !confirm('Read every file again? For a big library on a network drive this can take a long time.')) return;
  const data = await api('/api/library/scan', { full: !!full });
  lib.status = Object.assign({}, lib.status, { job: data.job });
  libRenderStatus();
  libPoll();
}

async function libStop() {
  await api('/api/library/stop', {});
  lib.status = await api('/api/library/status');
  libRenderStatus();
}

function libIndexInfo(s) {
  if (!s.dbFile) return null;
  return h('div', { class: 'libline hint' }, s.dbExists
    ? 'The index is stored in ' + s.dbFile + ' (' + libBytes(s.dbBytes) + ') and is kept after a restart.'
    : 'There is no index file yet. It will be made at ' + s.dbFile + ' by the first scan.');
}

function libHistory(s) {
  if (!s.history || !s.history.length) return null;
  const label = { finished: 'finished', cancelled: 'stopped', failed: 'failed', running: 'did not finish' };
  return h('details', { class: 'libhistory' }, h('summary', {}, 'Previous scans (' + s.history.length + ')'),
    s.history.map((r) => h('div', { class: 'libline hint' },
      libWhen(r.started) + ': ' + (label[r.status] || r.status) + (r.finished ? ', took ' + libDuration(r.started, r.finished) : '') +
      ', ' + libFmt(r.scanned) + ' files, ' + libFmt(r.changed) + ' read, ' + libFmt(r.removed) + ' removed' + (r.errors ? ', ' + libFmt(r.errors) + ' problems' : '') + '.')));
}

function libRenderStatus() {
  const box = $('#libstatus');
  if (!box) return;
  box.replaceChildren();
  const s = lib.status;
  if (!s) {
    libAppend(box, lib.error ? [h('div', { class: 'libline libwarn' }, lib.error),
      h('div', { class: 'btnrow' }, h('button', { onclick: guard(libOpen) }, 'Try again'),
        h('span', { class: 'hint' }, 'More detail is in the log: journalctl -u volumio -n 100 --no-pager | grep -i media_tag'))] : 'Loading…');
    return;
  }
  const job = s.job || {};
  if (job.running) {
    const reading = job.phase === 'read';
    const stuck = job.idleSeconds > 90;
    libAppend(box,
      h('div', { class: 'libline' }, (job.full ? 'Reading every file: ' : 'Scanning: ') +
        (reading ? 'tags ' + libFmt(job.done) + ' of ' + libFmt(job.total) + ' new or changed files' : 'looking for music files, ' + libFmt(job.files) + ' found so far')),
      reading && job.current ? h('div', { class: 'libline hint', title: job.current }, 'Now: ' + job.current.split('/').slice(-2).join('/')) : null,
      stuck ? h('div', { class: 'libline libwarn' }, 'No progress for ' + Math.round(job.idleSeconds / 60 * 10) / 10 + ' minutes. The scan may be stuck on a slow drive or a damaged file' +
        (job.current ? ' (' + job.current.split('/').pop() + ')' : '') + '. A file that takes longer than two minutes is skipped by itself; you can also stop the scan and start it again.') : null,
      lib.lostContact ? h('div', { class: 'libline libwarn' }, 'The page lost contact with the plugin (last answer: ' + (lib.lastError || 'none') + '). It keeps trying; the scan itself goes on.') : null,
      reading ? h('progress', { max: String(job.total || 1), value: String(job.done || 0) }) : null,
      h('button', { disabled: !!job.stopping, onclick: guard(libStop) }, job.stopping ? 'Stopping…' : 'Stop the scan'),
      h('span', { class: 'hint' }, ' You can keep working: the scan runs in the background with low priority.'));
    return;
  }
  const last = s.lastScan;
  const lines = [];
  if (!s.hasIndex) {
    lines.push('The library index is still empty. Scan the library once to read the tags of all music files into a database on this device. Later scans only read new and changed files.');
  } else {
    lines.push(libFmt(s.tracks) + ' tracks in ' + libFmt(s.folders) + ' folders are in the index' +
      (s.unreadable ? ' (' + libFmt(s.unreadable) + ' could not be read)' : '') + '.');
  }
  if (last) {
    const label = { finished: 'Last scan', cancelled: 'The last scan was stopped (what was read is kept)', interrupted: 'The last scan did not finish', failed: 'The last scan failed' }[last.status] || 'Last scan';
    lines.push(label + ': ' + libWhen(last.started) + (last.finished ? ', took ' + libDuration(last.started, last.finished) : '') +
      (last.read_seconds ? ' (finding the files ' + libDuration(0, last.walk_seconds || 0) + ', reading the tags ' + libDuration(0, last.read_seconds) + ', ' + (last.threads || 1) + ' at a time)' : '') +
      (last.status === 'finished' || last.status === 'cancelled' ? ', ' + libFmt(last.changed) + ' files read, ' + libFmt(last.removed) + ' removed.' : '.'));
    if (last.message) lines.push(last.message.charAt(0).toUpperCase() + last.message.slice(1) + '.');
  }
  if (job.error) lines.push('Problem: ' + job.error);
  libAppend(box,
    ...lines.map((line) => h('div', { class: 'libline' }, line)),
    h('div', { class: 'btnrow' },
      h('button', { class: 'primary', onclick: guard(() => libScan(false)) }, s.hasIndex ? 'Scan for new and changed files' : 'Scan the library'),
      s.hasIndex ? h('button', { onclick: guard(() => libScan(true)), title: 'Read the tags of every file again, also of files that did not change' }, 'Read everything again') : null,
      h('span', { class: 'hint' }, 'Changes saved in this page update the index by themselves; scan after you changed files in another way.')),
    lib.error ? h('div', { class: 'libline libwarn' }, lib.error) : null,
    libIndexInfo(s),
    libHistory(s));
}

// ------------------------------------------------------------------ the checks

function libRenderChecks() {
  const nav = $('#libchecks');
  if (!nav) return;
  nav.replaceChildren();
  let group = null;
  lib.queries.forEach((q) => {
    if (q.group !== group) {
      group = q.group;
      nav.append(h('h3', {}, group));
    }
    const n = lib.counts[q.id];
    nav.append(h('button', {
      class: 'libcheck' + (!lib.showExclusions && lib.current && lib.current.id === q.id ? ' active' : ''),
      title: q.description,
      onclick: guard(() => libSelect(q.id))
    }, h('span', {}, q.title), n === undefined ? null : h('span', { class: 'count' + (n ? '' : ' zero') }, libFmt(n))));
  });
}

function libParamsFor(q) {
  if (!q.param) return {};
  if (!lib.params[q.id]) lib.params[q.id] = { [q.param.name]: q.param.options[0].value };
  return lib.params[q.id];
}

async function libSelect(id) {
  await libRun(id, 0);
}

function libUrl(id, params, limit, offset) {
  const qs = new URLSearchParams({ id, limit: String(limit), offset: String(offset) });
  Object.entries(params || {}).forEach(([k, v]) => { if (v) qs.set(k, v); });
  return '/api/library/query?' + qs.toString();
}

async function libRun(id, offset) {
  lib.showExclusions = false;
  const q = lib.queries.find((x) => x.id === id);
  if (!q) return;
  const params = libParamsFor(q);
  const data = await api(libUrl(id, params, LIB_PAGE, offset || 0));
  if (offset && lib.current && lib.current.id === id) {
    lib.current.rows.push(...data.rows);
    lib.current.total = data.total;
  } else {
    lib.current = { id, title: q.title, kind: data.kind, total: data.total, rows: data.rows, params: Object.assign({}, params) };
  }
  if (!Object.keys(params).length || params[q.param.name] === q.param.options[0].value) lib.counts[id] = data.total;
  if (!offset) libRemember(id, params);
  libRenderChecks();
  libRenderResults();
}

function libRenderResults() {
  const box = $('#libresults');
  if (!box) return;
  box.replaceChildren();
  if (lib.showExclusions) {
    libRenderExclusions(box);
    return;
  }
  const cur = lib.current;
  if (!cur) {
    box.append(h('p', { class: 'hint' }, 'Pick a check on the left. The number next to a check is how many tracks or folders it finds. ' +
      'Click a result to open its folder, or show all found tracks in the main list to edit them there. ' +
      'A result that is fine as it is can be excluded with the "Exclude…" menu: it is then left out of the next runs.'));
    return;
  }
  const q = lib.queries.find((x) => x.id === cur.id);
  const head = h('div', { class: 'libresulthead' }, h('h3', {}, q.title), h('p', { class: 'hint' }, q.description));
  if (q.param) {
    const select = h('select', {
      title: q.param.label,
      onchange: guard(async () => {
        lib.params[q.id] = { [q.param.name]: select.value };
        await libRun(q.id, 0);
      })
    }, q.param.options.map((o) => h('option', { value: o.value, selected: o.value === cur.params[q.param.name] }, o.label)));
    head.append(h('label', { class: 'libparam' }, q.param.label + ' ', select));
  }
  const noIndex = !lib.status || !lib.status.hasIndex;
  const shown = cur.rows.length;
  head.append(h('div', { class: 'btnrow' },
    h('span', {}, noIndex ? 'The index is empty: scan the library first.' : libFmt(cur.total) + (cur.total === 1 ? ' result' : ' results')),
    cur.kind === 'tracks' ? h('button', {
      class: 'primary', disabled: !cur.total,
      title: 'Show these tracks in the main list, so you can select and edit them there',
      onclick: guard(libShowInList)
    }, 'Show these tracks in the list' + (cur.total > LIB_MAX_IN_LIST ? ' (first ' + libFmt(LIB_MAX_IN_LIST) + ')' : '')) : null,
    h('button', { onclick: guard(() => libRun(cur.id, 0)) }, 'Run again'),
    cur.id === 'titles_suspect' ? h('button', {
      title: 'Remove the extra spaces from the title tag of all tracks that have them. File names are not changed.',
      onclick: guard(libFixTitleSpaces)
    }, 'Fix extra spaces in titles…') : null,
    cur.total ? h('label', { class: 'libcheckbox', title: 'Normally an exclusion only counts for this check' },
      h('input', { type: 'checkbox', checked: lib.allChecks, onchange: (e) => { lib.allChecks = e.target.checked; } }),
      ' Exclude from all checks, not only this one') : null));
  box.append(head);
  if (!cur.total) {
    if (!noIndex) box.append(h('p', { class: 'libclean' }, 'Nothing found: this check is clean.'));
    return;
  }
  box.append(cur.kind === 'tracks' ? libTrackTable(cur.rows) : (cur.kind === 'albums' ? libAlbumTable(cur.rows) : libFolderTable(cur.rows)));
  if (shown < cur.total) {
    box.append(h('div', { class: 'btnrow libmore' }, h('button', {
      onclick: guard(() => libRun(cur.id, shown))
    }, 'Show ' + libFmt(Math.min(LIB_PAGE, cur.total - shown)) + ' more (' + libFmt(shown) + ' of ' + libFmt(cur.total) + ' shown)')));
  }
}

// ------------------------------------------------------------------ fixing

/** Extra spaces made visible: "·" for each space at the start, at the end or in a row. */
const libVisible = (text) => String(text).replace(/^ +| +$| {2,}/g, (m) => '·'.repeat(m.length));

/** Removes the extra spaces from the titles that the check lists: asks first, says what will change, one undo step. */
async function libFixTitleSpaces() {
  const preview = await api('/api/library/fix', { fix: 'title_spaces', apply: false });
  if (!preview.count) {
    toast('No title with extra spaces to fix. Titles that you excluded are left alone.');
    return;
  }
  const examples = preview.examples.slice(0, 3).map((e) => '“' + libVisible(e.before) + '”  →  “' + e.after + '”').join('\n');
  const rest = preview.total > preview.count ? '\n\nThis fixes the first ' + libFmt(preview.count) + ' of ' + libFmt(preview.total) + '. Run it again for the rest.' : '';
  const text = 'Remove the extra spaces from ' + libFmt(preview.count) + (preview.count === 1 ? ' title?' : ' titles?') + '\n\n' + examples +
    '\n\n(· marks an extra space.) Only the title tag changes: file names stay as they are. "Undo last change" brings the old titles back.' + rest;
  if (!confirm(text)) return;
  const done = await api('/api/library/fix', { fix: 'title_spaces', apply: true });
  toast(libFmt(done.fixed) + (done.fixed === 1 ? ' title fixed.' : ' titles fixed.') + (done.failed.length ? ' ' + libFmt(done.failed.length) + ' could not be changed: ' + done.failed[0].error : ''),
    done.failed.length ? 'error' : undefined);
  await libRun(lib.current.id, 0);
  libLoadCounts();
}

// ------------------------------------------------------------------ the result tables

const LIB_SCOPES = {
  tracks: [['track', 'This track'], ['folder', 'This album (the folder of this track)'], ['tree', 'This folder and everything below it']],
  folders: [['folder', 'This folder'], ['tree', 'This folder and everything below it']],
  albums: [['folder', 'This album (folder)'], ['tree', 'This folder and everything below it']]
};

const libKeepClick = (event) => event.stopPropagation();

/** The "Exclude…" menu of one result: what is chosen is left out of this check from now on. */
function libExcludeCell(kind, row) {
  const select = h('select', {
    class: 'libexclude', 'aria-label': 'Exclude from this check', title: 'This is fine as it is: leave it out of the next runs',
    onchange: guard(async () => {
      const scope = select.value;
      select.value = '';
      if (scope) await libExclude(kind, row, scope);
    })
  }, h('option', { value: '' }, 'Exclude…'), LIB_SCOPES[kind].map(([value, label]) => h('option', { value }, label)));
  return h('td', { class: 'exclude', onclick: libKeepClick }, select);
}

function libFolderOf(kind, row) {
  return kind === 'folders' ? row.path : row.folder;
}

async function libExclude(kind, row, scope) {
  const cur = lib.current;
  const check = lib.allChecks ? '*' : cur.id;
  const path = scope === 'track' ? row.path : libFolderOf(kind, row);
  const reply = await api('/api/library/exclude', { scope, check, paths: [path] });
  lib.exclusionCount = reply.count;
  libRenderExclusionButton();
  const covered = (r) => {
    const folder = libFolderOf(kind, r);
    if (scope === 'track') return r.path === path;
    return scope === 'folder' ? folder === path : (folder === path || folder.startsWith(path + '/'));
  };
  cur.rows = cur.rows.filter((r) => !covered(r));
  libRenderResults();
  toast('Left out of ' + (lib.allChecks ? 'all checks' : '“' + cur.title + '”') + ': ' + path.split('/').slice(-2).join('/') + '. See "Excluded items" to include it again.');
  const data = await api(libUrl(cur.id, cur.params, 1, 0));   // the real total, also for the results not loaded yet
  cur.total = data.total;
  libRenderResults();
  libLoadCounts();
}

function libTable(columns, rows, build) {
  const table = h('table', { class: 'libtable' }, h('thead', {}, h('tr', {},
    columns.map(([name, cls]) => h('th', { class: cls }, name)))));
  const body = h('tbody', {});
  rows.forEach((r) => body.append(build(r)));
  table.append(body);
  return h('div', { class: 'libtablewrap' }, table);
}

function libTrackTable(rows) {
  return libTable([['Title', 'c-title'], ['Artist', 'c-artist'], ['Album', 'c-album'], ['Track', 'c-num'], ['Folder', 'c-folder'], ['Why', 'c-why'], ['Exclude', 'c-exclude']], rows, (r) => {
    const rel = libRelative(r.folder, r.root);
    return h('tr', { class: 'libresult', title: r.path, onclick: guard(() => libOpenTrack(r)) },
      h('td', { class: r.title ? '' : 'empty' }, r.title || '—'),
      h('td', { class: r.artist ? '' : 'empty' }, r.artist || '—'),
      h('td', { class: r.album ? '' : 'empty' }, r.album || '—'),
      h('td', { class: 'num' }, r.tracknumber || ''),
      h('td', { class: 'folder', title: r.folder }, rel + '/' + r.name),
      h('td', { class: 'why' }, r.reason || ''),
      libExcludeCell('tracks', r));
  });
}

function libAlbumTable(rows) {
  return libTable([['Folder', 'c-folder'], ['Album', 'c-album'], ['Disc', 'c-num'], ['Tracks', 'c-num'], ['Why', 'c-why'], ['Exclude', 'c-exclude']], rows, (r) =>
    h('tr', { class: 'libresult', title: r.path, onclick: guard(() => libOpenFolder(r)) },
      h('td', { class: 'folder' }, libRelative(r.folder, r.root)),
      h('td', {}, r.album),
      h('td', { class: 'num' }, r.disc || ''),
      h('td', { class: 'num' }, r.declared ? libFmt(r.have) + ' of ' + libFmt(r.declared) : libFmt(r.have)),
      h('td', { class: 'why' }, r.reason || ''),
      libExcludeCell('albums', r)));
}

function libFolderTable(rows) {
  return libTable([['Folder', 'c-folder'], ['Tracks', 'c-num'], ['Cover in tags', 'c-num'], ['Folder image', 'c-album'], ['Why', 'c-why'], ['Exclude', 'c-exclude']], rows, (r) =>
    h('tr', { class: 'libresult', title: r.path, onclick: guard(() => libOpenFolder(r)) },
      h('td', { class: 'folder' }, libRelative(r.path, r.root)),
      h('td', { class: 'num' }, libFmt(r.audio_count)),
      h('td', { class: 'num' }, libFmt(r.with_cover) + ' / ' + libFmt(r.audio_count)),
      h('td', {}, r.volumio_image || (r.images.length ? '(other names)' : '—')),
      h('td', { class: 'why' }, r.reason || ''),
      libExcludeCell('folders', r)));
}

// ------------------------------------------------------------------ the excluded items

function libRenderExclusionButton() {
  const button = $('#libexcl');
  if (!button) return;
  button.textContent = 'Excluded items' + (lib.exclusionCount ? ' (' + libFmt(lib.exclusionCount) + ')' : '');
  button.classList.toggle('active', !!lib.showExclusions);
}

async function libShowExclusions() {
  lib.showExclusions = true;
  lib.exclusionRows = null;
  libRenderExclusionButton();
  libRenderChecks();
  libRenderResults();
  await libLoadExclusions(0);
}

async function libLoadExclusions(offset) {
  const data = await api('/api/library/exclusions?limit=200&offset=' + offset);
  lib.exclusionTotal = data.total;
  lib.exclusionCount = data.total;
  lib.exclusionRows = offset ? (lib.exclusionRows || []).concat(data.rows) : data.rows;
  libRenderExclusionButton();
  if (lib.showExclusions) libRenderResults();
}

async function libInclude(ids) {
  await api('/api/library/include', { ids });
  await libLoadExclusions(0);
  libLoadCounts();
}

async function libResetExclusions() {
  if (!confirm('Remove all ' + libFmt(lib.exclusionTotal) + ' exclusions? Everything that was left out shows up in the checks again.')) return;
  const reply = await api('/api/library/reset-exclusions', {});
  lib.exclusionCount = reply.count;
  toast(libFmt(reply.removed) + ' exclusions removed.');
  await libLoadExclusions(0);
  libLoadCounts();
}

function libRenderExclusions(box) {
  const rows = lib.exclusionRows;
  const scopeName = { track: 'Track', folder: 'Album (folder)', tree: 'Folder and below' };
  box.append(h('div', { class: 'libresulthead' }, h('h3', {}, 'Excluded items'),
    h('p', { class: 'hint' }, 'Results that you marked as fine. They are left out of the checks, also in later runs and after a rescan. ' +
      'Include an item again to see it in the checks, or reset them all.'),
    h('div', { class: 'btnrow' },
      h('span', {}, rows === null ? 'Loading…' : libFmt(lib.exclusionTotal) + (lib.exclusionTotal === 1 ? ' exclusion' : ' exclusions')),
      h('button', { class: 'danger', disabled: !lib.exclusionTotal, onclick: guard(libResetExclusions) }, 'Reset all exclusions'),
      h('button', { onclick: () => { lib.showExclusions = false; libRenderExclusionButton(); libRenderChecks(); libRenderResults(); } }, 'Back to the checks'))));
  if (rows === null) return;
  if (!rows.length) {
    box.append(h('p', { class: 'hint' }, 'Nothing is excluded. Use the "Exclude…" menu of a result to leave it out of the next runs.'));
    return;
  }
  box.append(libTable([['Kind', 'c-scope'], ['Left out of', 'c-check'], ['Path', 'c-folder'], ['', 'c-exclude']], rows, (r) =>
    h('tr', { class: 'libentry', title: r.path },
      h('td', {}, scopeName[r.scope] || r.scope),
      h('td', {}, r.check_title),
      h('td', { class: 'folder' }, r.path),
      h('td', { class: 'exclude' }, h('button', { onclick: guard(() => libInclude([r.id])) }, 'Include again')))));
  if (rows.length < lib.exclusionTotal) {
    box.append(h('div', { class: 'btnrow libmore' }, h('button', { onclick: guard(() => libLoadExclusions(rows.length)) },
      'Show more (' + libFmt(rows.length) + ' of ' + libFmt(lib.exclusionTotal) + ')')));
  }
}

// ------------------------------------------------------------------ from a result to the main list

async function libOpenFolder(row) {
  libClose();
  await load(row.path);
}

async function libOpenTrack(row) {
  libClose();
  await load(row.folder);
  const track = state.tracks.find((t) => t.path === row.path);
  if (track && isSelectable(track)) {
    state.selected = new Set([track.path]);
    selectionChanged();
  }
  const entry = rowMap.get(row.path);
  if (entry && entry.tr.isConnected) entry.tr.scrollIntoView({ block: 'center' });
}

/** The folder as shown in the list: without the music folder in front (with its name when there are several). */
function libFolderLabel(r) {
  const rel = libRelative(r.folder, r.root);
  if (state.cfg.roots.length < 2) return rel;
  const rootName = r.root.split('/').filter(Boolean).pop() || r.root;
  return rel === r.root ? rootName : rootName + '/' + rel;
}

function libRowToTrack(r) {
  return {
    path: r.path, name: r.name, folder: libFolderLabel(r), editable: !!r.editable, loaded: true, error: null,
    tags: { title: r.title, artist: r.artist, album: r.album, albumartist: r.albumartist, tracknumber: r.tracknumber, discnumber: r.discnumber, date: r.date, genre: r.genre },
    info: {}
  };
}

/** Fetch every result of the current check (up to the limit) and show the tracks in the main list. */
async function libFetchAll(q) {
  const rows = [];
  let total = 0;
  while (rows.length < LIB_MAX_IN_LIST) {
    const data = await api(libUrl(q.id, q.params, Math.min(1000, LIB_MAX_IN_LIST - rows.length), rows.length));
    total = data.total;
    rows.push(...data.rows);
    if (!data.rows.length || rows.length >= total) break;
  }
  return { rows, total };
}

function libApplyView(query, rows, total, keepSelection) {
  const keep = keepSelection ? new Set(state.selected) : new Set();
  state.loadToken += 1;
  state.loading = null;
  state.virtual = { query, title: query.title, total };
  state.path = '';
  state.parent = null;
  state.dirs = [];
  state.tracks = rows.map(libRowToTrack);
  state.recursive = true;
  state.collapsed = new Set();
  state.truncated = total > rows.length;
  state.limit = rows.length;
  state.folderWritable = true;
  state.folderNote = null;
  state.canEnable = false;
  state.autoRw = true;
  state.selected = new Set(state.tracks.filter((t) => keep.has(t.path) && isSelectable(t)).map((t) => t.path));
  state.anchor = null;
  state.dirty.clear();
  state.preview = null;
  state.artVersion += 1;
  render();
  refreshRw();
}

async function libShowInList() {
  const q = lib.current;
  if (!q || q.kind !== 'tracks') return;
  const { rows, total } = await libFetchAll(q);
  libClose();
  libApplyView({ id: q.id, title: q.title, params: q.params }, rows, total, false);
}

/** After a save, a rename or an undo: run the check again, so tracks that are fixed drop out of the list. */
async function libReloadView() {
  const view = state.virtual;
  if (!view) return;
  const { rows, total } = await libFetchAll(view.query);
  libApplyView(view.query, rows, total, true);
}

function libBackToFolders() {
  return load('');
}

$('#libbtn').addEventListener('click', guard(libOpen));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && lib.open) libClose(); });

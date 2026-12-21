'use strict';

const fs = require('fs');

const MOUNTS_FILE = '/proc/mounts';

function unescapeMountField(text) {
  return text.replace(/\\([0-7]{3})/g, (m, oct) => String.fromCharCode(parseInt(oct, 8)));
}

/** Parse the text of /proc/mounts. */
function parseMounts(text) {
  return String(text || '').split('\n').map((line) => {
    const f = line.trim().split(/\s+/);
    if (f.length < 4) return null;
    return { device: unescapeMountField(f[0]), point: unescapeMountField(f[1]), type: f[2], options: f[3].split(',') };
  }).filter(Boolean);
}

/** The mount a path lives on: the one with the longest matching mount point. */
function mountFor(mounts, target) {
  let best = null;
  mounts.forEach((m) => {
    const inside = m.point === '/' || target === m.point || target.startsWith(m.point + '/');
    if (inside && (!best || m.point.length > best.point.length)) best = m;
  });
  return best;
}

async function readMounts(file) {
  try {
    return parseMounts(await fs.promises.readFile(file || MOUNTS_FILE, 'utf8'));
  } catch (err) {
    return [];
  }
}

/**
 * Can files at this path be written? { ok, reason: 'readonly' | 'permission', mount }.
 * Volumio mounts network drives read-only by default, so that is checked first.
 */
async function checkWritable(target, mounts) {
  const mount = mountFor(mounts || [], target);
  if (mount && mount.options.includes('ro')) return { ok: false, reason: 'readonly', mount };
  try {
    await fs.promises.access(target, fs.constants.W_OK);
    return { ok: true, mount };
  } catch (err) {
    if (err.code === 'EROFS') return { ok: false, reason: 'readonly', mount };
    if (err.code === 'EACCES' || err.code === 'EPERM') return { ok: false, reason: 'permission', mount };
    return { ok: true, mount }; // anything else is reported by the write itself
  }
}

function explain(check) {
  const where = check.mount ? ' (' + check.mount.type + ' mount ' + check.mount.point + ')' : '';
  if (check.reason === 'readonly') {
    return 'This drive is mounted read-only' + where + '. Volumio mounts network drives read-only by default. '
      + 'To edit tags, open Volumio > Settings > Sources, edit the drive, open the advanced options and replace "ro" with "rw" '
      + 'in the options field, save, and try again.';
  }
  return 'The Volumio user is not allowed to write here' + where + '. Check that the NAS account used for this drive has write access to the share.';
}

/** Turn a low-level write error into advice, when it is one of the usual two. */
function friendlyError(message) {
  const m = String(message || '');
  if (/Errno 30|Read-only file system/i.test(m)) return 'Read-only file system: the drive is mounted read-only (set "rw" in the drive\'s options under Settings > Sources)';
  if (/Errno 13|Errno 1\]|Permission denied|Operation not permitted/i.test(m)) return 'Permission denied: the NAS account used for this drive may not have write access to the share';
  return m;
}

module.exports = { parseMounts, mountFor, readMounts, checkWritable, explain, friendlyError, MOUNTS_FILE };

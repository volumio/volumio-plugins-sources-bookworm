'use strict';

const { FIELDS, HttpError, parsePattern } = require('./fsutil');

/**
 * Work out, for each track, which tags a batch operation would change.
 * tracks: [{ path, name, tags }] in the order the user sees them.
 * spec:   { trim, fromFilename, replace:{field,find,with,regex}, set:{field:value},
 *           autoNumber:{start,total} }
 * Returns [{ path, name, before, changes }]; an empty string in changes clears the tag.
 */
function compute(tracks, spec) {
  const s = spec || {};
  let finder = null;
  if (s.replace && FIELDS.includes(s.replace.field) && s.replace.find) {
    const find = String(s.replace.find).slice(0, 200);
    try {
      finder = new RegExp(s.replace.regex ? find : find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
    } catch (err) {
      throw new HttpError(400, 'Invalid regular expression');
    }
  }
  return tracks.map((track, index) => {
    const before = {};
    FIELDS.forEach((f) => { before[f] = (track.tags && track.tags[f]) || ''; });
    const after = Object.assign({}, before);

    if (s.trim) {
      FIELDS.forEach((f) => { after[f] = after[f].replace(/\s+/g, ' ').trim(); });
    }
    if (s.fromFilename) {
      const parsed = parsePattern(s.fromFilename, track.name);
      if (parsed) Object.assign(after, parsed);
    }
    if (finder) {
      const field = s.replace.field;
      finder.lastIndex = 0;
      after[field] = after[field].replace(finder, String(s.replace.with || ''));
    }
    if (s.set && typeof s.set === 'object') {
      Object.keys(s.set).forEach((f) => {
        if (FIELDS.includes(f) && typeof s.set[f] === 'string') after[f] = s.set[f].trim();
      });
    }
    if (s.autoNumber) {
      const start = parseInt(s.autoNumber.start, 10);
      const n = (Number.isFinite(start) ? start : 1) + index;
      after.tracknumber = s.autoNumber.total ? `${n}/${tracks.length}` : String(n);
    }

    const changes = {};
    FIELDS.forEach((f) => { if (after[f] !== before[f]) changes[f] = after[f]; });
    return { path: track.path, name: track.name, before, changes };
  });
}

module.exports = { compute };

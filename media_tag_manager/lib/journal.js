'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_ENTRIES = 30;

/** Remembers the previous tag values (and old file names) so changes can be undone. */
class Journal {
  constructor(file) {
    this.file = file;
    this.queue = Promise.resolve();
  }

  _serialise(task) {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => {});
    return run;
  }

  async _load() {
    try {
      const parsed = JSON.parse(await fs.promises.readFile(this.file, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      return [];
    }
  }

  async _save(entries) {
    await fs.promises.mkdir(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    await fs.promises.writeFile(tmp, JSON.stringify(entries));
    await fs.promises.rename(tmp, this.file);
  }

  add(label, items) {
    if (!items.length) return Promise.resolve(null);
    return this._serialise(async () => {
      const entries = await this._load();
      const entry = { id: crypto.randomBytes(6).toString('hex'), ts: Date.now(), label, items };
      entries.push(entry);
      await this._save(entries.slice(-MAX_ENTRIES));
      return entry.id;
    });
  }

  list() {
    return this._serialise(async () => {
      const entries = await this._load();
      return entries.slice().reverse().map((e) => ({ id: e.id, ts: e.ts, label: e.label, count: e.items.length }));
    });
  }

  /** The newest entry, left in place. */
  peek() {
    return this._serialise(async () => {
      const entries = await this._load();
      return entries.length ? entries[entries.length - 1] : null;
    });
  }

  pop() {
    return this._serialise(async () => {
      const entries = await this._load();
      const entry = entries.pop();
      if (entry) await this._save(entries);
      return entry || null;
    });
  }
}

module.exports = { Journal };

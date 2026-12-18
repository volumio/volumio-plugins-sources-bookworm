'use strict';

const { spawn } = require('child_process');

const READ_CHUNK = 150;

/** Runs tagtool.py (python3-mutagen). Every call is one short-lived child process. */
class TagTool {
  constructor({ script, logger, timeoutMs }) {
    this.script = script;
    this.logger = logger;
    this.timeoutMs = timeoutMs || 120000;
    this.children = new Set();
    this.writeQueue = Promise.resolve();
    this.stopped = false;
  }

  _run(request) {
    return new Promise((resolve, reject) => {
      if (this.stopped) {
        reject(new Error('Tag tool is stopped'));
        return;
      }
      const child = spawn('python3', [this.script], { stdio: ['pipe', 'pipe', 'pipe'] });
      this.children.add(child);
      const out = [];
      const err = [];
      const timer = setTimeout(() => child.kill('SIGKILL'), this.timeoutMs);
      child.stdout.on('data', (d) => out.push(d));
      child.stderr.on('data', (d) => err.push(d));
      child.on('error', (e) => {
        clearTimeout(timer);
        this.children.delete(child);
        reject(e);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        this.children.delete(child);
        const text = Buffer.concat(out).toString('utf8');
        try {
          const reply = JSON.parse(text);
          if (reply.fatal) reject(new Error(reply.fatal));
          else resolve(reply);
        } catch (e) {
          const detail = Buffer.concat(err).toString('utf8').trim().split('\n').pop();
          reject(new Error(`Tag tool failed (exit ${code}): ${detail || 'no output'}`));
        }
      });
      child.stdin.on('error', () => {});
      child.stdin.end(JSON.stringify(request));
    });
  }

  async read(paths) {
    const files = [];
    for (let i = 0; i < paths.length; i += READ_CHUNK) {
      const reply = await this._run({ op: 'read', paths: paths.slice(i, i + READ_CHUNK) });
      files.push(...reply.files);
    }
    return files;
  }

  /** Writes are serialised so two requests never edit the same file at once. */
  write(items) {
    const run = this.writeQueue.then(
      () => this._run({ op: 'write', items }),
      () => this._run({ op: 'write', items })
    );
    this.writeQueue = run.catch(() => {});
    return run.then((reply) => reply.results);
  }

  async art(path) {
    const reply = await this._run({ op: 'art', path });
    return reply.art || null;
  }

  stop() {
    this.stopped = true;
    for (const child of this.children) child.kill('SIGKILL');
    this.children.clear();
  }

  start() {
    this.stopped = false;
  }
}

module.exports = { TagTool };

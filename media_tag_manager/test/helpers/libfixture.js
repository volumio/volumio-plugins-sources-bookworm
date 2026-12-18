'use strict';

// A small fake music library: the "audio" files hold their tags as JSON (read by helpers/fake_reader.py).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, spawn } = require('child_process');

const ROOT_DIR = path.join(__dirname, '..', '..');
const SCRIPT = path.join(ROOT_DIR, 'libindex.py');
const FAKE_READER = path.join(__dirname, 'fake_reader.py');

function makeLibrary(prefix) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), prefix || 'libfix-'));
  const root = path.join(base, 'NAS');
  fs.mkdirSync(root, { recursive: true });
  const lib = {
    base, root, db: path.join(base, 'library.db'),
    abs: (rel) => path.join(root, rel),
    /** An audio file whose content describes its tags. */
    track(rel, tags, extra) {
      const file = path.join(root, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(Object.assign({ tags }, extra || {})));
      return file;
    },
    raw(rel, content) {
      const file = path.join(root, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
      return file;
    },
    image(rel, bytes) {
      return lib.raw(rel, Buffer.alloc(bytes || 1000));
    },
    /** Make the modified time differ, as a changed file would. */
    touch(rel, secondsLater) {
      const file = path.join(root, rel);
      const when = new Date(Date.now() + (secondsLater || 60) * 1000);
      fs.utimesSync(file, when, when);
    }
  };
  return lib;
}

const env = () => Object.assign({}, process.env, { MTM_TAGTOOL: FAKE_READER });

/** One request to libindex.py; returns the JSON lines of the answer. */
function py(request) {
  const out = spawnSync('python3', [SCRIPT], { input: JSON.stringify(request), env: env(), encoding: 'utf8' });
  const lines = out.stdout.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
  return { lines, last: lines[lines.length - 1], status: out.status, stderr: out.stderr };
}

const scan = (lib, extra) => py(Object.assign({ op: 'scan', db: lib.db, roots: [lib.root] }, extra || {})).lines.find((l) => l.type === 'done');
const query = (lib, id, params, limit, offset) => py({ op: 'query', db: lib.db, id, params: params || {}, limit, offset }).last;
const status = (lib) => py({ op: 'status', db: lib.db }).last;

/** Run python code with libindex importable; the JSON given is on stdin, whatever is printed is parsed. */
function pyEval(code, input) {
  const wrapper = `import sys, json\nsys.path.insert(0, ${JSON.stringify(ROOT_DIR)})\nimport libindex as L\ndata = json.load(sys.stdin)\n${code}`;
  const out = spawnSync('python3', ['-c', wrapper], { input: JSON.stringify(input), encoding: 'utf8' });
  if (out.status !== 0) throw new Error(out.stderr);
  return JSON.parse(out.stdout);
}

module.exports = { makeLibrary, py, scan, query, status, pyEval, spawn, SCRIPT, FAKE_READER, ROOT_DIR, env };

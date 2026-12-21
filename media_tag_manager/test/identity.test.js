'use strict';

// The plugin id must be the same everywhere: Volumio finds the settings page's Save target by the
// folder name the plugin is installed under, and a mismatch drops the call without any error.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function endpoints(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => endpoints(n, out));
  else if (node && typeof node === 'object') {
    if (typeof node.endpoint === 'string') out.push(node.endpoint);
    Object.values(node).forEach((n) => endpoints(n, out));
  }
  return out;
}

test('manifest id, package name, log prefix and every settings-page endpoint agree', () => {
  const id = JSON.parse(read('volumio-plugin.json')).id;
  assert.strictEqual(JSON.parse(read('package.json')).name, id);
  assert.strictEqual(JSON.parse(read('package-lock.json')).name, id);
  assert.ok(read('index.js').includes(`'[${id}] '`), 'log prefix uses the id');
  const found = endpoints(JSON.parse(read('UIConfig.json')));
  assert.ok(found.length >= 2, 'the settings page has a save and a rescan target');
  for (const endpoint of found) assert.strictEqual(endpoint, `user_interface/${id}`);
});

test('manifest and package.json carry the same version', () => {
  assert.strictEqual(JSON.parse(read('package.json')).version, JSON.parse(read('volumio-plugin.json')).version);
});

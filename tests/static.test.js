// Fast checks that need no browser (they run first and finish in milliseconds).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ROOT } = require('./helpers');

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('JavaScript files parse', () => {
  for (const f of ['app.js', 'sw.js']) assert.doesNotThrow(() => new vm.Script(read(f), { filename: f }), f);
});

test('every file the service worker caches exists', () => {
  const files = read('sw.js').match(/const FILES = \[([^\]]*)\]/)[1].match(/'([^']+)'/g).map(s => s.slice(1, -1));
  for (const f of files) if (f !== './') assert.ok(fs.existsSync(path.join(ROOT, f)), `${f} is cached but missing`);
});

// URLs that are identifiers, not network requests.
const ALLOWED_URLS = ['http://www.w3.org/2000/svg'];

test('no external network resources (privacy rule)', () => {
  for (const f of ['index.html', 'styles.css', 'app.js', 'sw.js', 'manifest.webmanifest']) {
    const urls = (read(f).match(/https?:\/\/[^\s'"`)]+/g) ?? []).filter(u => !ALLOWED_URLS.includes(u));
    assert.deepEqual(urls, [], `${f} contains network URLs`);
  }
});

test('user text is never written with innerHTML', () => {
  assert.doesNotMatch(read('app.js'), /\.innerHTML\s*=/);
});

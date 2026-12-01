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

test('no external network resources (privacy rule)', () => {
  for (const f of ['index.html', 'styles.css', 'app.js', 'sw.js', 'manifest.webmanifest']) {
    assert.doesNotMatch(read(f), /(src|href)=["']https?:|url\(["']?https?:|@import|fetch\(["']https?:/, `${f} loads something from the network`);
  }
});

test('user text is never written with innerHTML', () => {
  assert.doesNotMatch(read('app.js'), /\.innerHTML\s*=/);
});

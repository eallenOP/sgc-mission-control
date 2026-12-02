// Fast checks that need no browser (they run first and finish in milliseconds).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ROOT } = require('./helpers');

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('JavaScript files parse', () => {
  for (const f of ['app.js', 'archive-data.js', 'archive.js', 'sw.js']) assert.doesNotThrow(() => new vm.Script(read(f), { filename: f }), f);
});

test('every file the service worker caches exists', () => {
  const files = read('sw.js').match(/const FILES = \[([^\]]*)\]/)[1].match(/'([^']+)'/g).map(s => s.slice(1, -1));
  for (const f of files) if (f !== './') assert.ok(fs.existsSync(path.join(ROOT, f)), `${f} is cached but missing`);
});

// URLs that are identifiers, not network requests.
const ALLOWED_URLS = ['http://www.w3.org/2000/svg'];

test('no external network resources (privacy rule)', () => {
  for (const f of ['index.html', 'styles.css', 'app.js', 'archive-data.js', 'archive.js', 'sw.js', 'manifest.webmanifest']) {
    const urls = (read(f).match(/https?:\/\/[^\s'"`)]+/g) ?? []).filter(u => !ALLOWED_URLS.includes(u));
    assert.deepEqual(urls, [], `${f} contains network URLs`);
  }
});

test('iOS home-screen setup: full-screen meta tags and a PNG touch icon', () => {
  const html = read('index.html');
  assert.match(html, /<meta name="apple-mobile-web-app-capable" content="yes">/);
  assert.match(html, /<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">/);
  assert.match(html, /viewport-fit=cover/);
  const icon = html.match(/<link rel="apple-touch-icon" href="([^"]+)">/)[1];
  assert.match(icon, /\.png$/, 'iOS ignores SVG touch icons');
  assert.ok(fs.existsSync(path.join(ROOT, icon)), `${icon} exists`);
});

test('user text is never written with innerHTML', () => {
  for (const f of ['app.js', 'archive.js']) assert.doesNotMatch(read(f), /\.innerHTML\s*=/, f);
});

test('archive content: unique ids, valid myth links, scripts in their Unicode blocks', () => {
  const ctx = {};
  vm.runInNewContext(`${read('archive-data.js')}\nthis.decks = ARCHIVE_DECKS; this.myths = ARCHIVE_MYTHS;`, ctx);
  const cards = ctx.decks.flatMap(d => d.cards.map(c => ({ ...c, deck: d })));
  const ids = new Set(cards.map(c => c.id));
  assert.equal(ids.size, cards.length, 'card ids are unique');
  const sizes = Object.fromEntries(ctx.decks.map(d => [d.id, d.cards.length]));
  assert.deepEqual(sizes, { greek: 24, runes: 24, hiero: 25, latin: 30 });

  const BLOCKS = { runic: [0x16A0, 0x16FF], hiero: [0x13000, 0x1342F] };
  for (const c of cards) {
    assert.ok(c.front && c.back, `${c.id} has a front and a back`);
    const block = BLOCKS[c.deck.script];
    if (!block) continue;
    const cp = c.front.codePointAt(0);
    assert.equal([...c.front].length, 1, `${c.id} is a single sign`);
    assert.ok(cp >= block[0] && cp <= block[1], `${c.id} is in the ${c.deck.script} block`);
    assert.ok(c.alt, `${c.id} has a text fallback`);
  }
  // runes and hieroglyphs stay as \u escapes so the source is readable in any editor
  assert.doesNotMatch(read('archive-data.js'), /[ᚠ-᛿]|[\u{13000}-\u{1342F}]/u);

  const mythIds = new Set();
  for (const m of ctx.myths) {
    assert.ok(!mythIds.has(m.id), `myth ${m.id} is unique`);
    mythIds.add(m.id);
    assert.ok(m.cards.length, `${m.id} links to cards`);
    for (const id of m.cards) assert.ok(ids.has(id), `${m.id} links to missing card ${id}`);
  }
});

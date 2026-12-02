// Shared test helpers: a tiny static server for the app and a Playwright page factory.
// Uses only Node built-ins plus Playwright (pre-installed in Claude cloud sessions).
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, devices } = require('playwright');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
const KEY = 'sgc-mc-v1';

function startServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath);
    if (path.relative(ROOT, file).startsWith('..') || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// Fictional sample data only, never real missions.
const MISSION = { id: 'm1', name: 'Survey ruins on P3X-000', brief: 'Fictional test mission', priority: 'critical', team: 'Study', created: 1, done: null, sessions: 0, focusMin: 0 };
function baseState(extra = {}) {
  return { missions: [{ ...MISSION }], reports: [], active: null, pending: null, nextReportNo: 1, settings: { sound: false, minutes: 38 }, ...extra };
}
// An open wormhole for mission m1 that has been running `elapsedS` seconds of a `durMin`-minute session.
const openWormhole = (elapsedS, durMin) => ({ missionId: 'm1', start: Date.now() - elapsedS * 1000, durationMs: durMin * 60000, address: [1, 2, 3, 4, 5, 6, 7] });

async function setup() {
  const server = await startServer();
  const browser = await chromium.launch();
  const url = `http://127.0.0.1:${server.address().port}/`;

  // Open the app with `state` in localStorage (only seeded once, so reloads keep the app's own changes).
  async function open(state = baseState(), { phone = true } = {}) {
    const ctx = await browser.newContext({
      ...(phone ? devices['iPhone 13'] : { viewport: { width: 1280, height: 800 } }),
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    });
    await ctx.addInitScript(([key, s]) => {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem(key, JSON.stringify(s));
        sessionStorage.setItem('seeded', '1');
      }
    }, [KEY, state]);
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', e => page.errors.push(e.message));
    page.on('dialog', d => { page.errors.push(`native dialog: ${d.message()}`); d.dismiss(); });
    await page.goto(url);
    page.state = () => page.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY);
    page.waitForState = (fn, arg) => page.waitForFunction(([k, src, a]) => new Function('s', 'a', `return (${src})(s, a)`)(JSON.parse(localStorage.getItem(k)), a), [KEY, fn.toString(), arg]);
    return page;
  }

  async function teardown() {
    await browser.close();
    await new Promise(r => server.close(r));
  }
  return { open, teardown, url };
}

module.exports = { setup, baseState, openWormhole, MISSION, ROOT };

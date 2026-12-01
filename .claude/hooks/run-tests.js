#!/usr/bin/env node
// Stop hook: before Claude finishes a turn, run the test suite if the app or
// tests changed since the last passing run. On failure, exit code 2 keeps
// Claude working and shows it the failing tests.
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const stamp = path.join(root, '.claude', '.tests-passed');
const say = msg => process.stdout.write(JSON.stringify({ systemMessage: msg }));

let input = '';
process.stdin.on('data', d => (input += d));
process.stdin.on('end', () => {
  // Already continuing because of this hook: still run, but only warn so it can't loop forever.
  let retry = false;
  try {
    retry = !!JSON.parse(input || '{}').stop_hook_active;
  } catch { /* no input is fine */ }

  // Fingerprint of everything the tests cover.
  const files = ['index.html', 'styles.css', 'app.js', 'archive-data.js', 'archive.js', 'sw.js', 'manifest.webmanifest', 'icon.svg'];
  const testDir = path.join(root, 'tests');
  if (fs.existsSync(testDir)) files.push(...fs.readdirSync(testDir).filter(f => f.endsWith('.js')).sort().map(f => `tests/${f}`));
  const hash = crypto.createHash('sha256');
  for (const f of files) {
    const p = path.join(root, f);
    hash.update(f).update(fs.existsSync(p) ? fs.readFileSync(p) : '');
  }
  const fingerprint = hash.digest('hex');
  if (fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8').trim() === fingerprint) process.exit(0);

  // The browser tests need Playwright. Skip (don't block) on machines without it.
  try {
    require.resolve('playwright', { paths: [root] });
  } catch {
    say('Mission Control tests skipped: Playwright is not installed on this machine.');
    process.exit(0);
  }

  const run = spawnSync(process.execPath, ['--test'], { cwd: root, encoding: 'utf8', timeout: 200000 });
  if (run.error || run.signal) {
    const why = run.error?.code === 'ETIMEDOUT' || run.signal ? 'timed out after 200 seconds' : `could not start (${run.error.message})`;
    const msg = `The test run ${why}. Run \`node --test\` to investigate.`;
    if (retry) { say(`WARNING: ${msg}`); process.exit(0); }
    process.stderr.write(msg);
    process.exit(2);
  }
  const out = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;
  if (run.status === 0) {
    fs.writeFileSync(stamp, fingerprint);
    const passed = out.match(/^# pass (\d+)/m)?.[1];
    say(`Mission Control tests passed${passed ? ` (${passed})` : ''}.`);
    process.exit(0);
  }
  // Each failing test: its "not ok" line plus the detail block under it.
  const lines = out.split('\n');
  const failing = lines.flatMap((l, i) => (/^not ok/.test(l) ? lines.slice(i, i + 14) : [])).slice(0, 60).join('\n');
  if (retry) {
    say('WARNING: the Mission Control test suite is still failing. Run `node --test` for details.');
    process.exit(0);
  }
  process.stderr.write(`The test suite failed. Fix the app (or the test, if the behaviour change was intended) before finishing.\nRun \`node --test\` to see full output.\n\n${failing || out.slice(-3000)}`);
  process.exit(2);
});

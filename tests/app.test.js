// End-to-end tests for the app. Run with: node --test tests/
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setup, baseState, openWormhole } = require('./helpers');

let env;
before(async () => { env = await setup(); });
after(async () => { await env.teardown(); });

const noErrors = page => assert.deepEqual(page.errors, [], 'page errors or native dialogs');

test('every view loads without errors or sideways scrolling (phone and desktop)', async () => {
  for (const phone of [true, false]) {
    const page = await env.open(baseState(), { phone });
    for (const view of ['dial', 'missions', 'reports', 'rank']) {
      await page.click(`.tabbar [data-view=${view}]`);
      const [scrollW, innerW] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      assert.ok(scrollW <= innerW, `${view} overflows on ${phone ? 'phone' : 'desktop'}: ${scrollW} > ${innerW}`);
    }
    noErrors(page);
    await page.context().close();
  }
});

test('long mission names do not widen the page while dialling', async () => {
  const state = baseState();
  state.missions[0].name = 'An extremely long mission objective that keeps going and going for testing';
  const page = await env.open(state);
  await page.selectOption('#dial-mission', 'm1');
  await page.click('#dial-btn');
  await page.waitForSelector('#close-btn:not([hidden])');
  const [scrollW, innerW] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  assert.ok(scrollW <= innerW, `page overflows: ${scrollW} > ${innerW}`);
  noErrors(page);
  await page.context().close();
});

test('add a mission, then scrub it via the in-world confirmation', async () => {
  const page = await env.open(baseState({ missions: [] }));
  await page.click('.tabbar [data-view=missions]');
  await page.fill('#mission-name', 'Calibrate the sensor array');
  await page.selectOption('#mission-priority', 'priority');
  await page.click('#mission-form button[type=submit]');
  await page.waitForState(s => s.missions.length === 1);
  assert.equal((await page.state()).missions[0].priority, 'priority');

  await page.click('#mission-list button.danger');
  await page.waitForSelector('#alert-dialog[open]');
  await page.click('#alert-cancel');
  assert.equal((await page.state()).missions.length, 1, 'cancel keeps the mission');

  await page.click('#mission-list button.danger');
  await page.click('#alert-ok');
  await page.waitForState(s => s.missions.length === 0);
  noErrors(page);
  await page.context().close();
});

test('dial, close early without a warning, and file a numbered report', async () => {
  const page = await env.open();
  await page.selectOption('#dial-mission', 'm1');
  await page.click('#dial-btn');
  await page.waitForSelector('#close-btn:not([hidden])');
  assert.equal(await page.locator('#gate .chevron.locked').count(), 7);
  assert.equal(await page.locator('#gate .box.locked').count(), 7);

  await page.click('#close-btn');
  await page.waitForSelector('#report-dialog[open]');
  assert.equal(await page.isVisible('#alert-dialog'), false, 'no abort warning on a normal close');
  assert.equal(await page.isVisible('#reason-field'), false);
  assert.equal(await page.isVisible('#complete-field'), true);
  await page.fill('#report-text', 'Mapped the east corridor.');
  await page.click('#report-file');
  await page.waitForState(s => s.reports.length === 1);
  const s = await page.state();
  assert.equal(s.reports[0].no, 1);
  assert.equal(s.reports[0].aborted, false);
  assert.equal(s.reports[0].text, 'Mapped the east corridor.');
  assert.equal(s.missions[0].sessions, 1);
  assert.equal(s.pending, null);
  noErrors(page);
  await page.context().close();
});

test('wormhole stays open past the set time and shows overtime in red', async () => {
  const page = await env.open(baseState({ active: openWormhole(30, 1) }));
  assert.match(await page.textContent('#timer-display'), /^00:(29|30)$/);
  assert.equal(await page.evaluate(() => document.getElementById('chrono').classList.contains('critical')), false, 'not red before time');

  await page.evaluate(() => {
    const s = JSON.parse(localStorage['sgc-mc-v1']);
    s.active.start = Date.now() - 133000; // 2:13 into a 1-minute session
    localStorage['sgc-mc-v1'] = JSON.stringify(s);
  });
  await page.reload();
  assert.match(await page.textContent('#timer-display'), /^\+01:1\d$/);
  assert.equal(await page.isVisible('#close-btn'), true, 'still open');
  assert.equal(await page.isVisible('#report-dialog'), false, 'did not auto-close');
  assert.equal(await page.evaluate(() => document.getElementById('chrono').classList.contains('critical')), true, 'red when over');

  await page.click('#close-btn');
  await page.waitForSelector('#report-dialog[open]');
  assert.match(await page.textContent('#report-facts'), /\+01:1\d/);
  await page.click('#report-file');
  await page.waitForState(s => s.reports.length === 1);
  assert.equal((await page.state()).reports[0].overMin, 1);
  noErrors(page);
  await page.context().close();
});

test('abort needs confirmation and a reason, and earns no points', async () => {
  const page = await env.open(baseState({ active: openWormhole(300, 38) }));
  await page.click('#abort-btn');
  await page.waitForSelector('#alert-dialog[open]');
  await page.click('#alert-cancel');
  assert.equal(await page.isVisible('#close-btn'), true, 'hold position keeps the wormhole open');

  await page.click('#abort-btn');
  await page.click('#alert-ok');
  await page.waitForSelector('#report-dialog[open]');
  assert.equal(await page.textContent('#report-title'), 'Mission failure report');
  assert.equal(await page.isVisible('#complete-field'), false, 'cannot accomplish an aborted mission');

  await page.click('#report-file');
  assert.equal(await page.isVisible('#report-error'), true, 'reason is required');
  assert.equal(await page.isVisible('#report-dialog'), true);

  await page.selectOption('#report-reason', 'Interrupted');
  await page.click('#report-file');
  await page.waitForState(s => s.reports.length === 1);
  const s = await page.state();
  assert.equal(s.reports[0].aborted, true);
  assert.equal(s.reports[0].reason, 'Interrupted');
  assert.equal(s.missions[0].sessions, 0);
  assert.equal(await page.textContent('#rank-points'), '0');
  noErrors(page);
  await page.context().close();
});

test('a new report survives Escape and a reload until it is filed', async () => {
  const page = await env.open(baseState({ active: openWormhole(600, 38) }));
  await page.click('#close-btn');
  await page.waitForSelector('#report-dialog[open]');
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('#report-dialog'), true, 'Escape does not discard');
  await page.reload();
  assert.equal(await page.isVisible('#report-dialog'), true, 'reopens after reload');
  await page.click('#report-file');
  await page.waitForState(s => s.reports.length === 1 && s.pending === null);
  noErrors(page);
  await page.context().close();
});

test('reports can be edited and deleted from the log', async () => {
  const report = { id: 'r1', no: 7, missionId: 'm1', missionName: 'Survey ruins on P3X-000', team: 'Study', priority: 'critical', start: Date.now() - 2280000, ts: Date.now(), seconds: 2280, minutes: 38, plannedMin: 38, overMin: 0, text: 'First draft', completed: false, aborted: false };
  const state = baseState({ reports: [report], nextReportNo: 8 });
  state.missions[0].sessions = 1;
  state.missions[0].focusMin = 38;
  const page = await env.open(state);
  await page.click('.tabbar [data-view=reports]');

  await page.click('#report-list li');
  assert.match(await page.textContent('#report-sub'), /^MR-0007/);
  await page.fill('#report-text', 'Edited');
  await page.keyboard.press('Escape');
  assert.equal((await page.state()).reports[0].text, 'First draft', 'Escape cancels an edit');

  await page.click('#report-list li');
  await page.fill('#report-text', 'Final version');
  await page.check('#report-complete');
  await page.click('#report-file');
  await page.waitForState(s => s.reports[0].text === 'Final version');
  assert.ok((await page.state()).missions[0].done, 'accomplished marks the mission done');

  await page.click('#report-list li');
  await page.click('#report-delete');
  await page.click('#alert-ok');
  await page.waitForState(s => s.reports.length === 0);
  const s = await page.state();
  assert.equal(s.missions[0].sessions, 0);
  assert.equal(s.missions[0].focusMin, 0);
  noErrors(page);
  await page.context().close();
});

test('importing a file that is not an export shows a system error and keeps data', async () => {
  const page = await env.open();
  const bad = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sgc-')), 'bad.json');
  fs.writeFileSync(bad, '{"nope": true}');
  await page.click('.tabbar [data-view=rank]');
  await page.setInputFiles('#import-input', bad);
  await page.waitForSelector('#alert-dialog[open]');
  assert.equal(await page.textContent('#alert-title'), 'System error');
  await page.click('#alert-ok');
  assert.equal((await page.state()).missions.length, 1);
  noErrors(page);
  await page.context().close();
});

test('focus chart shows the last 14 days with a target line', async () => {
  const page = await env.open();
  await page.click('.tabbar [data-view=reports]');
  assert.equal(await page.locator('#focus-chart .col').count(), 14);
  assert.equal(await page.locator('#focus-chart .target').count(), 1);
  noErrors(page);
  await page.context().close();
});

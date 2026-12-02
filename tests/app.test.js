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
    for (const view of ['dial', 'missions', 'reports', 'archive', 'rank']) {
      await page.click(`.tabbar [data-view=${view}]`);
      const [scrollW, innerW] = await page.evaluate(() => [document.documentElement.scrollWidth, Math.min(innerWidth, screen.width)]);
      assert.ok(scrollW <= innerW, `${view} overflows on ${phone ? 'phone' : 'desktop'}: ${scrollW} > ${innerW}`);
    }
    noErrors(page);
    await page.context().close();
  }
});

test('on a phone, form fields are at least 16px so iOS does not zoom in on focus', async () => {
  const page = await env.open(baseState());
  const sizes = await page.evaluate(() => [...document.querySelectorAll('input:not([type=checkbox]):not([type=file]), select, textarea')]
    .map(el => [el.id, parseFloat(getComputedStyle(el).fontSize)]));
  assert.ok(sizes.length >= 6, 'found the form fields');
  for (const [id, px] of sizes) assert.ok(px >= 16, `#${id} is ${px}px`);
  noErrors(page);
  await page.context().close();
});

test('on a phone, a long mission name does not stretch the mission picker past the screen', async () => {
  const state = baseState();
  state.missions.push({ ...state.missions[0], id: 'm2', name: 'Recalibrate long-range scanners' });
  const page = await env.open(state);
  // Compare with the phone's screen width: when the page overflows, the browser zooms out and innerWidth grows with it.
  const [pageW, screenW] = await page.evaluate(() => [document.documentElement.scrollWidth, screen.width]);
  assert.ok(pageW <= screenW, `page is ${pageW}px wide on a ${screenW}px screen`);
  noErrors(page);
  await page.context().close();
});

test('a solid strip sits behind the iPhone status bar, above the scrolling page', async () => {
  const page = await env.open(baseState());
  // Chromium has no status bar (safe-area-inset-top is 0), so fake a 47px one the way an iPhone reports it.
  await page.addStyleTag({ content: '.topbar::before { height: 47px; }' });
  await page.evaluate(() => scrollTo(0, 300));
  const strip = await page.evaluate(() => {
    const cs = getComputedStyle(document.querySelector('.topbar'), '::before');
    return { position: cs.position, top: cs.top, bg: cs.backgroundColor, z: Number(cs.zIndex), taps: cs.pointerEvents,
      page: getComputedStyle(document.body).backgroundColor, tabbarZ: Number(getComputedStyle(document.querySelector('.tabbar')).zIndex) };
  });
  assert.equal(strip.position, 'fixed');
  assert.equal(strip.top, '0px');
  assert.equal(strip.bg, strip.page, 'strip is the plain page background');
  assert.ok(strip.z > strip.tabbarZ, 'strip covers content scrolling up under it');
  assert.equal(strip.taps, 'none');
  // With no status bar (desktop and browsers), the strip has no height.
  const desktop = await env.open(baseState(), { phone: false });
  assert.equal(await desktop.evaluate(() => getComputedStyle(document.querySelector('.topbar'), '::before').height), '0px');
  noErrors(page);
  await page.context().close();
  await desktop.context().close();
});

test('long mission names do not widen the page while dialling', async () => {
  const state = baseState();
  state.missions[0].name = 'An extremely long mission objective that keeps going and going for testing';
  const page = await env.open(state);
  await page.selectOption('#dial-mission', 'm1');
  await page.click('#dial-btn');
  await page.waitForSelector('#close-btn:not([hidden])');
  const [scrollW, innerW] = await page.evaluate(() => [document.documentElement.scrollWidth, Math.min(innerWidth, screen.width)]);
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

/* ---------- Dr Jackson's Archive ---------- */
const studyDeck = async (page, deck) => {
  await page.click('.tabbar [data-view=archive]');
  await page.click(`#deck-list li[data-deck=${deck}] .study-btn`);
  await page.waitForSelector('#study-dialog[open]');
};
const answer = async (page, gotIt) => {
  await page.click('#study-reveal');
  await page.click(gotIt ? '#study-got' : '#study-miss');
};
// Make the "can this device draw runes/hieroglyphs?" check give a fixed answer, then reload.
const forceGlyphs = async (page, support) => {
  await page.context().addInitScript(s => { window.SGC_GLYPH_SUPPORT = s; }, support);
  await page.reload();
};

test('a study session dials the gate, schedules cards and files a report worth 1 pt', async () => {
  const page = await env.open();
  await studyDeck(page, 'greek');
  assert.match(await page.textContent('#study-sub'), /card 1 of 10/, 'a new deck offers 10 new cards');
  assert.equal(await page.locator('#gate .chevron.locked').count(), 7, 'the gate dialled');
  await answer(page, true);
  await answer(page, false);
  await page.click('#study-end');
  await page.waitForSelector('#report-dialog[open]');
  assert.equal(await page.textContent('#report-title'), 'Archive study report');
  assert.match(await page.textContent('#report-facts'), /1 of 2 · 50%/);
  assert.equal(await page.isVisible('#complete-field'), false);
  await page.click('#report-file');
  await page.waitForState(s => s.reports.length === 1);

  const s = await page.state();
  const tomorrow = new Date(); tomorrow.setHours(0, 0, 0, 0); tomorrow.setDate(tomorrow.getDate() + 1);
  assert.deepEqual(s.study.cards['greek-alpha'], { box: 1, due: tomorrow.getTime(), seen: 1, right: 1 });
  assert.equal(s.study.cards['greek-beta'].box, 0);
  assert.ok(s.study.cards['greek-beta'].due <= Date.now(), 'a missed card is due again straight away');
  assert.equal(s.study.active, null);
  assert.equal(s.reports[0].kind, 'study');
  assert.equal(s.missions[0].sessions, 0, 'study does not touch missions');
  assert.equal(await page.textContent('#rank-points'), '1');
  assert.equal(await page.isVisible('#dial-btn'), true, 'gate back to idle');
  noErrors(page);
  await page.context().close();
});

test('due cards come back first and cards not yet due stay away', async () => {
  const past = Date.now() - 86400000, future = Date.now() + 5 * 86400000;
  const page = await env.open(baseState({ study: { active: null, cards: {
    'greek-omega': { box: 2, due: past, seen: 2, right: 2 },
    'greek-alpha': { box: 3, due: future, seen: 3, right: 3 },
  } } }));
  await page.click('.tabbar [data-view=archive]');
  assert.match(await page.textContent('#deck-list li[data-deck=greek] .item-meta'), /^1 due · 22 new/);
  await studyDeck(page, 'greek');
  const { queue } = (await page.state()).study.active;
  assert.equal(queue[0], 'greek-omega');
  assert.ok(!queue.includes('greek-alpha'));
  assert.equal(queue.length, 11);
  noErrors(page);
  await page.context().close();
});

test('nothing due shows an in-world notice and dials nothing', async () => {
  const future = Date.now() + 5 * 86400000;
  const cards = Object.fromEntries(['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa', 'lambda', 'mu', 'nu', 'xi',
    'omicron', 'pi', 'rho', 'sigma', 'tau', 'upsilon', 'phi', 'chi', 'psi', 'omega'].map(l => [`greek-${l}`, { box: 3, due: future, seen: 3, right: 3 }]));
  const page = await env.open(baseState({ study: { active: null, cards } }));
  await page.click('.tabbar [data-view=archive]');
  await page.click('#deck-list li[data-deck=greek] .study-btn');
  await page.waitForSelector('#alert-dialog[open]');
  assert.equal(await page.textContent('#alert-title'), 'Archive current');
  await page.click('#alert-ok');
  assert.equal((await page.state()).study.active, null);
  noErrors(page);
  await page.context().close();
});

test('study is blocked while a focus wormhole is open', async () => {
  const page = await env.open(baseState({ active: openWormhole(60, 38) }));
  await page.click('.tabbar [data-view=archive]');
  await page.click('#deck-list li[data-deck=latin] .study-btn');
  await page.waitForSelector('#alert-dialog[open]');
  assert.equal(await page.textContent('#alert-title'), 'Gate in use');
  await page.click('#alert-ok');
  const s = await page.state();
  assert.ok(!s.study?.active, 'no study session started');
  assert.ok(s.active, 'the focus session is untouched');
  noErrors(page);
  await page.context().close();
});

test('a myth studies only its linked cards, and a reload resumes the review', async () => {
  const page = await env.open();
  await page.click('.tabbar [data-view=archive]');
  await page.click('.myth[data-myth=tyr] summary');
  await page.click('.myth[data-myth=tyr] .study-btn');
  await page.waitForSelector('#study-dialog[open]');
  assert.deepEqual((await page.state()).study.active.queue, ['rune-tiwaz', 'rune-naudiz', 'rune-gebo']);
  await answer(page, true);
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('#study-dialog'), true, 'Escape does not drop the session');

  await page.reload();
  await page.waitForSelector('#study-dialog[open]');
  assert.match(await page.textContent('#study-sub'), /card 2 of 3/);
  await page.click('#study-reveal');
  await page.keyboard.press('2');
  await answer(page, false);
  await page.waitForSelector('#report-dialog[open]');
  assert.match(await page.textContent('#report-facts'), /2 of 3/);
  await page.click('#report-file');
  await page.waitForState(s => s.reports.length === 1 && s.study.active === null);
  noErrors(page);
  await page.context().close();
});

test('runes and hieroglyphs use Unicode, with a text fallback when the device has no font', async () => {
  const page = await env.open();
  await forceGlyphs(page, { runic: false, hiero: true });
  await studyDeck(page, 'runes');
  assert.match(await page.textContent('#study-front'), /^Rune for the sound "f"$/);
  assert.equal(await page.isVisible('#study-note'), true);
  await page.click('#study-end');
  await page.waitForSelector('#study-dialog', { state: 'hidden' });

  await page.click('.tabbar [data-view=archive]');
  await page.click('#deck-list li[data-deck=hiero] summary');
  const owl = page.locator('#deck-list li[data-deck=hiero] .chip-front.glyph', { hasText: '\u{13153}' });
  await owl.waitFor(); // the card list fills when it is first opened
  assert.equal(await owl.count(), 1, 'hieroglyphs drawn as Unicode when supported');

  await forceGlyphs(page, { runic: true, hiero: true });
  await studyDeck(page, 'runes');
  assert.equal(await page.textContent('#study-front'), 'ᚠ');
  assert.equal(await page.getAttribute('#study-front', 'class'), 'study-front glyph');
  assert.equal(await page.isVisible('#study-note'), false);
  noErrors(page);
  await page.context().close();
});

test('a review left open overnight files only the time spent on cards', async () => {
  const dayAgo = Date.now() - 86400000;
  const page = await env.open(baseState({ study: { cards: {}, active: {
    key: 'latin', label: 'Archive · Latin phrases', queue: ['latin-carpe-diem'], index: 0, revealed: true,
    answers: [], start: dayAgo, address: [1, 2, 3, 4, 5, 6, 7], activeMs: 30000, last: dayAgo,
  } } }));
  await page.waitForSelector('#study-dialog[open]');
  await page.click('#study-got');
  await page.waitForSelector('#report-dialog[open]');
  await page.click('#report-file');
  await page.waitForState(s => s.reports.length === 1);
  const r = (await page.state()).reports[0];
  assert.equal(r.seconds, 150, '30 s before plus at most 2 min for the idle gap');
  assert.equal(r.minutes, 3);
  noErrors(page);
  await page.context().close();
});

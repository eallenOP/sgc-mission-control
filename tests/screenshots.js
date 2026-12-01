// Take review screenshots of every view on a phone and a desktop, using made-up sample data.
// Usage: node tests/screenshots.js <output-dir>
const fs = require('node:fs');
const path = require('node:path');
const { setup, baseState, openWormhole } = require('./helpers');

const out = process.argv[2];
if (!out) {
  console.error('Usage: node tests/screenshots.js <output-dir>');
  process.exit(1);
}
fs.mkdirSync(out, { recursive: true });

// Fictional sample data: two weeks of sessions, a failed one, and a few missions.
function sampleState(extra) {
  const day = 86400000, now = Date.now(), reports = [];
  let no = 1;
  [38, 0, 76, 38, 20, 0, 0, 114, 38, 60, 38, 76, 0, 38].forEach((mins, i) => {
    if (!mins) return;
    reports.push({ id: `r${i}`, no: no++, missionId: 'm1', missionName: 'Survey ruins on P3X-000', team: 'Study', priority: 'critical',
      start: now - (13 - i) * day - mins * 60000, ts: now - (13 - i) * day, seconds: mins * 60, minutes: mins, plannedMin: 38,
      overMin: Math.max(0, mins - 38), text: i % 3 ? '' : 'Catalogued the inscriptions on the north wall.', completed: false, aborted: false });
  });
  reports.push({ id: 'rf', no: no++, missionId: 'm2', missionName: 'Calibrate the sensor array', team: 'Home', priority: 'priority',
    start: now - 2 * day - 540000, ts: now - 2 * day, seconds: 540, minutes: 9, plannedMin: 38, overMin: 0,
    text: 'Unscheduled visitor at the door.', reason: 'Interrupted', completed: false, aborted: true });
  reports.sort((a, b) => b.ts - a.ts);
  const state = baseState({ reports, nextReportNo: no, ...extra });
  const m1 = reports.filter(r => r.missionId === 'm1');
  state.missions[0].sessions = m1.length;
  state.missions[0].focusMin = m1.reduce((a, r) => a + r.minutes, 0);
  // some archive progress: Greek mostly learnt, a few runes started
  const greek = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa', 'lambda', 'mu'];
  state.study = { active: null, cards: Object.fromEntries([
    ...greek.map((l, i) => [`greek-${l}`, { box: i < 4 ? 5 : 2, due: now + (i % 3 ? day : -day), seen: 6, right: 5 }]),
    ...['fehu', 'uruz', 'thurisaz'].map(r => [`rune-${r}`, { box: 0, due: now - day, seen: 1, right: 0 }]),
  ]) };
  state.missions.push(
    { id: 'm2', name: 'Calibrate the sensor array', brief: '', priority: 'priority', team: 'Home', created: 2, done: null, sessions: 0, focusMin: 9 },
    { id: 'm3', name: 'Recalibrate long-range scanners', brief: '', priority: 'routine', team: 'Study', created: 3, done: null, sessions: 0, focusMin: 0 },
    { id: 'm4', name: 'Restock the infirmary', brief: '', priority: 'routine', team: '', created: 4, done: now - day, sessions: 1, focusMin: 38 });
  return state;
}

(async () => {
  const env = await setup();
  const shots = [];
  try {
    for (const phone of [true, false]) {
      const device = phone ? 'phone' : 'desktop';
      let page = await env.open(sampleState(), { phone });
      for (const view of ['dial', 'missions', 'reports', 'archive', 'rank']) {
        await page.click(`.tabbar [data-view=${view}]`);
        const file = path.join(out, `${device}-${view}.png`);
        await page.screenshot({ path: file, fullPage: phone });
        shots.push(file);
      }
      if (page.errors.length) {
        console.error(`${device} page errors:`, page.errors);
        process.exitCode = 1;
      }
      await page.context().close();

      // An archive study session, showing a rune with its answer revealed.
      page = await env.open(sampleState(), { phone });
      await page.click('.tabbar [data-view=archive]');
      await page.click('#deck-list li[data-deck=runes] .study-btn');
      await page.waitForSelector('#study-dialog[open]');
      await page.click('#study-reveal');
      for (const [name, sel] of [['study', null], ['archive-browse', 'runes']]) {
        if (sel) {
          await page.click('#study-end'); // nothing answered yet, so no report to file
          await page.click('.tabbar [data-view=archive]');
          await page.click(`#deck-list li[data-deck=${sel}] summary`);
          await page.click('.myth[data-myth=odin-runes] summary');
        }
        const file = path.join(out, `${device}-${name}.png`);
        await page.screenshot({ path: file, fullPage: phone && !!sel });
        shots.push(file);
      }
      await page.context().close();

      // A session in progress, 12 minutes in.
      page = await env.open(sampleState({ active: openWormhole(12 * 60, 38) }), { phone });
      await page.waitForTimeout(300);
      const file = path.join(out, `${device}-dial-active.png`);
      await page.screenshot({ path: file, fullPage: phone });
      shots.push(file);
      await page.context().close();
    }
  } finally {
    await env.teardown();
  }
  console.log(shots.join('\n'));
})();

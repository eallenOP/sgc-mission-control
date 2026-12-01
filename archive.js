/* Dr Jackson's Archive: flashcards, spaced repetition and mythology files.
 * Loaded after app.js and archive-data.js. Classic scripts share their top-level
 * names, so this reuses state, save, $, sysAlert, renderAll and the gate helpers.
 */
'use strict';

/* ================================================================
 * Spaced repetition (Leitner boxes)
 * ================================================================ */
const BOX_DAYS = [0, 1, 2, 4, 8, 16];    // days until a card in each box is due again
const MASTERED_BOX = BOX_DAYS.length - 1;
const SESSION_SIZE = 20;
const NEW_PER_SESSION = 10;
const DECK_LANG = { greek: 'grc', runes: 'gem-Runr', hiero: 'egy-Egyp', latin: 'la' };

// id -> card with a link back to its deck
const CARDS = new Map();
ARCHIVE_DECKS.forEach(deck => deck.cards.forEach(card => CARDS.set(card.id, { ...card, deck })));
const ALL_CARD_IDS = [...CARDS.keys()];

const progressOf = id => state.study.cards[id];
const isDue = (id, now) => { const p = progressOf(id); return !!p && p.due <= now; };

// Midnight (local time) `days` days after `now`, so "due tomorrow" means from tomorrow morning.
function dayStart(now, days) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d.getTime();
}

// Cards for a session: due cards first (most overdue first), then a few never-seen cards.
// `every` takes all of `ids` regardless of schedule (used for a myth's linked cards).
function pickCards(ids, now, every = false) {
  if (every) return ids.filter(id => CARDS.has(id)).slice(0, SESSION_SIZE);
  const due = ids.filter(id => isDue(id, now)).sort((a, b) => progressOf(a).due - progressOf(b).due);
  const fresh = ids.filter(id => !progressOf(id)).slice(0, NEW_PER_SESSION);
  return [...due, ...fresh].slice(0, SESSION_SIZE);
}

// Got it moves a card up a box. Missed sends it back to box 0, due again straight away.
function gradeCard(id, gotIt, now) {
  const p = state.study.cards[id] ?? { box: 0, due: now, seen: 0, right: 0 };
  p.seen += 1;
  if (gotIt) p.right += 1;
  p.box = gotIt ? Math.min(MASTERED_BOX, p.box + 1) : 0;
  p.due = p.box ? dayStart(now, BOX_DAYS[p.box]) : now;
  state.study.cards[id] = p;
}

function deckCounts(ids, now) {
  let due = 0, fresh = 0, mastered = 0;
  for (const id of ids) {
    const p = progressOf(id);
    if (!p) fresh++;
    else {
      if (p.due <= now) due++;
      if (p.box >= MASTERED_BOX) mastered++;
    }
  }
  return { due, fresh, mastered, total: ids.length };
}

/* ================================================================
 * Script support: runes and hieroglyphs need a system font
 * ================================================================ */
const GLYPH_FONT = '"Segoe UI Historic", "Noto Sans Runic", "Noto Sans Egyptian Hieroglyphs", sans-serif';
// A real character, an unassigned code point and a second real character. If the first draws the same
// as either of the others, the device is showing a placeholder box (some fallback fonts draw one per block).
const SCRIPT_PROBES = { runic: ['ᚠ', '᛹', 'ᚢ'], hiero: ['\u{13153}', '\u{1345F}', '\u{133CF}'] };
const glyphSupport = { ...(window.SGC_GLYPH_SUPPORT ?? {}) }; // tests can force a result

function drawProbe(ch) {
  const c = document.createElement('canvas');
  c.width = c.height = 48;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.font = `32px ${GLYPH_FONT}`;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#000';
  ctx.fillText(ch, 4, 24);
  return ctx.getImageData(0, 0, 48, 48).data;
}

function scriptSupported(script) {
  if (!script) return true;
  if (!(script in glyphSupport)) {
    try {
      const [real, missing, other] = SCRIPT_PROBES[script].map(drawProbe);
      const differs = img => real.some((v, i) => v !== img[i]);
      const blank = real.every(v => v === 0);
      glyphSupport[script] = !blank && differs(missing) && differs(other);
    } catch {
      glyphSupport[script] = true; // no canvas: assume the font is there
    }
  }
  return glyphSupport[script];
}

// Write a card's front into `node`, or its text fallback if the device can't draw the script.
function fillFront(node, card) {
  const script = card.deck.script;
  const ok = scriptSupported(script);
  node.textContent = ok ? card.front : card.alt;
  node.lang = ok ? DECK_LANG[card.deck.id] : 'en';
  node.classList.toggle('glyph', !!script && ok);
  return ok;
}

/* ================================================================
 * Archive view
 * ================================================================ */
function deckRow({ key, name, blurb, ids, every = false }) {
  const now = Date.now();
  const c = deckCounts(ids, now);
  const li = document.createElement('li');
  li.className = 'deck';
  li.dataset.deck = key;
  const head = document.createElement('div');
  head.className = 'item-head';
  const left = document.createElement('div');
  const title = document.createElement('div');
  title.className = 'item-title';
  title.textContent = name;
  const meta = document.createElement('div');
  meta.className = 'item-meta';
  meta.textContent = `${c.due} due · ${c.fresh} new · ${c.mastered} mastered · ${c.total} cards`;
  left.append(title, meta);
  const actions = document.createElement('div');
  actions.className = 'item-actions';
  const go = document.createElement('button');
  go.className = 'primary study-btn';
  go.textContent = 'Dial';
  go.setAttribute('aria-label', `Dial study mission: ${name}`);
  go.addEventListener('click', () => startStudy({ key, label: `Archive · ${name}`, ids, every }));
  actions.appendChild(go);
  head.append(left, actions);
  li.appendChild(head);

  if (blurb) {
    const p = document.createElement('p');
    p.className = 'item-brief';
    p.textContent = blurb;
    li.appendChild(p);
  }
  if (key !== 'all') {
    const details = document.createElement('details');
    details.className = 'browse';
    const summary = document.createElement('summary');
    summary.textContent = 'Browse cards';
    const grid = document.createElement('ul');
    grid.className = 'card-grid';
    details.append(summary, grid);
    // fill on first open only: no need to build ~100 cards on every render
    details.addEventListener('toggle', () => {
      if (details.open && !grid.childElementCount) grid.append(...ids.map(id => cardChip(CARDS.get(id), true)));
    });
    li.appendChild(details);
  }
  return li;
}

function cardChip(card, withDetail = false) {
  const li = document.createElement('li');
  li.className = 'chip';
  const front = document.createElement('span');
  front.className = 'chip-front';
  fillFront(front, card);
  const back = document.createElement('span');
  back.className = 'chip-back';
  back.textContent = card.back;
  li.append(front, back);
  const p = progressOf(card.id);
  if (p && p.box >= MASTERED_BOX) li.classList.add('mastered');
  if (withDetail && card.detail) {
    const d = document.createElement('span');
    d.className = 'chip-detail';
    d.textContent = card.detail;
    li.appendChild(d);
  }
  return li;
}

function renderMyths() {
  const byCulture = new Map();
  ARCHIVE_MYTHS.forEach(m => byCulture.set(m.culture, [...(byCulture.get(m.culture) ?? []), m]));
  $('myth-list').replaceChildren(...[...byCulture].map(([culture, myths]) => {
    const group = document.createElement('div');
    group.className = 'myth-group';
    const label = document.createElement('div');
    label.className = 'side-label';
    label.textContent = culture;
    group.appendChild(label);
    myths.forEach(m => {
      const details = document.createElement('details');
      details.className = 'myth';
      details.dataset.myth = m.id;
      const summary = document.createElement('summary');
      summary.textContent = m.title;
      const text = document.createElement('p');
      text.textContent = m.text;
      const chips = document.createElement('ul');
      chips.className = 'card-grid linked';
      chips.append(...m.cards.filter(id => CARDS.has(id)).map(id => cardChip(CARDS.get(id))));
      const btn = document.createElement('button');
      btn.className = 'primary study-btn';
      btn.textContent = 'Study linked cards';
      btn.addEventListener('click', () => startStudy({ key: `myth-${m.id}`, label: `Archive · ${m.title}`, ids: m.cards, every: true }));
      details.append(summary, text, chips, btn);
      group.appendChild(details);
    });
    return group;
  }));
}

function renderArchive() {
  const now = Date.now();
  $('deck-list').replaceChildren(
    deckRow({ key: 'all', name: 'All decks', blurb: 'Every card that is due, from every deck, plus a few new ones.', ids: ALL_CARD_IDS }),
    ...ARCHIVE_DECKS.map(d => deckRow({ key: d.id, name: d.name, blurb: d.blurb, ids: d.cards.map(c => c.id) })),
  );
  const progress = Object.values(state.study.cards);
  const seen = progress.reduce((a, p) => a + p.seen, 0);
  const right = progress.reduce((a, p) => a + p.right, 0);
  const all = deckCounts(ALL_CARD_IDS, now);
  fillStats('archive-stats', [
    ['Due now', all.due, all.due ? 'warn' : ''],
    ['Cards seen', `${progress.length}/${all.total}`],
    ['Mastered', all.mastered],
    ['Recall', seen ? `${Math.round((right / seen) * 100)}%` : '—'],
    ['Sessions', state.reports.filter(r => r.kind === 'study').length],
  ]);
  $('archive-due').textContent = all.due;
  if (!$('myth-list').childElementCount) renderMyths();
}

/* ================================================================
 * Study sessions: dial the gate, review cards, file a report
 * ================================================================ */
const studyDialog = $('study-dialog');

function nextDueText(ids) {
  const next = Math.min(...ids.map(id => progressOf(id)?.due ?? Infinity));
  return Number.isFinite(next) ? `on ${new Date(next).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}` : 'later';
}

async function startStudy({ key, label, ids, every = false }) {
  if (dialling || state.active || state.pending || state.study.active) {
    await sysAlert({
      title: 'Gate in use',
      sub: 'System error location: dialling computer',
      bar: 'Study mission on hold',
      meta: `Event number ${errorNumber()}`,
      message: state.active ? 'A wormhole is already open. Close it before dialling the archive.'
        : state.pending ? 'File the open mission report before dialling the archive.'
        : 'The gate is busy. Try again when it is idle.',
    });
    return;
  }
  const queue = pickCards(ids, Date.now(), every);
  if (!queue.length) {
    await sysAlert({
      tone: 'notice',
      title: 'Archive current',
      sub: label,
      bar: 'No cards due for review',
      message: `Every card here is up to date. The next review is due ${nextDueText(ids)}.`,
    });
    return;
  }

  dialling = true;
  showView('dial');
  dialBtn.disabled = true;
  dialMission.disabled = dialMinutes.disabled = true;
  audio(); // unlock audio on this user gesture
  const address = addressFor(`study-${key}`);
  $('dest-label').textContent = `Destination: ${label}`;
  $('lock-count').textContent = '#0';
  $('lock-code').textContent = lockCode(address);
  await runDialSequence(address);

  const start = Date.now();
  state.study.active = { key, label, queue, index: 0, revealed: false, answers: [], start, address, activeMs: 0, last: start };
  save();
  dialling = false;
  showStudyGate();
  openStudy();
}

function showStudyGate() {
  const a = state.study.active;
  showGateOpen(a.address);
  renderSysStatus('open');
  dialBtn.disabled = true;
  dialMission.disabled = dialMinutes.disabled = true;
  $('dest-label').textContent = `Destination: ${a.label}`;
  $('lock-count').textContent = '#7';
  $('lock-code').textContent = lockCode(a.address);
  gateStatus.textContent = 'Archive link open';
}

function openStudy() {
  showCard();
  if (!studyDialog.open) studyDialog.showModal();
  setRevealed(state.study.active.revealed);
}

function showCard() {
  const a = state.study.active;
  const card = CARDS.get(a.queue[a.index]);
  $('study-sub').textContent = `${a.label.replace(/^Archive · /, '')} · card ${a.index + 1} of ${a.queue.length}`;
  $('study-prompt').textContent = card.deck.prompt;
  $('study-note').hidden = fillFront($('study-front'), card);
  $('study-answer').textContent = card.back;
  $('study-detail').textContent = card.detail ?? '';
  $('study-progress').style.width = `${(a.index / a.queue.length) * 100}%`;
  timerDisplay.textContent = `${a.index + 1}/${a.queue.length}`;
  setRevealed(a.revealed);
}

function setRevealed(on) {
  $('study-back').hidden = !on;
  $('study-reveal').hidden = on;
  $('study-miss').hidden = $('study-got').hidden = !on;
  if (studyDialog.open) $(on ? 'study-got' : 'study-reveal').focus();
}

// Count time spent on cards, at most 2 minutes per step, so a review left open overnight
// doesn't file hours of off-world time.
const MAX_STEP_MS = 120000;
function trackTime(a) {
  const now = Date.now();
  a.activeMs = (a.activeMs ?? 0) + Math.min(Math.max(0, now - (a.last ?? a.start)), MAX_STEP_MS);
  a.last = now;
}

function revealCard() {
  const a = state.study.active;
  if (!a || a.revealed) return;
  trackTime(a);
  a.revealed = true;
  save();
  setRevealed(true);
}

function answerCard(gotIt) {
  const a = state.study.active;
  if (!a || !a.revealed) return;
  const id = a.queue[a.index];
  trackTime(a);
  gradeCard(id, gotIt, Date.now());
  a.answers.push({ id, ok: gotIt });
  a.index += 1;
  a.revealed = false;
  save();
  if (gotIt) playChevronLock();
  if (a.index >= a.queue.length) finishStudy();
  else showCard();
}

// End the session. With at least one answer it becomes a report (1 pt, like a focus session).
function finishStudy() {
  const a = state.study.active;
  if (!a) return;
  state.study.active = null;
  if (studyDialog.open) studyDialog.close();
  playShutdown();
  setGateIdle();
  if (a.answers.length) {
    const end = Date.now();
    state.pending = {
      kind: 'study',
      missionId: null,
      missionName: a.label,
      team: '',
      priority: 'routine',
      start: a.start,
      ts: end,
      seconds: Math.round((a.activeMs ?? 0) / 1000),
      address: a.address,
      aborted: false,
      studied: a.answers.length,
      right: a.answers.filter(x => x.ok).length,
    };
  }
  save();
  renderAll();
  if (state.pending) openReport({ draft: state.pending });
}

$('study-reveal').addEventListener('click', revealCard);
$('study-miss').addEventListener('click', () => answerCard(false));
$('study-got').addEventListener('click', () => answerCard(true));
$('study-end').addEventListener('click', finishStudy);
// Escape doesn't drop a session: answers are already saved, and End session files the report.
studyDialog.addEventListener('cancel', e => e.preventDefault());
studyDialog.addEventListener('keydown', e => {
  if (e.key === '1') answerCard(false);
  if (e.key === '2') answerCard(true);
});

/* ================================================================
 * Boot: draw the archive and resume a review left open
 * ================================================================ */
renderArchive();
if (state.study.active) {
  const a = state.study.active;
  a.queue = a.queue.filter(id => CARDS.has(id)); // a card removed in an update can't be shown
  if (a.index >= a.queue.length) finishStudy();
  else { showStudyGate(); openStudy(); }
}

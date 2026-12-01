/* SGC Mission Control — a gate-themed focus timer and mission tracker.
 * Plain JavaScript, no build step. All data lives in localStorage on this device.
 */
'use strict';

/* ================================================================
 * Storage
 * ================================================================ */
const STORAGE_KEY = 'sgc-mc-v1';

const defaultState = () => ({
  missions: [],   // {id, name, brief, priority, team, created, done, sessions, focusMin}
  reports: [],    // {id, missionId, missionName, ts, minutes, plannedMin, overMin, text, completed, aborted (old reports only)}
  active: null,   // {missionId, start, durationMs, address, alerted}
  pending: null,  // a closed session whose report hasn't been filed yet
  nextReportNo: 1,
  settings: { sound: true, minutes: 38 },
  study: { cards: {}, active: null }, // Archive: {cardId: {box, due, seen, right}} and a review in progress
});

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    const base = defaultState();
    return { ...base, ...parsed, settings: { ...base.settings, ...parsed.settings }, study: { ...base.study, ...parsed.study } };
  } catch {
    return defaultState();
  }
}

let state = loadState();
const save = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ================================================================
 * Ranks
 * ================================================================ */
const RANKS = [
  ['Airman', 0], ['Airman First Class', 5], ['Senior Airman', 12], ['Staff Sergeant', 20],
  ['Technical Sergeant', 30], ['Master Sergeant', 45], ['Second Lieutenant', 60],
  ['First Lieutenant', 80], ['Captain', 105], ['Major', 135], ['Lieutenant Colonel', 170],
  ['Colonel', 210], ['Brigadier General', 260], ['Major General', 320],
  ['Lieutenant General', 400], ['General', 500],
];

function points() {
  const done = state.missions.filter(m => m.done).length;
  const sessions = state.reports.filter(r => !r.aborted).length;
  return done * 3 + sessions;
}

function rankInfo(pts) {
  let i = 0;
  while (i + 1 < RANKS.length && pts >= RANKS[i + 1][1]) i++;
  const [name, floor] = RANKS[i];
  const next = RANKS[i + 1];
  return { name, floor, next: next ? { name: next[0], at: next[1] } : null };
}

/* ================================================================
 * Sound (synthesized with Web Audio — no audio files)
 * ================================================================ */
let audioCtx = null;
function audio() {
  if (!state.settings.sound) return null;
  audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

function noiseBuffer(ctx, seconds) {
  const buf = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

function playChevronLock() {
  const ctx = audio(); if (!ctx) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(140, t);
  osc.frequency.exponentialRampToValueAtTime(55, t + 0.25);
  gain.gain.setValueAtTime(0.5, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t); osc.stop(t + 0.4);

  const click = ctx.createBufferSource();
  click.buffer = noiseBuffer(ctx, 0.05);
  const cg = ctx.createGain();
  cg.gain.value = 0.25;
  click.connect(cg).connect(ctx.destination);
  click.start(t);
}

function playKawoosh() {
  const ctx = audio(); if (!ctx) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx, 1.6);
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(200, t);
  filter.frequency.exponentialRampToValueAtTime(3000, t + 0.3);
  filter.frequency.exponentialRampToValueAtTime(150, t + 1.5);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, t);
  gain.gain.exponentialRampToValueAtTime(0.7, t + 0.2);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 1.5);
  src.connect(filter).connect(gain).connect(ctx.destination);
  src.start(t);
}

// Two-tone klaxon when the set time runs out.
function playAlarm() {
  const ctx = audio(); if (!ctx) return;
  const t = ctx.currentTime;
  for (let i = 0; i < 3; i++) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(660, t + i * 0.6);
    osc.frequency.setValueAtTime(520, t + i * 0.6 + 0.25);
    gain.gain.setValueAtTime(0.0001, t + i * 0.6);
    gain.gain.exponentialRampToValueAtTime(0.12, t + i * 0.6 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.6 + 0.5);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t + i * 0.6); osc.stop(t + i * 0.6 + 0.55);
  }
}

function playShutdown() {
  const ctx = audio(); if (!ctx) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(440, t);
  osc.frequency.exponentialRampToValueAtTime(110, t + 0.8);
  gain.gain.setValueAtTime(0.3, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t); osc.stop(t + 1);
}

/* ================================================================
 * Gate drawing
 * One SVG holds the console: the gate on the left, a column of seven
 * address boxes on the right, and red signal wires joining each chevron
 * to its box.
 * ================================================================ */
const SVG_NS = 'http://www.w3.org/2000/svg';
const CX = 170, CY = 175;          // gate centre inside the 480x350 viewBox
const GLYPH_COUNT = 39;
const CHEVRON_COUNT = 9;
// Chevrons in the order they lock (index into the 9 chevrons, 0 = top, clockwise).
// The two bottom chevrons (4 and 5) stay dark for a 7-symbol address.
const LOCK_ORDER = [1, 2, 3, 6, 7, 8, 0];
const BOX = { x: 414, y0: 12, step: 47, w: 56, h: 40 };

const gate = document.getElementById('gate');
let glyphTrack, chevrons = [], wires = [], boxes = [], boxGlyphs = [];

function el(name, attrs = {}, parent) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.appendChild(node);
  return node;
}

// Small deterministic random generator so glyphs look the same every load.
function rng(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

// Original abstract glyphs: a few connected strokes + an optional dot.
function glyphPath(index) {
  const r = rng(index * 7919 + 17);
  const pts = [];
  const n = 3 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) pts.push([(r() - 0.5) * 12, (r() - 0.5) * 14]);
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (const [x, y] of pts.slice(1)) d += ` L${x.toFixed(1)} ${y.toFixed(1)}`;
  if (r() > 0.5) {
    const [x, y] = [(r() - 0.5) * 10, (r() - 0.5) * 10];
    d += ` M${(x - 1.5).toFixed(1)} ${y.toFixed(1)} a1.5 1.5 0 1 0 3 0 a1.5 1.5 0 1 0 -3 0`;
  }
  return d;
}

const polar = (deg, r) => {
  const a = (deg * Math.PI) / 180;
  return [CX + r * Math.sin(a), CY - r * Math.cos(a)];
};

// Route a wire from chevron k to address box i, using right angles like a schematic.
function wirePoints(k, i) {
  const deg = (360 / CHEVRON_COUNT) * k;
  const tip = polar(deg, 149);
  const stub = polar(deg, 160);
  const laneX = 352 + i * 7;
  const boxY = BOX.y0 + i * BOX.step + BOX.h / 2;
  const pts = [tip, stub];
  if (k === 0) {
    pts.push([laneX, stub[1]]);
  } else if (k >= 6) {
    // left side: go around the top or bottom of the gate
    const edgeY = { 6: 344, 7: 4, 8: 10 }[k];
    pts.push([stub[0], edgeY], [laneX, edgeY]);
  } else {
    pts.push([laneX, stub[1]]);
  }
  pts.push([laneX, boxY], [BOX.x, boxY]);
  return pts.map(p => p.map(n => n.toFixed(1)).join(',')).join(' ');
}

function drawGate() {
  gate.replaceChildren();
  const defs = el('defs', {}, gate);
  const grad = el('radialGradient', { id: 'horizon-grad' }, defs);
  el('stop', { offset: '0%', 'stop-color': '#e6f7ff' }, grad);
  el('stop', { offset: '35%', 'stop-color': '#59c3ff' }, grad);
  el('stop', { offset: '80%', 'stop-color': '#1f5fbf' }, grad);
  el('stop', { offset: '100%', 'stop-color': '#0a2a6a' }, grad);

  // signal wires sit underneath everything else
  wires = LOCK_ORDER.map((k, i) => el('polyline', { class: 'wire', points: wirePoints(k, i) }, gate));

  // gate body
  el('circle', { class: 'ring-fill', cx: CX, cy: CY, r: 140 }, gate);
  el('circle', { class: 'ring', cx: CX, cy: CY, r: 140 }, gate);
  el('circle', { class: 'ring dim', cx: CX, cy: CY, r: 145 }, gate);

  glyphTrack = el('g', { class: 'glyph-track' }, gate);
  glyphTrack.style.transformOrigin = `${CX}px ${CY}px`;
  el('circle', { class: 'ring dim', cx: CX, cy: CY, r: 134 }, glyphTrack);
  el('circle', { class: 'ring dim', cx: CX, cy: CY, r: 108 }, glyphTrack);
  for (let i = 0; i < GLYPH_COUNT; i++) {
    const angle = (360 / GLYPH_COUNT) * i;
    const half = 180 / GLYPH_COUNT;
    const [x1, y1] = polar(angle + half, 108);
    const [x2, y2] = polar(angle + half, 134);
    el('line', { class: 'tick', x1, y1, x2, y2 }, glyphTrack);
    const g = el('g', { transform: `rotate(${angle} ${CX} ${CY}) translate(${CX} ${CY - 121})` }, glyphTrack);
    el('path', { class: 'glyph', d: glyphPath(i) }, g);
  }

  el('circle', { class: 'ring', cx: CX, cy: CY, r: 103 }, gate);
  el('circle', { cx: CX, cy: CY, r: 100, fill: '#020814' }, gate);
  el('circle', { class: 'horizon', cx: CX, cy: CY, r: 100 }, gate);
  el('circle', { class: 'core', cx: CX, cy: CY, r: 5 }, gate);

  chevrons = [];
  for (let i = 0; i < CHEVRON_COUNT; i++) {
    const g = el('g', { transform: `rotate(${(360 / CHEVRON_COUNT) * i} ${CX} ${CY})` }, gate);
    chevrons.push(el('path', {
      class: 'chevron',
      d: `M${CX - 12} ${CY - 150} L${CX + 12} ${CY - 150} L${CX + 4} ${CY - 131} L${CX - 4} ${CY - 131} Z`,
    }, g));
  }

  // address boxes
  boxes = []; boxGlyphs = [];
  for (let i = 0; i < 7; i++) {
    const y = BOX.y0 + i * BOX.step;
    boxes.push(el('rect', { class: 'box', x: BOX.x, y, width: BOX.w, height: BOX.h }, gate));
    const num = el('text', { class: 'box-num', x: BOX.x + 3, y: y + 9 }, gate);
    num.textContent = i + 1;
    boxGlyphs.push(el('path', {
      class: 'box-glyph',
      transform: `translate(${BOX.x + BOX.w / 2} ${y + BOX.h / 2 + 2}) scale(1.6)`,
    }, gate));
  }

  el('text', { id: 'timer-display', class: 'timer-text', x: CX, y: CY - 4 }, gate);
  el('text', { id: 'gate-status', class: 'status-text', x: CX, y: CY + 30 }, gate);
}
drawGate();

let trackRotation = 0;
function rotateToGlyph(index, clockwise) {
  // Bring glyph `index` to the top, spinning in the given direction.
  const target = -(360 / GLYPH_COUNT) * index;
  let delta = ((target - trackRotation) % 360 + 360) % 360; // 0..360 clockwise
  if (!clockwise) delta -= 360;
  if (Math.abs(delta) < 60) delta += clockwise ? 360 : -360; // always a satisfying spin
  trackRotation += delta;
  glyphTrack.style.transform = `rotate(${trackRotation}deg)`;
}

function lockSymbol(i, glyphIndex) {
  chevrons[LOCK_ORDER[i]].classList.add('locked');
  wires[i].classList.add('locked');
  boxes[i].classList.add('locked');
  boxGlyphs[i].setAttribute('d', glyphPath(glyphIndex));
}

function resetGate() {
  [...chevrons, ...wires, ...boxes].forEach(n => n.classList.remove('locked'));
  boxGlyphs.forEach(p => p.removeAttribute('d'));
  gate.classList.remove('open', 'kawoosh', 'dialling');
}

function showGateOpen(address) {
  address.forEach((g, i) => lockSymbol(i, g));
  gate.classList.remove('dialling');
  gate.classList.add('open');
}

// Every mission gets its own stable 7-symbol gate address.
function addressFor(seedText) {
  let h = 2166136261;
  for (const ch of seedText) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const r = rng(h);
  const pool = [...Array(GLYPH_COUNT).keys()];
  const addr = [];
  while (addr.length < 7) addr.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
  return addr;
}

// Numeric readout of an address, e.g. "120734 · 18290511".
function lockCode(address) {
  const digits = address.map(n => String(n + 1).padStart(2, '0')).join('');
  return `${digits.slice(0, 6)} · ${digits.slice(6)}`;
}

/* ================================================================
 * Console readouts (decorative telemetry + status)
 * ================================================================ */
const telemetryEl = document.getElementById('telemetry');
const sysStatusEl = document.getElementById('sys-status');
const telemetryLines = [];
const randLine = () => Array.from({ length: 3 }, () =>
  Math.floor(Math.random() * 0xffff).toString(2).padStart(16, '0').slice(0, 7)).join(' ');
for (let i = 0; i < 22; i++) telemetryLines.push(randLine());

function renderTelemetry() {
  telemetryLines.shift();
  telemetryLines.push(randLine());
  telemetryEl.textContent = telemetryLines.join('\n');
}

function renderSysStatus(mode) {
  const rows = [
    ['Power', '98.2%', ''],
    ['Generator', 'Nominal', ''],
    ['Iris', mode === 'open' || mode === 'overtime' ? 'Open' : 'Closed', mode === 'idle' ? '' : 'warn'],
    ['Wormhole', { idle: 'Idle', dialling: 'Dialling', open: 'Active', overtime: 'Overtime' }[mode], mode === 'idle' ? '' : 'warn'],
  ];
  sysStatusEl.replaceChildren(...rows.map(([k, v, cls]) => {
    const li = document.createElement('li');
    const b = document.createElement('b');
    b.textContent = v;
    if (cls) b.className = cls;
    li.append(k, b);
    return li;
  }));
}
renderTelemetry();
renderSysStatus('idle');
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setInterval(renderTelemetry, 600);

/* ================================================================
 * Dialling & timer
 * ================================================================ */
const $ = id => document.getElementById(id);
const timerDisplay = $('timer-display');
const gateStatus = $('gate-status');
const dialBtn = $('dial-btn');
const closeBtn = $('close-btn');
const abortBtn = $('abort-btn');
const dialMission = $('dial-mission');
const dialMinutes = $('dial-minutes');

let dialling = false;
let tickHandle = null;
const sleep = ms => new Promise(res => setTimeout(res, ms));
const fmt = ms => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

async function dial() {
  if (dialling || state.active || state.study.active) return;
  const minutes = Math.min(180, Math.max(1, parseInt(dialMinutes.value, 10) || 38));
  state.settings.minutes = minutes;
  const missionId = dialMission.value || null;
  const mission = state.missions.find(m => m.id === missionId);
  const address = addressFor(mission ? mission.id : 'free-' + Date.now());

  dialling = true;
  dialBtn.disabled = true;
  dialMission.disabled = dialMinutes.disabled = true;
  audio(); // unlock audio on this user gesture
  setDestination(mission, address, 0);
  await runDialSequence(address);

  state.active = { missionId, start: Date.now(), durationMs: minutes * 60000, address };
  save();
  dialling = false;
  startTicking();
}

// Spin the gate and lock seven chevrons for `address`, ending with the kawoosh.
// Shared by focus missions and Archive study missions.
async function runDialSequence(address) {
  resetGate();
  gate.classList.add('dialling');
  renderSysStatus('dialling');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (let i = 0; i < 7; i++) {
    gateStatus.textContent = `Chevron ${i + 1} encoded`;
    rotateToGlyph(address[i], i % 2 === 0);
    await sleep(reduced ? 150 : 1200);
    lockSymbol(i, address[i]);
    $('lock-count').textContent = `#${i + 1}`;
    playChevronLock();
    await sleep(reduced ? 100 : 350);
  }
  gateStatus.textContent = 'Chevron 7 locked';
  playKawoosh();
  gate.classList.add('kawoosh');
  await sleep(reduced ? 100 : 900);
  gate.classList.remove('kawoosh');
}

function setDestination(mission, address, locked) {
  $('dest-label').textContent = `Destination: ${mission ? mission.name : 'Free focus'}`;
  $('lock-count').textContent = `#${locked}`;
  $('lock-code').textContent = address ? lockCode(address) : '000000 · 00000000';
}

const truncate = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

function startTicking() {
  showGateOpen(state.active.address);
  renderSysStatus('open');
  dialBtn.hidden = true;
  closeBtn.hidden = false;
  abortBtn.hidden = false;
  dialMission.disabled = dialMinutes.disabled = true;
  const m = state.missions.find(x => x.id === state.active.missionId);
  setDestination(m, state.active.address, 7);
  gateStatus.textContent = m ? truncate(`Off-world · ${m.name}`, 28) : 'Wormhole established';
  clearInterval(tickHandle);
  tick();
  tickHandle = setInterval(tick, 250);
  startChronometer();
}

const fmtOver = ms => {
  const s = Math.floor(ms / 1000);
  return `+${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

// The wormhole stays open until the user closes it. Past the set time it shows overtime in red.
function tick() {
  const a = state.active;
  if (!a) return;
  const left = a.start + a.durationMs - Date.now();
  const over = left < 0;
  const text = over ? fmtOver(-left) : fmt(left);
  timerDisplay.textContent = text;
  document.title = `${text} · Mission Control`;
  gate.classList.toggle('overtime', over);
  if (over) {
    gateStatus.textContent = 'Time elapsed · close wormhole';
    renderSysStatus('overtime');
    if (!a.alerted) {
      a.alerted = true;
      save();
      playAlarm();
    }
  }
}

// End the session. The report panel opens next; the pending session is saved first
// so nothing is lost if the app is closed before the report is filed.
function closeWormhole({ aborted = false } = {}) {
  if (!state.active) return;
  clearInterval(tickHandle);
  const active = state.active;
  const mission = state.missions.find(m => m.id === active.missionId);
  const end = Date.now();
  state.pending = {
    missionId: mission?.id ?? null,
    missionName: mission?.name ?? 'Free focus',
    team: mission?.team ?? '',
    priority: mission?.priority ?? 'routine',
    start: active.start,
    ts: end,
    seconds: Math.round((end - active.start) / 1000),
    plannedMin: Math.round(active.durationMs / 60000),
    address: active.address,
    aborted,
  };
  state.active = null;
  save();
  playShutdown();
  setGateIdle();
  renderChronometer();
  setChronoFull(false);
  openReport({ draft: state.pending });
}

// Put the gate and the dial controls back to idle.
function setGateIdle() {
  resetGate();
  gate.classList.remove('overtime');
  renderSysStatus('idle');
  setDestination(null, null, 0);
  $('dest-label').textContent = 'Destination: —';
  dialBtn.hidden = false;
  dialBtn.disabled = false;
  closeBtn.hidden = abortBtn.hidden = true;
  dialMission.disabled = dialMinutes.disabled = false;
  gateStatus.textContent = 'Gate idle';
  timerDisplay.textContent = fmt(state.settings.minutes * 60000);
  document.title = 'SGC Mission Control';
}

/* ================================================================
 * Active gate chronometer: counts up from when the wormhole opened
 * ================================================================ */
const chronoEl = document.getElementById('chrono');
const chronoSvg = document.getElementById('chrono-svg');
const chrono = {};
let chronoRaf = null;
let wakeLock = null;

function drawChronometer() {
  const svg = chronoSvg;
  const defs = el('defs', {}, svg);
  const pat = el('pattern', { id: 'chrono-hatch', width: 6, height: 10, patternUnits: 'userSpaceOnUse' }, defs);
  el('rect', { width: 6, height: 10, fill: '#020c09' }, pat);
  el('rect', { x: 1, width: 2.5, height: 10, fill: '#5c5a3c' }, pat);

  // outer frame with chamfered corners and two raised tabs on top
  el('path', { class: 'frame', d: 'M28 20 H196 L206 10 H294 V20 H306 V10 H404 L414 20 H572 L590 38 V300 L572 318 H28 L10 300 V38 Z' }, svg);
  el('path', { class: 'tab', d: 'M206 10 H294 V24 H214 Z' }, svg);
  el('path', { class: 'tab', d: 'M306 10 H404 L396 24 H306 Z' }, svg);
  // top hatch strip with end brackets
  el('rect', { class: 'hatch', x: 150, y: 32, width: 300, height: 10 }, svg);
  el('path', { class: 'frame-thin', d: 'M146 30 V44 M454 30 V44' }, svg);
  // title box
  el('rect', { class: 'title-box', x: 30, y: 50, width: 540, height: 26 }, svg);
  chrono.title = el('text', { class: 'title', x: 42, y: 68 }, svg);
  chrono.title.textContent = 'SGC ACTIVE GATE CHRONOMETER';
  // upper bevel with hatch
  el('path', { class: 'bevel', d: 'M20 112 L50 86 H550 L580 112' }, svg);
  el('rect', { class: 'hatch', x: 70, y: 93, width: 460, height: 9 }, svg);
  el('line', { class: 'beam', x1: 20, y1: 116, x2: 580, y2: 116 }, svg);
  // digits
  chrono.digits = el('text', { class: 'digits', x: 300, y: 172 }, svg);
  // lower bevel
  el('line', { class: 'beam', x1: 20, y1: 228, x2: 580, y2: 228 }, svg);
  el('path', { class: 'bevel', d: 'M20 232 L50 270 H550 L580 232' }, svg);
  el('rect', { class: 'hatch', x: 150, y: 236, width: 300, height: 6 }, svg);
  // hours / days fields
  el('text', { class: 'field-label', x: 200, y: 256 }, svg).textContent = 'HOURS:';
  el('rect', { class: 'field', x: 206, y: 247, width: 90, height: 18 }, svg);
  chrono.hours = el('text', { class: 'field-val', x: 251, y: 256 }, svg);
  el('text', { class: 'field-label', x: 382, y: 256 }, svg).textContent = 'DAYS:';
  el('rect', { class: 'field', x: 388, y: 247, width: 90, height: 18 }, svg);
  chrono.days = el('text', { class: 'field-val', x: 433, y: 256 }, svg);
  // footer: status text, comb, mode box
  chrono.status1 = el('text', { class: 'small', x: 30, y: 290 }, svg);
  chrono.status2 = el('text', { class: 'small', x: 30, y: 301 }, svg);
  for (let i = 0; i < 26; i++) el('line', { class: 'comb', x1: 232 + i * 5.4, y1: 292, x2: 232 + i * 5.4, y2: 312 }, svg);
  el('path', { class: 'frame-thin', d: 'M222 318 V286 H378 V318' }, svg);
  el('rect', { class: 'mode-box', x: 420, y: 284, width: 150, height: 24 }, svg);
  chrono.mode = el('text', { class: 'mode', x: 495, y: 296 }, svg);
}

const pad = (n, w = 2) => String(n).padStart(w, '0');

function renderChronometer() {
  const a = state.active;
  const ms = a ? Math.max(0, Date.now() - a.start) : 0;
  const cs = Math.floor(ms / 10) % 100;
  const sec = Math.floor(ms / 1000);
  chrono.digits.textContent = `${pad(Math.floor(sec / 3600) % 24)}:${pad(Math.floor(sec / 60) % 60)}:${pad(sec % 60)}.${pad(cs)}`;
  chrono.hours.textContent = Math.floor(sec / 3600);
  chrono.days.textContent = Math.floor(sec / 86400);
  chronoEl.classList.toggle('idle', !a);
  // Red digits once the wormhole has been open longer than the time that was set.
  chronoEl.classList.toggle('critical', !!a && ms >= a.durationMs);
  chrono.mode.textContent = a ? 'ACTIVE TIMER' : 'STANDBY';
  if (a) {
    const m = state.missions.find(x => x.id === a.missionId);
    chrono.status1.textContent = `DEST: ${truncate((m ? m.name : 'Free focus').toUpperCase(), 30)}`;
    chrono.status2.textContent = `CODE ${lockCode(a.address)}`;
  } else {
    chrono.status1.textContent = 'GATE STATUS: IDLE';
    chrono.status2.textContent = 'NO ACTIVE WORMHOLE';
  }
}

function chronoLoop() {
  renderChronometer();
  chronoRaf = state.active && !document.hidden ? requestAnimationFrame(chronoLoop) : null;
}
function startChronometer() { if (!chronoRaf) chronoLoop(); }

async function setChronoFull(full) {
  chronoEl.classList.toggle('full', full);
  // keep the screen awake while the full-screen chronometer is showing
  try {
    if (full && 'wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
    else if (!full && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* wake lock is optional */ }
}
chronoEl.addEventListener('click', () => setChronoFull(!chronoEl.classList.contains('full')));
chronoEl.addEventListener('keydown', e => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setChronoFull(!chronoEl.classList.contains('full')); }
  if (e.key === 'Escape') setChronoFull(false);
});

/* ================================================================
 * Mission reports: after-action report, failure report, editing
 * ================================================================ */
const reportDialog = $('report-dialog');
let reportCtx = null; // { draft } for a new report, or { report } when editing one

const fmtSecs = sec => (sec < 60 ? `${sec}s` : fmtDuration(Math.round(sec / 60)));
const fmtClock = sec => `${pad(Math.floor(sec / 60))}:${pad(sec % 60)}`;
const reportSeconds = r => r.seconds ?? r.minutes * 60;   // older reports only stored minutes
const overSeconds = r => Math.max(0, reportSeconds(r) - (r.plannedMin ?? Infinity) * 60);
const reportNo = n => `MR-${String(n).padStart(4, '0')}`;

function openReport({ draft, report }) {
  reportCtx = { draft, report };
  const r = report ?? draft;
  const failed = r.aborted;
  const study = r.kind === 'study';
  const editing = !!report;
  const mission = state.missions.find(m => m.id === r.missionId);
  const sec = reportSeconds(r);
  const over = overSeconds(r);

  reportDialog.classList.toggle('notice', !failed);
  $('report-title').textContent = failed ? 'Mission failure report' : study ? 'Archive study report' : 'Mission report';
  $('report-sub').textContent = `${editing && r.no ? reportNo(r.no) : 'New report'} · ${new Date(r.ts).toLocaleString()}`;
  $('report-bar').textContent = failed ? 'Mission aborted · state reason'
    : study ? 'Research notes · study session'
    : over > 0 ? 'After-action report · over time'
    : r.plannedMin && sec < r.plannedMin * 60 ? 'After-action report · closed before time'
    : 'After-action report · session complete';

  const facts = study ? [
    ['Destination', r.missionName],
    ['Cards reviewed', String(r.studied)],
    ['Recall', `${r.right} of ${r.studied} · ${Math.round((r.right / Math.max(1, r.studied)) * 100)}%`],
    ['Time', fmtSecs(sec)],
  ] : [
    ['Destination', r.missionName],
    ['Team', r.team || 'Unassigned'],
    ['Priority', (r.priority || 'routine').toUpperCase()],
    ['Wormhole open', r.plannedMin ? `${fmtClock(sec)} of ${fmtClock(r.plannedMin * 60)} planned` : fmtSecs(sec)],
  ];
  if (over > 0) facts.push(['Overtime', `+${fmtClock(over)}`, 'over']);
  if (r.address) facts.push(['Gate code', lockCode(r.address)]);
  $('report-facts').replaceChildren(...facts.flatMap(([k, v, cls]) => {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v; if (cls) dd.className = cls;
    return [dt, dd];
  }));

  $('reason-field').hidden = !failed;
  $('report-reason').value = r.reason ?? '';
  $('report-text-label').textContent = failed ? 'What happened?' : study ? 'Research notes (optional)' : 'Remarks: what did you get done?';
  $('report-text').value = r.text ?? '';
  $('complete-field').hidden = failed || !mission;
  $('report-complete').checked = !!r.completed;
  $('report-error').hidden = true;
  $('report-delete').hidden = !editing;
  $('report-cancel').hidden = !editing;
  $('report-file').textContent = editing ? 'Save report' : 'File report';
  reportDialog.showModal();
  (failed ? $('report-reason') : $('report-text')).focus();
}

// A new report must be filed: Escape doesn't throw it away. When editing, Escape cancels.
reportDialog.addEventListener('cancel', e => { if (!reportCtx?.report) e.preventDefault(); });
$('report-cancel').addEventListener('click', () => reportDialog.close());

$('report-form').addEventListener('submit', e => {
  const r = reportCtx.report ?? reportCtx.draft;
  const reason = $('report-reason').value;
  if (r.aborted && !reason) {
    e.preventDefault();
    $('report-error').textContent = 'A reason for failure is required.';
    $('report-error').hidden = false;
    $('report-reason').focus();
    return;
  }
  const fields = {
    text: $('report-text').value.trim(),
    reason: r.aborted ? reason : undefined,
    completed: !r.aborted && !$('report-complete').hidden && $('report-complete').checked,
  };
  const mission = state.missions.find(m => m.id === r.missionId);
  if (reportCtx.report) {
    if (mission && fields.completed !== !!r.completed) mission.done = fields.completed ? Date.now() : null;
    Object.assign(r, fields);
  } else {
    const minutes = Math.round(r.seconds / 60);
    const report = {
      id: uid(), no: state.nextReportNo++, ...r, minutes,
      overMin: Math.round(overSeconds(r) / 60), ...fields,
    };
    state.reports.unshift(report);
    state.pending = null;
    if (mission) {
      mission.focusMin += minutes;
      if (!r.aborted) mission.sessions += 1;
      if (fields.completed) mission.done = Date.now();
    }
  }
  reportCtx = null;
  save();
  renderAll();
});

$('report-delete').addEventListener('click', async () => {
  const r = reportCtx.report;
  const ok = await sysAlert({
    title: 'Delete report',
    sub: `${r.no ? reportNo(r.no) : 'Report'} · ${r.missionName}`,
    bar: 'Record destruction authorisation',
    meta: `Filed ${new Date(r.ts).toLocaleString()}\nRecord number ${errorNumber()}`,
    message: 'This report will be permanently removed and its time and points taken off your service record.',
    ok: 'Delete',
    cancel: 'Keep report',
  });
  if (!ok) return;
  state.reports = state.reports.filter(x => x !== r);
  const mission = state.missions.find(m => m.id === r.missionId);
  if (mission) {
    mission.focusMin = Math.max(0, mission.focusMin - r.minutes);
    if (!r.aborted) mission.sessions = Math.max(0, mission.sessions - 1);
  }
  reportCtx = null;
  save();
  reportDialog.close();
  renderAll();
});

/* ================================================================
 * System alert panel (in-world replacement for alert() / confirm())
 * ================================================================ */
const alertDialog = document.getElementById('alert-dialog');
const errorNumber = () => String(10000 + Math.floor(Math.random() * 90000));

/**
 * Show an alert panel. Resolves true when acknowledged, false when cancelled.
 * opts: { title, sub, bar, meta, message, ok, cancel, tone: 'error' | 'notice' }
 * cancel: omit for a single-button alert.
 */
function sysAlert(opts) {
  const o = { tone: 'error', bar: 'Full system diagnostic report', ok: 'Acknowledge', ...opts };
  alertDialog.classList.toggle('notice', o.tone === 'notice');
  document.getElementById('alert-title').textContent = o.title;
  document.getElementById('alert-sub').textContent = o.sub ?? '';
  document.getElementById('alert-bar-text').textContent = o.bar;
  document.getElementById('alert-meta').textContent = o.meta ?? '';
  document.getElementById('alert-meta').hidden = !o.meta;
  document.getElementById('alert-msg').textContent = o.message;
  document.getElementById('alert-ok').textContent = o.ok;
  const cancelBtn = document.getElementById('alert-cancel');
  cancelBtn.textContent = o.cancel ?? '';
  cancelBtn.hidden = !o.cancel;
  alertDialog.returnValue = '';
  return new Promise(resolve => {
    alertDialog.addEventListener('close', () => resolve(alertDialog.returnValue === 'ok'), { once: true });
    alertDialog.showModal();
    document.getElementById(o.cancel ? 'alert-cancel' : 'alert-ok').focus();
  });
}

/* ================================================================
 * Missions
 * ================================================================ */
$('mission-form').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('mission-name').value.trim();
  if (!name) return;
  state.missions.unshift({
    id: uid(),
    name,
    brief: $('mission-brief').value.trim(),
    priority: $('mission-priority').value,
    team: $('mission-team').value.trim(),
    created: Date.now(),
    done: null,
    sessions: 0,
    focusMin: 0,
  });
  save();
  e.target.reset();
  renderAll();
});

function missionItem(m) {
  const li = document.createElement('li');
  li.className = m.priority;
  const head = document.createElement('div');
  head.className = 'item-head';
  const left = document.createElement('div');
  const title = document.createElement('div');
  title.className = 'item-title';
  title.textContent = m.name;
  const meta = document.createElement('div');
  meta.className = 'item-meta';
  meta.textContent = [m.priority.toUpperCase(), m.team, `${m.sessions} sessions`, `${m.focusMin} min`]
    .filter(Boolean).join(' · ');
  left.append(title, meta);

  const actions = document.createElement('div');
  actions.className = 'item-actions';
  const btn = (label, fn, cls) => {
    const b = document.createElement('button');
    b.textContent = label;
    if (cls) b.className = cls;
    b.addEventListener('click', fn);
    actions.appendChild(b);
  };
  if (!m.done) {
    btn('Dial', () => {
      dialMission.value = m.id;
      showView('dial');
    });
    btn('✓', () => { m.done = Date.now(); save(); renderAll(); });
  } else {
    btn('Reopen', () => { m.done = null; save(); renderAll(); });
  }
  btn('✕', async () => {
    const ok = await sysAlert({
      title: 'Scrub mission',
      sub: `Mission file: ${m.name}`,
      bar: 'Command authorisation required',
      meta: `Clearance check: passed\nRecord number ${errorNumber()}`,
      message: 'This mission and its briefing will be permanently removed from the active roster. Filed mission reports are kept.',
      ok: 'Scrub',
      cancel: 'Stand down',
    });
    if (ok) {
      state.missions = state.missions.filter(x => x !== m);
      save(); renderAll();
    }
  }, 'danger');
  head.append(left, actions);
  li.appendChild(head);
  if (m.brief) {
    const p = document.createElement('p');
    p.className = 'item-brief';
    p.textContent = m.brief;
    li.appendChild(p);
  }
  return li;
}

/* ================================================================
 * Rendering
 * ================================================================ */
const PRIORITY_ORDER = { critical: 0, priority: 1, routine: 2 };

function renderMissions() {
  const active = state.missions.filter(m => !m.done)
    .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || b.created - a.created);
  const done = state.missions.filter(m => m.done).sort((a, b) => b.done - a.done);
  $('mission-list').replaceChildren(...active.map(missionItem));
  $('done-list').replaceChildren(...done.map(missionItem));
  $('done-count').textContent = done.length;
  if (!active.length) {
    const li = document.createElement('li');
    li.className = 'muted';
    li.textContent = 'No active missions. Add one above.';
    $('mission-list').appendChild(li);
  }

  const current = dialMission.value;
  const opts = [new Option('Free focus (no mission)', '')];
  active.forEach(m => opts.push(new Option(m.name, m.id)));
  dialMission.replaceChildren(...opts);
  if (active.some(m => m.id === current)) dialMission.value = current;
  if (state.active) dialMission.value = state.active.missionId ?? '';

  const byPri = p => active.filter(m => m.priority === p).length;
  fillStats('roster-stats', [
    ['Critical', byPri('critical'), byPri('critical') ? 'crit' : ''],
    ['Priority', byPri('priority'), byPri('priority') ? 'warn' : ''],
    ['Routine', byPri('routine')],
    ['Active', active.length],
    ['Accomplished', done.length],
  ]);
  const teams = {};
  active.forEach(m => { const t = m.team || 'Unassigned'; teams[t] = (teams[t] || 0) + 1; });
  const teamRows = Object.entries(teams).sort((a, b) => b[1] - a[1]).slice(0, 6);
  fillStats('team-stats', teamRows.length ? teamRows : [['No teams', '—']]);
  $('roster-priority').textContent = byPri('critical') ? 'Critical' : byPri('priority') ? 'Priority' : 'Routine';
}

// Fill a <dl class="stats"> with [label, value, className?] rows.
function fillStats(id, rows) {
  $(id).replaceChildren(...rows.flatMap(([k, v, cls]) => {
    const dt = document.createElement('dt');
    dt.textContent = k;
    dt.title = k;
    const dd = document.createElement('dd');
    dd.textContent = v;
    if (cls) dd.className = cls;
    return [dt, dd];
  }));
}

const dayKey = d => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
const fmtDuration = min => (min >= 60 ? `${Math.floor(min / 60)}h ${min % 60}m` : `${min}m`);

// Minutes and sessions per local day, plus current and longest streak (days with any focus).
function focusDays() {
  const perDay = new Map();
  for (const r of state.reports) {
    const k = dayKey(new Date(r.ts));
    const d = perDay.get(k) ?? { minutes: 0, sessions: 0 };
    d.minutes += r.minutes;
    if (!r.aborted) d.sessions += 1;
    perDay.set(k, d);
  }
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const shift = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

  const last14 = [];
  for (let i = 13; i >= 0; i--) {
    const date = shift(today, -i);
    last14.push({ date, ...(perDay.get(dayKey(date)) ?? { minutes: 0, sessions: 0 }) });
  }

  // current streak counts back from today (or yesterday, if nothing yet today)
  let streak = 0;
  let cursor = perDay.has(dayKey(today)) ? today : shift(today, -1);
  while (perDay.has(dayKey(cursor))) { streak++; cursor = shift(cursor, -1); }

  let longest = 0;
  const keys = new Set(perDay.keys());
  for (const r of state.reports) {
    const start = new Date(r.ts); start.setHours(0, 0, 0, 0);
    if (keys.has(dayKey(shift(start, -1)))) continue; // not the first day of a run
    let n = 0, c = start;
    while (keys.has(dayKey(c))) { n++; c = shift(c, 1); }
    longest = Math.max(longest, n);
  }
  return { last14, streak, longest, perDay };
}

function renderReports() {
  const list = $('report-list');
  const totalMin = state.reports.reduce((s, r) => s + r.minutes, 0);
  $('report-summary').textContent = `${state.reports.length} reports filed · ${fmtDuration(totalMin)} off-world`;

  const { last14, streak, longest } = focusDays();
  const sessions = state.reports.filter(r => !r.aborted);
  const best = Math.max(0, ...last14.map(d => d.minutes));
  fillStats('stability-stats', [
    ['Streak', `${streak} d`, streak ? 'warn' : ''],
    ['Longest', `${longest} d`],
    ['Active days', `${last14.filter(d => d.minutes).length}/14`],
  ]);
  fillStats('strength-stats', [
    ['Total', fmtDuration(totalMin)],
    ['Sessions', sessions.length],
    ['Average', sessions.length ? fmtDuration(Math.round(sessions.reduce((a, r) => a + r.minutes, 0) / sessions.length)) : '—'],
    ['Best day', fmtDuration(best)],
  ]);
  renderFocusChart(last14);

  list.replaceChildren(...state.reports.slice(0, 200).map(r => {
    const li = document.createElement('li');
    li.className = 'report-item' + (r.aborted ? ' failed' : '');
    li.tabIndex = 0;
    li.setAttribute('role', 'button');
    const title = document.createElement('div');
    title.className = 'item-title';
    title.textContent = r.missionName;
    if (r.aborted || r.completed || r.kind === 'study') {
      const tag = document.createElement('span');
      tag.className = r.aborted ? 'item-tag' : '';
      tag.textContent = r.aborted ? ` — aborted${r.reason ? `: ${r.reason}` : ''}`
        : r.kind === 'study' ? ` — study: ${r.right}/${r.studied} recalled` : ' — accomplished';
      title.appendChild(tag);
    }
    const meta = document.createElement('div');
    meta.className = 'item-meta';
    const over = overSeconds(r);
    meta.textContent = [r.no ? reportNo(r.no) : null, new Date(r.ts).toLocaleString(), fmtSecs(reportSeconds(r)),
      over >= 60 ? `${Math.round(over / 60)} min over` : null].filter(Boolean).join(' · ');
    li.append(title, meta);
    if (r.text) {
      const p = document.createElement('p');
      p.className = 'item-brief';
      p.textContent = r.text;
      li.appendChild(p);
    }
    const open = () => openReport({ report: r });
    li.addEventListener('click', open);
    li.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    return li;
  }));
}


/* ================================================================
 * Focus chart: minutes per day for the last 14 days (single series)
 * ================================================================ */
const CHART = { w: 600, h: 230, left: 40, right: 10, top: 14, bottom: 34 };

function niceMax(v) {
  for (const step of [30, 60, 90, 120, 180, 240, 360, 480, 600, 900]) if (v <= step) return step;
  return Math.ceil(v / 300) * 300;
}

function renderFocusChart(days) {
  const svg = $('focus-chart');
  const desc = $('focus-chart-desc');
  svg.replaceChildren(desc);
  const { w, h, left, right, top, bottom } = CHART;
  const target = state.settings.minutes;
  const max = niceMax(Math.max(target, ...days.map(d => d.minutes)));
  const plotH = h - top - bottom;
  const y = v => top + plotH - (v / max) * plotH;
  const band = (w - left - right) / days.length;

  // recessive grid + y ticks
  for (let i = 0; i <= 4; i++) {
    const v = (max / 4) * i;
    el('line', { class: i ? 'grid' : 'axis', x1: left, x2: w - right, y1: y(v), y2: y(v) }, svg);
    el('text', { class: 'ytick', x: left - 6, y: y(v) }, svg).textContent = Math.round(v);
  }

  const todayKey = dayKey(new Date());
  const tip = $('chart-tip');
  const cols = days.map((d, i) => {
    const g = el('g', { class: 'col' }, svg);
    const x0 = left + i * band;
    const bw = Math.min(26, band * 0.6);
    const bx = x0 + (band - bw) / 2;
    if (d.minutes > 0) {
      // bar with 4px rounded top, square on the baseline
      const yt = y(d.minutes), yb = y(0), r = Math.min(4, (yb - yt) / 2, bw / 2);
      el('path', { class: 'bar', d: `M${bx} ${yb} V${yt + r} Q${bx} ${yt} ${bx + r} ${yt} H${bx + bw - r} Q${bx + bw} ${yt} ${bx + bw} ${yt + r} V${yb} Z` }, g);
    }
    el('rect', { class: 'xbox', x: x0 + 2, y: h - bottom + 8, width: band - 4, height: 18 }, g);
    const label = el('text', { class: 'xtick' + (dayKey(d.date) === todayKey ? ' today' : ''), x: x0 + band / 2, y: h - bottom + 17 }, g);
    label.textContent = d.date.getDate();
    el('rect', { class: 'hit', x: x0, y: top, width: band, height: h - top }, g);
    const text = `${d.date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} · ${d.minutes} min · ${d.sessions} session${d.sessions === 1 ? '' : 's'}`;
    const show = () => {
      cols.forEach(c => c.classList.remove('active'));
      g.classList.add('active');
      const rect = svg.getBoundingClientRect();
      const scale = rect.width / w;
      tip.textContent = text;
      tip.hidden = false;
      tip.style.left = `${Math.min(Math.max((x0 + band / 2) * scale, 80), rect.width - 80)}px`;
      tip.style.top = `${(d.minutes ? y(d.minutes) : y(0)) * scale - 6}px`;
    };
    g.addEventListener('pointerenter', show);
    g.addEventListener('click', show);
    g.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { tip.hidden = true; g.classList.remove('active'); } });
    return g;
  });
  tip.hidden = true;

  // target line: one full session per day
  el('line', { class: 'target', x1: left, x2: w - right, y1: y(target), y2: y(target) }, svg);
  el('text', { class: 'target-label', x: w - right - 2, y: y(target) - 5 }, svg).textContent = `Target ${target} min`;

  desc.textContent = `Bar chart of focus minutes per day for the last 14 days. Total ${days.reduce((a, d) => a + d.minutes, 0)} minutes.`;
  const table = $('focus-table');
  const head = document.createElement('tr');
  ['Date', 'Minutes', 'Sessions'].forEach(t => { const th = document.createElement('th'); th.textContent = t; head.appendChild(th); });
  table.replaceChildren(head, ...days.map(d => {
    const tr = document.createElement('tr');
    [d.date.toLocaleDateString(), d.minutes, d.sessions].forEach(v => { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); });
    return tr;
  }));
}

function renderRank() {
  const pts = points();
  const info = rankInfo(pts);
  $('rank-name').textContent = info.name;
  $('rank-points').textContent = pts;
  $('rank-big').textContent = info.name;
  $('clearance').textContent = RANKS.findIndex(r => r[0] === info.name) + 1;
  const total = state.reports.reduce((a, r) => a + r.minutes, 0);
  fillStats('service-stats', [
    ['Accomplished', state.missions.filter(m => m.done).length],
    ['Sessions', state.reports.filter(r => !r.aborted).length],
    ['Overtime', fmtDuration(state.reports.reduce((a, r) => a + (r.overMin || 0), 0))],
    ['Off-world', fmtDuration(total)],
    ['Points', pts],
  ]);
  if (info.next) {
    const pct = ((pts - info.floor) / (info.next.at - info.floor)) * 100;
    $('rank-progress').style.width = `${pct}%`;
    $('rank-next').textContent = `${info.next.at - pts} pts to ${info.next.name}`;
  } else {
    $('rank-progress').style.width = '100%';
    $('rank-next').textContent = 'Highest rank achieved. The galaxy thanks you.';
  }
}

function renderAll() {
  renderMissions();
  renderReports();
  renderRank();
  if (typeof renderArchive === 'function') renderArchive(); // archive.js loads after this file
}

/* ================================================================
 * Navigation, settings, import/export
 * ================================================================ */
function showView(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === `view-${name}`));
  document.querySelectorAll('.tabbar button').forEach(b => b.classList.toggle('active', b.dataset.view === name));
  window.scrollTo(0, 0);
}
document.querySelectorAll('.tabbar button').forEach(b => b.addEventListener('click', () => showView(b.dataset.view)));

dialBtn.addEventListener('click', dial);
closeBtn.addEventListener('click', () => closeWormhole());
abortBtn.addEventListener('click', async () => {
  const ok = await sysAlert({
    title: 'Abort mission',
    sub: 'Manual wormhole disengage requested',
    bar: 'Off-world team status: mission failed',
    meta: `Wormhole open: ${fmtClock(Math.round((Date.now() - state.active.start) / 1000))}\nEvent number ${errorNumber()}`,
    message: 'Aborting ends this session as a failed mission. You will be asked to report why. Failed missions earn no points.',
    ok: 'Abort mission',
    cancel: 'Hold position',
  });
  if (ok && state.active) closeWormhole({ aborted: true });
});

const soundToggle = $('sound-toggle');
soundToggle.checked = state.settings.sound;
soundToggle.addEventListener('change', () => { state.settings.sound = soundToggle.checked; save(); });

dialMinutes.value = state.settings.minutes;
dialMinutes.addEventListener('change', () => {
  if (!state.active) timerDisplay.textContent = fmt((parseInt(dialMinutes.value, 10) || 38) * 60000);
});

$('export-btn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({ ...state, active: null }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `mission-control-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});

$('import-input').addEventListener('change', async e => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.missions) || !Array.isArray(data.reports)) throw new Error('Not a Mission Control export');
    const ok = await sysAlert({
      title: 'Data transfer',
      sub: `Source: ${file.name}`,
      bar: 'Archive overwrite pending',
      meta: `${data.missions.length} missions · ${data.reports.length} reports\nTransfer number ${errorNumber()}`,
      message: 'All missions, reports and archive progress on this device will be replaced with the contents of this file.',
      ok: 'Overwrite',
      cancel: 'Abort transfer',
    });
    if (!ok) return;
    const base = defaultState();
    state = {
      ...base, ...data, active: state.active, pending: state.pending,
      settings: { ...base.settings, ...data.settings },
      study: { ...base.study, ...data.study, active: state.study.active },
    };
    save();
    renderAll();
    await sysAlert({
      tone: 'notice',
      title: 'Transfer complete',
      sub: 'Archive synchronised',
      bar: 'All systems nominal',
      message: 'Mission data has been loaded onto this device.',
    });
  } catch (err) {
    await sysAlert({
      title: 'System error',
      sub: 'System error location: data archive',
      meta: `Error number ${errorNumber()}`,
      message: `The archive reported a non-response error (${err.message}). Check the file is a Mission Control export and retry.`,
    });
  } finally {
    e.target.value = '';
  }
});

// Keep the timer accurate when the phone wakes or the tab becomes visible again.
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) return;
  tick();
  startChronometer();
  // the browser drops the wake lock when the page is hidden; take it again
  if (chronoEl.classList.contains('full') && 'wakeLock' in navigator) {
    try { wakeLock = await navigator.wakeLock.request('screen'); } catch { /* optional */ }
  }
});

/* ================================================================
 * Boot
 * ================================================================ */
drawChronometer();
renderChronometer();
renderAll();
gateStatus.textContent = 'Gate idle';
timerDisplay.textContent = fmt(state.settings.minutes * 60000);
if (state.active) startTicking();
else if (state.pending) openReport({ draft: state.pending });

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Scan-Seite: Kamera auf das Brett, Rahmen wird grün, Aufnahme, Lösung.
//
// Der Rahmen wird NICHT grün, weil das Brett den Rahmen ausfüllt, sondern
// weil die Stellung bereits gelesen ist. Jeder Sucherbild wird ausgewertet;
// erst wenn Raster, Brettzuordnung und alle fünf Figuren stimmen, schaltet die
// Anzeige auf Grün und löst aus. Damit kann die Automatik keine unbrauchbare
// Aufnahme machen — sie löst ja erst aus, wenn das Ergebnis schon vorliegt.

import { LANGS, makeT, detectLang } from './i18n.js';
import { recognize, ROBOT_COLORS, loadBoardSets, useProfile, submitLearning } from './recognize.js';
import { SIZE } from './vision.js';
import { drawSymbol, drawGenAILab, roundRect, drawDiagonal } from './draw-bits.js';
import * as ai from './ai-scan.js';
import { buildTheme } from './theme-from-photo.js';
import { slide, occupancy, DIAG_COLORS } from '/src/board.js';
import { PLAYBACK } from '/src/playback.js';

const $ = (id) => document.getElementById(id);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

let lang = localStorage.getItem('rr.lang') || detectLang();
let t = makeT(lang);

const colorName = (c) => t('color' + cap(c));
const symbolName = (s) => (s === 'vortex' ? t('scanVortex') : t('symbol' + cap(s)));
const moveWord = (n) => t(n === 1 ? 'move_one' : 'move_other');

const ALL_ROBOTS = [...ROBOT_COLORS, 'silver'];

const PALETTE = {
  bg: '#141821',
  grid: 'rgba(255,255,255,0.07)',
  wall: '#e8e4da',
  ring: '#7cc2ff',
  shadow: 'rgba(0,0,0,0.55)',
  robotEdge: 'rgba(0,0,0,0.5)',
  visor: 'rgba(10,12,18,0.85)',
  robot: { red: '#e5484d', green: '#30a46c', blue: '#3b9bff', yellow: '#ffb224', silver: '#c3c9d4' },
  target: { red: '#e5484d', green: '#30a46c', blue: '#3b9bff', yellow: '#ffb224' },
};

// --- Zustand ----------------------------------------------------------------

let stream = null;
let liveTimer = null;
let goodFrames = 0;
let result = null; // Ergebnis von recognize()
let robots = null; // { red: cell, ... } — vom Benutzer korrigierbar
let solutions = null; // [{cell, robot, length, moves}]
let selectedRobot = null;
let playback = null;
let capturedCanvas = null;
let busy = false;

let activeSet = null;

const CAPTURE_PX = 1024;
const LIVE_PX = 360;
const GOOD_FRAMES_NEEDED = 2;

// --- Sprache ----------------------------------------------------------------

function applyStatic() {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
}

function buildLangSelect() {
  const sel = $('langSel');
  sel.innerHTML = '';
  for (const l of LANGS) {
    const o = document.createElement('option');
    o.value = l.id;
    o.textContent = l.label;
    sel.append(o);
  }
  sel.value = lang;
  sel.onchange = () => {
    lang = sel.value;
    localStorage.setItem('rr.lang', lang);
    t = makeT(lang);
    applyStatic();
    renderPanel();
    renderSolutions();
  };
}

// --- Kamera -----------------------------------------------------------------

function guideSidePx() {
  const stage = $('viewStage').getBoundingClientRect();
  return Math.min(stage.width, stage.height) * 0.86;
}

/**
 * Der Rahmen, umgerechnet auf Bildpunkte des Videos.
 * Das Video liegt mit object-fit: cover mittig in der Bühne — Rahmen und Video
 * sind also beide zentriert, es fehlt nur der Maßstab.
 */
function guideRectInVideo(video) {
  const stage = $('viewStage').getBoundingClientRect();
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;
  const scale = Math.max(stage.width / vw, stage.height / vh);
  const side = guideSidePx() / scale;
  return { x: (vw - side) / 2, y: (vh - side) / 2, w: side, h: side };
}

async function startCamera() {
  setStatus('');
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    setStatus(t('scanInsecure'), 'warn');
    return;
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1920 } },
      audio: false,
    });
  } catch (err) {
    setStatus(err && err.name === 'NotAllowedError' ? t('scanDenied') : t('scanNoCamera'), 'warn');
    return;
  }
  const video = $('cam');
  video.srcObject = stream;
  await video.play().catch(() => {});
  $('startActions').classList.add('hidden');
  $('introText').classList.add('hidden');
  goodFrames = 0;
  liveTimer = setInterval(liveStep, 260);
}

function stopCamera() {
  clearInterval(liveTimer);
  liveTimer = null;
  if (stream) for (const track of stream.getTracks()) track.stop();
  stream = null;
}

/** Zeichnet den Rahmenausschnitt in ein quadratisches Arbeitsbild. */
function grabGuide(size) {
  const video = $('cam');
  const r = guideRectInVideo(video);
  if (!r) return null;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(video, r.x, r.y, r.w, r.h, 0, 0, size, size);
  return c;
}

function liveStep() {
  if (busy) return;
  const c = grabGuide(LIVE_PX);
  if (!c) return;
  const img = c.getContext('2d').getImageData(0, 0, LIVE_PX, LIVE_PX);

  let res;
  try {
    res = recognize(img);
  } catch {
    return;
  }

  const guide = $('guide');
  if (res.ok) {
    goodFrames++;
    guide.dataset.state = 'good';
    setHint(t('scanHoldStill'));
    if (goodFrames >= GOOD_FRAMES_NEEDED) capture();
    return;
  }

  goodFrames = 0;
  guide.dataset.state = res.frame.grid.ok ? 'near' : 'searching';
  if (!res.frame.grid.ok) {
    setHint(res.frame.grid.quality > 1.2 ? t('scanStraighten') : t('scanAlign'));
  } else {
    setHint(t('scanSearching'));
  }
}

// --- Aufnahme und Auswertung -------------------------------------------------

function capture() {
  busy = true;
  const c = grabGuide(CAPTURE_PX);
  stopCamera();
  if (!c) {
    busy = false;
    return;
  }
  capturedCanvas = c;
  evaluate(c);
  busy = false;
}

/**
 * Erkennung auf einem fertigen Bild.
 *
 * Bei hochgeladenen Fotos füllt das Brett das Bild oft nicht aus — dann wird
 * zusätzlich mittig beschnitten und das beste Ergebnis genommen. Im Sucher
 * sorgt der Rahmen dafür, dass gleich der erste Versuch sitzt.
 */
function recognizeBest(canvas) {
  const attempts = [1, 0.85, 0.7];
  let best = null;
  for (const frac of attempts) {
    const side = Math.round(Math.min(canvas.width, canvas.height) * frac);
    const sx = Math.round((canvas.width - side) / 2);
    const sy = Math.round((canvas.height - side) / 2);
    const work = document.createElement('canvas');
    work.width = CAPTURE_PX;
    work.height = CAPTURE_PX;
    const g = work.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(canvas, sx, sy, side, side, 0, 0, CAPTURE_PX, CAPTURE_PX);
    const img = g.getImageData(0, 0, CAPTURE_PX, CAPTURE_PX);
    let res;
    try {
      res = recognize(img);
    } catch {
      continue;
    }
    const rank = (res.ok ? 100 : 0) + (res.match.confident ? 50 : 0) + res.match.hits + res.frame.grid.quality;
    if (!best || rank > best.rank) best = { rank, res, canvas: work };
    if (res.ok) break;
  }
  return best;
}

function evaluate(canvas) {
  const best = recognizeBest(canvas);
  if (!best) {
    setStatus(t('scanNoBoard'), 'warn');
    showStage('view');
    $('startActions').classList.remove('hidden');
    return;
  }
  capturedCanvas = best.canvas;
  result = best.res;
  robots = { ...result.robots };
  solutions = null;
  selectedRobot = null;
  playback = null;

  showStage('result');
  $('reviewActions').classList.remove('hidden');
  $('confirmHint').classList.remove('hidden');
  $('solutions').classList.add('hidden');
  renderPanel();
  resizeBoard();
  drawBoard();
  updateAiButton();
}

// --- Oberfläche --------------------------------------------------------------

function setHint(text) {
  $('hint').textContent = text;
}

function setStatus(text, kind = '') {
  const el = $('status');
  el.textContent = text;
  el.className = 'scan-status' + (kind ? ' ' + kind : '');
}

function showStage(which) {
  $('viewStage').classList.toggle('hidden', which !== 'view');
  $('resultStage').classList.toggle('hidden', which !== 'result');
}

function problemText(p) {
  const color = p.color ? colorName(p.color) : '';
  switch (p.key) {
    case 'scanRobotMissing':
    case 'scanRobotAmbiguous':
    case 'scanRobotOnOwnTarget':
      return t(p.key, { color });
    case 'scanRobotCollision':
      return t('scanRobotCollision');
    case 'scanGridWeak':
      return `${t('scanGridWeak')} (${t('scanQuality', { q: p.value.toFixed(1) })})`;
    case 'scanGlare':
      return t('scanGlare');
    case 'scanDiagonalsUnconfirmed':
      return t('scanDiagonalsUnconfirmed');
    case 'scanNoBoard':
      return t('scanNoBoard');
    default:
      return p.key;
  }
}

function renderPanel() {
  if (!result) return;
  setStatus(t('scanBoardFound', { layout: result.board.layout }), result.ok ? 'good' : '');

  const list = $('problems');
  list.innerHTML = '';
  const items = result.problems.map(problemText);
  if (result.uncertainCorners.length) {
    items.push(t('scanCornerUncertain', { corners: result.uncertainCorners.join(', ') }));
  }
  for (const text of items) {
    const li = document.createElement('li');
    li.textContent = text;
    list.append(li);
  }
  $('confirmHint').textContent = t('scanConfirmHint');
}

// --- Brett zeichnen -----------------------------------------------------------

const canvas = $('boardCanvas');
const ctx = canvas.getContext('2d');
let px = 0;

function resizeBoard() {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width) return;
  const dpr = window.devicePixelRatio || 1;
  px = rect.width;
  canvas.width = Math.round(px * dpr);
  canvas.height = Math.round(px * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', () => {
  resizeBoard();
  drawBoard();
});

const rowOf = (cell) => (cell / SIZE) | 0;
const colOf = (cell) => cell % SIZE;
const isCenter = (cell) => {
  const r = rowOf(cell);
  const c = colOf(cell);
  return (r === 7 || r === 8) && (c === 7 || c === 8);
};

function currentPositions() {
  return playback ? playback.robots : ALL_ROBOTS.map((c) => robots[c]);
}

function drawBoard() {
  if (!result || !px) return;
  const board = result.board;
  const u = px / SIZE;
  const g = ctx;
  g.clearRect(0, 0, px, px);

  g.save();
  roundRect(g, 0, 0, px, px, 12);
  g.clip();
  g.fillStyle = PALETTE.bg;
  g.fillRect(0, 0, px, px);
  g.restore();

  g.strokeStyle = PALETTE.grid;
  g.lineWidth = 1;
  g.beginPath();
  for (let i = 1; i < SIZE; i++) {
    g.moveTo(Math.round(i * u) + 0.5, 0);
    g.lineTo(Math.round(i * u) + 0.5, px);
    g.moveTo(0, Math.round(i * u) + 0.5);
    g.lineTo(px, Math.round(i * u) + 0.5);
  }
  g.stroke();

  // Zielfelder
  const active = solutions && playback ? playback.target : null;
  for (const tg of board.targets) {
    const x = colOf(tg.cell) * u;
    const y = rowOf(tg.cell) * u;
    const col = tg.vortex ? null : PALETTE.target[tg.color];
    const isActive = active === tg.cell;
    if (col) {
      g.globalAlpha = isActive ? 0.22 : 0.09;
      g.fillStyle = col;
      g.fillRect(x + 1, y + 1, u - 2, u - 2);
      g.globalAlpha = 1;
    }
    g.globalAlpha = isActive ? 1 : 0.62;
    drawSymbol(g, tg.vortex ? 'vortex' : tg.symbol, x + u / 2, y + u / 2, u * 0.31, col);
    g.globalAlpha = 1;
    if (isActive) {
      g.strokeStyle = PALETTE.ring;
      g.lineWidth = Math.max(2, u * 0.08);
      roundRect(g, x + u * 0.06, y + u * 0.06, u * 0.88, u * 0.88, u * 0.18);
      g.stroke();
    }
  }

  // Mittelstück
  drawGenAILab(g, 7 * u + 1, 7 * u + 1, 2 * u - 2, u * 0.12);

  // Wände — jedes Segment nur einmal
  const seen = new Set();
  g.strokeStyle = PALETTE.wall;
  g.lineCap = 'round';
  g.lineWidth = Math.max(2.5, u * 0.15);
  g.beginPath();
  const seg = (x1, y1, x2, y2) => {
    const key = `${x1}|${y1}|${x2}|${y2}`;
    if (seen.has(key)) return;
    seen.add(key);
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
  };
  for (let cell = 0; cell < SIZE * SIZE; cell++) {
    if (isCenter(cell)) continue;
    const x = colOf(cell) * u;
    const y = rowOf(cell) * u;
    const w = board.walls[cell];
    if (w & 1) seg(x, y, x + u, y);
    if (w & 2) seg(x + u, y, x + u, y + u);
    if (w & 4) seg(x, y + u, x + u, y + u);
    if (w & 8) seg(x, y, x, y + u);
  }
  g.stroke();

  // Schrägen
  if (board.diagonals) {
    for (let cell = 0; cell < SIZE * SIZE; cell++) {
      const v = board.diagonals[cell];
      if (!v) continue;
      drawDiagonal(g, (v >> 3) & 1 ? '\\' : '/', colOf(cell) * u, rowOf(cell) * u, u, PALETTE.robot[DIAG_COLORS[(v & 7) - 1]]);
    }
  }

  // Roboter
  const pos = currentPositions();
  for (let i = 0; i < ALL_ROBOTS.length; i++) {
    const id = ALL_ROBOTS[i];
    const cell = pos[i];
    if (cell === null || cell === undefined) continue;
    const x = colOf(cell) * u;
    const y = rowOf(cell) * u;
    const col = PALETTE.robot[id];

    g.save();
    g.shadowColor = PALETTE.shadow;
    g.shadowBlur = u * 0.18;
    g.shadowOffsetY = u * 0.05;
    g.fillStyle = col;
    roundRect(g, x + u * 0.13, y + u * 0.13, u * 0.74, u * 0.74, u * 0.2);
    g.fill();
    g.restore();

    g.strokeStyle = PALETTE.robotEdge;
    g.lineWidth = Math.max(1, u * 0.045);
    roundRect(g, x + u * 0.13, y + u * 0.13, u * 0.74, u * 0.74, u * 0.2);
    g.stroke();

    g.fillStyle = PALETTE.visor;
    roundRect(g, x + u * 0.25, y + u * 0.44, u * 0.5, u * 0.22, u * 0.09);
    g.fill();

    if (selectedRobot === id && !playback) {
      g.strokeStyle = PALETTE.ring;
      g.lineWidth = Math.max(2, u * 0.075);
      roundRect(g, x + u * 0.07, y + u * 0.07, u * 0.86, u * 0.86, u * 0.24);
      g.stroke();
    }
  }

  // Fehlende Roboter als Umriss am Rand andeuten? Nein — stattdessen steht es
  // im Klartext in der Mängelliste. Ein Umriss irgendwo wäre eine Behauptung.
}

// Korrigieren: Roboter antippen, dann Zielfeld antippen.
canvas.addEventListener('click', (e) => {
  if (!result || playback) return;
  const rect = canvas.getBoundingClientRect();
  const u = rect.width / SIZE;
  const col = Math.floor((e.clientX - rect.left) / u);
  const row = Math.floor((e.clientY - rect.top) / u);
  if (col < 0 || col >= SIZE || row < 0 || row >= SIZE) return;
  const cell = row * SIZE + col;

  const here = ALL_ROBOTS.find((id) => robots[id] === cell);
  if (here) {
    selectedRobot = selectedRobot === here ? null : here;
  } else if (selectedRobot) {
    if (!isCenter(cell)) {
      robots[selectedRobot] = cell;
      selectedRobot = null;
      solutions = null;
      $('solutions').classList.add('hidden');
    }
  }
  drawBoard();
});

// --- Design aus der Aufnahme --------------------------------------------------
//
// Nicht das Foto wird Untergrund — aus ihm werden Kacheln, Zeichen und Figuren
// herausgeschnitten (siehe theme-from-photo.js). Nur so passt das Design zu
// jeder Auslage und nicht bloß zu der, die gerade fotografiert wurde.

async function saveTheme() {
  if (!result || !capturedCanvas) return;
  const btn = $('themeBtn');
  const before = btn.textContent;
  const vorschlag = localStorage.getItem('rr.themeName') || t('scanThemeName');
  const name = prompt(t('scanThemeName'), vorschlag);
  if (name === null) return;

  btn.disabled = true;
  btn.textContent = t('scanThemeWorking');
  setStatus(t('scanThemeWorking'));
  try {
    // Mit den bestätigten Figuren arbeiten, nicht mit der Rohkennung: Wer von
    // Hand nachgebessert hat, will auch das freigestellt haben.
    const theme = buildTheme(capturedCanvas, { ...result, robots }, { name: name.trim() || 'Mein Brett' });
    const res = await fetch('/api/theme', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: theme.name,
        setId: result.setId,
        palette: theme.palette,
        assets: theme.assets,
        files: theme.files,
      }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
    localStorage.setItem('rr.themeName', theme.name);
    setStatus(t('scanThemeSaved', { name: out.name || theme.name }), 'good');
  } catch (err) {
    setStatus(t('scanThemeFailed', { error: String(err.message || err) }), 'warn');
  } finally {
    btn.textContent = before;
    btn.disabled = false;
  }
}

// --- KI-Nachprüfung ----------------------------------------------------------

async function updateAiButton() {
  const status = await ai.aiStatus();
  const btn = $('aiBtn');
  btn.disabled = !status.available;
  btn.title = status.available ? `${status.provider} · ${status.model}` : t('scanAiUnavailable');
}

async function runAi() {
  if (!result || !capturedCanvas) return;
  const btn = $('aiBtn');
  const before = btn.textContent;
  btn.disabled = true;
  btn.textContent = t('scanAiRunning');
  try {
    const out = await ai.refine({ ...result, robots }, capturedCanvas);
    if (!out.changes.length) {
      setStatus(t('scanAiNoChange'), 'good');
    } else {
      robots = ai.applyChanges(robots, out.changes);
      solutions = null;
      $('solutions').classList.add('hidden');
      const what = out.changes
        .map((c) => `${colorName(c.color)} ${c.to === null ? '?' : ai.cellToField(c.to)}`)
        .join(', ');
      setStatus(t('scanAiChanged', { n: what }), 'good');
      drawBoard();
    }
  } catch (err) {
    setStatus(t('scanAiError', { error: String(err.message || err) }), 'warn');
  } finally {
    btn.textContent = before;
    btn.disabled = false;
    updateAiButton();
  }
}

// --- Lösen --------------------------------------------------------------------

function robotIndex(color) {
  return ALL_ROBOTS.indexOf(color);
}

function solve() {
  if (!result) return;
  const pos = ALL_ROBOTS.map((c) => robots[c]);
  if (pos.some((p) => p === null || p === undefined)) {
    setStatus(t('scanRobotMissing', { color: colorName(ALL_ROBOTS[pos.findIndex((p) => p == null)]) }), 'warn');
    return;
  }

  const targets = result.board.targets.map((tg) => ({
    cell: tg.cell,
    // Beim Wirbel zählt jeder Roboter — robot: null sagt dem Solver genau das.
    robot: tg.vortex ? null : robotIndex(tg.color),
  }));

  setStatus(t('scanSolving'));
  $('solveBtn').disabled = true;

  // Auf "Lösungen berechnen" zu drücken heißt: Die Stellung stimmt so. Genau
  // dann — und nur dann — sind die gemessenen Farbwerte beschriftete
  // Beispiele, aus denen das Profil dieses Bretts dazulernen darf.
  submitLearning({ ...result, robots }, robots).then((out) => {
    if (out) refreshSets();
  });

  const done = (data) => {
    $('solveBtn').disabled = false;
    if (!data.ok) {
      setStatus(data.error, 'warn');
      return;
    }
    solutions = data.solutions;
    setStatus(t('scanBoardFound', { layout: result.board.layout }), 'good');
    renderSolutions();
  };

  let worker = null;
  try {
    worker = new Worker('/solve-worker.js', { type: 'module' });
  } catch {
    worker = null;
  }

  if (worker) {
    worker.onmessage = (e) => {
      done(e.data);
      worker.terminate();
    };
    worker.onerror = () => {
      worker.terminate();
      solveInline(targets, pos, done);
    };
    worker.postMessage({
      walls: Array.from(result.board.walls),
      diagonals: result.board.diagonals ? Array.from(result.board.diagonals) : null,
      colors: ALL_ROBOTS,
      positions: pos,
      targets,
      maxDepth: 7,
    });
  } else {
    solveInline(targets, pos, done);
  }
}

/** Rückfallebene ohne Worker — friert kurz ein, rechnet aber dasselbe. */
async function solveInline(targets, pos, done) {
  const { analyze } = await import('/src/solver.js');
  await new Promise((r) => setTimeout(r, 30)); // Statuszeile sichtbar werden lassen
  try {
    const res = analyze(result.board, pos, targets.map((x) => x.cell), { maxDepth: 7, colors: ALL_ROBOTS });
    done({
      ok: true,
      solutions: targets.map((x) => {
        const hit = res.lookup(x.cell, x.robot);
        return { cell: x.cell, robot: x.robot, length: hit ? hit.length : null, moves: hit ? hit.moves : null };
      }),
    });
  } catch (err) {
    done({ ok: false, error: String(err.message || err) });
  }
}

function renderSolutions() {
  const box = $('solutions');
  const list = $('solutionList');
  if (!solutions) {
    box.classList.add('hidden');
    return;
  }
  box.classList.remove('hidden');
  list.innerHTML = '';

  const sorted = solutions.slice().sort((a, b) => {
    if (a.length === null) return 1;
    if (b.length === null) return -1;
    return a.length - b.length;
  });

  for (const s of sorted) {
    const tg = result.board.targets.find((x) => x.cell === s.cell);
    const li = document.createElement('li');
    li.className = 'solution';
    if (s.length === null) li.classList.add('unreachable');

    const chip = document.createElement('canvas');
    chip.width = 44;
    chip.height = 44;
    const cg = chip.getContext('2d');
    drawSymbol(cg, tg.vortex ? 'vortex' : tg.symbol, 22, 22, 15, tg.vortex ? null : PALETTE.target[tg.color]);

    const label = document.createElement('div');
    label.className = 'solution-label';
    label.innerHTML =
      `<strong>${tg.vortex ? t('scanVortex') : `${colorName(tg.color)} ${symbolName(tg.symbol)}`}</strong>` +
      `<span>${s.length === null ? t('scanNoSolution') : `${s.length} ${moveWord(s.length)}`}</span>`;

    li.append(chip, label);
    if (s.length !== null) {
      const btn = document.createElement('button');
      btn.className = 'ghost small';
      btn.textContent = t('scanShow');
      btn.onclick = (e) => {
        e.stopPropagation();
        startPlayback(s);
      };
      li.append(btn);
      li.onclick = () => startPlayback(s);
    }
    list.append(li);
  }
}

// --- Vorführen ------------------------------------------------------------------

const STEP_MS = 675; // Abstand zwischen zwei Zügen der Vorführung (war 450 — um 50 % verlangsamt)

function startPlayback(solution) {
  if (!solution.moves) return;
  const from = ALL_ROBOTS.map((c) => robots[c]);
  playback = {
    target: solution.cell,
    from,
    robots: from.slice(),
    moves: solution.moves,
    i: 0,
    run: 1,
    next: performance.now() + STEP_MS,
  };
  setStatus(`${solution.length} ${moveWord(solution.length)}`, 'good');
  requestAnimationFrame(stepPlayback);
}

// Wie im Spiel läuft die Lösung PLAYBACK.runs-mal; nach jedem Durchgang bleibt
// die Endstellung kurz stehen, danach geht es zurück in die gescannte Stellung.
function stepPlayback(now) {
  const pb = playback;
  if (!pb) return;
  if (now >= pb.next) {
    if (pb.i >= pb.moves.length) {
      if (pb.run >= PLAYBACK.runs) {
        playback = null;
        drawBoard();
        return;
      }
      pb.run++;
      pb.robots = pb.from.slice();
      pb.i = 0;
      pb.next = now + 700;
    } else {
      const [robot, dir] = pb.moves[pb.i];
      const occ = occupancy(pb.robots.filter((_, k) => k !== robot));
      pb.robots[robot] = slide(result.board, occ, pb.robots[robot], dir, ALL_ROBOTS[robot]);
      pb.i++;
      // Nach dem letzten Zug die Endstellung stehen lassen, damit man das Ergebnis sieht.
      pb.next = now + (pb.i < pb.moves.length ? STEP_MS : 1600);
    }
  }
  drawBoard();
  // Wurde inzwischen eine andere Lösung gestartet, hat die ihre eigene Schleife.
  if (playback === pb) requestAnimationFrame(stepPlayback);
}

// --- Datei-Rückfall ---------------------------------------------------------------

function loadFile(file) {
  const url = URL.createObjectURL(file);
  const im = new Image();
  im.onload = () => {
    const c = document.createElement('canvas');
    const side = Math.min(2048, Math.max(im.width, im.height));
    c.width = Math.round((im.width / Math.max(im.width, im.height)) * side);
    c.height = Math.round((im.height / Math.max(im.width, im.height)) * side);
    c.getContext('2d', { willReadFrequently: true }).drawImage(im, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    stopCamera();
    evaluate(c);
  };
  im.onerror = () => {
    URL.revokeObjectURL(url);
    setStatus(t('scanNoBoard'), 'warn');
  };
  im.src = url;
}

// --- Start ---------------------------------------------------------------------

async function refreshSets() {
  const sets = await loadBoardSets(true);
  const wanted = localStorage.getItem('rr.boardset');
  activeSet = sets.find((x) => x.id === wanted) || sets[0];
  useProfile(activeSet);
  return sets;
}

buildLangSelect();
applyStatic();
showStage('view');
setHint(t('scanAlign'));
refreshSets();

$('startBtn').onclick = startCamera;
$('fileInput').onchange = (e) => e.target.files?.[0] && loadFile(e.target.files[0]);
$('solveBtn').onclick = solve;
$('aiBtn').onclick = runAi;
$('themeBtn').onclick = saveTheme;
$('rescanBtn').onclick = () => {
  result = null;
  robots = null;
  solutions = null;
  playback = null;
  capturedCanvas = null;
  $('reviewActions').classList.add('hidden');
  $('confirmHint').classList.add('hidden');
  $('solutions').classList.add('hidden');
  $('startActions').classList.remove('hidden');
  setStatus('');
  $('problems').innerHTML = '';
  showStage('view');
  startCamera();
};

window.addEventListener('pagehide', stopCamera);
updateAiButton();

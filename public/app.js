// Ricochet Robots — Client.
// Kein Framework, kein Build: Canvas fürs Brett, WebSocket zum Server.
// Alle sichtbaren Texte stehen in i18n.js — auch die Verlaufsmeldungen, die der
// Server nur als Ereignis (Schlüssel + Werte) schickt.

import { LANGS, makeT, detectLang } from './i18n.js';
import { drawSymbol, drawGenAILab, drawFitted, roundRect, drawDiagonal, drawCenterPanel } from './draw-bits.js';
// Bewusst dieselbe Funktion wie auf dem Server: Die Zugregeln sind mit den
// Schrägen zu verwickelt, um sie zweimal zu schreiben. Zwei Fassungen, die
// irgendwann auseinanderlaufen, wären ein Fehler, den niemand bemerkt - die
// Vorschau zeigte dann etwas anderes an, als der Zug tut.
import { slide, occupancy, DIAG_COLORS as DIAG_IDS } from '/src/board.js';
import { PLAYBACK, revealMs } from '/src/playback.js';
import { reliefSettings, reliefMetrics, buildRelief, drawOccluders, drawPieceBody } from './relief.js';

const N = 16;
const DIRS = [
  [-1, 0],
  [0, 1],
  [1, 0],
  [0, -1],
];
let lang = localStorage.getItem('rr.lang') || detectLang();
let t = makeT(lang);

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const colorName = (c) => t('color' + cap(c));
const colorAdj = (c) => t('adj' + cap(c));
const symbolName = (s) => t('symbol' + cap(s));
const moveWord = (n) => t(n === 1 ? 'move_one' : 'move_other');

// Zwei Darstellungen: "board" ahmt das gedruckte Brett nach, "dark" ist die
// bildschirmfreundliche Variante. Die Farbwerte für das helle Brett sind
// etwas kräftiger, damit sie auf hellem Grund noch tragen.
const THEMES = {
  board: {
    label: 'Brett',
    bg: '#f1eee2',
    bgEdge: '#e6e1d1',
    grid: '#dbd5c3',
    wall: '#33302a',
    center: '#22242b',
    target: { red: '#c62d2d', green: '#2b7d40', blue: '#1462bd', yellow: '#e0940f', silver: '#8f949f' },
    robot: { red: '#d93636', green: '#2f8c48', blue: '#1a72d6', yellow: '#efa61c', silver: '#9ba0ab' },
    robotEdge: 'rgba(30,25,18,0.55)',
    visor: 'rgba(30,26,20,0.78)',
    ring: '#22242b',
    shadow: 'rgba(60,50,30,0.30)',
  },
  dark: {
    label: 'Dunkel',
    bg: '#161a23',
    bgEdge: '#12161e',
    grid: '#222836',
    wall: '#d6dcea',
    center: '#0d1017',
    target: { red: '#e5484d', green: '#30a46c', blue: '#3b9bff', yellow: '#ffb224', silver: '#b3b8c7' },
    robot: { red: '#e5484d', green: '#30a46c', blue: '#3b9bff', yellow: '#ffb224', silver: '#b3b8c7' },
    robotEdge: 'rgba(0,0,0,0.45)',
    visor: 'rgba(10,13,20,0.82)',
    ring: '#ffffff',
    shadow: 'rgba(0,0,0,0.45)',
  },
};

// Eigene Themes liegen unter public/themes/<name>/ und bringen Bilder mit.
// Fehlt ein Bild, wird der entsprechende Teil weiter gezeichnet — man kann
// also Slot für Slot ersetzen. Siehe public/themes/README.md.
const custom = {}; // name -> { palette, options, images }
let themeList = [];
// Eigene Wahl schlägt immer den Standard aus dem Manifest — sonst würde ein
// Design mit "default": true jedem Mitspieler seine Einstellung überschreiben.
const savedTheme = localStorage.getItem('rr.theme');
let defaultTheme = 'board';
let theme = savedTheme || 'board';

const T = () => custom[theme]?.palette ?? THEMES[theme] ?? THEMES.board;
const A = () => custom[theme]?.images ?? null;
const OPT = () => custom[theme]?.options ?? {};
const COLORS = new Proxy({}, { get: (_, k) => T().robot[k] });

// ------------------------------------------------------------- Theme-Laden --

const hexToRgb = (hex) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/**
 * Stanzt die Schlüsselfarbe aus (weiche Kante gegen Farbsäume) und schneidet
 * auf den sichtbaren Inhalt zu. Damit sind auch großzügig gerahmte
 * Generierungen direkt brauchbar.
 */
function keyAndTrim(img, keyRGB, tol) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);

  const data = g.getImageData(0, 0, c.width, c.height);
  const px = data.data;
  const soft = tol * 1.7;
  let minX = c.width;
  let minY = c.height;
  let maxX = -1;
  let maxY = -1;

  for (let i = 0, p = 0; i < px.length; i += 4, p++) {
    if (keyRGB) {
      const dr = px[i] - keyRGB[0];
      const dg = px[i + 1] - keyRGB[1];
      const db = px[i + 2] - keyRGB[2];
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);
      if (dist < tol) px[i + 3] = 0;
      else if (dist < soft) px[i + 3] = Math.round(px[i + 3] * ((dist - tol) / (soft - tol)));
    }
    if (px[i + 3] > 16) {
      const x = p % c.width;
      const y = (p / c.width) | 0;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  g.putImageData(data, 0, 0);
  if (maxX < 0) return c;

  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  if (w === c.width && h === c.height) return c;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  out.getContext('2d').drawImage(c, minX, minY, w, h, 0, 0, w, h);
  return out;
}

/** Färbt eine helle Graustufen-Grafik ein und erhält dabei ihre Schattierung. */
function tint(src, color) {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const g = c.getContext('2d');
  g.drawImage(src, 0, 0);
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(src, 0, 0);
  return c;
}

const loadImage = (url) =>
  new Promise((res) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => res(null); // fehlende Datei ist kein Fehler, nur ein Rückfall
    img.src = url;
  });

/**
 * @param name  Ordnername unter public/themes/
 * @param files Set der vorhandenen Dateinamen, falls bekannt — dann werden
 *              fehlende Slots gar nicht erst angefragt.
 */
async function loadTheme(name, files = null) {
  if (custom[name] || THEMES[name]) return;
  const base = `themes/${encodeURIComponent(name)}/`;
  let manifest;
  try {
    const res = await fetch(base + 'theme.json');
    if (!res.ok) throw new Error(`theme.json nicht gefunden (HTTP ${res.status})`);
    manifest = await res.json();
  } catch (err) {
    // Stilles Überspringen wäre hier die schlechteste Variante: Man legt einen
    // Ordner an, es passiert nichts, und niemand sagt einem warum.
    console.warn(`Theme "${name}" übersprungen — ${err.message}`);
    return;
  }
  if (manifest.template) return; // Vorlagenordner erscheinen nicht in der Auswahl
  if (manifest.default) defaultTheme = name; // Vorauswahl für neue Besucher

  const palette = { ...THEMES.board, ...(manifest.palette || {}) };
  palette.target = { ...THEMES.board.target, ...(manifest.palette?.target || {}) };
  palette.robot = { ...THEMES.board.robot, ...(manifest.palette?.robot || {}) };

  const key = manifest.chromaKey ? hexToRgb(manifest.chromaKey) : null;
  const tol = manifest.chromaTolerance ?? 80;
  const a = manifest.assets || {};
  const images = { board: null, wall: null, center: null, robots: {}, symbols: {} };

  const prep = async (file, useKey = true) => {
    if (!file) return null;
    if (files && !files.has(file)) return null; // Slot nicht belegt — wird gezeichnet
    const img = await loadImage(base + file);
    if (!img) return null;
    return useKey ? keyAndTrim(img, key, tol) : img;
  };

  // Der Untergrund wird nie gestanzt — er soll ja randlos füllen, und eine
  // zufällig magentanahe Stelle darin würde sonst ein Loch bekommen.
  images.board = await prep(a.board, false);
  images.wall = await prep(a.wall);
  images.center = await prep(a.center);

  for (const [color, file] of Object.entries(a.robots || {})) {
    const c = await prep(file);
    if (c) images.robots[color] = manifest.options?.robotTint ? tint(c, palette.robot[color]) : c;
  }
  for (const [symbol, entry] of Object.entries(a.symbols || {})) {
    // Zwei Schreibweisen: eine Datei für alle Farben (wird dann eingefärbt),
    // oder je Farbe eine eigene. Das zweite brauchen Designs aus einem Foto:
    // Auf dem echten Brett ist derselbe Mond vier Mal gedruckt, und jedes
    // dieser vier Zeichen sieht ein bisschen anders aus.
    if (entry && typeof entry === 'object') {
      const byColor = {};
      for (const [color, file] of Object.entries(entry)) {
        const c = await prep(file);
        if (c) byColor[color] = c;
      }
      if (Object.keys(byColor).length) images.symbols[symbol] = byColor;
      continue;
    }
    const c = await prep(entry);
    if (!c) continue;
    if (manifest.options?.symbolTint) {
      images.symbols[symbol] = {};
      for (const color of Object.keys(palette.target)) images.symbols[symbol][color] = tint(c, palette.target[color]);
      images.symbols[symbol].plain = c;
    } else {
      images.symbols[symbol] = { plain: c };
    }
  }

  custom[name] = { label: manifest.name || name, palette, options: manifest.options || {}, images };
}

async function loadThemeIndex() {
  themeList = [
    { id: 'board', labelKey: 'themeBoard' },
    { id: 'dark', labelKey: 'themeDark' },
  ];
  try {
    const res = await fetch('themes/index.json');
    if (!res.ok) return;
    const list = await res.json();
    for (const entry of list) {
      const id = typeof entry === 'string' ? entry : entry.id;
      const files = typeof entry === 'string' ? null : new Set(entry.files || []);
      await loadTheme(id, files);
      if (custom[id]) themeList.push({ id, label: custom[id].label });
    }
  } catch {
    /* keine eigenen Themes vorhanden */
  }
  // Ohne eigene Wahl (oder wenn das gemerkte Design verschwunden ist) greift
  // der Standard aus den Manifesten.
  if (!savedTheme || !themeList.some((x) => x.id === savedTheme)) theme = defaultTheme;
}

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- Zustand ---

let ws = null;
let board = null; // { id, walls: number[], targets: [] }
let S = null; // letzter Serverzustand
let myId = localStorage.getItem('rr.playerId') || crypto.randomUUID();
localStorage.setItem('rr.playerId', myId);

let selected = null; // Index des ausgewählten Roboters
let clockOffset = 0; // Server- minus Clientzeit
let display = []; // animierte Roboterpositionen {r, c}
let playback = null; // Vorführung der optimalen Lösung
let lastError = { key: null, params: {}, at: 0 };

// ------------------------------------------------------------ Hilfsmittel ---

const rowOf = (cell) => (cell / N) | 0;
const colOf = (cell) => cell % N;
const isCenter = (cell) => {
  const r = rowOf(cell);
  const c = colOf(cell);
  return r >= 7 && r <= 8 && c >= 7 && c <= 8;
};

/** Gleiche Rutschlogik wie auf dem Server — für Vorschau und Wiedergabe. */

const robotPositions = () => (playback ? playback.robots : S?.robots ?? []);

// ------------------------------------------------------------ Verbindung ----

function connect(join) {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}`);
  ws.onopen = () => ws.send(JSON.stringify({ t: 'join', ...join, playerId: myId }));
  ws.onmessage = (ev) => onMessage(JSON.parse(ev.data));
  ws.onclose = () => {
    if (S) {
      setPhaseText(t('disconnected'));
      setTimeout(() => connect(join), 1500);
    }
  };
}

function send(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function onMessage(msg) {
  if (msg.t === 'error') {
    lastError = { key: msg.key, params: msg.params || {}, at: Date.now() };
    $('entryError').textContent = t(msg.key, msg.params || {});
    renderSide();
    return;
  }
  if (msg.t === 'joined') {
    myId = msg.playerId;
    localStorage.setItem('rr.playerId', myId);
    history.replaceState(null, '', `?room=${msg.code}`);
    $('entry').classList.add('hidden');
    $('game').classList.remove('hidden');
    $('roomCode').textContent = msg.code;
    resize();
    return;
  }
  if (msg.t === 'board') {
    board = msg.board;
    board.walls = Uint8Array.from(board.walls);
    display = [];
    return;
  }
  if (msg.t === 'state') {
    const prev = S;
    S = msg.state;
    clockOffset = S.serverTime - Date.now();

    // Neue Runde oder neues Spiel: Auswahl und Wiedergabe zurücksetzen.
    if (!prev || prev.round !== S.round || prev.phase !== S.phase) {
      selected = null;
      lastError = { key: null, params: {}, at: 0 };
      if (S.phase !== 'reveal' && S.phase !== 'gameover') playback = null;
    }
    if (S.reveal && !playback && (S.phase === 'reveal' || S.phase === 'gameover')) startPlayback();
    if (display.length !== S.robots.length) {
      display = S.robots.map((cell) => ({ r: rowOf(cell), c: colOf(cell) }));
    }
    renderSide();
  }
}

// -------------------------------------------------------------- Wiedergabe --

/**
 * Spielt nach der Runde die optimale Lösung ab — PLAYBACK.runs-mal, danach
 * bleibt die Endstellung bis zur nächsten Runde stehen. Der Server hält die
 * Auflösung genau so lange offen (src/playback.js).
 */
function startPlayback() {
  const rev = S.reveal;
  if (!rev || !rev.from || !rev.moves?.length) return;
  playback = {
    from: rev.from.slice(),
    robots: rev.from.slice(),
    moves: rev.moves,
    i: 0,
    run: 1,
    done: false,
    nextAt: Date.now() + PLAYBACK.leadMs,
  };
}

function stepPlayback() {
  if (!playback || playback.done) return;
  const nowMs = Date.now();
  if (nowMs < playback.nextAt) return;
  if (playback.i >= playback.moves.length) {
    // Durchgang fertig, die Endstellung stand lange genug.
    if (playback.run >= PLAYBACK.runs) {
      playback.done = true;
      return;
    }
    playback.run++;
    playback.robots = playback.from.slice();
    playback.i = 0;
    playback.nextAt = nowMs + PLAYBACK.leadMs;
    return;
  }
  const [robot, dir] = playback.moves[playback.i++];
  const occ = occupancy(playback.robots);
  occ[playback.robots[robot]] = 0;
  playback.robots[robot] = slide(board, occ, playback.robots[robot], dir, S.robotIds[robot]);
  playback.nextAt = nowMs + (playback.i < playback.moves.length ? PLAYBACK.stepMs : PLAYBACK.holdMs);
}

// ---------------------------------------------------------------- Zeichnen --

const canvas = $('board');
const ctx = canvas.getContext('2d');
let px = 0; // Brettgröße in CSS-Pixeln

function resize() {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width) return;
  const dpr = window.devicePixelRatio || 1;
  px = rect.width;
  canvas.width = Math.round(px * dpr);
  canvas.height = Math.round(px * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);

/** Farbe abdunkeln — für die Seitenflächen plastischer Spielsteine. */
const darker = (hex, f) => {
  if (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  const [r, g, b] = hexToRgb(hex);
  return `rgb(${Math.round(r * (1 - f))},${Math.round(g * (1 - f))},${Math.round(b * (1 - f))})`;
};

/** Das Mittelstück, wie es das aktuelle Design vorsieht. */
function paintCenter(g, x, y, size, radius, P, art, opt, u) {
  if (art?.center || opt.centerLogo === 'vortex') {
    g.fillStyle = P.center;
    roundRect(g, x, y, size, size, radius);
    g.fill();
    if (art?.center) drawFitted(g, art.center, x + size / 2, y + size / 2, size * 0.9);
    else drawSymbol(g, 'vortex', x + size / 2, y + size / 2, u * 0.7, null);
  } else {
    drawGenAILab(g, x, y, size, radius);
  }
}

// Plastische Designs bauen ihre festen Schichten einmal je Brett und Größe.
// Jedes Bild neu zu rechnen wäre möglich, aber sinnlos: An Boden und Mauern
// ändert sich zwischen zwei Brettwechseln nichts.
let reliefCache = null;
function reliefLayers(R, P, art, opt) {
  const dpr = window.devicePixelRatio || 1;
  const c = reliefCache;
  if (c && c.board === board && c.px === px && c.dpr === dpr && c.theme === theme) return c.built;
  const u = px / N;
  const built = buildRelief({
    walls: board.walls,
    px,
    dpr,
    palette: P,
    R,
    isCenter,
    floorImage: art?.board || null,
    drawCenter: (g, x, y, size) => paintCenter(g, x, y, size, 0, P, art, opt, u),
  });
  reliefCache = { board, px, dpr, theme, built };
  return built;
}

function draw() {
  if (!board || !S || !px) return;
  const u = px / N;
  const g = ctx;
  const P = T();
  const art = A();
  const opt = OPT();
  // Plastisches Design? Dann kommen Boden, Schatten und Mauern aus fertigen
  // Schichten, und die Roboter werden nach Tiefe einsortiert.
  const R = reliefSettings(opt);
  const built = R ? reliefLayers(R, P, art, opt) : null;
  g.clearRect(0, 0, px, px);

  // Grundfläche — gemalter Untergrund, falls vorhanden
  if (built) {
    g.drawImage(built.floor, 0, 0, px, px);
  } else {
    g.save();
    roundRect(g, 0, 0, px, px, 12);
    g.clip();
    g.fillStyle = P.bg;
    g.fillRect(0, 0, px, px);
    if (art?.board) g.drawImage(art.board, 0, 0, px, px);
    g.restore();
  }

  // Raster — plastische Böden haben eigene Fugen und brauchen es nur auf Wunsch
  if (built ? opt.drawGrid === true : opt.drawGrid !== false) {
    g.strokeStyle = P.grid;
    g.lineWidth = 1;
    g.beginPath();
    for (let i = 1; i < N; i++) {
      g.moveTo(Math.round(i * u) + 0.5, 0);
      g.lineTo(Math.round(i * u) + 0.5, px);
      g.moveTo(0, Math.round(i * u) + 0.5);
      g.lineTo(px, Math.round(i * u) + 0.5);
    }
    g.stroke();
  }

  // Zielfelder — wie im Original ist das Ziel die farbige Form selbst,
  // aufs Feld gedruckt, nicht ein Plättchen darauf.
  const active = S.target;
  for (const t of board.targets) {
    const x = colOf(t.cell) * u;
    const y = rowOf(t.cell) * u;
    const isActive = active && active.cell === t.cell;
    const col = t.vortex ? null : P.target[t.color];

    if (col) {
      g.globalAlpha = isActive ? 0.2 : 0.09;
      g.fillStyle = col;
      g.fillRect(x + 1, y + 1, u - 2, u - 2);
      g.globalAlpha = 1;
    }
    const symbolArt = art?.symbols?.[t.vortex ? 'vortex' : t.symbol];
    const im = symbolArt && (symbolArt[t.vortex ? 'plain' : t.color] || symbolArt.plain);
    // Gezeichnete Zeichen sind kräftig und dürfen zurücktreten. Aus einem Foto
    // freigestellte sind von Haus aus blass — die verschwinden bei 0.62.
    g.globalAlpha = isActive ? 1 : im ? 0.82 : 0.62;
    if (im) {
      drawFitted(g, im, x + u / 2, y + u / 2, u * 0.66);
    } else {
      drawSymbol(g, t.vortex ? 'vortex' : t.symbol, x + u / 2, y + u / 2, u * 0.31, col);
    }
    g.globalAlpha = 1;

    if (isActive) {
      const pulse = 0.5 + 0.5 * Math.sin(Date.now() / 380);
      g.strokeStyle = P.ring;
      g.globalAlpha = 0.35 + 0.5 * pulse;
      g.lineWidth = Math.max(2, u * 0.08);
      roundRect(g, x + u * 0.06, y + u * 0.06, u * 0.88, u * 0.88, u * 0.18);
      g.stroke();
      g.globalAlpha = 1;
    }
  }

  // Mittelstück — Dekoration, kein Spielelement. Im plastischen Design ist es
  // ein Block in Mauerhöhe und steckt deshalb in der Mauerschicht.
  if (!built) paintCenter(g, 7 * u + 1, 7 * u + 1, 2 * u - 2, u * 0.12, P, art, opt, u);

  const robots = robotPositions();

  // Wände — jedes Segment nur einmal, sonst überlagern sich bei Bildtexturen
  // die beiden Nachbarzellen und die Kante wird doppelt so kräftig.
  const segments = [];
  const seen = new Set();
  const addSeg = (x1, y1, x2, y2) => {
    const key = `${x1}|${y1}|${x2}|${y2}`;
    if (seen.has(key)) return;
    seen.add(key);
    segments.push([x1, y1, x2, y2]);
  };
  for (let cell = 0; cell < N * N; cell++) {
    if (isCenter(cell)) continue;
    const x = colOf(cell) * u;
    const y = rowOf(cell) * u;
    const w = board.walls[cell];
    if (w & 1) addSeg(x, y, x + u, y);
    if (w & 2) addSeg(x + u, y, x + u, y + u);
    if (w & 4) addSeg(x, y + u, x + u, y + u);
    if (w & 8) addSeg(x, y, x, y + u);
  }

  const thickness = Math.max(2.5, u * 0.15);
  if (built) {
    // Erst nur die Schatten: Sie fallen auf Boden und Zielfelder, aber die
    // Schrägen liegen darüber. Die Mauerkörper folgen weiter unten.
    g.drawImage(built.shade, 0, 0, px, px);
  } else if (art?.wall) {
    for (const [x1, y1, x2, y2] of segments) {
      g.save();
      g.translate((x1 + x2) / 2, (y1 + y2) / 2);
      if (x1 === x2) g.rotate(Math.PI / 2);
      g.drawImage(art.wall, -u / 2, -thickness / 2, u, thickness);
      g.restore();
    }
  } else {
    g.strokeStyle = P.wall;
    g.lineCap = 'round';
    g.lineWidth = thickness;
    g.beginPath();
    for (const [x1, y1, x2, y2] of segments) {
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
    }
    g.stroke();
  }

  // Schrägen — liegen im Feld, nicht auf der Kante, und werden deshalb nach
  // den Wänden gezeichnet.
  if (board.diagonals) {
    for (let cell = 0; cell < N * N; cell++) {
      const v = board.diagonals[cell];
      if (!v) continue;
      drawDiagonal(g, (v >> 3) & 1 ? '\\' : '/', colOf(cell) * u, rowOf(cell) * u, u, P.robot[DIAG_IDS[(v & 7) - 1]]);
    }
  }

  if (built) g.drawImage(built.body, 0, 0, px, px);

  // Zielvorschau: gestrichelter Umriss des Roboters dort, wo er zum Stehen käme.
  // Bewusst ein Umriss und kein gefüllter Punkt — gefüllte Formen sind auf
  // diesem Brett die gedruckten Zielfelder, das würde sich sonst beißen.
  if (selected !== null && canMove()) {
    const occ = occupancy(robots);
    occ[robots[selected]] = 0;
    const col = P.robot[S.robotIds[selected]];
    g.save();
    for (let d = 0; d < 4; d++) {
      const to = slide(board, occ, robots[selected], d, S.robotIds[selected]);
      if (to === robots[selected]) continue;
      const x = colOf(to) * u;
      const y = rowOf(to) * u;

      // Beim Wischen wird das angepeilte Ziel ausgefüllt. Ohne diese
      // Rückmeldung wischt man ins Blaue: Der Finger verdeckt gerade das
      // Brett, und ob die Richtung schon erkannt ist, sieht man sonst erst,
      // wenn der Zug ausgeführt ist.
      const angepeilt = dragDir === d;
      g.setLineDash(angepeilt ? [] : [u * 0.12, u * 0.09]);
      g.lineWidth = Math.max(angepeilt ? 2.5 : 1.5, u * (angepeilt ? 0.09 : 0.055));
      g.strokeStyle = col;
      g.globalAlpha = angepeilt ? 1 : 0.75;
      if (angepeilt) {
        g.fillStyle = col;
        g.globalAlpha = 0.28;
        roundRect(g, x + u * 0.12, y + u * 0.12, u * 0.76, u * 0.76, u * 0.22);
        g.fill();
        g.globalAlpha = 1;
      }
      roundRect(g, x + u * 0.16, y + u * 0.16, u * 0.68, u * 0.68, u * 0.2);
      g.stroke();
    }
    g.restore();
  }

  // Roboter (animiert)
  for (let i = 0; i < robots.length; i++) {
    if (!display[i]) display[i] = { r: rowOf(robots[i]), c: colOf(robots[i]) };
  }
  // Im plastischen Design von hinten nach vorn: Wer weiter unten oder weiter
  // rechts steht, steht näher am Betrachter und wird später gezeichnet. Sonst
  // legte sich die Mauer vor dem einen Roboter über den Kopf des nächsten.
  const order = robots.map((_, i) => i);
  if (built) order.sort((a, b) => display[a].r - display[b].r || display[a].c - display[b].c);

  for (const i of order) {
    const goal = { r: rowOf(robots[i]), c: colOf(robots[i]) };
    const d = display[i];
    // Bei der Lösungsvorführung rutschen die Roboter langsamer, damit man
    // jeden Zug verfolgen kann.
    const ease = playback ? PLAYBACK.glide : 0.28;
    d.r += (goal.r - d.r) * ease;
    d.c += (goal.c - d.c) * ease;
    if (Math.abs(goal.r - d.r) < 0.004) d.r = goal.r;
    if (Math.abs(goal.c - d.c) < 0.004) d.c = goal.c;

    const id = S.robotIds[i];
    const col = P.robot[id];
    const x = d.c * u;
    const y = d.r * u;
    const isSel = selected === i && canMove();
    const isTargetRobot = S.target && !S.target.vortex && S.targetRobot === i;

    const sprite = art?.robots?.[id];

    // Der Zielroboter der Runde bekommt einen farbigen Schein.
    if (isTargetRobot) {
      g.save();
      g.shadowColor = col;
      g.shadowBlur = u * 0.45;
      if (sprite) {
        drawFitted(g, sprite, x + u / 2, y + u / 2, u * 0.8);
      } else {
        g.fillStyle = col;
        roundRect(g, x + u * 0.18, y + u * 0.18, u * 0.64, u * 0.64, u * 0.2);
        g.fill();
      }
      g.restore();
    }

    if (sprite) {
      g.save();
      if (opt.robotShadow !== false) {
        g.shadowColor = P.shadow;
        g.shadowBlur = u * 0.18;
        g.shadowOffsetY = u * 0.05;
      }
      drawFitted(g, sprite, x + u / 2, y + u / 2, u * 0.84);
      g.restore();
    } else {
      // Plastisch: erst Schatten und Mantel, dann der Stein selbst um seine
      // Höhe nach links oben versetzt.
      let lift = null;
      if (built) {
        lift = drawPieceBody(g, x + u * 0.13, y + u * 0.13, u * 0.74, u * 0.2, built.m, R, darker(col, 0.42), P.shadow);
        g.save();
        g.translate(lift.ox, lift.oy);
      }

      // Spielstein: Schlagschatten trennt ihn vom gedruckten Brett.
      g.save();
      if (!built) {
        g.shadowColor = P.shadow;
        g.shadowBlur = u * 0.18;
        g.shadowOffsetY = u * 0.05;
      }
      g.fillStyle = col;
      roundRect(g, x + u * 0.13, y + u * 0.13, u * 0.74, u * 0.74, u * 0.2);
      g.fill();
      g.restore();

      g.strokeStyle = P.robotEdge;
      g.lineWidth = Math.max(1, u * 0.045);
      roundRect(g, x + u * 0.13, y + u * 0.13, u * 0.74, u * 0.74, u * 0.2);
      g.stroke();

      // Glanzkante oben — lässt den Stein plastisch wirken
      g.globalAlpha = 0.22;
      g.fillStyle = '#ffffff';
      roundRect(g, x + u * 0.19, y + u * 0.18, u * 0.62, u * 0.2, u * 0.09);
      g.fill();
      g.globalAlpha = 1;

      // Visier
      g.fillStyle = P.visor;
      roundRect(g, x + u * 0.25, y + u * 0.44, u * 0.5, u * 0.22, u * 0.09);
      g.fill();
      g.fillStyle = col;
      g.beginPath();
      g.arc(x + u * 0.38, y + u * 0.55, u * 0.045, 0, Math.PI * 2);
      g.arc(x + u * 0.62, y + u * 0.55, u * 0.045, 0, Math.PI * 2);
      g.fill();
      if (lift) g.restore();
    }

    if (isSel) {
      const pulse = 0.6 + 0.4 * Math.sin(Date.now() / 300);
      g.strokeStyle = P.ring;
      g.globalAlpha = 0.5 + 0.5 * pulse;
      g.lineWidth = Math.max(2, u * 0.075);
      roundRect(g, x + u * 0.07, y + u * 0.07, u * 0.86, u * 0.86, u * 0.24);
      g.stroke();
      g.globalAlpha = 1;
    }

    // Was an Süd- und Ostkante steht, steht VOR diesem Roboter. Während einer
    // Fahrt gilt das für beide Felder, zwischen denen er gerade ist.
    if (built) {
      const cells = [];
      for (const r of new Set([Math.floor(d.r), Math.ceil(d.r)])) {
        for (const c of new Set([Math.floor(d.c), Math.ceil(d.c)])) cells.push([r, c]);
      }
      drawOccluders(g, built, cells);
    }
  }

  // Anzeigetafel auf dem Mittelstück — zuletzt, damit nichts darüber liegt.
  // Im plastischen Design sitzt das Mittelstück in Mauerhöhe, also versetzt.
  const info = centerInfo();
  if (info) {
    if (built) {
      const m = reliefMetrics(R, u);
      drawCenterPanel(g, 7 * u - m.k, 7 * u - m.h, 2 * u, info);
    } else {
      drawCenterPanel(g, 7 * u + 1, 7 * u + 1, 2 * u - 2, info);
    }
  }
}

/**
 * Was gerade in der Brettmitte steht — oder null, dann bleibt das Logo.
 *
 *   Bieten       bestes Gebot bisher und von wem
 *   Vorführung   Züge verbraucht / geboten, wer vorführt
 *   Auflösung    wer gewonnen hat („Gewonnen!“, wenn man selbst)
 *   Spielende    Gesamtsieger und Plättchenzahl
 */
function centerInfo() {
  if (!S) return null;
  const nameOf = (id) => {
    if (id === myId) return t('centerYou');
    const n = S.players.find((p) => p.id === id)?.name ?? '?';
    return n.length > 12 ? `${n.slice(0, 11)}…` : n;
  };

  if (S.phase === 'bidding' && S.bidLeader) {
    return {
      lines: [
        { role: 'label', text: t('centerBestBid') },
        { role: 'big', text: String(S.bidLeader.bid) },
        { role: 'small', text: nameOf(S.bidLeader.id) },
      ],
    };
  }
  if (S.phase === 'demo' && S.demo) {
    return {
      lines: [
        { role: 'label', text: t('centerDemo') },
        { role: 'big', text: `${S.demo.used}/${S.demo.bid}` },
        { role: 'small', text: nameOf(S.demo.playerId) },
      ],
    };
  }
  if (S.phase === 'reveal' && S.reveal) {
    const r = S.reveal;
    if (r.winnerId) {
      const me = r.winnerId === myId;
      return {
        tone: me ? 'win' : 'neutral',
        // Auf dem Handy ist „Gewonnen!“ in 45 Pixeln Breite unlesbar klein.
        // Dort sagen Pokal, grüne Tafel und ein großes „Du“ dasselbe.
        lines: [
          { role: 'icon' },
          { role: 'big', text: me ? t('centerWon') : nameOf(r.winnerId), short: me ? t('centerYou') : null },
          { role: 'small', text: `${r.used} ${moveWord(r.used)}`, wide: me },
        ],
      };
    }
    const round = { role: 'label', text: t('centerRound', { n: S.round }) };
    if (r.skipped) return { lines: [round, { role: 'big', text: t('centerNoBids') }] };
    return {
      lines: [round, { role: 'big', text: t('centerNobody') }, { role: 'small', text: t('centerNobodySub'), wide: true }],
    };
  }
  if (S.phase === 'gameover') {
    const best = Math.max(0, ...S.players.map((p) => p.score));
    const winners = best > 0 ? S.players.filter((p) => p.score === best) : [];
    if (!winners.length) return { lines: [{ role: 'big', text: t('centerGameOver') }] };
    const me = winners.some((p) => p.id === myId);
    const more = winners.length > 1 ? ` +${winners.length - 1}` : '';
    return {
      tone: me ? 'win' : 'neutral',
      lines: [
        { role: 'label', text: t('centerGameOver') },
        { role: 'icon' },
        { role: 'big', text: me ? t('centerWon') : nameOf(winners[0].id) + more, short: me ? t('centerYou') : null },
        { role: 'small', text: t('centerTiles', { n: best }) },
      ],
    };
  }
  return null;
}

function loop() {
  stepPlayback();
  draw();
  tickTimer();
  const pos = $('playbackPos');
  if (pos && playback) {
    pos.textContent = t('playbackPos', {
      i: playback.i,
      n: playback.moves.length,
      run: playback.run,
      runs: PLAYBACK.runs,
    });
  }
  requestAnimationFrame(loop);
}

// ------------------------------------------------------------ Interaktion ---

/** Fingerbedienung (Handy, Tablet)? Dann passt der Hinweis auf Pfeiltasten nicht. */
const isTouch = () => matchMedia('(pointer: coarse)').matches;

const canMove = () => S && S.phase === 'demo' && S.demo?.playerId === myId && !playback;

// Zeigen, Tippen, Wischen.
//
// Ein Feld ist auf einem Handy rund 22 Pixel breit, eine Fingerkuppe rund 45.
// Ein bestimmtes Feld genau zu treffen, ist damit unmöglich — muss aber auch
// nicht sein. Was ein Tipp überhaupt meinen KANN, ist eine winzige Menge: die
// Roboter (höchstens fünf) und, sobald einer gewählt ist, seine höchstens vier
// Zielfelder. Ein Tipp gilt deshalb dem NÄCHSTGELEGENEN dieser Kandidaten,
// ganz gleich, wie weit daneben er landet (bis CATCH_RADIUS). Die Grenze
// zwischen zwei Kandidaten liegt immer genau in ihrer Mitte: Liegen sie weit
// auseinander, ist die Trefferfläche riesig; nur wo zwei eng beieinander
// liegen, muss man genauer tippen — und das ist selten.
//
// Rückmeldung: Schon beim Aufsetzen füllt sich das Zielfeld, das gemeint ist.
// Wer danebenliegt, lässt den Finger einfach hinübergleiten — gezogen wird
// erst beim Loslassen, und zwar dorthin, was dann gefüllt ist.
//
// Wischen: Wer auf oder nahe einem Roboter aufsetzt und in eine Richtung
// zieht, schickt ihn dorthin. Die Richtung muss man nur andeuten.

let dragDir = null; // angepeilte Richtung — deren Zielfeld wird ausgefüllt
let pointer = null;

const CATCH_RADIUS = 3.5; // in Feldern: noch weiter daneben ist ein Tipp ins Leere
const SWIPE_MIN = 0.7; // in Feldern: kürzer ist Zittern, kein Wischer

const buzz = (ms) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* nicht überall vorhanden, und nie wichtig genug für eine Fehlermeldung */
  }
};

/**
 * Brettkoordinaten eines Zeigerereignisses, in Feldern (gebrochen).
 *
 * Etwas über den Rand hinaus wird hereingeholt statt verworfen. Grund: Wer
 * einen Roboter in die unterste Reihe schicken will, tippt naturgemäß an den
 * unteren Rand — und trifft dabei leicht einen Punkt knapp außerhalb. Ohne
 * diese Nachsicht passiert dann gar nichts, und das sieht nach einem Fehler
 * aus, nicht nach einem Zielfehler.
 */
const EDGE_SLACK = 0.7; // in Feldern

function boardPos(ev) {
  const rect = canvas.getBoundingClientRect();
  const u = rect.width / N;
  const x = (ev.clientX - rect.left) / u;
  const y = (ev.clientY - rect.top) / u;
  return {
    x: Math.min(N - 0.001, Math.max(0, x)),
    y: Math.min(N - 0.001, Math.max(0, y)),
    drin: x >= -EDGE_SLACK && x < N + EDGE_SLACK && y >= -EDGE_SLACK && y < N + EDGE_SLACK,
    u,
  };
}

const distTo = (cell, x, y) => Math.hypot(colOf(cell) + 0.5 - x, rowOf(cell) + 0.5 - y);

/**
 * Was war gemeint: ein Roboter, ein Zug, oder nichts?
 *
 * Alle Kandidaten — Roboter und Zielfelder des gewählten Roboters — stehen
 * gleichberechtigt nebeneinander; es gewinnt der nächste. Ein Vorrang
 * („Roboter zuerst“) hätte zur Folge, dass ein Roboter die Zielfelder direkt
 * neben sich verschluckt.
 */
function interpretTap(x, y) {
  const robots = robotPositions();
  let best = { kind: 'none' };
  let bestDist = CATCH_RADIUS;
  for (let i = 0; i < robots.length; i++) {
    const dist = distTo(robots[i], x, y);
    if (dist <= bestDist) {
      bestDist = dist;
      best = { kind: 'robot', index: i };
    }
  }
  if (selected !== null && canMove()) {
    for (const d of destinations(selected)) {
      const dist = distTo(d.cell, x, y);
      if (dist < bestDist) {
        bestDist = dist;
        best = { kind: 'move', dir: d.dir, cell: d.cell };
      }
    }
  }
  return best;
}

/** Die bis zu vier Felder, auf denen der gewählte Roboter zum Stehen käme. */
function destinations(robotIdx) {
  const robots = robotPositions();
  const occ = occupancy(robots);
  occ[robots[robotIdx]] = 0;
  const out = [];
  for (let d = 0; d < 4; d++) {
    const to = slide(board, occ, robots[robotIdx], d, S.robotIds[robotIdx]);
    if (to !== robots[robotIdx]) out.push({ dir: d, cell: to });
  }
  return out;
}

const boardHit = canvas.closest('.board-wrap') || canvas;

boardHit.addEventListener('pointerdown', (ev) => {
  if (!S || !board) return;
  const { x, y, drin } = boardPos(ev);
  if (!drin) return;
  boardHit.setPointerCapture?.(ev.pointerId);

  const tap = interpretTap(x, y);
  // Bei einem Roboter aufgesetzt: Daraus kann ein Wischer werden. Sonst wird
  // gezielt — der Finger darf noch hinübergleiten, es zählt das Loslassen.
  const mode = tap.kind === 'robot' ? 'swipe' : 'aim';
  pointer = { id: ev.pointerId, x0: x, y0: y, tap, mode, moved: false, wasSelected: selected };

  // Sofort auswählen, nicht erst beim Loslassen: Dann sieht man schon beim
  // Aufsetzen, welcher Roboter gemeint ist.
  if (tap.kind === 'robot' && tap.index !== selected) {
    selected = tap.index;
    buzz(8);
  }
  dragDir = tap.kind === 'move' ? tap.dir : null;
});

boardHit.addEventListener('pointermove', (ev) => {
  if (!pointer || ev.pointerId !== pointer.id || selected === null || !canMove()) return;
  const { x, y } = boardPos(ev);
  const dx = x - pointer.x0;
  const dy = y - pointer.y0;
  if (Math.hypot(dx, dy) >= SWIPE_MIN) pointer.moved = true;

  if (pointer.mode === 'aim') {
    // Zielen: Gemeint ist, was unter dem Finger am nächsten liegt.
    const tap = interpretTap(x, y);
    pointer.tap = tap;
    const dir = tap.kind === 'move' ? tap.dir : null;
    if (dir !== dragDir) {
      dragDir = dir;
      if (dir !== null) buzz(5);
    }
    return;
  }

  if (Math.hypot(dx, dy) < SWIPE_MIN) {
    if (dragDir !== null) dragDir = null;
    return;
  }
  const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0;
  if (dir !== dragDir) {
    dragDir = dir;
    buzz(5);
  }
});

boardHit.addEventListener('pointerup', (ev) => {
  if (!pointer || ev.pointerId !== pointer.id) return;
  const p = pointer;
  const richtung = dragDir;
  pointer = null;
  dragDir = null;
  const { tap, wasSelected: vorher } = p;

  if (!canMove()) {
    // Außerhalb der Vorführung darf man nur schauen: Auswahl umschalten.
    if (tap.kind === 'robot' && tap.index === vorher) selected = null;
    return;
  }

  if (p.mode === 'swipe' && p.moved) {
    // Ein Wischer, der zurückgenommen wurde (Finger wieder an den Anfang),
    // tut nichts — auch die Auswahl bleibt.
    if (richtung !== null && selected !== null && destinations(selected).some((d) => d.dir === richtung)) {
      send({ t: 'move', robot: selected, dir: richtung });
      buzz(14);
    }
    return;
  }

  // Ein Tipp, oder ein Zielen, das hier endet. Die Deutung stammt vom
  // Aufsetzen beziehungsweise vom letzten Gleiten — mit der Auswahl, die
  // damals galt. Neu zu deuten wäre falsch: Das Aufsetzen hat die Auswahl
  // womöglich gerade erst verändert.
  if (tap.kind === 'move') {
    send({ t: 'move', robot: selected, dir: tap.dir });
    buzz(14);
    return;
  }
  if (tap.kind === 'robot') {
    if (p.mode === 'aim') selected = tap.index; // hinübergeglitten: diesen nehmen
    else if (tap.index === vorher) selected = null; // derselbe noch einmal: Auswahl aufheben
    return;
  }
  // Weit weg von allem: Auswahl aufheben — außer der Finger ist dorthin
  // geglitten; das war ein abgebrochenes Zielen.
  if (!p.moved) selected = null;
});

boardHit.addEventListener('pointercancel', () => {
  pointer = null;
  dragDir = null;
});

const KEYS = {
  ArrowUp: 0,
  ArrowRight: 1,
  ArrowDown: 2,
  ArrowLeft: 3,
  w: 0,
  d: 1,
  s: 2,
  a: 3,
};

window.addEventListener('keydown', (ev) => {
  if (document.activeElement?.tagName === 'INPUT') return;
  if (!S) return;

  // Roboter mit 1–5 auswählen
  const num = Number(ev.key);
  if (num >= 1 && num <= (S.robotIds?.length ?? 0)) {
    selected = num - 1;
    ev.preventDefault();
    return;
  }
  const dir = KEYS[ev.key];
  if (dir === undefined || selected === null || !canMove()) return;
  ev.preventDefault();
  send({ t: 'move', robot: selected, dir });
});

// --------------------------------------------------------------- Abkürzen --

/**
 * Allein am Tisch? Dann lassen sich laufende Sanduhr und Auflösung mit einem
 * Klick auf den Zeitbalken abkürzen. Der Server prüft das ebenfalls.
 */
function canSkip() {
  if (!S || !S.deadline) return false;
  const here = S.players.filter((p) => p.connected);
  if (here.length !== 1 || here[0].id !== myId) return false;
  return (S.phase === 'bidding' && S.timerRunning) || S.phase === 'reveal';
}

let skipSentFor = null;
function skipWait() {
  if (!canSkip()) return;
  // Ein Doppelklick soll nicht gleich die nächste Phase mit überspringen.
  const key = `${S.round}:${S.phase}`;
  if (skipSentFor === key) return;
  skipSentFor = key;
  send({ t: 'skip' });
  buzz(10);
}
$('timerBar').addEventListener('click', skipWait);
$('timer').addEventListener('click', skipWait);

// ------------------------------------------------------------ Seitenleiste --

function setPhaseText(text) {
  $('phaseText').textContent = text;
}

function tickTimer() {
  if (!S) return;
  const el = $('timer');
  const bar = $('timerBar');
  const skippable = canSkip();
  bar.classList.toggle('skippable', skippable);
  el.classList.toggle('skippable', skippable);
  if (skippable && bar.dataset.skip !== t('skipHint')) {
    bar.dataset.skip = t('skipHint');
    bar.title = el.title = t('skipHint');
  } else if (!skippable && bar.dataset.skip) {
    delete bar.dataset.skip;
    bar.title = el.title = '';
  }
  if (!S.deadline || !S.timerRunning || S.phase === 'gameover') {
    el.textContent = '';
    bar.firstElementChild.style.width = '0%';
    return;
  }
  const total =
    S.phase === 'bidding'
      ? S.settings.bidSeconds
      : S.phase === 'demo'
        ? S.settings.demoSeconds
        : revealMs(S.settings.revealSeconds, S.reveal?.moves?.length ?? 0) / 1000;
  const left = Math.max(0, S.deadline - (Date.now() + clockOffset));
  el.textContent = `${Math.ceil(left / 1000)} s`;
  const urgent = left < 10000 && S.phase !== 'reveal';
  el.classList.toggle('urgent', urgent);
  bar.classList.toggle('urgent', urgent);
  bar.firstElementChild.style.width = `${Math.min(100, (left / (total * 1000)) * 100)}%`;
}

function renderTargetChip() {
  const cv = $('targetChip');
  const g = cv.getContext('2d');
  const P = T();
  g.clearRect(0, 0, cv.width, cv.height);
  const t = S.target;
  if (!t) return;
  const s = cv.width;
  g.fillStyle = P.bg;
  roundRect(g, s * 0.06, s * 0.06, s * 0.88, s * 0.88, s * 0.18);
  g.fill();
  g.strokeStyle = P.grid;
  g.lineWidth = 2;
  roundRect(g, s * 0.06, s * 0.06, s * 0.88, s * 0.88, s * 0.18);
  g.stroke();

  const symbolArt = A()?.symbols?.[t.vortex ? 'vortex' : t.symbol];
  if (symbolArt) {
    const im = symbolArt[t.vortex ? 'plain' : t.color] || symbolArt.plain;
    drawFitted(g, im, s / 2, s / 2, s * 0.68);
  } else {
    drawSymbol(g, t.vortex ? 'vortex' : t.symbol, s / 2, s / 2, s * 0.3, t.vortex ? null : P.target[t.color]);
  }
}

/** Verlaufseintrag vom Server in die gewählte Sprache bringen. */
function formatLog(entry) {
  const p = { ...(entry.params || {}) };
  if (entry.key === 'logRound') p.target = t('targetOn', { color: colorName(p.color), symbol: symbolName(p.symbol) });
  if (entry.key === 'logDemoStart') p.moves = moveWord(p.bid);
  if (entry.key === 'logSolved') p.moves = moveWord(p.n);
  if (entry.key === 'logFailed') p.reason = t(p.reason);
  return t(entry.key, p);
}

function renderSide() {
  if (!S) return;
  const me = S.players.find((p) => p.id === myId);
  const isHost = S.hostId === myId;

  // Phase
  const phaseKey = {
    lobby: 'phaseLobby',
    bidding: S.timerRunning ? 'phaseTimer' : 'phaseThinking',
    demo: 'phaseDemo',
    reveal: 'phaseReveal',
    gameover: 'phaseOver',
  }[S.phase];
  setPhaseText(
    S.phase === 'lobby' ? t('phaseLobby') : t('roundLine', { round: S.round, phase: t(phaseKey) })
  );
  $('phaseSub').textContent = S.phase === 'lobby' ? '' : t('tilesLeft', { n: S.targetsLeft });
  $('boardInfo').textContent = board?.quadrants ? t('quadrants', { list: board.quadrants.join(' · ') }) : '';

  // Zielplättchen
  const tb = $('targetBox');
  if (S.target && S.phase !== 'lobby') {
    tb.classList.remove('hidden');
    renderTargetChip();
    $('targetTitle').textContent = S.target.vortex
      ? t('vortex')
      : t('targetOn', { color: colorName(S.target.color), symbol: symbolName(S.target.symbol) });
    $('targetHint').textContent = S.target.vortex
      ? t('hintVortex')
      : t('hintColor', { adj: colorAdj(S.target.color) });
  } else {
    tb.classList.add('hidden');
  }

  // Aktionsbereich
  const box = $('actionBox');
  box.innerHTML = '';
  const add = (html) => box.insertAdjacentHTML('beforeend', html);

  if (S.phase === 'lobby') {
    if (isHost) {
      add(`
        <div class="action-hint">${t('lobbyHost', { code: S.code })}</div>
        <label style="margin:0">${t('silverRobot')}
          <input type="checkbox" id="setSilver" ${S.settings.silver ? 'checked' : ''} style="width:auto;display:inline;margin-left:8px" />
        </label>
        <div class="row">
          <label style="margin:0">${t('hourglassSec')}<input id="setBid" type="number" min="5" max="300" value="${S.settings.bidSeconds}" /></label>
          <label style="margin:0">${t('demoSec')}<input id="setDemo" type="number" min="5" max="300" value="${S.settings.demoSeconds}" /></label>
        </div>
        <button class="primary" id="startBtn">${t('startGame')}</button>`);
      $('startBtn').onclick = () => {
        send({
          t: 'settings',
          silver: $('setSilver').checked,
          bidSeconds: $('setBid').value,
          demoSeconds: $('setDemo').value,
        });
        send({ t: 'start' });
      };
    } else {
      add(`<div class="action-hint">${t('lobbyGuest', { code: S.code })}</div>`);
    }
  } else if (S.phase === 'bidding') {
    const mine = me?.bid ?? null;
    const buttons = Array.from({ length: 10 }, (_, i) => i + 1)
      .map((n) => {
        const blocked = mine !== null && n >= mine;
        return `<button data-bid="${n}" ${blocked ? 'disabled' : ''} class="${mine === n ? 'mine' : ''}">${n}</button>`;
      })
      .join('');
    add(`
      <div class="action-hint">${mine === null ? t('bidPrompt') : t('yourBid', { n: mine })}</div>
      <div class="bid-grid">${buttons}</div>
      <div class="row">
        <input id="bidFree" type="number" min="1" max="40" placeholder="${t('morePlaceholder')}" />
        <button id="bidFreeBtn">${t('bidButton')}</button>
      </div>`);
    box.querySelectorAll('[data-bid]').forEach((b) => {
      b.onclick = () => send({ t: 'bid', n: Number(b.dataset.bid) });
    });
    $('bidFreeBtn').onclick = () => {
      const v = Number($('bidFree').value);
      if (v) send({ t: 'bid', n: v });
    };
  } else if (S.phase === 'demo') {
    const demoPlayer = S.players.find((p) => p.id === S.demo.playerId);
    if (S.demo.playerId === myId) {
      add(`
        <div class="action-hint">
          ${t('demoYou', { used: S.demo.used, bid: S.demo.bid })}<br />
          ${isTouch() ? t('demoHowTouch') : t('demoHow', { n: S.robotIds.length })}
        </div>
        <div class="row">
          <button id="undoBtn" ${S.demo.used ? '' : 'disabled'}>${t('undoMove')}</button>
          <button id="giveBtn">${t('giveUp')}</button>
        </div>`);
      $('undoBtn').onclick = () => send({ t: 'undo' });
      $('giveBtn').onclick = () => send({ t: 'giveup' });
    } else {
      add(
        `<div class="action-hint">${t('demoOther', {
          name: escapeHtml(demoPlayer?.name ?? '?'),
          used: S.demo.used,
          bid: S.demo.bid,
        })}</div>`
      );
    }
  } else if (S.phase === 'reveal' || S.phase === 'gameover') {
    const rev = S.reveal;
    if (rev) {
      const winner = S.players.find((p) => p.id === rev.winnerId);
      let head;
      if (rev.skipped) head = t('revealSkipped');
      else if (!winner) head = t('revealNobody');
      else
        head =
          t('revealWinner', { name: escapeHtml(winner.name), n: rev.used, moves: moveWord(rev.used) }) +
          (rev.perfect ? t('revealPerfect') : '');
      add(`
        <div class="action-hint">${head}</div>
        <div class="action-hint">
          ${t('revealOptimum', { n: rev.optimum, moves: moveWord(rev.optimum) })}
          <span id="playbackPos" class="muted"></span>
        </div>`);
    }
    if (S.phase === 'gameover' && isHost) {
      add(`<button class="primary" id="againBtn">${t('newGame')}</button>`);
      $('againBtn').onclick = () => send({ t: 'start' });
    }
  }

  if (lastError.key && Date.now() - lastError.at < 6000) {
    add(`<div class="action-hint" style="color:var(--bad)">${escapeHtml(t(lastError.key, lastError.params))}</div>`);
  }

  // Spielerliste
  const showBids = S.phase !== 'lobby';
  $('playerList').innerHTML = S.players
    .slice()
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .map((p) => {
      const cls = [
        p.id === myId ? 'you' : '',
        S.phase === 'demo' && S.demo?.playerId === p.id ? 'demo' : '',
        p.connected ? '' : 'away',
      ]
        .filter(Boolean)
        .join(' ');
      const host = p.id === S.hostId ? `<span class="host">${t('host')}</span>` : '';
      const bid = showBids && p.bid !== null ? p.bid : '';
      return `<li class="${cls}">
        <span class="pname">${escapeHtml(p.name)}${host}</span>
        <span class="pbid">${bid}</span>
        <span class="pscore">${p.score}</span>
      </li>`;
    })
    .join('');

  // Verlauf und Chat
  $('log').innerHTML = S.log
    .slice()
    .reverse()
    .map((l) => `<div>${escapeHtml(formatLog(l))}</div>`)
    .join('');
  const chat = $('chat');
  chat.innerHTML = S.chat.map((c) => `<div><b>${escapeHtml(c.name)}:</b> ${escapeHtml(c.text)}</div>`).join('');
  chat.scrollTop = chat.scrollHeight;
}

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ------------------------------------------------------------------ Start ---

$('chatForm').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const v = $('chatInput').value.trim();
  if (v) send({ t: 'chat', text: v });
  $('chatInput').value = '';
});

const themeSel = $('themeSel');
function syncThemeSelect() {
  themeSel.innerHTML = themeList
    .map((x) => {
      // Ein Design darf seinen Namen je Sprache mitbringen.
      const named = x.label && typeof x.label === 'object' ? x.label[lang] || x.label.en || x.label.de || x.id : x.label;
      const label = x.labelKey ? t(x.labelKey) : named;
      return `<option value="${x.id}"${x.id === theme ? ' selected' : ''}>${escapeHtml(label)}</option>`;
    })
    .join('');
}
themeSel.onchange = () => {
  theme = themeSel.value;
  localStorage.setItem('rr.theme', theme);
  if (S) renderSide();
};

$('copyLink').onclick = async () => {
  await navigator.clipboard?.writeText(location.href);
  $('copyLink').textContent = t('copied');
  setTimeout(() => ($('copyLink').textContent = t('copyLink')), 1500);
};

// ------------------------------------------------------------------ Sprache --

/** Füllt alle statisch ausgezeichneten Texte im HTML. */
function applyStatic() {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-ph]')) el.placeholder = t(el.dataset.i18nPh);
  for (const el of document.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
}

function syncLangSelects() {
  const html = LANGS.map(
    (l) => `<option value="${l.id}"${l.id === lang ? ' selected' : ''}>${l.label}</option>`
  ).join('');
  for (const id of ['langSel', 'langSelEntry']) {
    const el = $(id);
    if (!el) continue;
    el.innerHTML = html;
    el.value = lang;
  }
}

function setLang(next) {
  if (!LANGS.some((l) => l.id === next)) return;
  lang = next;
  t = makeT(lang);
  localStorage.setItem('rr.lang', lang);
  applyStatic();
  syncLangSelects();
  syncThemeSelect();
  if (S) renderSide();
}

for (const id of ['langSel', 'langSelEntry']) {
  const el = $(id);
  if (el) el.onchange = () => setLang(el.value);
}
applyStatic();
syncLangSelects();

const params = new URLSearchParams(location.search);
$('codeInput').value = (params.get('room') || '').toUpperCase();
$('nameInput').value = localStorage.getItem('rr.name') || '';

function enter(code) {
  const name = $('nameInput').value.trim() || 'Gast';
  localStorage.setItem('rr.name', name);
  connect(code ? { code, name } : { name });
}

const themesReady = loadThemeIndex().then(syncThemeSelect);
window.rrThemesReady = themesReady;

$('createBtn').onclick = () => enter(null);
$('joinBtn').onclick = () => {
  const code = $('codeInput').value.trim().toUpperCase();
  if (code.length < 3) {
    $('entryError').textContent = t('needCode');
    return;
  }
  enter(code);
};
$('codeInput').addEventListener('keydown', (e) => e.key === 'Enter' && $('joinBtn').click());
$('nameInput').addEventListener('keydown', (e) => e.key === 'Enter' && $('createBtn').click());

requestAnimationFrame(loop);

// Lesender Zugang zum Zustand. Nicht für die Oberfläche, sondern zum
// Nachsehen in der Browserkonsole — und damit Tests die Wirkung einer
// Fingerbewegung prüfen können, statt Pixel zu vergleichen.
window.rr = {
  get state() {
    return S;
  },
  get board() {
    return board;
  },
  get selected() {
    return selected;
  },
  get robots() {
    return robotPositions();
  },
  /** Wie ein Tipp an dieser Stelle gedeutet würde — zum Nachvollziehen. */
  tapAt: (x, y) => interpretTap(x, y),
  /** Was die Anzeigetafel in der Brettmitte gerade zeigt. */
  get center() {
    return centerInfo();
  },
  /** Lässt sich die Wartezeit gerade abkürzen (allein am Tisch)? */
  get canSkip() {
    return canSkip();
  },
  /** Erreichbare Felder des gewählten Roboters. */
  get reachable() {
    return selected === null ? [] : destinations(selected);
  },
  /** Geladene Bilder des aktuellen Designs — zum Nachsehen von außen. */
  get art() {
    return A();
  },
  get themes() {
    return themeList.map((x) => x.id);
  },
  /** Schichten des plastischen Designs und wie oft sie gebaut wurden. */
  get relief() {
    return { built: reliefCache?.built ?? null, builds: buildRelief.count || 0 };
  },
};

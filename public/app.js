// Ricochet Robots — Client.
// Kein Framework, kein Build: Canvas fürs Brett, WebSocket zum Server.
// Alle sichtbaren Texte stehen in i18n.js — auch die Verlaufsmeldungen, die der
// Server nur als Ereignis (Schlüssel + Werte) schickt.

import { LANGS, makeT, detectLang } from './i18n.js';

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
  for (const [symbol, file] of Object.entries(a.symbols || {})) {
    const c = await prep(file);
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
function slide(walls, occupied, from, dir) {
  let pos = from;
  const bit = 1 << dir;
  const step = DIRS[dir][0] * N + DIRS[dir][1];
  const horizontal = dir === 1 || dir === 3;
  for (;;) {
    if (walls[pos] & bit) return pos;
    const next = pos + step;
    if (next < 0 || next >= N * N) return pos;
    if (horizontal && (next / N | 0) !== (pos / N | 0)) return pos;
    if (occupied.has(next)) return pos;
    pos = next;
  }
}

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

/** Spielt nach der Runde die optimale Lösung ab. */
function startPlayback() {
  const rev = S.reveal;
  if (!rev || !rev.from || !rev.moves?.length) return;
  playback = { robots: rev.from.slice(), moves: rev.moves, i: 0, nextAt: Date.now() + 1400 };
}

function stepPlayback() {
  if (!playback || Date.now() < playback.nextAt) return;
  if (playback.i >= playback.moves.length) {
    playback.nextAt = Date.now() + 2600;
    playback.robots = S.reveal.from.slice();
    playback.i = 0;
    return;
  }
  const [robot, dir] = playback.moves[playback.i++];
  const occ = new Set(playback.robots);
  occ.delete(playback.robots[robot]);
  playback.robots[robot] = slide(board.walls, occ, playback.robots[robot], dir);
  playback.nextAt = Date.now() + 850;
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

function drawSymbol(g, kind, cx, cy, r, color) {
  g.save();
  g.translate(cx, cy);
  g.fillStyle = color;
  g.strokeStyle = color;
  g.lineWidth = Math.max(1.2, r * 0.22);
  g.lineJoin = 'round';

  // Die vier Symbole des Originals: Kreis, Dreieck, Quadrat, Sechseck.
  const polygon = (sides, rotation, radius) => {
    g.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = rotation + (i * 2 * Math.PI) / sides;
      g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * radius, Math.sin(a) * radius);
    }
    g.closePath();
    g.fill();
  };

  if (kind === 'circle') {
    g.beginPath();
    g.arc(0, 0, r * 0.92, 0, Math.PI * 2);
    g.fill();
  } else if (kind === 'triangle') {
    // etwas nach unten versetzt, damit das Dreieck optisch mittig sitzt
    g.translate(0, r * 0.1);
    polygon(3, -Math.PI / 2, r * 1.12);
  } else if (kind === 'square') {
    const s = r * 0.82;
    g.fillRect(-s, -s, s * 2, s * 2);
  } else if (kind === 'hexagon') {
    polygon(6, -Math.PI / 2, r * 1.0);
  } else if (kind === 'vortex') {
    g.lineWidth = Math.max(1.4, r * 0.2);
    g.lineCap = 'round';
    const arms = ['#e5484d', '#30a46c', '#3b9bff', '#ffb224'];
    for (let k = 0; k < 4; k++) {
      g.strokeStyle = color === null ? arms[k] : color;
      g.beginPath();
      for (let t = 0; t <= 22; t++) {
        const a = (k * Math.PI) / 2 + (t / 22) * 2.1;
        const rad = (t / 22) * r;
        g[t ? 'lineTo' : 'moveTo'](Math.cos(a) * rad, Math.sin(a) * rad);
      }
      g.stroke();
    }
  }
  g.restore();
}

// --- GenAI Innovation Lab -----------------------------------------------------
// Das Mittelstück ist reine Dekoration: Roboter können es nie betreten, es
// steht in keinen Spieldaten. Was hier liegt, ist für die Regeln folgenlos.
//
// Danske-Bank-Navy ist exakt aus der offiziellen Logodatei ausgelesen. Die
// Marke selbst — Rahmen mit dunklem und hellem Block — ist nach einer Aufnahme
// des Roll-ups nachgebaut; die Farbwerte des Fotos sind durch die Beleuchtung
// verfälscht und deshalb nicht übernommen.
const DANSKE_NAVY = '#003754';
const LAB_INK = '#ffffff';
const LAB_LIGHT = '#efece4';
const LAB_DARK = '#1c1b26';
const LAB_FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

function drawGenAILab(g, x, y, size, radius) {
  g.save();
  g.fillStyle = DANSKE_NAVY;
  roundRect(g, x, y, size, size, radius);
  g.fill();

  const W = size * 0.8;
  const left = x + (size - W) / 2;

  // "Innovation Lab" ist die längste Zeile und bestimmt die Breite der Wortmarke.
  g.font = `700 100px ${LAB_FONT}`;
  const s2 = (100 * W) / g.measureText('Innovation Lab').width;
  const s1 = s2 * 1.06;

  const barW = W * 0.7;
  const barH = barW / 3.8;
  const gapBar = s2 * 0.42;
  const gapText = s2 * 0.26;
  // Die letzte Zeile endet optisch rund 0,82 Schriftgrößen unter ihrer
  // Oberkante — ohne diese Korrektur säße die Wortmarke sichtbar zu hoch.
  const total = barH + gapBar + s1 + gapText + s2 * 0.82;
  let top = y + (size - total) / 2;

  const stroke = Math.max(1, barH * 0.1);
  g.fillStyle = LAB_DARK;
  g.fillRect(left, top, barW * 0.62, barH);
  g.fillStyle = LAB_LIGHT;
  g.fillRect(left + barW * 0.62, top, barW * 0.38, barH);
  g.strokeStyle = LAB_INK;
  g.lineWidth = stroke;
  g.strokeRect(left + stroke / 2, top + stroke / 2, barW - stroke, barH - stroke);

  g.fillStyle = LAB_INK;
  g.textBaseline = 'alphabetic';
  top += barH + gapBar;
  g.font = `400 ${s1}px ${LAB_FONT}`;
  g.fillText('GenAI', left, top + s1 * 0.76);
  top += s1 + gapText;
  g.font = `700 ${s2}px ${LAB_FONT}`;
  g.fillText('Innovation Lab', left, top + s2 * 0.76);
  g.restore();
}

/** Zeichnet ein Bild seitenverhältnisrichtig, zentriert, in ein Quadrat der Kantenlänge `size`. */
function drawFitted(g, im, cx, cy, size) {
  const s = Math.min(size / im.width, size / im.height);
  const w = im.width * s;
  const h = im.height * s;
  g.drawImage(im, cx - w / 2, cy - h / 2, w, h);
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function draw() {
  if (!board || !S || !px) return;
  const u = px / N;
  const g = ctx;
  const P = T();
  const art = A();
  const opt = OPT();
  g.clearRect(0, 0, px, px);

  // Grundfläche — gemalter Untergrund, falls vorhanden
  g.save();
  roundRect(g, 0, 0, px, px, 12);
  g.clip();
  g.fillStyle = P.bg;
  g.fillRect(0, 0, px, px);
  if (art?.board) g.drawImage(art.board, 0, 0, px, px);
  g.restore();

  // Raster
  if (opt.drawGrid !== false) {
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
    g.globalAlpha = isActive ? 1 : 0.62;
    const symbolArt = art?.symbols?.[t.vortex ? 'vortex' : t.symbol];
    if (symbolArt) {
      const im = symbolArt[t.vortex ? 'plain' : t.color] || symbolArt.plain;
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

  // Mittelstück — Dekoration, kein Spielelement
  const cx0 = 7 * u + 1;
  const cs = 2 * u - 2;
  const cr = u * 0.12;
  if (art?.center || opt.centerLogo === 'vortex') {
    g.fillStyle = P.center;
    roundRect(g, cx0, cx0, cs, cs, cr);
    g.fill();
    if (art?.center) drawFitted(g, art.center, 8 * u, 8 * u, cs * 0.9);
    else drawSymbol(g, 'vortex', 8 * u, 8 * u, u * 0.7, null);
  } else {
    drawGenAILab(g, cx0, cx0, cs, cr);
  }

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
  if (art?.wall) {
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

  // Zielvorschau: gestrichelter Umriss des Roboters dort, wo er zum Stehen käme.
  // Bewusst ein Umriss und kein gefüllter Punkt — gefüllte Formen sind auf
  // diesem Brett die gedruckten Zielfelder, das würde sich sonst beißen.
  if (selected !== null && canMove()) {
    const occ = new Set(robots);
    occ.delete(robots[selected]);
    const col = P.robot[S.robotIds[selected]];
    g.save();
    g.setLineDash([u * 0.12, u * 0.09]);
    g.lineWidth = Math.max(1.5, u * 0.055);
    g.strokeStyle = col;
    g.globalAlpha = 0.75;
    for (let d = 0; d < 4; d++) {
      const to = slide(board.walls, occ, robots[selected], d);
      if (to === robots[selected]) continue;
      const x = colOf(to) * u;
      const y = rowOf(to) * u;
      roundRect(g, x + u * 0.16, y + u * 0.16, u * 0.68, u * 0.68, u * 0.2);
      g.stroke();
    }
    g.restore();
  }

  // Roboter (animiert)
  for (let i = 0; i < robots.length; i++) {
    const goal = { r: rowOf(robots[i]), c: colOf(robots[i]) };
    if (!display[i]) display[i] = { ...goal };
    const d = display[i];
    d.r += (goal.r - d.r) * 0.28;
    d.c += (goal.c - d.c) * 0.28;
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
      // Spielstein: Schlagschatten trennt ihn vom gedruckten Brett.
      g.save();
      g.shadowColor = P.shadow;
      g.shadowBlur = u * 0.18;
      g.shadowOffsetY = u * 0.05;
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
  }
}

function loop() {
  stepPlayback();
  draw();
  tickTimer();
  const pos = $('playbackPos');
  if (pos && playback) pos.textContent = ` — Zug ${playback.i} von ${playback.moves.length}`;
  requestAnimationFrame(loop);
}

// ------------------------------------------------------------ Interaktion ---

const canMove = () => S && S.phase === 'demo' && S.demo?.playerId === myId && !playback;

canvas.addEventListener('click', (ev) => {
  if (!S || !board) return;
  const rect = canvas.getBoundingClientRect();
  const u = rect.width / N;
  const c = Math.floor((ev.clientX - rect.left) / u);
  const r = Math.floor((ev.clientY - rect.top) / u);
  if (r < 0 || r >= N || c < 0 || c >= N) return;
  const cell = r * N + c;
  const robots = robotPositions();

  const hit = robots.indexOf(cell);
  if (hit !== -1) {
    selected = selected === hit ? null : hit;
    return;
  }
  if (selected === null || !canMove()) return;

  // Klick auf ein erreichbares Feld = Zug in diese Richtung.
  const occ = new Set(robots);
  occ.delete(robots[selected]);
  for (let d = 0; d < 4; d++) {
    if (slide(board.walls, occ, robots[selected], d) === cell) {
      send({ t: 'move', robot: selected, dir: d });
      return;
    }
  }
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

$('touchPad').addEventListener('click', (ev) => {
  const b = ev.target.closest('button');
  if (!b || selected === null || !canMove()) return;
  send({ t: 'move', robot: selected, dir: Number(b.dataset.dir) });
});

// ------------------------------------------------------------ Seitenleiste --

function setPhaseText(text) {
  $('phaseText').textContent = text;
}

function tickTimer() {
  if (!S) return;
  const el = $('timer');
  const bar = $('timerBar');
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
        : S.settings.revealSeconds;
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
          ${t('demoHow', { n: S.robotIds.length })}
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
      const label = x.labelKey ? t(x.labelKey) : x.label;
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

loadThemeIndex().then(syncThemeSelect);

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

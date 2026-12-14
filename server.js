// Ricochet Robots — Spielserver.
//
//   npm install && npm start
//
// Serviert den Client aus ./public und betreibt die Räume über WebSockets.
// Der Server ist autoritativ: Zeiten, Gebote, Zugprüfung und das Optimum
// liegen ausschließlich hier.

import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';

import { Room } from './src/game.js';
import { aiStatus } from './src/ai.js';
import { askCells, askBoard } from './src/ai-vision.js';
import { builtinSet, validateSet, normalizeSet, learnProfile, trimSamples } from './src/boardsets.js';
import { makeCert, certExists, KEY_FILE, CRT_FILE } from './tools/make-cert.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dirname, 'public');
// Brettdaten, Solver und Brett-Erkennung liegen in ./src und werden von
// Server UND Browser gebraucht (die Scan-Seite rechnet im Gerät). Statt sie
// zu doppeln, wird ./src mit ausgeliefert — es sind reine ES-Module ohne
// Serverbezug, und so gibt es garantiert nur eine Wahrheit pro Datei.
const SRC = path.join(__dirname, 'src');
// 17384 statt des üblichen 8080: Auf einem Entwicklungsrechner ist 8080 fast
// immer schon vergeben — Tomcat, Jenkins, Docker-Weiterleitungen, Dev-Server.
// Die Zahl ist nicht zufällig (17 Zielfelder, 384 Anordnungen) und liegt in
// einem ruhigen Bereich: unterhalb von 49152, wo Windows die flüchtigen Ports
// vergibt, und auf keinem bekannten Dienst.
// Überschreiben mit der Umgebungsvariablen PORT.
const PORT = Number(process.env.PORT || 17384);
const HOST = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.md': 'text/markdown; charset=utf-8',
};

const THEMES_DIR = path.join(PUBLIC, 'themes');

/**
 * Die Theme-Liste wird bei jedem Aufruf aus dem Dateisystem gelesen: jeder
 * Unterordner von public/themes/ mit einer theme.json zählt. Damit muss man
 * beim Anlegen eines Designs keine Indexdatei pflegen — genau der Schritt,
 * den man garantiert vergisst.
 */
function themeIndex(res) {
  fs.readdir(THEMES_DIR, { withFileTypes: true }, (err, entries) => {
    // Mitgeliefert wird auch, welche Dateien tatsächlich da sind: So fragt der
    // Client nur vorhandene Bilder an, statt für jeden leeren Slot einen 404
    // in die Browserkonsole zu schreiben.
    const list = err
      ? []
      : entries
          .filter((e) => e.isDirectory() && fs.existsSync(path.join(THEMES_DIR, e.name, 'theme.json')))
          .map((e) => {
            let files = [];
            try {
              files = fs.readdirSync(path.join(THEMES_DIR, e.name));
            } catch {
              /* Ordner nicht lesbar — dann eben ohne Dateiliste */
            }
            return { id: e.name, files };
          })
          .sort((a, b) => a.id.localeCompare(b.id));
    res.writeHead(200, { 'content-type': MIME['.json'], 'cache-control': 'no-store' });
    res.end(JSON.stringify(list));
  });
}

// --- Brett-Sets und Lernen ---------------------------------------------------
//
// Ein Satz liegt als JSON in ./boardsets. Der eingebaute Originalsatz kommt
// aus dem Code und kann nicht gelöscht werden — sein Farbprofil aber schon,
// das liegt getrennt daneben. So bleibt die Geometrie unantastbar und nur das
// Aussehen lernt dazu.

// Über RR_SETS_DIR umlenkbar — Tests sollen nicht das echte, über Wochen
// gelernte Farbprofil mit Werten aus künstlichen Bildern überschreiben.
const SETS_DIR = process.env.RR_SETS_DIR || path.join(__dirname, 'boardsets');

function ensureSetsDir() {
  try {
    fs.mkdirSync(SETS_DIR, { recursive: true });
  } catch {
    /* dann eben nicht — Lernen fällt aus, Erkennen läuft weiter */
  }
}

function profilePath(id) {
  return path.join(SETS_DIR, `${id}.profile.json`);
}
function samplesPath(id) {
  return path.join(SETS_DIR, `${id}.samples.json`);
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

/** Alle Sätze: der eingebaute plus jede gültige Datei in ./boardsets. */
function loadSets() {
  const sets = [builtinSet()];
  let files = [];
  try {
    files = fs.readdirSync(SETS_DIR).filter((f) => f.endsWith('.json') && !f.includes('.profile.') && !f.includes('.samples.'));
  } catch {
    files = [];
  }
  for (const file of files) {
    const raw = readJson(path.join(SETS_DIR, file), null);
    if (!raw) {
      console.warn(`Brett-Set "${file}" übersprungen — Datei nicht lesbar.`);
      continue;
    }
    const problems = validateSet(raw);
    if (problems.length) {
      console.warn(`Brett-Set "${file}" übersprungen — ${problems.join('; ')}`);
      continue;
    }
    sets.push(normalizeSet(raw));
  }
  // Gelernte Profile überschreiben die mitgelieferten.
  for (const set of sets) {
    const learned = readJson(profilePath(set.id), null);
    if (learned?.palette) {
      set.profile = { palette: { ...set.profile.palette, ...learned.palette }, tuning: { ...set.profile.tuning, ...(learned.tuning || {}) } };
      set.samples = learned.samples || 0;
      set.learnedAt = learned.updated || null;
    }
  }
  return sets;
}

async function learn(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Nur POST' });
  try {
    const body = JSON.parse(await readBody(req));
    const setId = String(body.setId || 'original');
    const sets = loadSets();
    const set = sets.find((s) => s.id === setId);
    if (!set) return json(res, 404, { error: `Unbekannter Satz: ${setId}` });

    const incoming = (body.samples || [])
      .filter((s) => s && typeof s.color === 'string' && Number.isFinite(s.h) && Number.isFinite(s.s))
      .slice(0, 300)
      .map((s) => ({
        class: s.class === 'robot' ? 'robot' : 'printed',
        color: String(s.color).slice(0, 12),
        h: Math.round(s.h * 10) / 10,
        s: Math.round(s.s * 1000) / 1000,
        v: Math.round((s.v ?? 0) * 1000) / 1000,
      }));
    if (!incoming.length) return json(res, 400, { error: 'Keine brauchbaren Beispiele' });

    ensureSetsDir();
    const store = readJson(samplesPath(setId), { samples: [] });
    const all = trimSamples([...(store.samples || []), ...incoming]);
    fs.writeFileSync(samplesPath(setId), JSON.stringify({ samples: all }, null, 1));

    // Gelernt wird immer aus dem Grundprofil heraus, nie aus dem zuletzt
    // gelernten. Sonst wandern die Farbwerte über viele Durchgänge langsam
    // davon, ohne dass ein einzelner Schritt auffällig wäre.
    const base = builtinSet().profile;
    const { profile, report } = learnProfile(all, set.builtin ? base : set.profile);
    fs.writeFileSync(
      profilePath(setId),
      JSON.stringify({ ...profile, samples: all.length, updated: new Date().toISOString() }, null, 1)
    );

    return json(res, 200, { setId, samples: all.length, added: incoming.length, profile, report });
  } catch (err) {
    return json(res, 400, { error: String(err.message || err) });
  }
}

// --- Design aus einer Aufnahme ----------------------------------------------
//
// Der Browser zerlegt das Foto (public/theme-from-photo.js) und schickt
// fertige Bilder. Hier wird daraus ein Ordner unter public/themes/ — mehr
// nicht. Die theme.json schreibt der Server selbst aus geprüften Feldern
// zusammen: Was der Browser schickt, ist nie ein Grund, beliebiges JSON auf
// die Platte zu legen.

const THEME_NAME_MAX = 40;
const THEME_FILE_MAX = 6 * 1024 * 1024;
const COLOR_RE = /^#[0-9a-f]{6}$/i;
const FILE_RE = /^[a-z0-9][a-z0-9.-]{0,60}\.png$/;

/** "Mein Brett" -> "mein-brett" */
function slugify(name) {
  const s = String(name || '')
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, THEME_NAME_MAX);
  return s || 'foto';
}

const colorOrNull = (v) => (COLOR_RE.test(String(v || '')) ? String(v).toLowerCase() : null);

/** Nur Dateinamen durchlassen, die auch mitgeschickt wurden. */
function pickAssets(assets, have) {
  const out = {};
  const file = (v) => (typeof v === 'string' && FILE_RE.test(v) && have.has(v) ? v : null);
  if (file(assets.board)) out.board = assets.board;
  if (file(assets.center)) out.center = assets.center;
  if (file(assets.wall)) out.wall = assets.wall;

  const symbols = {};
  for (const [symbol, entry] of Object.entries(assets.symbols || {})) {
    if (!/^[a-z]{1,16}$/.test(symbol)) continue;
    if (typeof entry === 'string') {
      if (file(entry)) symbols[symbol] = entry;
      continue;
    }
    const byColor = {};
    for (const [color, f] of Object.entries(entry || {})) {
      if (!/^[a-z]{1,10}$/.test(color)) continue;
      if (file(f)) byColor[color] = f;
    }
    if (Object.keys(byColor).length) symbols[symbol] = byColor;
  }
  if (Object.keys(symbols).length) out.symbols = symbols;

  const robots = {};
  for (const [color, f] of Object.entries(assets.robots || {})) {
    if (!/^[a-z]{1,10}$/.test(color)) continue;
    if (file(f)) robots[color] = f;
  }
  if (Object.keys(robots).length) out.robots = robots;
  return out;
}

async function saveTheme(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Nur POST' });
  try {
    const body = JSON.parse(await readBody(req));
    const name = String(body.name || '').slice(0, THEME_NAME_MAX).trim() || 'Mein Brett';
    const id = slugify(body.id || name);
    const dir = path.join(THEMES_DIR, id);

    // Von Hand gebaute Designs nicht überschreiben. Ein zweites Foto desselben
    // Bretts darf das eigene Design aber ersetzen — sonst sammeln sich
    // "mein-brett-2", "mein-brett-3" an.
    const existing = readJson(path.join(dir, 'theme.json'), null);
    if (existing && !existing.fromPhoto) {
      return json(res, 409, { error: `Design "${id}" gibt es schon und stammt nicht aus einem Foto` });
    }

    const entries = Object.entries(body.files || {});
    if (!entries.length) return json(res, 400, { error: 'Keine Bilder dabei' });
    if (entries.length > 32) return json(res, 400, { error: 'Zu viele Bilder' });

    const images = [];
    for (const [file, dataUrl] of entries) {
      if (!FILE_RE.test(file)) return json(res, 400, { error: `Unzulässiger Dateiname: ${file}` });
      const m = String(dataUrl || '').match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/);
      if (!m) return json(res, 400, { error: `Keine PNG-Daten: ${file}` });
      const buf = Buffer.from(m[1], 'base64');
      if (buf.length > THEME_FILE_MAX) return json(res, 400, { error: `Bild zu groß: ${file}` });
      // Magische Zahl prüfen: Die Endung allein sagt nichts.
      if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) return json(res, 400, { error: `Kein PNG: ${file}` });
      images.push([file, buf]);
    }

    const have = new Set(images.map(([f]) => f));
    const assets = pickAssets(body.assets || {}, have);
    const target = {};
    for (const [color, v] of Object.entries(body.palette?.target || {})) {
      const c = colorOrNull(v);
      if (c && /^[a-z]{1,10}$/.test(color)) target[color] = c;
    }
    const palette = {};
    for (const key of ['bg', 'bgEdge', 'grid', 'wall', 'center']) {
      const c = colorOrNull(body.palette?.[key]);
      if (c) palette[key] = c;
    }
    if (Object.keys(target).length) palette.target = target;

    const manifest = {
      name,
      fromPhoto: true,
      created: new Date().toISOString(),
      setId: /^[a-z0-9-]{1,40}$/.test(String(body.setId || '')) ? String(body.setId) : undefined,
      palette,
      assets,
      options: { drawGrid: body.drawGrid === false ? false : undefined },
    };

    fs.mkdirSync(dir, { recursive: true });
    // Alte Bilder desselben Designs weg, sonst bleiben Zeichen stehen, die im
    // neuen Foto gar nicht mehr vorkommen.
    for (const old of fs.readdirSync(dir)) {
      if (old.endsWith('.png')) fs.unlinkSync(path.join(dir, old));
    }
    for (const [file, buf] of images) fs.writeFileSync(path.join(dir, file), buf);
    fs.writeFileSync(path.join(dir, 'theme.json'), JSON.stringify(manifest, null, 1));

    return json(res, 200, { id, name, files: images.length });
  } catch (err) {
    return json(res, 400, { error: String(err.message || err) });
  }
}

// --- KI-Auswertung ----------------------------------------------------------
//
// Der Browser schickt Bildausschnitte, der Server fragt das Modell. Der
// Schlüssel bleibt hier — im Browser wäre er für jeden im Netz sichtbar.

const AI_BODY_LIMIT = 12 * 1024 * 1024;

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > AI_BODY_LIMIT) {
        reject(new Error('Anfrage zu groß'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** "data:image/jpeg;base64,xxx" -> { media_type, data } */
function fromDataUrl(dataUrl) {
  const m = String(dataUrl || '').match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new Error('Bilddaten unbrauchbar');
  return { media_type: m[1], data: m[2] };
}

const json = (res, code, body) => {
  res.writeHead(code, { 'content-type': MIME['.json'], 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};

async function aiScan(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Nur POST' });
  try {
    const body = JSON.parse(await readBody(req));
    if (body.mode === 'cells') {
      const crops = (body.crops || []).slice(0, 10).map((c) => ({ id: String(c.id).slice(0, 12), ...fromDataUrl(c.image) }));
      const out = await askCells(crops);
      return json(res, 200, { mode: 'cells', ...out });
    }
    if (body.mode === 'board') {
      const out = await askBoard(fromDataUrl(body.image));
      return json(res, 200, { mode: 'board', ...out });
    }
    return json(res, 400, { error: 'Unbekannter Modus' });
  } catch (err) {
    // Die Meldung geht an die Oberfläche — sie soll sagen, was zu tun ist.
    return json(res, 502, { error: String(err.message || err) });
  }
}

/**
 * Mit HTTPS starten, wenn RR_HTTPS gesetzt ist.
 *
 * Der Grund ist allein die Kamera: Browser geben sie nur im sicheren Kontext
 * frei. Fürs Spielen im Heimnetz reicht HTTP vollkommen — fürs Scannen vom
 * Handy nicht.
 */
function createServer(handler) {
  if (!process.env.RR_HTTPS) return http.createServer(handler);
  if (!certExists()) {
    const made = makeCert({ quiet: true });
    if (!made.ok) {
      console.error('\n  HTTPS angefordert, aber kein Zertifikat vorhanden.\n');
      console.error('  ' + made.reason.replace(/\n/g, '\n  ') + '\n');
      console.error('  Ohne HTTPS läuft alles außer der Kamera auf dem Handy.\n');
      process.exit(1);
    }
  }
  return https.createServer({ key: fs.readFileSync(KEY_FILE), cert: fs.readFileSync(CRT_FILE) }, handler);
}

const server = createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === '/themes/index.json') return themeIndex(res);
  if (url.pathname === '/api/ai-status') return json(res, 200, aiStatus());
  if (url.pathname === '/api/ai-scan') return void aiScan(req, res);
  if (url.pathname === '/api/boardsets') return json(res, 200, loadSets());
  if (url.pathname === '/api/learn') return void learn(req, res);
  if (url.pathname === '/api/theme') return void saveTheme(req, res);
  let file = url.pathname === '/' ? '/index.html' : url.pathname;
  const clean = path.normalize(file).replace(/^(\.\.[/\\])+/, '');

  // /src/... kommt aus dem Quellordner, alles andere aus public/.
  const fromSrc = clean.startsWith(`${path.sep}src${path.sep}`) || clean.startsWith('/src/');
  const root = fromSrc ? __dirname : PUBLIC;
  const full = path.join(root, clean);
  if (!full.startsWith(PUBLIC) && !full.startsWith(SRC)) {
    res.writeHead(403).end('Verboten');
    return;
  }
  // Nur Module ausliefern, nichts anderes aus dem Quellordner.
  if (fromSrc && path.extname(full) !== '.js') {
    res.writeHead(403).end('Verboten');
    return;
  }
  fs.readFile(full, (err, data) => {
    if (err) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Nicht gefunden');
      return;
    }
    const headers = { 'content-type': MIME[path.extname(full)] || 'application/octet-stream' };
    // Theme-Dateien werden beim Gestalten ständig ersetzt — nichts zwischenspeichern,
    // sonst sieht man nach dem Austauschen eines Bildes weiter das alte.
    if (url.pathname.startsWith('/themes/')) headers['cache-control'] = 'no-cache, no-store';
    res.writeHead(200, headers);
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });

/** @type {Map<string, Room>} */
const rooms = new Map();
const ROOM_TTL = 1000 * 60 * 60 * 3;

function roomCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // ohne I und O
  let code;
  do {
    code = Array.from({ length: 4 }, () => letters[crypto.randomInt(letters.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function getRoom(code, create) {
  code = String(code || '').toUpperCase().slice(0, 6);
  let room = rooms.get(code);
  if (!room && create) {
    room = new Room(code);
    rooms.set(code, room);
  }
  if (room) room.lastSeen = Date.now();
  return room;
}

const send = (ws, msg) => {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
};

function broadcast(room, msg) {
  for (const client of wss.clients) {
    if (client.room === room) send(client, msg);
  }
}

function pushState(room) {
  broadcast(room, { t: 'state', state: room.statePayload() });
  room.dirty = false;
}

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString().slice(0, 4000));
    } catch {
      return;
    }
    handle(ws, msg);
  });

  ws.on('close', () => {
    if (ws.room && ws.playerId) {
      ws.room.disconnect(ws.playerId);
      pushState(ws.room);
    }
  });
});

function handle(ws, msg) {
  // --- Raum betreten -------------------------------------------------------
  if (msg.t === 'join') {
    const wantsNew = !msg.code;
    const code = wantsNew ? roomCode() : String(msg.code).toUpperCase();
    const room = getRoom(code, wantsNew);
    if (!room) {
      send(ws, { t: 'error', key: 'errNoRoom', params: { code } });
      return;
    }
    const playerId = String(msg.playerId || '').slice(0, 40) || crypto.randomUUID();
    const name = String(msg.name || '').slice(0, 20).trim() || 'Gast';

    ws.room = room;
    ws.playerId = playerId;
    room.addPlayer(playerId, name);

    send(ws, { t: 'joined', code: room.code, playerId });
    if (room.board) send(ws, { t: 'board', board: room.boardPayload() });
    pushState(room);
    return;
  }

  const room = ws.room;
  if (!room) return;
  const isHost = room.hostId === ws.playerId;
  let error = null;

  switch (msg.t) {
    case 'start':
      if (!isHost) error = { key: 'errHostStart' };
      else {
        room.startGame();
        broadcast(room, { t: 'board', board: room.boardPayload() });
      }
      break;

    case 'settings':
      if (!isHost) error = { key: 'errHostSettings' };
      else {
        const s = room.settings;
        const num = (v, lo, hi, cur) => {
          const n = Math.floor(Number(v));
          return Number.isFinite(n) && n >= lo && n <= hi ? n : cur;
        };
        s.bidSeconds = num(msg.bidSeconds, 5, 300, s.bidSeconds);
        s.demoSeconds = num(msg.demoSeconds, 5, 300, s.demoSeconds);
        s.maxOptimum = num(msg.maxOptimum, 3, 10, s.maxOptimum);
        if (typeof msg.silver === 'boolean') s.silver = msg.silver;
        if (typeof msg.scratchpad === 'boolean') s.scratchpad = msg.scratchpad;
        room.note('logSettings');
      }
      break;

    case 'bid':
      error = room.bid(ws.playerId, msg.n);
      break;

    case 'move':
      error = room.move(ws.playerId, msg.robot, msg.dir);
      break;

    case 'undo':
      error = room.undoMove(ws.playerId);
      break;

    case 'giveup':
      error = room.giveUp(ws.playerId);
      break;

    case 'skip':
      error = room.skipWait(ws.playerId);
      break;

    case 'chat': {
      const text = String(msg.text || '').slice(0, 200).trim();
      const p = room.players.get(ws.playerId);
      if (text && p) {
        room.chat.push({ at: Date.now(), name: p.name, text });
        if (room.chat.length > 100) room.chat.shift();
        room.dirty = true;
      }
      break;
    }

    case 'rename': {
      const p = room.players.get(ws.playerId);
      const name = String(msg.name || '').slice(0, 20).trim();
      if (p && name) {
        p.name = name;
        room.dirty = true;
      }
      break;
    }

    default:
      return;
  }

  if (error) send(ws, { t: 'error', key: error.key, params: error.params || {} });
  if (room.dirty) pushState(room);
}

// --- Takt: Fristen prüfen und Änderungen verteilen --------------------------
setInterval(() => {
  for (const [code, room] of rooms) {
    room.tick();
    if (room.dirty) pushState(room);
    const anyone = [...wss.clients].some((c) => c.room === room);
    if (!anyone && Date.now() - (room.lastSeen || 0) > ROOM_TTL) rooms.delete(code);
    if (anyone) room.lastSeen = Date.now();
  }
}, 250);

// Tote Verbindungen aufräumen.
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);

/**
 * Alle IPv4-Adressen dieses Rechners, unter denen der Server erreichbar ist.
 * Heimnetz-Adressen (192.168.x) zuerst — Docker-, WSL- und VPN-Adapter melden
 * sich sonst gern als Erste und schicken einen auf die falsche Fährte.
 */
function localAddresses() {
  const out = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if ((a.family === 'IPv4' || a.family === 4) && !a.internal) out.push({ name, address: a.address });
    }
  }
  const rank = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : 2);
  return out.sort((a, b) => rank(a.address) - rank(b.address));
}

server.listen(PORT, HOST, () => {
  const nets = localAddresses();
  const scheme = process.env.RR_HTTPS ? 'https' : 'http';
  console.log('\n  Ricochet Robots läuft.\n');
  console.log(`  Auf diesem Rechner   ${scheme}://localhost:${PORT}`);
  if (nets.length) {
    for (const { name, address } of nets) {
      console.log(`  Im Netzwerk          ${scheme}://${address}:${PORT}   (${name})`);
    }
    console.log('\n  Mitspieler im selben Netz öffnen eine der Netzwerk-Adressen.');
    console.log('  Kommen sie nicht durch, blockiert fast immer die Windows-Firewall:');
    console.log('  Node.js für PRIVATE Netzwerke freigeben.\n');
    if (scheme === 'https') {
      console.log('  Das Zertifikat ist selbstsigniert: Beim ersten Aufruf warnt der Browser.');
      console.log('  "Erweitert" und dann fortfahren — danach merkt er es sich.\n');
    } else {
      console.log('  Zum Scannen mit der Handykamera braucht es HTTPS:  npm run start:https\n');
    }
  } else {
    console.log('\n  Keine Netzwerkadresse gefunden — nur lokal erreichbar.\n');
  }
});

// Ein belegter Port ist der häufigste Startfehler, und Node meldet ihn mit
// einem Stapelauszug, in dem die eigentliche Auskunft untergeht.
//
// Der Lauscher muss an BEIDEN hängen: ws reicht Fehler des HTTP-Servers an
// seine eigene Instanz weiter, und ein dort unbehandeltes 'error' wirft —
// noch bevor der Lauscher am HTTP-Server zum Zug käme.
let reported = false;
const startupError = (err) => {
  if (reported) return;
  reported = true;
  if (err.code === 'EADDRINUSE') {
    console.error(`\n  Port ${PORT} ist schon belegt — ein anderes Programm hört dort.\n`);
    console.error('  Einen anderen Port nehmen:');
    console.error(`      PowerShell   $env:PORT=17385; npm start`);
    console.error(`      cmd          set PORT=17385 && npm start\n`);
    console.error('  Wer den Port belegt, zeigt in der PowerShell:');
    console.error(`      Get-Process -Id (Get-NetTCPConnection -LocalPort ${PORT}).OwningProcess\n`);
  } else if (err.code === 'EACCES') {
    console.error(`\n  Keine Berechtigung für Port ${PORT}. Ports unter 1024 brauchen erhöhte Rechte.\n`);
  } else {
    console.error('\n  Server konnte nicht starten:', err.message, '\n');
  }
  process.exit(1);
};

server.on('error', startupError);
wss.on('error', startupError);

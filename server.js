// Ricochet Robots — Spielserver.
//
//   npm install && npm start
//
// Serviert den Client aus ./public und betreibt die Räume über WebSockets.
// Der Server ist autoritativ: Zeiten, Gebote, Zugprüfung und das Optimum
// liegen ausschließlich hier.

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';

import { Room } from './src/game.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 8080);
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

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === '/themes/index.json') return themeIndex(res);
  let file = url.pathname === '/' ? '/index.html' : url.pathname;
  const full = path.join(PUBLIC, path.normalize(file).replace(/^(\.\.[/\\])+/, ''));
  if (!full.startsWith(PUBLIC)) {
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
  console.log('\n  Ricochet Robots läuft.\n');
  console.log(`  Auf diesem Rechner   http://localhost:${PORT}`);
  if (nets.length) {
    for (const { name, address } of nets) {
      console.log(`  Im Netzwerk          http://${address}:${PORT}   (${name})`);
    }
    console.log('\n  Mitspieler im selben Netz öffnen eine der Netzwerk-Adressen.');
    console.log('  Kommen sie nicht durch, blockiert fast immer die Windows-Firewall:');
    console.log('  Node.js für PRIVATE Netzwerke freigeben.\n');
  } else {
    console.log('\n  Keine Netzwerkadresse gefunden — nur lokal erreichbar.\n');
  }
});

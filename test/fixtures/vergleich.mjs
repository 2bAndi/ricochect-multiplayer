// Stellt Foto und erkannte Stellung nebeneinander.
//
// Das ist die ehrlichste Prüfung: Nicht eine Punktzahl behauptet, dass die
// Erkennung stimmt, sondern man sieht es. Links der Ausschnitt aus dem Foto,
// rechts das Brett, das die Software daraus gelesen hat — gleiche Ausrichtung,
// gleiche Größe.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require_ = createRequire(import.meta.url);
const { chromium } = require_('/opt/npm-tools/node_modules/playwright');
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..', '..');
const PORT = 17396;
// Von außen setzbar, damit sich die echten Brett-Sätze prüfen lassen.
const SETS_DIR = process.env.RR_SETS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'rr-sets-'));

const photos = process.argv.slice(2, -1);
const outFile = process.argv[process.argv.length - 1];

const SERVE = path.join(ROOT, 'public', '_fotos');
fs.mkdirSync(SERVE, { recursive: true });
const names = photos.map((p, i) => {
  const name = `f${i}.jpg`;
  fs.copyFileSync(p, path.join(SERVE, name));
  return name;
});

const server = spawn(process.execPath, ['server.js'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', RR_SETS_DIR: SETS_DIR },
  stdio: ['ignore', 'pipe', 'pipe'],
});
await new Promise((r) => server.stdout.on('data', (d) => d.toString().includes('läuft') && r()));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1180, height: 620 * photos.length + 20 } });
page.on('pageerror', (e) => console.log('Seitenfehler:', e.message));
await page.goto(`http://127.0.0.1:${PORT}/__leer`);

const report = await page.evaluate(async (names) => {
  const { recognize, loadBoardSets } = await import('/recognize.js');
  // Ohne das kennt die Erkennung nur den eingebauten Satz.
  await loadBoardSets(true);
  const { drawSymbol, roundRect } = await import('/draw-bits.js');

  document.body.style.cssText =
    'margin:0;background:#0b0e14;color:#e6e9ef;font:13px ui-sans-serif,system-ui,sans-serif';

  const load = (url) =>
    new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = url;
    });

  function boardBounds(img) {
    const W = 240;
    const H = Math.round((img.height / img.width) * W);
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, W, H);
    const d = g.getImageData(0, 0, W, H).data;
    const rows = new Float32Array(H);
    const cols = new Float32Array(W);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const p = (y * W + x) * 4;
        const l = (d[p] + d[p + 1] + d[p + 2]) / 3;
        rows[y] += l / W;
        cols[x] += l / H;
      }
    const span = (arr) => {
      let lo = Infinity, hi = -Infinity;
      for (const v of arr) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      const t = lo + (hi - lo) * 0.45;
      let best = null, start = -1;
      for (let i = 0; i <= arr.length; i++) {
        const on = i < arr.length && arr[i] >= t;
        if (on && start < 0) start = i;
        if (!on && start >= 0) { if (!best || i - start > best[1] - best[0]) best = [start, i]; start = -1; }
      }
      return best || [0, arr.length];
    };
    const [y0, y1] = span(rows);
    const [x0, x1] = span(cols);
    return { x: (x0 / W) * img.width, y: (y0 / H) * img.height, w: ((x1 - x0) / W) * img.width, h: ((y1 - y0) / H) * img.height };
  }

  const ROBOT_COL = { red: '#e5484d', green: '#30a46c', blue: '#3b9bff', yellow: '#ffb224', silver: '#c3c9d4' };
  const TARGET_COL = { red: '#e5484d', green: '#30a46c', blue: '#3b9bff', yellow: '#ffb224' };

  function renderBoard(g, px, board, robots) {
    const u = px / 16;
    g.fillStyle = '#141821';
    g.fillRect(0, 0, px, px);
    g.strokeStyle = 'rgba(255,255,255,0.07)';
    g.lineWidth = 1;
    g.beginPath();
    for (let i = 1; i < 16; i++) {
      g.moveTo(Math.round(i * u) + 0.5, 0); g.lineTo(Math.round(i * u) + 0.5, px);
      g.moveTo(0, Math.round(i * u) + 0.5); g.lineTo(px, Math.round(i * u) + 0.5);
    }
    g.stroke();

    for (const t of board.targets) {
      const x = (t.cell % 16) * u, y = Math.floor(t.cell / 16) * u;
      const col = t.vortex ? null : TARGET_COL[t.color];
      if (col) { g.globalAlpha = 0.12; g.fillStyle = col; g.fillRect(x + 1, y + 1, u - 2, u - 2); g.globalAlpha = 1; }
      g.globalAlpha = 0.75;
      drawSymbol(g, t.vortex ? 'vortex' : t.symbol, x + u / 2, y + u / 2, u * 0.3, col);
      g.globalAlpha = 1;
    }

    g.fillStyle = '#2a3140';
    roundRect(g, 7 * u + 1, 7 * u + 1, 2 * u - 2, 2 * u - 2, u * 0.12);
    g.fill();

    const seen = new Set();
    g.strokeStyle = '#e8e4da'; g.lineCap = 'round'; g.lineWidth = Math.max(2, u * 0.14);
    g.beginPath();
    const seg = (a, b, c2, d2) => { const k = `${a}|${b}|${c2}|${d2}`; if (seen.has(k)) return; seen.add(k); g.moveTo(a, b); g.lineTo(c2, d2); };
    for (let cell = 0; cell < 256; cell++) {
      const r = Math.floor(cell / 16), c2 = cell % 16;
      if ((r === 7 || r === 8) && (c2 === 7 || c2 === 8)) continue;
      const x = c2 * u, y = r * u, w = board.walls[cell];
      if (w & 1) seg(x, y, x + u, y);
      if (w & 2) seg(x + u, y, x + u, y + u);
      if (w & 4) seg(x, y + u, x + u, y + u);
      if (w & 8) seg(x, y, x, y + u);
    }
    g.stroke();

    for (const [id, cell] of Object.entries(robots || {})) {
      if (cell === null || cell === undefined) continue;
      const x = (cell % 16) * u, y = Math.floor(cell / 16) * u;
      g.fillStyle = ROBOT_COL[id] || '#fff';
      roundRect(g, x + u * 0.14, y + u * 0.14, u * 0.72, u * 0.72, u * 0.2);
      g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = Math.max(1, u * 0.05);
      roundRect(g, x + u * 0.14, y + u * 0.14, u * 0.72, u * 0.72, u * 0.2);
      g.stroke();
    }
  }

  const out = [];
  for (const name of names) {
    const img = await load('/_fotos/' + name);
    const b = boardBounds(img);
    const side = Math.min(b.w, b.h);
    const sx = b.x + (b.w - side) / 2, sy = b.y + (b.h - side) / 2;

    const N = 1024;
    const work = document.createElement('canvas');
    work.width = N; work.height = N;
    const wg = work.getContext('2d', { willReadFrequently: true });
    wg.imageSmoothingQuality = 'high';
    wg.drawImage(img, sx, sy, side, side, 0, 0, N, N);
    const res = recognize(wg.getImageData(0, 0, N, N));

    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:10px;padding:10px;align-items:flex-start';

    const left = document.createElement('canvas');
    left.width = 560; left.height = 560;
    left.style.cssText = 'width:560px;height:560px;border-radius:8px';
    left.getContext('2d').drawImage(work, 0, 0, 560, 560);

    const right = document.createElement('canvas');
    right.width = 560; right.height = 560;
    right.style.cssText = 'width:560px;height:560px;border-radius:8px';
    if (res.board) renderBoard(right.getContext('2d'), 560, res.board, res.robots);

    const caption = document.createElement('div');
    caption.style.cssText = 'position:absolute;margin:-24px 0 0 8px;font-weight:600;text-shadow:0 1px 3px #000';
    row.append(left, right);
    document.body.append(row);

    const info = document.createElement('div');
    info.style.cssText = 'padding:0 10px 14px;color:#8b93a5';
    info.textContent =
      `${name}  ·  ${res.board ? res.board.layout : 'kein Brett'}  ·  ${res.match.hits} Treffer, Abstand ${res.match.margin.toFixed(1)}` +
      `  ·  ${res.match.confident ? 'SICHER' : 'unsicher'}  ·  Raster ${res.frame.grid.quality.toFixed(2)}`;
    document.body.append(info);

    out.push({
      name,
      layout: res.board ? res.board.layout : null,
      hits: res.match.hits,
      margin: +res.match.margin.toFixed(1),
      confident: res.match.confident,
      robots: res.robots,
      problems: res.problems.map((p) => p.key + (p.color ? ':' + p.color : '')),
    });
  }
  return out;
}, names);

await page.screenshot({ path: outFile, fullPage: true });
console.log(JSON.stringify(report, null, 1));
console.log('\nBild:', outFile);

await browser.close();
server.kill();
fs.rmSync(SERVE, { recursive: true, force: true });
if (!process.env.RR_SETS_DIR) fs.rmSync(SETS_DIR, { recursive: true, force: true });

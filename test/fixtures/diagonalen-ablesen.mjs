// Liest die Schrägen eines Bretts aus einem Foto und rechnet sie auf
// Plättchenkoordinaten zurück.
//
// Das geht nur, WEIL die Anordnung vorher erkannt wurde. Dann sind die 17
// Zielpositionen bekannt — und jedes übrige farbige Feld auf einem Brett ohne
// Figuren muss eine Schräge sein. Dieselbe Umkehrung wie bei den Robotern:
// Das Brett erklärt das Bild, nicht umgekehrt.
//
// Die Richtung ("/" oder "\") kommt aus der Lage der farbigen Pixel im Feld.
// Steigt x mit y, liegt der Balken von oben links nach unten rechts, also "\".
//
//   node test/fixtures/diagonalen-ablesen.mjs foto.jpg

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
const PORT = 17389;
const SETS_DIR = process.env.RR_SETS_DIR || path.join(ROOT, 'boardsets');

const foto = process.argv[2];
if (!foto) {
  console.log('Aufruf: node test/fixtures/diagonalen-ablesen.mjs <foto.jpg>');
  process.exit(1);
}

const SERVE = path.join(ROOT, 'public', '_fotos');
fs.mkdirSync(SERVE, { recursive: true });
fs.copyFileSync(foto, path.join(SERVE, 'f.jpg'));

const server = spawn(process.execPath, ['server.js'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', RR_SETS_DIR: SETS_DIR },
  stdio: ['ignore', 'pipe', 'pipe'],
});
await new Promise((r) => server.stdout.on('data', (d) => d.toString().includes('läuft') && r()));

const browser = await chromium.launch();
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('Seitenfehler:', e.message));
await page.goto(`http://127.0.0.1:${PORT}/__leer`);

const out = await page.evaluate(async () => {
  const { recognize, loadBoardSets } = await import('/recognize.js');
  const { rgbToHsv } = await import('/vision.js');
  const { cornerOf } = await import('/src/fingerprint.js');
  await loadBoardSets(true);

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

  const img = await load('/_fotos/f.jpg');
  const b = boardBounds(img);
  const side = Math.min(b.w, b.h);
  const N = 1024;
  const c = document.createElement('canvas');
  c.width = N;
  c.height = N;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, b.x + (b.w - side) / 2, b.y + (b.h - side) / 2, side, side, 0, 0, N, N);
  const data = g.getImageData(0, 0, N, N);
  const res = recognize(data);
  if (!res.board) return { fehler: 'kein Brett erkannt' };

  const grid = res.frame.grid;
  const zielFelder = new Set(res.board.targets.map((t) => t.cell));

  /** Lage der farbigen Pixel im Feld: "/" oder "\" samt Deutlichkeit. */
  function richtung(cell) {
    const row = Math.floor(cell / 16);
    const col = cell % 16;
    const x0 = Math.round(grid.xs[col]);
    const x1 = Math.round(grid.xs[col + 1]);
    const y0 = Math.round(grid.ys[row]);
    const y1 = Math.round(grid.ys[row + 1]);
    let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const p = (y * N + x) * 4;
        const { s, v } = rgbToHsv(data.data[p], data.data[p + 1], data.data[p + 2]);
        if (s < 0.38 || v < 0.18) continue;
        const u = x - x0, w = y - y0;
        n++; sx += u; sy += w; sxx += u * u; syy += w * w; sxy += u * w;
      }
    }
    if (n < 12) return { orient: null, n };
    const mx = sx / n, my = sy / n;
    const cxx = sxx / n - mx * mx;
    const cyy = syy / n - my * my;
    const cxy = sxy / n - mx * my;
    // Korrelation: +1 heißt streng "\", -1 streng "/".
    const r = cxy / Math.sqrt(Math.max(1e-9, cxx * cyy));
    return { orient: r > 0 ? '\\' : '/', korrelation: +r.toFixed(2), n };
  }

  /** Brettfeld -> (Plättchen, qx, qy) anhand der erkannten Anordnung. */
  const teile = res.board.layout.split(' ').map((p) => {
    const [face, pos] = p.split('@');
    return { face, qPos: Number(pos) };
  });
  function zuQuadrant(cell) {
    const qPos = cornerOf(cell);
    const teil = teile.find((t) => t.qPos === qPos);
    const x = cell % 16;
    const y = Math.floor(cell / 16);
    const S = 16;
    let qx, qy;
    if (qPos === 0) { qx = x; qy = y; }
    else if (qPos === 1) { qy = S - 1 - x; qx = y; }
    else if (qPos === 2) { qx = S - 1 - x; qy = S - 1 - y; }
    else { qy = x; qx = S - 1 - y; }
    return { face: teil.face, qPos, qx, qy };
  }

  const fund = [];
  for (const cc of res.frame.colored) {
    if (zielFelder.has(cc.cell)) continue;
    const r = richtung(cc.cell);
    const q = zuQuadrant(cc.cell);
    fund.push({
      feld: String.fromCharCode(65 + (cc.cell % 16)) + (Math.floor(cc.cell / 16) + 1),
      cell: cc.cell,
      farbe: cc.color,
      anteil: +cc.fraction.toFixed(3),
      ...r,
      ...q,
    });
  }

  return {
    layout: res.board.layout,
    satz: res.set.id,
    treffer: res.match.hits,
    sicher: res.match.confident,
    farbigeFelder: res.frame.colored.length,
    zielFelder: zielFelder.size,
    fund,
  };
});

if (out.fehler) {
  console.log('Fehler:', out.fehler);
} else {
  console.log(`\nAnordnung: ${out.layout}  (Satz ${out.satz}, ${out.treffer} Treffer, sicher: ${out.sicher})`);
  console.log(`${out.farbigeFelder} farbige Felder, davon ${out.zielFelder} Zielpositionen\n`);
  console.log(`${out.fund.length} Felder bleiben übrig — das sollten die Schrägen sein:\n`);
  console.log('feld  farbe    Richtung  Korr.  Pixel  Anteil   ->  Plättchen (qx,qy) in Ecke');
  for (const f of out.fund) {
    console.log(
      `${f.feld.padEnd(5)} ${String(f.farbe).padEnd(8)} ${String(f.orient ?? '?').padEnd(9)} ` +
        `${String(f.korrelation ?? '-').padStart(5)}  ${String(f.n).padStart(5)}  ${String(f.anteil).padStart(6)}   ->  ` +
        `${f.face} (${f.qx},${f.qy}) Ecke ${f.qPos}`
    );
  }

  // Nach Plättchenseite gruppiert, als Datenzeilen zum Übernehmen.
  const proFace = {};
  for (const f of out.fund) {
    if (!f.orient) continue;
    // Beim Zusammenlegen dreht sich die Richtung mit: zurückdrehen.
    const roh = f.qPos % 2 === 0 ? f.orient : f.orient === '/' ? '\\' : '/';
    (proFace[f.face] ||= []).push(`[${f.qx},${f.qy},"${roh === '\\' ? '\\\\' : roh}","${f.farbe}"]`);
  }
  console.log('\nAls Daten (Richtung auf die Plättchenlage zurückgedreht):\n');
  for (const [face, zeilen] of Object.entries(proFace)) {
    console.log(`  "${face}": "diagonals": [${zeilen.join(',')}]`);
  }
}

await browser.close();
server.kill();
fs.rmSync(SERVE, { recursive: true, force: true });

// Lässt die Erkennung über echte Fotos laufen und berichtet, was sie sieht.
//
// Zweck: herausfinden, ob die hinterlegten Plättchendaten überhaupt zu dem
// Brett passen, das fotografiert wurde. Wenn nicht, hilft kein Feintuning an
// Farbschwellen — dann fehlt schlicht der richtige Satz.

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
const PORT = 17391;
// Von außen setzbar, damit sich die echten Brett-Sätze prüfen lassen.
const SETS_DIR = process.env.RR_SETS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'rr-sets-'));

const photos = process.argv.slice(2);
if (!photos.length) {
  console.log('Aufruf: node test/fixtures/echtfoto.mjs <bild.jpg> [...]');
  process.exit(1);
}

// Fotos vorübergehend ausliefern, damit der Browser sie laden kann.
const SERVE = path.join(ROOT, 'public', '_fotos');
fs.mkdirSync(SERVE, { recursive: true });
const names = photos.map((p, i) => {
  const name = `f${i}${path.extname(p) || '.jpg'}`;
  fs.copyFileSync(p, path.join(SERVE, name));
  return { name, source: p };
});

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

const out = await page.evaluate(async (names) => {
  const { recognize, loadBoardSets } = await import('/recognize.js');
  // Ohne das kennt die Erkennung nur den eingebauten Satz.
  await loadBoardSets(true);
  const { analyzeFrame } = await import('/vision.js');

  const load = (url) =>
    new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = url;
    });

  /**
   * Findet das Brett im Bild: Es ist die große helle Fläche vor dem dunklen
   * Tisch. Zeilen- und Spaltenmittelwerte reichen dafür völlig.
   */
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
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const p = (y * W + x) * 4;
        const l = (d[p] + d[p + 1] + d[p + 2]) / 3;
        rows[y] += l / W;
        cols[x] += l / H;
      }
    }
    const span = (arr) => {
      let lo = Infinity;
      let hi = -Infinity;
      for (const v of arr) {
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
      const t = lo + (hi - lo) * 0.45;
      let best = null;
      let start = -1;
      for (let i = 0; i <= arr.length; i++) {
        const on = i < arr.length && arr[i] >= t;
        if (on && start < 0) start = i;
        if (!on && start >= 0) {
          if (!best || i - start > best[1] - best[0]) best = [start, i];
          start = -1;
        }
      }
      return best || [0, arr.length];
    };
    const [y0, y1] = span(rows);
    const [x0, x1] = span(cols);
    return {
      x: (x0 / W) * img.width,
      y: (y0 / H) * img.height,
      w: ((x1 - x0) / W) * img.width,
      h: ((y1 - y0) / H) * img.height,
    };
  }

  const results = [];
  for (const { name } of names) {
    const img = await load('/_fotos/' + name);
    const b = boardBounds(img);

    // Auf ein Quadrat bringen: Das Brett IST quadratisch, also die kürzere
    // Kante nehmen und mittig ausschneiden.
    const side = Math.min(b.w, b.h);
    const sx = b.x + (b.w - side) / 2;
    const sy = b.y + (b.h - side) / 2;

    const N = 1024;
    const c = document.createElement('canvas');
    c.width = N;
    c.height = N;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, sx, sy, side, side, 0, 0, N, N);
    const data = g.getImageData(0, 0, N, N);

    const frame = analyzeFrame(data);
    const res = recognize(data);

    results.push({
      name,
      bild: `${img.width}x${img.height}`,
      brett: `x${Math.round(b.x)} y${Math.round(b.y)} ${Math.round(b.w)}x${Math.round(b.h)}`,
      rasterQualitaet: +frame.grid.quality.toFixed(2),
      rasterOk: frame.grid.ok,
      farbigeFelder: frame.colored.length,
      farbenVerteilung: frame.colored.reduce((a, x) => ((a[x.color] = (a[x.color] || 0) + 1), a), {}),
      silber: frame.silver,
      treffer: res.match.hits,
      punkte: +res.match.score.toFixed(1),
      abstand: +res.match.margin.toFixed(1),
      sicher: res.match.confident,
      bestesLayout: res.board ? res.board.layout : null,
      // Die gefundenen farbigen Felder als Raster — damit man sieht, ob die
      // Positionen überhaupt plausibel sind.
      gefunden: frame.colored
        .map((x) => `${String.fromCharCode(65 + (x.cell % 16))}${Math.floor(x.cell / 16) + 1}:${x.color}`)
        .sort(),
    });
  }
  return results;
}, names);

for (const r of out) {
  console.log(`\n=== ${r.name} (${r.bild}) ===`);
  console.log(`Brett im Bild:    ${r.brett}`);
  console.log(`Rasterqualität:   ${r.rasterQualitaet} ${r.rasterOk ? '(ok)' : '(ZU SCHWACH)'}`);
  console.log(`Farbige Felder:   ${r.farbigeFelder}  ${JSON.stringify(r.farbenVerteilung)}`);
  console.log(`Silberkandidat:   ${r.silber === null ? 'keiner' : r.silber}`);
  console.log(`Abgleich:         ${r.treffer} Treffer, ${r.punkte} Punkte, Abstand ${r.abstand}, sicher: ${r.sicher}`);
  console.log(`Bestes Layout:    ${r.bestesLayout}`);
  console.log(`Gefunden:         ${r.gefunden.join(' ')}`);
}

await browser.close();
server.kill();
fs.rmSync(SERVE, { recursive: true, force: true });
if (!process.env.RR_SETS_DIR) fs.rmSync(SETS_DIR, { recursive: true, force: true });

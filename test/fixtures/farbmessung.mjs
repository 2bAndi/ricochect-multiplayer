// Misst die tatsächlichen Farbtöne eines fotografierten Bretts.
//
// Ohne diese Messung ist jede Schwelle geraten. Gemessen wird nicht der
// Mittelwert je Feld, sondern die Verteilung der kräftig gefärbten Pixel über
// den Farbkreis — dort zeichnen sich die vier Druckfarben als Häufungen ab.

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
const PORT = 17392;
const SETS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-sets-'));

const photos = process.argv.slice(2);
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
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('Seitenfehler:', e.message));
await page.goto(`http://127.0.0.1:${PORT}/__leer`);

const out = await page.evaluate(async (names) => {
  const { rgbToHsv } = await import('/vision.js');
  const load = (url) =>
    new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = url;
    });

  const results = [];
  for (const name of names) {
    const img = await load('/_fotos/' + name);
    const N = 900;
    const c = document.createElement('canvas');
    c.width = N;
    c.height = Math.round((img.height / img.width) * N);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height).data;

    // Histogramm über den Farbkreis, in 5-Grad-Schritten, nur kräftige Pixel.
    const bins = new Float64Array(72);
    const satSum = new Float64Array(72);
    let strong = 0;
    let total = 0;
    for (let i = 0; i < d.length; i += 4) {
      total++;
      const { h, s, v } = rgbToHsv(d[i], d[i + 1], d[i + 2]);
      if (s < 0.3 || v < 0.18) continue;
      strong++;
      const b = Math.floor(h / 5) % 72;
      bins[b]++;
      satSum[b] += s;
    }

    // Häufungen finden: Spitzen im Histogramm, die deutlich über dem
    // Durchschnitt liegen und mindestens 15 Grad auseinander.
    const avg = strong / 72;
    const peaks = [];
    for (let b = 0; b < 72; b++) {
      const v = bins[b];
      if (v < avg * 1.5 || v < strong * 0.01) continue;
      const left = bins[(b + 71) % 72];
      const right = bins[(b + 1) % 72];
      if (v >= left && v >= right) peaks.push({ hue: b * 5 + 2.5, anteil: v / strong, sat: satSum[b] / v });
    }
    peaks.sort((a, b) => b.anteil - a.anteil);

    results.push({
      name,
      bild: `${img.width}x${img.height}`,
      kraeftigePixel: +((strong / total) * 100).toFixed(1),
      spitzen: peaks.slice(0, 10).map((p) => ({
        farbton: Math.round(p.hue),
        anteil: +(p.anteil * 100).toFixed(1),
        saettigung: +p.sat.toFixed(2),
      })),
      histogramm: Array.from(bins, (v, i) => (v / strong > 0.004 ? `${i * 5}:${((v / strong) * 100).toFixed(1)}` : null))
        .filter(Boolean)
        .join(' '),
    });
  }
  return results;
}, names);

for (const r of out) {
  console.log(`\n=== ${r.name} (${r.bild}) ===`);
  console.log(`Kräftig gefärbte Pixel: ${r.kraeftigePixel} % des Bildes`);
  console.log('Häufungen (Farbton / Anteil an allen kräftigen Pixeln / Sättigung):');
  for (const p of r.spitzen) console.log(`   ${String(p.farbton).padStart(3)}°   ${String(p.anteil).padStart(5)} %   s=${p.saettigung}`);
  console.log(`Verteilung: ${r.histogramm}`);
}

await browser.close();
server.kill();
fs.rmSync(SERVE, { recursive: true, force: true });
fs.rmSync(SETS_DIR, { recursive: true, force: true });

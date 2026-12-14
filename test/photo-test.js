// Erkennung an ECHTEN Fotos.
//
// Die synthetischen Tests prüfen, ob die Verfahren rechnen. Sie können aber
// nicht prüfen, ob sie zur Wirklichkeit passen — das hat sich beim Aufbau
// deutlich gezeigt: Der Grünton eines echten Bretts lag weit außerhalb des
// Bereichs, den die synthetischen Bilder nahelegten, und die fünfte Figur ist
// in Wirklichkeit schwarz statt silbern. Beides war an künstlichen Bildern
// nicht zu bemerken.
//
// Deshalb liegen hier zwei echte Aufnahmen desselben Bretts, 90 Grad
// gegeneinander gedreht aufgenommen. Daraus folgt eine Prüfung, die ohne
// jede Handarbeit auskommt und trotzdem hart ist:
//
//   Beide Aufnahmen müssen dieselbe Stellung ergeben — und zwar exakt um 90
//   Grad gedreht. Fünf Figuren auf 256 Feldern treffen sich nicht zufällig.
//
// Niemand musste dafür eine Lösung von Hand eintragen. Die Fotos selbst sind
// die Referenz, weil sie sich gegenseitig bestätigen müssen.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require_ = createRequire(import.meta.url);
let chromium;
for (const candidate of ['playwright', 'playwright-core', '/opt/npm-tools/node_modules/playwright']) {
  try {
    ({ chromium } = require_(candidate));
    break;
  } catch {
    /* nächster Kandidat */
  }
}
if (!chromium) {
  console.log('Playwright nicht gefunden — Fototest übersprungen.');
  process.exit(0);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PORT = 17397;
const SETS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-sets-'));

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'ok  ' : 'FEHLER'}  ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
};

// Fotos vorübergehend ausliefern — der Browser lädt sie über den Server.
const SERVE = path.join(ROOT, 'public', '_fotos');
fs.mkdirSync(SERVE, { recursive: true });
for (const f of ['brett-quer.jpg', 'brett-hoch.jpg']) {
  fs.copyFileSync(path.join(__dirname, 'fixtures', 'fotos', f), path.join(SERVE, f));
}

const server = spawn(process.execPath, ['server.js'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', RR_SETS_DIR: SETS_DIR },
  stdio: ['ignore', 'pipe', 'pipe'],
});
await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('Server startet nicht')), 10000);
  server.stdout.on('data', (d) => d.toString().includes('läuft') && (clearTimeout(timer), resolve()));
});

const browser = await chromium.launch();
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('  Seitenfehler:', e.message));
await page.goto(`http://127.0.0.1:${PORT}/__leer`);

const results = await page.evaluate(async () => {
  const { recognize, loadBoardSets } = await import('/recognize.js');
  // Ohne das kennt die Erkennung nur den eingebauten Satz.
  await loadBoardSets(true);

  const load = (url) =>
    new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = url;
    });

  /** Das Brett im Bild finden: die große helle Fläche vor dem dunklen Tisch. */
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

  const out = {};
  for (const name of ['brett-quer.jpg', 'brett-hoch.jpg']) {
    const img = await load('/_fotos/' + name);
    const b = boardBounds(img);
    const side = Math.min(b.w, b.h);
    const N = 1024;
    const c = document.createElement('canvas');
    c.width = N;
    c.height = N;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, b.x + (b.w - side) / 2, b.y + (b.h - side) / 2, side, side, 0, 0, N, N);
    const res = recognize(g.getImageData(0, 0, N, N));
    out[name] = {
      layout: res.board ? res.board.layout : null,
      hits: res.match.hits,
      margin: +res.match.margin.toFixed(1),
      confident: res.match.confident,
      ok: res.ok,
      quality: +res.frame.grid.quality.toFixed(2),
      colored: res.frame.colored.length,
      byColor: res.frame.colored.reduce((a, x) => ((a[x.color] = (a[x.color] || 0) + 1), a), {}),
      robots: res.robots,
      problems: res.problems.map((p) => p.key + (p.color ? ':' + p.color : '')),
    };
  }
  return out;
}, null);

const quer = results['brett-quer.jpg'];
const hoch = results['brett-hoch.jpg'];
const field = (n) => String.fromCharCode(65 + (n % 16)) + (Math.floor(n / 16) + 1);

console.log('\nQuerformat:');
console.log(`   ${quer.layout} · ${quer.hits} Treffer · Abstand ${quer.margin} · Raster ${quer.quality}`);
console.log(`   ${quer.colored} farbige Felder ${JSON.stringify(quer.byColor)}`);
console.log('Hochformat:');
console.log(`   ${hoch.layout} · ${hoch.hits} Treffer · Abstand ${hoch.margin} · Raster ${hoch.quality}`);
console.log(`   ${hoch.colored} farbige Felder ${JSON.stringify(hoch.byColor)}\n`);

for (const [name, r] of Object.entries(results)) {
  check(`${name}: Brett sicher erkannt`, r.confident, `Abstand ${r.margin}, ${r.hits} Treffer`);
  check(`${name}: Ergebnis ohne Rückfrage brauchbar`, r.ok, r.problems.join(', ') || '—');
  // Die Schwelle liegt bei zwei, nicht bei vier. Entscheidend ist nicht, dass
  // jedes gedruckte Ziel gefunden wird — der Abgleich verträgt Lücken —,
  // sondern dass keine Farbe KOMPLETT ausfällt. Genau das war der Fehler, den
  // diese Fotos aufgedeckt haben: Grün lag außerhalb des angenommenen
  // Farbbereichs, und es wurde nicht ein einziges grünes Feld erkannt.
  check(
    `${name}: keine Farbe fällt ganz aus`,
    ['red', 'green', 'blue', 'yellow'].every((c) => (r.byColor[c] || 0) >= 2),
    JSON.stringify(r.byColor)
  );
  check(
    `${name}: alle fünf Figuren gefunden`,
    Object.values(r.robots).every((c) => c !== null && c !== undefined),
    JSON.stringify(r.robots)
  );
}

// --- Die eigentliche Prüfung: Stimmen beide Aufnahmen überein? --------------
//
// Hochformat ist gegenüber Querformat um 90 Grad im Uhrzeigersinn gedreht.
// Für ein Feld heißt das (Zeile, Spalte) -> (Spalte, 15 - Zeile).

const rot90 = (cell) => (cell % 16) * 16 + (15 - Math.floor(cell / 16));

const layoutRotated = quer.layout
  .split(' ')
  .map((part) => {
    const [face, pos] = part.split('@');
    return `${face}@${(Number(pos) + 1) % 4}`;
  })
  .join(' ');
check('gedrehte Anordnung stimmt überein', layoutRotated === hoch.layout, `${layoutRotated} gegen ${hoch.layout}`);

for (const color of ['red', 'green', 'blue', 'yellow', 'silver']) {
  const expected = rot90(quer.robots[color]);
  check(
    `${color}: ${field(quer.robots[color])} gedreht ergibt ${field(expected)}`,
    expected === hoch.robots[color],
    `Hochformat meldet ${field(hoch.robots[color])}`
  );
}

await browser.close();
server.kill();
fs.rmSync(SERVE, { recursive: true, force: true });
fs.rmSync(SETS_DIR, { recursive: true, force: true });

console.log(failures ? `\n${failures} Fehler\n` : '\nAlles in Ordnung.\n');
process.exit(failures ? 1 : 0);

// Werkzeug, kein Test: entzerrt das echte Foto und legt Bilder zum Ansehen ab.
//
//   node test/fixtures/design-ansehen.mjs
//
// Heraus kommen /tmp/rr-rect.png (das entzerrte Brett) und /tmp/rr-ziele.png
// (jedes Zielfeld einzeln, darunter der Freistellversuch).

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
  console.log('Playwright nicht gefunden.');
  process.exit(0);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..', '..');
const PORT = 17395;
const SETS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-sets-'));
const SERVE = path.join(ROOT, 'public', '_fotos');
fs.mkdirSync(SERVE, { recursive: true });
const foto = process.argv[2] || 'brett-quer.jpg';
fs.copyFileSync(path.join(__dirname, 'fotos', foto), path.join(SERVE, foto));

const server = spawn(process.execPath, ['server.js'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', RR_SETS_DIR: SETS_DIR },
  stdio: ['ignore', 'pipe', 'pipe'],
});
await new Promise((resolve) => server.stdout.on('data', (d) => d.toString().includes('läuft') && resolve()));

const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${PORT}/`);

const out = await page.evaluate(async (foto) => {
  const { recognize, loadBoardSets } = await import('/recognize.js');
  const theme = await import('/theme-from-photo.js');
  await loadBoardSets(true);
  const img = await new Promise((res) => {
    const im = new Image();
    im.onload = () => res(im);
    im.src = '/_fotos/' + foto;
  });
  const side = Math.min(img.naturalWidth, img.naturalHeight);
  const px = 1100;
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const g = c.getContext('2d');
  g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, px, px);
  const result = recognize(g.getImageData(0, 0, px, px));
  const built = theme.buildTheme(c, result, { name: 'Ansicht' });

  // Streifen: oben das Zielfeld aus dem entzerrten Bild, unten das Freigestellte
  // auf kariertem Grund, damit Durchsichtigkeit sichtbar wird.
  const CELL = theme.CELL;
  const ziele = result.board.targets;
  const strip = document.createElement('canvas');
  strip.width = ziele.length * CELL;
  strip.height = CELL * 2;
  const sg = strip.getContext('2d');
  for (let i = 0; i < CELL * 2; i += 8)
    for (let j = 0; j < strip.width; j += 8) {
      sg.fillStyle = ((i + j) / 8) % 2 ? '#bbb' : '#fff';
      sg.fillRect(j, i, 8, 8);
    }
  const names = [];
  for (let i = 0; i < ziele.length; i++) {
    const t = ziele[i];
    const col = t.cell % 16;
    const row = Math.floor(t.cell / 16);
    sg.drawImage(built.rect, col * CELL, row * CELL, CELL, CELL, i * CELL, 0, CELL, CELL);
    const file = t.vortex ? 'symbol-vortex-plain.png' : `symbol-${t.symbol}-${t.color}.png`;
    names.push(`${i}:${t.vortex ? 'vortex' : t.symbol + '/' + t.color}`);
    const url = built.files[file];
    if (url) {
      const im = await new Promise((res) => {
        const x = new Image();
        x.onload = () => res(x);
        x.src = url;
      });
      sg.drawImage(im, i * CELL, CELL, CELL, CELL);
    }
  }
  const einzeln = theme.targetColors ? theme.targetColors(built.rect, result) : null;
  return {
    rect: built.rect.toDataURL('image/png'),
    strip: strip.toDataURL('image/png'),
    names,
    palette: built.palette,
    einzeln,
  };
}, foto);

const save = (url, file) => fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
save(out.rect, '/tmp/rr-rect.png');
save(out.strip, '/tmp/rr-ziele.png');
console.log(out.names.join('  '));
console.log(JSON.stringify(out.palette));
if (out.einzeln) console.log(JSON.stringify(out.einzeln));
console.log('/tmp/rr-rect.png  /tmp/rr-ziele.png');

await browser.close();
server.kill();
fs.rmSync(SERVE, { recursive: true, force: true });
fs.rmSync(SETS_DIR, { recursive: true, force: true });

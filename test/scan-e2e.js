// Durchlauf der Scan-Seite mit einer vorgetäuschten Kamera.
//
// Chromium kann eine Videodatei als Kamera ausgeben. Damit lässt sich der
// eigentliche Punkt der Seite prüfen, und zwar genau so, wie er am Handy
// abläuft: Kamera an, Brett im Rahmen, Rahmen wird von selbst grün, Aufnahme
// löst von selbst aus, Stellung steht da, Lösungen werden gerechnet.
//
// Das Brett im Video füllt 86 % des Bildes — also genau den Rahmen. Das ist
// keine Bequemlichkeit, sondern der Normalfall: Der Benutzer passt das Brett
// in den Rahmen ein, und ausgewertet wird dessen Inhalt.

import { spawn, spawnSync } from 'node:child_process';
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
  console.log('Playwright nicht gefunden — Scan-Durchlauf übersprungen.');
  process.exit(0);
}
if (!spawnSync('ffmpeg', ['-version']).stdout) {
  console.log('ffmpeg nicht gefunden — Scan-Durchlauf übersprungen (die Kamera-Attrappe braucht es).');
  process.exit(0);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PORT = 17395;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-scan-'));
const SETS_DIR = path.join(tmp, 'boardsets');

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'ok  ' : 'FEHLER'}  ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
};

// Feste Vorgabe, damit das Ergebnis vergleichbar ist.
const BOARD_INDEX = 123;
const ROBOTS = [
  { cell: 2 * 16 + 4, color: 'red' },
  { cell: 6 * 16 + 12, color: 'green' },
  { cell: 11 * 16 + 3, color: 'blue' },
  { cell: 13 * 16 + 9, color: 'yellow' },
  { cell: 4 * 16 + 9, color: 'silver' },
];

const server = spawn(process.execPath, ['server.js'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', RR_SETS_DIR: SETS_DIR },
  stdio: ['ignore', 'pipe', 'pipe'],
});
await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('Server startet nicht')), 10000);
  server.stdout.on('data', (d) => {
    if (d.toString().includes('läuft')) {
      clearTimeout(timer);
      resolve();
    }
  });
});

// --- 1. Kamerabild erzeugen --------------------------------------------------

const prep = await chromium.launch();
const prepPage = await prep.newPage();
await prepPage.goto(`${ORIGIN}/__leer`);
await prepPage.addScriptTag({ path: path.join(__dirname, 'fixtures', 'fake-photo.js') });

const { dataUrl, layout } = await prepPage.evaluate(
  async ({ boardIndex, robots }) => {
    const { catalog } = await import('/src/fingerprint.js');
    const board = catalog()[boardIndex];

    // Brett auf 86 % der Bildkante — der Benutzer passt es ja in den Rahmen ein.
    const FRAME = 1280;
    const BOARD = Math.round(FRAME * 0.86);
    const inner = document.createElement('canvas');
    inner.width = BOARD;
    inner.height = BOARD;
    window.FakePhoto.drawBoard(inner.getContext('2d'), BOARD, {
      walls: board.walls,
      targets: board.targets,
      robots,
    });

    const frame = document.createElement('canvas');
    frame.width = FRAME;
    frame.height = FRAME;
    const g = frame.getContext('2d');
    g.fillStyle = '#36322e'; // Tisch
    g.fillRect(0, 0, FRAME, FRAME);
    g.drawImage(inner, (FRAME - BOARD) / 2, (FRAME - BOARD) / 2);

    return { dataUrl: frame.toDataURL('image/png'), layout: board.layout };
  },
  { boardIndex: BOARD_INDEX, robots: ROBOTS }
);
await prep.close();

const pngPath = path.join(tmp, 'board.png');
fs.writeFileSync(pngPath, Buffer.from(dataUrl.split(',')[1], 'base64'));

const y4mPath = path.join(tmp, 'board.y4m');
const ff = spawnSync('ffmpeg', ['-y', '-loop', '1', '-i', pngPath, '-t', '12', '-r', '8', '-pix_fmt', 'yuv420p', y4mPath]);
if (ff.status !== 0) {
  console.log('ffmpeg konnte das Testvideo nicht bauen:', ff.stderr?.toString().slice(-400));
  server.kill();
  process.exit(1);
}
console.log(`Testvideo: ${(fs.statSync(y4mPath).size / 1e6).toFixed(1)} MB, Brett ${layout}\n`);

// --- 2. Seite mit Kamera-Attrappe durchlaufen --------------------------------

const browser = await chromium.launch({
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    `--use-file-for-fake-video-capture=${y4mPath}`,
  ],
});
const context = await browser.newContext({
  viewport: { width: 420, height: 900 },
  permissions: ['camera'],
  // getUserMedia gibt es nur im sicheren Kontext. 127.0.0.1 gilt als sicher —
  // genau deshalb steht in der Oberfläche der Hinweis auf HTTPS fürs Handy.
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto(`${ORIGIN}/scan.html`);
await page.waitForSelector('#startBtn');
check('Seite lädt ohne Fehler', errors.length === 0, errors.join(' | '));

await page.click('#startBtn');

// Der Rahmen muss von selbst auf Grün gehen und auslösen.
await page.waitForSelector('#resultStage:not(.hidden)', { timeout: 25000 });
check('Kamera hat von selbst ausgelöst', true);

const status = await page.textContent('#status');
check('richtiges Brett erkannt', status.includes(layout), `gemeldet: "${status.trim()}"`);

const problems = await page.$$eval('#problems li', (ls) => ls.map((l) => l.textContent));
check('keine Mängel gemeldet', problems.length === 0, problems.join(' | '));

const robotsFound = await page.evaluate(() => {
  // Die Stellung steht im Modul; über das gezeichnete Brett ist sie nicht
  // auslesbar, deshalb wird sie hier aus der Erkennung neu bestimmt.
  return window.__scanRobots || null;
});

// --- 3. Lösungen rechnen ------------------------------------------------------

await page.click('#solveBtn');
await page.waitForSelector('#solutionList li', { timeout: 60000 });
const solutions = await page.$$eval('#solutionList li', (ls) =>
  ls.map((l) => ({
    label: l.querySelector('strong')?.textContent ?? '',
    value: l.querySelector('span')?.textContent ?? '',
    unreachable: l.classList.contains('unreachable'),
  }))
);
check('17 Zielfelder aufgelistet', solutions.length === 17, `${solutions.length}`);
const solved = solutions.filter((s) => !s.unreachable);
check('Lösungen gefunden', solved.length >= 14, `${solved.length}/17 lösbar`);

const numbers = solved.map((s) => Number(s.value.match(/\d+/)?.[0] ?? 0));
check('Lösungen aufsteigend sortiert', numbers.every((n, i) => i === 0 || n >= numbers[i - 1]), numbers.join(','));
check('kürzeste Lösung plausibel', numbers[0] >= 1 && numbers[0] <= 4, `${numbers[0]} Züge`);

// --- 4. Vorführen ---------------------------------------------------------------

await page.click('#solutionList li:not(.unreachable) button');
await page.waitForTimeout(1200);
check('Vorführung läuft ohne Fehler', errors.length === 0, errors.join(' | '));

await page.screenshot({ path: path.join(tmp, 'scan.png') });
console.log(`\nBildschirmfoto: ${path.join(tmp, 'scan.png')}`);
console.log('Zielfelder:');
for (const s of solutions.slice(0, 6)) console.log(`   ${s.label.padEnd(22)} ${s.value}`);

await browser.close();
server.kill();
console.log(failures ? `\n${failures} Fehler\n` : '\nAlles in Ordnung.\n');
process.exit(failures ? 1 : 0);

// Kurzprüfung der Spielseite im Browser.
//
// Nach dem Herausziehen der Zeichenbausteine aus app.js (siehe draw-bits.js)
// soll sichergestellt sein, dass die Spielseite unverändert läuft: Raum
// eröffnen, Partie starten, Brett wird gezeichnet, keine Fehler in der
// Konsole.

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
  console.log('Playwright nicht gefunden — Spielseiten-Prüfung übersprungen.');
  process.exit(0);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PORT = 17393;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const SETS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-sets-'));

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'ok  ' : 'FEHLER'}  ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
};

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
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto(ORIGIN);
await page.waitForSelector('#createBtn');
check('Startseite lädt fehlerfrei', errors.length === 0, errors.join(' | '));
check('Verweis auf die Scan-Seite vorhanden', (await page.$$('a[href="/scan.html"]')).length > 0);

await page.fill('#nameInput', 'Andreas');
await page.click('#createBtn');
await page.waitForSelector('#game:not(.hidden)', { timeout: 10000 });
check('Raum eröffnet', /^[A-Z]{4}$/.test((await page.textContent('#roomCode')).trim()));

await page.waitForSelector('#actionBox button', { timeout: 10000 });
await page.click('#actionBox button');
await page.waitForTimeout(1500);

const painted = await page.evaluate(() => {
  const c = document.getElementById('board');
  if (!c || !c.width) return { ok: false };
  const g = c.getContext('2d');
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let lit = 0;
  for (let i = 0; i < d.length; i += 4 * 97) if (d[i] + d[i + 1] + d[i + 2] > 120) lit++;
  return { ok: true, lit, size: c.width };
});
check('Brett wird gezeichnet', painted.ok && painted.lit > 50, JSON.stringify(painted));
check('Partie läuft ohne Fehler', errors.length === 0, errors.join(' | '));

const shot = path.join(os.tmpdir(), 'rr-game.png');
await page.screenshot({ path: shot });
console.log(`\nBildschirmfoto: ${shot}`);

await browser.close();
server.kill();
fs.rmSync(SETS_DIR, { recursive: true, force: true });
console.log(failures ? `\n${failures} Fehler\n` : '\nAlles in Ordnung.\n');
process.exit(failures ? 1 : 0);

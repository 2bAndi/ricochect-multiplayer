// Plastische Designs.
//
// Die Sorge bei jeder aufwendigeren Darstellung ist dieselbe: dass das Bild
// irgendwann etwas anderes zeigt als die Spieldaten. Eine Mauer, die nur
// gemalt ist, kostet einen Spieler sein Gebot. Geprüft wird deshalb nicht, ob
// es hübsch aussieht, sondern ob jede Mauer im Bild steht, wo sie in den Daten
// steht — und nirgends sonst:
//
//   - über jeder Mauerkante der Daten liegt in der Mauerschicht eine
//     Deckfläche, über jeder freien Kante liegt keine
//   - die Feldmitten bleiben frei
//   - ein Roboter hinter einer Mauer wird von ihr verdeckt, einer davor nicht
//   - gebaut wird einmal je Brett, nicht bei jedem Bild

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { reliefSettings, reliefMetrics, wallEdges, wallColors } from '../public/relief.js';
import { allArrangements, composeBoard, CENTER, SIZE } from '../src/board.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'ok  ' : 'FEHLER'}  ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
};

// --- Ohne Browser: Einstellungen und Kanten ------------------------------------

console.log('\nEinstellungen');

check('ohne Angabe kein plastisches Design', reliefSettings({}) === null && reliefSettings(undefined) === null);
check('"relief": true nimmt die Vorgaben', reliefSettings({ relief: true })?.height === 0.2);
check('einzelne Werte lassen sich ändern', reliefSettings({ relief: { height: 0.3 } }).height === 0.3);
{
  const r = reliefSettings({ relief: { height: 'hoch', skew: -1, thickness: 99, tiles: 'ja', joints: false } });
  check(
    'unbrauchbare Werte fallen auf die Vorgabe zurück',
    r.height === 0.2 && r.skew === 0.07 && r.thickness === 0.14 && r.tiles === true && r.joints === false,
    JSON.stringify(r)
  );
}
{
  const m = reliefMetrics(reliefSettings({ relief: true }), 10);
  check('Mauern werden nie dünner als drei Bildpunkte', m.t >= 3, `${m.t} bei 10 px je Feld`);
}
{
  const c = wallColors({ wall: '#808080' });
  check('aus einer einzigen Mauerfarbe werden drei Flächen', c.top !== c.south && c.south !== c.east, JSON.stringify(c));
}

console.log('\nKanten aus den Spieldaten');

const isCenter = (cell) => CENTER.includes(cell);

/** Dieselbe Übersetzung noch einmal, bewusst anders geschrieben. */
function kantenUnabhaengig(walls) {
  const set = new Set();
  for (let cell = 0; cell < SIZE * SIZE; cell++) {
    if (isCenter(cell)) continue;
    const r = Math.floor(cell / SIZE);
    const c = cell % SIZE;
    const w = walls[cell];
    if (w & 1) set.add(`h${r},${c}`);
    if (w & 2) set.add(`v${r},${c + 1}`);
    if (w & 4) set.add(`h${r + 1},${c}`);
    if (w & 8) set.add(`v${r},${c}`);
  }
  return set;
}

{
  const alle = allArrangements();
  let abweichung = 0;
  let pfostenFehlt = 0;
  let kanten = 0;
  for (let n = 0; n < alle.length; n += 7) {
    const board = composeBoard(alle[n]);
    const { H, V, post } = wallEdges(board.walls, isCenter);
    const soll = kantenUnabhaengig(board.walls);
    const ist = new Set();
    for (let i = 0; i <= SIZE; i++) {
      for (let j = 0; j < SIZE; j++) {
        if (H[i][j]) {
          ist.add(`h${i},${j}`);
          if (!post[i][j] || !post[i][j + 1]) pfostenFehlt++;
        }
      }
    }
    for (let i = 0; i < SIZE; i++) {
      for (let j = 0; j <= SIZE; j++) {
        if (V[i][j]) {
          ist.add(`v${i},${j}`);
          if (!post[i][j] || !post[i + 1][j]) pfostenFehlt++;
        }
      }
    }
    kanten += ist.size;
    for (const k of soll) if (!ist.has(k)) abweichung++;
    for (const k of ist) if (!soll.has(k)) abweichung++;
  }
  check('Kanten stimmen mit den Wandbits überein', abweichung === 0, `${kanten} Kanten auf ${Math.ceil(alle.length / 7)} Brettern`);
  check('an beiden Enden jeder Kante steht ein Pfosten', pfostenFehlt === 0);
}

// --- Im Browser: Steht im Bild, was in den Daten steht? -------------------------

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
  console.log('\nPlaywright nicht gefunden — Bildprüfung übersprungen.');
  console.log(failures ? `\n${failures} Fehler\n` : '\nAlles in Ordnung.\n');
  process.exit(failures ? 1 : 0);
}

const PORT = 17392;
const SETS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-sets-'));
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

const DESIGNS = ['relief-sandstein', 'relief-schiefer'];
const GROESSEN = {
  Rechner: { viewport: { width: 1280, height: 950 } },
  Telefon: { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2.625 },
};

for (const design of DESIGNS) {
  for (const [groesse, ctxOpts] of Object.entries(GROESSEN)) {
    console.log(`\n${design} — ${groesse}`);
    const context = await browser.newContext(ctxOpts);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(`http://127.0.0.1:${PORT}/`);
    await page.evaluate((id) => localStorage.setItem('rr.theme', id), design);
    await page.goto(`http://127.0.0.1:${PORT}/`);
    await page.evaluate(() => window.rrThemesReady);
    await page.fill('#nameInput', 'Relief');
    await page.click('#createBtn');
    await page.waitForSelector('#game:not(.hidden)');
    await page.waitForSelector('#actionBox button');
    await page.click('#actionBox button');
    await page.waitForFunction(() => window.rr?.relief?.built, null, { timeout: 10000 }).catch(() => {});

    const m = await page.evaluate(async () => {
      const N = 16;
      const { built, builds } = window.rr.relief;
      if (!built) return { fehler: 'keine Schichten gebaut', themes: window.rr.themes };
      const walls = window.rr.board.walls;
      const { u, t, h, k } = built.m;
      const dpr = built.dpr;
      const data = built.body.getContext('2d').getImageData(0, 0, built.body.width, built.body.height);
      const alpha = (x, y) => {
        const X = Math.round(x * dpr);
        const Y = Math.round(y * dpr);
        if (X < 0 || Y < 0 || X >= data.width || Y >= data.height) return null; // außerhalb des Bildes
        return data.data[(Y * data.width + X) * 4 + 3];
      };
      const mitte = (cell) => {
        const r = Math.floor(cell / N);
        const c = cell % N;
        return r >= 7 && r <= 8 && c >= 7 && c <= 8;
      };

      // Kanten unabhängig von relief.js aus den Wandbits.
      const H = new Set();
      const V = new Set();
      for (let cell = 0; cell < N * N; cell++) {
        if (mitte(cell)) continue;
        const r = Math.floor(cell / N);
        const c = cell % N;
        const w = walls[cell];
        if (w & 1) H.add(`${r},${c}`);
        if (w & 4) H.add(`${r + 1},${c}`);
        if (w & 8) V.add(`${r},${c}`);
        if (w & 2) V.add(`${r},${c + 1}`);
      }

      // Über jeder Kante: Mitte der Deckfläche, also Fußpunkt minus Höhe.
      let fehltMauer = 0;
      let zuvielMauer = 0;
      let geprueft = 0;
      const imMittelblock = (x, y) => x > 7 * u - k - t && x < 9 * u - k + t && y > 7 * u - h - t && y < 9 * u - h + t;
      for (let i = 0; i <= N; i++) {
        for (let j = 0; j < N; j++) {
          const x = (j + 0.5) * u - k;
          const y = i * u - h;
          const a = alpha(x, y);
          if (a === null || imMittelblock(x, y)) continue;
          geprueft++;
          if (H.has(`${i},${j}`) ? a < 250 : a > 5) H.has(`${i},${j}`) ? fehltMauer++ : zuvielMauer++;
        }
      }
      for (let i = 0; i < N; i++) {
        for (let j = 0; j <= N; j++) {
          const x = j * u - k;
          const y = (i + 0.5) * u - h;
          const a = alpha(x, y);
          if (a === null || imMittelblock(x, y)) continue;
          geprueft++;
          if (V.has(`${i},${j}`) ? a < 250 : a > 5) V.has(`${i},${j}`) ? fehltMauer++ : zuvielMauer++;
        }
      }

      // Feldmitten müssen frei bleiben — sonst stünde eine Mauer im Feld.
      let mitteBelegt = 0;
      for (let cell = 0; cell < N * N; cell++) {
        if (mitte(cell)) continue;
        const a = alpha(((cell % N) + 0.5) * u, (Math.floor(cell / N) + 0.5) * u);
        if (a > 5) mitteBelegt++;
      }

      // Verdeckung: ein rot gefülltes Bild, darüber die Mauern VOR einem Feld.
      // Gesucht ist ein Feld mit Mauer im Süden, aber keiner im Norden.
      const { drawOccluders } = await import('/relief.js');
      let verdeckung = null;
      for (let cell = N; cell < N * (N - 1) && !verdeckung; cell++) {
        if (mitte(cell)) continue;
        const r = Math.floor(cell / N);
        const c = cell % N;
        if (!(walls[cell] & 4) || walls[cell] & 1 || r >= N - 1) continue;
        const probe = document.createElement('canvas');
        probe.width = built.body.width;
        probe.height = built.body.height;
        const g = probe.getContext('2d');
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.fillStyle = '#ff0000';
        g.fillRect(0, 0, built.px, built.px);
        drawOccluders(g, built, [[r, c]]);
        const px = (x, y) => Array.from(g.getImageData(Math.round(x * dpr), Math.round(y * dpr), 1, 1).data);
        const rot = (p) => p[0] > 240 && p[1] < 15 && p[2] < 15;
        verdeckung = {
          feld: [r, c],
          suedmauer: !rot(px((c + 0.5) * u - k, (r + 1) * u - h)), // Deckfläche der Südmauer
          feldmitte: rot(px((c + 0.5) * u, (r + 0.5) * u)), // bleibt unberührt
          nordkante: rot(px((c + 0.5) * u - k, r * u - h)), // dort wird nichts nachgezeichnet
        };
      }

      return {
        builds,
        u,
        kantenH: H.size,
        kantenV: V.size,
        geprueft,
        fehltMauer,
        zuvielMauer,
        mitteBelegt,
        verdeckung,
        stuecke: built.counts.pieces,
      };
    });

    if (m.fehler) {
      check('Schichten gebaut', false, `${m.fehler} — Designs: ${m.themes?.join(', ')}`);
    } else {
      check('Schichten gebaut', true, `${m.stuecke} Mauerstücke, ${m.u.toFixed(1)} px je Feld`);
      check('jede Mauer der Daten steht im Bild', m.fehltMauer === 0, `${m.kantenH + m.kantenV} Kanten, ${m.fehltMauer} fehlen`);
      check('keine Mauer im Bild, die die Daten nicht kennen', m.zuvielMauer === 0, `${m.geprueft} Stellen geprüft, ${m.zuvielMauer} zu viel`);
      check('alle Feldmitten bleiben frei', m.mitteBelegt === 0, `${m.mitteBelegt} belegt`);
      if (m.verdeckung) {
        const v = m.verdeckung;
        check(
          'die Mauer im Süden eines Feldes liegt vor dem Roboter',
          v.suedmauer && v.feldmitte && v.nordkante,
          `Feld ${v.feld.join('/')}: ${JSON.stringify({ sued: v.suedmauer, mitte: v.feldmitte, nord: v.nordkante })}`
        );
      } else {
        check('ein Feld für die Verdeckungsprobe gefunden', false);
      }

      // Zwei Sekunden lang wird weitergezeichnet — gebaut werden darf dabei nichts mehr.
      await page.waitForTimeout(2000);
      const spaeter = await page.evaluate(() => window.rr.relief.builds);
      check('gebaut wird einmal je Brett, nicht je Bild', spaeter === m.builds, `${m.builds} -> ${spaeter}`);
    }

    check('keine Fehler in der Konsole', errors.length === 0, errors.join(' | '));
    const shot = path.join(os.tmpdir(), `rr-${design}-${groesse.toLowerCase()}.png`);
    await page.locator('#board').screenshot({ path: shot });
    console.log(`  Bild: ${shot}`);
    await context.close();
  }
}

await browser.close();
server.kill();
fs.rmSync(SETS_DIR, { recursive: true, force: true });
console.log(failures ? `\n${failures} Fehler\n` : '\nAlles in Ordnung.\n');
process.exit(failures ? 1 : 0);

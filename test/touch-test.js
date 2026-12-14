// Prüft die Fingersteuerung auf Handygröße.
//
// Der Punkt dabei: Ein Feld ist auf einem Handy rund 22 Pixel breit, eine
// Fingerkuppe rund 45. Eine Steuerung, die genaues Treffen verlangt, ist
// deshalb nicht "etwas fummelig", sondern verlangt mehr, als ein Finger kann.
// Gemeint sein können aber nur wenige Dinge — die Roboter und die Zielfelder
// des gewählten Roboters. Ein Tipp gilt dem nächstgelegenen davon. Geprüft
// wird darum ausdrücklich das UNGENAUE Tippen:
//
//   - ein Tipp daneben wählt trotzdem den gemeinten Roboter
//   - derselbe Roboter noch einmal angetippt hebt die Auswahl auf
//   - ein Wischer in eine Richtung zieht ihn dorthin
//   - ein Tipp weit (anderthalb Felder und mehr) neben ein Zielfeld zieht dorthin
//   - ein Finger, der beim Tippen etwas verrutscht, wischt nicht versehentlich
//   - wer danebenliegt, gleitet zum gemeinten Zielfeld und lässt dort los
//
// Allein am Tisch lässt sich die Sanduhr per Klick auf den Zeitbalken
// abkürzen — das nutzt der Test auch, statt eine Minute zu warten.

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
  console.log('Playwright nicht gefunden — Fingersteuerung übersprungen.');
  process.exit(0);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PORT = 17387;
const SETS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-sets-'));

let failures = 0;
// extra darf eine Funktion sein: Dann wird sie nur bei einem Fehlschlag
// ausgewertet. Der Mitschrieb eines Tipps ist lang und im Erfolgsfall nur Lärm.
const check = (name, cond, extra = '') => {
  const text = typeof extra === 'function' ? (cond ? '' : extra()) : extra;
  console.log(`  ${cond ? 'ok  ' : 'FEHLER'}  ${name}${text ? ' — ' + text : ''}`);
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
// Pixel-7-artig: 412 CSS-Pixel breit, also rund 24 Pixel je Feld.
const context = await browser.newContext({
  viewport: { width: 412, height: 915 },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 2.625,
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`http://127.0.0.1:${PORT}/`);

await page.fill('#nameInput', 'Finger');
await page.click('#createBtn');
await page.waitForSelector('#game:not(.hidden)');

// Kurze Bietzeit, damit der Test nicht eine Minute wartet.
await page.evaluate(() => {
  const ws = new WebSocket(`ws://${location.host}`);
  return new Promise((r) => (ws.onopen = () => r()));
});
await page.evaluate(() => {
  document.querySelector('#actionBox button')?.click();
});
await page.waitForTimeout(600);

// Gebot abgeben und die Sanduhr per Klick auf den Zeitbalken abkürzen.
//
// Reichlich hoch bieten: Nach dem letzten erlaubten Zug endet die Vorführung
// sofort, der Server setzt die Roboter auf den Rundenanfang zurück — und der
// Test misst dann den Rücksetzer statt des Zuges.
const GEBOT = 12;
const bieten = () =>
  page.evaluate(async (n) => {
    const feld = document.getElementById('bidFree');
    const knopf = document.getElementById('bidFreeBtn');
    if (!feld || !knopf) return false;
    feld.value = String(n);
    knopf.click();
    return true;
  }, GEBOT);
const balkenTippen = async () => {
  const box = await page.locator('#timerBar').boundingBox();
  if (box) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
};

check('Gebot abgegeben', await bieten());
await page.waitForFunction(() => window.rr?.state?.timerRunning, null, { timeout: 5000 }).catch(() => {});
// Die Klasse setzt die Zeichenschleife — einen Bildaufbau abwarten.
await page.waitForTimeout(150);
const abk = await page.evaluate(() => ({ kann: window.rr.canSkip, balken: !!document.querySelector('#timerBar.skippable') }));
check('allein: Zeitbalken ist abkürzbar', abk.kann && abk.balken, JSON.stringify(abk));
const vorKlick = Date.now();
await balkenTippen();
await page.waitForFunction(() => window.rr?.state?.phase === 'demo', null, { timeout: 90000 });
check('Tipp auf den Zeitbalken beendet die Sanduhr sofort', Date.now() - vorKlick < 5000, `${Date.now() - vorKlick} ms`);

const feldgroesse = await page.evaluate(() => document.getElementById('board').getBoundingClientRect().width / 16);
console.log(`\n  Feldgröße auf diesem Bildschirm: ${feldgroesse.toFixed(1)} px\n`);
check('Feld ist kleiner als eine Fingerkuppe', feldgroesse < 45, `${feldgroesse.toFixed(1)} px`);
check('keine Pfeiltasten mehr unter dem Brett', (await page.locator('#touchPad').count()) === 0);

/** Bildschirmpunkt für eine Brettstelle in Feldern (gebrochen). */
const bei = async (x, y) =>
  page.evaluate(
    ({ x, y }) => {
      const r = document.getElementById('board').getBoundingClientRect();
      const u = r.width / 16;
      return { x: r.left + x * u, y: r.top + y * u };
    },
    { x, y }
  );
const mitte = (cell) => ({ x: (cell % 16) + 0.5, y: Math.floor(cell / 16) + 0.5 });
const abstand = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const aufBrett = (q) => q.x > 0.05 && q.x < 15.95 && q.y > 0.05 && q.y < 15.95;

const tippe = async (q) => {
  const s = await bei(q.x, q.y);
  await page.touchscreen.tap(s.x, s.y);
  await page.waitForTimeout(350);
};
/** Finger aufsetzen, über die Punkte gleiten, loslassen (Zeigerereignisse wie beim Finger). */
const gleite = async (punkte) => {
  const s0 = await bei(punkte[0].x, punkte[0].y);
  await page.mouse.move(s0.x, s0.y);
  await page.mouse.down();
  for (const q of punkte.slice(1)) {
    const s = await bei(q.x, q.y);
    await page.mouse.move(s.x, s.y, { steps: 4 });
  }
  await page.mouse.up();
  await page.waitForTimeout(400);
};

const phaseNow = () => page.evaluate(() => window.rr?.state?.phase);
const zustand = () => page.evaluate(() => ({ robots: window.rr.robots.slice(), selected: window.rr.selected }));

/**
 * Dafür sorgen, dass wir am Zug sind. Die Vorführung endet von selbst — nach
 * Zeit, nach dem letzten gebotenen Zug oder wenn das Ziel erreicht ist. Dann
 * Auflösung und Sanduhr per Zeitbalken abkürzen und neu bieten.
 */
const sorgeFuerZugrecht = async () => {
  for (let k = 0; k < 4; k++) {
    const ph = await phaseNow();
    if (ph === 'demo') return true;
    if (ph === 'reveal') await balkenTippen();
    if (ph === 'bidding') {
      if (!(await page.evaluate(() => window.rr.state.timerRunning))) await bieten();
      await page.waitForTimeout(300);
      await balkenTippen();
    }
    await page.waitForFunction((p) => window.rr?.state?.phase !== p, ph, { timeout: 30000 }).catch(() => {});
  }
  return (await phaseNow()) === 'demo';
};

/** Erreichbare Felder eines Roboters — dieselbe Rechnung wie die Anzeige. */
const ziele = (i) =>
  page.evaluate(async (i) => {
    const { slide, occupancy } = await import('/src/board.js');
    const robots = window.rr.robots;
    const occ = occupancy(robots);
    occ[robots[i]] = 0;
    const out = [];
    for (let d = 0; d < 4; d++) {
      const to = slide(window.rr.board, occ, robots[i], d, window.rr.state.robotIds[i]);
      if (to !== robots[i]) out.push({ dir: d, cell: to });
    }
    return out;
  }, i);

/** Roboter i auswählen, ohne ihn aus Versehen abzuwählen. */
const waehle = async (i) => {
  const z = await zustand();
  if (z.selected !== i) await tippe(mitte(z.robots[i]));
  return (await zustand()).selected === i;
};

/**
 * Punkt in `weite` Feldern Abstand zu einem Zielfeld, der trotzdem eindeutig
 * diesem Zielfeld am nächsten liegt (mit Spielraum `marge`). Gesucht wird
 * reihum in 16 Richtungen.
 */
const punktNeben = (ziel, andere, weite, marge = 0.4) => {
  const m = mitte(ziel);
  for (let k = 0; k < 16; k++) {
    const w = (k * Math.PI) / 8;
    const q = { x: m.x + Math.cos(w) * weite, y: m.y + Math.sin(w) * weite };
    if (!aufBrett(q)) continue;
    if (andere.every((o) => abstand(q, o) > weite + marge)) return q;
  }
  return null;
};

// --- 1. Ungenauer Tipp wählt trotzdem aus ----------------------------------

{
  let geprueft = false;
  const z = await zustand();
  for (let i = 0; i < z.robots.length && !geprueft; i++) {
    const andere = z.robots.filter((_, k) => k !== i).map(mitte);
    const q = punktNeben(z.robots[i], andere, 1.15);
    if (!q) continue;
    if (z.selected !== null) await tippe(mitte(z.robots[z.selected])); // Auswahl erst aufheben
    await tippe(q);
    const sel = (await zustand()).selected;
    check(`Tipp 1,15 Felder neben Roboter ${i} wählt ihn`, sel === i, `ausgewählt: ${sel}`);
    geprueft = true;

    // --- 2. Derselbe Roboter noch einmal: Auswahl aufheben ---------------------
    await tippe(mitte(z.robots[i]));
    const nachher = (await zustand()).selected;
    check('derselbe Roboter noch einmal angetippt hebt die Auswahl auf', nachher === null, `ausgewählt: ${nachher}`);
  }
  check('ein Auswahltipp liess sich prüfen', geprueft);
}

// --- 3. Wischen bewegt ------------------------------------------------------

{
  let gewischt = false;
  for (let i = 0; i < 5 && !gewischt; i++) {
    if (!(await sorgeFuerZugrecht())) break;
    const vorher = (await zustand()).robots[i];
    const nachRechts = (await ziele(i)).find((m) => m.dir === 1);
    if (!nachRechts) continue;
    const m0 = mitte(vorher);
    await gleite([m0, { x: m0.x + 0.7, y: m0.y }, { x: m0.x + 1.4, y: m0.y }, { x: m0.x + 2, y: m0.y }]);
    if ((await phaseNow()) !== 'demo') continue;
    const nachher = (await zustand()).robots[i];
    check(`Wischen nach rechts zieht Roboter ${i} ans erreichbare Feld`, nachher === nachRechts.cell, `${vorher} -> ${nachher}, erwartet ${nachRechts.cell}`);
    gewischt = true;
  }
  check('ein Wischer liess sich prüfen', gewischt);
}

/**
 * Sucht einen Roboter mit einem Zielfeld, neben das sich in `weite` Feldern
 * tippen lässt, ohne einem anderen Kandidaten näher zu kommen. Wählt den
 * Roboter aus und gibt Zielfeld und Tippunkt zurück.
 */
const findeZiel = async (weite) => {
  for (let i = 0; i < 5; i++) {
    if (!(await sorgeFuerZugrecht())) return null;
    const z = await zustand();
    const moeglich = await ziele(i);
    for (const m of moeglich) {
      const andere = [...z.robots.map(mitte), ...moeglich.filter((o) => o !== m).map((o) => mitte(o.cell))];
      const q = punktNeben(m.cell, andere, weite);
      if (!q) continue;
      if (!(await waehle(i))) continue;
      return { i, m, q, vorher: z.robots[i] };
    }
  }
  return null;
};

// --- 4. Weit neben ein Zielfeld getippt zieht trotzdem dorthin --------------

{
  const f = await findeZiel(1.6);
  if (f) {
    const deutung = await page.evaluate(({ x, y }) => window.rr.tapAt(x, y), f.q);
    await tippe(f.q);
    if ((await phaseNow()) === 'demo') {
      const nachher = (await zustand()).robots[f.i];
      check(`Tipp 1,6 Felder neben ein Zielfeld zieht Roboter ${f.i} dorthin`, nachher === f.m.cell,
        () => `${f.vorher} -> ${nachher}, erwartet ${f.m.cell}, Deutung ${JSON.stringify(deutung)}`);
    }
  }
  check('ein weiter Zieltipp liess sich prüfen', !!f);
}

// --- 5. Verrutschter Finger wischt nicht ------------------------------------

{
  const f = await findeZiel(1.2);
  if (f) {
    // Auf dem Zielfeld aufsetzen und 0,8 Felder verrutschen — früher wurde
    // aus jeder solchen Bewegung ein Wischer in Verrutschrichtung. (Richtung
    // zum gefundenen Tippunkt, damit kein anderer Kandidat näher rückt.)
    const m = mitte(f.m.cell);
    const w = abstand(m, f.q);
    const ende = { x: m.x + ((f.q.x - m.x) * 0.8) / w, y: m.y + ((f.q.y - m.y) * 0.8) / w };
    await gleite([m, ende]);
    if ((await phaseNow()) === 'demo') {
      const nachher = (await zustand()).robots[f.i];
      check(`verrutschter Tipp (0,8 Felder) auf ein Zielfeld zieht Roboter ${f.i} dorthin`, nachher === f.m.cell,
        `${f.vorher} -> ${nachher}, erwartet ${f.m.cell}`);
    }
  }
  check('ein verrutschter Tipp liess sich prüfen', !!f);
}

// --- 6. Hinübergleiten zum gemeinten Zielfeld -------------------------------

{
  let geprueft = false;
  for (let i = 0; i < 5 && !geprueft; i++) {
    if (!(await sorgeFuerZugrecht())) break;
    const moeglich = await ziele(i);
    const paar = moeglich.flatMap((a) => moeglich.map((b) => [a, b])).find(
      ([a, b]) => a !== b && abstand(mitte(a.cell), mitte(b.cell)) >= 3
    );
    if (!paar || !(await waehle(i))) continue;
    const [a, b] = paar;
    const vorher = (await zustand()).robots[i];
    const ma = mitte(a.cell);
    const mb = mitte(b.cell);
    // Auf A aufsetzen (falsch gezielt), nach B gleiten, dort loslassen.
    const angepeilt = [];
    const s0 = await bei(ma.x, ma.y);
    await page.mouse.move(s0.x, s0.y);
    await page.mouse.down();
    angepeilt.push(await page.evaluate(() => window.rr.selected));
    for (let k = 1; k <= 6; k++) {
      const s = await bei(ma.x + ((mb.x - ma.x) * k) / 6, ma.y + ((mb.y - ma.y) * k) / 6);
      await page.mouse.move(s.x, s.y);
    }
    await page.mouse.up();
    await page.waitForTimeout(400);
    if ((await phaseNow()) !== 'demo') continue;
    const nachher = (await zustand()).robots[i];
    check(`auf ein Zielfeld gesetzt, zum anderen geglitten: Roboter ${i} fährt dorthin`, nachher === b.cell,
      `${vorher} -> ${nachher}, erwartet ${b.cell} (nicht ${a.cell})`);
    geprueft = true;
  }
  check('ein Hinübergleiten liess sich prüfen', geprueft);
}

check('keine Fehler in der Konsole', errors.length === 0, errors.join(' | '));

await page.screenshot({ path: path.join(os.tmpdir(), 'rr-touch.png') });
console.log(`\nBildschirmfoto: ${path.join(os.tmpdir(), 'rr-touch.png')}`);

await browser.close();
server.kill();
fs.rmSync(SETS_DIR, { recursive: true, force: true });
console.log(failures ? `\n${failures} Fehler\n` : '\nAlles in Ordnung.\n');
process.exit(failures ? 1 : 0);

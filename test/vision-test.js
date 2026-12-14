// Prüft die Bildauswertung an künstlichen Brettfotos.
//
// Die Bilder entstehen in test/fixtures/fake-photo.js und werden gezielt
// verschlechtert: Perspektive, Drehung, Unschärfe, Rauschen, Verlauf,
// Glanzfleck. Geprüft wird jedes Mal dasselbe Paar Fragen:
//
//   1. Wird das richtige der 384 Bretter erkannt?
//   2. Stehen die fünf Roboter hinterher auf den richtigen Feldern?
//
// Gestartet wird ein echter Server und ein echter Browser — die Module laufen
// also genau so, wie sie später auf dem Handy laufen.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// Playwright ist Werkzeug, keine Abhängigkeit des Spiels: Der Test nutzt eine
// vorhandene Installation (auch eine globale) und überspringt sich selbst,
// wenn keine da ist. So bleibt `npm install` für das Spiel schlank.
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
  console.log('Playwright nicht gefunden — Bildtest übersprungen.');
  console.log('Installieren mit:  npm i -D playwright && npx playwright install chromium');
  process.exit(0);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PORT = 17390;
const SETS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-sets-'));
const ORIGIN = `http://127.0.0.1:${PORT}`;

let failures = 0;
const check = (name, cond, extra = '') => {
  if (!cond) {
    failures++;
    console.log(`  FEHLER  ${name}${extra ? ' — ' + extra : ''}`);
  }
};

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
  server.stderr.on('data', (d) => process.stderr.write(d));
});

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
page.on('pageerror', (e) => console.log('  Seitenfehler:', e.message));
await page.goto(`${ORIGIN}/__leer`); // 404-Seite: gleiche Herkunft, aber ohne App
await page.addScriptTag({ path: path.join(__dirname, 'fixtures', 'fake-photo.js') });

// --- Szenarien ---------------------------------------------------------------

// Ecken im Zielbild, normiert 0..1. Dreh- und Stürzwinkel werden daraus
// berechnet; "inset" bildet ab, dass das Brett den Rahmen nicht ganz ausfüllt.
function corners({ rotate = 0, keystone = 0, inset = 0, shift = 0 }) {
  const a = (rotate * Math.PI) / 180;
  const base = [
    [inset, inset],
    [1 - inset, inset],
    [1 - inset, 1 - inset],
    [inset, 1 - inset],
  ];
  return base.map(([x, y], i) => {
    // Stürzende Linien: obere Kante schmaler als die untere.
    const k = i === 0 || i === 1 ? keystone : -keystone;
    let px = x + (x - 0.5) * k;
    let py = y;
    const dx = px - 0.5;
    const dy = py - 0.5;
    return [0.5 + (dx * Math.cos(a) - dy * Math.sin(a)) + shift, 0.5 + (dx * Math.sin(a) + dy * Math.cos(a))];
  });
}

const SCENARIOS = [
  { name: 'ideal', opts: {} },
  { name: 'Rahmen nicht ausgefüllt', opts: { corners: corners({ inset: 0.04 }) } },
  { name: 'leicht gedreht (1,5 Grad)', opts: { corners: corners({ rotate: 1.5 }) } },
  { name: 'gedreht (3 Grad)', opts: { corners: corners({ rotate: 3 }) } },
  { name: 'stürzende Linien', opts: { corners: corners({ keystone: 0.06 }) } },
  { name: 'unscharf + Rauschen', opts: { blur: 2, noise: 0.05 } },
  { name: 'Lichtverlauf', opts: { gradient: 0.42 } },
  { name: 'Glanzfleck', opts: { glare: { x: 0.33, y: 0.3, r: 0.3, strength: 0.75 } } },
  { name: 'dunkel (Abendlicht)', opts: { gradient: 0.15, gamma: 1.5 } },
  {
    name: 'alles zusammen',
    opts: {
      corners: corners({ rotate: 1.2, keystone: 0.05, inset: 0.03 }),
      blur: 2,
      noise: 0.04,
      gradient: 0.3,
      glare: { x: 0.7, y: 0.25, r: 0.26, strength: 0.5 },
    },
  },
];

const BOARDS_PER_SCENARIO = 12;

const results = await page.evaluate(
  async ({ scenarios, boardsPerScenario }) => {
    const { catalog } = await import('/src/fingerprint.js');
    const { recognize } = await import('/recognize.js');
    const { CENTER } = await import('/src/board.js');

    const list = catalog();
    const centerSet = new Set(CENTER);

    // Fester Zufall, damit Durchläufe vergleichbar bleiben.
    let seed = 0x5eed;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const colors = ['red', 'green', 'blue', 'yellow', 'silver'];

    function placeRobots(board, { onOwnTarget = 0 } = {}) {
      const used = new Set(centerSet);
      const robots = [];
      const byColor = {};
      for (const t of board.targets) {
        if (t.vortex) continue;
        (byColor[t.color] ||= []).push(t.cell);
      }
      let forced = onOwnTarget;
      for (const color of colors) {
        let cell;
        if (forced > 0 && byColor[color]?.length) {
          cell = byColor[color][Math.floor(rnd() * byColor[color].length)];
          forced--;
          if (used.has(cell)) cell = undefined;
        }
        while (cell === undefined || used.has(cell)) cell = Math.floor(rnd() * 256);
        used.add(cell);
        robots.push({ cell, color });
      }
      return robots;
    }

    const out = [];
    for (const sc of scenarios) {
      let boardOk = 0;
      let robotsOk = 0;
      let confident = 0;
      let confidentWrong = 0;
      let silentlyWrong = 0;
      let gridQuality = 0;
      const misses = [];

      for (let i = 0; i < boardsPerScenario; i++) {
        const board = list[Math.floor(rnd() * list.length)];
        const robots = placeRobots(board, { onOwnTarget: sc.onOwnTarget || 0 });
        const img = window.FakePhoto.render(board, robots, { ...sc.opts, seed: i + 1 });

        const res = recognize(img);
        const rightBoard = res.board && res.board.id === board.id;
        if (rightBoard) boardOk++;
        if (res.ok && rightBoard) confident++;
        if (res.ok && !rightBoard) confidentWrong++;
        gridQuality += res.frame.grid.quality;

        const expect = Object.fromEntries(robots.map((r) => [r.color, r.cell]));
        const got = res.robots || {};
        const allRight = rightBoard && colors.every((c) => got[c] === expect[c]);
        if (allRight) robotsOk++;

        // Entscheidend für die Oberfläche: Jeder Fehlgriff muss gemeldet sein.
        // Ein stillschweigend falscher Roboter wäre der eine Fehler, den der
        // Benutzer nicht bemerken kann.
        for (const c of colors) {
          if (got[c] === expect[c]) continue;
          const flagged =
            !res.ok ||
            res.problems.some((p) => p.color === c) ||
            res.problems.some((p) => p.key === 'scanGlare' || p.key === 'scanGridWeak');
          if (!flagged) silentlyWrong++;
        }

        if (!allRight && misses.length < 3) {
          misses.push({
            board: board.layout,
            wrong: colors.filter((c) => got[c] !== expect[c]).map((c) => `${c}:${expect[c]}->${got[c]}`),
            rightBoard,
            quality: Math.round(res.frame.grid.quality * 100) / 100,
          });
        }
      }

      out.push({
        name: sc.name,
        boardOk,
        robotsOk,
        confident,
        confidentWrong,
        silentlyWrong,
        avgQuality: gridQuality / boardsPerScenario,
        misses,
      });
    }
    return out;
  },
  { scenarios: SCENARIOS, boardsPerScenario: BOARDS_PER_SCENARIO }
);

// --- Auswertung --------------------------------------------------------------

console.log(`\nJe ${BOARDS_PER_SCENARIO} zufällige Bretter pro Szenario.\n`);
console.log('Szenario                        Brett   Roboter  Raster  sicher+falsch  still+falsch');
for (const r of results) {
  console.log(
    `${r.name.padEnd(30)} ${String(r.boardOk).padStart(2)}/${BOARDS_PER_SCENARIO}  ` +
      `${String(r.robotsOk).padStart(4)}/${BOARDS_PER_SCENARIO}  ` +
      `${r.avgQuality.toFixed(2).padStart(6)}  ${String(r.confidentWrong).padStart(13)}  ${String(r.silentlyWrong).padStart(11)}`
  );
  for (const m of r.misses) {
    console.log(`        ${m.rightBoard ? 'Brett ok' : 'BRETT FALSCH'} q=${m.quality} ${m.wrong.join(' ')}`);
  }
}

const byName = Object.fromEntries(results.map((r) => [r.name, r]));
const all = BOARDS_PER_SCENARIO;

// Harte Zusicherungen, in JEDEM Szenario:
//   1. Nie "sicher" und gleichzeitig das falsche Brett.
//   2. Nie ein falscher Roboter ohne Hinweis darauf.
// Beides zusammen heißt: Das Ergebnis kann unvollständig sein, aber es
// behauptet nie etwas, das der Benutzer nicht nachprüfen könnte.
for (const r of results) {
  check(`nie sicher und falsch: ${r.name}`, r.confidentWrong === 0, `${r.confidentWrong} Fälle`);
  check(`kein stiller Fehlgriff: ${r.name}`, r.silentlyWrong === 0, `${r.silentlyWrong} Fälle`);
}

// Das Brett muss unter allen realistischen Bedingungen sitzen — das ist der
// Teil, der aus Daten kommt und deshalb verlässlich sein kann.
for (const name of [
  'ideal',
  'Rahmen nicht ausgefüllt',
  'leicht gedreht (1,5 Grad)',
  'stürzende Linien',
  'unscharf + Rauschen',
  'Lichtverlauf',
  'Glanzfleck',
  'dunkel (Abendlicht)',
  'alles zusammen',
]) {
  check(`${name}: Brett erkannt`, byName[name].boardOk >= all - 1, `${byName[name].boardOk}/${all}`);
}

// Bei sauberer Aufnahme müssen auch alle fünf Figuren stimmen.
for (const name of ['ideal', 'Rahmen nicht ausgefüllt', 'unscharf + Rauschen', 'Lichtverlauf', 'dunkel (Abendlicht)']) {
  check(`${name}: Roboter erkannt`, byName[name].robotsOk >= all - 1, `${byName[name].robotsOk}/${all}`);
}

// Bei Perspektive und Drehung bleibt vor allem der Silberroboter schwierig:
// Er hat keine Farbe, über die er sich verraten könnte, und muss allein über
// Helligkeit und Gleichmäßigkeit gefunden werden. Diese Fälle übernimmt die
// KI-Auswertung (public/ai-scan.js) — hier wird nur verlangt, dass die
// klassische Erkennung sie nicht stillschweigend falsch beantwortet.
for (const name of ['leicht gedreht (1,5 Grad)', 'stürzende Linien']) {
  check(`${name}: Roboter mehrheitlich erkannt`, byName[name].robotsOk >= all / 2, `${byName[name].robotsOk}/${all}`);
}

await browser.close();
server.kill();

console.log(failures ? `\n${failures} Fehler\n` : '\nAlles in Ordnung.\n');
process.exit(failures ? 1 : 0);

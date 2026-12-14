// Prüft Brett-Sets und das Dazulernen.
//
// Zwei Dinge stehen hier auf dem Spiel:
//
//   1. Mehrere Auflagen nebeneinander. Liegt ein Brett aus Satz B vor der
//      Kamera, muss die Erkennung Satz B wählen — und nicht die ähnlichste
//      Anordnung aus Satz A.
//
//   2. Dazulernen darf nie schaden. Ein Profil, das aus bestätigten Scans
//      lernt, muss sich in Richtung der Beobachtungen bewegen, aber die
//      Erkennung nie enger machen, als sie ab Werk war. Sonst entsteht der
//      schlimmste Fehler überhaupt: Was einmal übersehen wurde, kommt nie
//      zur Bestätigung — und wird deshalb auch nie wieder gelernt.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  builtinSet,
  validateSet,
  normalizeSet,
  learnProfile,
  circularMean,
  trimSamples,
  DEFAULT_PROFILE,
} from '../src/boardsets.js';
import { matchTargets, catalog, resetCatalog } from '../src/fingerprint.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'ok  ' : 'FEHLER'}  ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
};

// --- 1. Prüfung von Sätzen ---------------------------------------------------

console.log('\nSätze prüfen');
check('eingebauter Satz ist gültig', validateSet(builtinSet()).length === 0, validateSet(builtinSet()).join('; '));
check('leeres Objekt wird abgelehnt', validateSet({}).length > 0);
check(
  'Satz mit drei Plättchen wird abgelehnt',
  validateSet({ id: 'x', quadrants: builtinSet().quadrants.filter((q) => q.tile !== 4) }).some((p) =>
    p.includes('Plättchen')
  )
);
check(
  'unzulässige Wandangabe wird abgelehnt',
  validateSet({
    id: 'x',
    quadrants: builtinSet().quadrants.map((q) => (q.name === '1A' ? { ...q, walls: [[1, 0, 'Q']] } : q)),
  }).some((p) => p.includes('Wandangabe'))
);
check('unzulässige id wird abgelehnt', validateSet({ id: 'Groß Schreibung', quadrants: builtinSet().quadrants }).length > 0);

// --- 2. Mehrere Sätze unterscheiden ------------------------------------------

console.log('\nZwei Auflagen nebeneinander');

// Eine zweite "Auflage": dieselben Plättchen, aber die Farben der Ziele
// durchgetauscht. Geometrisch identisch, farblich verschieden — der härteste
// Fall, weil die Positionen allein nicht mehr entscheiden.
const ROTATE = { red: 'green', green: 'blue', blue: 'yellow', yellow: 'red' };
const setB = normalizeSet({
  id: 'auflage-b',
  name: 'Testauflage B',
  quadrants: builtinSet().quadrants.map((q) => ({
    ...q,
    name: q.name + 'b',
    goals: q.goals.map(([x, y, color, symbol]) =>
      color === 'vortex' ? [x, y, color, symbol] : [x, y, ROTATE[color], symbol]
    ),
  })),
});
check('zweite Auflage ist gültig', validateSet(setB).length === 0, validateSet(setB).join('; '));

resetCatalog();
const sets = [builtinSet(), setB];
const listA = catalog(builtinSet());
const listB = catalog(setB);
check('beide Kataloge haben 384 Anordnungen', listA.length === 384 && listB.length === 384);

let rightSet = 0;
let wrongSet = 0;
for (let i = 0; i < 60; i++) {
  for (const [idx, list] of [listA, listB].entries()) {
    const entry = list[(i * 37 + idx * 11) % list.length];
    const observed = entry.targets.map((t) => ({ cell: t.cell, color: t.color, symbol: t.symbol }));
    const m = matchTargets(observed, { sets });
    if (m.set.id === sets[idx].id && m.best.id === entry.id) rightSet++;
    else wrongSet++;
  }
}
check('richtige Auflage gewählt', wrongSet === 0, `${wrongSet} von ${rightSet + wrongSet} daneben`);

// Ohne Farbangaben sind die beiden Auflagen nicht unterscheidbar — dann darf
// die Erkennung sich auch nicht sicher sein.
const entry = listA[7];
const positionsOnly = entry.targets.map((t) => ({ cell: t.cell }));
const ambiguous = matchTargets(positionsOnly, { sets });
check(
  'ohne Farben wird Mehrdeutigkeit zwischen Auflagen gemeldet',
  !ambiguous.confident,
  `margin ${ambiguous.margin}`
);

// --- 3. Lernen ----------------------------------------------------------------

console.log('\nDazulernen');
check('Mittelwert über den Farbkreis', Math.abs(circularMean([350, 10, 0]) - 0) < 0.001, String(circularMean([350, 10, 0])));

const makeSamples = (color, hue, n = 20, sat = 0.5) =>
  Array.from({ length: n }, (_, i) => ({ class: 'printed', color, h: hue + (i % 5) - 2, s: sat }));

const shifted = learnProfile(makeSamples('red', 14), DEFAULT_PROFILE);
check(
  'Farbton wandert in Richtung der Beispiele',
  shifted.profile.palette.red.hue > DEFAULT_PROFILE.palette.red.hue,
  `${DEFAULT_PROFILE.palette.red.hue} -> ${shifted.profile.palette.red.hue}`
);

const far = learnProfile(makeSamples('red', 120), DEFAULT_PROFILE);
const moved = Math.abs(far.profile.palette.red.hue - DEFAULT_PROFILE.palette.red.hue);
check('ein Ausreißerschwung wird begrenzt', moved <= 12.01, `um ${moved.toFixed(1)} Grad verschoben`);
check('Begrenzung wird gemeldet', far.report.some((r) => r.color === 'red' && r.clamped));

const fewer = learnProfile(makeSamples('green', 140, 3), DEFAULT_PROFILE);
check(
  'zu wenige Beispiele ändern nichts',
  fewer.profile.palette.green.hue === DEFAULT_PROFILE.palette.green.hue,
  JSON.stringify(fewer.profile.palette.green)
);

const narrow = learnProfile(makeSamples('blue', 213, 40), DEFAULT_PROFILE);
check(
  'Spanne wird nicht enger als die Vorgabe erlaubt',
  narrow.profile.palette.blue.spread >= DEFAULT_PROFILE.palette.blue.spread * 0.7,
  `${DEFAULT_PROFILE.palette.blue.spread} -> ${narrow.profile.palette.blue.spread}`
);

const satUp = learnProfile(makeSamples('red', 2, 20, 0.9), DEFAULT_PROFILE);
check(
  'Sättigungsschwelle wird nie angehoben',
  satUp.profile.tuning.minSaturation <= DEFAULT_PROFILE.tuning.minSaturation,
  `${DEFAULT_PROFILE.tuning.minSaturation} -> ${satUp.profile.tuning.minSaturation}`
);

const satDown = learnProfile(makeSamples('red', 2, 20, 0.12), DEFAULT_PROFILE);
check(
  'blasse Aufdrucke senken die Schwelle',
  satDown.profile.tuning.minSaturation < DEFAULT_PROFILE.tuning.minSaturation,
  `-> ${satDown.profile.tuning.minSaturation}`
);

const many = trimSamples([...makeSamples('red', 2, 500), ...makeSamples('blue', 213, 500)], 200);
check('Beispielvorrat wird begrenzt', many.length === 400, `${many.length}`);

// --- 4. Über den Server -------------------------------------------------------

console.log('\nServer-Schnittstelle');
const PORT = 17394;
const SETS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-sets-'));
const CLEANUP = [];
const server = spawn(process.execPath, ['server.js'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', RR_SETS_DIR: SETS_DIR },
  stdio: ['ignore', 'pipe', 'pipe'],
});
await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('Server startet nicht')), 10000);
  server.stdout.on('data', (d) => d.toString().includes('läuft') && (clearTimeout(timer), resolve()));
});

try {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/api/boardsets`)).json();
  check('Satzliste enthält den eingebauten Satz', list.some((s) => s.id === 'original'), JSON.stringify(list.map((s) => s.id)));

  const before = list.find((s) => s.id === 'original').profile.palette.red.hue;
  const samples = Array.from({ length: 30 }, (_, i) => ({
    class: 'printed',
    color: 'red',
    h: 12 + (i % 4),
    s: 0.45,
    v: 0.8,
  }));
  const learned = await (
    await fetch(`http://127.0.0.1:${PORT}/api/learn`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ setId: 'original', samples }),
    })
  ).json();
  CLEANUP.push(path.join(SETS_DIR, 'original.profile.json'), path.join(SETS_DIR, 'original.samples.json'));

  check('Lernen wird angenommen', learned.samples === 30, JSON.stringify(learned.error || learned.samples));
  check(
    'Profil hat sich bewegt',
    learned.profile.palette.red.hue !== before,
    `${before} -> ${learned.profile?.palette?.red?.hue}`
  );

  const again = await (await fetch(`http://127.0.0.1:${PORT}/api/boardsets`)).json();
  check(
    'gelerntes Profil wird ausgeliefert',
    again.find((s) => s.id === 'original').profile.palette.red.hue === learned.profile.palette.red.hue
  );

  const bad = await fetch(`http://127.0.0.1:${PORT}/api/learn`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ setId: 'gibtsnicht', samples }),
  });
  check('unbekannter Satz wird abgelehnt', bad.status === 404, `Status ${bad.status}`);
} finally {
  server.kill();
  for (const f of CLEANUP) {
    try {
      fs.unlinkSync(f);
    } catch {
      /* war nicht da */
    }
  }
}

console.log(failures ? `\n${failures} Fehler\n` : '\nAlles in Ordnung.\n');
process.exit(failures ? 1 : 0);

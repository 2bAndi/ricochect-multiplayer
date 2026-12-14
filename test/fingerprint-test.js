// Prüft die Brett-Erkennung über den Zielfeld-Fingerabdruck.
//
// Die Frage, die hier beantwortet wird: Reichen die 17 Zielfelder, um aus 384
// Anordnungen die richtige zu bestimmen — auch wenn ein paar davon falsch
// erkannt wurden oder fehlen? Wenn ja, müssen die Wände nie aus dem Bild
// gelesen werden.

import { catalog, matchTargets, geometryKey, cornerOf } from '../src/fingerprint.js';
import { CELLS, SIZE, mulberry32 } from '../src/board.js';

let failures = 0;
const check = (name, cond, extra = '') => {
  if (!cond) {
    failures++;
    console.log(`  FEHLER  ${name}${extra ? ' — ' + extra : ''}`);
  }
};

const list = catalog();
console.log(`Katalog: ${list.length} Anordnungen`);
check('384 Anordnungen', list.length === 384, `sind ${list.length}`);

// --- 1. Sind alle Bretter wirklich verschieden? -----------------------------

const hashes = new Map();
for (const e of list) {
  const h = [...e.walls].join(',') + '|' + e.targets.map((t) => `${t.cell}${t.color}${t.symbol}`).sort().join(',');
  if (hashes.has(h)) {
    check('Bretter paarweise verschieden', false, `${e.layout} == ${hashes.get(h)}`);
    break;
  }
  hashes.set(h, e.layout);
}
check('Geometrieschlüssel eindeutig', new Set(list.map(geometryKey)).size === 384);
check('je 17 Ziele', list.every((e) => e.targets.length === 17));

// --- 2. Perfekte Beobachtung: wird immer die richtige Anordnung gefunden? ---

let perfect = 0;
let minMargin = Infinity;
for (const e of list) {
  const observed = e.targets.map((t) => ({ cell: t.cell, color: t.color, symbol: t.symbol }));
  const m = matchTargets(observed);
  if (m.best.id === e.id) perfect++;
  minMargin = Math.min(minMargin, m.margin);
}
console.log(`Vollständige Beobachtung: ${perfect}/384 richtig, kleinster Abstand ${minMargin}`);
check('perfekte Erkennung bei vollständiger Beobachtung', perfect === 384, `nur ${perfect}`);

// --- 3. Nur Positionen, ohne Farbe und Symbol -------------------------------

let posOnly = 0;
let posMinMargin = Infinity;
for (const e of list) {
  const observed = e.targets.map((t) => ({ cell: t.cell }));
  const m = matchTargets(observed);
  if (m.best.id === e.id) posOnly++;
  posMinMargin = Math.min(posMinMargin, m.margin);
}
console.log(`Nur Positionen:          ${posOnly}/384 richtig, kleinster Abstand ${posMinMargin}`);
check('Positionen allein genügen', posOnly === 384, `nur ${posOnly}`);

// --- 4. Robustheit: verdeckte und falsch erkannte Ziele ---------------------
//
// Realistische Störungen: Roboter stehen auf Zielfeldern (Ziel fehlt),
// die Farbe wird verwechselt (Rot/Gelb bei warmem Licht), oder die Rasterlage
// ist um ein Feld daneben (Ziel an falscher Stelle gemeldet).

const rng = mulberry32(20261214);
const pick = (arr) => arr[Math.floor(rng() * arr.length)];
const COLORS = ['red', 'green', 'blue', 'yellow'];

function perturb(targets, { drop = 0, recolor = 0, misplace = 0 }) {
  let obs = targets.map((t) => ({ cell: t.cell, color: t.color, symbol: t.symbol }));
  // zufällige Auswahl entfernen
  for (let i = 0; i < drop && obs.length; i++) obs.splice(Math.floor(rng() * obs.length), 1);
  for (let i = 0; i < recolor && obs.length; i++) {
    const o = obs[Math.floor(rng() * obs.length)];
    o.color = pick(COLORS.filter((c) => c !== o.color));
  }
  for (let i = 0; i < misplace && obs.length; i++) {
    const o = obs[Math.floor(rng() * obs.length)];
    o.cell = Math.floor(rng() * CELLS);
  }
  return obs;
}

// Mehr als fünf Ziele können gar nicht verdeckt sein: Es gibt nur fünf
// Roboter. Die Fälle darüber stehen für Erkennungsaussetzer — eine Ecke im
// Schatten, Spiegelung auf dem Karton — und sind bewusst härter als die
// Wirklichkeit. Bei ihnen wird nur noch gefordert, dass das Ergebnis dann
// als unsicher gemeldet wird (Abschnitt 5), nicht mehr, dass es stimmt.
const scenarios = [
  { name: '5 Ziele verdeckt (Maximum real)', drop: 5, require: 378 },
  { name: '3 Farben vertauscht', recolor: 3, require: 384 },
  { name: '3 Ziele daneben', misplace: 3, require: 380 },
  // Alles gleichzeitig: fünf Roboter auf Zielen UND zwei Farbverwechslungen
  // UND zwei Rasterfehler. Hier verliert gelegentlich eine Ecke ihre gesamte
  // Beobachtung, dann ist die Plättchenseite dort nicht mehr entscheidbar.
  // Dass es in diesen Fällen trotzdem nie SICHER falsch meldet, prüft die
  // Spalte daneben — und genau darauf verlässt sich die Oberfläche.
  { name: '5 verdeckt + 2 Farben + 2 daneben', drop: 5, recolor: 2, misplace: 2, require: 358 },
  { name: '8 Ziele verdeckt (Aussetzer)', drop: 8, require: 0 },
  { name: '6 verdeckt + 3 daneben (Aussetzer)', drop: 6, misplace: 3, require: 0 },
];

// Die wichtigste Zusicherung steht in der letzten Spalte: "sicher UND falsch"
// muss in JEDEM Szenario null sein. Ein unsicheres Ergebnis ist harmlos — die
// Oberfläche zeigt das erkannte Brett ohnehin zur Bestätigung. Ein falsches,
// das sich als sicher ausgibt, wäre der eine Fehler, der wehtut.
for (const sc of scenarios) {
  let ok = 0;
  let confident = 0;
  let confidentWrong = 0;
  for (const e of list) {
    const m = matchTargets(perturb(e.targets, sc));
    const right = m.best.id === e.id;
    if (right) ok++;
    if (m.confident && right) confident++;
    if (m.confident && !right) confidentWrong++;
  }
  const pct = ((ok / 384) * 100).toFixed(1);
  console.log(
    `${sc.name.padEnd(36)} ${String(ok).padStart(3)}/384 richtig (${pct.padStart(5)} %), sicher: ${String(confident).padStart(3)}, sicher+falsch: ${confidentWrong}`
  );
  if (sc.require) check(`Robustheit: ${sc.name}`, ok >= sc.require, `nur ${ok}/384`);
  check(`nie sicher und falsch: ${sc.name}`, confidentWrong === 0, `${confidentWrong} Fälle`);
}

// --- 4b. Ganze Ecke verdeckt: wird genau diese Ecke als unsicher gemeldet? --
//
// Sind alle vier Ziele einer Ecke verdeckt, ist dort nicht entscheidbar,
// welche Seite des Plättchens liegt — die Wände unterscheiden sich, die
// sichtbaren Ziele nicht. Das Ergebnis muss dann nicht falsch sein, aber die
// Ecke muss als unsicher markiert sein, damit die Oberfläche nachfragen kann.

let blindCornerFlagged = 0;
let blindCornerSilent = 0;
for (const e of list) {
  for (let qPos = 0; qPos < 4; qPos++) {
    const obs = e.targets
      .filter((t) => cornerOf(t.cell) !== qPos)
      .map((t) => ({ cell: t.cell, color: t.color, symbol: t.symbol }));
    const m = matchTargets(obs);
    const corner = m.corners.find((c) => c.qPos === qPos);
    // Der Wirbel liegt auf Plättchen 4 — dessen beide Seiten haben ihn an
    // verschiedenen Stellen, aber beide innerhalb derselben Ecke. Auch hier
    // bleibt die Ecke ohne Beobachtung unentscheidbar.
    if (corner.certain) blindCornerSilent++;
    else blindCornerFlagged++;
  }
}
console.log(`Ecke komplett verdeckt:  ${blindCornerFlagged}/${blindCornerFlagged + blindCornerSilent} als unsicher erkannt`);
check('verdeckte Ecke wird als unsicher gemeldet', blindCornerSilent === 0, `${blindCornerSilent} stillschweigend geraten`);

// Umgekehrt: Bei vollständiger Beobachtung muss jede Ecke als sicher gelten.
let allCertain = 0;
for (const e of list) {
  const obs = e.targets.map((t) => ({ cell: t.cell, color: t.color, symbol: t.symbol }));
  const m = matchTargets(obs);
  if (m.corners.every((c) => c.certain)) allCertain++;
}
console.log(`Vollständig beobachtet:  ${allCertain}/384 mit vier sicheren Ecken`);
check('vollständige Beobachtung ergibt vier sichere Ecken', allCertain === 384, `nur ${allCertain}`);

// --- 5. Falschmeldung ausgeschlossen? ---------------------------------------
//
// Wichtiger als "findet das Richtige" ist "behauptet nichts Falsches".
// Bei Unsinn im Bild darf `confident` nicht gesetzt sein.

let falseConfident = 0;
for (let trial = 0; trial < 200; trial++) {
  const observed = Array.from({ length: 17 }, () => ({
    cell: Math.floor(rng() * CELLS),
    color: pick(COLORS),
  }));
  const m = matchTargets(observed);
  if (m.confident) falseConfident++;
}
console.log(`Zufälliger Unsinn:       ${falseConfident}/200 fälschlich als sicher gemeldet`);
check('kein falsches Selbstvertrauen', falseConfident === 0, `${falseConfident} von 200`);

// Und: bei einer richtigen, aber stark gestörten Beobachtung lieber unsicher
// melden als falsch — das prüft Szenario 6 oben über `confident`.

let wrongButConfident = 0;
for (const e of list) {
  const m = matchTargets(perturb(e.targets, { drop: 9, misplace: 4 }));
  if (m.confident && m.best.id !== e.id) wrongButConfident++;
}
console.log(`Stark gestört:           ${wrongButConfident}/384 sicher UND falsch`);
check('nie sicher und falsch zugleich', wrongButConfident === 0, `${wrongButConfident}`);

console.log(failures ? `\n${failures} Fehler\n` : '\nAlles in Ordnung.\n');
process.exit(failures ? 1 : 0);

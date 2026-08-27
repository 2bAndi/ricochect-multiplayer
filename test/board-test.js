// Prüft die Original-Quadranten und das Zusammenlegen der Bretter.
//
//   node test/board-test.js
//
// Der wichtigste Test ist die Farbe/Symbol-Invariante: Jedes der vier
// Plättchen trägt auf BEIDEN Seiten dieselbe Zuordnung, und die vier
// Plättchen zusammen ergeben genau die 16 möglichen Kombinationen. Ein
// Tippfehler in den Layoutdaten bricht das fast sicher.

import { QUADRANTS, COLORS, SYMBOLS } from '../src/quadrants.js';
import { allArrangements, composeBoard, generateBoard, CENTER, CELLS, SIZE, idx, rc } from '../src/board.js';

let errors = 0;
const fail = (m) => {
  console.error('FEHLER: ' + m);
  errors++;
};
const ok = (m) => console.log('  ✓ ' + m);

// --- 1. Die Quadrantendaten selbst -----------------------------------------

if (QUADRANTS.length !== 8) fail(`8 Quadrantenseiten erwartet, ${QUADRANTS.length} gefunden`);

for (const tile of [1, 2, 3, 4]) {
  const faces = QUADRANTS.filter((q) => q.tile === tile);
  if (faces.length !== 2) fail(`Plättchen ${tile} hat ${faces.length} Seiten statt 2`);
}
ok('vier Plättchen mit je zwei Seiten');

// Farbe/Symbol-Zuordnung pro Plättchen, auf beiden Seiten identisch
const tileMapping = {};
for (const q of QUADRANTS) {
  const map = {};
  for (const [, , color, symbol] of q.goals) {
    if (color === 'vortex') continue;
    map[color] = symbol;
  }
  if (Object.keys(map).length !== 4) fail(`${q.name}: ${Object.keys(map).length} farbige Ziele statt 4`);
  if (!tileMapping[q.tile]) tileMapping[q.tile] = map;
  else {
    for (const color of COLORS) {
      if (tileMapping[q.tile][color] !== map[color])
        fail(`Plättchen ${q.tile}: ${color} ist ${tileMapping[q.tile][color]} auf einer, ${map[color]} auf der anderen Seite`);
    }
  }
}
ok('beide Seiten eines Plättchens tragen dieselbe Farbe/Symbol-Zuordnung');

// Über alle vier Plättchen: jede der 16 Kombinationen genau einmal
const combos = new Set();
for (const tile of [1, 2, 3, 4]) {
  for (const color of COLORS) combos.add(`${color}/${tileMapping[tile][color]}`);
}
if (combos.size !== 16) fail(`${combos.size} verschiedene Farbe/Symbol-Paare statt 16`);
for (const color of COLORS) {
  const seen = [1, 2, 3, 4].map((t) => tileMapping[t][color]);
  if (new Set(seen).size !== 4) fail(`Farbe ${color} hat nicht alle vier Symbole: ${seen.join(', ')}`);
}
ok('die vier Plättchen ergeben alle 16 Farbe/Symbol-Paare, jedes genau einmal');

// Wirbel nur auf Plättchen 4, dort auf beiden Seiten
for (const q of QUADRANTS) {
  const v = q.goals.filter((g) => g[2] === 'vortex').length;
  if (q.tile === 4 && v !== 1) fail(`${q.name}: ${v} Wirbel statt 1`);
  if (q.tile !== 4 && v !== 0) fail(`${q.name}: Wirbel auf Plättchen ${q.tile}`);
}
ok('Wirbel liegt auf beiden Seiten von Plättchen 4');

// Jedes Ziel sitzt in einer Wandecke; jede Seite hat die zwei Randnasen
for (const q of QUADRANTS) {
  for (const [gx, gy] of q.goals) {
    const wall = q.walls.find(([wx, wy]) => wx === gx && wy === gy);
    if (!wall) fail(`${q.name}: Ziel (${gx},${gy}) ohne Wand`);
    else if (wall[2].length < 2) fail(`${q.name}: Ziel (${gx},${gy}) hat nur eine Wandseite`);
  }
  if (!q.walls.some(([x, y, s]) => y === 0 && s === 'E')) fail(`${q.name}: Randnase an der Oberkante fehlt`);
  if (!q.walls.some(([x, y, s]) => x === 0 && s === 'S')) fail(`${q.name}: Randnase an der linken Kante fehlt`);
  if (!q.walls.some(([x, y, s]) => x === 7 && y === 7 && s === 'NESW')) fail(`${q.name}: Mittelstückfeld fehlt`);
}
ok('jedes Ziel sitzt in einer Wandecke, Randnasen und Mittelstück vorhanden');

// --- 2. Alle 384 zusammengelegten Bretter -----------------------------------

const arrangements = allArrangements();
if (arrangements.length !== 384) fail(`384 Anordnungen erwartet, ${arrangements.length} erzeugt`);

const layoutSignatures = new Set();
let checked = 0;

for (const arrangement of arrangements) {
  const board = composeBoard(arrangement);
  checked++;
  const label = board.layout;

  if (board.targets.length !== 17) fail(`${label}: ${board.targets.length} Ziele statt 17`);
  if (board.targets.filter((t) => t.vortex).length !== 1) fail(`${label}: Wirbel fehlt oder doppelt`);

  const cells = new Set(board.targets.map((t) => t.cell));
  if (cells.size !== 17) fail(`${label}: zwei Ziele auf demselben Feld`);

  const pairs = new Set(board.targets.filter((t) => !t.vortex).map((t) => `${t.color}/${t.symbol}`));
  if (pairs.size !== 16) fail(`${label}: nur ${pairs.size} verschiedene Farbe/Symbol-Paare`);

  for (const t of board.targets) {
    if (CENTER.includes(t.cell)) fail(`${label}: Ziel im Mittelstück`);
    const [r, c] = rc(t.cell);
    if (r === 0 || r === 15 || c === 0 || c === 15) fail(`${label}: Ziel am Brettrand`);
    const w = board.walls[t.cell];
    const n = [1, 2, 4, 8].filter((b) => w & b).length;
    if (n < 2) fail(`${label}: Ziel mit nur ${n} Wand/Wänden`);
  }

  // Mittelstück muss von allen Seiten dicht sein.
  for (const cell of CENTER) {
    if (board.walls[cell] !== 15) fail(`${label}: Mittelstück nicht geschlossen`);
  }

  // Wände beidseitig?
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      const cell = idx(r, c);
      if (c < SIZE - 1 && !!(board.walls[cell] & 2) !== !!(board.walls[cell + 1] & 8))
        fail(`${label}: einseitige Wand bei ${r},${c}`);
      if (r < SIZE - 1 && !!(board.walls[cell] & 4) !== !!(board.walls[cell + SIZE] & 1))
        fail(`${label}: einseitige Wand bei ${r},${c}`);
    }
  }

  // Keine eingemauerte Zelle außerhalb des Mittelstücks.
  for (let cell = 0; cell < CELLS; cell++) {
    if (!CENTER.includes(cell) && board.walls[cell] === 15) fail(`${label}: eingemauerte Zelle ${cell}`);
  }

  layoutSignatures.add(Array.from(board.walls).join(',') + '|' + board.targets.map((t) => t.cell).join(','));
}

ok(`alle ${checked} Anordnungen ergeben gültige Bretter`);
console.log(`  · davon ${layoutSignatures.size} verschiedene Brettbilder (Drehungen des ganzen Bretts eingerechnet)`);

// --- 3. Zufallsbretter ------------------------------------------------------

for (let seed = 1; seed <= 200; seed++) {
  const b = generateBoard(seed);
  const tiles = b.quadrants.map((n) => n[0]).sort().join('');
  if (tiles !== '1234') fail(`seed=${seed}: Plättchen ${b.quadrants.join(',')} — nicht je eins von 1..4`);
}
ok('zufällige Bretter nehmen immer genau eine Seite je Plättchen');

console.log('---');
console.log(errors === 0 ? 'OK — Quadranten und Zusammenlegen bestanden.' : `FEHLGESCHLAGEN (${errors})`);
process.exit(errors === 0 ? 0 : 1);

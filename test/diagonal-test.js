// Prüft die Zugregeln auf Brettern mit Schrägen.
//
// Die Schrägen sind der einzige Eingriff in die Bewegung seit dem Grundspiel,
// und sie machen aus einer geraden Fahrt eine, die abbiegen kann. Drei Dinge
// daran sind leicht falsch zu machen:
//
//   1. Die Ablenkrichtung. Ein Spiegel "/" lenkt Nord nach OST, nicht nach
//      West. Ein Vorzeichenfehler fällt beim Spielen erst spät auf.
//   2. Das Verbot anzuhalten. Ein Zug, der auf einer Schräge enden würde, ist
//      UNZULÄSSIG — er hält nicht etwa davor an.
//   3. Das Mitdrehen. Wird ein Plättchen um 90 Grad gedreht, wird aus "/" ein
//      "\". Vergisst man das, stimmt das Brett nur in einer von vier Lagen.
//
// Dazu kommt ein Fall, den die Anleitung nicht regelt: Zwischen zwei Schrägen
// kann ein Roboter im Kreis fahren. Hier gilt ein solcher Zug als wirkungslos.

import {
  SIZE,
  CELLS,
  slide,
  occupancy,
  idx,
  composeBoard,
  encodeDiagonal,
  diagonalColor,
  diagonalOrient,
  rotateOrient,
} from '../src/board.js';

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'ok  ' : 'FEHLER'}  ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
};

const field = (c) => String.fromCharCode(65 + (c % SIZE)) + (Math.floor(c / SIZE) + 1);

/** Leeres Brett mit Außenwänden, dazu gesetzte Schrägen. */
function board(diagonalList = []) {
  const walls = new Uint8Array(CELLS);
  for (let c = 0; c < SIZE; c++) {
    walls[idx(0, c)] |= 1 << 0;
    walls[idx(SIZE - 1, c)] |= 1 << 2;
  }
  for (let r = 0; r < SIZE; r++) {
    walls[idx(r, 0)] |= 1 << 3;
    walls[idx(r, SIZE - 1)] |= 1 << 1;
  }
  const diagonals = new Uint8Array(CELLS);
  for (const [r, c, orient, color] of diagonalList) diagonals[idx(r, c)] = encodeDiagonal(orient, color);
  return { walls, diagonals: diagonalList.length ? diagonals : null };
}

const leer = occupancy([]);

// --- 1. Kodierung ------------------------------------------------------------

console.log('\nKodierung');
for (const orient of ['/', '\\']) {
  for (const color of ['red', 'green', 'blue', 'yellow', 'silver']) {
    const v = encodeDiagonal(orient, color);
    check(
      `${orient} ${color} überlebt Kodierung`,
      diagonalColor(v) === color && diagonalOrient(v) === orient,
      `${diagonalOrient(v)} ${diagonalColor(v)}`
    );
  }
}

// --- 2. Ablenkrichtung -------------------------------------------------------
//
// Roboter startet bei H8 und fährt in jede Richtung gegen eine Schräge, die
// zwei Felder entfernt steht. Geprüft wird, wo er landet.

console.log('\nAblenkung');
const start = idx(7, 7); // H8

// "/" bei H6 (zwei Felder nördlich): Fahrt nach Norden wird nach Osten gelenkt.
check(
  '"/" lenkt Nord nach Ost',
  slide(board([[5, 7, '/', 'red']]), leer, start, 0, 'blue') === idx(5, SIZE - 1),
  field(slide(board([[5, 7, '/', 'red']]), leer, start, 0, 'blue'))
);
check(
  '"/" lenkt Ost nach Nord',
  slide(board([[7, 9, '/', 'red']]), leer, start, 1, 'blue') === idx(0, 9),
  field(slide(board([[7, 9, '/', 'red']]), leer, start, 1, 'blue'))
);
check(
  '"/" lenkt Süd nach West',
  slide(board([[9, 7, '/', 'red']]), leer, start, 2, 'blue') === idx(9, 0),
  field(slide(board([[9, 7, '/', 'red']]), leer, start, 2, 'blue'))
);
check(
  '"/" lenkt West nach Süd',
  slide(board([[7, 5, '/', 'red']]), leer, start, 3, 'blue') === idx(SIZE - 1, 5),
  field(slide(board([[7, 5, '/', 'red']]), leer, start, 3, 'blue'))
);

check(
  '"\\" lenkt Nord nach West',
  slide(board([[5, 7, '\\', 'red']]), leer, start, 0, 'blue') === idx(5, 0),
  field(slide(board([[5, 7, '\\', 'red']]), leer, start, 0, 'blue'))
);
check(
  '"\\" lenkt Ost nach Süd',
  slide(board([[7, 9, '\\', 'red']]), leer, start, 1, 'blue') === idx(SIZE - 1, 9),
  field(slide(board([[7, 9, '\\', 'red']]), leer, start, 1, 'blue'))
);
check(
  '"\\" lenkt Süd nach Ost',
  slide(board([[9, 7, '\\', 'red']]), leer, start, 2, 'blue') === idx(9, SIZE - 1),
  field(slide(board([[9, 7, '\\', 'red']]), leer, start, 2, 'blue'))
);
check(
  '"\\" lenkt West nach Nord',
  slide(board([[7, 5, '\\', 'red']]), leer, start, 3, 'blue') === idx(0, 5),
  field(slide(board([[7, 5, '\\', 'red']]), leer, start, 3, 'blue'))
);

// --- 3. Eigene Farbe fährt durch --------------------------------------------

console.log('\nGleiche Farbe');
const b = board([[5, 7, '/', 'red']]);
check('roter Roboter fährt durch rote Schräge', slide(b, leer, start, 0, 'red') === idx(0, 7), field(slide(b, leer, start, 0, 'red')));
check('blauer Roboter wird abgelenkt', slide(b, leer, start, 0, 'blue') === idx(5, SIZE - 1));
check('silberner Roboter wird abgelenkt', slide(b, leer, start, 0, 'silver') === idx(5, SIZE - 1));

// --- 4. Anhalten auf einer Schräge ist verboten ------------------------------
//
// Schräge bei H6, und direkt östlich davon (dem Ablenkziel) steht ein Roboter.
// Der fahrende Roboter käme auf der Schräge zum Stehen — der Zug ist damit
// unzulässig, nicht etwa "hält bei H7".

console.log('\nAnhalten verboten');
const blockiert = occupancy([idx(5, 8)]);
const ergebnis = slide(board([[5, 7, '/', 'red']]), blockiert, start, 0, 'blue');
check('Zug, der auf der Schräge enden würde, ist unzulässig', ergebnis === start, `endet auf ${field(ergebnis)}`);

// Gegenprobe: dieselbe Lage, aber der Roboter hat die Farbe der Schräge —
// dann ist die Schräge für ihn nicht da, und er darf dort halten.
const durch = slide(board([[5, 7, '/', 'red']]), occupancy([idx(4, 7)]), start, 0, 'red');
check('eigener Farbe darf dort halten', durch === idx(5, 7), field(durch));

// --- 5. Mehrfache Ablenkung und Schleifen ------------------------------------

console.log('\nMehrfach und Schleifen');
// Zwei Schrägen: Fahrt nach Norden wird bei F8 nach Osten gelenkt und bei F11
// wieder nach Süden.
const zweifach = board([
  [5, 7, '/', 'red'],
  [5, 10, '\\', 'red'],
]);
check(
  'zwei Ablenkungen hintereinander',
  slide(zweifach, leer, start, 0, 'blue') === idx(SIZE - 1, 10),
  field(slide(zweifach, leer, start, 0, 'blue'))
);

// Vier Schrägen im Rechteck: Der Roboter fährt endlos im Kreis.
const kreis = board([
  [4, 4, '/', 'red'],
  [4, 10, '\\', 'red'],
  [10, 10, '/', 'red'],
  [10, 4, '\\', 'red'],
]);
const ausKreis = slide(kreis, leer, idx(4, 7), 3, 'blue');
check('Endlosfahrt wird als wirkungslos gemeldet', ausKreis === idx(4, 7), field(ausKreis));

// --- 6. Mitdrehen beim Zusammenlegen -----------------------------------------

console.log('\nDrehung');
check('0 Grad lässt "/" stehen', rotateOrient('/', 0) === '/');
check('90 Grad macht aus "/" ein "\\"', rotateOrient('/', 1) === '\\');
check('180 Grad lässt "/" stehen', rotateOrient('/', 2) === '/');
check('270 Grad macht aus "/" ein "\\"', rotateOrient('/', 3) === '\\');

const testQuadrant = {
  name: 'T1',
  tile: 1,
  walls: [[7, 7, 'NESW']],
  goals: [[2, 2, 'red', 'circle']],
  diagonals: [[1, 1, '/', 'green']],
};
for (const qPos of [0, 1, 2, 3]) {
  const zusammengelegt = composeBoard([{ quadrant: testQuadrant, qPos }]);
  const gesetzt = [...zusammengelegt.diagonals].filter((v) => v !== 0);
  check(
    `Ecke ${qPos}: genau eine Schräge, Richtung mitgedreht`,
    gesetzt.length === 1 && diagonalOrient(gesetzt[0]) === (qPos % 2 === 0 ? '/' : '\\'),
    gesetzt.length ? diagonalOrient(gesetzt[0]) : 'keine'
  );
}

// --- 7. Bretter ohne Schrägen bleiben unverändert ----------------------------

console.log('\nRückwärtsverträglichkeit');
const ohne = board();
check('diagonals ist null, wenn es keine gibt', ohne.diagonals === null);
check('Fahrt bis zur Wand wie gehabt', slide(ohne, leer, start, 0, 'blue') === idx(0, 7));
check('alter Aufruf mit blossem Wandarray funktioniert', slide(ohne.walls, leer, start, 1) === idx(7, SIZE - 1));

// --- 8. Umgestellte Regel ----------------------------------------------------
//
// Am Spieltisch wird auch die umgekehrte Lesart gespielt: Nur der Roboter
// MIT der Farbe der Schräge prallt ab, alle anderen fahren durch. Die
// gedruckte Regel sagt das Gegenteil (beide Hefte wortgleich), deshalb ist
// die Umstellung eine ausdrückliche Einstellung und keine zweite Deutung.

console.log('\nUmgestellte Regel (same-bounces)');
const umgestellt = { ...board([[5, 7, '/', 'red']]), diagonalRule: 'same-bounces' };
check(
  'roter Roboter prallt jetzt ab',
  slide(umgestellt, leer, start, 0, 'red') === idx(5, SIZE - 1),
  field(slide(umgestellt, leer, start, 0, 'red'))
);
check(
  'blauer Roboter fährt jetzt durch',
  slide(umgestellt, leer, start, 0, 'blue') === idx(0, 7),
  field(slide(umgestellt, leer, start, 0, 'blue'))
);
check(
  'blauer Roboter darf jetzt dort halten',
  slide(umgestellt, occupancy([idx(4, 7)]), start, 0, 'blue') === idx(5, 7),
  field(slide(umgestellt, occupancy([idx(4, 7)]), start, 0, 'blue'))
);
check(
  'roter Zug, der dort enden würde, ist jetzt unzulässig',
  slide(umgestellt, occupancy([idx(5, 8)]), start, 0, 'red') === start
);
check(
  'ohne Umstellung gilt weiter die gedruckte Regel',
  slide(board([[5, 7, '/', 'red']]), leer, start, 0, 'red') === idx(0, 7)
);

console.log(failures ? `\n${failures} Fehler\n` : '\nAlles in Ordnung.\n');
process.exit(failures ? 1 : 0);

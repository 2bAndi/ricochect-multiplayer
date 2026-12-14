// Brett und Bewegungslogik für Ricochet Robots.
//
// Das Brett wird wie am Tisch zusammengelegt: von jedem der vier
// Original-Plättchen kommt eine Seite in eine Ecke, passend gedreht.
// Die Layoutdaten stehen in quadrants.js.
//
// Koordinaten: Zelle = r * SIZE + c, r von oben nach unten, c von links nach rechts.
// Richtungen:  0 = N, 1 = O, 2 = S, 3 = W
// Wände:       pro Zelle ein Bitfeld, Bit (1 << dir) bedeutet "Wand auf dieser Seite".
//              Wände werden immer beidseitig gesetzt, auch über Quadrantengrenzen hinweg.

import { QUADRANTS, SIDE_LETTERS, rotateInto, COLORS, SYMBOLS } from './quadrants.js';

export { COLORS, SYMBOLS };

export const SIZE = 16;
export const CELLS = SIZE * SIZE;

export const DR = [-1, 0, 1, 0];
export const DC = [0, 1, 0, -1];
export const DIR_NAMES = ['up', 'right', 'down', 'left'];

export const SILVER = 'silver';

// --- Diagonalen -------------------------------------------------------------
//
// Spätere Ausgaben haben auf einzelnen Feldern farbige Schrägen. Regeln laut
// Anleitung (Z-Man / Rio Grande):
//
//   - Ein Roboter anderer Farbe wird um 90 Grad abgelenkt und FÄHRT WEITER.
//   - Ein Roboter gleicher Farbe fährt geradeaus hindurch.
//
// Beide Hefte sind hier wortgleich ("Robots of other colors bounce off at
// right angles"). Weil am Spieltisch auch die umgekehrte Lesart verbreitet
// ist, lässt sich die Regel umstellen: diagonalRule "same-bounces" lenkt
// stattdessen NUR den gleichfarbigen Roboter ab. Das ist eine bewusste
// Einstellung, keine Unsicherheit über die gedruckte Regel.
//   - Auf einer Schräge darf nicht angehalten werden. Ein Zug, der dort enden
//     würde, ist unzulässig — nicht etwa "hält davor".
//   - Die ganze Fahrt zählt als EIN Zug, egal wie oft sie abbiegt.
//
// Gespeichert als ein Byte je Feld: Bits 0-2 die Farbe (1..5, 0 = keine
// Schräge), Bit 3 die Richtung (0 = "/", 1 = "\").

export const DIAG_COLORS = ['red', 'green', 'blue', 'yellow', 'silver'];

export const encodeDiagonal = (orient, color) => {
  const idx = DIAG_COLORS.indexOf(color);
  if (idx < 0) throw new Error(`unbekannte Diagonalfarbe: ${color}`);
  return ((orient === '\\' ? 1 : 0) << 3) | (idx + 1);
};
export const diagonalColor = (v) => DIAG_COLORS[(v & 7) - 1];
export const diagonalOrient = (v) => (((v >> 3) & 1) === 1 ? '\\' : '/');

/**
 * Ablenkung: neue Richtung beim Auftreffen auf eine Schräge.
 * Wie ein Spiegel — "/" lenkt Nord nach Ost, "\" lenkt Nord nach West.
 */
const DEFLECT = [
  [1, 0, 3, 2], // "/"  N->O, O->N, S->W, W->S
  [3, 2, 1, 0], // "\"  N->W, O->S, S->O, W->N
];

/** Dreht eine Schräge mit dem Plättchen mit: 90 Grad vertauschen "/" und "\". */
export const rotateOrient = (orient, qPos) => (qPos % 2 === 0 ? orient : orient === '/' ? '\\' : '/');

// Die vier gesperrten Felder in der Brettmitte.
export const CENTER = [7 * SIZE + 7, 7 * SIZE + 8, 8 * SIZE + 7, 8 * SIZE + 8];

export const rc = (cell) => [Math.floor(cell / SIZE), cell % SIZE];
export const idx = (r, c) => r * SIZE + c;
const opposite = (dir) => (dir + 2) % 4;

/** Deterministischer PRNG, damit Bretter über einen Seed reproduzierbar sind. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(rng, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function setWall(walls, cell, dir) {
  const [r, c] = rc(cell);
  const nr = r + DR[dir];
  const nc = c + DC[dir];
  walls[cell] |= 1 << dir;
  if (nr >= 0 && nr < SIZE && nc >= 0 && nc < SIZE) {
    walls[idx(nr, nc)] |= 1 << opposite(dir);
  }
}

function outerWalls(walls) {
  for (let c = 0; c < SIZE; c++) {
    walls[idx(0, c)] |= 1 << 0;
    walls[idx(SIZE - 1, c)] |= 1 << 2;
  }
  for (let r = 0; r < SIZE; r++) {
    walls[idx(r, 0)] |= 1 << 3;
    walls[idx(r, SIZE - 1)] |= 1 << 1;
  }
}

// --- Zusammenlegen ----------------------------------------------------------

const facesOfTile = (tile, quadrants = QUADRANTS) => quadrants.filter((q) => q.tile === tile);

/** Die Plättchennummern eines Satzes, aufsteigend. */
const tilesOf = (quadrants) => [...new Set(quadrants.map((q) => q.tile))].sort((a, b) => a - b);

/**
 * Setzt ein Brett aus vier Quadrantenseiten zusammen.
 * @param arrangement [{ quadrant, qPos }] — qPos 0=oben links, 1=oben rechts,
 *                    2=unten rechts, 3=unten links
 */
export function composeBoard(arrangement, opts = {}) {
  const walls = new Uint8Array(CELLS);
  const diagonals = new Uint8Array(CELLS);
  const targets = [];
  let hasDiagonals = false;

  for (const { quadrant, qPos } of arrangement) {
    for (const [qx, qy, orient, color] of quadrant.diagonals || []) {
      const [x, y] = rotateInto(qx, qy, qPos, SIZE);
      diagonals[idx(y, x)] = encodeDiagonal(rotateOrient(orient, qPos), color);
      hasDiagonals = true;
    }
    for (const [qx, qy, sides] of quadrant.walls) {
      const [x, y] = rotateInto(qx, qy, qPos, SIZE);
      for (const letter of sides) {
        // Die Wandseite dreht sich mit dem Plättchen mit (N->O->S->W).
        setWall(walls, idx(y, x), (SIDE_LETTERS[letter] + qPos) & 3);
      }
    }
    for (const [qx, qy, color, symbol] of quadrant.goals) {
      const [x, y] = rotateInto(qx, qy, qPos, SIZE);
      const cell = idx(y, x);
      targets.push(
        color === 'vortex' ? { cell, color: 'vortex', symbol: 'vortex', vortex: true } : { cell, color, symbol }
      );
    }
  }

  outerWalls(walls);

  return {
    walls,
    // Nur mitgeben, wenn es welche gibt: So bleibt der schnelle Weg in slide()
    // für Bretter ohne Schrägen unverändert, und alles Bestehende arbeitet
    // weiter mit `board.walls` allein.
    diagonals: hasDiagonals ? diagonals : null,
    diagonalRule: opts.diagonalRule === 'same-bounces' ? 'same-bounces' : 'others-bounce',
    targets,
    quadrants: arrangement.map((a) => a.quadrant.name),
    layout: arrangement.map((a) => `${a.quadrant.name}@${a.qPos}`).join(' '),
  };
}

/**
 * Zufällige Anordnung: je eine Seite pro Plättchen, in zufälliger Eckenverteilung.
 * `quadrants` erlaubt andere Ausgaben des Spiels — siehe boardsets.js.
 */
export function randomArrangement(rng, quadrants = QUADRANTS) {
  const positions = shuffle(rng, [0, 1, 2, 3]);
  return tilesOf(quadrants).map((tile, i) => {
    const faces = facesOfTile(tile, quadrants);
    return { quadrant: faces[Math.floor(rng() * faces.length)], qPos: positions[i] };
  });
}

/**
 * Alle möglichen Anordnungen eines Plättchensatzes.
 *
 * Beim Originalsatz sind das 2^4 * 4! = 384. Andere Ausgaben können mehr
 * Seiten je Plättchen haben — deshalb wird die Zahl der Seiten nicht
 * vorausgesetzt, sondern aus den Daten abgeleitet.
 */
export function allArrangements(quadrants = QUADRANTS) {
  const tiles = tilesOf(quadrants);
  const faces = tiles.map((tile) => facesOfTile(tile, quadrants));

  const perms = [];
  const permute = (rest, acc) => {
    if (!rest.length) return perms.push(acc);
    rest.forEach((p, i) => permute([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, p]));
  };
  permute(tiles.map((_, i) => i), []);

  // Alle Kombinationen von Seitenwahlen, gemischtradix statt fest 2^4.
  const counts = faces.map((f) => f.length);
  const total = counts.reduce((a, b) => a * b, 1);
  const out = [];
  for (let n = 0; n < total; n++) {
    let rest = n;
    const choice = counts.map((c) => {
      const k = rest % c;
      rest = Math.floor(rest / c);
      return k;
    });
    for (const perm of perms) {
      out.push(tiles.map((_, i) => ({ quadrant: faces[i][choice[i]], qPos: perm[i] })));
    }
  }
  return out;
}

/** Ein zufälliges Brett aus einem Plättchensatz. */
export function generateBoard(seed = (Math.random() * 2 ** 32) >>> 0, quadrants = QUADRANTS, opts = {}) {
  const rng = mulberry32(seed);
  return { seed, ...composeBoard(randomArrangement(rng, quadrants), opts) };
}

// --- Bewegung ---------------------------------------------------------------

/**
 * Führt einen Zug aus: Roboter rutscht geradeaus bis Wand oder anderer Roboter.
 * Gibt die neue Zelle zurück (identisch mit der alten, wenn der Zug nichts bewirkt).
 *
 * `occ` ist ein Uint8Array(CELLS); ein Wert !== 0 bedeutet "hier steht ein Roboter".
 */
export function slide(board, occ, from, dir, robotColor = null) {
  const walls = board.walls || board;
  const diagonals = board.diagonals || null;
  // true  = nur der gleichfarbige Roboter prallt ab (umgestellte Regel)
  // false = alle anderen prallen ab (gedruckte Regel)
  const sameBounces = board.diagonalRule === 'same-bounces';

  // Schneller Weg ohne Schrägen — der mit Abstand häufigste Fall, und der,
  // in dem die Breitensuche Millionen Mal landet.
  if (!diagonals) {
    let pos = from;
    const bit = 1 << dir;
    const step = DR[dir] * SIZE + DC[dir];
    const horizontal = dir === 1 || dir === 3;
    for (;;) {
      if (walls[pos] & bit) return pos;
      const next = pos + step;
      if (next < 0 || next >= CELLS) return pos;
      if (horizontal && next >> 4 !== pos >> 4) return pos; // kein Zeilenumbruch
      if (occ[next]) return pos;
      pos = next;
    }
  }

  let pos = from;
  let d = dir;
  // Obergrenze gegen Endlosfahrten: Zwischen Schrägen kann ein Roboter im
  // Kreis fahren. Die Anleitung sagt dazu nichts — hier gilt ein solcher Zug
  // als wirkungslos, was ihn aus der Zugauswahl nimmt.
  let guard = CELLS * 4;

  for (;;) {
    if (walls[pos] & (1 << d)) break;
    const next = pos + DR[d] * SIZE + DC[d];
    if (next < 0 || next >= CELLS) break;
    if ((d === 1 || d === 3) && next >> 4 !== pos >> 4) break;
    if (occ[next]) break;
    pos = next;

    const v = diagonals[pos];
    if (v && (diagonalColor(v) === robotColor) === sameBounces) d = DEFLECT[(v >> 3) & 1][d];
    if (--guard <= 0) return from;
  }

  // Stehenbleiben auf einer fremden Schräge ist verboten — der Zug ist dann
  // gar nicht erlaubt. Wirkungslos zurückgeben heißt: wird nicht angeboten.
  // Halten ist genau dort verboten, wo die Schräge den Roboter auch ablenkt.
  const end = diagonals[pos];
  if (end && (diagonalColor(end) === robotColor) === sameBounces) return from;
  return pos;
}

/** Baut das Belegungs-Array aus einer Liste von Roboterpositionen. */
export function occupancy(positions) {
  const occ = new Uint8Array(CELLS);
  for (const p of positions) occ[p] = 1;
  return occ;
}

/** Zufällige Startaufstellung der Roboter. */
export function placeRobots(rng, board, robotIds) {
  const used = new Set(CENTER);
  const positions = {};
  for (const id of robotIds) {
    let cell;
    do {
      cell = Math.floor(rng() * CELLS);
    } while (used.has(cell));
    used.add(cell);
    positions[id] = cell;
  }
  return positions;
}

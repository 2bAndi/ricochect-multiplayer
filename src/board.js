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
export function composeBoard(arrangement) {
  const walls = new Uint8Array(CELLS);
  const targets = [];

  for (const { quadrant, qPos } of arrangement) {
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
export function generateBoard(seed = (Math.random() * 2 ** 32) >>> 0, quadrants = QUADRANTS) {
  const rng = mulberry32(seed);
  return { seed, ...composeBoard(randomArrangement(rng, quadrants)) };
}

// --- Bewegung ---------------------------------------------------------------

/**
 * Führt einen Zug aus: Roboter rutscht geradeaus bis Wand oder anderer Roboter.
 * Gibt die neue Zelle zurück (identisch mit der alten, wenn der Zug nichts bewirkt).
 *
 * `occ` ist ein Uint8Array(CELLS); ein Wert !== 0 bedeutet "hier steht ein Roboter".
 */
export function slide(walls, occ, from, dir) {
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

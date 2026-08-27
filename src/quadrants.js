// Die acht Original-Quadrantenseiten von Ricochet Robots.
//
// Das physische Spiel hat vier doppelseitige Quadranten-Plättchen. Für eine
// Partie legt man von jedem Plättchen eine Seite in eine Ecke des Bretts,
// jeweils passend gedreht. Das ergibt 2^4 * 4! = 384 Anordnungen (96 davon
// verschieden, wenn man das ganze Brett drehen darf).
//
// Koordinaten innerhalb eines Quadranten: (x, y), beide 0..7.
//   x = Spalte, wächst nach rechts (Osten)
//   y = Zeile,  wächst nach unten  (Süden)
//   (0,0) ist die ÄUSSERE Ecke, (7,7) die Ecke am Mittelstück.
//
// Wände: Buchstaben für die Seiten der genannten Zelle — N oben, E rechts,
// S unten, W links. Zielfelder sitzen immer in einer solchen Wandecke.
//
// Layoutdaten übertragen aus DriftingDroids (github.com/smack42/DriftingDroids),
// gegengeprüft gegen Lireer/ricochet-robot-solver. Übernommen sind nur die
// Layouts selbst — also Tatsachen über das gedruckte Brett —, kein Fremdcode.

export const COLORS = ['red', 'green', 'blue', 'yellow'];
export const SYMBOLS = ['circle', 'triangle', 'square', 'hexagon'];

/**
 * tile: die Plättchennummer (1..4). Pro Partie kommt von jedem Plättchen
 * genau eine Seite aufs Brett — daher enthält jedes fertige Brett alle
 * 16 Farbe/Symbol-Kombinationen und genau einen Wirbel (der sitzt auf
 * Plättchen 4, beide Seiten).
 */
export const QUADRANTS = [
  {
    name: '1A',
    tile: 1,
    walls: [
      [1, 0, 'E'],
      [4, 1, 'NW'],
      [1, 2, 'NE'],
      [6, 3, 'SE'],
      [0, 5, 'S'],
      [3, 6, 'SW'],
      [7, 7, 'NESW'],
    ],
    goals: [
      [4, 1, 'red', 'circle'],
      [1, 2, 'green', 'triangle'],
      [6, 3, 'yellow', 'hexagon'],
      [3, 6, 'blue', 'square'],
    ],
  },
  {
    name: '1B',
    tile: 1,
    walls: [
      [4, 0, 'E'],
      [6, 1, 'SE'],
      [1, 2, 'NW'],
      [0, 5, 'S'],
      [6, 5, 'NE'],
      [3, 6, 'SW'],
      [7, 7, 'NESW'],
    ],
    goals: [
      [6, 1, 'yellow', 'hexagon'],
      [1, 2, 'green', 'triangle'],
      [6, 5, 'blue', 'square'],
      [3, 6, 'red', 'circle'],
    ],
  },
  {
    name: '2A',
    tile: 2,
    walls: [
      [3, 0, 'E'],
      [5, 1, 'SE'],
      [1, 2, 'SW'],
      [0, 3, 'S'],
      [6, 4, 'NW'],
      [2, 6, 'NE'],
      [7, 7, 'NESW'],
    ],
    goals: [
      [5, 1, 'green', 'hexagon'],
      [1, 2, 'red', 'square'],
      [6, 4, 'yellow', 'circle'],
      [2, 6, 'blue', 'triangle'],
    ],
  },
  {
    name: '2B',
    tile: 2,
    walls: [
      [4, 0, 'E'],
      [2, 1, 'NW'],
      [6, 3, 'SW'],
      [0, 4, 'S'],
      [4, 5, 'NE'],
      [1, 6, 'SE'],
      [7, 7, 'NESW'],
    ],
    goals: [
      [2, 1, 'yellow', 'circle'],
      [6, 3, 'blue', 'triangle'],
      [4, 5, 'red', 'square'],
      [1, 6, 'green', 'hexagon'],
    ],
  },
  {
    name: '3A',
    tile: 3,
    walls: [
      [3, 0, 'E'],
      [5, 2, 'SE'],
      [0, 4, 'S'],
      [2, 4, 'NE'],
      [7, 5, 'SW'],
      [1, 6, 'NW'],
      [7, 7, 'NESW'],
    ],
    goals: [
      [5, 2, 'blue', 'hexagon'],
      [2, 4, 'green', 'circle'],
      [7, 5, 'red', 'triangle'],
      [1, 6, 'yellow', 'square'],
    ],
  },
  {
    name: '3B',
    tile: 3,
    walls: [
      [3, 0, 'E'],
      [1, 1, 'SW'],
      [6, 2, 'NE'],
      [2, 4, 'SE'],
      [0, 5, 'S'],
      [7, 5, 'NW'],
      [7, 7, 'NESW'],
    ],
    goals: [
      [1, 1, 'red', 'triangle'],
      [6, 2, 'green', 'circle'],
      [2, 4, 'blue', 'hexagon'],
      [7, 5, 'yellow', 'square'],
    ],
  },
  {
    name: '4A',
    tile: 4,
    walls: [
      [3, 0, 'E'],
      [6, 1, 'SW'],
      [1, 3, 'NE'],
      [5, 4, 'NW'],
      [2, 5, 'SE'],
      [7, 5, 'SE'],
      [0, 6, 'S'],
      [7, 7, 'NESW'],
    ],
    goals: [
      [6, 1, 'blue', 'circle'],
      [1, 3, 'yellow', 'triangle'],
      [5, 4, 'green', 'square'],
      [2, 5, 'red', 'hexagon'],
      [7, 5, 'vortex', 'vortex'],
    ],
  },
  {
    name: '4B',
    tile: 4,
    walls: [
      [4, 0, 'E'],
      [2, 1, 'SE'],
      [1, 3, 'SW'],
      [0, 4, 'S'],
      [6, 4, 'NW'],
      [5, 6, 'NE'],
      [3, 7, 'SE'],
      [7, 7, 'NESW'],
    ],
    goals: [
      [2, 1, 'red', 'hexagon'],
      [1, 3, 'green', 'square'],
      [6, 4, 'yellow', 'triangle'],
      [5, 6, 'blue', 'circle'],
      [3, 7, 'vortex', 'vortex'],
    ],
  },
];

export const SIDE_LETTERS = { N: 0, E: 1, S: 2, W: 3 };

/**
 * Dreht eine Quadrantenkoordinate in die Zielecke des 16x16-Bretts.
 * qPos: 0 = oben links, 1 = oben rechts, 2 = unten rechts, 3 = unten links
 * (im Uhrzeigersinn, wie das Drehen des Plättchens auf dem Tisch).
 */
export function rotateInto(qx, qy, qPos, size = 16) {
  switch (qPos) {
    case 0:
      return [qx, qy];
    case 1:
      return [size - 1 - qy, qx];
    case 2:
      return [size - 1 - qx, size - 1 - qy];
    default:
      return [qy, size - 1 - qx];
  }
}

// Solver: liefert die beweisbar minimale Zügezahl.
//
// Verfahren: Breitensuche über den vollständigen Spielzustand (die Positionen
// aller Roboter), mit Elternzeigern zur Rekonstruktion der Zugfolge.
//
// Der entscheidende Trick: EIN Durchlauf beantwortet die Frage für ALLE
// Zielplättchen gleichzeitig. Sobald in einem Zustand der Tiefe d der Roboter r
// auf dem Zielfeld T steht, ist d das Optimum für die Aufgabe "r nach T" —
// die Breitensuche findet Zustände ja in aufsteigender Zugzahl.
//
// Kosten: Der Suchbaum wächst pro Tiefe um etwa Faktor 3. Tiefe 7 sind rund
// 100.000 Zustände (~0,2 s), Tiefe 8 etwa 300.000. Das läuft einmal pro Runde.

import { CELLS, SIZE, DR, DC, rc, idx, slide, occupancy } from './board.js';

const MAX_ROBOTS = 6;

/** Zustandsschlüssel: 8 Bit pro Roboter, exakt als Double darstellbar. */
function encoder(n) {
  const mul = [];
  let m = 1;
  for (let i = 0; i < n; i++) {
    mul.push(m);
    m *= 256;
  }
  return (pos) => {
    let k = 0;
    for (let i = 0; i < n; i++) k += pos[i] * mul[i];
    return k;
  };
}

/**
 * Durchsucht den Zustandsraum und bestimmt für jede (Zielfeld, Roboter)-Kombination
 * die minimale Zugzahl.
 *
 * @param board      { walls, diagonals } oder Uint8Array(CELLS) mit nur Wänden
 * @param start      Array<number> Startpositionen, Index = Roboter-ID
 * @param targetCells Iterable<number> die interessierenden Zielfelder
 * @param opts       { maxDepth = 8, maxStates = 1_500_000, colors = [] }
 *
 * `colors` ist die Farbe je Roboter-ID. Gebraucht wird sie nur für Bretter mit
 * Schrägen: Ein Roboter fährt durch eine Schräge SEINER Farbe hindurch, an
 * allen anderen prallt er ab. Ohne Schrägen ist der Wert folgenlos.
 */
export function analyze(board, start, targetCells, opts = {}) {
  const colors = opts.colors || [];
  const maxDepth = opts.maxDepth ?? 8;
  const maxStates = opts.maxStates ?? 1_500_000;
  const n = start.length;
  if (n > MAX_ROBOTS) throw new Error('zu viele Roboter');
  const enc = encoder(n);

  const wanted = new Set(targetCells);

  // Zustandsspeicher als flache Arrays (kompakt und schnell).
  const flat = [];
  const parent = [];
  const mvRobot = [];
  const mvDir = [];
  const depth = [];

  const push = (pos, par, robot, dir, d) => {
    const i = depth.length;
    for (let k = 0; k < n; k++) flat.push(pos[k]);
    parent.push(par);
    mvRobot.push(robot);
    mvDir.push(dir);
    depth.push(d);
    return i;
  };

  const seen = new Set([enc(start)]);
  push(start, -1, -1, -1, 0);

  // best: Schlüssel cell * MAX_ROBOTS + robot  ->  Zustandsindex
  const best = new Map();
  const record = (stateIdx) => {
    const base = stateIdx * n;
    for (let r = 0; r < n; r++) {
      const cell = flat[base + r];
      if (!wanted.has(cell)) continue;
      const k = cell * MAX_ROBOTS + r;
      if (!best.has(k)) best.set(k, stateIdx);
    }
  };
  record(0);

  let levelStart = 0;
  let levelEnd = 1;
  let truncated = false;

  const pos = new Array(n);

  for (let d = 1; d <= maxDepth; d++) {
    for (let s = levelStart; s < levelEnd; s++) {
      const base = s * n;
      for (let k = 0; k < n; k++) pos[k] = flat[base + k];
      const occ = occupancy(pos);

      for (let robot = 0; robot < n; robot++) {
        const from = pos[robot];
        occ[from] = 0;
        for (let dir = 0; dir < 4; dir++) {
          const to = slide(board, occ, from, dir, colors[robot] ?? null);
          if (to === from) continue;
          pos[robot] = to;
          const key = enc(pos);
          if (!seen.has(key)) {
            seen.add(key);
            const i = push(pos, s, robot, dir, d);
            record(i);
          }
          pos[robot] = from;
        }
        occ[from] = 1;
      }
    }
    levelStart = levelEnd;
    levelEnd = depth.length;
    if (levelStart === levelEnd) break; // Zustandsraum erschöpft
    if (levelEnd > maxStates) {
      truncated = true;
      break;
    }
  }

  const searchedDepth = depth.length ? depth[depth.length - 1] : 0;

  /** Zugfolge zu einem Zustand rekonstruieren. */
  const pathTo = (stateIdx) => {
    const moves = [];
    let cur = stateIdx;
    while (parent[cur] !== -1) {
      moves.push([mvRobot[cur], mvDir[cur]]);
      cur = parent[cur];
    }
    moves.reverse();
    return moves;
  };

  /**
   * @param cell  Zielfeld
   * @param robot Roboter-ID, oder null für den Wirbel (jeder Roboter zählt)
   * @returns { length, moves } oder null, wenn innerhalb der Suchtiefe nichts gefunden wurde
   */
  const lookup = (cell, robot) => {
    let bestIdx = -1;
    const candidates = robot === null ? [...Array(n).keys()] : [robot];
    for (const r of candidates) {
      const i = best.get(cell * MAX_ROBOTS + r);
      if (i === undefined) continue;
      if (bestIdx === -1 || depth[i] < depth[bestIdx]) bestIdx = i;
    }
    if (bestIdx === -1) return null;
    return { length: depth[bestIdx], moves: pathTo(bestIdx) };
  };

  return { lookup, states: depth.length, searchedDepth, truncated };
}

/** Bequemlichkeits-Wrapper für eine einzelne Aufgabe. */
export function solve(board, positions, goal, opts = {}) {
  const res = analyze(board, positions, [goal.cell], opts);
  return res.lookup(goal.cell, goal.robot);
}

/**
 * Bewusst naive Referenz-Implementierung: Breitensuche ohne jede Optimierung,
 * Zustandsschlüssel als String. Dient im Test als unabhängige Gegenprobe.
 */
export function solveBFS(board, positions, goal, maxDepth = 6, colors = []) {
  const enc = (p) => p.join(',');
  const isGoal = (p) => (goal.robot === null ? p.includes(goal.cell) : p[goal.robot] === goal.cell);
  if (isGoal(positions)) return 0;

  let frontier = [positions.slice()];
  const seen = new Set([enc(positions)]);

  for (let d = 1; d <= maxDepth; d++) {
    const next = [];
    for (const p of frontier) {
      for (let robot = 0; robot < p.length; robot++) {
        for (let dir = 0; dir < 4; dir++) {
          const occ = occupancy(p.filter((_, i) => i !== robot));
          const to = slide(board, occ, p[robot], dir, colors[robot] ?? null);
          if (to === p[robot]) continue;
          const np = p.slice();
          np[robot] = to;
          const key = enc(np);
          if (seen.has(key)) continue;
          seen.add(key);
          if (isGoal(np)) return d;
          next.push(np);
        }
      }
    }
    frontier = next;
    if (!frontier.length) return null;
  }
  return null;
}

/** Nur für Diagnosezwecke: entspannte Distanz (untere Schranke) zum Zielfeld. */
export function relaxedDistance(board, targetCell) {
  const walls = board.walls || board;
  const dist = new Int32Array(CELLS).fill(1e9);
  dist[targetCell] = 0;
  const queue = [targetCell];
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head];
    const d = dist[cell] + 1;
    for (let dir = 0; dir < 4; dir++) {
      let p = cell;
      const bit = 1 << dir;
      for (;;) {
        if (walls[p] & bit) break;
        const [r, c] = rc(p);
        const nr = r + DR[dir];
        const nc = c + DC[dir];
        if (nr < 0 || nr >= SIZE || nc < 0 || nc >= SIZE) break;
        p = idx(nr, nc);
        if (d < dist[p]) {
          dist[p] = d;
          queue.push(p);
        }
      }
    }
  }
  return dist;
}

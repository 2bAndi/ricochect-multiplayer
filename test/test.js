// Prüft Brett-Erzeugung und Solver.
//
//   node test/test.js
//
// Der Solver (Breitensuche mit Elternzeigern, ein Lauf für alle Ziele) wird
// gegen eine bewusst naive Referenz-Breitensuche gegengeprüft, und jede
// gelieferte Zugfolge wird nachgespielt.

import { generateBoard, placeRobots, mulberry32, slide, occupancy } from '../src/board.js';
import { analyze, solveBFS } from '../src/solver.js';

const ROBOTS = ['red', 'green', 'blue', 'yellow', 'silver'];
const REF_DEPTH = 5; // Tiefe, bis zu der die naive Referenz noch bezahlbar ist

let compared = 0;
let replayed = 0;
let errors = 0;
const lengths = [];
let worstMs = 0;

const fail = (msg) => {
  console.error('FEHLER: ' + msg);
  errors++;
};

const t0 = Date.now();

for (let seed = 1; seed <= 40; seed++) {
  const board = generateBoard(seed);
  const rng = mulberry32(seed * 7919 + 13);

  for (let round = 0; round < 4; round++) {
    const posMap = placeRobots(rng, board, ROBOTS);
    const positions = ROBOTS.map((id) => posMap[id]);

    const started = Date.now();
    const res = analyze(
      board.walls,
      positions,
      board.targets.map((t) => t.cell),
      { maxDepth: 7 }
    );
    worstMs = Math.max(worstMs, Date.now() - started);

    for (const target of board.targets) {
      const robot = target.vortex ? null : ROBOTS.indexOf(target.color);
      const got = res.lookup(target.cell, robot);

      // Gegenprobe mit der naiven Referenz bis Tiefe REF_DEPTH.
      const ref = solveBFS(board.walls, positions, { cell: target.cell, robot }, REF_DEPTH);
      if (ref !== null) {
        compared++;
        if (!got || got.length !== ref) {
          fail(`seed=${seed} Ziel ${target.color}@${target.cell}: Solver=${got && got.length}, Referenz=${ref}`);
          continue;
        }
      } else if (got && got.length <= REF_DEPTH && got.length > 0) {
        fail(`seed=${seed} Ziel ${target.color}@${target.cell}: Referenz fand nichts <=${REF_DEPTH}, Solver meldet ${got.length}`);
        continue;
      }

      if (!got) continue;
      lengths.push(got.length);

      // Zugfolge nachspielen.
      const sim = positions.slice();
      const occ = occupancy(sim);
      for (const [robot_, dir] of got.moves) {
        const from = sim[robot_];
        occ[from] = 0;
        const to = slide(board.walls, occ, from, dir);
        if (to === from) fail(`seed=${seed}: wirkungsloser Zug in der Lösung`);
        sim[robot_] = to;
        occ[to] = 1;
      }
      const reached = robot === null ? sim.includes(target.cell) : sim[robot] === target.cell;
      if (!reached) fail(`seed=${seed} Ziel ${target.color}@${target.cell}: Zugfolge erreicht das Ziel nicht`);
      if (got.moves.length !== got.length) fail(`seed=${seed}: Zuglänge inkonsistent`);
      replayed++;
    }
  }
}

// Struktur der Bretter und der Original-Quadranten: siehe test/board-test.js

const avg = lengths.reduce((a, b) => a + b, 0) / (lengths.length || 1);
const hist = {};
for (const l of lengths) hist[l] = (hist[l] || 0) + 1;

console.log('---');
console.log(`Gegen Referenz geprüft : ${compared}`);
console.log(`Zugfolgen nachgespielt : ${replayed}`);
console.log(`Fehler                 : ${errors}`);
console.log(`Optimale Länge Ø       : ${avg.toFixed(2)}`);
console.log(`Verteilung             : ${JSON.stringify(hist)}`);
console.log(`Langsamste Analyse     : ${worstMs} ms`);
console.log(`Gesamtdauer            : ${Date.now() - t0} ms`);
console.log(errors === 0 ? 'OK — alle Prüfungen bestanden.' : 'FEHLGESCHLAGEN');
process.exit(errors === 0 ? 0 : 1);

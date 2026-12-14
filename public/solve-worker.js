// Rechnet die optimalen Lösungen, ohne die Oberfläche einzufrieren.
//
// Die Breitensuche braucht bei Tiefe 7 ein paar hundert Millisekunden auf dem
// Rechner und auf dem Handy auch mal zwei Sekunden. Im Hauptfaden wäre das
// eine spürbar hängende Seite — hier läuft es nebenher.
//
// Ein Durchlauf beantwortet alle 17 Zielfelder gleichzeitig (siehe solver.js),
// also wird genau einer gestartet.

import { analyze } from '/src/solver.js';

self.onmessage = (e) => {
  const { walls, diagonals, colors, positions, targets, maxDepth } = e.data;
  try {
    const board = {
      walls: Uint8Array.from(walls),
      diagonals: diagonals ? Uint8Array.from(diagonals) : null,
    };
    const res = analyze(board, positions, targets.map((t) => t.cell), {
      maxDepth: maxDepth ?? 7,
      colors: colors || [],
    });
    const solutions = targets.map((t) => {
      const hit = res.lookup(t.cell, t.robot);
      return { cell: t.cell, robot: t.robot, length: hit ? hit.length : null, moves: hit ? hit.moves : null };
    });
    self.postMessage({ ok: true, solutions, states: res.states, truncated: res.truncated });
  } catch (err) {
    self.postMessage({ ok: false, error: String(err && err.message ? err.message : err) });
  }
};

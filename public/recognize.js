// Aus einem Bild wird eine vollständige Brettstellung.
//
// Hier laufen die beiden Hälften zusammen:
//   vision.js      sagt, WO im Bild Farbe liegt (ohne zu deuten, was es ist)
//   fingerprint.js sagt, WELCHES der 384 Bretter das ist
//
// Erst beides zusammen trennt Roboter von Zielfeldern: Steht fest, welches
// Brett liegt, sind die 17 Zielpositionen bekannt — und jedes farbige Feld,
// das keine Zielposition ist, muss ein Roboter sein. Umgekehrt braucht die
// Bildauswertung gar nicht erst zu entscheiden, was sie vor sich hat.
//
// Der Rest sind Sonderfälle, und es gibt genau einen, der wehtut: ein Roboter,
// der auf einem Zielfeld SEINER EIGENEN Farbe steht. Dann liegt dort Farbe,
// die so oder so erklärbar ist. Dafür gibt es die Sättigung: Eine Plastikfigur
// bedeckt das Feld fast ganz und ist kräftig, eine gedruckte Form bedeckt rund
// ein Drittel und mischt sich mit dem hellen Karton.

import { analyzeFrame, SIZE, TUNING, calibrate } from './vision.js';
import { matchTargets, cornerOf, CORNER_NAMES } from '/src/fingerprint.js';

export const ROBOT_COLORS = ['red', 'green', 'blue', 'yellow'];

// --- Brett-Sets --------------------------------------------------------------

let SETS = null;

/**
 * Lädt die Plättchensätze vom Server (eingebaut plus eigene Auflagen).
 * Scheitert das, bleibt der eingebaute Satz — die Seite funktioniert dann
 * genauso, nur eben mit einer Auflage.
 */
export async function loadBoardSets(force = false) {
  if (SETS && !force) return SETS;
  try {
    const res = await fetch('/api/boardsets');
    const list = await res.json();
    SETS = Array.isArray(list) && list.length ? list : null;
  } catch {
    SETS = null;
  }
  if (!SETS) {
    const { builtinSet } = await import('/src/boardsets.js');
    SETS = [builtinSet()];
  }
  return SETS;
}

export function boardSets() {
  return SETS || [];
}

/**
 * Setzt das Farbprofil, mit dem gemessen wird.
 *
 * Geometrie und Aussehen sind getrennt: Verglichen wird immer gegen ALLE
 * Sätze, gemessen aber mit EINEM Profil. Das ist kein Kompromiss, sondern
 * entspricht der Lage — mehrere Auflagen kann es geben, aber vor der Kamera
 * liegt immer genau ein Brett in genau einem Licht.
 */
export function useProfile(set) {
  if (set?.profile) calibrate(set.profile);
}

/**
 * Wie sehr sieht ein farbiges Feld nach Spielfigur statt nach Aufdruck aus?
 *
 * Kräftige, gleichmäßige Fläche -> Figur. Die Streuung wiegt dabei schwerer
 * als die Sättigung: Ein gedrucktes Ziel kann kräftig sein, aber es bedeckt
 * nur rund ein Drittel des Feldes und hat deshalb immer eine Kante im Bild.
 */
function robotness(c) {
  return c.saturation - TUNING.printedSpreadPenalty * c.spread;
}

/**
 * @param {ImageData|{width,height,data}} img
 * @param {{ minQuality?: number }} opts
 */
export function recognize(img, opts = {}) {
  const frame = analyzeFrame(img);
  const problems = [];

  if (!frame.grid.ok) {
    problems.push({ key: 'scanGridWeak', value: frame.grid.quality });
  }

  // Alle farbigen Felder in den Abgleich geben: Die Roboter sind dabei und
  // zählen dort als Störung. Fünf Störungen gegen siebzehn Treffer — das
  // verträgt der Abgleich mit großem Abstand (siehe test/fingerprint-test.js).
  const match = matchTargets(
    frame.colored.map((c) => ({ cell: c.cell, color: c.color, weight: c.weight })),
    { sets: opts.sets || SETS || undefined }
  );

  if (!match.best) {
    return { frame, match, robots: null, ok: false, problems: [{ key: 'scanNoBoard' }] };
  }

  const targetAt = new Map();
  for (const t of match.best.targets) targetAt.set(t.cell, t);

  // --- Roboter bestimmen ----------------------------------------------------
  const robots = {};
  const detail = {};

  for (const color of ROBOT_COLORS) {
    const sameColor = frame.colored
      .filter((c) => c.color === color)
      .map((c) => {
        const printed = targetAt.get(c.cell);
        return {
          ...c,
          onOwnTarget: !!printed && printed.color === color,
          onOtherTarget: !!printed && printed.color !== color,
          rank: robotness(c),
        };
      });

    // Der entscheidende Schritt: Die vier gedruckten Ziele dieser Farbe sind
    // nach dem Abgleich namentlich bekannt. Was übrig bleibt, KANN nur die
    // Figur sein — dafür braucht es keine Bildmerkmale mehr.
    //
    // Bleibt nichts übrig, steht die Figur auf einem Ziel ihrer eigenen Farbe.
    // Erst dann entscheiden die Messwerte, welches der gleichfarbigen Felder
    // die Figur trägt — und nur dieser Fall kann überhaupt danebengehen.
    const free = sameColor.filter((c) => !c.onOwnTarget);
    const candidates = (free.length ? free : sameColor).sort((a, b) => b.rank - a.rank);

    const pick = candidates[0];
    if (!pick) {
      robots[color] = null;
      problems.push({ key: 'scanRobotMissing', color });
      continue;
    }
    robots[color] = pick.cell;
    detail[color] = {
      cell: pick.cell,
      onOwnTarget: pick.onOwnTarget,
      rank: pick.rank,
      // Abstand zum nächsten Kandidaten derselben Farbe: klein heißt, es war
      // knapp, welches der farbigen Felder die Figur ist.
      margin: candidates[1] ? pick.rank - candidates[1].rank : Infinity,
    };
    if (pick.onOwnTarget) problems.push({ key: 'scanRobotOnOwnTarget', color, cell: pick.cell });
    if (candidates[1] && pick.rank - candidates[1].rank < 0.05) {
      problems.push({ key: 'scanRobotAmbiguous', color, cell: pick.cell });
    }
  }

  robots.silver = frame.silver;
  if (frame.silver === null) problems.push({ key: 'scanRobotMissing', color: 'silver' });
  else {
    detail.silver = {
      cell: frame.silver,
      onOwnTarget: false,
      rank: frame.silverScore,
      margin: frame.silverConfident ? Infinity : 0,
    };
    if (!frame.silverConfident) problems.push({ key: 'scanRobotAmbiguous', color: 'silver', cell: frame.silver });
  }

  // Überstrahlung betrifft das ganze Bild, nicht einen einzelnen Roboter.
  if (frame.blownOut > 8) problems.push({ key: 'scanGlare', count: frame.blownOut });

  // Schrägen verändern jede Fahrt. Sind ihre Daten nicht gesichert, darf die
  // Lösung nicht als gesichert erscheinen — auch wenn das Brett selbst
  // zweifelsfrei erkannt wurde.
  if (match.set?.diagonalsUnconfirmed && match.best.diagonals) {
    problems.push({ key: 'scanDiagonalsUnconfirmed' });
  }

  // Zwei Roboter auf demselben Feld kann es nicht geben.
  const used = new Map();
  for (const [color, cell] of Object.entries(robots)) {
    if (cell === null || cell === undefined) continue;
    if (used.has(cell)) problems.push({ key: 'scanRobotCollision', color, other: used.get(cell), cell });
    used.set(cell, color);
  }

  const complete = Object.values(robots).every((c) => c !== null && c !== undefined);
  const noBlocker = !problems.some((p) => p.key === 'scanRobotCollision' || p.key === 'scanNoBoard');

  return {
    frame,
    match,
    board: match.best,
    set: match.set,
    setId: match.set?.id || 'original',
    robots,
    detail,
    problems,
    // "ok" heißt: Das Ergebnis darf ungefragt verwendet werden. Alles andere
    // landet trotzdem auf dem Bildschirm — nur eben mit Rückfrage.
    ok: !!(match.confident && frame.grid.ok && complete && noBlocker),
    uncertainCorners: match.corners.filter((c) => !c.certain).map((c) => c.corner),
  };
}

/**
 * Beschriftete Messwerte aus einem BESTÄTIGTEN Ergebnis.
 *
 * Das ist der ganze Trick beim Dazulernen: Sobald die Stellung bestätigt ist,
 * ist für jedes farbige Feld bekannt, was dort liegt — und damit ist der
 * gemessene Farbton ein Beispiel mit bekannter Antwort. Kein Training im
 * großen Sinn, sondern schlicht: Farbwerte sammeln, die stimmen.
 *
 * Wichtig ist das Wort BESTÄTIGT. Ungeprüfte Erkennungen dürfen hier nicht
 * hinein, sonst lernt das Profil die eigenen Fehler.
 *
 * @param result Ergebnis von recognize()
 * @param robots die vom Benutzer bestätigte Zuordnung { red: cell, ... }
 */
export function labelledSamples(result, robots) {
  if (!result?.board) return [];
  const targetAt = new Map();
  for (const t of result.board.targets) targetAt.set(t.cell, t);

  const robotCell = new Map();
  for (const [color, cell] of Object.entries(robots || {})) {
    if (cell !== null && cell !== undefined) robotCell.set(cell, color);
  }

  const out = [];
  for (const c of result.frame.colored) {
    const asRobot = robotCell.get(c.cell);
    if (asRobot && asRobot !== 'silver') {
      out.push({ class: 'robot', color: asRobot, h: c.hue, s: c.saturation, v: c.value });
      continue;
    }
    const printed = targetAt.get(c.cell);
    // Nur eindeutige Fälle lernen: Ein Feld, auf dem eine Figur auf einem Ziel
    // steht, sagt nichts Sauberes über die Druckfarbe aus.
    if (printed && !printed.vortex && !asRobot) {
      out.push({ class: 'printed', color: printed.color, h: c.hue, s: c.saturation, v: c.value });
    }
  }

  const silver = robots?.silver;
  if (silver !== null && silver !== undefined) {
    const cell = result.frame.cells[silver];
    if (cell) out.push({ class: 'robot', color: 'silver', h: cell.h, s: cell.s, v: cell.v });
  }
  return out;
}

/** Schickt bestätigte Beispiele an den Server. Fehler sind hier unkritisch. */
export async function submitLearning(result, robots) {
  const samples = labelledSamples(result, robots);
  if (samples.length < 4) return null;
  try {
    const res = await fetch('/api/learn', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ setId: result.setId || 'original', samples }),
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** Die Stellung so, wie Spiel und Solver sie erwarten. */
export function toPosition(result, { silver = true } = {}) {
  const ids = silver ? [...ROBOT_COLORS, 'silver'] : [...ROBOT_COLORS];
  const positions = ids.map((id) => result.robots[id]);
  if (positions.some((p) => p === null || p === undefined)) return null;
  return { robotIds: ids, positions, walls: result.board.walls, targets: result.board.targets };
}

export { SIZE, cornerOf, CORNER_NAMES };

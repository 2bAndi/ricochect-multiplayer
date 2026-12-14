// Brett-Erkennung: welche Anordnung welchen Plättchensatzes liegt da?
//
// Der Kerngedanke des Foto-Modus: Wände werden NICHT aus dem Bild gelesen.
// Wände sind dünne Striche auf Kanten zwischen Feldern — perspektivisch
// verzerrt, halb im Schatten, teils von Robotern verdeckt. Aus einem
// Handyfoto sind sie das Unzuverlässigste überhaupt.
//
// Stattdessen dienen die 17 Zielfelder als Fingerabdruck. Sie sind groß,
// farbig, mitten im Feld und damit das Robusteste im Bild. Steht fest,
// welche Anordnung es ist, kommen ALLE Wände exakt aus den Satzdaten —
// also aus Daten, nicht aus Bildverarbeitung.
//
// Dass das überhaupt geht, liegt an der Kombinatorik: 384 Anordnungen je
// Satz, jede mit 17 Zielfeldern auf 256 Feldern. Schon die reinen Positionen
// unterscheiden die Anordnungen eindeutig; mit Farbe wird es so deutlich,
// dass ein halbes Dutzend Fehlerkennungen nichts ausmacht.
//
// Drehungen sind mit abgedeckt: Ein um 90 Grad gedrehtes Brett IST eine
// andere der Anordnungen. Die Erkennung liefert damit automatisch mit,
// wie das Brett zur Kamera liegt.
//
// Mehrere Sätze nebeneinander (verschiedene Auflagen des Spiels) kosten fast
// nichts: Jeder Satz wird durchgerechnet, der beste gewinnt. Erkennt man am
// Ergebnis, welcher Satz es war, ist das eine nützliche Nebenauskunft — und
// Voraussetzung dafür, dass die Farbprofile je Satz gelernt werden können.

import { allArrangements, composeBoard, SIZE, CELLS } from './board.js';
import { builtinSet } from './boardsets.js';

/** Gebaute Kataloge, je Satz einer. */
const CATALOGS = new Map();

function buildCatalog(set) {
  const entries = allArrangements(set.quadrants).map((arrangement, id) => {
    const board = composeBoard(arrangement, { diagonalRule: set.diagonalRule });
    // Nachschlagetabelle Feld -> Ziel, damit das Bewerten O(1) pro Beobachtung ist.
    const byCell = new Map();
    for (const t of board.targets) byCell.set(t.cell, t);
    // Schlüssel über das, was das Brett SPIELERISCH ausmacht: Wände und
    // Zielfelder. Nicht über den Namen der Anordnung und nicht über den Satz.
    //
    // Beide Richtungen sind wichtig:
    //
    // Zwei Sätze können dasselbe physische Brett enthalten (der erweiterte
    // Satz umfasst die Seiten des Originals). Zählte so ein Doppelgänger als
    // Konkurrent, wäre der Abstand immer null und nichts je sicher.
    //
    // Umgekehrt müssen zwei Bretter, die sich in Wänden ODER Zielfarben
    // unterscheiden, als Konkurrenten gelten — an beidem hängt die Lösung.
    const boardKey =
      String.fromCharCode(...board.walls) +
      '|' +
      board.targets
        .map((t) => `${t.cell}${t.color[0]}${t.symbol[0]}`)
        .sort()
        .join(',');
    return { id, setId: set.id, setName: set.name, ...board, byCell, boardKey };
  });
  const byLayout = new Map();
  for (const e of entries) byLayout.set(e.layout, e);
  return { entries, byLayout, set };
}

function catalogOf(set) {
  if (!CATALOGS.has(set.id)) CATALOGS.set(set.id, buildCatalog(set));
  return CATALOGS.get(set.id);
}

/** Die Anordnungen eines Satzes (ohne Argument: der eingebaute Originalsatz). */
export function catalog(set = builtinSet()) {
  return catalogOf(set).entries;
}

/** Nur fürs Testen und nach dem Nachladen von Sätzen. */
export function resetCatalog(setId = null) {
  if (setId) CATALOGS.delete(setId);
  else CATALOGS.clear();
}

export const CORNER_NAMES = ['NW', 'NE', 'SE', 'SW'];

/** Die Ecke, in der ein Feld liegt — als qPos 0..3 (oben links, oben rechts, unten rechts, unten links). */
export function cornerOf(cell) {
  const top = Math.floor(cell / SIZE) < SIZE / 2;
  const left = cell % SIZE < SIZE / 2;
  if (top) return left ? 0 : 1;
  return left ? 3 : 2;
}

// --- Bewertung --------------------------------------------------------------

// Ein Treffer auf der richtigen Position zählt am meisten; Farbe und Symbol
// bestätigen zusätzlich. Ein beobachtetes Ziel, wo die Anordnung keines hat,
// kostet — sonst gewänne immer die Anordnung mit den meisten Zielen in der
// Nähe. Fehlende Ziele kosten nichts: Roboter verdecken Zielfelder, das ist
// der Normalfall und kein Widerspruch.
const W_POSITION = 3;
const W_COLOR = 2;
const W_SYMBOL = 2;
const W_MISMATCH = -2;
// Position stimmt, Farbe oder Symbol nicht: schlechter als gar kein Ziel dort.
// Eine echte Verwechslung ist seltener als ein sauber erkanntes Merkmal, also
// darf ein Widerspruch mehr kosten, als eine Übereinstimmung einbringt.
const W_WRONG_COLOR = -3;
const W_WRONG_SYMBOL = -2;

function score(entry, observed) {
  let s = 0;
  let hits = 0;
  for (const o of observed) {
    // Die Bildseite darf mitliefern, wie sicher sie sich ist (0..1). Ein
    // blasses, halb verdecktes Ziel soll die Entscheidung weniger beeinflussen
    // als ein klar erkanntes.
    const w = o.weight ?? 1;
    const t = entry.byCell.get(o.cell);
    if (!t) {
      s += W_MISMATCH * w;
      continue;
    }
    s += W_POSITION * w;
    hits++;
    if (o.color) s += (o.color === t.color ? W_COLOR : W_WRONG_COLOR) * w;
    if (o.symbol) s += (o.symbol === t.symbol ? W_SYMBOL : W_WRONG_SYMBOL) * w;
  }
  return { s, hits };
}

/**
 * Sucht die Anordnung, die am besten zu den beobachteten Zielfeldern passt.
 *
 * @param {{cell:number,color?:string,symbol?:string,weight?:number}[]} observed
 * @param {{ topN?: number, sets?: object[] }} opts
 */
export function matchTargets(observed, opts = {}) {
  const topN = opts.topN ?? 5;
  const sets = opts.sets?.length ? opts.sets : [builtinSet()];
  if (!observed.length) {
    return { best: null, score: 0, hits: 0, margin: 0, confident: false, corners: [], ranked: [], set: null };
  }

  const scored = [];
  for (const set of sets) {
    for (const entry of catalogOf(set).entries) {
      const { s, hits } = score(entry, observed);
      scored.push({ entry, score: s, hits });
    }
  }
  scored.sort((a, b) => b.score - a.score || b.hits - a.hits);

  const best = scored[0];
  const rival = scored.find((c) => c.entry.boardKey !== best.entry.boardKey);
  const margin = best.score - (rival ? rival.score : -Infinity);

  // Schwelle: Ein einzelnes falsch erkanntes Ziel verschiebt die Punktzahl um
  // höchstens W_POSITION + W_COLOR - W_MISMATCH = 7. Ab einem Abstand von 8
  // kann kein einzelner Erkennungsfehler das Ergebnis gekippt haben.
  const confident = best.hits >= 8 && margin >= 8;

  const set = sets.find((s) => s.id === best.entry.setId) || sets[0];

  return {
    best: best.entry,
    set,
    score: best.score,
    hits: best.hits,
    margin: Number.isFinite(margin) ? margin : best.score,
    confident,
    corners: cornerReport(best.entry, best.score, observed, set),
    ranked: scored.slice(0, topN).map((c) => ({
      layout: c.entry.layout,
      quadrants: c.entry.quadrants,
      setId: c.entry.setId,
      id: c.entry.id,
      score: c.score,
      hits: c.hits,
    })),
  };
}

/**
 * Lesbarer Schlüssel des Bretts: welche Seite liegt in welcher Ecke.
 * Die Reihenfolge der Aufzählung ist egal, deshalb sortiert.
 * Für den Abstandsvergleich dient `boardKey`, nicht dieser hier.
 */
export function geometryKey(entry) {
  return entry.layout.split(' ').slice().sort().join(' ');
}

/**
 * Für jede Ecke: Wie gut ist belegt, dass dort genau diese Plättchenseite liegt?
 *
 * Gemessen wird gegen die naheliegendste Verwechslung — dieselbe Anordnung,
 * aber in dieser einen Ecke eine andere Seite desselben Plättchens. Sind alle
 * Ziele einer Ecke verdeckt, geht der Abstand gegen null, und die Oberfläche
 * kann genau diese Ecke als unsicher kennzeichnen, statt das ganze Ergebnis zu
 * verwerfen.
 */
function cornerReport(entry, bestScore, observed, set) {
  const { byLayout } = catalogOf(set);
  const parts = entry.layout.split(' ');
  const perCorner = [0, 0, 0, 0];
  for (const o of observed) perCorner[cornerOf(o.cell)]++;

  // Welche anderen Seiten hat dasselbe Plättchen?
  const facesByTile = new Map();
  for (const q of set.quadrants) {
    if (!facesByTile.has(q.tile)) facesByTile.set(q.tile, []);
    facesByTile.get(q.tile).push(q.name);
  }

  return parts.map((part, tileIdx) => {
    const [face, posStr] = part.split('@');
    const qPos = Number(posStr);
    const own = set.quadrants.find((q) => q.name === face);
    const siblings = (facesByTile.get(own?.tile) || []).filter((n) => n !== face);

    let delta = Infinity;
    for (const sib of siblings) {
      const flipped = parts.slice();
      flipped[tileIdx] = `${sib}@${posStr}`;
      const alt = byLayout.get(flipped.join(' '));
      if (!alt) continue;
      delta = Math.min(delta, bestScore - score(alt, observed).s);
    }

    return {
      tile: own?.tile ?? null,
      face,
      qPos,
      corner: CORNER_NAMES[qPos],
      observedHere: perCorner[qPos],
      delta,
      // Ein einzelnes sicher erkanntes Ziel trägt 3..7 Punkte. Ab 8 Punkten
      // Abstand steht die Seite durch mehr als eine Beobachtung fest.
      certain: delta >= 8,
    };
  });
}

// --- Hilfe für die Bildseite -------------------------------------------------

/**
 * Die Zielfelder einer Anordnung als Liste — damit die Erkennung weiß,
 * wonach sie überhaupt sucht, und die Oberfläche sie anzeigen kann.
 */
export function targetsOf(entry) {
  return entry.targets.map((t) => ({
    cell: t.cell,
    row: Math.floor(t.cell / SIZE),
    col: t.cell % SIZE,
    color: t.color,
    symbol: t.symbol,
    vortex: !!t.vortex,
  }));
}

export { SIZE, CELLS };

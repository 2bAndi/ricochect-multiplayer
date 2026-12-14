// KI-Auswertung als zweite Meinung.
//
// Die rechnerische Erkennung (vision.js + fingerprint.js) liefert das Brett
// praktisch immer richtig — es kommt ja aus Daten, nicht aus dem Bild. Wo sie
// an Grenzen stößt, sind einzelne Felder: der Silberroboter, der keine Farbe
// hat, über die er sich verraten könnte; eine Figur, die auf einem Zielfeld
// ihrer eigenen Farbe steht; eine überstrahlte Stelle.
//
// Genau diese Felder bekommt das Modell vorgelegt — einzeln, als Ausschnitt,
// mit einer Frage, die kein Abzählen erfordert: Steht da eine Figur oder ist
// das ein Aufdruck? Darin sind Bildmodelle gut. Wo im Raster das Feld liegt,
// weiß die Rechnung ohnehin besser.
//
// Die KI ersetzt die Erkennung also nicht, sie beantwortet deren offene
// Fragen. Ohne eingerichtetes Modell fällt nur dieser Teil weg.

import { ROBOT_COLORS } from './recognize.js';
import { SIZE } from './vision.js';

export const cellToField = (cell) => String.fromCharCode(65 + (cell % SIZE)) + (Math.floor(cell / SIZE) + 1);

let statusCache = null;

export async function aiStatus(force = false) {
  if (statusCache && !force) return statusCache;
  try {
    const res = await fetch('/api/ai-status');
    statusCache = await res.json();
  } catch {
    statusCache = { available: false, missing: ['server'] };
  }
  return statusCache;
}

// --- Welche Felder sind offen? ----------------------------------------------

/**
 * Die Felder, bei denen eine zweite Meinung etwas ändern kann.
 * Bewusst knapp gehalten: Jeder Ausschnitt kostet Zeit und Geld, und zehn
 * Fragen beantwortet kein Modell besser als drei.
 */
export function openQuestions(result, limit = 8) {
  const out = [];
  const seen = new Set();
  const add = (cell, reason, color) => {
    if (cell === null || cell === undefined || seen.has(cell)) return;
    seen.add(cell);
    out.push({ id: cellToField(cell), cell, reason, color });
  };

  for (const p of result.problems) {
    if (p.key === 'scanRobotAmbiguous' || p.key === 'scanRobotOnOwnTarget') add(p.cell, p.key, p.color);
  }

  // Fehlt eine Figur ganz, hilft kein einzelnes Feld — dann kommen die besten
  // Anwärter dran. Für Silber sind das die grauen Kandidaten, für eine Farbe
  // die farbigen Felder dieser Farbe.
  for (const color of [...ROBOT_COLORS, 'silver']) {
    if (result.robots[color] !== null && result.robots[color] !== undefined) continue;
    if (color === 'silver') {
      for (const c of result.frame.silverCandidates.slice(0, 3)) add(c.cell, 'scanRobotMissing', 'silver');
    } else {
      for (const c of result.frame.colored.filter((x) => x.color === color).slice(0, 3)) {
        add(c.cell, 'scanRobotMissing', color);
      }
    }
  }

  return out.slice(0, limit);
}

// --- Ausschnitte bauen -------------------------------------------------------

/**
 * Schneidet ein Feld aus dem Bild heraus, mit Rand drumherum.
 * Der Rand ist Absicht: Ohne Nachbarschaft kann niemand — Mensch wie Modell —
 * beurteilen, ob etwas auf dem Karton liegt oder darauf gedruckt ist.
 */
export function cropCell(source, grid, cell, { pad = 0.6, size = 192 } = {}) {
  const row = Math.floor(cell / SIZE);
  const col = cell % SIZE;
  const x0 = grid.xs[col];
  const x1 = grid.xs[col + 1];
  const y0 = grid.ys[row];
  const y1 = grid.ys[row + 1];
  const px = (x1 - x0) * pad;
  const py = (y1 - y0) * pad;

  const sx = Math.max(0, x0 - px);
  const sy = Math.max(0, y0 - py);
  const sw = Math.min(source.width - sx, x1 - x0 + 2 * px);
  const sh = Math.min(source.height - sy, y1 - y0 + 2 * py);

  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, sx, sy, sw, sh, 0, 0, size, size);

  // Dünner Rahmen um das gemeinte Feld: Ohne ihn ist bei einem Ausschnitt mit
  // Rand nicht eindeutig, welches der sichtbaren Felder gefragt ist.
  const fx = ((x0 - sx) / sw) * size;
  const fy = ((y0 - sy) / sh) * size;
  const fw = ((x1 - x0) / sw) * size;
  const fh = ((y1 - y0) / sh) * size;
  g.strokeStyle = '#ff00ff';
  g.lineWidth = 2;
  g.strokeRect(fx, fy, fw, fh);

  return c.toDataURL('image/jpeg', 0.9);
}

/** Das ganze Brett mit aufgedruckten Koordinaten — nur für den Notfallmodus. */
export function annotatedBoard(source, grid, { size = 1024 } = {}) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  const sx = size / source.width;
  const sy = size / source.height;
  g.drawImage(source, 0, 0, size, size);

  g.strokeStyle = 'rgba(255,0,255,0.75)';
  g.lineWidth = 1.5;
  g.beginPath();
  for (const x of grid.xs) {
    g.moveTo(x * sx, 0);
    g.lineTo(x * sx, size);
  }
  for (const y of grid.ys) {
    g.moveTo(0, y * sy);
    g.lineTo(size, y * sy);
  }
  g.stroke();

  const fs = Math.max(11, size / 64);
  g.font = `700 ${fs}px ui-sans-serif, system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < SIZE; i++) {
    const cx = ((grid.xs[i] + grid.xs[i + 1]) / 2) * sx;
    const cy = ((grid.ys[i] + grid.ys[i + 1]) / 2) * sy;
    for (const [text, x, y] of [
      [String.fromCharCode(65 + i), cx, fs * 0.9],
      [String(i + 1), fs * 0.9, cy],
    ]) {
      g.fillStyle = 'rgba(0,0,0,0.65)';
      g.fillRect(x - fs * 0.7, y - fs * 0.6, fs * 1.4, fs * 1.2);
      g.fillStyle = '#ff6ad5';
      g.fillText(text, x, y);
    }
  }

  return c.toDataURL('image/jpeg', 0.88);
}

// --- Fragen stellen und Antwort einarbeiten ----------------------------------

async function post(body) {
  const res = await fetch('/api/ai-scan', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({ error: 'Antwort unlesbar' }));
  if (!res.ok) throw new Error(data.error || `Fehler ${res.status}`);
  return data;
}

/**
 * Legt dem Modell die offenen Felder vor und arbeitet die Antwort ein.
 *
 * Verändert `result` nicht, sondern gibt die Änderungen zurück — so bleibt
 * nachvollziehbar (und anzeigbar), was von der Rechnung kam und was vom
 * Modell.
 *
 * @returns {{ asked: object[], answers: object[], changes: object[], unresolved: string[] }}
 */
export async function refine(result, source) {
  const questions = openQuestions(result);
  if (!questions.length) return { asked: [], answers: [], changes: [], unresolved: [] };

  const crops = questions.map((q) => ({ id: q.id, image: cropCell(source, result.frame.grid, q.cell) }));
  const data = await post({ mode: 'cells', crops });

  const byField = new Map();
  for (const item of data.items || []) {
    if (item && typeof item.id === 'string') byField.set(item.id.trim().toUpperCase(), item);
  }

  const changes = [];
  const unresolved = [];

  for (const color of [...ROBOT_COLORS, 'silver']) {
    const mine = questions.filter((q) => q.color === color);
    if (!mine.length) continue;

    // Felder, die das Modell für diese Farbe als Figur erkennt.
    const found = mine
      .map((q) => ({ q, a: byField.get(q.id) }))
      .filter(({ a }) => a && a.content === 'robot' && (a.color === color || a.color === null))
      .sort((x, y) => (y.a.confidence ?? 0) - (x.a.confidence ?? 0));

    if (found.length && (found[0].a.confidence ?? 0) >= 0.6) {
      const cell = found[0].q.cell;
      if (result.robots[color] !== cell) {
        changes.push({ color, from: result.robots[color] ?? null, to: cell, confidence: found[0].a.confidence });
      }
      continue;
    }

    // Das Modell widerspricht: Das bisher gewählte Feld trägt einen Aufdruck.
    const picked = result.robots[color];
    const pickedAnswer = picked === null || picked === undefined ? null : byField.get(cellToField(picked));
    if (pickedAnswer && pickedAnswer.content === 'printed') {
      changes.push({ color, from: picked, to: null, confidence: pickedAnswer.confidence, reason: 'printed' });
      unresolved.push(color);
    } else if (picked === null || picked === undefined) {
      unresolved.push(color);
    }
  }

  return { asked: questions, answers: data.items || [], changes, unresolved, text: data.text };
}

/** Wendet die Änderungen aus refine() auf eine Kopie der Stellung an. */
export function applyChanges(robots, changes) {
  const next = { ...robots };
  for (const ch of changes) next[ch.color] = ch.to;
  return next;
}

/** Notfallmodus: gar kein Raster gefunden — das ganze Brett vorlegen. */
export async function readWholeBoard(source, grid) {
  const data = await post({ mode: 'board', image: annotatedBoard(source, grid) });
  return data;
}

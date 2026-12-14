// Was die KI gefragt wird — und wie die Frage gestellt sein muss, damit die
// Antwort verlässlich ist.
//
// Grundsatz: Bildmodelle sind gut darin zu sagen, WAS auf einem Bild ist, und
// schlecht darin zu sagen, WO genau — "zweite Reihe, elfte Spalte" raten sie
// erfahrungsgemäß daneben. Deshalb werden hier bevorzugt Fragen gestellt, die
// ohne Abzählen auskommen:
//
//   Modus "cells"  — ein Ausschnitt je Feld, Frage: Figur oder Aufdruck?
//                    Das ist die eigentliche Arbeitsweise. Die Position kommt
//                    aus dem Raster, nicht aus dem Modell.
//
//   Modus "board"  — das ganze Brett, mit AUFGEDRUCKTEN Koordinaten. Nur für
//                    den Fall, dass gar kein Raster gefunden wurde. Die
//                    Beschriftung im Bild ersetzt das Abzählen.
//
// So trägt das Modell genau den Teil bei, in dem es stark ist, und die
// Geometrie bleibt bei der Rechnung, die sie zuverlässig liefert.

import { askVision, extractJson } from './ai.js';

const CELL_PROMPT = `Du siehst Ausschnitte aus dem Foto eines Brettspiels (Ricochet Robots / Rasende Roboter).

Auf dem Brett gibt es zwei Arten von farbigen Dingen, und nur die Unterscheidung interessiert mich:

1. SPIELFIGUR ("robot"): ein Spielstein, der auf dem Brett STEHT. Er bedeckt den größten Teil des Feldes, hat eine durchgehend kräftige Farbfläche, oft ein Glanzlicht und meist einen Schlagschatten auf dem Karton. Es gibt genau fünf Figuren: rot, grün, blau, gelb und eine silberne/graue.

2. AUFDRUCK ("printed"): ein gedrucktes Zielsymbol auf dem Karton — Kreis, Dreieck, Quadrat oder Sechseck in Rot, Grün, Blau oder Gelb, oder ein Wirbel. Flach, ohne Schatten, ringsum ist heller Karton zu sehen.

Ein Feld kann auch beides zeigen: eine Figur, die auf einem Aufdruck steht. Dann zählt die Figur.

Jedes Bild ist EIN Feld, mittig, mit etwas Rand drumherum zur Orientierung. Die Bilder sind in derselben Reihenfolge wie die Kennungen unten.

Antworte NUR mit JSON, ohne Erklärung:
{"items":[{"id":"<Kennung>","content":"robot"|"printed"|"empty","color":"red"|"green"|"blue"|"yellow"|"silver"|null,"confidence":0.0-1.0}]}

Bei "printed" ist color die Farbe des Aufdrucks. Bei "empty" ist color null. Wenn du unsicher bist, sag das über confidence — rate nicht mit hoher Zuversicht.

Kennungen in Reihenfolge: `;

const BOARD_PROMPT = `Du siehst das Foto eines Ricochet-Robots-Bretts (16x16 Felder). Über das Foto wurde ein Raster mit Beschriftung gelegt: Spalten A bis P von links nach rechts, Zeilen 1 bis 16 von oben nach unten. Lies die Positionen AN DIESER BESCHRIFTUNG ab, nicht durch Abzählen.

Finde die fünf Spielfiguren. Spielfiguren sind Spielsteine, die auf dem Brett stehen: kräftige Farbfläche über fast das ganze Feld, oft mit Glanzlicht und Schatten. Nicht zu verwechseln mit den gedruckten Zielsymbolen (flache Kreise, Dreiecke, Quadrate, Sechsecke auf dem Karton) — die stehen nicht, die sind aufgedruckt.

Es gibt genau eine rote, eine grüne, eine blaue, eine gelbe und eine silberne/graue Figur. Die silberne ist am leichtesten zu übersehen, weil sie farblos ist.

Antworte NUR mit JSON, ohne Erklärung:
{"robots":{"red":"<Feld>","green":"<Feld>","blue":"<Feld>","yellow":"<Feld>","silver":"<Feld>"},"confidence":0.0-1.0,"notes":"<kurz, nur falls etwas unklar ist>"}

<Feld> ist Spaltenbuchstabe plus Zeilennummer, zum Beispiel "C7". Findest du eine Figur nicht, schreibe null statt eines Feldes.`;

/**
 * Fragt für einzelne Felder, ob dort eine Figur steht.
 * @param {{id:string, media_type:string, data:string}[]} crops
 */
export async function askCells(crops, opts = {}) {
  if (!crops.length) return { items: [] };
  const prompt = CELL_PROMPT + crops.map((c) => c.id).join(', ');
  const { text } = await askVision({
    prompt,
    images: crops.map(({ media_type, data }) => ({ media_type, data })),
    maxTokens: opts.maxTokens || 300 + crops.length * 60,
  });
  const parsed = extractJson(text);
  const items = Array.isArray(parsed) ? parsed : parsed.items || [];
  return { items, text };
}

/** Fragt das ganze Brett ab — nur als Rückfallebene gedacht. */
export async function askBoard(image, opts = {}) {
  const { text } = await askVision({
    prompt: BOARD_PROMPT,
    images: [image],
    maxTokens: opts.maxTokens || 600,
  });
  const parsed = extractJson(text);
  return { ...parsed, text };
}

/** "C7" -> Feldnummer 0..255; null bei Unsinn. */
export function fieldToCell(field) {
  if (typeof field !== 'string') return null;
  const m = field.trim().toUpperCase().match(/^([A-P])\s*(\d{1,2})$/);
  if (!m) return null;
  const col = m[1].charCodeAt(0) - 65;
  const row = Number(m[2]) - 1;
  if (row < 0 || row > 15) return null;
  return row * 16 + col;
}

/** Feldnummer -> "C7", für Rückmeldungen an den Benutzer. */
export function cellToField(cell) {
  return String.fromCharCode(65 + (cell % 16)) + (Math.floor(cell / 16) + 1);
}

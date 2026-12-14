// Zeitplan der Lösungsvorführung nach einer Runde.
//
// Server und Client teilen sich diese Werte: Der Client spielt danach die
// kürzeste Lösung ab, der Server bemisst daraus, wie lange die Auflösung
// dauert. So reicht die Zeit immer, um die Lösung vollständig und RUNS-mal
// zu zeigen — auch bei sieben Zügen, wo die früheren festen 9 Sekunden nicht
// einmal für einen Durchgang reichten.

export const PLAYBACK = {
  runs: 2, // so oft wird die Lösung vorgeführt
  leadMs: 1000, // Startstellung stehen lassen vor jedem Durchgang
  stepMs: 1200, // Abstand zwischen zwei Zügen (war 800 — um 50 % verlangsamt)
  glide: 0.2, // Rutschen: Anteil der Reststrecke je Bild (Spiel: 0.28) — dauert so rund 1,5-mal so lange
  holdMs: 1800, // Endstellung stehen lassen nach jedem Durchgang
  tailMs: 800, // Luft am Schluss: Netzlaufzeit, kurze Ruhe vor der nächsten Runde
};

/** Dauer der vollständigen Vorführung (alle Durchgänge) einer Lösung mit `n` Zügen. */
export function playbackMs(n, p = PLAYBACK) {
  if (!n) return 0;
  return p.runs * (p.leadMs + (n - 1) * p.stepMs + p.holdMs);
}

/**
 * Wie lange die Auflösung dauert: mindestens `revealSeconds`, aber immer so
 * lange, dass die Lösung alle Durchgänge ganz durchläuft.
 */
export function revealMs(revealSeconds, n, p = PLAYBACK) {
  return Math.max(revealSeconds * 1000, playbackMs(n, p) + p.tailMs);
}

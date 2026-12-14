// Brett-Sets: verschiedene Ausgaben desselben Spiels nebeneinander.
//
// Ricochet Robots gibt es in mehreren Auflagen. Das Konzept ist immer gleich —
// vier doppelseitige Plättchen, 17 Ziele, fünf Figuren —, aber Layouts und
// Farben unterscheiden sich. Deshalb liegen beide getrennt:
//
//   quadrants — die Geometrie: welche Wände, welche Ziele, wo.
//               Das ist die Wahrheit über den Karton. Daraus kommen später
//               ALLE Wände, ohne sie je aus einem Foto lesen zu müssen.
//
//   profile   — das Aussehen: Farbtöne der Aufdrucke und Figuren, Schwellen.
//               Das ist das, was sich mit Auflage, Licht und Kamera ändert —
//               und das Einzige, was gelernt werden muss.
//
// Die Trennung ist der Grund, warum Dazulernen hier überhaupt handhabbar ist:
// Gelernt werden nur Farbwerte aus bestätigten Scans, nicht Spielregeln und
// nicht Geometrie. Ein bestätigter Scan liefert für jedes Feld eine saubere
// Beschriftung ("hier steht die rote Figur", "hier ist ein grünes Sechseck
// gedruckt") — und damit beschriftete Messwerte, aus denen sich die
// Farbreferenzen nachführen lassen.
//
// Beim Erkennen werden alle aktiven Sets durchprobiert und das beste gewinnt.
// Das kostet fast nichts: Ein Set abzugleichen sind ein paar hundert
// Kartenzugriffe.

import { QUADRANTS } from './quadrants.js';

export const BUILTIN_ID = 'original';

/** Ausgangswerte — identisch zu den Vorgaben in public/vision.js. */
export const DEFAULT_PROFILE = {
  palette: {
    red: { hue: 2, spread: 22 },
    yellow: { hue: 48, spread: 20 },
    green: { hue: 135, spread: 45 },
    blue: { hue: 213, spread: 40 },
  },
  tuning: {
    minSaturation: 0.17,
    silverMaxSaturation: 0.16,
    silverDarkerBy: 0.1,
    printedSpreadPenalty: 1.8,
  },
};

export function builtinSet() {
  return {
    id: BUILTIN_ID,
    name: 'Original — vier doppelseitige Plättchen',
    builtin: true,
    quadrants: QUADRANTS,
    profile: structuredClone(DEFAULT_PROFILE),
    samples: 0,
  };
}

// --- Prüfen ------------------------------------------------------------------

const SIDE_RE = /^[NESW]{1,4}$/;

/**
 * Prüft einen von außen kommenden Plättchensatz, bevor er in den Katalog darf.
 * Ein kaputter Satz würde sonst erst beim Erkennen auffallen — und dann als
 * "Brett nicht gefunden", was in die Irre führt.
 */
export function validateSet(set) {
  const problems = [];
  if (!set || typeof set !== 'object') return ['kein Objekt'];
  if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(String(set.id || ''))) problems.push('id fehlt oder unzulässig');
  if (!Array.isArray(set.quadrants) || !set.quadrants.length) problems.push('quadrants fehlt');
  if (problems.length) return problems;

  const byTile = new Map();
  for (const q of set.quadrants) {
    if (!q.name || typeof q.tile !== 'number') {
      problems.push('Plättchenseite ohne name oder tile');
      continue;
    }
    byTile.set(q.tile, (byTile.get(q.tile) || 0) + 1);
    for (const w of q.walls || []) {
      if (!Array.isArray(w) || w.length !== 3 || !SIDE_RE.test(String(w[2]))) {
        problems.push(`${q.name}: Wandangabe unbrauchbar`);
        break;
      }
    }
    for (const d of q.diagonals || []) {
      if (!Array.isArray(d) || d.length !== 4 || !['/', '\\'].includes(d[2])) {
        problems.push(`${q.name}: Schrägenangabe unbrauchbar`);
        break;
      }
      if (d[0] < 0 || d[0] > 7 || d[1] < 0 || d[1] > 7) problems.push(`${q.name}: Schräge außerhalb des Plättchens`);
    }
    for (const g of q.goals || []) {
      if (!Array.isArray(g) || g.length !== 4) {
        problems.push(`${q.name}: Zielangabe unbrauchbar`);
        break;
      }
      const [x, y] = g;
      if (x < 0 || x > 7 || y < 0 || y > 7) problems.push(`${q.name}: Ziel außerhalb des Plättchens`);
    }
  }

  if (byTile.size !== 4) problems.push(`${byTile.size} Plättchen statt 4`);
  for (const [tile, n] of byTile) if (n < 2) problems.push(`Plättchen ${tile} hat nur ${n} Seite(n)`);

  // Ein vollständiges Brett braucht 17 Ziele: 16 Farbe/Symbol-Paare plus Wirbel.
  const perFace = set.quadrants.map((q) => (q.goals || []).length);
  if (!perFace.every((n) => n === 4 || n === 5)) problems.push('jede Seite braucht 4 Ziele (5 mit Wirbel)');

  return problems;
}

export function normalizeSet(raw) {
  const set = {
    id: String(raw.id),
    name: String(raw.name || raw.id),
    builtin: false,
    quadrants: raw.quadrants,
    profile: mergeProfile(DEFAULT_PROFILE, raw.profile),
    samples: Number(raw.samples || 0),
    // Regelvariante und Verlässlichkeit der Schrägen gehören zum Satz.
    diagonalRule: raw.diagonalRule === 'same-bounces' ? 'same-bounces' : 'others-bounce',
    diagonalsUnconfirmed: !!raw.diagonalsUnconfirmed,
  };
  return set;
}

export function mergeProfile(base, patch) {
  const out = structuredClone(base);
  if (!patch) return out;
  for (const [k, v] of Object.entries(patch.palette || {})) out.palette[k] = { ...out.palette[k], ...v };
  Object.assign(out.tuning, patch.tuning || {});
  return out;
}

// --- Lernen -------------------------------------------------------------------

/** Mittelwert auf dem Farbkreis — 350° und 10° mitteln sich zu 0°, nicht zu 180°. */
export function circularMean(degrees) {
  let x = 0;
  let y = 0;
  for (const d of degrees) {
    const r = (d * Math.PI) / 180;
    x += Math.cos(r);
    y += Math.sin(r);
  }
  if (!degrees.length || (x === 0 && y === 0)) return 0;
  const a = (Math.atan2(y, x) * 180) / Math.PI;
  return (a + 360) % 360;
}

function circularSpread(degrees, mean) {
  if (degrees.length < 2) return null;
  const diffs = degrees.map((d) => {
    const raw = Math.abs(d - mean) % 360;
    return raw > 180 ? 360 - raw : raw;
  });
  const variance = diffs.reduce((a, b) => a + b * b, 0) / diffs.length;
  return Math.sqrt(variance);
}

/**
 * Rechnet aus beschrifteten Messwerten ein neues Farbprofil.
 *
 * Beschriftete Messwerte entstehen, wenn ein Scan bestätigt wurde: Dann ist
 * für jedes Feld bekannt, was dort liegt, und die gemessenen Farbwerte sind
 * damit Beispiele mit bekannter Antwort.
 *
 * Bewusst konservativ: Es wird nur verschoben, was durch genug Beispiele
 * gedeckt ist (minSamples), und jede Änderung ist nach oben begrenzt. Ein
 * einzelner missglückter Scan soll die Erkennung nicht verstellen — das wäre
 * die schlechteste Art von Fehler, weil er sich selbst verstärkt.
 *
 * @param {{class:'robot'|'printed', color:string, h:number, s:number}[]} samples
 * @param {object} current aktuelles Profil
 */
export function learnProfile(samples, current = DEFAULT_PROFILE, opts = {}) {
  const minSamples = opts.minSamples ?? 6;
  const maxHueShift = opts.maxHueShift ?? 12;
  const next = structuredClone(current);
  const report = [];

  for (const color of Object.keys(next.palette)) {
    const mine = samples.filter((x) => x.color === color && Number.isFinite(x.h));
    if (mine.length < minSamples) {
      report.push({ color, samples: mine.length, changed: false, reason: 'zu wenige Beispiele' });
      continue;
    }
    const hues = mine.map((x) => x.h);
    const mean = circularMean(hues);
    const sd = circularSpread(hues, mean) ?? 8;

    const old = next.palette[color];
    let delta = mean - old.hue;
    while (delta > 180) delta -= 360;
    while (delta < -180) delta += 360;
    const limited = Math.max(-maxHueShift, Math.min(maxHueShift, delta));
    const hue = (old.hue + limited + 360) % 360;

    // Die Spanne soll die beobachtete Streuung abdecken, aber nie so weit
    // werden, dass zwei Farben ineinanderlaufen — und nie so eng, dass eine
    // Beleuchtung, die beim Sammeln nicht vorkam, hinausfällt. Deshalb nach
    // unten durch die Vorgabe begrenzt: Lernen darf nachführen, aber die
    // Erkennung nicht enger machen, als sie ab Werk war.
    const floor = Math.max(12, (DEFAULT_PROFILE.palette[color]?.spread ?? 20) * 0.7);
    const spread = Math.round(Math.max(floor, Math.min(55, sd * 2.5 + 6)));

    next.palette[color] = { hue: Math.round(hue * 10) / 10, spread };
    report.push({
      color,
      samples: mine.length,
      changed: Math.abs(limited) > 0.2 || spread !== old.spread,
      from: old,
      to: next.palette[color],
      clamped: Math.abs(delta) > maxHueShift,
    });
  }

  // Die Sättigungsschwelle so legen, dass auch der blasseste bestätigte
  // Aufdruck noch erkannt würde — mit Sicherheitsabstand nach unten.
  //
  // Nur nach unten: Eine höhere Schwelle würde blasse Ziele übersehen, die in
  // den gesammelten Beispielen zufällig nicht vorkamen — und übersehene Ziele
  // kommen gar nicht erst zur Bestätigung, können also auch nie gelernt
  // werden. Das wäre ein Fehler, der sich selbst festschreibt. Ein zu
  // niedriger Wert dagegen bringt nur ein paar zusätzliche Fundstücke, und
  // die verträgt der Abgleich mühelos.
  const printed = samples.filter((x) => x.class === 'printed' && Number.isFinite(x.s)).map((x) => x.s);
  if (printed.length >= minSamples) {
    printed.sort((a, b) => a - b);
    const low = printed[Math.floor(printed.length * 0.05)];
    const want = Math.max(0.06, Math.min(current.tuning.minSaturation, low * 0.75));
    next.tuning.minSaturation = Math.round(want * 1000) / 1000;
    report.push({ tuning: 'minSaturation', samples: printed.length, to: next.tuning.minSaturation });
  }

  return { profile: next, report };
}

/** Hält den Beispielvorrat begrenzt und ausgewogen über die Farben. */
export function trimSamples(samples, perColor = 200) {
  const byKey = new Map();
  for (const s of samples) {
    const key = `${s.class}:${s.color}`;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(s);
  }
  const out = [];
  for (const list of byKey.values()) out.push(...list.slice(-perColor));
  return out;
}

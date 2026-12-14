// Bildauswertung: aus einem Kamerabild wird eine Brettstellung.
//
// Was hier NICHT passiert: Wände lesen, Symbole erkennen, Roboter von
// Zielfeldern unterscheiden. Das wäre alles fehleranfällig — und nichts davon
// ist nötig.
//
// Der Ablauf stattdessen:
//
//   1. Raster finden. Das Brett ist ein 16x16-Gitter mit gedruckten Linien.
//      Projiziert man die Kantenenergie auf die Achsen, stehen dort 17 Spitzen
//      im gleichen Abstand. Statt sie einzeln zu suchen, wird ein Modell
//      (Versatz, Abstand) über alle 17 gleichzeitig angepasst — das ist
//      unempfindlich gegen fehlende oder verdeckte Linien.
//
//   2. Felder abtasten. Pro Feld die mittlere Farbe des inneren Bereichs.
//
//   3. Farbige Felder einsammeln — OHNE zu entscheiden, ob dort ein Roboter
//      oder ein gedrucktes Zielfeld ist. Diese Unterscheidung trifft später
//      der Abgleich mit den 384 Anordnungen: Was auf einer Zielposition der
//      erkannten Anordnung liegt, ist ein Ziel; alles andere Farbige ist ein
//      Roboter. Das Brett erklärt also das Bild, nicht umgekehrt.
//
// Alles hier arbeitet auf {width, height, data} wie ein ImageData — damit
// läuft derselbe Code im Browser und im Test unter Node.

export const SIZE = 16;

// --- Farbreferenzen ---------------------------------------------------------
//
// Farbtöne in Grad (0..360). Die Werte sind an gedruckten Brettern und
// Plastikfiguren ausgerichtet; Kunstlicht verschiebt vor allem Rot und Gelb
// zueinander, deshalb liegen deren Grenzen bewusst asymmetrisch.
// Kalibrierbar: calibrate() überschreibt sie zur Laufzeit.
export const PALETTE = {
  // Gemessen an gedruckten Brettern, nicht geschätzt.
  //
  // Grün ist der heikle Fall: Je nach Auflage ist es ein sattes Grün (um 135°)
  // oder ein Limettengrün (um 78°). Der Bereich deckt deshalb beides ab und
  // reicht entsprechend weit nach unten.
  //
  // Rot und Gelb sind dafür eng gefasst. Der Grund ist die Kachelgrafik: Die
  // beige Schraffur vieler Bretter liegt bei etwa 25° und würde sonst als
  // blasses Gelb oder dunkles Rot gelesen — auf jedem zweiten leeren Feld.
  red: { hue: 358, spread: 20 },
  yellow: { hue: 45, spread: 17 },
  green: { hue: 110, spread: 55 },
  blue: { hue: 218, spread: 36 },
};

export const TUNING = {
  // --- Farbige Felder finden ------------------------------------------------
  //
  // Nicht über den Mittelwert des Feldes, sondern über die EINZELNEN Pixel.
  //
  // Der Grund steckt im gedruckten Brett: Die Kacheln sind nicht weiß, sondern
  // tragen eine beige Schraffur. Über ein ganzes Feld gemittelt ergibt das
  // einen leicht gelblichen, schwach gesättigten Ton — also genau das Profil
  // eines blassen gelben Ziels. Ein Mittelwert kann beides nicht trennen:
  // "überall ein bisschen Farbe" und "an einer Stelle richtig Farbe" liefern
  // dieselbe Zahl.
  //
  // Zählt man stattdessen, WIE VIELE Pixel kräftig gefärbt sind, fällt die
  // Unterscheidung von selbst: Die Schraffur hat fast keine, ein gedrucktes
  // Symbol hat einen klaren Fleck, eine Figur fast das ganze Feld.
  pixelMinSaturation: 0.38,
  pixelMinValue: 0.18,
  minColoredFraction: 0.05,
  // Nur noch Rückfallebene für Bilder ohne kräftige Pixel.
  minSaturation: 0.17,
  // Der Silberroboter ist nicht farbig, sondern dunkler und grauer als der
  // Karton. Das allein genügt aber nicht: Der Wirbel in der Ecke und Felder
  // mit viel Wandschwarz sind auch dunkel und grau.
  //
  // Was sie unterscheidet, ist die Gleichmäßigkeit. Eine Figur bedeckt das
  // Feld fast vollständig und ergibt eine ruhige Fläche; ein Aufdruck ist eine
  // dunkle Form auf hellem Karton und streut entsprechend stark. Gemessen an
  // den Testbildern: Figur ~0,07, gedruckter Wirbel ~0,26.
  silverMaxSaturation: 0.16,
  silverDarkerBy: 0.1,
  silverSpreadPenalty: 0.5,
  silverMinScore: 0.04,
  silverMinConfidentScore: 0.1,
  silverMinMargin: 0.08,
  // Untergrenze gegen "Tisch im Bild": Ragt der dunkle Untergrund neben dem
  // Brett in ein Randfeld, ist das dunkel und gleichmäßig — also genau das
  // Profil der fünften Figur.
  //
  // Die Grenze liegt bewusst sehr tief, denn die fünfte Figur ist nicht in
  // jeder Ausgabe silbern: Es gibt sie auch in Schwarz. Eine Schwelle, die
  // "hellgrau" verlangt, wirft eine schwarze Figur weg — und zwar jedes Mal,
  // also unbemerkt systematisch. Gegen Tischränder hilft ohnehin eher die
  // Gleichmäßigkeit (Mitte UND Ring dunkel) als die Helligkeit.
  silverMinRelativeValue: 0.08,
  // Dieselbe Überlegung für die Farbigen: Sättigung spricht für eine Figur,
  // Streuung dagegen. Gedruckte Ziele liegen bei 0,18..0,24 Streuung,
  // Figuren bei 0,07..0,09 — der Faktor trennt beides deutlich.
  printedSpreadPenalty: 1.8,
  // Anteil der Feldkante, der beim Abtasten weggelassen wird (Rasterlinien
  // und Überstrahlung vom Nachbarfeld).
  inset: 0.22,
  // Rastersuche: zulässiger Feldabstand, relativ zur Bildkante durch 16.
  pitchMin: 0.78,
  pitchMax: 1.25,
  // Ab dieser Rasterqualität gilt das Brett als sauber im Sucher.
  minGridQuality: 1.7,
};

export function calibrate(patch = {}) {
  if (patch.palette) for (const [k, v] of Object.entries(patch.palette)) PALETTE[k] = { ...PALETTE[k], ...v };
  if (patch.tuning) Object.assign(TUNING, patch.tuning);
}

// --- Farbraum ---------------------------------------------------------------

/** RGB (0..255) nach HSV mit h in Grad, s und v in 0..1. */
export function rgbToHsv(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

/** Kürzester Abstand zweier Farbtöne auf dem Farbkreis. */
export function hueDistance(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

// --- Schritt 1: Raster finden ------------------------------------------------

/** Graustufenbild als Float32Array, Zeile für Zeile. */
export function toGray(img) {
  const { width: w, height: h, data } = img;
  const out = new Float32Array(w * h);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] = (data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114) / 255;
  }
  return out;
}

/**
 * Kantenenergie, auf eine Achse projiziert.
 * axis 'x': senkrechte Kanten, aufsummiert über alle Zeilen -> ein Wert je Spalte.
 */
export function edgeProfile(gray, w, h, axis) {
  const n = axis === 'x' ? w : h;
  const out = new Float32Array(n);
  if (axis === 'x') {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) out[x] += Math.abs(gray[row + x + 1] - gray[row + x - 1]);
    }
    for (let x = 0; x < n; x++) out[x] /= h;
  } else {
    for (let y = 1; y < h - 1; y++) {
      const up = (y - 1) * w;
      const down = (y + 1) * w;
      for (let x = 0; x < w; x++) out[y] += Math.abs(gray[down + x] - gray[up + x]);
    }
    for (let y = 0; y < n; y++) out[y] /= w;
  }
  return out;
}

/**
 * Passt (Versatz, Feldabstand) so an, dass die 17 Rasterlinien möglichst viel
 * Kantenenergie treffen.
 *
 * Bewusst eine vollständige Suche über beide Parameter statt einer
 * Spitzensuche: Einzelne Linien dürfen fehlen (Roboter steht darauf, Reflex,
 * Schatten) — das Modell ergibt sich aus allen 17 zusammen.
 *
 * @returns {{ offset:number, pitch:number, quality:number, lines:number[] }}
 *   quality ist das Verhältnis der getroffenen Energie zum Bilddurchschnitt;
 *   1.0 heißt "nicht besser als zufällig", brauchbare Bretter liegen über 2.
 */
export function fitAxis(profile, length) {
  const nominal = length / SIZE;
  const pitchLo = nominal * TUNING.pitchMin;
  const pitchHi = nominal * TUNING.pitchMax;

  let mean = 0;
  for (let i = 0; i < profile.length; i++) mean += profile[i];
  mean /= profile.length || 1;

  // Energie um jede Position etwas verschmieren, damit eine leicht schräg
  // liegende Linie nicht zwischen zwei Rasterpunkte fällt.
  const tol = Math.max(1, Math.round(nominal * 0.08));
  const peak = new Float32Array(profile.length);
  for (let i = 0; i < profile.length; i++) {
    let m = 0;
    for (let d = -tol; d <= tol; d++) {
      const j = i + d;
      if (j >= 0 && j < profile.length) m = Math.max(m, profile[j]);
    }
    peak[i] = m;
  }

  let best = { offset: 0, pitch: nominal, sum: -1 };
  const step = 0.25;
  for (let pitch = pitchLo; pitch <= pitchHi; pitch += step) {
    const span = pitch * SIZE;
    const maxOffset = length - span;
    if (maxOffset < -1) continue;
    for (let offset = Math.min(0, maxOffset); offset <= Math.max(0, maxOffset); offset += step) {
      let sum = 0;
      for (let k = 0; k <= SIZE; k++) {
        const p = Math.round(offset + k * pitch);
        if (p < 0 || p >= profile.length) continue;
        sum += peak[p];
      }
      if (sum > best.sum) best = { offset, pitch, sum };
    }
  }

  const lines = [];
  for (let k = 0; k <= SIZE; k++) lines.push(best.offset + k * best.pitch);

  return {
    offset: best.offset,
    pitch: best.pitch,
    quality: mean > 0 ? best.sum / (SIZE + 1) / mean : 0,
    lines: refineLines(profile, lines, best.pitch),
    uniformLines: lines,
  };
}

/**
 * Rückt die 17 Linien einzeln auf die nächste Kante.
 *
 * Nötig wegen stürzender Linien: Fotografiert man das Brett nicht genau
 * senkrecht von oben, ist die kameraferne Kante schmaler als die nahe. Die
 * Feldabstände sind dann nicht mehr gleich — sie ändern sich aber gleichmäßig
 * und die Reihenfolge bleibt. Genau das bildet eine lokale Nachführung ab,
 * und zwar ohne eine vollständige perspektivische Entzerrung zu brauchen.
 *
 * Was sie NICHT kann: ein verdrehtes Brett. Dafür sorgt der Rahmen im Sucher.
 */
export function refineLines(profile, lines, pitch) {
  const window = Math.max(1, Math.round(pitch * 0.22));

  // 1. Jede Linie einzeln auf die stärkste Kante in ihrer Nähe ziehen.
  const shift = lines.map((p) => {
    const center = Math.round(p);
    let bestPos = center;
    let bestVal = -1;
    for (let d = -window; d <= window; d++) {
      const i = center + d;
      if (i < 1 || i >= profile.length - 1) continue;
      // Leichte Vorliebe für die ursprüngliche Lage, damit eine zufällige
      // Kante im Feldinneren die Linie nicht wegzieht.
      const v = profile[i] * (1 - 0.12 * (Math.abs(d) / (window + 1)));
      if (v > bestVal) {
        bestVal = v;
        bestPos = i;
      }
    }
    return bestPos - p;
  });

  // 2. Die Verschiebungen glätten — und zwar mit einer Parabel über der
  //    Linienummer.
  //
  //    Das ist der eigentliche Kniff. Stürzende Linien verändern die
  //    Feldabstände GLEICHMÄSSIG über das Brett hinweg; die Abweichung von
  //    der Gleichverteilung verläuft deshalb glatt und lässt sich durch eine
  //    Parabel gut beschreiben. Eine zufällig danebengegriffene Kante dagegen
  //    erzeugt einen Ausreißer, der aus der Reihe tanzt — und beim Anpassen
  //    der Parabel fast vollständig verschwindet.
  //
  //    Ohne diese Glättung korrigiert Schritt 1 zwar die Perspektive, bringt
  //    aber bei leicht verdrehtem Brett mehr Unruhe hinein, als er behebt.
  const n = shift.length;
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  let s3 = 0;
  let s4 = 0;
  let t0 = 0;
  let t1 = 0;
  let t2 = 0;
  for (let k = 0; k < n; k++) {
    const k2 = k * k;
    s0 += 1;
    s1 += k;
    s2 += k2;
    s3 += k2 * k;
    s4 += k2 * k2;
    t0 += shift[k];
    t1 += k * shift[k];
    t2 += k2 * shift[k];
  }
  const coeff = solve3([
    [s0, s1, s2, t0],
    [s1, s2, s3, t1],
    [s2, s3, s4, t2],
  ]) || [0, 0, 0];

  const out = lines.map((p, k) => p + coeff[0] + coeff[1] * k + coeff[2] * k * k);

  // 3. Reihenfolge erzwingen: Linien dürfen sich nicht überholen.
  const minGap = Math.max(2, pitch * 0.55);
  for (let i = 1; i < out.length; i++) {
    if (out[i] < out[i - 1] + minGap) out[i] = out[i - 1] + minGap;
  }
  return out;
}

/** Lineares 3x3-System per Gauß-Elimination; null, wenn singulär. */
function solve3(m) {
  for (let col = 0; col < 3; col++) {
    let pivot = col;
    for (let r = col + 1; r < 3; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    if (Math.abs(m[pivot][col]) < 1e-9) return null;
    [m[col], m[pivot]] = [m[pivot], m[col]];
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const f = m[r][col] / m[col][col];
      for (let c = col; c < 4; c++) m[r][c] -= f * m[col][c];
    }
  }
  return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]];
}

/**
 * Rastermodell für ein Bild.
 * Erwartet, dass das Brett das Bild weitgehend ausfüllt — dafür sorgt der
 * Rahmen im Sucher.
 */
export function findGrid(img) {
  const { width: w, height: h } = img;
  const gray = toGray(img);
  const x = fitAxis(edgeProfile(gray, w, h, 'x'), w);
  const y = fitAxis(edgeProfile(gray, w, h, 'y'), h);
  return {
    x,
    y,
    xs: x.lines,
    ys: y.lines,
    quality: Math.min(x.quality, y.quality),
    ok: Math.min(x.quality, y.quality) >= TUNING.minGridQuality,
  };
}

// --- Schritt 2: Felder abtasten ----------------------------------------------

/**
 * Mittlere Farbe des inneren Bereichs jedes Feldes.
 * @returns {Array} 256 Einträge { r, g, b, h, s, v, spread }
 */
export function sampleCells(img, grid) {
  const { width: w, height: h, data } = img;
  const cells = new Array(SIZE * SIZE);

  for (let row = 0; row < SIZE; row++) {
    for (let col = 0; col < SIZE; col++) {
      const x0 = grid.xs[col];
      const x1 = grid.xs[col + 1];
      const y0 = grid.ys[row];
      const y1 = grid.ys[row + 1];
      const ix = (x1 - x0) * TUNING.inset;
      const iy = (y1 - y0) * TUNING.inset;
      const ax = Math.max(0, Math.round(x0 + ix));
      const bx = Math.min(w - 1, Math.round(x1 - ix));
      const ay = Math.max(0, Math.round(y0 + iy));
      const by = Math.min(h - 1, Math.round(y1 - iy));

      let sr = 0;
      let sg = 0;
      let sb = 0;
      let n = 0;
      // Für die Streuung: Quadratsummen der Helligkeit. Ein gedrucktes Symbol
      // auf hellem Grund streut stark, eine Figur deckt das Feld gleichmäßig.
      let sl = 0;
      let sll = 0;
      // Mitte und Ring getrennt. Das trennt "Scheibe füllt das Feld" von
      // "Zeichen steht in der Feldmitte" — und genau daran scheitert sonst
      // die Suche nach dem Silberroboter, weil der gedruckte Wirbel und ein
      // Feld mit viel Wandschwarz ebenfalls dunkel und grau sind.
      const mx = (x0 + x1) / 2;
      const my = (y0 + y1) / 2;
      const chx = (x1 - x0) * 0.15;
      const chy = (y1 - y0) * 0.15;
      let cl = 0;
      let cn = 0;
      let rl = 0;
      let rn = 0;

      // Kräftig gefärbte Pixel sammeln: Anzahl und Richtung auf dem Farbkreis.
      // Der Farbton wird als Vektorsumme geführt, sonst mitteln sich 350° und
      // 10° zu 180° — also Rot und Rot zu Türkis.
      let satCount = 0;
      let hx = 0;
      let hy = 0;
      let satSum = 0;

      for (let y = ay; y <= by; y++) {
        const inCenterY = Math.abs(y - my) <= chy;
        for (let x = ax; x <= bx; x++) {
          const p = (y * w + x) * 4;
          const r = data[p];
          const g = data[p + 1];
          const b = data[p + 2];
          sr += r;
          sg += g;
          sb += b;
          const l = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
          sl += l;
          sll += l * l;
          n++;
          // Für Mitte/Ring zählt die HSV-Helligkeit (größter Kanal), damit sie
          // mit c.v vergleichbar bleibt.
          const v = Math.max(r, g, b) / 255;
          if (inCenterY && Math.abs(x - mx) <= chx) {
            cl += v;
            cn++;
          } else {
            rl += v;
            rn++;
          }

          const mn = Math.min(r, g, b) / 255;
          const sat = v === 0 ? 0 : (v - mn) / v;
          if (sat >= TUNING.pixelMinSaturation && v >= TUNING.pixelMinValue) {
            const hue = rgbToHsv(r, g, b).h * (Math.PI / 180);
            hx += Math.cos(hue);
            hy += Math.sin(hue);
            satSum += sat;
            satCount++;
          }
        }
      }
      if (!n) n = 1;
      const r = sr / n;
      const g = sg / n;
      const b = sb / n;
      const mean = sl / n;
      const variance = Math.max(0, sll / n - mean * mean);
      cells[row * SIZE + col] = {
        r,
        g,
        b,
        ...rgbToHsv(r, g, b),
        spread: Math.sqrt(variance),
        centerV: cn ? cl / cn : mean,
        ringV: rn ? rl / rn : mean,
        samples: n,
        // Anteil kräftig gefärbter Pixel und deren gemeinsamer Farbton.
        // `coloredHue` ist nur aussagekräftig, wenn `coloredFraction` nennenswert
        // ist — bei drei zufälligen Pixeln sagt eine Richtung nichts.
        coloredFraction: satCount / n,
        coloredHue: satCount ? (((Math.atan2(hy, hx) * 180) / Math.PI) + 360) % 360 : 0,
        coloredSaturation: satCount ? satSum / satCount : 0,
        // Wie einig sich die gefärbten Pixel über den Farbton sind: 1 = alle
        // gleich, 0 = über den ganzen Kreis verteilt (also wohl kein Symbol,
        // sondern Rauschen oder eine Kante).
        hueAgreement: satCount ? Math.hypot(hx, hy) / satCount : 0,
      };
    }
  }
  return cells;
}

// --- Schritt 3: farbige Felder einsammeln ------------------------------------

const CENTER_CELLS = new Set([7 * SIZE + 7, 7 * SIZE + 8, 8 * SIZE + 7, 8 * SIZE + 8]);

/** Der Untergrund des Bretts: der Median über alle Felder ist robust gegen Figuren und Ziele. */
export function backgroundOf(cells) {
  const vs = cells.map((c) => c.v).sort((a, b) => a - b);
  const ss = cells.map((c) => c.s).sort((a, b) => a - b);
  const mid = (arr) => arr[Math.floor(arr.length / 2)];
  return { v: mid(vs), s: mid(ss) };
}

/**
 * Helligkeit des Untergrunds FÜR JEDES FELD EINZELN.
 *
 * Ein einziger Wert fürs ganze Brett reicht nicht: Bei schräg einfallendem
 * Licht ist eine Ecke des Bretts dunkler als der Durchschnitt, und dann sieht
 * jedes Feld dort nach Silberroboter aus. Genommen wird deshalb der Median der
 * Umgebung — der folgt dem Lichtverlauf, lässt sich aber von den fünf Figuren
 * und siebzehn Zielen nicht verschieben.
 */
export function backgroundField(cells, radius = 3) {
  const out = new Float32Array(cells.length);
  const buf = [];
  for (let row = 0; row < SIZE; row++) {
    for (let col = 0; col < SIZE; col++) {
      buf.length = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        const y = row + dy;
        if (y < 0 || y >= SIZE) continue;
        for (let dx = -radius; dx <= radius; dx++) {
          const x = col + dx;
          if (x < 0 || x >= SIZE) continue;
          buf.push(cells[y * SIZE + x].v);
        }
      }
      buf.sort((a, b) => a - b);
      out[row * SIZE + col] = buf[Math.floor(buf.length / 2)];
    }
  }
  return out;
}

/**
 * Welche Felder tragen Farbe — und welche?
 *
 * Es wird NICHT entschieden, ob es ein Roboter oder ein Zielfeld ist. Jedes
 * Fundstück bekommt nur Feld, Farbe und ein Gewicht, wie sicher die Farbe ist.
 *
 * @returns {{ colored: Array, silver: number|null, background: object }}
 */
export function findColored(cells) {
  const background = backgroundOf(cells);
  const local = backgroundField(cells);
  const colored = [];
  const silverCandidates = [];

  for (let cell = 0; cell < cells.length; cell++) {
    if (CENTER_CELLS.has(cell)) continue;
    const c = cells[cell];

    // Genug kräftig gefärbte Pixel, und sind sie sich über den Farbton einig?
    if (c.coloredFraction >= TUNING.minColoredFraction && c.hueAgreement >= 0.55) {
      let bestColor = null;
      let bestDist = Infinity;
      for (const [name, ref] of Object.entries(PALETTE)) {
        const d = hueDistance(c.coloredHue, ref.hue);
        if (d < bestDist && d <= ref.spread) {
          bestDist = d;
          bestColor = name;
        }
      }
      if (bestColor) {
        // Gewicht aus drei Teilen, alle 0..1: Wie genau der Farbton passt, wie
        // viel Fläche er einnimmt, und wie einig sich die Pixel sind.
        const hueFit = 1 - bestDist / PALETTE[bestColor].spread;
        const areaFit = Math.min(1, c.coloredFraction / 0.25);
        colored.push({
          cell,
          color: bestColor,
          weight: Math.max(0.15, 0.3 + 0.7 * hueFit * (0.35 + 0.45 * areaFit + 0.2 * c.hueAgreement)),
          hue: c.coloredHue,
          saturation: c.coloredSaturation,
          fraction: c.coloredFraction,
          agreement: c.hueAgreement,
          value: c.v,
          spread: c.spread,
        });
        continue;
      }
    }

    if (c.s >= TUNING.minSaturation && c.coloredFraction >= TUNING.minColoredFraction) continue;

    // Graues, dunkleres Feld: Kandidat für den Silberroboter.
    //
    // Entscheidend ist, dass BEIDES dunkel ist, Mitte und Ring. Eine Figur
    // bedeckt das Feld; ein gedruckter Wirbel ist nur in der Mitte dunkel, ein
    // Feld mit Wandschwarz nur am Rand. Deshalb zählt der hellere der beiden
    // Werte — ist selbst der dunkel, liegt dort etwas Flächiges.
    const bright = Math.max(c.centerV, c.ringV);
    if (
      c.s <= TUNING.silverMaxSaturation &&
      bright <= local[cell] - TUNING.silverDarkerBy &&
      bright >= local[cell] * TUNING.silverMinRelativeValue
    ) {
      silverCandidates.push({
        cell,
        score: local[cell] - bright - TUNING.silverSpreadPenalty * c.spread,
        darker: local[cell] - bright,
        spread: c.spread,
      });
    }
  }

  silverCandidates.sort((a, b) => b.score - a.score);
  const silverPick = silverCandidates[0];
  const silverRunnerUp = silverCandidates[1];

  // Nicht verwerfen, sondern bewerten. Ein schwacher Fund ist immer noch die
  // beste verfügbare Auskunft — und die Oberfläche fragt ohnehin nach, solange
  // er nicht als sicher gilt. Ganz verschweigen würde dem Benutzer nur die
  // Gelegenheit nehmen, das eine Feld anzutippen.
  // Entscheidend ist der ABSTAND zum zweitbesten Feld, nicht die Punktzahl.
  //
  // Gemessen an gestörten Aufnahmen: Falsche Treffer erreichen durchaus hohe
  // Punktzahlen — ein zufällig dunkles Feld kann dunkler sein als die Figur.
  // Was sie nie erreichen, ist ein klarer Vorsprung: Wo die Figur steht, ist
  // sie konkurrenzlos; wo nur Schatten liegt, gibt es immer ein ähnlich
  // dunkles Feld daneben.
  const silverConfident =
    !!silverPick &&
    silverPick.score >= TUNING.silverMinConfidentScore &&
    (!silverRunnerUp || silverPick.score - silverRunnerUp.score >= TUNING.silverMinMargin);

  // Überstrahlte Flächen: Dort ist nichts mehr zu holen — weder Figur noch
  // Aufdruck. Besser, der Benutzer dreht das Handy ein paar Grad, als dass
  // geraten wird.
  let blownOut = 0;
  for (const c of cells) if (c.v >= 0.985) blownOut++;

  return {
    colored,
    silver: silverPick && silverPick.score >= TUNING.silverMinScore ? silverPick.cell : null,
    silverScore: silverPick ? silverPick.score : 0,
    silverConfident,
    silverCandidates,
    blownOut,
    background,
  };
}

// --- Alles zusammen ----------------------------------------------------------

/**
 * Wertet ein Bild aus, bis zu den Beobachtungen, die der Abgleich braucht.
 * Die Zuordnung "welches Brett ist das" passiert in fingerprint.js — diese
 * Datei weiß nichts über die 384 Anordnungen.
 */
export function analyzeFrame(img) {
  const grid = findGrid(img);
  const cells = sampleCells(img, grid);
  const found = findColored(cells);
  return { grid, cells, ...found };
}

// Gemeinsame Zeichenbausteine für Spielbrett und Scan-Seite.
//
// Herausgezogen aus app.js, damit die Scan-Seite dieselben Symbole malt wie
// das Spiel — ein Sechseck soll auf beiden Seiten gleich aussehen, sonst
// erkennt man die Stellung nicht wieder.

/** Zeichnet ein Bild seitenverhältnisrichtig, zentriert, in ein Quadrat der Kantenlänge `size`. */
export function drawFitted(g, im, cx, cy, size) {
  const s = Math.min(size / im.width, size / im.height);
  const w = im.width * s;
  const h = im.height * s;
  g.drawImage(im, cx - w / 2, cy - h / 2, w, h);
}

export function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

export function drawSymbol(g, kind, cx, cy, r, color) {
  g.save();
  g.translate(cx, cy);
  g.fillStyle = color;
  g.strokeStyle = color;
  g.lineWidth = Math.max(1.2, r * 0.22);
  g.lineJoin = 'round';

  // Die vier Symbole des Originals: Kreis, Dreieck, Quadrat, Sechseck.
  const polygon = (sides, rotation, radius) => {
    g.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = rotation + (i * 2 * Math.PI) / sides;
      g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * radius, Math.sin(a) * radius);
    }
    g.closePath();
    g.fill();
  };

  if (kind === 'circle') {
    g.beginPath();
    g.arc(0, 0, r * 0.92, 0, Math.PI * 2);
    g.fill();
  } else if (kind === 'triangle') {
    // etwas nach unten versetzt, damit das Dreieck optisch mittig sitzt
    g.translate(0, r * 0.1);
    polygon(3, -Math.PI / 2, r * 1.12);
  } else if (kind === 'square') {
    const s = r * 0.82;
    g.fillRect(-s, -s, s * 2, s * 2);
  } else if (kind === 'hexagon') {
    polygon(6, -Math.PI / 2, r * 1.0);
  } else if (kind === 'vortex') {
    g.lineWidth = Math.max(1.4, r * 0.2);
    g.lineCap = 'round';
    const arms = ['#e5484d', '#30a46c', '#3b9bff', '#ffb224'];
    for (let k = 0; k < 4; k++) {
      g.strokeStyle = color === null ? arms[k] : color;
      g.beginPath();
      for (let t = 0; t <= 22; t++) {
        const a = (k * Math.PI) / 2 + (t / 22) * 2.1;
        const rad = (t / 22) * r;
        g[t ? 'lineTo' : 'moveTo'](Math.cos(a) * rad, Math.sin(a) * rad);
      }
      g.stroke();
    }
  }
  g.restore();
}

// --- GenAI Innovation Lab -----------------------------------------------------
// Das Mittelstück ist reine Dekoration: Roboter können es nie betreten, es
// steht in keinen Spieldaten. Was hier liegt, ist für die Regeln folgenlos.
//
// Danske-Bank-Navy ist exakt aus der offiziellen Logodatei ausgelesen. Die
// Marke selbst — Rahmen mit dunklem und hellem Block — ist nach einer Aufnahme
// des Roll-ups nachgebaut; die Farbwerte des Fotos sind durch die Beleuchtung
// verfälscht und deshalb nicht übernommen.
export const DANSKE_NAVY = '#003754';
export const LAB_INK = '#ffffff';
export const LAB_LIGHT = '#efece4';
export const LAB_DARK = '#1c1b26';
export const LAB_FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export function drawGenAILab(g, x, y, size, radius) {
  g.save();
  g.fillStyle = DANSKE_NAVY;
  roundRect(g, x, y, size, size, radius);
  g.fill();

  const W = size * 0.8;
  const left = x + (size - W) / 2;

  // "Innovation Lab" ist die längste Zeile und bestimmt die Breite der Wortmarke.
  g.font = `700 100px ${LAB_FONT}`;
  const s2 = (100 * W) / g.measureText('Innovation Lab').width;
  const s1 = s2 * 1.06;

  const barW = W * 0.7;
  const barH = barW / 3.8;
  const gapBar = s2 * 0.42;
  const gapText = s2 * 0.26;
  // Die letzte Zeile endet optisch rund 0,82 Schriftgrößen unter ihrer
  // Oberkante — ohne diese Korrektur säße die Wortmarke sichtbar zu hoch.
  const total = barH + gapBar + s1 + gapText + s2 * 0.82;
  let top = y + (size - total) / 2;

  const stroke = Math.max(1, barH * 0.1);
  g.fillStyle = LAB_DARK;
  g.fillRect(left, top, barW * 0.62, barH);
  g.fillStyle = LAB_LIGHT;
  g.fillRect(left + barW * 0.62, top, barW * 0.38, barH);
  g.strokeStyle = LAB_INK;
  g.lineWidth = stroke;
  g.strokeRect(left + stroke / 2, top + stroke / 2, barW - stroke, barH - stroke);

  g.fillStyle = LAB_INK;
  g.textBaseline = 'alphabetic';
  top += barH + gapBar;
  g.font = `400 ${s1}px ${LAB_FONT}`;
  g.fillText('GenAI', left, top + s1 * 0.76);
  top += s1 + gapText;
  g.font = `700 ${s2}px ${LAB_FONT}`;
  g.fillText('Innovation Lab', left, top + s2 * 0.76);
  g.restore();
}

/**
 * Zeichnet eine Schräge (Ablenker) in ein Feld.
 *
 * Bewusst als Balken mit dunkler Kante und nicht als dünner Strich: Eine
 * Schräge ist ein Hindernis, kein Hinweis, und soll sich auf den ersten Blick
 * von einer Wand unterscheiden lassen — Wände sitzen AUF den Feldkanten,
 * Schrägen quer IM Feld.
 *
 * @param orient "/" oder "\"
 */
export function drawDiagonal(g, orient, x, y, u, color) {
  const pad = u * 0.1;
  const a = orient === '/' ? [x + pad, y + u - pad] : [x + pad, y + pad];
  const b = orient === '/' ? [x + u - pad, y + pad] : [x + u - pad, y + u - pad];

  g.save();
  g.lineCap = 'round';

  g.strokeStyle = 'rgba(0,0,0,0.55)';
  g.lineWidth = Math.max(3, u * 0.24);
  g.beginPath();
  g.moveTo(a[0], a[1]);
  g.lineTo(b[0], b[1]);
  g.stroke();

  g.strokeStyle = color;
  g.lineWidth = Math.max(2, u * 0.17);
  g.beginPath();
  g.moveTo(a[0], a[1]);
  g.lineTo(b[0], b[1]);
  g.stroke();

  // Glanzkante: lässt den Balken erhaben wirken statt aufgemalt.
  g.strokeStyle = 'rgba(255,255,255,0.4)';
  g.lineWidth = Math.max(1, u * 0.05);
  g.beginPath();
  g.moveTo(a[0], a[1] - u * 0.04);
  g.lineTo(b[0], b[1] - u * 0.04);
  g.stroke();
  g.restore();
}

// --- Anzeigetafel in der Brettmitte ---------------------------------------------
//
// Das Mittelstück ist das einzige Stück Brett, auf dem nie ein Roboter steht —
// der richtige Ort für das, was gerade zählt: bestes Gebot, wer vorführt, wer
// gewonnen hat. Auf dem Handy ist es nur rund 45 Pixel groß; deshalb fällt die
// kleine Überschrift dort weg, und alles andere wird so groß wie möglich.

const TAFEL = {
  neutral: { bg: '#121927', edge: 'rgba(255,255,255,0.10)', label: '#8f9bb3', big: '#ffffff', small: '#c6cfdf', trophy: '#f2b632' },
  win: { bg: '#14713f', edge: '#5fe39a', label: '#c8f5da', big: '#ffffff', small: '#e3fbea', trophy: '#ffd34d' },
};

// Anteile an der Tafelhöhe, bevor die Breite den Text begrenzt.
const ZEILE = { label: 0.15, icon: 0.34, big: 0.34, small: 0.17 };

/** Pokal, Mittelpunkt (cx, cy), Höhe s. */
function drawTrophy(g, cx, cy, s, color) {
  g.save();
  g.translate(cx, cy);
  g.scale(s, s);
  g.fillStyle = color;
  g.strokeStyle = color;
  g.lineWidth = 0.07;
  // Henkel
  g.beginPath();
  g.arc(-0.29, -0.22, 0.13, Math.PI * 0.5, Math.PI * 1.5);
  g.moveTo(0.29, -0.35);
  g.arc(0.29, -0.22, 0.13, -Math.PI * 0.5, Math.PI * 0.5);
  g.stroke();
  // Schale
  g.beginPath();
  g.moveTo(-0.33, -0.42);
  g.lineTo(0.33, -0.42);
  g.quadraticCurveTo(0.31, 0.08, 0, 0.1);
  g.quadraticCurveTo(-0.31, 0.08, -0.33, -0.42);
  g.fill();
  // Stiel und Sockel
  g.fillRect(-0.05, 0.08, 0.1, 0.17);
  roundRect(g, -0.21, 0.24, 0.42, 0.14, 0.04);
  g.fill();
  g.restore();
}

/**
 * Zeichnet die Tafel. `lines` ist eine Liste aus { role, text } mit role
 * label | icon | big | small; `tone` ist 'neutral' oder 'win'.
 *
 * Für die kleine Tafel (Handy) kann eine Zeile `short` mitbringen — einen
 * kürzeren Text, der dort lesbar groß wird — oder mit `wide: true` ganz
 * wegfallen. Die Überschrift (label) fällt dort immer weg.
 */
export function drawCenterPanel(g, x, y, size, { lines, tone = 'neutral' }, font = LAB_FONT) {
  const c = TAFEL[tone] || TAFEL.neutral;
  const compact = size < 72;
  const shown = lines
    .filter((l) => !(compact && (l.role === 'label' || l.wide)))
    .map((l) => (compact && l.short ? { ...l, text: l.short } : l))
    .filter((l) => l.text || l.role === 'icon');
  if (!shown.length) return;

  g.save();
  const r = size * 0.1;
  roundRect(g, x, y, size, size, r);
  g.fillStyle = c.bg;
  g.fill();
  if (tone === 'win') {
    const pulse = 0.5 + 0.5 * Math.sin(Date.now() / 320);
    g.globalAlpha = 0.45 + 0.55 * pulse;
  }
  g.strokeStyle = c.edge;
  g.lineWidth = Math.max(1, size * (tone === 'win' ? 0.045 : 0.02));
  roundRect(g, x + g.lineWidth / 2, y + g.lineWidth / 2, size - g.lineWidth, size - g.lineWidth, r);
  g.stroke();
  g.globalAlpha = 1;

  // Höhen verteilen: Gewichte auf 86 % der Tafel hochrechnen, dann jede Zeile
  // so weit verkleinern, dass sie in die Breite passt. Die Überschrift wächst
  // dabei nicht mit und bleibt immer deutlich kleiner als der Haupttext.
  const maxW = size * 0.86;
  const sum = shown.reduce((a, l) => a + ZEILE[l.role], 0);
  const scale = Math.min(1.6, 0.86 / sum);
  const weight = { label: 650, big: 800, small: 600 };
  const fit = (role, text, h) => {
    g.font = `${weight[role]} 100px ${font}`;
    const w = g.measureText(text).width || 1;
    return Math.min(h * 0.86, (100 * maxW) / w);
  };
  const rows = shown.map((l) => {
    if (l.role === 'icon') {
      const h = ZEILE.icon * scale * size;
      return { ...l, h, fs: h };
    }
    // Die kleine Überschrift in Großbuchstaben — wirkt in dieser Größe ruhiger.
    if (l.role === 'label') l = { ...l, text: l.text.toUpperCase() };
    const h = ZEILE[l.role] * (l.role === 'label' ? 1 : scale) * size;
    return { ...l, fs: fit(l.role, l.text, h) };
  });
  const big = rows.find((l) => l.role === 'big');
  for (const l of rows) {
    if (l.role === 'label' && big) l.fs = Math.min(l.fs, big.fs * 0.55);
    if (l.role !== 'icon') l.h = l.fs / 0.86;
  }
  const total = rows.reduce((a, l) => a + l.h, 0);
  let top = y + (size - total) / 2;

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const l of rows) {
    const cy = top + l.h / 2;
    if (l.role === 'icon') {
      drawTrophy(g, x + size / 2, cy + l.h * 0.02, l.h * 0.92, c.trophy);
    } else {
      g.font = `${weight[l.role]} ${l.fs}px ${font}`;
      g.fillStyle = c[l.role];
      g.fillText(l.text, x + size / 2, cy + l.fs * 0.04);
    }
    top += l.h;
  }
  g.restore();
}

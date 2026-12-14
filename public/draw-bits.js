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

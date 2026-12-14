// Aus einer Aufnahme ein Design machen.
//
// Der naheliegende Weg wäre, das entzerrte Foto einfach als Untergrund zu
// nehmen. Das geht schief: Auf dem Foto stehen Wände, Ziele und Figuren an
// IHREN Stellen — das Spiel würfelt die Plättchen aber jede Runde neu. Ein
// Foto als Untergrund hieße also: falsche Wände, falsche Ziele, doppelt
// gezeichnet.
//
// Deshalb wird das Foto zerlegt statt abgelichtet:
//
//   - Untergrund  aus leeren Feldern (keine Wand, kein Ziel, keine Figur)
//                 zu einer Fläche gekachelt — passt damit zu JEDER Auslage.
//   - Zeichen     jedes der sechzehn Ziele einzeln freigestellt, dazu der
//                 Wirbel. Im Spiel erscheinen sie dort, wo sie hingehören.
//   - Figuren     aus den fünf erkannten Feldern freigestellt.
//   - Farben      gemessen statt geraten.
//
// Freigestellt wird über den Abstand zum Feldrand: Der Rand eines Zielfeldes
// ist die nackte Kachel, die Mitte das Zeichen. Was der Kachel gleicht, wird
// durchsichtig. Das trägt auch beim schwarzen Roboter, bei dem jede
// Unterscheidung über Sättigung versagt.

import { SIZE } from './vision.js';

/** Kantenlänge eines Feldes in der entzerrten Aufnahme. */
export const CELL = 56;

const colOf = (cell) => cell % SIZE;
const rowOf = (cell) => Math.floor(cell / SIZE);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hex = (r, g, b) => '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');

const canvasOf = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};

/**
 * Die Aufnahme aufs gleichmäßige Raster ziehen.
 *
 * Die Rastersuche liefert siebzehn Linien je Achse — die liegen beim echten
 * Foto nicht gleichmäßig, weil die Kamera schräg stand. Jedes Feld wird
 * einzeln auf seine Sollgröße gezogen; danach sitzt Feld (r,c) genau auf
 * (c·cell, r·cell), und alles Weitere kann mit festen Kästchen rechnen.
 */
export function rectify(source, grid, cell = CELL) {
  const out = canvasOf(SIZE * cell, SIZE * cell);
  const g = out.getContext('2d');
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      const x0 = grid.xs[c];
      const y0 = grid.ys[r];
      const w = Math.max(1, grid.xs[c + 1] - x0);
      const h = Math.max(1, grid.ys[r + 1] - y0);
      g.drawImage(source, x0, y0, w, h, c * cell, r * cell, cell, cell);
    }
  }
  return out;
}

/** Bildpunkte eines Feldes aus der entzerrten Aufnahme. */
function cellPixels(data, idx, px) {
  const x0 = colOf(idx) * px;
  const y0 = rowOf(idx) * px;
  const out = new Uint8ClampedArray(px * px * 4);
  for (let y = 0; y < px; y++) {
    const src = ((y0 + y) * data.width + x0) * 4;
    out.set(data.data.subarray(src, src + px * 4), y * px * 4);
  }
  return out;
}

const median = (arr) => {
  if (!arr.length) return 0;
  const s = Float64Array.from(arr).sort();
  return s[s.length >> 1];
};

/** Mittlere Farbe des äußeren Rings eines Feldes — das ist die nackte Kachel. */
function ringColor(pix, px, band = 0.16) {
  const b = Math.max(1, Math.round(px * band));
  const rs = [];
  const gs = [];
  const bs = [];
  for (let y = 0; y < px; y++) {
    for (let x = 0; x < px; x++) {
      if (x >= b && x < px - b && y >= b && y < px - b) continue;
      const i = (y * px + x) * 4;
      rs.push(pix[i]);
      gs.push(pix[i + 1]);
      bs.push(pix[i + 2]);
    }
  }
  return { r: median(rs), g: median(gs), b: median(bs) };
}

/** Mittlere Farbe der inneren Fläche eines Feldes. */
function coreColor(pix, px, inset = 0.3) {
  const a = Math.round(px * inset);
  const rs = [];
  const gs = [];
  const bs = [];
  for (let y = a; y < px - a; y++) {
    for (let x = a; x < px - a; x++) {
      const i = (y * px + x) * 4;
      rs.push(pix[i]);
      gs.push(pix[i + 1]);
      bs.push(pix[i + 2]);
    }
  }
  return { r: median(rs), g: median(gs), b: median(bs) };
}

/** Den inneren Teil eines Feldes herausschneiden. */
function inner(pix, px, inset) {
  const a = Math.round(px * inset);
  const n = px - 2 * a;
  const out = new Uint8ClampedArray(n * n * 4);
  for (let y = 0; y < n; y++) {
    const src = ((y + a) * px + a) * 4;
    out.set(pix.subarray(src, src + n * 4), y * n * 4);
  }
  return { pix: out, px: n };
}

/**
 * Farbe des Aufdrucks: Mittel über die kräftigsten Bildpunkte des Feldes.
 *
 * Der Mittelwert über die Feldmitte taugt dafür nicht. Ein Zeichen füllt das
 * Feld nicht aus — gemessen wird dann zu zwei Dritteln die Kachel, und heraus
 * kommt ein blasses Beige, das mit der Farbe des Bretts nichts mehr zu tun
 * hat. Am echten Foto lag Grün so bei 49 Grad statt bei 78.
 */
function printColor(cellPix, cellPx, { inset = 0.16, share = 0.08 } = {}) {
  const cut = inner(cellPix, cellPx, inset);
  const pix = cut.pix;
  const n = cut.px * cut.px;
  const idx = new Array(n);
  const score = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const r = pix[i * 4];
    const g = pix[i * 4 + 1];
    const b = pix[i * 4 + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    // Helligkeit mitgewichten: In einer Fuge ist der Farbstich groß und das
    // Bild dunkel — das wäre sonst der "kräftigste" Punkt des Feldes.
    score[i] = max === 0 ? 0 : ((max - min) / max) * (max / 255);
    idx[i] = i;
  }
  idx.sort((a, b) => score[b] - score[a]);
  const take = Math.max(1, Math.round(n * share));
  let r = 0;
  let g = 0;
  let b = 0;
  for (let k = 0; k < take; k++) {
    const i = idx[k];
    r += pix[i * 4];
    g += pix[i * 4 + 1];
    b += pix[i * 4 + 2];
  }
  return { r: r / take, g: g / take, b: b / take };
}

/**
 * Farbton behalten, Sättigung anheben.
 *
 * Gemessen wird am Foto, und ein Foto ist blasser als der Eindruck, den das
 * Brett macht: Papier, Streulicht, Weißabgleich. Die Farbe wird in der
 * Oberfläche aber auch als dünner Schleier unter dem Zielfeld benutzt — mit
 * dem Messwert direkt wäre dort nichts zu sehen. Der Farbton bleibt, wie er
 * gemessen wurde; nur die Sättigung bekommt einen Boden.
 */
function vivid({ r, g, b }, minS = 0.55) {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const d = max - min;
  if (!d || max === 0) return { r, g, b };
  const s = d / max;
  if (s >= minS) return { r, g, b };
  const v = Math.max(max, 0.55);
  const f = (c) => (c / 255 - min) / d; // 0..1 je Kanal, Farbton bleibt
  return { r: 255 * v * (1 - minS + minS * f(r)), g: 255 * v * (1 - minS + minS * f(g)), b: 255 * v * (1 - minS + minS * f(b)) };
}

/**
 * Ein Feld freistellen: Was der Kachel gleicht, wird durchsichtig.
 *
 * Gearbeitet wird auf dem INNEREN Teil des Feldes. Der Rand eines Feldes ist
 * auf dem echten Brett keine Kachelfläche, sondern Fuge, Schatten und
 * womöglich eine Wand — alles dunkel, alles weit weg von der Kachelfarbe. Wer
 * das ganze Feld freistellt, behält genau diesen Rahmen und stellt gar nichts
 * frei. Das war der erste Versuch, und die Zeichen kamen als volle Kästchen
 * heraus.
 *
 * Zwei Schwellen statt einer, damit die Kante nicht ausfranst — dazwischen
 * wird die Deckkraft weich übergeblendet.
 */
function cutout(cellPix, cellPx, { near = 34, far = 74, trim = true, inset = 0.16 } = {}) {
  const cut = inner(cellPix, cellPx, inset);
  const pix = cut.pix;
  const px = cut.px;
  const bg = ringColor(pix, px, 0.12);
  const out = new Uint8ClampedArray(pix);
  let minX = px;
  let minY = px;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < px; y++) {
    for (let x = 0; x < px; x++) {
      const i = (y * px + x) * 4;
      const d = Math.hypot(pix[i] - bg.r, pix[i + 1] - bg.g, pix[i + 2] - bg.b);
      const a = d <= near ? 0 : d >= far ? 1 : (d - near) / (far - near);
      out[i + 3] = Math.round(a * 255);
      if (a > 0.5) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < 0) return null; // nichts gefunden, was sich von der Kachel abhebt
  const c = canvasOf(px, px);
  c.getContext('2d').putImageData(new ImageData(out, px, px), 0, 0);
  if (!trim) return c;

  // Auf das Gefundene beschneiden, mit etwas Luft: Sonst sitzt ein Zeichen,
  // das im Foto nicht ganz mittig stand, im Spiel auch schief.
  const pad = Math.round(px * 0.04);
  const x0 = Math.max(0, minX - pad);
  const y0 = Math.max(0, minY - pad);
  const w = Math.min(px, maxX + pad + 1) - x0;
  const h = Math.min(px, maxY + pad + 1) - y0;
  const t = canvasOf(w, h);
  t.getContext('2d').drawImage(c, x0, y0, w, h, 0, 0, w, h);
  return t;
}

/**
 * Felder, die sich als Kachel eignen: keine Wand, kein Ziel, keine Figur,
 * nicht am Rand und nicht im Mittelstück.
 *
 * Am Rand liegt die Außenwand, im Mittelstück das Logo — beides gehört nicht
 * in eine Fläche, die später überall auftaucht.
 */
export function plainCells(result) {
  const taken = new Set();
  for (const t of result.board.targets) taken.add(t.cell);
  for (const cell of Object.values(result.robots || {})) if (cell !== null && cell !== undefined) taken.add(cell);
  for (const c of result.frame.colored) taken.add(c.cell);

  const walls = result.board.walls;
  const out = [];
  for (let r = 1; r < SIZE - 1; r++) {
    for (let c = 1; c < SIZE - 1; c++) {
      const cell = r * SIZE + c;
      if (taken.has(cell)) continue;
      if (r >= 6 && r <= 9 && c >= 6 && c <= 9) continue;
      // Auch die Nachbarn müssen frei sein: Eine Wand liegt auf der Grenze und
      // ragt ins Feld daneben hinein.
      let wall = false;
      for (const n of [cell, cell - 1, cell + 1, cell - SIZE, cell + SIZE]) if (walls[n]) wall = true;
      if (wall) continue;
      out.push(cell);
    }
  }
  return out;
}

/**
 * Aus den leeren Feldern eine Fläche kacheln.
 *
 * Gewählt werden die Felder, deren Helligkeit dem Mittelwert am nächsten
 * kommt: Wer die hellste Kachel erwischt, bekommt einen Untergrund, der im
 * Spiel überbelichtet aussieht. Gespiegelt wird nach Lage, damit die
 * Schraffur nicht in Reihen durchläuft.
 */
export function buildBoard(rect, cells, px = CELL, count = 6) {
  const data = rect.getContext('2d').getImageData(0, 0, rect.width, rect.height);
  const scored = cells.map((cell) => {
    const pix = cellPixels(data, cell, px);
    const core = coreColor(pix, px);
    return { cell, core, v: (core.r + core.g + core.b) / 3 };
  });
  if (!scored.length) return null;
  const mid = median(scored.map((s) => s.v));
  const base = hex(
    median(scored.map((s) => s.core.r)),
    median(scored.map((s) => s.core.g)),
    median(scored.map((s) => s.core.b))
  );
  scored.sort((a, b) => Math.abs(a.v - mid) - Math.abs(b.v - mid));
  const pick = scored.slice(0, Math.min(count, scored.length)).map((s) => s.cell);

  const out = canvasOf(SIZE * px, SIZE * px);
  const g = out.getContext('2d');
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      const src = pick[(r * 5 + c * 3 + ((r * c) % 3)) % pick.length];
      const sx = colOf(src) * px;
      const sy = rowOf(src) * px;
      g.save();
      g.translate((c + 0.5) * px, (r + 0.5) * px);
      g.scale((r + c) % 2 ? -1 : 1, r % 3 === 1 ? -1 : 1);
      g.drawImage(rect, sx, sy, px, px, -px / 2, -px / 2, px, px);
      g.restore();
    }
  }
  return { canvas: out, tiles: pick, base };
}

/** Das Mittelstück als eigenes Bild — zwei mal zwei Felder. */
export function buildCenter(rect, px = CELL) {
  const out = canvasOf(2 * px, 2 * px);
  out.getContext('2d').drawImage(rect, 7 * px, 7 * px, 2 * px, 2 * px, 0, 0, 2 * px, 2 * px);
  return out;
}

/**
 * Zeichen und Figuren freistellen.
 *
 * Die Zeichen kommen je Farbe einzeln: Auf dem echten Brett ist derselbe Mond
 * in vier Farben gedruckt, und wer ihn einmal abnimmt und einfärbt, verliert
 * genau das, was das Brett ausmacht.
 */
export function buildSprites(rect, result, px = CELL) {
  const data = rect.getContext('2d').getImageData(0, 0, rect.width, rect.height);
  const symbols = {};
  const best = {};

  for (const t of result.board.targets) {
    const pix = cellPixels(data, t.cell, px);
    const cut = cutout(pix, px);
    if (!cut) continue;
    const name = t.vortex ? 'vortex' : t.symbol;
    const color = t.vortex ? 'plain' : t.color;
    (symbols[name] ||= {})[color] = cut;
    if (!t.vortex) {
      // Jede Farbe kommt vier Mal vor. Genommen wird die kräftigste Messung,
      // nicht die letzte: Auf dem Foto ist ein Zeichen schon mal fast weiß
      // ausgebrannt, und dann stimmt zwar die Farbe des Feldes, aber nicht
      // mehr die Farbe, die das Brett meint.
      const c = printColor(pix, px);
      const max = Math.max(c.r, c.g, c.b);
      const sat = max === 0 ? 0 : (max - Math.min(c.r, c.g, c.b)) / max;
      if (!best[t.color] || sat > best[t.color].sat) best[t.color] = { sat, c };
    }
  }

  const robots = {};
  for (const [color, cell] of Object.entries(result.robots || {})) {
    if (cell === null || cell === undefined) continue;
    const pix = cellPixels(data, cell, px);
    // Figuren heben sich stärker ab als Aufdrucke — und sie stehen oft auf
    // einem bedruckten Feld. Großzügiger schneiden, sonst bleibt der Aufdruck
    // als Hof um die Figur stehen.
    const cut = cutout(pix, px, { near: 48, far: 96, inset: 0.1 });
    if (cut) robots[color] = cut;
  }

  const colors = {};
  for (const [color, { c }] of Object.entries(best)) {
    const v = vivid(c);
    colors[color] = hex(v.r, v.g, v.b);
  }

  return { symbols, robots, colors };
}

/** Einzelmessung je Zielfeld — zum Nachsehen, nicht fürs Spiel. */
export function targetColors(rect, result, px = CELL) {
  const data = rect.getContext('2d').getImageData(0, 0, rect.width, rect.height);
  return result.board.targets
    .filter((t) => !t.vortex)
    .map((t) => {
      const c = printColor(cellPixels(data, t.cell, px), px);
      return { cell: t.cell, color: t.color, symbol: t.symbol, hex: hex(c.r, c.g, c.b) };
    });
}

/** Farbe der Wände aus dem Foto schätzen: dunkelster Streifen auf einer Grenze. */
function wallColor(rect, result, px) {
  const walls = result.board.walls;
  const g = rect.getContext('2d');
  const vals = [];
  for (let cell = 0; cell < SIZE * SIZE; cell++) {
    const w = walls[cell];
    if (!w) continue;
    const x = colOf(cell) * px;
    const y = rowOf(cell) * px;
    // Nur die Nordkante ansehen, die reicht als Stichprobe — und nur im
    // Inneren: Die oberste Reihe trägt den Brettrand, nicht eine Wand.
    if (!(w & 1) || rowOf(cell) === 0) continue;
    const d = g.getImageData(x + px * 0.25, Math.max(0, y - 2), Math.round(px * 0.5), 4);
    let r = 0;
    let gg = 0;
    let b = 0;
    const n = d.data.length / 4;
    for (let i = 0; i < d.data.length; i += 4) {
      r += d.data[i];
      gg += d.data[i + 1];
      b += d.data[i + 2];
    }
    vals.push({ v: (r + gg + b) / (3 * n), c: hex(r / n, gg / n, b / n) });
  }
  if (!vals.length) return null;
  vals.sort((a, b) => a.v - b.v);
  return vals[Math.floor(vals.length * 0.25)].c;
}

/**
 * Alles zusammen: ein Design, fertig zum Speichern.
 *
 * @param source Die Aufnahme, auf der das Raster gemessen wurde.
 * @param result Ergebnis von recognize().
 * @returns {{name:string, palette:object, assets:object, files:Object<string,string>}}
 */
export function buildTheme(source, result, { name = 'Mein Brett', px = CELL } = {}) {
  const rect = rectify(source, result.frame.grid, px);
  const plains = plainCells(result);
  const board = buildBoard(rect, plains, px);
  const { symbols, robots, colors } = buildSprites(rect, result, px);
  const center = buildCenter(rect, px);

  const files = {};
  const assets = { symbols: {}, robots: {} };

  if (board) {
    files['board.png'] = board.canvas.toDataURL('image/png');
    assets.board = 'board.png';
  }
  files['center.png'] = center.toDataURL('image/png');
  assets.center = 'center.png';

  for (const [symbol, byColor] of Object.entries(symbols)) {
    for (const [color, c] of Object.entries(byColor)) {
      const file = `symbol-${symbol}-${color}.png`;
      files[file] = c.toDataURL('image/png');
      (assets.symbols[symbol] ||= {})[color] = file;
    }
  }
  for (const [color, c] of Object.entries(robots)) {
    const file = `robot-${color}.png`;
    files[file] = c.toDataURL('image/png');
    assets.robots[color] = file;
  }

  const bg = board ? board.base : null;
  const wall = wallColor(rect, result, px);
  const palette = { target: { ...colors } };
  if (bg) palette.bg = bg;
  if (wall) palette.wall = wall;

  return { name, palette, assets, files, rect, tiles: board?.tiles || [] };
}

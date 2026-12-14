// Plastische Darstellung des Bretts.
//
// Die Mauern sind hier keine Striche mehr, sondern Körper: eine Deckfläche,
// zwei sichtbare Seitenflächen und ein Schlagschatten. Dafür reicht eine
// Schrägprojektion — jede Höhe wird als Versatz nach links oben gezeichnet.
// Der Blick kommt damit von rechts unten, das Licht von links oben; man sieht
// von jeder Mauer die Südseite und die Ostseite.
//
// Wichtig ist, was sich dabei NICHT ändert: Der Fuß jeder Mauer steht weiter
// exakt auf der Feldgrenze, auf der die Spieldaten sie führen. Verschoben wird
// nur, was Höhe hat. Eine Mauer, die der Server nicht kennt, kann so nicht
// entstehen — das ist derselbe Grundsatz wie beim Rest der Grafik, nur diesmal
// mit Tiefe.
//
// Der Mauerzug wird in Stücke zerlegt, bevor irgendetwas gezeichnet wird:
//
//   Pfosten      ein Quadrat auf jedem Rasterpunkt, an dem eine Mauer hängt
//   Mauerstück   der Abschnitt zwischen zwei Pfosten
//
// Das klingt umständlich, löst aber das eigentliche Problem: An einer Ecke
// stoßen zwei Mauern aneinander, und jede hätte dort eine Seitenfläche, die in
// Wirklichkeit im Inneren der anderen steckt. Zeichnet man beide Mauern als
// ganze Quader, malt je nach Reihenfolge eine dieser inneren Flächen über eine
// äußere — an jeder Ecke ein falsch gefärbter Zwickel, und keine Reihenfolge
// macht beide Eckformen richtig. Mit Stücken lässt sich für jede Fläche
// einfach nachsehen, ob daneben schon etwas steht. Gezeichnet werden nur
// Flächen, die wirklich außen liegen.

const N = 16;

/** Vorgaben; jeder Wert lässt sich im Manifest unter options.relief ändern. */
const DEFAULTS = {
  height: 0.2, // Mauerhöhe als Versatz nach oben, in Feldern
  skew: 0.07, // Versatz nach links, in Feldern
  thickness: 0.14, // Mauerstärke, in Feldern
  shadow: 0.8, // Schattenlänge als Vielfaches der Mauerhöhe
  tiles: true, // Boden als einzelne gefaste Platten zeichnen
  gap: 0.04, // Fugenbreite zwischen den Platten, in Feldern
  joints: true, // Stoßfugen auf den Mauern
  robotHeight: 0.1, // Höhe der Spielsteine, in Feldern
};

/**
 * Ist dieses Design plastisch? Liefert die aufgelösten Maße oder null.
 * @param options  options aus dem Manifest
 */
export function reliefSettings(options) {
  const r = options?.relief;
  if (!r) return null;
  const given = typeof r === 'object' ? r : {};
  const out = { ...DEFAULTS };
  for (const key of Object.keys(DEFAULTS)) {
    const v = given[key];
    if (typeof DEFAULTS[key] === 'boolean') {
      if (typeof v === 'boolean') out[key] = v;
    } else if (Number.isFinite(v) && v >= 0 && v <= 1.5) {
      out[key] = v;
    }
  }
  return out;
}

/** Farbe aufhellen (f > 0) oder abdunkeln (f < 0). Nur #rrggbb, sonst unverändert. */
function shade(hex, f) {
  if (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  const n = parseInt(hex.slice(1), 16);
  const mix = (v) => Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f));
  return `rgb(${mix((n >> 16) & 255)},${mix((n >> 8) & 255)},${mix(n & 255)})`;
}

/**
 * Mauerfarben auflösen.
 *
 * Ein Design, das nur "wall" kennt, bekommt die drei Flächen daraus
 * abgeleitet: Deckfläche heller, Ostseite dunkler. So genügt eine Zeile im
 * Manifest, um ein vorhandenes Design plastisch zu machen.
 */
export function wallColors(P) {
  return {
    top: P.wallTop || shade(P.wall, 0.3),
    south: P.wallSouth || P.wall,
    east: P.wallEast || shade(P.wallSouth || P.wall, -0.22),
  };
}

/** Maße in Bildpunkten für eine Feldgröße. */
export function reliefMetrics(R, u) {
  const t = Math.max(3, R.thickness * u);
  const h = R.height * u;
  const k = R.skew * u;
  return { u, t, h, k, sx: h * R.shadow * 0.75, sy: h * R.shadow };
}

/**
 * Mauern aus den Spieldaten in Kanten übersetzen.
 *
 * H[i][j]  Mauer auf der waagerechten Linie i, zwischen Rasterpunkt j und j+1
 * V[i][j]  Mauer auf der senkrechten Linie j, zwischen Rasterpunkt i und i+1
 * post[i][j]  an diesem Rasterpunkt hängt mindestens eine Mauer
 */
export function wallEdges(walls, isCenter) {
  const H = Array.from({ length: N + 1 }, () => new Uint8Array(N));
  const V = Array.from({ length: N }, () => new Uint8Array(N + 1));
  for (let cell = 0; cell < N * N; cell++) {
    if (isCenter && isCenter(cell)) continue;
    const r = (cell / N) | 0;
    const c = cell % N;
    const w = walls[cell];
    if (w & 1) H[r][c] = 1;
    if (w & 4) H[r + 1][c] = 1;
    if (w & 8) V[r][c] = 1;
    if (w & 2) V[r][c + 1] = 1;
  }
  const post = Array.from({ length: N + 1 }, () => new Uint8Array(N + 1));
  for (let i = 0; i <= N; i++) {
    for (let j = 0; j <= N; j++) {
      const any =
        (j < N && H[i][j]) || (j > 0 && H[i][j - 1]) || (i < N && V[i][j]) || (i > 0 && V[i - 1][j]);
      if (any) post[i][j] = 1;
    }
  }
  return { H, V, post };
}

const layer = (px, dpr) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(px * dpr));
  c.height = Math.max(1, Math.round(px * dpr));
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { c, g };
};

const rounded = (g, x, y, w, h, r) => {
  const q = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + q, y);
  g.arcTo(x + w, y, x + w, y + h, q);
  g.arcTo(x + w, y + h, x, y + h, q);
  g.arcTo(x, y + h, x, y, q);
  g.arcTo(x, y, x + w, y, q);
  g.closePath();
};

/** Gleichmäßig gestreute Zahl in [0,1) je Feld — für die Plattentönung. */
const scatter = (n) => {
  let x = (n + 1) * 2654435761;
  x ^= x >>> 15;
  x = Math.imul(x, 2246822519);
  x ^= x >>> 13;
  return ((x >>> 0) % 1000) / 1000;
};

// --- Boden --------------------------------------------------------------------

function drawFloor(g, px, m, P, R, isCenter) {
  const { u } = m;
  g.save();
  rounded(g, 0, 0, px, px, 12);
  g.clip();
  g.fillStyle = P.grout || P.grid || P.bg;
  g.fillRect(0, 0, px, px);

  const gap = Math.max(1, R.gap * u);
  const rad = Math.max(1, u * 0.07);
  const edge = Math.max(1, u * 0.03);
  for (let cell = 0; cell < N * N; cell++) {
    if (isCenter && isCenter(cell)) continue;
    const x = (cell % N) * u + gap / 2;
    const y = ((cell / N) | 0) * u + gap / 2;
    const s = u - gap;

    g.fillStyle = P.tile || P.bg;
    rounded(g, x, y, s, s, rad);
    g.fill();

    // Jede Platte eine Spur anders: Eine völlig gleichmäßige Fläche sieht
    // nach Bildschirm aus, nicht nach Material.
    const v = scatter(cell) - 0.5;
    g.fillStyle = v > 0 ? `rgba(255,255,255,${(v * 0.1).toFixed(3)})` : `rgba(0,0,0,${(-v * 0.09).toFixed(3)})`;
    g.fill();

    // Fase: oben und links hell, unten und rechts dunkel — dasselbe Licht wie
    // bei den Mauern.
    g.save();
    g.clip();
    g.fillStyle = P.tileLight || 'rgba(255,255,255,0.34)';
    g.fillRect(x, y, s, edge);
    g.fillRect(x, y, edge, s);
    g.fillStyle = P.tileDark || 'rgba(0,0,0,0.16)';
    g.fillRect(x, y + s - edge, s, edge);
    g.fillRect(x + s - edge, y, edge, s);
    g.restore();
  }

  // Lichtverlauf über die ganze Fläche.
  const light = g.createLinearGradient(0, 0, px, px);
  light.addColorStop(0, 'rgba(255,255,255,0.07)');
  light.addColorStop(0.5, 'rgba(255,255,255,0)');
  light.addColorStop(1, 'rgba(0,0,0,0.10)');
  g.fillStyle = light;
  g.fillRect(0, 0, px, px);
  g.restore();
}

// --- Mauerstücke ---------------------------------------------------------------

/**
 * Alle Stücke als Grundrisse, dazu die Flächen, die außen liegen.
 *
 * Welche Seitenfläche außen liegt, folgt aus der Zerlegung:
 *   waagerechtes Stück   Südseite immer, Ostseite nie (dort steht ein Pfosten)
 *   senkrechtes Stück    Ostseite immer, Südseite nie
 *   Pfosten              Südseite, wenn nach Süden keine Mauer weitergeht,
 *                        Ostseite, wenn nach Osten keine weitergeht
 */
function pieces(edges, m) {
  const { H, V, post } = edges;
  const { u, t } = m;
  const half = t / 2;
  const tops = []; // [x, y, w, h] Grundriss
  const south = []; // [xa, xb, y] Fußkante
  const east = []; // [x, ya, yb]
  const north = []; // Lichtkante oben: [xa, xb, y]
  const west = []; // Lichtkante links: [x, ya, yb]
  const jointsH = []; // Stoßfugen auf waagerechten Stücken: [x, y]
  const jointsV = []; // auf senkrechten: [x, y]

  for (let i = 0; i <= N; i++) {
    for (let j = 0; j <= N; j++) {
      const x = j * u;
      const y = i * u;
      if (post[i][j]) {
        tops.push([x - half, y - half, t, t]);
        if (!(i < N && V[i][j])) south.push([x - half, x + half, y + half]);
        if (!(j < N && H[i][j])) east.push([x + half, y - half, y + half]);
        if (!(i > 0 && V[i - 1][j])) north.push([x - half, x + half, y - half]);
        if (!(j > 0 && H[i][j - 1])) west.push([x - half, y - half, y + half]);
      }
      if (j < N && H[i][j]) {
        tops.push([x + half, y - half, u - t, t]);
        south.push([x + half, x + u - half, y + half]);
        north.push([x + half, x + u - half, y - half]);
        jointsH.push([x + half, y], [x + u / 2, y], [x + u - half, y]);
      }
      if (i < N && V[i][j]) {
        tops.push([x - half, y + half, t, u - t]);
        east.push([x + half, y + half, y + u - half]);
        west.push([x - half, y + half, y + u - half]);
        jointsV.push([x, y + half], [x, y + u / 2], [x, y + u - half]);
      }
    }
  }
  return { tops, south, east, north, west, jointsH, jointsV };
}

// --- Schatten -------------------------------------------------------------------

/** Ein Rechteck, in Schattenrichtung ausgezogen — immer im selben Umlaufsinn. */
function sweep(g, x, y, w, h, sx, sy) {
  g.moveTo(x, y);
  g.lineTo(x + w, y);
  g.lineTo(x + w + sx, y + sy);
  g.lineTo(x + w + sx, y + h + sy);
  g.lineTo(x + sx, y + h + sy);
  g.lineTo(x, y + h);
  g.closePath();
}

function drawShadows(g, px, m, P, parts) {
  g.save();
  rounded(g, 0, 0, px, px, 12);
  g.clip();
  // Alle Stücke in EINEN Pfad: Der Schatten ist halb durchsichtig, und jede
  // Überlappung einzeln gefüllter Flächen würde doppelt abdunkeln — die Ecken
  // sähen aus wie Flecken.
  for (const [len, color] of [
    [1, P.wallShadow || 'rgba(30,24,14,0.20)'],
    [0.45, P.wallShadowNear || 'rgba(30,24,14,0.20)'],
  ]) {
    g.beginPath();
    for (const [x, y, w, h] of parts.tops) sweep(g, x, y, w, h, m.sx * len, m.sy * len);
    // Das Mittelstück ist ein Block und wirft auch einen.
    sweep(g, 7 * m.u, 7 * m.u, 2 * m.u, 2 * m.u, m.sx * len, m.sy * len);
    g.fillStyle = color;
    g.fill('nonzero');
  }
  g.restore();
}

// --- Mauerkörper -----------------------------------------------------------------

function drawBodies(g, px, m, P, R, parts, drawCenter) {
  const { u, t, h, k } = m;

  // Seitenflächen zuerst, dann alle Deckflächen. Bei gleich hohen Mauern ist
  // das die richtige Reihenfolge: Eine Deckfläche kann eine fremde
  // Seitenfläche verdecken, umgekehrt nie.
  const colors = wallColors(P);
  g.fillStyle = colors.south;
  g.beginPath();
  for (const [xa, xb, y] of parts.south) {
    g.moveTo(xa, y);
    g.lineTo(xb, y);
    g.lineTo(xb - k, y - h);
    g.lineTo(xa - k, y - h);
    g.closePath();
  }
  g.fill('nonzero');

  g.fillStyle = colors.east;
  g.beginPath();
  for (const [x, ya, yb] of parts.east) {
    g.moveTo(x, ya);
    g.lineTo(x, yb);
    g.lineTo(x - k, yb - h);
    g.lineTo(x - k, ya - h);
    g.closePath();
  }
  g.fill('nonzero');

  const fine = Math.max(1, u * 0.02);
  const withJoints = R.joints && u >= 30;

  // Stoßfugen auf den Seitenflächen — jetzt, bevor Deckflächen und Mittelblock
  // kommen. Später gezeichnet, liefen sie quer über alles, was eine
  // Seitenfläche verdeckt: Die Innenseiten des Mauerrings um das Mittelstück
  // liegen unter dem Block, ihre Fugen standen trotzdem auf dem Logo.
  if (withJoints) {
    g.strokeStyle = P.wallJoint || 'rgba(0,0,0,0.22)';
    g.lineWidth = fine;
    g.lineCap = 'butt';
    g.beginPath();
    for (const [x, y] of parts.jointsH) {
      g.moveTo(x - k, y + t / 2 - h);
      g.lineTo(x, y + t / 2);
    }
    for (const [x, y] of parts.jointsV) {
      g.moveTo(x + t / 2 - k, y - h);
      g.lineTo(x + t / 2, y);
    }
    g.stroke();
  }

  // Mittelstück: ein Block in Mauerhöhe. Seine Seiten stecken im Mauerring
  // rundherum, zu zeichnen ist nur die Oberseite.
  const cx = 7 * u - k;
  const cy = 7 * u - h;
  g.fillStyle = P.center;
  g.fillRect(cx, cy, 2 * u, 2 * u);
  if (drawCenter) {
    g.save();
    g.beginPath();
    g.rect(cx, cy, 2 * u, 2 * u);
    g.clip();
    drawCenter(g, cx, cy, 2 * u);
    g.restore();
  }

  g.fillStyle = colors.top;
  g.beginPath();
  for (const [x, y, w, hh] of parts.tops) g.rect(x - k, y - h, w, hh);
  g.fill('nonzero');

  // Stoßfugen auf den Deckflächen: Erst sie machen aus einem Balken eine
  // Mauer. Unter einer gewissen Größe sind sie nur noch Rauschen und bleiben
  // weg.
  if (withJoints) {
    g.strokeStyle = P.wallJoint || 'rgba(0,0,0,0.22)';
    g.lineWidth = fine;
    g.lineCap = 'butt';
    g.beginPath();
    for (const [x, y] of parts.jointsH) {
      g.moveTo(x - k, y - t / 2 - h);
      g.lineTo(x - k, y + t / 2 - h);
    }
    for (const [x, y] of parts.jointsV) {
      g.moveTo(x - t / 2 - k, y - h);
      g.lineTo(x + t / 2 - k, y - h);
    }
    g.stroke();
  }

  // Lichtkante oben und links, Schattenkante an der Bruchlinie zur Seite.
  g.lineWidth = fine;
  g.lineCap = 'butt';
  g.strokeStyle = P.wallLight || 'rgba(255,255,255,0.45)';
  g.beginPath();
  for (const [xa, xb, y] of parts.north) {
    g.moveTo(xa - k, y - h + fine / 2);
    g.lineTo(xb - k, y - h + fine / 2);
  }
  for (const [x, ya, yb] of parts.west) {
    g.moveTo(x - k + fine / 2, ya - h);
    g.lineTo(x - k + fine / 2, yb - h);
  }
  g.stroke();

  g.strokeStyle = P.wallEdge || 'rgba(0,0,0,0.28)';
  g.beginPath();
  for (const [xa, xb, y] of parts.south) {
    g.moveTo(xa - k, y - h);
    g.lineTo(xb - k, y - h);
  }
  for (const [x, ya, yb] of parts.east) {
    g.moveTo(x - k, ya - h);
    g.lineTo(x - k, yb - h);
  }
  g.stroke();
}

// --- Zusammenbau -----------------------------------------------------------------

/**
 * Die drei festen Schichten eines Bretts bauen.
 *
 *   floor   Boden — undurchsichtig, ganz unten
 *   shade   Schlagschatten der Mauern — liegt über den Zielfeldern
 *   body    die Mauerkörper allein, sonst durchsichtig
 *
 * Drei Schichten und nicht eine, weil zwischen ihnen gezeichnet wird: die
 * Zielfelder zwischen Boden und Schatten, die Roboter zwischen Schatten und
 * Mauern. Und die Mauern müssen einzeln vorliegen, damit ein Roboter HINTER
 * einer Mauer stehen kann (siehe drawOccluders).
 *
 * Gebaut wird einmal je Brett und Größe; gezeichnet wird das Ergebnis dann
 * sechzigmal in der Sekunde als fertiges Bild.
 */
export function buildRelief({ walls, px, dpr, palette, R, isCenter, drawCenter, floorImage }) {
  buildRelief.count = (buildRelief.count || 0) + 1;
  const m = reliefMetrics(R, px / N);
  const edges = wallEdges(walls, isCenter);
  const parts = pieces(edges, m);

  const floor = layer(px, dpr);
  if (floorImage) {
    floor.g.save();
    rounded(floor.g, 0, 0, px, px, 12);
    floor.g.clip();
    floor.g.fillStyle = palette.bg;
    floor.g.fillRect(0, 0, px, px);
    floor.g.drawImage(floorImage, 0, 0, px, px);
    floor.g.restore();
  } else if (R.tiles) {
    drawFloor(floor.g, px, m, palette, R, isCenter);
  } else {
    floor.g.save();
    rounded(floor.g, 0, 0, px, px, 12);
    floor.g.clip();
    floor.g.fillStyle = palette.bg;
    floor.g.fillRect(0, 0, px, px);
    floor.g.restore();
  }

  const shade = layer(px, dpr);
  drawShadows(shade.g, px, m, palette, parts);

  const body = layer(px, dpr);
  body.g.save();
  rounded(body.g, 0, 0, px, px, 12);
  body.g.clip();
  drawBodies(body.g, px, m, palette, R, parts, drawCenter);
  body.g.restore();

  return { floor: floor.c, shade: shade.c, body: body.c, m, dpr, px, counts: { pieces: parts.tops.length } };
}

/**
 * Mauern, die VOR einem Roboter stehen, noch einmal über ihn zeichnen.
 *
 * Der Blick kommt von rechts unten. Vor einem Roboter steht also, was an der
 * Süd- oder Ostkante seines Feldes steht; was im Norden oder Westen steht,
 * liegt hinter ihm. Gezeichnet werden die Roboter über alle Mauern — und
 * danach wird aus der Mauerschicht genau der Streifen an Süd- und Ostkante
 * noch einmal darübergelegt.
 *
 * Aus der fertigen Schicht zu kopieren statt die Stücke neu zu zeichnen, hat
 * einen Grund: In der Schicht verdecken sich die Mauern schon gegenseitig
 * richtig. Ein einzeln nachgezeichnetes Stück wüsste davon nichts.
 *
 * @param cells Felder als [zeile, spalte]; während einer Fahrt beide
 *              Felder, zwischen denen der Roboter gerade steht
 */
export function drawOccluders(g, built, cells) {
  const { m, dpr, body } = built;
  const { u, t, h, k } = m;
  const blit = (x, y, w, hh) => {
    const x0 = Math.max(0, x);
    const y0 = Math.max(0, y);
    const x1 = Math.min(built.px, x + w);
    const y1 = Math.min(built.px, y + hh);
    if (x1 <= x0 || y1 <= y0) return;
    g.drawImage(body, x0 * dpr, y0 * dpr, (x1 - x0) * dpr, (y1 - y0) * dpr, x0, y0, x1 - x0, y1 - y0);
  };
  for (const [r, c] of cells) {
    const x = c * u;
    const y = r * u;
    // Südkante samt beiden Eckpfosten.
    blit(x - t / 2 - k, y + u - t / 2 - h, u + t + k, t + h);
    // Ostkante samt beiden Eckpfosten.
    blit(x + u - t / 2 - k, y - t / 2 - h, t + k, u + t + h);
  }
}

/**
 * Seitenfläche und Schatten eines Spielsteins.
 *
 * Der Stein selbst wird danach um (ox, oy) versetzt gezeichnet — hier entsteht
 * nur, was ihn hoch aussehen lässt. Die Fläche dazwischen wird als Folge
 * versetzter Umrisse gefüllt; bei wenigen Bildpunkten Höhe ist das von einer
 * echten Mantelfläche nicht zu unterscheiden.
 */
export function drawPieceBody(g, x, y, s, rad, m, R, sideColor, shadowColor) {
  const frac = R.robotHeight / Math.max(0.001, R.height);
  const oy = -m.h * frac;
  const ox = -m.k * frac;
  const steps = Math.max(2, Math.ceil(Math.abs(oy)));

  g.fillStyle = shadowColor;
  for (const len of [1, 0.5]) {
    const sx = m.sx * frac * len;
    const sy = m.sy * frac * len;
    const n = Math.max(2, Math.ceil(sy));
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      const q = Math.min(rad, s / 2);
      const px = x + sx * f;
      const py = y + sy * f;
      g.moveTo(px + q, py);
      g.arcTo(px + s, py, px + s, py + s, q);
      g.arcTo(px + s, py + s, px, py + s, q);
      g.arcTo(px, py + s, px, py, q);
      g.arcTo(px, py, px + s, py, q);
      g.closePath();
    }
    g.fill('nonzero');
  }

  g.fillStyle = sideColor;
  g.beginPath();
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const q = Math.min(rad, s / 2);
    const px = x + ox * f;
    const py = y + oy * f;
    g.moveTo(px + q, py);
    g.arcTo(px + s, py, px + s, py + s, q);
    g.arcTo(px + s, py + s, px, py + s, q);
    g.arcTo(px, py + s, px, py, q);
    g.arcTo(px, py, px + s, py, q);
    g.closePath();
  }
  g.fill('nonzero');
  return { ox, oy };
}

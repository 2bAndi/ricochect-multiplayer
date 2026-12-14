// Erzeugt künstliche "Fotos" eines gedruckten Ricochet-Robots-Bretts.
//
// Zweck: Die Bildauswertung prüfbar machen, ohne für jeden Durchlauf echte
// Aufnahmen zu brauchen. Die Bilder sehen nicht aus wie echte Fotos — sie
// bilden aber genau die Eigenschaften nach, über die die Auswertung stolpern
// kann: Perspektive, Drehung, ungleiche Ausleuchtung, Unschärfe, Rauschen,
// Spiegelungen und Roboter, die auf Zielfeldern stehen.
//
// Läuft als klassisches Skript im Browser und hängt sich an window.FakePhoto,
// damit Playwright es ohne Modulauflösung einspielen kann.

(function () {
  const SIZE = 16;

  const PAPER = '#ece5d8';
  const GRID = 'rgba(90,80,65,0.33)';
  const WALL = '#2b2622';

  const TARGET_COLORS = {
    red: '#c8322c',
    green: '#2f8f4a',
    blue: '#2b6cb8',
    yellow: '#e2a310',
  };
  const ROBOT_COLORS = {
    red: '#c0392b',
    green: '#27823f',
    blue: '#2a5fa8',
    yellow: '#d79a0e',
    silver: '#9aa0a6',
  };

  function shape(g, kind, cx, cy, r) {
    g.beginPath();
    if (kind === 'circle') {
      g.arc(cx, cy, r, 0, Math.PI * 2);
    } else if (kind === 'square') {
      g.rect(cx - r * 0.85, cy - r * 0.85, r * 1.7, r * 1.7);
    } else {
      const sides = kind === 'triangle' ? 3 : 6;
      for (let i = 0; i < sides; i++) {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / sides;
        g[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
      g.closePath();
    }
    g.fill();
  }

  /**
   * Zeichnet ein Brett in ein Quadrat der Kantenlänge `px`.
   * @param walls   Uint8Array/Array(256) Wandbits je Feld (1=N,2=O,4=S,8=W)
   * @param targets [{cell,color,symbol,vortex}]
   * @param robots  [{cell,color}]
   */
  function drawBoard(g, px, { walls, targets, robots }) {
    const u = px / SIZE;

    g.fillStyle = PAPER;
    g.fillRect(0, 0, px, px);

    // Raster
    g.strokeStyle = GRID;
    g.lineWidth = Math.max(1, u * 0.035);
    g.beginPath();
    for (let i = 0; i <= SIZE; i++) {
      g.moveTo(i * u, 0);
      g.lineTo(i * u, px);
      g.moveTo(0, i * u);
      g.lineTo(px, i * u);
    }
    g.stroke();

    // Zielfelder: gedruckte Form auf hellem Grund
    for (const t of targets) {
      const x = (t.cell % SIZE) * u;
      const y = Math.floor(t.cell / SIZE) * u;
      if (t.vortex) {
        // Als Spirale, nicht als Klotz. Das ist kein Schönheitsthema: Ein
        // flächiger dunkler Fleck sieht aus wie eine dunkle Spielfigur, eine
        // Spirale mit hellem Karton dazwischen nicht. Mit der falschen Form
        // prüft der Test eine Schwierigkeit, die es in Wirklichkeit nicht gibt
        // — und verleitet dazu, gegen ein Gespenst zu optimieren.
        const cx = x + u / 2;
        const cy = y + u / 2;
        g.strokeStyle = '#6a6a72';
        g.lineWidth = Math.max(1.2, u * 0.07);
        g.lineCap = 'round';
        for (let k = 0; k < 4; k++) {
          g.beginPath();
          for (let s = 0; s <= 20; s++) {
            const a = (k * Math.PI) / 2 + (s / 20) * 2.1;
            const rad = (s / 20) * u * 0.3;
            g[s ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
          }
          g.stroke();
        }
        continue;
      }
      g.fillStyle = TARGET_COLORS[t.color];
      shape(g, t.symbol, x + u / 2, y + u / 2, u * 0.32);
    }

    // Mittelstück
    g.fillStyle = '#3a3a42';
    g.fillRect(7 * u, 7 * u, 2 * u, 2 * u);

    // Wände
    g.strokeStyle = WALL;
    g.lineWidth = Math.max(2, u * 0.16);
    g.lineCap = 'butt';
    g.beginPath();
    for (let cell = 0; cell < SIZE * SIZE; cell++) {
      const x = (cell % SIZE) * u;
      const y = Math.floor(cell / SIZE) * u;
      const w = walls[cell];
      if (w & 1) {
        g.moveTo(x, y);
        g.lineTo(x + u, y);
      }
      if (w & 2) {
        g.moveTo(x + u, y);
        g.lineTo(x + u, y + u);
      }
      if (w & 4) {
        g.moveTo(x, y + u);
        g.lineTo(x + u, y + u);
      }
      if (w & 8) {
        g.moveTo(x, y);
        g.lineTo(x, y + u);
      }
    }
    g.stroke();

    // Roboter: runde Spielsteine mit Schatten und Glanzlicht
    for (const rb of robots) {
      const cx = (rb.cell % SIZE) * u + u / 2;
      const cy = Math.floor(rb.cell / SIZE) * u + u / 2;
      const r = u * 0.37;

      g.fillStyle = 'rgba(0,0,0,0.28)';
      g.beginPath();
      g.ellipse(cx + u * 0.05, cy + u * 0.07, r * 1.02, r * 0.92, 0, 0, Math.PI * 2);
      g.fill();

      g.fillStyle = ROBOT_COLORS[rb.color];
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.fill();

      g.strokeStyle = 'rgba(0,0,0,0.35)';
      g.lineWidth = Math.max(1, u * 0.05);
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.stroke();

      g.fillStyle = 'rgba(255,255,255,0.45)';
      g.beginPath();
      g.ellipse(cx - r * 0.3, cy - r * 0.38, r * 0.34, r * 0.22, -0.5, 0, Math.PI * 2);
      g.fill();
    }
  }

  // --- Verschlechterungen ---------------------------------------------------

  /** Perspektivische Verzerrung: Zielviereck wird auf das Quellquadrat zurückgerechnet. */
  function perspective(src, dstW, dstH, corners) {
    // corners: [[x,y] x4] im Zielbild, Reihenfolge oben links, oben rechts,
    // unten rechts, unten links — normiert auf 0..1.
    const out = new ImageData(dstW, dstH);
    const S = src.width;
    const pts = corners.map(([x, y]) => [x * dstW, y * dstH]);

    // Inverse Abbildung über bilineare Interpolation im Einheitsquadrat:
    // Für jeden Zielpixel wird (u,v) per Newton-Iteration gesucht. Für die
    // hier verwendeten milden Verzerrungen reichen wenige Schritte.
    const bilerp = (u, v) => {
      const x =
        (1 - u) * (1 - v) * pts[0][0] + u * (1 - v) * pts[1][0] + u * v * pts[2][0] + (1 - u) * v * pts[3][0];
      const y =
        (1 - u) * (1 - v) * pts[0][1] + u * (1 - v) * pts[1][1] + u * v * pts[2][1] + (1 - u) * v * pts[3][1];
      return [x, y];
    };

    for (let py = 0; py < dstH; py++) {
      for (let px = 0; px < dstW; px++) {
        let u = px / dstW;
        let v = py / dstH;
        for (let it = 0; it < 12; it++) {
          const [x, y] = bilerp(u, v);
          const ex = x - px;
          const ey = y - py;
          if (Math.abs(ex) < 0.05 && Math.abs(ey) < 0.05) break;
          const h = 1e-3;
          const [xu, yu] = bilerp(u + h, v);
          const [xv, yv] = bilerp(u, v + h);
          const a = (xu - x) / h;
          const b = (xv - x) / h;
          const c = (yu - y) / h;
          const d = (yv - y) / h;
          const det = a * d - b * c;
          if (!det) break;
          u -= (d * ex - b * ey) / det;
          v -= (-c * ex + a * ey) / det;
          u = Math.min(1.2, Math.max(-0.2, u));
          v = Math.min(1.2, Math.max(-0.2, v));
        }
        const sx = u * S;
        const sy = v * S;
        const o = (py * dstW + px) * 4;
        if (sx < 0 || sy < 0 || sx >= S - 1 || sy >= S - 1) {
          // außerhalb des Bretts: dunkler Tisch
          out.data[o] = 54;
          out.data[o + 1] = 50;
          out.data[o + 2] = 46;
          out.data[o + 3] = 255;
          continue;
        }
        const x0 = Math.floor(sx);
        const y0 = Math.floor(sy);
        const fx = sx - x0;
        const fy = sy - y0;
        for (let k = 0; k < 3; k++) {
          const p00 = src.data[(y0 * S + x0) * 4 + k];
          const p10 = src.data[(y0 * S + x0 + 1) * 4 + k];
          const p01 = src.data[((y0 + 1) * S + x0) * 4 + k];
          const p11 = src.data[((y0 + 1) * S + x0 + 1) * 4 + k];
          out.data[o + k] =
            p00 * (1 - fx) * (1 - fy) + p10 * fx * (1 - fy) + p01 * (1 - fx) * fy + p11 * fx * fy;
        }
        out.data[o + 3] = 255;
      }
    }
    return out;
  }

  function boxBlur(img, radius) {
    if (radius < 1) return img;
    const { width: w, height: h, data } = img;
    const out = new ImageData(w, h);
    const tmp = new Float32Array(w * h * 3);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        for (let k = 0; k < 3; k++) {
          let s = 0;
          let n = 0;
          for (let d = -radius; d <= radius; d++) {
            const xx = x + d;
            if (xx < 0 || xx >= w) continue;
            s += data[(y * w + xx) * 4 + k];
            n++;
          }
          tmp[(y * w + x) * 3 + k] = s / n;
        }
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        for (let k = 0; k < 3; k++) {
          let s = 0;
          let n = 0;
          for (let d = -radius; d <= radius; d++) {
            const yy = y + d;
            if (yy < 0 || yy >= h) continue;
            s += tmp[(yy * w + x) * 3 + k];
            n++;
          }
          out.data[(y * w + x) * 4 + k] = s / n;
        }
        out.data[(y * w + x) * 4 + 3] = 255;
      }
    }
    return out;
  }

  /** Ungleiche Ausleuchtung, Rauschen und ein Glanzfleck. */
  function light(img, { gradient = 0, noise = 0, glare = null, gamma = 1, seed = 1 }) {
    const { width: w, height: h, data } = img;
    let s = seed >>> 0;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        // diagonaler Helligkeitsverlauf
        let f = 1 + gradient * ((x / w + y / h) / 2 - 0.5) * 2;
        if (glare) {
          const dx = (x / w - glare.x) / glare.r;
          const dy = (y / h - glare.y) / glare.r;
          const d2 = dx * dx + dy * dy;
          if (d2 < 1) f += glare.strength * (1 - d2) ** 2;
        }
        for (let k = 0; k < 3; k++) {
          let v = data[o + k] * f;
          if (gamma !== 1) v = 255 * (v / 255) ** gamma;
          if (noise) v += (rnd() - 0.5) * noise * 255;
          data[o + k] = Math.max(0, Math.min(255, v));
        }
      }
    }
    return img;
  }

  /**
   * Komplettes Fake-Foto.
   * @returns ImageData
   */
  function render(board, robots, opts = {}) {
    const render_px = opts.renderPx ?? 768;
    const out_px = opts.outPx ?? 512;

    const c = document.createElement('canvas');
    c.width = render_px;
    c.height = render_px;
    const g = c.getContext('2d', { willReadFrequently: true });
    drawBoard(g, render_px, { walls: board.walls, targets: board.targets, robots });
    let img = g.getImageData(0, 0, render_px, render_px);

    if (opts.corners) img = perspective(img, out_px, out_px, opts.corners);
    else if (render_px !== out_px) {
      img = perspective(img, out_px, out_px, [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]);
    }

    if (opts.blur) img = boxBlur(img, opts.blur);
    light(img, opts);
    return img;
  }

  window.FakePhoto = { render, drawBoard, perspective, boxBlur, light, SIZE, ROBOT_COLORS, TARGET_COLORS };
})();

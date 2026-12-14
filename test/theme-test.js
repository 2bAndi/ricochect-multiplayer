// Design aus einer echten Aufnahme.
//
// Geprüft wird die ganze Kette an einem echten Foto: entzerren, Kacheln
// finden, Zeichen und Figuren freistellen, Farben messen, speichern, und zum
// Schluss — der eigentliche Punkt — ob das Spiel das Design auch lädt.
//
// Die harte Prüfung dabei ist nicht "es wurde eine Datei geschrieben", sondern:
//
//   - Die freigestellten Zeichen sind wirklich freigestellt: in der Mitte
//     deckend, an den Ecken durchsichtig. Ein Ausschnitt, der noch die ganze
//     Kachel enthält, fällt damit durch.
//   - Die gemessenen Farben liegen beim Farbton, den das Brett wirklich hat.
//   - Der Untergrund enthält keine Wand und kein Zeichen — sonst stünden im
//     Spiel falsche Wände unter den richtigen.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require_ = createRequire(import.meta.url);
let chromium;
for (const candidate of ['playwright', 'playwright-core', '/opt/npm-tools/node_modules/playwright']) {
  try {
    ({ chromium } = require_(candidate));
    break;
  } catch {
    /* nächster Kandidat */
  }
}
if (!chromium) {
  console.log('Playwright nicht gefunden — Designtest übersprungen.');
  process.exit(0);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PORT = 17396;
const SETS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-sets-'));
const THEME_ID = 'test-foto-design';

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'ok  ' : 'FEHLER'}  ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
};

// Foto und Designordner liegen unter public/ — beides wird am Ende entfernt.
const SERVE = path.join(ROOT, 'public', '_fotos');
const THEME_DIR = path.join(ROOT, 'public', 'themes', THEME_ID);
fs.mkdirSync(SERVE, { recursive: true });
fs.copyFileSync(path.join(__dirname, 'fixtures', 'fotos', 'brett-quer.jpg'), path.join(SERVE, 'brett-quer.jpg'));
fs.rmSync(THEME_DIR, { recursive: true, force: true });

const aufraeumen = () => {
  fs.rmSync(SERVE, { recursive: true, force: true });
  fs.rmSync(THEME_DIR, { recursive: true, force: true });
  fs.rmSync(SETS_DIR, { recursive: true, force: true });
};

const server = spawn(process.execPath, ['server.js'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', RR_SETS_DIR: SETS_DIR },
  stdio: ['ignore', 'pipe', 'pipe'],
});
await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('Server startet nicht')), 10000);
  server.stdout.on('data', (d) => d.toString().includes('läuft') && (clearTimeout(timer), resolve()));
});

const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`http://127.0.0.1:${PORT}/`);

console.log('\nAus dem Foto ein Design bauen');

const gebaut = await page.evaluate(async (id) => {
  const { recognize, loadBoardSets } = await import('/recognize.js');
  const theme = await import('/theme-from-photo.js');
  const { SIZE } = await import('/vision.js');
  await loadBoardSets(true);

  const img = await new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error('Foto nicht ladbar'));
    im.src = '/_fotos/brett-quer.jpg';
  });

  // So wie die Scan-Seite: mittig quadratisch zuschneiden.
  const side = Math.min(img.naturalWidth, img.naturalHeight);
  const px = 1100;
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const g = c.getContext('2d');
  g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, px, px);
  const data = g.getImageData(0, 0, px, px);

  const result = recognize(data);
  if (!result.board) return { fehler: 'nicht erkannt' };

  const built = theme.buildTheme(c, result, { name: 'Test Foto Design' });

  // --- Nachmessen am Ergebnis ---------------------------------------------
  const messe = (dataUrl) =>
    new Promise((res) => {
      const im = new Image();
      im.onload = () => {
        const cc = document.createElement('canvas');
        cc.width = im.width;
        cc.height = im.height;
        const gg = cc.getContext('2d');
        gg.drawImage(im, 0, 0);
        const d = gg.getImageData(0, 0, im.width, im.height).data;
        const alphaAt = (x, y) => d[(y * im.width + x) * 4 + 3];
        const mitte = alphaAt(im.width >> 1, im.height >> 1);
        const ecken = [
          alphaAt(0, 0),
          alphaAt(im.width - 1, 0),
          alphaAt(0, im.height - 1),
          alphaAt(im.width - 1, im.height - 1),
        ];
        let deckend = 0;
        for (let i = 3; i < d.length; i += 4) if (d[i] > 128) deckend++;
        res({ w: im.width, h: im.height, mitte, ecken, anteil: deckend / (im.width * im.height) });
      };
      im.src = dataUrl;
    });

  const spriteNamen = Object.keys(built.files).filter((f) => f.startsWith('symbol-'));
  const proben = {};
  for (const name of spriteNamen) proben[name] = await messe(built.files[name]);

  // Farbton der gemessenen Zielfarben.
  const hueOf = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) / 255;
    const gq = ((n >> 8) & 255) / 255;
    const b = (n & 255) / 255;
    const max = Math.max(r, gq, b);
    const min = Math.min(r, gq, b);
    const dd = max - min;
    if (!dd) return null;
    let h = max === r ? ((gq - b) / dd) % 6 : max === gq ? (b - r) / dd + 2 : (r - gq) / dd + 4;
    h *= 60;
    return (h + 360) % 360;
  };
  const hues = Object.fromEntries(Object.entries(built.palette.target || {}).map(([k, v]) => [k, hueOf(v)]));

  // Enthält der gekachelte Untergrund eine Wand oder ein Zeichen? Beides wäre
  // dunkel oder bunt — bei einer reinen Kachelfläche darf die Streuung der
  // Feldmittelwerte klein bleiben.
  const boardProbe = await new Promise((res) => {
    const im = new Image();
    im.onload = () => {
      const cc = document.createElement('canvas');
      cc.width = im.width;
      cc.height = im.height;
      const gg = cc.getContext('2d');
      gg.drawImage(im, 0, 0);
      const u = im.width / SIZE;
      const mittel = [];
      let bunt = 0;
      for (let r = 0; r < SIZE; r++) {
        for (let cq = 0; cq < SIZE; cq++) {
          const dd = gg.getImageData(cq * u + u * 0.3, r * u + u * 0.3, Math.round(u * 0.4), Math.round(u * 0.4)).data;
          let sr = 0;
          let sg = 0;
          let sb = 0;
          const n = dd.length / 4;
          for (let i = 0; i < dd.length; i += 4) {
            sr += dd[i];
            sg += dd[i + 1];
            sb += dd[i + 2];
          }
          const m = [sr / n, sg / n, sb / n];
          mittel.push((m[0] + m[1] + m[2]) / 3);
          const mx = Math.max(...m);
          const mn = Math.min(...m);
          if (mx && (mx - mn) / mx > 0.35) bunt++;
        }
      }
      const avg = mittel.reduce((a, b) => a + b, 0) / mittel.length;
      const spread = Math.sqrt(mittel.reduce((a, b) => a + (b - avg) ** 2, 0) / mittel.length);
      res({ avg, spread, bunt, breite: im.width });
    };
    im.src = built.files['board.png'];
  });

  // Speichern.
  const res = await fetch('/api/theme', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      id,
      name: 'Test Foto Design',
      setId: result.setId,
      palette: built.palette,
      assets: built.assets,
      files: built.files,
    }),
  });
  const gespeichert = await res.json();

  // Ein von Hand gebautes Design darf nicht überschrieben werden.
  const fremd = await fetch('/api/theme', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'one', name: 'one', files: built.files, assets: built.assets }),
  });

  return {
    layout: result.board.layout,
    setId: result.setId,
    plains: theme.plainCells(result).length,
    dateien: Object.keys(built.files),
    sprites: proben,
    hues,
    palette: built.palette,
    assets: built.assets,
    boardProbe,
    gespeichert: { status: res.status, body: gespeichert },
    fremdStatus: fremd.status,
  };
}, THEME_ID);

if (gebaut.fehler) {
  check('Foto erkannt', false, gebaut.fehler);
} else {
  check('Foto erkannt', true, `${gebaut.layout} (Satz ${gebaut.setId})`);
  check('genug leere Felder für Kacheln', gebaut.plains >= 8, `${gebaut.plains} Felder`);
  check('Untergrund wurde gebaut', gebaut.dateien.includes('board.png'));
  check('Untergrund ist 16 Felder breit', gebaut.boardProbe.breite % 16 === 0, `${gebaut.boardProbe.breite} px`);
  check(
    'Untergrund enthält keine bunten Felder',
    gebaut.boardProbe.bunt === 0,
    `${gebaut.boardProbe.bunt} von 256 bunt`
  );
  check(
    'Untergrund ist gleichmäßig hell',
    gebaut.boardProbe.spread < 18,
    `Streuung ${gebaut.boardProbe.spread.toFixed(1)} bei Mittel ${gebaut.boardProbe.avg.toFixed(0)}`
  );

  const spriteNamen = Object.keys(gebaut.sprites);
  check('Zeichen wurden freigestellt', spriteNamen.length >= 12, `${spriteNamen.length} Zeichen`);

  // Was ein brauchbares Zeichen ausmacht: Es ist auf das Zeichen beschnitten
  // (also deutlich kleiner als ein Feld) und hat Fläche. Ein Ausschnitt in
  // voller Feldgröße bedeutet, dass gar nichts freigestellt wurde — genau der
  // Fehler, den der erste Anlauf hatte, als über das ganze Feld statt über
  // seinen Kern gemessen wurde.
  const CELL_PX = 56;
  const schlecht = spriteNamen.filter((n) => {
    const s = gebaut.sprites[n];
    return s.w > CELL_PX * 0.75 || s.h > CELL_PX * 0.75 || s.anteil < 0.15 || s.anteil > 0.98;
  });
  check(
    'jedes Zeichen ist auf das Zeichen beschnitten',
    schlecht.length === 0,
    schlecht.length
      ? schlecht
          .slice(0, 4)
          .map((n) => {
            const s = gebaut.sprites[n];
            return `${n}: Mitte ${s.mitte}, Ecken ${s.ecken.join('/')}, Anteil ${s.anteil.toFixed(2)}, ${s.w}x${s.h}`;
          })
          .join('\n            ') + `  (${schlecht.length} von ${spriteNamen.length})`
      : `${spriteNamen.length} geprüft`
  );

  // Gemessene Farbtöne. Die Werte stammen aus der Messung am echten Brett
  // (siehe public/vision.js, PALETTE) — Grün liegt dort bei 78 Grad, nicht bei
  // den 135, die ein synthetisches Bild nahelegt.
  const erwartet = { red: [330, 30], yellow: [25, 70], green: [60, 170], blue: [180, 260] };
  for (const [color, [lo, hi]] of Object.entries(erwartet)) {
    const h = gebaut.hues[color];
    const drin = h === null ? false : lo > hi ? h >= lo || h <= hi : h >= lo && h <= hi;
    check(`${color} gemessen`, drin, h === null ? 'keine Farbe' : `${h.toFixed(0)}°`);
  }

  check('gespeichert', gebaut.gespeichert.status === 200, JSON.stringify(gebaut.gespeichert.body));
  check('fremdes Design wird nicht überschrieben', gebaut.fremdStatus === 409, `Status ${gebaut.fremdStatus}`);
}

// --- Liegt das Design auf der Platte, und lädt das Spiel es? -----------------

console.log('\nDesign im Spiel');

const abgelegt = fs.existsSync(path.join(THEME_DIR, 'theme.json'));
check('Ordner angelegt', abgelegt);
if (abgelegt) {
  const manifest = JSON.parse(fs.readFileSync(path.join(THEME_DIR, 'theme.json'), 'utf8'));
  check('als Fotodesign gekennzeichnet', manifest.fromPhoto === true);
  check('Name übernommen', manifest.name === 'Test Foto Design', manifest.name);
  const bilder = fs.readdirSync(THEME_DIR).filter((f) => f.endsWith('.png'));
  check('Bilder geschrieben', bilder.length >= 12, `${bilder.length} Dateien`);
  check(
    'alle genannten Bilder sind auch da',
    [
      manifest.assets.board,
      manifest.assets.center,
      ...Object.values(manifest.assets.symbols || {}).flatMap((e) => (typeof e === 'string' ? [e] : Object.values(e))),
      ...Object.values(manifest.assets.robots || {}),
    ]
      .filter(Boolean)
      .every((f) => bilder.includes(f))
  );
}

// Neu laden mit dem Design als Vorauswahl — der Ladeweg des Spiels.
await page.evaluate((id) => localStorage.setItem('rr.theme', id), THEME_ID);
await page.goto(`http://127.0.0.1:${PORT}/`);
await page.evaluate(() => window.rrThemesReady);
const geladen = await page.evaluate(() => ({
  themes: window.rr.themes,
  hatUntergrund: !!window.rr.art?.board,
  symbole: Object.keys(window.rr.art?.symbols || {}),
  jeFarbe: Object.fromEntries(Object.entries(window.rr.art?.symbols || {}).map(([k, v]) => [k, Object.keys(v)])),
  figuren: Object.keys(window.rr.art?.robots || {}),
}));

check('Design erscheint in der Auswahl', geladen.themes.includes(THEME_ID), geladen.themes.join(', '));
check('Untergrund geladen', geladen.hatUntergrund);
check('Zeichen geladen', geladen.symbole.length >= 4, geladen.symbole.join(', '));
check(
  'Zeichen liegen je Farbe getrennt vor',
  Object.entries(geladen.jeFarbe).some(([k, v]) => k !== 'vortex' && v.length >= 3),
  JSON.stringify(geladen.jeFarbe)
);
check('Figuren geladen', geladen.figuren.length >= 3, geladen.figuren.join(', '));
check('keine Fehler in der Konsole', errors.length === 0, errors.join(' | '));

const shot = path.join(os.tmpdir(), 'rr-theme.png');
await page.screenshot({ path: shot });
console.log(`\nBildschirmfoto: ${shot}`);

await browser.close();
server.kill();
aufraeumen();
console.log(failures ? `\n${failures} Fehler\n` : '\nAlles in Ordnung.\n');
process.exit(failures ? 1 : 0);

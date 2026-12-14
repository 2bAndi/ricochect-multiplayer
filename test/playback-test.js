// Prüft im Browser, dass die kürzeste Lösung in der Auflösung zweimal
// vollständig läuft, bevor die nächste Runde beginnt.
//
//   node test/playback-test.js
//
// Früher war die Auflösung fest 9 Sekunden lang — bei fünf und mehr Zügen
// reichte das nicht einmal für einen Durchgang. Jetzt bemisst der Server die
// Dauer aus der Zuglänge (src/playback.js).

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { PLAYBACK } from '../src/playback.js';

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
  console.log('Playwright nicht gefunden — Wiedergabe-Prüfung übersprungen.');
  process.exit(0);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PORT = 17394;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const SETS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-sets-'));

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'ok  ' : 'FEHLER'}  ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn(process.execPath, ['server.js'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', RR_SETS_DIR: SETS_DIR },
  stdio: ['ignore', 'pipe', 'pipe'],
});
await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('Server startet nicht')), 10000);
  server.stdout.on('data', (d) => d.toString().includes('läuft') && (clearTimeout(timer), resolve()));
});

// Gastgeber als nackter WebSocket-Client: eröffnet, bietet, gibt auf.
const host = new WebSocket(`ws://127.0.0.1:${PORT}`);
let hostState = null;
let code = null;
host.on('message', (raw) => {
  const m = JSON.parse(raw);
  if (m.t === 'joined') code = m.code;
  if (m.t === 'state') hostState = m.state;
});
await new Promise((r) => host.on('open', r));
host.send(JSON.stringify({ t: 'join', name: 'Host', playerId: 'playback-host' }));
while (!code) await sleep(30);
const until = async (pred, label, timeoutMs = 30000) => {
  const t0 = Date.now();
  while (!(hostState && pred(hostState))) {
    if (Date.now() - t0 > timeoutMs) throw new Error(`Zeitüberschreitung: ${label}`);
    await sleep(30);
  }
  return hostState;
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, locale: 'de-DE' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

try {
  await page.goto(`${ORIGIN}/?room=${code}`);
  await page.fill('#nameInput', 'Gast');
  await page.click('#joinBtn');
  await page.waitForSelector('#game:not(.hidden)', { timeout: 10000 });

  host.send(JSON.stringify({ t: 'settings', bidSeconds: 5, demoSeconds: 20, maxOptimum: 7 }));
  host.send(JSON.stringify({ t: 'start' }));
  await until((s) => s.phase === 'bidding', 'Bietphase');
  host.send(JSON.stringify({ t: 'bid', n: 9 }));
  await until((s) => s.phase === 'demo', 'Vorführung');
  host.send(JSON.stringify({ t: 'giveup' }));
  const rev = await until((s) => s.phase === 'reveal', 'Auflösung');
  const n = rev.reveal.moves.length;
  const t0 = Date.now();

  // Den Zähler mitlesen, bis die nächste Runde beginnt.
  const seen = [];
  while (hostState.phase === 'reveal') {
    const txt = (await page.textContent('#playbackPos').catch(() => null)) ?? '';
    if (!seen.length || seen[seen.length - 1].txt !== txt) seen.push({ at: Date.now() - t0, txt });
    await sleep(40);
  }
  const lastRun = PLAYBACK.runs;
  const endOf = (run) => seen.find((s) => s.txt.includes(`Zug ${n} von ${n}, Durchgang ${run} von ${lastRun}`));

  check(`Auflösung für ${n} Züge dauert ${((rev.deadline - rev.serverTime) / 1000).toFixed(1)} s`, true);
  for (let run = 1; run <= lastRun; run++) check(`Durchgang ${run} läuft bis zum letzten Zug`, !!endOf(run));
  check(
    'Endstellung steht noch, wenn die nächste Runde beginnt',
    seen[seen.length - 1]?.txt.includes(`Zug ${n} von ${n}, Durchgang ${lastRun}`),
    seen[seen.length - 1]?.txt
  );
  check('keine Fehler in der Konsole', errors.length === 0, errors.join(' | '));
} catch (e) {
  check('Ablauf', false, e.message);
} finally {
  await browser.close();
  host.close();
  server.kill();
  fs.rmSync(SETS_DIR, { recursive: true, force: true });
}

console.log(failures ? `\n${failures} Fehler.` : '\nAlles in Ordnung.');
process.exit(failures ? 1 : 0);

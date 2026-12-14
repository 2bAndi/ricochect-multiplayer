// End-to-End-Test gegen einen laufenden Server.
//
//   node server.js &        (oder PORT=8099 node server.js)
//   node test/e2e.js
//
// Zwei simulierte Clients spielen mehrere komplette Runden: beitreten,
// bieten, vorführen, Punkte kassieren. Der Test rechnet das Optimum selbst
// nach und prüft, dass der Server dieselbe Zahl meldet.

import { WebSocket } from 'ws';
import { analyze } from '../src/solver.js';

const PORT = process.env.PORT || 17399;
const URL = `ws://127.0.0.1:${PORT}`;

let errors = 0;
const fail = (m) => {
  console.error('FEHLER: ' + m);
  errors++;
};
const ok = (m) => console.log('  ✓ ' + m);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Client {
  constructor(name) {
    this.name = name;
    this.state = null;
    this.board = null;
    this.errors = [];
    this.id = null;
  }

  connect(code) {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(URL);
      this.ws.on('open', () => this.ws.send(JSON.stringify({ t: 'join', code, name: this.name })));
      this.ws.on('error', reject);
      this.ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.t === 'joined') {
          this.id = msg.playerId;
          this.code = msg.code;
          resolve(msg.code);
        } else if (msg.t === 'board') {
          this.board = msg.board;
          this.board.walls = Uint8Array.from(this.board.walls);
        } else if (msg.t === 'state') {
          this.state = msg.state;
        } else if (msg.t === 'error') {
          this.errors.push(msg.key);
        }
      });
    });
  }

  send(msg) {
    this.ws.send(JSON.stringify(msg));
  }

  /** Wartet, bis eine Bedingung auf dem Zustand zutrifft. */
  async until(pred, label, timeoutMs = 20000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      if (this.state && pred(this.state)) return this.state;
      await sleep(40);
    }
    throw new Error(`Timeout beim Warten auf: ${label}`);
  }
}

// --------------------------------------------------------------------------

const a = new Client('Alice');
const b = new Client('Bob');

const code = await a.connect();
console.log(`Raum ${code} eröffnet`);
await b.connect(code);

await a.until((s) => s.players.length === 2, 'zwei Spieler');
ok('beide Clients im Raum');
if (a.state.hostId !== a.id) fail('Alice sollte Gastgeberin sein');

// Nicht-Gastgeber darf nicht starten.
b.send({ t: 'start' });
await sleep(200);
if (!b.errors.includes('errHostStart')) fail('Start durch Nicht-Gastgeber wurde nicht abgelehnt');
else ok('Start durch Nicht-Gastgeber abgelehnt');

a.send({ t: 'settings', bidSeconds: 5, demoSeconds: 20 });
a.send({ t: 'start' });

await a.until((s) => s.phase === 'bidding', 'Bietphase');
await a.until(() => a.board !== null, 'Brettdaten');
ok('Spiel gestartet, Brett übertragen');

if (a.board.targets.length !== 17) fail(`17 Ziele erwartet, ${a.board.targets.length} bekommen`);

let solvedRounds = 0;
let perfectRounds = 0;

for (let round = 0; round < 3; round++) {
  const s = await a.until((x) => x.phase === 'bidding' && x.target, `Bietphase Runde ${round + 1}`);
  const startRobots = s.robots.slice();
  const target = s.target;
  const robot = target.vortex ? null : s.targetRobot;

  // Optimum unabhängig nachrechnen.
  // Brett statt nur Wände, damit Schrägen mitgerechnet werden; die Farben
  // kommen aus der Zustandsmeldung des Servers.
  const res = analyze(
    { walls: a.board.walls, diagonals: a.board.diagonals || null },
    startRobots,
    [target.cell],
    { maxDepth: 9, colors: a.state.robotIds }
  );
  const sol = res.lookup(target.cell, robot);
  if (!sol) {
    fail('Testclient findet keine Lösung — Aufgabe sollte lösbar sein');
    break;
  }

  // Bob bietet daneben (zu niedrig), Alice bietet das Optimum.
  b.send({ t: 'bid', n: Math.max(1, sol.length - 1) });
  await sleep(120);
  a.send({ t: 'bid', n: sol.length });

  // Ein Gebot darf nicht erhöht werden.
  a.errors.length = 0;
  a.send({ t: 'bid', n: sol.length + 3 });
  await sleep(200);
  if (!a.errors.includes('errOnlyLower')) fail('Erhöhen des eigenen Gebots wurde nicht abgelehnt');

  // Sanduhr abwarten -> Bob (niedrigeres Gebot) ist zuerst dran und scheitert.
  const demo1 = await a.until((x) => x.phase === 'demo', 'Vorführung');
  if (demo1.demo.playerId !== b.id) fail('der niedrigere Bieter müsste zuerst vorführen');
  else ok(`Runde ${round + 1}: niedrigster Bieter (${sol.length - 1}) führt zuerst vor`);

  // Bob macht irgendwelche Züge, bis sein Gebot aufgebraucht ist.
  for (let i = 0; i < 12; i++) {
    if (b.state.phase !== 'demo' || b.state.demo.playerId !== b.id) break;
    b.send({ t: 'move', robot: i % b.state.robotIds.length, dir: i % 4 });
    await sleep(60);
  }

  // Jetzt ist Alice dran. Bleiben Bobs Zufallszüge wirkungslos, ist sein Gebot
  // nicht aufgebraucht — dann endet sein Versuch erst nach der Vorführzeit (20 s).
  const demo2 = await a.until((x) => x.phase === 'demo' && x.demo.playerId === a.id, 'Alice führt vor', 30000);
  if (demo2.robots.join() !== startRobots.join()) fail('Roboter wurden vor dem nächsten Versuch nicht zurückgesetzt');
  else ok('Roboter nach Fehlversuch korrekt zurückgesetzt');

  // Ein Zug zurück, um undo zu testen.
  a.send({ t: 'move', robot: sol.moves[0][0], dir: sol.moves[0][1] });
  await sleep(120);
  a.send({ t: 'undo' });
  await sleep(150);
  if (a.state.demo.used !== 0) fail('undo hat den Zug nicht zurückgenommen');
  if (a.state.robots.join() !== startRobots.join()) fail('undo hat die Stellung nicht wiederhergestellt');
  else ok('Zug zurücknehmen funktioniert');

  // Fremde dürfen nicht ziehen.
  b.errors.length = 0;
  b.send({ t: 'move', robot: 0, dir: 0 });
  await sleep(150);
  if (!b.errors.includes('errNotYourTurn')) fail('Zug eines Unbeteiligten wurde nicht abgelehnt');

  // Optimale Lösung vorführen.
  for (const [r, d] of sol.moves) {
    a.send({ t: 'move', robot: r, dir: d });
    await sleep(70);
  }

  const rev = await a.until((x) => x.phase === 'reveal', 'Auflösung');
  if (!rev.reveal) fail('Auflösung fehlt');
  else {
    if (rev.reveal.winnerId !== a.id) fail('Alice sollte die Runde gewinnen');
    if (rev.reveal.optimum !== sol.length)
      fail(`Server meldet Optimum ${rev.reveal.optimum}, Testclient rechnet ${sol.length}`);
    else {
      ok(`Optimum stimmt überein (${sol.length} Züge) und wurde vorgeführt`);
      solvedRounds++;
      if (rev.reveal.perfect) perfectRounds++;
    }
    if (!rev.reveal.from) fail('Auflösung ohne Startstellung');
  }

  const alice = rev.players.find((p) => p.id === a.id);
  if (alice.score !== round + 1) fail(`Punktestand falsch: ${alice.score} statt ${round + 1}`);

  await a.until((x) => x.phase !== 'reveal', 'nächste Runde', 30000);
}

// Verlauf muss Ereignisse liefern, keine fertigen Sätze — sonst kann der
// Client ihn nicht übersetzen.
const logEntry = a.state.log.find((l) => l.key === 'logBid');
if (!logEntry) fail('Verlauf enthält kein strukturiertes Gebots-Ereignis');
else if (typeof logEntry.params?.n !== 'number') fail('Gebots-Ereignis ohne Zahl in params');
else if ('text' in logEntry) fail('Verlauf enthält noch fertige Sätze');
else ok('Verlauf kommt als übersetzbare Ereignisse');

// Chat
a.send({ t: 'chat', text: 'gg' });
await sleep(250);
if (!b.state.chat.some((c) => c.text === 'gg')) fail('Chat kam nicht an');
else ok('Chat funktioniert');

// Verbindungsabbruch
b.ws.close();
await sleep(600);
const after = a.state.players.find((p) => p.id === b.id);
if (after.connected) fail('getrennter Spieler wird noch als verbunden geführt');
else ok('Verbindungsabbruch erkannt');

a.ws.close();

console.log('---');
console.log(`Gespielte Runden : ${solvedRounds}`);
console.log(`davon im Optimum : ${perfectRounds}`);
console.log(`Fehler           : ${errors}`);
console.log(errors === 0 ? 'OK — End-to-End bestanden.' : 'FEHLGESCHLAGEN');
process.exit(errors === 0 ? 0 : 1);

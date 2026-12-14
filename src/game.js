// Spiel-Zustandsautomat für einen Raum.
//
// Phasen:  lobby -> bidding -> demo -> reveal -> (bidding | gameover)
//
// Der Server ist autoritativ: er kennt das Optimum, prüft jeden Zug und
// verwaltet alle Fristen. Clients bekommen nur, was sie sehen dürfen —
// das Optimum wird erst in der Auflösung mitgeschickt.

import { generateBoard, placeRobots, mulberry32, slide, occupancy, CELLS, CENTER } from './board.js';
import { analyze } from './solver.js';
import { revealMs } from './playback.js';

export const ROBOT_COLORS = ['red', 'green', 'blue', 'yellow', 'silver'];

const DEFAULTS = {
  bidSeconds: 60, // Sanduhr, startet mit dem ersten Gebot
  demoSeconds: 45, // Zeit zum Vorführen
  revealSeconds: 9, // Auflösung mindestens so lange; länger, wenn die Lösung zweimal laufen soll (src/playback.js)
  idleSeconds: 240, // wenn niemand bietet: Runde verwerfen
  silver: true, // fünfter Roboter
  scratchpad: false, // dürfen Spieler lokal probieren?
  targetsPerGame: 17,
  minOptimum: 2,
  maxOptimum: 6,
};

const now = () => Date.now();

/** Fehler als Schlüssel, damit der Client sie in seiner Sprache anzeigen kann. */
const err = (key, params = {}) => ({ key, params });

export class Room {
  constructor(code, opts = {}) {
    this.code = code;
    this.settings = { ...DEFAULTS, ...opts };
    this.players = new Map();
    this.hostId = null;
    this.phase = 'lobby';
    this.log = [];
    this.chat = [];
    this.board = null;
    this.boardId = 0;
    this.robots = [];
    this.roundStartRobots = [];
    this.target = null;
    this.solution = null; // { length, moves } — serverseitig
    this.pool = [];
    this.deadline = null;
    this.demo = null;
    this.reveal = null;
    this.round = 0;
    this.dirty = true;
    this.rng = mulberry32((Math.random() * 2 ** 32) >>> 0);
  }

  // --- Spieler ---------------------------------------------------------------

  addPlayer(id, name) {
    let p = this.players.get(id);
    if (p) {
      p.connected = true;
      if (name) p.name = name;
    } else {
      p = { id, name: name || 'Gast', score: 0, bid: null, bidAt: null, connected: true };
      this.players.set(id, p);
      this.note('logJoined', { name: p.name });
    }
    if (!this.hostId || !this.players.get(this.hostId)?.connected) this.hostId = p.id;
    this.dirty = true;
    return p;
  }

  disconnect(id) {
    const p = this.players.get(id);
    if (!p) return;
    p.connected = false;
    this.note('logLeft', { name: p.name });
    if (this.hostId === id) {
      const next = [...this.players.values()].find((x) => x.connected);
      this.hostId = next ? next.id : null;
    }
    // Wer gerade vorführen sollte und weg ist, verliert seinen Versuch.
    if (this.phase === 'demo' && this.demo?.playerId === id) this.failDemo('reasonLeft');
    this.dirty = true;
  }

  get activePlayers() {
    return [...this.players.values()].filter((p) => p.connected);
  }

  /**
   * Verlaufseintrag als Ereignis, nicht als fertiger Satz: Schlüssel + Werte.
   * Formuliert wird erst im Client — so liest jeder Mitspieler den Verlauf in
   * seiner eigenen Sprache.
   */
  note(key, params = {}) {
    this.log.push({ at: now(), key, params });
    if (this.log.length > 60) this.log.shift();
    this.dirty = true;
  }

  // --- Spielablauf -----------------------------------------------------------

  startGame() {
    this.board = generateBoard((Math.random() * 2 ** 32) >>> 0);
    this.boardId++;
    this.round = 0;
    for (const p of this.players.values()) p.score = 0;
    const ids = this.settings.silver ? ROBOT_COLORS : ROBOT_COLORS.slice(0, 4);
    this.robotIds = ids;
    const map = placeRobots(this.rng, this.board, ids);
    this.robots = ids.map((id) => map[id]);
    this.pool = this.board.targets.slice();
    // Wirbel-Plättchen nach hinten mischen, sonst kommt es zu früh.
    this.pool = this.shuffle(this.pool).slice(0, this.settings.targetsPerGame);
    this.note('logGameStarted');
    this.nextRound();
  }

  shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /** Sucht ein Zielplättchen, dessen Optimum im gewünschten Schwierigkeitsfenster liegt. */
  pickTarget() {
    const { minOptimum, maxOptimum } = this.settings;

    for (let attempt = 0; attempt < 6; attempt++) {
      // Tiefe 6 kostet Bruchteile einer Sekunde, Tiefe 8 kann mehrere Sekunden
      // dauern und würde den Server blockieren. Roboter neu würfeln ist billiger,
      // deshalb wird nur im letzten Versuch tiefer gesucht.
      const maxDepth = attempt < 5 ? 6 : 7;
      const res = analyze(
        this.board,
        this.robots,
        this.pool.map((t) => t.cell),
        { maxDepth, colors: this.robotIds }
      );

      const scored = [];
      for (const t of this.pool) {
        const robot = t.vortex ? null : this.robotIds.indexOf(t.color);
        if (!t.vortex && robot === -1) continue; // Farbe ohne Roboter (Silber aus)
        const sol = res.lookup(t.cell, robot);
        if (!sol || sol.length === 0) continue;
        scored.push({ target: t, robot, sol });
      }

      const inWindow = scored.filter((s) => s.sol.length >= minOptimum && s.sol.length <= maxOptimum);
      const usable = inWindow.length ? inWindow : scored.filter((s) => s.sol.length >= 1);
      if (usable.length) {
        const chosen = usable[Math.floor(this.rng() * usable.length)];
        return chosen;
      }

      // Keine brauchbare Aufgabe — Roboter neu würfeln und nochmal versuchen.
      const map = placeRobots(this.rng, this.board, this.robotIds);
      this.robots = this.robotIds.map((id) => map[id]);
      this.note('logReshuffled');
    }
    return null;
  }

  nextRound() {
    if (!this.pool.length) return this.endGame();

    const pick = this.pickTarget();
    if (!pick) return this.endGame();

    this.round++;
    this.target = pick.target;
    this.targetRobot = pick.robot;
    this.solution = pick.sol;
    this.pool = this.pool.filter((t) => t !== pick.target);
    this.roundStartRobots = this.robots.slice();

    for (const p of this.players.values()) {
      p.bid = null;
      p.bidAt = null;
    }
    this.demo = null;
    this.reveal = null;
    this.phase = 'bidding';
    this.deadline = now() + this.settings.idleSeconds * 1000;
    this.firstBidAt = null;
    this.note(this.target.vortex ? 'logRoundVortex' : 'logRound', {
      round: this.round,
      color: this.target.color,
      symbol: this.target.symbol,
    });
    this.dirty = true;
  }

  endGame() {
    this.phase = 'gameover';
    this.deadline = null;
    const best = Math.max(0, ...[...this.players.values()].map((p) => p.score));
    const winners = [...this.players.values()].filter((p) => p.score === best && best > 0);
    if (winners.length) this.note('logGameOver', { names: winners.map((w) => w.name).join(', '), score: best });
    else this.note('logGameOverPlain');
    this.dirty = true;
  }

  // --- Bieten ----------------------------------------------------------------

  bid(playerId, n) {
    if (this.phase !== 'bidding') return err('errNotBidding');
    const p = this.players.get(playerId);
    if (!p) return err('errUnknownPlayer');
    n = Math.floor(Number(n));
    if (!Number.isFinite(n) || n < 1 || n > 40) return err('errInvalidBid');
    // Offizielle Regel: ein einmal abgegebenes Gebot darf man nicht erhöhen.
    if (p.bid !== null && n >= p.bid) return err('errOnlyLower', { n: p.bid });

    p.bid = n;
    p.bidAt = now();
    this.note('logBid', { name: p.name, n });

    if (this.firstBidAt === null) {
      this.firstBidAt = now();
      this.deadline = now() + this.settings.bidSeconds * 1000;
      this.note('logTimer', { sec: this.settings.bidSeconds });
    }
    this.dirty = true;
    return null;
  }

  closeBidding() {
    const bidders = [...this.players.values()]
      .filter((p) => p.bid !== null)
      .sort((a, b) => a.bid - b.bid || a.bidAt - b.bidAt);

    if (!bidders.length) {
      this.note('logNoBids');
      this.reveal = { winnerId: null, optimum: this.solution.length, moves: this.solution.moves, from: this.roundStartRobots.slice(), skipped: true };
      this.phase = 'reveal';
      this.deadline = now() + this.revealDuration();
      this.dirty = true;
      return;
    }
    this.bidOrder = bidders.map((p) => p.id);
    this.demoIndex = -1;
    this.startNextDemo();
  }

  startNextDemo() {
    this.demoIndex++;
    // Roboter auf den Rundenstart zurücksetzen.
    this.robots = this.roundStartRobots.slice();

    while (this.demoIndex < this.bidOrder.length) {
      const p = this.players.get(this.bidOrder[this.demoIndex]);
      if (p && p.connected) break;
      this.demoIndex++;
    }
    if (this.demoIndex >= this.bidOrder.length) {
      this.note('logNobodySolved');
      this.reveal = { winnerId: null, optimum: this.solution.length, moves: this.solution.moves, from: this.roundStartRobots.slice() };
      this.phase = 'reveal';
      this.deadline = now() + this.revealDuration();
      this.dirty = true;
      return;
    }

    const p = this.players.get(this.bidOrder[this.demoIndex]);
    this.demo = { playerId: p.id, bid: p.bid, moves: [] };
    this.phase = 'demo';
    this.deadline = now() + this.settings.demoSeconds * 1000;
    this.note('logDemoStart', { name: p.name, bid: p.bid });
    this.dirty = true;
  }

  move(playerId, robot, dir) {
    if (this.phase !== 'demo') return err('errNotDemo');
    if (this.demo.playerId !== playerId) return err('errNotYourTurn');
    robot = Number(robot);
    dir = Number(dir);
    if (!(robot >= 0 && robot < this.robots.length) || !(dir >= 0 && dir < 4)) return err('errInvalidMove');

    const occ = occupancy(this.robots);
    const from = this.robots[robot];
    occ[from] = 0;
    const to = slide(this.board, occ, from, dir, this.robotIds[robot]);
    if (to === from) return err('errNoEffect');

    this.robots[robot] = to;
    this.demo.moves.push([robot, dir]);
    this.dirty = true;

    if (this.reachedGoal()) {
      this.succeedDemo();
    } else if (this.demo.moves.length >= this.demo.bid) {
      this.failDemo('reasonBidUsed');
    }
    return null;
  }

  undoMove(playerId) {
    if (this.phase !== 'demo' || this.demo.playerId !== playerId) return err('errNotPossible');
    if (!this.demo.moves.length) return err('errNothingToUndo');
    // Neu aufbauen ist einfacher (und sicherer) als einen Zug zu invertieren.
    this.demo.moves.pop();
    this.robots = this.roundStartRobots.slice();
    for (const [r, d] of this.demo.moves) {
      const occ = occupancy(this.robots);
      occ[this.robots[r]] = 0;
      this.robots[r] = slide(this.board, occ, this.robots[r], d, this.robotIds[r]);
    }
    this.dirty = true;
    return null;
  }

  reachedGoal() {
    if (this.target.vortex) return this.robots.includes(this.target.cell);
    return this.robots[this.targetRobot] === this.target.cell;
  }

  succeedDemo() {
    const p = this.players.get(this.demo.playerId);
    p.score++;
    const used = this.demo.moves.length;
    this.note('logSolved', { name: p.name, n: used });
    this.reveal = {
      winnerId: p.id,
      used,
      optimum: this.solution.length,
      moves: this.solution.moves,
      from: this.roundStartRobots.slice(),
      perfect: used === this.solution.length,
    };
    // Offizielle Regel: die Roboter bleiben stehen, wo die Lösung sie hinterlässt.
    this.phase = 'reveal';
    this.deadline = now() + this.revealDuration();
    this.dirty = true;
  }

  /** Auflösung so lange, dass die kürzeste Lösung vollständig zweimal läuft. */
  revealDuration() {
    return revealMs(this.settings.revealSeconds, this.solution?.moves?.length ?? 0);
  }

  failDemo(reason) {
    const p = this.players.get(this.demo.playerId);
    if (p) this.note('logFailed', { name: p.name, reason });
    this.startNextDemo();
  }

  giveUp(playerId) {
    if (this.phase !== 'demo' || this.demo.playerId !== playerId) return 'Nicht möglich.';
    this.failDemo('reasonGaveUp');
    return null;
  }

  // --- Zeitsteuerung ---------------------------------------------------------

  /**
   * Wer allein spielt, muss nicht auf die Uhr warten: Ein Klick auf den
   * Zeitbalken beendet die laufende Sanduhr oder die Auflösung sofort. Mit
   * Mitspielern geht das nicht — die könnten noch grübeln oder zusehen.
   * Die Vorführzeit ist ausgenommen: Wer dort fertig ist, hat das Ziel
   * erreicht, und wer aufhören will, hat „Aufgeben“.
   */
  skipWait(playerId) {
    const active = this.activePlayers;
    if (active.length !== 1 || active[0].id !== playerId) return err('errSkipSolo');
    if (this.phase === 'bidding' && this.firstBidAt !== null) {
      this.closeBidding();
    } else if (this.phase === 'reveal') {
      this.nextRound();
    } else {
      return err('errNotPossible');
    }
    this.dirty = true;
    return null;
  }

  tick() {
    if (!this.deadline || now() < this.deadline) return;
    if (this.phase === 'bidding') {
      if (this.firstBidAt === null) {
        this.note('logIdle');
        this.reveal = { winnerId: null, optimum: this.solution.length, moves: this.solution.moves, from: this.roundStartRobots.slice(), skipped: true };
        this.phase = 'reveal';
        this.deadline = now() + this.revealDuration();
      } else {
        this.closeBidding();
      }
    } else if (this.phase === 'demo') {
      this.failDemo('reasonTimeout');
    } else if (this.phase === 'reveal') {
      this.nextRound();
    }
    this.dirty = true;
  }

  // --- Serialisierung --------------------------------------------------------

  boardPayload() {
    return {
      id: this.boardId,
      walls: Array.from(this.board.walls),
      // Nur mitschicken, wenn es welche gibt — spart bei den allermeisten
      // Brettern 256 Zahlen in jeder Brettnachricht.
      diagonals: this.board.diagonals ? Array.from(this.board.diagonals) : null,
      targets: this.board.targets,
      quadrants: this.board.quadrants,
    };
  }

  /**
   * Das bisher niedrigste Gebot — bei Gleichstand das frühere, wie beim
   * Vorführen. Steht während des Bietens in der Brettmitte.
   */
  bidLeader() {
    let best = null;
    for (const p of this.players.values()) {
      if (p.bid === null) continue;
      if (!best || p.bid < best.bid || (p.bid === best.bid && p.bidAt < best.bidAt)) best = p;
    }
    return best ? { id: best.id, bid: best.bid } : null;
  }

  statePayload() {
    const revealing = this.phase === 'reveal' || this.phase === 'gameover';
    return {
      code: this.code,
      phase: this.phase,
      round: this.round,
      hostId: this.hostId,
      boardId: this.boardId,
      settings: this.settings,
      robotIds: this.robotIds ?? ROBOT_COLORS,
      robots: this.robots,
      target: this.target,
      targetRobot: this.targetRobot ?? null,
      targetsLeft: this.pool.length,
      deadline: this.deadline,
      serverTime: now(),
      timerRunning: this.phase !== 'bidding' || this.firstBidAt !== null,
      players: [...this.players.values()].map((p) => ({
        id: p.id,
        name: p.name,
        score: p.score,
        bid: p.bid,
        connected: p.connected,
      })),
      demo: this.demo ? { playerId: this.demo.playerId, bid: this.demo.bid, used: this.demo.moves.length } : null,
      bidLeader: this.phase === 'bidding' ? this.bidLeader() : null,
      reveal: revealing ? this.reveal : null,
      log: this.log.slice(-14),
      chat: this.chat.slice(-40),
    };
  }
}

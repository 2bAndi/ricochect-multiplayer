// Prüft das Abkürzen der Wartezeit (Klick auf den Zeitbalken).
//
//   node test/skip-test.js
//
// Allein am Tisch darf man die laufende Sanduhr und die Auflösung beenden.
// Mit Mitspielern nicht — die könnten noch grübeln oder zusehen.

import { Room } from '../src/game.js';

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'ok  ' : 'FEHLER'}  ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
};

const room = new Room('TEST');
room.addPlayer('a', 'Ann');
room.startGame();
check('Partie beginnt mit Bieten', room.phase === 'bidding', room.phase);

let e = room.skipWait('a');
check('ohne Gebot läuft keine Sanduhr — nichts abzukürzen', e?.key === 'errNotPossible', JSON.stringify(e));

room.bid('a', 9);
e = room.skipWait('a');
check('allein: Sanduhr abkürzen startet die Vorführung', !e && room.phase === 'demo', `${JSON.stringify(e)} / ${room.phase}`);

e = room.skipWait('a');
check('Vorführzeit lässt sich nicht abkürzen', e?.key === 'errNotPossible', JSON.stringify(e));

room.giveUp('a');
check('nach dem Aufgeben kommt die Auflösung', room.phase === 'reveal', room.phase);
const round = room.round;
e = room.skipWait('a');
check(
  'allein: Auflösung abkürzen startet die nächste Runde',
  !e && room.phase === 'bidding' && room.round === round + 1,
  `${JSON.stringify(e)} / ${room.phase} / Runde ${room.round}`
);

room.addPlayer('b', 'Bo');
room.bid('a', 9);
e = room.skipWait('a');
check('mit Mitspieler: abgelehnt', e?.key === 'errSkipSolo' && room.phase === 'bidding', `${JSON.stringify(e)} / ${room.phase}`);
e = room.skipWait('b');
check('auch der Mitspieler darf nicht', e?.key === 'errSkipSolo', JSON.stringify(e));

room.disconnect('b');
e = room.skipWait('a');
check('Mitspieler gegangen: wieder erlaubt', !e && room.phase === 'demo', `${JSON.stringify(e)} / ${room.phase}`);

console.log(failures ? `\n${failures} Fehler.` : '\nAlles in Ordnung.');
process.exit(failures ? 1 : 0);

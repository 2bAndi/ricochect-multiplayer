// Prüft, was der Server für die Anzeigetafel in der Brettmitte mitschickt.
//
//   node test/center-test.js
//
// Während des Bietens steht dort das bisher niedrigste Gebot. Bei Gleichstand
// zählt das frühere — genau wie bei der Reihenfolge des Vorführens.

import { Room } from '../src/game.js';

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'ok  ' : 'FEHLER'}  ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const room = new Room('TAFEL');
room.addPlayer('a', 'Ann');
room.addPlayer('b', 'Bo');
room.addPlayer('c', 'Cem');
room.startGame();

let s = room.statePayload();
check('vor dem ersten Gebot: kein Bestgebot', s.bidLeader === null, JSON.stringify(s.bidLeader));

room.bid('a', 7);
s = room.statePayload();
check('erstes Gebot ist Bestgebot', s.bidLeader?.id === 'a' && s.bidLeader.bid === 7, JSON.stringify(s.bidLeader));

await sleep(5);
room.bid('b', 5);
s = room.statePayload();
check('niedrigeres Gebot übernimmt', s.bidLeader?.id === 'b' && s.bidLeader.bid === 5, JSON.stringify(s.bidLeader));

await sleep(5);
room.bid('c', 5);
s = room.statePayload();
check('Gleichstand: das frühere Gebot bleibt vorn', s.bidLeader?.id === 'b', JSON.stringify(s.bidLeader));

await sleep(5);
room.bid('a', 4);
s = room.statePayload();
check('eigenes Gebot gesenkt: wieder vorn', s.bidLeader?.id === 'a' && s.bidLeader.bid === 4, JSON.stringify(s.bidLeader));

room.closeBidding();
s = room.statePayload();
check('in der Vorführung kein Bestgebot mehr', s.phase === 'demo' && s.bidLeader === null, `${s.phase} ${JSON.stringify(s.bidLeader)}`);
check('Vorführung beginnt beim Bestgebot', s.demo?.playerId === 'a', JSON.stringify(s.demo));

console.log(failures ? `\n${failures} Fehler.` : '\nAlles in Ordnung.');
process.exit(failures ? 1 : 0);

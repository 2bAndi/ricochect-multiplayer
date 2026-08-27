// Sprachen. Jeder Client wählt seine eigene — der Server schickt keine fertigen
// Sätze, sondern Ereignisse (Schlüssel + Werte), die hier formuliert werden.
// Dadurch sieht jeder Mitspieler den Verlauf in seiner Sprache.
//
// Eine Sprache ergänzen: Block kopieren, übersetzen, in LANGS eintragen.
// Fehlende Schlüssel fallen automatisch auf Deutsch zurück.

export const LANGS = [
  { id: 'de', label: 'Deutsch' },
  { id: 'en', label: 'English' },
  { id: 'da', label: 'Dansk' },
];

const de = {
  // Startbildschirm
  tagline: 'Alle grübeln gleichzeitig. Wer die kürzeste Lösung sieht, bietet — und muss sie vorführen.',
  yourName: 'Dein Name',
  namePlaceholder: 'z.B. Andreas',
  createRoom: 'Neuen Raum eröffnen',
  or: 'oder',
  codePlaceholder: 'CODE',
  joinRoom: 'Beitreten',
  needCode: 'Bitte einen Raumcode eingeben.',
  rulesSummary: 'Kurzregeln',
  rule1: 'Roboter fahren immer geradeaus bis zu einer Wand oder einem anderen Roboter — anhalten kann man sie nicht.',
  rule2: 'Ein Zug ist ein Zug, egal wie weit. Entfernung kostet nichts.',
  rule3: 'Du darfst alle Roboter bewegen, nicht nur den Zielroboter — die anderen sind deine Prellböcke.',
  rule4: 'Beim Wirbel zählt jeder beliebige Roboter, auch der silberne.',
  rule5: 'Ein Gebot lässt sich nur senken, nie erhöhen. Wer am wenigsten bietet, führt zuerst vor.',

  // Rahmen
  room: 'Raum',
  copyLink: 'Link kopieren',
  copied: 'Kopiert!',
  players: 'Spieler',
  history: 'Verlauf',
  chatPlaceholder: 'Nachricht…',
  host: 'Gastgeber',
  appearance: 'Darstellung',
  language: 'Sprache',
  themeBoard: 'Original-Brett',
  themeDark: 'Dunkles Brett',
  disconnected: 'Verbindung getrennt — versuche neu…',

  // Phasen
  phaseLobby: 'Lobby',
  phaseThinking: 'Alle grübeln',
  phaseTimer: 'Sanduhr läuft',
  phaseDemo: 'Vorführung',
  phaseReveal: 'Auflösung',
  phaseOver: 'Spiel beendet',
  roundLine: 'Runde {round} · {phase}',
  tilesLeft: 'noch {n} Plättchen im Stapel',
  quadrants: 'Quadranten {list}',

  // Zielplättchen
  vortex: 'Wirbel',
  targetOn: '{color} auf {symbol}',
  hintVortex: 'Jeder beliebige Roboter darf hierher.',
  hintColor: 'Nur der {adj} Roboter zählt.',

  // Lobby
  lobbyHost: "Teile den Raumcode <b>{code}</b>, dann geht's los.",
  lobbyGuest: 'Warte auf den Gastgeber. Raumcode: <b>{code}</b>',
  silverRobot: 'Silberner Roboter',
  hourglassSec: 'Sanduhr (s)',
  demoSec: 'Vorführzeit (s)',
  startGame: 'Spiel starten',

  // Bieten
  bidPrompt: 'Wie viele Züge brauchst du? Ansage ist bindend — erst komplett durchrechnen.',
  yourBid: 'Dein Gebot: <b>{n}</b>. Senken geht, erhöhen nicht.',
  morePlaceholder: 'mehr…',
  bidButton: 'Bieten',

  // Vorführung
  demoYou: 'Du führst vor: <b>{used} / {bid}</b> Zügen verbraucht.',
  demoHow: 'Roboter anklicken (oder Taste 1–{n}), dann Pfeiltasten oder Zielfeld anklicken.',
  undoMove: 'Zug zurück',
  giveUp: 'Aufgeben',
  demoOther: '<b>{name}</b> führt vor — {used} von {bid} Zügen.',

  // Auflösung
  revealSkipped: 'Aufgabe verworfen.',
  revealNobody: 'Niemand hat es geschafft.',
  revealWinner: '<b>{name}</b> löst es in {n} {moves}',
  revealPerfect: ' — das war das Optimum!',
  revealOptimum: 'Kürzeste mögliche Lösung: <b>{n} {moves}</b>',
  playbackPos: ' — Zug {i} von {n}',
  newGame: 'Neues Spiel',

  // Zähleinheiten
  move_one: 'Zug',
  move_other: 'Züge',

  // Farben und Symbole
  colorRed: 'Rot',
  colorGreen: 'Grün',
  colorBlue: 'Blau',
  colorYellow: 'Gelb',
  colorSilver: 'Silber',
  adjRed: 'rote',
  adjGreen: 'grüne',
  adjBlue: 'blaue',
  adjYellow: 'gelbe',
  adjSilver: 'silberne',
  symbolCircle: 'Kreis',
  symbolTriangle: 'Dreieck',
  symbolSquare: 'Quadrat',
  symbolHexagon: 'Sechseck',
  symbolVortex: 'Wirbel',

  // Verlauf (Ereignisse vom Server)
  logJoined: '{name} ist beigetreten.',
  logLeft: '{name} hat die Verbindung verloren.',
  logGameStarted: 'Neues Spiel gestartet.',
  logSettings: 'Einstellungen geändert.',
  logReshuffled: 'Keine passende Aufgabe — Roboter neu aufgestellt.',
  logRound: 'Runde {round}: {target}.',
  logRoundVortex: 'Runde {round}: Wirbel — jeder Roboter zählt.',
  logBid: '{name} bietet {n}.',
  logTimer: 'Sanduhr läuft — {sec} Sekunden.',
  logNoBids: 'Niemand hat geboten — Aufgabe wird verworfen.',
  logIdle: 'Zu lange niemand geboten — neue Aufgabe.',
  logDemoStart: '{name} führt vor ({bid} {moves}).',
  logSolved: '{name} löst die Aufgabe in {n} {moves} und bekommt das Plättchen.',
  logFailed: '{name} scheitert ({reason}).',
  logNobodySolved: 'Niemand konnte die Aufgabe lösen.',
  logGameOver: 'Spiel vorbei — {names} gewinnt mit {score} Plättchen.',
  logGameOverPlain: 'Spiel vorbei.',
  reasonTimeout: 'Zeit abgelaufen',
  reasonBidUsed: 'Gebot aufgebraucht',
  reasonGaveUp: 'aufgegeben',
  reasonLeft: 'Verbindung verloren',

  // Fehlermeldungen vom Server
  errNoRoom: 'Raum {code} gibt es nicht.',
  errHostStart: 'Nur der Gastgeber kann starten.',
  errHostSettings: 'Nur der Gastgeber kann Einstellungen ändern.',
  errNotBidding: 'Gerade wird nicht geboten.',
  errUnknownPlayer: 'Unbekannter Spieler.',
  errInvalidBid: 'Ungültiges Gebot.',
  errOnlyLower: 'Du kannst dein Gebot nur senken (aktuell {n}).',
  errNotDemo: 'Gerade wird nicht vorgeführt.',
  errNotYourTurn: 'Du bist nicht dran.',
  errInvalidMove: 'Ungültiger Zug.',
  errNoEffect: 'Dieser Zug bewirkt nichts.',
  errNothingToUndo: 'Nichts zurückzunehmen.',
  errNotPossible: 'Nicht möglich.',
};

const en = {
  tagline: 'Everyone thinks at once. Whoever sees the shortest solution bids — and then has to show it.',
  yourName: 'Your name',
  namePlaceholder: 'e.g. Andreas',
  createRoom: 'Create a new room',
  or: 'or',
  codePlaceholder: 'CODE',
  joinRoom: 'Join',
  needCode: 'Please enter a room code.',
  rulesSummary: 'Rules in brief',
  rule1: 'Robots always travel in a straight line until they hit a wall or another robot — you cannot stop them midway.',
  rule2: 'A move is a move, however far it goes. Distance costs nothing.',
  rule3: 'You may move every robot, not just the target one — the others are your blockers.',
  rule4: 'On the vortex any robot counts, including the silver one.',
  rule5: 'A bid can only be lowered, never raised. The lowest bidder demonstrates first.',

  room: 'Room',
  copyLink: 'Copy link',
  copied: 'Copied!',
  players: 'Players',
  history: 'History',
  chatPlaceholder: 'Message…',
  host: 'host',
  appearance: 'Appearance',
  language: 'Language',
  themeBoard: 'Original board',
  themeDark: 'Dark board',
  disconnected: 'Connection lost — reconnecting…',

  phaseLobby: 'Lobby',
  phaseThinking: 'Everyone thinking',
  phaseTimer: 'Timer running',
  phaseDemo: 'Demonstration',
  phaseReveal: 'Solution',
  phaseOver: 'Game over',
  roundLine: 'Round {round} · {phase}',
  tilesLeft: '{n} chips left in the stack',
  quadrants: 'Quadrants {list}',

  vortex: 'Vortex',
  targetOn: '{color} on {symbol}',
  hintVortex: 'Any robot may reach this space.',
  hintColor: 'Only the {adj} robot counts.',

  lobbyHost: 'Share the room code <b>{code}</b> and off you go.',
  lobbyGuest: 'Waiting for the host. Room code: <b>{code}</b>',
  silverRobot: 'Silver robot',
  hourglassSec: 'Timer (s)',
  demoSec: 'Demo time (s)',
  startGame: 'Start game',

  bidPrompt: 'How many moves do you need? A bid is binding — work it out fully first.',
  yourBid: 'Your bid: <b>{n}</b>. You can lower it, never raise it.',
  morePlaceholder: 'more…',
  bidButton: 'Bid',

  demoYou: "You're demonstrating: <b>{used} / {bid}</b> moves used.",
  demoHow: 'Click a robot (or press 1–{n}), then use the arrow keys or click the destination.',
  undoMove: 'Undo move',
  giveUp: 'Give up',
  demoOther: '<b>{name}</b> is demonstrating — {used} of {bid} moves.',

  revealSkipped: 'Target discarded.',
  revealNobody: 'Nobody managed it.',
  revealWinner: '<b>{name}</b> solves it in {n} {moves}',
  revealPerfect: ' — that was the optimum!',
  revealOptimum: 'Shortest possible solution: <b>{n} {moves}</b>',
  playbackPos: ' — move {i} of {n}',
  newGame: 'New game',

  move_one: 'move',
  move_other: 'moves',

  colorRed: 'Red',
  colorGreen: 'Green',
  colorBlue: 'Blue',
  colorYellow: 'Yellow',
  colorSilver: 'Silver',
  adjRed: 'red',
  adjGreen: 'green',
  adjBlue: 'blue',
  adjYellow: 'yellow',
  adjSilver: 'silver',
  symbolCircle: 'Circle',
  symbolTriangle: 'Triangle',
  symbolSquare: 'Square',
  symbolHexagon: 'Hexagon',
  symbolVortex: 'Vortex',

  logJoined: '{name} joined.',
  logLeft: '{name} lost the connection.',
  logGameStarted: 'New game started.',
  logSettings: 'Settings changed.',
  logReshuffled: 'No suitable target — robots reshuffled.',
  logRound: 'Round {round}: {target}.',
  logRoundVortex: 'Round {round}: vortex — any robot counts.',
  logBid: '{name} bids {n}.',
  logTimer: 'Timer running — {sec} seconds.',
  logNoBids: 'Nobody bid — target discarded.',
  logIdle: 'Nobody bid for too long — new target.',
  logDemoStart: '{name} is demonstrating ({bid} {moves}).',
  logSolved: '{name} solves it in {n} {moves} and takes the chip.',
  logFailed: '{name} fails ({reason}).',
  logNobodySolved: 'Nobody could solve it.',
  logGameOver: 'Game over — {names} wins with {score} chips.',
  logGameOverPlain: 'Game over.',
  reasonTimeout: 'out of time',
  reasonBidUsed: 'bid used up',
  reasonGaveUp: 'gave up',
  reasonLeft: 'lost connection',

  errNoRoom: 'Room {code} does not exist.',
  errHostStart: 'Only the host can start.',
  errHostSettings: 'Only the host can change settings.',
  errNotBidding: 'Bidding is not open right now.',
  errUnknownPlayer: 'Unknown player.',
  errInvalidBid: 'Invalid bid.',
  errOnlyLower: 'You can only lower your bid (currently {n}).',
  errNotDemo: 'No demonstration is running.',
  errNotYourTurn: "It's not your turn.",
  errInvalidMove: 'Invalid move.',
  errNoEffect: 'That move does nothing.',
  errNothingToUndo: 'Nothing to undo.',
  errNotPossible: 'Not possible.',
};

const da = {
  tagline: 'Alle tænker samtidig. Den, der ser den korteste løsning, byder — og skal så vise den.',
  yourName: 'Dit navn',
  namePlaceholder: 'f.eks. Andreas',
  createRoom: 'Opret nyt rum',
  or: 'eller',
  codePlaceholder: 'KODE',
  joinRoom: 'Deltag',
  needCode: 'Indtast venligst en rumkode.',
  rulesSummary: 'Regler kort fortalt',
  rule1: 'Robotter kører altid lige ud, indtil de rammer en væg eller en anden robot — de kan ikke stoppes undervejs.',
  rule2: 'Et træk er et træk, uanset hvor langt det går. Afstand koster ingenting.',
  rule3: 'Du må flytte alle robotter, ikke kun målrobotten — de andre er dine stoppeklodser.',
  rule4: 'Ved hvirvlen tæller enhver robot, også den sølvfarvede.',
  rule5: 'Et bud kan kun sænkes, aldrig hæves. Den, der byder lavest, viser først.',

  room: 'Rum',
  copyLink: 'Kopiér link',
  copied: 'Kopieret!',
  players: 'Spillere',
  history: 'Historik',
  chatPlaceholder: 'Besked…',
  host: 'vært',
  appearance: 'Udseende',
  language: 'Sprog',
  themeBoard: 'Originalbræt',
  themeDark: 'Mørkt bræt',
  disconnected: 'Forbindelsen er afbrudt — prøver igen…',

  phaseLobby: 'Lobby',
  phaseThinking: 'Alle tænker',
  phaseTimer: 'Timeglasset løber',
  phaseDemo: 'Fremvisning',
  phaseReveal: 'Løsning',
  phaseOver: 'Spillet er slut',
  roundLine: 'Runde {round} · {phase}',
  tilesLeft: '{n} brikker tilbage i bunken',
  quadrants: 'Kvadranter {list}',

  vortex: 'Hvirvel',
  targetOn: '{color} på {symbol}',
  hintVortex: 'Enhver robot må nå dette felt.',
  hintColor: 'Kun den {adj} robot tæller.',

  lobbyHost: 'Del rumkoden <b>{code}</b>, så går det løs.',
  lobbyGuest: 'Venter på værten. Rumkode: <b>{code}</b>',
  silverRobot: 'Sølvrobot',
  hourglassSec: 'Timeglas (s)',
  demoSec: 'Fremvisningstid (s)',
  startGame: 'Start spil',

  bidPrompt: 'Hvor mange træk skal du bruge? Et bud er bindende — regn det helt igennem først.',
  yourBid: 'Dit bud: <b>{n}</b>. Du kan sænke det, men ikke hæve det.',
  morePlaceholder: 'flere…',
  bidButton: 'Byd',

  demoYou: 'Du viser: <b>{used} / {bid}</b> træk brugt.',
  demoHow: 'Klik på en robot (eller tryk 1–{n}), og brug så piletasterne eller klik på målfeltet.',
  undoMove: 'Fortryd træk',
  giveUp: 'Giv op',
  demoOther: '<b>{name}</b> viser — {used} af {bid} træk.',

  revealSkipped: 'Målet blev kasseret.',
  revealNobody: 'Ingen klarede den.',
  revealWinner: '<b>{name}</b> løser den på {n} {moves}',
  revealPerfect: ' — det var optimum!',
  revealOptimum: 'Korteste mulige løsning: <b>{n} {moves}</b>',
  playbackPos: ' — træk {i} af {n}',
  newGame: 'Nyt spil',

  move_one: 'træk',
  move_other: 'træk',

  colorRed: 'Rød',
  colorGreen: 'Grøn',
  colorBlue: 'Blå',
  colorYellow: 'Gul',
  colorSilver: 'Sølv',
  adjRed: 'røde',
  adjGreen: 'grønne',
  adjBlue: 'blå',
  adjYellow: 'gule',
  adjSilver: 'sølvfarvede',
  symbolCircle: 'Cirkel',
  symbolTriangle: 'Trekant',
  symbolSquare: 'Firkant',
  symbolHexagon: 'Sekskant',
  symbolVortex: 'Hvirvel',

  logJoined: '{name} er kommet med.',
  logLeft: '{name} mistede forbindelsen.',
  logGameStarted: 'Nyt spil startet.',
  logSettings: 'Indstillinger ændret.',
  logReshuffled: 'Ingen egnet opgave — robotterne er stillet op på ny.',
  logRound: 'Runde {round}: {target}.',
  logRoundVortex: 'Runde {round}: hvirvel — enhver robot tæller.',
  logBid: '{name} byder {n}.',
  logTimer: 'Timeglasset løber — {sec} sekunder.',
  logNoBids: 'Ingen bød — målet kasseres.',
  logIdle: 'Ingen bød længe nok — nyt mål.',
  logDemoStart: '{name} viser ({bid} {moves}).',
  logSolved: '{name} løser den på {n} {moves} og får brikken.',
  logFailed: '{name} mislykkes ({reason}).',
  logNobodySolved: 'Ingen kunne løse opgaven.',
  logGameOver: 'Spillet er slut — {names} vinder med {score} brikker.',
  logGameOverPlain: 'Spillet er slut.',
  reasonTimeout: 'tiden løb ud',
  reasonBidUsed: 'buddet er brugt op',
  reasonGaveUp: 'gav op',
  reasonLeft: 'mistede forbindelsen',

  errNoRoom: 'Rummet {code} findes ikke.',
  errHostStart: 'Kun værten kan starte.',
  errHostSettings: 'Kun værten kan ændre indstillinger.',
  errNotBidding: 'Der bydes ikke lige nu.',
  errUnknownPlayer: 'Ukendt spiller.',
  errInvalidBid: 'Ugyldigt bud.',
  errOnlyLower: 'Du kan kun sænke dit bud (aktuelt {n}).',
  errNotDemo: 'Der vises ikke lige nu.',
  errNotYourTurn: 'Det er ikke din tur.',
  errInvalidMove: 'Ugyldigt træk.',
  errNoEffect: 'Det træk gør ingenting.',
  errNothingToUndo: 'Der er intet at fortryde.',
  errNotPossible: 'Ikke muligt.',
};

export const STRINGS = { de, en, da };

/** Baut die Übersetzungsfunktion für eine Sprache. Fehlende Schlüssel: Deutsch. */
export function makeT(lang) {
  const table = STRINGS[lang] || de;
  return function t(key, params = {}) {
    let s = table[key] ?? de[key];
    if (s === undefined) return key; // sichtbar, statt still zu verschwinden
    for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, v);
    return s;
  };
}

/** Vorauswahl aus der Browsersprache, sonst Deutsch. */
export function detectLang() {
  for (const tag of navigator.languages || [navigator.language || '']) {
    const base = String(tag).slice(0, 2).toLowerCase();
    if (STRINGS[base]) return base;
  }
  return 'de';
}

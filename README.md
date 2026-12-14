# Ricochet Robots — Online

Mehrspieler-Umsetzung von *Ricochet Robots* / *Rasende Roboter*: alle grübeln
gleichzeitig über derselben Stellung, wer die kürzeste Lösung sieht, bietet —
und muss sie dann vorführen.

Der Server kennt zu jeder Aufgabe die **beweisbar minimale Zügezahl**. Nach
jeder Runde wird sie aufgedeckt und die optimale Lösung auf dem Brett
abgespielt. Genau das ist am Tisch unmöglich und der eigentliche Gewinn der
digitalen Fassung: Du siehst sofort, wie weit du vom Optimum weg warst.

---

## Schnellstart

```bash
npm install
npm start
```

Dann `http://localhost:17384` öffnen, Namen eintragen, **Neuen Raum eröffnen**.
Der Raumcode steht oben rechts; alle anderen tragen ihn beim Beitreten ein oder
öffnen den kopierten Link.

Anderer Port:

```bash
PORT=3000 npm start
```

Nötig ist nur Node ≥ 18. Einzige Abhängigkeit ist `ws`.

---

## Zusammen spielen

**Im selben Netz.** Der Server lauscht auf allen Schnittstellen — es ist
nichts umzustellen. Beim Start gibt er die Adressen aus, unter denen er
erreichbar ist:

```
  Auf diesem Rechner   http://localhost:17384
  Im Netzwerk          http://192.168.1.42:17384   (WLAN)
```

Die Mitspieler öffnen die Netzwerk-Adresse. Für einen Spieleabend im WLAN
reicht das.

Kommt dort niemand durch, liegt es unter Windows fast immer an der Firewall.
Beim allerersten Start fragt Windows, ob Node.js Netzwerkzugriff bekommen soll
— dort muss **private Netzwerke** angehakt sein. Wurde die Frage weggeklickt,
holt man das in einer PowerShell **als Administrator** nach:

```powershell
New-NetFirewallRule -DisplayName "Ricochet Robots" -Direction Inbound `
  -Protocol TCP -LocalPort 17384 -Action Allow -Profile Private
```

Zweite Stolperfalle: Windows muss das Netz als *privat* einstufen, sonst
blockiert es eingehende Verbindungen grundsätzlich. Prüfen und ändern:

```powershell
Get-NetConnectionProfile
Set-NetConnectionProfile -InterfaceAlias "WLAN" -NetworkCategory Private
```

Wenn mehrere Adressen ausgegeben werden, ist die mit `192.168.` in aller Regel
die richtige — die übrigen stammen von Docker, WSL oder einem VPN.

**Übers Internet.** Zwei Wege:

*Schnell und temporär* — ein Tunneldienst wie `cloudflared` oder `ngrok`:

```bash
npm start
cloudflared tunnel --url http://localhost:17384
```

Der Dienst gibt eine öffentliche HTTPS-Adresse aus. Der Client erkennt
automatisch, dass er dann `wss://` statt `ws://` sprechen muss.

*Dauerhaft* — auf einem kleinen Server hinter einem Reverse Proxy. Wichtig ist
nur, dass der Proxy WebSocket-Upgrades durchreicht. Mit Caddy genügt:

```
robots.example.com {
    reverse_proxy localhost:17384
}
```

Mit nginx:

```nginx
location / {
    proxy_pass http://127.0.0.1:17384;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 3600s;
}
```

Als Dienst (systemd, `/etc/systemd/system/ricochet.service`):

```ini
[Unit]
Description=Ricochet Robots
After=network.target

[Service]
WorkingDirectory=/opt/ricochet-robots-online
ExecStart=/usr/bin/node server.js
Environment=PORT=17384
Restart=always
User=ricochet

[Install]
WantedBy=multi-user.target
```

Der Server hält alles im Arbeitsspeicher — kein Datenbank-Setup, aber ein
Neustart beendet auch laufende Partien. Räume ohne Verbindung werden nach drei
Stunden aufgeräumt.

---

## Spielen

**Bieten.** Sobald das Zielplättchen aufgedeckt ist, grübeln alle gleichzeitig.
Wer eine Lösung hat, klickt die Zügezahl an. Das erste Gebot startet die
Sanduhr (Standard 60 s). Ein eigenes Gebot lässt sich **nur senken**, nie
erhöhen — wie im Original.

**Vorführen.** Nach Ablauf der Sanduhr ist der niedrigste Bieter dran. Roboter
anklicken oder mit Taste `1`–`5` auswählen, dann Pfeiltasten, `WASD` oder
direkt auf das erreichbare Zielfeld klicken (die gestrichelten Umrisse zeigen,
wo der Roboter zum Stehen käme). Wer sein Gebot aufbraucht, ohne das Ziel zu erreichen, hat
verloren — die Roboter springen zurück und der nächsthöhere Bieter darf ran.

**Danach.** Nach einer erfolgreichen Lösung bleiben die Roboter stehen, wo sie
gelandet sind; das ist die Ausgangsstellung der nächsten Runde. Wer das Ziel
erreicht, bekommt das Plättchen. Nach 17 Plättchen gewinnt, wer die meisten hat.

**Auflösung.** Nach jeder Runde wird die kürzeste Lösung **zweimal** vollständig
vorgeführt; der Zähler zeigt Zug und Durchgang. Die Auflösung dauert dafür so
lange wie nötig (mindestens 9 s, bei sieben Zügen rund 21 s). Den Zeitplan
teilen sich Server und Client in `src/playback.js` — dort lässt sich auch die
Zahl der Durchgänge ändern.

**Der silberne Roboter** ist ein reiner Prellbock — er hat keine eigenen Ziele.
Nur beim **Wirbel** (mehrfarbiges Plättchen) darf auch er das Ziel besetzen. In
der Lobby lässt er sich abschalten; ohne ihn sind die Aufgaben etwas
übersichtlicher.

Tastenkürzel: `1`–`5` Roboter wählen · `↑ → ↓ ←` oder `WASD` ziehen.

**Am Handy.** Ein Feld ist auf einem Telefon rund 22 Pixel breit, eine
Fingerkuppe rund 45 — genaues Treffen ist damit keine Frage der Übung, sondern
unmöglich. Muss es aber auch nicht sein: Gemeint sein können nur die Roboter
und, sobald einer gewählt ist, seine höchstens vier Zielfelder. Ein Tipp gilt
deshalb dem **nächstgelegenen** dieser Kandidaten, auch wenn er ein, zwei
Felder danebenliegt (bis 3,5 Felder).

* Ein Tipp **in die Nähe** eines Roboters wählt ihn aus; derselbe noch einmal
  hebt die Auswahl wieder auf.
* Ein Tipp **in die Nähe eines Zielfelds** zieht ihn dorthin. Schon beim
  Aufsetzen füllt sich das gemeinte Zielfeld; wer danebenliegt, lässt den
  Finger hinübergleiten — gezogen wird erst beim Loslassen.
* Ein **Wischer** vom Roboter aus zieht ihn in diese Richtung; die Richtung
  muss man nur andeuten.

Die Grenze zwischen zwei Kandidaten liegt immer genau in ihrer Mitte. Liegen
die Ziele weit auseinander — der Normalfall —, ist die Trefferfläche riesig;
nur wo zwei eng beieinander liegen, muss man genauer tippen. Die früheren
Pfeilknöpfe unter dem Brett sind entfallen. Geprüft wird das in
`test/touch-test.js` auf Telefongröße.

**Anzeigetafel in der Brettmitte.** Auf dem Mittelstück, wo sonst das Logo
steht, zeigt eine Tafel, was gerade zählt: beim Bieten das bisher niedrigste
Gebot und von wem (bei Gleichstand das frühere), beim Vorführen die
verbrauchten Züge und wer vorführt, in der Auflösung den Sieger mit Pokal —
grün und mit „Gewonnen!“, wenn man selbst gewonnen hat —, am Spielende den
Gesamtsieger. Auf dem Handy ist die Tafel nur rund 45 Pixel groß; dort
entfallen Überschriften, und aus „Gewonnen!“ wird ein großes „Du“.

**Allein spielen.** Wer allein am Tisch sitzt, muss nicht warten: Ein Klick
(oder Tipp) auf den Zeitbalken beendet die laufende Sanduhr bzw. die
Auflösung sofort. Mit Mitspielern geht das nicht, und die Vorführzeit lässt
sich nie abkürzen (dafür gibt es „Aufgeben“).

---

## Einstellungen (Lobby, nur Gastgeber)

| Einstellung | Standard | Bedeutung |
|---|---|---|
| Sanduhr | 60 s | Zeit nach dem ersten Gebot |
| Vorführzeit | 45 s | Zeit pro Vorführversuch |
| Silberner Roboter | an | fünfter Roboter als zusätzlicher Blocker |

Oben rechts lassen sich außerdem **Sprache** und **Darstellung** umschalten.
Beides gilt pro Gerät: Jeder Mitspieler kann eine andere Sprache und ein
anderes Design sehen, in derselben Partie.

Sprachen sind Deutsch, Englisch und Dänisch. Beim ersten Aufruf wird die
Browsersprache vorausgewählt. Welches Design neuen Besuchern vorausgewählt
wird, steuert `"default": true` im jeweiligen `theme.json`.

Weitere Stellschrauben stehen in `src/game.js` unter `DEFAULTS` — unter anderem
`minOptimum` / `maxOptimum`, das Schwierigkeitsfenster für die Aufgabenauswahl
(siehe unten).

---

## Wie es funktioniert

```
server.js            HTTP (statische Dateien) + WebSocket, Raumverwaltung
src/quadrants.js     die acht Original-Quadrantenseiten als Daten
src/board.js         Zusammenlegen der Bretter, Wände, Rutschlogik
src/solver.js        Optimal-Solver
src/game.js          Zustandsautomat einer Partie (Phasen, Gebote, Punkte)
src/playback.js      Zeitplan der Lösungsvorführung (Server und Client)
public/              Client: HTML, CSS, JS — kein Build
public/i18n.js       alle sichtbaren Texte, drei Sprachen
test/i18n-test.js    Vollständigkeit der Sprachdateien
test/board-test.js   Quadrantendaten und alle 384 Anordnungen
test/test.js         Solver gegen naive Referenz
test/e2e.js          zwei simulierte Clients spielen komplette Runden
test/skip-test.js    Abkürzen der Wartezeit nur allein am Tisch
test/center-test.js  Bestgebot für die Anzeigetafel
test/playback-test.js Lösung läuft in der Auflösung zweimal (Browser)
```

**Der Server ist autoritativ.** Fristen, Gebotsregeln, Zugprüfung und das
Optimum liegen ausschließlich dort. Der Client bekommt das Optimum erst in der
Auflösung mitgeschickt — vorher wäre es ja die Lösung.

**Der Server schickt keine Sätze.** Verlaufsmeldungen und Fehler gehen als
Ereignis über die Leitung — ein Schlüssel und seine Werte, etwa
`{ key: 'logBid', params: { name: 'Ida', n: 3 } }`. Formuliert wird erst im
Client. Deshalb liest jeder Mitspieler den Verlauf in *seiner* Sprache, auch
mitten in der Partie, und rückwirkend bis zur ersten Zeile.

### Der Solver

Breitensuche über den vollständigen Spielzustand (die Positionen aller
Roboter), mit Elternzeigern zur Rekonstruktion der Zugfolge.

Der Trick: **ein Durchlauf beantwortet die Frage für alle 17 Zielplättchen
gleichzeitig.** Steht in einem Zustand der Tiefe *d* der Roboter *r* auf dem
Zielfeld *T*, dann ist *d* das Optimum für die Aufgabe „*r* nach *T*" — die
Breitensuche findet Zustände ja in aufsteigender Zugzahl.

Der Suchbaum wächst pro Tiefe um etwa Faktor 3: Tiefe 6 sind rund 30.000
Zustände (~50 ms), Tiefe 8 etwa 300.000. Das läuft einmal pro Runde.

> Ein naheliegender Irrweg am Rande: Man könnte als Heuristik nehmen, wie weit
> der Zielroboter *allein* vom Ziel entfernt ist. Das ist keine gültige untere
> Schranke — fremde Roboter wirken als Prellböcke und können eine Lösung
> **verkürzen**, nicht nur verlängern.

### Aufgabenauswahl

Weil der Server ohnehin alle Optima kennt, wählt er das nächste Plättchen
danach aus: bevorzugt eines, dessen Optimum zwischen 2 und 6 Zügen liegt.
Findet sich keines, werden die Roboter neu aufgestellt. Das vermeidet sowohl
triviale Ein-Zug-Aufgaben als auch 12-Zug-Ungetüme, an denen der Spaß stirbt.

### Das Brett

Die **Original-Layouts**. Das physische Spiel hat vier doppelseitige
Quadranten-Plättchen; für eine Partie kommt von jedem eine Seite in eine Ecke,
passend gedreht. Genau so macht es `composeBoard()`: 2⁴ Seitenwahlen × 4!
Eckenverteilungen = 384 Anordnungen, dieselbe Vielfalt wie am Tisch.

Die acht Quadrantenseiten stehen in `src/quadrants.js`, übertragen aus
[DriftingDroids](https://github.com/smack42/DriftingDroids) und gegengeprüft
gegen [Lireer/ricochet-robot-solver](https://github.com/Lireer/ricochet-robot-solver).
Übernommen sind nur die Layoutdaten — Tatsachen über das gedruckte Brett —,
kein Fremdcode.

Die Symbole sind die vier geometrischen Formen des Originals: Kreis, Dreieck,
Quadrat, Sechseck. Falls deine Ausgabe andere Symbole aufdruckt, sind sie an
einer Stelle im Client austauschbar (`drawSymbol` in `public/app.js`) — die
Layoutdaten bleiben davon unberührt.

**Die Selbstkontrolle der Daten.** Jedes Plättchen trägt auf *beiden* Seiten
dieselbe Farbe→Symbol-Zuordnung, und die vier Plättchen zusammen ergeben genau
die 16 möglichen Kombinationen, jede einmal. Ein Tippfehler in Farbe oder
Symbol bricht diese Invariante fast sicher — `test/board-test.js` prüft sie,
und sie ist deutlich schärfer als bloßes Nachzählen.

### Das Mittelstück

Die vier Felder in der Brettmitte sind reine Dekoration — Roboter können sie
nie betreten, sie kommen in keinen Spieldaten vor. Dort steht die Wortmarke des
**GenAI Innovation Lab** auf Danske-Bank-Navy (`#003754`, exakt aus der
offiziellen Logodatei ausgelesen), im Code gezeichnet und damit in jeder Größe
scharf. Die Marke selbst ist nach einer Aufnahme des Roll-ups rekonstruiert.

Zurück zum Wirbel: `"centerLogo": "vortex"` im Theme-Manifest. Ein eigenes Bild:
`center.png` in den Theme-Ordner. Die Wortmarke einzeln als SVG liegt unter
`public/genai-lab-logo.svg`.

### Eigene Grafik

Das Brett wird in zwei Schichten gezeichnet: **Geometrie** (Raster, Wände,
Ziele, Roboterpositionen — immer aus den Spieldaten, immer vom Code) und
**Material** (wie das alles aussieht). Nur die zweite Schicht ist austauschbar.

Diese Trennung ist nicht kosmetisch: Ein Bildmodell platziert nichts auf exakten
Rasterkoordinaten. Ließe man es „ein Brett" malen, stünden Wände an erfundenen
Stellen — ein Spieler würde eine Wand sehen, die der Server nicht kennt, darauf
bieten und scheitern. Generiert werden deshalb Materialien und Einzelteile:
Untergrund, Wandtextur, fünf Robotersprites, fünf Embleme.

Ein Design ist ein Ordner unter `public/themes/<name>/` mit einem `theme.json`
und Bilddateien; mehr braucht es nicht, der Server findet ihn von selbst.
**Fehlende Bilder sind kein Fehler** — jeder Slot fällt einzeln auf die
gezeichnete Darstellung zurück, man kann sich also Datei für Datei vorarbeiten. Beim Laden stanzt der Client eine Schlüsselfarbe aus (weiche Kante
gegen Farbsäume) und schneidet auf den sichtbaren Inhalt zu, damit auch
großzügig gerahmte Generierungen ohne Nachbearbeitung passen.

Jedes Zeichen darf auch **je Farbe** eine eigene Datei bekommen:

```json
"symbols": { "circle": { "red": "kreis-rot.png", "blue": "kreis-blau.png" } }
```

Eine einzelne Datei je Zeichen (mit `options.symbolTint`) bleibt wie bisher
möglich. Die Schreibweise je Farbe brauchen Designs aus einem Foto — auf einem
echten Brett ist derselbe Kreis vier Mal gedruckt, und jeder sieht ein bisschen
anders aus.

Vollständige Anleitung samt fertiger Prompts: **`public/themes/README.md`**.

### Plastische Designs

Zwei Designs — **Sandstein (3D)** und **Schiefer (3D)** — zeichnen die Mauern
als Körper: Deckfläche, zwei Seitenflächen, Schlagschatten, dazu gefaste
Bodenplatten und Spielsteine mit Höhe. Beide bestehen nur aus einer
`theme.json`; ein weiteres Brett ist eine kopierte Datei mit anderen Farben.
Jedes vorhandene Design wird mit `"relief": true` in den Optionen plastisch,
auch eines aus einem Foto.

Technisch ist es eine Schrägprojektion (`public/relief.js`): Jede Höhe wird als
Versatz nach links oben gezeichnet. **Der Fuß jeder Mauer bleibt exakt auf der
Feldgrenze aus den Spieldaten** — verschoben wird nur, was Höhe hat. Die
Trennung von Geometrie und Material gilt also weiter, nur diesmal mit Tiefe.

Drei Dinge daran waren nicht offensichtlich:

**Mauern werden in Pfosten und Mauerstücke zerlegt, bevor gezeichnet wird.** An
einer Ecke stoßen zwei Mauern aneinander, und jede hätte dort eine
Seitenfläche, die in Wirklichkeit im Inneren der anderen steckt. Als ganze
Quader gezeichnet, malt je nach Reihenfolge eine dieser inneren Flächen über
eine äußere — und keine Reihenfolge macht beide Eckformen richtig. Mit Stücken
lässt sich für jede Fläche nachsehen, ob daneben schon etwas steht; gezeichnet
wird nur, was wirklich außen liegt.

**Roboter stehen hinter Mauern, nicht auf ihnen.** Der Blick kommt von rechts
unten: Was an der Süd- oder Ostkante eines Feldes steht, steht vor dem Roboter.
Die Roboter werden von hinten nach vorn gezeichnet, und nach jedem wird der
Streifen an seiner Süd- und Ostkante noch einmal aus der fertigen Mauerschicht
darübergelegt. Kopiert statt neu gezeichnet, weil sich die Mauern in der
Schicht schon gegenseitig richtig verdecken.

**Schatten in einem einzigen Pfad.** Sie sind halb durchsichtig; einzeln
gefüllt würde jede Überlappung doppelt abdunkeln, und jede Ecke sähe aus wie
ein Fleck.

Boden, Schatten und Mauern liegen als drei fertige Schichten vor und werden
einmal je Brett und Größe gebaut, nicht bei jedem Bild.

`test/relief-test.js` prüft, worauf es ankommt: Über jeder Mauerkante der
Spieldaten liegt im Bild eine Deckfläche, über jeder freien Kante keine, alle
Feldmitten bleiben frei — auf Rechner- und Telefongröße.

### Design aus einem Foto

Auf der Scan-Seite macht **„Als Design speichern"** aus der Aufnahme ein
Design: Das Spiel sieht danach aus wie das Brett auf dem Tisch.

Das Foto wird dafür **zerlegt, nicht aufgeklebt**. Der naheliegende Weg — das
entzerrte Foto als Untergrund — geht schief: Auf dem Foto stehen Wände, Ziele
und Figuren an *ihren* Stellen, das Spiel würfelt die Plättchen aber jede Runde
neu. Man bekäme also falsche Wände unter den richtigen. Stattdessen
(`public/theme-from-photo.js`):

| Teil | Woher |
| --- | --- |
| Untergrund | aus leeren Feldern gekachelt (keine Wand, kein Ziel, keine Figur, nicht am Rand, nicht im Mittelstück), gespiegelt nach Lage, damit die Schraffur nicht in Reihen durchläuft |
| Zeichen | jedes der 16 Ziele einzeln freigestellt, dazu der Wirbel — je Farbe getrennt |
| Figuren | die fünf erkannten Felder, freigestellt |
| Mittelstück | der Ausschnitt 8×8 bis 9×9 |
| Farben | am Aufdruck gemessen |

Zwei Dinge daran waren nicht offensichtlich:

**Freigestellt wird über den Feldkern, nicht über das ganze Feld.** Der Rand
eines Feldes ist auf dem echten Brett keine Kachelfläche, sondern Fuge,
Schatten und womöglich eine Wand — alles weit weg von der Kachelfarbe. Der
erste Anlauf maß über das ganze Feld, behielt genau diesen Rahmen und lieferte
volle Kästchen statt Zeichen.

**Die Farbe wird aus den kräftigsten Bildpunkten gemittelt, nicht aus der
Feldmitte** — und von den vier Vorkommen einer Farbe zählt die kräftigste
Messung. Ein Zeichen füllt sein Feld nicht aus; der Mittelwert über die Mitte
ist zu zwei Dritteln Kachel. Am echten Foto kam Grün so bei 49 Grad heraus
statt bei 78. Mit der Messung über die kräftigsten Punkte trifft die Palette
die Farbtöne des Bretts auf wenige Grad genau (358 / 45 / 76 / 223).

Gespeichert wird über `POST /api/theme`; der Server legt
`public/themes/<name>/` an und schreibt die `theme.json` **selbst** aus
geprüften Feldern — was der Browser schickt, ist nie ein Grund, beliebiges JSON
auf die Platte zu legen. Ein von Hand gebautes Design wird nicht überschrieben
(HTTP 409); ein eigenes Fotodesign darf ein zweites Foto ersetzen.

Am besten taugt eine Aufnahme **ohne Figuren**, von oben, gleichmäßig
beleuchtet. Mit Figuren klappt es auch — deren Felder werden nur nicht als
Kachel verwendet.

Geprüft wird das an einem echten Foto (`test/theme-test.js`): Kacheln ohne
bunte Felder, jedes Zeichen auf das Zeichen beschnitten, Farbtöne im erwarteten
Bereich, und am Ende, ob das Spiel das Design auch lädt. Zum Ansehen:
`node test/fixtures/design-ansehen.mjs` legt das entzerrte Brett und einen
Streifen aller Zielfelder samt Freistellung in `/tmp`.

---

## Brett scannen (Foto → Lösung)

Auf `/scan.html` — Verweis steht auf der Startseite und in der Seitenleiste.

Kamera von oben auf das Brett halten, das Brett in den Rahmen einpassen. Wird
der Rahmen grün, löst die Kamera von selbst aus, und die Stellung erscheint als
digitales Brett mit der kürzesten Lösung für jedes der 17 Zielfelder.

**Der Rahmen wird nicht grün, weil das Brett hineinpasst, sondern weil die
Stellung bereits gelesen ist.** Jedes Sucherbild wird ausgewertet; erst wenn
Raster, Brettzuordnung und alle fünf Figuren stimmen, schaltet die Anzeige auf
Grün. Dadurch kann die Automatik keine unbrauchbare Aufnahme machen — sie löst
ja erst aus, wenn das Ergebnis schon da ist.

### Warum die Wände nicht aus dem Foto gelesen werden

Wände sind dünne Striche auf Kanten zwischen Feldern: perspektivisch verzerrt,
halb im Schatten, teils von Figuren verdeckt. Aus einem Handyfoto sind sie das
Unzuverlässigste überhaupt — und gleichzeitig das, worauf jede Lösung steht.

Stattdessen dienen die **17 Zielfelder als Fingerabdruck**. Sie sind groß,
farbig und mitten im Feld. Steht fest, welche der 384 Anordnungen vorliegt,
kommen alle Wände exakt aus `src/quadrants.js` — aus Daten, nicht aus
Bildverarbeitung. Dass das reicht, ist Kombinatorik: Schon die reinen
Positionen der Ziele bestimmen die Anordnung eindeutig, mit Farbe so deutlich,
dass ein halbes Dutzend Fehlerkennungen nichts ausmacht (`test/fingerprint-test.js`
misst das).

Nebenbei fällt die Drehung mit ab: Ein um 90 Grad gedrehtes Brett *ist* eine
andere der 384 Anordnungen.

### Roboter erkennen, ohne Roboter zu erkennen

Die Bildauswertung entscheidet gar nicht, ob ein farbiges Feld eine Figur oder
ein Aufdruck ist. Sie sammelt nur ein: *hier liegt Farbe, und zwar diese*.
Erst der Abgleich trennt beides — die 17 Zielpositionen sind nach der
Zuordnung bekannt, also **muss** jedes farbige Feld, das keine Zielposition
ist, eine Figur sein. Das Brett erklärt das Bild, nicht umgekehrt.

Übrig bleibt genau ein schwieriger Fall: eine Figur, die auf einem Zielfeld
**ihrer eigenen Farbe** steht. Dann hilft, dass eine Plastikfigur das Feld fast
ganz bedeckt (gleichmäßige Fläche), ein Aufdruck aber nur rund ein Drittel
(Kante im Bild). Der Silberroboter ist aus demselben Grund der schwierigste: Er
hat keine Farbe, über die er sich verraten könnte.

### Was zugesichert ist

`test/vision-test.js` und `test/fingerprint-test.js` prüfen in jedem Szenario
zwei Dinge, und das sind die eigentlichen Versprechen:

- **Nie sicher und falsch.** Wird ein Brett als sicher erkannt gemeldet, stimmt
  es. In keinem Szenario kam ein Gegenbeispiel vor — auch nicht bei
  absichtlichem Unsinn im Bild.
- **Kein stiller Fehlgriff.** Jeder falsch gesetzte Roboter wird gemeldet. Ein
  unvollständiges Ergebnis ist harmlos, weil die Stellung ohnehin zur
  Bestätigung angezeigt wird; ein falsches, das sich für richtig hält, wäre der
  eine Fehler, den man nicht bemerken kann.

Die Erkennung ist damit bewusst eher kleinlaut als selbstbewusst. Korrigieren
geht durch Antippen: Roboter antippen, dann ein Feld.

### Kamera am Handy braucht HTTPS

Browser geben die Kamera nur im sicheren Kontext frei — über HTTPS oder auf
`localhost`. Auf `http://192.168.x.x:17384` gibt es `navigator.mediaDevices`
gar nicht erst.

```bash
npm run start:https
```

Beim ersten Start wird ein selbstsigniertes Zertifikat erzeugt (`npm run cert`
erzeugt es einzeln). Dafür wird `openssl` benutzt — unter Windows liegt es bei
jeder Git-Installation dabei. Das Zertifikat trägt alle lokalen IP-Adressen als
Alternativnamen; ohne die lehnt das Handy die Verbindung ab, statt nur zu
warnen. Beim ersten Aufruf warnt der Browser trotzdem: einmal "Erweitert" und
fortfahren, danach merkt er es sich.

Ohne HTTPS bleibt der Umweg: Foto mit der Kamera-App aufnehmen und auf der
Scan-Seite hochladen. Das funktioniert über HTTP und braucht nichts weiter.

### Was echte Fotos gezeigt haben

Die synthetischen Testbilder prüfen, ob die Verfahren rechnen. Ob sie zur
Wirklichkeit passen, können sie nicht prüfen — und genau da lagen die Fehler.
Drei Dinge fielen erst an echten Aufnahmen auf:

**Grün lag außerhalb des angenommenen Bereichs.** Das gedruckte Grün ist ein
Limettengrün bei etwa 78 Grad auf dem Farbkreis; angenommen waren 135 Grad mit
45 Grad Spielraum, also ab 90 Grad aufwärts. Ergebnis: nicht ein einziges
grünes Ziel wurde gefunden — lautlos, auf jedem Brett. Der Farbbereich reicht
jetzt von 55 bis 165 Grad und deckt beide Grüntöne ab.

**Die Kachelschraffur wurde als Gelb gelesen.** Die Felder sind nicht weiß,
sondern beige schraffiert. Über ein Feld gemittelt ergibt das einen schwach
gesättigten gelblichen Ton — das Profil eines blassen gelben Ziels. Die
Erkennung zählt deshalb jetzt die EINZELNEN kräftig gefärbten Pixel statt den
Mittelwert zu nehmen: Die Schraffur hat fast keine, ein gedrucktes Symbol hat
einen klaren Fleck, eine Figur fast das ganze Feld. Ein Mittelwert kann
"überall ein bisschen Farbe" und "an einer Stelle richtig Farbe" nicht
unterscheiden, eine Zählung schon.

**Die fünfte Figur ist nicht immer silbern.** Es gibt sie auch in Schwarz. Die
Suche verlangte "grau, aber nicht zu dunkel" und warf eine schwarze Figur jedes
Mal weg. Dazu kam, dass eine glänzende Figur eine dunkle Mitte und einen
helleren Rand hat — was die Strafe für ungleichmäßige Felder auslöste, die
eigentlich den gedruckten Wirbel abweisen sollte. Der Wirbel wird jetzt über
Mitte und Ring getrennt abgewiesen, und die Strafe ist entsprechend klein.

Dass die Strafe überhaupt so hoch war, lag an einem Fehler im Testbild: Der
Wirbel war dort als flächiger dunkler Klotz gemalt statt als Spirale mit hellem
Karton dazwischen. Damit prüfte der Test eine Schwierigkeit, die es in
Wirklichkeit nicht gibt — und verleitete dazu, gegen ein Gespenst zu
optimieren. Das Testbild ist korrigiert.

Nach diesen Korrekturen wurden auch die synthetischen Ergebnisse besser, nicht
nur die echten: leicht gedrehte Aufnahmen von 8 auf 11 von 12, stürzende Linien
von 6 auf 9, Glanzfleck von 11 auf 12.

### Werkzeuge zum Nachmessen

Wenn eine andere Auflage nicht erkannt wird, lohnt Messen vor Raten:

```bash
node test/fixtures/farbmessung.mjs foto.jpg   # Farbtöne: wo liegen die Häufungen?
node test/fixtures/echtfoto.mjs foto.jpg      # was die Erkennung sieht, Feld für Feld
node test/fixtures/vergleich.mjs foto.jpg vergleich.png   # Foto und Ergebnis nebeneinander
```

Die Farbmessung war es, die den Grünton gefunden hat. Vorher waren es drei
Runden erfolgloses Schraubendrehen an Schwellen.


---

## Brett-Sets und Dazulernen

Ricochet Robots gibt es in mehreren Auflagen. Das Konzept ist immer gleich —
vier doppelseitige Plättchen, 17 Ziele, fünf Figuren —, aber Layouts und Farben
unterscheiden sich. Deshalb liegen beide getrennt (`src/boardsets.js`):

| | was es ist | woher es kommt |
|---|---|---|
| `quadrants` | die Geometrie: welche Wände, welche Ziele, wo | feste Daten, nie aus Bildern |
| `profile` | das Aussehen: Farbtöne, Schwellen | wird gelernt |

Beim Erkennen werden **alle** Sätze durchprobiert und der beste gewinnt; das
kostet fast nichts. Gemessen wird dagegen mit **einem** Profil — vor der Kamera
liegt ja immer genau ein Brett in genau einem Licht.

### Eine weitere Auflage aufnehmen

Eine JSON-Datei in `boardsets/` ablegen, Aufbau wie der eingebaute Satz:

```json
{
  "id": "auflage-2013",
  "name": "Ausgabe 2013",
  "quadrants": [
    { "name": "1A", "tile": 1,
      "walls": [[1,0,"E"], [4,1,"NW"]],
      "goals": [[4,1,"red","circle"]] }
  ]
}
```

Der Server prüft beim Start: vier Plättchen, mindestens zwei Seiten je
Plättchen, vier Ziele je Seite (fünf mit Wirbel), Wandangaben aus N/E/S/W.
Was nicht durchkommt, wird mit Begründung übersprungen statt stillschweigend
ignoriert.

### Wie gelernt wird

Auf *Lösungen berechnen* zu drücken heißt: Die Stellung stimmt so. Genau dann —
und nur dann — sind die gemessenen Farbwerte **beschriftete Beispiele**: Für
jedes farbige Feld ist jetzt bekannt, was dort liegt. Diese Werte gehen an
`/api/learn`, landen in `boardsets/<id>.samples.json` und ergeben ein neues
Farbprofil.

Bewusst vorsichtig, denn ein Lernschritt in die falsche Richtung verstärkt sich
selbst:

- Mindestens sechs Beispiele je Farbe, sonst keine Änderung.
- Höchstens 12 Grad Farbtonverschiebung pro Durchgang.
- Gelernt wird immer aus dem **Grundprofil** heraus, nie aus dem zuletzt
  gelernten — sonst wandern die Werte über viele Durchgänge davon.
- Die Sättigungsschwelle wird nur **gesenkt**, nie angehoben. Ein übersehenes
  Ziel kommt gar nicht erst zur Bestätigung und könnte deshalb nie wieder
  gelernt werden.
- Die Farbspanne wird nie enger als ab Werk: Eine Beleuchtung, die beim Sammeln
  nicht vorkam, soll nicht herausfallen.

Gelerntes liegt neben dem Satz (`<id>.profile.json`) und ist in `.gitignore` —
es gehört zum Gerät und zum Licht, nicht zum Projekt.

---

## Diagonalen und der erweiterte Plättchensatz

Spätere Ausgaben haben acht doppelseitige Plättchen statt vier — also 16
Seiten (1A bis 4D) statt acht. Vier der acht Plättchen tragen zusätzlich
**farbige Schrägen**, die Roboter um 90 Grad ablenken.

### Die Regel

Aus den Anleitungen (Rio Grande und Z-Man, Abschnitt *The Colored Barriers*,
beide wortgleich):

- Ein Roboter **anderer** Farbe prallt im rechten Winkel ab und **fährt
  weiter**. Der gleichfarbige fährt geradeaus hindurch.
- Auf einer Schräge darf **nicht angehalten** werden. Ein Zug, der dort enden
  würde, ist unzulässig — er hält nicht etwa davor an.
- Die ganze Fahrt zählt als **ein Zug**, egal wie oft sie abbiegt.

Am Spieltisch wird häufig die umgekehrte Lesart gespielt (nur der
gleichfarbige prallt ab). Deshalb ist die Regel umstellbar: `diagonalRule`
im Brett-Satz auf `"same-bounces"` setzen. Die Vorgabe `"others-bounce"`
entspricht den gedruckten Anleitungen.

Was die Anleitungen **nicht** regeln: Zwischen mehreren Schrägen kann ein
Roboter im Kreis fahren. Hier gilt ein solcher Zug als wirkungslos und wird
damit gar nicht erst angeboten.

### Folgen für den Code

Eine Fahrt kann jetzt abbiegen, und ein Zug kann *unzulässig* sein statt nur
wirkungslos. `slide()` braucht deshalb die Farbe des fahrenden Roboters —
dieselbe Fahrt endet je nach Roboter woanders. Bretter ohne Schrägen laufen
unverändert über den alten, schnellen Weg; `diagonals` ist dort `null`.

Client und Server rechnen dieselbe Funktion (`src/board.js` wird auch an den
Browser ausgeliefert). Zwei Fassungen wären hier besonders tückisch: Die
Zugvorschau zeigte etwas anderes an, als der Zug dann tut.

### Woher die Daten kommen — und was noch fehlt

**Wände und Ziele** aller 16 Seiten stehen in `boardsets/erweitert.json`,
übertragen aus DriftingDroids. Geprüft über die Farbe-Symbol-Invariante (alle
16 Kombinationen genau einmal) und dadurch, dass ein Foto eines echten
D-Bretts damit sicher erkannt wird.

**Die Schrägen fehlen dort.** DriftingDroids kennt sie nicht. Die im Satz
eingetragenen wurden aus einem Foto eines echten Bretts abgelesen
(`test/fixtures/diagonalen-ablesen.mjs`): Ist die Anordnung erst erkannt, sind
die 17 Zielpositionen bekannt, und jedes übrige farbige Feld auf einem Brett
ohne Figuren muss eine Schräge sein. Die Richtung kommt aus der Lage der
farbigen Pixel im Feld.

Von acht sichtbaren Schrägen wurden sieben gefunden. Deshalb steht im Satz
`"diagonalsUnconfirmed": true`, und die Scan-Seite weist darauf hin, sobald
ein Brett mit Schrägen gelöst wird. Ein zweites Foto derselben vier Plättchen
in **anderer** Anordnung würde die Daten bestätigen — die Plättchenkoordinaten
müssen dann dieselben herauskommen. Dasselbe Prinzip wie beim Fototest: zwei
Aufnahmen, die sich gegenseitig prüfen, statt einer Referenz von Hand.


---

## KI-Auswertung (optional)

Die rechnerische Erkennung liefert das Brett praktisch immer richtig, weil es
aus Daten kommt. Wo sie an Grenzen stößt, sind **einzelne Felder**: der
Silberroboter, eine Figur auf einem gleichfarbigen Ziel, eine überstrahlte
Stelle.

Genau diese Felder bekommt ein Bildmodell vorgelegt — einzeln, als Ausschnitt
mit Rand, mit einer Frage, die kein Abzählen verlangt: *Steht da eine Figur
oder ist das ein Aufdruck?* Darin sind Bildmodelle gut. Wo im Raster das Feld
liegt, weiß die Rechnung besser; Modelle verschätzen sich bei "zweite Reihe,
elfte Spalte" erfahrungsgemäß. Deshalb trägt die KI nur den Teil bei, in dem
sie stark ist.

### Einrichten

`ai.config.example.json` nach `ai.config.json` kopieren (liegt neben der
`package.json`, steht in `.gitignore`) und den Schlüssel eintragen. Alternativ
über Umgebungsvariablen: `AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY`.

```json
{ "provider": "anthropic", "model": "claude-haiku-5-5", "apiKey": "sk-ant-..." }
```

```json
{ "provider": "openai-compatible", "baseUrl": "http://localhost:11434", "model": "<Modellname>" }
```

`openai-compatible` passt auf alles, was `/v1/chat/completions` spricht: Ollama,
LM Studio, vLLM, OpenRouter. Damit läuft die Nachprüfung vollständig im eigenen
Netz, ohne Cloud und ohne Kosten.

Der Schlüssel bleibt auf dem Server — im Browser wäre er für jeden im Netz
lesbar, der die Seite aufruft. Ohne Einrichtung bleibt alles still: Die
Schaltfläche ist ausgegraut, der Rest funktioniert unverändert.

### Welches Modell

Die Vorgabe ist **`claude-haiku-5-5`**, und zwar bewusst das kleinste.

Gefragt wird pro Feld: *Figur oder Aufdruck?* Das ist eine leichte Bildfrage auf
einem kleinen Ausschnitt — da liegt ein kleines Modell so gut wie ein großes,
ist aber deutlich schneller und um ein Vielfaches günstiger. Ein großes Modell
bringt hier nichts, weil die Aufgabe nicht am Denkvermögen hängt, sondern am
Hinsehen.

Umstellen ohne Codeänderung, falls es im Alltag danebenliegt:

| Modell | wofür |
|---|---|
| `claude-haiku-5-5` | Vorgabe — schnellste und günstigste Stufe mit Bildeingabe |
| `claude-sonnet-5-5` | ausgewogen |
| `claude-opus-5-5` | stärker |
| `claude-fable-5-2` | am stärksten, am teuersten |

Im Code steht **kein** fest verdrahteter Modellname: Modellnamen veralten, und
ein Name, den es nicht mehr gibt, ist als Fehler schwerer zu finden als eine
klare Meldung beim Start.

### Wofür die KI *nicht* zuständig ist

Das Spiel selbst kommt ohne aus, und das ist kein Versäumnis. Der Solver
(`src/solver.js`) rechnet die **beweisbar kürzeste** Lösung über eine
Breitensuche — ein Sprachmodell könnte das Ergebnis bestenfalls erraten und
hätte keinen Beweis dafür. Auch die Brettzuordnung bleibt Rechnung: Sie kommt
aus den Plättchendaten und ist damit exakt, nicht geschätzt.


---

## Tests

```bash
npm test             # schnell (~2 s): Sprachen, Quadranten, Brett-Erkennung, Brett-Sets
npm run test:all     # alles, inklusive Browser- und Bildtests (mehrere Minuten)

node test/e2e.js         # zwei Clients spielen drei komplette Runden
node test/game-smoke.js  # Spielseite im Browser: Raum, Partie, Brett wird gezeichnet
node test/diagonal-test.js # Zugregeln auf Brettern mit Schrägen
node test/photo-test.js  # Erkennung an zwei ECHTEN Fotos desselben Bretts
node test/vision-test.js # Bildauswertung an künstlichen Brettfotos
node test/scan-e2e.js    # Scan-Seite mit vorgetäuschter Kamera, vom Auslösen bis zur Lösung
node test/touch-test.js  # Fingersteuerung auf Telefongröße: ungenau tippen, wischen
node test/theme-test.js  # Design aus einem echten Foto bauen, speichern, im Spiel laden
node test/relief-test.js # plastische Designs: steht jede Mauer im Bild, wo sie in den Daten steht?
node test/test.js        # Solver gegen eine dumme Referenz (~7 min)
```

Die Browser- und Bildtests brauchen Playwright (`npm i -D playwright &&
npx playwright install chromium`); ist es nicht da, überspringen sie sich
selbst statt fehlzuschlagen. `test/scan-e2e.js` braucht zusätzlich `ffmpeg`,
um das Kamera-Testvideo zu bauen.

`test/i18n-test.js` prüft, dass alle Sprachen dieselben Schlüssel und dieselben
Platzhalter haben und dass jeder Schlüssel, den der Server verschickt, auch
übersetzt ist. Eine fehlende Übersetzung fällt im Spiel sonst nicht auf — der
Text erscheint einfach auf Deutsch.

`test/board-test.js` prüft die Quadrantendaten (Farbe/Symbol-Invariante, Wirbel
nur auf Plättchen 4, Ziele in Wandecken, Randnasen) und legt anschließend
**alle 384 möglichen Bretter** zusammen: 17 Ziele, keine Doppelbelegung, kein
Ziel am Rand oder im Mittelstück, Wände beidseitig gesetzt, Mittelstück dicht,
keine eingemauerte Zelle.

`test/test.js` prüft rund 1.700 Stellungen: Es vergleicht den Solver bis Tiefe 5
mit einer bewusst dummen Referenz-Breitensuche und spielt jede gelieferte
Zugfolge nach.


`test/touch-test.js` tippt auf einem Telefonbildschirm (412 Pixel breit, rund
22 Pixel je Feld) ausdrücklich **daneben** und prüft, dass trotzdem das
Gemeinte passiert. Eine Steuerung, die genaues Treffen verlangt, ist auf einem
Handy nicht „etwas fummelig", sondern verlangt mehr, als ein Finger kann.

`test/theme-test.js` baut aus einem echten Foto ein Design und misst am
Ergebnis nach: keine bunten Felder im gekachelten Untergrund, jedes Zeichen auf
das Zeichen beschnitten, Farbtöne im Bereich der am echten Brett gemessenen
Werte — und zum Schluss, ob das Spiel das gespeicherte Design lädt.

`test/fingerprint-test.js` prüft die Brett-Erkennung gegen alle 384
Anordnungen, mit absichtlich gestörten Beobachtungen: verdeckte Ziele,
vertauschte Farben, Rasterfehler. Die harte Zusicherung ist nicht "findet
immer das Richtige", sondern **"meldet nie etwas Falsches als sicher"**.

`test/boardsets-test.js` legt eine zweite Auflage daneben (dieselben Layouts,
andere Zielfarben — der härteste Fall) und prüft, dass die richtige gewählt
wird. Dazu die Lernregeln: Verschiebung begrenzt, Schwelle nie angehoben,
Spanne nie enger, zu wenige Beispiele ändern nichts.

`test/photo-test.js` läuft über zwei echte Aufnahmen desselben Bretts, um 90
Grad gegeneinander gedreht fotografiert. Die Prüfung kommt ohne Handarbeit aus
und ist trotzdem hart: **Beide Aufnahmen müssen dieselbe Stellung ergeben, exakt
um 90 Grad gedreht.** Fünf Figuren auf 256 Feldern treffen sich nicht zufällig —
und niemand musste die richtige Lösung von Hand eintragen, die Fotos bestätigen
sich gegenseitig.

`test/vision-test.js` erzeugt künstliche Brettfotos (`test/fixtures/fake-photo.js`)
und verschlechtert sie gezielt: Perspektive, Drehung, Unschärfe, Rauschen,
Lichtverlauf, Glanzfleck. Gemessen wird Brett- und Robotererkennung — und in
jedem Szenario, dass kein Fehler stillschweigend passiert.

`test/scan-e2e.js` gibt Chromium eine Videodatei als Kamera und läuft die
Scan-Seite durch, wie sie am Handy abläuft: Kamera an, Rahmen wird von selbst
grün, Auslösung von selbst, Stellung steht da, Lösungen werden gerechnet,
Vorführung läuft.

`test/e2e.js` fährt einen kompletten Spielablauf gegen den laufenden Server:
Beitreten, Rechteprüfung, Bieten, Gebot-nicht-erhöhen, Reihenfolge der
Vorführung, Zurücksetzen nach Fehlversuch, Zug zurücknehmen, Punktevergabe,
Chat, Verbindungsabbruch. Dabei rechnet der Testclient das Optimum unabhängig
nach und vergleicht es mit dem, was der Server meldet.

---

## Was fehlt

- Keine Persistenz: Serverneustart beendet laufende Partien.
- Keine Zuschauerrolle, kein Kick, keine Raumsperre — für den Spieleabend mit
  Bekannten gedacht, nicht für die offene Lobby.
- Kein lokaler Probiermodus. Bewusst: Im Original muss man im Kopf rechnen.
  Der Haken dafür ist in `DEFAULTS` (`scratchpad`) schon vorgesehen, die
  Client-Seite dazu fehlt noch.
- Die Schrägen des erweiterten Satzes sind aus einem Foto abgelesen und noch
  nicht bestätigt; eine von acht fehlt. Siehe oben.
- Beim Scannen muss das Brett halbwegs gerade im Rahmen liegen. Ab etwa drei
  Grad Verdrehung bricht die Rastererkennung ein — sie setzt achsenparallele
  Linien voraus. Stürzende Linien (Kamera nicht ganz senkrecht) sind dagegen
  abgedeckt.
- Eine neue Auflage muss noch von Hand als JSON eingetragen werden. Die
  Plättchen abzufotografieren und die Layouts daraus abzuleiten wäre der
  nächste Schritt — die Datenstruktur dafür steht bereits.

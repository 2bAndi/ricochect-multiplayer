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

Dann `http://localhost:8080` öffnen, Namen eintragen, **Neuen Raum eröffnen**.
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
  Auf diesem Rechner   http://localhost:8080
  Im Netzwerk          http://192.168.1.42:8080   (WLAN)
```

Die Mitspieler öffnen die Netzwerk-Adresse. Für einen Spieleabend im WLAN
reicht das.

Kommt dort niemand durch, liegt es unter Windows fast immer an der Firewall.
Beim allerersten Start fragt Windows, ob Node.js Netzwerkzugriff bekommen soll
— dort muss **private Netzwerke** angehakt sein. Wurde die Frage weggeklickt,
holt man das in einer PowerShell **als Administrator** nach:

```powershell
New-NetFirewallRule -DisplayName "Ricochet Robots" -Direction Inbound `
  -Protocol TCP -LocalPort 8080 -Action Allow -Profile Private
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
cloudflared tunnel --url http://localhost:8080
```

Der Dienst gibt eine öffentliche HTTPS-Adresse aus. Der Client erkennt
automatisch, dass er dann `wss://` statt `ws://` sprechen muss.

*Dauerhaft* — auf einem kleinen Server hinter einem Reverse Proxy. Wichtig ist
nur, dass der Proxy WebSocket-Upgrades durchreicht. Mit Caddy genügt:

```
robots.example.com {
    reverse_proxy localhost:8080
}
```

Mit nginx:

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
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
Environment=PORT=8080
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

**Der silberne Roboter** ist ein reiner Prellbock — er hat keine eigenen Ziele.
Nur beim **Wirbel** (mehrfarbiges Plättchen) darf auch er das Ziel besetzen. In
der Lobby lässt er sich abschalten; ohne ihn sind die Aufgaben etwas
übersichtlicher.

Tastenkürzel: `1`–`5` Roboter wählen · `↑ → ↓ ←` oder `WASD` ziehen.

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
public/              Client: HTML, CSS, JS — kein Build
public/i18n.js       alle sichtbaren Texte, drei Sprachen
test/i18n-test.js    Vollständigkeit der Sprachdateien
test/board-test.js   Quadrantendaten und alle 384 Anordnungen
test/test.js         Solver gegen naive Referenz
test/e2e.js          zwei simulierte Clients spielen komplette Runden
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

Vollständige Anleitung samt fertiger Prompts: **`public/themes/README.md`**.

---

## Tests

```bash
npm test                  # Sprachen + Quadranten + Solver (~7 min, fast alles der Solver)
node test/i18n-test.js    # nur die Sprachdateien (Millisekunden)
node test/board-test.js   # nur die Brett-Prüfungen (Sekunden)
node server.js &          # für den End-to-End-Test
node test/e2e.js          # zwei Clients spielen drei komplette Runden
```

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
- Keine Diagonalwände. Die gibt es erst in späteren Ausgaben; die acht
  Quadranten der Erstausgabe kommen ohne aus.

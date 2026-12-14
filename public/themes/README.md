# Eigene Bretter mit KI-Grafik

Das Brett wird in zwei Schichten gezeichnet, und die Trennung ist der ganze
Trick:

- **Geometrie** — Raster, Wandpositionen, Zielpositionen, Roboterpositionen.
  Kommt aus den Spieldaten, wird immer vom Code gezeichnet. Nicht verhandelbar:
  Sähe ein Spieler eine Wand, die der Server nicht kennt, würde er darauf bieten
  und scheitern.
- **Material** — wie Untergrund, Wände, Roboter und Symbole *aussehen*. Das
  darf beliebig gemalt sein.

Ein Bildmodell kann Schicht zwei liefern, Schicht eins niemals — es platziert
nichts auf exakten Rasterkoordinaten. Also generierst du Materialien und
Einzelteile, nie „ein Brett".

---

## Wie du ein Design anlegst

1. Ordner anlegen: `public/themes/<name>/`
2. `theme.json` hineinlegen (`eigenes/theme.json` als Vorlage kopieren)
3. Bilder nach und nach hineinlegen

Mehr ist nicht nötig — der Server durchsucht `public/themes/` bei jedem Aufruf
und nimmt jeden Ordner mit einer `theme.json` in die Auswahl auf. Der
Vorlagenordner `eigenes/` bleibt außen vor, weil in seinem Manifest
`"template": true` steht; nimm die Zeile in deiner Kopie heraus.

**Fehlende Bilder sind kein Fehler.** Jeder Slot fällt einzeln auf die
gezeichnete Darstellung zurück. Du kannst also mit einer einzigen Datei
anfangen, neu laden, schauen — und dich vorarbeiten. Ein neu abgelegtes Bild
ist nach einem Seitenneuladen da; der Server muss nicht neu gestartet werden
und schaltet für Theme-Dateien den Browser-Zwischenspeicher ab, damit ein
ersetztes Bild nicht in der alten Fassung hängenbleibt.

**Wenn dein Design nicht auftaucht**, schau in die Browserkonsole (F12): Ein
Manifest mit Syntaxfehler wird übersprungen, aber mit einer Meldung, die die
Stelle nennt. Direktes Prüfen geht auch über `http://localhost:17384/themes/<name>/theme.json`.

Umgeschaltet wird oben rechts im Spiel über die Auswahlliste. Die Einstellung
gilt pro Gerät, jeder Mitspieler kann ein anderes Design sehen.

**Name in der Auswahlliste** — das Feld `"name"` im Manifest, nicht der
Ordnername. Der Ordner heißt weiter, wie er heißt.

**Standard für neue Besucher** — `"default": true` im Manifest. Genau ein
Design sollte das haben; sonst gewinnt das alphabetisch letzte. Wer selbst
schon einmal umgeschaltet hat, behält seine Wahl — der Standard greift nur bei
Geräten ohne eigene Einstellung. Auf deinem eigenen Rechner siehst du die
Änderung deshalb erst, wenn du in der Liste einmal hin und zurück wählst.

---

## Das Mittelstück

Die vier Felder in der Brettmitte sind reine Dekoration — Roboter können sie
nie betreten, und in den Spieldaten kommen sie nicht vor. Was dort liegt, ist
für die Regeln also folgenlos.

Standardmäßig steht dort die Wortmarke des **GenAI Innovation Lab** auf
Danske-Bank-Navy, im Code gezeichnet und damit in jeder Größe scharf. Zurück
zum Wirbel geht es mit `"centerLogo": "vortex"` im Manifest, ein eigenes Bild
legt man als `center.png` in den Theme-Ordner.

Die Wortmarke gibt es auch einzeln als `public/genai-lab-logo.svg` — im
laufenden Server unter `/genai-lab-logo.svg` erreichbar, praktisch für Folien.

---

## Die Slots

| Datei | Größe | Hintergrund | Was drauf gehört |
|---|---|---|---|
| `board.png` | 2048×2048 | randlos gefüllt | nur die Oberfläche — kein Raster, keine Wände, keine Objekte |
| `wall.png` | 512×64 | randlos gefüllt | ein waagerechter Materialbalken |
| `center.png` | 512×512 | Magenta `#FF00FF` | Mittelstück, überschreibt das gezeichnete Logo |
| `robot-<farbe>.png` | 512×512 | Magenta `#FF00FF` | ein Spielstein, freigestellt |
| `symbol-<form>.png` | 512×512 | Magenta `#FF00FF` | ein Emblem, freigestellt |

Farben: `red`, `green`, `blue`, `yellow`, `silver`.
Formen: `circle`, `triangle`, `square`, `hexagon`, `vortex`.

**Zum Freistellen:** Runway liefert keine Transparenz. Generiere auf flachem
Magenta — der Client stanzt die Farbe beim Laden aus (weiche Kante gegen
Farbsäume) und schneidet anschließend auf den sichtbaren Inhalt zu. Ein
großzügiger Rand um das Motiv schadet also nicht. Wichtig ist nur, dass im
Motiv selbst kein Magenta vorkommt.

---

## Zwei Regeln, bevor du Credits verbrennst

**Ruhig schlägt schön.** Der Untergrund ist Hintergrund. Alles mit kräftigem
Kontrast, harten Kanten oder Struktur kämpft mit den Wandbalken, und dann sieht
man das Spiel nicht mehr. Prompte ausdrücklich auf flach, kontrastarm,
gleichmäßig ausgeleuchtet.

**Ein Feld ist etwa 45 Pixel groß.** Fein ausgearbeitete Roboter werden dabei zu
Matsch. Die Sprites müssen als *Silhouette* funktionieren: wenige große Formen,
klarer Umriss, kaum Binnendetail. Kneif beim Betrachten die Augen zusammen —
wenn du dann nicht mehr erkennst, was es ist, wird es im Spiel nicht besser.

---

## Prompts für Runway

### Untergrund (`board.png`)

```
Top-down view of an empty aged parchment surface, completely flat and even,
seamless uniform texture, soft diffuse lighting with no hotspots, very low
contrast, muted desaturated tones, subtle paper grain only.
No objects, no lines, no grid, no symbols, no text, no border, no vignette.
Photographed perfectly perpendicular from directly above.
```

Für andere Stimmungen nur die Materialangabe tauschen und den Rest stehen
lassen — der Rest ist genau das, was das Bild ruhig hält:

- `brushed dark steel plate with faint machining marks`
- `deep space starfield, very dark, tiny faint stars only`
- `worn concrete workshop floor, pale grey`
- `dark green felt game table surface`

Bei dunklen Untergründen im `theme.json` auch `palette.wall` auf einen hellen
Wert setzen (z.B. `#e8e4d8`) und `palette.grid` abdunkeln — sonst verschwinden
Wände und Raster.

### Roboter (`robot-red.png` …)

Erst einen erzeugen, dann die vier anderen **mit dem ersten als Referenzbild**
(Gen-4 References, bis zu drei Referenzen). Nur das Farbwort ändern, sonst
nichts — so wirken sie wie eine Familie statt wie fünf Einzelstücke.

```
A small chunky toy robot game piece, viewed from directly above at a slight
forward tilt. Glossy red plastic, bold simple silhouette, large clear shapes,
almost no fine detail. Centred in frame with generous margin.
Isolated on a flat pure magenta #FF00FF background, even studio lighting,
no shadow cast onto the background, no reflections of the background,
no text, no logo.
```

Farbwörter: `red`, `green`, `blue`, `yellow`, `brushed silver-grey`.

Wenn deine fünf Roboter formgleich sein sollen und nur die Farbe unterscheidet:
einen einzigen in Weiß/Hellgrau generieren, für alle fünf Slots dieselbe Datei
verwenden und im `theme.json` `"robotTint": true` setzen — der Client färbt sie
dann ein und erhält dabei die Schattierung.

### Symbole (`symbol-circle.png` …)

In der Vorlage steht `"symbolTint": true`. Generiere die Embleme deshalb
**farblos** — der Client färbt jedes in die vier Zielfarben ein. Das spart drei
Viertel der Generierungen und hält die Farben exakt konsistent.

```
A bold geometric circle emblem, flat icon style, thick even strokes,
pure white with soft grey shading, no colour at all. Centred in frame.
Isolated on a flat pure magenta #FF00FF background, no text, no glow,
no outline, no drop shadow.
```

Nur das erste Wort tauschen: `circle`, `upward-pointing triangle`,
`square`, `regular hexagon`.

Der Wirbel wird **nicht** eingefärbt (er gehört keiner Farbe) — den also
farbig generieren:

```
A bold spiral vortex emblem with four curved arms in red, green, blue and
yellow, flat icon style, thick strokes, centred in frame.
Isolated on a flat pure magenta #FF00FF background, no text, no glow.
```

### Wandmaterial (`wall.png`)

```
A horizontal bar of dark weathered steel, filling the entire frame edge to
edge, flat top-down view, even lighting, uniform along its length,
no ends visible, no highlights at the frame edges, no text.
```

Der Balken wird auf Feldlänge gestreckt und hunderte Male gezeichnet — je
gleichmäßiger er ist, desto weniger fällt die Wiederholung auf.

---

## Manifest-Felder

```jsonc
{
  "name": "…",                  // Beschriftung in der Auswahlliste
  "default": true,              // Vorauswahl für Geräte ohne eigene Einstellung
  "template": true,             // nur für Vorlagen: nicht in der Auswahl zeigen
  "chromaKey": "#ff00ff",       // auszustanzende Farbe, oder null bei echter Transparenz
  "chromaTolerance": 90,        // größer = großzügiger; bei Farbsäumen erhöhen

  "palette": { … },             // Farben für alles, was nicht als Bild vorliegt
  "assets":  { … },             // Dateinamen; fehlende Dateien werden übersprungen

  "options": {
    "centerLogo": "genailab",   // Mittelstück: "genailab" (Standard) oder "vortex"
    "drawGrid":    true,        // Rasterlinien zeichnen (bei eigenem Raster im Untergrund: false)
    "symbolTint":  true,        // farblose Embleme in die Zielfarben einfärben
    "robotTint":   false,       // ein Robotermotiv für alle fünf Farben einfärben
    "robotShadow": true         // Schlagschatten unter den Spielsteinen
  }
}
```

`palette` wird über die Standardwerte des hellen Bretts gelegt — du musst nur
angeben, was abweichen soll.

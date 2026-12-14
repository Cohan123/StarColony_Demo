# StarColony

Interaktive Weltraum- und Koloniesimulation (Web-App, TypeScript + Canvas).

Ablauf: **Sonnensystem** prozedural erzeugen → Planeten anklicken →
Planetenoberfläche wird mit der **parametertreu analysierten Dwarf-Fortress-
Weltgenerierung** erzeugt → Landeplatz auf der Weltkarte wählen (Embark-artig)
→ lokale Strategiekarte (48×48 aus dem Eltern-Tile) → Kolonie aufbauen
(Minen, Fabriken, Kraftwerke, Lager, Wohngebäude) mit Ressourcenförderung,
Produktion und Energiebilanz. Spielstand per JSON-Datei + Browser-Speicher.

## Starten

```bash
npm install
npm run dev        # http://127.0.0.1:5173
npm test           # alle Modultests (Vitest)
npm run build      # Produktions-Build nach dist/
```

## Architektur (modular)

```
src/core/      rng.ts (Seed-Ableitung, 4 Streams wie DF-UI), util.ts
src/system/    starSystem.ts — Sterne/Planeten/Monde, deterministisch
src/planet/    planetAdapter.ts — Planet -> DF-Weltgen-Parameter + Seeds
src/worldgen/  params.ts (DF-Schema + exakte Presets), fields.ts (Feldkern,
               Schnittstelle FieldGenerator), biomes.ts, rivers.ts,
               geology.ts (DF-Gesteinsliste), rejection.ts (24 DF-Gründe),
               generator.ts (DF-Phasen-Treiber + Rejection-Schleife)
src/local/     localMap.ts — Tile-Expansion der Embark-Karte (konsistent)
src/colony/    simulation.ts — Gebäude, Energie, Produktion, Ticks
src/save/      savegame.ts — vollständiger Spielstand (JSON)
src/ui/        systemView.ts, worldView.ts, colonyView.ts (Canvas),
               tileset.ts (CrunchyTile-Blob-Autotiling über Layer-Stapel),
               landscape.ts (Landschafts-Deko + Profil aus den Landeplatz-Feldern),
               camera.ts (Zoom/Schwenk für Welt- und Kolonieansicht),
               zlevels.ts (Höhen-Ebenen −3…+5 der Koloniekarte),
               resources.ts (Erz-Stufen für die Ressourcen-Hervorhebung)
src/main.ts    App-Steuerung, Panels, Speichern/Laden
tests/         rng, params, biomes, worldgen, system, local/colony/save, tileset,
               landscape, camera, local-water, zlevels, resources
public/tilesets/  Oberflächen-Sheets (CC0) + manifest.json
tools/         generate-tilesets.mjs — Sheets aus CrunchyTile-Presets erzeugen
```

## Oberflächen-Tilesets (CrunchyTile, CC0)

Welt- und lokale Karte zeichnen Texturen statt Farbflächen: 11 Sheets
(Ozean, Flachwasser, Strand, Plains, Wüste, Gletscher, Tundra, Sumpf, Wald,
Hügel, Berge) aus den Overhead-Presets von https://crunchytile.com,
als transparent geränderte Layer gestapelt (jeder Biotop-Stapel in
`src/ui/tileset.ts`, nach dem `WORLD_STACK`-Prinzip der Website), Blob-47-
Autotiling plus Varianten- und Spiegelungs-Hash gegen Wiederholung.
Neu erzeugen (Module werden von crunchytile.com gecacht):

```bash
node tools/generate-tilesets.mjs   # schreibt public/tilesets/*.png + manifest.json
```

Alles Generierte ist CC0 (siehe `public/tilesets/README.txt`). Fallback:
Zellen < 8 px oder noch nicht geladene Sheets zeichnen die alten Biom-Farbflächen.

Wasser am Landeplatz wird lokal sichtbar: Flüsse als Mäander (inkl.
Durchfluss von/zu Fluss-Nachbartiles), Seen als Teich um die Tile-Mitte
(relatives See-Level + Radius) bzw. Ufer-Ellipse bei See-Nachbarn, Ozean
über Höhen-Schwelle plus Uferstreifen bei Ozean-Nachbarn (`localMap.ts`).

**GUI der Kolonieansicht** (nach Skizze): links das **Baumenu** (alle
Gebäudetypen mit Kosten/Grundfläche, darunter Werkzeuge
Straße/Logistikroute/Abriss + Ressourcen-Overlay), rechts Boxen
**Karte** (Zoom + Ebenen durchschalten), **Zelle** (Boden/Ressourcen/
Gebäude zur Mausposition), **Spielgeschwindigkeit** (Pause/×1/×2/×3
+ Nächster Tag, ganz oben über der Karten-Box) und **Kontext** (erscheint kontextbezogen — am
Logistikzentrum dessen Routing-Schalter für Export/Import).
Oben in der Kopfleiste steht bei mehreren Kolonien ein
**Kolonie-Pulldown** zum Auswählen der jeweiligen Kolonie.

Gebäude brauchen neben Energie auch **Personal** (Bevölkerung):
Kraftwerk 2, Hydroponik 3, Mine 2, Fabrik 4, Logistikzentrum 2
(Wohnhaus/Lager sind passiv). Die Zuteilung erfolgt priorisiert
(Kraftwerk → Hydroponik → Mine → Fabrik → Logistik, dann
Bau-Reihenfolge); unbesetzte Gebäude arbeiten nicht (keine Energie/
Förderung/Produktion/Nahrung, kein Hub-Bonus) und zeigen ein ⚠-Badge.
Personal-Stand („5/11 · ⚠ 2 unbesetzt“) steht im Kolonie-Panel —
Bevölkerungswachstum (Wohnhäuser + Nahrung) besetzt sie nach und nach.

Die Kopfzeile zeigt je Ressource Bestand **und Tagesbilanz**
(„Erz 97+4“, grün +, rot −, inkl. Handels-Vorschau des
Versorgungsnetzes). Auch im Kolonie-Panel als „Tagesbilanz
(ohne Handel)“.

Das **Koloniezentrum** (3×3, passiv) ist das Gründungsgebäude und
Hauptstadt — es darf pro Planet **nur einmal** gebaut werden
(planetweite Prüfung inkl. Geisterbild-Rot + Meldung) und gibt
**+2 Nahrung/Tag** passiv. Jede andere Kolonie desselben Planeten
gilt als **Außenposten** mit **+1 Nahrung/Tag** passiv. Auf der
Weltkarte trägt die Hauptstadt einen Goldstern; Panel/Pulldown
beschriften Hauptstadt bzw. Außenposten.

Mehrere Kolonien pro Welt sind **persistent**: Jede Landung an einem
neuen Tile gründet eine eigene Kolonie (eigene lokale Karte + Zustand),
Landung am selben Tile öffnet sie wieder — nichts wird überschrieben.
Kolonien per Umschalter im Kolonie-Panel oder „Öffnen“ in der
Welt-Panel-Liste wechseln. Der Tag-Tick läuft über **alle** Kolonien.

Führt eine Straße bis an den Rand der lokalen Karte (48×48), entsteht
dort eine **Anschlussstelle (Tor)** zur Planetenoberfläche
(`src/planet/planetNetwork.ts`): Cyan-Pfeilring an der Randzelle,
Torstation (Ring) am Kolonie-Tile auf der Planet/Embark-Karte.
Kolonien mit Toren bilden ein **Versorgungsnetz**: paarweise Routen
(gestrichelte Bögen, Shuttle pendelt darauf) und tägliche
Erz-/Güter-Ströme zwischen Überschuss- und Mangel-Kolonien
(gedeckelt, deterministisch). **Logistikzentrum** (neu): Hier wird
je Ressource Export/Import ein-/ausschaltbar (`routing`-Flags) und
die Versandkapazität verdoppelt (8 Erz / 6 Güter je Route);
ohne Zentrum gelten Standard-Richtlinien in Basis-Kapazität.
Optisch simulieren Fahrzeuge den Warenverkehr: lokal Trucks auf
Straßen zwischen verbundenen Gebäuden (Mine→Fabrik/Lager/Logistik
ore, Fabrik→Wohnhaus/Lager goods, Hydroponik→Wohnhaus food) — **alle**
Verbraucher im Straßen-Netz werden angefahren, Fahrzeuge fahren
**ausschließlich auf Straßen** und erreichen Gebäude an deren
Straßenkante (Andockzelle), nie durch Grundflächen. Zusätzlich lassen
sich **manuelle Logistikrouten** anlegen (Werkzeug „Logistikroute“:
Quelle → Ziel klicken; nur mit existierendem Straßenpfad, Liste +
Entfernen im Panel). Auf Planetenrouten pendeln Shuttles — alles
deterministische Funktionen der Zeit (`src/ui/vehicles.ts`).
Bodenfahrzeuge sind **nur auf ihrer Boden-Ebene sichtbar** (Zelle trägt
die Fahrt: Oberfläche = ihre Ebene) — im Nebel darüber, im Himmel und
unterirdisch bleiben sie ausgeblendet (Flug-/Untergrundfahrzeuge sind
eigene, noch nicht implementierte Kategorien; Planeten-Shuttles sind
davon ausgenommen und fliegen immer auf den Routen).
Routen-Status steht im Welt-Panel („Kolonien & Planetennetz“) und
im Kolonie-Panel („Tor-Anschluss“).

Die Planet/Embark-Karte zeigt die gegründete Kolonie als Cyan-Symbol
(Rhombus mit Kern; Flagge + „Kolonie“-Label bei Zellen ≥ 12 px) am
Landeplatz-Tile, solange die Kolonie existiert. Im Panel steht dazu
ein Hinweis (inkl. Warnung, dass erneutes Landen die Kolonie zurücksetzt).

Welt- und Kolonieansicht sind zoom- und schwenkbar: Strg+Mausrad
(cursorstabil), Ziehen, Buttons im Panel, `+`/`-`/`0`, Doppelklick =
zurücksetzen. Gezoomte Weltkarten (Zellen ≥ 8 px) nutzen dann auch die
Tileset-Texturen.

Die Koloniekarte hat zusätzlich Höhen-Ebenen wie in Dwarf Fortress
(`src/ui/zlevels.ts`): **Mausrad blättert die Ebene** (−3 bis +5, per
Vorgabe begrenzt), Strg+Mausrad zoomt. Jede Zelle hat eine
Oberflächen-Ebene aus ihrer DF-Elevation (Bänder 0–99/100–299/300–400,
Gebirge bis +5; Ozean-Oberfläche = 0): Auf ihr zeigt die Karte die
Landschaft, darunter Gestein (Boden/Stein/Tiefe mit Erz- und
Aquifer-Sichtbarkeit), darüber Himmel. Bauen/Abriss geht nur auf der
Oberflächen-Ebene der Zelle (mit Hinweismeldung sonst). Start-Ebene =
Oberfläche der Mittelzelle; Buttons Ebene ↑/↓ im Panel, Tasten
Bild↑/Bild↓ oder `,`/`.`.
Liegt eine Oberfläche eine Ebene unter der
Ansicht (Klippenkante), wird sie **neblig** statt schwarz gezeigt
(gedämpftes Gelände unter Nebelschicht); zwei oder mehr Ebenen
darunter bleibt Himmel. Mausrad: 1 Notch = 1 Ebene.

Erzvorkommen sind auf der Koloniekarte farblich gestaffelt hervorgehoben
(Rhombus-Marker: Bernstein = mäßig 40–59/gut 60–79 abbaubar, leuchtendes
Cyan mit weißem Kern = reich 80+; unterirdisch dieselben Stufenfarben).
Das optionale **Ressourcen-Overlay** (Checkbox im Kolonie-Panel) rahmt
alle abbaubaren Zellen zusätzlich als helle Baken. Legende + Erz-Stufe
in der Zellinfo (`src/ui/resources.ts`).

Gebäude haben echte Grundflächen mit eigenem Tile-Motiv je Typ
(Fabrik/Kraftwerk/Lager/Logistikzentrum **4×4**, Mine **2×2**,
Wohnhaus **1×1**, Hydroponik **3×2**;
Klickzelle = Anker oben-links, alle Flächenzellen müssen Land +
unbelegt sein, Mine-Anker braucht Erz ≥ 40 wie bisher). Motive (Top-Down-SciFi über der Grundfläche):
Fabrik = Panel-Dachraster mit leuchtenden Oberlicht-Bändern,
Abluft-Stapeln und Silo; Kraftwerk = Fusionsreaktor (konzentrische
Ringe, Glow-Kern, radiale Kühlfinnen, Leitung zur Kuppel, Solarfeld);
Lager = Hallendach mit Lüfterboxen + Containerfeld mit Bay-Markierung
und Fahrspur; Mine = Bohrplattform + Terrassen-Grube mit leuchtenden
Adern, Förderband und Lorenwagen von oben; Wohnhaus = Kuppel-Habitat
mit Ringfundament, Fensterpunkten und Schleuse; Hydroponik =
Gewächshaus mit Pflanzrinnen, LED-Streifen und Wassertank (erzeugt
6 Nahrung/Tag bei Straßenverbindung; Bevölkerung isst 1/Kopf/Tag —
ohne Nahrung kein Wachstum, mit Hunger Rückgang). Beim Zeigen mit einem
Bauwerkzeug erscheint ein Geisterbild der Grundfläche (grün =
platzierbar, rot = belegt/Wasser/Ebene/Kosten). Abriss per Klick auf
eine beliebige Zelle der Fläche. Kosten/Effekte pro Gebäude
unverändert. (`src/colony/simulation.ts`, Zeichnung in
`src/ui/colonyView.ts: drawBuildingArt`.)

**Straßen** verbinden Gebäude für den Warenaustausch (Werkzeug
„Straße“, Ziehen malt Zellen, 1 Erz/Zelle; Abriss per Abriss-Werkzeug
auf der Zelle). Verbunden = über Straßen (und direkt berührende
Grundflächen) erreichbar, 4-Nachbarschaft. Regeln pro Tag:
Mine fördert nur angebunden; Fabrik produziert nur, wenn ihre
Komponente eine Mine enthält **und** Energieüberschuss besteht;
Bevölkerung wächst nur mit angebundenem Wohnhaus. Energie- und
Lagerkapazität gelten global (kein Straßenbedarf). Unverbundene
Mine/Fabrik/Wohnhaus zeigen ein ⚠-Badge an der Grundflächen-Ecke;
Status (Straßen-Zellen, verbundene Gebäude) steht im Panel.
(`roadComponents`/`placeRoad` in `src/colony/simulation.ts`.)

Die Kolonieansicht ist zusätzlich eine Landschaft: Höhenrelief (Hillshade)
und Deko (Nadel-/Laubbäume, Sträucher, Felsen, Erzkristalle, Kakteen,
Schilf, Grasbüschel, Schneeverwehungen) folgen den Zellenfeldern des
Landeplatzes (`src/ui/landscape.ts`) — Vegetation aus Regen/Temperatur,
Fels aus Elevation/Vulkanismus, Kristalle aus Erzreichtum. Das Kolonie-
Panel zeigt das abgeleitete Landschaftsprofil (Eltern-Biom, Höhenbereich,
Klima, Gewässer).

## Zur Weltgenerierung — wichtig

Die DF-Mechaniken (Parameter-Schema mit exakten Preset-Werten, sechs Felder,
Höhenbänder 0–99/100–299/300–400, Phasenfolge, 24 Rejection-Gründe,
Biom-Bedingungen aus den Hilfetexten, Geologie-Klassen, Skalierung aller
Zähl-Minima mit der Tilezahl) sind aus der REA-Analyse von Dwarf Fortress
53.16 übernommen. **Der Kernalgorithmus der Feldgenerierung ist in DF nicht
dekompiliert** (kein Ghidra auf dem Analyserechner) und hier als klar
gekennzeichneter, austauschbarer Ersatz (`ProvisionalMeshFieldGenerator`)
hinter der `FieldGenerator`-Schnittstelle implementiert. Details und
Entscheidungslage: [`docs/REA_GAPS.md`](docs/REA_GAPS.md),
Architektur: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).
Gebündelte Analyse & Sitzungsverlauf:
[`docs/dwarf-fortress-decompile/`](docs/dwarf-fortress-decompile/README.md)
(DF-Funde, Evidenz-Exporte, Umsetzung, Session 2026-12-09).

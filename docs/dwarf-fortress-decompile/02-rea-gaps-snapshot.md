# REA-Lückenanalyse: DF-Weltgenerierung als Grundlage von StarColony

> **Snapshot, eingefroren am 2026-12-09** in diesen Ordner kopiert.
> Kanonische, weiter gepflegte Fassung: [`../REA_GAPS.md`](../REA_GAPS.md).
> Bei Änderungen zählt dort der neuere Stand.

> Entscheidung 2026-12-09 (Nutzer): **Hybrid.** StarColony übernimmt alle belegten
> Mechaniken exakt; der fehlende Kernalgorithmus ist als `ProvisionalMeshFieldGenerator`
> hinter der `FieldGenerator`-Schnittstelle dokumentiert provisorisch und wird
> durch die echte REA-Extraktion ersetzt, sobald ein Decompiler verfügbar ist.
> Keine der unten markierten Lücken wird als DF-Original ausgegeben.

Stand: 2026-12-09. Zielsystem: Dwarf Fortress 53.16 (klassisch, Linux),
`~/Games/dwarf-fortress-53.16/dwarfort`, ELF x86-64, stripped, 33 MB,
SHA-256 `fde60a0273deab619db1d8363ec206952dc70ffdf4d446744e2e531a4351feee`.

## Was auf diesem Computer vorhanden ist (verifiziert)

- **Keine REA-Implementierung der Weltgenerierung.** Kein dekompilierter Code,
  kein Ghidra/Hopper/IDA/Kuna installiert (`GHIDRA_INSTALL_DIR` nicht gesetzt,
  nirgends auf dem System gefunden), REA-Provider nicht konfiguriert.
  Kein bestehendes Weltraum-/Kolonieprojekt in `~/Projekte`, `~/projects`,
  `~/workspace`, `~/Dokumente/Projekte` (geprüft; `StarCrawler-*` sind fremde
  Projekte ohne Weltgen-Code).
- **Vorhandene Analyse-Artefakte** (`/tmp/opencode/df-analysis/`):
  - `region9-world_gen_param.txt` / `region11-world_gen_param.txt` —
    vollständiges Param-Schema mit echten Preset-Werten (POCKET 17×17,
    MEDIUM 129×129), per `-gen`-Laufzeit-Export erzeugt.
  - `strings.txt` (284 871 Strings), `refs.txt` (47 String-Referenzen in der
    Megafunktion), `find_refs2.py`/`disas.py` (Capstone), `elfinfo.py`.
  - Sites-/History-Exporte der Testwelten.

## Was aus der Analyse exakt belegt ist (wiederverwendbar)

1. **Param-Schema + Presets** (s. o. genannte Param-Files): `DIM`, `END_YEAR`,
   6 Felder (min:max:Variance), `*_FREQUENCY` (6 Bandgewichte),
   `*_RANGES` (Mindest-Tiles je Band), `REGION_COUNTS` je Biom,
   `GOOD/EVIL_SQ_COUNTS`, Peaks/Vulkane/Flüsse/Höhlen/Civs, Cavern-Layer,
   `EROSION_CYCLE_COUNT`, `SUBREGION_MAX`, `MINERAL_SCARCITY`.
2. **Phasenfolge** (.rodata-Statusstrings): Elevation → Temperature → Rivers →
   Lakes+Minerals → Vegetation → Verify Terrain → Wildlife → Recount Legends →
   Placing Civilizations → Cave Civs/Pops → Other Beasts → Megabeasts →
   Good/Evil → Caves → Prehistory Init → Jahresloop → Finalizing civ
   mats/art/uniforms/sites. Alle Phasen in einer 65-KB-Megafunktion
   (`0x1ddcd70`–`0x1decdb7`, FDE-verifiziert).
3. **Rejection-System:** 24 Fehlgründe (LACK OF PEAKS … NO CIVILIZATIONS
   AVAILABLE), Cold-Block ab `0x1deb820`, Rücksprung in die Neu-Würfelung.
   Höhenbänder 0–99 / 100–299 / 300–400; Peak = Elevation 400;
   Vulkan = Volcanism 100; Savagery ≥ 66 blockiert Civ-Platzierung.
4. **Biom-Bedingungen** (wörtlich aus Hilfetexten):
   - Swamp: mid-elevation, mid-to-high rainfall, low drainage, non-freezing
   - Desert: mid-elevation, very low rainfall, non-freezing
   - Forest: mid-elevation, high rainfall, high drainage, non-freezing
   - Mountain: high elevation; Ocean: low elevation
   - Glacier: mid-elevation, very high drainage, freezing
   - Tundra: mid-elevation, low-to-mid drainage, freezing
   - Grassland: mid-elevation, low-to-mid rainfall, low-to-mid drainage, non-freezing
   - Hills: mid-elevation, low-to-mid rainfall, high drainage, non-freezing
5. **Platzierungsregeln** aus Raws: Civ-Startbiome (`entity_default.txt`),
   Geologie-Klassen (`inorganic_stone_layer.txt`: sedimentary/intrusive/
   extrusive/metamorphic), Lua-Generatorfolge (`generators.lua`).
6. **Skalierung:** Zähl-Minima ∝ Tilezahl (POCKET→MEDIUM Faktor ~57,6).

## Was FEHLT (vor Ersatzentscheidung zu klären)

1. **Kernalgorithmus der Feldgenerierung** — Mesh-Erzeugung, Interpolation,
   Anwendung von `*_FREQUENCY`-Gewichten und Variance-Zahlen in der
   Megafunktion ist **nicht dekompiliert**. Nur die Parameter sind bekannt,
   nicht die Mathematik. Ohne Ghidra-Installation keine exakte Rekonstruktion.
2. **Fluss-/Erosionsalgorithmus** — nur Param-Namen (`RIVER_MINS`,
   `EROSION_CYCLE_COUNT`, `PERIODICALLY_ERODE_EXTREMES`,
   `OROGRAPHIC_PRECIPITATION`) +aa Phase „Running rivers…/Forming lakes…".
3. **Exakte Biom-Schwellen** — nur qualitative Hilfetext-Beschreibungen;
   numerische Cutoffs (z. B. freezing-Temperatur, Rainfall-Bänder) unbekannt.
4. **Subregion-Partitionierung** (`SUBREGION_MAX`) — Algorithmus unbekannt.
5. **Mineral-/Ader-Platzierung** (`MINERAL_SCARCITY`, Lake/Mineral-Phase) —
   Algorithmus unbekannt.
6. **UI-Seed-Ableitung** — 22-Zeichen-Seeds (world/history/name/creature) →
   RNG-Streams nicht extrahiert. CLI-Pfad (`-gen`) ist nachweislich defekt
   (Seed = 1 Byte `0xAA`, nichtdeterministisch) und daher keine Vorlage.
7. **Lokale Tile-Expansion** (Embark: Welt-Tile → lokale Karte, Z-Ebenen aus
   `LEVELS_*`) — Parameternamen bekannt, Abbildungsdetails nicht extrahiert.

## Konsequenz

„EXAKT den DF-Algorithmus" verwenden hieße, Punkt 1–7 per REA-Decompilation
(nach Ghidra-Installation) zu extrahieren — großer, aber der einzige Weg zu
echter Byte-/Mechanik-Treue. Alternativ parametertreue Rekonstruktion aller
belegten Mechaniken (Punkte 1–6 oben) mit dokumentiertem, eigenem
Interpolationskern hinter einer austauschbaren Schnittstelle.

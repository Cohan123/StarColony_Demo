# DF-Weltgenerierung — belegte Funde (Dwarf Fortress 53.16)

Stand der Analyse: 2026-12-09. Methoden: `strings`-Extraktion,
Capstone-Disassembly (chunkweise; Detailmodus führte zu OOM-Kill),
Laufzeit-Exporte per CLI-Generierung in einer Wegwerf-Kopie.
Kein Ghidra/Hopper/IDA/Kuna auf dem System → keine Decompilierung;
alle Aussagen unten sind aus Strings, Disassembly-Ankern und
Laufzeit-Exporten belegt (Details und Lücken: [`02-rea-gaps-snapshot.md`](02-rea-gaps-snapshot.md)).

## 1. Binary & Lage der Weltgen-Parameter

- Installation: `~/Games/dwarf-fortress-53.16`, Binary `dwarfort`,
  ELF x86-64, stripped, 33 MB, SHA-256
  `fde60a0273deab619db1d8363ec206952dc70ffdf4d446744e2e531a4351feee`.
- Spielstände: `~/.local/share/Bay 12 Games/Dwarf Fortress/save/`
  (dort `region1`, per „CREATE WORLD NOW“ erzeugt, Snapshots bis Jahr 100,
  611 Units, 16 MB).
- Weltgen-Parameter sind **hart im Binary** (UI-Klasse `world_gen_param_*`),
  nicht in `data/`. Token-Schema + Presets (SMALLER/SMALL/MEDIUM/LARGE/
  POCKET × REGION/ISLAND) als String-Block bei File-Offset
  `0x1dec000` / `0x1debe55`. `prefs/world_gen.txt` wird nur beim Speichern
  eigener Sets geschrieben (existiert in dieser Installation nicht).
- Das exportierte Param-File (`region<N>-world_gen_param.txt`, s.
  `evidence/`) ist das vollständige Schema: `DIM`, `EMBARK_POINTS`,
  `END_YEAR`, `BEAST_END_YEAR`, Felder `ELEVATION / RAINFALL /
  TEMPERATURE / DRAINAGE / VOLCANISM / SAVAGERY` (je `min:max:Variance`),
  `*_FREQUENCY` (6 Bandgewichte), `*_RANGES` (Mindest-Tilezahlen je Band =
  Rejection-Schwellen), `REGION_COUNTS` je Biom, `GOOD/EVIL_SQ_COUNTS`,
  Peaks/Vulkane/Flüsse/Höhlen/Civs, Cavern-Layer, `EROSION_CYCLE_COUNT`,
  `SUBREGION_MAX`, Kreativ-/Interaktionszahlen.

## 2. Preset-Werte (Laufzeit-Exporte, belegt)

| | POCKET REGION | MEDIUM REGION |
| --- | --- | --- |
| `DIM` | 17:17 | 129:129 |
| `SITE_CAP` | 18 | 1040 |
| `TOTAL_CIV_NUMBER` | 5 | 40 |
| `*_RANGES` (Rain/Drain/Sav/Volc) | alle `0:0:0` | `2080:4160:2080` |
| `REGION_COUNTS` | alle `0:0:0` | z. B. FOREST `1040:3:3`, MOUNTAINS/OCEAN/GRASSLAND/HILLS `2080:…` |
| `RIVER_MINS` | 1:1 | 100:100 |
| `PEAK_NUMBER_MIN` / `VOLCANO_MIN` | — | 12 / 3 |
| `END_YEAR` / `EMBARK_POINTS` | 250 / 1504 | 250 / 1504 |
| `*_FREQUENCY` | `1:1:1:1:1:1` | `1:1:1:1:1:1` |

Beide Voll-Exporte liegen in [`evidence/`](evidence/)
(`POCKET_REGION-world_gen_param.txt`, `MEDIUM_REGION-world_gen_param.txt`).
Skalierung: Zähl-Minima wachsen proportional zur Tilezahl
(POCKET→MEDIUM Faktor ~57,6).

## 3. Generierungs-Struktur (Megafunktion + Phasen)

- Die gesamte Weltgenerierung ist eine ~65-KB-Megafunktion
  (`0x1ddcd70`–`0x1decdb7`, FDE-verifiziert), alle Phasen/Checks inlined.
  Statusausgaben über `graphics::adds`.
- Phasen (`_rodata_`-Statusstrings, in Reihenfolge): Preparing elevation →
  Setting temperature → Running rivers → Forming lakes and minerals →
  Growing vegetation → Verifying terrain → Importing wildlife →
  Recounting legends → Finished prehistory → Placing civilizations →
  Making cave civilizations/pops → Placing other beasts/megabeasts →
  Placing good/evil → Placing caves → Prehistory init → Jahresloop
  (`Historical figures:`) → Finalizing civ mats/art/uniforms/sites.
  Exakte Verschränkung Finalizing ↔ Jahresloop statisch unaufgelöst.
- String-Referenzen der Megafunktion: `evidence/megafunction-string-refs.txt`
  (47 Referenzen), Skripte dazu in `evidence/scripts/`.

## 4. Rejection-System

- Cold-Block ab `0x1deb820`: je Fehlgrund Status-String + Rücksprung in die
  Schleife (Karte neu würfeln).
- Anzahl der Gründe: **Quellenlage uneinheitlich** — die Lückenanalyse /
  StarColony-Implementierung zählt **24** Gründe (`LACK OF PEAKS` …
  `NO CIVILIZATIONS AVAILABLE`), die DF-Projektnotiz zählte **25**
  Status-Strings in der Megafunktion. Für StarColony maßgeblich sind die
  24 mit Namen belegten Gründe in `src/worldgen/rejection.ts`.
- Höhenbänder (exakt, aus Rejection-Strings belegt): **0–99 / 100–299 /
  300–400**. Peak = Elevation 400; Vulkan = Volcanism 100;
  Savagery ≥ 66 blockiert Civ-Platzierung.

## 5. Biom-Bedingungen (wörtliche Hilfetexte)

- **Swamp:** mid-elevation, mid-to-high rainfall, low drainage, non-freezing
- **Desert:** mid-elevation, very low rainfall, non-freezing
- **Forest:** mid-elevation, high rainfall, high drainage, non-freezing
- **Mountains:** high elevation · **Ocean:** low elevation
- **Glacier:** mid-elevation, very high drainage, freezing
- **Tundra:** mid-elevation, low-to-mid drainage, freezing
- **Grassland:** mid-elevation, low-to-mid rainfall, low-to-mid drainage, non-freezing
- **Hills:** mid-elevation, low-to-mid rainfall, high drainage, non-freezing

Die numerischen Cutoffs dahinter sind **nicht** extrahiert (Lücke #3 in
[`02-rea-gaps-snapshot.md`](02-rea-gaps-snapshot.md)); StarColony nutzt
dokumentiert provisorische Schwellen bei exakten Höhenbändern.

## 6. Platzierung, Geologie, Lua-Generatoren (aus Raws)

- Civ-Startbiome (`entity_default.txt`): Zwerge `EXCLUSIVE_START_BIOME:MOUNTAIN`,
  Elfen `ANY_FOREST`, Menschen `ANY_GRASSLAND/SAVANNA/SHRUBLAND`,
  Goblins `ANY_LAND` (im bösen Gebiet); `MAX_POP_NUMBER:10000`,
  `MAX_SITE_POP_NUMBER:120`.
- Geologie (`inorganic_stone_layer.txt`): 25 Layer-Gesteine — 11 SEDIMENTARY,
  3 IGNEOUS_INTRUSIVE, 5 IGNEOUS_EXTRUSIVE, 6 METAMORPHIC; die Klassen
  steuern das Vorkommen je Region.
- Prozedurale Raws per Lua (`data/init/generators.lua`, `generate()`):
  materials → items → languages → creatures → interactions → entities
  (Dämonen-/Albtraum-/Titan-Typen, Forgotten Beasts je Layer-Typ,
  göttliche/mythische Materialien, Secrets/Flüche).

## 7. Laufzeit-Experimente & CLI-Fallstricke

Durchgeführt in einer Kopie (`/tmp/opencode/df-test`, echtes `HOME` nötig;
Test-Regionen 9/10/11 danach aus dem echten Save gelöscht, `region1`
unverändert verifiziert):

- `./run_df -gen <region> <seed> "<PRESET>"` erzeugt Welt +
  `region<N>-world_gen_param.txt`, `-world_history.txt`,
  `-world_sites_and_pops.txt`, `-detailed.bmp`.
- **MEDIUM REGION (Seed 1):** regulär bis Jahr 250, ~7,8 Min. in einem Lauf,
  47 MB, 1328 Units, 232 543 Endpopulation (Jahr 250).
- **POCKET REGION (2× Seed 3498):** Export endet bei Jahr 30 (Snapshots
  1/10/20/30, nur 17 Units, 1421 Population), obwohl das Param-File
  `END_YEAR:250` sagt. Ursache ungeklärt (Vermutung: `BEAST_END_YEAR:30:80`
  oder Civ-Kollaps im Jahr 30) — offener Punkt.
- **CLI-Seed defekt:** `-gen … 3498` schreibt Seed-Strings als einzelnes
  Byte `0xAA` (die UI erzeugt lesbare 22-Zeichen-Seeds). Gleicher Seed +
  Preset (Slots 9/10, POCKET, 3498) → verschiedene Welten (`world.dat` ab
  Byte 9 verschieden, Exporte verschieden). CLI-Generation ist in 53.16
  faktisch nicht deterministisch.
- **`-gen` segfaultet flaky** (~50 % der Läufe) direkt nach
  `Resizing font to 8x12` in der Grafik-Init, vor der Generierung; Retry
  hilft. Mit frischem `HOME` segfaultete der einzige Lauf ebenfalls dort.

## 8. Methodengrenzen

- Kein Ghidra/Hopper/IDA/Kuna auf dem System, REA-Provider nicht
  konfiguriert → keine Decompilierung, nur `strings` + Capstone-
  Chunk-Disassembly + Laufzeit-Exporte.
- Noise-/Interpolationsdetails der Feldgenerierung bleiben unbelegt.
- Was exakt fehlt (Kernalgorithmus, Fluss/Erosion, Biom-Schwellen,
  Subregionen, Mineral-Platzierung, UI-Seed-Ableitung, lokale
  Tile-Expansion): siehe [`02-rea-gaps-snapshot.md`](02-rea-gaps-snapshot.md), Lücken #1–#7.

# Umsetzung der DF-Funde in StarColony

Entscheidung des Nutzers (2026-12-09): **Hybrid** — alle belegten
Mechaniken exakt übernehmen, den fehlenden Kernalgorithmus als
`ProvisionalMeshFieldGenerator` hinter der `FieldGenerator`-Schnittstelle
dokumentiert provisorisch führen und austauschbar halten. Nichts
Provisorisches wird als DF-Original ausgegeben
(Details: [`02-rea-gaps-snapshot.md`](02-rea-gaps-snapshot.md), Lücken #1–#7).

## Fund → Code-Modul

| DF-Fund (belegt) | StarColony-Umsetzung |
| --- | --- |
| Param-Schema + Presets POCKET/MEDIUM verbatim aus Laufzeit-Exporten (`evidence/`) | `src/worldgen/params.ts` — Schema, exakte Preset-Werte, `*_RANGES`-Skalierung mit Tilezahl, `serializeParams` |
| Phasenfolge der Megafunktion | `src/worldgen/generator.ts` — Phasen + Rejection-Schleife (max. 60 deterministische Versuche, DF-Gründe im Log) |
| 24 Rejection-Gründe mit Namen (`LACK OF PEAKS` …) | `src/worldgen/rejection.ts` (Zählung 24 statt 25 s. `01-funde` §4) |
| Höhenbänder 0–99/100–299/300–400 exakt; Peak=400, Vulkan=Volcanism 100 | `src/worldgen/biomes.ts` (`elevationBand`), `generator.ts` (Peaks/Vulkane) |
| Biom-Hilfetext-Bedingungen (qualitativ verbatim) | `src/worldgen/biomes.ts` (`classifyBiome`) — Cutoffs dokumentiert provisorisch (Lücke #3), zentral in `BIOME_THRESHOLDS` |
| 25 Layer-Gesteine mit Klassen (11/3/5/6) | `src/worldgen/geology.ts` — Gesteinsliste mit Klassen, Fluss/Aquifer |
| Fluss-/Seephase (nur Namen/Params belegt) | `src/worldgen/rivers.ts` — provisorisch: Quellen auf Hochland-Tiles, steilster Abstieg |
| Seed-Strings: UI erzeugt 22-Zeichen-Seeds mit 4 Streams — Ableitung fehlt; CLI-`0xAA`-Defekt belegt | `src/core/rng.ts` — eigene, dokumentierte 4-Stream-Ableitung (world/history/name/creature), `Rng` mulberry32 deterministisch |
| Lokale Expansion (Embark) nur parametrisch belegt | `src/local/localMap.ts` — bilineare Feld-Abtastung ±0,5 Tile um das Eltern-Tile, Geologie 1:1, Erz ± Jitter, Fluss-Mäander/See-Level/Ozean-Schwelle relativ zum Eltern-Tile; Nachbar-Wasser (Uferstreifen/Durchfluss) s. `04-session` |
| Kernalgorithmus Feldgenerierung FEHLT | `src/worldgen/fields.ts` — `FieldGenerator`-Interface + `ProvisionalMeshFieldGenerator` (Rang-erhaltende Quantilabbildung auf `*_RANGES`-Anteile); einziger auszutauschender Teil bei echter REA |

## Datenfluss (Kurzform, Details in `../ARCHITECTURE.md`)

```
System-Seed ──► StarSystem ──► Planet ──► planetToWorldParams()
  ──► generateWorld() [Felder → Peaks/Vulkane → Ozean → Flüsse/Seen →
      Biome → Geologie → Good/Evil → Subregionen → Rejection?]
  ──► expandLandingTile() ──► LocalMap 48×48 ──► tickColony()
GameState ──► JSON (Download + localStorage), Laden ohne Neu-Würfelung
```

## Was später exakt ersetzt werden kann

Ghidra-Extraktion des echten Kerns: nur `ProvisionalMeshFieldGenerator`
ersetzen — Params, Rejection, Biome, Geologie und UI bleiben unverändert.
Weitere DF-Presets (SMALL/LARGE/ISLAND) sind per `-gen`-Export zu
beschaffen statt zu erfinden (offener Punkt in der Projektnotiz-Liste
des Obsidian-Vaults).

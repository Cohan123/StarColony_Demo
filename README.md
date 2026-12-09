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
src/ui/        systemView.ts, worldView.ts, colonyView.ts (Canvas)
src/main.ts    App-Steuerung, Panels, Speichern/Laden
tests/         rng, params, biomes, worldgen, system, local/colony/save
```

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

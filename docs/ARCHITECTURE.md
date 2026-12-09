# Architektur

Entscheidungen (2026-12-09, Nutzer): Hybrid-Ansatz (Gerüst jetzt, DF-Kern
später exakt austauschbar), Web-App TypeScript+Canvas, Projektort
`~/Projekte/StarColony`.

## Datenfluss

```
System-Seed ──► StarSystem (Sterne/Planeten/Monde)
Planet ──► planetToWorldParams() ──► WorldGenParams (DF-Schema)
System-Seed + Planet-ID ──► Welt-Seed ──► generateWorld()
  Felder ──► Peaks/Vulkane ──► Ozean ──► Flüsse/Seen ──► Biome
  ──► Geologie ──► Good/Evil ──► Höhlen ──► Subregionen ──► Rejection?
  (≤60 Versuche, deterministische Versuch-Seeds, DF-Grund als Log)
Welt-Tile ──► expandLandingTile() ──► LocalMap (48×48, Felder interpoliert,
  Geologie 1:1 vom Eltern-Tile, Erz = Elternwert ± Jitter)
LocalMap + ColonyState ──► tickColony() (Mine→Erz, Fabrik→Güter nur bei
  Energieüberschuss, Bevölkerung bei Wohnraum+Gütern)
GameState ──► JSON (Download + localStorage), Laden ohne Neu-Würfelung
```

## Determinismus

- Alles Zufällige kommt aus `Rng` (mulberry32) mit aus Seed-Strings
  abgeleiteten Uint32-Werten (`deriveSeeds`: world/history/name/creature).
- Weltgen-Versuche nutzen `fork('attempt-N')` — gleiche Eingabe, gleiche Welt,
  gleiche Versuchsfolge (Tests verifizieren Hash-Gleichheit).
- System-/Planeten-Seeds: `planetSeedString(systemSeed, planetId)`.

## Konsistenz Sonnensystem → Welt → Lokal

- Planeten-Eigenschaften (Radius, Temperatur, Gravitation, Hydrologie,
  Tektonik, Erzreichtum) werden im Adapter auf DF-Feldskalen abgebildet
  (dokumentierte Spiel-Regeln in `planetAdapter.ts`).
- Lokale Karte tastet dieselben Welt-Felder bilineare ab; Gestein/Flux/
  Aquifer unverändert vom Eltern-Tile; Biome per denselben Regeln klassifiziert.

## Austauschbarkeit des DF-Kerns (REA)

`FieldGenerator`-Interface in `fields.ts`. Die Treiber-Logik (Phasen,
Rejection, Biome, Geologie, Platzierung) bleibt bei einem späteren
echten REA-Kern unverändert; nur die Klasse wird ersetzt. Siehe REA_GAPS.md.

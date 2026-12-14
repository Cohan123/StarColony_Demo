import { describe, it, expect } from 'vitest';
import type { LocalMap, LocalTile } from '../src/local/localMap';
import {
  newColony, placeBuilding, placeRoad, removeRoad, roadAt,
  roadComponents, tickColony, ROAD_COST_ORE, type ColonyState,
} from '../src/colony/simulation';

function syntheticMap(overrides: (t: LocalTile) => Partial<LocalTile> = () => ({})): LocalMap {
  const tiles: LocalTile[] = [];
  for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) {
    const base: LocalTile = {
      x, y, elevation: 200, rainfall: 50, temperature: 55, drainage: 50,
      volcanism: 10, savagery: 10, biome: 'GRASSLAND', water: 'NONE',
      rockName: 'Granit', flux: false, aquifer: false, oreRichness: 20,
    };
    tiles.push({ ...base, ...overrides(base) });
  }
  return {
    width: 12, height: 12, parentTileIndex: 0, parentTileX: 0, parentTileY: 0,
    parentBiome: 'GRASSLAND', tiles,
  };
}

function roadRow(c: ColonyState, local: LocalMap, y: number, x0: number, x1: number): void {
  for (let x = x0; x <= x1; x++) {
    const r = placeRoad(c, local, x, y);
    expect(r.ok || (!r.ok && r.error === 'ALREADY_ROAD')).toBe(true);
  }
}

describe('Straßen & Warenaustausch', () => {
  it('Straße kostet 1 Erz/Zelle, lehnt Wasser/Gebäude/doppelt ab, Abriss gibt frei', () => {
    const local = syntheticMap((t) => (t.x === 3 && t.y === 3 ? { water: 'LAKE' } : {}));
    const c = newColony();
    expect(placeRoad(c, local, 1, 1).ok).toBe(true);
    expect(c.ore).toBe(120 - ROAD_COST_ORE);
    expect(roadAt(c, 1, 1)).toBe(true);
    const dup = placeRoad(c, local, 1, 1);
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error).toBe('ALREADY_ROAD');
    const wet = placeRoad(c, local, 3, 3);
    expect(wet.ok).toBe(false);
    if (!wet.ok) expect(wet.error).toBe('WATER');
    expect(placeRoad(c, local, 12, 0).ok).toBe(false);
    expect(placeBuilding(c, local, 'HABITAT', 5, 5).ok).toBe(true);
    const onBuilding = placeRoad(c, local, 5, 5);
    expect(onBuilding.ok).toBe(false);
    if (!onBuilding.ok) expect(onBuilding.error).toBe('OCCUPIED');
    expect(removeRoad(c, 1, 1)).toBe(true);
    expect(roadAt(c, 1, 1)).toBe(false);
    expect(removeRoad(c, 1, 1)).toBe(false);
  });

  it('Mine ohne Verbindung fördert nicht; mit Straße zum Kraftwerk schon', () => {
    const local = syntheticMap((t) => (t.x === 8 && t.y === 2 ? { oreRichness: 80 } : {}));
    const c = newColony();
    expect(placeBuilding(c, local, 'POWER_PLANT', 0, 0).ok).toBe(true); // 4x4: 0..3
    const mine = placeBuilding(c, local, 'MINE', 8, 2);                  // 2x2: 8..9
    expect(mine.ok).toBe(true);
    expect(roadComponents(c).connected.size).toBe(0);
    expect(tickColony(c, local).minedOre).toBe(0);
    // Straße Zeile y=2 von x=4 (neben Kraftwerk) bis x=7 (neben Mine)
    roadRow(c, local, 2, 4, 7);
    expect(roadComponents(c).connected.size).toBe(2);
    expect(tickColony(c, local).minedOre).toBeGreaterThan(0);
  });

  it('Fabrik braucht Mine in ihrer Komponente (und Energie); isolierte Fabrik steht still', () => {
    const local = syntheticMap((t) => (t.x === 8 && t.y === 2 ? { oreRichness: 80 } : {}));
    const c = newColony();
    expect(placeBuilding(c, local, 'POWER_PLANT', 0, 0).ok).toBe(true);
    expect(placeBuilding(c, local, 'MINE', 8, 2).ok).toBe(true);
    expect(placeBuilding(c, local, 'FACTORY', 4, 6).ok).toBe(true); // 4x4: x4..7,y6..9
    c.population = 8; // Kraftwerk2+Mine2+Fabrik4 voll besetzt (sonst steht die Fabrik)
    // Nur Kraftwerk<->Mine verbunden (Zeile 2), Fabrik isoliert:
    roadRow(c, local, 2, 4, 7);
    let report = tickColony(c, local);
    expect(report.energyNet).toBeGreaterThanOrEqual(0);
    expect(report.producedGoods).toBe(0);
    // Fabrik per Straße (x=7, y=3..5) an die Zeile 2 anschließen:
    roadRow(c, local, 3, 7, 7);
    roadRow(c, local, 4, 7, 7);
    roadRow(c, local, 5, 7, 7);
    report = tickColony(c, local);
    expect(report.producedGoods).toBeGreaterThan(0);
  });

  it('Berührende Grundflächen zählen als verbunden (ohne Straße)', () => {
    const local = syntheticMap((t) => (t.x === 4 && t.y === 0 ? { oreRichness: 80 } : {}));
    const c = newColony();
    expect(placeBuilding(c, local, 'POWER_PLANT', 0, 0).ok).toBe(true); // 0..3
    expect(placeBuilding(c, local, 'MINE', 4, 0).ok).toBe(true);        // 4..5, berührt Kraftwerk bei x=3|4
    expect(roadComponents(c).connected.size).toBe(2);
    expect(tickColony(c, local).minedOre).toBeGreaterThan(0);
  });

  it('Bevölkerung wächst nur mit angebundenem Wohnhaus', () => {
    const local = syntheticMap();
    const c = newColony();
    expect(placeBuilding(c, local, 'HABITAT', 6, 6).ok).toBe(true); // isoliert, Housing 16
    let report = tickColony(c, local);
    expect(report.populationDelta).toBe(0);
    // Kraftwerk direkt daneben bauen (berührt Wohnhaus bei x=5|6? Kraftwerk 4x4 ab (2,6): x2..5)
    expect(placeBuilding(c, local, 'POWER_PLANT', 2, 6).ok).toBe(true);
    report = tickColony(c, local);
    expect(report.populationDelta).toBe(1);
  });

  it('Straße durch Gebäudezelle blockiert den Pfad (Komponenten bleiben getrennt)', () => {
    const local = syntheticMap((t) => (t.x === 8 && t.y === 2 ? { oreRichness: 80 } : {}));
    const c = newColony();
    expect(placeBuilding(c, local, 'POWER_PLANT', 0, 0).ok).toBe(true);
    expect(placeBuilding(c, local, 'MINE', 8, 2).ok).toBe(true);
    // Lücke bei x=6 in der Zeile lassen:
    roadRow(c, local, 2, 4, 5);
    roadRow(c, local, 2, 7, 7);
    expect(roadComponents(c).connected.size).toBe(0);
    expect(tickColony(c, local).minedOre).toBe(0);
  });
});

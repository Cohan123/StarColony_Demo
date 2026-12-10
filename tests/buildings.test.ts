import { describe, it, expect } from 'vitest';
import type { LocalMap, LocalTile } from '../src/local/localMap';
import {
  BUILDING_DEFS, newColony, placeBuilding, removeBuilding,
  buildingAtCell, footprintCells, canPlaceBuilding, validatePlacement,
} from '../src/colony/simulation';

/** Synthetische 12×12-Karte: alles Grasland, Erz/Wasser pro Zelle steuerbar. */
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

describe('Gebäude-Grundflächen (Footprints)', () => {
  it('Größen wie vorgegeben: Fabrik/Kraftwerk/Lager 4×4, Mine 2×2, Wohnhaus 1×1', () => {
    expect([BUILDING_DEFS.FACTORY.footprintW, BUILDING_DEFS.FACTORY.footprintH]).toEqual([4, 4]);
    expect([BUILDING_DEFS.POWER_PLANT.footprintW, BUILDING_DEFS.POWER_PLANT.footprintH]).toEqual([4, 4]);
    expect([BUILDING_DEFS.STORAGE.footprintW, BUILDING_DEFS.STORAGE.footprintH]).toEqual([4, 4]);
    expect([BUILDING_DEFS.MINE.footprintW, BUILDING_DEFS.MINE.footprintH]).toEqual([2, 2]);
    expect([BUILDING_DEFS.HABITAT.footprintW, BUILDING_DEFS.HABITAT.footprintH]).toEqual([1, 1]);
    expect(footprintCells('FACTORY', 2, 3)).toHaveLength(16);
    expect(footprintCells('MINE', 2, 3)).toEqual([
      { x: 2, y: 3 }, { x: 3, y: 3 }, { x: 2, y: 4 }, { x: 3, y: 4 },
    ]);
  });

  it('Rand: Fläche muss komplett auf der Karte liegen (Anker 8,8 auf 12×12 passt, 9,8 nicht)', () => {
    const local = syntheticMap();
    const c = newColony();
    expect(placeBuilding(c, local, 'FACTORY', 8, 8).ok).toBe(true);
    const c2 = newColony();
    const r = placeBuilding(c2, local, 'FACTORY', 9, 8);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe('OUT_OF_BOUNDS');
    // Wohnhaus 1×1 passt auch in die Ecke.
    expect(placeBuilding(c2, local, 'HABITAT', 11, 11).ok).toBe(true);
  });

  it('Überlappung: Zelle innerhalb einer fremden Grundfläche ist belegt, daneben frei', () => {
    const local = syntheticMap();
    const c = newColony();
    expect(placeBuilding(c, local, 'FACTORY', 4, 4).ok).toBe(true); // Zellen 4..7
    const inside = placeBuilding(c, local, 'HABITAT', 6, 6);
    expect(inside.ok).toBe(false);
    if (!inside.ok) expect(inside.error).toBe('OCCUPIED');
    expect(placeBuilding(c, local, 'HABITAT', 8, 4).ok).toBe(true); // direkt daneben
    expect(buildingAtCell(c, 7, 7)?.type).toBe('FACTORY');
    expect(buildingAtCell(c, 8, 4)?.type).toBe('HABITAT');
    expect(buildingAtCell(c, 0, 0)).toBeUndefined();
  });

  it('Wasser in der Grundfläche (auch nur Eckzelle) lehnt ab', () => {
    const local = syntheticMap((t) => (t.x === 7 && t.y === 7 ? { water: 'RIVER' } : {}));
    const c = newColony();
    const r = placeBuilding(c, local, 'FACTORY', 4, 4); // Fläche 4..7, Ecke (7,7) ist Wasser
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe('WATER');
    expect(placeBuilding(c, local, 'HABITAT', 7, 7).ok).toBe(false);
  });

  it('Mine: Anker-Erz ≥ 40 nötig; Abriss per Zelle der Fläche gibt Platz komplett frei', () => {
    const local = syntheticMap((t) => (t.x === 2 && t.y === 2 ? { oreRichness: 39 } : t.x === 5 && t.y === 5 ? { oreRichness: 40 } : {}));
    const c = newColony();
    const poor = placeBuilding(c, local, 'MINE', 2, 2);
    expect(poor.ok).toBe(false);
    if (!poor.ok) expect(poor.error).toBe('MINE_NEEDS_ORE');
    const mine = placeBuilding(c, local, 'MINE', 5, 5);
    expect(mine.ok).toBe(true);
    if (mine.ok) {
      // Abriss über eine Nicht-Anker-Zelle der 2×2-Fläche:
      const found = buildingAtCell(c, 6, 6);
      expect(found?.id).toBe(mine.building.id);
      expect(removeBuilding(c, found!.id)).toBe(true);
      expect(placeBuilding(c, local, 'HABITAT', 6, 6).ok).toBe(true);
    }
  });

  it('validatePlacement/canPlaceBuilding mutieren nicht und spiegeln placeBuilding', () => {
    const local = syntheticMap();
    const c = newColony();
    expect(canPlaceBuilding(c, local, 'STORAGE', 0, 0)).toBe(true);
    expect(validatePlacement(c, local, 'STORAGE', 0, 0)).toBeNull();
    expect(c.ore).toBe(120); // keine Kosten abgebucht
    expect(placeBuilding(c, local, 'STORAGE', 0, 0).ok).toBe(true);
    expect(canPlaceBuilding(c, local, 'STORAGE', 2, 2)).toBe(false); // überlappt (0..3)
    expect(validatePlacement(c, local, 'STORAGE', 2, 2)).toBe('OCCUPIED');
    expect(canPlaceBuilding(c, local, 'STORAGE', 4, 0)).toBe(true); // daneben (4..7)
  });
});

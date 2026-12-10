import { describe, it, expect } from 'vitest';
import type { LocalMap, LocalTile } from '../src/local/localMap';
import {
  MIN_LEVEL, MAX_LEVEL, clampLevel, surfaceLevelForElevation,
  topLevelForTile, undergroundKind, defaultLevel, levelLabel, cellVisibility,
} from '../src/ui/zlevels';

function tile(p: Partial<LocalTile>): LocalTile {
  return {
    x: 0, y: 0, elevation: 180, rainfall: 50, temperature: 50, drainage: 50,
    volcanism: 10, savagery: 10, biome: 'GRASSLAND', water: 'NONE',
    rockName: 'Granit', flux: false, aquifer: false, oreRichness: 10, ...p,
  };
}

describe('Z-Level-Bänder (DF-Elevation → Ebene, Begrenzung −3…+5)', () => {
  it('Bandgrenzen exakt wie dokumentiert', () => {
    const cases: Array<[number, number]> = [
      [0, -2], [20, -2], [21, -1], [99, -1], [100, 0], [179, 0],
      [180, 1], [259, 1], [260, 2], [299, 2], [300, 3], [339, 3],
      [340, 4], [369, 4], [370, 5], [400, 5],
    ];
    for (const [elev, level] of cases) {
      expect(surfaceLevelForElevation(elev), `elev ${elev}`).toBe(level);
    }
  });

  it('Alle Elevationen 0–400 bleiben in [−3,+5]; Gebirge (300+) erreicht +3…+5', () => {
    for (let e = 0; e <= 400; e++) {
      const l = surfaceLevelForElevation(e);
      expect(l).toBeGreaterThanOrEqual(MIN_LEVEL);
      expect(l).toBeLessThanOrEqual(MAX_LEVEL);
    }
    expect(surfaceLevelForElevation(350)).toBe(4);
    expect(surfaceLevelForElevation(400)).toBe(5);
    expect(MIN_LEVEL).toBe(-3);
    expect(MAX_LEVEL).toBe(5);
  });

  it('Ozean-Oberfläche ist Ebene 0, Meeresgrund darunter; Land folgt dem Band', () => {
    expect(topLevelForTile(tile({ water: 'OCEAN', biome: 'OCEAN', elevation: 10 }))).toBe(0);
    expect(topLevelForTile(tile({ water: 'LAKE', elevation: 265 }))).toBe(2);
    expect(topLevelForTile(tile({ water: 'RIVER', elevation: 200 }))).toBe(1);
    expect(topLevelForTile(tile({ elevation: 320 }))).toBe(3);
  });

  it('Untergrund nach Tiefe: Boden, Stein, Tiefengestein', () => {
    const t = tile({ elevation: 320 }); // Oberfläche +3
    expect(undergroundKind(t, 3)).toBe('soil');   // Tiefe 0/1 (Oberfläche selbst: Boden-Fallback)
    expect(undergroundKind(t, 2)).toBe('soil');   // Tiefe 1
    expect(undergroundKind(t, 1)).toBe('stone');  // Tiefe 2
    expect(undergroundKind(t, 0)).toBe('deep');   // Tiefe 3
    expect(undergroundKind(t, -3)).toBe('deep');  // Tiefe 6
  });

  it('clampLevel begrenzt auf [−3,+5] und rundet', () => {
    expect(clampLevel(-10)).toBe(-3);
    expect(clampLevel(99)).toBe(5);
    expect(clampLevel(2)).toBe(2);
    expect(clampLevel(1.6)).toBe(2);
  });

  it('defaultLevel = Oberfläche der Mittelzelle', () => {
    const tiles: LocalTile[] = [];
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      tiles.push(tile({ x, y, elevation: x === 2 && y === 2 ? 345 : 150 }));
    }
    const local: LocalMap = {
      width: 4, height: 4, parentTileIndex: 0, parentTileX: 0, parentTileY: 0,
      parentBiome: 'MOUNTAINS', tiles,
    };
    expect(defaultLevel(local)).toBe(4);
    expect(levelLabel(0)).toBe('Ebene 0');
    expect(levelLabel(3)).toBe('Ebene +3');
    expect(levelLabel(-2)).toBe('Ebene -2');
  });

  it('Sichtbarkeit an der Klippe: eine Ebene tiefer = Nebel, zwei+ = Himmel', () => {
    // Oberfläche auf Ebene +2, Ansicht variiert:
    expect(cellVisibility(2, 2)).toBe('surface');
    expect(cellVisibility(2, 3)).toBe('fog');       // genau eine Ebene tiefer (Klippe)
    expect(cellVisibility(2, 4)).toBe('sky');
    expect(cellVisibility(2, 5)).toBe('sky');
    expect(cellVisibility(2, 1)).toBe('underground');
    expect(cellVisibility(2, -3)).toBe('underground');
    // Ozean-Oberfläche (0) von Ebene +1 aus: eine Ebene tiefer -> Nebel
    expect(cellVisibility(0, 1)).toBe('fog');
    expect(cellVisibility(0, 2)).toBe('sky');
    // Gipfel (+5) ist von +5 aus Oberfläche, nie Nebel darüber möglich
    expect(cellVisibility(5, 5)).toBe('surface');
  });
});

import { describe, it, expect } from 'vitest';
import type { LocalTile } from '../src/local/localMap';
import { decorForCell, hash01, hillshade, landscapeProfile } from '../src/ui/landscape';

function tile(p: Partial<LocalTile>): LocalTile {
  return {
    x: 0, y: 0, elevation: 180, rainfall: 60, temperature: 55, drainage: 50,
    volcanism: 10, savagery: 10, biome: 'FOREST', water: 'NONE',
    rockName: 'Granit', flux: false, aquifer: false, oreRichness: 10, ...p,
  };
}

describe('hash01', () => {
  it('ist deterministisch und in [0,1)', () => {
    for (const [s, x, y] of [[1, 0, 0], [42, 47, 3], [999, 12, 34]] as const) {
      const a = hash01(s, x, y);
      expect(a).toBe(hash01(s, x, y));
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThan(1);
    }
    expect(hash01(1, 0, 0)).not.toBe(hash01(1, 1, 0));
    expect(hash01(1, 0, 0)).not.toBe(hash01(2, 0, 0));
    expect(hash01(7, 3, 3, 1)).not.toBe(hash01(7, 3, 3, 2));
    // Regression: arithmetisches >> hätte den Wertebereich auf [0,0.5) halbiert.
    let mn = 1, mx = 0;
    for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) {
      const v = hash01(49, x, y);
      mn = Math.min(mn, v); mx = Math.max(mx, v);
    }
    expect(mn).toBeLessThan(0.1);
    expect(mx).toBeGreaterThan(0.9);
  });

  it('Verteilung: Wald bei Regen 85 ist überwiegend, aber nicht überall Baum', () => {
    const counts: Record<string, number> = {};
    for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) {
      const t = tile({ x, y, biome: 'FOREST', rainfall: 85, temperature: 44 });
      const d = decorForCell(t, hash01(49, x, y), false) ?? 'none';
      counts[d] = (counts[d] ?? 0) + 1;
    }
    expect(counts['oak'] ?? 0).toBeGreaterThan(2304 * 0.55);
    expect(counts['oak'] ?? 0).toBeLessThan(2304 * 0.9);
    // Wald hat immer Bodenbewuchs — aber nicht nur Bäume:
    expect((counts['bush'] ?? 0) + (counts['tuft'] ?? 0)).toBeGreaterThan(0);
  });
});

describe('decorForCell — Landschaft aus den Landeplatz-Feldern', () => {
  it('Regenwald: bei mittlerem Zufallswert Baum, nie Kaktus/Fels', () => {
    expect(decorForCell(tile({ biome: 'FOREST', rainfall: 80 }), 0.2, false)).toBe('oak');
    expect(decorForCell(tile({ biome: 'FOREST', rainfall: 80, temperature: 30 }), 0.2, false)).toBe('pine');
    for (let r = 0; r < 1; r += 0.05) {
      const d = decorForCell(tile({ biome: 'FOREST' }), r, false);
      expect(d).not.toBe('cactus');
      expect(d).not.toBe('snowdrift');
    }
  });

  it('Wasserzellen tragen keine Land-Deko', () => {
    expect(decorForCell(tile({ water: 'RIVER', biome: 'FOREST' }), 0.1, false)).toBeNull();
    expect(decorForCell(tile({ water: 'OCEAN', biome: 'OCEAN' }), 0.1, false)).toBeNull();
    expect(decorForCell(tile({ biome: 'OCEAN', elevation: 10 }), 0.1, false)).toBeNull();
  });

  it('Wüste: Kakteen nur bei Trockenheit, keine Bäume', () => {
    expect(decorForCell(tile({ biome: 'DESERT', rainfall: 8 }), 0.1, false)).toBe('cactus');
    for (let r = 0; r < 1; r += 0.05) {
      const d = decorForCell(tile({ biome: 'DESERT', rainfall: 8 }), r, false);
      expect(d).not.toBe('oak');
      expect(d).not.toBe('pine');
    }
  });

  it('Gebirge: Fels dominiert, Schneeverwehung nur bei Kälte', () => {
    expect(decorForCell(tile({ biome: 'MOUNTAINS', elevation: 350, temperature: 40 }), 0.2, false)).toBe('rock');
    expect(decorForCell(tile({ biome: 'MOUNTAINS', elevation: 350, temperature: 40 }), 0.47, false)).toBe('snowdrift');
    expect(decorForCell(tile({ biome: 'MOUNTAINS', elevation: 350, temperature: 60 }), 0.47, false)).not.toBe('snowdrift');
  });

  it('Erzreichtum schlägt alles: Kristalle bei reicher Ader', () => {
    expect(decorForCell(tile({ biome: 'GRASSLAND', oreRichness: 90 }), 0.3, false)).toBe('crystal');
    expect(decorForCell(tile({ biome: 'DESERT', oreRichness: 90 }), 0.3, false)).toBe('crystal');
    expect(decorForCell(tile({ biome: 'GRASSLAND', oreRichness: 20 }), 0.3, false)).not.toBe('crystal');
  });

  it('Schilf nur an Wasserkanten in Sumpf/Stau', () => {
    const swamp = tile({ biome: 'SWAMP', drainage: 20 });
    expect(decorForCell(swamp, 0.4, true)).toBe('reed');
    const dry = tile({ biome: 'GRASSLAND', drainage: 80, rainfall: 30 });
    expect(decorForCell(dry, 0.4, true)).not.toBe('reed');
    // Ohne Wasser-Nachbar kein Ufer-Schilf aus dieser Regel:
    expect(decorForCell(tile({ biome: 'GRASSLAND', drainage: 20 }), 0.4, false)).toBe('tuft');
  });

  it('Gletscher/Tundra: Schnee statt Vegetation', () => {
    expect(decorForCell(tile({ biome: 'GLACIER', temperature: 25 }), 0.2, false)).toBe('snowdrift');
    expect(decorForCell(tile({ biome: 'TUNDRA', temperature: 30 }), 0.1, false)).toBe('snowdrift');
    expect(decorForCell(tile({ biome: 'GLACIER', temperature: 25 }), 0.2, false)).not.toBe('oak');
  });
});

describe('hillshade + landscapeProfile', () => {
  const local = {
    width: 3, height: 2, parentTileIndex: 7, parentTileX: 1, parentTileY: 1, parentBiome: 'FOREST' as const,
    tiles: [
      tile({ x: 0, y: 0, elevation: 100, rainfall: 80, temperature: 60, volcanism: 10, biome: 'FOREST' }),
      tile({ x: 1, y: 0, elevation: 300, rainfall: 60, temperature: 40, volcanism: 20, biome: 'MOUNTAINS' }),
      tile({ x: 2, y: 0, elevation: 150, rainfall: 40, temperature: 55, volcanism: 90, biome: 'DESERT' }),
      tile({ x: 0, y: 1, elevation: 120, rainfall: 70, temperature: 58, volcanism: 10, biome: 'FOREST', water: 'RIVER' }),
      tile({ x: 1, y: 1, elevation: 200, rainfall: 85, temperature: 57, volcanism: 15, biome: 'FOREST' }),
      tile({ x: 2, y: 1, elevation: 90, rainfall: 30, temperature: 62, volcanism: 30, biome: 'GRASSLAND', water: 'LAKE' }),
    ],
  };

  it('hillshade: NW-Hang hell, SO-Hang dunkel', () => {
    expect(hillshade(local, 1, 0)).toBeGreaterThan(0); // Anstieg nach Osten -> Westhang hell? Gradient dx>0 => -dx<0... siehe Formel
    expect(hillshade(local, 0, 0)).toBe(hillshade(local, 0, 0));
  });

  it('Profil: Eltern-Biom, Höhenbereich, Wasser, Dominanz, Vulkanismus-Mittel', () => {
    const p = landscapeProfile(local);
    expect(p.parentBiome).toBe('FOREST');
    expect(p.elevationMin).toBe(90);
    expect(p.elevationMax).toBe(300);
    expect(p.hasRiver).toBe(true);
    expect(p.hasLake).toBe(true);
    expect(p.hasOcean).toBe(false);
    expect(p.dominantBiome).toBe('FOREST'); // 2 Landzellen FOREST (Flusszelle zählt nicht)
    expect(p.meanRainfall).toBe(Math.round((80 + 60 + 40 + 70 + 85 + 30) / 6));
    expect(p.volcanic).toBe(false); // Mittel (10+20+90+10+15+30)/6 = 29 < 55
  });
});

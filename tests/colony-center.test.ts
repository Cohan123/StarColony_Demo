import { describe, it, expect } from 'vitest';
import type { LocalMap, LocalTile } from '../src/local/localMap';
import {
  newColony, placeBuilding, tickColony, dailyBalance, foodOf,
  hasColonyCenter, passiveFoodBonus, BUILDING_DEFS,
  CAPITAL_FOOD_PER_DAY, OUTPOST_FOOD_PER_DAY, type ColonyState,
} from '../src/colony/simulation';
import { refreshPlanetNetwork, planetHasColonyCenter } from '../src/planet/planetNetwork';

function syntheticMap(parentX = 0, parentY = 0): LocalMap {
  const tiles: LocalTile[] = [];
  for (let y = 0; y < 14; y++) for (let x = 0; x < 14; x++) {
    tiles.push({
      x, y, elevation: 200, rainfall: 50, temperature: 55, drainage: 50,
      volcanism: 10, savagery: 10, biome: 'GRASSLAND', water: 'NONE',
      rockName: 'Granit', flux: false, aquifer: false, oreRichness: 20,
    });
  }
  return {
    width: 14, height: 14, parentTileIndex: parentY * 129 + parentX,
    parentTileX: parentX, parentTileY: parentY, parentBiome: 'GRASSLAND', tiles,
  };
}

describe('Koloniezentrum (Hauptstadt, 1× pro Planet)', () => {
  it('Def: 3×3, passiv (kein Personal), gibt es nur über COLONY_CENTER', () => {
    expect([BUILDING_DEFS.COLONY_CENTER.footprintW, BUILDING_DEFS.COLONY_CENTER.footprintH]).toEqual([3, 3]);
    expect(BUILDING_DEFS.COLONY_CENTER.populationUse).toBe(0);
    expect(CAPITAL_FOOD_PER_DAY).toBe(2);
    expect(OUTPOST_FOOD_PER_DAY).toBe(1);
  });

  it('Nur eines pro Kolonie (zweites abgelehnt) und planetweit erkannt', () => {
    const a = newColony();
    const b = newColony();
    const local = syntheticMap();
    expect(placeBuilding(a, local, 'COLONY_CENTER', 1, 1).ok).toBe(true);
    expect(hasColonyCenter(a)).toBe(true);
    const again = placeBuilding(a, local, 'COLONY_CENTER', 6, 6);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error).toBe('COLONY_CENTER_EXISTS');
    // Andere Kolonie (Außenposten desselben Planeten): lokal erlaubt, planetweit erkannt
    expect(placeBuilding(b, local, 'COLONY_CENTER', 1, 1).ok).toBe(true);
    expect(planetHasColonyCenter([{ colony: a }, { colony: b }])).toBe(true);
    expect(planetHasColonyCenter([{ colony: newColony() }])).toBe(false);
  });

  it('Passive Nahrung: Hauptstadt +2, Außenposten +1 (auch ohne Straßen/Personal)', () => {
    const local = syntheticMap();
    const cap = newColony(); cap.population = 6; cap.food = 10;
    expect(placeBuilding(cap, local, 'COLONY_CENTER', 1, 1).ok).toBe(true);
    expect(passiveFoodBonus(cap)).toBe(2);
    tickColony(cap, local);
    // 10 + 2 (Zentrum) - 6 (Essen) = 6
    expect(foodOf(cap)).toBe(6);
    const out = newColony(); out.population = 6; out.food = 10;
    expect(passiveFoodBonus(out)).toBe(1);
    tickColony(out, local);
    // 10 + 1 (Außenposten) - 6 = 5
    expect(foodOf(out)).toBe(5);
    // Bilanz spiegelt beides
    expect(dailyBalance(cap, local, 0, 0).food).toBe(2 - 6);
    expect(dailyBalance(out, local, 0, 0).food).toBe(1 - 6);
  });

  it('refreshPlanetNetwork markiert genau die Hauptstadt-Kolonie', () => {
    const localA = syntheticMap(10, 10);
    const localB = syntheticMap(100, 20);
    const a = newColony();
    const b = newColony();
    expect(placeBuilding(b, localB, 'COLONY_CENTER', 1, 1).ok).toBe(true);
    const pcs = refreshPlanetNetwork(
      [{ local: localA, colony: a }, { local: localB, colony: b }], 77,
    );
    expect(pcs[0].isCapital).toBe(false);
    expect(pcs[1].isCapital).toBe(true);
    expect(pcs.filter((c) => c.isCapital)).toHaveLength(1);
  });
});

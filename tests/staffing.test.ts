import { describe, it, expect } from 'vitest';
import type { LocalMap, LocalTile } from '../src/local/localMap';
import {
  newColony, placeBuilding, placeRoad, tickColony, dailyBalance,
  energyBalance, staffedBuildingIds, staffingSummary, isStaffed,
  BUILDING_DEFS, type ColonyState,
} from '../src/colony/simulation';
import { applyPlanetTrade } from '../src/planet/planetNetwork';
import { routingOf } from '../src/colony/simulation';

function syntheticMap(overrides: (t: LocalTile) => Partial<LocalTile> = () => ({})): LocalMap {
  const tiles: LocalTile[] = [];
  for (let y = 0; y < 14; y++) for (let x = 0; x < 14; x++) {
    const base: LocalTile = {
      x, y, elevation: 200, rainfall: 50, temperature: 55, drainage: 50,
      volcanism: 10, savagery: 10, biome: 'GRASSLAND', water: 'NONE',
      rockName: 'Granit', flux: false, aquifer: false, oreRichness: 20,
    };
    tiles.push({ ...base, ...overrides(base) });
  }
  return {
    width: 14, height: 14, parentTileIndex: 0, parentTileX: 0, parentTileY: 0,
    parentBiome: 'GRASSLAND', tiles,
  };
}

function roadRow(c: ColonyState, local: LocalMap, y: number, x0: number, x1: number): void {
  for (let x = x0; x <= x1; x++) {
    const r = placeRoad(c, local, x, y);
    expect(r.ok || (!r.ok && r.error === 'ALREADY_ROAD')).toBe(true);
  }
}

describe('Personalbedarf der Gebäude', () => {
  it('Bedarf je Typ: Kraftwerk 2, Hydroponik 3, Mine 2, Fabrik 4, Hub 2; Lager/Haus passiv 0', () => {
    expect(BUILDING_DEFS.POWER_PLANT.populationUse).toBe(2);
    expect(BUILDING_DEFS.HYDROPONICS.populationUse).toBe(3);
    expect(BUILDING_DEFS.MINE.populationUse).toBe(2);
    expect(BUILDING_DEFS.FACTORY.populationUse).toBe(4);
    expect(BUILDING_DEFS.LOGISTICS_HUB.populationUse).toBe(2);
    expect(BUILDING_DEFS.STORAGE.populationUse).toBe(0);
    expect(BUILDING_DEFS.HABITAT.populationUse).toBe(0);
  });

  it('Zuteilung nach Priorität: Start-Population 6 besetzt Kraftwerk+Hydroponik (5), Rest unbesetzt', () => {
    const local = syntheticMap();
    const c = newColony(); // pop 6
    expect(placeBuilding(c, local, 'FACTORY', 0, 8).ok).toBe(true);       // gebaut zuerst
    expect(placeBuilding(c, local, 'HYDROPONICS', 5, 0).ok).toBe(true);
    expect(placeBuilding(c, local, 'POWER_PLANT', 0, 0).ok).toBe(true);
    const staffed = staffedBuildingIds(c);
    const byType = (t: string) => c.buildings.find((b) => b.type === t)!;
    expect(staffed.has(byType('POWER_PLANT').id)).toBe(true);   // 2
    expect(staffed.has(byType('HYDROPONICS').id)).toBe(true);   // 3 (Summe 5)
    expect(staffed.has(byType('FACTORY').id)).toBe(false);      // braucht 4, nur 1 frei
    const sum = staffingSummary(c);
    expect(sum.required).toBe(9);
    expect(sum.assigned).toBe(5);
    expect(sum.unstaffed.map((b) => b.type)).toEqual(['FACTORY']);
  });

  it('Unbesetztes Kraftwerk erzeugt keine Energie; besetzte Gebäude schon', () => {
    const local = syntheticMap();
    const c = newColony();
    c.population = 1; // zu wenig für Kraftwerk (2)
    expect(placeBuilding(c, local, 'POWER_PLANT', 0, 0).ok).toBe(true);
    expect(energyBalance(c).produced).toBe(0);
    c.population = 2;
    expect(energyBalance(c).produced).toBe(12);
  });

  it('Unbesetzte Mine fördert nicht (auch mit Straße); besetzt fördert sie', () => {
    const local = syntheticMap((t) => (t.x === 8 && t.y === 0 ? { oreRichness: 50 } : {}));
    const c = newColony();
    expect(placeBuilding(c, local, 'POWER_PLANT', 0, 0).ok).toBe(true);
    const mine = placeBuilding(c, local, 'MINE', 8, 0);
    expect(mine.ok).toBe(true);
    roadRow(c, local, 0, 4, 7);
    // pop 6: Kraftwerk 2 + Mine 2 besetzt -> Förderung läuft
    expect(tickColony(c, local).minedOre).toBeGreaterThan(0);
    // Personal entziehen -> Mine steht (Kraftwerk behält Priorität)
    c.population = 2;
    expect(tickColony(c, local).minedOre).toBe(0);
    expect(isStaffed(c, mine.ok ? mine.building.id : -1)).toBe(false);
  });

  it('dailyBalance spiegelt Personal (unbesetzte Fabrik/Mine = 0)', () => {
    const local = syntheticMap((t) => (t.x === 8 && t.y === 0 ? { oreRichness: 50 } : {}));
    const c = newColony();
    expect(placeBuilding(c, local, 'POWER_PLANT', 0, 0).ok).toBe(true);
    expect(placeBuilding(c, local, 'MINE', 8, 0).ok).toBe(true);
    expect(placeBuilding(c, local, 'FACTORY', 4, 4).ok).toBe(true);
    roadRow(c, local, 0, 4, 7);
    roadRow(c, local, 1, 7, 7);
    roadRow(c, local, 2, 7, 7);
    roadRow(c, local, 3, 7, 7);
    c.population = 6; // Kraftwerk 2 + Mine 2 besetzt, Fabrik (4) nicht
    const bal = dailyBalance(c, local, 0, 0);
    expect(bal.ore).toBe(2);        // Mine fördert, Fabrik verbraucht nichts
    expect(bal.goods).toBeLessThanOrEqual(0);
    c.population = 8; // Fabrik jetzt auch besetzt
    const bal2 = dailyBalance(c, local, 0, 0);
    expect(bal2.goods).toBeGreaterThan(0);
    expect(bal2.ore).toBeLessThan(bal.ore);
  });

  it('Unbesetztes Logistikzentrum: Basis-Kapacity + Standard-Routing trotz Sperre', () => {
    const local = syntheticMap();
    const rich = newColony();
    const poor = newColony();
    expect(placeBuilding(rich, local, 'LOGISTICS_HUB', 0, 6).ok).toBe(true);
    expect(placeBuilding(poor, local, 'LOGISTICS_HUB', 0, 6).ok).toBe(true);
    rich.ore = 90; rich.goods = 80;
    poor.ore = 2; poor.goods = 8;
    rich.planetNetwork = { connectedColonies: 1, seed: 1 };
    poor.planetNetwork = { connectedColonies: 1, seed: 2 };
    // Beide Hubs unbesetzt (pop reicht nicht: rich pop6 -> Hub ist Prio 4 nach ... hier einziges Gebäude -> besetzt!)
    // -> Personal auf 1 setzen: Hubs unbesetzt, Basis-Regeln (Export offen trotz Sperre)
    rich.population = 1; poor.population = 1;
    routingOf(rich).exportOre = false;
    const flows = applyPlanetTrade([rich, poor], 1).flows;
    const oreFlow = flows.reduce((s, f) => s + f.ore, 0);
    expect(oreFlow).toBeGreaterThan(0);
    expect(oreFlow).toBeLessThanOrEqual(4); // Basis statt verdoppelt
  });
});

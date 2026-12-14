import { describe, it, expect } from 'vitest';
import type { LocalMap, LocalTile } from '../src/local/localMap';
import {
  newColony, placeBuilding, placeRoad, tickColony, dailyBalance,
  BUILDING_DEFS, HYDRO_FOOD_PER_DAY, foodOf, type ColonyState,
} from '../src/colony/simulation';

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

describe('Hydroponik & Nahrung', () => {
  it('Hydroponik 3×2, Kosten/Energie wie definiert, Nahrungsertrag 6/Tag', () => {
    expect([BUILDING_DEFS.HYDROPONICS.footprintW, BUILDING_DEFS.HYDROPONICS.footprintH]).toEqual([3, 2]);
    expect(BUILDING_DEFS.HYDROPONICS.foodProduce).toBe(HYDRO_FOOD_PER_DAY);
    const local = syntheticMap();
    const c = newColony();
    const r = placeBuilding(c, local, 'HYDROPONICS', 11, 0); // 11..13 passt, 12..14 nicht
    expect(r.ok).toBe(true);
    const c2 = newColony();
    expect(placeBuilding(c2, local, 'HYDROPONICS', 12, 0).ok).toBe(false);
  });

  it('Verbundene Hydroponik speist die Bevölkerung; isolierte nicht (Badge-Logik)', () => {
    const local = syntheticMap();
    const c = newColony(); // pop 6, food 30
    expect(placeBuilding(c, local, 'POWER_PLANT', 0, 0).ok).toBe(true);   // 0..3
    expect(placeBuilding(c, local, 'HYDROPONICS', 5, 0).ok).toBe(true);   // 5..7, Lücke x=4
    // isoliert: Tick -> nur Außenposten-Basis (+1, kein Koloniezentrum) - Verzehr 6
    let rep = tickColony(c, local);
    expect(rep.foodProduced).toBe(1);
    expect(foodOf(c)).toBe(25);
    // Straße x=4,y=0..0 schließen (berührt beide)
    roadRow(c, local, 0, 4, 4);
    rep = tickColony(c, local);
    expect(rep.foodProduced).toBe(HYDRO_FOOD_PER_DAY + 1); // Hydro + Außenposten-Basis
    expect(foodOf(c)).toBe(25 + HYDRO_FOOD_PER_DAY + 1 - 6);
  });

  it('Hungern: ohne Nahrung Rückgang der Bevölkerung um 1/Tag', () => {
    const local = syntheticMap();
    const c = newColony();
    c.food = 0; c.population = 6;
    const rep = tickColony(c, local);
    expect(rep.foodEaten).toBe(1); // nur die Außenposten-Basis (+1) ist da, wird aufgegessen
    expect(rep.populationDelta).toBe(-1);
    expect(c.population).toBe(5);
  });

  it('Wachstum nur mit Nahrung (verbundenes Wohnhaus + Nahrung > 0 nach Essen)', () => {
    const local = syntheticMap();
    const c = newColony();
    expect(placeBuilding(c, local, 'HABITAT', 1, 1).ok).toBe(true);
    expect(placeBuilding(c, local, 'POWER_PLANT', 2, 0).ok).toBe(true); // berührt Wohnhaus (2,1)~(1,1)
    c.food = 100;
    let rep = tickColony(c, local);
    expect(rep.populationDelta).toBe(1);
    // jetzt Nahrung auf 0 setzen: Wachstum blockiert (Rückgabe) trotz Wohnraum
    c.food = 0;
    rep = tickColony(c, local);
    expect(rep.populationDelta).toBeLessThanOrEqual(0);
  });

  it('dailyBalance: Vorzeichen für Erz/Güter/Nahrung/Energie, ohne Mutation', () => {
    const local = syntheticMap((t) => (t.x === 8 && t.y === 0 ? { oreRichness: 50 } : {}));
    const c = newColony();
    c.ore = 97; c.goods = 40; c.food = 20; c.population = 7; // Kraftwerk2+Hydro3+Mine2 alle besetzt
    expect(placeBuilding(c, local, 'POWER_PLANT', 0, 0).ok).toBe(true);
    expect(placeBuilding(c, local, 'MINE', 8, 0).ok).toBe(true);
    expect(placeBuilding(c, local, 'HYDROPONICS', 5, 2).ok).toBe(true); // 5..7, 2..3 (ohne Berührung zum Kraftwerk)
    // verbinden: Mine(8,0) - Kraftwerk(0..3,0): Zeile y=0 x=4..7; Hydro via (5,1)
    roadRow(c, local, 0, 4, 7);
    roadRow(c, local, 1, 5, 5);
    const before = { ore: c.ore, goods: c.goods, food: c.food, tick: c.tick };
    const bal = dailyBalance(c, local, 0, 0);
    // Erz: Mine 50/25=2 (+) ; keine Fabrik
    expect(bal.ore).toBe(2);
    // Nahrung: Hydro 6 + Außenposten-Basis 1 - Essen 7 (Pop 7) = 0
    expect(bal.food).toBe(0);
    // Energie: Kraftwerk 12 - Mine 2 - Hydro 2 = +8
    expect(bal.energy).toBe(8);
    // ohne Mutation
    expect({ ore: c.ore, goods: c.goods, food: c.food, tick: c.tick }).toEqual(before);
    // Mit negativem Handelssaldo kippt Erz ins Minus, wenn keine Förderung:
    const bal2 = dailyBalance(c, local, -5, -1);
    expect(bal2.ore).toBe(-3);
    expect(bal2.goods).toBeLessThanOrEqual(-1);
    // Ohne Hydroponik-Verbindung (Straße weg): nur Basis +1 - Essen 7 = -6
    c.roads = c.roads.filter((r) => !(r.x === 5 && r.y === 1));
    expect(dailyBalance(c, local, 0, 0).food).toBe(-6);
  });
});

import { describe, it, expect } from 'vitest';
import type { LocalMap, LocalTile } from '../src/local/localMap';
import {
  newColony, placeBuilding, placeRoad, routingOf, hasLogisticsHub,
  BUILDING_DEFS, addManualRoute, removeManualRoute, manualRoutes, footprintCells,
  type ColonyState,
} from '../src/colony/simulation';
import { applyPlanetTrade } from '../src/planet/planetNetwork';
import { localTrips, vehiclePose, shuttlePose, hasRoadPath, vehicleVisibleOnLevel } from '../src/ui/vehicles';
import type { PlanetRoute } from '../src/planet/planetNetwork';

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

function twoColonies(withHub: boolean): { a: ColonyState; b: ColonyState; local: LocalMap } {
  const local = syntheticMap((t) => (t.x === 8 && t.y === 0 ? { oreRichness: 60 } : {}));
  const a = newColony();
  const b = newColony();
  if (withHub) {
    expect(placeBuilding(a, local, 'LOGISTICS_HUB', 0, 6).ok).toBe(true);
    expect(placeBuilding(b, local, 'LOGISTICS_HUB', 0, 6).ok).toBe(true);
  }
  a.ore = 90; a.goods = 80;
  b.ore = 2; b.goods = 8;
  a.planetNetwork = { connectedColonies: 1, seed: 1 };
  b.planetNetwork = { connectedColonies: 1, seed: 2 };
  return { a, b, local };
}

describe('Logistikzentrum & Routing', () => {
  it('Hub: 4×4, Kosten; hasLogisticsHub erkennt ihn', () => {
    expect([BUILDING_DEFS.LOGISTICS_HUB.footprintW, BUILDING_DEFS.LOGISTICS_HUB.footprintH]).toEqual([4, 4]);
    const local = syntheticMap();
    const c = newColony();
    expect(hasLogisticsHub(c)).toBe(false);
    expect(placeBuilding(c, local, 'LOGISTICS_HUB', 0, 0).ok).toBe(true);
    expect(hasLogisticsHub(c)).toBe(true);
  });

  it('Ohne Hub: Basis-Kapazität (≤4 Erz/Route); mit Hub verdoppelt (≤8)', () => {
    const { a, b } = twoColonies(false);
    const f1 = applyPlanetTrade([a, b], 1).flows;
    const ore1 = f1.reduce((s, f) => s + f.ore, 0);
    expect(ore1).toBeLessThanOrEqual(4);
    expect(ore1).toBeGreaterThan(0);
    const { a: a2, b: b2 } = twoColonies(true);
    const f2 = applyPlanetTrade([a2, b2], 1).flows;
    const ore2 = f2.reduce((s, f) => s + f.ore, 0);
    expect(ore2).toBeGreaterThan(ore1);
    expect(ore2).toBeLessThanOrEqual(8);
  });

  it('Export aus = kein Versand dieser Ressource; Import aus = kein Empfang', () => {
    const { a, b } = twoColonies(true);
    routingOf(a).exportOre = false;
    routingOf(a).exportGoods = false;
    const f = applyPlanetTrade([a, b], 1).flows;
    expect(f.filter((x) => x.fromColony === 0)).toHaveLength(0);
    const { a: a2, b: b2 } = twoColonies(true);
    routingOf(b2).importOre = false;
    routingOf(b2).importGoods = false;
    const f2 = applyPlanetTrade([a2, b2], 1).flows;
    expect(f2.filter((x) => x.toColony === 1)).toHaveLength(0);
    expect(a2.ore).toBe(90); // nichts versandt (Empfänger blockiert)
  });

  it('routingOf migriert alte Stände auf Defaults (alles an)', () => {
    const c = newColony();
    delete (c as Partial<ColonyState>).routing;
    expect(routingOf(c)).toEqual({ exportOre: true, exportGoods: true, importOre: true, importGoods: true });
  });
});

describe('Manuelle Logistikrouten & Mehrfach-Belieferung', () => {
  it('Alle Verbraucher werden angefahren (zwei Fabriken = zwei Erz-Fahrten)', () => {
    const local = syntheticMap((t) => (t.x === 10 && t.y === 0 ? { oreRichness: 60 } : {}));
    const c = newColony();
    expect(placeBuilding(c, local, 'POWER_PLANT', 0, 0).ok).toBe(true);
    expect(placeBuilding(c, local, 'MINE', 10, 0).ok).toBe(true);
    expect(placeBuilding(c, local, 'FACTORY', 4, 4).ok).toBe(true);
    expect(placeBuilding(c, local, 'FACTORY', 4, 9).ok).toBe(true);
    roadRow(c, local, 0, 4, 9);
    for (let y = 1; y <= 8; y++) roadRow(c, local, y, 8, 8);
    roadRow(c, local, 8, 7, 7);
    const oreTrips = localTrips(c, local).filter((t) => t.kind === 'ore');
    expect(oreTrips.length).toBeGreaterThanOrEqual(2);
    const targets = new Set(oreTrips.map((t) => t.toId));
    expect(targets.size).toBe(2);
  });

  it('Manuelle Route anlegen/entfernen; ohne Straßenpfad abgelehnt; Dedup', () => {
    const local = syntheticMap();
    const c = newColony();
    const fac = placeBuilding(c, local, 'FACTORY', 0, 0);
    const sto = placeBuilding(c, local, 'STORAGE', 8, 0);
    expect(fac.ok && sto.ok).toBe(true);
    if (!fac.ok || !sto.ok) return;
    // Ohne Straße: kein Pfad
    const noPath = addManualRoute(c, fac.building.id, sto.building.id,
      (f, t) => hasRoadPath(c, local, f, t));
    expect(noPath.ok).toBe(false);
    if (!noPath.ok) expect(noPath.error).toBe('NO_ROAD_PATH');
    roadRow(c, local, 1, 4, 7);
    const ok = addManualRoute(c, fac.building.id, sto.building.id,
      (f, t) => hasRoadPath(c, local, f, t));
    expect(ok.ok).toBe(true);
    expect(manualRoutes(c)).toHaveLength(1);
    // Fahrt erscheint (manuell markiert)
    const trips = localTrips(c, local);
    expect(trips.some((t) => t.manual && t.fromId === fac.building.id && t.toId === sto.building.id)).toBe(true);
    // Duplikat abgelehnt
    const dup = addManualRoute(c, fac.building.id, sto.building.id, () => true);
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error).toBe('DUPLICATE');
    // Entfernen
    if (ok.ok) expect(removeManualRoute(c, ok.route.id)).toBe(true);
    expect(manualRoutes(c)).toHaveLength(0);
  });
});

describe('Fahrzeug-Sichtbarkeit nach Ebene', () => {
  it('Bodenfahrzeug nur auf seiner Boden-Ebene (nicht Nebel/Himmel/Untergrund)', () => {
    // Karte: links Elevation 200 (Band +1), rechts Elevation 120 (Band 0)
    const local = syntheticMap((t) => (t.x >= 7 ? { elevation: 120 } : { elevation: 200 }));
    const poseLeft = { x: 2.5, y: 5.5, dirX: 1, dirY: 0, loaded: true };
    const poseRight = { x: 9.5, y: 5.5, dirX: 1, dirY: 0, loaded: true };
    // Linke Zelle Oberfläche +1: sichtbar nur auf Ebene +1
    expect(vehicleVisibleOnLevel(poseLeft, local, 1)).toBe(true);
    expect(vehicleVisibleOnLevel(poseLeft, local, 2)).toBe(false);  // Nebel-Ebene darüber
    expect(vehicleVisibleOnLevel(poseLeft, local, 0)).toBe(false);  // unterirdisch
    expect(vehicleVisibleOnLevel(poseLeft, local, -3)).toBe(false);
    // Rechte Zelle Oberfläche 0
    expect(vehicleVisibleOnLevel(poseRight, local, 0)).toBe(true);
    expect(vehicleVisibleOnLevel(poseRight, local, 1)).toBe(false);
    expect(vehicleVisibleOnLevel(poseRight, local, -1)).toBe(false);
  });
});

describe('Fahrzeuge (lokale Trips + Shuttle)', () => {
  it('Trip Mine→Fabrik NUR über Straßen (keine Gebäudezellen), Pose ping-pong', () => {
    const local = syntheticMap((t) => (t.x === 8 && t.y === 0 ? { oreRichness: 60 } : {}));
    const c = newColony();
    expect(placeBuilding(c, local, 'POWER_PLANT', 0, 0).ok).toBe(true);
    expect(placeBuilding(c, local, 'MINE', 8, 0).ok).toBe(true);
    expect(placeBuilding(c, local, 'FACTORY', 4, 4).ok).toBe(true); // 4..7, 4..7
    roadRow(c, local, 0, 4, 7);
    roadRow(c, local, 1, 7, 7);
    roadRow(c, local, 2, 7, 7);
    roadRow(c, local, 3, 7, 7);
    const trips = localTrips(c, local);
    const oreTrip = trips.find((t) => t.kind === 'ore' && t.toId === c.buildings.find((b) => b.type === 'FACTORY')!.id);
    expect(oreTrip).toBeTruthy();
    expect(oreTrip!.path.length).toBeGreaterThan(2);
    // Jede Pfad-Zelle ist eine Straße (Zentrum in Straßen-Zelle, nie in Grundfläche):
    const roadSet = new Set(c.roads.map((r) => `${r.x},${r.y}`));
    const footprintSet = new Set<string>();
    for (const b of c.buildings) for (const cell of footprintCells(b.type, b.x, b.y)) footprintSet.add(`${cell.x},${cell.y}`);
    for (const p of oreTrip!.path) {
      const cx = Math.floor(p.x), cy = Math.floor(p.y);
      expect(roadSet.has(`${cx},${cy}`)).toBe(true);
      expect(footprintSet.has(`${cx},${cy}`)).toBe(false);
    }
    // Startzelle grenzt an die Mine, Endzelle an die Fabrik:
    const mine = c.buildings.find((b) => b.type === 'MINE')!;
    const first = oreTrip!.path[0];
    const adjMine = footprintCells(mine.type, mine.x, mine.y)
      .some((fc) => Math.abs(Math.floor(first.x) - fc.x) + Math.abs(Math.floor(first.y) - fc.y) === 1);
    expect(adjMine).toBe(true);
    // Pose-Phasen exakt über den Offset ansteuern: 0.25 = Hinweg (beladen), 0.75 = Rückweg (leer)
    const atPhase = (phase: number) => {
      const t = (((phase - oreTrip!.offset) % 1) + 1) % 1;
      return vehiclePose(oreTrip!, t * oreTrip!.periodSec);
    };
    const out = atPhase(0.25);
    expect(out.loaded).toBe(true);
    expect(Math.abs(out.dirX) + Math.abs(out.dirY)).toBeGreaterThan(0);
    const back = atPhase(0.75);
    expect(back.loaded).toBe(false);
    // Rückweg zeigt in die Gegenrichtung des Hinwegs (an derselben Stelle)
    expect(back.dirX * out.dirX + back.dirY * out.dirY).toBeLessThan(0.5);
  });

  it('Shuttle pendelt entlang der Route (t 0→1→0)', () => {
    const route: PlanetRoute = {
      a: 0, b: 1, control: { x: 50, y: 20 },
      points: Array.from({ length: 17 }, (_, i) => ({ x: i * 6.25, y: 20 + Math.sin(i / 16 * Math.PI) * -10 })),
    };
    const s0 = shuttlePose(route, 0, 3);
    const s1 = shuttlePose(route, 4, 3);
    expect(Math.abs(s0.x - s1.x)).toBeGreaterThan(0.1);
    // Periodizität: nach Periode gleiche Phase (ungefähr)
    const period = 16 + (3 % 7);
    const s2 = shuttlePose(route, period, 3);
    expect(s2.x).toBeCloseTo(s0.x, 6);
    expect(s2.y).toBeCloseTo(s0.y, 6);
  });
});

function trip1Period(t: { periodSec: number }): number {
  return t.periodSec;
}

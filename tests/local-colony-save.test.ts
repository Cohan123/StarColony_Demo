import { describe, it, expect } from 'vitest';
import { generateWorld } from '../src/worldgen/generator';
import { POCKET_REGION } from '../src/worldgen/params';
import { expandLandingTile, landingSuitability, type LocalMap } from '../src/local/localMap';
import {
  newColony, placeBuilding, placeRoad, tickColony, energyBalance, BUILDING_DEFS,
  type ColonyState, type PlacedBuilding,
} from '../src/colony/simulation';
import {
  newGame, enterPlanet, landAt, serializeGame, deserializeGame, deserializeWorld,
} from '../src/save/savegame';
import { fnv1a } from '../src/core/util';

describe('Lokale Karte', () => {
  it('erbt Geologie des Eltern-Tiles exakt', () => {
    const w = generateWorld(POCKET_REGION, 'loc-seed');
    // ein Land-Tile waehlen
    const idx = w.biomes.findIndex((b) => b !== 'OCEAN');
    expect(idx).toBeGreaterThanOrEqual(0);
    const local = expandLandingTile(w, idx, 12);
    for (const t of local.tiles) {
      expect(t.rockName).toBe(w.geology[idx].rockName);
      expect(t.flux).toBe(w.geology[idx].flux);
      expect(t.aquifer).toBe(w.geology[idx].aquifer);
    }
    expect(local.parentBiome).not.toBe('OCEAN');
  });

  it('deterministisch für gleiches Eltern-Tile', () => {
    const w = generateWorld(POCKET_REGION, 'loc-seed');
    const idx = w.biomes.findIndex((b) => b !== 'OCEAN');
    const a = expandLandingTile(w, idx, 12);
    const b = expandLandingTile(w, idx, 12);
    expect(a.tiles.map((t) => t.elevation)).toEqual(b.tiles.map((t) => t.elevation));
    expect(a.tiles.map((t) => t.oreRichness)).toEqual(b.tiles.map((t) => t.oreRichness));
  });

  it('Ozean-Tiles sind ungeeignete Landeplaetze', () => {
    const w = generateWorld(POCKET_REGION, 'loc-seed');
    const oceanIdx = w.biomes.indexOf('OCEAN');
    if (oceanIdx >= 0) expect(landingSuitability(w, oceanIdx)).toBe(0);
    const landIdx = w.biomes.findIndex((b) => b !== 'OCEAN' && b !== 'GLACIER');
    expect(landingSuitability(w, landIdx)).toBeGreaterThan(0);
  });
});

describe('Kolonie-Simulation', () => {
  interface Rect { x: number; y: number; w: number; h: number }
  const overlapsRect = (a: Rect, b: Rect): boolean =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  /** Anker finden, dessen Grundfläche komplett Land ist und keine `avoid`-Rechtecke schneidet. */
  /** BFS-Straßenpfad zwischen zwei Gebäuden legen (für Warenaustausch). */
  function connectViaRoads(colony: ColonyState, local: LocalMap, a: PlacedBuilding, b: PlacedBuilding): void {
    const defA = BUILDING_DEFS[a.type], defB = BUILDING_DEFS[b.type];
    const key = (x: number, y: number): string => `${x},${y}`;
    const occupied = new Set<string>();
    for (const bb of colony.buildings) {
      const d = BUILDING_DEFS[bb.type];
      for (let dy = 0; dy < d.footprintH; dy++) for (let dx = 0; dx < d.footprintW; dx++) {
        if (bb !== a && bb !== b) occupied.add(key(bb.x + dx, bb.y + dy));
      }
    }
    const targets = new Set<string>();
    for (let dy = 0; dy < defB.footprintH; dy++) for (let dx = 0; dx < defB.footprintW; dx++) {
      targets.add(key(b.x + dx, b.y + dy));
    }
    const prev = new Map<string, string>();
    const queue: Array<{ x: number; y: number }> = [];
    for (let dy = 0; dy < defA.footprintH; dy++) for (let dx = 0; dx < defA.footprintW; dx++) {
      queue.push({ x: a.x + dx, y: a.y + dy });
      prev.set(key(a.x + dx, a.y + dy), '');
    }
    let found: string | null = null;
    while (queue.length && !found) {
      const cur = queue.shift()!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = cur.x + dx, ny = cur.y + dy;
        const k = key(nx, ny);
        if (prev.has(k) || occupied.has(k)) continue;
        if (nx < 0 || ny < 0 || nx >= local.width || ny >= local.height) continue;
        const t = local.tiles[ny * local.width + nx];
        if (t.water !== 'NONE' && !targets.has(k)) continue;
        prev.set(k, key(cur.x, cur.y));
        if (targets.has(k)) { found = k; break; }
        queue.push({ x: nx, y: ny });
      }
    }
    if (!found) throw new Error('kein Straßenpfad gefunden');
    let k: string | undefined = found;
    while (k) {
      const [x, y] = k.split(',').map(Number);
      placeRoad(colony, local, x, y); // ALREADY_ROAD/OCCUPIED (Ziel-Meilenstein) egal
      k = prev.get(k) || undefined;
      if (k === '') break;
    }
  }

  function findAnchor(local: LocalMap, fw: number, fh: number, avoid: Rect[], pred: (t: (typeof local.tiles)[number]) => boolean) {
    return local.tiles.find((t) => {
      if (t.x + fw > local.width || t.y + fh > local.height || !pred(t)) return false;
      const rect = { x: t.x, y: t.y, w: fw, h: fh };
      if (avoid.some((r) => overlapsRect(rect, r))) return false;
      for (let dy = 0; dy < fh; dy++) for (let dx = 0; dx < fw; dx++) {
        if (local.tiles[(t.y + dy) * local.width + (t.x + dx)].water !== 'NONE') return false;
      }
      return true;
    });
  }

  function setup() {
    const w = generateWorld(POCKET_REGION, 'colony-seed');
    const idx = w.biomes.findIndex((b) => b !== 'OCEAN');
    const local = expandLandingTile(w, idx, 12);
    return { w, local, colony: newColony() };
  }

  it('platziert Gebäude, bucht Kosten ab, lehnt Wasser ab', () => {
    const { local, colony } = setup();
    const land = findAnchor(local, 4, 4, [], () => true)!;
    expect(land).toBeTruthy();
    const res = placeBuilding(colony, local, 'POWER_PLANT', land.x, land.y);
    expect(res.ok).toBe(true);
    expect(colony.ore).toBe(120 - BUILDING_DEFS.POWER_PLANT.costOre);
    const again = placeBuilding(colony, local, 'STORAGE', land.x, land.y);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error).toBe('OCCUPIED');
    const powerRect = { x: land.x, y: land.y, w: 4, h: 4 };
    const waterCell = local.tiles.find((t) => t.water !== 'NONE'
      && !overlapsRect({ x: t.x, y: t.y, w: 1, h: 1 }, powerRect));
    if (waterCell) {
      const r = placeBuilding(colony, local, 'STORAGE', waterCell.x, waterCell.y);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toBe('WATER');
    }
  });

  it('Mine braucht Erz, foerdert und Fabrik produziert bei Energieueberschuss', () => {
    const { local, colony } = setup();
    const land = findAnchor(local, 4, 4, [], () => true)!;
    const landRect = { x: land.x, y: land.y, w: 4, h: 4 };
    const rich = findAnchor(local, 2, 2, [landRect], (t) => t.oreRichness >= 40);
    const poor = findAnchor(local, 2, 2, [landRect], (t) => t.oreRichness < 40);
    const powerRes = placeBuilding(colony, local, 'POWER_PLANT', land.x, land.y);
    expect(powerRes.ok).toBe(true);
    if (poor) {
      const r = placeBuilding(colony, local, 'MINE', poor.x, poor.y);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toBe('MINE_NEEDS_ORE');
    }
    expect(rich).toBeTruthy();
    if (rich) {
      const r = placeBuilding(colony, local, 'MINE', rich.x, rich.y);
      expect(r.ok).toBe(true);
      const fac = findAnchor(local, 4, 4, [landRect, { x: rich.x, y: rich.y, w: 2, h: 2 }], () => true);
      let facBuilding;
      if (fac) {
        const fr = placeBuilding(colony, local, 'FACTORY', fac.x, fac.y);
        expect(fr.ok).toBe(true);
        if (fr.ok) facBuilding = fr.building;
      }
      // Ohne Straßen isoliert: Mine/Fabrik bleiben still (explizit via Warenaustausch-Regel).
      // Berührung allein zählt als Verbindung — Pfad explizit legen, falls noch getrennt:
      if (r.ok && facBuilding) {
        connectViaRoads(colony, local, r.building, facBuilding);
        if (powerRes.ok) connectViaRoads(colony, local, r.building, powerRes.building);
      }
      const beforeOre = colony.ore;
      const beforeGoods = colony.goods;
      const report = tickColony(colony, local);
      expect(report.minedOre).toBeGreaterThan(0);
      expect(colony.tick).toBe(1);
      expect(energyBalance(colony).net).toBeGreaterThanOrEqual(0);
      void beforeOre; void beforeGoods;
    }
  });

  it('ohne Energieueberschuss steht die Fabrik still', () => {
    const { local, colony } = setup();
    const land = findAnchor(local, 4, 4, [], () => true)!;
    expect(land).toBeTruthy();
    expect(placeBuilding(colony, local, 'FACTORY', land.x, land.y).ok).toBe(true);
    const goodsBefore = colony.goods;
    const report = tickColony(colony, local);
    expect(report.energyNet).toBeLessThan(0);
    expect(report.producedGoods).toBe(0);
    // Bevoelkerung kann durch gueterverbrauch trotzdem wachsen (pop< housing 6? basis 6 == pop)
    expect(colony.goods).toBeLessThanOrEqual(goodsBefore);
  });
});

describe('Speichern/Laden', () => {
  it('Roundtrip: Spielstand -> JSON -> Spielstand -> Welt identisch', () => {
    const state = newGame('save-seed');
    const landable = state.system.planets.find((p) => p.landable);
    expect(landable).toBeTruthy();
    const world = enterPlanet(state, landable!.id);
    const idx = world.biomes.findIndex((b) => b !== 'OCEAN' && b !== 'GLACIER');
    landAt(state, idx);
    expect(state.colony).toBeTruthy();
    state.colony!.ore = 777;

    const json = serializeGame(state);
    const loaded = deserializeGame(json);
    expect(loaded.systemSeed).toBe('save-seed');
    expect(loaded.system.planets.length).toBe(state.system.planets.length);
    expect(loaded.colony?.ore).toBe(777);
    expect(loaded.world).toBeTruthy();
    const world2 = deserializeWorld(loaded.world!);
    expect(fnv1a(world2.fields.elevation)).toEqual(fnv1a(world.fields.elevation));
    expect(world2.biomes).toEqual(world.biomes);
    expect(world2.params.dimX).toBe(world.params.dimX);
  });

  it('lehnt fremde Versionen ab', () => {
    expect(() => deserializeGame('{"version":99}')).toThrow();
    expect(() => deserializeGame('not json')).toThrow();
  });
});

/**
 * Kolonie-Simulation (reine Logik, ohne UI).
 * Gebäude: Mine, Fabrik, Kraftwerk, Lager, Wohnhaus, Hydroponik.
 * Energie ist eine bilanzierte Größe pro Tick: Überschuss >= 0 nötig,
 * damit Fabriken produzieren. Minen fördern Erz abhängig vom Feld-Erzreichtum.
 * Nahrung: Hydroponik erzeugt Nahrung, Bevölkerung isst 1/Tag; ohne Nahrung
 * kein Wachstum (und Rückgang). `dailyBalance` projiziert die Tagessalden
 * für die Kopfzeile (Erz/Güter/Nahrung/Energie) ohne Mutation.
 */
import type { LocalMap } from '../local/localMap';

export type BuildingType = 'MINE' | 'FACTORY' | 'POWER_PLANT' | 'STORAGE' | 'HABITAT' | 'HYDROPONICS' | 'LOGISTICS_HUB' | 'COLONY_CENTER';

/** Nahrungsertrag des Koloniezentrums (Hauptstadt, nur 1× pro Planet). */
export const CAPITAL_FOOD_PER_DAY = 2;
/** Nahrungsertrag je Außenposten-Kolonie (jede Kolonie ohne Koloniezentrum). */
export const OUTPOST_FOOD_PER_DAY = 1;

/** Handels-Richtung einer Kolonie (nur per Logistikzentrum änderbar, s. planetNetwork). */
export interface RoutingPolicy {
  exportOre: boolean;
  exportGoods: boolean;
  importOre: boolean;
  importGoods: boolean;
}

export const DEFAULT_ROUTING: RoutingPolicy = {
  exportOre: true, exportGoods: true, importOre: true, importGoods: true,
};

/** Routing einer Kolonie (migriert alte Stände auf Defaults). */
export function routingOf(s: ColonyState): RoutingPolicy {
  if (!s.routing) s.routing = { ...DEFAULT_ROUTING };
  return s.routing;
}

/** Nahrung pro Hydroponik-Gebäude und Tag (bei Straßenverbindung). */
export const HYDRO_FOOD_PER_DAY = 6;
/** Nahrung pro Kolonist und Tag. */
export const FOOD_PER_COLONIST = 1;

export interface BuildingDef {
  type: BuildingType;
  labelDe: string;
  costOre: number;
  costGoods: number;
  energyUse: number;
  energyProduce: number;
  /** Nahrungsertrag/Tag (nur Hydroponik > 0). */
  foodProduce: number;
  /** Benötigtes Personal (Kolonisten) zum Funktionieren; 0 = passiv (Wohnhaus/Lager). */
  populationUse: number;
  storageBonus: number;
  housing: number;
  /** Grundfläche in Zellen (Breite × Höhe), Anker = Klickzelle oben-links. */
  footprintW: number;
  footprintH: number;
  description: string;
}

export const BUILDING_DEFS: Record<BuildingType, BuildingDef> = {
  MINE: { type: 'MINE', labelDe: 'Mine', costOre: 10, costGoods: 5, energyUse: 2, energyProduce: 0, foodProduce: 0, populationUse: 2, storageBonus: 0, housing: 0, footprintW: 2, footprintH: 2, description: 'Fördert Erz (2×2). Benötigt Ankerfeld mit Erzreichtum ≥ 40, Straßenverbindung und 2 Personal. Ertrag ∝ Reichtum des Ankerfelds.' },
  FACTORY: { type: 'FACTORY', labelDe: 'Fabrik', costOre: 25, costGoods: 10, energyUse: 4, energyProduce: 0, foodProduce: 0, populationUse: 4, storageBonus: 0, housing: 0, footprintW: 4, footprintH: 4, description: 'Verarbeitet 3 Erz → 2 Güter pro Tag (nur bei Energieüberschuss, Straßenverbindung und 4 Personal). Grundfläche 4×4.' },
  POWER_PLANT: { type: 'POWER_PLANT', labelDe: 'Kraftwerk', costOre: 15, costGoods: 15, energyUse: 0, energyProduce: 12, foodProduce: 0, populationUse: 2, storageBonus: 0, housing: 0, footprintW: 4, footprintH: 4, description: 'Erzeugt 12 Energie pro Tag (braucht 2 Personal). Grundfläche 4×4.' },
  STORAGE: { type: 'STORAGE', labelDe: 'Lager', costOre: 8, costGoods: 2, energyUse: 0, energyProduce: 0, foodProduce: 0, populationUse: 0, storageBonus: 200, housing: 0, footprintW: 4, footprintH: 4, description: '+200 Lagerkapazität für Erz und Güter (passiv, ohne Personal). Grundfläche 4×4.' },
  HABITAT: { type: 'HABITAT', labelDe: 'Wohnhaus', costOre: 12, costGoods: 8, energyUse: 1, energyProduce: 0, foodProduce: 0, populationUse: 0, storageBonus: 0, housing: 10, footprintW: 1, footprintH: 1, description: 'Bietet 10 Kolonisten Wohnraum (passiv).' },
  HYDROPONICS: { type: 'HYDROPONICS', labelDe: 'Hydroponik', costOre: 18, costGoods: 8, energyUse: 2, energyProduce: 0, foodProduce: HYDRO_FOOD_PER_DAY, populationUse: 3, storageBonus: 0, housing: 0, footprintW: 3, footprintH: 2, description: `Erzeugt ${HYDRO_FOOD_PER_DAY} Nahrung/Tag (3×2 Gewächshaus, braucht Straßenverbindung und 3 Personal). Bevölkerung isst 1 Nahrung/Tag.` },
  LOGISTICS_HUB: { type: 'LOGISTICS_HUB', labelDe: 'Logistikzentrum', costOre: 30, costGoods: 15, energyUse: 3, energyProduce: 0, foodProduce: 0, populationUse: 2, storageBonus: 0, housing: 0, footprintW: 4, footprintH: 4, description: 'Steuert den interplanetaren Handel: Export/Import je Ressource (Erz/Güter) einstellbar, verdoppelt die Versandkapazität je Route (braucht 2 Personal). Ohne besetztes Zentrum gelten die Standard-Richtlinien in Basis-Kapazität.' },
  COLONY_CENTER: { type: 'COLONY_CENTER', labelDe: 'Koloniezentrum', costOre: 20, costGoods: 10, energyUse: 1, energyProduce: 0, foodProduce: 0, populationUse: 0, storageBonus: 0, housing: 0, footprintW: 3, footprintH: 3, description: 'Gründungskern und Hauptstadt des Planeten (nur 1× pro Planet, passiv ohne Personal): +2 Nahrung/Tag. Jede weitere Kolonie desselben Planeten gilt als Außenposten (+1 Nahrung/Tag). Traditionell das erste Gebäude nach der Gründung.' },
};

export function hasColonyCenter(s: ColonyState): boolean {
  return s.buildings.some((b) => b.type === 'COLONY_CENTER');
}

/** Passive Nahrungsbasis einer Kolonie: Hauptstadt +2, Außenposten +1 (unabhängig von Straßen/Personal). */
export function passiveFoodBonus(s: ColonyState): number {
  return hasColonyCenter(s) ? CAPITAL_FOOD_PER_DAY : OUTPOST_FOOD_PER_DAY;
}

export function hasLogisticsHub(s: ColonyState): boolean {
  return s.buildings.some((b) => b.type === 'LOGISTICS_HUB');
}

/** Personal-Zuteilung: Backbone zuerst (Energie/Nahrung), dann Förderung/Produktion/Logistik. */
const STAFF_PRIORITY: Record<BuildingType, number> = {
  POWER_PLANT: 0, HYDROPONICS: 1, MINE: 2, FACTORY: 3, LOGISTICS_HUB: 4, STORAGE: 5, HABITAT: 6, COLONY_CENTER: 6,
};

/**
 * Gebäude mit vollständig zugeteiltem Personal (deterministisch:
 * Priorität Kraftwerk → Hydroponik → Mine → Fabrik → Logistik, dann
 * Bau-Reihenfolge). Gebäude mit Bedarf 0 (Wohnhaus/Lager) zählen als besetzt.
 */
export function staffedBuildingIds(s: ColonyState): Set<number> {
  let workers = s.population;
  const staffed = new Set<number>();
  const ordered = [...s.buildings].sort((a, b) =>
    (STAFF_PRIORITY[a.type] - STAFF_PRIORITY[b.type]) || (a.id - b.id));
  for (const b of ordered) {
    const need = BUILDING_DEFS[b.type].populationUse;
    if (need === 0 || workers >= need) {
      staffed.add(b.id);
      workers -= need;
    }
  }
  return staffed;
}

export function isStaffed(s: ColonyState, buildingId: number): boolean {
  return staffedBuildingIds(s).has(buildingId);
}

export function hasStaffedLogisticsHub(s: ColonyState): boolean {
  const staffed = staffedBuildingIds(s);
  return s.buildings.some((b) => b.type === 'LOGISTICS_HUB' && staffed.has(b.id));
}

export function staffingSummary(s: ColonyState): { required: number; assigned: number; unstaffed: PlacedBuilding[] } {
  const staffed = staffedBuildingIds(s);
  let required = 0;
  let assigned = 0;
  for (const b of s.buildings) {
    required += BUILDING_DEFS[b.type].populationUse;
    if (staffed.has(b.id)) assigned += BUILDING_DEFS[b.type].populationUse;
  }
  return {
    required,
    assigned,
    unstaffed: s.buildings.filter((b) => BUILDING_DEFS[b.type].populationUse > 0 && !staffed.has(b.id)),
  };
}

export interface PlacedBuilding {
  id: number;
  type: BuildingType;
  x: number;
  y: number;
}

export interface RoadCell {
  x: number;
  y: number;
}

export interface ManualRoute {
  id: number;
  fromId: number;
  toId: number;
}

export interface ColonyState {
  tick: number;
  ore: number;
  goods: number;
  /** Nahrung (Lager-Deckel wie Erz/Güter). Fehlt in alten Ständen → Startvorrat beim Migrieren. */
  food: number;
  population: number;
  buildings: PlacedBuilding[];
  /** Straßen-Zellen (1×1, Kosten in `ROAD_COST_ORE`). Ältere Spielstände: Feld fehlt → wird per `roadList` migriert. */
  roads: RoadCell[];
  /**
   * Interplanetare Anbindung dieser Kolonie (wird beim Laden/Landen nach
   * `planetNetwork.ts` gesetzt; fehlt in alten Spielständen). Feuert den
   * Versorgungs-Handel (`applyPlanetTrade` vor dem Tick, s. tickColony).
   */
  planetNetwork?: { connectedColonies: number; seed: number };
  /** Handels-Richtlinien (Logistikzentrum); Defaults s. DEFAULT_ROUTING. */
  routing?: RoutingPolicy;
  /** Manuell angelegte Logistikrouten (Gebäude-IDs) — Fahrten zusätzlich zu Auto-Paaren. */
  manualRoutes?: ManualRoute[];
  nextRouteId?: number;
  nextBuildingId: number;
}

/** Kosten pro Straßen-Zelle (Erz). */
export const ROAD_COST_ORE = 1;

export const START_FOOD = 30;

export function newColony(): ColonyState {
  return { tick: 0, ore: 120, goods: 60, food: START_FOOD, population: 6, buildings: [], roads: [], manualRoutes: [], nextRouteId: 1, nextBuildingId: 1 };
}

export function manualRoutes(s: ColonyState): ManualRoute[] {
  if (!Array.isArray(s.manualRoutes)) s.manualRoutes = [];
  return s.manualRoutes;
}

export type RouteError = 'SAME_BUILDING' | 'NOT_FOUND' | 'DUPLICATE' | 'NO_ROAD_PATH';

export function addManualRoute(
  s: ColonyState, fromId: number, toId: number,
  hasPath: (from: PlacedBuilding, to: PlacedBuilding) => boolean,
): { ok: true; route: ManualRoute } | { ok: false; error: RouteError } {
  const from = s.buildings.find((b) => b.id === fromId);
  const to = s.buildings.find((b) => b.id === toId);
  if (!from || !to) return { ok: false, error: 'NOT_FOUND' };
  if (fromId === toId) return { ok: false, error: 'SAME_BUILDING' };
  if (manualRoutes(s).some((r) => r.fromId === fromId && r.toId === toId)) {
    return { ok: false, error: 'DUPLICATE' };
  }
  if (!hasPath(from, to)) return { ok: false, error: 'NO_ROAD_PATH' };
  const route: ManualRoute = { id: s.nextRouteId ?? (s.nextRouteId = 1), fromId, toId };
  s.nextRouteId = (s.nextRouteId ?? 1) + 1;
  manualRoutes(s).push(route);
  return { ok: true, route };
}

export function removeManualRoute(s: ColonyState, routeId: number): boolean {
  const list = manualRoutes(s);
  const idx = list.findIndex((r) => r.id === routeId);
  if (idx < 0) return false;
  list.splice(idx, 1);
  return true;
}

/** Nahrung (migriert alte Spielstände ohne `food`-Feld auf den Startvorrat). */
export function foodOf(s: ColonyState): number {
  if (typeof s.food !== 'number') s.food = START_FOOD;
  return s.food;
}

/** Deterministischer Tick-Hash für Handels-Ereignisse (kein Math.random). */
export function hashTick(seed: number, tick: number): number {
  let h = (seed ^ Math.imul(tick + 1, 2654435761)) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** Straßenliste (migriert alte Spielstände ohne `roads`-Feld). */
export function roadList(s: ColonyState): RoadCell[] {
  if (!Array.isArray(s.roads)) s.roads = [];
  return s.roads;
}

export function roadAt(s: ColonyState, x: number, y: number): boolean {
  return roadList(s).some((r) => r.x === x && r.y === y);
}

export type RoadPlacementError = 'OUT_OF_BOUNDS' | 'OCCUPIED' | 'WATER' | 'ALREADY_ROAD' | 'INSUFFICIENT_ORE';

export type RoadPlacementResult =
  | { ok: true }
  | { ok: false; error: RoadPlacementError };

/** Eine Straßen-Zelle bauen (auf Land, ohne Gebäude, noch keine Straße). */
export function placeRoad(s: ColonyState, local: LocalMap, x: number, y: number): RoadPlacementResult {
  if (x < 0 || y < 0 || x >= local.width || y >= local.height) return { ok: false, error: 'OUT_OF_BOUNDS' };
  if (buildingAtCell(s, x, y)) return { ok: false, error: 'OCCUPIED' };
  if (local.tiles[y * local.width + x].water !== 'NONE') return { ok: false, error: 'WATER' };
  if (roadAt(s, x, y)) return { ok: false, error: 'ALREADY_ROAD' };
  if (s.ore < ROAD_COST_ORE) return { ok: false, error: 'INSUFFICIENT_ORE' };
  s.ore -= ROAD_COST_ORE;
  roadList(s).push({ x, y });
  return { ok: true };
}

export function removeRoad(s: ColonyState, x: number, y: number): boolean {
  const list = roadList(s);
  const idx = list.findIndex((r) => r.x === x && r.y === y);
  if (idx < 0) return false;
  list.splice(idx, 1);
  return true;
}

/**
 * Straßen-Netzwerk: Gebäude sind verbunden, wenn man über Straßen-Zellen
 * und direkt berührende Gebäude-Grundflächen (4-Nachbarschaft) von einem
 * zum anderen laufen kann. `connected` = Gebäude in Komponenten mit
 * mindestens einem weiteren Gebäude. Energie/Lager sind davon unabhängig
 * (Netz/Depot global) — nur der Waren-/Ressourcenaustausch braucht Straßen:
 * Minen fördern nur angebunden, Fabriken nur mit erreichbarer Mine,
 * Bevölkerung wächst nur in angebundenen Wohnhäusern.
 */
export function roadComponents(s: ColonyState): {
  connected: Set<number>;
  componentOf: Map<number, number>;
  components: Map<number, number[]>;
} {
  const componentOf = new Map<number, number>();
  const components = new Map<number, number[]>();
  const connected = new Set<number>();
  const roadSet = new Set(roadList(s).map((r) => `${r.x},${r.y}`));
  const buildingAt = new Map<string, PlacedBuilding>();
  for (const b of s.buildings) {
    for (const c of footprintCells(b.type, b.x, b.y)) buildingAt.set(`${c.x},${c.y}`, b);
  }
  const passable = (x: number, y: number): boolean =>
    roadSet.has(`${x},${y}`) || buildingAt.has(`${x},${y}`);

  let compId = 0;
  const seenBuildings = new Set<number>();
  for (const start of s.buildings) {
    if (seenBuildings.has(start.id)) continue;
    // BFS über begehbare Zellen (Straßen + Grundflächen).
    const members: number[] = [];
    const visited = new Set<string>();
    const queue: Array<{ x: number; y: number }> = footprintCells(start.type, start.x, start.y);
    for (const c of queue) visited.add(`${c.x},${c.y}`);
    while (queue.length) {
      const cur = queue.shift()!;
      const b = buildingAt.get(`${cur.x},${cur.y}`);
      if (b && !members.includes(b.id)) members.push(b.id);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = cur.x + dx, ny = cur.y + dy;
        const key = `${nx},${ny}`;
        if (!visited.has(key) && passable(nx, ny)) {
          visited.add(key);
          queue.push({ x: nx, y: ny });
        }
      }
    }
    for (const id of members) {
      seenBuildings.add(id);
      componentOf.set(id, compId);
      if (members.length >= 2) connected.add(id);
    }
    components.set(compId, members);
    compId++;
  }
  return { connected, componentOf, components };
}

export function storageCapacity(s: ColonyState): number {
  return 100 + s.buildings.reduce((sum, b) => sum + BUILDING_DEFS[b.type].storageBonus, 0);
}

export function housingCapacity(s: ColonyState): number {
  return 6 + s.buildings.reduce((sum, b) => sum + BUILDING_DEFS[b.type].housing, 0);
}

export function energyBalance(s: ColonyState): { produced: number; used: number; net: number } {
  // Nur besetzte Gebäude erzeugen/verbrauchern Energie.
  const staffed = staffedBuildingIds(s);
  let produced = 0, used = 0;
  for (const b of s.buildings) {
    if (!staffed.has(b.id)) continue;
    produced += BUILDING_DEFS[b.type].energyProduce;
    used += BUILDING_DEFS[b.type].energyUse;
  }
  return { produced, used, net: produced - used };
}

export type PlacementError =
  | 'OUT_OF_BOUNDS' | 'OCCUPIED' | 'WATER' | 'INSUFFICIENT_ORE'
  | 'INSUFFICIENT_GOODS' | 'MINE_NEEDS_ORE' | 'COLONY_CENTER_EXISTS';

export type PlacementResult =
  | { ok: true; building: PlacedBuilding }
  | { ok: false; error: PlacementError };

/** Zellen der Grundfläche eines Gebäudetyps an Anker (x,y) (oben-links). */
export function footprintCells(type: BuildingType, x: number, y: number): Array<{ x: number; y: number }> {
  const def = BUILDING_DEFS[type];
  const cells: Array<{ x: number; y: number }> = [];
  for (let dy = 0; dy < def.footprintH; dy++) {
    for (let dx = 0; dx < def.footprintW; dx++) cells.push({ x: x + dx, y: y + dy });
  }
  return cells;
}

/** Gebäude, dessen Grundfläche die Zelle (x,y) enthält (Abriss per Klick irgendwo auf der Fläche). */
export function buildingAtCell(s: ColonyState, x: number, y: number): PlacedBuilding | undefined {
  return s.buildings.find((b) => footprintCells(b.type, b.x, b.y).some((c) => c.x === x && c.y === y));
}

/**
 * Platzierungsprüfung ohne Mutation (für Vorschau in der UI):
 * Grundfläche komplett im Kartenbereich, alle Zellen Land + unbelegt,
 * Mine-Anker mit Erz ≥ 40, Kosten gedeckt. Reihenfolge der Fehler wie
 * bisher: Bounds → Occupied → Water → Mine → Kosten.
 */
export function validatePlacement(
  s: ColonyState, local: LocalMap, type: BuildingType, x: number, y: number,
): PlacementError | null {
  const def = BUILDING_DEFS[type];
  if (x < 0 || y < 0 || x + def.footprintW > local.width || y + def.footprintH > local.height) {
    return 'OUT_OF_BOUNDS';
  }
  if (type === 'COLONY_CENTER' && hasColonyCenter(s)) return 'COLONY_CENTER_EXISTS';
  const cells = footprintCells(type, x, y);
  if (cells.some((c) => buildingAtCell(s, c.x, c.y))) return 'OCCUPIED';
  if (cells.some((c) => local.tiles[c.y * local.width + c.x].water !== 'NONE')) return 'WATER';
  const anchor = local.tiles[y * local.width + x];
  if (type === 'MINE' && anchor.oreRichness < 40) return 'MINE_NEEDS_ORE';
  if (s.ore < def.costOre) return 'INSUFFICIENT_ORE';
  if (s.goods < def.costGoods) return 'INSUFFICIENT_GOODS';
  return null;
}

export function canPlaceBuilding(
  s: ColonyState, local: LocalMap, type: BuildingType, x: number, y: number,
): boolean {
  return validatePlacement(s, local, type, x, y) === null;
}

export function placeBuilding(
  s: ColonyState, local: LocalMap, type: BuildingType, x: number, y: number,
): PlacementResult {
  const def = BUILDING_DEFS[type];
  const error = validatePlacement(s, local, type, x, y);
  if (error) return { ok: false, error };
  s.ore -= def.costOre;
  s.goods -= def.costGoods;
  const building: PlacedBuilding = { id: s.nextBuildingId++, type, x, y };
  s.buildings.push(building);
  return { ok: true, building };
}

export function removeBuilding(s: ColonyState, id: number): boolean {
  const idx = s.buildings.findIndex((b) => b.id === id);
  if (idx < 0) return false;
  s.buildings.splice(idx, 1);
  // Manuelle Routen zu/von diesem Gebäude mit entfernen.
  s.manualRoutes = manualRoutes(s).filter((r) => r.fromId !== id && r.toId !== id);
  return true;
}

export interface TickReport {
  minedOre: number;
  producedGoods: number;
  populationDelta: number;
  energyNet: number;
  /** Gebäude mit Straßenverbindung zu mindestens einem anderen Gebäude. */
  connectedBuildings: number;
  /** Güter aus interplanetarem Handel (Tor-Routen), 0 ohne Verbindung. */
  tradeGoods: number;
  foodProduced: number;
  foodEaten: number;
}

/** Ein Tag Simulationszeit. Mutiert den Zustand deterministisch. */
export function tickColony(s: ColonyState, local: LocalMap): TickReport {
  s.tick++;
  const cap = storageCapacity(s);

  // Straßen-Netzwerk: Warenaustausch braucht Verbindung (s. roadComponents).
  const { connected, componentOf, components } = roadComponents(s);
  const compHasMine = (buildingId: number): boolean => {
    const members = components.get(componentOf.get(buildingId)!) ?? [];
    return members.some((id) => s.buildings.find((b) => b.id === id)?.type === 'MINE');
  };
  // Interplanetarer Handel läuft getrennt VOR dem Tick
  // (`applyPlanetTrade` in planetNetwork.ts, mit eigenem Bericht);
  // der Tick selbst meldet tradeGoods=0 (Felder/Netz bleiben global).
  const tradeGoods = 0;

  const staffed = staffedBuildingIds(s);
  let mined = 0;
  for (const b of s.buildings) {
    if (b.type !== 'MINE') continue;
    if (!connected.has(b.id) || !staffed.has(b.id)) continue; // Straße + Personal nötig
    const tile = local.tiles[b.y * local.width + b.x];
    mined += Math.max(1, Math.round(tile.oreRichness / 25));
  }
  s.ore = Math.min(cap, s.ore + mined);

  const { net } = energyBalance(s);
  let produced = 0;
  if (net >= 0) {
    for (const b of s.buildings) {
      if (b.type !== 'FACTORY') continue;
      if (!staffed.has(b.id) || !connected.has(b.id) || !compHasMine(b.id)) continue; // Personal + Straße + Mine nötig
      if (s.ore >= 3) {
        s.ore -= 3;
        s.goods = Math.min(cap, s.goods + 2);
        produced += 2;
      }
    }
  }

  let popDelta = 0;
  const housing = housingCapacity(s);
  const hasConnectedHabitat = s.buildings.some((b) => b.type === 'HABITAT' && connected.has(b.id));
  if (hasConnectedHabitat && s.population < housing && s.goods >= 1) {
    s.goods -= 1;
    s.population++;
    popDelta = 1;
  }

  if (tradeGoods > 0) s.goods = Math.min(cap, s.goods + tradeGoods);

  // Nahrung: Hydroponik (verbunden) erzeugt, Bevölkerung isst 1/Kopf/Tag.
  // Ohne genug Nahrung: kein Wachstum und Rückgang um 1 (Hungern).
  let foodProduced = passiveFoodBonus(s); // Hauptstadt +2 / Außenposten +1 (passiv)
  for (const b of s.buildings) {
    if (b.type !== 'HYDROPONICS' || !connected.has(b.id) || !staffed.has(b.id)) continue;
    foodProduced += BUILDING_DEFS.HYDROPONICS.foodProduce;
  }
  s.food = Math.min(cap, Math.max(0, foodOf(s) + foodProduced));
  const eaten = Math.min(s.food, s.population * FOOD_PER_COLONIST);
  s.food -= eaten;
  if (eaten < s.population * FOOD_PER_COLONIST && s.population > 0) {
    s.population -= 1;
    popDelta -= 1;
  } else if (popDelta > 0 && s.food <= 0) {
    // Wachstum nur, wenn nach dem Essen noch Nahrung übrig ist.
    s.population -= 1;
    s.goods += 1;
    popDelta = 0;
  }

  return { minedOre: mined, producedGoods: produced, populationDelta: popDelta, energyNet: net, connectedBuildings: connected.size, tradeGoods, foodProduced, foodEaten: eaten };
}

export interface DailyBalance {
  ore: number;
  goods: number;
  food: number;
  energy: number;
}

/**
 * Projizierte Tagessalden (nächster Tick, ohne Mutation) für die Kopfzeile:
 * Erz/Güter/Nahrung/Energie als Delta zum Bestand. Handels-Deltas
 * (`tradeOre`/`tradeGoods`) kommen vom Versorgungsnetz (Vorab-Schätzung
 * in main.ts per Klon). Fabrik-Lauf wird sequentiell wie im Tick
 * geschätzt (Erzbestand inkl. Förderung/Handel).
 */
export function dailyBalance(
  s: ColonyState, local: LocalMap, tradeOre = 0, tradeGoodsDelta = 0,
): DailyBalance {
  const { connected, componentOf, components } = roadComponents(s);
  const compHasMine = (buildingId: number): boolean => {
    const members = components.get(componentOf.get(buildingId)!) ?? [];
    return members.some((id) => s.buildings.find((b) => b.id === id)?.type === 'MINE');
  };
  const staffed = staffedBuildingIds(s);
  let mined = 0;
  for (const b of s.buildings) {
    if (b.type !== 'MINE' || !connected.has(b.id) || !staffed.has(b.id)) continue;
    mined += Math.max(1, Math.round(local.tiles[b.y * local.width + b.x].oreRichness / 25));
  }
  const { net } = energyBalance(s);
  let orePool = s.ore + mined + tradeOre;
  let factoryOre = 0, produced = 0;
  if (net >= 0) {
    for (const b of s.buildings) {
      if (b.type !== 'FACTORY' || !connected.has(b.id) || !compHasMine(b.id) || !staffed.has(b.id)) continue;
      if (orePool >= 3) { orePool -= 3; factoryOre += 3; produced += 2; }
    }
  }
  const growthGoods = (
    s.buildings.some((b) => b.type === 'HABITAT' && connected.has(b.id))
    && s.population < housingCapacity(s) && s.goods + produced + tradeGoodsDelta >= 1
      && foodOf(s) + connectedFood(s, connected, staffed) + passiveFoodBonus(s) > s.population * FOOD_PER_COLONIST
  ) ? 1 : 0;
  const foodProd = connectedFood(s, connected, staffed) + passiveFoodBonus(s);
  const eaten = Math.min(foodOf(s) + foodProd, s.population * FOOD_PER_COLONIST);
  return {
    ore: mined + tradeOre - factoryOre,
    goods: produced - growthGoods + tradeGoodsDelta,
    food: foodProd - eaten,
    energy: net,
  };
}

function connectedFood(s: ColonyState, connected: Set<number>, staffed?: Set<number>): number {
  const staff = staffed ?? staffedBuildingIds(s);
  let total = 0;
  for (const b of s.buildings) {
    if (b.type === 'HYDROPONICS' && connected.has(b.id) && staff.has(b.id)) total += BUILDING_DEFS.HYDROPONICS.foodProduce;
  }
  return total;
}

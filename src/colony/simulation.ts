/**
 * Kolonie-Simulation (reine Logik, ohne UI).
 * Gebäude: Mine, Fabrik, Kraftwerk, Lager, Wohngebäude.
 * Energie ist eine bilanzierte Größe pro Tick: Überschuss >= 0 nötig,
 * damit Fabriken produzieren. Minen fördern Erz abhängig vom Feld-Erzreichtum.
 */
import type { LocalMap } from '../local/localMap';

export type BuildingType = 'MINE' | 'FACTORY' | 'POWER_PLANT' | 'STORAGE' | 'HABITAT';

export interface BuildingDef {
  type: BuildingType;
  labelDe: string;
  costOre: number;
  costGoods: number;
  energyUse: number;
  energyProduce: number;
  storageBonus: number;
  housing: number;
  /** Grundfläche in Zellen (Breite × Höhe), Anker = Klickzelle oben-links. */
  footprintW: number;
  footprintH: number;
  description: string;
}

export const BUILDING_DEFS: Record<BuildingType, BuildingDef> = {
  MINE: { type: 'MINE', labelDe: 'Mine', costOre: 10, costGoods: 5, energyUse: 2, energyProduce: 0, storageBonus: 0, housing: 0, footprintW: 2, footprintH: 2, description: 'Fördert Erz (2×2). Benötigt Ankerfeld mit Erzreichtum ≥ 40. Ertrag ∝ Reichtum des Ankerfelds.' },
  FACTORY: { type: 'FACTORY', labelDe: 'Fabrik', costOre: 25, costGoods: 10, energyUse: 4, energyProduce: 0, storageBonus: 0, housing: 0, footprintW: 4, footprintH: 4, description: 'Verarbeitet 3 Erz → 2 Güter pro Tag (nur bei Energieüberschuss). Grundfläche 4×4.' },
  POWER_PLANT: { type: 'POWER_PLANT', labelDe: 'Kraftwerk', costOre: 15, costGoods: 15, energyUse: 0, energyProduce: 12, storageBonus: 0, housing: 0, footprintW: 4, footprintH: 4, description: 'Erzeugt 12 Energie pro Tag. Grundfläche 4×4.' },
  STORAGE: { type: 'STORAGE', labelDe: 'Lager', costOre: 8, costGoods: 2, energyUse: 0, energyProduce: 0, storageBonus: 200, housing: 0, footprintW: 4, footprintH: 4, description: '+200 Lagerkapazität für Erz und Güter. Grundfläche 4×4.' },
  HABITAT: { type: 'HABITAT', labelDe: 'Wohnhaus', costOre: 12, costGoods: 8, energyUse: 1, energyProduce: 0, storageBonus: 0, housing: 10, footprintW: 1, footprintH: 1, description: 'Bietet 10 Kolonisten Wohnraum.' },
};

export interface PlacedBuilding {
  id: number;
  type: BuildingType;
  x: number;
  y: number;
}

export interface ColonyState {
  tick: number;
  ore: number;
  goods: number;
  population: number;
  buildings: PlacedBuilding[];
  nextBuildingId: number;
}

export function newColony(): ColonyState {
  return { tick: 0, ore: 120, goods: 60, population: 6, buildings: [], nextBuildingId: 1 };
}

export function storageCapacity(s: ColonyState): number {
  return 100 + s.buildings.reduce((sum, b) => sum + BUILDING_DEFS[b.type].storageBonus, 0);
}

export function housingCapacity(s: ColonyState): number {
  return 6 + s.buildings.reduce((sum, b) => sum + BUILDING_DEFS[b.type].housing, 0);
}

export function energyBalance(s: ColonyState): { produced: number; used: number; net: number } {
  let produced = 0, used = 0;
  for (const b of s.buildings) {
    produced += BUILDING_DEFS[b.type].energyProduce;
    used += BUILDING_DEFS[b.type].energyUse;
  }
  return { produced, used, net: produced - used };
}

export type PlacementError =
  | 'OUT_OF_BOUNDS' | 'OCCUPIED' | 'WATER' | 'INSUFFICIENT_ORE'
  | 'INSUFFICIENT_GOODS' | 'MINE_NEEDS_ORE';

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
  return true;
}

export interface TickReport {
  minedOre: number;
  producedGoods: number;
  populationDelta: number;
  energyNet: number;
}

/** Ein Tag Simulationszeit. Mutiert den Zustand deterministisch. */
export function tickColony(s: ColonyState, local: LocalMap): TickReport {
  s.tick++;
  const cap = storageCapacity(s);
  let mined = 0;
  for (const b of s.buildings) {
    if (b.type !== 'MINE') continue;
    const tile = local.tiles[b.y * local.width + b.x];
    mined += Math.max(1, Math.round(tile.oreRichness / 25));
  }
  s.ore = Math.min(cap, s.ore + mined);

  const { net } = energyBalance(s);
  let produced = 0;
  if (net >= 0) {
    for (const b of s.buildings) {
      if (b.type !== 'FACTORY') continue;
      if (s.ore >= 3) {
        s.ore -= 3;
        s.goods = Math.min(cap, s.goods + 2);
        produced += 2;
      }
    }
  }

  let popDelta = 0;
  const housing = housingCapacity(s);
  if (s.population < housing && s.goods >= 1) {
    s.goods -= 1;
    s.population++;
    popDelta = 1;
  }

  return { minedOre: mined, producedGoods: produced, populationDelta: popDelta, energyNet: net };
}

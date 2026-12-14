/**
 * Fahrzeug-Verkehr (rein Anzeige, deterministisch aus der Zeit):
 * - Lokal: Trucks fahren AUSSCHLIESSLICH auf Straßen-Zellen. Ziel ist die
 *   Straßenkante am Gebäude (eine Zelle, die an die Grundfläche grenzt) —
 *   Fahrzeuge fahren nie durch Gebäude. Routen werden per BFS über das
 *   Straßen-Netz berechnet (producer → alle Verbraucher derselben
 *   Straßen-Komponente) plus manuell angelegte Routen.
 * - Planetar: Shuttles pendeln entlang der Routenbögen (ping-pong).
 * Positionen sind reine Funktionen der Zeit — kein akkumulierter Zustand.
 */
import {
  footprintCells, roadList, manualRoutes,
  type ColonyState, type PlacedBuilding,
} from '../colony/simulation';
import type { LocalMap } from '../local/localMap';
import { topLevelForTile } from './zlevels';
import type { PlanetRoute } from '../planet/planetNetwork';

export type CargoKind = 'ore' | 'goods' | 'food';

export const CARGO_COLORS: Record<CargoKind, string> = {
  ore: '#f59e0b',
  goods: '#38bdf8',
  food: '#4ade80',
};

export interface VehicleTrip {
  fromId: number;
  toId: number;
  kind: CargoKind;
  /** Zellzentren NUR auf Straßen-Zellen (von Quelle nach Ziel). */
  path: Array<{ x: number; y: number }>;
  totalLength: number;
  periodSec: number;
  offset: number;
  manual?: boolean;
}

export interface VehiclePose {
  x: number;
  y: number;
  dirX: number;
  dirY: number;
  loaded: boolean;
}

const SPEED_CELLS_PER_SEC = 5;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

function bfsRoadPath(
  roadSet: Set<string>,
  starts: Array<{ x: number; y: number }>,
  targets: Set<string>,
  w: number, h: number,
): Array<{ x: number; y: number }> | null {
  const key = (x: number, y: number): string => `${x},${y}`;
  const prev = new Map<string, string>();
  const queue: Array<{ x: number; y: number }> = [];
  for (const s of starts) {
    if (prev.has(key(s.x, s.y))) continue;
    prev.set(key(s.x, s.y), '');
    queue.push(s);
    if (targets.has(key(s.x, s.y))) return [{ x: s.x + 0.5, y: s.y + 0.5 }];
  }
  let found: string | null = null;
  while (queue.length && !found) {
    const cur = queue.shift()!;
    for (const [dx, dy] of DIRS) {
      const nx = cur.x + dx, ny = cur.y + dy;
      const k = key(nx, ny);
      if (prev.has(k) || nx < 0 || ny < 0 || nx >= w || ny >= h || !roadSet.has(k)) continue;
      prev.set(k, key(cur.x, cur.y));
      if (targets.has(k)) { found = k; break; }
      queue.push({ x: nx, y: ny });
    }
  }
  if (!found) return null;
  const path: Array<{ x: number; y: number }> = [];
  let k: string | undefined = found;
  while (k) {
    const [x, y] = k.split(',').map(Number);
    path.push({ x: x + 0.5, y: y + 0.5 });
    k = prev.get(k) || undefined;
    if (k === '') break;
  }
  return path.reverse();
}

/** Straßen-Zellen, die an die Grundfläche eines Gebäudes grenzen (Andockpunkte). */
export function dockingCells(
  roadSet: Set<string>, b: PlacedBuilding, w: number, h: number,
): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  const seen = new Set<string>();
  for (const c of footprintCells(b.type, b.x, b.y)) {
    for (const [dx, dy] of DIRS) {
      const nx = c.x + dx, ny = c.y + dy;
      const key = `${nx},${ny}`;
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && roadSet.has(key) && !seen.has(key)) {
        seen.add(key);
        out.push({ x: nx, y: ny });
      }
    }
  }
  return out;
}

/** Gibt es einen Straßenpfad zwischen zwei Gebäuden (über Andockzellen)? */
export function hasRoadPath(colony: ColonyState, local: LocalMap, a: PlacedBuilding, b: PlacedBuilding): boolean {
  const roadSet = new Set(roadList(colony).map((r) => `${r.x},${r.y}`));
  const from = dockingCells(roadSet, a, local.width, local.height);
  const to = new Set(dockingCells(roadSet, b, local.width, local.height).map((c) => `${c.x},${c.y}`));
  if (!from.length || !to.size) return false;
  return bfsRoadPath(roadSet, from, to, local.width, local.height) !== null;
}

function cargoKindForProducer(type: PlacedBuilding['type']): CargoKind {
  if (type === 'MINE') return 'ore';
  if (type === 'HYDROPONICS') return 'food';
  return 'goods';
}

const AUTO_PAIRS: Record<string, string[]> = {
  MINE: ['FACTORY', 'STORAGE', 'LOGISTICS_HUB'],
  FACTORY: ['HABITAT', 'STORAGE', 'LOGISTICS_HUB'],
  HYDROPONICS: ['HABITAT', 'LOGISTICS_HUB'],
};

/**
 * Alle Fahrten: Auto-Paare zu JEDEM Verbraucher im selben Straßen-Netz
 * plus manuell angelegte Routen. Pfade nur über Straßen-Andockzellen.
 */
export function localTrips(colony: ColonyState, local: LocalMap): VehicleTrip[] {
  const roadSet = new Set(roadList(colony).map((r) => `${r.x},${r.y}`));
  if (!roadSet.size) return [];
  const byId = new Map(colony.buildings.map((b) => [b.id, b]));
  const hash01 = (a: number, b: number, salt: number): number => {
    let h = (a * 374761393 + b * 668265263 + salt * 974634 + 1013904223) | 0;
    h = (h ^ (h >>> 13)) | 0;
    h = Math.imul(h, 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const trips: VehicleTrip[] = [];
  const seenPair = new Map<string, VehicleTrip>();
  const addTrip = (from: PlacedBuilding, to: PlacedBuilding, manual: boolean): void => {
    if (from.id === to.id) return;
    const kind = cargoKindForProducer(from.type);
    const pairKey = `${from.id}->${to.id}:${kind}`;
    const existing = seenPair.get(pairKey);
    if (existing) {
      if (manual) existing.manual = true;
      return;
    }
    const starts = dockingCells(roadSet, from, local.width, local.height);
    const targets = new Set(
      dockingCells(roadSet, to, local.width, local.height).map((c) => `${c.x},${c.y}`));
    if (!starts.length || !targets.size) return;
    const path = bfsRoadPath(roadSet, starts, targets, local.width, local.height);
    if (!path || path.length < 1) return;
    const totalLength = path.length - 1;
    const trip: VehicleTrip = {
      fromId: from.id,
      toId: to.id,
      kind,
      path,
      totalLength,
      periodSec: Math.max(4, (Math.max(1, totalLength) * 2) / SPEED_CELLS_PER_SEC),
      offset: hash01(from.id, to.id, kind.length * 131),
      manual,
    };
    seenPair.set(pairKey, trip);
    trips.push(trip);
  };

  // Auto-Fahrten zu allen Verbrauchern (nicht nur dem nächsten).
  for (const prod of colony.buildings) {
    const wants = AUTO_PAIRS[prod.type];
    if (!wants) continue;
    for (const cons of colony.buildings) {
      if (cons.id === prod.id || !wants.includes(cons.type)) continue;
      addTrip(prod, cons, false);
    }
  }
  // Manuell angelegte Routen (beliebige Gebäudepaare).
  for (const route of manualRoutes(colony)) {
    const from = byId.get(route.fromId);
    const to = byId.get(route.toId);
    if (from && to) addTrip(from, to, true);
  }
  return trips;
}

/** Position eines Fahrzeugs zur Zeit t (Ping-Pong hin beladen, zurück leer). */
export function vehiclePose(trip: VehicleTrip, timeSec: number): VehiclePose {
  const cycle = (timeSec / trip.periodSec + trip.offset) % 1;
  const u = cycle < 0.5 ? cycle * 2 : 2 - cycle * 2;
  const loaded = cycle < 0.5;
  if (trip.path.length === 1) {
    return { x: trip.path[0].x, y: trip.path[0].y, dirX: 1, dirY: 0, loaded };
  }
  const dist = u * trip.totalLength;
  const idx = Math.min(trip.path.length - 2, Math.floor(dist));
  const frac = dist - idx;
  const a = trip.path[idx], b = trip.path[idx + 1];
  const px = a.x + (b.x - a.x) * frac;
  const py = a.y + (b.y - a.y) * frac;
  let dx = b.x - a.x, dy = b.y - a.y;
  if (!loaded) { dx = -dx; dy = -dy; }
  const len = Math.hypot(dx, dy) || 1;
  return { x: px, y: py, dirX: dx / len, dirY: dy / len, loaded };
}

/**
 * Sichtbarkeit eines Bodenfahrzeugs: nur auf der Ebene seiner aktuellen
 * Zelle (Bodenfahrzeuge am Boden). Im Nebel (Oberfläche eine Ebene tiefer),
 * im Himmel darüber und unterirdisch ist es NICHT sichtbar — Flug-/Unter-
 * grundfahrzeuge sind eigene, noch nicht implementierte Kategorien.
 */
export function vehicleVisibleOnLevel(pose: VehiclePose, local: LocalMap, viewLevel: number): boolean {
  const cx = Math.floor(pose.x), cy = Math.floor(pose.y);
  if (cx < 0 || cy < 0 || cx >= local.width || cy >= local.height) return false;
  return topLevelForTile(local.tiles[cy * local.width + cx]) === viewLevel;
}

/** Shuttle-Position entlang einer Routen-Bézier (Ping-Pong, deterministischer Offset). */
export function shuttlePose(
  route: PlanetRoute, timeSec: number, seed: number,
): { x: number; y: number; t: number; outbound: boolean } {
  const period = 16 + (seed % 7);
  const cycle = (timeSec / period + (seed % 100) / 100) % 1;
  const outbound = cycle < 0.5;
  const t = outbound ? cycle * 2 : 2 - cycle * 2;
  const pts = route.points;
  const f = t * (pts.length - 1);
  const i = Math.min(pts.length - 2, Math.floor(f));
  const frac = f - i;
  return {
    x: pts[i].x + (pts[i + 1].x - pts[i].x) * frac,
    y: pts[i].y + (pts[i + 1].y - pts[i].y) * frac,
    t,
    outbound,
  };
}

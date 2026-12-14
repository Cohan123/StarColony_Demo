/**
 * Fahrzeug-Verkehr (rein Anzeige, deterministisch aus der Zeit):
 * - Lokal: Trucks fahren auf Straßen zwischen verbundenen Gebäuden
 *   (Mine→Fabrik/Lager, Fabrik→Wohnhaus/Lager, Hydroponik→Wohnhaus).
 *   Pfade per BFS über Straßen + Grundflächen (wie roadComponents).
 * - Planetar: Shuttles pendeln entlang der Routenbögen (ping-pong).
 * Positionen sind reine Funktionen der Zeit — kein akkumulierter Zustand,
 * gleiche Simulation = gleiche Fahrt, bei jedem Frame stabil.
 */
import {
  footprintCells, roadList, roadComponents, type ColonyState,
} from '../colony/simulation';
import type { LocalMap } from '../local/localMap';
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
  /** Zellzentren (Mittelpunkte), von A nach B. */
  path: Array<{ x: number; y: number }>;
  totalLength: number;
  periodSec: number;
  offset: number;
}

export interface VehiclePose {
  x: number;
  y: number;
  dirX: number;
  dirY: number;
  loaded: boolean;
}

const SPEED_CELLS_PER_SEC = 5;

function bfsPath(
  passable: (x: number, y: number) => boolean,
  starts: Array<{ x: number; y: number }>,
  targets: Set<string>,
  w: number, h: number,
): Array<{ x: number; y: number }> | null {
  const key = (x: number, y: number): string => `${x},${y}`;
  const prev = new Map<string, string>();
  const queue: Array<{ x: number; y: number }> = [];
  for (const s of starts) {
    prev.set(key(s.x, s.y), '');
    queue.push(s);
    if (targets.has(key(s.x, s.y))) return [s];
  }
  let found: string | null = null;
  while (queue.length && !found) {
    const cur = queue.shift()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = cur.x + dx, ny = cur.y + dy;
      const k = key(nx, ny);
      if (prev.has(k) || nx < 0 || ny < 0 || nx >= w || ny >= h || !passable(nx, ny)) continue;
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
    path.push({ x, y });
    k = prev.get(k) || undefined;
    if (k === '') break;
  }
  return path.reverse().map((p) => ({ x: p.x + 0.5, y: p.y + 0.5 }));
}

/** Lokale Fahrten aus dem Straßen-Netz ableiten (Produzent → Verbraucher). */
export function localTrips(colony: ColonyState, local: LocalMap): VehicleTrip[] {
  const { connected, componentOf } = roadComponents(colony);
  const roadSet = new Set(roadList(colony).map((r) => `${r.x},${r.y}`));
  const passable = (x: number, y: number): boolean => {
    if (roadSet.has(`${x},${y}`)) return true;
    return colony.buildings.some((b) => footprintCells(b.type, b.x, b.y).some((c) => c.x === x && c.y === y));
  };
  const pairs: Array<{ from: string[]; to: string[]; kind: CargoKind }> = [
    { from: ['MINE'], to: ['FACTORY'], kind: 'ore' },
    { from: ['MINE'], to: ['STORAGE'], kind: 'ore' },
    { from: ['FACTORY'], to: ['HABITAT'], kind: 'goods' },
    { from: ['FACTORY'], to: ['STORAGE'], kind: 'goods' },
    { from: ['HYDROPONICS'], to: ['HABITAT'], kind: 'food' },
  ];
  const trips: VehicleTrip[] = [];
  const hash01 = (a: number, b: number, salt: number): number => {
    let h = (a * 374761393 + b * 668265263 + salt * 974634 + 1013904223) | 0;
    h = (h ^ (h >>> 13)) | 0;
    h = Math.imul(h, 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  for (const { from, to, kind } of pairs) {
    for (const prod of colony.buildings) {
      if (!from.includes(prod.type) || !connected.has(prod.id)) continue;
      // nächsten Verbraucher in derselben Komponente wählen
      const consumers = colony.buildings.filter((b) =>
        to.includes(b.type) && connected.has(b.id)
        && componentOf.get(b.id) === componentOf.get(prod.id));
      if (!consumers.length) continue;
      consumers.sort((a, b) => (a.x + a.y) - (b.x + b.y));
      const target = consumers[0];
      const targetKeys = new Set(
        footprintCells(target.type, target.x, target.y).map((c) => `${c.x},${c.y}`));
      const path = bfsPath(passable, footprintCells(prod.type, prod.x, prod.y), targetKeys, local.width, local.height);
      if (!path || path.length < 2) continue;
      const totalLength = path.length - 1;
      trips.push({
        fromId: prod.id,
        toId: target.id,
        kind,
        path,
        totalLength,
        periodSec: Math.max(4, (totalLength * 2) / SPEED_CELLS_PER_SEC),
        offset: hash01(prod.id, target.id, kind.length * 131),
      });
    }
  }
  return trips;
}

/** Position eines Fahrzeugs zur Zeit t (Ping-Pong hin beladen, zurück leer). */
export function vehiclePose(trip: VehicleTrip, timeSec: number): VehiclePose {
  const cycle = (timeSec / trip.periodSec + trip.offset) % 1;
  const u = cycle < 0.5 ? cycle * 2 : 2 - cycle * 2; // 0..1..0
  const loaded = cycle < 0.5;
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

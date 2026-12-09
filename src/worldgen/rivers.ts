/**
 * Fluss- und Seebildung.
 *
 * REA-Lücke #2: Der echte DF-Algorithmus (Flussrouting + Erosion über
 * `EROSION_CYCLE_COUNT` Zyklen) ist nicht extrahiert. Belegt sind nur:
 * Phase „Running rivers…" / „Forming lakes and minerals…", `RIVER_MINS`
 * (Flussanzahl min:max) und der Hilfetext, dass Flussquellen genügend
 * Mountain-Squares voraussetzen ("allow as many mountain squares as you
 * are requiring river start points").
 *
 * Provisorisch (dokumentiert): Quellen auf hohen Land-Tiles, steilster
 * Abstieg (8-Nachbarschaft), Senken werden Seen, Mündung bei Ozean.
 */
import { Rng } from '../core/rng';
import { BIOME_THRESHOLDS } from './biomes';
import type { FieldMaps } from './fields';

export interface RiverResult {
  river: Uint8Array;
  lake: Uint8Array;
  riverCount: number;
  lakeCount: number;
}

export function formRiversAndLakes(
  fields: FieldMaps,
  riverMins: [number, number],
  rng: Rng,
): RiverResult {
  const { width: w, height: h, elevation } = fields;
  const river = new Uint8Array(w * h);
  const lake = new Uint8Array(w * h);
  const isOcean = (i: number) => elevation[i] <= BIOME_THRESHOLDS.oceanBelowOrEqual;
  const isLand = (i: number) => !isOcean(i);

  const target = rng.nextInt(riverMins[0], Math.max(riverMins[0], riverMins[1]));

  // Quellenkandidaten: Land-Tiles nach Höhe absteigend, deterministisch gemischt bei Gleichstand.
  const candidates: number[] = [];
  for (let i = 0; i < w * h; i++) if (isLand(i)) candidates.push(i);
  candidates.sort((a, b) => elevation[b] - elevation[a] || a - b);

  let placed = 0;
  const usedSource = new Set<number>();
  for (const src of candidates) {
    if (placed >= target) break;
    if (usedSource.has(src) || river[src]) continue;
    // Quellen bevorzugt im Hochland (DF-Hilfetext); Fallback: jedes Land-Tile.
    const path = traceDownhill(src, fields);
    if (path.length < 3) continue;
    for (const idx of path) {
      if (isLand(idx)) river[idx] = 1;
    }
    usedSource.add(src);
    placed++;
  }

  // Senken ohne Abfluss (und kein Fluss) werden Seen.
  let lakeCount = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (!isLand(idx) || river[idx]) continue;
      if (lowestNeighbour(idx, fields) === -1) {
        lake[idx] = 1;
        lakeCount++;
      }
    }
  }

  return { river, lake, riverCount: countComponents(river, w, h), lakeCount };
}

function lowestNeighbour(idx: number, fields: FieldMaps): number {
  const { width: w, height: h, elevation } = fields;
  const x = idx % w, y = Math.floor(idx / w);
  let best = -1, bestElev = elevation[idx];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const n = ny * w + nx;
      if (elevation[n] < bestElev) { bestElev = elevation[n]; best = n; }
    }
  }
  return best;
}

function traceDownhill(start: number, fields: FieldMaps): number[] {
  const path: number[] = [start];
  const seen = new Set<number>([start]);
  let cur = start;
  const maxSteps = fields.width * fields.height;
  for (let s = 0; s < maxSteps; s++) {
    const next = lowestNeighbour(cur, fields);
    if (next === -1 || seen.has(next)) break;
    path.push(next);
    seen.add(next);
    cur = next;
    if (fields.elevation[cur] <= BIOME_THRESHOLDS.oceanBelowOrEqual) break;
  }
  return path;
}

/** Zählt zusammenhängende Fluss-Systeme (4-Nachbarschaft). */
export function countRiverComponents(grid: Uint8Array, w: number, h: number): number {
  return countComponents(grid, w, h);
}

function countComponents(grid: Uint8Array, w: number, h: number): number {
  const visited = new Uint8Array(w * h);
  let components = 0;
  const stack: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (!grid[i] || visited[i]) continue;
    components++;
    stack.push(i);
    visited[i] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      const x = c % w, y = Math.floor(c / w);
      const nb = [x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1, y > 0 ? c - w : -1, y < h - 1 ? c + w : -1];
      for (const n of nb) {
        if (n >= 0 && grid[n] && !visited[n]) { visited[n] = 1; stack.push(n); }
      }
    }
  }
  return components;
}

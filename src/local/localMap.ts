/**
 * Lokale Karte aus einem Welt-Tile (Embark-Aequivalent).
 *
 * Konsistenzgarantie zur übergeordneten Weltkarte:
 * - Felder werden per bilineare Interpolation aus den Welt-Feldern um das
 *   Ziel-Tile abgetastet (kein eigenes Zufalls-Weltmodell pro Zelle).
 * - Gestein/Flux/Aquifer werden 1:1 vom Eltern-Tile übernommen.
 * - Erzreichtum = Elternwert ± deterministischer Zell-Jitter (gebunden).
 * - Wasser folgt dem Eltern-Tile UND seinen Nachbarn (ein Landeplatz „am
 *   Wasser“ sieht es auch lokal): Fluss als Mäander quer durchs Tile bzw.
 *   Durchfluss von/zu Fluss-Nachbarn; See über ein relatives See-Level
 *   (Eltern-Elevation + Anteil zum Nachbar-Mittel — eine absolute Schwelle
 *   `elev <= parentElev` träfe nie, weil interpolierte Werte am See-Minimum
 *   immer darüber liegen); Ozean über Höhen-Schwelle plus Uferstreifen, wenn
 *   ein Nachbar-Tile Ozean ist.
 * REA-Lücke #7: DFs exakte lokale Expansion (48x48 pro Welt-Tile, Z-Ebenen
 * aus LEVELS_*) ist nicht extrahiert; dieses Modul ist die dokumentiert
 * provisorische Entsprechung mit derselben Datenbindung.
 */
import { Rng } from '../core/rng';
import { clamp, lerp, roundClamp } from '../core/util';
import { classifyBiome, BIOME_THRESHOLDS, type Biome } from '../worldgen/biomes';
import type { GeneratedWorld } from '../worldgen/generator';

export type LocalWater = 'NONE' | 'RIVER' | 'LAKE' | 'OCEAN';

export interface LocalTile {
  x: number;
  y: number;
  elevation: number;
  rainfall: number;
  temperature: number;
  drainage: number;
  volcanism: number;
  savagery: number;
  biome: Biome;
  water: LocalWater;
  rockName: string;
  flux: boolean;
  aquifer: boolean;
  oreRichness: number;
}

export interface LocalMap {
  width: number;
  height: number;
  parentTileIndex: number;
  parentTileX: number;
  parentTileY: number;
  parentBiome: Biome;
  tiles: LocalTile[];
}

export function tileIndexAt(world: GeneratedWorld, x: number, y: number): number {
  return y * world.fields.width + x;
}

function sampleField(field: Int32Array, w: number, h: number, fx: number, fy: number): number {
  const x0 = clamp(Math.floor(fx), 0, w - 1);
  const y0 = clamp(Math.floor(fy), 0, h - 1);
  const x1 = clamp(x0 + 1, 0, w - 1);
  const y1 = clamp(y0 + 1, 0, h - 1);
  const tx = clamp(fx - x0, 0, 1);
  const ty = clamp(fy - y0, 0, 1);
  const top = lerp(field[y0 * w + x0], field[y0 * w + x1], tx);
  const bot = lerp(field[y1 * w + x0], field[y1 * w + x1], tx);
  return lerp(top, bot, ty);
}

export function expandLandingTile(
  world: GeneratedWorld,
  tileIndex: number,
  size = 48,
): LocalMap {
  const { width: w, height: h, elevation, rainfall, temperature, drainage, volcanism, savagery } = world.fields;
  const parentX = tileIndex % w;
  const parentY = Math.floor(tileIndex / w);
  const parent = world.geology[tileIndex];
  const parentBiome = world.biomes[tileIndex];
  const parentElev = elevation[tileIndex];
  const rng = new Rng(world.seeds.world ^ tileIndex * 2654435761);

  // --- Wasser-Kontext aus Eltern-Tile + Nachbarschaft (8er-Nachbarschaft) ---
  const DIRS8 = [
    [-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1],
  ] as const;
  const inBounds = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < w && y < h;
  const neighborIdx = (dx: number, dy: number): number =>
    inBounds(parentX + dx, parentY + dy) ? (parentY + dy) * w + (parentX + dx) : -1;
  const elevAt = (x: number, y: number): number =>
    elevation[clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1)];

  // See-Level des Eltern-Tiles: relativ zum Nachbar-Mittel. Plus Radius um
  // die Tile-Mitte — das Höhenfeld ist im Tile fast flach, ein reines
  // Höhen-Level würde sonst fast die ganze Karte fluten statt einen See.
  let lakeLevel = -Infinity;
  let parentLake: { cx: number; cy: number; r: number } | null = null;
  if (world.lake[tileIndex]) {
    const mean4 = (
      elevAt(parentX - 1, parentY) + elevAt(parentX + 1, parentY)
      + elevAt(parentX, parentY - 1) + elevAt(parentX, parentY + 1)
    ) / 4;
    lakeLevel = parentElev + Math.max(2, 0.35 * Math.abs(mean4 - parentElev));
    parentLake = {
      cx: (size - 1) / 2 + rng.nextInt(-4, 4),
      cy: (size - 1) / 2 + rng.nextInt(-4, 4),
      r: rng.nextInt(9, 13),
    };
  }
  // See-Nachbarn: Ufer-Ellipse zur See-Seite hin (Level mindestens Eltern-
  // Elevation, sonst verfehlt die Interpolation die Eck-/Randzellen um <1).
  const lakeStrips: Array<{ dx: number; dy: number; level: number; cx: number; cy: number; r: number }> = [];
  for (const [dx, dy] of DIRS8) {
    const ni = neighborIdx(dx, dy);
    if (ni < 0 || !world.lake[ni]) continue;
    const srcElev = elevation[ni];
    const level = Math.max(parentElev + 1, parentElev > srcElev ? srcElev + 0.85 * (parentElev - srcElev) : srcElev + 2);
    lakeStrips.push({
      dx, dy, level,
      cx: size / 2 + dx * (size / 2),
      cy: size / 2 + dy * (size / 2),
      r: 12,
    });
  }
  const inStrip = (dx: number, dy: number, x: number, y: number): boolean => {
    const u = (x + 0.5) / size - 0.5;
    const v = (y + 0.5) / size - 0.5;
    return (dx * u + dy * v) / (Math.abs(dx) + Math.abs(dy)) >= 0.18;
  };

  // Ozean-Uferstreifen: Ozean-Nachbarn ziehen Wasser in den Randbereich.
  const oceanDirs: ReadonlyArray<readonly [number, number]> = parentBiome === 'OCEAN'
    ? []
    : DIRS8.filter(([dx, dy]) => {
        const ni = neighborIdx(dx, dy);
        return ni >= 0 && world.biomes[ni] === 'OCEAN';
      });
  const oceanStripLevel = 20 + 0.75 * Math.max(0, parentElev - 20);

  // Fluss-Zellen: Eltern-Fluss -> Mäander quer durchs Tile (Ausrichtung nach
  // Fluss-Nachbarn, sonst vertikal wie bisher). Nur Nachbar-Flüsse ->
  // Durchfluss/Biegung von Kante zu Kante entlang der Nachbarrichtungen.
  const riverCells = new Set<number>();
  const hasRiverDir = (dx: number, dy: number): boolean => {
    const ni = neighborIdx(dx, dy);
    return ni >= 0 && !!world.river[ni];
  };
  const rasterizeRiver = (x0: number, y0: number, x1: number, y1: number): void => {
    const steps = Math.max(2, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
    const px = -(y1 - y0), py = x1 - x0;
    const plen = Math.hypot(px, py) || 1;
    let wander = 0;
    for (let s = 0; s <= steps; s++) {
      wander = clamp(wander + rng.nextInt(-1, 1), -4, 4);
      const t = s / steps;
      const cx = x0 + (x1 - x0) * t + (px / plen) * wander;
      const cy = y0 + (y1 - y0) * t + (py / plen) * wander;
      // Randpunkte (47.5) runden auf 48 — auf die Randzelle klemmen statt verwerfen.
      const ix = clamp(Math.round(cx), 0, size - 1), iy = clamp(Math.round(cy), 0, size - 1);
      riverCells.add(iy * size + ix);
    }
  };
  const edgePoint = (dx: number, dy: number): [number, number] => {
    const mid = (size - 1) / 2 + rng.nextInt(-6, 6);
    if (dx === 1) return [size - 0.5, clamp(mid + dy * size * 0.38, 0, size - 1)];
    if (dx === -1) return [-0.5, clamp(mid - dy * size * 0.38, 0, size - 1)];
    if (dy === 1) return [clamp(mid + dx * size * 0.38, 0, size - 1), size - 0.5];
    return [clamp(mid - dx * size * 0.38, 0, size - 1), -0.5];
  };
  const riverDirs = DIRS8.filter(([dx, dy]) => hasRiverDir(dx, dy));
  if (world.river[tileIndex]) {
    const horizontal = riverDirs.some(([dx, dy]) => dx !== 0 && dy === 0)
      && !riverDirs.some(([dx, dy]) => dy !== 0 && dx === 0);
    if (horizontal) {
      const my = (size - 1) / 2 + rng.nextInt(-6, 6);
      rasterizeRiver(-0.5, my, size - 0.5, my + rng.nextInt(-4, 4));
    } else {
      // Bisheriger Verlauf: eine Zelle pro Zeile, deterministisch wandernd.
      let col = rng.nextBelow(size);
      for (let y = 0; y < size; y++) {
        riverCells.add(y * size + col);
        col = clamp(col + rng.nextInt(-1, 1), 0, size - 1);
      }
    }
  } else if (riverDirs.length) {
    const [d0] = riverDirs;
    const opposite = riverDirs.find(([dx, dy]) => dx === -d0[0] && dy === -d0[1]);
    const endDir = opposite ?? (riverDirs.length > 1 ? riverDirs[1] : [-d0[0], -d0[1]] as const);
    const [x0, y0] = edgePoint(d0[0], d0[1]);
    const [x1, y1] = edgePoint(endDir[0], endDir[1]);
    rasterizeRiver(x0, y0, x1, y1);
  }

  const tiles: LocalTile[] = new Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Lokale Zelle -> Weltkoordinate im Eltern-Tile (Zentrum ±0,5 Tiles).
      const fx = parentX - 0.5 + ((x + 0.5) / size);
      const fy = parentY - 0.5 + ((y + 0.5) / size);
      const elev = sampleField(elevation, w, h, fx, fy);
      const rain = sampleField(rainfall, w, h, fx, fy);
      const temp = sampleField(temperature, w, h, fx, fy);
      const drain = sampleField(drainage, w, h, fx, fy);
      const volc = sampleField(volcanism, w, h, fx, fy);
      const sav = sampleField(savagery, w, h, fx, fy);

      let water: LocalWater = 'NONE';
      const inOceanStrip = elev <= oceanStripLevel && oceanDirs.some(([dx, dy]) => inStrip(dx, dy, x, y));
      const inParentLake = parentLake !== null && elev <= lakeLevel
        && (x - parentLake.cx) ** 2 + (y - parentLake.cy) ** 2 <= parentLake.r * parentLake.r;
      const inLakeStrip = lakeStrips.some((s) => elev <= s.level && inStrip(s.dx, s.dy, x, y)
        && (x - s.cx) ** 2 + (y - s.cy) ** 2 <= s.r * s.r);
      if (parentBiome === 'OCEAN' || elev <= BIOME_THRESHOLDS.oceanBelowOrEqual || inOceanStrip) {
        water = 'OCEAN';
      } else if (inParentLake || inLakeStrip) {
        water = 'LAKE';
      } else if (riverCells.has(y * size + x)) {
        water = 'RIVER';
      }

      const biome = water === 'OCEAN' ? 'OCEAN' : classifyBiome({
        elevation: elev, rainfall: rain, temperature: temp,
        drainage: drain, volcanism: volc, savagery: sav,
      });

      tiles[y * size + x] = {
        x, y,
        elevation: Math.round(elev),
        rainfall: Math.round(rain),
        temperature: Math.round(temp),
        drainage: Math.round(drain),
        volcanism: Math.round(volc),
        savagery: Math.round(sav),
        biome,
        water,
        rockName: parent.rockName,
        flux: parent.flux,
        aquifer: parent.aquifer,
        oreRichness: roundClamp(parent.oreRichness + rng.nextInt(-18, 18), 0, 100),
      };
    }
  }

  return {
    width: size, height: size,
    parentTileIndex: tileIndex,
    parentTileX: parentX, parentTileY: parentY,
    parentBiome,
    tiles,
  };
}

/** DF-Embark-Analogie: Eignung eines Welt-Tiles als Landeplatz (0..100). */
export function landingSuitability(world: GeneratedWorld, tileIndex: number): number {
  const biome = world.biomes[tileIndex];
  if (biome === 'OCEAN' || biome === 'GLACIER') return 0;
  const f = world.fields;
  const temp = f.temperature[tileIndex];
  const tempScore = clamp(100 - Math.abs(temp - 50) * 2.2, 0, 100);
  const slopeScore = clamp(100 - Math.abs(f.elevation[tileIndex] - 150) * 0.35, 0, 100);
  const waterScore = world.river[tileIndex] || world.lake[tileIndex] ? 100 : f.rainfall[tileIndex] >= 40 ? 70 : 40;
  const oreScore = world.geology[tileIndex].oreRichness;
  return Math.round(tempScore * 0.3 + slopeScore * 0.3 + waterScore * 0.2 + oreScore * 0.2);
}

/**
 * Lokale Karte aus einem Welt-Tile (Embark-Aequivalent).
 *
 * Konsistenzgarantie zur übergeordneten Weltkarte:
 * - Felder werden per bilineare Interpolation aus den Welt-Feldern um das
 *   Ziel-Tile abgetastet (kein eigenes Zufalls-Weltmodell pro Zelle).
 * - Gestein/Flux/Aquifer werden 1:1 vom Eltern-Tile übernommen.
 * - Erzreichtum = Elternwert ± deterministischer Zell-Jitter (gebunden).
 * - Fluss/See/Ozean folgt dem Eltern-Tile (Fluss: Mäanderlinie quer durchs
 *   Tile; See/Ozean: Höhen-Schwelle relativ zum Eltern-Tile).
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

  // Fluss-Mäander (provisorisch): eine Zelle pro Zeile, deterministisch wandernd.
  const riverColByRow: number[] = [];
  if (world.river[tileIndex]) {
    let col = rng.nextBelow(size);
    for (let y = 0; y < size; y++) {
      riverColByRow[y] = col;
      col = clamp(col + rng.nextInt(-1, 1), 0, size - 1);
    }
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
      if (parentBiome === 'OCEAN' || elev <= BIOME_THRESHOLDS.oceanBelowOrEqual) {
        water = 'OCEAN';
      } else if (world.lake[tileIndex] && elev <= parentElev) {
        water = 'LAKE';
      } else if (world.river[tileIndex] && riverColByRow[y] === x) {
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

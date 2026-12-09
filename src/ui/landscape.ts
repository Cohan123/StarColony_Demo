/**
 * Landschafts-Ableitung für die Kolonieansicht.
 *
 * Die lokale Karte entsteht aus dem gewählten Landeplatz (Eltern-Tile): Ihre
 * Zellenfelder (Elevation/Regen/Temperatur/Drainage/Vulkanismus/Erz) sind
 * bilineare Abtastungen der Weltfelder um genau dieses Tile (`localMap.ts`).
 * Die Landschaftsdarstellung nutzt dieselben Felder pro Zelle weiter:
 * Vegetationsdichte aus Regen/Drainage/Temperatur, Fels aus Elevation und
 * Vulkanismus, Kristalle aus Erzreichtum, Schilf an Wasserkanten im Sumpf.
 * So bleibt die sichtbare Landschaft konsistent zum Landeplatz und zur
 * Weltkarte — sie erfindet kein eigenes Zufallsmodell pro Zelle.
 *
 * Dieses Modul ist reine Logik (kein Canvas); das Zeichnen macht colonyView.
 */
import type { LocalMap, LocalTile } from '../local/localMap';
import type { Biome } from '../worldgen/biomes';
import { BIOME_LABELS_DE } from '../worldgen/biomes';

export type DecorKind =
  | 'pine' | 'oak' | 'bush' | 'rock' | 'crystal' | 'cactus' | 'reed' | 'tuft' | 'snowdrift';

/** Deterministischer Hash -> [0,1). Gleicher (seed,x,y,salt) = gleicher Wert, überall. */
export function hash01(seed: number, x: number, y: number, salt = 0): number {
  let h = (seed | 0) * 2654435761 | 0;
  h ^= (x * 374761393) | 0;
  h ^= (y * 668265263) | 0;
  h ^= (salt * 2246822519) | 0;
  // >>> (logisch!), nicht >>: sonst bleibt das Top-Bit immer 0 und der
  // Hash liefert nur [0, 0.5) — Deko-Wahrscheinlichkeiten wären doppelt so hoch.
  h = (h ^ (h >>> 13)) | 0;
  h = Math.imul(h, 1274126177);
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Welche Deko eine Zelle trägt — aus ihren Feldern (die vom Landeplatz stammen)
 * und einem Hash-Zufallswert `rand` ∈ [0,1). Wasserzellen selbst tragen keine
 * Land-Deko; `hasWaterNeighbor` markiert Uferzellen (für Schilf).
 */
export function decorForCell(tile: LocalTile, rand: number, hasWaterNeighbor: boolean): DecorKind | null {
  if (tile.water !== 'NONE') return null;

  // Erz-Kristalle: reiche Adern sichtbar machen (steht über allem anderen).
  if (tile.oreRichness >= 75 && rand < 0.55) return 'crystal';
  if (tile.oreRichness >= 55 && tile.volcanism >= 50 && rand < 0.3) return 'crystal';

  // Schilf an sumpfigen/stauen Ufern.
  if (hasWaterNeighbor && (tile.biome === 'SWAMP' || tile.drainage <= 33) && rand < 0.3) return 'reed';

  const rain = tile.rainfall / 100;      // 0..1
  const cold = tile.temperature < 42;    // Nadelwald statt Laubwald

  switch (tile.biome) {
    case 'FOREST': {
      const trees = clamp01(0.3 + rain * 0.55);
      if (rand < trees) return cold ? 'pine' : 'oak';
      if (rand < trees + 0.15) return 'bush';
      if (rand < trees + 0.3) return 'tuft';
      return null;
    }
    case 'SWAMP': {
      if (rand < 0.32) return 'oak';       // Sumpf-Eiche
      if (rand < 0.5) return 'reed';
      if (rand < 0.62) return 'bush';
      if (rand < 0.8) return 'tuft';
      return null;
    }
    case 'GRASSLAND': {
      if (tile.rainfall > 58 && rand < 0.16) return 'oak';
      if (rand < 0.3) return 'bush';
      if (rand < 0.62) return 'tuft';
      return null;
    }
    case 'DESERT': {
      if (rand < clamp01(0.28 - rain * 0.2)) return 'cactus';
      if (rand < 0.36) return 'rock';
      if (rand < 0.44) return 'bush';
      return null;
    }
    case 'HILLS': {
      if (tile.rainfall > 50 && rand < 0.14) return cold ? 'pine' : 'oak';
      if (rand < 0.14 + clamp01((tile.elevation - 220) / 400)) return 'rock';
      if (rand < 0.34) return 'bush';
      if (rand < 0.52) return 'tuft';
      return null;
    }
    case 'MOUNTAINS': {
      if (rand < 0.42) return 'rock';
      if (tile.temperature < 52 && rand < 0.52) return 'snowdrift';
      if (tile.elevation < 330 && rand < 0.62) return 'pine';
      return null;
    }
    case 'GLACIER': {
      if (rand < 0.4) return 'snowdrift';
      if (rand < 0.48) return 'rock';
      return null;
    }
    case 'TUNDRA': {
      if (rand < 0.28) return 'snowdrift';
      if (rand < 0.4) return 'bush';
      if (tile.temperature >= 38 && rand < 0.48) return 'pine';
      return null;
    }
    case 'OCEAN':
      return null;
  }
}

/** Höhenrelief-Schattierung aus dem Elevationsgradienten (NW-Licht). [-1,1] */
export function hillshade(local: LocalMap, x: number, y: number): number {
  const at = (cx: number, cy: number): number => {
    const nx = Math.min(local.width - 1, Math.max(0, cx));
    const ny = Math.min(local.height - 1, Math.max(0, cy));
    return local.tiles[ny * local.width + nx].elevation;
  };
  const dx = at(x + 1, y) - at(x - 1, y);
  const dy = at(x, y + 1) - at(x, y - 1);
  // Hang nach NW (dx<0, dy<0) wird hell, Hang nach SO dunkel.
  const v = (-dx - dy) / 240;
  return v < -1 ? -1 : v > 1 ? 1 : v;
}

export interface LandscapeProfile {
  parentBiome: Biome;
  parentBiomeLabelDe: string;
  elevationMin: number;
  elevationMax: number;
  meanRainfall: number;
  meanTemperature: number;
  meanElevation: number;
  hasRiver: boolean;
  hasLake: boolean;
  hasOcean: boolean;
  /** Häufigstes Biom der lokalen Zellen (ohne Wasserzellen). */
  dominantBiome: Biome;
  dominantBiomeLabelDe: string;
  /** Vulkanisch geprägte Landschaft (mittlerer Vulkanismus hoch). */
  volcanic: boolean;
}

/** Was den Landeplatz landschaftlich auszeichnet — für Panel und Deko-Kontext. */
export function landscapeProfile(local: LocalMap): LandscapeProfile {
  let eMin = Infinity, eMax = -Infinity, rain = 0, temp = 0, volc = 0;
  let hasRiver = false, hasLake = false, hasOcean = false;
  const counts = new Map<Biome, number>();
  for (const t of local.tiles) {
    eMin = Math.min(eMin, t.elevation);
    eMax = Math.max(eMax, t.elevation);
    rain += t.rainfall; temp += t.temperature; volc += t.volcanism;
    if (t.water === 'RIVER') hasRiver = true;
    else if (t.water === 'LAKE') hasLake = true;
    else if (t.water === 'OCEAN') hasOcean = true;
    if (t.water === 'NONE') counts.set(t.biome, (counts.get(t.biome) ?? 0) + 1);
  }
  const n = local.tiles.length;
  let dominant: Biome = local.parentBiome;
  let bestCount = -1;
  for (const [b, c] of counts) {
    if (c > bestCount) { bestCount = c; dominant = b; }
  }
  return {
    parentBiome: local.parentBiome,
    parentBiomeLabelDe: BIOME_LABELS_DE[local.parentBiome],
    elevationMin: eMin === Infinity ? 0 : eMin,
    elevationMax: eMax === -Infinity ? 0 : eMax,
    meanRainfall: Math.round(rain / n),
    meanTemperature: Math.round(temp / n),
    meanElevation: Math.round((eMin + eMax) / 2),
    hasRiver, hasLake, hasOcean,
    dominantBiome: dominant,
    dominantBiomeLabelDe: BIOME_LABELS_DE[dominant],
    volcanic: volc / n >= 55,
  };
}

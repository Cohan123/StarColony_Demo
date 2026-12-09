/**
 * Rejection-System — 1:1 die 24 Fehlgründe aus DF 53.16 (String-Enum im
 * Binary, Cold-Block ab 0x1deb820). Die Reihenfolge der Prüfung folgt der
 * Enum-Reihenfolge im Binary.
 *
 * Höhenbänder exakt belegt (0–99 / 100–299 / 300–400). Bandaufteilung der
 * 0–100-Felder in Drittel ist provisorisch (REA-Lücke #3) — DFs exakte
 * Cutoffs sind nicht extrahiert.
 */
import type { BiomeName, WorldGenParams } from './params';
import { BIOME_NAMES } from './params';

export type RejectionReason =
  | 'LACK OF PEAKS'
  | 'MEDIUM ELEVATION REJECTION'
  | 'LOW ELEVATION REJECTION'
  | 'HIGH ELEVATION REJECTION'
  | 'LACK OF EDGE OCEANS'
  | 'RAINFALL REJECTION'
  | 'DRAINAGE REJECTION'
  | 'SAVAGERY REJECTION'
  | 'VOLCANISM REJECTION'
  | 'LACK OF VOLCANOS'
  | 'SWAMP REJECTION'
  | 'DESERT REJECTION'
  | 'FOREST REJECTION'
  | 'MOUNTAIN REJECTION'
  | 'OCEAN REJECTION'
  | 'GLACIER REJECTION'
  | 'TUNDRA REJECTION'
  | 'GRASSLAND REJECTION'
  | 'HILLS REJECTION'
  | 'LACK OF RIVERS'
  | 'TOO MANY REGIONS'
  | 'LACK OF MOUNTAIN CAVES'
  | 'LACK OF LOW-LYING CAVES'
  | 'NO CIVILIZATIONS AVAILABLE';

export const REJECTION_REASONS: RejectionReason[] = [
  'LACK OF PEAKS',
  'MEDIUM ELEVATION REJECTION',
  'LOW ELEVATION REJECTION',
  'HIGH ELEVATION REJECTION',
  'LACK OF EDGE OCEANS',
  'RAINFALL REJECTION',
  'DRAINAGE REJECTION',
  'SAVAGERY REJECTION',
  'VOLCANISM REJECTION',
  'LACK OF VOLCANOS',
  'SWAMP REJECTION',
  'DESERT REJECTION',
  'FOREST REJECTION',
  'MOUNTAIN REJECTION',
  'OCEAN REJECTION',
  'GLACIER REJECTION',
  'TUNDRA REJECTION',
  'GRASSLAND REJECTION',
  'HILLS REJECTION',
  'LACK OF RIVERS',
  'TOO MANY REGIONS',
  'LACK OF MOUNTAIN CAVES',
  'LACK OF LOW-LYING CAVES',
  'NO CIVILIZATIONS AVAILABLE',
];

export interface WorldStats {
  elevationBands: [number, number, number]; // low 0-99, mid 100-299, high 300-400
  rainBands: [number, number, number];
  drainageBands: [number, number, number];
  savageryBands: [number, number, number];
  volcanismBands: [number, number, number];
  biomeTiles: Record<BiomeName, number>;
  biomeRegions: Record<BiomeName, number>;
  peaks: number;
  volcanoes: number;
  partialOceanEdges: number;
  completeOceanEdges: number;
  riverCount: number;
  subregionCount: number;
  mountainCaves: number;
  otherCaves: number;
  hasPlayableCivilizationSite: boolean;
}

function thirds(value: number, min: number, max: number): 0 | 1 | 2 {
  const range = max - min;
  if (range <= 0) return 1;
  const t = (value - min) / range;
  return t < 1 / 3 ? 0 : t < 2 / 3 ? 1 : 2;
}

const BIOME_REASON: Record<BiomeName, RejectionReason> = {
  SWAMP: 'SWAMP REJECTION',
  DESERT: 'DESERT REJECTION',
  FOREST: 'FOREST REJECTION',
  MOUNTAINS: 'MOUNTAIN REJECTION',
  OCEAN: 'OCEAN REJECTION',
  GLACIER: 'GLACIER REJECTION',
  TUNDRA: 'TUNDRA REJECTION',
  GRASSLAND: 'GRASSLAND REJECTION',
  HILLS: 'HILLS REJECTION',
};

/** Liefert den ersten Ablehnungsgrund in DF-Enum-Reihenfolge oder null. */
export function checkRejection(stats: WorldStats, p: WorldGenParams): RejectionReason | null {
  if (stats.peaks < p.peakNumberMin) return 'LACK OF PEAKS';
  if (stats.elevationBands[1] < p.elevationRanges[1]) return 'MEDIUM ELEVATION REJECTION';
  if (stats.elevationBands[0] < p.elevationRanges[0]) return 'LOW ELEVATION REJECTION';
  if (stats.elevationBands[2] < p.elevationRanges[2]) return 'HIGH ELEVATION REJECTION';
  if (stats.partialOceanEdges < p.partialOceanEdgeMin || stats.completeOceanEdges < p.completeOceanEdgeMin) {
    return 'LACK OF EDGE OCEANS';
  }
  if (stats.rainBands.some((v, i) => v < p.rainRanges[i])) return 'RAINFALL REJECTION';
  if (stats.drainageBands.some((v, i) => v < p.drainageRanges[i])) return 'DRAINAGE REJECTION';
  if (stats.savageryBands.some((v, i) => v < p.savageryRanges[i])) return 'SAVAGERY REJECTION';
  if (stats.volcanismBands.some((v, i) => v < p.volcanismRanges[i])) return 'VOLCANISM REJECTION';
  if (stats.volcanoes < p.volcanoMin) return 'LACK OF VOLCANOS';
  for (const biome of BIOME_NAMES) {
    const [minTiles] = p.regionCounts[biome];
    if (minTiles > 0 && stats.biomeTiles[biome] < minTiles) return BIOME_REASON[biome];
  }
  if (stats.riverCount < p.riverMins[0]) return 'LACK OF RIVERS';
  if (stats.subregionCount > p.subregionMax) return 'TOO MANY REGIONS';
  if (stats.mountainCaves < p.mountainCaveMin) return 'LACK OF MOUNTAIN CAVES';
  if (stats.otherCaves < p.nonMountainCaveMin) return 'LACK OF LOW-LYING CAVES';
  if (p.playableCivilizationRequired && !stats.hasPlayableCivilizationSite) {
    return 'NO CIVILIZATIONS AVAILABLE';
  }
  return null;
}

export function bandIndexForField(field: 'rain' | 'drainage' | 'savagery' | 'volcanism', value: number, p: WorldGenParams): number {
  const ranges = { rain: p.rainfall, drainage: p.drainage, savagery: p.savagery, volcanism: p.volcanism } as const;
  const [min, max] = ranges[field];
  return thirds(value, min, max);
}

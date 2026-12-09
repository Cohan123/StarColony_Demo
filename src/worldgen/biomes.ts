/**
 * Biom-Klassifikation.
 *
 * Die Bedingungen sind die wörtlichen Hilfetexte des DF-Rejection-Systems
 * (aus dem Binary entnommen):
 *  - SWAMP:    "mid-elevation, mid-to-high rainfall, low drainage, non-freezing"
 *  - DESERT:   "mid-elevation, very low rainfall, non-freezing"
 *  - FOREST:   "mid-elevation, high rainfall, high drainage, non-freezing"
 *  - MOUNTAINS:"high elevation"
 *  - OCEAN:    "low elevation"
 *  - GLACIER:  "mid-elevation, very high drainage, freezing"
 *  - TUNDRA:   "mid-elevation, low-to-mid drainage, freezing"
 *  - GRASSLAND:"mid-elevation, low-to-mid rainfall, low-to-mid drainage, non-freezing"
 *  - HILLS:    "mid-elevation, low-to-mid rainfall, high drainage, non-freezing"
 *
 * REA-Lücke #3: Die numerischen Cutoffs der DF-Originalregeln sind nicht
 * extrahiert. Die Schwellen unten sind dokumentiert-provissorisch; die
 * Höhenbänder dagegen sind exakt belegt (0–99 / 100–299 / 300–400).
 * Reihenfolge der Prüfung ist festgelegt (spezifisch vor generisch).
 */

export type Biome =
  | 'SWAMP' | 'DESERT' | 'FOREST' | 'MOUNTAINS' | 'OCEAN'
  | 'GLACIER' | 'TUNDRA' | 'GRASSLAND' | 'HILLS';

export interface TileFields {
  elevation: number;   // 0..400 (DF-Skala)
  rainfall: number;    // 0..100
  temperature: number; // Paramskala (typ. 25..75)
  drainage: number;    // 0..100
  volcanism: number;   // 0..100
  savagery: number;    // 0..100
}

/** Provisorische Schwellen (REA-Lücke #3), zentral dokumentiert. */
export const BIOME_THRESHOLDS = {
  /** Temperaturwert, ab dem ein Tile als "freezing" gilt (Skala 25–75). */
  freezingBelow: 34,
  /** Elevation, ab der ein Tile als Ozean gilt (unterhalb Meeresspiegel). */
  oceanBelowOrEqual: 20,
  /** "high drainage" ab … */
  highDrainageAtLeast: 66,
  /** "very high drainage" ab … */
  veryHighDrainageAtLeast: 84,
  /** "low drainage" bis … */
  lowDrainageAtMost: 33,
  /** "low-to-mid drainage" bis … */
  lowToMidDrainageAtMost: 50,
  /** Rainfall-Bänder: very low ≤, low-to-mid …–…, mid-to-high ab …, high ab … */
  veryLowRainAtMost: 20,
  lowToMidRainMax: 50,
  midToHighRainAtLeast: 50,
  highRainAtLeast: 66,
} as const;

/** Exakte DF-Höhenbänder (aus den Rejection-Strings belegt). */
export function elevationBand(elevation: number): 'LOW' | 'MID' | 'HIGH' {
  if (elevation <= 99) return 'LOW';
  if (elevation <= 299) return 'MID';
  return 'HIGH';
}

export function isFreezing(temperature: number): boolean {
  return temperature < BIOME_THRESHOLDS.freezingBelow;
}

export function classifyBiome(t: TileFields): Biome {
  const T = BIOME_THRESHOLDS;
  const band = elevationBand(t.elevation);
  const freezing = isFreezing(t.temperature);

  if (t.elevation <= T.oceanBelowOrEqual) return 'OCEAN';
  if (band === 'HIGH') return 'MOUNTAINS';

  if (freezing) {
    return t.drainage >= T.veryHighDrainageAtLeast ? 'GLACIER' : 'TUNDRA';
  }

  // mid-elevation, nicht gefrierend:
  if (t.drainage <= T.lowDrainageAtMost && t.rainfall >= T.midToHighRainAtLeast) return 'SWAMP';
  if (t.rainfall <= T.veryLowRainAtMost) return 'DESERT';
  if (t.rainfall >= T.highRainAtLeast && t.drainage >= T.highDrainageAtLeast) return 'FOREST';
  if (t.rainfall <= T.lowToMidRainMax && t.drainage <= T.lowToMidDrainageAtMost) return 'GRASSLAND';
  if (t.rainfall <= T.lowToMidRainMax && t.drainage >= T.highDrainageAtLeast) return 'HILLS';

  // Fallback für nicht abgedeckte Kombinationen (deterministisch):
  if (t.rainfall >= T.midToHighRainAtLeast) return 'FOREST';
  if (t.drainage >= T.highDrainageAtLeast) return 'HILLS';
  return 'GRASSLAND';
}

export const BIOME_COLORS: Record<Biome, string> = {
  OCEAN: '#1d4e89',
  MOUNTAINS: '#8a8d93',
  FOREST: '#2e7d32',
  SWAMP: '#5b7a4e',
  DESERT: '#d9b45b',
  GLACIER: '#e8f4f8',
  TUNDRA: '#b7c9b8',
  GRASSLAND: '#7cb342',
  HILLS: '#a1887f',
};

export const BIOME_LABELS_DE: Record<Biome, string> = {
  OCEAN: 'Ozean',
  MOUNTAINS: 'Gebirge',
  FOREST: 'Wald',
  SWAMP: 'Sumpf',
  DESERT: 'Wüste',
  GLACIER: 'Gletscher',
  TUNDRA: 'Tundra',
  GRASSLAND: 'Grasland',
  HILLS: 'Hügelland',
};

/**
 * Dwarf-Fortress-Weltgen-Parameter (Schema 1:1 aus DF 53.16).
 *
 * Die beiden Preset-Werte unten sind VERBATIM die Laufzeit-Exporte
 * `region9-world_gen_param.txt` (POCKET REGION) und
 * `region11-world_gen_param.txt` (MEDIUM REGION) der lokalen Installation,
 * erzeugt mit `./run_df -gen`. Andere DF-Presets (SMALL, LARGE, …) wurden
 * nicht exportiert; ihre Werte werden hier NICHT erfunden.
 *
 * Feldformat der 6 Felder: [min, max, varX, varY].
 * REA-Lücke #1: Die exakte Semantik von varX/varY (Mesh/Variance-Anwendung)
 * ist nicht dekompiliert; der provisorische Feldkern dokumentiert seine
 * Interpretation in `fields.ts`. Die Zahlen selbst sind exakt übernommen.
 */

export type BiomeName =
  | 'SWAMP' | 'DESERT' | 'FOREST' | 'MOUNTAINS' | 'OCEAN'
  | 'GLACIER' | 'TUNDRA' | 'GRASSLAND' | 'HILLS';

export const BIOME_NAMES: BiomeName[] = [
  'SWAMP', 'DESERT', 'FOREST', 'MOUNTAINS', 'OCEAN',
  'GLACIER', 'TUNDRA', 'GRASSLAND', 'HILLS',
];

/** [min, max, varX, varY] eines Weltgen-Feldes. */
export type FieldRange = [number, number, number, number];
/** [low, mid, high] Mindestanzahl Tiles je Band. */
export type BandCounts = [number, number, number];
/** [minTiles, minRegionen, maxRegionen] je Biom. */
export type RegionCount = [number, number, number];

export interface WorldGenParams {
  title: string;
  dimX: number;
  dimY: number;
  embarkPoints: number;
  endYear: number;
  beastEndYearMin: number;
  beastEndYearMax: number;
  revealAllHistory: boolean;
  cullHistoricalFigures: boolean;
  elevation: FieldRange;
  rainfall: FieldRange;
  temperature: FieldRange;
  drainage: FieldRange;
  volcanism: FieldRange;
  savagery: FieldRange;
  elevationFrequency: number[];
  rainFrequency: number[];
  drainageFrequency: number[];
  temperatureFrequency: number[];
  savageryFrequency: number[];
  volcanismFrequency: number[];
  pole: string;
  realWorldExtinct: string;
  mineralScarcity: number;
  megabeastCap: number;
  semimegabeastCap: number;
  titanNumber: number;
  titanAttackTrigger: [number, number, number];
  demonNumber: number;
  nightTrollNumber: number;
  bogeymanNumber: number;
  nightmareNumber: number;
  vampireNumber: number;
  werebeastNumber: number;
  werebeastAttackTrigger: [number, number, number];
  secretNumber: number;
  regionalInteractionNumber: number;
  disturbanceInteractionNumber: number;
  evilCloudNumber: number;
  evilRainNumber: number;
  generateDivineMaterials: boolean;
  generateMythicalMaterials: boolean;
  allowMythicalHealing: boolean;
  allowDivination: boolean;
  allowDemonicExperiments: boolean;
  allowNecromancerExperiments: boolean;
  allowNecromancerLieutenants: boolean;
  allowNecromancerGhouls: boolean;
  allowNecromancerSummons: boolean;
  goodSqCounts: BandCounts;
  evilSqCounts: BandCounts;
  peakNumberMin: number;
  partialOceanEdgeMin: number;
  completeOceanEdgeMin: number;
  volcanoMin: number;
  regionCounts: Record<BiomeName, RegionCount>;
  erosionCycleCount: number;
  riverMins: [number, number];
  periodicallyErodeExtremes: boolean;
  orographicPrecipitation: boolean;
  subregionMax: number;
  cavernLayerCount: number;
  cavernLayerOpennessMin: number;
  cavernLayerOpennessMax: number;
  cavernLayerPassageDensityMin: number;
  cavernLayerPassageDensityMax: number;
  cavernLayerWaterMin: number;
  cavernLayerWaterMax: number;
  haveBottomLayer1: boolean;
  haveBottomLayer2: boolean;
  levelsAboveGround: number;
  levelsAboveLayer1: number;
  levelsAboveLayer2: number;
  levelsAboveLayer3: number;
  levelsAboveLayer4: number;
  levelsAboveLayer5: number;
  levelsAtBottom: number;
  caveMinSize: number;
  caveMaxSize: number;
  mountainCaveMin: number;
  nonMountainCaveMin: number;
  mythicalSiteNum: number;
  allCavesVisible: boolean;
  showEmbarkTunnel: number;
  totalCivNumber: number;
  totalCivPopulation: number;
  siteCap: number;
  playableCivilizationRequired: boolean;
  elevationRanges: BandCounts;
  rainRanges: BandCounts;
  drainageRanges: BandCounts;
  savageryRanges: BandCounts;
  volcanismRanges: BandCounts;
}

function regionCounts(
  swamp: RegionCount, desert: RegionCount, forest: RegionCount,
  mountains: RegionCount, ocean: RegionCount, glacier: RegionCount,
  tundra: RegionCount, grassland: RegionCount, hills: RegionCount,
): Record<BiomeName, RegionCount> {
  return { SWAMP: swamp, DESERT: desert, FOREST: forest, MOUNTAINS: mountains, OCEAN: ocean, GLACIER: glacier, TUNDRA: tundra, GRASSLAND: grassland, HILLS: hills };
}

const ONES6 = [1, 1, 1, 1, 1, 1];
const ZERO_REGION: RegionCount = [0, 0, 0];

/** Exakte Werte aus DF-Export `region9-world_gen_param.txt`. */
export const POCKET_REGION: WorldGenParams = {
  title: 'POCKET REGION',
  dimX: 17, dimY: 17,
  embarkPoints: 1504,
  endYear: 250,
  beastEndYearMin: 30, beastEndYearMax: 80,
  revealAllHistory: true,
  cullHistoricalFigures: false,
  elevation: [1, 400, 52, 52],
  rainfall: [0, 100, 26, 26],
  temperature: [25, 75, 26, 26],
  drainage: [0, 100, 26, 26],
  volcanism: [0, 100, 26, 26],
  savagery: [0, 100, 26, 26],
  elevationFrequency: [...ONES6],
  rainFrequency: [...ONES6],
  drainageFrequency: [...ONES6],
  temperatureFrequency: [...ONES6],
  savageryFrequency: [...ONES6],
  volcanismFrequency: [...ONES6],
  pole: 'NORTH_OR_SOUTH',
  realWorldExtinct: 'UNTAMED_WILDS',
  mineralScarcity: 100,
  megabeastCap: 1,
  semimegabeastCap: 2,
  titanNumber: 1,
  titanAttackTrigger: [3, 0, 3],
  demonNumber: 20,
  nightTrollNumber: 10,
  bogeymanNumber: 10,
  nightmareNumber: 10,
  vampireNumber: 10,
  werebeastNumber: 10,
  werebeastAttackTrigger: [2, 2, 2],
  secretNumber: 20,
  regionalInteractionNumber: 20,
  disturbanceInteractionNumber: 20,
  evilCloudNumber: 10,
  evilRainNumber: 10,
  generateDivineMaterials: true,
  generateMythicalMaterials: true,
  allowMythicalHealing: true,
  allowDivination: true,
  allowDemonicExperiments: true,
  allowNecromancerExperiments: true,
  allowNecromancerLieutenants: true,
  allowNecromancerGhouls: true,
  allowNecromancerSummons: true,
  goodSqCounts: [1, 0, 0],
  evilSqCounts: [1, 0, 0],
  peakNumberMin: 1,
  partialOceanEdgeMin: 1,
  completeOceanEdgeMin: 0,
  volcanoMin: 1,
  regionCounts: regionCounts(
    [...ZERO_REGION], [...ZERO_REGION], [...ZERO_REGION],
    [...ZERO_REGION], [...ZERO_REGION], [...ZERO_REGION],
    [...ZERO_REGION], [...ZERO_REGION], [...ZERO_REGION],
  ),
  erosionCycleCount: 250,
  riverMins: [1, 1],
  periodicallyErodeExtremes: true,
  orographicPrecipitation: true,
  subregionMax: 2750,
  cavernLayerCount: 3,
  cavernLayerOpennessMin: 0, cavernLayerOpennessMax: 100,
  cavernLayerPassageDensityMin: 0, cavernLayerPassageDensityMax: 100,
  cavernLayerWaterMin: 0, cavernLayerWaterMax: 100,
  haveBottomLayer1: true,
  haveBottomLayer2: true,
  levelsAboveGround: 15,
  levelsAboveLayer1: 5,
  levelsAboveLayer2: 1,
  levelsAboveLayer3: 1,
  levelsAboveLayer4: 1,
  levelsAboveLayer5: 2,
  levelsAtBottom: 1,
  caveMinSize: 5, caveMaxSize: 25,
  mountainCaveMin: 1,
  nonMountainCaveMin: 2,
  mythicalSiteNum: 2,
  allCavesVisible: false,
  showEmbarkTunnel: 2,
  totalCivNumber: 5,
  totalCivPopulation: 15000,
  siteCap: 18,
  playableCivilizationRequired: true,
  elevationRanges: [36, 72, 36],
  rainRanges: [0, 0, 0],
  drainageRanges: [0, 0, 0],
  savageryRanges: [0, 0, 0],
  volcanismRanges: [0, 0, 0],
};

/** Exakte Werte aus DF-Export `region11-world_gen_param.txt`. */
export const MEDIUM_REGION: WorldGenParams = {
  ...POCKET_REGION,
  title: 'MEDIUM REGION',
  dimX: 129, dimY: 129,
  beastEndYearMin: 200,
  elevation: [1, 400, 401, 401],
  rainfall: [0, 100, 200, 200],
  temperature: [25, 75, 200, 200],
  drainage: [0, 100, 200, 200],
  volcanism: [0, 100, 200, 200],
  savagery: [0, 100, 200, 200],
  pole: 'NORTH_AND_OR_SOUTH',
  megabeastCap: 18,
  semimegabeastCap: 37,
  titanNumber: 9,
  demonNumber: 28,
  nightTrollNumber: 14,
  bogeymanNumber: 14,
  nightmareNumber: 14,
  vampireNumber: 14,
  werebeastNumber: 14,
  secretNumber: 28,
  regionalInteractionNumber: 28,
  disturbanceInteractionNumber: 28,
  evilCloudNumber: 14,
  evilRainNumber: 14,
  goodSqCounts: [25, 251, 503],
  evilSqCounts: [25, 251, 503],
  peakNumberMin: 12,
  volcanoMin: 3,
  regionCounts: regionCounts(
    [260, 1, 1], [260, 1, 1], [1040, 3, 3],
    [2080, 2, 2], [2080, 1, 1], [0, 0, 0],
    [0, 0, 0], [2080, 3, 3], [2080, 3, 3],
  ),
  riverMins: [100, 100],
  mountainCaveMin: 25,
  nonMountainCaveMin: 50,
  mythicalSiteNum: 50,
  totalCivNumber: 40,
  siteCap: 1040,
  elevationRanges: [2080, 4160, 2080],
  rainRanges: [2080, 4160, 2080],
  drainageRanges: [2080, 4160, 2080],
  savageryRanges: [2080, 4160, 2080],
  volcanismRanges: [2080, 4160, 2080],
};

export const PRESETS: Record<string, WorldGenParams> = {
  'POCKET REGION': POCKET_REGION,
  'MEDIUM REGION': MEDIUM_REGION,
};

/**
 * Serialisiert die Parameter exakt im DF-Exportformat
 * (`[WORLD_GEN]`-Block wie region9/11-world_gen_param.txt).
 * Ohne die Seed-Zeilen (die im Original die defekten 0xAA-Bytes enthalten);
 * Seeds werden in StarColony separat geführt (siehe rng.ts).
 */
export function serializeParams(p: WorldGenParams): string {
  const b = (v: boolean) => (v ? '1' : '0');
  const f = (r: FieldRange) => r.join(':');
  const lines: string[] = [
    '[WORLD_GEN]',
    `\t[TITLE:${p.title}]`,
    `\t[DIM:${p.dimX}:${p.dimY}]`,
    `\t[EMBARK_POINTS:${p.embarkPoints}]`,
    `\t[END_YEAR:${p.endYear}]`,
    `\t[BEAST_END_YEAR:${p.beastEndYearMin}:${p.beastEndYearMax}]`,
    `\t[REVEAL_ALL_HISTORY:${b(p.revealAllHistory)}]`,
    `\t[CULL_HISTORICAL_FIGURES:${b(p.cullHistoricalFigures)}]`,
    `\t[ELEVATION:${f(p.elevation)}]`,
    `\t[RAINFALL:${f(p.rainfall)}]`,
    `\t[TEMPERATURE:${f(p.temperature)}]`,
    `\t[DRAINAGE:${f(p.drainage)}]`,
    `\t[VOLCANISM:${f(p.volcanism)}]`,
    `\t[SAVAGERY:${f(p.savagery)}]`,
    `\t[ELEVATION_FREQUENCY:${p.elevationFrequency.join(':')}]`,
    `\t[RAIN_FREQUENCY:${p.rainFrequency.join(':')}]`,
    `\t[DRAINAGE_FREQUENCY:${p.drainageFrequency.join(':')}]`,
    `\t[TEMPERATURE_FREQUENCY:${p.temperatureFrequency.join(':')}]`,
    `\t[SAVAGERY_FREQUENCY:${p.savageryFrequency.join(':')}]`,
    `\t[VOLCANISM_FREQUENCY:${p.volcanismFrequency.join(':')}]`,
    `\t[POLE:${p.pole}]`,
    `\t[REAL_WORLD_EXTINCT:${p.realWorldExtinct}]`,
    `\t[MINERAL_SCARCITY:${p.mineralScarcity}]`,
    `\t[MEGABEAST_CAP:${p.megabeastCap}]`,
    `\t[SEMIMEGABEAST_CAP:${p.semimegabeastCap}]`,
    `\t[TITAN_NUMBER:${p.titanNumber}]`,
    `\t[TITAN_ATTACK_TRIGGER:${p.titanAttackTrigger.join(':')}]`,
    `\t[DEMON_NUMBER:${p.demonNumber}]`,
    `\t[NIGHT_TROLL_NUMBER:${p.nightTrollNumber}]`,
    `\t[BOGEYMAN_NUMBER:${p.bogeymanNumber}]`,
    `\t[NIGHTMARE_NUMBER:${p.nightmareNumber}]`,
    `\t[VAMPIRE_NUMBER:${p.vampireNumber}]`,
    `\t[WEREBEAST_NUMBER:${p.werebeastNumber}]`,
    `\t[WEREBEAST_ATTACK_TRIGGER:${p.werebeastAttackTrigger.join(':')}]`,
    `\t[SECRET_NUMBER:${p.secretNumber}]`,
    `\t[REGIONAL_INTERACTION_NUMBER:${p.regionalInteractionNumber}]`,
    `\t[DISTURBANCE_INTERACTION_NUMBER:${p.disturbanceInteractionNumber}]`,
    `\t[EVIL_CLOUD_NUMBER:${p.evilCloudNumber}]`,
    `\t[EVIL_RAIN_NUMBER:${p.evilRainNumber}]`,
    `\t[GENERATE_DIVINE_MATERIALS:${b(p.generateDivineMaterials)}]`,
    `\t[GENERATE_MYTHICAL_MATERIALS:${b(p.generateMythicalMaterials)}]`,
    `\t[ALLOW_MYTHICAL_HEALING:${b(p.allowMythicalHealing)}]`,
    `\t[ALLOW_DIVINATION:${b(p.allowDivination)}]`,
    `\t[ALLOW_DEMONIC_EXPERIMENTS:${b(p.allowDemonicExperiments)}]`,
    `\t[ALLOW_NECROMANCER_EXPERIMENTS:${b(p.allowNecromancerExperiments)}]`,
    `\t[ALLOW_NECROMANCER_LIEUTENANTS:${b(p.allowNecromancerLieutenants)}]`,
    `\t[ALLOW_NECROMANCER_GHOULS:${b(p.allowNecromancerGhouls)}]`,
    `\t[ALLOW_NECROMANCER_SUMMONS:${b(p.allowNecromancerSummons)}]`,
    `\t[GOOD_SQ_COUNTS:${p.goodSqCounts.join(':')}]`,
    `\t[EVIL_SQ_COUNTS:${p.evilSqCounts.join(':')}]`,
    `\t[PEAK_NUMBER_MIN:${p.peakNumberMin}]`,
    `\t[PARTIAL_OCEAN_EDGE_MIN:${p.partialOceanEdgeMin}]`,
    `\t[COMPLETE_OCEAN_EDGE_MIN:${p.completeOceanEdgeMin}]`,
    `\t[VOLCANO_MIN:${p.volcanoMin}]`,
  ];
  for (const biome of BIOME_NAMES) {
    lines.push(`\t[REGION_COUNTS:${biome}:${p.regionCounts[biome].join(':')}]`);
  }
  lines.push(
    `\t[EROSION_CYCLE_COUNT:${p.erosionCycleCount}]`,
    `\t[RIVER_MINS:${p.riverMins.join(':')}]`,
    `\t[PERIODICALLY_ERODE_EXTREMES:${b(p.periodicallyErodeExtremes)}]`,
    `\t[OROGRAPHIC_PRECIPITATION:${b(p.orographicPrecipitation)}]`,
    `\t[SUBREGION_MAX:${p.subregionMax}]`,
    `\t[CAVERN_LAYER_COUNT:${p.cavernLayerCount}]`,
    `\t[CAVERN_LAYER_OPENNESS_MIN:${p.cavernLayerOpennessMin}]`,
    `\t[CAVERN_LAYER_OPENNESS_MAX:${p.cavernLayerOpennessMax}]`,
    `\t[CAVERN_LAYER_PASSAGE_DENSITY_MIN:${p.cavernLayerPassageDensityMin}]`,
    `\t[CAVERN_LAYER_PASSAGE_DENSITY_MAX:${p.cavernLayerPassageDensityMax}]`,
    `\t[CAVERN_LAYER_WATER_MIN:${p.cavernLayerWaterMin}]`,
    `\t[CAVERN_LAYER_WATER_MAX:${p.cavernLayerWaterMax}]`,
    `\t[HAVE_BOTTOM_LAYER_1:${b(p.haveBottomLayer1)}]`,
    `\t[HAVE_BOTTOM_LAYER_2:${b(p.haveBottomLayer2)}]`,
    `\t[LEVELS_ABOVE_GROUND:${p.levelsAboveGround}]`,
    `\t[LEVELS_ABOVE_LAYER_1:${p.levelsAboveLayer1}]`,
    `\t[LEVELS_ABOVE_LAYER_2:${p.levelsAboveLayer2}]`,
    `\t[LEVELS_ABOVE_LAYER_3:${p.levelsAboveLayer3}]`,
    `\t[LEVELS_ABOVE_LAYER_4:${p.levelsAboveLayer4}]`,
    `\t[LEVELS_ABOVE_LAYER_5:${p.levelsAboveLayer5}]`,
    `\t[LEVELS_AT_BOTTOM:${p.levelsAtBottom}]`,
    `\t[CAVE_MIN_SIZE:${p.caveMinSize}]`,
    `\t[CAVE_MAX_SIZE:${p.caveMaxSize}]`,
    `\t[MOUNTAIN_CAVE_MIN:${p.mountainCaveMin}]`,
    `\t[NON_MOUNTAIN_CAVE_MIN:${p.nonMountainCaveMin}]`,
    `\t[MYTHICAL_SITE_NUM:${p.mythicalSiteNum}]`,
    `\t[ALL_CAVES_VISIBLE:${b(p.allCavesVisible)}]`,
    `\t[SHOW_EMBARK_TUNNEL:${p.showEmbarkTunnel}]`,
    `\t[TOTAL_CIV_NUMBER:${p.totalCivNumber}]`,
    `\t[TOTAL_CIV_POPULATION:${p.totalCivPopulation}]`,
    `\t[SITE_CAP:${p.siteCap}]`,
    `\t[PLAYABLE_CIVILIZATION_REQUIRED:${b(p.playableCivilizationRequired)}]`,
    `\t[ELEVATION_RANGES:${p.elevationRanges.join(':')}]`,
    `\t[RAIN_RANGES:${p.rainRanges.join(':')}]`,
    `\t[DRAINAGE_RANGES:${p.drainageRanges.join(':')}]`,
    `\t[SAVAGERY_RANGES:${p.savageryRanges.join(':')}]`,
    `\t[VOLCANISM_RANGES:${p.volcanismRanges.join(':')}]`,
  );
  return lines.join('\n');
}

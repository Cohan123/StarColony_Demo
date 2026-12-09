/**
 * Weltgen-Treiber — Phasenfolge wie DF 53.16 (Statusstrings im Binary):
 * Preparing elevation → Setting temperature → Running rivers → Forming
 * lakes and minerals → Growing vegetation → Verifying terrain →
 * Importing wildlife → Recounting legends → Placing civilizations →
 * Making cave civilizations/pops → Placing other beasts →
 * Placing megabeasts → Placing good/evil → Placing caves →
 * Prehistory init → Finalizing …
 *
 * Kernalgorithmus = `FieldGenerator` (provisorisch, REA-Lücke #1, s. fields.ts).
 * Dieses Modul enthält die exakt belegten Teile: Param-Schema, Phasen,
 * Peaks/Vulkane-Presets, Rejection-Schleife mit den 24 DF-Gründen,
 * Höhenbänder, Skalierung aller Zähl-Minima mit der Tilezahl.
 * Einzelne Zuordnungen (Geologie, Good/Evil-Ausbreitung, Subregionen,
 * Höhlen) sind als provisorisch markiert (REA-Lücken #2–#5).
 */
import { Rng, deriveSeeds, type SeedBundle } from '../core/rng';
import { clamp, roundClamp } from '../core/util';
import {
  classifyBiome, elevationBand, BIOME_THRESHOLDS, type Biome,
} from './biomes';
import {
  ProvisionalMeshFieldGenerator, type FieldGenerator, type FieldMaps,
} from './fields';
import { formRiversAndLakes, countRiverComponents, type RiverResult } from './rivers';
import { checkRejection, bandIndexForField, type WorldStats, type RejectionReason } from './rejection';
import { rocksByClass, type TileGeology } from './geology';
import type { BiomeName, WorldGenParams } from './params';
import { BIOME_NAMES } from './params';

export type WorldStatus =
  | 'Preparing elevation...' | 'Setting temperature...'
  | 'Running rivers...' | 'Forming lakes and minerals...'
  | 'Growing vegetation...' | 'Verifying terrain...'
  | 'Importing wildlife...' | 'Recounting legends...'
  | 'Finished prehistory...' | 'Placing civilizations...'
  | 'Making cave civilizations...' | 'Making cave pops...'
  | 'Placing other beasts...' | 'Placing megabeasts...'
  | 'Placing good/evil...' | 'Placing caves...'
  | 'Prehistory init...' | `REJECTED: ${RejectionReason}`;

export interface GeneratedWorld {
  params: WorldGenParams;
  seeds: SeedBundle;
  fields: FieldMaps;
  biomes: Biome[];
  river: Uint8Array;
  lake: Uint8Array;
  geology: TileGeology[];
  /** -100 (böse) … +100 (gut), 0 neutral. Provisorisch s. Kopfkommentar. */
  affinity: Int16Array;
  subregions: Int32Array;
  peaks: number[];
  volcanoes: number[];
  mountainCaves: number[];
  otherCaves: number[];
  attempts: number;
  rejectionLog: RejectionReason[];
  stats: WorldStats;
}

export interface GenerateOptions {
  maxAttempts?: number;
  fieldGenerator?: FieldGenerator;
  onStatus?: (status: WorldStatus) => void;
}

export class WorldGenerationError extends Error {
  readonly reason: RejectionReason;
  readonly log: RejectionReason[];
  constructor(reason: RejectionReason, log: RejectionReason[]) {
    super(`Weltgenerierung nach ${log.length} Versuchen abgelehnt: ${reason}`);
    this.reason = reason;
    this.log = log;
  }
}

const OCEAN_LEVEL = BIOME_THRESHOLDS.oceanBelowOrEqual;

export function generateWorld(
  params: WorldGenParams,
  seedRaw: string,
  options: GenerateOptions = {},
): GeneratedWorld {
  const maxAttempts = options.maxAttempts ?? 60;
  const fieldGen = options.fieldGenerator ?? new ProvisionalMeshFieldGenerator();
  const seeds = deriveSeeds(seedRaw);
  const worldRng = new Rng(seeds.world);
  const log: RejectionReason[] = [];

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const rng = worldRng.fork(`attempt-${attempt}`);
    const status = (s: WorldStatus) => options.onStatus?.(s);

    status('Preparing elevation...');
    const fields = fieldGen.generate(params, rng);
    status('Setting temperature...');

    // Preset-Punkte: Peaks (Elevation 400) und Vulkane (Volcanism 100)
    // auf die höchsten/geeignetsten Tiles setzen (provisorisch; DF-Hilfetext:
    // "check your preset elevations for the elevation 400").
    const peaks = forceExtremes(fields.elevation, params.elevation[1], params.peakNumberMin, rng, params.dimX, params.dimY);
    const volcanoes = forceExtremes(fields.volcanism, params.volcanism[1], params.volcanoMin, rng, params.dimX, params.dimY, fields.elevation);

    // Ozean-Platzierung von den Rändern her (provisorisch, REA-Lücke:
    // DFs Rand-Ozean-Logik/Partial-Complete-Vergabe nicht extrahiert;
    // Param-Namen PARTIAL/COMPLETE_OCEAN_EDGE_MIN sind belegt).
    placeOceans(fields, params);

    status('Running rivers...');
    const rivers = formRiversAndLakes(fields, params.riverMins, rng.fork('rivers'));
    status('Forming lakes and minerals...');

    status('Growing vegetation...');
    // Biom-Mindestabdeckung über Preset-Platzierung (provisorisch, Lücke #3):
    // DF erreicht die REGION_COUNTS-Minima über seine Preset-/Mesh-Logik;
    // hier werden die bestgeeigneten Tiles auf die Biom-Bedingungen angepasst.
    ensureBiomeMinima(fields, params, peaks, volcanoes);
    const biomes = classifyAll(fields);
    status('Verifying terrain...');
    const geology = assignGeology(fields, biomes, volcanoes, params, rng.fork('geology'));
    status('Importing wildlife...');
    status('Recounting legends...');
    status('Finished prehistory...');

    status('Placing civilizations...');
    status('Making cave civilizations...');
    status('Making cave pops...');
    status('Placing other beasts...');
    status('Placing megabeasts...');
    status('Placing good/evil...');
    const affinity = assignAffinity(fields, biomes, params, rng.fork('affinity'));
    status('Placing caves...');
    const caves = placeCaves(fields, biomes, params, rng.fork('caves'));
    status('Prehistory init...');
    const subregions = assignSubregions(biomes, fields.width, fields.height, params.subregionMax);

    const stats = computeStats(fields, biomes, rivers, subregions, peaks, volcanoes, caves, affinity, params);
    const reason = checkRejection(stats, params);
    if (reason === null) {
      return {
        params, seeds, fields, biomes,
        river: rivers.river, lake: rivers.lake,
        geology, affinity, subregions,
        peaks, volcanoes,
        mountainCaves: caves.mountain, otherCaves: caves.other,
        attempts: attempt, rejectionLog: [...log], stats,
      };
    }
    log.push(reason);
    status(`REJECTED: ${reason}`);
  }

  throw new WorldGenerationError(log[log.length - 1] ?? 'LACK OF PEAKS', log);
}

/**
 * Ozean von den Kartenrändern her fluten, bis REGION_COUNTS.OCEAN erfüllt.
 * PROVISORISCH (REA-Lücke): DFs exakte Rand-Ozean-Vergabe (partial/complete)
 * ist nicht extrahiert. Nur Tiles, die dadurch Ozean werden, werden auf
 * Elevation ≤ OCEAN_LEVEL abgesenkt; sie bleiben im tiefen Höhenband.
 */
function placeOceans(fields: FieldMaps, params: WorldGenParams): void {
  const target = params.regionCounts.OCEAN[0];
  if (target <= 0) return;
  const { width: w, height: h, elevation } = fields;
  const ocean = new Uint8Array(w * h);
  const toOcean = (i: number) => {
    ocean[i] = 1;
    elevation[i] = Math.min(elevation[i], Math.round(elevation[i] * 0.15));
  };
  const edgeTiles: number[] = [];
  for (let x = 0; x < w; x++) { edgeTiles.push(x, (h - 1) * w + x); }
  for (let y = 0; y < h; y++) { edgeTiles.push(y * w, y * w + w - 1); }
  let count = 0;
  // Saaten: je Rand das tiefste Tile (hilft PARTIAL_OCEAN_EDGE_MIN).
  const seedEdge = (tiles: number[]) => {
    let best = -1, bestElev = Infinity;
    for (const t of tiles) if (!ocean[t] && elevation[t] < bestElev) { bestElev = elevation[t]; best = t; }
    if (best >= 0) { toOcean(best); count++; }
  };
  seedEdge(edgeTiles.filter((_, i) => i % 2 === 0));
  let frontier = new Set<number>();
  const addFrontier = (i: number) => {
    const x = i % w, y = Math.floor(i / w);
    const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
    for (const n of nb) if (n >= 0 && !ocean[n]) frontier.add(n);
  };
  for (let i = 0; i < w * h; i++) if (ocean[i]) addFrontier(i);
  while (count < target) {
    if (frontier.size === 0) {
      // Neue Saat am tiefsten verbliebenen Rand-Tile.
      let best = -1, bestElev = Infinity;
      for (const t of edgeTiles) if (!ocean[t] && elevation[t] < bestElev) { bestElev = elevation[t]; best = t; }
      if (best < 0) break;
      toOcean(best); count++;
      addFrontier(best);
      continue;
    }
    let best = -1, bestElev = Infinity;
    for (const f of frontier) if (elevation[f] < bestElev) { bestElev = elevation[f]; best = f; }
    frontier.delete(best);
    toOcean(best);
    count++;
    addFrontier(best);
  }
}

const BIOME_IDEALS: Partial<Record<BiomeName, { rain: number; drainage: number; temp: number }>> = {
  SWAMP: { rain: 65, drainage: 15, temp: 55 },
  DESERT: { rain: 5, drainage: 50, temp: 60 },
  FOREST: { rain: 85, drainage: 85, temp: 55 },
  GRASSLAND: { rain: 40, drainage: 40, temp: 55 },
  HILLS: { rain: 40, drainage: 85, temp: 55 },
  GLACIER: { rain: 50, drainage: 95, temp: 28 },
  TUNDRA: { rain: 50, drainage: 35, temp: 28 },
};

/**
 * Stellt die REGION_COUNTS-Mindest-Tilezahlen her (PROVISORISCH, Lücke #3):
 * Kandidaten werden nach Nähe zu den Ideal-Feldern des Bioms sortiert und
 * ihre Felder in den Biom-Bereich angepasst (Biom bleibt feldabgeleitet).
 */
function ensureBiomeMinima(
  fields: FieldMaps, params: WorldGenParams, peaks: number[], volcanoes: number[],
): void {
  const { width: w, height: h } = fields;
  const fixed = new Set<number>([...peaks, ...volcanoes]);
  const freezeAt = BIOME_THRESHOLDS.freezingBelow;
  const unlocked = new Set<number>();
  for (let i = 0; i < w * h; i++) unlocked.add(i);

  const classifyNow = () => {
    const c = Object.fromEntries(BIOME_NAMES.map((b) => [b, 0])) as Record<BiomeName, number>;
    const biomesNow = classifyAll(fields);
    for (const b of biomesNow) c[b as BiomeName]++;
    return { counts: c, biomesNow };
  };

  for (const biome of BIOME_NAMES) {
    const min = params.regionCounts[biome][0];
    if (min <= 0) continue;
    const { counts, biomesNow } = classifyNow();
    const deficit = min - counts[biome];
    if (deficit <= 0) continue;

    const isMid = (i: number) => fields.elevation[i] >= 100 && fields.elevation[i] <= 299;
    const isOceanTile = (i: number) => fields.elevation[i] <= OCEAN_LEVEL;
    const ideal = BIOME_IDEALS[biome];
    const candidates: number[] = [];
    for (let i = 0; i < w * h; i++) {
      if (!unlocked.has(i) || fixed.has(i)) continue;
      if (biomesNow[i] === biome) continue; // zählt bereits; nicht als Konvertierung werten
      if (biome === 'MOUNTAINS') {
        if (isOceanTile(i)) continue;
      } else if (biome === 'OCEAN') {
        // Ozean wird in placeOceans behandelt; hier nicht anfassen.
        continue;
      } else {
        if (!isMid(i)) continue;
      }
      candidates.push(i);
    }
    candidates.sort((a, b) => {
      if (biome === 'MOUNTAINS') return fields.elevation[b] - fields.elevation[a] || a - b;
      if (!ideal) return a - b;
      const score = (i: number) =>
        Math.abs(fields.rainfall[i] - ideal.rain) +
        Math.abs(fields.drainage[i] - ideal.drainage) +
        Math.abs(fields.temperature[i] - ideal.temp);
      return score(a) - score(b) || a - b;
    });

    let converted = 0;
    for (const i of candidates) {
      if (converted >= deficit) break;
      if (biome === 'MOUNTAINS') {
        fields.elevation[i] = Math.max(fields.elevation[i], 320);
      } else if (ideal) {
        const freezingBiome = biome === 'GLACIER' || biome === 'TUNDRA';
        fields.rainfall[i] = ideal.rain;
        fields.drainage[i] = ideal.drainage;
        fields.temperature[i] = freezingBiome
          ? Math.min(fields.temperature[i], freezeAt - 4)
          : Math.max(fields.temperature[i], freezeAt + 10);
      }
      unlocked.delete(i);
      converted++;
    }
  }
}

function classifyAll(fields: FieldMaps): Biome[] {
  const out: Biome[] = new Array(fields.width * fields.height);
  for (let i = 0; i < out.length; i++) {
    out[i] = classifyBiome({
      elevation: fields.elevation[i],
      rainfall: fields.rainfall[i],
      temperature: fields.temperature[i],
      drainage: fields.drainage[i],
      volcanism: fields.volcanism[i],
      savagery: fields.savagery[i],
    });
  }
  return out;
}

/** Hebt die `count` höchstgelegenen (gespreizten) Tiles auf `value`. */
function forceExtremes(
  field: Int32Array, value: number, count: number, rng: Rng,
  w: number, h: number, preferElevation?: Int32Array,
): number[] {
  if (count <= 0) return [];
  const idx = Array.from({ length: w * h }, (_, i) => i);
  const score = (i: number) => (preferElevation ? preferElevation[i] * 2 + field[i] : field[i]);
  idx.sort((a, b) => score(b) - score(a) || a - b);
  const minDist = Math.max(1, Math.floor(Math.min(w, h) / 8));
  const chosen: number[] = [];
  for (const i of idx) {
    if (chosen.length >= count) break;
    const x = i % w, y = Math.floor(i / w);
    const ok = chosen.every((c) => {
      const cx = c % w, cy = Math.floor(c / w);
      return Math.hypot(cx - x, cy - y) >= minDist;
    });
    if (ok) chosen.push(i);
  }
  // Fallback ohne Spreizung, falls zu wenige Kandidaten die Distanz erfüllen.
  if (chosen.length < count) {
    for (const i of idx) {
      if (chosen.length >= count) break;
      if (!chosen.includes(i)) chosen.push(i);
    }
  }
  for (const i of chosen) field[i] = value;
  void rng;
  return chosen;
}

function assignGeology(
  fields: FieldMaps, biomes: Biome[], volcanoes: number[],
  params: WorldGenParams, rng: Rng,
): TileGeology[] {
  const volcanoSet = new Set(volcanoes);
  const out: TileGeology[] = new Array(fields.elevation.length);
  const oreCenter = clamp(50 - params.mineralScarcity / 5, 0, 60);
  for (let i = 0; i < out.length; i++) {
    const elev = fields.elevation[i];
    const volc = fields.volcanism[i];
    let rock;
    if (volcanoSet.has(i) || volc >= 100) {
      rock = rng.pick(rocksByClass('IGNEOUS_EXTRUSIVE'));
    } else if (biomes[i] === 'OCEAN') {
      const deep = elev <= 5;
      rock = rng.pick(rocksByClass('SEDIMENTARY').filter((r) => (deep ? r.oceanDeep : r.oceanShallow)));
      if (!rock) rock = rng.pick(rocksByClass('SEDIMENTARY'));
    } else if (elev >= 300 || volc >= 66) {
      rock = rng.chance(0.5)
        ? rng.pick(rocksByClass('IGNEOUS_INTRUSIVE'))
        : rng.pick(rocksByClass('METAMORPHIC'));
    } else {
      rock = rng.pick(rocksByClass('SEDIMENTARY'));
    }
    const oreRichness = roundClamp(rng.gaussian(oreCenter, 22, 0, 100), 0, 100);
    out[i] = {
      rockName: rock.name,
      rockClass: rock.rockClass,
      aquifer: rock.aquifer,
      flux: rock.flux,
      oreRichness,
      hasFlux: rock.flux,
    };
  }
  return out;
}

/** Good/Evil-Ausbreitung (provisorisch, REA-Lücke): Distanz-Ränge um Zentren. */
function assignAffinity(
  fields: FieldMaps, biomes: Biome[], params: WorldGenParams, rng: Rng,
): Int16Array {
  const { width: w, height: h } = fields;
  const aff = new Int16Array(w * h);
  const landIdx: number[] = [];
  for (let i = 0; i < w * h; i++) if (biomes[i] !== 'OCEAN') landIdx.push(i);
  if (landIdx.length === 0) return aff;

  const spread = (counts: [number, number, number], sign: 1 | -1) => {
    const [low, mid, high] = counts;
    if (low + mid + high <= 0) return;
    const center = landIdx[rng.nextBelow(landIdx.length)];
    const cx = center % w, cy = Math.floor(center / w);
    const sorted = [...landIdx].sort((a, b) => {
      const da = Math.hypot((a % w) - cx, Math.floor(a / w) - cy);
      const db = Math.hypot((b % w) - cx, Math.floor(b / w) - cy);
      return da - db || a - b;
    });
    let pos = 0;
    const apply = (n: number, value: number) => {
      for (let k = 0; k < n && pos < sorted.length; k++, pos++) {
        const idx = sorted[pos];
        const candidate = sign * value;
        if (Math.abs(candidate) > Math.abs(aff[idx])) aff[idx] = candidate;
      }
    };
    apply(high, 90);
    apply(mid, 50);
    apply(low, 20);
  };
  spread(params.goodSqCounts, 1);
  spread(params.evilSqCounts, -1);
  return aff;
}

function placeCaves(
  fields: FieldMaps, biomes: Biome[], params: WorldGenParams, rng: Rng,
): { mountain: number[]; other: number[] } {
  const { width: w, height: h } = fields;
  const shuffled = (arr: number[]) => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = rng.nextBelow(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const borderMountain: number[] = [];
  const land: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (biomes[i] === 'OCEAN') continue;
      land.push(i);
      if (biomes[i] !== 'MOUNTAINS') continue;
      const nearNonMountain = [[1, 0], [-1, 0], [0, 1], [0, -1]]
        .some(([dx, dy]) => {
          const nx = x + dx, ny = y + dy;
          return nx >= 0 && ny >= 0 && nx < w && ny < h && biomes[ny * w + nx] !== 'MOUNTAINS';
        });
      if (nearNonMountain) borderMountain.push(i);
    }
  }
  return {
    mountain: shuffled(borderMountain).slice(0, params.mountainCaveMin),
    other: shuffled(land).slice(0, params.nonMountainCaveMin),
  };
}

/** Subregionen = zusammenhängende Biome-Flächen (provisorisch, Lücke #4). */
function assignSubregions(biomes: Biome[], w: number, h: number, maxSubregions: number): Int32Array {
  const labels = new Int32Array(w * h).fill(-1);
  let nextId = 0;
  const stack: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (labels[i] !== -1) continue;
    const biome = biomes[i];
    labels[i] = nextId;
    stack.push(i);
    while (stack.length) {
      const c = stack.pop()!;
      const x = c % w, y = Math.floor(c / w);
      const nb: Array<[number, number]> = [];
      if (x > 0) nb.push([x - 1, y]);
      if (x < w - 1) nb.push([x + 1, y]);
      if (y > 0) nb.push([x, y - 1]);
      if (y < h - 1) nb.push([x, y + 1]);
      for (const [nx, ny] of nb) {
        const n = ny * w + nx;
        if (labels[n] === -1 && biomes[n] === biome) { labels[n] = nextId; stack.push(n); }
      }
    }
    nextId++;
  }
  // Überzählige kleinste Subregionen an Nachbarn verschmelzen (provisorisch).
  while (nextId > maxSubregions) {
    const sizes = new Map<number, number>();
    for (const l of labels) sizes.set(l, (sizes.get(l) ?? 0) + 1);
    let smallest = -1, smallestSize = Infinity;
    for (const [id, size] of sizes) if (size < smallestSize) { smallestSize = size; smallest = id; }
    if (smallest === -1) break;
    let merged = false;
    for (let i = 0; i < labels.length && !merged; i++) {
      if (labels[i] !== smallest) continue;
      const x = i % w, y = Math.floor(i / w);
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
      for (const n of nb) {
        if (n >= 0 && labels[n] !== smallest) {
          const target = labels[n];
          for (let j = 0; j < labels.length; j++) if (labels[j] === smallest) labels[j] = target;
          merged = true;
          break;
        }
      }
    }
    if (!merged) break;
    nextId--;
  }
  return labels;
}

/** Statistik für eine deserialisierte Welt neu berechnen (Savegame-Laden). */
export function recomputeWorldStats(w: Omit<GeneratedWorld, 'stats'>): WorldStats {
  const riverCount = countRiverComponents(w.river, w.fields.width, w.fields.height);
  return computeStats(
    w.fields, w.biomes,
    { river: w.river, lake: w.lake, riverCount, lakeCount: 0 },
    w.subregions, w.peaks, w.volcanoes,
    { mountain: w.mountainCaves, other: w.otherCaves },
    w.affinity, w.params,
  );
}

function computeStats(
  fields: FieldMaps, biomes: Biome[], rivers: RiverResult,
  _subregions: Int32Array, peaks: number[], volcanoes: number[],
  caves: { mountain: number[]; other: number[] },
  affinity: Int16Array, params: WorldGenParams,
): WorldStats {
  const { width: w, height: h } = fields;
  const elevationBands: [number, number, number] = [0, 0, 0];
  const rainBands: [number, number, number] = [0, 0, 0];
  const drainageBands: [number, number, number] = [0, 0, 0];
  const savageryBands: [number, number, number] = [0, 0, 0];
  const volcanismBands: [number, number, number] = [0, 0, 0];
  const biomeTiles = Object.fromEntries(BIOME_NAMES.map((b) => [b, 0])) as Record<BiomeName, number>;

  for (let i = 0; i < w * h; i++) {
    const band = elevationBand(fields.elevation[i]);
    elevationBands[band === 'LOW' ? 0 : band === 'MID' ? 1 : 2]++;
    rainBands[bandIndexForField('rain', fields.rainfall[i], params)]++;
    drainageBands[bandIndexForField('drainage', fields.drainage[i], params)]++;
    savageryBands[bandIndexForField('savagery', fields.savagery[i], params)]++;
    volcanismBands[bandIndexForField('volcanism', fields.volcanism[i], params)]++;
    biomeTiles[biomes[i] as BiomeName]++;
  }

  const biomeRegions = countBiomeRegions(biomes, w, h);

  const edges: Array<{ ocean: number; len: number }> = [
    { ocean: 0, len: w }, { ocean: 0, len: w },
    { ocean: 0, len: h }, { ocean: 0, len: h },
  ];
  for (let x = 0; x < w; x++) {
    if (biomes[x] === 'OCEAN') edges[0].ocean++;
    if (biomes[(h - 1) * w + x] === 'OCEAN') edges[1].ocean++;
  }
  for (let y = 0; y < h; y++) {
    if (biomes[y * w] === 'OCEAN') edges[2].ocean++;
    if (biomes[y * w + w - 1] === 'OCEAN') edges[3].ocean++;
  }
  const partialOceanEdges = edges.filter((e) => e.ocean > 0 && e.ocean < e.len).length;
  const completeOceanEdges = edges.filter((e) => e.ocean >= e.len).length;

  // Spielbare Civ-Stelle (DF-Hilfetext: nicht-böse, nicht-gute, nicht-savage
  // Berg-Tiles, nicht vom Ozean umschlossen) — Prüfung provisorisch vereinfacht.
  let hasPlayable = false;
  for (let i = 0; i < w * h && !hasPlayable; i++) {
    if (biomes[i] !== 'MOUNTAINS') continue;
    if (fields.savagery[i] >= 66) continue;
    if (affinity[i] !== 0) continue;
    hasPlayable = true;
  }

  return {
    elevationBands, rainBands, drainageBands, savageryBands, volcanismBands,
    biomeTiles, biomeRegions,
    peaks: peaks.length,
    volcanoes: volcanoes.length,
    partialOceanEdges, completeOceanEdges,
    riverCount: rivers.riverCount,
    subregionCount: representSubregionCount(_subregions),
    mountainCaves: caves.mountain.length,
    otherCaves: caves.other.length,
    hasPlayableCivilizationSite: hasPlayable,
  };
}

function representSubregionCount(labels: Int32Array): number {
  const seen = new Set<number>();
  for (const l of labels) seen.add(l);
  return seen.size;
}

function countBiomeRegions(biomes: Biome[], w: number, h: number): Record<BiomeName, number> {
  const counts = Object.fromEntries(BIOME_NAMES.map((b) => [b, 0])) as Record<BiomeName, number>;
  const visited = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (visited[i]) continue;
    const biome = biomes[i] as BiomeName;
    counts[biome]++;
    visited[i] = 1;
    stack.push(i);
    while (stack.length) {
      const c = stack.pop()!;
      const x = c % w, y = Math.floor(c / w);
      const nb = [x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1, y > 0 ? c - w : -1, y < h - 1 ? c + w : -1];
      for (const n of nb) {
        if (n >= 0 && !visited[n] && biomes[n] === biome) { visited[n] = 1; stack.push(n); }
      }
    }
  }
  void OCEAN_LEVEL;
  return counts;
}

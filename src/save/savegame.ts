/**
 * Persistenz als JSON (Download/Import + localStorage in der UI).
 * Die Welt wird vollständig (Felder/Biome/Geologie) gespeichert — Laden
 * erzeugt sie NICHT neu aus dem Seed, die gespielte Welt bleibt identisch.
 */
import { generateStarSystem, type StarSystem } from '../system/starSystem';
import { planetToWorldParams, planetSeedString } from '../planet/planetAdapter';
import { generateWorld, recomputeWorldStats, type GeneratedWorld } from '../worldgen/generator';
import type { WorldGenParams } from '../worldgen/params';
import type { FieldMaps } from '../worldgen/fields';
import type { LocalMap } from '../local/localMap';
import { expandLandingTile } from '../local/localMap';
import { newColony, type ColonyState } from '../colony/simulation';
import { refreshPlanetNetwork } from '../planet/planetNetwork';

export interface SerializedWorld {
  params: WorldGenParams;
  seedRaw: string;
  width: number;
  height: number;
  elevation: number[];
  rainfall: number[];
  temperature: number[];
  drainage: number[];
  volcanism: number[];
  savagery: number[];
  biomes: string[];
  river: number[];
  lake: number[];
  geology: GeneratedWorld['geology'];
  affinity: number[];
  subregions: number[];
  peaks: number[];
  volcanoes: number[];
  mountainCaves: number[];
  otherCaves: number[];
  attempts: number;
  rejectionLog: string[];
}

export interface ColonyRecord {
  /** Welt-Tile-Index des Landeplatzes (eindeutig pro Welt). */
  tileIndex: number;
  local: LocalMap;
  colony: ColonyState;
}

export interface GameState {
  version: 1;
  systemSeed: string;
  system: StarSystem;
  selectedPlanetId: number | null;
  world: SerializedWorld | null;
  /** Alle gegründeten Kolonien dieser Welt (persistent, mehrere möglich). */
  colonies: ColonyRecord[];
  /** Index in `colonies[]` der aktuell geöffneten Kolonie (null = keine). */
  activeColonyIndex: number | null;
  // --- Legacy-Felder (v1-Einkolonien-Spielstände) ---
  /** @deprecated durch `colonies[active].tileIndex` ersetzt; nur für Migration. */
  landingTileIndex?: number | null;
  /** @deprecated durch `colonies[active].local`; nur für Migration. */
  local?: LocalMap | null;
  /** @deprecated durch `colonies[active].colony`; nur für Migration. */
  colony?: ColonyState | null;
}

/** Aktive Kolonie (oder null). */
export function activeColony(state: GameState): ColonyRecord | null {
  if (state.activeColonyIndex === null) return null;
  return state.colonies[state.activeColonyIndex] ?? null;
}

export function newGame(systemSeed: string): GameState {
  return {
    version: 1,
    systemSeed,
    system: generateStarSystem(systemSeed),
    selectedPlanetId: null,
    world: null,
    colonies: [],
    activeColonyIndex: null,
    landingTileIndex: null,
    local: null,
    colony: null,
  };
}

export function serializeWorld(w: GeneratedWorld, seedRaw: string): SerializedWorld {
  return {
    params: w.params,
    seedRaw,
    width: w.fields.width, height: w.fields.height,
    elevation: Array.from(w.fields.elevation),
    rainfall: Array.from(w.fields.rainfall),
    temperature: Array.from(w.fields.temperature),
    drainage: Array.from(w.fields.drainage),
    volcanism: Array.from(w.fields.volcanism),
    savagery: Array.from(w.fields.savagery),
    biomes: [...w.biomes],
    river: Array.from(w.river),
    lake: Array.from(w.lake),
    geology: w.geology,
    affinity: Array.from(w.affinity),
    subregions: Array.from(w.subregions),
    peaks: w.peaks,
    volcanoes: w.volcanoes,
    mountainCaves: w.mountainCaves,
    otherCaves: w.otherCaves,
    attempts: w.attempts,
    rejectionLog: [...w.rejectionLog],
  };
}

export function deserializeWorld(s: SerializedWorld): GeneratedWorld {
  const fields: FieldMaps = {
    width: s.width, height: s.height,
    elevation: Int32Array.from(s.elevation),
    rainfall: Int32Array.from(s.rainfall),
    temperature: Int32Array.from(s.temperature),
    drainage: Int32Array.from(s.drainage),
    volcanism: Int32Array.from(s.volcanism),
    savagery: Int32Array.from(s.savagery),
  };
  const world: Omit<GeneratedWorld, 'stats'> = {
    params: s.params,
    seeds: { raw: s.seedRaw, world: 0, history: 0, name: 0, creature: 0 },
    fields,
    biomes: s.biomes as GeneratedWorld['biomes'],
    river: Uint8Array.from(s.river),
    lake: Uint8Array.from(s.lake),
    geology: s.geology,
    affinity: Int16Array.from(s.affinity),
    subregions: Int32Array.from(s.subregions),
    peaks: s.peaks,
    volcanoes: s.volcanoes,
    mountainCaves: s.mountainCaves,
    otherCaves: s.otherCaves,
    attempts: s.attempts,
    rejectionLog: s.rejectionLog as GeneratedWorld['rejectionLog'],
  };
  return { ...world, stats: recomputeWorldStats(world) };
}

/**
 * Erzeugt die Welt des gewählten Planeten deterministisch aus System-Seed.
 * Kolonien bleiben erhalten, wenn dieselbe Welt erneut betreten wird
 * (gleicher Seed → gleiche Welt); bei anderem Planeten startet die Liste
 * neu (Kolonien gehören zur Welt, in der sie gegründet wurden).
 */
export function enterPlanet(state: GameState, planetId: number): GeneratedWorld {
  const planet = state.system.planets.find((p) => p.id === planetId);
  if (!planet) throw new Error(`Planet ${planetId} existiert nicht`);
  state.selectedPlanetId = planetId;
  const params = planetToWorldParams(planet);
  const seedRaw = planetSeedString(state.systemSeed, planetId);
  const world = generateWorld(params, seedRaw);
  const newWorld = serializeWorld(world, seedRaw);
  const sameWorld = state.world?.seedRaw === newWorld.seedRaw;
  state.world = newWorld;
  if (!sameWorld) {
    state.colonies = [];
    state.activeColonyIndex = null;
  } else if (!state.colonies.some((c) => c.tileIndex === state.activeColonyIndex)) {
    // aktiver Zeiger bleibt gültig (Index-basiert), nichts zu tun
  }
  state.landingTileIndex = activeColony(state)?.tileIndex ?? null;
  state.local = activeColony(state)?.local ?? null;
  state.colony = activeColony(state)?.colony ?? null;
  return world;
}

/**
 * Kolonie am Tile gründen (oder bestehende am selben Tile öffnen —
 * idempotent, kein Überschreiben). Frühere Kolonien bleiben persistent.
 * Danach Planetennetz auffrischen (Tor-Status aller Kolonien).
 */
export function landAt(state: GameState, tileIndex: number): LocalMap {
  if (!state.world) throw new Error('Keine Welt geladen');
  const world = deserializeWorld(state.world);
  const existingIdx = state.colonies.findIndex((c) => c.tileIndex === tileIndex);
  let record: ColonyRecord;
  if (existingIdx >= 0) {
    state.activeColonyIndex = existingIdx;
    record = state.colonies[existingIdx];
  } else {
    const local = expandLandingTile(world, tileIndex);
    record = { tileIndex, local, colony: newColony() };
    state.colonies.push(record);
    state.activeColonyIndex = state.colonies.length - 1;
  }
  state.landingTileIndex = record.tileIndex;
  state.local = record.local;
  state.colony = record.colony;
  refreshPlanetNetwork(
    state.colonies.map((c) => ({ local: c.local, colony: c.colony })),
    world.seeds.world,
  );
  return record.local;
}

export function serializeGame(state: GameState): string {
  return JSON.stringify(state);
}

export function deserializeGame(json: string): GameState {
  const parsed = JSON.parse(json) as GameState;
  if (parsed.version !== 1) throw new Error(`Unbekannte Speicher-Version: ${(parsed as { version?: unknown }).version}`);
  if (!parsed.systemSeed || !parsed.system) throw new Error('Ungültiger Spielstand: System fehlt');
  if (!Array.isArray(parsed.colonies)) parsed.colonies = [];
  if (parsed.activeColonyIndex === undefined) parsed.activeColonyIndex = null;
  // v1-Einkolonien-Stand migrieren: legacy-Felder -> colonies[0].
  if (!parsed.colonies.length && parsed.local && parsed.colony && typeof parsed.landingTileIndex === 'number') {
    parsed.colonies = [{
      tileIndex: parsed.landingTileIndex,
      local: parsed.local,
      colony: parsed.colony,
    }];
    parsed.activeColonyIndex = 0;
  }
  syncLegacyFields(parsed);
  return parsed;
}

/** Legacy-Felder auf die aktive Kolonie zeigen lassen (UI/Rückwärtskompat). */
export function syncLegacyFields(state: GameState): void {
  const active = activeColony(state);
  state.landingTileIndex = active?.tileIndex ?? null;
  state.local = active?.local ?? null;
  state.colony = active?.colony ?? null;
}

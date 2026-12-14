import { describe, it, expect } from 'vitest';
import { generateWorld } from '../src/worldgen/generator';
import { POCKET_REGION } from '../src/worldgen/params';
import {
  newGame, enterPlanet, landAt, serializeGame, deserializeGame,
  activeColony, type GameState,
} from '../src/save/savegame';
import { placeBuilding, placeRoad } from '../src/colony/simulation';

function setupTwoColonies(): { state: GameState; world: ReturnType<typeof generateWorld> } {
  const state = newGame('multi-seed');
  const planet = state.system.planets.find((p) => p.landable)!;
  const world = enterPlanet(state, planet.id);
  const landTiles = world.biomes
    .map((b, i) => (b !== 'OCEAN' && b !== 'GLACIER' ? i : -1))
    .filter((i) => i >= 0);
  landAt(state, landTiles[0]);
  // etwas in Kolonie 1 bauen (prüft Persistenz, nicht nur Existenz)
  const rec1 = activeColony(state)!;
  const hut = rec1.local.tiles.find((t) => t.water === 'NONE' && t.x >= world.fields.width - 30);
  if (hut) placeBuilding(rec1.colony, rec1.local, 'HABITAT', hut.x, hut.y);
  expect(rec1.colony.buildings.length).toBeGreaterThan(0);
  landAt(state, landTiles[1]);
  return { state, world };
}

describe('Mehrere Kolonien persistent (Bugfix: Neugründung überschreibt nicht)', () => {
  it('Zweite Landung behält erste Kolonie (Gebäude + Ressourcen bleiben)', () => {
    const { state } = setupTwoColonies();
    expect(state.colonies).toHaveLength(2);
    expect(state.colonies[0].colony.buildings.length).toBeGreaterThan(0);
    expect(state.colonies[0].tileIndex).not.toBe(state.colonies[1].tileIndex);
    // Aktive Kolonie ist die zweite; Legacy-Felder zeigen auf sie (UI-Kompat).
    expect(activeColony(state)?.tileIndex).toBe(state.colonies[1].tileIndex);
    expect(state.local).toBe(state.colonies[1].local);
    expect(state.colony).toBe(state.colonies[1].colony);
  });

  it('Erneutes Landen am selben Tile öffnet statt neu zu gründen (idempotent)', () => {
    const { state } = setupTwoColonies();
    const before = state.colonies.length;
    const firstTile = state.colonies[0].tileIndex;
    const local = landAt(state, firstTile);
    expect(state.colonies).toHaveLength(before);
    expect(activeColony(state)?.tileIndex).toBe(firstTile);
    expect(local.parentTileIndex).toBe(firstTile);
    // Gebäude der ersten Kolonie sind noch da.
    expect(activeColony(state)!.colony.buildings.length).toBeGreaterThan(0);
  });

  it('Dieselbe Welt erneut betreten behält Kolonien; anderer Planet startet Liste neu', () => {
    const { state } = setupTwoColonies();
    const planetId = state.selectedPlanetId!;
    const before = state.colonies.length;
    enterPlanet(state, planetId); // gleiche Welt (deterministisch gleicher Seed)
    expect(state.colonies).toHaveLength(before);
    const other = state.system.planets.find((p) => p.landable && p.id !== planetId);
    if (other) {
      enterPlanet(state, other.id);
      expect(state.colonies).toHaveLength(0);
      expect(state.activeColonyIndex).toBeNull();
    }
  });

  it('Save/Load-Roundtrip erhält beide Kolonien + Netz-Status', () => {
    const { state } = setupTwoColonies();
    // Tor in Kolonie 2: Straße an den rechten Rand
    const rec2 = state.colonies[1];
    for (let x = rec2.local.width - 1; x >= rec2.local.width - 3; x--) {
      expect(placeRoad(rec2.colony, rec2.local, x, 6).ok).toBe(true);
    }
    const loaded = deserializeGame(serializeGame(state));
    expect(loaded.colonies).toHaveLength(2);
    expect(loaded.colonies[0].colony.buildings.length).toBe(state.colonies[0].colony.buildings.length);
    expect(loaded.colonies[1].colony.roads.length).toBe(3);
    expect(activeColony(loaded)?.tileIndex).toBe(state.colonies[1].tileIndex);
  });

  it('Alte v1-Einkolonie-Stände werden migriert (legacy -> colonies[0])', () => {
    const { state } = setupTwoColonies();
    const legacy = JSON.parse(serializeGame(state)) as Record<string, unknown>;
    delete legacy.colonies;
    delete legacy.activeColonyIndex;
    const loaded = deserializeGame(JSON.stringify(legacy));
    expect(loaded.colonies).toHaveLength(1);
    expect(loaded.activeColonyIndex).toBe(0);
    expect(loaded.colonies[0].tileIndex).toBe(state.landingTileIndex);
  });
});

import { describe, it, expect } from 'vitest';
import { generateWorld, type GeneratedWorld } from '../src/worldgen/generator';
import { MEDIUM_REGION, POCKET_REGION } from '../src/worldgen/params';
import { expandLandingTile } from '../src/local/localMap';

function waterCounts(w: GeneratedWorld, idx: number): Record<string, number> {
  const local = expandLandingTile(w, idx);
  const c: Record<string, number> = {};
  for (const t of local.tiles) c[t.water] = (c[t.water] ?? 0) + 1;
  return c;
}

const DIRS8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const;

function* neighborIdxs(w: GeneratedWorld, i: number) {
  const { width: gw, height: gh } = w.fields;
  const x = i % gw, y = Math.floor(i / gw);
  for (const [dx, dy] of DIRS8) {
    const nx = x + dx, ny = y + dy;
    if (nx >= 0 && ny >= 0 && nx < gw && ny < gh) yield ny * gw + nx;
  }
}

describe('Wasser in der lokalen Karte (Landeplatz am Gewässer)', () => {
  it('Jedes See-Elterntile erzeugt sichtbare Seezellen', () => {
    for (const [params, seed] of [[POCKET_REGION, 'seed-alpha'], [MEDIUM_REGION, 'seed-medium']] as const) {
      const w = generateWorld(params, seed);
      let lakes = 0;
      for (let i = 0; i < w.biomes.length; i++) {
        if (!w.lake[i] || w.biomes[i] === 'OCEAN') continue;
        if (++lakes > 40) break; // Stichprobe reicht (Expansion ist teuer)
        const c = waterCounts(w, i);
        expect(c['LAKE'] ?? 0, `${seed} lake tile ${i}`).toBeGreaterThan(0);
        // ... aber kein Flut: See bleibt ein Teich in der Mitte (Radius 9–13).
        expect(c['LAKE'] ?? 0, `${seed} lake tile ${i}`).toBeLessThan(900);
      }
      expect(lakes).toBeGreaterThan(0);
    }
  }, 120_000);

  it('Jedes Fluss-Elterntile erzeugt Flusszellen (Mäander)', () => {
    for (const [params, seed] of [[POCKET_REGION, 'seed-alpha'], [MEDIUM_REGION, 'seed-medium']] as const) {
      const w = generateWorld(params, seed);
      let rivers = 0;
      for (let i = 0; i < w.biomes.length; i++) {
        if (!w.river[i] || w.biomes[i] === 'OCEAN' || w.lake[i]) continue;
        if (++rivers > 40) break;
        const c = waterCounts(w, i);
        expect(c['RIVER'] ?? 0, `${seed} river tile ${i}`).toBeGreaterThan(0);
      }
      expect(rivers).toBeGreaterThan(0);
    }
  }, 120_000);

  it('Küsten-Landeplatz (Ozean-Nachbar) zeigt Ozeanzellen', () => {
    const w = generateWorld(MEDIUM_REGION, 'seed-medium');
    let checked = 0;
    for (let i = 0; i < w.biomes.length && checked < 25; i++) {
      if (w.biomes[i] === 'OCEAN') continue;
      const hasOceanNeighbor = [...neighborIdxs(w, i)].some((n) => w.biomes[n] === 'OCEAN');
      if (!hasOceanNeighbor) continue;
      checked++;
      const c = waterCounts(w, i);
      expect(c['OCEAN'] ?? 0, `coast tile ${i} elev=${w.fields.elevation[i]}`).toBeGreaterThan(0);
    }
    expect(checked).toBeGreaterThan(0);
  }, 120_000);

  it('Landtile neben einem Fluss zeigt den Durchfluss', () => {
    const w = generateWorld(MEDIUM_REGION, 'seed-medium');
    let checked = 0;
    for (let i = 0; i < w.biomes.length && checked < 25; i++) {
      if (w.river[i] || w.lake[i] || w.biomes[i] === 'OCEAN') continue;
      const hasRiverNeighbor = [...neighborIdxs(w, i)].some((n) => !!w.river[n]);
      if (!hasRiverNeighbor) continue;
      checked++;
      const c = waterCounts(w, i);
      expect(c['RIVER'] ?? 0, `river-neighbor tile ${i}`).toBeGreaterThan(0);
    }
    expect(checked).toBeGreaterThan(0);
  }, 120_000);

  it('Landtile neben einem See zeigt See-Uferwasser', () => {
    const w = generateWorld(MEDIUM_REGION, 'seed-medium');
    let checked = 0;
    for (let i = 0; i < w.biomes.length && checked < 25; i++) {
      if (w.lake[i] || w.biomes[i] === 'OCEAN') continue;
      const hasLakeNeighbor = [...neighborIdxs(w, i)].some((n) => !!w.lake[n]);
      if (!hasLakeNeighbor) continue;
      checked++;
      const c = waterCounts(w, i);
      expect((c['LAKE'] ?? 0) + (c['OCEAN'] ?? 0), `lake-neighbor tile ${i}`).toBeGreaterThan(0);
    }
    expect(checked).toBeGreaterThan(0);
  }, 120_000);
});

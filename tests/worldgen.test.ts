import { describe, it, expect } from 'vitest';
import { generateWorld, WorldGenerationError } from '../src/worldgen/generator';
import { POCKET_REGION, MEDIUM_REGION, type WorldGenParams } from '../src/worldgen/params';
import { fnv1a } from '../src/core/util';

describe('Weltgenerierung (DF-Treiber mit provisorischem Feldkern)', () => {
  it('POCKET REGION: deterministisch über Seeds', () => {
    const a = generateWorld(POCKET_REGION, 'seed-alpha');
    const b = generateWorld(POCKET_REGION, 'seed-alpha');
    expect(fnv1a(a.fields.elevation)).toEqual(fnv1a(b.fields.elevation));
    expect(fnv1a(a.fields.rainfall)).toEqual(fnv1a(b.fields.rainfall));
    expect(a.biomes).toEqual(b.biomes);
    expect(a.attempts).toBe(b.attempts);
  });

  it('POCKET REGION: anderer Seed => andere Welt', () => {
    const a = generateWorld(POCKET_REGION, 'seed-alpha');
    const b = generateWorld(POCKET_REGION, 'seed-beta');
    expect(fnv1a(a.fields.elevation)).not.toEqual(fnv1a(b.fields.elevation));
  });

  it('POCKET REGION: Felder in Param-Bereichen, Peaks/Vulkane gesetzt', () => {
    const w = generateWorld(POCKET_REGION, 'seed-alpha');
    expect(w.fields.width).toBe(17);
    for (const v of w.fields.elevation) expect(v).toBeGreaterThanOrEqual(1);
    for (const v of w.fields.elevation) expect(v).toBeLessThanOrEqual(400);
    expect(w.peaks.length).toBeGreaterThanOrEqual(POCKET_REGION.peakNumberMin);
    for (const i of w.peaks) expect(w.fields.elevation[i]).toBe(400);
    expect(w.volcanoes.length).toBeGreaterThanOrEqual(POCKET_REGION.volcanoMin);
    expect(w.stats.peaks).toBeGreaterThanOrEqual(1);
  });

  it('MEDIUM REGION: generiert und besteht Rejection (129x129)', () => {
    const w = generateWorld(MEDIUM_REGION, 'seed-medium');
    expect(w.fields.width).toBe(129);
    expect(w.stats.peaks).toBeGreaterThanOrEqual(MEDIUM_REGION.peakNumberMin);
    expect(w.stats.volcanoes).toBeGreaterThanOrEqual(MEDIUM_REGION.volcanoMin);
    expect(w.stats.riverCount).toBeGreaterThanOrEqual(MEDIUM_REGION.riverMins[0] > 0 ? 1 : 0);
    // Biome-Zaehlung konsistent:
    const total = Object.values(w.stats.biomeTiles).reduce((a, b) => a + b, 0);
    expect(total).toBe(129 * 129);
  }, 120_000);

  it('Unmögliche Parameter werden mit DF-Rejection-Grund abgelehnt', () => {
    const impossible: WorldGenParams = {
      ...POCKET_REGION,
      // 17x17=289 Tiles koennen nie 10000 Hochband-Tiles haben.
      elevationRanges: [0, 0, 10000],
    };
    let err: unknown = null;
    try {
      generateWorld(impossible, 'seed-x', { maxAttempts: 3 });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(WorldGenerationError);
    expect((err as WorldGenerationError).reason).toBe('HIGH ELEVATION REJECTION');
    expect((err as WorldGenerationError).log.length).toBe(3);
  });

  it('Status-Phasen werden in DF-Reihenfolge gemeldet', () => {
    const seen: string[] = [];
    generateWorld(POCKET_REGION, 'seed-phases', { onStatus: (s) => seen.push(s) });
    const idx = (s: string) => seen.indexOf(s);
    expect(idx('Preparing elevation...')).toBeGreaterThanOrEqual(0);
    expect(idx('Preparing elevation...')).toBeLessThan(idx('Setting temperature...'));
    expect(idx('Setting temperature...')).toBeLessThan(idx('Running rivers...'));
    expect(idx('Running rivers...')).toBeLessThan(idx('Forming lakes and minerals...'));
    expect(idx('Placing caves...')).toBeLessThan(idx('Prehistory init...'));
  });
});

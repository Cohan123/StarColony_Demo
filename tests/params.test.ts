import { describe, it, expect } from 'vitest';
import { POCKET_REGION, MEDIUM_REGION, serializeParams } from '../src/worldgen/params';

describe('DF-Presets (verbatim aus Laufzeit-Exporten)', () => {
  it('POCKET REGION Werte', () => {
    expect(POCKET_REGION.dimX).toBe(17);
    expect(POCKET_REGION.dimY).toBe(17);
    expect(POCKET_REGION.elevation).toEqual([1, 400, 52, 52]);
    expect(POCKET_REGION.rainfall).toEqual([0, 100, 26, 26]);
    expect(POCKET_REGION.temperature).toEqual([25, 75, 26, 26]);
    expect(POCKET_REGION.siteCap).toBe(18);
    expect(POCKET_REGION.totalCivNumber).toBe(5);
    expect(POCKET_REGION.elevationRanges).toEqual([36, 72, 36]);
    expect(POCKET_REGION.rainRanges).toEqual([0, 0, 0]);
    expect(POCKET_REGION.riverMins).toEqual([1, 1]);
  });

  it('MEDIUM REGION Werte', () => {
    expect(MEDIUM_REGION.dimX).toBe(129);
    expect(MEDIUM_REGION.elevation).toEqual([1, 400, 401, 401]);
    expect(MEDIUM_REGION.rainfall).toEqual([0, 100, 200, 200]);
    expect(MEDIUM_REGION.siteCap).toBe(1040);
    expect(MEDIUM_REGION.totalCivNumber).toBe(40);
    expect(MEDIUM_REGION.elevationRanges).toEqual([2080, 4160, 2080]);
    expect(MEDIUM_REGION.regionCounts.FOREST).toEqual([1040, 3, 3]);
    expect(MEDIUM_REGION.regionCounts.MOUNTAINS).toEqual([2080, 2, 2]);
    expect(MEDIUM_REGION.regionCounts.GLACIER).toEqual([0, 0, 0]);
    expect(MEDIUM_REGION.riverMins).toEqual([100, 100]);
    expect(MEDIUM_REGION.beastEndYearMin).toBe(200);
    // Unveränderte Felder gegenüber POCKET:
    expect(MEDIUM_REGION.endYear).toBe(POCKET_REGION.endYear);
    expect(MEDIUM_REGION.embarkPoints).toBe(POCKET_REGION.embarkPoints);
    expect(MEDIUM_REGION.cavernLayerCount).toBe(POCKET_REGION.cavernLayerCount);
  });

  it('Serialisierung im DF-Exportformat', () => {
    const text = serializeParams(POCKET_REGION);
    expect(text).toContain('[WORLD_GEN]');
    expect(text).toContain('[TITLE:POCKET REGION]');
    expect(text).toContain('[DIM:17:17]');
    expect(text).toContain('[ELEVATION:1:400:52:52]');
    expect(text).toContain('[REGION_COUNTS:FOREST:0:0:0]');
    expect(text).toContain('[ELEVATION_RANGES:36:72:36]');
    const medium = serializeParams(MEDIUM_REGION);
    expect(medium).toContain('[DIM:129:129]');
    expect(medium).toContain('[REGION_COUNTS:MOUNTAINS:2080:2:2]');
    expect(medium).toContain('[RIVER_MINS:100:100]');
  });
});

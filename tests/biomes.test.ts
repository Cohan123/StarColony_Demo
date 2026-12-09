import { describe, it, expect } from 'vitest';
import { classifyBiome, isFreezing, type TileFields } from '../src/worldgen/biomes';

function tile(p: Partial<TileFields>): TileFields {
  return {
    elevation: 150, rainfall: 40, temperature: 55,
    drainage: 50, volcanism: 10, savagery: 10, ...p,
  };
}

describe('Biom-Klassifikation (DF-Hilfetext-Bedingungen)', () => {
  it('Ozean bei niedriger Elevation', () => {
    expect(classifyBiome(tile({ elevation: 10 }))).toBe('OCEAN');
    expect(classifyBiome(tile({ elevation: 20 }))).toBe('OCEAN');
  });

  it('Gebirge im Hochband (300–400)', () => {
    expect(classifyBiome(tile({ elevation: 350 }))).toBe('MOUNTAINS');
    expect(classifyBiome(tile({ elevation: 400 }))).toBe('MOUNTAINS');
  });

  it('Gletscher/Tundra bei freezing', () => {
    expect(isFreezing(30)).toBe(true);
    expect(isFreezing(60)).toBe(false);
    expect(classifyBiome(tile({ temperature: 28, drainage: 90 }))).toBe('GLACIER');
    expect(classifyBiome(tile({ temperature: 28, drainage: 40 }))).toBe('TUNDRA');
  });

  it('Sumpf: mid-elev, mid-high rain, low drainage, non-freezing', () => {
    expect(classifyBiome(tile({ rainfall: 60, drainage: 20 }))).toBe('SWAMP');
  });

  it('Wüste: very low rainfall', () => {
    expect(classifyBiome(tile({ rainfall: 10 }))).toBe('DESERT');
  });

  it('Wald: high rain + high drainage', () => {
    expect(classifyBiome(tile({ rainfall: 80, drainage: 80 }))).toBe('FOREST');
  });

  it('Grasland: low-mid rain + low-mid drainage', () => {
    expect(classifyBiome(tile({ rainfall: 40, drainage: 50 }))).toBe('GRASSLAND');
  });

  it('Hügelland: low-mid rain + high drainage', () => {
    expect(classifyBiome(tile({ rainfall: 40, drainage: 80 }))).toBe('HILLS');
  });
});

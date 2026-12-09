import { describe, it, expect } from 'vitest';
import { Rng, deriveSeeds, randomSeedString } from '../src/core/rng';

describe('Rng', () => {
  it('ist deterministisch für gleichen Seed', () => {
    const a = new Rng(12345);
    const b = new Rng(12345);
    const seqA = Array.from({ length: 20 }, () => a.nextInt(0, 1000000));
    const seqB = Array.from({ length: 20 }, () => b.nextInt(0, 1000000));
    expect(seqA).toEqual(seqB);
  });

  it('verschiedene Seeds erzeugen verschiedene Folgen', () => {
    const a = new Rng(1);
    const b = new Rng(2);
    expect(a.nextFloat()).not.toEqual(b.nextFloat());
  });

  it('fork ist stabil und unabhängig vom Aufrufer-Zustand danach', () => {
    const a = new Rng(99);
    const f1 = a.fork('x').nextInt(0, 1_000_000);
    const c = new Rng(99);
    const f2 = c.fork('x').nextInt(0, 1_000_000);
    expect(f1).toEqual(f2);
  });
});

describe('Seeds', () => {
  it('deriveSeeds ist deterministisch mit 4 Streams', () => {
    const s1 = deriveSeeds('test-seed');
    const s2 = deriveSeeds('test-seed');
    expect(s1).toEqual(s2);
    expect(new Set([s1.world, s1.history, s1.name, s1.creature]).size).toBe(4);
  });

  it('randomSeedString hat DF-Format (22 Zeichen)', () => {
    const s = randomSeedString(new Rng(7));
    expect(s).toMatch(/^[A-Za-z0-9+/]{22}$/);
  });
});

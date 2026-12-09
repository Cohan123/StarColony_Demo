import { describe, it, expect } from 'vitest';
import { generateStarSystem, habitabilityScore } from '../src/system/starSystem';
import { planetToWorldParams, planetSeedString } from '../src/planet/planetAdapter';

describe('Sonnensystem', () => {
  it('deterministisch über Seeds', () => {
    const a = generateStarSystem('uranus-42');
    const b = generateStarSystem('uranus-42');
    expect(a).toEqual(b);
    const c = generateStarSystem('uranus-43');
    expect(c.planets.map((p) => p.name)).not.toEqual(a.planets.map((p) => p.name));
  });

  it('Planeteneigenschaften in plausiblen Bereichen', () => {
    const s = generateStarSystem('uranus-42');
    expect(s.planets.length).toBeGreaterThanOrEqual(4);
    for (const p of s.planets) {
      expect(p.gravity).toBeGreaterThan(0);
      expect(p.meanTempK).toBeGreaterThan(50);
      expect(p.tectonicActivity).toBeGreaterThanOrEqual(0);
      expect(p.tectonicActivity).toBeLessThanOrEqual(100);
      expect(p.hydrology).toBeGreaterThanOrEqual(0);
      expect(habitabilityScore(p)).toBeGreaterThanOrEqual(0);
    }
    // Orbit steigt mit der Reihenfolge.
    for (let i = 1; i < s.planets.length; i++) {
      expect(s.planets[i].orbitAU).toBeGreaterThan(s.planets[i - 1].orbitAU);
    }
  });

  it('Adapter bildet Planeten-Felder auf DF-Skalen ab', () => {
    const s = generateStarSystem('uranus-42');
    const planet = s.planets.find((p) => p.landable) ?? s.planets[0];
    const params = planetToWorldParams(planet);
    expect(params.temperature[1]).toBeGreaterThan(params.temperature[0]);
    expect(params.rainfall[1]).toBeGreaterThanOrEqual(10);
    expect(params.rainfall[1]).toBeLessThanOrEqual(100);
    expect(params.elevation[1]).toBeGreaterThanOrEqual(320);
    expect(params.elevation[1]).toBeLessThanOrEqual(400);
    expect(params.volcanism[1]).toBeLessThanOrEqual(100);
    if (params.volcanism[1] < 100) expect(params.volcanoMin).toBe(0);
    expect(planetSeedString('s', 3)).toBe('s:planet:3');
  });
});

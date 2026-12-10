import { describe, it, expect } from 'vitest';
import { oreTierFor, ORE_TIER_LABELS_DE, ORE_TIER_COLORS } from '../src/ui/resources';

describe('Erz-Stufen (Ressourcen-Hervorhebung)', () => {
  it('Schwellen: abbaubar ab 40, gut ab 60, reich ab 80', () => {
    expect(oreTierFor(0)).toBe('none');
    expect(oreTierFor(39)).toBe('none');
    expect(oreTierFor(40)).toBe('low');
    expect(oreTierFor(59)).toBe('low');
    expect(oreTierFor(60)).toBe('mid');
    expect(oreTierFor(79)).toBe('mid');
    expect(oreTierFor(80)).toBe('high');
    expect(oreTierFor(100)).toBe('high');
  });

  it('Jede sichtbare Stufe hat Label und Farbe; Farben sind stufenweise verschieden', () => {
    for (const tier of ['low', 'mid', 'high'] as const) {
      expect(ORE_TIER_LABELS_DE[tier].length).toBeGreaterThan(0);
      expect(ORE_TIER_COLORS[tier]).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(new Set(Object.values(ORE_TIER_COLORS)).size).toBe(3);
  });
});

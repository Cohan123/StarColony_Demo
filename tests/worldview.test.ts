import { describe, it, expect } from 'vitest';
import { colonyMarkerRadius } from '../src/ui/worldView';

describe('Kolonie-Symbol auf der Planet/Embark-Karte', () => {
  it('Marker bleibt bei kleinen Zellen sichtbar und wächst mit, gedeckelt bei Zoom', () => {
    // MEDIUM-Fit: Zelle ~4,8px -> Radius 5 (10px Symbolbreite)
    expect(colonyMarkerRadius(616 / 129)).toBe(5);
    expect(colonyMarkerRadius(4)).toBe(5);
    // POCKET-Fit: Zelle ~36px -> Deckel 16
    expect(colonyMarkerRadius(36)).toBe(16);
    expect(colonyMarkerRadius(200)).toBe(16);
    // Dazwischen proportional
    expect(colonyMarkerRadius(12)).toBeCloseTo(10.8);
    expect(colonyMarkerRadius(10)).toBe(9);
  });
});

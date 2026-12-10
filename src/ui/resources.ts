/**
 * Erz-Stufen der Koloniekarte — rein logisch (Zeichnen: colonyView).
 *
 * Abbaubar (Mine) ist eine Zelle ab Erzreichtum 40 (Simulationsregel in
 * `colony/simulation.ts`). Darauf aufbauend drei sichtbare Stufen, damit
 * Vorkommen auf der texturierten Karte sofort ins Auge fallen:
 *
 *   Stufe    Reichtum   Anzeige (Oberfläche)          Anzeige (Untergrund)
 *   none     < 40       —                             —
 *   low      40–59      kleiner Bernstein-Rhombus     Bernstein-Punkt
 *   mid      60–79      großer Rhombus + Satellit     größerer Bernstein-Punkt
 *   high     80–100     leuchtender Cyan-Rhombus      Cyan-KristallsSplitte
 *
 * Zusätzlich schaltet das Ressourcen-Overlay (Panel) helle Baken-Ringe
 * um alle abbaubaren Zellen, damit Lagerstätten flächig erkennbar sind.
 */

export type OreTier = 'none' | 'low' | 'mid' | 'high';

export function oreTierFor(richness: number): OreTier {
  if (richness >= 80) return 'high';
  if (richness >= 60) return 'mid';
  if (richness >= 40) return 'low';
  return 'none';
}

export const ORE_TIER_LABELS_DE: Record<Exclude<OreTier, 'none'>, string> = {
  low: 'Erz mäßig (40–59)',
  mid: 'Erz gut (60–79)',
  high: 'Erz reich (80+)',
};

/** Tier-Farbe für Marker/Baken (Oberfläche und Untergrund einheitlich). */
export const ORE_TIER_COLORS: Record<Exclude<OreTier, 'none'>, string> = {
  low: '#d97706',
  mid: '#f59e0b',
  high: '#22d3ee',
};

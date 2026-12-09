/**
 * Brücke Sonnensystem -> DF-Weltgen-Parameter (Spiel-Design, kein DF-Beleg).
 *
 * Die Basis-Presets (POCKET/MEDIUM) sind die exakten DF-Exportwerte.
 * Planeteneigenschaften skalieren daraus die Felder:
 * - Radius -> Kartenklasse (kleiner Planet = POCKET 17x17, sonst MEDIUM 129x129)
 * - Temperatur -> TEMPERATURE-Bereich (Zentrum aus mittlerer Planetentemp.)
 * - Hydrologie/Atmosphäre -> RAINFALL-Obergrenze
 * - Gravitation -> ELEVATION-Obergrenze (leichte Gravity = höhere Berge)
 * - Tektonik -> VOLCANISM-Obergrenze (unter 100 kein Vulkan-Minimum)
 * - Erzreichtum -> MINERAL_SCARCITY (umgekehrt)
 * Seeds: deterministisch aus System-Seed + Planeten-ID abgeleitet.
 */
import { clamp, roundClamp } from '../core/util';
import { MEDIUM_REGION, POCKET_REGION, type WorldGenParams } from '../worldgen/params';
import type { Planet } from '../system/starSystem';

export function planetSeedString(systemSeed: string, planetId: number): string {
  return `${systemSeed}:planet:${planetId}`;
}

function cloneParams(p: WorldGenParams): WorldGenParams {
  return JSON.parse(JSON.stringify(p)) as WorldGenParams;
}

export function planetToWorldParams(planet: Planet): WorldGenParams {
  const base = planet.radiusKm < 6371 * 0.9 ? POCKET_REGION : MEDIUM_REGION;
  const p = cloneParams(base);
  p.title = `${planet.name} (${base.title})`;

  // Temperaturbereich um planetare Mitteltemperatur (DF-Skala 0..100 gedanklich;
  // Presets nutzen 25..75). Zentrum: 50 bei 15°C, +0,5 pro °C.
  const meanC = planet.meanTempK - 273;
  const center = clamp(50 + meanC * 0.5, 28, 72);
  p.temperature = [roundClamp(center - 12, 5, 95), roundClamp(center + 12, 5, 95), p.temperature[2], p.temperature[3]];
  if (p.temperature[1] <= p.temperature[0]) p.temperature[1] = p.temperature[0] + 5;

  // Niederschlag nach Hydrologie/Atmosphäre.
  const rainMax = planet.atmosphere === 'NONE' ? 10 : roundClamp(15 + planet.hydrology * 0.85, 10, 100);
  p.rainfall = [0, rainMax, p.rainfall[2], p.rainfall[3]];

  // Berge nach Gravitation (niedrige g -> höhere Max-Elevation; Boden 320
  // damit das Hochband 300-400 erreichbar bleibt).
  const elevMax = clamp(Math.round(400 / Math.sqrt(Math.max(0.05, planet.gravity))), 320, 400);
  p.elevation = [p.elevation[0], elevMax, p.elevation[2], p.elevation[3]];

  // Vulkanismus nach Tektonik. Unter Plateaubreite kein Vulkan-Minimum,
  // sonst wäre LACK OF VOLCANOS unvermeidlich.
  const volcMax = roundClamp(planet.tectonicActivity, 10, 100);
  p.volcanism = [0, volcMax, p.volcanism[2], p.volcanism[3]];
  if (volcMax < 100) p.volcanoMin = 0;

  // Mineralien: reicher Planet => scarcity niedrig.
  p.mineralScarcity = roundClamp(110 - planet.oreRichness, 5, 110);

  return p;
}

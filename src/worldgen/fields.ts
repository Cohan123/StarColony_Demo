/**
 * Feldgenerierung (Elevation, Rainfall, Temperature, Drainage, Volcanism,
 * Savagery) — der REA-Kern.
 *
 * !!! PROVISORISCH — REA-Lücke #1 !!!
 * Der exakte Algorithmus in DFs Megafunktion (0x1ddcd70) ist NICHT
 * dekompiliert (kein Ghidra auf diesem System). Belegt sind nur die
 * Parameter-Semantik (min:max:varX:varY, 6 Bandgewichte `*_FREQUENCY`,
 * Mesh-Größen-UI 2x2..32x32) und die Phasenfolge.
 *
 * `ProvisionalMeshFieldGenerator` ist eine dokumentierte Ersatz-Interpolation
 * hinter der Schnittstelle `FieldGenerator`. Sobald die echte Extraktion
 * vorliegt, wird NUR diese Klasse ersetzt — Params, Rejection, Biome und
 * alle Folgemodule bleiben unverändert (Hybrid-Entscheidung 2026-12-09).
 *
 * Provisorische Interpretation (ausdrücklich NICHT als DF-Original markiert):
 * - varX/varY: relative Mesh-Feinkörnigkeit. step = baseStep * 3.0 / (var/DIM),
 *   sodass beide echten Presets (var/DIM ≈ 3,05 Elevation bzw. ≈ 1,54 Klima)
 *   ähnliche Glätte liefern.
 * - `*_FREQUENCY` (6 Zahlen): Gewichte für 6 gleichmäßige Wertbänder.
 * - POLE: Temperatur-Gradient zu einem/e beiden Polen.
 * - OROGRAPHIC_PRECIPITATION: Rainfall-Zuschlag in Höhenlage.
 * - PERIODICALLY_ERODE_EXTREMES + EROSION_CYCLE_COUNT: geglättete
 *   Spitzenreduktion (passes = min(4, ceil(cycles/50))).
 * - Bandformung auf die `*_RANGES`-Proportionen (provisorisch!): DF erreicht
 *   die Bandzählungen über seine (unextrahierte) Mesh-/Frequency-Logik;
 *   bilineare Interpolation allein konzentriert Werte um die Mitte und
 *   würde die dokumentierten Mindestzahlen fast immer verfehlen. Ersatz:
 *   Rang-erhaltende Quantilabbildung der Tiles auf die Ziel-Bandanteile
 *   (Elevation exakt 0–99/100–299/300–400, übrige Felder in Dritteln).
 *   Die Geografie (hoch bleibt hoch) bleibt erhalten.
 */
import { Rng } from '../core/rng';
import { clamp, lerp, roundClamp } from '../core/util';
import type { FieldRange, WorldGenParams } from './params';

export interface FieldMaps {
  width: number;
  height: number;
  elevation: Int32Array;
  rainfall: Int32Array;
  temperature: Int32Array;
  drainage: Int32Array;
  volcanism: Int32Array;
  savagery: Int32Array;
}

export interface FieldGenerator {
  generate(params: WorldGenParams, worldRng: Rng): FieldMaps;
}

function weightedBandValue(rng: Rng, min: number, max: number, weights: number[]): number {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng.nextFloat() * total;
  let band = 0;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r <= 0) { band = i; break; }
    band = i;
  }
  const bands = weights.length;
  const lo = min + ((max - min) * band) / bands;
  const hi = min + ((max - min) * (band + 1)) / bands;
  return rng.floatBetween(lo, hi);
}

function meshStepFor(range: FieldRange, dim: number): number {
  const varRatio = (range[2] + range[3]) / 2 / Math.max(1, dim);
  const baseStep = Math.max(2, Math.round(dim / 8));
  const step = Math.round((baseStep * 3.0) / Math.max(0.1, varRatio));
  return clamp(step, 1, Math.max(1, Math.floor(dim / 2)));
}

function generateField(
  rng: Rng, width: number, height: number,
  range: FieldRange, weights: number[],
): Int32Array {
  const [min, max] = range;
  const stepX = meshStepFor(range, width);
  const stepY = meshStepFor(range, height);
  const meshW = Math.floor(width / stepX) + 2;
  const meshH = Math.floor(height / stepY) + 2;
  const mesh = new Float32Array(meshW * meshH);
  for (let i = 0; i < mesh.length; i++) {
    mesh[i] = weightedBandValue(rng, min, max, weights);
  }
  const out = new Int32Array(width * height);
  const jitter = (max - min) * 0.02;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const mx = x / stepX;
      const my = y / stepY;
      const x0 = Math.floor(mx), y0 = Math.floor(my);
      const tx = mx - x0, ty = my - y0;
      const v00 = mesh[y0 * meshW + x0], v10 = mesh[y0 * meshW + x0 + 1];
      const v01 = mesh[(y0 + 1) * meshW + x0], v11 = mesh[(y0 + 1) * meshW + x0 + 1];
      const top = lerp(v00, v10, tx);
      const bot = lerp(v01, v11, tx);
      const v = lerp(top, bot, ty) + rng.floatBetween(-jitter, jitter);
      out[y * width + x] = roundClamp(v, min, max);
    }
  }
  return out;
}

function erodeExtremes(
  field: Int32Array, width: number, height: number,
  params: WorldGenParams, min: number, max: number,
): void {
  if (!params.periodicallyErodeExtremes) return;
  const passes = Math.min(4, Math.ceil(params.erosionCycleCount / 50));
  for (let p = 0; p < passes; p++) {
    const src = Int32Array.from(field);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let sum = 0, n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            sum += src[ny * width + nx]; n++;
          }
        }
        const idx = y * width + x;
        field[idx] = roundClamp(lerp(src[idx], sum / n, 0.2), min, max);
      }
    }
  }
}

/**
 * Rang-erhaltende Bandformung (PROVISORISCH, s. Kopfkommentar):
 * bildet die Tiles per Wert-Rang auf die Zielanteile der Bänder ab.
 * `bands` = [lo,hi] je Band; `target` = Anteile (aus `*_RANGES`).
 */
function shapeToBands(
  field: Int32Array, bands: Array<[number, number]>, target: [number, number, number],
): void {
  const total = target[0] + target[1] + target[2];
  if (total <= 0) return;
  const n = field.length;
  const counts = [
    Math.round((n * target[0]) / total),
    Math.round((n * target[1]) / total),
  ];
  const idx = Array.from({ length: n }, (_, i) => i)
    .sort((a, b) => field[a] - field[b] || a - b);
  const out = new Int32Array(n);
  let pos = 0;
  bands.forEach(([lo, hi], bandIdx) => {
    const count = bandIdx === 2 ? n - pos : counts[bandIdx];
    for (let k = 0; k < count && pos < n; k++, pos++) {
      const frac = count <= 1 ? 0.5 : k / (count - 1);
      out[idx[pos]] = roundClamp(lo + frac * (hi - lo), lo, hi);
    }
  });
  field.set(out);
}

export class ProvisionalMeshFieldGenerator implements FieldGenerator {
  generate(params: WorldGenParams, worldRng: Rng): FieldMaps {
    const width = params.dimX;
    const height = params.dimY;
    const elevation = generateField(worldRng.fork('elevation'), width, height, params.elevation, params.elevationFrequency);
    const rainfall = generateField(worldRng.fork('rainfall'), width, height, params.rainfall, params.rainFrequency);
    const temperature = generateField(worldRng.fork('temperature'), width, height, params.temperature, params.temperatureFrequency);
    const drainage = generateField(worldRng.fork('drainage'), width, height, params.drainage, params.drainageFrequency);
    const volcanism = generateField(worldRng.fork('volcanism'), width, height, params.volcanism, params.volcanismFrequency);
    const savagery = generateField(worldRng.fork('savagery'), width, height, params.savagery, params.savageryFrequency);

    // Pol-Gradient auf Temperatur (provisorisch, s. Kopfkommentar).
    const [tMin, tMax] = params.temperature;
    const bothPoles = params.pole.includes('AND');
    const northOnly = !bothPoles && !params.pole.startsWith('SOUTH');
    const poleSide = bothPoles ? 'both' : northOnly ? 'north' : 'south';
    for (let y = 0; y < height; y++) {
      let poleDist: number;
      if (poleSide === 'both') poleDist = Math.min(y, height - 1 - y) / Math.max(1, height - 1);
      else if (poleSide === 'north') poleDist = y / Math.max(1, height - 1);
      else poleDist = (height - 1 - y) / Math.max(1, height - 1);
      const drop = (tMax - tMin) * 0.35 * (1 - poleDist);
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        temperature[idx] = roundClamp(temperature[idx] - drop, tMin, tMax);
      }
    }

    // Orographischer Niederschlag (provisorisch).
    if (params.orographicPrecipitation) {
      const [eMin, eMax] = params.elevation;
      const [rMin, rMax] = params.rainfall;
      for (let i = 0; i < elevation.length; i++) {
        const hNorm = (elevation[i] - eMin) / Math.max(1, eMax - eMin);
        rainfall[i] = roundClamp(rainfall[i] + hNorm * (rMax - rMin) * 0.15, rMin, rMax);
      }
    }

    erodeExtremes(elevation, width, height, params, params.elevation[0], params.elevation[1]);

    // Bandformung auf die DF-Mindestzählungen (provisorisch, s. Kopf):
    shapeToBands(
      elevation,
      [[params.elevation[0], 99], [100, 299], [300, params.elevation[1]]],
      params.elevationRanges,
    );
    const thirdsOf = (r: FieldRange): Array<[number, number]> => {
      const [lo, hi] = r;
      const d = (hi - lo) / 3;
      return [[lo, Math.round(lo + d)], [Math.round(lo + d) + 1, Math.round(lo + 2 * d)], [Math.round(lo + 2 * d) + 1, hi]];
    };
    shapeToBands(rainfall, thirdsOf(params.rainfall), params.rainRanges);
    shapeToBands(drainage, thirdsOf(params.drainage), params.drainageRanges);
    shapeToBands(savagery, thirdsOf(params.savagery), params.savageryRanges);
    shapeToBands(volcanism, thirdsOf(params.volcanism), params.volcanismRanges);

    return { width, height, elevation, rainfall, temperature, drainage, volcanism, savagery };
  }
}

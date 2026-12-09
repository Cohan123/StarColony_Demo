/**
 * Deterministische Seed-Ableitung und PRNG.
 *
 * HINWEIS (REA-Lücke #6): Die genaue UI-Seed-Ableitung von Dwarf Fortress
 * (22-Zeichen-Seed-Strings -> world/history/name/creature-RNG-Streams) wurde
 * nicht extrahiert. Der CLI-Pfad (`-gen`) ist in DF 53.16 nachweislich defekt
 * (Seed-String = einzelnes Byte 0xAA, nichtdeterministisch) und daher keine
 * Vorlage. Diese Ableitung ist eine dokumentierte, eigene deterministische
 * Konstruktion mit DF-ähnlicher Vier-Stream-Struktur:
 *   Seed-String -> Hash -> 4 unabhängige Streams (world/history/name/creature).
 * Sie ist austauschbar, sobald die echte DF-Ableitung per REA vorliegt.
 */

export function hashStringToUint32(input: string): number {
  // FNV-1a 32-bit, danach Murmur3-finalizer-artige Mischung gegen schwache
  // Streuung benachbarter Seeds.
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export interface SeedBundle {
  /** Eingabe-Seed (beliebiger String, z. B. vom Nutzer). */
  raw: string;
  world: number;
  history: number;
  name: number;
  creature: number;
  [stream: string]: string | number;
}

export function deriveSeeds(raw: string): SeedBundle {
  const base = hashStringToUint32(raw);
  return {
    raw,
    world: hashStringToUint32(`${raw}:world:${base}`),
    history: hashStringToUint32(`${raw}:history:${base}`),
    name: hashStringToUint32(`${raw}:name:${base}`),
    creature: hashStringToUint32(`${raw}:creature:${base}`),
  };
}

/** Erzeugt einen Seed-String im DF-UI-Format (22 Zeichen, Base64-artig). */
export function randomSeedString(rng: Rng): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < 22; i++) out += alphabet[rng.nextBelow(64)];
  return out;
}

/**
 * Kleine, schnelle, deterministische PRNG (mulberry32).
 * Gleiche Seed-Zahl => identische Folge, auf jeder Plattform.
 */
export class Rng {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
    if (this.state === 0) this.state = 0x9e3779b9;
  }

  static fromString(seed: string): Rng {
    return new Rng(hashStringToUint32(seed));
  }

  /** Nächste Zahl in [0, 1). */
  nextFloat(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Ganze Zahl in [min, max] (beide inklusiv). */
  nextInt(min: number, max: number): number {
    if (max < min) [min, max] = [max, min];
    return min + Math.floor(this.nextFloat() * (max - min + 1));
  }

  /** Zahl in [0, n). */
  nextBelow(n: number): number {
    return this.nextInt(0, n - 1);
  }

  /** Gleitkomma in [min, max). */
  floatBetween(min: number, max: number): number {
    return min + this.nextFloat() * (max - min);
  }

  /** true mit Wahrscheinlichkeit p. */
  chance(p: number): boolean {
    return this.nextFloat() < p;
  }

  pick<T>(arr: readonly T[]): T {
    return arr[this.nextBelow(arr.length)];
  }

  /** Fokiert einen Kind-Stream (z. B. 'elevation') aus diesem RNG. */
  fork(label: string): Rng {
    return new Rng((this.state ^ hashStringToUint32(label)) >>> 0);
  }

  /**
   * Gauss-Approximation um einen Mittelwert (Summe gleichverteilter Werte),
   * gestutzt auf [min, max]. Deterministisch übers RNG.
   */
  gaussian(center: number, spread: number, min: number, max: number): number {
    let s = 0;
    for (let i = 0; i < 4; i++) s += this.nextFloat();
    const v = center + (s - 2) * spread * 0.7;
    return Math.min(max, Math.max(min, v));
  }
}

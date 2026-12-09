export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function roundClamp(v: number, min: number, max: number): number {
  return clamp(Math.round(v), min, max);
}

/** Stabiler 32-bit-Hash für Determinismus-Prüfungen in Tests. */
export function fnv1a(values: ArrayLike<number>): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < values.length; i++) {
    h ^= values[i] & 0xff;
    h = Math.imul(h, 0x01000193);
    h ^= (values[i] >> 8) & 0xff;
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function deepClone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

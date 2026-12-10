/**
 * Höhen-Ebenen (Z-Level) der Koloniekarte — wie in Dwarf Fortress:
 * Die Karte hat Ebenen von −3 (tiefster Untergrund) bis +5 (Berggipfel),
 * per Mausrad durchscrollbar. Begrenzung nach Vorgabe: 3 Ebenen nach
 * unten, 5 nach oben (um Berge darstellen zu können).
 *
 * Ableitung (dokumentiert-provisorisch, REA-Lücke #7): Jede lokale Zelle
 * hat eine DF-Elevation (0–400, bilinear vom Landeplatz abgetastet). Ihre
 * *Oberflächen-Ebene* folgt den belegten Höhenbändern (0–99 / 100–299 /
 * 300–400), feiner unterteilt, damit Gebirge 300–400 bis +5 reichen:
 *
 *   Elevation   ≤20   21–99   100–179   180–259   260–299   300–339   340–369   370–400
 *   Ebene       −2    −1      0         +1        +2        +3        +4        +5
 *
 * Ozean: Die Oberfläche (Wasser) liegt auf Ebene 0, der Meeresgrund auf −2
 * (Bänder für ≤20). Seen/Flüsse: Oberfläche = ihre Band-Ebene.
 * Unterhalb der Oberfläche liegt Gestein (Tiefe 1 = Boden, 2 = Stein,
 * ≥3 = Tiefengestein); oberhalb ist Himmel (leer).
 */
import type { LocalMap, LocalTile } from '../local/localMap';

export const MIN_LEVEL = -3;
export const MAX_LEVEL = 5;

export function clampLevel(z: number): number {
  return Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, Math.round(z)));
}

/** Oberflächen-Ebene (festes Gelände) aus der DF-Elevation einer Zelle. */
export function surfaceLevelForElevation(elevation: number): number {
  if (elevation <= 20) return -2;
  if (elevation <= 99) return -1;
  if (elevation <= 179) return 0;
  if (elevation <= 259) return 1;
  if (elevation <= 299) return 2;
  if (elevation <= 339) return 3;
  if (elevation <= 369) return 4;
  return 5;
}

/**
 * Oberste Ebene, die diese Zelle in der Kartenansicht zeigt:
 * Ozean-Oberfläche = 0, sonst die Band-Ebene der Elevation
 * (Seen/Flüsse haben ihre Oberfläche auf ihrer Band-Ebene).
 */
export function topLevelForTile(tile: LocalTile): number {
  if (tile.water === 'OCEAN') return 0;
  return surfaceLevelForElevation(tile.elevation);
}

export type UndergroundKind = 'soil' | 'stone' | 'deep';

/** Untergrund-Art nach Tiefe unter der Oberfläche (topLevel − z). */
export function undergroundKind(tile: LocalTile, z: number): UndergroundKind {
  const depth = topLevelForTile(tile) - z;
  if (depth <= 1) return 'soil';
  if (depth === 2) return 'stone';
  return 'deep';
}

/** Startebene einer frischen Koloniekarte: Oberfläche der Mittelzelle. */
export function defaultLevel(local: LocalMap): number {
  const cx = Math.floor(local.width / 2);
  const cy = Math.floor(local.height / 2);
  return topLevelForTile(local.tiles[cy * local.width + cx]);
}

export type CellVisibility = 'surface' | 'fog' | 'sky' | 'underground';

/**
 * Wie eine Zelle auf der Ansicht-Ebene `level` dargestellt wird:
 * - surface:    `level === top` — die Landschaft selbst.
 * - fog:        `level === top + 1` — die Oberfläche liegt eine Ebene
 *               tiefer (Klippenkante): Gelände ist sichtbar, aber neblig.
 * - sky:        `level >= top + 2` — zwei oder mehr Ebenen über der
 *               Oberfläche: Himmel/Leerraum (dunkel).
 * - underground:`level < top` — Gestein unter der Oberfläche.
 */
export function cellVisibility(top: number, level: number): CellVisibility {
  if (level === top) return 'surface';
  if (level === top + 1) return 'fog';
  if (level > top) return 'sky';
  return 'underground';
}

/** Anzeige-Label, z. B. „Ebene +2“ / „Ebene −1“. */
export function levelLabel(z: number): string {
  return `Ebene ${z > 0 ? '+' : ''}${z}`;
}

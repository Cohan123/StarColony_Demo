/**
 * CrunchyTile-Oberflächensheets (CC0, `public/tilesets/`, erzeugt von
 * `tools/generate-tilesets.mjs`) als Canvas-Renderer.
 *
 * Autotiling wie auf der Website (tile.js §4): Jedes Sheet hat 8 Spalten à 32 px;
 * die ersten 48 Slots sind die 47 Blob-Tiles (reduzierte 8-Nachbar-Masken,
 * aufsteigend sortiert) + Basis-Slot. Eine Zelle des Terrain T malt das Blob-Tile
 * ihrer Nachbarschafts-Maske (Nachbar zählt, wenn er T im Stapel hat) — die
 * Textur erodiert zum Rand hin, darunterliegende Layer scheinen durch.
 *
 * Mehrere Biome nahtlos nebeneinander geht nur über gestapelte Layer
 * (WORLD_STACK der Website): Jede Zelle wird auf allen Layern ihres Stapels
 * gemalt, von unten nach oben. So erodiert z. B. Gras über Strand-Textur und
 * Strand über Wasser, statt dass harte Farbflächen aufeinanderstoßen.
 * Die Stapel müssen Teilfolgen von LAYER_ORDER sein (Suite-Regel der Website).
 */
import type { Biome } from '../worldgen/biomes';
import { BIOME_COLORS } from '../worldgen/biomes';

export type TerrainLayer =
  | 'ocean' | 'shallows' | 'beach' | 'plains' | 'desert'
  | 'glacier' | 'tundra' | 'swamp' | 'forest' | 'hills' | 'mountains';

/** Malreihenfolge, unten zuerst. Jede Stapel-Liste unten ist eine Teilfolge hiervon. */
export const LAYER_ORDER: readonly TerrainLayer[] = [
  'ocean', 'shallows', 'beach', 'plains', 'desert',
  'glacier', 'tundra', 'swamp', 'forest', 'hills', 'mountains',
];

/** Layer-Stapel je Biom (unterste Schicht zuerst), nach dem Vorbild von WORLD_STACK. */
export const BIOME_STACKS: Record<Biome, readonly TerrainLayer[]> = {
  OCEAN: ['ocean'],
  DESERT: ['ocean', 'shallows', 'beach', 'desert'],
  GRASSLAND: ['ocean', 'shallows', 'beach', 'plains'],
  FOREST: ['ocean', 'shallows', 'beach', 'plains', 'forest'],
  HILLS: ['ocean', 'shallows', 'beach', 'plains', 'hills'],
  MOUNTAINS: ['ocean', 'shallows', 'beach', 'plains', 'hills', 'mountains'],
  SWAMP: ['ocean', 'shallows', 'beach', 'plains', 'swamp'],
  GLACIER: ['ocean', 'shallows', 'beach', 'plains', 'glacier'],
  TUNDRA: ['ocean', 'shallows', 'beach', 'plains', 'tundra'],
};

/** Wasserzellen (See/Ozean/Fluss) der lokalen Karte: nur der Ozean-Layer. */
export const WATER_STACK: readonly TerrainLayer[] = ['ocean'];

export function stackForBiome(biome: Biome): readonly TerrainLayer[] {
  return BIOME_STACKS[biome];
}

// --- Blob-47: Nachbarbits im Uhrzeigersinn ab Norden (wie tile.js BLOB_DIRS) ---
const BLOB_DIRS = [
  { bit: 1, dx: 0, dy: -1, sides: null as readonly number[] | null },          // N
  { bit: 2, dx: 1, dy: -1, sides: [1, 4] as readonly number[] },               // NE: nur wenn N und E
  { bit: 4, dx: 1, dy: 0, sides: null as readonly number[] | null },          // E
  { bit: 8, dx: 1, dy: 1, sides: [4, 16] as readonly number[] },               // SE: nur wenn E und S
  { bit: 16, dx: 0, dy: 1, sides: null as readonly number[] | null },         // S
  { bit: 32, dx: -1, dy: 1, sides: [16, 64] as readonly number[] },            // SW: nur wenn S und W
  { bit: 64, dx: -1, dy: 0, sides: null as readonly number[] | null },        // W
  { bit: 128, dx: -1, dy: -1, sides: [64, 1] as readonly number[] },           // NW: nur wenn W und N
];

/** Reduziert eine Roh-Maske (0..255): Ecke zählt nur mit beiden Seiten (256 -> 47). */
export function reduceMask(m: number): number {
  let out = m & 255;
  for (const d of BLOB_DIRS) {
    if (d.sides && !(m & d.sides[0] && m & d.sides[1])) out &= ~d.bit;
  }
  return out;
}

/** Die 47 reduzierten Masken, aufsteigend — das ist die Slot-Reihenfolge im Sheet. */
export const BLOB_MASKS: readonly number[] = (() => {
  const seen = new Set<number>();
  const out: number[] = [];
  for (let m = 0; m < 256; m++) {
    const r = reduceMask(m);
    if (!seen.has(r)) { seen.add(r); out.push(r); }
  }
  return out.sort((a, b) => a - b);
})();

/** Roh-Maske -> Blob-Slot (0..46). */
export const BLOB_SLOT: readonly number[] = Array.from({ length: 256 }, (_, m) =>
  BLOB_MASKS.indexOf(reduceMask(m)),
);

export const SHEET_COLS = 8;
export const TILE_PX = 32;

// --- Spiegelungen gegen sichtbare Wiederholung ---------------------------------
// Variantenblöcke unterscheiden sich nur an freien Rändern; das Interior-Tile
// (Maske 255) ist in allen Varianten identisch (Nahtschutz der Engine). Darum
// spiegelt der Renderer manche Zellen: Die Maske wird mitpermutiert, das Tile
// bleibt ein gültiges Blob-Tile für die gespiegelte Nachbarschaft.
const PERMUTATIONS: readonly (readonly number[])[] = [
  // Identität
  [1, 2, 4, 8, 16, 32, 64, 128],
  // horizontal spiegeln (E<->W, NE<->NW, SE<->SW)
  [1, 128, 64, 32, 16, 8, 4, 2],
  // vertikal spiegeln (N<->S, NE<->SE, NW<->SW)
  [16, 8, 4, 2, 1, 128, 64, 32],
  // 180° drehen
  [16, 32, 64, 128, 1, 2, 4, 8],
];
const BIT_ORDER = [1, 2, 4, 8, 16, 32, 64, 128];

/** Transformierte Maske (0=identisch, 1=flipH, 2=flipV, 3=rot180). */
export function permuteMask(mask: number, transform: number): number {
  const perm = PERMUTATIONS[transform & 3];
  let out = 0;
  for (let i = 0; i < 8; i++) if (mask & BIT_ORDER[i]) out |= perm[i];
  return out;
}
const BASE_SLOT = BLOB_MASKS.length; // 47
/** Unterhalb dieser Zellgröße wird Textur zu Matsch — dann bleiben die Farbflächen. */
const MIN_CELL_FOR_TILES = 8;

const images = new Map<TerrainLayer, HTMLImageElement>();
let loadStarted = false;
let ready = false;

export function tilesetsReady(): boolean {
  return ready;
}

/** Lädt alle Sheets einmal; `onReady` feuert (auch bei Ladefehlern einzelner Sheets). */
export function loadTilesets(onReady?: () => void): void {
  if (typeof Image === 'undefined') return; // Node/Test-Umgebung ohne DOM
  if (loadStarted) {
    if (ready) onReady?.();
    return;
  }
  loadStarted = true;
  let pending = LAYER_ORDER.length;
  const settle = (): void => {
    if (--pending <= 0) { ready = true; onReady?.(); }
  };
  for (const layer of LAYER_ORDER) {
    const img = new Image();
    img.onload = settle;
    img.onerror = settle;
    img.src = `${import.meta.env.BASE_URL}tilesets/${layer}.png`;
    images.set(layer, img);
  }
}

/** Stabiler Zell-Hash (für Variantenwahl + Spiegelung), ungleich 0. */
function cellHash(x: number, y: number, layerIdx: number): number {
  let h = (x * 374761393 + y * 668265263 + layerIdx * 974634 + 1013904223) | 0;
  h = (h ^ (h >>> 13)) | 0; // logisch schieben, sonst fehlt das Top-Bit im Ergebnis
  h = (h * 1274126177) | 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export interface TerrainDrawGrid {
  width: number;
  height: number;
  /** Layer-Stapel je Zelle, Index = y*width+x. */
  stacks: readonly (readonly TerrainLayer[])[];
  cell: number;
  offX: number;
  offY: number;
}

/**
 * Malt die gestapelten Blob-Layer über die (bereits gefüllte) Farbflächen-Unterlage.
 * Gibt false zurück, wenn Tiles nicht verwendet werden (noch nicht geladen oder
 * Zellen zu klein) — dann bleibt die Farbflächen-Darstellung unverändert.
 */
export function drawTerrainTiles(ctx: CanvasRenderingContext2D, grid: TerrainDrawGrid): boolean {
  if (!ready || grid.cell < MIN_CELL_FOR_TILES) return false;
  const { width: w, height: h, stacks, cell, offX, offY } = grid;

  // layerOn[layer] = 1 genau für Zellen, deren Stapel den Layer enthält.
  const layerOn = new Map<TerrainLayer, Uint8Array>();
  for (const layer of LAYER_ORDER) layerOn.set(layer, new Uint8Array(w * h));
  for (let i = 0; i < w * h; i++) {
    for (const layer of stacks[i]) layerOn.get(layer)![i] = 1;
  }

  const prevSmoothing = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  let drawn = false;
  for (let li = 0; li < LAYER_ORDER.length; li++) {
    const layer = LAYER_ORDER[li];
    const img = images.get(layer);
    if (!img || img.naturalWidth === 0) continue;
    const on = layerOn.get(layer)!;
    // Variantenblöcke à 6 Zeilen unter dem Basisblock (siehe Manifest).
    const variantBlocks = Math.max(0, Math.round(img.naturalHeight / (6 * TILE_PX)) - 1);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!on[i]) continue;
        let mask = 0;
        for (const d of BLOB_DIRS) {
          const nx = x + d.dx, ny = y + d.dy;
          if (nx >= 0 && ny >= 0 && nx < w && ny < h && on[ny * w + nx]) mask |= d.bit;
        }
        const hash = cellHash(x, y, li);
        const transform = (hash >>> 8) & 3;
        const slot = BLOB_SLOT[permuteMask(mask, transform)];
        const v = variantBlocks > 0 ? hash % (variantBlocks + 1) : 0;
        const sheetSlot = v ? (BASE_SLOT + 1) + (v - 1) * (BASE_SLOT + 1) + slot : slot;
        const sx = (sheetSlot % SHEET_COLS) * TILE_PX;
        const sy = Math.floor(sheetSlot / SHEET_COLS) * TILE_PX;
        const dx = offX + x * cell, dy = offY + y * cell;
        if (transform === 0) {
          ctx.drawImage(img, sx, sy, TILE_PX, TILE_PX, dx, dy, cell, cell);
        } else {
          ctx.save();
          ctx.translate(dx + cell / 2, dy + cell / 2);
          ctx.scale(transform === 1 ? -1 : 1, transform === 2 ? -1 : 1);
          ctx.drawImage(img, sx, sy, TILE_PX, TILE_PX, -cell / 2, -cell / 2, cell, cell);
          ctx.restore();
        }
        drawn = true;
      }
    }
  }
  ctx.imageSmoothingEnabled = prevSmoothing;
  return drawn;
}

/** Hintergrundfarbe einer Zelle (Unterlage unter den transparenten Layer-Kanten). */
export function biomeBaseColor(biome: Biome): string {
  return BIOME_COLORS[biome];
}

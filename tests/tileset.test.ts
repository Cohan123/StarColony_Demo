import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  BLOB_MASKS, BLOB_SLOT, BIOME_STACKS, LAYER_ORDER, WATER_STACK,
  permuteMask, reduceMask, stackForBiome, TILE_PX,
} from '../src/ui/tileset';
import { BIOME_LABELS_DE, type Biome } from '../src/worldgen/biomes';

describe('Blob-47-Logik (wie CrunchyTile tile.js)', () => {
  it('hat genau 47 reduzierte Masken, aufsteigend sortiert', () => {
    expect(BLOB_MASKS.length).toBe(47);
    expect([...BLOB_MASKS]).toEqual([...BLOB_MASKS].sort((a, b) => a - b));
    expect(new Set(BLOB_MASKS).size).toBe(47);
  });

  it('Volle Nachbarschaft 255 bleibt unverändert, leere Maske bleibt leer', () => {
    expect(reduceMask(255)).toBe(255);
    expect(reduceMask(0)).toBe(0);
    expect(BLOB_SLOT[255]).toBe(BLOB_MASKS.indexOf(255));
    expect(BLOB_SLOT[0]).toBe(0);
  });

  it('Ecke ohne beide Seiten wird gestrichen (isolierte Diagonale zählt nicht)', () => {
    expect(reduceMask(2)).toBe(0);        // nur NE
    expect(reduceMask(8)).toBe(0);        // nur SE
    expect(reduceMask(32)).toBe(0);       // nur SW
    expect(reduceMask(128)).toBe(0);      // nur NW
    expect(reduceMask(1 | 4 | 2)).toBe(7);        // N+E+NE vollständig
    expect(reduceMask(1 | 2)).toBe(1);            // N+NE ohne E -> NE gestrichen
    expect(reduceMask(16 | 64 | 32)).toBe(16 | 64 | 32); // S+W+SW vollständig
  });

  it('Spiegel-Permutationen: Bijektion, selbstinvers, reduzierte Masken bleiben reduziert', () => {
    for (let t = 0; t < 4; t++) {
      const images = new Set<number>();
      for (let m = 0; m < 256; m++) {
        const p = permuteMask(m, t);
        images.add(p);
        expect(permuteMask(p, t)).toBe(m); // zweimal spiegeln = Identität
      }
      expect(images.size).toBe(256);
    }
    expect(permuteMask(1, 1)).toBe(1);     // N bei horizontaler Spiegelung
    expect(permuteMask(4, 1)).toBe(64);    // E -> W
    expect(permuteMask(1, 2)).toBe(16);    // N -> S
    expect(permuteMask(2, 3)).toBe(32);    // NE -> SW bei 180°
    for (const m of BLOB_MASKS) {
      for (let t = 0; t < 4; t++) expect(BLOB_MASKS).toContain(reduceMask(permuteMask(m, t)));
    }
  });

  it('BLOB_SLOT bildet jede Roh-Maske auf genau eine der 47 Masken ab', () => {
    for (let m = 0; m < 256; m++) {
      const slot = BLOB_SLOT[m];
      expect(slot).toBeGreaterThanOrEqual(0);
      expect(slot).toBeLessThan(47);
      expect(BLOB_MASKS[slot]).toBe(reduceMask(m));
    }
  });
});

describe('Layer-Stapel', () => {
  it('Jeder Biom-Stapel ist eine Teilfolge von LAYER_ORDER (unten zuerst)', () => {
    for (const biome of Object.keys(BIOME_STACKS) as Biome[]) {
      const stack = BIOME_STACKS[biome];
      let last = -1;
      for (const layer of stack) {
        const idx = LAYER_ORDER.indexOf(layer);
        expect(idx).toBeGreaterThan(last);
        last = idx;
      }
      expect(stack[0]).toBe('ocean');
      expect(stackForBiome(biome)).toBe(stack);
    }
  });

  it('Landbiome stapeln auf Ozean/Shallows/Beach (Küsten-Erosion)', () => {
    for (const biome of Object.keys(BIOME_LABELS_DE) as Biome[]) {
      if (biome === 'OCEAN') continue;
      expect(BIOME_STACKS[biome]).toContain('beach');
      expect(BIOME_STACKS[biome]).toContain('shallows');
    }
    expect(BIOME_STACKS.OCEAN).toEqual(['ocean']);
    expect(WATER_STACK).toEqual(['ocean']);
  });

  it('Spitzen-Layer sitzen über ihren Unter-Layern', () => {
    const idx = (l: (typeof LAYER_ORDER)[number]) => LAYER_ORDER.indexOf(l);
    expect(idx('mountains')).toBeGreaterThan(idx('hills'));
    expect(idx('forest')).toBeGreaterThan(idx('plains'));
    expect(idx('glacier')).toBeGreaterThan(idx('plains'));
    expect(idx('tundra')).toBeGreaterThan(idx('plains'));
  });
});

describe('Generierte Assets (public/tilesets)', () => {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'tilesets');
  const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as {
    tile: number; cols: number;
    layers: Record<string, { file: string; width: number; height: number; variants: number }>;
  };

  it('Manifest deckt alle Layer ab und verweist auf reale PNGs mit Sheet-Maßen', () => {
    expect(manifest.tile).toBe(TILE_PX);
    expect(Object.keys(manifest.layers).sort()).toEqual([...LAYER_ORDER].sort());
    for (const layer of LAYER_ORDER) {
      const info = manifest.layers[layer];
      const file = path.join(dir, info.file);
      expect(existsSync(file), `${layer}: ${info.file}`).toBe(true);
      const png = readFileSync(file);
      // PNG-Signatur + IHDR-Maße (Bytes 16..24, big-endian)
      expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      expect(png.readUInt32BE(16)).toBe(info.width);
      expect(png.readUInt32BE(20)).toBe(info.height);
      expect(info.width).toBe(manifest.cols * TILE_PX);
      expect(info.height % (6 * TILE_PX)).toBe(0);
      expect(info.height).toBeGreaterThanOrEqual(6 * TILE_PX);
    }
  });

  it('LICENSE-Hinweis (CC0) liegt bei', () => {
    const readme = readFileSync(path.join(dir, 'README.txt'), 'utf8');
    expect(readme).toContain('CC0');
  });
});

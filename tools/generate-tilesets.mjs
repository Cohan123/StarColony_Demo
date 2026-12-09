#!/usr/bin/env node
/**
 * Generiert die Oberflächen-Tilesets für StarColony aus CrunchyTile (https://crunchytile.com).
 *
 * CrunchyTile ist ein reiner JS-Generator (kein Server-Rendering): Die Module werden von
 * crunchytile.com geladen (zwischengespeichert unter /tmp/opencode/crunchy-tileset-modules)
 * und hier in einer VM ohne DOM ausgeführt — `terrainFromState` + `buildSheet` + `encodePNG`
 * sind die GT:reine Engine, die auch die Website nutzt. Ergebnis: ein indiziertes PNG je
 * Terrain-Layer nach `public/tilesets/` plus `manifest.json` (Slot-Layout: 8 Spalten à 32 px,
 * Blob-47 + Basis-Slot = 6 Zeilen je Variantenblock).
 *
 * Lizenz: Alles von CrunchyTile Generierte ist CC0 (siehe https://crunchytile.com/about.html).
 *
 * Aufruf: node tools/generate-tilesets.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'public', 'tilesets');
const CACHE_DIR = '/tmp/opencode/crunchy-tileset-modules';
const BASE = 'https://crunchytile.com/';

// Lade-Reihenfolge wie die <script>-Tags der Seite (nur die für Terrain/Sheet/PNG nötigen).
const MODULES = [
  'textures.js', 'texgen.js', 'tile.js', 'strip.js', 'growths.js', 'props.js', 'objects.js',
  'objects-knobs.js', 'season.js', 'accents.js', 'lines.js', 'runs.js', 'overworld.js', 'worldgen.js',
  'areagen.js', 'raised.js', 'combine.js', 'skyline.js', 'parallax.js', 'ramps.js', 'codec.js',
  'era.js', 'items.js', 'depth.js', 'liquid.js', 'oil.js', 'params.js', 'presets.js', 'export.js',
];

// Ein Layer je Eintrag: StarColony-Biom -> CrunchyTile-Overhead-Preset. `ocean`, `shallows`
// und `beach` sind reine Übergangslayer (WORLD_STACK der Website), kein eigenes Biom.
// `tundra` fährt auf dem Snow-Preset mit eigenem Seed/Farbverlauf, damit es sich vom
// Gletscher-Weiß abhebt.
const LAYERS = [
  { layer: 'ocean', preset: 'World: ocean' },
  { layer: 'shallows', preset: 'World: shallows' },
  { layer: 'beach', preset: 'World: beach' },
  { layer: 'plains', preset: 'World: plains' },
  { layer: 'desert', preset: 'World: desert' },
  { layer: 'glacier', preset: 'World: snow' },
  { layer: 'tundra', preset: 'World: snow', patch: { seed: 17, lo: 2, hi: 3 } },
  { layer: 'swamp', preset: 'World: swamp' },
  { layer: 'forest', preset: 'World: forest' },
  { layer: 'hills', preset: 'World: hills' },
  { layer: 'mountains', preset: 'World: mountains' },
];

async function loadModules() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const ctx = vm.createContext({
    console, Uint8Array, Uint32Array, Array, Object, Math, JSON, Date, RegExp, Error,
    setTimeout, clearTimeout,
  });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  ctx.document = {
    documentElement: { style: { setProperty() {} } },
    createElement: () => ({ style: {}, getContext: () => null }),
  };
  ctx.localStorage = { getItem: () => null, setItem() {} };
  ctx.navigator = { userAgent: 'starcolony-tileset-generator' };
  ctx.location = { href: BASE, search: '' };
  ctx.btoa = (s) => Buffer.from(s, 'binary').toString('base64');
  ctx.atob = (s) => Buffer.from(s, 'base64').toString('binary');

  for (const file of MODULES) {
    const cacheFile = path.join(CACHE_DIR, file);
    if (!fs.existsSync(cacheFile)) {
      const res = await fetch(BASE + file);
      if (!res.ok) throw new Error(`Download fehlgeschlagen: ${file} (HTTP ${res.status})`);
      fs.writeFileSync(cacheFile, await res.text());
    }
    vm.runInContext(fs.readFileSync(cacheFile, 'utf8'), ctx, { filename: file });
  }
  return ctx;
}

const ctx = await loadModules();
const run = (code) => vm.runInContext(code, ctx);

fs.mkdirSync(OUT_DIR, { recursive: true });
const manifest = { generator: 'crunchytile.com (tools/generate-tilesets.mjs)', license: 'CC0', tile: 32, cols: 8, layers: {} };

for (const { layer, preset, patch } of LAYERS) {
  run(`
    var st = defaultState();
    var pr = PRESETS.find(function (p) { return p.name === ${JSON.stringify(preset)} && presetView(p) === 'top-down'; });
    if (!pr) throw new Error('Preset nicht gefunden: ${preset}');
    applyPatch(st, pr.patch);
    Object.assign(st, ${JSON.stringify(patch || {})});
    st.view = 'top-down';
    st.base = 'none';        // transparent geränderter Layer wie die World-map-Biome der Website
    st.variants = 3;         // 3 Variantenblöcke gegen sichtbare Wiederholung in der Nahansicht (lokale 48x48-Karte)
    st.accents = 'off';
    st.era = '32-bit';       // wie gezeichnet, kein Era-Crush auf den Paletten
    var tf = terrainFromState(st);
    var sheet = buildSheet(tf.terrain);
    var png = encodePNG(sheet, tf.palette);
    var info = {
      width: sheet.w, height: sheet.h, palette: tf.palette.length,
      blocks: Math.round(sheet.h / (6 * 32)),
    };
  `);
  const { png, info } = ctx;
  const file = `${layer}.png`;
  fs.writeFileSync(path.join(OUT_DIR, file), Buffer.from(png));
  manifest.layers[layer] = { file, preset, ...info, variants: info.blocks - 1 };
  console.log(`${layer.padEnd(10)} ${preset.padEnd(18)} ${info.width}x${info.height}  palette=${info.palette}  ${png.length} B`);
}

fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
fs.writeFileSync(path.join(OUT_DIR, 'README.txt'), `StarColony-Oberflächen-Tilesets
================================

Erzeugt mit CrunchyTile (https://crunchytile.com, Tileset-Generator, v1.5.0-web)
per tools/generate-tilesets.mjs aus den Overhead-Presets der Seite.

Lizenz: CC0 — alles von CrunchyTile Generierte ist gemeinfrei, kommerziell
nutzbar, keine Attribution nötig. Keine Fremd-Sprites enthalten.

Layout je Sheet: 8 Spalten x 32 px. Zeilen 0-5 = Variantenblock 0 (47 Blob-
Tiles + Basis-Slot), danach je ein 6-Zeilen-Block pro Variante. Die Blob-
Slot-Reihenfolge (reduzierte 8-Nachbar-Masken aufsteigend) und die Stapel-
Reihenfolge der Layer stehen in src/ui/tileset.ts.
`);
console.log(`\n${LAYERS.length} Sheets + manifest.json nach ${OUT_DIR} geschrieben.`);

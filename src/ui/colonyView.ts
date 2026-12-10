import { BIOME_COLORS } from '../worldgen/biomes';
import type { LocalMap, LocalTile } from '../local/localMap';
import type { ColonyState } from '../colony/simulation';
import { drawTerrainTiles, stackForBiome, WATER_STACK } from './tileset';
import { decorForCell, hash01, hillshade, type DecorKind } from './landscape';
import { GridCamera } from './camera';
import {
  clampLevel, defaultLevel, levelLabel, topLevelForTile, undergroundKind, cellVisibility,
} from './zlevels';
import { oreTierFor, ORE_TIER_COLORS, type OreTier } from './resources';

const BUILDING_GLYPH: Record<string, string> = {
  MINE: '⛏', FACTORY: '⚙', POWER_PLANT: '⚡', STORAGE: '▣', HABITAT: '⌂',
};
const BUILDING_BG: Record<string, string> = {
  MINE: '#6d4c2f', FACTORY: '#546e7a', POWER_PLANT: '#b8860b', STORAGE: '#455a64', HABITAT: '#2e7d32',
};

export interface ColonyViewState {
  hoverCell: { x: number; y: number } | null;
  selectedTool: string; // BuildingType oder 'DEMOLISH'
  /** Ressourcen-Overlay: helle Baken-Ringe um alle abbaubaren Erzzellen. */
  showResourceOverlay: boolean;
}

/**
 * Lokale Strategiekarte mit frei platzierbaren Gebäuden. Zoombar (Kamera)
 * und mit Höhen-Ebenen wie in DF: Mausrad blättert die Ebene (−3…+5),
 * Strg+Mausrad zoomt. Auf der Oberflächen-Ebene einer Zelle zeigt die
 * Karte die Landschaft, darunter Gestein (Boden/Stein/Tiefe + Erz/Aquifer),
 * darüber Himmel. Gebäude stehen nur auf der Oberflächen-Ebene.
 */
export class ColonyView {
  private cell = 8;
  private offX = 0;
  private offY = 0;
  private readonly camera = new GridCamera(10);
  private level = 0;
  private lastLocal: LocalMap | null = null;

  zoomAt(px: number, py: number, factor: number): void { this.camera.zoomAt(px, py, factor); }
  panBy(dx: number, dy: number): void { this.camera.panBy(dx, dy); }
  resetCamera(): void { this.camera.reset(); }
  getZoom(): number { return this.camera.getZoom(); }

  getLevel(): number { return this.level; }
  setLevel(z: number): void { this.level = clampLevel(z); }
  levelUp(): void { this.setLevel(this.level + 1); }
  levelDown(): void { this.setLevel(this.level - 1); }

  draw(ctx: CanvasRenderingContext2D, local: LocalMap, colony: ColonyState | null, state: ColonyViewState): void {
    const W = ctx.canvas.width, H = ctx.canvas.height;
    const { width: w, height: h } = local;
    ctx.fillStyle = '#05070d';
    ctx.fillRect(0, 0, W, H);
    const view = this.camera.setGrid(local, W, H, w, h);
    this.cell = view.cell;
    this.offX = view.offX;
    this.offY = view.offY;
    if (local !== this.lastLocal) {
      this.lastLocal = local;
      this.level = defaultLevel(local);
    }
    const level = this.level;
    const tops = local.tiles.map((t) => topLevelForTile(t));
    const vis = tops.map((top) => cellVisibility(top, level));
    const onSurface = (i: number): boolean => vis[i] === 'surface';
    // Oberfläche sichtbar (scharf) oder eine Ebene tiefer (neblig, Klippe).
    const showSurface = (i: number): boolean => vis[i] === 'surface' || vis[i] === 'fog';

    // 1) Basis je Zelle nach Lage zur Ansicht-Ebene:
    //    Oberfläche = Landschafts-Farbfläche, darunter = Gestein
    //    (Boden/Stein/Tiefe, Erz/Aquifer sichtbar), darüber = Himmel.
    // 2) CrunchyTile-Blob-Layer nur auf Oberflächen-Zellen darüber.
    for (let i = 0; i < local.tiles.length; i++) {
      const t = local.tiles[i];
      const px = this.offX + t.x * this.cell, py = this.offY + t.y * this.cell;
      if (vis[i] === 'sky') {
        ctx.fillStyle = '#0b101c';
      } else if (showSurface(i)) {
        // surface + fog (eine Ebene tiefer): Geländerfarbe darunter,
        // der Nebel wird nach den Layern als Schicht darübergelegt.
        ctx.fillStyle = t.water === 'OCEAN' || t.water === 'LAKE' ? '#1d4e89'
          : t.water === 'RIVER' ? '#2f7fc4'
          : BIOME_COLORS[t.biome];
      } else {
        ctx.fillStyle = undergroundColor(t, level, local.parentTileIndex);
      }
      ctx.fillRect(px, py, this.cell, this.cell);
      if (vis[i] === 'underground' && this.cell >= 4) drawUndergroundDetails(ctx, t, px, py, this.cell, local.parentTileIndex);
    }
    drawTerrainTiles(ctx, {
      width: w, height: h, cell: this.cell, offX: this.offX, offY: this.offY,
      stacks: local.tiles.map((t, i) => (!showSurface(i) ? []
        : t.water !== 'NONE' ? WATER_STACK : stackForBiome(t.biome))),
    });

    // 2b) Höhenrelief: NW-Licht-Schattierung aus dem Elevationsgradienten der
    // lokalen Karte (die Felder stammen vom Landeplatz/`expandLandingTile`).
    for (let i = 0; i < local.tiles.length; i++) {
      const t = local.tiles[i];
      if (t.water !== 'NONE' || !showSurface(i)) continue;
      const shade = hillshade(local, t.x, t.y);
      if (Math.abs(shade) < 0.08) continue;
      ctx.fillStyle = shade > 0
        ? `rgba(255,255,240,${(shade * 0.15).toFixed(3)})`
        : `rgba(10,20,10,${(-shade * 0.2).toFixed(3)})`;
      ctx.fillRect(this.offX + t.x * this.cell, this.offY + t.y * this.cell, this.cell, this.cell);
    }

    // 2c) Landschafts-Deko: Bäume/Felsen/Kristalle/Schilf … — Art und Dichte
    // folgen den Zellenfeldern (Regen, Temperatur, Elevation, Erz, Ufer),
    // deterministisch gehashter Zufall aus dem Eltern-Tile als Seed.
    if (this.cell >= 6) {
      const isWater = (x: number, y: number): boolean =>
        x >= 0 && y >= 0 && x < w && y < h && local.tiles[y * w + x].water !== 'NONE';
      for (let i = 0; i < local.tiles.length; i++) {
        const t = local.tiles[i];
        if (t.water !== 'NONE' || !showSurface(i)) continue;
        const nearWater = isWater(t.x - 1, t.y) || isWater(t.x + 1, t.y)
          || isWater(t.x, t.y - 1) || isWater(t.x, t.y + 1)
          || isWater(t.x - 1, t.y - 1) || isWater(t.x + 1, t.y - 1)
          || isWater(t.x - 1, t.y + 1) || isWater(t.x + 1, t.y + 1);
        const kind = decorForCell(t, hash01(local.parentTileIndex, t.x, t.y), nearWater);
        if (!kind) continue;
        const px = this.offX + t.x * this.cell, py = this.offY + t.y * this.cell;
        drawDecor(ctx, kind, px, py, this.cell, hash01(local.parentTileIndex, t.x, t.y, 1), t.volcanism >= 55, t.rainfall);
      }
    }
    // Ressourcen-Hervorhebung auf der Oberfläche: gestaffelte Erz-Marker
    // (Menge/Farbe nach Reichtum, `resources.ts`) + optionale Baken-Ringe.
    // Unterirdisch zeigen die Gesteins-Details dieselben Stufen.
    for (let i = 0; i < local.tiles.length; i++) {
      const t = local.tiles[i];
      if (!showSurface(i) || t.water !== 'NONE') continue;
      const tier = oreTierFor(t.oreRichness);
      if (tier === 'none') continue;
      const px = this.offX + t.x * this.cell, py = this.offY + t.y * this.cell;
      if (this.cell >= 5) drawOreMarker(ctx, tier, px, py, this.cell);
      if (state.showResourceOverlay) drawResourceBeacon(ctx, tier, px, py, this.cell);
    }

    // Nebel über Zellen, deren Oberfläche eine Ebene tiefer liegt (Klippe):
    // Das Gelände darunter bleibt zeichnerisch sichtbar, wird aber von einer
    // halbtransparenten Nebelschicht gedämpft statt schwarz zu verschwinden.
    for (let i = 0; i < local.tiles.length; i++) {
      if (vis[i] !== 'fog') continue;
      const t = local.tiles[i];
      const px = this.offX + t.x * this.cell, py = this.offY + t.y * this.cell;
      drawFogCell(ctx, t, px, py, this.cell, local.parentTileIndex);
    }

    if (colony) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const b of colony.buildings) {
        // Gebäude stehen auf der Oberflächen-Ebene ihrer Zelle.
        if (level !== tops[b.y * w + b.x]) continue;
        const px = this.offX + b.x * this.cell, py = this.offY + b.y * this.cell;
        // Bodenschatten, damit Gebäude in der Landschaft stehen statt zu kleben.
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath();
        ctx.ellipse(px + this.cell / 2, py + this.cell * 0.88, this.cell * 0.42, this.cell * 0.14, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = BUILDING_BG[b.type] ?? '#333';
        ctx.fillRect(px + 1, py + 1, this.cell - 2, this.cell - 2);
        ctx.fillStyle = '#fff';
        ctx.font = `${Math.max(9, this.cell * 0.62)}px sans-serif`;
        ctx.fillText(BUILDING_GLYPH[b.type] ?? '?', px + this.cell / 2, py + this.cell / 2 + 1);
      }
      ctx.textBaseline = 'alphabetic';
    }

    if (state.hoverCell) {
      const { x, y } = state.hoverCell;
      ctx.strokeStyle = state.selectedTool === 'DEMOLISH' ? '#ff7a7a' : '#ffb454';
      ctx.lineWidth = 2;
      ctx.strokeRect(this.offX + x * this.cell - 0.5, this.offY + y * this.cell - 0.5, this.cell + 1, this.cell + 1);
      ctx.lineWidth = 1;
    }

    ctx.fillStyle = '#8fa3c4';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'left';
    const zoomTxt = this.camera.getZoom() > 1.01 ? ` · Zoom ×${this.camera.getZoom().toFixed(1)}` : '';
    ctx.fillText(`Lokale Karte ${w}×${h} — Eltern-Tile (${local.parentTileX}, ${local.parentTileY}) · ${levelLabel(level)}${zoomTxt}`, 12, 16);
  }

  cellAt(px: number, py: number, local: LocalMap): { x: number; y: number } | null {
    const x = Math.floor((px - this.offX) / this.cell);
    const y = Math.floor((py - this.offY) / this.cell);
    if (x < 0 || y < 0 || x >= local.width || y >= local.height) return null;
    return { x, y };
  }
}

// --- Untergrund zeichnen (unterhalb der Oberflächen-Ebene einer Zelle) ---

const UNDERGROUND_PALETTES: Record<'soil' | 'stone' | 'deep', readonly string[]> = {
  soil: ['#7a5a38', '#6e5233', '#85633d'],
  stone: ['#6e737a', '#666c73', '#787e85'],
  deep: ['#44484f', '#3d4148', '#4c5058'],
};

/** Gesteinsfarbe nach Tiefe (Boden/Stein/Tiefengestein) + deterministischer Variation. */
function undergroundColor(t: LocalTile, level: number, seed: number): string {
  const kind = undergroundKind(t, level);
  const palette = UNDERGROUND_PALETTES[kind];
  const idx = Math.min(palette.length - 1, Math.floor(hash01(seed, t.x, t.y, 7) * palette.length));
  return palette[idx];
}

/** Erz (Bernstein/Kristall) und Aquifer-Wasser als Tupfer im Gestein. */
function drawUndergroundDetails(
  ctx: CanvasRenderingContext2D, t: LocalTile, px: number, py: number, s: number, seed: number,
): void {
  const hx = hash01(seed, t.x, t.y, 11);
  const tier = oreTierFor(t.oreRichness);
  if (tier === 'high') {
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(px + s * (0.25 + hx * 0.4), py + s * 0.3, Math.max(1.5, s * 0.16), Math.max(1.5, s * 0.3));
    ctx.fillStyle = '#67e8f9';
    ctx.fillRect(px + s * (0.4 + hx * 0.3), py + s * 0.5, Math.max(1, s * 0.1), Math.max(1, s * 0.2));
  } else if (tier !== 'none') {
    ctx.fillStyle = ORE_TIER_COLORS[tier];
    ctx.globalAlpha = tier === 'mid' ? 0.95 : 0.8;
    ctx.beginPath();
    ctx.arc(px + s * (0.3 + hx * 0.4), py + s * 0.5, Math.max(1, s * (tier === 'mid' ? 0.16 : 0.1)), 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  if (t.aquifer) {
    ctx.fillStyle = 'rgba(96,180,255,0.75)';
    ctx.fillRect(px + s * (0.15 + hx * 0.2), py + s * 0.65, Math.max(1, s * 0.14), Math.max(1, s * 0.09));
    ctx.fillRect(px + s * (0.55 + hx * 0.25), py + s * 0.3, Math.max(1, s * 0.12), Math.max(1, s * 0.08));
  }
}

/** Nebeldecke einer Zelle eine Ebene unter der Ansicht: Milchschicht + weiche Flecken. */
function drawFogCell(
  ctx: CanvasRenderingContext2D, t: LocalTile, px: number, py: number, s: number, seed: number,
): void {
  const h1 = hash01(seed, t.x, t.y, 21);
  const h2 = hash01(seed, t.x, t.y, 22);
  const a = 0.42 + h1 * 0.18;
  ctx.fillStyle = `rgba(169,189,207,${a.toFixed(3)})`;
  ctx.fillRect(px, py, s, s);
  ctx.fillStyle = `rgba(216,231,244,${(a * 0.55).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(px + s * (0.3 + h2 * 0.3), py + s * (0.32 + h1 * 0.3), s * 0.36, s * 0.17, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(px + s * (0.68 - h1 * 0.25), py + s * (0.62 + h2 * 0.22), s * 0.3, s * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();
}

// --- Ressourcen-Marker (Erz-Stufen, siehe resources.ts) ---

function diamond(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r, cy);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = Math.max(1, r * 0.22);
  ctx.stroke();
}

/** Erz-Marker: dunkel umrandeter Rhombus, Größe/Farbe nach Stufe, Glow bei gut/reich. */
function drawOreMarker(ctx: CanvasRenderingContext2D, tier: Exclude<OreTier, 'none'>, px: number, py: number, s: number): void {
  const cx = px + s / 2, cy = py + s / 2;
  const color = ORE_TIER_COLORS[tier];
  if (tier !== 'low') {
    ctx.save();
    ctx.globalAlpha = tier === 'high' ? 0.32 : 0.22;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, s * (tier === 'high' ? 0.44 : 0.35), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const r = s * (tier === 'high' ? 0.27 : tier === 'mid' ? 0.21 : 0.15);
  diamond(ctx, cx, cy, r, color);
  if (tier !== 'low') diamond(ctx, cx + s * 0.24, cy + s * 0.2, r * 0.45, color);
  if (tier === 'high') {
    ctx.save();
    ctx.globalAlpha = 0.9;
    diamond(ctx, cx, cy, r * 0.42, '#ffffff');
    ctx.restore();
  }
}

/** Baken-Ring des Ressourcen-Overlays: helle Umrandung der ganzen Zelle. */
function drawResourceBeacon(ctx: CanvasRenderingContext2D, tier: Exclude<OreTier, 'none'>, px: number, py: number, s: number): void {
  const inset = Math.max(1, s * 0.07);
  ctx.strokeStyle = ORE_TIER_COLORS[tier];
  ctx.globalAlpha = tier === 'low' ? 0.65 : 0.95;
  ctx.lineWidth = Math.max(1.25, s * (tier === 'high' ? 0.14 : 0.1));
  ctx.strokeRect(px + inset, py + inset, s - 2 * inset, s - 2 * inset);
  if (tier === 'high') {
    ctx.globalAlpha = 0.45;
    const inset2 = inset + Math.max(1.5, s * 0.1);
    ctx.strokeRect(px + inset2, py + inset2, s - 2 * inset2, s - 2 * inset2);
  }
  ctx.globalAlpha = 1;
}

// --- Landschafts-Deko zeichnen (alles in Zell-Koordinaten, px/py = Zellursprung) ---

function tri(ctx: CanvasRenderingContext2D, cx: number, baseY: number, halfW: number, height: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx - halfW, baseY);
  ctx.lineTo(cx, baseY - height);
  ctx.lineTo(cx + halfW, baseY);
  ctx.closePath();
  ctx.fill();
}

function blob(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
}

function groundShadow(ctx: CanvasRenderingContext2D, px: number, py: number, s: number): void {
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath();
  ctx.ellipse(px + s / 2, py + s * 0.86, s * 0.3, s * 0.09, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawDecor(
  ctx: CanvasRenderingContext2D, kind: DecorKind, px: number, py: number, s: number,
  shade: number, volcanic: boolean, rainfall: number,
): void {
  const cx = px + s / 2;
  switch (kind) {
    case 'pine': {
      groundShadow(ctx, px, py, s);
      ctx.fillStyle = '#5d3f26';
      ctx.fillRect(cx - s * 0.06, py + s * 0.7, s * 0.12, s * 0.18);
      const dark = shade < 0.5 ? '#14532d' : '#175c31';
      tri(ctx, cx, py + s * 0.76, s * 0.36, s * 0.34, dark);
      tri(ctx, cx, py + s * 0.56, s * 0.27, s * 0.3, shade < 0.5 ? '#166534' : '#1a6b38');
      tri(ctx, cx, py + s * 0.36, s * 0.17, s * 0.26, '#22c55e');
      break;
    }
    case 'oak': {
      groundShadow(ctx, px, py, s);
      ctx.fillStyle = '#6d4c2f';
      ctx.fillRect(cx - s * 0.07, py + s * 0.58, s * 0.14, s * 0.3);
      const main = shade < 0.5 ? '#2e7d32' : '#357a2a';
      blob(ctx, cx - s * 0.17, py + s * 0.47, s * 0.2, main);
      blob(ctx, cx + s * 0.17, py + s * 0.47, s * 0.2, main);
      blob(ctx, cx, py + s * 0.34, s * 0.24, main);
      blob(ctx, cx - s * 0.07, py + s * 0.3, s * 0.13, '#4c9141');
      break;
    }
    case 'bush': {
      groundShadow(ctx, px, py, s);
      const c = rainfall < 25 ? '#7a7a35' : '#556b2f';
      blob(ctx, cx - s * 0.14, py + s * 0.72, s * 0.16, c);
      blob(ctx, cx + s * 0.14, py + s * 0.72, s * 0.16, c);
      blob(ctx, cx, py + s * 0.63, s * 0.17, c);
      blob(ctx, cx - s * 0.04, py + s * 0.59, s * 0.08, rainfall < 25 ? '#9a9a4a' : '#6b8e3d');
      break;
    }
    case 'rock': {
      groundShadow(ctx, px, py, s);
      const [base, dark, light] = volcanic
        ? ['#3f4348', '#2b2e33', '#5b6066']
        : ['#7a7f85', '#5d6268', '#9aa0a6'];
      ctx.fillStyle = base;
      ctx.beginPath();
      ctx.moveTo(px + s * 0.16, py + s * 0.84);
      ctx.lineTo(px + s * 0.3, py + s * 0.5);
      ctx.lineTo(px + s * 0.55, py + s * 0.32);
      ctx.lineTo(px + s * 0.82, py + s * 0.48);
      ctx.lineTo(px + s * 0.86, py + s * 0.84);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.moveTo(px + s * 0.55, py + s * 0.32);
      ctx.lineTo(px + s * 0.82, py + s * 0.48);
      ctx.lineTo(px + s * 0.86, py + s * 0.84);
      ctx.lineTo(px + s * 0.58, py + s * 0.84);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = light;
      ctx.fillRect(px + s * 0.36, py + s * 0.46, s * 0.16, s * 0.1);
      break;
    }
    case 'crystal': {
      groundShadow(ctx, px, py, s);
      tri(ctx, cx - s * 0.16, py + s * 0.86, s * 0.11, s * 0.5, '#0e7490');
      tri(ctx, cx + s * 0.02, py + s * 0.86, s * 0.13, s * 0.62, '#22d3ee');
      tri(ctx, cx + s * 0.2, py + s * 0.86, s * 0.09, s * 0.38, '#67e8f9');
      tri(ctx, cx + s * 0.02, py + s * 0.86, s * 0.05, s * 0.34, '#cffafe');
      break;
    }
    case 'cactus': {
      groundShadow(ctx, px, py, s);
      const green = shade < 0.5 ? '#2e7d4f' : '#35855a';
      ctx.fillStyle = green;
      ctx.fillRect(cx - s * 0.07, py + s * 0.3, s * 0.14, s * 0.56);
      blob(ctx, cx, py + s * 0.3, s * 0.07, green);
      ctx.fillRect(cx - s * 0.24, py + s * 0.48, s * 0.1, s * 0.26);
      ctx.fillRect(cx - s * 0.24, py + s * 0.62, s * 0.19, s * 0.1);
      ctx.fillRect(cx + s * 0.14, py + s * 0.4, s * 0.1, s * 0.24);
      ctx.fillRect(cx + s * 0.05, py + s * 0.54, s * 0.19, s * 0.1);
      ctx.fillStyle = '#9be15d';
      ctx.fillRect(cx - s * 0.03, py + s * 0.34, s * 0.05, s * 0.48);
      break;
    }
    case 'reed': {
      ctx.strokeStyle = '#7a9a3d';
      ctx.lineWidth = Math.max(1, s * 0.06);
      for (const dx of [-0.16, 0, 0.16]) {
        ctx.beginPath();
        ctx.moveTo(cx + s * dx, py + s * 0.86);
        ctx.lineTo(cx + s * dx * 1.4, py + s * 0.34);
        ctx.stroke();
      }
      ctx.fillStyle = '#a67c3f';
      for (const dx of [-0.22, 0, 0.22]) {
        ctx.beginPath();
        ctx.ellipse(cx + s * dx, py + s * 0.32, s * 0.05, s * 0.1, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'tuft': {
      ctx.strokeStyle = rainfall < 30 ? '#b7a34d' : '#7cb342';
      ctx.lineWidth = Math.max(1, s * 0.07);
      for (const lean of [-0.22, -0.08, 0.06, 0.2]) {
        ctx.beginPath();
        ctx.moveTo(cx, py + s * 0.84);
        ctx.lineTo(cx + s * lean, py + s * (0.52 + Math.abs(lean) * 0.3));
        ctx.stroke();
      }
      break;
    }
    case 'snowdrift': {
      ctx.fillStyle = '#d7e7f2';
      ctx.beginPath();
      ctx.ellipse(cx, py + s * 0.78, s * 0.32, s * 0.13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f4fafc';
      ctx.beginPath();
      ctx.ellipse(cx - s * 0.08, py + s * 0.72, s * 0.2, s * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }
}

import { BIOME_COLORS } from '../worldgen/biomes';
import type { LocalMap } from '../local/localMap';
import type { ColonyState } from '../colony/simulation';
import { drawTerrainTiles, stackForBiome, WATER_STACK } from './tileset';
import { decorForCell, hash01, hillshade, type DecorKind } from './landscape';
import { GridCamera } from './camera';

const BUILDING_GLYPH: Record<string, string> = {
  MINE: '⛏', FACTORY: '⚙', POWER_PLANT: '⚡', STORAGE: '▣', HABITAT: '⌂',
};
const BUILDING_BG: Record<string, string> = {
  MINE: '#6d4c2f', FACTORY: '#546e7a', POWER_PLANT: '#b8860b', STORAGE: '#455a64', HABITAT: '#2e7d32',
};

export interface ColonyViewState {
  hoverCell: { x: number; y: number } | null;
  selectedTool: string; // BuildingType oder 'DEMOLISH'
}

/** Lokale Strategiekarte mit frei platzierbaren Gebäuden. Zoombar (Kamera). */
export class ColonyView {
  private cell = 8;
  private offX = 0;
  private offY = 0;
  private readonly camera = new GridCamera(10);

  zoomAt(px: number, py: number, factor: number): void { this.camera.zoomAt(px, py, factor); }
  panBy(dx: number, dy: number): void { this.camera.panBy(dx, dy); }
  resetCamera(): void { this.camera.reset(); }
  getZoom(): number { return this.camera.getZoom(); }

  draw(ctx: CanvasRenderingContext2D, local: LocalMap, colony: ColonyState | null, state: ColonyViewState): void {
    const W = ctx.canvas.width, H = ctx.canvas.height;
    const { width: w, height: h } = local;
    ctx.fillStyle = '#05070d';
    ctx.fillRect(0, 0, W, H);
    const view = this.camera.setGrid(local, W, H, w, h);
    this.cell = view.cell;
    this.offX = view.offX;
    this.offY = view.offY;

    // 1) Farbflächen als Unterlage, 2) CrunchyTile-Blob-Layer darüber
    // (Wasserzellen nur Ozean-Layer), 3) Erz-Punkte und Gebäude.
    for (const t of local.tiles) {
      const px = this.offX + t.x * this.cell, py = this.offY + t.y * this.cell;
      ctx.fillStyle = t.water === 'OCEAN' || t.water === 'LAKE' ? '#1d4e89'
        : t.water === 'RIVER' ? '#2f7fc4'
        : BIOME_COLORS[t.biome];
      ctx.fillRect(px, py, this.cell, this.cell);
    }
    drawTerrainTiles(ctx, {
      width: w, height: h, cell: this.cell, offX: this.offX, offY: this.offY,
      stacks: local.tiles.map((t) => (t.water !== 'NONE' ? WATER_STACK : stackForBiome(t.biome))),
    });

    // 2b) Höhenrelief: NW-Licht-Schattierung aus dem Elevationsgradienten der
    // lokalen Karte (die Felder stammen vom Landeplatz/`expandLandingTile`).
    for (const t of local.tiles) {
      if (t.water !== 'NONE') continue;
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
      for (const t of local.tiles) {
        if (t.water !== 'NONE') continue;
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
    for (const t of local.tiles) {
      const px = this.offX + t.x * this.cell, py = this.offY + t.y * this.cell;
      // Erzreichtum als dunkler Punkt (Intensität ∝ Reichtum).
      if (t.oreRichness >= 40 && t.water === 'NONE' && this.cell >= 6) {
        ctx.fillStyle = `rgba(30,20,8,${0.35 + (t.oreRichness / 100) * 0.55})`;
        const r = Math.max(1, this.cell * 0.16);
        ctx.beginPath();
        ctx.arc(px + this.cell / 2, py + this.cell / 2, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (colony) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const b of colony.buildings) {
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
    ctx.fillText(`Lokale Karte ${w}×${h} — Eltern-Tile (${local.parentTileX}, ${local.parentTileY})${zoomTxt}`, 12, 16);
  }

  cellAt(px: number, py: number, local: LocalMap): { x: number; y: number } | null {
    const x = Math.floor((px - this.offX) / this.cell);
    const y = Math.floor((py - this.offY) / this.cell);
    if (x < 0 || y < 0 || x >= local.width || y >= local.height) return null;
    return { x, y };
  }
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

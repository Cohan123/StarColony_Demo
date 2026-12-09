import { BIOME_COLORS } from '../worldgen/biomes';
import type { LocalMap } from '../local/localMap';
import type { ColonyState } from '../colony/simulation';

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

/** Lokale Strategiekarte mit frei platzierbaren Gebäuden. */
export class ColonyView {
  private cell = 8;
  private offX = 0;
  private offY = 0;

  draw(ctx: CanvasRenderingContext2D, local: LocalMap, colony: ColonyState | null, state: ColonyViewState): void {
    const W = ctx.canvas.width, H = ctx.canvas.height;
    const { width: w, height: h } = local;
    ctx.fillStyle = '#05070d';
    ctx.fillRect(0, 0, W, H);
    const availW = W - 24, availH = H - 24;
    this.cell = Math.max(2, Math.floor(Math.min(availW / w, availH / h)));
    this.offX = Math.floor((W - this.cell * w) / 2);
    this.offY = Math.floor((H - this.cell * h) / 2);

    for (const t of local.tiles) {
      const px = this.offX + t.x * this.cell, py = this.offY + t.y * this.cell;
      ctx.fillStyle = t.water === 'OCEAN' || t.water === 'LAKE' ? '#1d4e89'
        : t.water === 'RIVER' ? '#2f7fc4'
        : BIOME_COLORS[t.biome];
      ctx.fillRect(px, py, this.cell, this.cell);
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
    ctx.fillText(`Lokale Karte ${w}×${h} — Eltern-Tile (${local.parentTileX}, ${local.parentTileY})`, 12, 16);
  }

  cellAt(px: number, py: number, local: LocalMap): { x: number; y: number } | null {
    const x = Math.floor((px - this.offX) / this.cell);
    const y = Math.floor((py - this.offY) / this.cell);
    if (x < 0 || y < 0 || x >= local.width || y >= local.height) return null;
    return { x, y };
  }
}

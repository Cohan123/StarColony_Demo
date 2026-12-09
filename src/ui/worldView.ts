import { BIOME_COLORS } from '../worldgen/biomes';
import type { GeneratedWorld } from '../worldgen/generator';
import { landingSuitability } from '../local/localMap';

export interface WorldViewState {
  selectedTile: number | null;
  hoverTile: number | null;
  showSuitability: boolean;
}

/** DF-Embark-ähnliche Weltkarte: Biome, Flüsse, Vulkane, Peaks. */
export class WorldView {
  private cell = 4;
  private offX = 0;
  private offY = 0;

  draw(ctx: CanvasRenderingContext2D, world: GeneratedWorld, state: WorldViewState): void {
    const W = ctx.canvas.width, H = ctx.canvas.height;
    const { width: w, height: h } = world.fields;
    ctx.fillStyle = '#05070d';
    ctx.fillRect(0, 0, W, H);

    const availW = W - 24, availH = H - 24;
    this.cell = Math.max(1, Math.floor(Math.min(availW / w, availH / h)));
    this.offX = Math.floor((W - this.cell * w) / 2);
    this.offY = Math.floor((H - this.cell * h) / 2);
    const peakSet = new Set(world.peaks);
    const volcanoSet = new Set(world.volcanoes);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        ctx.fillStyle = BIOME_COLORS[world.biomes[i]];
        ctx.fillRect(this.offX + x * this.cell, this.offY + y * this.cell, this.cell, this.cell);
        if (state.showSuitability && world.biomes[i] !== 'OCEAN') {
          const s = landingSuitability(world, i);
          ctx.fillStyle = `rgba(126,224,129,${(s / 100) * 0.55})`;
          ctx.fillRect(this.offX + x * this.cell, this.offY + y * this.cell, this.cell, this.cell);
        }
      }
    }
    // Flüsse/Seen als blaue Markierung über dem Biom.
    ctx.fillStyle = 'rgba(80,180,255,0.85)';
    for (let i = 0; i < w * h; i++) {
      if (!world.river[i] && !world.lake[i]) continue;
      const x = i % w, y = Math.floor(i / w);
      const px = this.offX + x * this.cell, py = this.offY + y * this.cell;
      ctx.fillRect(px + this.cell * 0.3, py + this.cell * 0.3, Math.max(1, this.cell * 0.4), Math.max(1, this.cell * 0.4));
    }
    // Vulkane (orange) und Peaks (weiß) — nur wenn Zellen groß genug sind.
    if (this.cell >= 3) {
      for (const i of volcanoSet) {
        const x = i % w, y = Math.floor(i / w);
        ctx.fillStyle = '#ff8c42';
        ctx.beginPath();
        ctx.arc(this.offX + (x + 0.5) * this.cell, this.offY + (y + 0.5) * this.cell, Math.max(1, this.cell * 0.45), 0, Math.PI * 2);
        ctx.fill();
      }
      for (const i of peakSet) {
        const x = i % w, y = Math.floor(i / w);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(this.offX + (x + 0.5) * this.cell, this.offY + (y + 0.5) * this.cell, Math.max(1, this.cell * 0.3), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const outline = (idx: number | null, color: string, lw: number) => {
      if (idx === null) return;
      const x = idx % w, y = Math.floor(idx / w);
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.strokeRect(this.offX + x * this.cell - 0.5, this.offY + y * this.cell - 0.5, this.cell + 1, this.cell + 1);
      ctx.lineWidth = 1;
    };
    outline(state.hoverTile, '#57c7ff', 1);
    outline(state.selectedTile, '#ffb454', 2);

    ctx.fillStyle = '#8fa3c4';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${world.params.title} — ${w}×${h} Tiles`, 12, 16);
  }

  tileAt(px: number, py: number, world: GeneratedWorld): number | null {
    const x = Math.floor((px - this.offX) / this.cell);
    const y = Math.floor((py - this.offY) / this.cell);
    if (x < 0 || y < 0 || x >= world.fields.width || y >= world.fields.height) return null;
    return y * world.fields.width + x;
  }
}

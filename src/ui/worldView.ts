import { BIOME_COLORS } from '../worldgen/biomes';
import type { GeneratedWorld } from '../worldgen/generator';
import { landingSuitability } from '../local/localMap';
import { drawTerrainTiles, stackForBiome, WATER_STACK } from './tileset';
import { GridCamera } from './camera';
import { planetRoutes, routeSeed, type PlanetColony } from '../planet/planetNetwork';
import { shuttlePose } from './vehicles';

export interface WorldViewState {
  selectedTile: number | null;
  hoverTile: number | null;
  showSuitability: boolean;
  /** Tile der gegründeten Kolonie (Symbol auf der Karte) oder null. */
  colonyTile: number | null;
  /** Alle Kolonien des Spielstands (Routen + Torstationen). */
  planetColonies?: PlanetColony[];
  /** Zeit in Sekunden für Shuttle-Animation. */
  timeSec: number;
}

/** Halbe Größe des Kolonie-Symbols in Canvas-Px: sichtbar auch bei 4px-Zellen, gedeckelt bei Zoom. */
export function colonyMarkerRadius(cell: number): number {
  return Math.min(16, Math.max(5, cell * 0.9));
}

/** DF-Embark-ähnliche Weltkarte: Biome, Flüsse, Vulkane, Peaks. Zoombar (Kamera). */
export class WorldView {
  private cell = 4;
  private offX = 0;
  private offY = 0;
  private readonly camera = new GridCamera(16);

  zoomAt(px: number, py: number, factor: number): void { this.camera.zoomAt(px, py, factor); }
  panBy(dx: number, dy: number): void { this.camera.panBy(dx, dy); }
  resetCamera(): void { this.camera.reset(); }
  getZoom(): number { return this.camera.getZoom(); }

  draw(ctx: CanvasRenderingContext2D, world: GeneratedWorld, state: WorldViewState): void {
    const W = ctx.canvas.width, H = ctx.canvas.height;
    const { width: w, height: h } = world.fields;
    ctx.fillStyle = '#05070d';
    ctx.fillRect(0, 0, W, H);

    const view = this.camera.setGrid(world, W, H, w, h);
    this.cell = view.cell;
    this.offX = view.offX;
    this.offY = view.offY;
    const peakSet = new Set(world.peaks);
    const volcanoSet = new Set(world.volcanoes);

    // Farbflächen als Unterlage (auch unter den Layer-Kanten); darüber die
    // CrunchyTile-Blob-Layer (See-Zellen als Wasser). Fällt weg, solange die
    // Sheets nicht geladen sind oder die Zellen zu klein wären.
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        ctx.fillStyle = BIOME_COLORS[world.biomes[i]];
        ctx.fillRect(this.offX + x * this.cell, this.offY + y * this.cell, this.cell, this.cell);
      }
    }
    drawTerrainTiles(ctx, {
      width: w, height: h, cell: this.cell, offX: this.offX, offY: this.offY,
      stacks: world.biomes.map((b, i) => (world.lake[i] ? WATER_STACK : stackForBiome(b))),
    });
    if (state.showSuitability) {
      for (let i = 0; i < w * h; i++) {
        if (world.biomes[i] === 'OCEAN') continue;
        const s = landingSuitability(world, i);
        ctx.fillStyle = `rgba(126,224,129,${(s / 100) * 0.55})`;
        ctx.fillRect(this.offX + (i % w) * this.cell, this.offY + Math.floor(i / w) * this.cell, this.cell, this.cell);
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

    // Kolonie-Symbole an den Landeplätzen (Rhombus mit Kern; Flagge + Label
    // bei ausreichender Zellgröße), unabhängig von Auswahl/Hover.
    // Mehrere Kolonien: aktive Kolonie mit Flagge/Label, übrige als Rhombus.
    const colonyTiles: Array<{ tile: number; active: boolean; capital: boolean }> = [];
    const seenTiles = new Set<number>();
    if (state.planetColonies?.length) {
      for (const c of state.planetColonies) {
        if (!seenTiles.has(c.tileIndex)) {
          seenTiles.add(c.tileIndex);
          colonyTiles.push({ tile: c.tileIndex, active: c.tileIndex === state.colonyTile, capital: c.isCapital });
        }
      }
    }
    if (state.colonyTile !== null && !seenTiles.has(state.colonyTile)) {
      colonyTiles.push({ tile: state.colonyTile, active: true, capital: false });
    }
    for (const { tile: i, active: isActive, capital: isCapitalColony } of colonyTiles) {
      const cx = this.offX + (i % w + 0.5) * this.cell;
      const cy = this.offY + (Math.floor(i / w) + 0.5) * this.cell;
      const r = colonyMarkerRadius(this.cell);
      ctx.fillStyle = 'rgba(34,211,238,0.25)';
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r, cy);
      ctx.closePath();
      ctx.fillStyle = '#22d3ee';
      ctx.fill();
      ctx.strokeStyle = '#06202a';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.45); ctx.lineTo(cx + r * 0.45, cy); ctx.lineTo(cx, cy + r * 0.45); ctx.lineTo(cx - r * 0.45, cy);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      if (isActive && r >= 9) {
        // Flagge auf dem Rhombus (nur aktive Kolonie)
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy - r * 0.8);
        ctx.lineTo(cx, cy - r * 1.9);
        ctx.stroke();
        ctx.fillStyle = '#ffb454';
        ctx.beginPath();
        ctx.moveTo(cx, cy - r * 1.9);
        ctx.lineTo(cx + r * 0.95, cy - r * 1.58);
        ctx.lineTo(cx, cy - r * 1.26);
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = 1;
      }
      if (isCapitalColony) {
        // Goldstern über der Hauptstadt
        const sx2 = cx, sy2 = cy - r * 1.7;
        const sr2 = Math.max(2.5, r * 0.42);
        ctx.fillStyle = '#f9a825';
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const ang = -Math.PI / 2 + (k * Math.PI) / 5;
          const rr = k % 2 === 0 ? sr2 : sr2 * 0.45;
          const px2 = sx2 + Math.cos(ang) * rr, py2 = sy2 + Math.sin(ang) * rr;
          if (k === 0) ctx.moveTo(px2, py2); else ctx.lineTo(px2, py2);
        }
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.lineWidth = 0.75;
        ctx.stroke();
        ctx.lineWidth = 1;
      }
      if (isActive && this.cell >= 12) {
        ctx.font = '11px sans-serif';
        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        ctx.fillText('Kolonie', cx + r + 3, cy + 4 + 1);
        ctx.fillStyle = '#a5f3fc';
        ctx.fillText('Kolonie', cx + r + 3, cy + 4);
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
    // Handelsrouten zwischen Tor-Kolonien (Bögen) + Torstationen.
    // Muss vor Hover/Auswahl stehen, damit die Markierungen lesbar bleiben.
    if (state.planetColonies && state.planetColonies.length) {
      const routes = planetRoutes(state.planetColonies, w, h);
      for (const route of routes) {
        ctx.strokeStyle = 'rgba(34,211,238,0.75)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        route.points.forEach((p, i) => {
          const sx = this.offX + (p.x + 0.5) * this.cell;
          const sy = this.offY + (p.y + 0.5) * this.cell;
          if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
        });
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineWidth = 1;
        // Shuttle auf der Route (heller Kern + Glow, Richtung = Fracht)
        const pose = shuttlePose(route, state.timeSec, routeSeed(route.a, route.b));
        const sx = this.offX + (pose.x + 0.5) * this.cell;
        const sy = this.offY + (pose.y + 0.5) * this.cell;
        const sr = Math.min(9, Math.max(3, this.cell * 0.55));
        ctx.fillStyle = 'rgba(125,211,252,0.4)';
        ctx.beginPath(); ctx.arc(sx, sy, sr * 1.7, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath();
        ctx.moveTo(sx, sy - sr); ctx.lineTo(sx + sr, sy); ctx.lineTo(sx, sy + sr); ctx.lineTo(sx - sr, sy);
        ctx.closePath();
        ctx.fillStyle = '#7dd3fc'; ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(sx, sy, Math.max(1, sr * 0.35), 0, Math.PI * 2); ctx.fill();
      }
      for (const c of state.planetColonies) {
        if (!c.gate) continue;
        const cx = this.offX + (c.tileX + 0.5) * this.cell;
        const cy = this.offY + (c.tileY + 0.5) * this.cell;
        const r = colonyMarkerRadius(this.cell);
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 1.35, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = 1;
        if (this.cell >= 10) {
          ctx.font = '10px sans-serif';
          ctx.textAlign = 'left';
          ctx.fillStyle = 'rgba(0,0,0,0.65)';
          ctx.fillText('Tor', cx + r * 1.5 + 2, cy - r * 0.9 + 1);
          ctx.fillStyle = '#a5f3fc';
          ctx.fillText('Tor', cx + r * 1.5 + 2, cy - r * 0.9);
        }
      }
    }

    outline(state.hoverTile, '#57c7ff', 1);
    outline(state.selectedTile, '#ffb454', 2);

    ctx.fillStyle = '#8fa3c4';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'left';
    const zoomTxt = this.camera.getZoom() > 1.01 ? ` · Zoom ×${this.camera.getZoom().toFixed(1)}` : '';
    ctx.fillText(`${world.params.title} — ${w}×${h} Tiles${zoomTxt}`, 12, 16);
  }

  tileAt(px: number, py: number, world: GeneratedWorld): number | null {
    const x = Math.floor((px - this.offX) / this.cell);
    const y = Math.floor((py - this.offY) / this.cell);
    if (x < 0 || y < 0 || x >= world.fields.width || y >= world.fields.height) return null;
    return y * world.fields.width + x;
  }
}

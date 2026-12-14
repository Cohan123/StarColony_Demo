/**
 * Kamera für die Rasteransichten (Weltkarte, Kolonie): Fit –> Zoom (Mausrad/
 * Buttons, zellgenau am Cursor verankert) + Schwenk (Drag). Reine Mathematik,
 * kein Canvas/DOM — zeichnen bleibt in den Views, Hit-Tests rechnen mit
 * denselben `cell`/`offX`/`offY`-Werten zurück.
 *
 * Konvention: Bei Zoom=1 passt das Raster ins Canvas (24 px Rand). Gezoomt
 * wird über `zoomAt` cursorstabil: Der Rasterpunkt unter dem Cursor bleibt
 * unter dem Cursor. `panBy` ist in Canvas-Pixeln.
 */
/** Schwenk-Schritt in Canvas-Pixeln je Pfeiltaste (~1/10 der Canvas-Größe, min. 24px). */
export function arrowPanStep(canvasW: number, canvasH: number): { dx: number; dy: number } {
  return { dx: Math.max(24, canvasW / 10), dy: Math.max(24, canvasH / 10) };
}

/** Pfeiltaste -> Schwenk-Delta (Canvas-Pixel) oder null, wenn keine Pfeiltaste. */
export function arrowPanDelta(
  key: string, canvasW: number, canvasH: number,
): { dx: number; dy: number } | null {
  const s = arrowPanStep(canvasW, canvasH);
  switch (key) {
    case 'ArrowLeft': return { dx: -s.dx, dy: 0 };
    case 'ArrowRight': return { dx: s.dx, dy: 0 };
    case 'ArrowUp': return { dx: 0, dy: -s.dy };
    case 'ArrowDown': return { dx: 0, dy: s.dy };
    default: return null;
  }
}

/** Spielgeschwindigkeit: Stufe 0..3 -> Tick-Intervall in ms (0 = Pause). */
export const SPEED_INTERVALS_MS: readonly number[] = [0, 1000, 500, 250];

export function speedIntervalMs(level: number): number {
  const i = Math.min(3, Math.max(0, Math.round(level)));
  return SPEED_INTERVALS_MS[i];
}

export class GridCamera {
  zoom = 1;
  private camX = 0;
  private camY = 0;
  private key: unknown = null;
  private canvasW = 0;
  private canvasH = 0;
  private gridW = 0;
  private gridH = 0;

  constructor(private readonly maxZoom = 12) {}

  getZoom(): number {
    return this.zoom;
  }

  reset(): void {
    this.zoom = 1;
    this.camX = 0;
    this.camY = 0;
  }

  /** Grid mit neuen Maßen verankern; bei Grid-Wechsel (neues Objekt) Reset. */
  setGrid(key: unknown, canvasW: number, canvasH: number, gridW: number, gridH: number): { cell: number; offX: number; offY: number } {
    if (key !== this.key) {
      this.key = key;
      this.reset();
    }
    this.canvasW = canvasW;
    this.canvasH = canvasH;
    this.gridW = gridW;
    this.gridH = gridH;
    this.clamp();
    const cell = this.cellSize();
    return {
      cell,
      offX: (canvasW - cell * gridW) / 2 + this.camX,
      offY: (canvasH - cell * gridH) / 2 + this.camY,
    };
  }

  cellSize(): number {
    if (!this.gridW || !this.gridH) return 1;
    const fit = Math.min((this.canvasW - 24) / this.gridW, (this.canvasH - 24) / this.gridH);
    return Math.max(0.25, fit * this.zoom);
  }

  /** Zoom um einen Canvas-Punkt (Verankerung), Faktor >1 = hinein. */
  zoomAt(px: number, py: number, factor: number): void {
    if (!this.gridW) return;
    const oldCell = this.cellSize();
    const oldOffX = (this.canvasW - oldCell * this.gridW) / 2 + this.camX;
    const oldOffY = (this.canvasH - oldCell * this.gridH) / 2 + this.camY;
    const gx = (px - oldOffX) / oldCell;
    const gy = (py - oldOffY) / oldCell;
    this.zoom = Math.min(this.maxZoom, Math.max(1, this.zoom * factor));
    const cell = this.cellSize();
    this.camX = px - gx * cell - (this.canvasW - cell * this.gridW) / 2;
    this.camY = py - gy * cell - (this.canvasH - cell * this.gridH) / 2;
    this.clamp();
  }

  panBy(dx: number, dy: number): void {
    this.camX += dx;
    this.camY += dy;
    this.clamp();
  }

  private clamp(): void {
    if (!this.gridW || !this.canvasW) return;
    const cell = this.cellSize();
    const mapW = cell * this.gridW;
    const mapH = cell * this.gridH;
    const margin = 48;
    // Erlaubter Ursprung (offX/offY): Raster darf bis auf `margin` aus dem Bild wandern.
    const minOffX = mapW > this.canvasW ? this.canvasW - mapW - margin : -margin;
    const maxOffX = mapW > this.canvasW ? margin : this.canvasW - mapW + margin;
    const minOffY = mapH > this.canvasH ? this.canvasH - mapH - margin : -margin;
    const maxOffY = mapH > this.canvasH ? margin : this.canvasH - mapH + margin;
    const offX = (this.canvasW - mapW) / 2 + this.camX;
    const offY = (this.canvasH - mapH) / 2 + this.camY;
    const clampedX = Math.min(maxOffX, Math.max(minOffX, offX));
    const clampedY = Math.min(maxOffY, Math.max(minOffY, offY));
    this.camX = clampedX - (this.canvasW - mapW) / 2;
    this.camY = clampedY - (this.canvasH - mapH) / 2;
  }
}

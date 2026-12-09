import { describe, it, expect } from 'vitest';
import { GridCamera } from '../src/ui/camera';

describe('GridCamera (Zoom/Schwenk)', () => {
  it('Zoom 1 = Fit ins Canvas mit 24px-Rand', () => {
    const cam = new GridCamera(12);
    const { cell, offX, offY } = cam.setGrid('w', 960, 640, 48, 48);
    // Fit: min((960-24)/48, (640-24)/48) = 12.833
    expect(cell).toBeCloseTo(616 / 48, 6);
    expect(offX).toBeCloseTo((960 - cell * 48) / 2, 6);
    expect(offY).toBeCloseTo((640 - cell * 48) / 2, 6);
    expect(cam.getZoom()).toBe(1);
  });

  it('zoomAt hält den Rasterpunkt unter dem Cursor fest', () => {
    const cam = new GridCamera(12);
    const before = cam.setGrid('w', 960, 640, 129, 129);
    const px = 300, py = 250;
    const gx = (px - before.offX) / before.cell;
    const gy = (py - before.offY) / before.cell;
    cam.zoomAt(px, py, 2.5);
    const after = cam.setGrid('w', 960, 640, 129, 129);
    expect((px - after.offX) / after.cell).toBeCloseTo(gx, 6);
    expect((py - after.offY) / after.cell).toBeCloseTo(gy, 6);
    expect(cam.getZoom()).toBe(2.5);
    expect(after.cell).toBeCloseTo(before.cell * 2.5, 6);
  });

  it('Zoom klemmt auf [1, maxZoom]', () => {
    const cam = new GridCamera(8);
    cam.setGrid('w', 960, 640, 48, 48);
    cam.zoomAt(480, 320, 100);
    expect(cam.getZoom()).toBe(8);
    cam.zoomAt(480, 320, 0.001);
    expect(cam.getZoom()).toBe(1);
  });

  it('panBy verschiebt, bleibt aber im Klemmbereich (Raster nicht aus dem Bild schwenken)', () => {
    const cam = new GridCamera(12);
    cam.setGrid('w', 960, 640, 48, 48);
    cam.zoomAt(480, 320, 4);
    const a = cam.setGrid('w', 960, 640, 48, 48);
    cam.panBy(5000, -5000);
    const b = cam.setGrid('w', 960, 640, 48, 48);
    // Ursprung darf nicht weiter als 48px über die Canvas-Kante hinaus
    expect(b.offX).toBeGreaterThan(0);
    expect(b.offX).toBeLessThanOrEqual(48 + 1e-9);
    expect(b.offY).toBeLessThan(640);
    expect(b.offY + b.cell * 48).toBeGreaterThanOrEqual(640 - 48 - 1e-9);
    expect(b.offX).not.toBe(a.offX);
    // Zurückschwenken innerhalb des Bereichs wirkt wieder
    cam.panBy(-100, 100);
    const c = cam.setGrid('w', 960, 640, 48, 48);
    expect(c.offX).toBeCloseTo(b.offX - 100, 6);
  });

  it('Grid-Wechsel (neues Objekt) setzt Zoom zurück, gleiches Objekt behält ihn', () => {
    const cam = new GridCamera(12);
    const w1 = {}, w2 = {};
    cam.setGrid(w1, 960, 640, 48, 48);
    cam.zoomAt(480, 320, 3);
    cam.setGrid(w1, 960, 640, 48, 48);
    expect(cam.getZoom()).toBe(3);
    cam.setGrid(w2, 960, 640, 48, 48);
    expect(cam.getZoom()).toBe(1);
    cam.zoomAt(480, 320, 2);
    cam.reset();
    expect(cam.getZoom()).toBe(1);
  });
});

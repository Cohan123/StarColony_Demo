import type { StarSystem } from '../system/starSystem';
import { habitabilityScore } from '../system/starSystem';

export interface SystemViewState {
  selectedPlanetId: number | null;
  hoverPlanetId: number | null;
}

interface PlanetScreenPos { x: number; y: number; r: number; id: number }

/** Zeichnet das Sonnensystem (Stern, Bahnen, Planeten). Liefert Hit-Tests. */
export class SystemView {
  private positions: PlanetScreenPos[] = [];

  draw(ctx: CanvasRenderingContext2D, system: StarSystem, state: SystemViewState): void {
    const W = ctx.canvas.width, H = ctx.canvas.height;
    const cx = W / 2, cy = H / 2;
    ctx.fillStyle = '#05070d';
    ctx.fillRect(0, 0, W, H);

    // Hintergrundsterne (deterministischer Pseudo-Zufall aus Seed-Hash).
    let seed = 1234567;
    for (let i = 0; i < 260; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const x = seed % W;
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const y = seed % H;
      ctx.fillStyle = `rgba(200,220,255,${0.25 + ((seed >> 8) % 10) / 18})`;
      ctx.fillRect(x, y, 1.4, 1.4);
    }

    const maxOrbit = Math.max(...system.planets.map((p) => p.orbitAU), 1);
    const maxR = Math.min(W, H) * 0.46;
    this.positions = [];

    // Bahnen + Planeten (von außen nach innen für Überlagerung).
    for (let i = system.planets.length - 1; i >= 0; i--) {
      const p = system.planets[i];
      const orbitR = 40 + (p.orbitAU / maxOrbit) * (maxR - 40);
      ctx.strokeStyle = 'rgba(120,150,200,0.35)';
      ctx.beginPath();
      ctx.arc(cx, cy, orbitR, 0, Math.PI * 2);
      ctx.stroke();

      const angle = (p.id * 2.399963) % (Math.PI * 2); // goldener Winkel: stabile Streuung
      const x = cx + Math.cos(angle) * orbitR;
      const y = cy + Math.sin(angle) * orbitR;
      const r = p.landable ? clampNum(3 + p.radiusKm / 6371 * 5, 3, 11) : clampNum(4 + p.radiusKm / 24000 * 8, 5, 16);
      this.positions.push({ x, y, r, id: p.id });

      const selected = state.selectedPlanetId === p.id;
      const hovered = state.hoverPlanetId === p.id;
      if (selected || hovered) {
        ctx.strokeStyle = selected ? '#ffb454' : '#57c7ff';
        ctx.lineWidth = selected ? 2 : 1;
        ctx.beginPath();
        ctx.arc(x, y, r + 5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = 1;
      }

      if (!p.landable) {
        const grad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.2, x, y, r);
        grad.addColorStop(0, '#e8c07a');
        grad.addColorStop(1, '#8a5f2a');
        ctx.fillStyle = grad;
      } else {
        const hab = habitabilityScore(p);
        ctx.fillStyle = hab >= 55 ? '#4da3ff' : hab >= 30 ? '#7d8aa0' : '#b06a4a';
      }
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      if (p.hasRing) {
        ctx.strokeStyle = 'rgba(232,192,122,0.8)';
        ctx.beginPath();
        ctx.ellipse(x, y, r * 1.9, r * 0.55, -0.3, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (p.moons.length > 0) {
        ctx.fillStyle = '#cfd8e6';
        ctx.beginPath();
        ctx.arc(x + r + 4, y - r * 0.5, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      if (selected || hovered) {
        ctx.fillStyle = '#d7e1f2';
        ctx.font = '12px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(p.name, x, y - r - 9);
      }
    }

    // Zentralstern.
    const starR = 16;
    const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, starR * 2.6);
    grad.addColorStop(0, '#fff3c4');
    grad.addColorStop(0.35, '#ffd76a');
    grad.addColorStop(1, 'rgba(255,180,60,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, starR * 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff8dd';
    ctx.beginPath();
    ctx.arc(cx, cy, starR * 0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d7e1f2';
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(system.star.name, cx, cy + starR * 2.2 + 14);
  }

  planetAt(px: number, py: number): number | null {
    let best: PlanetScreenPos | null = null;
    let bestDist = Infinity;
    for (const pos of this.positions) {
      const d = Math.hypot(pos.x - px, pos.y - py);
      if (d <= Math.max(pos.r + 4, 14) && d < bestDist) { best = pos; bestDist = d; }
    }
    return best?.id ?? null;
  }
}

function clampNum(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

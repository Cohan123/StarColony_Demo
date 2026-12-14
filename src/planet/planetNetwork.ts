/**
 * Interplanetares Kolonie-Netz (Routen auf der Planet/Embark-Karte).
 *
 * Eine Kolonie ist ans Planetennetz angeschlossen, wenn eine ihrer
 * Straßen bis an den Rand der lokalen Karte (48×48) führt — die
 * Rand-Zelle ist die **Anschlussstelle (Tor)** zur Planetenoberfläche.
 * Tore sind Torstationen auf der Weltkarte: Zwischen je zwei Toren
 * einer Welt existiert eine Handelsroute (Bogen mit Kontrollpunkten,
 * rendering in `worldView`). Steht eine Kolonie mit Tor allein, wird
 * sie als Außenposten geführt (Route zum nächsten Tor, sobald eines
 * entsteht — alle Tore einer Welt sind paarweise verbunden).
 *
 * Reine Logik (kein Canvas): Tor-Erkennung aus `LocalMap`+`ColonyState`,
 * Routen-Zusammenstellung aus den Kolonien des Spielstands, Setzen von
 * `ColonyState.planetNetwork` für den Handels-Tick.
 */
import type { ColonyState } from '../colony/simulation';
import { roadList } from '../colony/simulation';
import type { LocalMap } from '../local/localMap';
import { hashTick } from '../colony/simulation';

export interface GateInfo {
  /** Zellen, die am Kartenrand liegen (x=0, x=w-1, y=0 oder y=h-1). */
  cells: Array<{ x: number; y: number }>;
  /** Schwerpunkt der Tor-Zellen (Kartenkoordinaten 0..1). */
  centroid: { x: number; y: number };
  count: number;
}

/** Tor-Anschlussstellen einer Kolonie: Straßen-Zellen am Kartenrand. */
export function gateAnchors(local: LocalMap, colony: ColonyState): GateInfo | null {
  const cells = roadList(colony).filter((r) =>
    r.x === 0 || r.y === 0 || r.x === local.width - 1 || r.y === local.height - 1);
  if (!cells.length) return null;
  const cx = cells.reduce((s, c) => s + c.x, 0) / cells.length;
  const cy = cells.reduce((s, c) => s + c.y, 0) / cells.length;
  return {
    cells,
    centroid: { x: (cx + 0.5) / local.width, y: (cy + 0.5) / local.height },
    count: cells.length,
  };
}

export interface PlanetColony {
  /** Index in der Kolonien-Liste des Spielstands (stabil über Save-Load). */
  index: number;
  tileIndex: number;
  /** Welt-Koordinaten des Landeplatzes. */
  tileX: number;
  tileY: number;
  gate: GateInfo | null;
  /** Mit dieser Kolonie verbundene andere Kolonien (Routen-Partner). */
  routePartners: number[];
}

export interface PlanetRoute {
  a: number;
  b: number;
  /** Bogen-Kontrollpunkt (Welt-Koordinaten, für quadratische Bézier). */
  control: { x: number; y: number };
  /** Wegpunkte entlang des Bogens (für geradlinige Segmente im Rendering). */
  points: Array<{ x: number; y: number }>;
}

/** Alle Kolonien mit Toren auf einer Welt paarweise routen. */
export function planetRoutes(colonies: PlanetColony[], worldW: number, worldH: number): PlanetRoute[] {
  const gated = colonies.filter((c) => c.gate !== null);
  const routes: PlanetRoute[] = [];
  for (let i = 0; i < gated.length; i++) {
    for (let j = i + 1; j < gated.length; j++) {
      const A = gated[i], B = gated[j];
      const midX = (A.tileX + B.tileX) / 2;
      const midY = (A.tileY + B.tileY) / 2;
      const dx = B.tileX - A.tileX, dy = B.tileY - A.tileY;
      const dist = Math.hypot(dx, dy);
      // Kontrollpunkt: Mittig, senkrecht zum Verbindungsweg abgesetzt.
      const lift = dist * 0.28;
      const px = dist > 0 ? (-dy / dist) * lift : 0;
      const py = dist > 0 ? (dx / dist) * lift : 0;
      const control = {
        x: Math.min(worldW - 1, Math.max(0, midX + px)),
        y: Math.min(worldH - 1, Math.max(0, midY + py)),
      };
      const points: Array<{ x: number; y: number }> = [];
      const steps = 16;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const u = 1 - t;
        points.push({
          x: u * u * A.tileX + 2 * u * t * control.x + t * t * B.tileX,
          y: u * u * A.tileY + 2 * u * t * control.y + t * t * B.tileY,
        });
      }
      routes.push({ a: A.index, b: B.index, control, points });
    }
  }
  return routes;
}

/**
 * Kolonien-Status aus Spielstand ableiten und `planetNetwork` frisch setzen
 * (für den Handels-Tick). Wird bei Landung + Laden aufgerufen.
 * Aktuell kennt ein Spielstand eine aktive Kolonie; die Struktur trägt
 * bereits mehrere (für Außenposten-Erweiterungen).
 */
export function refreshPlanetNetwork(colonies: Array<{ local: LocalMap | null; colony: ColonyState | null }>, baseSeed: number): PlanetColony[] {
  const result: PlanetColony[] = [];
  colonises(colonies).forEach((entry, index) => {
    const gate = entry.local && entry.colony ? gateAnchors(entry.local, entry.colony) : null;
    const partners: number[] = [];
    // Partner sind alle anderen Kolonien mit Tor (paarweise Routen).
    result.push({
      index,
      tileIndex: entry.local!.parentTileIndex,
      tileX: entry.local!.parentTileX,
      tileY: entry.local!.parentTileY,
      gate,
      routePartners: partners,
    });
  });
  for (const c of result) {
    c.routePartners = result
      .filter((o) => o.index !== c.index && o.gate !== null && c.gate !== null)
      .map((o) => o.index);
  }
  result.forEach((c, i) => {
    const entry = colonises(colonies)[i];
    if (entry.colony) {
      entry.colony.planetNetwork = {
        connectedColonies: c.routePartners.length,
        seed: (baseSeed ^ Math.imul(c.index + 1, 0x9e3779b1)) >>> 0,
      };
    }
  });
  return result;
}

function colonises(list: Array<{ local: LocalMap | null; colony: ColonyState | null }>) {
  return list.filter((e) => e.local !== null);
}

/** Deterministischer Seed-Anteil für Tor-Routen (Render-Stabilität). */
export function routeSeed(indexA: number, indexB: number): number {
  return hashTick((indexA + 1) * 1000003, indexB * 9176 + 77);
}

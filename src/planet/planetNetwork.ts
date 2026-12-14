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
import { roadList, storageCapacity, routingOf, hasStaffedLogisticsHub, DEFAULT_ROUTING, type RoutingPolicy } from '../colony/simulation';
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
  /** Enthält das Koloniezentrum (Hauptstadt des Planeten). */
  isCapital: boolean;
}

/** Gibt es auf diesem Planeten bereits ein Koloniezentrum (in irgendeiner Kolonie)? */
export function planetHasColonyCenter(colonies: Array<{ colony: ColonyState | null }>): boolean {
  return colonies.some((c) => c.colony?.buildings.some((b) => b.type === 'COLONY_CENTER'));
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
      isCapital: entry.colony?.buildings.some((b) => b.type === 'COLONY_CENTER') ?? false,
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

export interface TradeFlow {
  fromColony: number;
  toColony: number;
  ore: number;
  goods: number;
}

/**
 * Versorgungs-Handel zwischen allen Tor-Kolonien (vor dem Tick aufrufen):
 * Jeder Tag fließt Erz von Überschuss- zu Mangel-Kolonien und Güter in
 * Gegenrichtung — gedeckelt, deterministisch (Hash aus Tick + Kolonie-Seed).
 * Mengen: Erz bis 4/Tag je Route, Güter bis 3/Tag je Route; nur was Sender
 * hat (Erz ≥ 4 für Versand; Güter-Versand nur bei Bestand > 20).
 * Mutation der ColonyStates inklusive Lager-Deckel.
 */
export function applyPlanetTrade(
  colonies: ColonyState[], tick: number,
): { flows: TradeFlow[]; perColonyOre: Map<number, number>; perColonyGoods: Map<number, number> } {
  const flows: TradeFlow[] = [];
  const perOre = new Map<number, number>();
  const perGoods = new Map<number, number>();
  const caps = colonies.map((c) => storageCapacity(c));
  // Kapazität je Route: Basis 4 Erz / 3 Güter; BESCHICKTES Logistikzentrum verdoppelt.
  const oreCapOf = (c: ColonyState): number => (hasStaffedLogisticsHub(c) ? 8 : 4);
  const goodsCapOf = (c: ColonyState): number => (hasStaffedLogisticsHub(c) ? 6 : 3);
  // Richtlinien gelten nur mit besetztem Logistikzentrum; sonst Defaults (alles an).
  const effRouting = (c: ColonyState): RoutingPolicy =>
    hasStaffedLogisticsHub(c) ? routingOf(c) : DEFAULT_ROUTING;
  const sendsOre = colonies.map((c) => {
    const r = effRouting(c);
    return (c.planetNetwork?.connectedColonies ?? 0) >= 1 && r.exportOre && c.ore >= 4
      ? Math.min(oreCapOf(c), Math.floor((c.ore - 4) / 2) + 1)
      : 0;
  });
  void tick;
  const inNet = (c: ColonyState): boolean => (c.planetNetwork?.connectedColonies ?? 0) >= 1;

  // --- Erz: Überschuss (Export erlaubt) -> Mangel (Import erlaubt) ---
  const oreOrder = colonies.map((c, i) => i).sort((a, b) => colonies[b].ore - colonies[a].ore);
  for (const si of oreOrder) {
    if (!sendsOre[si]) continue;
    const sender = colonies[si];
    let remaining = sendsOre[si];
    const receivers = colonies
      .map((c, i) => i)
      .filter((i) => i !== si && inNet(colonies[i]) && effRouting(colonies[i]).importOre)
      .sort((a, b) => colonies[a].ore - colonies[b].ore);
    for (const ri of receivers) {
      if (remaining <= 0) break;
      const recv = colonies[ri];
      const room = Math.max(0, caps[ri] - recv.ore);
      const amount = Math.min(remaining, room, oreCapOf(recv));
      if (amount <= 0) continue;
      sender.ore -= amount;
      recv.ore += amount;
      remaining -= amount;
      flows.push({ fromColony: si, toColony: ri, ore: amount, goods: 0 });
      perOre.set(si, (perOre.get(si) ?? 0) - amount);
      perOre.set(ri, (perOre.get(ri) ?? 0) + amount);
    }
  }

  // --- Güter: Überschuss >20 (Export erlaubt) -> Mangel (Import erlaubt) ---
  const goodsOrder = colonies.map((c, i) => i).sort((a, b) => colonies[b].goods - colonies[a].goods);
  for (const si of goodsOrder) {
    const sender = colonies[si];
    if (!inNet(sender) || !effRouting(sender).exportGoods || sender.goods <= 20) continue;
    let remaining = Math.min(goodsCapOf(sender), sender.goods - 20);
    const receivers = colonies
      .map((c, i) => i)
      .filter((i) => i !== si && inNet(colonies[i]) && effRouting(colonies[i]).importGoods)
      .sort((a, b) => colonies[a].goods - colonies[b].goods);
    for (const ri of receivers) {
      if (remaining <= 0) break;
      const recv = colonies[ri];
      const room = Math.max(0, caps[ri] - recv.goods);
      const amount = Math.min(remaining, room, goodsCapOf(recv));
      if (amount <= 0) continue;
      sender.goods -= amount;
      recv.goods += amount;
      remaining -= amount;
      const last = flows[flows.length - 1];
      if (last && last.fromColony === si && last.toColony === ri) last.goods += amount;
      else flows.push({ fromColony: si, toColony: ri, ore: 0, goods: amount });
      perGoods.set(si, (perGoods.get(si) ?? 0) - amount);
      perGoods.set(ri, (perGoods.get(ri) ?? 0) + amount);
    }
  }
  return { flows, perColonyOre: perOre, perColonyGoods: perGoods };
}

/** Deterministischer Seed-Anteil für Tor-Routen (Render-Stabilität). */
export function routeSeed(indexA: number, indexB: number): number {
  return hashTick((indexA + 1) * 1000003, indexB * 9176 + 77);
}

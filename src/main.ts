import { Rng, randomSeedString } from './core/rng';
import {
  newGame, enterPlanet, landAt, serializeGame, deserializeGame, deserializeWorld,
  activeColony, syncLegacyFields, type GameState,
} from './save/savegame';
import { WorldGenerationError, type GeneratedWorld } from './worldgen/generator';
import { habitabilityScore } from './system/starSystem';
import { BIOME_COLORS, BIOME_LABELS_DE } from './worldgen/biomes';
import { BIOME_NAMES, serializeParams } from './worldgen/params';
import { landingSuitability } from './local/localMap';
import {
  BUILDING_DEFS, placeBuilding, removeBuilding, tickColony,
  energyBalance, housingCapacity, buildingAtCell, footprintCells,
  placeRoad, removeRoad, roadAt, roadComponents, ROAD_COST_ORE,
  dailyBalance, foodOf, routingOf, hasLogisticsHub, staffingSummary, isStaffed, addManualRoute, removeManualRoute, manualRoutes,
  type BuildingType,
} from './colony/simulation';
import { SystemView } from './ui/systemView';
import { WorldView } from './ui/worldView';
import { ColonyView } from './ui/colonyView';
import { loadTilesets } from './ui/tileset';
import { decorForCell, hash01, landscapeProfile, type DecorKind } from './ui/landscape';
import { levelLabel, topLevelForTile } from './ui/zlevels';
import { arrowPanDelta, speedIntervalMs } from './ui/camera';
import { oreTierFor, ORE_TIER_LABELS_DE } from './ui/resources';
import { refreshPlanetNetwork, planetRoutes, gateAnchors, applyPlanetTrade, planetHasColonyCenter, type PlanetColony } from './planet/planetNetwork';
import { hasRoadPath } from './ui/vehicles';

type ViewName = 'system' | 'world' | 'colony';
type Tool = BuildingType | 'ROAD' | 'ROUTE' | 'DEMOLISH';

const SAVE_KEY = 'starcolony-save-v1';

const DECOR_LABELS_DE: Record<DecorKind, string> = {
  pine: 'Nadelbaum', oak: 'Laubbaum', bush: 'Strauch', rock: 'Felsblock',
  crystal: 'Erzkristalle', cactus: 'Kaktus', reed: 'Schilf', tuft: 'Grasbüschel', snowdrift: 'Schneeverwehung',
};

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Element #${id} fehlt`);
  return node as T;
}

class App {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private state: GameState;
  private world: GeneratedWorld | null = null;
  private view: ViewName = 'system';
  private readonly systemView = new SystemView();
  private readonly worldView = new WorldView();
  private readonly colonyView = new ColonyView();
  private selectedPlanetId: number | null = null;
  private hoverPlanetId: number | null = null;
  private selectedTile: number | null = null;
  private hoverTile: number | null = null;
  private showSuitability = false;
  private showResourceOverlay = false;
  private tool: Tool = 'POWER_PLANT';
  private routeSourceId: number | null = null;
  private routeSourceCell: { x: number; y: number } | null = null;
  private hoverCell: { x: number; y: number } | null = null;
  private autoplay = false;
  private autoTimer: number | null = null;
  private colonyMsg = '';

  constructor() {
    this.canvas = el<HTMLCanvasElement>('game-canvas');
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas-Kontext nicht verfügbar');
    this.ctx = ctx;
    const seed = randomSeedString(new Rng(Date.now() & 0xffffffff));
    this.state = newGame(seed);
    this.bindEvents();
    this.refresh();
    // Oberflächen-Sheets laden; bis dahin zeichnen die Views Farbflächen.
    loadTilesets(() => this.draw());
    // Animations-Schleife für Fahrzeuge/Shuttles (nur Welt-/Kolonieansicht, ~30 fps).
    let lastFrame = 0;
    const animLoop = (now: number): void => {
      if ((this.view === 'colony' || this.view === 'world') && now - lastFrame > 33) {
        lastFrame = now;
        this.draw();
      }
      requestAnimationFrame(animLoop);
    };
    requestAnimationFrame(animLoop);
  }

  // ---------- Ereignisse ----------

  private bindEvents(): void {
    document.querySelectorAll<HTMLButtonElement>('#viewnav .navbtn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const v = btn.dataset.view as ViewName;
        if (btn.disabled) return;
        this.view = v;
        this.refresh();
      });
    });

    this.canvas.addEventListener('mousemove', (ev) => this.onMouseMove(ev));
    this.canvas.addEventListener('mousedown', (ev) => this.onMouseDown(ev));
    this.canvas.addEventListener('mouseup', (ev) => this.onMouseUp(ev));
    this.canvas.addEventListener('click', (ev) => this.onClick(ev));
    this.canvas.addEventListener('wheel', (ev) => this.onWheel(ev), { passive: false });
    this.canvas.addEventListener('dblclick', () => this.resetZoom());
    document.addEventListener('keydown', (ev) => this.onKeyDown(ev));

    el<HTMLSelectElement>('colony-select').addEventListener('change', (ev) => {
      this.selectColony(Number((ev.target as HTMLSelectElement).value));
    });
    el<HTMLButtonElement>('btn-save').addEventListener('click', () => this.saveGame());
    el<HTMLButtonElement>('btn-load').addEventListener('click', () => this.loadGame());
    el<HTMLInputElement>('file-load').addEventListener('change', (ev) => this.loadFromFile(ev));
  }

  private canvasPos(ev: MouseEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((ev.clientX - rect.left) / rect.width) * this.canvas.width,
      y: ((ev.clientY - rect.top) / rect.height) * this.canvas.height,
    };
  }

  // --- Zoom/Pan (Welt- und Kolonieansicht) ---
  private panStart: { x: number; y: number } | null = null;
  private panLast: { x: number; y: number } | null = null;
  private panMoved = false;
  private suppressClick = false;

  private activeCamera(): { zoomAt(px: number, py: number, f: number): void; panBy(dx: number, dy: number): void; resetCamera(): void } | null {
    if (this.view === 'world') return this.worldView;
    if (this.view === 'colony') return this.colonyView;
    return null;
  }

  private resetZoom(): void {
    const cam = this.activeCamera();
    if (!cam) return;
    cam.resetCamera();
    this.draw();
    this.updateHoverInfo();
  }

  private zoomAtCenter(factor: number): void {
    const cam = this.activeCamera();
    if (!cam) return;
    cam.zoomAt(this.canvas.width / 2, this.canvas.height / 2, factor);
    this.draw();
  }

  private bindLevelButtons(): void {
    document.getElementById('btn-level-up')?.addEventListener('click', () => {
      this.changeLevel(1); this.draw(); this.updateHoverInfo();
    });
    document.getElementById('btn-level-down')?.addEventListener('click', () => {
      this.changeLevel(-1); this.draw(); this.updateHoverInfo();
    });
  }

  private bindZoomButtons(): void {
    const inBtn = document.getElementById('btn-zoom-in');
    const outBtn = document.getElementById('btn-zoom-out');
    const resetBtn = document.getElementById('btn-zoom-reset');
    inBtn?.addEventListener('click', () => this.zoomAtCenter(1.4));
    outBtn?.addEventListener('click', () => this.zoomAtCenter(1 / 1.4));
    resetBtn?.addEventListener('click', () => this.resetZoom());
  }

  private wheelAcc = 0;
  private wheelAccTime = 0;

  private syncLevelReadout(): void {
    const el = document.getElementById('level-readout');
    if (el) el.textContent = levelLabel(this.colonyView.getLevel());
  }

  private changeLevel(delta: number): void {
    if (this.view !== 'colony') return;
    this.colonyView.setLevel(this.colonyView.getLevel() + delta);
    this.syncLevelReadout();
  }

  private onWheel(ev: WheelEvent): void {
    const cam = this.activeCamera();
    if (!cam) return;
    ev.preventDefault();
    const { x, y } = this.canvasPos(ev);
    if (this.view === 'colony' && !ev.ctrlKey) {
      // Mausrad = Ebene durchscrollen wie in DF (Strg+Mausrad = Zoom).
      // Akkumulator: ein Wheel-Notch (~100 Delta) = eine Ebene; Trackpads
      // feuern viele kleine Events, die sich hier zu Ebenen summieren.
      // Reset nach Pausen, damit Reste nicht in die nächste Geste wandern.
      const now = Date.now();
      if (now - this.wheelAccTime > 250) this.wheelAcc = 0;
      this.wheelAccTime = now;
      this.wheelAcc += ev.deltaY;
      while (this.wheelAcc <= -100) { this.changeLevel(1); this.wheelAcc += 100; }
      while (this.wheelAcc >= 100) { this.changeLevel(-1); this.wheelAcc -= 100; }
    } else {
      // Strg+Mausrad (Kolonie) bzw. Mausrad (Weltkarte): Zoom.
      cam.zoomAt(x, y, ev.deltaY < 0 ? 1.25 : 0.8);
    }
    // Hover unter dem Cursor neu bestimmen (Zoom/Ebene ändert die Abbildung).
    if (this.view === 'world' && this.world) this.hoverTile = this.worldView.tileAt(x, y, this.world);
    else if (this.view === 'colony' && this.state.local) this.hoverCell = this.colonyView.cellAt(x, y, this.state.local);
    this.draw();
    this.updateHoverInfo();
  }

  // --- Straßen malen (Drag statt Schwenk, solange ROAD gewählt ist) ---
  private roadDrag = false;
  private lastRoadCell: { x: number; y: number } | null = null;
  private roadPlacedCount = 0;
  private roadFail: 'ore' | 'level' | null = null;

  private tryPlaceRoadCell(cx: number, cy: number): void {
    if (this.roadFail === 'ore' || !this.state.local || !this.state.colony) return;
    const local = this.state.local;
    if (cx < 0 || cy < 0 || cx >= local.width || cy >= local.height) return;
    if (topLevelForTile(local.tiles[cy * local.width + cx]) !== this.colonyView.getLevel()) {
      this.roadFail = this.roadFail ?? 'level';
      return;
    }
    const res = placeRoad(this.state.colony, local, cx, cy);
    if (res.ok) this.roadPlacedCount++;
    else if (res.error === 'INSUFFICIENT_ORE') this.roadFail = 'ore';
  }

  private paintRoadTo(px: number, py: number): void {
    if (!this.state.local) return;
    const cell = this.colonyView.cellAt(px, py, this.state.local);
    if (!cell) return;
    if (!this.lastRoadCell) {
      this.tryPlaceRoadCell(cell.x, cell.y);
      this.lastRoadCell = cell;
      return;
    }
    // Bresenham-Linie von der letzten zur aktuellen Zelle (lückenlos malen).
    let { x, y } = this.lastRoadCell;
    const dx = Math.abs(cell.x - x), dy = -Math.abs(cell.y - y);
    const sx = x < cell.x ? 1 : -1, sy = y < cell.y ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.tryPlaceRoadCell(x, y);
      if (x === cell.x && y === cell.y) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x += sx; }
      if (e2 <= dx) { err += dx; y += sy; }
    }
    this.lastRoadCell = cell;
  }

  private onMouseDown(ev: MouseEvent): void {
    if (ev.button !== 0) return;
    if (this.tool === 'ROAD' && this.view === 'colony' && this.state.local && this.state.colony) {
      const pos = this.canvasPos(ev);
      this.roadDrag = true;
      this.roadPlacedCount = 0;
      this.roadFail = null;
      this.lastRoadCell = null;
      this.paintRoadTo(pos.x, pos.y);
      this.draw();
      return;
    }
    if (!this.activeCamera()) return;
    const pos = this.canvasPos(ev);
    this.panStart = pos;
    this.panLast = pos;
    this.panMoved = false;
  }

  private onMouseUp(ev: MouseEvent): void {
    if (ev.button !== 0) return;
    if (this.roadDrag) {
      this.roadDrag = false;
      this.lastRoadCell = null;
      this.suppressClick = true; // der folgende Click darf nichts bauen
      if (this.roadFail === 'ore') this.colonyMsg = `Nicht genug Erz für weitere Straßen (${ROAD_COST_ORE} Erz/Zelle).`;
      else if (this.roadFail === 'level') this.colonyMsg = 'Straßen nur auf der Oberflächen-Ebene der Zelle bauen (Mausrad = Ebene wechseln).';
      else if (this.roadPlacedCount > 0) this.colonyMsg = `Straße gebaut: ${this.roadPlacedCount} Zelle(n) für ${this.roadPlacedCount * ROAD_COST_ORE} Erz.`;
      this.roadPlacedCount = 0;
      this.roadFail = null;
      this.refresh();
      return;
    }
    if (this.panMoved) this.suppressClick = true;
    this.panStart = null;
    this.panLast = null;
    this.panMoved = false;
  }

  private onKeyDown(ev: KeyboardEvent): void {
    const target = ev.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
    // ESC: Auswahl abbrechen (Routen-Quelle, dann Platzier-Werkzeug zurücksetzen)
    if (ev.key === 'Escape') {
      if (this.view === 'colony') {
        if (this.routeSourceId !== null) {
          this.routeSourceId = null;
          this.routeSourceCell = null;
          this.colonyMsg = 'Routen-Auswahl abgebrochen.';
        } else if (this.tool !== 'POWER_PLANT') {
          this.tool = 'POWER_PLANT';
          this.colonyMsg = 'Platzier-Auswahl abgewählt (Kraftwerk).';
        } else {
          this.colonyMsg = 'Nichts abzuwählen.';
        }
        this.refresh();
      } else if (this.view === 'world') {
        this.selectedTile = null;
        this.hoverTile = null;
        this.draw();
        this.renderPanel();
      }
      return;
    }
    // Pfeiltasten: Kamera über die Karte schwenken (Welt + Kolonie)
    const pan = arrowPanDelta(ev.key, this.canvas.width, this.canvas.height);
    if (pan) {
      const cam = this.activeCamera();
      if (cam) {
        ev.preventDefault();
        cam.panBy(pan.dx, pan.dy);
        this.draw();
        this.updateHoverInfo();
      }
      return;
    }
    if (ev.key === '+' || ev.key === '=') this.zoomAtCenter(1.3);
    else if (ev.key === '-') this.zoomAtCenter(1 / 1.3);
    else if (ev.key === '0') this.resetZoom();
    else if (this.view === 'colony' && (ev.key === 'PageUp' || ev.key === ',')) {
      this.changeLevel(1); this.draw(); this.updateHoverInfo();
    } else if (this.view === 'colony' && (ev.key === 'PageDown' || ev.key === '.')) {
      this.changeLevel(-1); this.draw(); this.updateHoverInfo();
    }
  }

  private onMouseMove(ev: MouseEvent): void {
    const { x, y } = this.canvasPos(ev);
    // Straßen-Drag: Linie zur aktuellen Zelle malen (kein Schwenk aktiv).
    if (this.roadDrag && this.view === 'colony') this.paintRoadTo(x, y);
    // Drag-Schwenk: ab 4 px Bewegung als Pan werten (Click wird unterdrückt).
    const cam = this.activeCamera();
    if (cam && this.panStart && this.panLast) {
      const total = Math.hypot(x - this.panStart.x, y - this.panStart.y);
      if (total > 4) this.panMoved = true;
      if (this.panMoved) {
        cam.panBy(x - this.panLast.x, y - this.panLast.y);
        this.panLast = { x, y };
      }
    }
    if (this.view === 'system') {
      this.hoverPlanetId = this.systemView.planetAt(x, y);
      this.draw();
    } else if (this.view === 'world' && this.world) {
      this.hoverTile = this.worldView.tileAt(x, y, this.world);
      this.draw();
      this.updateHoverInfo();
    } else if (this.view === 'colony' && this.state.local) {
      this.hoverCell = this.colonyView.cellAt(x, y, this.state.local);
      this.draw();
      this.updateHoverInfo();
    }
  }

  private onClick(ev: MouseEvent): void {
    if (this.suppressClick) { this.suppressClick = false; return; } // war ein Pan-Drag
    const { x, y } = this.canvasPos(ev);
    if (this.view === 'system') {
      const id = this.systemView.planetAt(x, y);
      if (id !== null) {
        this.selectedPlanetId = id;
        this.refresh();
      }
    } else if (this.view === 'world' && this.world) {
      const tile = this.worldView.tileAt(x, y, this.world);
      if (tile !== null) {
        this.selectedTile = tile;
        this.refresh();
      }
    } else if (this.view === 'colony' && this.state.local && this.state.colony) {
      const cell = this.colonyView.cellAt(x, y, this.state.local);
      if (!cell) return;
      // Bauen/Abriss nur auf der Oberflächen-Ebene (der ganzen Grundfläche).
      if (this.tool === 'DEMOLISH') {
        const b = buildingAtCell(this.state.colony, cell.x, cell.y);
        if (!b) {
          if (roadAt(this.state.colony, cell.x, cell.y)) {
            const tileR = this.state.local.tiles[cell.y * this.state.local.width + cell.x];
            if (topLevelForTile(tileR) !== this.colonyView.getLevel()) {
              this.colonyMsg = 'Straßen nur auf ihrer Oberflächen-Ebene abreißen (Mausrad).';
            } else {
              removeRoad(this.state.colony, cell.x, cell.y);
              this.colonyMsg = `Straße an (${cell.x}, ${cell.y}) abgerissen.`;
            }
          } else {
            this.colonyMsg = 'Kein Gebäude auf dieser Zelle.';
          }
          this.refresh();
          return;
        }
        const topD = topLevelForTile(this.state.local.tiles[b.y * this.state.local.width + b.x]);
        if (this.colonyView.getLevel() !== topD) {
          this.colonyMsg = `Falsche Ebene: Gebäude steht auf ${levelLabel(topD)}, Ansicht auf ${levelLabel(this.colonyView.getLevel())}. Mit dem Mausrad die Ebene wechseln.`;
          this.refresh();
          return;
        }
        removeBuilding(this.state.colony, b.id);
        this.colonyMsg = 'Gebäude abgerissen.';
        this.refresh();
        return;
      }
      if (this.tool === 'ROUTE') {
        const local = this.state.local;
        const colony = this.state.colony;
        const clicked = buildingAtCell(colony, cell.x, cell.y);
        if (!clicked) {
          this.colonyMsg = 'Route: Klicke ein Gebäude als Quelle (oder Ziel).';
          this.routeSourceId = null;
          this.routeSourceCell = null;
          this.refresh();
          return;
        }
        if (this.routeSourceId === null) {
          this.routeSourceId = clicked.id;
          this.routeSourceCell = { x: clicked.x, y: clicked.y };
          this.colonyMsg = `Route-Quelle: ${BUILDING_DEFS[clicked.type].labelDe} — jetzt Ziel-Gebäude klicken.`;
          this.refresh();
          return;
        }
        const fromId = this.routeSourceId;
        const res = addManualRoute(colony, fromId, clicked.id,
          (f, t) => hasRoadPath(colony, local, f, t));
        this.routeSourceId = null;
        this.routeSourceCell = null;
        if (res.ok) {
          const from = colony.buildings.find((b) => b.id === fromId);
          this.colonyMsg = `Logistikroute angelegt: ${from ? BUILDING_DEFS[from.type].labelDe : '?'} → ${BUILDING_DEFS[clicked.type].labelDe}. Fahrzeuge fahren jetzt nur über Straßen.`;
        } else {
          const errTxt: Record<string, string> = {
            SAME_BUILDING: 'Quelle und Ziel sind dasselbe Gebäude.',
            NOT_FOUND: 'Gebäude nicht gefunden.',
            DUPLICATE: 'Diese Route existiert bereits.',
            NO_ROAD_PATH: 'Keine Straßenverbindung zwischen Quelle und Ziel — erst Straßen bauen (Fahrzeuge fahren nur auf Straßen).',
          };
          this.colonyMsg = `Route nicht angelegt: ${errTxt[res.error] ?? res.error}`;
        }
        this.refresh();
        return;
      }
      const btype = this.tool as BuildingType; // ROAD/DEMOLISH/ROUTE sind oben behandelt
      // Koloniezentrum: nur EINMAL pro Planet (alle Kolonien dieser Welt)
      if (btype === 'COLONY_CENTER' && planetHasColonyCenter(this.state.colonies)) {
        this.colonyMsg = 'Es gibt bereits ein Koloniezentrum auf diesem Planeten (Hauptstadt) — pro Planet nur eines.';
        this.refresh();
        return;
      }
      {
        const def = BUILDING_DEFS[btype];
        const cells = footprintCells(btype, cell.x, cell.y);
        const bad = cells.find((c) => c.x < 0 || c.y < 0
          || c.x >= this.state.local!.width || c.y >= this.state.local!.height
          || topLevelForTile(this.state.local!.tiles[c.y * this.state.local!.width + c.x]) !== this.colonyView.getLevel());
        if (bad) {
          const inB = bad.x >= 0 && bad.y >= 0 && bad.x < this.state.local!.width && bad.y < this.state.local!.height;
          const topTxt = inB
            ? levelLabel(topLevelForTile(this.state.local!.tiles[bad.y * this.state.local!.width + bad.x]))
            : 'außerhalb der Karte';
          this.colonyMsg = `Kann nicht bauen: Grundfläche (${def.footprintW}×${def.footprintH}) passt hier nicht — Zelle (${bad.x}, ${bad.y}) ist auf ${topTxt}, Ansicht auf ${levelLabel(this.colonyView.getLevel())}.`;
          this.refresh();
          return;
        }
      }
      const res = placeBuilding(this.state.colony, this.state.local, btype, cell.x, cell.y);
      this.colonyMsg = res.ok
        ? `${BUILDING_DEFS[btype].labelDe} gebaut (${BUILDING_DEFS[btype].footprintW}×${BUILDING_DEFS[btype].footprintH}).`
        : `Kann nicht bauen: ${this.placementErrorText(res.error)}`;
      this.refresh();
    }
  }

  private placementErrorText(e: string): string {
    switch (e) {
      case 'OCCUPIED': return 'Grundfläche belegt (Gebäude überlappt)';
      case 'WATER': return 'Wasser in der Grundfläche';
      case 'MINE_NEEDS_ORE': return 'Mine braucht Erzreichtum ≥ 40';
      case 'INSUFFICIENT_ORE': return 'nicht genug Erz';
      case 'INSUFFICIENT_GOODS': return 'nicht genug Güter';
      case 'COLONY_CENTER_EXISTS': return 'Koloniezentrum existiert bereits (hier oder in einer anderen Kolonie dieses Planeten)';
      default: return e;
    }
  }

  // ---------- Speichern / Laden ----------

  private saveGame(): void {
    const json = serializeGame(this.state);
    try { localStorage.setItem(SAVE_KEY, json); } catch { /* ignore quota */ }
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `starcolony-${this.state.systemSeed}.json`;
    a.click();
    URL.revokeObjectURL(url);
    this.setStatus('Spielstand gespeichert (Download + Browser-Speicher).');
  }

  private loadGame(): void {
    const saved = localStorage.getItem(SAVE_KEY);
    if (saved) {
      try {
        this.applyLoaded(deserializeGame(saved));
        this.setStatus('Spielstand aus Browser-Speicher geladen.');
        return;
      } catch (err) {
        this.setStatus(`Laden fehlgeschlagen: ${err instanceof Error ? err.message : err}`);
        return;
      }
    }
    el<HTMLInputElement>('file-load').click();
  }

  private loadFromFile(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    file.text().then((text) => {
      try {
        this.applyLoaded(deserializeGame(text));
        this.setStatus(`Spielstand „${file.name}" geladen.`);
      } catch (err) {
        this.setStatus(`Laden fehlgeschlagen: ${err instanceof Error ? err.message : err}`);
      }
    }).catch(() => this.setStatus('Datei konnte nicht gelesen werden.'));
    input.value = '';
  }

  private applyLoaded(state: GameState): void {
    this.state = state;
    this.world = state.world ? deserializeWorld(state.world) : null;
    this.selectedPlanetId = state.selectedPlanetId;
    this.selectedTile = state.landingTileIndex ?? null;
    this.view = state.colonies.length ? 'colony' : state.world ? 'world' : 'system';
    this.stopAutoplay();
    this.refresh();
  }

  // ---------- Aktionen ----------

  private async enterSelectedPlanet(): Promise<void> {
    if (this.selectedPlanetId === null) return;
    const planet = this.state.system.planets.find((p) => p.id === this.selectedPlanetId);
    if (!planet || !planet.landable) return;
    this.setStatus(`Weltgenerierung für ${planet.name} läuft (DF-Phasen) …`);
    await new Promise((r) => setTimeout(r, 30));
    try {
      this.world = enterPlanet(this.state, planet.id);
      this.selectedTile = this.state.landingTileIndex ?? null;
      this.view = 'world';
      const w = this.world;
      this.setStatus(
        `Welt „${planet.name}" generiert: ${w.fields.width}×${w.fields.height}, `
        + `${w.attempts} Versuch(e), ${w.rejectionLog.length} Rejection(s).`,
      );
    } catch (err) {
      if (err instanceof WorldGenerationError) {
        this.setStatus(`Weltgenerierung abgelehnt: ${err.reason} (nach ${err.log.length} Versuchen)`);
      } else {
        this.setStatus(`Fehler: ${err instanceof Error ? err.message : err}`);
      }
      return;
    }
    this.refresh();
  }

  private landSelected(): void {
    if (this.selectedTile === null) return;
    const existed = this.state.colonies.some((c) => c.tileIndex === this.selectedTile);
    landAt(this.state, this.selectedTile);
    this.view = 'colony';
    this.setStatus(existed
      ? `Kolonie an Tile ${this.selectedTile} geöffnet (bestehende Kolonie, keine Neugründung).`
      : 'Landung erfolgt. Kolonie gegründet — baue zuerst ein Kraftwerk. Bestehende Kolonien bleiben erhalten.');
    this.refresh();
  }

  /** Alle Kolonien (aktive zuerst für Berichte) — Tick läuft über ALLE. */
  private allColonies() {
    return this.state.colonies;
  }

  private doTick(): void {
    const records = this.allColonies();
    if (!records.length) return;
    // 1) Versorgungs-Handel zwischen Tor-Kolonien (vor dem Tick).
    const tickDay = Math.max(...records.map((r) => r.colony.tick)) + 1;
    const trade = applyPlanetTrade(records.map((r) => r.colony), tickDay);
    // 2) Jede Kolonie tickt einzeln (lokale Regeln: Förderung/Produktion/Wachstum).
    let minedTotal = 0, producedTotal = 0, connectedTotal = 0;
    for (const rec of records) {
      const rep = tickColony(rec.colony, rec.local);
      minedTotal += rep.minedOre;
      producedTotal += rep.producedGoods;
      connectedTotal += rep.connectedBuildings;
    }
    const active = activeColony(this.state);
    const activeIdx = this.state.activeColonyIndex ?? 0;
    const flowTxt = trade.flows.length
      ? ` Handel: ${trade.flows.map((f) => `K${f.fromColony + 1}→K${f.toColony + 1} (${f.ore} Erz${f.goods ? `, ${f.goods} Güter` : ''})`).join(', ')}.`
      : '';
    const activeTradeOre = trade.perColonyOre.get(activeIdx) ?? 0;
    const activeTradeGoods = trade.perColonyGoods.get(activeIdx) ?? 0;
    this.colonyMsg = `Tag ${active?.colony.tick ?? tickDay}: ${records.length} Kolonie(n) — gesamt +${minedTotal} Erz, +${producedTotal} Güter${activeTradeOre !== 0 || activeTradeGoods !== 0 ? ` (diese: ${activeTradeOre >= 0 ? '+' : ''}${activeTradeOre} Erz, ${activeTradeGoods >= 0 ? '+' : ''}${activeTradeGoods} Güter Handel)` : ''}; ${connectedTotal} Gebäude verbunden.${flowTxt}`;
    this.updateResourceBar();
    this.renderPanel();
  }

  /** Aktive Kolonie wechseln (Zeiger + Legacy-Sync + Netz auffrischen). */
  private selectColony(index: number): void {
    if (index < 0 || index >= this.state.colonies.length) return;
    this.state.activeColonyIndex = index;
    syncLegacyFields(this.state);
    const seed = this.world?.seeds.world ?? 0;
    refreshPlanetNetwork(
      this.state.colonies.map((c) => ({ local: c.local, colony: c.colony })), seed,
    );
    this.selectedTile = this.state.landingTileIndex ?? null;
    this.view = 'colony';
    this.colonyView.resetCamera();
    this.refresh();
  }

  /** Spielgeschwindigkeit: 0 Pause, 1..3 = ×1/×2/×3 (Intervall 1000/500/250 ms). */
  private speedLevel = 0;

  private setSpeed(level: number): void {
    this.speedLevel = Math.min(3, Math.max(0, Math.round(level)));
    if (this.autoTimer !== null) { clearInterval(this.autoTimer); this.autoTimer = null; }
    this.autoplay = this.speedLevel > 0;
    const ms = speedIntervalMs(this.speedLevel);
    if (ms > 0) this.autoTimer = window.setInterval(() => this.doTick(), ms);
    this.renderPanel();
  }

  private toggleAutoplay(): void {
    this.setSpeed(this.speedLevel > 0 ? 0 : 1);
  }

  private stopAutoplay(): void {
    this.speedLevel = 0;
    this.autoplay = false;
    if (this.autoTimer !== null) { clearInterval(this.autoTimer); this.autoTimer = null; }
  }

  // ---------- Zeichnen / Panels ----------

  /** Kolonien des Spielstands für Routen/Gate-Status (frisch aus State abgeleitet). */
  private planetColonies(): PlanetColony[] {
    if (!this.state.colonies.length) return [];
    const seed = this.world?.seeds.world ?? 0;
    return refreshPlanetNetwork(
      this.state.colonies.map((c) => ({ local: c.local, colony: c.colony })), seed,
    );
  }

  private refresh(): void {
    this.updateNav();
    this.updateResourceBar();
    this.draw();
    this.renderPanel();
    el<HTMLSpanElement>('seed-text').textContent = `System-Seed: ${this.state.systemSeed}`;
  }

  private draw(): void {
    if (this.view === 'system') {
      this.systemView.draw(this.ctx, this.state.system, {
        selectedPlanetId: this.selectedPlanetId, hoverPlanetId: this.hoverPlanetId,
      });
    } else if (this.view === 'world') {
      if (this.world) {
        this.worldView.draw(this.ctx, this.world, {
          selectedTile: this.selectedTile, hoverTile: this.hoverTile, showSuitability: this.showSuitability,
          colonyTile: this.state.colony ? (this.state.landingTileIndex ?? null) : null,
          planetColonies: this.planetColonies(),
          timeSec: performance.now() / 1000,
        });
      }
    } else if (this.view === 'colony' && this.state.local) {
      this.colonyView.draw(this.ctx, this.state.local, this.state.colony ?? null, {
        hoverCell: this.hoverCell, selectedTool: this.tool, showResourceOverlay: this.showResourceOverlay,
        timeSec: performance.now() / 1000, routeSource: this.routeSourceCell,
        colonyCenterExists: planetHasColonyCenter(this.state.colonies),
      });
    }
  }

  private updateNav(): void {
    document.querySelectorAll<HTMLButtonElement>('#viewnav .navbtn').forEach((btn) => {
      const v = btn.dataset.view as ViewName;
      btn.disabled = (v === 'world' && !this.state.world) || (v === 'colony' && !this.state.colonies.length);
      btn.classList.toggle('active', v === this.view);
    });
    el<HTMLDivElement>('resources').classList.toggle('hidden', !this.state.colony);
    // Baumenu links nur in der Kolonieansicht; Kolonie-Pulldown oben bei ≥2 Kolonien.
    el<HTMLElement>('leftpanel').classList.toggle('hidden', this.view !== 'colony');
    const sel = el<HTMLSelectElement>('colony-select');
    const n = this.state.colonies.length;
    sel.classList.toggle('hidden', n < 2);
    if (n >= 2) {
      const want = String(this.state.activeColonyIndex ?? 0);
      if (sel.options.length !== n || sel.value !== want) {
        sel.innerHTML = this.state.colonies.map((rec, i) =>
          `<option value="${i}" ${i === (this.state.activeColonyIndex ?? 0) ? 'selected' : ''}>Kolonie ${i + 1} (${rec.local.parentTileX}, ${rec.local.parentTileY})</option>`).join('');
      }
    }
  }

  /** Handels-Vorschau (Klon-Trick): Tages-Deltas für Erz/Güter der aktiven Kolonie. */
  private tradePreview(activeIdx: number, tickDay: number): { ore: number; goods: number } {
    const records = this.state.colonies;
    if (records.length < 2) return { ore: 0, goods: 0 };
    const clones = records.map((r) => ({ ...r.colony, buildings: [...r.colony.buildings], roads: [...(r.colony.roads ?? [])] }));
    clones.forEach((cl) => { cl.planetNetwork = { ...(cl.planetNetwork ?? { connectedColonies: 0, seed: 0 }) }; });
    // Netz-Status frisch setzen (wie refreshPlanetNetwork, aber auf Klonen)
    const seed = this.world?.seeds.world ?? 0;
    refreshPlanetNetwork(records.map((r, i) => ({ local: r.local, colony: clones[i] })), seed);
    const res = applyPlanetTrade(clones, tickDay);
    return {
      ore: res.perColonyOre.get(activeIdx) ?? 0,
      goods: res.perColonyGoods.get(activeIdx) ?? 0,
    };
  }

  private fmtDelta(elId: string, delta: number): void {
    const node = el<HTMLElement>(elId);
    if (delta > 0) { node.textContent = `+${delta}`; node.className = 'delta pos'; }
    else if (delta < 0) { node.textContent = `${delta}`; node.className = 'delta neg'; }
    else { node.textContent = '±0'; node.className = 'delta zero'; }
  }

  private updateResourceBar(): void {
    const c = this.state.colony;
    if (!c || !this.state.local) return;
    const e = energyBalance(c);
    el('res-ore').textContent = String(Math.floor(c.ore));
    el('res-goods').textContent = String(Math.floor(c.goods));
    const foodEl = document.getElementById('res-food');
    if (foodEl) foodEl.textContent = String(Math.floor(foodOf(c)));
    el('res-energy').textContent = String(e.used);
    el('res-energycap').textContent = String(e.produced);
    el('res-pop').textContent = String(c.population);
    el('res-housing').textContent = String(housingCapacity(c));
    el('res-tick').textContent = String(c.tick);
    // Tagesbilanzen (nächster Tick) inkl. Handels-Vorschau anzeigen: 97+4 / 97-2
    const activeIdx = this.state.activeColonyIndex ?? 0;
    const trade = this.tradePreview(activeIdx, c.tick + 1);
    const bal = dailyBalance(c, this.state.local, trade.ore, trade.goods);
    this.fmtDelta('res-ore-d', bal.ore);
    this.fmtDelta('res-goods-d', bal.goods);
    this.fmtDelta('res-food-d', bal.food);
    this.fmtDelta('res-energy-d', bal.energy);
  }

  private setStatus(msg: string): void {
    el<HTMLSpanElement>('status-text').textContent = msg;
  }

  private renderPanel(): void {
    if (this.view === 'system') this.renderSystemPanel();
    else if (this.view === 'world') this.renderWorldPanel();
    else this.renderColonyPanel();
  }

  private renderSystemPanel(): void {
    const sys = this.state.system;
    const planet = sys.planets.find((p) => p.id === this.selectedPlanetId) ?? null;
    let html = `
      <h2>${sys.star.name} — Sonnensystem</h2>
      <div class="kv">
        <span class="k">Spektralklasse</span><span class="v">${sys.star.spectralClass} · ${sys.star.tempK} K</span>
        <span class="k">Leuchtkraft</span><span class="v">${sys.star.luminosity.toFixed(2)} L☉</span>
        <span class="k">Planeten</span><span class="v">${sys.planets.length}</span>
        <span class="k">Monde gesamt</span><span class="v">${sys.planets.reduce((a, p) => a + p.moons.length, 0)}</span>
      </div>
      <h3>Neues System</h3>
      <div class="row"><input id="seed-input" type="text" value="${this.state.systemSeed}" /><button id="btn-new-system">Erzeugen</button></div>
      <p>Seed eingeben und ein deterministisches System erzeugen. Planeten auf der Karte anklicken.</p>`;
    if (planet) {
      const hab = habitabilityScore(planet);
      html += `
      <h3>${planet.name} ${planet.landable ? '' : '(Gasriese / nicht landbar)'}</h3>
      <div class="kv">
        <span class="k">Umlaufbahn</span><span class="v">${planet.orbitAU} AE</span>
        <span class="k">Radius</span><span class="v">${planet.radiusKm.toLocaleString('de-DE')} km</span>
        <span class="k">Gravitation</span><span class="v">${planet.gravity.toFixed(2)} g</span>
        <span class="k">Mitteltemperatur</span><span class="v">${planet.meanTempK} K (${Math.round(planet.meanTempK - 273)} °C)</span>
        <span class="k">Atmosphäre</span><span class="v">${planet.atmosphere} · ${planet.pressureBar} bar</span>
        <span class="k">Tektonik / Hydrologie</span><span class="v">${planet.tectonicActivity} / ${planet.hydrology}</span>
        <span class="k">Erzreichtum</span><span class="v">${planet.oreRichness} / 100</span>
        <span class="k">Monde</span><span class="v">${planet.moons.map((m) => m.name).join(', ') || '—'}</span>
      </div>
      <p>Bewohnbarkeit</p>
      <div class="meter"><div style="width:${hab}%"></div></div>
      <div class="row" style="margin-top:12px">
        <button id="btn-enter-planet" class="primary" ${planet.landable ? '' : 'disabled'}>Planet betreten — Welt generieren</button>
      </div>
      ${planet.landable ? '' : '<p>Gasriesen und Extremplaneten sind nicht landbar.</p>'}`;
    } else {
      html += '<p>Kein Planet gewählt. Klicke einen Planeten in der Karte an.</p>';
    }
    el<HTMLDivElement>('panel-content').innerHTML = html;
    el<HTMLButtonElement>('btn-new-system').addEventListener('click', () => {
      const seed = el<HTMLInputElement>('seed-input').value.trim() || randomSeedString(new Rng(Date.now() & 0xffffffff));
      this.state = newGame(seed);
      this.world = null;
      this.selectedPlanetId = null;
      this.selectedTile = null;
      this.view = 'system';
      this.stopAutoplay();
      this.setStatus(`Sonnensystem „${this.state.system.star.name}" erzeugt (Seed ${seed}).`);
      this.refresh();
    });
    const enterBtn = document.getElementById('btn-enter-planet');
    if (enterBtn) enterBtn.addEventListener('click', () => void this.enterSelectedPlanet());
  }

  private tileInfoHtml(idx: number): string {
    const w = this.world!;
    const f = w.fields;
    const g = w.geology[idx];
    const biome = w.biomes[idx];
    const suit = landingSuitability(w, idx);
    const water = w.river[idx] ? 'Fluss' : w.lake[idx] ? 'See' : biome === 'OCEAN' ? 'Ozean' : '—';
    return `
      <div class="kv">
        <span class="k">Position</span><span class="v">(${idx % f.width}, ${Math.floor(idx / f.width)})</span>
        <span class="k">Biom</span><span class="v">${BIOME_LABELS_DE[biome]}</span>
        <span class="k">Elevation (DF 0–400)</span><span class="v">${f.elevation[idx]}</span>
        <span class="k">Regen</span><span class="v">${f.rainfall[idx]} / 100</span>
        <span class="k">Temperatur</span><span class="v">${f.temperature[idx]}</span>
        <span class="k">Drainage</span><span class="v">${f.drainage[idx]} / 100</span>
        <span class="k">Vulkanismus</span><span class="v">${f.volcanism[idx]} / 100</span>
        <span class="k">Savagery</span><span class="v">${f.savagery[idx]} / 100</span>
        <span class="k">Gestein</span><span class="v">${g.rockName}${g.flux ? ' (Flux)' : ''}${g.aquifer ? ' · Aquifer' : ''}</span>
        <span class="k">Erzreichtum</span><span class="v">${g.oreRichness} / 100</span>
        <span class="k">Gewässer</span><span class="v">${water}</span>
        <span class="k">Good/Evil</span><span class="v">${w.affinity[idx] > 0 ? `+${w.affinity[idx]} (gut)` : w.affinity[idx] < 0 ? `${w.affinity[idx]} (böse)` : 'neutral'}</span>
      </div>
      <p>Landeignung</p>
      <div class="meter"><div style="width:${suit}%"></div></div>
      <p style="text-align:right"><b>${suit} / 100</b></p>`;
  }

  private renderWorldPanel(): void {
    if (!this.world) return;
    const w = this.world;
    const legend = BIOME_NAMES.map((b) => `
      <div class="legend"><span class="sw" style="background:${BIOME_COLORS[b]}"></span><span>${BIOME_LABELS_DE[b]}</span><span class="n">${w.stats.biomeTiles[b]}</span></div>`).join('');
    const canLand = this.selectedTile !== null && landingSuitability(w, this.selectedTile) > 0;
    el<HTMLDivElement>('panel-content').innerHTML = `
      <h2>Planet ${this.state.system.planets[this.state.selectedPlanetId ?? 0]?.name ?? ''} — Landeplatz wählen</h2>
      <p>Wie das Embark-System: Fahre über die Karte, um Klima, Gelände und Ressourcen eines Tiles zu prüfen, klicke zur Auswahl. Grün = Eignung.</p>
      ${this.state.colonies.length ? `<p>◈ ${this.state.colonies.length} Kolonie(n) auf dieser Welt — Cyan-Symbole auf der Karte. Bestehende Kolonien bleiben beim Landen an neuen Tiles erhalten.</p>` : ''}
      ${(() => {
        const pcs = this.planetColonies();
        if (!pcs.length) return '';
        const routes = planetRoutes(pcs, w.fields.width, w.fields.height);
        const lines = pcs.map((c) => `<div class="legend"><span class="sw" style="background:#22d3ee"></span>Kolonie ${c.index + 1}${c.isCapital ? ' ★ Hauptstadt' : ' (Außenposten)'} · Tile (${c.tileX}, ${c.tileY}) · ${c.gate ? `Tor ${c.gate.count} Zellen · Routen: ${c.routePartners.length}` : 'kein Tor'} <button data-open-colony="${c.index}">Öffnen</button></div>`).join('');
        return `<h3>Kolonien & Planetennetz</h3>${lines}${routes.length ? `<p>${routes.length} Handelsroute(n) aktiv — Tor-Kolonien tauschen Erz/Güter im Versorgungsnetz (Tag-Tick).</p>` : '<p>Keine Routen: Straße einer Kolonie bis an den lokalen Kartenrand bauen (Tor), dann mit weiteren Tor-Kolonien verbinden.</p>'}`;
      })()}
      <label><input id="chk-suit" type="checkbox" ${this.showSuitability ? 'checked' : ''} /> Eignungs-Overlay</label>
      <div class="row"><button id="btn-zoom-out">Zoom −</button><button id="btn-zoom-in">Zoom +</button><button id="btn-zoom-reset">Ansicht zurücksetzen</button></div>
      <p>Mausrad oder Strg+Mausrad = Zoom, Ziehen = Schwenken, Doppelklick = zurücksetzen.</p>
      <h3>Gewähltes Tile</h3>
      <div id="tile-info">${this.selectedTile !== null ? this.tileInfoHtml(this.selectedTile) : '<p>Noch kein Tile gewählt.</p>'}</div>
      <div class="row"><button id="btn-land" class="primary" ${canLand ? '' : 'disabled'}>${this.selectedTile !== null && this.state.colonies.some((c) => c.tileIndex === this.selectedTile) ? 'Kolonie öffnen' : 'Hier landen und Kolonie gründen'}</button></div>
      <h3>Weltfakten</h3>
      <div class="kv">
        <span class="k">Größe</span><span class="v">${w.fields.width}×${w.fields.height}</span>
        <span class="k">Versuche / Rejections</span><span class="v">${w.attempts} / ${w.rejectionLog.length}</span>
        <span class="k">Peaks / Vulkane</span><span class="v">${w.peaks.length} / ${w.volcanoes.length}</span>
        <span class="k">Flüsse / Seen</span><span class="v">${w.stats.riverCount} / ${w.lake ? countOnes(w.lake) : 0}</span>
        <span class="k">Subregionen</span><span class="v">${w.stats.subregionCount} (Cap ${w.params.subregionMax})</span>
        <span class="k">Preset</span><span class="v">${w.params.title}</span>
      </div>
      <h3>Biome</h3>
      ${legend}
      <div class="row"><button id="btn-copy-params">DF-Parameter kopieren</button></div>`;
    el<HTMLInputElement>('chk-suit').addEventListener('change', (ev) => {
      this.showSuitability = (ev.target as HTMLInputElement).checked;
      this.draw();
    });
    this.bindZoomButtons();
    document.querySelectorAll<HTMLButtonElement>('[data-open-colony]').forEach((btn) => {
      btn.addEventListener('click', () => this.selectColony(Number(btn.dataset.openColony)));
    });
    const landBtn = document.getElementById('btn-land');
    if (landBtn) landBtn.addEventListener('click', () => this.landSelected());
    el<HTMLButtonElement>('btn-copy-params').addEventListener('click', () => {
      void navigator.clipboard?.writeText(serializeParams(w.params))
        .then(() => this.setStatus('DF-Weltgen-Parameter in Zwischenablage kopiert.'))
        .catch(() => this.setStatus('Kopieren nicht möglich (Browser-Recht).'));
    });
  }

  private updateHoverInfo(): void {
    const host = document.getElementById('tile-info');
    const target = this.view === 'world' ? this.hoverTile : null;
    if (host && target !== null && this.world) host.innerHTML = this.tileInfoHtml(target);
    const cellHost = document.getElementById('cell-info');
    if (cellHost && this.view === 'colony' && this.state.local && this.hoverCell) {
      const t = this.state.local.tiles[this.hoverCell.y * this.state.local.width + this.hoverCell.x];
      const b = this.state.colony ? buildingAtCell(this.state.colony, t.x, t.y) : undefined;
      const loc = this.state.local;
      const nearWater = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]
        .some(([dx, dy]) => {
          const nx = t.x + dx, ny = t.y + dy;
          return nx >= 0 && ny >= 0 && nx < loc.width && ny < loc.height
            && loc.tiles[ny * loc.width + nx].water !== 'NONE';
        });
      const decorKind = decorForCell(t, hash01(loc.parentTileIndex, t.x, t.y), nearWater);
      const decorLabel = decorKind ? DECOR_LABELS_DE[decorKind] : '—';
      cellHost.innerHTML = `
        <div class="kv">
          <span class="k">Zelle</span><span class="v">(${t.x}, ${t.y})</span>
          <span class="k">Biom</span><span class="v">${BIOME_LABELS_DE[t.biome]}</span>
          <span class="k">Landschaft</span><span class="v">${decorLabel}</span>
          <span class="k">Oberflächen-Ebene</span><span class="v">${levelLabel(topLevelForTile(t))} (Ansicht: ${levelLabel(this.colonyView.getLevel())})</span>
          <span class="k">Elevation</span><span class="v">${t.elevation}</span>
          <span class="k">Gestein</span><span class="v">${t.rockName}${t.flux ? ' (Flux)' : ''}</span>
          <span class="k">Erzreichtum</span><span class="v">${t.oreRichness} / 100${oreTierFor(t.oreRichness) !== 'none' ? ` (${ORE_TIER_LABELS_DE[oreTierFor(t.oreRichness) as 'low' | 'mid' | 'high']})` : ' (unter Abbau-Schwelle 40)'}</span>
          <span class="k">Besonderheit</span><span class="v">${[t.flux && 'Flux', t.aquifer && 'Aquifer'].filter(Boolean).join(', ') || '—'}</span>
          <span class="k">Gewässer</span><span class="v">${t.water}</span>
          <span class="k">Gebäude</span><span class="v">${b ? BUILDING_DEFS[b.type].labelDe : '—'}</span>
        </div>`;
      this.renderContextBox();
    }
  }

  /** Kontext-Box: Routing am Logistikzentrum, sonst Gebäude-/Zellinfo zur Mausposition. */
  private renderContextBox(): void {
    const host = document.getElementById('context-info');
    if (!host || this.view !== 'colony' || !this.state.local || !this.state.colony) return;
    const c = this.state.colony;
    const hovered = this.hoverCell ? buildingAtCell(c, this.hoverCell.x, this.hoverCell.y) : undefined;
    if (hovered && hovered.type === 'LOGISTICS_HUB') {
      const r = routingOf(c);
      const chk = (id: 'exportOre' | 'exportGoods' | 'importOre' | 'importGoods', label: string) =>
        `<label><input id="route-${id}" type="checkbox" ${r[id] ? 'checked' : ''} /> ${label}</label>`;
      host.innerHTML = `
        <p><b>Logistikzentrum</b> (${hovered.x}, ${hovered.y}) — ${isStaffed(c, hovered.id) ? 'besetzt: Richtlinien aktiv, Versandkapazität verdoppelt (8 Erz / 6 Güter je Route).' : '⚠ unbesetzt (braucht 2 Personal): Standard-Richtlinien in Basis-Kapazität.'}</p>
        <div class="kv">
          <span class="k">Export</span><span class="v">${chk('exportOre', 'Erz')} ${chk('exportGoods', 'Güter')}</span>
          <span class="k">Import</span><span class="v">${chk('importOre', 'Erz')} ${chk('importGoods', 'Güter')}</span>
        </div>
        <p>Bestimmt, welche Waren/Ressourcen diese Kolonie über die Tor-Routen mit anderen Kolonien austauscht.</p>`;
      for (const id of ['exportOre', 'exportGoods', 'importOre', 'importGoods'] as const) {
        const box = document.getElementById(`route-${id}`) as HTMLInputElement | null;
        box?.addEventListener('change', () => { routingOf(c)[id] = box.checked; });
      }
      return;
    }
    if (hovered) {
      const def = BUILDING_DEFS[hovered.type];
      const connected = roadComponents(c).connected.has(hovered.id);
      host.innerHTML = `
        <p><b>${def.labelDe}</b> (${hovered.x}, ${hovered.y}) · ${def.footprintW}×${def.footprintH}</p>
        <p>${def.description}</p>
        <div class="kv">
          <span class="k">Status</span><span class="v">${connected ? 'verbunden ✓' : 'nicht verbunden ⚠ (Straße bauen)'}</span>
          <span class="k">Personal</span><span class="v">${def.populationUse === 0 ? 'passiv (keins nötig)' : isStaffed(c, hovered.id) ? `besetzt (${def.populationUse}) ✓` : `⚠ unbesetzt (braucht ${def.populationUse})`}</span>
        </div>`;
      return;
    }
    if (this.hoverCell && roadAt(c, this.hoverCell.x, this.hoverCell.y)) {
      host.innerHTML = `<p><b>Straße</b> (${this.hoverCell.x}, ${this.hoverCell.y}) — Abriss mit dem Abriss-Werkzeug.</p>`;
      return;
    }
    host.innerHTML = `<p>Zeige mit der Maus auf ein Gebäude — hier erscheinen kontextbezogene Optionen (z. B. Routing am Logistikzentrum).</p>`;
  }

  private renderColonyPanel(): void {
    if (!this.state.local || !this.state.colony) return;
    const c = this.state.colony;
    const e = energyBalance(c);
    const lp = landscapeProfile(this.state.local);
    const waterText = [
      lp.hasRiver && 'Fluss', lp.hasLake && 'See', lp.hasOcean && 'Ozean',
    ].filter(Boolean).join(', ') || '—';
    const tools: Array<{ id: Tool; label: string; sub: string }> = [
      ...(['COLONY_CENTER', 'MINE', 'FACTORY', 'POWER_PLANT', 'STORAGE', 'HABITAT', 'HYDROPONICS', 'LOGISTICS_HUB'] as BuildingType[]).map((t) => ({
        id: t as Tool,
        label: BUILDING_DEFS[t].labelDe,
        sub: `${BUILDING_DEFS[t].costOre} Erz · ${BUILDING_DEFS[t].costGoods} Güter · ${BUILDING_DEFS[t].footprintW}×${BUILDING_DEFS[t].footprintH}`,
      })),
      { id: 'ROAD', label: 'Straße', sub: `${ROAD_COST_ORE} Erz/Zelle · verbindet Gebäude` },
      { id: 'ROUTE', label: 'Logistikroute', sub: 'Quelle → Ziel klicken (nur Straßen)' },
      { id: 'DEMOLISH', label: 'Abriss', sub: 'Gebäude/Straßen entfernen' },
    ];
    const colonySwitch = this.state.colonies.length > 1
      ? `<div class="row">${this.state.colonies.map((rec, i) => `<button data-switch-colony="${i}" class="${i === this.state.activeColonyIndex ? 'selected' : ''}">Kolonie ${i + 1} (${rec.local.parentTileX}, ${rec.local.parentTileY})</button>`).join('')}</div>`
      : '';
    // Linke Sidebar: Baumenu (alle Gebäudetypen) + Werkzeuge darunter.
    const buildingTools = tools.filter((t) => t.id !== 'ROAD' && t.id !== 'ROUTE' && t.id !== 'DEMOLISH');
    const werkzeuge = tools.filter((t) => t.id === 'ROAD' || t.id === 'ROUTE' || t.id === 'DEMOLISH');
    const toolDesc = this.tool === 'DEMOLISH'
      ? 'Klicke ein Gebäude oder eine Straße zum Abreißen.'
      : this.tool === 'ROAD'
        ? `Ziehen malt Straßen (${ROAD_COST_ORE} Erz/Zelle). Nur verbundene Gebäude tauschen Waren aus — ⚠ = nicht verbunden.`
        : this.tool === 'ROUTE'
          ? 'Manuelle Logistikroute: Quelle-Gebäude klicken, dann Ziel-Gebäude. Fahrzeuge fahren ausschließlich auf Straßen.'
          : BUILDING_DEFS[this.tool as BuildingType].description;
    el<HTMLDivElement>('leftpanel-content').innerHTML = `
      <h2>Baumenu</h2>
      <p>Alle Gebäudetypen — Kosten und Grundfläche je Typ.</p>
      <div class="palette">
        ${buildingTools.map((t) => `<button data-tool="${t.id}" class="${this.tool === t.id ? 'selected' : ''}">${t.label}<small>${t.sub}</small></button>`).join('')}
      </div>
      <div class="box">
        <h3>Werkzeuge</h3>
        <div class="palette">
          ${werkzeuge.map((t) => `<button data-tool="${t.id}" class="${this.tool === t.id ? 'selected' : ''}">${t.label}<small>${t.sub}</small></button>`).join('')}
        </div>
        <p id="tool-desc">${toolDesc}</p>
        <label><input id="chk-resources" type="checkbox" ${this.showResourceOverlay ? 'checked' : ''} /> Ressourcen-Overlay (Baken um Erz ≥ 40)</label>
      </div>`;
    el<HTMLDivElement>('panel-content').innerHTML = `
      <h2>Kolonie ${((this.state.activeColonyIndex ?? 0) + 1)} — Tag ${c.tick}</h2>
      ${colonySwitch}
      <p>${this.state.colonies.length} Kolonie(n) auf dieser Welt · Tag-Tick läuft über alle; Handel nur zwischen Tor-Kolonien.</p>
      <div class="box">
        <h3>Spielgeschwindigkeit</h3>
        <div class="row speedrow">
          <button data-speed="0" class="${this.speedLevel === 0 ? 'active' : ''}">Pause</button>
          <button data-speed="1" class="${this.speedLevel === 1 ? 'active' : ''}">×1</button>
          <button data-speed="2" class="${this.speedLevel === 2 ? 'active' : ''}">×2</button>
          <button data-speed="3" class="${this.speedLevel === 3 ? 'active' : ''}">×3</button>
          <button id="btn-tick" class="primary">▶ Nächster Tag</button>
        </div>
        <p id="colony-msg">${this.colonyMsg}</p>
      </div>
      <div class="box">
        <h3>Karte — Zoom & Ebenen</h3>
        <div class="row"><button id="btn-level-down">Ebene ↓</button><span id="level-readout">${levelLabel(this.colonyView.getLevel())}</span><button id="btn-level-up">Ebene ↑</button></div>
        <div class="row"><button id="btn-zoom-out">Zoom −</button><button id="btn-zoom-in">Zoom +</button><button id="btn-zoom-reset">Ansicht zurücksetzen</button></div>
        <p>Mausrad = Ebene blättern (−3…+5), Strg+Mausrad = Zoom, Ziehen oder Pfeiltasten = Schwenken, Doppelklick = zurücksetzen, ESC = Auswahl abbrechen. Bauen nur auf der Oberflächen-Ebene der Zelle.</p>
      </div>
      <div class="kv">
        <span class="k">Erz / Güter</span><span class="v">${Math.floor(c.ore)} / ${Math.floor(c.goods)} (Lager ${storageCapText(c)})</span>
        <span class="k">Nahrung</span><span class="v">${Math.floor(foodOf(c))} (Verbrauch ${c.population}/Tag)</span>
        <span class="k">Energie (Verbrauch/Produktion)</span><span class="v">${e.used} / ${e.produced} (${e.net >= 0 ? '+' : ''}${e.net})</span>
        <span class="k">Bevölkerung / Wohnraum</span><span class="v">${c.population} / ${housingCapacity(c)}</span>
        <span class="k">Personal</span><span class="v">${(() => { const s = staffingSummary(c); return s.unstaffed.length ? `${s.assigned}/${s.required} · ⚠ ${s.unstaffed.length} unbesetzt` : `${s.assigned}/${s.required} · voll besetzt ✓`; })()}</span>
        <span class="k">Gebäude</span><span class="v">${c.buildings.length}</span>
        <span class="k">Straßen</span><span class="v">${(c.roads ?? []).length} Zellen · ${roadComponents(c).connected.size}/${c.buildings.length} verbunden</span>
        ${(() => { const bal = dailyBalance(c, this.state.local!, 0, 0); const f = (n: number) => n > 0 ? `+${n}` : `${n}`; return `<span class="k">Tagesbilanz (ohne Handel)</span><span class="v">Erz ${f(bal.ore)} · Güter ${f(bal.goods)} · Nahrung ${f(bal.food)} · Energie ${f(bal.energy)}</span>`; })()}
      </div>
      <h3>Landschaft</h3>
      <div class="kv">
        <span class="k">Vom Landeplatz</span><span class="v">${lp.parentBiomeLabelDe} (Tile ${this.state.local.parentTileX}, ${this.state.local.parentTileY})</span>
        <span class="k">Vorherrschend hier</span><span class="v">${lp.dominantBiomeLabelDe}</span>
        <span class="k">Höhenbereich</span><span class="v">${lp.elevationMin}–${lp.elevationMax} (DF)</span>
        <span class="k">Klima hier (Ø)</span><span class="v">Regen ${lp.meanRainfall} · Temp ${lp.meanTemperature}</span>
        <span class="k">Gewässer</span><span class="v">${waterText}</span>
        ${lp.volcanic ? '<span class="k">Geprägt</span><span class="v">vulkanisch (Basalt, Kristalle)</span>' : ''}
      </div>
      <p>Baum-, Fels- und Kristall-Deko folgt den Feldern dieses Landeplatzes (Regen/Temperatur/Höhe/Erz je Zelle).</p>
      <div class="kv">
        <span class="k">Tor-Anschluss</span><span class="v">${(() => { const g = this.state.local && this.state.colony ? gateAnchors(this.state.local, this.state.colony) : null; return g ? `${g.count} Rand-Zelle(n) — Route aktiv` : 'kein Tor: Straße an den Kartenrand führen'; })()}</span>
      </div>
      <p>Logistik/Routing steht im Kontext-Menü unten — Maus über ein Logistikzentrum bewegen.</p>
      <h3>Ressourcen</h3>
      <div class="kv">
        <span class="k"><span style="color:#d97706">◆</span> Erz mäßig</span><span class="v">40–59 (abbaubar)</span>
        <span class="k"><span style="color:#f59e0b">◆</span> Erz gut</span><span class="v">60–79</span>
        <span class="k"><span style="color:#22d3ee">◆</span> Erz reich</span><span class="v">80+</span>
      </div>
      <div class="box">
        <h3>Zelle</h3>
        <p>Informationen zu Boden, Ressourcen und Gebäuden — beim Zeigen mit der Maus auf ein Feld.</p>
        <div id="cell-info"><p>Zeige auf eine Zelle der Karte.</p></div>
      </div>
      <div class="box">
        <h3>Kontext</h3>
        <div id="context-info"><p>Zeige mit der Maus auf ein Gebäude — hier erscheinen kontextbezogene Optionen (z. B. Routing am Logistikzentrum).</p></div>
        <div id="routes-list">${(() => {
          const routes = manualRoutes(c);
          if (!routes.length) return '<p>Keine manuellen Routen. Werkzeug „Logistikroute“: Quelle → Ziel klicken.</p>';
          const label = (id: number): string => {
            const b = c.buildings.find((bb) => bb.id === id);
            return b ? `${BUILDING_DEFS[b.type].labelDe} (${b.x},${b.y})` : `Gebäude #${id} (abgerissen)`;
          };
          return `<h3 style="margin-top:8px">Logistikrouten (manuell)</h3>${routes.map((r) => `<div class="legend"><span class="sw" style="background:#38bdf8"></span>${label(r.fromId)} → ${label(r.toId)} <button data-remove-route="${r.id}">Entfernen</button></div>`).join('')}`;
        })()}</div>
      </div>
      <h3>So funktioniert die Kolonie</h3>
      <p>1) Kraftwerk bauen (Energie). 2) Mine auf Zelle mit Erz ≥ 40 (Rhombus-Marker / Zellinfo). 3) **Straßen ziehen**: Warenaustausch braucht Verbindungen — Mine fördert nur angebunden, Fabrik produziert nur mit erreichbarer Mine im selben Netz (plus Energieüberschuss), Bevölkerung wächst nur in angebundenen Wohnhäusern. Gebäude ohne Verbindung zeigen ⚠. Ziehen mit „Straße“ malt die Zellen (1 Erz/Zelle). 4) **Tor bauen**: Straße bis an den Kartenrand führen — dann tauschen Tor-Kolonien Erz/Güter im Versorgungsnetz. Weitere Kolonien per Landung an anderen Tiles gründen (bleiben erhalten). Start-Erz/-Güter: 120/60.</p>`;
    document.querySelectorAll<HTMLButtonElement>('[data-switch-colony]').forEach((btn) => {
      btn.addEventListener('click', () => this.selectColony(Number(btn.dataset.switchColony)));
    });
    document.querySelectorAll<HTMLButtonElement>('[data-remove-route]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const colony = activeColony(this.state)?.colony;
        if (colony && removeManualRoute(colony, Number(btn.dataset.removeRoute))) {
          this.colonyMsg = 'Logistikroute entfernt.';
        }
        this.refresh();
      });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.tool = btn.dataset.tool as Tool;
        if (this.tool !== 'ROUTE') {
          this.routeSourceId = null;
          this.routeSourceCell = null;
        }
        this.renderPanel();
        this.draw();
      });
    });
    el<HTMLButtonElement>('btn-tick').addEventListener('click', () => this.doTick());
    document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((btn) => {
      btn.addEventListener('click', () => this.setSpeed(Number(btn.dataset.speed)));
    });
    this.bindZoomButtons();
    this.bindLevelButtons();
    this.renderContextBox();
    el<HTMLInputElement>('chk-resources').addEventListener('change', (ev) => {
      this.showResourceOverlay = (ev.target as HTMLInputElement).checked;
      this.draw();
    });
  }
}

function storageCapText(c: GameState['colony']): string {
  if (!c) return '—';
  let cap = 100;
  for (const b of c.buildings) cap += BUILDING_DEFS[b.type].storageBonus;
  return String(cap);
}

function countOnes(arr: Uint8Array): number {
  let n = 0;
  for (const v of arr) n += v;
  return n;
}

new App();

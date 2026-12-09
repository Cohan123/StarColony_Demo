/**
 * Geologie-Daten 1:1 aus Dwarf Fortress 53.16
 * (`data/vanilla/vanilla_materials/objects/inorganic_stone_layer.txt`):
 * 25 Layer-Gesteine mit ihren Klassen. AQUIFER und FLUX-Flag aus den Raws.
 *
 * Die Zuordnung Gestein<-Tile (Auswahl nach Elevation/Volcanism) ist
 * REA-Lücke #5 (Mineral-/Ader-Platzierung nicht extrahiert) und hier als
 * dokumentierte provisorische Regel implementiert: DF selbst bestimmt die
 * Schichtfolge je Region aus diesen Klassen (sedimentär an Oberflaeche/
 * Ozean, intrusiv in der Tiefe, extrusiv an Vulkanen, metamorph an
 * Störungszonen) — die Parameter (`MINERAL_SCARCITY`) steuern die Dichte.
 */

export type RockClass =
  | 'SEDIMENTARY'
  | 'IGNEOUS_INTRUSIVE'
  | 'IGNEOUS_EXTRUSIVE'
  | 'METAMORPHIC';

export interface RockDef {
  name: string;
  rockClass: RockClass;
  aquifer: boolean;
  flux: boolean;
  oceanDeep: boolean;
  oceanShallow: boolean;
}

export const LAYER_ROCKS: RockDef[] = [
  { name: 'SANDSTONE', rockClass: 'SEDIMENTARY', aquifer: true, flux: false, oceanDeep: false, oceanShallow: true },
  { name: 'SILTSTONE', rockClass: 'SEDIMENTARY', aquifer: false, flux: false, oceanDeep: false, oceanShallow: false },
  { name: 'MUDSTONE', rockClass: 'SEDIMENTARY', aquifer: false, flux: false, oceanDeep: false, oceanShallow: false },
  { name: 'SHALE', rockClass: 'SEDIMENTARY', aquifer: false, flux: false, oceanDeep: false, oceanShallow: true },
  { name: 'CLAYSTONE', rockClass: 'SEDIMENTARY', aquifer: false, flux: false, oceanDeep: false, oceanShallow: false },
  { name: 'ROCK_SALT', rockClass: 'SEDIMENTARY', aquifer: false, flux: false, oceanDeep: false, oceanShallow: false },
  { name: 'LIMESTONE', rockClass: 'SEDIMENTARY', aquifer: false, flux: true, oceanDeep: true, oceanShallow: false },
  { name: 'CONGLOMERATE', rockClass: 'SEDIMENTARY', aquifer: true, flux: false, oceanDeep: false, oceanShallow: true },
  { name: 'DOLOMITE', rockClass: 'SEDIMENTARY', aquifer: false, flux: true, oceanDeep: false, oceanShallow: false },
  { name: 'CHERT', rockClass: 'SEDIMENTARY', aquifer: false, flux: false, oceanDeep: false, oceanShallow: false },
  { name: 'CHALK', rockClass: 'SEDIMENTARY', aquifer: false, flux: true, oceanDeep: false, oceanShallow: false },
  { name: 'GRANITE', rockClass: 'IGNEOUS_INTRUSIVE', aquifer: false, flux: false, oceanDeep: false, oceanShallow: false },
  { name: 'DIORITE', rockClass: 'IGNEOUS_INTRUSIVE', aquifer: false, flux: false, oceanDeep: false, oceanShallow: false },
  { name: 'GABBRO', rockClass: 'IGNEOUS_INTRUSIVE', aquifer: false, flux: false, oceanDeep: false, oceanShallow: false },
  { name: 'RHYOLITE', rockClass: 'IGNEOUS_EXTRUSIVE', aquifer: false, flux: false, oceanDeep: false, oceanShallow: false },
  { name: 'BASALT', rockClass: 'IGNEOUS_EXTRUSIVE', aquifer: false, flux: false, oceanDeep: false, oceanShallow: false },
  { name: 'ANDESITE', rockClass: 'IGNEOUS_EXTRUSIVE', aquifer: false, flux: false, oceanDeep: false, oceanShallow: false },
  { name: 'DACITE', rockClass: 'IGNEOUS_EXTRUSIVE', aquifer: false, flux: false, oceanDeep: false, oceanShallow: false },
  { name: 'OBSIDIAN', rockClass: 'IGNEOUS_EXTRUSIVE', aquifer: false, flux: false, oceanDeep: false, oceanShallow: false },
  { name: 'QUARTZITE', rockClass: 'METAMORPHIC', aquifer: false, flux: false, oceanDeep: false, oceanShallow: false },
  { name: 'SLATE', rockClass: 'METAMORPHIC', aquifer: false, flux: false, oceanDeep: false, oceanShallow: false },
  { name: 'PHYLLITE', rockClass: 'METAMORPHIC', aquifer: false, flux: false, oceanDeep: false, oceanShallow: false },
  { name: 'SCHIST', rockClass: 'METAMORPHIC', aquifer: false, flux: false, oceanDeep: false, oceanShallow: false },
  { name: 'GNEISS', rockClass: 'METAMORPHIC', aquifer: false, flux: false, oceanDeep: false, oceanShallow: false },
  { name: 'MARBLE', rockClass: 'METAMORPHIC', aquifer: false, flux: true, oceanDeep: false, oceanShallow: false },
];

export function rocksByClass(cls: RockClass): RockDef[] {
  return LAYER_ROCKS.filter((r) => r.rockClass === cls);
}

export interface TileGeology {
  rockName: string;
  rockClass: RockClass;
  aquifer: boolean;
  flux: boolean;
  /** Erzreichtum 0..100 (provisorisch, aus MINERAL_SCARCITY abgeleitet). */
  oreRichness: number;
  /** Flussstein vorhanden (LIMESTONE/DOLOMITE/CHALK/MARBLE). */
  hasFlux: boolean;
}

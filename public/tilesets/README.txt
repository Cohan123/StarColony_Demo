StarColony-Oberflächen-Tilesets
================================

Erzeugt mit CrunchyTile (https://crunchytile.com, Tileset-Generator, v1.5.0-web)
per tools/generate-tilesets.mjs aus den Overhead-Presets der Seite.

Lizenz: CC0 — alles von CrunchyTile Generierte ist gemeinfrei, kommerziell
nutzbar, keine Attribution nötig. Keine Fremd-Sprites enthalten.

Layout je Sheet: 8 Spalten x 32 px. Zeilen 0-5 = Variantenblock 0 (47 Blob-
Tiles + Basis-Slot), danach je ein 6-Zeilen-Block pro Variante. Die Blob-
Slot-Reihenfolge (reduzierte 8-Nachbar-Masken aufsteigend) und die Stapel-
Reihenfolge der Layer stehen in src/ui/tileset.ts.

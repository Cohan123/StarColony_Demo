# Dwarf-Fortress-Dekompilierung & Sitzungsverlauf — StarColony

Dieser Ordner bündelt (Stand: 2026-12-09) alle Erkenntnisse aus der
Reverse-Engineering-Analyse der lokalen Dwarf-Fortress-Installation
(53.16, klassisch/Linux) sowie den Arbeitsverlauf der Session, in der
daraus StarColony entstand und um Oberflächen-Tilesets, Landschafts-
Kolonieansicht, Wasser-Ableitung und Zoom erweitert wurde.

## Inhalt

| Datei | Inhalt |
| --- | --- |
| [`01-funde-df-weltgen.md`](01-funde-df-weltgen.md) | Konsolidierte Funde: Binary, Param-Schema & Presets (belegt), Phasenfolge, Rejection-System, Biom-Regeln, Platzierung/Geologie, Laufzeit-Experimente, CLI-Fallstricke, Methodengrenzen |
| [`02-rea-gaps-snapshot.md`](02-rea-gaps-snapshot.md) | Snapshot (2026-12-09) des REA-Lückenberichts; kanonische, gepflegte Fassung: [`../REA_GAPS.md`](../REA_GAPS.md) |
| [`03-umsetzung-in-starcolony.md`](03-umsetzung-in-starcolony.md) | Wie die Funde in StarColony-Code umgesetzt sind (Modul für Modul) + Hybrid-Entscheidung |
| [`04-session-2026-12-09.md`](04-session-2026-12-09.md) | Arbeitsverlauf dieser Session: CrunchyTile-Prüfung → Tileset-Integration → Landschafts-Kolonie → Wasser-Fix → Zoom → Push; Fehlerfunde (Hash-`>>`-Bug, See-0-Zellen-Bug, Rasterize-Rand-Bug) |
| [`evidence/`](evidence/) | Roh-Evidenz: Laufzeit-Param-Exporte POCKET/MEDIUM, History-Sample, String-Referenzen der Megafunktion, Analyse-Skripte (Capstone/ELF) |
| [`screenshots/`](screenshots/) | Screenshots der Session (CrunchyTile-Link, Komposit-Vorschauen, Fluss-/Wald-/See-Landung, Zoom) |

## Provenienz der Quellen

- DF-Binary: `~/Games/dwarf-fortress-53.16/dwarfort` (ELF x86-64, stripped,
  33 MB, SHA-256 `fde60a0273deab61…351feee`) — **nicht** Teil dieses Repos.
- Analyse-Artefakte (Original): `/tmp/opencode/df-analysis/` — u. a.
  `strings.txt` (284 871 Strings, ~4,9 MB; hier bewusst nicht kopiert,
  regenerierbar per `strings dwarfort`), `refs.txt`, Param-/History-/
  Sites-Exporte der Testwelten (Regionen 9/10/11, danach aus dem echten
  Spielstand entfernt; `region1` unverändert), Skripte in `evidence/scripts/`.
- Projektgedächtnis: Obsidian-Vault `OpenCode Gedächtnis`,
  `10 Projekte/Dwarf Fortress.md`, `10 Projekte/StarColony.md`,
  `20 Sitzungen/2026-12-09 Dwarf Fortress.md`,
  `20 Sitzungen/2026-12-09 StarColony.md`.
- Repo-intern kanonisch: [`../REA_GAPS.md`](../REA_GAPS.md) (Lücken),
  [`../ARCHITECTURE.md`](../ARCHITECTURE.md) (Datenfluss/Determinismus).

## Wie die Funde reproduziert wurden (Kurzform)

```bash
# Strings aus dem Binary
strings ~/Games/dwarf-fortress-53.16/dwarfort > strings.txt
# Capstone-Disassembly der Megafunktion (chunkweise; Detailmodus = OOM-Kill)
python3 evidence/scripts/disas.py   # siehe Skript-Header
# Laufzeit-Exporte: Welt per CLI erzeugen (flaky, siehe 01-funde §7)
./run_df -gen <region> <seed> "<PRESET>"
```

Ehrlichkeitsregel dieses Ordners: Alles Belegte ist als belegt markiert,
Provisorisches (Feldkern-Interpolation, Biom-Schwellen, Fluss/Lake-Details,
Seed-Ableitung, lokale Expansion) ist in [`02-rea-gaps-snapshot.md`](02-rea-gaps-snapshot.md)
und in `03-umsetzung` explizit als Lücke/Ersatz gekennzeichnet — nichts
davon wird als DF-Original ausgegeben.

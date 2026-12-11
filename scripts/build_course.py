"""Erzeugt course.json – die Kursstruktur für das Fortschritts-System (lernpfad.js).

Läuft automatisch vor jedem `quarto render` (pre-render in _quarto.yml).
Quelle der Wahrheit sind die .qmd-Dateien selbst:

  learn/<NN-modul>/index.qmd      -> Modul (Titel, description, icon)
  learn/<NN-modul>/<NN-lektion>.qmd -> Lektion, enthaltene {py-exercise}-Labels
  practice/<NN-stufe>/...          -> Übungs-Pool, gleiches Schema
  achievements.yml                -> Erfolge

Prüft außerdem: jede Aufgabe hat ein eindeutiges Label, und jede Seite mit
Aufgaben hat `engine: markdown` (sonst schickt Quarto 1.10+ sie an Jupyter).
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
FENCE = re.compile(r"^```+\{(?:py|latex)-exercise\}\s*$")
OPTION = re.compile(r"^#\|\s*([\w-]+)\s*:\s*(.*?)\s*$")

# Standard-XP pro Aufgabe, je nach Bereich (überschreibbar mit `xp:` im Front-Matter)
DEFAULT_XP = {"learn": 10, "practice": 25}

fehler: list[str] = []


def front_matter(text: str) -> dict:
    if not text.startswith("---"):
        return {}
    ende = text.find("\n---", 3)
    if ende < 0:
        return {}
    return yaml.safe_load(text[3:ende]) or {}


def exercises(text: str, datei: Path) -> list[str]:
    """Sammelt die Labels aller {py-exercise}-Blöcke einer Seite."""
    labels, zeilen, i = [], text.splitlines(), 0
    while i < len(zeilen):
        if FENCE.match(zeilen[i].strip()):
            label = None
            i += 1
            while i < len(zeilen) and zeilen[i].startswith("#|"):
                m = OPTION.match(zeilen[i])
                if m and m.group(1) == "label":
                    label = m.group(2).strip("'\"")
                i += 1
            if not label:
                fehler.append(f"{datei}: {{py-/latex-exercise}} ohne '#| label:' (Zeile {i})")
            else:
                labels.append(label)
        i += 1
    return labels


def html_pfad(datei: Path) -> str:
    return datei.relative_to(ROOT).with_suffix(".html").as_posix()


def seite(datei: Path, bereich: str) -> dict:
    text = datei.read_text(encoding="utf-8")
    meta = front_matter(text)
    ids = exercises(text, datei)
    if ids and meta.get("engine") != "markdown":
        fehler.append(f"{datei.relative_to(ROOT)}: Seite mit Aufgaben braucht 'engine: markdown' im Front-Matter")
    xp = int(meta.get("xp", DEFAULT_XP[bereich]))
    return {
        "path": html_pfad(datei),
        "title": meta.get("title", datei.stem),
        "exercises": [{"id": e, "xp": xp} for e in ids],
    }


def gruppen(bereich: str) -> list[dict]:
    """Ein Unterordner = ein Modul (learn) bzw. eine Schwierigkeitsstufe (practice)."""
    basis = ROOT / bereich
    ergebnis = []
    for ordner in sorted(p for p in basis.iterdir() if p.is_dir() and not p.name.startswith(("_", "."))):
        index = ordner / "index.qmd"
        meta = front_matter(index.read_text(encoding="utf-8")) if index.exists() else {}
        seiten = [seite(d, bereich) for d in sorted(ordner.glob("*.qmd")) if d.name != "index.qmd"]
        ergebnis.append({
            "id": ordner.name,
            "title": meta.get("title", ordner.name),
            "short": meta.get("short-title", meta.get("title", ordner.name)),
            "description": meta.get("description", ""),
            "icon": meta.get("icon", "📘"),
            "path": html_pfad(index) if index.exists() else None,
            "pages": seiten,
        })
    return ergebnis


def main() -> int:
    kurs = {
        "modules": gruppen("learn"),
        "practice": gruppen("practice"),
        "achievements": yaml.safe_load((ROOT / "achievements.yml").read_text(encoding="utf-8")) or [],
    }

    # Labels müssen kursweit eindeutig sein – sie sind der Schlüssel im Fortschritt.
    gesehen: dict[str, str] = {}
    for gruppe in kurs["modules"] + kurs["practice"]:
        for s in gruppe["pages"]:
            for e in s["exercises"]:
                if e["id"] in gesehen:
                    fehler.append(f"Label '{e['id']}' doppelt: {gesehen[e['id']]} und {s['path']}")
                gesehen[e["id"]] = s["path"]

    ach_ids = [a.get("id") for a in kurs["achievements"]]
    if len(ach_ids) != len(set(ach_ids)):
        fehler.append("achievements.yml: doppelte id")

    if fehler:
        print("build_course.py – Fehler:", *fehler, sep="\n  ", file=sys.stderr)
        return 1

    (ROOT / "course.json").write_text(json.dumps(kurs, ensure_ascii=False, indent=1), encoding="utf-8")
    anzahl = len(gesehen)
    print(f"course.json: {len(kurs['modules'])} Module, {len(kurs['practice'])} Uebungsstufen, {anzahl} Aufgaben")
    return 0


if __name__ == "__main__":
    sys.exit(main())

# LaTeX Path – Lern-Webseite

Quarto-**Website** (GitHub Pages: https://n-w-g.github.io/Learning-LaTeX/), die LaTeX für Anfänger lehrt.
Schwesterprojekt von `../python` – gleicher Aufbau, gleiches Design (Morph, breites Layout, einklappbare
Leisten), gleiche Fortschritts-Extension. Inhalte zuerst **Englisch**, Deutsch kommt später.
Git-Regeln (Account N-W-G, selbst pushen, keine Attribution): siehe `../CLAUDE.md`.

## Aufbau

| Pfad | Inhalt |
|---|---|
| `learn/NN-modul/`, `practice/N-stufe/` | Lektionen / Übungs-Pool (wie bei python) |
| `sandbox.qmd` | freie Spielwiese (`::: {.latex-sandbox}`), Download .tex/.pdf |
| `_extensions/latex-exercise/` | **eigene** Aufgaben-Komponente: Monaco-Editor, Live-Vorschau, PDF, Checks |
| `_extensions/lernpfad/` | Fortschritt/XP/Erfolge – **Kopie** aus `../python`, dort gleich halten |
| `scripts/build_course.py` | pre-render → `course.json` (erkennt `{py-exercise}` und `{latex-exercise}`) |
| `tools/check_solutions.mjs` | CI: jede Musterlösung besteht ihre Checks (Headless-Chrome, kein npm) |

## Engines (Hybrid)

- **LaTeX.js 0.13.2** (jsDelivr, ES-Modul) für die Live-Vorschau. Kann: Text, Formatierung, Gliederung,
  `\maketitle`, `\tableofcontents`, Listen, Sonderzeichen, Mathe mit `$…$`/`\[…\]` (KaTeX), `\label/\ref`.
  Kann **nicht**: `tabular`, `equation`, `align`, `figure`, `\footnote`, `verbatim`, `\usepackage` im Body.
  → Solche Aufgaben mit `#| preview: pdf` und Check `compiles` + Quelltext-Checks.
- **Siglum 0.2.2** (`esm.sh` + Worker von jsDelivr als Blob) für echtes pdfLaTeX (TeX Live 2026).
  Laufzeitdateien kommen von `packages.siglum.org` (fremder Dienst!). Erster Start ~4 s, danach ~0,1–0,7 s.
  - Ohne `lmodern` fehlt die Schrift `tcrm1000` (z. B. Aufzählungspunkt) → `wrap()` stellt automatisch
    `\RequirePackage{lmodern}` voran.
  - `babel` mit `german`/`ngerman` fehlt im Bundle (Stand 12/2026). amsmath, tikz, hyperref, geometry,
    graphicx, booktabs, xcolor funktionieren.
- Monaco 0.46 (wie python). **Wichtig:** ES-Module mit UMD-Teilen (LaTeX.js, Siglum) nur über
  `importWithoutAMD()` laden, sonst Fehler „Can only have one anonymous define call“.
- Mit `engine: markdown` heißt die Codeblock-Klasse wörtlich `{latex-exercise}` (Filter prüft beides).
- LaTeX.js setzt Ligaturen (ﬀ, ﬁ) → Ausgabetexte werden vor Checks per NFKC normalisiert.

## Befehle

```bash
quarto preview
quarto render && node tools/check_solutions.mjs     # Inhalte prüfen
```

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

## Engines

- **PDF (Hauptansicht):** echtes pdfLaTeX via **Siglum 0.2.2** (`esm.sh` + Worker von jsDelivr als Blob),
  TeX Live 2026, Laufzeitdateien von `packages.siglum.org` (fremder Dienst!). Wie bei Overleaf/texbrain:
  **automatisch 800 ms nach der letzten Eingabe** (Schalter „Auto“, localStorage `lernpfad:latex-autopdf`),
  immer nur der neueste Stand; erstes PDF erst, wenn die Aufgabe sichtbar wird (IntersectionObserver).
  Gezeichnet mit **PDF.js 6.5** (Canvas, im Hintergrund rendern, dann tauschen → kein Flackern, Scroll bleibt).
  Bei Fehlern bleibt das letzte gute PDF stehen, Meldung darüber. Zeitlimit 60 s, danach Engine neu.
- **Quick preview:** LaTeX.js 0.13.2 – nur sichtbar, bis das erste PDF da ist (oder per Tab). Wird außerdem
  für die Checks `output`/`no-output`/`element` benutzt. Kann **nicht**: `tabular`, `equation`, `align`,
  `figure`, `\footnote`, `verbatim` → solche Aufgaben `#| preview: pdf`.
- `wrap()` (nur für die PDF-Übersetzung, Editor-Text bleibt unverändert):
  - Body-Modus ohne Abschnitte/Titel/Fußnoten/Gleitobjekte → `standalone`-Klasse (zugeschnittenes PDF).
  - stellt `\RequirePackage{lmodern}` voran (sonst fehlt Schrift `tcrm1000`, z. B. Aufzählungspunkt).
  - `fixBabel()`: der Engine fehlen die klassischen babel-`.ldf` (ngerman, french …) → wird zu
    `\babelprovide[import,main]{german}` umgeschrieben (babels ini-Sprachen sind vorhanden).
- Monaco 0.46. Nach dem Laden wird `define.amd` entfernt; ES-Module mit UMD-Teilen zusätzlich über
  `importWithoutAMD()` laden – sonst „Can only have one anonymous define call“.
- Mit `engine: markdown` heißt die Codeblock-Klasse wörtlich `{latex-exercise}` (Filter prüft beides).
- LaTeX.js setzt Ligaturen (ﬀ, ﬁ) → Ausgabetexte werden vor Checks per NFKC normalisiert.
- Debug-Helfer im Browser: `lpLatexCompile(src, mode)`, `lpLatexRender(src, mode)`, `lpLatexWrap`, `lpLatexSelfTest()`.

## Befehle

```bash
quarto preview
quarto render && node tools/check_solutions.mjs     # Inhalte prüfen
```

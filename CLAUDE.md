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
| `_extensions/ctm-*`, `py-exercise/`, … | **CTM-Assessment-Paket** – Kopie aus `../python/_extensions` (inkl. dessen `LOKAL ANGEPASST`-Stellen), liefert ctm-libs mit dem KI-Feedback. Bei Paket-Updates aus `../python` kopieren |
| `feedback.yml` | KI-Feedback-Policy `latex-path` (keine Rückfragen; gelöst: Tipps für saubereres LaTeX) |
| `scripts/build_course.py` | pre-render → `course.json` (erkennt `{py-exercise}` und `{latex-exercise}`) |
| `tools/check_solutions.mjs` | CI: jede Musterlösung besteht ihre Checks (Headless-Chrome, kein npm) |

## Lernbausteine

`_extensions/lernbausteine/` ist eine **eigene** Extension, die Dateien sind identisch mit `../mathe` (dort weiterentwickeln, dann hierher und nach `../python` kopieren). Sie liefert die 📖-Leiste mit „This chapter so far“ (alles vor der ersten Aufgabe der früheren Lektionen des Moduls), Cheat Sheet + Glossary aus `reference.qmd` (`##` Reiter, `###` Eintrag, `{ab="N"}` ab Modul N) und `[term]{.begriff}`, außerdem `.schrittweise`. Doku im Kopf von `lernbausteine.lua`. Einträge in `reference.qmd` schmal halten (Leiste ~380 px breit).

## KI-Feedback und KI-Aufgaben

- Filter: `[lernpfad, ctm-assessment, latex-exercise]`. `latex-exercise.lua` lädt ctm-libs über
  `ctm-bootstrap.lua` (unveränderte Kopie aus `py-exercise/`) und nutzt `ctm.feedback` (request/prepare/
  selection/context) wie py-exercise. Integration im Browser: `plain-text` (ctm-libs kennt nur feste Namen),
  Antwortformat `latex`, Beleg = Ergebnis des letzten Checks zum aktuellen Code. Abschalten: `latex-exercise: feedback: false`.
- `window.lpLatexExercise = {runChecks, setup}` für lernpfads „Neue Aufgabe“ (Generator in `lernpfad.js`, Art `latex`:
  KI liefert `checks` im Check-Format; nur has/not/count/regex/output/no-output erlaubt). Erzeugte Aufgaben
  speichern keinen Code (`setup(el, {save: false})`) und zählen nicht (IDs `gen:`).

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

## Recht und Datenschutz

- `privacy.qmd` und `imprint.qmd` (Fußzeile). Kontakt `lernwebseiten@gmx.de`; Name und Anschrift fehlen bewusst, nicht ungefragt einsetzen.
- Schriften liegen in `theme/schrift/` (OFL), eingebunden über `theme/schrift.css`. `$web-font-path: false` verhindert, dass Morph Nunito von Google lädt. Keine Google-Schriften mehr einbauen.
- `scripts/ohne_speicher.py` (post-render) leert Quartos Reiter-Skript, weil es ungefragt speichert.
- Kommt ein neuer fremder Server oder Speichereintrag dazu, `privacy.qmd` anpassen.

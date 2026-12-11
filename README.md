# LaTeX Path ∫

A free, browser-based LaTeX course: write LaTeX on the left, see the result on the right. Short lessons, exercises that check your work, hints, and a progress system with XP, achievements and streaks. Nothing to install, no account.

- **Live preview** while typing: [LaTeX.js](https://latex.js.org) (LaTeX → HTML, the most common commands).
- **Real PDFs**: pdfLaTeX from TeX Live 2026, compiled to WebAssembly by [Siglum](https://github.com/SiglumProject/siglum) and running in your browser. The engine files are served by Siglum's package service.
- Built with [Quarto](https://quarto.org). The sister project is [Learning Python](https://github.com/N-W-G/Learning-Python).

## Run locally

```bash
pip install pyyaml
quarto preview
```

## Writing a lesson

Lessons live in `learn/<NN-module>/<NN-lesson>.qmd`, practice exercises in `practice/<N-level>/`. Each folder has an `index.qmd` with `title`, `short-title`, `icon` and `description`.

````markdown
---
title: "Bold and Italic"
engine: markdown        # required on every page with exercises
---

```{latex-exercise}
#| label: bold-word          # unique across the course
#| mode: body                # body (default): only the document content; document: a full document
#| preview: live             # live (default): LaTeX.js preview + PDF; pdf: real pdfLaTeX only
#| height: 220
Make the word important bold.
## CHECKS ##
has: \textbf{important}      || optional custom message
output: important
```

::: {.hint}
Use \textbf{...}.
:::

::: {.solution}
```latex
Make the word \textbf{important} bold.
```
:::
````

### Checks

| Check | Passes when |
|---|---|
| `has: X` / `not: X` | the source (without `%` comments) contains / doesn't contain `X` |
| `regex: R` | the source matches the regular expression `R` |
| `count: X >= N` | `X` appears at least `N` times (`>=`, `<=`, `==`) |
| `output: X` / `no-output: X` | the live preview's text contains / doesn't contain `X` |
| `element: CSS >= N` | the live preview contains HTML elements matching `CSS` (e.g. `h2`, `ul.list li`, `.bf`) |
| `compiles` | real pdfLaTeX compiles the document without errors |

`node tools/check_solutions.mjs` (after `quarto render`) opens every page in headless Chrome and verifies that each solution passes its checks and each starting code doesn't. It also runs in the GitHub Action.

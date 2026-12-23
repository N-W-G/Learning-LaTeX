"""post-render: nimmt Quartos Reiter-Skript heraus. Es legt sonst auf jeder Seite ungefragt einen localStorage-Eintrag an
(quarto-persistent-tabsets-data). Diese Seite nutzt keine Quarto-Reiter (.panel-tabset). Werden sie einmal gebraucht, dieses Skript entfernen und privacy.qmd ergänzen.
"""
import os
from pathlib import Path

js = Path(os.environ.get("QUARTO_PROJECT_OUTPUT_DIR", "_site")) / "site_libs/quarto-html/tabsets/tabsets.js"
if js.exists():
    js.write_text("// Absichtlich ohne Funktion, siehe scripts/ohne_speicher.py\nexport function init() {}\n", encoding="utf-8")

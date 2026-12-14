-- lernbausteine.lua – fachunabhängige Bausteine für Lern-Webseiten.
--
-- 1) Schritt für Schritt (Lösungsbeispiele aufdecken):
--
--   ::: {.schrittweise titel="Gleichung lösen"}
--   Löse $3(x - 2) = x + 8$.            <- alles außerhalb von .schritt ist immer sichtbar
--
--   ::: {.schritt frage="Wie wirst du die Klammer los?"}
--   Klammer auflösen: $3x - 6 = x + 8$
--
--   ::: {.warum}
--   Distributivgesetz: $3 \cdot x$ und $3 \cdot (-2)$.
--   :::
--   :::
--   :::
--
--   - Ohne .schritt-Blöcke wird jeder Absatz nach dem ersten zu einem Schritt.
--   - .schritt-Blöcke funktionieren auch direkt in ::: {.solution} (ohne .schrittweise).
--   - frage="…" (optional): Denkfrage, die vor dem Aufdecken des Schritts erscheint.
--   - ::: {.warum} (optional): aufklappbare Begründung innerhalb eines Schritts.
--
-- 2) Nachschlagen (Formelsammlung/Spickzettel + Glossar als Seitenleiste), Projekt-Einstellung:
--
--   lernbausteine:
--     nachschlagen:
--       seite: nachschlagen.html      # optional: Quarto-Seite: ## = Reiter, ### = Eintrag, {ab="9"} = ab Stufe 9
--       stufe: klasse-                # optional: Pfad-Präfix vor der Stufe, z. B. klasse-9/… -> Stufe 9
--       stufe-name: Klasse            # optional: Wort für die Stufe („Bis Klasse 9“)
--       titel: Nachschlagen           # optional: Text auf dem Knopf
--       kapitel: true                 # Reiter „Bisher im Kapitel“ (Standard: an; false = aus)
--       kapitel-inhalt: .merke        # optional: CSS-Auswahl, was aus früheren Lektionen gezeigt wird
--                                     #   (ohne: alles vor der ersten Aufgabe)
--       kapitel-ebenen: 1             # optional: 1 = Lektionen im selben Ordner, 2 = im übergeordneten
--                                     #   Ordner (z. B. alle Kapitel einer Klasse)
--       kapitel-titel: Bisher …       # optional: Name des Reiters
--
--   „Bisher im Kapitel“ sammelt die vorherigen Lektionen desselben Ordners in der Reihenfolge der
--   Seitenleiste (ohne index). Front-Matter nachschlagen-kapitel: false schaltet ihn für eine Seite ab.
--
--   Im Text: [Hypotenuse]{.begriff} zeigt die Erklärung des gleichnamigen Eintrags (oder ziel="…").
--   Front-Matter einer Seite: hilfsmittel: keine  -> Leiste bis zur Abgabe eines Tests gesperrt.
--
-- 3) Im Bild – Anschauung mit Beispielen zum Durchblättern (+ „Neues Beispiel (KI)“, wenn die Seite
--    window.AIFeedback hat):
--
--   :::::: {.bild-erklaerung}
--   ::::: {.ib-beispiele}
--   :::: {.ib-bsp}
--   <svg …>…</svg>   (oder ein Bild)
--   ::: {.bsp-cap}
--   Beschriftung mit konkreten Zahlen
--   :::
--   ::::
--   … weitere .ib-bsp …
--   :::::
--   ::: {.be-text}
--   allgemeine Erklärung
--   :::
--   ::::::
--
-- Gemeinsame Einstellungen (optional):
--   lernbausteine:
--     fach: Mathematik      # für die KI-Beispiele
--     stufe: klasse-        # Pfad-Präfix vor der Stufe (klasse-9/… -> 9); gilt auch für Nachschlagen
--
-- Schritt für Schritt und Im Bild werden nur auf Seiten geladen, die sie benutzen; Nachschlagen auf allen.

local schritte_geladen = false

local function schritte_laden()
  if schritte_geladen or not quarto.doc.is_format("html") then return end
  schritte_geladen = true
  quarto.doc.add_html_dependency({
    name = "lernbausteine-schrittweise",
    version = "0.1.0",
    scripts = { { path = "schrittweise.js", afterBody = true } },
    stylesheets = { "lernbausteine.css" },
  })
end

local imbild_geladen = false

local function imbild_laden()
  if imbild_geladen or not quarto.doc.is_format("html") then return end
  imbild_geladen = true
  quarto.doc.add_html_dependency({
    name = "lernbausteine-imbild",
    version = "0.1.0",
    scripts = { { path = "imbild.js", afterBody = true } },
    stylesheets = { "lernbausteine.css", "imbild.css" },
  })
end

local function attr_json(tbl)
  return pandoc.json.encode(tbl):gsub("&", "&amp;"):gsub("'", "&#39;")
end

return {
  {
    Meta = function(meta)
      if not quarto.doc.is_format("html") then return meta end
      local lb = meta["lernbausteine"]
      local s = function(v) return v and pandoc.utils.stringify(v) or nil end
      if lb then
        quarto.doc.include_text("in-header", "<meta name=\"lernbausteine\" content='" ..
          attr_json({ fach = s(lb.fach), stufe = s(lb.stufe) }) .. "'>")
      end
      local ns = lb and lb["nachschlagen"]
      if ns then
        local function an(v, standard)
          if v == nil then return standard end
          local x = pandoc.utils.stringify(v)
          return not (x == "false" or x == "nein" or x == "no" or x == "aus")
        end
        local conf = {
          seite = s(ns.seite),
          stufe = s(ns.stufe) or s(lb.stufe),
          stufeName = s(ns["stufe-name"]),
          kapitel = an(meta["nachschlagen-kapitel"], an(ns.kapitel, true)),
          kapitelInhalt = s(ns["kapitel-inhalt"]),
          kapitelEbenen = s(ns["kapitel-ebenen"]),
          kapitelTitel = s(ns["kapitel-titel"]),
          titel = ns.titel and pandoc.utils.stringify(ns.titel) or nil,
          hilfsmittel = meta.hilfsmittel and pandoc.utils.stringify(meta.hilfsmittel) or nil,
        }
        quarto.doc.include_text("in-header", "<meta name=\"lb-nachschlagen\" content='" .. attr_json(conf) .. "'>")
        quarto.doc.add_html_dependency({
          name = "lernbausteine-nachschlagen",
          version = "0.1.0",
          scripts = { { path = "nachschlagen.js", afterBody = true } },
          stylesheets = { "lernbausteine.css", "nachschlagen.css" },
        })
      end
      return meta
    end,
  },
  {
    Div = function(div)
      if div.classes:includes("schrittweise") or div.classes:includes("schritt") then schritte_laden() end
      if div.classes:includes("ib-beispiele") or div.classes:includes("bild-erklaerung") then imbild_laden() end
    end,
  },
}

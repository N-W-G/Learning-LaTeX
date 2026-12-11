-- lernpfad.lua – Fortschritt, Erfolge und Hinweise für Lern-Webseiten.
--
-- 1. Bindet lernpfad.js/.css auf jeder Seite ein.
-- 2. Markiert Hinweis-/Lösungsblöcke, die nach einer {py-exercise} stehen:
--
--      ::: {.hint}
--      Denk an die Funktion `len()`.
--      :::
--
--      ::: {.solution}
--      ```python
--      ...
--      ```
--      :::
--
--    Sie werden versteckt ausgeliefert (kein Aufblitzen der Lösung beim Laden);
--    lernpfad.js ordnet sie der vorherigen Aufgabe zu, nummeriert sie und schaltet
--    sie schrittweise frei (Hinweis 1 -> Hinweis 2 -> Lösung; die Lösung spätestens
--    nach 3 Fehlversuchen).

local function hilfeBlock(div, art)
  return pandoc.Div(div.content, pandoc.Attr("", { "lp-help", "lp-" .. art }, { { "data-lp-kind", art } }))
end

return {
  {
    Meta = function(meta)
      if quarto.doc.is_format("html") then
        -- Projekt-Einstellungen für lernpfad.js:  lernpfad: { key: ..., ranks: [6 Namen] }
        local conf = {}
        local m = meta["lernpfad"]
        if m then
          if m.key then conf.key = pandoc.utils.stringify(m.key) end
          if m.ranks then
            conf.ranks = {}
            for _, r in ipairs(m.ranks) do table.insert(conf.ranks, pandoc.utils.stringify(r)) end
          end
        end
        local json = pandoc.json.encode(conf):gsub("&", "&amp;"):gsub("'", "&#39;")
        quarto.doc.include_text("in-header", "<meta name=\"lernpfad\" content='" .. json .. "'>")
        quarto.doc.add_html_dependency({
          name = "lernpfad",
          version = "0.1.0",
          scripts = { { path = "lernpfad.js", afterBody = true } },
          stylesheets = { "lernpfad.css" },
        })
      end
      return meta
    end,
  },
  {
    Div = function(div)
      if div.classes:includes("hint") then return hilfeBlock(div, "hint") end
      if div.classes:includes("solution") then return hilfeBlock(div, "solution") end
    end,
    -- ::: {.solution} macht Quarto vorab zu einem "Proof" vom Typ Solution
    Proof = function(proof)
      if tostring(proof.type):lower() == "solution" and quarto.doc.is_format("html") then
        return hilfeBlock(proof.div, "solution")
      end
    end,
  },
}

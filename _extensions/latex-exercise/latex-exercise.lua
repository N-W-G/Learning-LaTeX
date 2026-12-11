-- latex-exercise.lua – LaTeX-Aufgaben mit Editor links und Ausgabe rechts.
--
-- Syntax:
--
--   ```{latex-exercise}
--   #| label: bold-word          (Pflicht, kursweit eindeutig – Schlüssel im Fortschritt)
--   #| mode: body                (body = nur der Inhalt von \begin{document}…; document = ganzes Dokument)
--   #| preview: live             (live = LaTeX.js-Vorschau beim Tippen; pdf = nur echtes pdfLaTeX)
--   #| height: 260               (Editorhöhe in px)
--   Startcode …
--   ## CHECKS ##
--   has: \textbf{               || eigene Fehlermeldung (optional)
--   output: important
--   ```
--
-- Prüfungs-Typen siehe latex-exercise.js (runChecks).
--
--   ::: {.latex-sandbox}
--   ```latex
--   Startdokument
--   ```
--   :::
--   -> großer Editor ohne Prüfungen (Spielwiese).

local function abhaengigkeit()
  quarto.doc.add_html_dependency({
    name = "latex-exercise",
    version = "0.1.0",
    scripts = { { path = "latex-exercise.js", afterBody = true } },
    stylesheets = { "latex-exercise.css" },
  })
end

local function trim(s) return (s:gsub("^%s+", ""):gsub("%s+$", "")) end

-- JSON sicher in <script type="application/json"> einbetten
local function jsonBlock(tbl)
  local json = pandoc.json.encode(tbl):gsub("</", "<\\/")
  return '<script type="application/json" class="lx-data">' .. json .. "</script>"
end

local function parseExercise(text)
  local opts, starter, checks = {}, {}, {}
  local phase = "opts"
  for line in (text .. "\n"):gmatch("(.-)\r?\n") do
    if phase == "opts" then
      local k, v = line:match("^#|%s*([%w-]+)%s*:%s*(.-)%s*$")
      if k then
        opts[k] = v
      else
        phase = "code"
      end
    end
    if phase == "code" then
      if line:match("^##%s*CHECKS%s*##%s*$") then
        phase = "checks"
      else
        table.insert(starter, line)
      end
    elseif phase == "checks" then
      if trim(line) ~= "" and not line:match("^%s*#") then table.insert(checks, line) end
    end
  end
  -- abschließende Leerzeilen des Startcodes entfernen
  while #starter > 0 and trim(starter[#starter]) == "" do table.remove(starter) end
  return opts, table.concat(starter, "\n"), checks
end

local function exerciseBlock(el)
  local opts, starter, checks = parseExercise(el.text)
  if not opts.label or opts.label == "" then
    error("latex-exercise ohne '#| label:' in " .. (quarto.doc.input_file or "?"))
  end
  local mode = opts.mode or "body"
  local preview = opts.preview or "live"
  local height = tonumber(opts.height or "") or 260
  local html = string.format(
    '<div class="lp-exercise latex-exercise" data-ctm-id="%s" data-mode="%s" data-preview="%s" data-height="%d">%s</div>',
    opts.label, mode, preview, height,
    jsonBlock({ starter = starter, checks = checks, task = opts.task or "" }))
  return pandoc.RawBlock("html", html)
end

local function sandboxBlock(div)
  local starter = ""
  for _, b in ipairs(div.content) do
    if b.t == "CodeBlock" then starter = b.text break end
  end
  local height = tonumber(div.attributes["height"] or "") or 560
  local html = string.format('<div class="latex-sandbox" data-height="%d">%s</div>', height,
    jsonBlock({ starter = starter }))
  return pandoc.RawBlock("html", html)
end

return {
  {
    Meta = function(meta)
      if quarto.doc.is_format("html") then abhaengigkeit() end
      return meta
    end,
  },
  {
    CodeBlock = function(el)
      -- mit engine: markdown heißt die Klasse wörtlich "{latex-exercise}"
      if (el.classes:includes("latex-exercise") or el.classes:includes("{latex-exercise}")) and quarto.doc.is_format("html") then
        return exerciseBlock(el)
      end
    end,
    Div = function(div)
      if div.classes:includes("latex-sandbox") and quarto.doc.is_format("html") then
        return sandboxBlock(div)
      end
    end,
  },
}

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

-- KI-Feedback über ctm-libs (CTM-Assessment-Paket, wie py-exercise): ctm-bootstrap.lua ist eine
-- unveränderte Kopie aus ../py-exercise/. Feedback läuft als Integration "plain-text" (ctm-libs kennt
-- nur feste Namen), Antwortformat "latex". Abschalten: `latex-exercise: feedback: false`.
local ctm = dofile(quarto.utils.resolve_path("ctm-bootstrap.lua"))("latex-exercise")
local feedbackWanted, feedbackEnabled, lang = true, false, "en"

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
  local data = { starter = starter, checks = checks, task = opts.task or "" }
  if feedbackEnabled then
    data.feedback = true
    data.feedbackLanguage = opts["feedback-language"] or lang
    data.policySelection = ctm.feedback.selection(el, opts)
    data.feedbackContext = ctm.feedback.context(el, opts)
  end
  if not opts.label or opts.label == "" then
    error("latex-exercise ohne '#| label:' in " .. (quarto.doc.input_file or "?"))
  end
  local mode = opts.mode or "body"
  local preview = opts.preview or "live"
  local height = tonumber(opts.height or "") or 260
  local html = string.format(
    '<div class="lp-exercise latex-exercise" data-ctm-id="%s" data-mode="%s" data-preview="%s" data-height="%d">%s</div>',
    opts.label, mode, preview, height,
    jsonBlock(data))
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

local function isExercise(el)
  return el.classes:includes("latex-exercise") or el.classes:includes("{latex-exercise}")
end

return {
  {
    Meta = function(meta)
      if quarto.doc.is_format("html") then
        abhaengigkeit()
        ctm.settings.load(meta)
        local m = meta["latex-exercise"]
        if type(m) == "table" and m.feedback ~= nil then feedbackWanted = pandoc.utils.stringify(m.feedback) ~= "false" end
        lang = meta.lang and pandoc.utils.stringify(meta.lang) or "en"
      end
      return meta
    end,
  },
  { Pandoc = function(doc)
      if not quarto.doc.is_format("html") then return doc end
      local exercises = false
      doc.blocks:walk({ CodeBlock = function(b) if isExercise(b) then exercises = true end end })
      feedbackEnabled = ctm.feedback.request("latex-exercise", feedbackWanted and exercises, "latex-exercise")
      return doc
    end },
  { Callout = function(c)
      if feedbackEnabled and quarto.doc.is_format("html") then return ctm.feedback.markCallout(c) end
      return c
    end },
  { Pandoc = function(doc)
      if feedbackEnabled and quarto.doc.is_format("html") then return ctm.feedback.prepare(doc) end
      return doc
    end },
  {
    CodeBlock = function(el)
      -- mit engine: markdown heißt die Klasse wörtlich "{latex-exercise}"
      if isExercise(el) and quarto.doc.is_format("html") then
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

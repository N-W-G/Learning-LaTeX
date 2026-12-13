-- The drag-and-drop input of math-exercise: a fenced div with a list of items inside an exercise cell.
--
--   ::: {.parsons #proof}
--   - a: Assume $n$ is even.
--   - b: Then $n = 2k$ for some integer $k$.
--   - x: Then $n = 2k+1.$
--   :::
--   #| answer: [a, b]
--
-- Items not in the answer are distractors. Attributes of the div: columns (a number, or the column headers as
-- "Even|Odd"), rows (a number; with columns, a matching), transpose, clone, header, available-header, index,
-- item-height, item-width, width, height, aspect-ratio, and per input answer, depends and compare (they replace the
-- cell's options of the same names). This module only reads the notation and checks its bounds: the page renders
-- the input with ctm-libs' widget and ctm-checkers grades it (docs/parsons.md of ctm-checkers).
local M = {}

local MARK_OPEN, MARK_CLOSE = "\u{E050}PARSONS", "\u{E051}"
local MAX_ITEMS, MAX_COLUMNS, MAX_ROWS, MAX_TEXT = 400, 12, 30, 20000
local LIMIT_CHARS = 200000

local function fail(message) assert(false, "math-exercise: " .. message) end

-- The sizes are held to what the widget accepts (LENGTH and RATIO of ctm-libs' ui/ctm-parsons-input.js), so that a size the widget would
-- refuse at mount stops the build and does not take the whole cell down in the page.
local UNITS = {vmin = true, vmax = true, rem = true, em = true, ex = true, px = true, cm = true, mm = true, ["in"] = true, pt = true,
  pc = true, ch = true, vh = true, vw = true, ["%"] = true}
-- /^(?:[0-9]+|[0-9]*\.[0-9]+)(?:vmin|vmax|rem|em|ex|px|cm|mm|in|pt|pc|ch|vh|vw|%)$/
local function validLength(value)
  local number, unit = value:match("^([%d%.]+)(.*)$")
  if not number or not UNITS[unit] then return false end
  return number:match("^%d+$") ~= nil or number:match("^%d*%.%d+$") ~= nil
end
-- one number of a ratio: [0-9]{1,4}(\.[0-9]{1,4})?
local function ratioNumber(text)
  local whole, fraction = text:match("^(%d+)%.(%d+)$")
  if not whole then whole = text:match("^(%d+)$") end
  return whole ~= nil and #whole <= 4 and (fraction == nil or #fraction <= 4)
end
-- /^NUMBER(?:\s*\/\s*NUMBER)?$/
local function validRatio(value)
  local left, right = value:match("^([^/]*)/([^/]*)$")
  if not left then return ratioNumber(value) end
  return ratioNumber(left:match("^(%S*)%s*$") or "?") and ratioNumber(right:match("^%s*(%S*)$") or "?")
end
M.validLength, M.validRatio = validLength, validRatio

local function trim(value) return (value:match("^%s*(.-)%s*$")) end

-- The attributes of `{.parsons #id key="value" key=value}` (the text between the braces).
local function parseAttributes(text)
  local attrs, classes, position = {}, {}, 1
  while position <= #text do
    local space = text:match("^%s+", position)
    if space then
      position = position + #space
    elseif text:sub(position, position) == "." then
      local name = text:match("^%.([%w_%-]+)", position)
      if not name then fail("a class in the attributes of a parsons input is not a name: " .. text) end
      classes[#classes + 1] = name
      position = position + 1 + #name
    elseif text:sub(position, position) == "#" then
      local name = text:match("^#([%w_%-]+)", position)
      if not name then fail("the id of a parsons input is letters, digits, - and _: " .. text) end
      attrs.id = name
      position = position + 1 + #name
    else
      local key, rest = text:match("^([%w_%-]+)=()", position)
      if not key then fail("cannot read the attributes of a parsons input at: " .. text:sub(position, position + 20)) end
      position = rest
      local quote = text:sub(position, position)
      local value
      if quote == '"' or quote == "'" then
        local stop = position + 1
        local pieces = {}
        while true do
          local c = text:sub(stop, stop)
          if c == "" then fail("a quote is not closed in the attributes of a parsons input") end
          if c == "\\" and text:sub(stop + 1, stop + 1) == quote then pieces[#pieces + 1] = quote; stop = stop + 2
          elseif c == quote then break
          else pieces[#pieces + 1] = c; stop = stop + 1 end
        end
        value = table.concat(pieces)
        position = stop + 1
      else
        value = text:match("^[^%s]*", position)
        position = position + #value
      end
      if attrs[key] ~= nil then fail("the attribute " .. key .. " of a parsons input is given twice") end
      attrs[key] = value
    end
  end
  return attrs, classes
end

local function integer(attrs, name, low, high)
  local value = attrs[name]
  if value == nil then return nil end
  local n = value:match("^%d+$") and tonumber(value)
  if not n or n < low or n > high then
    fail("parsons " .. name .. " must be a whole number from " .. low .. " to " .. high .. ", not " .. value)
  end
  return n
end

local function flag(attrs, name)
  local value = attrs[name]
  if value == nil then return false end
  if value ~= "true" and value ~= "false" then fail("parsons " .. name .. " must be true or false, not " .. value) end
  return value == "true"
end

local function split(text, separator)
  local parts, start = {}, 1
  while true do
    local stop = text:find(separator, start, true)
    if not stop then parts[#parts + 1] = trim(text:sub(start)); break end
    parts[#parts + 1] = trim(text:sub(start, stop - 1))
    start = stop + #separator
  end
  return parts
end

-- The items: one list item per step, `- key: text`, the text may continue on indented lines.
local function parseItems(lines, name)
  local items, seen = {}, {}
  for _, line in ipairs(lines) do
    local marker = line:match("^%-%s+(.*)$")
    if marker then
      local key, text = marker:match("^([%w_%.%-]+)%s*:%s*(.-)%s*$")
      if not key then
        fail("parsons " .. name .. ": write each item as '- key: text' (a key of letters, digits, _ . -), not: " .. marker:sub(1, 60))
      end
      if #key > 40 then fail("parsons " .. name .. ": the key " .. key:sub(1, 20) .. "... is longer than 40 characters") end
      if seen[key] then fail("parsons " .. name .. ": the key " .. key .. " is used twice") end
      seen[key] = true
      items[#items + 1] = {key = key, text = text}
    elseif line:match("^%s*$") then
      -- a blank line between items
    elseif line:match("^%s+%-%s") then
      fail("parsons " .. name .. ": nested lists are not items; give the structure of the proof in answer: (iff(...), cases(...), c(...))")
    elseif line:match("^%s+%S") and #items > 0 then
      local last = items[#items]
      last.text = last.text .. (last.text == "" and "" or " ") .. trim(line)
    else
      fail("parsons " .. name .. ": only list items belong in the div: " .. line:sub(1, 60))
    end
  end
  if #items == 0 then fail("parsons " .. name .. " has no items") end
  if #items > MAX_ITEMS then fail("parsons " .. name .. " has more than " .. MAX_ITEMS .. " items") end
  for _, item in ipairs(items) do
    if #item.text > MAX_TEXT then fail("parsons " .. name .. ": the text of " .. item.key .. " is too long") end
  end
  return items
end

local function specOf(attrs, items, cell)
  local name = attrs.id
  if not name then fail("a parsons input needs an id: ::: {.parsons #proof}") end
  local spec = {name = name, items = items}
  local columns = attrs.columns
  if columns ~= nil then
    if columns:match("^%d+$") then
      spec.columns = integer(attrs, "columns", 1, MAX_COLUMNS)
    else
      spec.headers = split(columns, "|")
      spec.columns = #spec.headers
      if spec.columns > MAX_COLUMNS then fail("parsons " .. name .. ": more than " .. MAX_COLUMNS .. " columns") end
      for _, header in ipairs(spec.headers) do
        if header == "" then fail("parsons " .. name .. ": a column header is empty") end
      end
    end
  end
  spec.rows = integer(attrs, "rows", 1, MAX_ROWS)
  if spec.rows and not spec.columns then fail("parsons " .. name .. ": rows need columns") end
  if spec.columns and spec.rows and spec.columns * spec.rows > 240 then fail("parsons " .. name .. ": the grid has too many cells") end
  if attrs.header then
    if spec.columns then fail("parsons " .. name .. ": header is for an ordering; columns have their headers in columns") end
    spec.headers = {attrs.header}
  end
  spec["available-header"] = attrs["available-header"]
  if attrs.index then
    if not (spec.columns and spec.rows) then fail("parsons " .. name .. ": index needs columns and rows") end
    spec.index = split(attrs.index, "|")
    if #spec.index ~= spec.rows + 1 then
      fail("parsons " .. name .. ": index: the corner and one text for each of the " .. spec.rows .. " rows, separated by |")
    end
  end
  spec.transpose = flag(attrs, "transpose")
  spec.clone = flag(attrs, "clone")
  spec["item-height"] = integer(attrs, "item-height", 20, 2000)
  spec["item-width"] = integer(attrs, "item-width", 20, 2000)
  for _, key in ipairs({"width", "height"}) do
    local value = attrs[key]
    if value ~= nil then
      if not validLength(value) then fail("parsons " .. name .. ": " .. key .. " needs a number and a CSS unit (px, em, rem, %, vw, ...), such as 500px, not " .. value) end
      spec[key] = value
    end
  end
  if attrs["aspect-ratio"] then
    if not validRatio(attrs["aspect-ratio"]) then fail("parsons " .. name .. ": aspect-ratio is a number or a fraction such as 4/3 (at most four digits each), not " .. attrs["aspect-ratio"]) end
    if spec.width and spec.height then fail("parsons " .. name .. ": width, height and aspect-ratio together over-define the size") end
    if not spec.width and not spec.height then fail("parsons " .. name .. ": aspect-ratio needs a width or a height") end
    spec["aspect-ratio"] = attrs["aspect-ratio"]
  end
  spec.answer = attrs.answer or cell.answer
  spec.depends = attrs.depends or cell.depends or ""
  spec.compare = attrs.compare or cell.compare or ""
  for key, value in pairs(attrs) do
    local known = {id = 1, columns = 1, rows = 1, header = 1, ["available-header"] = 1, index = 1, transpose = 1, clone = 1,
      ["item-height"] = 1, ["item-width"] = 1, width = 1, height = 1, ["aspect-ratio"] = 1, answer = 1, depends = 1, compare = 1}
    if not known[key] then fail("parsons " .. name .. ": unknown attribute " .. key) end
  end
  return spec
end

-- Takes the parsons divs out of the question text. Returns the text with a mark in the place of each, and the specs
-- in order. `cell` carries the cell's options answer, depends and compare.
function M.extract(text, cell)
  if #text > LIMIT_CHARS * 5 then fail("the exercise text is too long") end
  local lines, out, specs, names = {}, {}, {}, {}
  for line in (text .. "\n"):gmatch("([^\n]*)\n") do lines[#lines + 1] = line end
  local index = 1
  while index <= #lines do
    local line = lines[index]
    local attributes = line:match("^:::+%s*{(.-)}%s*$")
    local isParsons = false
    if attributes then
      local _, classes = parseAttributes(attributes)
      for _, class in ipairs(classes) do if class == "parsons" then isParsons = true end end
    end
    if isParsons then
      local attrs = parseAttributes(attributes)
      local body, closed = {}, false
      index = index + 1
      while index <= #lines do
        if lines[index]:match("^:::+%s*$") then closed = true; break end
        body[#body + 1] = lines[index]
        index = index + 1
      end
      if not closed then fail("a parsons div is not closed with :::") end
      local spec = specOf(attrs, parseItems(body, attrs.id or "?"), cell)
      if names[spec.name] then fail("two parsons inputs are called " .. spec.name) end
      names[spec.name] = true
      specs[#specs + 1] = spec
      out[#out + 1] = MARK_OPEN .. #specs .. MARK_CLOSE
    else
      out[#out + 1] = line
    end
    index = index + 1
  end
  return table.concat(out, "\n"), specs
end

M.MARK_OPEN, M.MARK_CLOSE = MARK_OPEN, MARK_CLOSE

-- The text of the exercise holds a parsons div.
function M.present(text)
  return text:find(":::", 1, true) ~= nil and text:find("%.parsons") ~= nil
end

return M

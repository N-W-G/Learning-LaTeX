#!/usr/bin/env python3
"""Move a project that added the CTM components one by one to CTM Assessment.

Run it after `quarto add` of the CTM Assessment package, in the project:

    python3 _extensions/ctm-assessment/migrate-project.py          (Windows: py ...)
    options: [--project DIR] [--filters] [--dry-run] [--check] [--undo [STAMP]]

The project is the one that holds this script, unless `--project` names another.

By default it MOVES (never deletes) the old installs of the components into
`.ctm-migration-backup/<UTC time>/files/`, keeping their relative paths:

  * a CTM component under an owner folder, `_extensions/<owner>/<component>`
    (what `quarto add Erasmus-CTM/<component>` installs); other extensions in
    the same owner folder stay;
  * an old top-level `_extensions/ai-feedback`;
  * a leftover `_extensions/jsxgraph/jsxgraph`, inside the package's JSXGraph.

A folder moves only when it is a CTM component: its `_extension.yml` is the
one the package ships or names CTM as title or author. Components that the
package does not ship (stack-sympy), look-alikes of other authors, symbolic
links and anything that resolves outside the project are reported and left
in place. The package's own folders (named by
`_extensions/ctm-assessment/resolved-repos.json`) and other extensions such
as quizdown are never touched.

It also repairs the `filters:` entries that the move would leave dangling, in
page front matter, `_quarto.yml`, `_quarto-*.yml` and `_metadata.yml`:

  * `ai-feedback` and `<owner>/ai-feedback` become `ctm-libs` (what the 0.9
    forwarder ran), or are dropped when the list names ctm-libs or
    ctm-assessment already: Quarto cannot find them once the folder is gone
    and stops the build;
  * `<owner>/<component>` becomes `<component>` for a component the package
    ships (Quarto finds these by their name alone, so they only rely on that).

An entry is rewritten only when `_extensions/<owner>/<component>` is among the
folders being moved or does not exist, and no file of that name sits next to
the page or in the project (`filters/math-exercise` may be an executable filter;
a folder of that name does not count). Otherwise it is left and reported, with `--filters` too.

`--filters` goes further and replaces every CTM component name, with or
without an owner prefix, by ONE `ctm-assessment`, at the place of the first
of them. Other entries and the order stay. Only the filter lines are edited, as
text: comments, YAML style and line endings of the rest are kept byte for
byte. The comment of a dropped entry stays on its own line.

Reported, not rewritten (the report names the file): front matter after a blank
line or a comment, a second YAML block in a page, `metadata-files:` entries,
explicit `.lua` paths into an old folder, a `"filters":` key written with quotes,
flow lists over several lines, lists read from an include, notebooks, and nested `**/_extensions/<owner>/<component>`
folders below the project root.

`--dry-run` reports without changing anything. `--check` changes nothing and
exits 1 while anything is left to move, rewrite or fix by hand (for a course's
CI). `--undo [STAMP]` brings the newest (or the named) backup back: it moves the
folders back and restores the original text of every rewritten file, and never
overwrites; it resumes after an interruption and needs no package. Exit status 2:
the package is not installed; 3: the safe work is done but items named "Needs your
attention" are left to you.

Python 3.9 or later, standard library only.
"""
from __future__ import annotations

import argparse
import datetime
import hashlib
import json
import os
import re
import shutil
import sys
import tempfile
from pathlib import Path, PurePosixPath, PureWindowsPath

INSTALL = 'quarto add https://erasmus-ctm.github.io/ctm-assessment/ctm-assessment.zip'
PACKAGE = 'ctm-assessment'
BACKUP = '.ctm-migration-backup'
# The components that were added one by one; `quarto add Erasmus-CTM/<name>`.
COMPONENTS = ('ctm-libs', 'ai-feedback', 'math-exercise', 'py-exercise', 'pyodide-interaktiv',
              'ctm-stack', 'stack-sympy', 'ctm-checkers')
# A component the package has no folder for, and what runs in its place.
RETIRED = {'ai-feedback': 'ctm-libs'}
# Directories that Quarto does not render from, and caches.
SKIP_DIRS = {'node_modules', 'venv', 'renv', '__pycache__', '_site', '_freeze', '_book'}
PAGE_SUFFIXES = {'.qmd', '.rmd', '.md'}
NAME_RE = re.compile(r'(?<![\w-])(?:' + '|'.join(re.escape(name) for name in COMPONENTS) + r')(?![\w-])')
EXPLICIT_RE = re.compile(r'(?:^|/)_extensions/[^/\s]+/(?:' + '|'.join(re.escape(name) for name in COMPONENTS) + r')(?:/|$)')
KEY_RE = re.compile(r'^(?P<indent>[ \t]*)filters[ \t]*:(?P<rest>.*)$')
QUOTED_KEY_RE = re.compile(r"""^(?P<indent>[ \t]*)(?:"filters"|'filters')[ \t]*:(?P<rest>.*)$""")
ITEM_RE = re.compile(r'^(?P<indent>[ \t]*)-(?P<gap>[ \t]+)(?P<body>.*)$')
SCALAR_RE = re.compile(r'''^(?P<value>"[^"]*"|'[^']*'|[^\s#"'\[\]{}&*!|>%@`,](?:[^ \t#]|(?<=\S)\#|[ \t]+(?=[^ \t#]))*)(?P<tail>[ \t]*(?:\#.*)?)$''')
BLOCK_SCALAR_RE = re.compile(r'''^(?P<indent>[ \t]*)(?:-[ \t]+)*(?:(?:"[^"]*"|'[^']*'|[^#\s][^#]*?)[ \t]*:[ \t]+)?[|>][-+0-9]*[ \t]*(?:\#.*)?$''')
FENCE_RE = re.compile(r'^[ ]{0,3}(```|~~~)')


class Unsure(Exception):
    """A filters entry or list that the script cannot edit as text."""


class Policy:
    """What a rewrite does. `collapse` (--filters): every CTM name becomes ctm-assessment.
    Otherwise only what would break or relies on Quarto's find-by-name is repaired.
    `shipped`: the components the package has a folder for."""

    def __init__(self, collapse=True, shipped=None, root=None, moving=()):
        self.collapse = collapse
        self.shipped = frozenset(shipped if shipped is not None else
                                 (set(COMPONENTS) - set(RETIRED) - {'stack-sympy'}))
        self.root = Path(root) if root is not None else None
        self.moving = frozenset(moving)  # `_extensions/<owner>/<component>` folders about to be moved

    def blocked(self, text, base):
        """Why an entry that names `<prefix>/<component>` (or the retired `ai-feedback`) must stay as it is, or None.

        It may be rewritten only when `_extensions/<prefix>/<component>` is among the folders being moved or
        does not exist, and no file of that name sits next to the page or in the project (an
        executable filter such as `filters/math-exercise`; a folder of that name does not count). Without a project the rule cannot be checked."""
        if self.root is None:
            return None
        parts = unquote(text).split('/')
        if len(parts) == 1 and parts[0] not in RETIRED:
            return None  # a plain name is the extension's own
        relative = '/'.join(parts)
        for folder in (Path(base) if base is not None else None, self.root):
            # Quarto takes a path as a filter only when it is a file (a link to a file counts);
            # a folder of that name, such as a content section `ai-feedback/`, does not get in its way.
            if folder is not None and (folder / relative).is_file():
                return f'a file {relative} exists next to the page or in the project'
        extension = '_extensions/' + relative
        if os.path.lexists(self.root / extension) and extension not in self.moving:
            return f'{extension} is not moved and stays'
        return None


# ---------------------------------------------------------------------------
# Filter entries
# ---------------------------------------------------------------------------

def unquote(value):
    value = value.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in '"\'':
        return value[1:-1]
    return value


def component_of(value):
    """The CTM component a filter value names (`pyodide-interaktiv`, `Erasmus-CTM/math-exercise`), or None."""
    parts = unquote(value).split('/')
    if len(parts) > 2 or not all(parts) or parts[-1] not in COMPONENTS:
        return None
    return parts[-1]


def quoted(text, like):
    """`text` in the quotes of the entry `like`."""
    like = like.strip()
    mark = like[0] if like and like[0] in '"\'' else ''
    return mark + text + mark


def entry_kind(value, policy, base=None):
    """(kind, name, prefixed) of one entry: package, shipped, retired, unshipped, blocked, or None."""
    text = unquote(value)
    if text == PACKAGE:
        return 'package', PACKAGE, False
    name = component_of(text)
    if name is None:
        return None, None, False
    if (name in policy.shipped or name in RETIRED) and policy.blocked(text, base):
        return 'blocked', name, '/' in text
    if name in RETIRED:
        return 'retired', name, '/' in text
    return ('shipped' if name in policy.shipped else 'unshipped'), name, '/' in text


def plan_list(values, policy, base=None):
    """What to do with each entry of one filters list.

    Returns (actions, descriptions, notes): actions[i] is None (keep), ('set', text) or ('drop', why)."""
    kinds = [entry_kind(value, policy, base) for value in values]
    actions = [None] * len(values)
    descriptions = []
    notes = [f'{unquote(values[i])} is a CTM component the package does not ship: left in the list'
             for i, kind in enumerate(kinds) if kind[0] == 'unshipped']
    notes += [f'{unquote(values[i])} is left in the list: {policy.blocked(values[i], base)}'
              for i, kind in enumerate(kinds) if kind[0] == 'blocked']
    if policy.collapse:
        ours = [i for i, kind in enumerate(kinds) if kind[0] in ('package', 'shipped', 'retired')]
        if not ours or (len(ours) == 1 and kinds[ours[0]][0] == 'package'):
            return actions, descriptions, notes
        actions[ours[0]] = ('set', PACKAGE)
        for i in ours[1:]:
            actions[i] = ('drop', 'ctm-assessment is listed')
        descriptions.append(', '.join(unquote(values[i]) for i in ours) + ' -> ' + PACKAGE)
        return actions, descriptions, notes
    # Repair only: what Quarto cannot find (retired names), and the prefixes that rely on its find-by-name.
    has_libs = any((kind[0] == 'package') or (kind[0] == 'shipped' and kind[1] == 'ctm-libs') for kind in kinds)
    seen, replaced = set(), False
    for i, (kind, name, prefixed) in enumerate(kinds):
        original = unquote(values[i])
        if kind in ('package', 'shipped'):
            if not prefixed:
                seen.add(name)
            elif name in seen:
                actions[i] = ('drop', name + ' is listed')
                descriptions.append(f'{original} (dropped: {name} is listed)')
            else:
                actions[i] = ('set', name)
                seen.add(name)
                descriptions.append(f'{original} -> {name}')
        elif kind == 'retired':
            target = RETIRED[name]
            if has_libs or replaced:
                actions[i] = ('drop', target + ' is listed')
                descriptions.append(f'{original} (dropped: {target} is listed)')
            else:
                actions[i] = ('set', target)
                replaced = True
                seen.add(target)
                descriptions.append(f'{original} -> {target}')
    return actions, descriptions, notes


def check_plain(value):
    """Unsure if the entry is an explicit path into an old folder."""
    if EXPLICIT_RE.search(unquote(value)):
        raise Unsure('an explicit path into an old folder: ' + unquote(value)[:80])


def split_flow(inner):
    """The entries of a one-line flow sequence as (start, end) spans in `inner`; Unsure if not plain."""
    spans, start, quote = [], 0, None
    for i in range(len(inner) + 1):
        char = inner[i] if i < len(inner) else ','
        if quote:
            if char == quote:
                quote = None
        elif char in '"\'':
            if inner[start:i].strip():
                raise Unsure('a quote inside an entry')
            quote = char
        elif char in '[]{}&*!|>#':
            raise Unsure('flow style with nested structure')
        elif char == ',':
            text = inner[start:i]
            lead = len(text) - len(text.lstrip()) if text.strip() else 0
            spans.append((start + lead, start + lead + len(text.strip())))
            start = i + 1
    if quote:
        raise Unsure('an unterminated quote')
    if len(spans) > 1 and spans[-1][0] == spans[-1][1]:
        spans.pop()  # a trailing comma
    if not spans or any(a == b for a, b in spans):
        raise Unsure('an empty entry')
    return spans


def flow_close(content, open_at):
    quote = None
    for i in range(open_at + 1, len(content)):
        char = content[i]
        if quote:
            if char == quote:
                quote = None
        elif char in '"\'':
            quote = char
        elif char == ']':
            return i
    return None


def rewrite_flow(line, key, policy, base=None):
    """`filters: [a, b]` on one line: (new line, descriptions, notes); the line itself when nothing changes."""
    content = line.rstrip('\r\n')
    eol = line[len(content):]
    rest = content[key.start('rest'):]
    open_at = key.start('rest') + len(rest) - len(rest.lstrip())
    if re.search(r'[\[{]', content[open_at + 1:]):
        raise Unsure('flow style with nested structure')
    close = flow_close(content, open_at)
    if close is None:
        raise Unsure('a flow list over several lines')
    after = content[close + 1:].strip()
    if after and not after.startswith('#'):
        raise Unsure('text after the flow list')
    inner = content[open_at + 1:close]
    spans = split_flow(inner)
    values = [inner[a:b] for a, b in spans]
    for value in values:
        check_plain(value)
    actions, descriptions, notes = plan_list(values, policy, base)
    if not any(actions):
        return line, [], notes
    rendered = []
    for value, action in zip(values, actions):
        if action is None:
            rendered.append(value)
        elif action[0] == 'set':
            rendered.append(quoted(action[1], value))
    separator = inner[spans[0][1]:spans[1][0]] if len(spans) > 1 else ', '
    # What follows the last entry (a space, or a trailing comma and its space) stays as it was.
    new_inner = inner[:spans[0][0]] + separator.join(rendered) + inner[spans[-1][1]:]
    return content[:open_at + 1] + new_inner + content[close:] + eol, descriptions, notes


def block_items(lines, key_index, key_indent):
    """The entries of the block list under `filters:` at lines[key_index], and the index after the last."""
    items, item_indent, end = [], None, key_index + 1
    for i in range(key_index + 1, len(lines)):
        content = lines[i].rstrip('\r\n')
        if not content.strip() or content.lstrip().startswith('#'):
            continue
        indent = len(content) - len(content.lstrip(' \t'))
        match = ITEM_RE.match(content)
        if match and indent >= key_indent and (item_indent is None or indent == item_indent):
            item_indent = indent
            items.append({'start': i, 'end': i + 1, 'content': content, 'match': match, 'multi': False})
        elif items and indent > item_indent:
            items[-1].update(end=i + 1, multi=True)  # a continuation of the previous entry
        else:
            break
        end = i + 1
    return items, end


def rewrite_block(lines, key_index, key, policy, base=None):
    """Edits to the block list: ({line index: new text, or None to drop the line}, descriptions, notes, end)."""
    items, end = block_items(lines, key_index, len(key.group('indent')))
    scalars = []
    for item in items:
        body = item['match'].group('body')
        simple = None if item['multi'] else SCALAR_RE.match(body)
        # `key: value` is a mapping entry (`path:`, `at:`), never a plain filter name.
        if simple and not simple.group('value')[0] in '"\'' and re.search(r':(\s|$)', simple.group('value')):
            simple = None
        if simple:
            check_plain(simple.group('value'))
            scalars.append((item, simple))
        elif NAME_RE.search('\n'.join(lines[item['start']:item['end']])):
            raise Unsure('a filter entry that is not a plain name: ' + body.strip()[:60])
    values = [simple.group('value') for _, simple in scalars]
    actions, descriptions, notes = plan_list(values, policy, base)
    edits = {}
    for (item, simple), action in zip(scalars, actions):
        if action is None:
            continue
        line = lines[item['start']]
        content = item['content']
        if action[0] == 'set':
            value = simple.group('value')
            at = item['match'].start('body') + simple.start('value')
            edits[item['start']] = content[:at] + quoted(action[1], value) + content[at + len(value):] + line[len(content):]
        else:
            comment = re.search(r'#.*$', simple.group('tail'))
            # The entry goes; its own comment stays, on a line of its own.
            edits[item['start']] = (item['match'].group('indent') + comment.group(0) + line[len(content):]) if comment else None
    return edits, descriptions, notes, end


def rewrite_text(text, front_matter, base=None, policy=None):
    """Rewrite the CTM filter entries of one file's text.

    Returns (new text, changes, unsure): changes are the entries rewritten, one
    list of descriptions per filters list; unsure the reasons a list was left
    alone. `base` is the folder of the file, for `!include` paths."""
    policy = policy or Policy()
    lines = re.findall(r'[^\n]*\n|[^\n]+', text)
    first, last = 0, len(lines)
    if front_matter:
        if not lines or lines[0].rstrip('\r\n').lstrip('﻿').rstrip() != '---':
            return text, [], []
        closing = [i for i in range(1, len(lines)) if lines[i].rstrip('\r\n').rstrip() in ('---', '...')]
        if not closing:
            return text, [], []
        first, last = 1, closing[0]
    edits, changes, unsure = {}, [], []
    scalar_indent = None  # inside a block scalar (`key: |`): not YAML keys
    i = first
    while i < last:
        content = lines[i].rstrip('\r\n')
        if scalar_indent is not None:
            if not content.strip() or len(content) - len(content.lstrip(' \t')) > scalar_indent:
                i += 1
                continue
            scalar_indent = None
        opener = BLOCK_SCALAR_RE.match(content)
        if opener:
            scalar_indent = len(opener.group('indent'))
            i += 1
            continue
        quoted_key = QUOTED_KEY_RE.match(content)
        if quoted_key:
            # `"filters":` is the same key to YAML; this script edits only the plain spelling.
            indent = len(quoted_key.group('indent'))
            end = i + 1
            while end < last:
                follow = lines[end].rstrip('\r\n')
                if follow.strip() and not follow.lstrip().startswith('#') and \
                        len(follow) - len(follow.lstrip(' \t')) <= indent and not ITEM_RE.match(follow):
                    break
                end += 1
            if NAME_RE.search(''.join(lines[i:end])):
                unsure.append('a quoted "filters" key names CTM components: edit it by hand')
            i = end
            continue
        key = KEY_RE.match(content)
        if not key:
            i += 1
            continue
        rest = key.group('rest').strip()
        try:
            if not rest or rest.startswith('#'):
                found, descriptions, notes, end = rewrite_block(lines, i, key, policy, base)
                edits.update(found)
                if descriptions:
                    changes.append(descriptions)
                unsure.extend(notes)
                i = max(end, i + 1)
                continue
            if rest.startswith('['):
                try:
                    new_line, descriptions, notes = rewrite_flow(lines[i], key, policy, base)
                except Unsure:
                    closing_line = next((j for j in range(i, last) if ']' in lines[j]), i)
                    if NAME_RE.search(''.join(lines[i:closing_line + 1])):
                        raise
                    descriptions, notes, new_line = [], [], lines[i]
                if descriptions:
                    edits[i] = new_line
                    changes.append(descriptions)
                unsure.extend(notes)
            elif rest.startswith(('*', '&')) and NAME_RE.search(text):
                raise Unsure('filters written with a YAML anchor or alias')
            elif rest.startswith('!'):
                path = rest.split()[-1].strip('"\'')
                target = (Path(base) / path) if base is not None else None
                if target is not None and target.is_file() and NAME_RE.search(target.read_text(encoding='utf-8', errors='replace')):
                    raise Unsure(f'the filters list is read from {path}')
            elif NAME_RE.search(rest):
                raise Unsure('filters written in a form this script does not edit')
        except Unsure as reason:
            unsure.append(str(reason))
        i += 1
    if not edits:
        return text, changes, unsure
    out = []
    for index, line in enumerate(lines):
        if index not in edits:
            out.append(line)
        elif edits[index] is not None:
            out.append(edits[index])
        elif index == len(lines) - 1 and not line.endswith('\n') and out:
            out[-1] = out[-1].rstrip('\r\n')  # the dropped line was the last, without a newline
    return ''.join(out), changes, unsure


def other_blocks(text):
    """YAML blocks of a page that are not its front matter, and what is wrong with them.

    Returns reasons for the blocks that name CTM filters: a block after a blank line or a
    comment (Quarto may read it as front matter) or further down the page."""
    lines = re.findall(r'[^\n]*\n|[^\n]+', text)
    reasons, fenced, i = [], False, 0
    starts_at_top = bool(lines) and lines[0].rstrip('\r\n').lstrip('﻿').rstrip() == '---'
    seen_text = False
    while i < len(lines):
        content = lines[i].rstrip('\r\n')
        if FENCE_RE.match(content):
            fenced = not fenced
        elif not fenced and content.rstrip() == '---' and not (starts_at_top and i == 0):
            close = next((j for j in range(i + 1, len(lines)) if lines[j].rstrip('\r\n').rstrip() in ('---', '...')), None)
            if close is not None and any(KEY_RE.match(lines[j].rstrip('\r\n')) for j in range(i + 1, close)):
                block = ''.join(lines[i + 1:close])
                _, changes, unsure = rewrite_text(block, False, policy=Policy())
                if changes or unsure:
                    where = ('front matter after a blank line or a comment' if not seen_text and not starts_at_top
                             else 'a second YAML block (line %d)' % (i + 1))
                    reasons.append(where + ' names old filters')
                i = close
        elif content.strip() and not content.lstrip().startswith('<!--') and not (starts_at_top and not seen_text and i < 1):
            seen_text = True
        i += 1
    return reasons


def metadata_file_refs(text):
    """The paths named by `metadata-files:` (flow or block list) in a YAML text."""
    refs = []
    lines = re.findall(r'[^\n]*\n|[^\n]+', text)
    for i, line in enumerate(lines):
        match = re.match(r'^[ \t]*metadata-files[ \t]*:(?P<rest>.*)$', line.rstrip('\r\n'))
        if not match:
            continue
        rest = match.group('rest').strip()
        if rest.startswith('['):
            refs.extend(unquote(part) for part in rest.strip('[]').split('#')[0].split(',') if part.strip())
        elif rest and not rest.startswith('#'):
            refs.append(unquote(rest.split('#')[0]))
        else:
            for follow in lines[i + 1:]:
                item = ITEM_RE.match(follow.rstrip('\r\n'))
                if item:
                    refs.append(unquote(item.group('body').split(' #')[0]))
                elif follow.strip() and not follow.lstrip().startswith('#'):
                    break
    return refs


# ---------------------------------------------------------------------------
# The project
# ---------------------------------------------------------------------------

def package_record(extensions):
    """(folder names, set of manifest hashes) the package installs, from its record; ValueError when unusable."""
    record = extensions / PACKAGE / 'resolved-repos.json'
    try:
        data = json.loads(record.read_text(encoding='utf-8'))
        names = {folder for spec in data['repositories'].values() for folder in spec['extensions']}
        hashes = {files['_extension.yml'] for files in data.get('extension_sha256', {}).values() if '_extension.yml' in files}
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        raise ValueError(f'{record} is missing or unreadable ({error}); install the package again.')
    names.add(PACKAGE)
    return names, hashes


def is_extension(folder):
    return (folder / '_extension.yml').is_file() or (folder / '_extension.yaml').is_file()


def is_ctm_extension(folder, hashes):
    """The folder's manifest is one the package ships, or names CTM as its author or title."""
    manifest = folder / '_extension.yml'
    try:
        data = manifest.read_bytes()
    except OSError:
        return False
    if hashlib.sha256(data).hexdigest() in hashes:
        return True
    head = '\n'.join(line for line in data.decode('utf-8', 'replace').splitlines() if re.match(r'^(title|author)\s*:', line))
    return bool(re.search(r'\bCTM\b', head))


def inside(path, root):
    try:
        path.resolve().relative_to(root.resolve())
        return True
    except (ValueError, OSError):
        return False


class Found:
    """Old installs: `moves` (folders to move), `left` (reported, left in place, not a problem),
    `open` (reported, a CTM install that stays: counts for --check)."""

    def __init__(self):
        self.moves, self.left, self.open = [], [], []


def old_installs(root, extensions, names, hashes):
    found = Found()

    def consider(folder, name):
        if folder.is_symlink():
            found.left.append((folder, 'a symbolic link: left in place'))
        elif not folder.is_dir():
            return
        elif not inside(folder, root):
            found.left.append((folder, 'resolves outside the project: left in place'))
        elif name in COMPONENTS and name not in RETIRED and name not in names:
            found.open.append((folder, f'{name} is not shipped by the package: left in place'))
        elif not is_ctm_extension(folder, hashes):
            found.left.append((folder, 'not a CTM extension (its _extension.yml names no CTM title or author): left in place'))
        else:
            found.moves.append(folder)

    for entry in sorted(extensions.iterdir(), key=lambda p: p.name):
        if entry.name == BACKUP:
            continue
        if entry.name in names:
            nested = entry / 'jsxgraph'
            if entry.name == 'jsxgraph' and not entry.is_symlink() and is_extension(entry) and (nested.is_symlink() or nested.is_dir()):
                if nested.is_symlink() or not inside(nested, root):
                    found.left.append((nested, 'a symbolic link or outside the project: left in place'))
                elif is_extension(nested):
                    found.moves.append(nested)
                else:
                    found.left.append((nested, 'not an extension: left in place'))
            continue
        if entry.name == 'ai-feedback':
            consider(entry, 'ai-feedback')
        elif entry.is_symlink():
            if entry.is_dir() and any(child.name in COMPONENTS for child in entry.iterdir()):
                found.left.append((entry, 'a symbolic link to a folder with CTM components: left in place'))
        elif entry.is_dir() and not is_extension(entry):
            for child in sorted(entry.iterdir(), key=lambda p: p.name):
                if child.name in COMPONENTS and (child.is_symlink() or child.is_dir()):
                    consider(child, child.name)
    return found


def nested_installs(root):
    """CTM components in `_extensions` folders below the project root (reported, never moved)."""
    found = []
    for folder, directories, _ in os.walk(root):
        here = Path(folder)
        directories[:] = sorted(d for d in directories if not d.startswith('.') and d not in SKIP_DIRS)
        if 'node_modules' in here.parts:
            continue
        if 'node_modules' in directories:
            directories.remove('node_modules')
        if '_extensions' in directories:
            directories.remove('_extensions')
            if here == root:
                continue
            nested = here / '_extensions'
            for entry in sorted(nested.iterdir(), key=lambda p: p.name):
                if entry.name in COMPONENTS and entry.is_dir():
                    found.append(entry)
                elif entry.is_dir() and not is_extension(entry):
                    found.extend(child for child in sorted(entry.iterdir(), key=lambda p: p.name)
                                 if child.name in COMPONENTS and child.is_dir())
    return found


def project_files(root):
    """(path, is_page) for the files whose filters are edited; is_page None: a notebook."""
    found = []
    for folder, directories, files in os.walk(root):
        directories[:] = sorted(d for d in directories if not d.startswith(('.', '_')) and d not in SKIP_DIRS)
        here = Path(folder)
        for name in sorted(files):
            lower = name.lower()
            if lower in ('_metadata.yml', '_metadata.yaml') or (here == root and re.match(r'^_quarto(-[^/]+)?\.ya?ml$', lower)):
                found.append((here / name, False))
            elif Path(lower).suffix in PAGE_SUFFIXES:
                found.append((here / name, True))
            elif lower.endswith('.ipynb'):
                found.append((here / name, None))
    return found


def scan_filters(root, policy):
    """Look at every file that can hold filters.

    Returns (rewrites, reports): rewrites are (path, new bytes, changes); reports are
    (path, reason) for what must be edited by hand."""
    rewrites, reports = [], []
    walked = {path.resolve() for path, is_page in project_files(root) if is_page is False}
    for path, is_page in project_files(root):
        try:
            raw = path.read_bytes()
        except OSError as error:
            reports.append((path, f'unreadable ({error})'))
            continue
        if b'filters' not in raw and b'metadata-files' not in raw:
            continue
        mentions = NAME_RE.search(raw.decode('latin-1')) or b'!include' in raw or b'metadata-files' in raw
        if not mentions:
            continue
        if is_page is None:
            if re.search(rb'"?filters"?\s*:', raw) and NAME_RE.search(raw.decode('latin-1')):
                reports.append((path, 'a notebook: edit its front matter by hand'))
            continue
        try:
            text = raw.decode('utf-8')
        except UnicodeDecodeError:
            if NAME_RE.search(raw.decode('latin-1')):
                reports.append((path, 'not UTF-8'))
            continue
        if path.is_symlink() or not inside(path, root):
            if NAME_RE.search(text):
                reports.append((path, 'a symbolic link or outside the project: left alone'))
            continue
        new_text, changes, unsure = rewrite_text(text, is_page, path.parent, policy)
        reports.extend((path, reason) for reason in unsure)
        if is_page:
            reports.extend((path, reason) for reason in other_blocks(text))
        for ref in metadata_file_refs(text):
            for candidate in (path.parent / ref, root / ref):
                if candidate.is_file() and candidate.resolve() not in walked:
                    try:
                        _, ref_changes, ref_unsure = rewrite_text(candidate.read_text(encoding='utf-8'), False, candidate.parent, policy)
                    except (OSError, UnicodeDecodeError):
                        break
                    if ref_changes or ref_unsure:
                        reports.append((path, f'metadata-files: {ref} names old filters: edit it by hand'))
                    break
        if new_text != text:
            rewrites.append((path, new_text.encode('utf-8'), changes))
    return rewrites, reports


def show(path, root):
    try:
        return Path(path).relative_to(root).as_posix()
    except ValueError:
        return str(path)


def plural(count, one, many):
    return f'{count} {one if count == 1 else many}'


def sha(data):
    return hashlib.sha256(data).hexdigest()


def python_name():
    return 'py' if os.name == 'nt' else 'python3'


def undo_command(stamp=None):
    return f'{python_name()} _extensions/{PACKAGE}/migrate-project.py --undo' + (f' {stamp}' if stamp else '')


# ---------------------------------------------------------------------------
# The backup record, and undo
# ---------------------------------------------------------------------------

def item_status(entry):
    if entry.get('undone'):
        return 'restored'
    if entry.get('done'):
        return 'done'
    return 'started, not finished' if entry.get('started') else 'not yet'


def save_record(backup, record):
    """Write manifest.json and README.txt of a backup (before the first move, and after each step)."""
    backup.mkdir(parents=True, exist_ok=True)
    (backup / 'manifest.json').write_text(json.dumps(record, indent=2) + '\n', encoding='utf-8')
    lines = [f'CTM Assessment migration {record["stamp"]} ({record["state"]}).',
             'Made by _extensions/ctm-assessment/migrate-project.py. Nothing was deleted.', '',
             'The folders below were moved into files/ here from the project, and the files below were',
             'copied into files/ before their filters were rewritten.']
    if record['state'] == 'undone':
        lines.append('This backup was undone: the folders went back and the files were restored.')
    else:
        lines += ['To undo, in the project folder:', f'    {undo_command(record["stamp"])}']
    lines.append('')
    lines += [f'moved ({item_status(m)}): {m["path"]}' for m in record['moved']]
    lines += [f'rewritten ({item_status(r)}): {r["path"]}' for r in record['rewritten']]
    (backup / 'README.txt').write_text('\n'.join(lines) + '\n', encoding='utf-8')


def safe_relative(text):
    """A relative path that stays below its folder, under POSIX and under Windows rules."""
    if not isinstance(text, str) or not text:
        return False
    for kind in (PurePosixPath, PureWindowsPath):
        path = kind(text)
        if path.anchor or not path.parts or '..' in path.parts:
            return False
    return True


def read_record(backup):
    """(record, None), or (None, why the backup's manifest.json cannot be used)."""
    try:
        record = json.loads((backup / 'manifest.json').read_text(encoding='utf-8'))
        if not isinstance(record, dict) or not isinstance(record.get('state'), str) or not isinstance(record.get('stamp'), str):
            raise ValueError('no state or stamp')
        for entry in record['moved']:
            if not isinstance(entry, dict) or not safe_relative(entry['path']):
                raise ValueError('a moved entry has no usable path')
        for entry in record['rewritten']:
            if not isinstance(entry, dict) or not safe_relative(entry['path']):
                raise ValueError('a rewritten entry has no usable path')
            for field in ('original_sha256', 'new_sha256'):
                if not isinstance(entry[field], str) or not re.fullmatch(r'[0-9a-f]{64}', entry[field]):
                    raise ValueError(f'a rewritten entry has no usable {field}')
        return record, None
    except (OSError, ValueError, KeyError, TypeError) as error:
        what = f'missing {error}' if isinstance(error, KeyError) else str(error)
        return None, what


def undo(root, stamp, dry):
    base = root / BACKUP
    named = bool(stamp) and stamp != 'newest'
    if named:
        candidates = [base / stamp] if safe_relative(stamp) and (base / stamp).is_dir() else []
    else:
        candidates = sorted((p for p in base.iterdir() if p.is_dir()), key=lambda p: p.name, reverse=True) if base.is_dir() else []
    for backup in candidates:
        record, error = read_record(backup)
        if error:
            print(f'The record of {BACKUP}/{backup.name} is unusable ({error}); nothing was changed.', file=sys.stderr)
            return 1
        if record['state'] != 'undone':
            break
        if named:
            print(f'{BACKUP}/{backup.name} is already undone.')
            return 0
    else:
        print('Nothing to undo: ' + (f'no backup {stamp} in {BACKUP}/.' if named else f'no backup that is still in effect in {BACKUP}/.'))
        return 1 if named else 0
    problems, moves_back, restores, settled = [], [], [], []
    for entry in record['moved']:
        if entry.get('undone'):
            continue
        rel = entry['path']
        source, target = backup / 'files' / rel, root / rel
        if not inside(target, root) or not inside(source, backup):
            problems.append(f'{rel}: resolves outside the project or the backup (a symbolic link?)')
        elif os.path.lexists(source) and os.path.lexists(target):
            problems.append(f'{rel}: exists in the project already (move it away first)')
        elif os.path.lexists(source):
            moves_back.append(entry)
        elif os.path.lexists(target):
            settled.append(entry)  # never moved, or already back
        else:
            problems.append(f'{rel}: missing in the backup and in the project')
    for entry in record['rewritten']:
        if entry.get('undone'):
            continue
        rel = entry['path']
        source, target = backup / 'files' / rel, root / rel
        if not inside(target, root) or not inside(source, backup):
            problems.append(f'{rel}: resolves outside the project or the backup (a symbolic link?)')
        elif target.is_symlink() or not target.is_file():
            problems.append(f'{rel}: missing in the project, so there is nothing to restore it over. To continue, copy the saved '
                            f'original from {BACKUP}/{backup.name}/files/{rel} back to {rel} (create its folder first if that is gone), '
                            f'then run {undo_command(backup.name)} again')
        else:
            current = sha(target.read_bytes())
            if current == entry['original_sha256']:
                settled.append(entry)  # never written, or already restored
            elif current != entry['new_sha256']:
                problems.append(f'{rel}: changed since the migration; not overwritten')
            elif not source.is_file() or sha(source.read_bytes()) != entry['original_sha256']:
                problems.append(f'{rel}: the saved original is missing or changed')
            else:
                restores.append(entry)
    if problems:
        print(f'Cannot undo {BACKUP}/{backup.name}; nothing was changed:\n  ' + '\n  '.join(problems), file=sys.stderr)
        return 1
    names = [e['path'] for e in moves_back + restores]
    if dry:
        print(f'Dry run, nothing changed. Would undo {BACKUP}/{backup.name}: move back {plural(len(moves_back), "folder", "folders")}'
              f' and restore {plural(len(restores), "file", "files")}.')
        for rel in names:
            print('  ' + rel)
        return 0
    record['state'] = 'undo in progress'
    try:
        for entry in moves_back:
            target = root / entry['path']
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(backup / 'files' / entry['path']), str(target))
            entry['undone'] = True
            save_record(backup, record)
        for entry in restores:
            write_atomic(root / entry['path'], (backup / 'files' / entry['path']).read_bytes(), root)
            entry['undone'] = True
            save_record(backup, record)
    except OSError as error:
        print(f'Undo stopped: {error}. What was restored so far is recorded; fix that and run --undo again.', file=sys.stderr)
        return 1
    for entry in settled:
        entry['undone'] = True
    # Drop what the undo emptied inside the backup; the restored files' copies stay as a record.
    for entry in moves_back:
        parent = (backup / 'files' / entry['path']).parent
        while parent != backup / 'files' and parent.is_dir() and not any(parent.iterdir()):
            parent.rmdir()
            parent = parent.parent
    record['state'] = 'undone'
    save_record(backup, record)
    print(f'Undone {BACKUP}/{backup.name}: moved back {plural(len(moves_back), "folder", "folders")},'
          f' restored {plural(len(restores), "file", "files")}.')
    for rel in names:
        print('  ' + rel)
    return 0


def write_atomic(path, data, root):
    """Replace a file's bytes without ever leaving it half written (or a temporary file behind).

    The target is checked first (a regular file, not a link, inside the project `root`), so no
    temporary file is ever created outside the project. The temporary file is created new
    (O_CREAT|O_EXCL, a name no other file has) in the file's own folder, so an existing file or link
    of any name is never written to. Just before the rename the target is checked again."""
    def check():
        if path.is_symlink() or not path.is_file() or not inside(path, root):
            raise OSError(f'{path.name}: not a regular file inside the project (a symbolic link?); not replaced')
    check()
    descriptor, name = tempfile.mkstemp(prefix=path.name + '.', suffix='.ctm-migrate.tmp', dir=str(path.parent))
    temporary = Path(name)
    try:
        with os.fdopen(descriptor, 'wb') as out:
            out.write(data)
        try:
            shutil.copymode(path, temporary)
        except OSError:
            pass
        check()
        os.replace(temporary, path)
    except BaseException:
        try:
            temporary.unlink()
        except OSError:
            pass
        raise


# ---------------------------------------------------------------------------
# The command
# ---------------------------------------------------------------------------

def default_project():
    here = Path(__file__).resolve()
    if len(here.parents) > 2 and here.parents[1].name == '_extensions':
        return here.parents[2]
    return Path.cwd()


def main(argv=None):
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, 'reconfigure'):
            stream.reconfigure(errors='replace')
    parser = argparse.ArgumentParser(description='Move the separately added CTM components of a project aside, for CTM Assessment.')
    parser.add_argument('--project', help='the Quarto project folder (default: the project that holds this script)')
    parser.add_argument('--filters', action='store_true', help='also replace every old component name in `filters:` by one ctm-assessment')
    parser.add_argument('--dry-run', action='store_true', help='report what would change; change nothing')
    parser.add_argument('--check', action='store_true', help='change nothing; exit 1 while old installs or filter entries remain')
    parser.add_argument('--undo', nargs='?', const='newest', metavar='STAMP', help='bring the newest (or the named) backup back')
    args = parser.parse_args(argv)
    root = Path(args.project).resolve() if args.project else default_project().resolve()
    extensions = root / '_extensions'
    if args.undo is not None:
        # The way back needs the backup only, not the package.
        if args.check or args.filters:
            parser.error('--undo cannot be combined with --check or --filters')
        return undo(root, args.undo, args.dry_run)
    if not (extensions / PACKAGE).is_dir():
        print(f'The CTM Assessment package is not installed in {root}: _extensions/{PACKAGE} is missing.\n'
              f'Install it first, then run this script again:\n\n    {INSTALL}', file=sys.stderr)
        return 2
    if extensions.is_symlink() or not inside(extensions, root):
        print(f'{extensions} is a symbolic link or resolves outside the project: nothing was changed.', file=sys.stderr)
        return 2
    try:
        names, hashes = package_record(extensions)
    except ValueError as error:
        print(error, file=sys.stderr)
        return 2
    found = old_installs(root, extensions, names, hashes)
    moves = found.moves
    policy = Policy(collapse=args.filters, shipped=names & set(COMPONENTS), root=root,
                    moving={folder.relative_to(root).as_posix() for folder in moves})
    rewrites, hand = scan_filters(root, policy)
    nested = nested_installs(root)
    manual = len(found.open) + len(nested) + len(hand)
    pending = len(moves) + len(rewrites) + manual

    def report_left():
        for folder, reason in found.left:
            print(f'Left in place: {show(folder, root)} ({reason})')
        for folder, reason in found.open:
            print(f'Needs your attention: {show(folder, root)} ({reason})')
        for folder in nested:
            print(f'Needs your attention: {show(folder, root)} (a CTM install in a nested _extensions folder; remove it by hand)')
        for path, reason in hand:
            print(f'Needs your attention, edit by hand: {show(path, root)} ({reason})')

    if args.check:
        for folder in moves:
            print('old install: ' + show(folder, root))
        for path, _, changes in rewrites:
            print('old filter entries: ' + show(path, root))
        report_left()
        if pending:
            print(f'{plural(pending, "old CTM entry remains", "old CTM entries remain")}.')
            if moves or rewrites:
                print(f'Run: {python_name()} _extensions/{PACKAGE}/migrate-project.py' + (' --filters' if args.filters else ''))
            if manual:
                print('The items marked "Needs your attention" are not changed by this script: move or edit them by hand.')
            return 1
        print('No old CTM installs found.')
        return 0

    dry = args.dry_run
    # Exit status 3: the safe work is done (or, with --dry-run, would be), but something needs your hands.
    leftover = 0 if dry else (3 if manual else 0)
    note = f'\n{plural(manual, "item needs", "items need")} your attention (named above); this script does not change {"it" if manual == 1 else "them"}: exit status 3.'
    if not moves and not rewrites:
        print('Nothing to do.' if not (found.left or found.open or nested or hand) else 'Nothing to move or rewrite.')
        report_left()
        if leftover:
            print(note.lstrip('\n'))
        return leftover
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    backup, number = root / BACKUP / stamp, 1
    while backup.exists():
        number += 1
        backup = root / BACKUP / f'{stamp}-{number}'
    where = f'{BACKUP}/{backup.name}'
    record = {'stamp': backup.name, 'project': str(root), 'state': 'in progress',
              'moved': [{'path': folder.relative_to(root).as_posix(), 'started': False, 'done': False} for folder in moves],
              'rewritten': [{'path': path.relative_to(root).as_posix(), 'original_sha256': sha(path.read_bytes()),
                             'new_sha256': sha(data), 'started': False, 'done': False} for path, data, _ in rewrites]}
    if not dry:
        try:
            save_record(backup, record)
            for path, _, _ in rewrites:
                target = backup / 'files' / path.relative_to(root)
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(path, target)
            for folder, entry in zip(moves, record['moved']):
                target = backup / 'files' / folder.relative_to(root)
                target.parent.mkdir(parents=True, exist_ok=True)
                entry['started'] = True
                save_record(backup, record)  # before the move: an interrupt must not lose the folder
                shutil.move(str(folder), str(target))
                entry['done'] = True
                save_record(backup, record)
                owner = folder.parent
                if owner != extensions and not owner.is_symlink() and owner.name not in names and owner.is_dir() \
                        and inside(owner, root) and not any(owner.iterdir()):
                    owner.rmdir()  # the owner folder is empty now
            for (path, data, _), entry in zip(rewrites, record['rewritten']):
                entry['started'] = True
                save_record(backup, record)
                write_atomic(path, data, root)
                entry['done'] = True
                save_record(backup, record)
            record['state'] = 'done'
            save_record(backup, record)
        except (OSError, shutil.Error) as error:
            record['state'] = 'stopped by an error'
            try:
                save_record(backup, record)
            except OSError:
                pass
            print(f'\nStopped by an error: {error}', file=sys.stderr)
            print(f'Moved so far: ' + (', '.join(m['path'] for m in record['moved'] if m['done']) or 'nothing')
                  + '\nRewritten so far: ' + (', '.join(r['path'] for r in record['rewritten'] if r['done']) or 'nothing'), file=sys.stderr)
            print(f'The backup is {where}/. To bring everything back: {undo_command()}', file=sys.stderr)
            return 1
        except BaseException:
            # Ctrl-C and the like: keep the record true, say how to go back, and let the interrupt through.
            record['state'] = 'interrupted'
            try:
                save_record(backup, record)
            except OSError:
                pass
            print(f'\nInterrupted. The backup is {where}/. To bring everything back: {undo_command()}', file=sys.stderr)
            raise
    if moves:
        print(('Dry run, nothing changed. Would move ' if dry else 'Moved ') + plural(len(moves), 'old install', 'old installs')
              + f' into {where}/files/:')
        for folder in moves:
            print('  ' + show(folder, root))
    elif dry:
        print('Dry run, nothing changed.')
    if rewrites:
        print(('Would rewrite' if dry else 'Rewrote') + f' filters in {plural(len(rewrites), "file", "files")}:')
        for path, _, changes in rewrites:
            print(f'  {show(path, root)}: ' + '; '.join('; '.join(group) for group in changes))
    report_left()
    if dry:
        print('\nRun again without --dry-run to make the changes.')
    else:
        print(f'\nNothing was deleted. To undo: {undo_command()} (the newest backup is {where}/).'
              f'\nYou may want to add {BACKUP}/ to .gitignore.')
        print('If this project commits _extensions/ to Git, commit the removal of the old folders and the new package folders'
              ' (git add -A _extensions).')
    if not args.filters and not dry:
        print('Pages that list a plain name such as math-exercise or pyodide-interaktiv keep working: the package installs each under its plain name.'
              ' --filters replaces them by one ctm-assessment.')
    if leftover:
        print(note)
    return leftover


if __name__ == '__main__':
    sys.exit(main())

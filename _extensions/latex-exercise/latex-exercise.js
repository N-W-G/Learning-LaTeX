/*
 * latex-exercise.js – LaTeX-Aufgaben: Editor links, Ausgabe rechts.
 *
 *  - Live-Vorschau beim Tippen mit LaTeX.js (LaTeX -> HTML, schnell, aber nur ein Teil von LaTeX)
 *  - "Compile PDF": echtes pdfLaTeX (TeX Live 2026) per WebAssembly mit Siglum (packages.siglum.org)
 *  - Prüfungen (## CHECKS ##) gegen Quelltext, Vorschau und PDF-Übersetzung
 *  - Ergebnis als Event `ctm:result` -> Fortschritt/XP über lernpfad.js
 *  - window.lpLatexSelfTest(): prüft alle Musterlösungen der Seite (für CI, tools/check_solutions.mjs)
 */
(function () {
  'use strict';

  const LATEXJS_VERSION = '0.13.2';
  const LATEXJS_BASE = `https://cdn.jsdelivr.net/npm/latex.js@${LATEXJS_VERSION}/dist/`;
  const SIGLUM_VERSION = '0.2.2';
  const SIGLUM_MODULE = `https://esm.sh/@siglum/engine@${SIGLUM_VERSION}`;
  const SIGLUM_WORKER = `https://cdn.jsdelivr.net/npm/@siglum/engine@${SIGLUM_VERSION}/src/worker.js`;
  const MONACO_BASE = 'https://cdn.jsdelivr.net/npm/monaco-editor@0.46.0/min/';
  const CODE_KEY = 'lernpfad:latex-code:';   // + label – gespeicherter Editor-Inhalt

  const T = {
    check: 'Check', reset: 'Reset', compile: '▶ Compile PDF', preview: 'Preview', pdf: 'PDF',
    loadingEngine: 'Loading the TeX engine… (first time only, ~20 MB)',
    compiling: 'Compiling…', compiled: ms => `Compiled with pdfLaTeX in ${(ms / 1000).toFixed(1)} s`,
    compileFailed: 'pdfLaTeX stopped with an error', pdfHint: 'Press “▶ Compile PDF” to typeset your document with real pdfLaTeX.',
    allPassed: n => `All ${n} checks passed!`, somePassed: (a, n) => `${a} of ${n} checks passed`,
    previewError: 'The live preview can’t display this yet',
    previewUnsupported: 'This command isn’t supported by the live preview – press “▶ Compile PDF” to see the real result.',
    line: n => `line ${n}`, download: '⬇ .tex', downloadPdf: '⬇ .pdf', saved: 'Saved in this browser',
    resetConfirm: 'Replace your code with the starting code?',
  };

  // ---------------------------------------------------------------- Hilfsfunktionen
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  // Kommentare entfernen (% bis Zeilenende, aber nicht \%) – auskommentierter Code zählt nicht
  const stripComments = src => src.split('\n').map(l => l.replace(/(^|[^\\])%.*$/, '$1')).join('\n');
  // NFKC: Ligaturen (ﬀ, ﬁ …) aus LaTeX.js wieder in Einzelbuchstaben zerlegen
  const norm = s => String(s).normalize('NFKC').replace(/[\u00a0\u2009\u200b\u200c\u200d\u2060]/g, ' ').replace(/\s+/g, ' ').trim();

  // Kurze Schnipsel (Body-Modus) als zugeschnittene Seite (standalone) übersetzen, damit das PDF groß
  // und lesbar ist – außer der Inhalt braucht eine echte Seite (Abschnitte, Titel, Fußnoten, Gleitobjekte …).
  const NEEDS_PAGE = /\\(section|subsection|subsubsection|paragraph|chapter|maketitle|tableofcontents|footnote|newpage|clearpage)\b|\\begin\{(table|figure|abstract|thebibliography)\}/;
  function wrap(src, mode, forPdf) {
    const cls = forPdf && !NEEDS_PAGE.test(stripComments(src))
      ? '\\documentclass[varwidth=13cm,border=14pt]{standalone}' : '\\documentclass{article}';
    let doc = mode === 'document' ? src
      : `${cls}\n${forPdf ? '\\usepackage{amsmath}\n\\usepackage{amssymb}\n' : ''}\\begin{document}\n${src}\n\\end{document}\n`;
    // Ohne lmodern fehlen der Engine einzelne Schriften (z. B. das Aufzählungszeichen) -> unsichtbar ergänzen
    if (forPdf && !/\\(usepackage|RequirePackage)(\[[^\]]*\])?\{[^}]*(lmodern|fontspec|mathptmx|times|palatino|libertine|tgpagella)/.test(doc)) {
      doc = '\\RequirePackage{lmodern}\n' + doc;
    }
    return doc;
  }
  const wrapOffset = (mode) => mode === 'document' ? 0 : 2;   // Zeilen vor dem Nutzer-Code (Live-Vorschau)

  // ---------------------------------------------------------------- LaTeX.js (Live-Vorschau)
  // Bundles mit UMD-Teilen melden sich sonst bei Monacos AMD-Lader an ("one anonymous define call") –
  // deshalb `define` während des Imports kurz ausblenden.
  async function importWithoutAMD(url) {
    const saved = window.define;
    window.define = undefined;
    try { return await import(url); } finally { window.define = saved; }
  }
  let latexjsPromise = null;
  const loadLatexJs = () => latexjsPromise || (latexjsPromise = importWithoutAMD(LATEXJS_BASE + 'latex.js'));

  async function renderLive(src, mode) {
    const L = await loadLatexJs();
    const gen = new L.HtmlGenerator({ hyphenate: false });
    const full = wrap(src, mode, false);
    try {
      L.parse(full, { generator: gen });
      const doc = gen.htmlDocument(LATEXJS_BASE);
      const style = doc.createElement('style');
      style.textContent = [
        // LaTeX.js legt eine feste Papierbreite an – in der Vorschau-Spalte stattdessen fließend
        ':root{--size:16.5px!important;--paperwidth:100%!important;--textwidth:100%!important;--marginleftwidth:0!important;--marginrightwidth:0!important}',
        'html{background:#fcfdff;font-size:16.5px!important;overflow-x:hidden}',
        'body{box-sizing:border-box!important;display:block!important;width:auto!important;max-width:none!important;margin:0!important;padding:1.1rem 1.5rem!important;overflow-x:hidden}',
        '.body,.page{display:block!important;width:auto!important;max-width:none!important;margin:0!important;padding:0!important}',
        '.margin-left,.margin-right{display:none!important}',
      ].join(' ');
      doc.head.appendChild(style);
      return { ok: true, html: '<!doctype html>' + doc.documentElement.outerHTML, text: norm(doc.body.textContent), dom: doc };
    } catch (e) {
      const loc = e && e.location && e.location.start;
      const line = loc ? Math.max(1, loc.line - wrapOffset(mode)) : null;
      const msg = String(e && e.message || e);
      return { ok: false, error: msg, line, unsupported: /unknown (environment|macro)|only allowed in preamble/.test(msg) };
    }
  }

  // ---------------------------------------------------------------- Siglum (echtes pdfLaTeX)
  let siglumPromise = null;
  function loadSiglum(onStatus) {
    if (!siglumPromise) {
      siglumPromise = (async () => {
        onStatus && onStatus(T.loadingEngine);
        const { SiglumCompiler, resolveRuntime } = await importWithoutAMD(SIGLUM_MODULE);
        // Worker muss vom selben Ursprung kommen -> Quelltext holen und als Blob starten
        const wsrc = await (await fetch(SIGLUM_WORKER)).text();
        const workerUrl = URL.createObjectURL(new Blob([wsrc], { type: 'text/javascript' }));
        const compiler = new SiglumCompiler({ ...(await resolveRuntime()), workerUrl });
        await compiler.init();
        return compiler;
      })();
      siglumPromise.catch(() => { siglumPromise = null; });
    }
    return siglumPromise;
  }
  // Übersetzungen nacheinander ausführen (eine Engine-Instanz für die ganze Seite)
  let queue = Promise.resolve();
  function compilePdf(src, mode, onStatus) {
    const job = queue.then(async () => {
      const compiler = await loadSiglum(onStatus);
      onStatus && onStatus(T.compiling);
      const t0 = performance.now();
      const doc = wrap(src, mode, true);
      const r = await compiler.compile(doc, { engine: 'pdflatex' });
      return { ok: !!r.success, pdf: r.pdf, ms: performance.now() - t0, error: r.error ? String(r.error) : '', log: r.log || '',
        cropped: /\\documentclass(\[[^\]]*\])?\{standalone\}/.test(doc) };
    });
    queue = job.catch(() => {});
    return job;
  }
  // Die aussagekräftigen Zeilen aus dem pdfLaTeX-Log
  function logExcerpt(log) {
    const lines = log.split('\n');
    const i = lines.findIndex(l => l.startsWith('!'));
    return (i >= 0 ? lines.slice(i, i + 6) : lines.slice(-8)).join('\n').trim();
  }

  // ---------------------------------------------------------------- Prüfungen
  // Zeilenformat:  typ: argument || eigene Meldung
  //   has: X        Quelltext enthält X           not: X        Quelltext enthält X nicht
  //   regex: R      Quelltext passt auf Regex R   count: X >= N Anzahl von X (>=, <=, ==)
  //   output: X     Vorschau-Text enthält X       no-output: X  Vorschau-Text enthält X nicht
  //   element: CSS [>= N]  Vorschau enthält passende HTML-Elemente (LaTeX.js: h2, ul.list li, span.bf …)
  //   compiles      echtes pdfLaTeX läuft fehlerfrei durch
  function parseCheck(line) {
    const [spec, custom] = line.split('||').map(s => s.trim());
    const m = spec.match(/^([a-z-]+)\s*(?::\s*(.*))?$/);
    return m ? { type: m[1], arg: (m[2] || '').trim(), msg: custom || '' } : { type: 'invalid', arg: spec, msg: '' };
  }
  function countOp(arg) {
    const m = arg.match(/^(.*?)\s*(>=|<=|==|=)\s*(\d+)\s*$/);
    return m ? { what: m[1], op: m[2], n: +m[3] } : { what: arg, op: '>=', n: 1 };
  }
  const cmp = (v, op, n) => op === '>=' ? v >= n : op === '<=' ? v <= n : v === n;
  const occurrences = (hay, needle) => needle ? hay.split(needle).length - 1 : 0;

  async function runChecks(checkLines, code, mode, ctx) {
    const checks = checkLines.map(parseCheck);
    const src = stripComments(code);
    const needsLive = checks.some(c => ['output', 'no-output', 'element'].includes(c.type));
    const needsPdf = checks.some(c => c.type === 'compiles');
    const live = needsLive ? await renderLive(code, mode) : null;
    const pdf = needsPdf ? await (ctx.compile ? ctx.compile() : compilePdf(code, mode)) : null;
    const results = [];
    for (const c of checks) {
      let ok = false, auto = '';
      switch (c.type) {
        case 'has': ok = src.includes(c.arg); auto = `Your code should contain ${c.arg}`; break;
        case 'not': ok = !src.includes(c.arg); auto = `Your code should not contain ${c.arg}`; break;
        case 'regex': ok = new RegExp(c.arg, 'm').test(src); auto = 'Something in your code is still missing.'; break;
        case 'count': { const { what, op, n } = countOp(c.arg); const v = occurrences(src, what); ok = cmp(v, op, n); auto = `${what} should appear ${op === '==' || op === '=' ? 'exactly' : op === '>=' ? 'at least' : 'at most'} ${n}× (found ${v}×)`; break; }
        case 'output': ok = !!(live && live.ok && live.text.includes(norm(c.arg))); auto = live && !live.ok ? `${T.previewError}: ${live.error}` : `The output should show “${c.arg}”`; break;
        case 'no-output': ok = !!(live && live.ok && !live.text.includes(norm(c.arg))); auto = live && !live.ok ? `${T.previewError}: ${live.error}` : `The output should not show “${c.arg}”`; break;
        case 'element': { const { what, op, n } = countOp(c.arg); const v = live && live.ok ? live.dom.querySelectorAll(what).length : 0; ok = !!(live && live.ok) && cmp(v, op, n); auto = live && !live.ok ? `${T.previewError}: ${live.error}` : 'The output doesn’t have the expected structure yet.'; break; }
        case 'compiles': ok = !!(pdf && pdf.ok); auto = pdf && !pdf.ok ? `pdfLaTeX error: ${pdf.error || logExcerpt(pdf.log)}` : 'The document should compile with pdfLaTeX.'; break;
        default: ok = false; auto = `Unknown check: ${c.arg}`;
      }
      results.push({ ok, msg: c.msg || auto });
    }
    return results;
  }

  // ---------------------------------------------------------------- Monaco
  let monacoPromise = null;
  function loadMonaco() {
    if (monacoPromise) return monacoPromise;
    monacoPromise = new Promise((resolve, reject) => {
      const boot = () => {
        window.require.config({ paths: { vs: MONACO_BASE + 'vs' } });
        window.require(['vs/editor/editor.main'], () => {
          // Monaco ist geladen. Das AMD-Kennzeichen entfernen, damit später geladene UMD-Bundles
          // (Siglum und seine Abhängigkeiten) sich nicht bei Monacos Lader anmelden.
          if (window.define) window.define.amd = undefined;
          defineLatex(window.monaco);
          resolve(window.monaco);
        }, reject);
      };
      if (window.monaco) return resolve(window.monaco);
      const s = document.createElement('script');
      s.src = MONACO_BASE + 'vs/loader.js';
      s.onload = boot;
      s.onerror = reject;
      document.head.appendChild(s);
    });
    return monacoPromise;
  }
  function defineLatex(monaco) {
    if (monaco.languages.getLanguages().some(l => l.id === 'latex')) return;
    monaco.languages.register({ id: 'latex' });
    monaco.languages.setMonarchTokensProvider('latex', {
      tokenizer: {
        root: [
          [/%.*$/, 'comment'],
          [/\\(begin|end)(?=\{)/, 'keyword', '@envname'],
          [/\\[a-zA-Z@]+\*?/, 'keyword'],
          [/\\./, 'keyword'],
          [/\$\$|\$|\\\[|\\\]|\\\(|\\\)/, 'string'],
          [/[{}]/, 'delimiter.bracket'],
          [/[[\]]/, 'delimiter.square'],
          [/&|~|\^|_/, 'operator'],
        ],
        envname: [[/\{[^}]*\}/, 'type', '@pop'], [/./, '', '@pop']],
      },
    });
    monaco.languages.setLanguageConfiguration('latex', {
      comments: { lineComment: '%' },
      brackets: [['{', '}'], ['[', ']']],
      autoClosingPairs: [{ open: '{', close: '}' }, { open: '[', close: ']' }, { open: '$', close: '$' }],
      surroundingPairs: [{ open: '{', close: '}' }, { open: '$', close: '$' }],
    });
    monaco.editor.defineTheme('lp-morph', {
      base: 'vs', inherit: true,
      rules: [
        { token: 'keyword', foreground: '2b5f8c', fontStyle: 'bold' },
        { token: 'type', foreground: '8a4baf' },
        { token: 'comment', foreground: '7f8a99', fontStyle: 'italic' },
        { token: 'string', foreground: 'b0661a' },
        { token: 'operator', foreground: 'c0392b' },
      ],
      colors: { 'editor.background': '#f5f8fc', 'editorLineNumber.foreground': '#9aa8bb', 'editor.lineHighlightBackground': '#eaf0f8' },
    });
  }
  async function createEditor(host, value, height, onChange) {
    host.style.height = height + 'px';
    try {
      const monaco = await loadMonaco();
      const ed = monaco.editor.create(host, {
        value, language: 'latex', theme: 'lp-morph', minimap: { enabled: false }, wordWrap: 'on',
        fontSize: 14, fontFamily: '"JetBrains Mono", Consolas, monospace', lineNumbers: 'on', tabSize: 2,
        scrollBeyondLastLine: false, automaticLayout: true, renderLineHighlight: 'line', padding: { top: 8, bottom: 8 },
      });
      ed.onDidChangeModelContent(() => onChange(ed.getValue()));
      return {
        get: () => ed.getValue(), set: v => ed.setValue(v),
        mark: (line, msg) => monaco.editor.setModelMarkers(ed.getModel(), 'lx', line ? [{ startLineNumber: line, endLineNumber: line, startColumn: 1, endColumn: 1000, message: msg, severity: monaco.MarkerSeverity.Error }] : []),
      };
    } catch (e) {
      // Fallback ohne Monaco: einfache Textarea
      const ta = document.createElement('textarea');
      ta.className = 'lx-textarea'; ta.value = value; ta.spellcheck = false;
      host.appendChild(ta);
      ta.addEventListener('input', () => onChange(ta.value));
      return { get: () => ta.value, set: v => { ta.value = v; onChange(v); }, mark: () => {} };
    }
  }

  // ---------------------------------------------------------------- Ausgabe-Bereich (Vorschau / PDF)
  function buildOutput(container, preview) {
    container.innerHTML = `
      <div class="lx-tabs">
        ${preview === 'live' ? `<button type="button" class="lx-tab lx-active" data-tab="preview">${T.preview}</button>` : ''}
        <button type="button" class="lx-tab ${preview === 'live' ? '' : 'lx-active'}" data-tab="pdf">${T.pdf}</button>
        <span class="lx-status"></span>
      </div>
      <div class="lx-pane lx-pane-preview" ${preview === 'live' ? '' : 'hidden'}><iframe class="lx-frame" title="${T.preview}"></iframe><div class="lx-preview-error" hidden></div></div>
      <div class="lx-pane lx-pane-pdf" ${preview === 'live' ? 'hidden' : ''}><div class="lx-pdf-empty">${T.pdfHint}</div><iframe class="lx-pdf" title="PDF" hidden></iframe><pre class="lx-log" hidden></pre></div>`;
    const tabs = [...container.querySelectorAll('.lx-tab')];
    const show = (tab) => {
      tabs.forEach(b => b.classList.toggle('lx-active', b.dataset.tab === tab));
      container.querySelector('.lx-pane-preview').hidden = tab !== 'preview';
      container.querySelector('.lx-pane-pdf').hidden = tab !== 'pdf';
    };
    tabs.forEach(b => b.addEventListener('click', () => show(b.dataset.tab)));
    let pdfUrl = null;
    return {
      show,
      status: (t) => { container.querySelector('.lx-status').textContent = t || ''; },
      setPreview(res) {
        const err = container.querySelector('.lx-preview-error');
        if (res.ok) {
          container.querySelector('.lx-frame').srcdoc = res.html;
          err.hidden = true;
        } else {
          // letzte gültige Vorschau stehen lassen, Fehler darunter einblenden
          err.hidden = false;
          err.innerHTML = res.unsupported
            ? `<strong>${T.previewUnsupported}</strong><br><code>${esc(res.error)}</code>`
            : `<strong>${T.previewError}${res.line ? ` (${T.line(res.line)})` : ''}:</strong> <code>${esc(res.error)}</code>`;
        }
      },
      setPdf(res) {
        const frame = container.querySelector('.lx-pdf');
        const log = container.querySelector('.lx-log');
        container.querySelector('.lx-pdf-empty').hidden = true;
        if (res.ok) {
          if (pdfUrl) URL.revokeObjectURL(pdfUrl);
          pdfUrl = URL.createObjectURL(new Blob([res.pdf], { type: 'application/pdf' }));
          // zugeschnittene Seite ganz zeigen, A4-Seiten auf Spaltenbreite
          frame.src = pdfUrl + '#toolbar=0&navpanes=0&view=' + (res.cropped ? 'Fit' : 'FitH');
          frame.hidden = false; log.hidden = true;
        } else {
          log.hidden = false;
          log.textContent = `${T.compileFailed}:\n\n${res.error}\n\n${logExcerpt(res.log)}`;
        }
        show('pdf');
      },
      pdfUrl: () => pdfUrl,
    };
  }

  // ---------------------------------------------------------------- Aufgabe
  const exercises = [];
  async function setupExercise(el) {
    const data = JSON.parse(el.querySelector('.lx-data').textContent);
    const id = el.dataset.ctmId, mode = el.dataset.mode, preview = el.dataset.preview;
    const height = +el.dataset.height || 260;
    let saved = null;
    try { saved = localStorage.getItem(CODE_KEY + id); } catch (e) { /* egal */ }
    el.insertAdjacentHTML('beforeend', `
      <div class="lx-grid">
        <div class="lx-editor"></div>
        <div class="lx-output" style="height:${height}px"></div>
      </div>
      <div class="lx-buttons">
        <button type="button" class="btn btn-primary lx-check">${T.check}</button>
        <button type="button" class="btn btn-light lx-compile">${T.compile}</button>
        <button type="button" class="btn btn-light lx-reset">${T.reset}</button>
      </div>
      <div class="lx-result" aria-live="polite"></div>`);
    const out = buildOutput(el.querySelector('.lx-output'), preview);
    const resultBox = el.querySelector('.lx-result');
    let lastPdf = null;
    const refresh = debounce(async (code) => {
      if (preview !== 'live') return;
      const res = await renderLive(code, mode);
      out.setPreview(res);
      editor.mark(res.ok ? null : res.line, res.error);
    }, 250);
    const persist = debounce((code) => { try { localStorage.setItem(CODE_KEY + id, code); } catch (e) { /* egal */ } }, 400);
    const editor = await createEditor(el.querySelector('.lx-editor'), saved ?? data.starter, height, (code) => { lastPdf = null; refresh(code); persist(code); });
    refresh(editor.get());

    const compile = async () => {
      const btn = el.querySelector('.lx-compile');
      btn.disabled = true;
      try {
        const res = await compilePdf(editor.get(), mode, out.status);
        out.status(res.ok ? T.compiled(res.ms) : T.compileFailed);
        out.setPdf(res);
        lastPdf = res;
        return res;
      } catch (e) {
        out.status(String(e.message || e));
        return { ok: false, error: String(e.message || e), log: '' };
      } finally { btn.disabled = false; }
    };
    el.querySelector('.lx-compile').addEventListener('click', compile);
    el.querySelector('.lx-reset').addEventListener('click', () => {
      if (editor.get() !== data.starter && !confirm(T.resetConfirm)) return;
      editor.set(data.starter);
      resultBox.innerHTML = '';
    });
    el.querySelector('.lx-check').addEventListener('click', async () => {
      const btn = el.querySelector('.lx-check');
      btn.disabled = true;
      try {
        const results = await runChecks(data.checks, editor.get(), mode, { compile: () => lastPdf ? Promise.resolve(lastPdf) : compile() });
        const passed = results.filter(r => r.ok).length;
        const all = passed === results.length;
        resultBox.innerHTML = `<div class="lx-summary ${all ? 'lx-ok' : 'lx-fail'}">${all ? '✅ ' + T.allPassed(results.length) : '❌ ' + T.somePassed(passed, results.length)}</div>` +
          (all ? '' : `<ul class="lx-checks">${results.map(r => `<li class="${r.ok ? 'lx-pass' : 'lx-miss'}">${r.ok ? '✓' : '✗'} ${esc(r.msg)}</li>`).join('')}</ul>`);
        document.dispatchEvent(new CustomEvent('ctm:result', { detail: { component: 'latex-exercise', id, status: all ? 'correct' : passed ? 'partial' : 'wrong', score: results.length ? passed / results.length : 0 } }));
      } finally { btn.disabled = false; }
    });
    exercises.push({ id, el, data, mode });
  }

  // ---------------------------------------------------------------- Spielwiese (Sandbox)
  async function setupSandbox(el) {
    const data = JSON.parse(el.querySelector('.lx-data').textContent);
    const KEY = CODE_KEY + '__sandbox';
    let saved = null;
    try { saved = localStorage.getItem(KEY); } catch (e) { /* egal */ }
    const height = +el.dataset.height || 560;
    el.insertAdjacentHTML('beforeend', `
      <div class="lx-buttons lx-sandbox-bar">
        <button type="button" class="btn btn-primary lx-compile">${T.compile}</button>
        <button type="button" class="btn btn-light lx-dl-tex">${T.download}</button>
        <button type="button" class="btn btn-light lx-dl-pdf" disabled>${T.downloadPdf}</button>
        <button type="button" class="btn btn-light lx-reset">${T.reset}</button>
        <span class="lx-saved">${T.saved}</span>
      </div>
      <div class="lx-grid lx-grid-sandbox">
        <div class="lx-editor"></div>
        <div class="lx-output" style="height:${height}px"></div>
      </div>`);
    const out = buildOutput(el.querySelector('.lx-output'), 'live');
    const refresh = debounce(async (code) => { out.setPreview(await renderLive(code, 'document')); }, 300);
    const persist = debounce((code) => { try { localStorage.setItem(KEY, code); } catch (e) { /* egal */ } }, 400);
    const editor = await createEditor(el.querySelector('.lx-editor'), saved ?? data.starter, height, (code) => { refresh(code); persist(code); });
    refresh(editor.get());
    el.querySelector('.lx-compile').addEventListener('click', async (ev) => {
      ev.target.disabled = true;
      try {
        const res = await compilePdf(editor.get(), 'document', out.status);
        out.status(res.ok ? T.compiled(res.ms) : T.compileFailed);
        out.setPdf(res);
        el.querySelector('.lx-dl-pdf').disabled = !res.ok;
      } catch (e) { out.status(String(e.message || e)); } finally { ev.target.disabled = false; }
    });
    const download = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
    el.querySelector('.lx-dl-tex').addEventListener('click', () => download(new Blob([editor.get()], { type: 'text/x-tex' }), 'document.tex'));
    el.querySelector('.lx-dl-pdf').addEventListener('click', async () => { const u = out.pdfUrl(); if (u) download(await (await fetch(u)).blob(), 'document.pdf'); });
    el.querySelector('.lx-reset').addEventListener('click', () => { if (confirm(T.resetConfirm)) editor.set(data.starter); });
  }

  // ---------------------------------------------------------------- Selbsttest (CI)
  // Prüft für jede Aufgabe der Seite: Musterlösung besteht alle Checks, Startcode nicht.
  window.lpLatexCompile = (src, mode = 'body') => compilePdf(src, mode).then(r => ({ ok: r.ok, ms: Math.round(r.ms), error: r.error, log: logExcerpt(r.log) }));
  window.lpLatexWrap = wrap;
  window.lpLatexRender = (src, mode = 'body') => renderLive(src, mode).then(r => ({ ok: r.ok, text: r.text, error: r.error }));
  window.lpLatexSelfTest = async function () {
    const report = [];
    const all = [...document.querySelectorAll('.latex-exercise, .lp-solution')];
    for (const ex of exercises) {
      const idx = all.indexOf(ex.el);
      const sol = all.slice(idx + 1).find(n => n.classList.contains('lp-solution'));
      const next = all.slice(idx + 1).find(n => n.classList.contains('latex-exercise'));
      const valid = sol && (!next || (sol.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING));
      const code = valid && sol.querySelector('pre code') ? sol.querySelector('pre code').textContent.replace(/\n$/, '') : null;
      if (code === null) { report.push({ id: ex.id, ok: false, problems: ['no solution found'] }); continue; }
      const res = await runChecks(ex.data.checks, code, ex.mode, {});
      const starter = await runChecks(ex.data.checks, ex.data.starter, ex.mode, {});
      const problems = res.filter(r => !r.ok).map(r => r.msg);
      if (starter.every(r => r.ok) && ex.data.starter.trim() !== code.trim()) problems.push('starter code already passes all checks');
      report.push({ id: ex.id, ok: problems.length === 0, problems });
    }
    return report;
  };

  // ---------------------------------------------------------------- Start
  // LaTeX.js vor Monaco laden (siehe importWithoutAMD)
  window.lpLatexReady = loadLatexJs().catch(() => null).then(() => Promise.all([
    ...[...document.querySelectorAll('.latex-exercise')].map(setupExercise),
    ...[...document.querySelectorAll('.latex-sandbox')].map(setupSandbox),
  ])).catch(e => console.error('[latex-exercise]', e));
})();

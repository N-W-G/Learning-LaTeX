/*
 * latex-exercise.js – LaTeX-Aufgaben: Editor links, Ausgabe rechts.
 *
 *  - PDF: echtes pdfLaTeX (TeX Live 2026, WebAssembly, Siglum) – automatisch nach jeder Tipp-Pause,
 *    gezeichnet mit PDF.js (kein Flackern, Scroll-Position bleibt)
 *  - Quick preview: LaTeX.js (LaTeX -> HTML) sofort beim Tippen, bis das erste PDF da ist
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
  const PDFJS_BASE = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/';
  const AUTO_DELAY = 800;          // ms Tipp-Pause bis zum automatischen PDF
  const COMPILE_TIMEOUT = 60000;   // ms – hängende Übersetzungen abbrechen
  const CODE_KEY = 'lernpfad:latex-code:';   // + label – gespeicherter Editor-Inhalt

  const T = {
    check: 'Check', reset: 'Reset', compile: '▶ Compile', compileTitle: 'Typeset the PDF now',
    preview: 'Quick preview', pdf: 'PDF', auto: 'Auto', autoTitle: 'Update the PDF automatically while you type',
    loadingEngine: 'Loading the TeX engine… (first time only, ~20 MB)',
    compiling: 'Typesetting…', editing: 'Updating after you pause…',
    compiled: ms => `pdfLaTeX · ${(ms / 1000).toFixed(1)} s`,
    compileFailed: 'pdfLaTeX stopped with an error', engineFailed: 'The TeX engine could not be loaded',
    pdfHint: 'Your PDF appears here – typeset by real pdfLaTeX.',
    allPassed: n => `All ${n} checks passed!`, somePassed: (a, n) => `${a} of ${n} checks passed`,
    previewError: 'The quick preview can’t display this',
    previewUnsupported: 'The quick preview doesn’t know this command – the PDF tab shows the real result.',
    line: n => `line ${n}`, download: '⬇ .tex', downloadPdf: '⬇ .pdf', saved: 'Saved in this browser',
    resetConfirm: 'Replace your code with the starting code?', timeout: 'pdfLaTeX took too long and was stopped',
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
    if (forPdf) doc = fixBabel(doc);
    // Ohne lmodern fehlen der Engine einzelne Schriften (z. B. das Aufzählungszeichen) -> unsichtbar ergänzen
    if (forPdf && !/\\(usepackage|RequirePackage)(\[[^\]]*\])?\{[^}]*(lmodern|fontspec|mathptmx|times|palatino|libertine|tgpagella)/.test(doc)) {
      doc = '\\RequirePackage{lmodern}\n' + doc;
    }
    return doc;
  }
  // Der Engine fehlen die klassischen babel-Sprachdateien (ngerman.ldf …), babels neuere ini-Sprachen
  // sind aber dabei. Deshalb nur für die Übersetzung umschreiben – der Text im Editor bleibt Standard-LaTeX:
  //   \usepackage[english,ngerman]{babel}  ->  \usepackage[english]{babel} + \babelprovide[import,main]{german}
  const BABEL_INI = { ngerman: 'german', german: 'german', naustrian: 'german-austria', austrian: 'german-austria',
    nswissgerman: 'german-switzerland', swissgerman: 'german-switzerland', french: 'french', francais: 'french',
    spanish: 'spanish', italian: 'italian', dutch: 'dutch', portuguese: 'portuguese', polish: 'polish',
    swedish: 'swedish', danish: 'danish', norsk: 'norwegian', finnish: 'finnish', russian: 'russian', greek: 'greek' };
  function fixBabel(doc) {
    return doc.replace(/\\usepackage\[([^\]]*)\]\{babel\}/, (all, opts) => {
      const keep = [], provide = [];
      let main = null;
      for (let o of opts.split(',').map(x => x.trim()).filter(Boolean)) {
        const isMain = o.startsWith('main=');
        if (isMain) o = o.slice(5).trim();
        if (BABEL_INI[o]) { provide.push(BABEL_INI[o]); if (isMain) main = BABEL_INI[o]; }
        else keep.push(isMain ? 'main=' + o : o);
      }
      if (!provide.length) return all;
      // babel: die zuletzt genannte Sprache ist die Hauptsprache (außer main= sagt etwas anderes)
      if (!main && !keep.some(o => o.startsWith('main='))) main = provide[provide.length - 1];
      return `\\usepackage[${keep.join(',')}]{babel}\n` +
        provide.map(l => `\\babelprovide[import${l === main ? ',main' : ''}]{${l}}`).join('\n');
    });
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
      let timer;
      const r = await Promise.race([compiler.compile(doc, { engine: 'pdflatex' }),
        new Promise(res => { timer = setTimeout(() => res({ success: false, error: T.timeout, log: '', timedOut: true }), COMPILE_TIMEOUT); })]);
      clearTimeout(timer);
      // Hängende Engine verwerfen – die nächste Übersetzung startet eine frische
      if (r.timedOut) { try { compiler.unload(); } catch (e) { /* egal */ } siglumPromise = null; }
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

  // ---------------------------------------------------------------- PDF.js (eigene PDF-Anzeige)
  // Wie Overleaf/LaTeX Workshop: das PDF selbst zeichnen, damit Updates nicht flackern und die
  // Scroll-Position erhalten bleibt (neues PDF erst im Hintergrund zeichnen, dann austauschen).
  let pdfjsPromise = null;
  function loadPdfJs() {
    if (!pdfjsPromise) {
      pdfjsPromise = (async () => {
        const lib = await importWithoutAMD(PDFJS_BASE + 'build/pdf.min.mjs');
        // Worker muss vom selben Ursprung kommen -> als Blob starten
        const wsrc = await (await fetch(PDFJS_BASE + 'build/pdf.worker.min.mjs')).text();
        lib.GlobalWorkerOptions.workerPort = new Worker(URL.createObjectURL(new Blob([wsrc], { type: 'text/javascript' })), { type: 'module' });
        return lib;
      })();
      pdfjsPromise.catch(() => { pdfjsPromise = null; });
    }
    return pdfjsPromise;
  }
  async function drawPdf(view, bytes, cropped) {
    const lib = await loadPdfJs();
    const task = lib.getDocument({ data: bytes.slice() });   // Kopie: pdf.js übernimmt den Puffer
    const doc = await task.promise;
    const dpr = window.devicePixelRatio || 1;
    const avail = Math.max(200, view.clientWidth - 28);
    const pages = document.createElement('div');
    pages.className = 'lx-pages' + (cropped ? ' lx-pages-cropped' : '');
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: 1 });
      // A4-Seiten auf Spaltenbreite, zugeschnittene Schnipsel höchstens 1,8-fach vergrößert
      const scale = cropped ? Math.min(avail / base.width, 1.8) : avail / base.width;
      const vp = page.getViewport({ scale: scale * dpr });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
      canvas.style.width = Math.floor(vp.width / dpr) + 'px';
      canvas.style.height = Math.floor(vp.height / dpr) + 'px';
      await page.render({ canvasContext: canvas.getContext('2d'), canvas, viewport: vp }).promise;
      pages.appendChild(canvas);
    }
    task.destroy();
    const top = view.scrollTop;
    view.replaceChildren(pages);
    view.scrollTop = top;
  }

  // ---------------------------------------------------------------- Auto-PDF-Einstellung
  const AUTO_KEY = 'lernpfad:latex-autopdf';
  let autoPdf = true;
  try { autoPdf = localStorage.getItem(AUTO_KEY) !== 'off'; } catch (e) { /* egal */ }
  const benches = [];
  function setAutoPdf(on) {
    autoPdf = on;
    try { localStorage.setItem(AUTO_KEY, on ? 'on' : 'off'); } catch (e) { /* egal */ }
    benches.forEach(b => b.syncAuto());
  }

  // ---------------------------------------------------------------- Werkbank (Editor + Ausgabe)
  // Gemeinsam für Aufgaben und Sandbox. Ausgabe:
  //  - "PDF": echtes pdfLaTeX, automatisch neu nach einer Tipp-Pause (AUTO_DELAY), mit PDF.js gezeichnet
  //  - "Quick preview": LaTeX.js, sofort beim Tippen – sichtbar, solange es noch kein PDF gibt
  async function createWorkbench(el, { mode, preview, height, starter, storageKey, onChange }) {
    let saved = null;
    try { if (storageKey) saved = localStorage.getItem(storageKey); } catch (e) { /* egal */ }
    const live = preview === 'live';
    el.insertAdjacentHTML('beforeend', `
      <div class="lx-grid">
        <div class="lx-editor"></div>
        <div class="lx-output" style="height:${height}px">
          <div class="lx-tabs">
            <button type="button" class="lx-tab" data-tab="pdf">${T.pdf}</button>
            ${live ? `<button type="button" class="lx-tab" data-tab="preview">${T.preview}</button>` : ''}
            <span class="lx-status"></span>
            <label class="lx-auto" title="${T.autoTitle}"><input type="checkbox"> ${T.auto}</label>
            <button type="button" class="lx-tab lx-compile" title="${T.compileTitle}">${T.compile}</button>
          </div>
          <div class="lx-pane lx-pane-pdf">
            <div class="lx-pdfview"><div class="lx-pdf-empty">${T.pdfHint}</div></div>
            <div class="lx-msg" hidden></div>
          </div>
          ${live ? `<div class="lx-pane lx-pane-preview" hidden><iframe class="lx-frame" title="${T.preview}"></iframe><div class="lx-msg lx-preview-error" hidden></div></div>` : ''}
        </div>
      </div>`);
    const out = el.querySelector('.lx-output');
    const q = s => out.querySelector(s);
    const tabs = [...out.querySelectorAll('.lx-tab[data-tab]')];
    let userTab = null;    // hat der Nutzer selbst einen Tab gewählt?
    const show = (tab) => {
      tabs.forEach(b => b.classList.toggle('lx-active', b.dataset.tab === tab));
      q('.lx-pane-pdf').hidden = tab !== 'pdf';
      if (live) q('.lx-pane-preview').hidden = tab !== 'preview';
    };
    tabs.forEach(b => b.addEventListener('click', () => { userTab = b.dataset.tab; show(userTab); }));
    const status = (t, busy) => { q('.lx-status').textContent = t || ''; out.classList.toggle('lx-busy', !!busy); };

    // --- Quick preview (LaTeX.js)
    let editor;
    const renderQuick = async (code) => {
      if (!live) return;
      const res = await renderLive(code, mode);
      const err = q('.lx-preview-error');
      if (res.ok) { q('.lx-frame').srcdoc = res.html; err.hidden = true; }
      else {
        err.hidden = false;
        err.innerHTML = res.unsupported
          ? `<strong>${T.previewUnsupported}</strong><br><code>${esc(res.error)}</code>`
          : `<strong>${T.previewError}${res.line ? ` (${T.line(res.line)})` : ''}:</strong> <code>${esc(res.error)}</code>`;
      }
      // Editor-Markierung nur, wenn es kein PDF-Ergebnis gibt (das echte LaTeX hat Vorrang)
      if (!last) editor.mark(res.ok ? null : res.line, res.error);
    };

    // --- echtes PDF (Siglum), immer nur der neueste Stand
    let last = null;          // { code, res } der letzten fertigen Übersetzung
    let running = null;       // laufende Übersetzung (Promise)
    let wanted = false;       // während der Übersetzung wurde weiter getippt
    const msg = q('.lx-pane-pdf .lx-msg');
    async function compileNow() {
      if (running) { wanted = true; return running; }
      const code = editor.get();
      running = (async () => {
        try {
          const res = await compilePdf(code, mode, t => status(t, true));
          last = { code, res };
          if (res.ok) {
            await drawPdf(q('.lx-pdfview'), res.pdf, res.cropped);
            msg.hidden = true;
            status(T.compiled(res.ms));
            editor.mark(null);
          } else {
            // letztes gutes PDF stehen lassen, Fehler darüber einblenden
            const ex = logExcerpt(res.log);
            const lineM = ex.match(/^l\.(\d+)/m) || String(res.error).match(/document\.tex:(\d+):/);
            msg.hidden = false;
            msg.innerHTML = `<strong>${T.compileFailed}</strong><code>${esc(res.error)}</code><pre>${esc(ex)}</pre>`;
            status(T.compileFailed);
            if (lineM) editor.mark(Math.max(1, +lineM[1] - pdfOffset(code, mode)), String(res.error));
          }
          if (!userTab || (userTab === 'preview' && !live)) show('pdf');
          return res;
        } catch (e) {
          status(`${T.engineFailed}: ${e.message || e}`);
          return { ok: false, error: String(e.message || e), log: '' };
        } finally {
          running = null;
          if (wanted) { wanted = false; if (editor.get() !== code) compileNow(); }
        }
      })();
      return running;
    }
    // Ergebnis für den aktuellen Code (für Checks): vorhandenes verwenden oder neu übersetzen
    const pdfForCurrent = async () => {
      if (running) await running;
      return last && last.code === editor.get() ? last.res : compileNow();
    };
    const autoCompile = debounce(() => { if (autoPdf) compileNow(); }, AUTO_DELAY);

    const persist = debounce((code) => { try { if (storageKey) localStorage.setItem(storageKey, code); } catch (e) { /* egal */ } }, 400);
    const quick = debounce(renderQuick, 200);
    editor = await createEditor(el.querySelector('.lx-editor'), saved ?? starter, height, (code) => {
      quick(code); persist(code); autoCompile();
      if (last && last.code !== code && autoPdf) status(T.editing);
      onChange && onChange(code);
    });

    // Startzustand: ohne PDF die Schnellvorschau zeigen
    show(live ? 'preview' : 'pdf');
    renderQuick(editor.get());

    // Auto-Schalter und Knopf
    const autoBox = q('.lx-auto input');
    const bench = {
      syncAuto() { autoBox.checked = autoPdf; q('.lx-compile').hidden = autoPdf; },
    };
    autoBox.addEventListener('change', () => setAutoPdf(autoBox.checked));
    q('.lx-compile').addEventListener('click', () => compileNow());
    bench.syncAuto();
    benches.push(bench);

    // Erstes PDF erst, wenn die Aufgabe sichtbar wird (spart Rechenzeit bei langen Seiten)
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        if (entries.some(e => e.isIntersecting)) { io.disconnect(); if (autoPdf) compileNow(); }
      }, { rootMargin: '200px' });
      io.observe(el);
    }
    // Neu zeichnen, wenn sich die Breite ändert (Seitenleisten ein-/ausgeklappt)
    let lastWidth = 0;
    new ResizeObserver(debounce(() => {
      const w = q('.lx-pdfview').clientWidth;
      if (last && last.res.ok && Math.abs(w - lastWidth) > 8) drawPdf(q('.lx-pdfview'), last.res.pdf, last.res.cropped);
      lastWidth = w;
    }, 200)).observe(out);

    return {
      editor, compileNow, pdfForCurrent,
      lastPdf: () => last && last.res.ok ? last.res.pdf : null,
      reset: () => editor.set(starter),
    };
  }
  // Zeilen, die wrap() vor den Nutzer-Code setzt (für Fehlermarkierungen aus dem pdfLaTeX-Log)
  function pdfOffset(code, mode) {
    const doc = wrap(code, mode, true);
    const i = doc.indexOf(code);
    return i > 0 ? doc.slice(0, i).split('\n').length - 1 : 0;
  }

  // ---------------------------------------------------------------- Aufgabe
  const exercises = [];
  // KI-Feedback über ctm-libs (AIFeedback), wenn die Seite es geladen hat. Integration "plain-text"
  // (ctm-libs kennt nur feste Namen); als Beleg geht nur das Prüfergebnis zum aktuellen Code mit.
  function attachFeedback(el, data, bench, buttons) {
    const F = window.AIFeedback;
    if (!data.feedback || !F || !F.attach) return null;
    const lang = String(document.documentElement.lang || 'en').slice(0, 2);
    const L = (F.locales && (F.locales[lang] || F.locales.en)) || { button: 'Feedback' };
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-light lx-feedback';
    button.textContent = L.button;
    buttons.append(button, F.settingsButton(lang));
    const output = document.createElement('div');
    output.className = 'lx-feedback-output ai-feedback-output';
    output.setAttribute('aria-live', 'polite');
    el.append(output);
    const handle = F.attach({
      integration: 'plain-text', id: 'latex-exercise-' + el.dataset.ctmId, policySelection: data.policySelection || { exercise: '', name: '' },
      button, output, uiLanguage: lang,
      getRequest: () => {
        const code = bench.editor.get();
        const evidence = [];
        const last = el.lxLastCheck;
        if (last && last.code === code) {
          evidence.push({ label: 'Checks passed', text: last.passed + ' of ' + last.total });
          const missing = last.results.filter(r => !r.ok).map(r => r.msg);
          if (missing.length) evidence.push({ label: 'Checks not yet met', text: missing.join('\n') });
        }
        const context = data.feedbackContext || { mode: 'auto', refs: 'auto', text: '' };
        return {
          profile: 'review', task: data.task || context.text || 'LaTeX exercise', materials: F.contextMaterials(context),
          responses: [{ id: 'code', format: 'latex', language: 'latex', value: code }],
          criteria: ['Mode: ' + (el.dataset.mode === 'document' ? 'a complete LaTeX document' : 'only the content between \\begin{document} and \\end{document}; the preamble is added automatically') + '.'],
          evidence, learner: { level: '' },
          feedback: { language: data.feedbackLanguage || lang, mode: 'review', maxIssues: 3, allowFullRewrite: false }
        };
      }
    });
    return handle;
  }

  async function setupExercise(el, options = {}) {
    const data = JSON.parse(el.querySelector('.lx-data').textContent);
    const id = el.dataset.ctmId, mode = el.dataset.mode, preview = el.dataset.preview;
    const height = +el.dataset.height || 260;
    let feedback = null;
    const bench = await createWorkbench(el, { mode, preview, height, starter: data.starter, storageKey: options.save === false ? null : CODE_KEY + id,
      onChange: () => feedback && feedback.cancel({ clearOutput: true }) });
    el.insertAdjacentHTML('beforeend', `
      <div class="lx-buttons">
        <button type="button" class="btn btn-primary lx-check">${T.check}</button>
        <button type="button" class="btn btn-light lx-reset">${T.reset}</button>
      </div>
      <div class="lx-result" aria-live="polite"></div>`);
    const resultBox = el.querySelector('.lx-result');
    feedback = attachFeedback(el, data, bench, el.querySelector('.lx-buttons'));
    el.querySelector('.lx-reset').addEventListener('click', () => {
      if (bench.editor.get() !== data.starter && !confirm(T.resetConfirm)) return;
      bench.reset();
      resultBox.innerHTML = '';
      el.lxLastCheck = null;
      feedback && feedback.reset();
    });
    el.querySelector('.lx-check').addEventListener('click', async () => {
      const btn = el.querySelector('.lx-check');
      btn.disabled = true;
      try {
        const results = await runChecks(data.checks, bench.editor.get(), mode, { compile: bench.pdfForCurrent });
        const passed = results.filter(r => r.ok).length;
        const all = passed === results.length;
        el.lxLastCheck = { code: bench.editor.get(), passed, total: results.length, results };
        feedback && feedback.reset('run');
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
    const height = +el.dataset.height || 560;
    el.insertAdjacentHTML('beforeend', `
      <div class="lx-buttons lx-sandbox-bar">
        <button type="button" class="btn btn-light lx-dl-tex">${T.download}</button>
        <button type="button" class="btn btn-light lx-dl-pdf">${T.downloadPdf}</button>
        <button type="button" class="btn btn-light lx-reset">${T.reset}</button>
        <span class="lx-saved">${T.saved}</span>
      </div>`);
    el.classList.add('lx-sandbox');
    const bench = await createWorkbench(el, { mode: 'document', preview: 'live', height, starter: data.starter, storageKey: CODE_KEY + '__sandbox' });
    const download = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
    el.querySelector('.lx-dl-tex').addEventListener('click', () => download(new Blob([bench.editor.get()], { type: 'text/x-tex' }), 'document.tex'));
    el.querySelector('.lx-dl-pdf').addEventListener('click', async () => {
      const res = await bench.pdfForCurrent();
      const pdf = res && res.ok ? res.pdf : bench.lastPdf();
      if (pdf) download(new Blob([pdf], { type: 'application/pdf' }), 'document.pdf');
    });
    el.querySelector('.lx-reset').addEventListener('click', () => { if (confirm(T.resetConfirm)) bench.reset(); });
  }

  // ---------------------------------------------------------------- Selbsttest (CI)
  // Prüft für jede Aufgabe der Seite: Musterlösung besteht alle Checks, Startcode nicht.
  // Für lernpfad.js („Neue Aufgabe“ per KI): Prüfungen ausführen und erzeugte Aufgaben einsetzen.
  window.lpLatexExercise = {
    runChecks: (lines, code, mode = 'body') => runChecks(lines, code, mode, {}),
    setup: (el, options) => setupExercise(el, options),
  };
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

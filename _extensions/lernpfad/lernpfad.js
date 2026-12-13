/*
 * lernpfad.js – Fortschritt, XP, Erfolge, Streak und Hinweise für Lern-Webseiten.
 *
 * Datenquellen:
 *   - course.json (vom pre-render-Skript erzeugt): Module, Seiten, Aufgaben-IDs, Erfolge
 *   - Event `ctm:result` (py-exercise, latex-exercise, …): {component, id, status, score}
 *   - <meta name="lernpfad"> aus _quarto.yml (`lernpfad: {key, name, ranks}`), siehe lernpfad.lua
 * Gespeichert wird alles in localStorage unter einem projektweiten Schlüssel,
 * also seitenübergreifend für die ganze Website.
 */
(function () {
  'use strict';

  // Projekt-Einstellungen (von lernpfad.lua als <meta name="lernpfad"> eingebettet)
  let CONF = {};
  try { CONF = JSON.parse((document.querySelector('meta[name="lernpfad"]') || {}).content || '{}'); } catch (e) { /* Standardwerte */ }
  const KEY = `lernpfad:${CONF.key || 'python-path'}:v1`;
  const SOLUTION_AFTER = 3;      // Lösung wird nach so vielen Fehlversuchen freigeschaltet
  const NO_HELP_BONUS = 1.5;     // XP-Faktor, wenn ohne Hinweis/Lösung gelöst

  const offset = (document.querySelector('meta[name="quarto:offset"]') || {}).content || './';
  const rootUrl = new URL(offset, location.href);
  const lang = (document.documentElement.lang || 'en').slice(0, 2);
  const reduceMotion = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------------------------------------------------------------- Texte (i18n)
  const TEXTS = {
    en: {
      exercise: 'Exercise', solved: 'Solved', notSolved: 'Not solved yet',
      hint: 'Hint', solution: 'Solution', solutionLocked: n => `Solution unlocks after ${n} more attempt${n === 1 ? '' : 's'} or all hints`,
      hintLocked: 'Open the previous hint first',
      xpGain: xp => `+${xp} XP`, bonus: 'no-help bonus',
      achievement: 'Achievement unlocked', lessonDone: 'Lesson complete!', lessonDoneSub: 'All exercises on this page are solved.',
      moduleDone: 'Module complete!', start: 'Start learning', cont: 'Continue', allDone: 'Everything solved – amazing!',
      overall: 'Course progress', xp: 'XP', streak: 'Day streak', achievements: 'Achievements', exercisesSolved: 'Exercises solved',
      rankNext: (n, r) => `${n} XP to ${r}`, rankMax: 'Highest rank reached',
      lessons: 'lessons', ofLessons: (a, b) => `${a} / ${b} exercises`, new: 'New', inProgress: 'In progress', done: 'Completed',
      secret: 'Secret achievement', secretDesc: 'Keep learning to find out.',
      lessonOf: (i, n) => `Lesson ${i} of ${n}`,
      export: 'Export progress', import: 'Import progress', reset: 'Reset progress',
      resetConfirm: 'Really delete all progress, XP and achievements in this browser? This cannot be undone.',
      importOk: 'Progress imported.', importFail: 'This file is not a valid progress export.',
      firstTry: 'First try', attempts: n => `${n} attempt${n === 1 ? '' : 's'}`,
      less: 'less', more: 'more', activity: 'Activity',
      ranks: ['Newcomer', 'Explorer', 'Scripter', 'Coder', 'Pythonista', 'Guru'],
      similar: 'New exercise:', similarDir: { easier: 'Easier', same: 'Similar', harder: 'Harder' },
      similarTitle: { easier: 'Let the AI create an easier exercise like this one', same: 'Let the AI create a similar exercise', harder: 'Let the AI create a harder exercise' },
      genAsking: 'The AI is writing a new exercise…', genChecking: 'Checking the AI’s solution against its tests…', genFixing: 'The solution failed its tests – the AI is fixing it…', genShowing: 'Preparing the editor…', genVerifyTimeout: 'Checking the generated solution took too long.', genCancel: 'Cancel', genRemove: 'Remove', genTag: 'Generated',
      fbNeedsCode: 'Write some code of your own first – then the AI can give you feedback on it.',
      genSettings: 'AI settings', genNeedsApi: 'Choose "Direct API" in the AI settings and enter your API key.',
      genUnavailable: 'AI exercises are not available on this page.', genFailed: 'The AI could not create a working exercise. Please try again.',
      showNav: 'Show navigation', hideNav: 'Hide navigation', showToc: 'Show table of contents', hideToc: 'Hide table of contents',
    },
    de: {
      exercise: 'Aufgabe', solved: 'Gelöst', notSolved: 'Noch nicht gelöst',
      hint: 'Hinweis', solution: 'Lösung', solutionLocked: n => `Lösung nach ${n} weiteren Versuch${n === 1 ? '' : 'en'} oder allen Hinweisen`,
      hintLocked: 'Öffne zuerst den vorherigen Hinweis',
      xpGain: xp => `+${xp} XP`, bonus: 'Bonus ohne Hilfe',
      achievement: 'Erfolg freigeschaltet', lessonDone: 'Lektion geschafft!', lessonDoneSub: 'Alle Aufgaben dieser Seite sind gelöst.',
      moduleDone: 'Modul abgeschlossen!', start: 'Jetzt starten', cont: 'Weitermachen', allDone: 'Alles gelöst – stark!',
      overall: 'Kursfortschritt', xp: 'XP', streak: 'Tage in Folge', achievements: 'Erfolge', exercisesSolved: 'Aufgaben gelöst',
      rankNext: (n, r) => `noch ${n} XP bis ${r}`, rankMax: 'Höchster Rang erreicht',
      lessons: 'Lektionen', ofLessons: (a, b) => `${a} / ${b} Aufgaben`, new: 'Neu', inProgress: 'Angefangen', done: 'Abgeschlossen',
      secret: 'Geheimer Erfolg', secretDesc: 'Lern weiter, um ihn zu entdecken.',
      lessonOf: (i, n) => `Lektion ${i} von ${n}`,
      export: 'Fortschritt exportieren', import: 'Fortschritt importieren', reset: 'Fortschritt zurücksetzen',
      resetConfirm: 'Wirklich den gesamten Fortschritt, alle XP und Erfolge in diesem Browser löschen? Das kann nicht rückgängig gemacht werden.',
      importOk: 'Fortschritt importiert.', importFail: 'Diese Datei ist kein gültiger Fortschritts-Export.',
      firstTry: 'Erster Versuch', attempts: n => `${n} Versuch${n === 1 ? '' : 'e'}`,
      less: 'weniger', more: 'mehr', activity: 'Aktivität',
      ranks: ['Neuling', 'Entdecker', 'Skripter', 'Coder', 'Pythonista', 'Guru'],
      similar: 'Neue Aufgabe:', similarDir: { easier: 'Leichter', same: 'Ähnlich', harder: 'Schwerer' },
      similarTitle: { easier: 'Die KI erstellt eine leichtere Aufgabe dieser Art', same: 'Die KI erstellt eine ähnliche Aufgabe', harder: 'Die KI erstellt eine schwerere Aufgabe' },
      genAsking: 'Die KI schreibt eine neue Aufgabe …', genChecking: 'Die Lösung der KI wird gegen ihre Tests geprüft …', genFixing: 'Die Lösung bestand ihre Tests nicht – die KI bessert nach …', genShowing: 'Editor wird vorbereitet …', genVerifyTimeout: 'Die Prüfung der erzeugten Lösung hat zu lange gedauert.', genCancel: 'Abbrechen', genRemove: 'Entfernen', genTag: 'Erzeugt',
      fbNeedsCode: 'Schreib zuerst eigenen Code – dann kann die KI dir Feedback dazu geben.',
      genSettings: 'KI-Einstellungen', genNeedsApi: 'Wähle in den KI-Einstellungen „Direct API“ und trage deinen API-Schlüssel ein.',
      genUnavailable: 'KI-Aufgaben sind auf dieser Seite nicht verfügbar.', genFailed: 'Die KI konnte keine funktionierende Aufgabe erstellen. Bitte noch einmal versuchen.',
      showNav: 'Navigation einblenden', hideNav: 'Navigation ausblenden', showToc: 'Inhaltsverzeichnis einblenden', hideToc: 'Inhaltsverzeichnis ausblenden',
    },
  };
  const T = TEXTS[lang] || TEXTS.en;
  if (Array.isArray(CONF.ranks) && CONF.ranks.length === 6) T.ranks = CONF.ranks;
  const RANK_XP = [0, 100, 300, 700, 1200, 2000];

  // ---------------------------------------------------------------- Speicher
  function emptyState() {
    return { v: 1, ex: {}, days: {}, achievements: {}, visits: {} };
  }
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.v === 1) return Object.assign(emptyState(), s);
    } catch (e) { /* defekter Eintrag -> neu anfangen */ }
    return emptyState();
  }
  let state = load();
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { console.warn('[lernpfad] Speichern fehlgeschlagen', e); }
  }
  function rec(id) {
    return state.ex[id] || (state.ex[id] = { attempts: 0, hints: 0, revealed: false, solved: null });
  }
  const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  // ---------------------------------------------------------------- Kursdaten
  let course = null;
  const exIndex = {};   // id -> {xp, page, group, area}
  const pageIndex = {}; // pfad -> {page, group, area, i}

  function indexCourse() {
    for (const area of ['modules', 'practice']) {
      for (const group of course[area]) {
        group.area = area;
        group.pages.forEach((page, i) => {
          pageIndex[page.path] = { page, group, area, i };
          for (const ex of page.exercises) exIndex[ex.id] = { xp: ex.xp, page, group, area };
        });
      }
    }
  }

  // Pfad relativ zur Website-Wurzel, z. B. "learn/01-first-steps/01-hello.html"
  function sitePath(href) {
    const u = new URL(href, location.href);
    if (u.origin !== rootUrl.origin || !u.pathname.startsWith(rootUrl.pathname)) return null;
    let p = decodeURIComponent(u.pathname.slice(rootUrl.pathname.length));
    if (p === '' || p.endsWith('/')) p += 'index.html';
    return p;
  }
  const here = sitePath(location.href);
  const url = path => new URL(path, rootUrl).href;

  // ---------------------------------------------------------------- Auswertung
  const isSolved = id => !!(state.ex[id] && state.ex[id].solved);
  function count(pages) {
    let total = 0, done = 0;
    for (const p of pages) for (const e of p.exercises) { total++; if (isSolved(e.id)) done++; }
    return { total, done, pct: total ? done / total : 0 };
  }
  function stats() {
    const ids = Object.keys(state.ex).filter(isSolved);
    const xp = ids.reduce((s, id) => s + (state.ex[id].xp || 0), 0);
    let rank = 0;
    RANK_XP.forEach((min, i) => { if (xp >= min) rank = i; });
    return {
      solved: ids.length,
      xp,
      rank,
      firstTry: ids.filter(id => state.ex[id].firstTry).length,
      noHelp: ids.filter(id => state.ex[id].noHelp).length,
      maxComeback: Math.max(0, ...ids.map(id => state.ex[id].attempts - 1)),
      streak: streak(),
      allPages: course ? [].concat(...course.modules.map(m => m.pages)) : [],
    };
  }
  function streak() {
    let n = 0;
    const d = new Date();
    if (!state.days[today(d)]) d.setDate(d.getDate() - 1);   // heute noch nichts gemacht: Streak läuft noch
    while (state.days[today(d)]) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }

  function ruleMet(rule, s) {
    const [type, arg] = Object.entries(rule || {})[0] || [];
    const group = (area, id) => (course[area].find(g => g.id === id) || { pages: [] }).pages;
    switch (type) {
      case 'solved': return s.solved >= arg;
      case 'first-try': return s.firstTry >= arg;
      case 'no-help': return s.noHelp >= arg;
      case 'comeback': return s.maxComeback >= arg;
      case 'streak': return s.streak >= arg;
      case 'xp': return s.xp >= arg;
      case 'module': { const c = count(group('modules', arg)); return c.total > 0 && c.done === c.total; }
      case 'practice': { const c = count(group('practice', arg)); return c.total > 0 && c.done === c.total; }
      case 'all-modules': { const c = count(s.allPages); return c.total > 0 && c.done === c.total; }
      case 'hour': return Object.values(state.ex).some(r => r.solved && new Date(r.solved).getHours() >= arg[0] && new Date(r.solved).getHours() < arg[1]);
      default: return false;
    }
  }
  function checkAchievements(announce) {
    if (!course) return;
    const s = stats();
    for (const a of course.achievements) {
      if (state.achievements[a.id] || !ruleMet(a.rule, s)) continue;
      state.achievements[a.id] = new Date().toISOString();
      if (announce) { toast(`${a.icon} ${a.title}`, T.achievement, 'achievement'); confetti(); }
    }
    save();
  }

  // ---------------------------------------------------------------- Ergebnis-Events
  document.addEventListener('ctm:result', (event) => {
    const d = event.detail || {};
    if (!d.id || d.status === 'invalid' || String(d.id).startsWith('gen:')) return;   // erzeugte Aufgaben zählen nicht
    const r = rec(d.id);
    if (r.solved) { refreshAll(); return; }   // schon gelöst: nichts mehr zu vergeben
    r.attempts++;
    if (d.status === 'correct') {
      const info = exIndex[d.id];
      const base = info ? info.xp : 10;
      r.solved = new Date().toISOString();
      r.firstTry = r.attempts === 1;
      r.noHelp = r.hints === 0 && !r.revealed;
      r.xp = Math.round(base * (r.noHelp ? NO_HELP_BONUS : 1));
      state.days[today()] = (state.days[today()] || 0) + 1;
      save();
      toast(T.xpGain(r.xp), r.noHelp ? T.bonus : '', 'xp');
      const before = info && count(info.group.pages);
      checkAchievements(true);
      if (info && before.done === before.total) {
        if (info.area === 'modules') { toast(`${info.group.icon} ${info.group.short}`, T.moduleDone, 'achievement'); confetti(); }
      }
    } else {
      save();
    }
    refreshAll();
  });

  // ---------------------------------------------------------------- Aufgaben auf der Seite
  // Ordnet .lp-help-Blöcke der vorherigen Aufgabe zu und baut Kopfzeile + Hilfeleiste.
  const cells = [];
  function setupExercises() {
    let current = null;
    // Aufgaben-Container: py-exercise (.py-exercise-cell) oder eigene Komponenten (.lp-exercise), jeweils mit data-ctm-id
    for (const el of document.querySelectorAll('.py-exercise-cell, .lp-exercise, .lp-help')) {
      if (!el.classList.contains('lp-help')) {
        current = { id: el.dataset.ctmId, el, hints: [], solution: null };
        cells.push(current);
      } else if (current) {
        if (el.dataset.lpKind === 'hint') current.hints.push(el); else current.solution = el;
      }
    }
    cells.forEach((c) => {
      // Leiste unter der Aufgabe: links Hinweise/Lösung, rechts XP + Status.
      // (Nicht in die Zelle selbst – py-exercise baut deren Inhalt asynchron neu auf.)
      const bar = document.createElement('div');
      bar.className = 'lp-helpbar';
      const panels = document.createElement('div');
      panels.className = 'lp-help-panels';
      const items = c.hints.map((el, k) => ({ el, kind: 'hint', n: k + 1 }));
      if (c.solution) items.push({ el: c.solution, kind: 'solution' });
      for (const item of items) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `lp-help-btn lp-help-btn-${item.kind}`;
        btn.innerHTML = item.kind === 'hint' ? `💡 ${T.hint} ${item.n}` : `🔑 ${T.solution}`;
        btn.addEventListener('click', () => openHelp(c, item));
        bar.appendChild(btn);
        item.btn = btn;
        const label = document.createElement('div');
        label.className = 'lp-help-label';
        label.textContent = btn.textContent;
        item.el.prepend(label);
        panels.appendChild(item.el);
      }
      similarButtons(c, bar);
      const meta = document.createElement('span');
      meta.className = 'lp-ex-meta';
      bar.appendChild(meta);
      c.meta = meta;
      c.items = items;
      c.el.after(bar);
      bar.after(panels);
      if (c.genBox) panels.after(c.genBox);
    });
  }
  // ---------------------------------------------------------------- Ähnliche Aufgabe (KI)
  // Für py-exercise und latex-exercise. Die KI (Anbieter/Schlüssel aus dem Feedback-Zahnrad von
  // ctm-libs) schreibt eine neue Aufgabe samt Prüfungen und Musterlösung. Die Seite prüft vorher
  // unsichtbar, dass die Musterlösung alle Prüfungen besteht und der Startcode nicht; sonst ein
  // Korrekturversuch. Erzeugte Aufgaben zählen nicht für Fortschritt/XP (IDs beginnen mit "gen:").
  let genCount = 0;
  const genStarters = {};   // Element-ID der erzeugten Aufgabe -> Startcode (für die Feedback-Sperre)
  function withTimeout(promise, ms) {
    return Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error(T.genVerifyTimeout), { code: 'VERIFY_TIMEOUT' })), ms))]);
  }
  const GEN_COMMON = [
    'Reply with one JSON object only (no prose, no code fences).',
    'The new exercise must practise the same idea as the original but must not copy it or any example from the lesson.',
    'Use only what the course has taught up to this lesson (see the lesson text and the original exercise).',
    'Write the title, task and hint in the language of the lesson text.',
  ];
  const KINDS = {
    python: {
      match: el => el.classList.contains('py-exercise-cell'),
      available: () => !!window.PyExerciseLocal,
      comment: /()#.*$/,
      checksKey: 'tests',
      data(c) {
        const d = (window.__pyExercises || []).find(e => (e.storeId || e.label) === c.id);
        return d && { task: d.task, starter: d.starter, checks: d.tests, raw: d };
      },
      system: [
        'You write short Python practice exercises for a step-by-step beginner course.',
        'The JSON object has exactly these string keys:',
        '"title" (at most 6 words), "task" (Markdown, 1-4 sentences; say exactly what to print or which function to write, with example values),',
        '"starter" (starter code: comments and maybe given variables; it must NOT solve the task), "solution" (a complete, clean reference solution),',
        '"tests" (Python assert statements, each with a helpful message: assert condition, "message"), "hint" (one sentence that helps without giving the solution).',
        'Rules: the tests run after the learner\'s code in the same namespace; everything the code printed is available as the string _output.',
        'Test functions by calling them. Use 2-5 tests. Everything must be deterministic: no input(), no files, no network, no randomness.',
        ...GEN_COMMON,
      ].join('\n'),
      async verify(o) {
        const PX = window.PyExerciseLocal;
        const sol = await withTimeout(PX.run(o.solution, o.tests), 30000);
        const failed = (sol.tests || []).filter(t => !t.passed);
        if (sol.student_error) return `The reference solution raised an error:\n${String(sol.student_error).slice(-800)}`;
        if (!(sol.tests || []).length) return 'The tests contain no assert statements.';
        if (failed.length) return `The reference solution fails ${failed.length} test(s): ${failed.map(t => t.message).join(' | ').slice(0, 800)}`;
        const st = await withTimeout(PX.run(o.starter, o.tests), 30000);
        if (!st.student_error && (st.tests || []).length && (st.tests || []).every(t => t.passed)) return 'The starter code already passes all tests; it must not solve the task.';
        return '';
      },
      async render(c, holder, gen, n) {
        holder.className = 'py-exercise-cell lp-gen-cell';
        holder.id = `py-exercise-gen-${n}`;
        genStarters[holder.id] = gen.starter;
        const d = c.data.raw;
        await window.PyExerciseLocal.ready;
        await window.PyExerciseLocal.setup({
          id: `gen-${n}`, label: `gen-${c.id}-${n}`, storeId: `gen:${c.id}:${n}`, save: false, source: '',
          starter: gen.starter, tests: gen.tests, task: gen.task, showTestHints: true,
          forbiddenImports: d.forbiddenImports || [], forbiddenKeywords: d.forbiddenKeywords || [],
          feedbackLanguage: d.feedbackLanguage, learnerLevel: d.learnerLevel || '',
          feedbackContext: { mode: 'auto', refs: 'auto', text: gen.task },
          policySelection: { exercise: '', name: '' },
        });
      },
    },
    latex: {
      match: el => el.classList.contains('latex-exercise'),
      available: () => !!window.lpLatexExercise,
      comment: /(^|[^\\])%.*$/,
      checksKey: 'checks',
      data(c) {
        try {
          const d = JSON.parse(c.el.querySelector('.lx-data').textContent);
          return { task: d.task || '', starter: d.starter, checks: (d.checks || []).join('\n'), raw: d, mode: c.el.dataset.mode, preview: c.el.dataset.preview };
        } catch (e) { return null; }
      },
      system: [
        'You write short LaTeX practice exercises for a step-by-step beginner course.',
        'The JSON object has exactly these string keys:',
        '"title" (at most 6 words), "task" (Markdown, 1-4 sentences; say exactly what the learner should write and what the result should look like),',
        '"starter" (LaTeX code to start from; it must NOT solve the task), "solution" (a complete, clean reference solution),',
        '"checks" (one check per line, see below), "hint" (one sentence that helps without giving the solution).',
        'Starter and solution use the same mode as the original exercise: in body mode they contain only what goes between \\begin{document} and \\end{document}; in document mode they are complete documents.',
        'Checks, one per line, optionally followed by " || custom failure message":',
        '  has: TEXT            the code contains TEXT',
        '  not: TEXT            the code does not contain TEXT',
        '  count: TEXT >= N     TEXT appears at least N times in the code (also <= or ==)',
        '  regex: PATTERN       a JavaScript regular expression matches the code',
        '  output: TEXT         the rendered text output contains TEXT',
        '  no-output: TEXT      the rendered text output does not contain TEXT',
        'LaTeX comments (%) are ignored by has/not/count/regex. Use 2-5 checks and prefer has, count and regex.',
        'Use output/no-output only for plain paragraphs, lists and simple formatting; never for tables, equations, align, figures, footnotes or verbatim.',
        ...GEN_COMMON,
      ].join('\n'),
      async verify(o, c) {
        const L = window.lpLatexExercise;
        const lines = o.checks.split('\n').map(s => s.trim()).filter(Boolean);
        if (!lines.length) return 'There are no checks.';
        const bad = lines.filter(l => !/^(has|not|count|regex|output|no-output)\s*:/.test(l));
        if (bad.length) return `Unsupported check lines: ${bad.join(' | ')}. Use only has, not, count, regex, output, no-output.`;
        const sol = await withTimeout(L.runChecks(lines, o.solution, c.data.mode), 30000);
        const failed = sol.filter(r => !r.ok);
        if (failed.length) return `The reference solution fails ${failed.length} check(s): ${failed.map(r => r.msg).join(' | ').slice(0, 800)}`;
        const st = await withTimeout(L.runChecks(lines, o.starter, c.data.mode), 30000);
        if (st.every(r => r.ok)) return 'The starter code already passes all checks; it must not solve the task.';
        return '';
      },
      async render(c, holder, gen, n) {
        holder.className = 'latex-exercise lp-gen-cell';
        holder.id = `latex-exercise-gen-${n}`;
        holder.dataset.ctmId = `gen:${c.id}:${n}`;
        holder.dataset.mode = c.data.mode || 'body';
        holder.dataset.preview = c.data.preview || 'live';
        holder.dataset.height = '220';
        const json = JSON.stringify({ starter: gen.starter, checks: gen.checks.split('\n').map(s => s.trim()).filter(Boolean), task: gen.task }).replace(/</g, '\\u003c');
        holder.innerHTML = `<script type="application/json" class="lx-data">${json}</script>`;
        genStarters[holder.id] = gen.starter;
        await window.lpLatexExercise.setup(holder, { save: false });
      },
    },
  };
  function kindOf(el) { return Object.values(KINDS).find(k => k.match(el)); }

  function similarButtons(c, bar) {
    const kind = kindOf(c.el);
    if (!kind) return;
    const data = kind.data(c);
    if (!data) return;
    c.kind = kind;
    c.data = data;
    c.lastGen = null;
    const wrap = document.createElement('span');
    wrap.className = 'lp-similar';
    wrap.innerHTML = `<span class="lp-similar-label">✨ ${T.similar}</span>`;
    c.genBtns = [];
    for (const dir of ['easier', 'same', 'harder']) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'lp-help-btn lp-similar-btn';
      b.textContent = T.similarDir[dir];
      b.title = T.similarTitle[dir];
      b.addEventListener('click', () => generateSimilar(c, dir));
      wrap.appendChild(b);
      c.genBtns.push(b);
    }
    bar.appendChild(wrap);
    c.genBox = document.createElement('div');
    c.genBox.className = 'lp-gen-box';
  }

  const GEN_DIR = {
    easier: 'Make it EASIER than the reference exercise: fewer steps, simpler content or more guidance in the starter code.',
    same: 'Keep the SAME difficulty and concept as the reference exercise, with a fresh context and different content.',
    harder: 'Make it HARDER than the reference exercise by one natural step (one more requirement, step or detail), still within what the course has taught.',
  };
  function parseGen(text, kind) {
    const m = String(text).match(/\{[\s\S]*\}/);
    if (!m) return null;
    try {
      const o = JSON.parse(m[0]);
      if (Array.isArray(o[kind.checksKey])) o[kind.checksKey] = o[kind.checksKey].join('\n');
      for (const k of ['title', 'task', 'starter', 'solution', kind.checksKey]) if (typeof o[k] !== 'string' || !o[k].trim()) return null;
      if (typeof o.hint !== 'string') o.hint = '';
      return o;
    } catch (e) { return null; }
  }
  async function generateSimilar(c, dir) {
    const AI = window.AIFeedback, kind = c.kind;
    const card = document.createElement('div');
    card.className = 'lp-gen-card';
    c.genBox.prepend(card);
    const status = (html, cls = '') => { card.innerHTML = `<div class="lp-gen-status ${cls}">${html}</div>`; };
    const fail = (msg, settings) => {
      status(`<span>⚠️ ${esc(msg)}</span>`, 'lp-gen-error');
      const row = card.querySelector('.lp-gen-status');
      if (settings && AI && AI.openSettings) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'lp-help-btn'; b.textContent = `⚙ ${T.genSettings}`;
        b.onclick = () => AI.openSettings();
        row.appendChild(b);
      }
      const x = document.createElement('button');
      x.type = 'button'; x.className = 'lp-gen-close'; x.textContent = '✕'; x.title = T.genRemove;
      x.onclick = () => card.remove();
      row.appendChild(x);
    };
    if (!AI || !AI.getClient || !kind.available()) { fail(T.genUnavailable); return; }
    const controller = new AbortController();
    let userCancelled = false;
    const started = Date.now();
    const step = (text) => {
      status(`<span class="lp-gen-spinner"></span><span>${esc(text)}</span><span class="lp-gen-time"></span>`);
      const cancel = document.createElement('button');
      cancel.type = 'button'; cancel.className = 'lp-help-btn'; cancel.textContent = T.genCancel;
      cancel.onclick = () => { userCancelled = true; controller.abort(); };
      card.querySelector('.lp-gen-status').appendChild(cancel);
    };
    const clock = setInterval(() => {
      const t = card.querySelector('.lp-gen-time');
      if (t) t.textContent = `${Math.round((Date.now() - started) / 1000)} s`;
    }, 1000);
    step(T.genAsking);
    c.genBtns.forEach(b => { b.disabled = true; });
    try {
      let client;
      try {
        const cfg = AI.loadConfig();
        if (cfg.mode !== 'api') throw Object.assign(new Error(T.genNeedsApi), { code: 'CONFIGURATION' });
        client = AI.getClient();
      } catch (e) { throw Object.assign(e, { code: e.code || 'CONFIGURATION' }); }
      const main = document.querySelector('main.content') || document.body;
      const lesson = (document.title + '\n' + main.innerText).replace(/\n{3,}/g, '\n\n').slice(0, 6000);
      const key = kind.checksKey;
      const user = [
        '## Lesson text (what the learner has seen)', lesson,
        '## Original exercise of this lesson', `Task: ${c.data.task}`, c.data.mode ? `Mode: ${c.data.mode}` : '',
        `Starter:\n${c.data.starter}`, `${key}:\n${c.data.checks}`,
        c.lastGen ? `## Reference exercise (the learner's previously generated one)\nTask: ${c.lastGen.task}\n${key}:\n${c.lastGen[key]}` : '',
        '## What to do', GEN_DIR[dir] + (c.lastGen ? ' Compare with the reference exercise above.' : ' The reference exercise is the original exercise.'),
      ].filter(Boolean).join('\n\n');
      const messages = [{ role: 'system', content: kind.system }, { role: 'user', content: user }];
      const validate = (text) => parseGen(text, kind) ? '' : `Reply with exactly one valid JSON object with the keys title, task, starter, solution, ${key}, hint (all strings).`;
      let gen = null, problem = '';
      for (let attempt = 0; attempt < 2 && !gen; attempt++) {
        if (attempt) step(T.genFixing);
        const reply = await client.complete(messages, { validate, signal: controller.signal, timeoutMs: 120000 });
        const o = parseGen(reply.text, kind);
        if (o) step(T.genChecking);
        problem = o ? await kind.verify(o, c) : 'Invalid JSON.';
        if (problem) console.warn('[lernpfad] generated exercise rejected:', problem, o);
        if (o && !problem) gen = o;
        else {
          messages.push({ role: 'assistant', content: reply.text });
          messages.push({ role: 'user', content: `${problem}\nFix this and reply with the complete corrected JSON object.` });
        }
      }
      if (!gen) throw Object.assign(new Error(T.genFailed), { code: 'VERIFY' });
      c.lastGen = gen;
      step(T.genShowing);
      await renderGen(c, card, gen, dir);
    } catch (e) {
      if (userCancelled) { card.remove(); return; }
      console.error('[lernpfad] creating a new exercise failed:', e);
      const cfgErr = e.code === 'CONFIGURATION' || /api key|base url|model/i.test(e.message || '');
      fail(e.code === 'VERIFY' ? T.genFailed : `${e.message || String(e)}${e.code ? ` (${e.code})` : ''}`, cfgErr);
    } finally {
      clearInterval(clock);
      c.genBtns.forEach(b => { b.disabled = false; });
    }
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch])); }
  async function renderGen(c, card, gen, dir) {
    const n = ++genCount;
    const md = window.AIFeedback && window.AIFeedback.renderMarkdown;
    card.innerHTML = `
      <div class="lp-gen-head"><span class="lp-gen-tag">✨ ${T.genTag} · ${T.similarDir[dir]}</span>
        <strong class="lp-gen-title">${esc(gen.title)}</strong>
        <button type="button" class="lp-gen-close" title="${T.genRemove}">✕</button></div>
      <div class="lp-gen-task">${md ? md(gen.task) : esc(gen.task)}</div>
      <div class="lp-gen-holder"></div>
      <div class="lp-gen-extra">
        ${gen.hint ? `<details><summary>💡 ${T.hint}</summary><p>${esc(gen.hint)}</p></details>` : ''}
        <details><summary>🔑 ${T.solution}</summary><pre><code>${esc(gen.solution)}</code></pre></details>
      </div>`;
    card.querySelector('.lp-gen-close').onclick = () => card.remove();
    await c.kind.render(c, card.querySelector('.lp-gen-holder'), gen, n);
  }

  // ---------------------------------------------------------------- Feedback erst mit eigenem Code
  // Fängt Klicks auf den Feedback-Knopf ab (Capture-Phase, vor ctm-libs), solange im Editor nur der
  // Startcode steht (Kommentare zählen nicht): keine KI-Anfrage, nur ein kurzer Hinweis.
  function meaningful(code, comment) {
    return String(code || '').split('\n').map(l => l.replace(comment, '$1').trim()).filter(Boolean).join('\n');
  }
  function starterOf(cell) {
    if (genStarters[cell.id] != null) return genStarters[cell.id];
    if (cell.classList.contains('py-exercise-cell')) {
      const d = (window.__pyExercises || []).find(e => `py-exercise-${e.id}` === cell.id);
      return d ? d.starter : null;
    }
    try { return JSON.parse(cell.querySelector('.lx-data').textContent).starter; } catch (e) { return null; }
  }
  document.addEventListener('click', (event) => {
    const btn = event.target.closest && event.target.closest('.py-exercise-feedback, .lx-feedback');
    if (!btn) return;
    const cell = btn.closest('.py-exercise-cell, .latex-exercise');
    if (!cell || !window.monaco) return;
    const editor = monaco.editor.getEditors().find(e => cell.contains(e.getDomNode()));
    const starter = starterOf(cell);
    if (!editor || starter == null) return;
    const comment = (kindOf(cell) || KINDS.python).comment;
    if (meaningful(editor.getValue(), comment) !== meaningful(starter, comment)) {
      cell.querySelector('.lp-fb-note')?.remove();
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    let note = cell.querySelector('.lp-fb-note');
    if (!note) {
      note = document.createElement('div');
      note.className = 'lp-fb-note';
      note.setAttribute('role', 'status');
      btn.closest('.py-exercise-buttons, .lx-buttons').after(note);
    }
    note.textContent = `✏️ ${T.fbNeedsCode}`;
    clearTimeout(note.timer);
    note.timer = setTimeout(() => note.remove(), 6000);
  }, true);

  function openHelp(c, item) {
    const r = rec(c.id);
    if (item.kind === 'hint') {
      if (item.n > r.hints + 1) return;
      r.hints = Math.max(r.hints, item.n);
    } else {
      if (!solutionAvailable(c, r)) return;
      if (!r.solved) r.revealed = true;
      r.solutionOpen = true;
    }
    save();
    refreshExercises();
    item.el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' });
  }
  function solutionAvailable(c, r) {
    return r.solved || r.attempts >= SOLUTION_AFTER || r.hints >= c.hints.length && c.hints.length > 0 && r.hints > 0;
  }
  function refreshExercises() {
    for (const c of cells) {
      const r = state.ex[c.id] || { attempts: 0, hints: 0 };
      const info = exIndex[c.id];
      c.el.classList.toggle('lp-solved', !!r.solved);
      const xp = r.solved ? r.xp : info ? info.xp : null;
      c.meta.innerHTML = (r.solved ? `<span class="lp-badge lp-badge-ok">✓ ${T.solved}</span>`
        : r.attempts ? `<span class="lp-badge">${T.attempts(r.attempts)}</span>` : '') +
        (xp != null ? `<span class="lp-ex-xp">⭐ ${xp} XP</span>` : '');
      for (const item of c.items) {
        let open, enabled, title = '';
        if (item.kind === 'hint') {
          open = r.hints >= item.n;
          enabled = item.n <= r.hints + 1;
          if (!enabled) title = T.hintLocked;
        } else {
          open = !!r.solutionOpen;
          enabled = solutionAvailable(c, r);
          if (!enabled) title = T.solutionLocked(Math.max(1, SOLUTION_AFTER - r.attempts));
        }
        item.el.classList.toggle('lp-open', open);
        item.btn.classList.toggle('lp-used', open);
        item.btn.disabled = !enabled || open;
        item.btn.title = title;
      }
    }
    // Lektion komplett?
    const info = pageIndex[here];
    if (info && info.page.exercises.length) {
      const c = count([info.page]);
      let banner = document.querySelector('.lp-lesson-done');
      if (c.done === c.total && !banner) {
        banner = document.createElement('div');
        banner.className = 'lp-lesson-done';
        banner.innerHTML = `<div class="lp-lesson-done-icon">🎉</div><div><strong>${T.lessonDone}</strong><br><span>${T.lessonDoneSub}</span></div>`;
        const main = document.querySelector('main.content');
        const nav = main && main.querySelector('.page-navigation');
        (nav ? nav.parentNode : main || document.body).insertBefore(banner, nav || null);
      }
    }
  }

  // ---------------------------------------------------------------- Kopfbereich einer Lektion
  function lessonHeader() {
    const info = pageIndex[here];
    const header = document.querySelector('#title-block-header');
    if (!info || !header || !info.page.exercises.length) return;
    const strip = document.createElement('div');
    strip.className = 'lp-lesson-strip';
    header.appendChild(strip);
    lessonHeader.el = strip;
    lessonHeader.info = info;
  }
  function refreshLessonHeader() {
    const strip = lessonHeader.el, info = lessonHeader.info;
    if (!strip) return;
    const dots = info.page.exercises.map(e => `<span class="lp-dot${isSolved(e.id) ? ' lp-dot-ok' : ''}"></span>`).join('');
    const prefix = info.area === 'modules' ? `${info.group.icon} ${info.group.short} · ${T.lessonOf(info.i + 1, info.group.pages.length)}` : `${info.group.icon} ${info.group.short}`;
    strip.innerHTML = `<span class="lp-strip-where">${prefix}</span><span class="lp-dots" title="${T.ofLessons(count([info.page]).done, info.page.exercises.length)}">${dots}</span>`;
  }

  // ---------------------------------------------------------------- Navbar & Sidebar
  function refreshNavbar() {
    // rechter Navbar-Eintrag, der auf progress.html zeigt (Quarto übernimmt keine ids für Navbar-Einträge)
    const a = document.querySelector('.navbar-nav.ms-auto a.nav-link[href$="progress.html"]');
    if (!a) return;
    const s = stats();
    const pct = course ? Math.round(count(s.allPages).pct * 100) : 0;
    a.classList.add('lp-navstats');
    a.innerHTML = `<span class="lp-nav-item" title="${T.streak}">🔥 ${s.streak}</span>` +
      `<span class="lp-nav-item" title="${T.xp}">⭐ ${s.xp}</span>` +
      `<span class="lp-nav-progress" title="${T.overall}: ${pct}%"><span style="width:${pct}%"></span></span>`;
  }
  function refreshSidebar() {
    if (!course) return;
    for (const a of document.querySelectorAll('#quarto-sidebar a[href]')) {
      const p = sitePath(a.getAttribute('href'));
      const info = p && pageIndex[p];
      let mark = a.querySelector('.lp-side-mark');
      if (!info || !info.page.exercises.length) {
        // Modul-Übersichtsseite: kleiner Balken
        const group = p && [...course.modules, ...course.practice].find(g => g.path === p);
        if (!group) continue;
        const c = count(group.pages);
        if (!mark) { mark = document.createElement('span'); mark.className = 'lp-side-mark lp-side-bar'; a.appendChild(mark); }
        mark.innerHTML = `<span style="width:${Math.round(c.pct * 100)}%"></span>`;
        mark.title = T.ofLessons(c.done, c.total);
        continue;
      }
      const c = count([info.page]);
      if (!mark) { mark = document.createElement('span'); mark.className = 'lp-side-mark'; a.appendChild(mark); }
      mark.className = 'lp-side-mark' + (c.done === c.total ? ' lp-side-done' : c.done ? ' lp-side-partial' : '');
      mark.textContent = c.done === c.total ? '✓' : c.done ? `${c.done}/${c.total}` : '';
    }
  }

  // ---------------------------------------------------------------- Übersichten (Startseite, Lernen, Üben)
  function nextPage() {
    for (const m of course.modules) for (const p of m.pages) if (p.exercises.some(e => !isSolved(e.id))) return p;
    return null;
  }
  function ring(pct, size = 120) {
    const r = size / 2 - 8, c = 2 * Math.PI * r;
    return `<svg class="lp-ring" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="lp-ring-bg"/>
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="lp-ring-fg" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
      <text x="50%" y="50%" dominant-baseline="central" text-anchor="middle">${Math.round(pct * 100)}%</text></svg>`;
  }
  function rankLine(s) {
    const next = RANK_XP[s.rank + 1];
    const lo = RANK_XP[s.rank];
    const pct = next ? (s.xp - lo) / (next - lo) : 1;
    return `<div class="lp-rank"><div class="lp-rank-name">${T.ranks[s.rank]}</div>
      <div class="lp-bar"><span style="width:${Math.round(pct * 100)}%"></span></div>
      <div class="lp-muted">${next ? T.rankNext(next - s.xp, T.ranks[s.rank + 1]) : T.rankMax}</div></div>`;
  }
  function groupCard(g, open) {
    const c = count(g.pages);
    const status = c.total && c.done === c.total ? 'done' : c.done ? 'progress' : 'new';
    const label = { done: T.done, progress: T.inProgress, new: T.new }[status];
    const lessons = open ? `<ol class="lp-card-lessons">${g.pages.map(p => {
      const pc = count([p]);
      const cls = pc.total && pc.done === pc.total ? 'lp-l-done' : pc.done ? 'lp-l-partial' : '';
      return `<li class="${cls}"><a href="${url(p.path)}">${p.title}</a><span>${pc.total ? `${pc.done}/${pc.total}` : ''}</span></li>`;
    }).join('')}</ol>` : '';
    return `<div class="lp-card lp-card-${status}">
      <a class="lp-card-main" href="${g.path ? url(g.path) : '#'}">
        <div class="lp-card-icon">${g.icon}</div>
        <div class="lp-card-body"><div class="lp-card-title">${g.title}</div><div class="lp-muted">${g.description || ''}</div></div>
        <div class="lp-card-state"><span class="lp-badge lp-badge-${status}">${label}</span></div>
      </a>
      <div class="lp-bar"><span style="width:${Math.round(c.pct * 100)}%"></span></div>
      <div class="lp-card-foot lp-muted">${g.pages.length} ${T.lessons} · ${T.ofLessons(c.done, c.total)}</div>
      ${lessons}</div>`;
  }
  function renderDashboard() {
    const el = document.getElementById('lp-dashboard');
    if (!el) return;
    const s = stats();
    const c = count(s.allPages);
    const next = nextPage();
    const achieved = Object.keys(state.achievements).length;
    el.innerHTML = `<div class="lp-hero">
        ${ring(c.pct)}
        <div class="lp-hero-main">
          ${rankLine(s)}
          <div class="lp-hero-tiles">
            <div class="lp-tile"><b>⭐ ${s.xp}</b><span>${T.xp}</span></div>
            <div class="lp-tile"><b>🔥 ${s.streak}</b><span>${T.streak}</span></div>
            <div class="lp-tile"><b>🏆 ${achieved}/${course.achievements.length}</b><span>${T.achievements}</span></div>
          </div>
          ${next ? `<a class="btn btn-primary lp-continue" href="${url(next.path)}">${c.done ? T.cont : T.start} → <span>${next.title}</span></a>`
                 : `<div class="lp-alldone">🎓 ${T.allDone}</div>`}
        </div></div>
      <div class="lp-path">${course.modules.map(m => groupCard(m, false)).join('')}</div>`;
  }
  function renderGroupList(id, area) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = `<div class="lp-path">${course[area].map(g => groupCard(g, true)).join('')}</div>`;
  }
  // Übersichtsseite eines einzelnen Moduls / einer Übungsstufe
  function renderThisGroup() {
    const el = document.getElementById('lp-this-module');
    const g = el && [...course.modules, ...course.practice].find(x => x.path === here);
    if (g) el.innerHTML = `<div class="lp-path">${groupCard(g, true)}</div>`;
  }

  // ---------------------------------------------------------------- Fortschrittsseite
  function renderProgressPage() {
    const tiles = document.getElementById('lp-stats');
    if (tiles) {
      const s = stats();
      const c = count(s.allPages);
      tiles.innerHTML = `<div class="lp-hero">${ring(c.pct)}<div class="lp-hero-main">${rankLine(s)}
        <div class="lp-hero-tiles">
          <div class="lp-tile"><b>${s.solved}</b><span>${T.exercisesSolved}</span></div>
          <div class="lp-tile"><b>⭐ ${s.xp}</b><span>${T.xp}</span></div>
          <div class="lp-tile"><b>🔥 ${s.streak}</b><span>${T.streak}</span></div>
          <div class="lp-tile"><b>🎯 ${s.firstTry}</b><span>${T.firstTry}</span></div>
        </div></div></div>`;
    }
    const heat = document.getElementById('lp-heatmap');
    if (heat) {
      const weeks = 20;
      const start = new Date(); start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - (weeks - 1) * 7);
      let cells = '';
      for (let w = 0; w < weeks; w++) {
        cells += '<div class="lp-heat-col">';
        for (let k = 0; k < 7; k++) {
          const day = new Date(start); day.setDate(start.getDate() + w * 7 + k);
          const n = state.days[today(day)] || 0;
          const lvl = day > new Date() ? 'x' : n === 0 ? 0 : n < 3 ? 1 : n < 6 ? 2 : 3;
          cells += `<span class="lp-heat lp-heat-${lvl}" title="${today(day)}: ${n}"></span>`;
        }
        cells += '</div>';
      }
      heat.innerHTML = `<div class="lp-heat-grid">${cells}</div>
        <div class="lp-heat-legend lp-muted">${T.less} <span class="lp-heat lp-heat-0"></span><span class="lp-heat lp-heat-1"></span><span class="lp-heat lp-heat-2"></span><span class="lp-heat lp-heat-3"></span> ${T.more}</div>`;
    }
    const ach = document.getElementById('lp-achievements');
    if (ach) {
      ach.innerHTML = `<div class="lp-ach-grid">${course.achievements.map(a => {
        const got = state.achievements[a.id];
        const hidden = a.secret && !got;
        return `<div class="lp-ach ${got ? 'lp-ach-got' : ''}">
          <div class="lp-ach-icon">${hidden ? '❔' : a.icon}</div>
          <div><div class="lp-ach-title">${hidden ? T.secret : a.title}</div>
          <div class="lp-muted">${hidden ? T.secretDesc : a.description}</div>
          ${got ? `<div class="lp-ach-date">${new Date(got).toLocaleDateString(lang)}</div>` : ''}</div></div>`;
      }).join('')}</div>`;
    }
    const data = document.getElementById('lp-data');
    if (data && !data.dataset.ready) {
      data.dataset.ready = '1';
      data.innerHTML = `<button type="button" class="btn btn-outline-primary" data-a="export">⬇ ${T.export}</button>
        <label class="btn btn-outline-primary mb-0">⬆ ${T.import}<input type="file" accept="application/json" hidden></label>
        <button type="button" class="btn btn-outline-danger" data-a="reset">${T.reset}</button>`;
      data.querySelector('[data-a=export]').onclick = () => {
        const blob = new Blob([JSON.stringify(state, null, 1)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${CONF.key || 'python-path'}-progress-${today()}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      };
      data.querySelector('input[type=file]').onchange = async (e) => {
        try {
          const other = JSON.parse(await e.target.files[0].text());
          if (!other || other.v !== 1 || typeof other.ex !== 'object') throw new Error();
          merge(other);
          toast('✓', T.importOk, 'xp');
        } catch (err) { toast('⚠', T.importFail, 'error'); }
        e.target.value = '';
      };
      data.querySelector('[data-a=reset]').onclick = () => {
        if (!confirm(T.resetConfirm)) return;
        state = emptyState(); save(); refreshAll();
      };
    }
  }
  // Import: zusammenführen statt überschreiben (gelöst bleibt gelöst, ältestes Datum gewinnt)
  function merge(o) {
    for (const [id, r] of Object.entries(o.ex || {})) {
      const m = rec(id);
      if (r.solved && (!m.solved || r.solved < m.solved)) Object.assign(m, r);
      else if (!m.solved) { m.attempts = Math.max(m.attempts, r.attempts || 0); m.hints = Math.max(m.hints, r.hints || 0); m.revealed = m.revealed || !!r.revealed; }
    }
    for (const [d, n] of Object.entries(o.days || {})) state.days[d] = Math.max(state.days[d] || 0, n);
    for (const [id, t] of Object.entries(o.achievements || {})) if (!state.achievements[id] || t < state.achievements[id]) state.achievements[id] = t;
    save(); checkAchievements(false); refreshAll();
  }

  // ---------------------------------------------------------------- Toasts & Konfetti
  function toast(title, sub, kind) {
    let box = document.querySelector('.lp-toasts');
    if (!box) { box = document.createElement('div'); box.className = 'lp-toasts'; box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
    const t = document.createElement('div');
    t.className = `lp-toast lp-toast-${kind || 'info'}`;
    t.innerHTML = `<strong>${title}</strong>${sub ? `<span>${sub}</span>` : ''}`;
    box.appendChild(t);
    setTimeout(() => t.classList.add('lp-toast-out'), 3800);
    setTimeout(() => t.remove(), 4300);
  }
  function confetti() {
    if (reduceMotion) return;
    const cv = document.createElement('canvas');
    cv.className = 'lp-confetti';
    cv.width = innerWidth; cv.height = innerHeight;
    document.body.appendChild(cv);
    const ctx = cv.getContext('2d');
    const colors = ['#3776ab', '#ffd43b', '#4caf50', '#ff7043', '#ab47bc'];
    const parts = Array.from({ length: 120 }, () => ({
      x: innerWidth / 2 + (Math.random() - 0.5) * 200, y: innerHeight * 0.35,
      vx: (Math.random() - 0.5) * 12, vy: -Math.random() * 12 - 4,
      s: 4 + Math.random() * 5, c: colors[Math.floor(Math.random() * colors.length)], r: Math.random() * 6,
    }));
    let frame = 0;
    (function step() {
      ctx.clearRect(0, 0, cv.width, cv.height);
      for (const p of parts) {
        p.vy += 0.35; p.x += p.vx; p.y += p.vy; p.r += 0.1;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c;
        ctx.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * 0.6); ctx.restore();
      }
      if (++frame < 110) requestAnimationFrame(step); else cv.remove();
    })();
  }

  // ---------------------------------------------------------------- Start
  function refreshAll() {
    refreshExercises();
    if (!course) return;
    refreshLessonHeader();
    refreshNavbar();
    refreshSidebar();
    renderDashboard();
    renderGroupList('lp-modules', 'modules');
    renderGroupList('lp-practice', 'practice');
    renderThisGroup();
    renderProgressPage();
  }

  // Andere Tabs derselben Website: Fortschritt live übernehmen
  window.addEventListener('storage', (e) => { if (e.key === KEY) { state = load(); refreshAll(); } });

  // ---------------------------------------------------------------- Seitenleisten ein-/ausklappen
  // Zustand gilt seitenübergreifend (eigener Schlüssel, nicht Teil des Lernfortschritts).
  function setupLayoutToggles() {
    const LKEY = 'lernpfad:layout';
    let layout = {};
    try { layout = JSON.parse(localStorage.getItem(LKEY)) || {}; } catch (e) { /* egal */ }
    const hasSidebar = !!document.querySelector('#quarto-sidebar .sidebar-menu-container');
    const hasToc = !!document.querySelector('#quarto-margin-sidebar nav#TOC');
    const apply = () => {
      document.body.classList.toggle('lp-hide-sidebar', !!layout.sidebar);
      document.body.classList.toggle('lp-hide-toc', !!layout.toc);
      if (left) { left.textContent = layout.sidebar ? '›' : '‹'; left.title = layout.sidebar ? T.showNav : T.hideNav; }
      if (right) { right.textContent = layout.toc ? '‹' : '›'; right.title = layout.toc ? T.showToc : T.hideToc; }
    };
    const make = (side, key) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `lp-toggle lp-toggle-${side}`;
      b.addEventListener('click', () => {
        layout[key] = !layout[key];
        try { localStorage.setItem(LKEY, JSON.stringify(layout)); } catch (e) { /* egal */ }
        apply();
        // Monaco-Editoren an die neue Breite anpassen, sobald die Animation fertig ist
        setTimeout(() => window.dispatchEvent(new Event('resize')), 300);
      });
      document.body.appendChild(b);
      return b;
    };
    const left = hasSidebar ? make('left', 'sidebar') : null;
    const right = hasToc ? make('right', 'toc') : null;
    if (!hasToc) document.body.classList.add('lp-no-toc');
    apply();
  }

  setupLayoutToggles();
  setupExercises();
  refreshExercises();
  fetch(url('course.json'))
    .then(r => r.json())
    .then(data => {
      course = data;
      indexCourse();
      if (here && pageIndex[here]) { state.visits[here] = new Date().toISOString(); save(); }
      lessonHeader();
      checkAchievements(false);
      refreshAll();
    })
    .catch(err => console.warn('[lernpfad] course.json konnte nicht geladen werden', err));
})();

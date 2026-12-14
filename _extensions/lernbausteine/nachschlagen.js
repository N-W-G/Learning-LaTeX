// nachschlagen.js – Seitenleiste zum Nachschlagen (Teil von lernbausteine):
//  • „Bisher im Kapitel“: das Wichtigste aus den vorherigen Lektionen des aktuellen Kapitels
//    (alles vor der ersten Aufgabe – oder nur Blöcke, die zu kapitel-inhalt passen, z. B. .merke)
//  • Reiter aus einer Nachschlage-Seite (## = Reiter, ### = Eintrag, {ab="9"} = ab Stufe 9)
//  • [Begriff]{.begriff} im Text zeigt die Erklärung des gleichnamigen Eintrags
(() => {
  'use strict';
  const metaEl = document.querySelector('meta[name="lb-nachschlagen"]');
  if (!metaEl) return;
  let conf = {};
  try { conf = JSON.parse(metaEl.content); } catch (e) { return; }
  const en = (document.documentElement.lang || '').toLowerCase().startsWith('en');
  const stufeName = conf.stufeName || (en ? 'grade' : 'Klasse');
  const T = en ? {
    button: conf.titel || 'Look up', title: conf.titel || 'Look up', search: 'Search …', close: 'Close',
    none: 'Nothing found.', upTo: n => `Up to ${stufeName} ${n}`, from: n => `from ${stufeName} ${n}`,
    locked: 'Not allowed in this test – available after you hand in.', page: 'Open as page', loading: 'Loading …',
    error: 'Could not load the reference.', notFound: 'No entry for this term yet.', more: 'More in the reference',
    chapter: conf.kapitelTitel || 'This chapter so far', chapterEmpty: 'This is the first lesson of the chapter – nothing to look back at yet.',
    open: 'open lesson',
  } : {
    button: conf.titel || 'Nachschlagen', title: conf.titel || 'Nachschlagen', search: 'Suchen …', close: 'Schließen',
    none: 'Nichts gefunden.', upTo: n => `Bis ${stufeName} ${n}`, from: n => `ab ${stufeName === 'Klasse' ? 'Kl.' : stufeName} ${n}`,
    locked: 'In diesem Test nicht erlaubt – nach der Abgabe wieder frei.', page: 'Als Seite öffnen', loading: 'Wird geladen …',
    error: 'Nachschlagen konnte nicht geladen werden.', notFound: 'Zu diesem Begriff gibt es noch keinen Eintrag.', more: 'Mehr dazu beim Nachschlagen',
    chapter: conf.kapitelTitel || 'Bisher im Kapitel', chapterEmpty: 'Das ist die erste Lektion des Kapitels – noch nichts zum Zurückschauen.',
    open: 'Lektion öffnen',
  };
  const offset = (document.querySelector('meta[name="quarto:offset"]') || {}).content || './';
  const pageUrl = conf.seite ? new URL(offset + conf.seite, location.href) : null;
  const here = new URL(location.href);
  const onRefPage = pageUrl && here.pathname === pageUrl.pathname;
  let level = null;
  if (conf.stufe) {
    // Quarto schreibt pfadartige Einstellungen relativ um (learn/ -> ../../learn/)
    const esc = conf.stufe.replace(/^(\.\.?\/)+/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = location.pathname.match(new RegExp(esc + '(\\d+)'));
    if (m) level = +m[1];
  }
  const locked = () => conf.hilfsmittel === 'keine' && !document.querySelector('.lp-test.lp-test-graded');
  const EXERCISE = '[class*="exercise-cell"], .lp-exercise, .lp-test, .lp-help';

  let mathjaxSrc = null, mathjaxLoading = null;
  // ── Hilfen zum Einlesen fremder Seiten ────────────────────────────────
  async function fetchDoc(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(r.status);
    const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
    // Links/Bilder relativ zur geladenen Seite auflösen, IDs entfernen (sonst doppelt auf dieser Seite)
    for (const a of doc.querySelectorAll('a[href]')) a.setAttribute('href', new URL(a.getAttribute('href'), url).href);
    for (const img of doc.querySelectorAll('img[src]')) img.setAttribute('src', new URL(img.getAttribute('src'), url).href);
    for (const el of doc.querySelectorAll('main [id]')) if (!el.matches('section')) el.removeAttribute('id');
    // MathJax-Adresse merken: Seiten ohne eigene Formeln laden MathJax nicht
    const mj = [...doc.querySelectorAll('script[src]')].find(s => /mathjax/i.test(s.getAttribute('src')));
    if (mj && !mathjaxSrc) mathjaxSrc = new URL(mj.getAttribute('src'), url).href;
    for (const b of doc.querySelectorAll('.code-copy-button, .anchorjs-link, script, [hidden], .ctm-save-bar')) b.remove();
    return doc;
  }
  const mainOf = doc => doc.querySelector('main') || doc.body;

  // ── Nachschlage-Seite ─────────────────────────────────────────────────
  let refPromise = null;
  function loadRef() {
    if (!pageUrl) return Promise.resolve([]);
    if (!refPromise) {
      refPromise = fetchDoc(pageUrl).then(doc => [...mainOf(doc).querySelectorAll('section.level2')].map(sec => ({
        title: sec.querySelector(':scope > h2')?.textContent.trim() || '',
        intro: [...sec.children].filter(c => !c.matches('h2, section')).map(c => c.outerHTML).join(''),
        entries: [...sec.querySelectorAll(':scope > section.level3')].map(e => {
          const h = e.querySelector(':scope > h3');
          const title = h ? h.textContent.trim() : '';
          return { title, ab: e.dataset.ab ? +e.dataset.ab : null,
                   body: [...e.children].filter(c => c !== h).map(c => c.outerHTML).join(''),
                   short: e.textContent.trim().length - title.length < 200,
                   text: (title + ' ' + e.textContent).toLowerCase() };
        }),
      })));
    }
    return refPromise;
  }

  // ── Bisher im Kapitel ─────────────────────────────────────────────────
  // Lektionen = Links der Seitenleiste im selben Ordner wie diese Seite (ohne index), in Leistenreihenfolge.
  // kapitelEbenen: 1 = eigener Ordner, 2 = auch Nachbarordner im übergeordneten Ordner (z. B. ganze Klasse).
  const chapterDir = p => p.replace(/[^/]*$/, '').split('/').slice(0, -(+conf.kapitelEbenen || 1)).join('/') + '/';
  function earlierLessons() {
    const dir = chapterDir(here.pathname);
    const seen = new Set(), list = [];
    for (const a of document.querySelectorAll('#quarto-sidebar a[href]')) {
      const u = new URL(a.getAttribute('href'), location.href);
      if (u.origin !== here.origin || seen.has(u.pathname)) continue;
      seen.add(u.pathname);
      if (chapterDir(u.pathname) !== dir || /\/index\.html$|\/$/.test(u.pathname)) continue;
      list.push({ url: u.href.split('#')[0], path: u.pathname, title: a.textContent.trim() });
    }
    const i = list.findIndex(l => l.path === here.pathname);
    return i < 0 ? [] : list.slice(0, i);
  }
  function extract(doc) {
    const main = mainOf(doc);
    if (conf.kapitelInhalt) return [...main.querySelectorAll(conf.kapitelInhalt)].map(e => e.outerHTML).join('');
    const out = [];
    for (const c of main.children) {
      if (c.matches('header, #title-block-header, script, style, nav')) continue;
      if (c.matches(EXERCISE) || c.querySelector(EXERCISE)) break;
      out.push(c.outerHTML);
    }
    return out.join('');
  }
  let chapterPromise = null;
  function loadChapter() {
    if (!conf.kapitel) return Promise.resolve(null);
    if (!chapterPromise) {
      const lessons = earlierLessons();
      chapterPromise = Promise.all(lessons.map(l => fetchDoc(l.url).then(doc => {
        const body = extract(doc);
        const tmp = document.createElement('div');
        tmp.innerHTML = body;
        const title = mainOf(doc).querySelector('h1.title')?.textContent.trim() || l.title;
        return body ? { title, href: l.url, ab: null, body, text: (title + ' ' + tmp.textContent).toLowerCase() } : null;
      }).catch(() => null))).then(entries => ({
        title: T.chapter, chapter: true, intro: '', entries: entries.filter(Boolean).reverse(), // zuletzt gelernt zuerst
      }));
    }
    return chapterPromise;
  }
  // leerer Rückblick wird nur gezeigt, wenn es sonst nichts gibt
  const loadAll = () => Promise.all([loadChapter(), loadRef()]).then(([ch, ref]) =>
    (ch && (ch.entries.length || !ref.length) ? [ch] : []).concat(ref));

  function loadMathJax() {
    if (!mathjaxLoading) {
      mathjaxLoading = new Promise(res => {
        window.MathJax = window.MathJax || { startup: { typeset: false } };
        const s = document.createElement('script');
        s.src = mathjaxSrc; s.async = true;
        s.onload = () => (MathJax.startup && MathJax.startup.promise ? MathJax.startup.promise : Promise.resolve()).then(res, res);
        s.onerror = res;
        document.head.append(s);
      });
    }
    return mathjaxLoading;
  }
  function typeset(root) {
    if (!(window.MathJax && MathJax.typesetPromise) && !window.renderMathInElement && mathjaxSrc && root.querySelector('.math'))
      return loadMathJax().then(() => window.MathJax && MathJax.typesetPromise ? MathJax.typesetPromise([root]).catch(() => {}) : null);
    if (window.MathJax && MathJax.typesetPromise) return MathJax.typesetPromise([root]).catch(() => {});
    if (window.renderMathInElement) window.renderMathInElement(root);
    return Promise.resolve();
  }
  // Code-Hervorhebung der geladenen Seiten nutzt dieselben Quarto-Klassen → passt automatisch.

  // ── Knopf und Leiste ─────────────────────────────────────────────────
  if (!onRefPage) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ns-fab';
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.innerHTML = `<span aria-hidden="true">📖</span><span class="ns-fab-text">${T.button}</span>`;
    btn.addEventListener('click', () => open());
    document.body.append(btn);
    const sync = () => {
      const l = locked();
      btn.classList.toggle('ns-locked', l);
      btn.title = l ? T.locked : T.title;
      btn.setAttribute('aria-label', l ? `${T.button} – ${T.locked}` : T.button);
    };
    sync();
    if (conf.hilfsmittel === 'keine') new MutationObserver(sync).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
  }

  let panel = null;
  const state = { tab: 0, q: '', all: level == null };
  function build() {
    panel = document.createElement('div');
    panel.className = 'ns-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', T.title);
    panel.innerHTML = `
      <div class="ns-backdrop"></div>
      <aside class="ns-drawer">
        <header class="ns-top">
          <strong class="ns-title">📖 ${T.title}</strong>
          ${pageUrl ? `<a class="ns-page" href="${pageUrl.href}">${T.page} ↗</a>` : ''}
          <button type="button" class="ns-close" aria-label="${T.close}">✕</button>
        </header>
        <div class="ns-tools">
          <input type="search" class="ns-search" placeholder="${T.search}" aria-label="${T.search}">
          ${level != null && pageUrl ? `<label class="ns-level"><input type="checkbox"> ${T.upTo(level)}</label>` : ''}
        </div>
        <nav class="ns-tabs" role="tablist"></nav>
        <div class="ns-content" tabindex="-1"><p class="ns-muted">${T.loading}</p></div>
      </aside>`;
    document.body.append(panel);
    panel.querySelector('.ns-backdrop').addEventListener('click', close);
    panel.querySelector('.ns-close').addEventListener('click', close);
    panel.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    const search = panel.querySelector('.ns-search');
    search.addEventListener('input', () => { state.q = search.value.trim().toLowerCase(); render(); });
    const lv = panel.querySelector('.ns-level input');
    if (lv) { lv.checked = !state.all; lv.addEventListener('change', () => { state.all = !lv.checked; render(); }); }
  }
  let lastFocus = null;
  function open(targetTitle) {
    if (locked()) { flash(T.locked); return; }
    if (!panel) build();
    lastFocus = document.activeElement;
    panel.classList.add('ns-open');
    document.documentElement.classList.add('ns-noscroll');
    loadAll().then(tabs => {
      if (targetTitle) {
        const t = targetTitle.toLowerCase();
        tabs.forEach((tab, i) => { if (!tab.chapter && tab.entries.some(e => e.title.toLowerCase() === t)) state.tab = i; });
        state.q = t; panel.querySelector('.ns-search').value = targetTitle;
      }
      render();
    }).catch(() => { panel.querySelector('.ns-content').innerHTML = `<p class="ns-muted">${T.error}</p>`; });
    setTimeout(() => panel.querySelector('.ns-search').focus(), 50);
  }
  function close() {
    if (!panel) return;
    panel.classList.remove('ns-open');
    document.documentElement.classList.remove('ns-noscroll');
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function render() {
    loadAll().then(tabs => {
      const nav = panel.querySelector('.ns-tabs');
      const visible = e => (state.all || e.ab == null || e.ab <= level) && (!state.q || e.text.includes(state.q));
      nav.innerHTML = tabs.map((t, i) => {
        const n = t.entries.filter(visible).length;
        return `<button type="button" role="tab" aria-selected="${i === state.tab}" data-i="${i}"${t.chapter ? ' class="ns-tab-chapter"' : ''}>${t.chapter ? '🧭 ' : ''}${t.title}${state.q ? ` <span class="ns-count">${n}</span>` : ''}</button>`;
      }).join('');
      nav.hidden = tabs.length < 2;
      nav.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { state.tab = +b.dataset.i; render(); }));
      const tab = tabs[state.tab] || tabs[0];
      const box = panel.querySelector('.ns-content');
      if (!tab) { box.innerHTML = `<p class="ns-muted">${T.error}</p>`; return; }
      const list = tab.entries.filter(visible);
      const empty = tab.chapter && !tab.entries.length ? T.chapterEmpty : T.none;
      box.innerHTML = (state.q ? '' : tab.intro) + (list.length ? list.map(e => `
        <details class="ns-entry${tab.chapter ? ' ns-lesson' : ''}"${state.q || e.short || list.length <= 3 ? ' open' : ''}>
          <summary><span>${e.title}</span>${e.ab != null ? `<span class="ns-ab">${T.from(e.ab)}</span>` : ''}</summary>
          <div class="ns-body">${e.body}${e.href ? `<p class="ns-open-lesson"><a href="${e.href}">${T.open} →</a></p>` : ''}</div>
        </details>`).join('') : `<p class="ns-muted">${empty}</p>`);
      typeset(box);
    });
  }
  function flash(msg) {
    let n = document.querySelector('.ns-flash');
    if (!n) { n = document.createElement('div'); n.className = 'ns-flash'; n.setAttribute('role', 'status'); document.body.append(n); }
    n.textContent = `🔒 ${msg}`;
    n.classList.add('show');
    clearTimeout(n.t);
    n.t = setTimeout(() => n.classList.remove('show'), 3200);
  }

  // ── Begriffe im Text: [Hypotenuse]{.begriff} ─────────────────────────
  const terms = [...document.querySelectorAll('span.begriff')];
  if (terms.length) {
    let pop = null;
    const hide = () => { if (pop) { pop.remove(); pop = null; } };
    document.addEventListener('click', e => { if (pop && !pop.contains(e.target) && !e.target.closest('span.begriff')) hide(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
    for (const span of terms) {
      span.tabIndex = 0;
      span.setAttribute('role', 'button');
      const show = () => {
        hide();
        if (locked()) { flash(T.locked); return; }
        const want = (span.dataset.ziel || span.textContent).trim();
        pop = document.createElement('div');
        pop.className = 'ns-pop';
        pop.setAttribute('role', 'tooltip');
        pop.innerHTML = `<p class="ns-muted">${T.loading}</p>`;
        document.body.append(pop);
        const place = () => {
          if (!pop) return;
          const r = span.getBoundingClientRect();
          const w = Math.min(340, window.innerWidth - 16);
          pop.style.width = w + 'px';
          pop.style.left = Math.max(8, Math.min(r.left + scrollX, scrollX + window.innerWidth - w - 8)) + 'px';
          pop.style.top = (r.bottom + scrollY + 6) + 'px';
        };
        place();
        loadRef().then(tabs => {
          if (!pop) return;
          let found = null;
          for (const t of tabs) for (const e of t.entries) if (!found && e.title.toLowerCase() === want.toLowerCase()) found = e;
          pop.innerHTML = found
            ? `<strong class="ns-pop-title">${found.title}</strong><div class="ns-body">${found.body}</div>
               <button type="button" class="ns-pop-more">${T.more} →</button>`
            : `<p class="ns-muted">${T.notFound}</p>`;
          pop.querySelector('.ns-pop-more')?.addEventListener('click', () => { const t = found.title; hide(); open(t); });
          typeset(pop).then(place);
        }).catch(() => { if (pop) pop.innerHTML = `<p class="ns-muted">${T.error}</p>`; });
      };
      span.addEventListener('click', e => { e.preventDefault(); show(); });
      span.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(); } });
    }
  }
})();

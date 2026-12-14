// imbild.js – „Im Bild“: mehrere Beispiele zum Durchblättern + weitere Beispiele per KI (Teil von lernbausteine).
// Markup: .ib-beispiele > .ib-bsp (je Bild/SVG + .bsp-cap), daneben .be-text.
// Der KI-Knopf erscheint nur, wenn die Seite window.AIFeedback (ctm-libs/feedback) anbietet.
(function () {
  'use strict';
  let conf = {};
  try { conf = JSON.parse(document.querySelector('meta[name="lernbausteine"]')?.content || '{}'); } catch (e) { /* egal */ }
  const en = (document.documentElement.lang || '').toLowerCase().startsWith('en');
  let stufe = '';
  if (conf.stufe) {
    const esc = conf.stufe.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    stufe = (location.pathname.match(new RegExp(esc + '(\\d+)')) || [])[1] || '';
  }
  const fach = conf.fach || (en ? 'the subject' : 'dem Fach');
  const T = en ? {
    prev: 'Previous example', next: 'Next example', pos: (i, n) => `Example ${i} of ${n}`,
    ki: '✨ New example (AI)', kiTitle: 'The AI makes up another example (needs your own API key, see the gear icon)',
    noAi: 'AI is not available on this page.', needKey: 'First enter your API key in the gear menu (Settings → AI).',
    thinking: 'The AI is thinking …', badge: 'AI example – please check it yourself', failed: 'That did not work: ',
    system: () => `You are a teacher for ${fach}${stufe ? ` writing for grade ${stufe}` : ''}. Invent exactly ONE new, concrete example ` +
      'for the given concept and work it through briefly. Answer in English in Markdown, formulas in $...$, at most 6 short lines, ' +
      'no heading, no introduction, no picture. Describe the situation in words so it can be imagined or sketched. Make sure every number is correct.',
    user: (seite, begriff, erkl, bisher) => `Page: ${seite}\nConcept: ${begriff}\n\nExplanation on the page:\n${erkl}\n\n` +
      `These examples already exist (use other numbers and another situation):\n- ${bisher.join('\n- ')}`,
  } : {
    prev: 'Vorheriges Beispiel', next: 'Nächstes Beispiel', pos: (i, n) => `Beispiel ${i} von ${n}`,
    ki: '✨ Neues Beispiel (KI)', kiTitle: 'Die KI erfindet ein weiteres Beispiel (eigener API-Schlüssel nötig, siehe Zahnrad)',
    noAi: 'Die KI ist auf dieser Seite nicht verfügbar.', needKey: 'Trage zuerst im Zahnrad (Einstellungen → KI) deinen API-Schlüssel ein.',
    thinking: 'Die KI denkt nach …', badge: 'KI-Beispiel – bitte selbst nachrechnen', failed: 'Das hat nicht geklappt: ',
    system: () => `Du bist Lehrkraft für ${fach} an einer Schule in NRW${stufe ? ` und schreibst für Klasse ${stufe}` : ''}. ` +
      'Erfinde genau EIN neues, konkretes Beispiel zum angegebenen Begriff und rechne bzw. erkläre es kurz vor. ' +
      'Antworte auf Deutsch in Markdown, Formeln in $...$, höchstens 6 kurze Zeilen, ohne Überschrift, ohne Einleitung, ohne Bild. ' +
      'Beschreibe die Lage in Worten so, dass man sie sich vorstellen oder skizzieren kann. Achte darauf, dass alle Zahlen stimmen.',
    user: (seite, begriff, erkl, bisher) => `Seite: ${seite}\nBegriff: ${begriff}\n\nErklärung auf der Seite:\n${erkl}\n\n` +
      `Diese Beispiele gibt es schon (nimm andere Zahlen und eine andere Situation):\n- ${bisher.join('\n- ')}`,
  };

  function setup(box) {
    const items = () => [...box.querySelectorAll(':scope > .ib-bsp')];
    let i = 0;
    const nav = document.createElement('div');
    nav.className = 'bsp-nav';
    nav.innerHTML = `<button type="button" class="bsp-prev" aria-label="${T.prev}">‹</button>` +
      '<span class="bsp-pos" aria-live="polite"></span>' +
      `<button type="button" class="bsp-next" aria-label="${T.next}">›</button>` +
      `<button type="button" class="bsp-ki" title="${T.kiTitle}" hidden>${T.ki}</button>`;
    box.append(nav);
    const pos = nav.querySelector('.bsp-pos');
    function show(n) {
      const all = items();
      i = (n + all.length) % all.length;
      all.forEach((el, k) => { el.hidden = k !== i; });
      pos.textContent = T.pos(i + 1, all.length);
      nav.querySelector('.bsp-prev').disabled = nav.querySelector('.bsp-next').disabled = all.length < 2;
      nav.hidden = all.length < 2 && nav.querySelector('.bsp-ki').hidden;
    }
    nav.querySelector('.bsp-prev').onclick = () => show(i - 1);
    nav.querySelector('.bsp-next').onclick = () => show(i + 1);
    nav.querySelector('.bsp-ki').onclick = () => kiBeispiel(box, nav, items, show);
    show(0);
    box._ibShow = () => show(i);
  }

  async function kiBeispiel(box, nav, items, show) {
    const F = window.AIFeedback;
    const btn = nav.querySelector('.bsp-ki');
    const status = nav.querySelector('.bsp-status') || nav.appendChild(Object.assign(document.createElement('span'), { className: 'bsp-status' }));
    status.textContent = '';
    if (!F || !F.getClient) { status.textContent = T.noAi; return; }
    const cfg = F.loadConfig();
    if (cfg.mode !== 'api' || !cfg.apiKey) {
      status.textContent = T.needKey;
      F.openSettings && F.openSettings();
      return;
    }
    const pane = box.closest('.tab-pane');
    const reiter = pane && document.querySelector('[data-bs-target="#' + pane.id + '"], [href="#' + pane.id + '"]');
    // Text mit Formeln als $LaTeX$ (MathJax der Seite, KaTeX der KI-Beispiele)
    const plain = el => {
      if (!el) return '';
      try {   // MathJax (Seitenformeln): TeX-Quelle am gesetzten Element merken
        window.MathJax?.startup?.document?.getMathItemsWithin(el).forEach(it => {
          if (it.typesetRoot && it.math) it.typesetRoot.setAttribute('data-tex', (it.display ? '$$' : '$') + it.math + (it.display ? '$$' : '$'));
        });
      } catch (e) { /* egal */ }
      const c = el.cloneNode(true);
      c.querySelectorAll('[data-tex]').forEach(k => k.replaceWith(document.createTextNode(k.getAttribute('data-tex'))));
      c.querySelectorAll('.katex-display, .katex').forEach(k => {
        const tex = k.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
        if (tex != null) k.replaceWith(document.createTextNode(k.classList.contains('katex-display') ? '$$' + tex + '$$' : '$' + tex + '$'));
      });
      c.querySelectorAll('.bsp-ki-badge').forEach(b => b.remove());
      return (c.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
    };
    const erklaerung = plain(box.parentElement.querySelector('.be-text'));
    const bisher = items().map(el => plain(el.querySelector('.bsp-cap'))).filter(Boolean);
    const user = T.user(document.title, reiter?.textContent.trim() || '', erklaerung, bisher);
    btn.disabled = true; status.textContent = T.thinking;
    try {
      const res = await F.getClient().complete([{ role: 'system', content: T.system() }, { role: 'user', content: user }], { maxTokens: 700 });
      const div = document.createElement('div');
      div.className = 'ib-bsp bsp-ki-ergebnis';
      const cap = document.createElement('div');
      cap.className = 'bsp-cap ai-feedback-body';
      cap.innerHTML = `<span class="bsp-ki-badge">${T.badge}</span>` + F.renderMarkdown(res.text);
      div.append(cap);
      box.insertBefore(div, nav);
      if (F.typesetFeedback) await F.typesetFeedback(cap);
      show(items().length - 1);
      status.textContent = '';
    } catch (e) {
      status.textContent = T.failed + (e?.message || e);
    } finally { btn.disabled = false; }
  }

  function init() { document.querySelectorAll('.ib-beispiele').forEach(setup); }
  // KI-Knopf erst zeigen, wenn klar ist, ob die Seite eine KI-Anbindung hat (Skripte laden teils später)
  function kiPruefen() {
    if (!(window.AIFeedback && window.AIFeedback.getClient)) return;
    document.querySelectorAll('.ib-beispiele').forEach(box => {
      const b = box.querySelector('.bsp-ki');
      if (b) b.hidden = false;
      box._ibShow && box._ibShow();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  if (document.readyState === 'complete') kiPruefen(); else window.addEventListener('load', kiPruefen);
})();

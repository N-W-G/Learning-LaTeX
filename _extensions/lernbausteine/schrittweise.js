// schrittweise.js – Lösungsbeispiele Schritt für Schritt aufdecken (Teil von lernbausteine).
(() => {
  'use strict';
  const en = (document.documentElement.lang || '').toLowerCase().startsWith('en');
  const T = en ? {
    label: 'Step by step', next: 'Next step', all: 'Show all', reset: 'Start over',
    of: (i, n) => `Step ${i} of ${n}`, start: n => `${n} steps`, think: 'Think first:',
    done: 'Done! Can you explain every step?', why: 'Why?',
  } : {
    label: 'Schritt für Schritt', next: 'Nächster Schritt', all: 'Alle zeigen', reset: 'Von vorn',
    of: (i, n) => `Schritt ${i} von ${n}`, start: n => `${n} Schritte`, think: 'Überleg zuerst selbst:',
    done: 'Geschafft! Kannst du jeden Schritt begründen?', why: 'Warum?',
  };
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Container finden: .schrittweise sowie jedes Element mit direkten .schritt-Kindern (z. B. Lösungen)
  const boxes = new Set(document.querySelectorAll('.schrittweise'));
  for (const s of document.querySelectorAll('.schritt')) if (s.parentElement) boxes.add(s.parentElement);
  // innere Container zuerst nicht doppelt: .schritt in .schrittweise gehört zur .schrittweise
  for (const box of boxes) {
    if (!box.classList.contains('schrittweise') && box.closest('.schrittweise')) boxes.delete(box);
  }
  boxes.forEach(setup);

  function setup(box) {
    if (box.dataset.swReady) return;
    box.dataset.swReady = '1';
    const standalone = box.classList.contains('schrittweise');
    let steps = [...box.querySelectorAll(':scope > .schritt')];
    if (!steps.length && standalone) {
      // ohne .schritt: jeder Block nach dem ersten ist ein Schritt
      const kids = [...box.children];
      steps = kids.slice(1).map((el) => {
        const w = document.createElement('div');
        w.className = 'schritt';
        el.before(w);
        w.append(el);
        return w;
      });
    }
    if (!steps.length) return;
    box.classList.add('sw');
    if (!standalone) box.classList.add('sw-inline');

    if (standalone) {
      const head = document.createElement('div');
      head.className = 'sw-head';
      head.innerHTML = `<span class="sw-label">👣 ${T.label}</span>${box.dataset.titel ? `<span class="sw-title"></span>` : ''}`;
      if (box.dataset.titel) head.querySelector('.sw-title').textContent = box.dataset.titel;
      box.prepend(head);
    }
    const list = document.createElement('ol');
    list.className = 'sw-steps';
    steps[0].before(list);
    steps.forEach((s, i) => {
      const li = document.createElement('li');
      li.className = 'sw-step sw-hidden';
      li.innerHTML = `<span class="sw-num" aria-hidden="true">${i + 1}</span><div class="sw-body"></div>`;
      const body = li.querySelector('.sw-body');
      while (s.firstChild) body.append(s.firstChild);
      for (const w of body.querySelectorAll(':scope > .warum')) {
        const d = document.createElement('details');
        d.className = 'sw-warum';
        d.innerHTML = `<summary>${T.why}</summary>`;
        while (w.firstChild) d.append(w.firstChild);
        w.replaceWith(d);
      }
      if (s.dataset.frage) li.dataset.frage = s.dataset.frage;
      s.remove();
      list.append(li);
    });
    const items = [...list.children];

    const bar = document.createElement('div');
    bar.className = 'sw-bar';
    bar.innerHTML = `<div class="sw-frage" hidden><strong>🤔 ${T.think}</strong> <span></span></div>
      <div class="sw-controls">
        <div class="sw-dots" aria-hidden="true">${items.map(() => '<span></span>').join('')}</div>
        <span class="sw-pos" aria-live="polite"></span>
        <span class="sw-btns">
          <button type="button" class="sw-next">${T.next} ▶</button>
          <button type="button" class="sw-all">${T.all}</button>
          <button type="button" class="sw-reset" hidden>↺ ${T.reset}</button>
        </span>
      </div>`;
    list.after(bar);
    const dots = [...bar.querySelectorAll('.sw-dots span')];
    const frage = bar.querySelector('.sw-frage');
    let shown = 0;

    function render(animate) {
      items.forEach((li, i) => {
        const vis = i < shown;
        const was = !li.classList.contains('sw-hidden');
        li.classList.toggle('sw-hidden', !vis);
        li.classList.toggle('sw-new', vis && !was && animate && !reduceMotion);
        li.inert = !vis;
        dots[i].classList.toggle('on', vis);
      });
      const done = shown >= items.length;
      bar.querySelector('.sw-next').hidden = done;
      bar.querySelector('.sw-all').hidden = done;
      bar.querySelector('.sw-reset').hidden = shown === 0;
      bar.querySelector('.sw-pos').textContent = done ? `✅ ${T.done}` : shown ? T.of(shown, items.length) : T.start(items.length);
      bar.classList.toggle('sw-done', done);
      const nextQ = !done && items[shown].dataset.frage;
      frage.hidden = !nextQ;
      if (nextQ) frage.querySelector('span').textContent = nextQ;
    }
    bar.querySelector('.sw-next').addEventListener('click', () => {
      shown++;
      render(true);
      const li = items[shown - 1];
      const r = li.getBoundingClientRect();
      if (r.bottom > window.innerHeight - 80) li.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
    });
    bar.querySelector('.sw-all').addEventListener('click', () => { shown = items.length; render(true); });
    bar.querySelector('.sw-reset').addEventListener('click', () => { shown = 0; render(false); });
    render(false);
  }
})();

// Runs inside the checklist page. Plain JavaScript, no build step: scripts/checklist.ts pastes this file into the page.
// Ticks and notes are kept in this browser only (localStorage). Nothing here changes the data:
// marking a study as checked is done by running the command the page shows.
(function () {
  const DATA = JSON.parse(document.getElementById('data').textContent);
  const KEY = 'sniff-test:checklist:v1';
  // [what was read, the words on the tick box, the word the marking command takes]
  const READS = [
    ['abstract', 'The abstract', 'abstract'],
    ['full-text', 'The full paper', 'paper'],
    ['via-review', "The review's tables", 'review'],
  ];
  /** Each study names its own review, so a line never sends the person to the wrong one. */
  const reviewName = (study) => (study.review ? study.review.name : 'the review');
  const upFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const readsFor = (study) =>
    READS.filter((r) => r[0] !== 'via-review' || study.review).map((r) => (r[0] === 'via-review' ? [r[0], `${upFirst(reviewName(study))}'s tables`, r[2]] : r));
  const whereText = (study, where) =>
    ({
      paper: 'Check it in the paper. The abstract is fine if it says so.',
      review: `Check it in ${reviewName(study)}.`,
      'paper-or-review': `Check it in the paper. If you can't see it there, ${reviewName(study)}'s table counts.`,
    })[where];

  function load() {
    const empty = { ticks: {}, read: {}, grades: {} };
    try {
      return Object.assign(empty, JSON.parse(localStorage.getItem(KEY) || '{}'));
    } catch (e) {
      return empty;
    }
  }
  let state = load();
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      /* The page still works for this visit. */
    }
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  /** A tick only counts while the record still says what it said when the tick was made. */
  function tickOf(study, item) {
    const t = (state.ticks[study.id] || {})[item.key];
    return t && t.stamp === item.stamp ? t : null;
  }
  function tally(study) {
    let ok = 0;
    let wrong = 0;
    for (const item of study.items) {
      const t = tickOf(study, item);
      if (t && t.s === 'ok') ok++;
      if (t && t.s === 'wrong') wrong++;
    }
    return { ok, wrong, left: study.items.length - ok - wrong, total: study.items.length };
  }
  const readOf = (study) => (state.read[study.id] || []).filter((r) => readsFor(study).some((x) => x[0] === r));
  function command(study) {
    const read = readOf(study);
    return `npm run mark-checked study ${study.id} ${READS.filter((r) => read.includes(r[0])).map((r) => r[2]).join(' ')}`;
  }

  function badge(study) {
    if (study.checked) return `<span class="badge badge--done">Checked by ${esc(study.checked.by)} on ${esc(study.checked.on)}</span>`;
    const t = tally(study);
    if (t.wrong) return `<span class="badge badge--wrong">${plural(t.wrong, 'line', 'lines')} marked wrong</span>`;
    if (t.left === 0) return `<span class="badge badge--ready">All ticked. Ready to mark</span>`;
    return `<span class="badge">${t.ok} of ${t.total} ticked</span>`;
  }

  function itemHtml(study, item) {
    const t = tickOf(study, item);
    const s = t ? t.s : '';
    const buttons = study.checked
      ? ''
      : `<div class="item-btns">
          <button type="button" data-set="ok" aria-pressed="${s === 'ok'}">Matches</button>
          <button type="button" data-set="wrong" aria-pressed="${s === 'wrong'}">Wrong</button>
        </div>`;
    const note =
      s === 'wrong'
        ? `<label class="note-label">What does the source say?
            <textarea data-note rows="2">${esc(t.note || '')}</textarea>
          </label>`
        : '';
    return `<div class="item ${s ? `item--${s}` : ''}" data-key="${esc(item.key)}">
      <div class="item-main">
        <p class="item-label">${esc(item.label)}${item.grade ? ' <span class="chip">Can change a grade</span>' : ''}</p>
        <p class="item-value">${esc(item.value)}</p>
        <p class="item-where">${esc(whereText(study, item.where))}${item.hint ? ` ${esc(item.hint)}` : ''}</p>
      </div>
      ${buttons}
      ${note}
    </div>`;
  }

  function finishHtml(study) {
    if (study.checked) return '';
    const t = tally(study);
    const read = readOf(study);
    const boxes = readsFor(study).map(
      (r) => `<label class="read"><input type="checkbox" data-read="${r[0]}" ${read.includes(r[0]) ? 'checked' : ''}> ${esc(r[1])}</label>`,
    ).join('');
    let next;
    if (t.wrong) next = `<p class="todo">${plural(t.wrong, 'line is', 'lines are')} marked wrong. Fix the record (or copy your notes for an assistant to fix it), then run <code>npm run checklist</code> again.</p>`;
    else if (t.left) next = `<p class="todo">${plural(t.left, 'line', 'lines')} left to tick.</p>`;
    else if (!read.length) next = `<p class="todo">Every line is ticked. Now tick what you read, above.</p>`;
    else
      next = `<p><strong>Every line matches.</strong> Run this in the SniffTest folder to mark the study as checked:</p>
        <div class="cmd"><code>${esc(command(study))}</code><button type="button" data-copy="${esc(command(study))}">Copy</button></div>`;
    return `<fieldset class="reads"><legend>What did you read to check this?</legend>${boxes}</fieldset>${next}`;
  }

  function studyBody(study) {
    const links = study.links.map((l) => `<a href="${esc(l.href)}" target="_blank" rel="noopener">${esc(l.text)}</a>`).join(' · ');
    const used = study.usedBy.map((u) => `<li>${esc(u.title)}: ${u.counts ? 'counts toward the grade' : 'shown, but not counted'}</li>`).join('');
    let group = '';
    let rows = '';
    for (const item of study.items) {
      if (item.group !== group) {
        group = item.group;
        rows += `<h4>${esc(group)}</h4>`;
      }
      rows += itemHtml(study, item);
    }
    return `<p class="title">${esc(study.title)}. <span class="muted">${esc(study.journal)}, ${esc(study.year)}.</span></p>
      <p class="links">${links}</p>
      <p class="muted">Our record was first drawn from: ${esc(study.readWords)}.</p>
      ${study.note ? `<p class="muted">Note on this record: ${esc(study.note)}</p>` : ''}
      <p class="muted">Used on:</p><ul class="used">${used}</ul>
      ${rows}
      ${finishHtml(study)}`;
  }

  function studyHtml(study, open) {
    return `<details class="study" id="s-${esc(study.id)}" data-study="${esc(study.id)}" ${open ? 'open' : ''}>
      <summary><span class="cite">${esc(study.short)}</span><span class="muted">${esc(study.dogs)}</span><span data-badge>${badge(study)}</span></summary>
      <div class="body" data-body>${studyBody(study)}</div>
    </details>`;
  }

  function gradeHtml(g) {
    const studies = g.studies.length
      ? `Its page shows ${plural(g.studies.length, 'study', 'studies')}: ${g.studies.map((s) => (s.checked ? `${esc(s.short)} (checked)` : `<a href="#s-${esc(s.id)}">${esc(s.short)}</a>`)).join('; ')}.`
      : 'No dog studies to check.';
    const grade = g.final ? `${esc(g.finalWords)}${g.setBy ? `, set by ${esc(g.setBy.by)} on ${esc(g.setBy.date)}` : ''}.` : `No grade set yet. The rules suggest ${esc(g.suggested)}: ${esc(g.reason)}`;
    // Named "mark", not "state": "state" is the saved ticks, and this function reads them just below.
    let mark;
    if (g.checked) mark = `<span class="badge badge--done">Checked by a person</span>`;
    else if (g.ready) mark = `<span class="badge badge--ready">Ready to mark</span>`;
    else mark = `<span class="badge">Waiting for ${esc(g.waitingFor.join(' and '))}</span>`;
    let finish = '';
    if (g.ready) {
      const agreed = (state.grades || {})[g.id] === g.stamp;
      finish = `<p class="item-value">The page says: ${esc(g.summary)}</p>
        <label class="read"><input type="checkbox" data-grade="${esc(g.id)}" ${agreed ? 'checked' : ''}> That matches the studies, and "${esc(g.finalWords)}" is the call I made.</label>
        ${agreed ? `<div class="cmd"><code>${esc(g.command)}</code><button type="button" data-copy="${esc(g.command)}">Copy</button></div>` : ''}`;
    }
    return `<div class="grade" data-grade-row="${esc(g.id)}">
      <p><strong>${esc(g.title)}</strong> ${mark}</p>
      <p class="muted">${grade} ${studies}</p>
      ${finish}
    </div>`;
  }
  function progressHtml() {
    const studiesDone = DATA.studies.filter((s) => s.checked).length;
    const gradesDone = DATA.grades.filter((g) => g.checked).length;
    const ready = DATA.studies.filter((s) => !s.checked && tally(s).left === 0 && tally(s).wrong === 0).length;
    const wrong = DATA.studies.reduce((n, s) => n + (s.checked ? 0 : tally(s).wrong), 0);
    return `<p><strong>${studiesDone} of ${DATA.studies.length}</strong> studies checked. <strong>${gradesDone} of ${DATA.grades.length}</strong> grades checked.</p>
      <p class="muted">On this computer: ${plural(ready, 'study', 'studies')} fully ticked and ready to mark, ${plural(wrong, 'line', 'lines')} marked wrong.</p>`;
  }

  function notesText() {
    const out = [`# Sniff Test checklist notes (${DATA.generated})`, ''];
    for (const study of DATA.studies) {
      const wrong = study.items.map((item) => ({ item, t: tickOf(study, item) })).filter((x) => x.t && x.t.s === 'wrong');
      if (!wrong.length) continue;
      out.push(`## ${study.short} (${study.id})`);
      for (const { item, t } of wrong) out.push(`- ${item.label}: the record says "${item.value}". ${t.note ? `The source says: ${t.note}` : 'No note written.'}`);
      out.push('');
    }
    return out.length > 2 ? out.join('\n') : '';
  }

  async function copy(text, button) {
    let done = false;
    try {
      await navigator.clipboard.writeText(text);
      done = true;
    } catch (e) {
      const box = document.createElement('textarea');
      box.value = text;
      document.body.appendChild(box);
      box.select();
      try {
        done = document.execCommand('copy');
      } catch (e2) {
        done = false;
      }
      box.remove();
    }
    const old = button.textContent;
    button.textContent = done ? 'Copied' : "Couldn't copy";
    setTimeout(() => (button.textContent = old), 1500);
  }

  const studiesEl = document.getElementById('studies');
  const gradesEl = document.getElementById('grades');
  const progressEl = document.getElementById('progress');
  const byId = new Map(DATA.studies.map((s) => [s.id, s]));

  function renderAll() {
    progressEl.innerHTML = progressHtml();
    const firstOpen = DATA.studies.find((s) => !s.checked);
    studiesEl.innerHTML = DATA.studies.map((s) => studyHtml(s, false)).join('');
    gradesEl.innerHTML = DATA.grades.map(gradeHtml).join('');
    if (location.hash) {
      const el = document.getElementById(location.hash.slice(1));
      if (el && el.tagName === 'DETAILS') el.open = true;
    } else if (firstOpen) {
      document.getElementById(`s-${firstOpen.id}`).open = true;
    }
  }
  /** Redraws one study without closing it or losing the reader's place. */
  function refresh(study) {
    const el = document.getElementById(`s-${study.id}`);
    el.querySelector('[data-body]').innerHTML = studyBody(study);
    el.querySelector('[data-badge]').innerHTML = badge(study);
    progressEl.innerHTML = progressHtml();
  }

  studiesEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.copy) return void copy(btn.dataset.copy, btn);
    const study = byId.get(btn.closest('[data-study]').dataset.study);
    const key = btn.closest('[data-key]').dataset.key;
    const item = study.items.find((i) => i.key === key);
    const ticks = (state.ticks[study.id] = state.ticks[study.id] || {});
    const now = tickOf(study, item);
    // Pressing the same button again clears the tick.
    if (now && now.s === btn.dataset.set) delete ticks[key];
    else ticks[key] = { stamp: item.stamp, s: btn.dataset.set, note: now ? now.note || '' : '' };
    save();
    refresh(study);
    const again = document.querySelector(`#s-${CSS.escape(study.id)} [data-key="${CSS.escape(key)}"] ${ticks[key] && ticks[key].s === 'wrong' ? 'textarea' : `button[data-set="${btn.dataset.set}"]`}`);
    if (again) again.focus();
  });
  studiesEl.addEventListener('input', (e) => {
    const area = e.target.closest('textarea[data-note]');
    if (!area) return;
    const study = byId.get(area.closest('[data-study]').dataset.study);
    const key = area.closest('[data-key]').dataset.key;
    const t = (state.ticks[study.id] || {})[key];
    if (t) {
      t.note = area.value;
      save();
    }
  });
  studiesEl.addEventListener('change', (e) => {
    const box = e.target.closest('input[data-read]');
    if (!box) return;
    const study = byId.get(box.closest('[data-study]').dataset.study);
    const read = new Set(readOf(study));
    if (box.checked) read.add(box.dataset.read);
    else read.delete(box.dataset.read);
    state.read[study.id] = [...read];
    save();
    refresh(study);
  });
  gradesEl.addEventListener('change', (e) => {
    const box = e.target.closest('input[data-grade]');
    if (!box) return;
    const g = DATA.grades.find((x) => x.id === box.dataset.grade);
    state.grades = state.grades || {};
    if (box.checked) state.grades[g.id] = g.stamp;
    else delete state.grades[g.id];
    save();
    gradesEl.innerHTML = DATA.grades.map(gradeHtml).join('');
  });
  gradesEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-copy]');
    if (btn) return void copy(btn.dataset.copy, btn);
    const link = e.target.closest('a[href^="#s-"]');
    if (link) {
      const el = document.getElementById(link.getAttribute('href').slice(1));
      if (el) el.open = true;
    }
  });
  document.getElementById('copy-notes').addEventListener('click', (e) => {
    const text = notesText();
    if (!text) {
      e.target.textContent = 'Nothing marked wrong';
      setTimeout(() => (e.target.textContent = 'Copy my notes'), 1500);
      return;
    }
    copy(text, e.target);
  });
  document.getElementById('clear').addEventListener('click', () => {
    if (!confirm('Clear every tick and note saved on this computer? The data files are not touched.')) return;
    state = { ticks: {}, read: {}, grades: {} };
    save();
    renderAll();
  });

  renderAll();
})();

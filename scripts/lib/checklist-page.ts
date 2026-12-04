// The checklist page: what goes on it (pageData) and the page itself (pageHtml).
// Kept apart from scripts/checklist.ts, which only reads the files and writes the result, so this can be tested.
import type { ClaimT, Dataset, StudyT } from '../../packages/data/src/index';
import { contextPhrase } from '../../apps/site/src/lib/data';
import { POP_WORD, READ_WORDS } from '../../apps/site/src/lib/study-words';
import { gradeCommand, gradeState, reviewFor, REVIEWS, stamp, studyChecks } from './checking';

const upFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "MCT oil, tested alone": the claim as the site names it. */
const claimName = (c: ClaimT) => `${c.title}, ${contextPhrase(c)}`;

export function pageData(ds: Dataset, generated: string) {
  const studyView = (s: StudyT) => {
    const uses = ds.claims.flatMap((c) => {
      const mine = c.evidence.filter((e) => e.study === s.id);
      return mine.length ? [{ title: claimName(c), counts: mine.some((e) => e.counts), final: c.grade.final }] : [];
    });
    const checks = studyChecks(s, ds);
    const review = reviewFor(s, checks);
    const links = [
      ...(s.citation.pmid ? [{ href: `https://pubmed.ncbi.nlm.nih.gov/${s.citation.pmid}/`, text: `The paper on PubMed (${s.citation.pmid})` }] : []),
      ...(s.citation.doi ? [{ href: `https://doi.org/${s.citation.doi}`, text: 'The paper at its publisher' }] : []),
      ...(review ? [{ href: review.fullText, text: `${upFirst(review.name)}, full text` }] : []),
    ];
    return {
      id: s.id,
      short: s.citation.short,
      title: s.citation.title,
      journal: s.citation.journal,
      year: s.citation.year,
      dogs: `${s.population.n} ${POP_WORD[s.population.type]} dogs`,
      links,
      readWords: s.provenance.read.map((r) => READ_WORDS[r]).join(', '),
      note: s.provenance.note ?? '',
      checked: s.status === 'verified' && s.verified ? s.verified : null,
      usedBy: uses.map(({ title, counts }) => ({ title, counts })),
      // Studies behind a grade a person has already set come first: checking them is what lets that grade say "Checked by a person".
      unlocks: uses.some((u) => u.final !== null),
      // Only set when a line or what was read sends the person to a review.
      review: review ? { id: review.id, name: review.name } : null,
      items: checks.map((i) => ({ ...i, stamp: stamp(i.value) })),
    };
  };
  const studies = ds.studies
    .map(studyView)
    .sort((a, b) => Number(Boolean(a.checked)) - Number(Boolean(b.checked)) || Number(b.unlocks) - Number(a.unlocks) || a.short.localeCompare(b.short));

  const grades = ds.claims
    .map((c) => {
      const g = gradeState(c, ds);
      const last = c.grade.history.at(-1);
      return {
        id: c.id,
        title: claimName(c),
        final: g.final,
        // "Grade C", or "Not graded" for the call that there is nothing to grade.
        finalWords: g.final === null ? '' : g.final === 'not-graded' ? 'Not graded' : `Grade ${g.final}`,
        setBy: g.final !== null && last ? { by: last.by, date: last.date } : null,
        suggested: g.suggestion.grade === 'not-graded' ? 'not grading it' : g.suggestion.grade,
        reason: g.suggestion.reason,
        summary: c.summary,
        stamp: stamp(`${c.summary}|${g.final}`),
        studies: g.studies.map((s) => ({ id: s.id, short: s.citation.short, checked: s.status === 'verified' })),
        checked: g.checked,
        ready: g.ready,
        waitingFor: g.waitingFor,
        command: gradeCommand(c.id),
      };
    })
    .sort((a, b) => Number(a.checked) - Number(b.checked) || Number(b.ready) - Number(a.ready) || Number(b.final !== null) - Number(a.final !== null) || a.title.localeCompare(b.title));

  // The reviews the header lists: each one a study on this page points at, in the order of REVIEWS.
  const usedReviews = new Set(studies.flatMap((s) => (s.review ? [s.review.id] : [])));
  const reviews = Object.values(REVIEWS).filter((r) => usedReviews.has(r.id));

  return { generated, studies, grades, reviews };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function pageHtml(data: ReturnType<typeof pageData>, css: string, js: string): string {
  // "<" is escaped so nothing in the data can end the script block early.
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en-CA">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Sniff Test: check the studies</title>
<style>${css}</style>
</head>
<body>
<main>
  <h1>Check the studies</h1>
  <p class="muted">Built ${esc(data.generated)} from the data files. A working page for the person who checks the numbers. It is not part of the site.</p>
  <div class="card" id="progress"></div>
  <div class="card">
    <p><strong>How this works</strong></p>
    <ol class="steps">
      <li>Open a study. Open the paper from its link, and the review where a line says so.</li>
      <li>For each line, press <strong>Matches</strong> if the source says the same thing. Press <strong>Wrong</strong> if it doesn't, and write what the source says.</li>
      <li>When every line matches, tick what you read. The page then shows a command. Run it in the SniffTest folder to mark the study as checked.</li>
      <li>When every study behind a grade is checked, the grade shows up as ready under "Grades", lower down.</li>
    </ol>
    <p class="muted">Ticks and notes are saved in this browser only. They change nothing in the data. If a record changes, its tick falls away so you look again.</p>
    <p class="muted">Each study names the review it was drawn from, if any. Quality scores and amounts worked out per kg are a review's own work, so that review is the place to check them. Each amount says where it came from.</p>
    <ul class="muted">
      ${data.reviews.map((r) => `<li>${esc(upFirst(r.name))} is ${esc(r.short)}, "${esc(r.title)}", ${esc(r.journal)}: <a href="${r.fullText}" target="_blank" rel="noopener">full text</a>, <a href="${r.pubmed}" target="_blank" rel="noopener">PubMed</a>.</li>`).join('\n      ')}
    </ul>
    <div class="bar">
      <button type="button" id="copy-notes">Copy my notes</button>
      <button type="button" id="clear">Clear my ticks</button>
    </div>
  </div>
  <h2>Studies</h2>
  <p class="muted">Studies behind a grade you have already set come first.</p>
  <div id="studies"></div>
  <h2>Grades</h2>
  <p class="muted">A grade says "Checked by a person" once you have set it, every study shown for it is checked (counted or not), and you have marked it here.</p>
  <div class="card" id="grades"></div>
</main>
<script type="application/json" id="data">${json}</script>
<script>${js}</script>
</body>
</html>
`;
}

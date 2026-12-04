// The checklist page: what goes on it (pageData) and the page itself (pageHtml).
// Kept apart from scripts/checklist.ts, which only finds the files and writes the result, so this can be tested.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ClaimT, Dataset, StudyT } from '../../packages/data/src/index';
import { contextPhrase } from '../../apps/site/src/lib/data';
import { POP_WORD, READ_WORDS } from '../../apps/site/src/lib/study-words';
import { gradeCommand, gradeState, reviewFor, REVIEWS, stamp, studyChecks, type CheckItem } from './checking';

const upFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "MCT oil, tested alone": the claim as the site names it. */
const claimName = (c: ClaimT) => `${c.title}, ${contextPhrase(c)}`;

// ---- The AI pre-check ----
// On 2026-12-04 an AI reader compared every checklist line with its source and copied the words behind
// each verdict. Those words come from copyrighted papers and the repo is public, so the pre-check stays
// outside the repo. It is read here when the page is built, and only ever lands in checklist/, which git ignores.

/** The pre-check this page reads, unless SNIFF_PRECHECK_DIR names another folder. */
export const PRECHECK_FOLDER = 'sniff-test-ai-precheck-2026-12-04-data';

/** Where the pre-check lives: beside the repo, in ../Brainstorm/docs, or wherever SNIFF_PRECHECK_DIR says. */
export function precheckDir(repoRoot: string, env: Record<string, string | undefined>): string {
  const override = env.SNIFF_PRECHECK_DIR?.trim();
  return override ? resolve(repoRoot, override) : resolve(repoRoot, '..', 'Brainstorm', 'docs', PRECHECK_FOLDER);
}

/** A verdict in words. Every one but "match" is a flag. */
export const VERDICT_WORDS: Record<string, string> = {
  match: 'Pre-check: matches the source',
  partly: 'Pre-check flagged this line: only partly matches',
  'not-found': 'Pre-check flagged this line: not found in the source',
  judgement: 'Pre-check flagged this line: a judgement call',
  mismatch: 'Pre-check flagged this line: does not match',
};
const verdictWords = (v: string) => VERDICT_WORDS[v] ?? `Pre-check flagged this line: ${v}`;

/** Where a quote came from. Only words from a saved file could be looked for by a script. */
export type PreSource =
  | { kind: 'file'; name: string; href: string | null; found: boolean | null }
  | { kind: 'web'; href: string | null }
  | { kind: 'none' };

export interface PreLine {
  key: string;
  verdict: string;
  quote: string;
  where: string;
  note: string;
  source: PreSource;
  /** The line as the reader saw it, from the report's "Site says" column. Null when that couldn't be read. */
  then: { label: string; value: string } | null;
}
export interface PreStudy {
  id: string;
  unavailable: string;
  notes: string;
  lines: PreLine[];
  /** True when the report gave what every line said at the time, so a change can be spotted. */
  thenKnown: boolean;
}
export interface Precheck {
  dir: string;
  date: string;
  studies: Map<string, PreStudy>;
  problems: string[];
}

const SOURCE_KIND: Record<string, string> = { abstracts: 'the abstract', fulltext: 'the full paper', reviews: 'a review' };
const str = (x: unknown) => (typeof x === 'string' ? x.trim() : '');
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * The "Site says" column of the pre-check report, per study, in row order: what each line said when the
 * reader saw it. The report sits beside the data folder, named like it without "-data".
 */
export function reportRows(md: string): Map<string, { label: string; value: string; verdict: string }[]> {
  const out = new Map<string, { label: string; value: string; verdict: string }[]>();
  for (const section of md.split(/^### /m).slice(1)) {
    const id = section.split('\n', 1)[0].match(/\(`([^`]+)`\)/)?.[1];
    if (!id || out.has(id)) continue;
    const rows = section
      .split(/\r?\n/)
      .filter((l) => l.startsWith('|') && !/^\|\s*-/.test(l))
      .map((l) => l.replace(/\\\|/g, '\u0000').split('|').slice(1, -1).map((c) => c.trim().replace(/\u0000/g, '|')));
    // The first row is the table's header.
    out.set(id, rows.slice(1).map((c) => ({ label: c[0] ?? '', value: c[1] ?? '', verdict: c[2] ?? '' })));
  }
  return out;
}

/** Reads the pre-check folder. Null when there is none, so the page builds as it always did. */
export function readPrecheck(dir: string): Precheck | null {
  const root = resolve(dir);
  let names: string[];
  try {
    names = readdirSync(root).filter((f) => f.toLowerCase().endsWith('.json')).sort();
  } catch {
    return null;
  }
  if (!names.length) return null;
  const problems: string[] = [];
  const texts = new Map<string, string | null>();
  const textOf = (abs: string) => {
    if (!texts.has(abs)) texts.set(abs, existsSync(abs) ? squash(readFileSync(abs, 'utf8')) : null);
    return texts.get(abs)!;
  };
  const sourceOf = (file: string, quote: string): PreSource => {
    if (/^web:/i.test(file) || /^https?:\/\//i.test(file)) {
      const url = file.replace(/^web:/i, '');
      // Only a plain web address becomes a link.
      return { kind: 'web', href: /^https?:\/\/[^\s"'<>]+$/i.test(url) ? url : null };
    }
    if (!file) return quote ? { kind: 'web', href: null } : { kind: 'none' };
    const abs = resolve(root, file);
    if (!abs.startsWith(root + sep)) {
      problems.push(`"${file}" is outside the pre-check folder, so it is not linked.`);
      return { kind: 'none' };
    }
    const text = textOf(abs);
    const folder = file.split(/[\\/]/).at(-2) ?? '';
    return {
      kind: 'file',
      name: `${SOURCE_KIND[folder] ?? 'a saved file'} (${basename(abs)})`,
      href: text === null ? null : pathToFileURL(abs).href,
      found: text === null || !quote ? null : text.includes(squash(quote)),
    };
  };

  const name = basename(root);
  const reportFile = name.endsWith('-data') ? join(dirname(root), `${name.slice(0, -'-data'.length)}.md`) : '';
  const rows = reportFile && existsSync(reportFile) ? reportRows(readFileSync(reportFile, 'utf8')) : null;
  if (!rows) problems.push(`No pre-check report beside the folder${reportFile ? ` (${reportFile})` : ''}, so changes since then can't be spotted.`);

  const studies = new Map<string, PreStudy>();
  for (const file of names) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(join(root, file), 'utf8'));
    } catch {
      problems.push(`${file} is not valid JSON. Skipped.`);
      continue;
    }
    const list = (parsed as { studies?: unknown } | null)?.studies;
    if (!Array.isArray(list)) {
      problems.push(`${file} has no "studies" list. Skipped.`);
      continue;
    }
    for (const raw of list as Record<string, unknown>[]) {
      const id = str(raw?.id);
      if (!id || studies.has(id)) {
        problems.push(id ? `${file}: ${id} appears twice. The first one is used.` : `${file}: a study with no id. Skipped.`);
        continue;
      }
      const rawLines = (Array.isArray(raw.lines) ? raw.lines : []) as Record<string, unknown>[];
      const table = rows?.get(id);
      const thenKnown = Boolean(table && table.length === rawLines.length);
      const seen = new Set<string>();
      const lines: PreLine[] = [];
      rawLines.forEach((l, i) => {
        const key = str(l?.key);
        if (!key || seen.has(key)) return void problems.push(`${id}: ${key ? `two lines for ${key}` : 'a line with no key'}. Skipped.`);
        seen.add(key);
        const verdict = str(l.verdict) || 'unknown';
        const quote = str(l.quote);
        // A report row is trusted only if it is the same line: same place in the table and the same verdict.
        const row = thenKnown ? table![i] : null;
        lines.push({
          key,
          verdict,
          quote,
          where: str(l.where_in_source).replace(/\.$/, ''),
          note: str(l.note),
          source: sourceOf(str(l.quote_file), quote),
          then: row && row.verdict === verdict ? { label: row.label, value: row.value } : null,
        });
      });
      studies.set(id, { id, unavailable: str(raw.unavailable), notes: str(raw.study_notes), lines, thenKnown });
    }
  }
  return { dir: root, date: name.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? '', studies, problems };
}

/** One line's pre-check, as the page shows it. Null when the pre-check has no line with this key. */
function preView(line: PreLine | undefined, item: CheckItem) {
  if (!line) return null;
  // Changed only if the report shows the same line (same label) saying something else. Unknown otherwise.
  const changed = line.then && line.then.label === item.label ? line.then.value !== item.value : null;
  return {
    verdict: line.verdict,
    words: verdictWords(line.verdict),
    flagged: line.verdict !== 'match',
    quote: line.quote,
    where: line.where,
    note: line.note,
    source: line.source,
    changed,
    then: changed ? line.then!.value : '',
  };
}

// ---- The order studies are listed in ----

export interface GradeInput {
  id: string;
  title: string;
  /** A person has set this grade. */
  final: boolean;
  /** Every study shown for the grade, counted or not: all of them have to be checked. */
  studies: string[];
}
export type StudyGroup = { kind: 'grade'; grade: string; also: string[]; ids: string[] } | { kind: 'other' | 'checked'; ids: string[] };

/**
 * Orders the studies so that each group finished completes a grade.
 * Again and again: take the grade with the fewest studies left to check (one a person has already set wins
 * a tie, then by name), and list those studies next. A study shown for several grades appears once, under
 * the first. A grade whose last study a group holds is named with it ("also"). Then the studies shown for
 * no grade, then those already checked. `order` is the order inside a group.
 */
export function studyGroups(grades: GradeInput[], order: string[], checked: ReadonlySet<string>): StudyGroup[] {
  const known = new Set(order);
  const placed = new Set<string>();
  const left = (g: GradeInput) => order.filter((id) => g.studies.includes(id) && !checked.has(id) && !placed.has(id));
  let open = grades.filter((g) => g.studies.some((id) => known.has(id) && !checked.has(id)));
  const groups: StudyGroup[] = [];
  while (open.length) {
    const sizes = new Map(open.map((g) => [g.id, left(g).length]));
    open.sort((a, b) => sizes.get(a.id)! - sizes.get(b.id)! || Number(b.final) - Number(a.final) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
    const [next, ...rest] = open;
    const ids = left(next);
    for (const id of ids) placed.add(id);
    groups.push({ kind: 'grade', grade: next.id, also: rest.filter((g) => !left(g).length).map((g) => g.id), ids });
    open = rest.filter((g) => left(g).length);
  }
  const other = order.filter((id) => !checked.has(id) && !placed.has(id));
  if (other.length) groups.push({ kind: 'other', ids: other });
  const done = order.filter((id) => checked.has(id));
  if (done.length) groups.push({ kind: 'checked', ids: done });
  return groups;
}

// ---- What goes on the page ----

export function pageData(ds: Dataset, generated: string, precheck: Precheck | null = null) {
  const studyView = (s: StudyT) => {
    const uses = ds.claims.flatMap((c) => {
      const mine = c.evidence.filter((e) => e.study === s.id);
      return mine.length ? [{ title: claimName(c), counts: mine.some((e) => e.counts) }] : [];
    });
    const checks = studyChecks(s, ds);
    const review = reviewFor(s, checks);
    const links = [
      ...(s.citation.pmid ? [{ href: `https://pubmed.ncbi.nlm.nih.gov/${s.citation.pmid}/`, text: `The paper on PubMed (${s.citation.pmid})` }] : []),
      ...(s.citation.doi ? [{ href: `https://doi.org/${s.citation.doi}`, text: 'The paper at its publisher' }] : []),
      ...(review ? [{ href: review.fullText, text: `${upFirst(review.name)}, full text` }] : []),
    ];
    const pre = precheck?.studies.get(s.id);
    const byKey = new Map(pre?.lines.map((l) => [l.key, l]));
    const keys = new Set(checks.map((i) => i.key));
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
      usedBy: uses,
      // Only set when a line or what was read sends the person to a review.
      review: review ? { id: review.id, name: review.name } : null,
      // With no pre-check, a study and its lines look exactly as they did before there was one.
      ...(precheck
        ? {
            pre: pre
              ? {
                  unavailable: pre.unavailable,
                  notes: pre.notes,
                  thenKnown: pre.thenKnown,
                  // Pre-check lines with no line here now: the record or the list changed since.
                  lost: pre.lines.filter((l) => !keys.has(l.key)).map((l) => ({ key: l.key, words: verdictWords(l.verdict) })),
                }
              : null,
          }
        : {}),
      items: checks.map((i) => ({ ...i, stamp: stamp(i.value), ...(precheck ? { pre: preView(byKey.get(i.key), i) } : {}) })),
    };
  };
  const views = ds.studies.map(studyView);
  const viewOf = new Map(views.map((v) => [v.id, v]));
  const claimOf = new Map(ds.claims.map((c) => [c.id, c]));
  const order = [...views].sort((a, b) => a.short.localeCompare(b.short)).map((v) => v.id);
  const grouped = studyGroups(
    ds.claims.map((c) => ({ id: c.id, title: claimName(c), final: c.grade.final !== null, studies: [...new Set(c.evidence.map((e) => e.study))] })),
    order,
    new Set(views.filter((v) => v.checked).map((v) => v.id)),
  );
  const finalWords = (c: ClaimT) => (c.grade.final === null ? '' : c.grade.final === 'not-graded' ? 'Not graded' : `Grade ${c.grade.final}`);
  // "SAMe, tested alone" is a grade on two goal pages, so a group names its goal too.
  const goalOf = new Map(ds.outcomes.map((o) => [o.id, o.name]));
  const withGoal = (c: ClaimT) => `${claimName(c)}${goalOf.has(c.outcome) ? ` (${goalOf.get(c.outcome)})` : ''}`;
  let n = 0;
  const groups = grouped.map((g) => {
    if (g.kind === 'other') return { title: 'Not shown for any grade', note: '', grade: null, ids: g.ids };
    if (g.kind === 'checked') return { title: 'Already checked', note: '', grade: null, ids: g.ids };
    const c = claimOf.get(g.grade)!;
    const also = g.also.map((id) => withGoal(claimOf.get(id)!));
    const set = c.grade.final === null ? 'No grade set yet.' : `You have set this grade: ${finalWords(c)}.`;
    return {
      title: `${++n}. ${withGoal(c)}`,
      note: `${plural(g.ids.length, 'study', 'studies')}. Once ${g.ids.length === 1 ? 'it is' : 'they are'} checked, every study shown for this grade is checked. ${set}${also.length ? ` This also finishes the studies for: ${also.join('; ')}.` : ''}`,
      grade: c.id,
      ids: g.ids,
    };
  });
  const studies = grouped.flatMap((g) => g.ids).map((id) => viewOf.get(id)!);

  const grades = ds.claims
    .map((c) => {
      const g = gradeState(c, ds);
      const last = c.grade.history.at(-1);
      return {
        id: c.id,
        title: claimName(c),
        final: g.final,
        // "Grade C", or "Not graded" for the call that there is nothing to grade.
        finalWords: finalWords(c),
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

  return { generated, studies, groups, grades, reviews, ...(precheck ? { precheck: precheckSummary(precheck, studies) } : {}) };
}

/** How well the pre-check lined up with this page, for the page's header and the build's output. */
function precheckSummary(precheck: Precheck, studies: { id: string; items: { key: string; pre?: { changed: boolean | null } | null }[] }[]) {
  const viewOf = new Map(studies.map((s) => [s.id, s]));
  const items = studies.flatMap((s) => s.items);
  const unmatched = [...precheck.studies.values()].flatMap((p) => {
    const keys = new Set(viewOf.get(p.id)?.items.map((i) => i.key));
    return p.lines.filter((l) => !keys.has(l.key)).map((l) => `${p.id}: ${l.key}`);
  });
  const lines = [...precheck.studies.values()].reduce((sum, p) => sum + p.lines.length, 0);
  return {
    date: precheck.date,
    dir: precheck.dir,
    lines,
    matched: lines - unmatched.length,
    unmatched,
    without: items.filter((i) => !i.pre).length,
    changed: items.filter((i) => i.pre?.changed).length,
    changedStudies: studies.filter((s) => s.items.some((i) => i.pre?.changed)).length,
    // Changes could be spotted for every study the pre-check covered.
    thenKnown: [...precheck.studies.values()].every((p) => p.thenKnown),
    problems: precheck.problems,
  };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function precheckCard(p: NonNullable<ReturnType<typeof pageData>['precheck']>): string {
  const when = p.date ? `On ${esc(p.date)}, an` : 'An';
  const changes = p.thenKnown
    ? `${plural(p.changed, 'line', 'lines')} in ${plural(p.changedStudies, 'study', 'studies')} say something different now. Each of those says so, and shows what it said then.`
    : "This page can't always tell which lines changed since then. Where it can't, treat the quote with extra care.";
  const counts = [
    `${p.matched} of ${p.lines} pre-check lines matched a line here.`,
    p.without ? `${plural(p.without, 'line here has', 'lines here have')} no pre-check line.` : '',
    p.unmatched.length ? `${plural(p.unmatched.length, 'pre-check line matches', 'pre-check lines match')} no line here: ${esc(p.unmatched.slice(0, 5).join('; '))}${p.unmatched.length > 5 ? '; and more' : ''}.` : '',
  ].filter(Boolean);
  return `<div class="card pre-card">
    <p><strong>The AI pre-check points to where to look. It is not a check.</strong></p>
    <p>${when} AI reader compared each line with its source and copied the words behind its verdict. Each line below shows the verdict, those words, where they came from, and the reader's note. Use it to find the place in the source fast. Tick a line only when you have read the source yourself.</p>
    <p>Study records were corrected after the pre-check, so a quote can be out of date. ${changes}</p>
    <p>A line the reader had doubts about says "Pre-check flagged this line", with the reason. A script looked for each quote from a saved file in that file, and the line says if it was found. Words from a web page were not checked by the script.</p>
    <p class="muted">${counts.join(' ')} Read from ${esc(p.dir)}.</p>
  </div>`;
}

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
  ${data.precheck ? precheckCard(data.precheck) : ''}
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
  <p class="muted">Grouped by grade. The grade with the fewest studies left to check comes first, so each group you finish completes a grade. On a tie, a grade you have already set comes first. A study shown for more than one grade is listed once, under the first.</p>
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

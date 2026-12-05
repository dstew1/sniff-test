import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { checkIntegrity, findDataDir, loadData, type ClaimT, type Dataset, type StudyT } from '../../packages/data/src/index';
import { gradeCommand, gradeState, markClaimChecked, markStudyChecked, parseMarkArgs, REVIEWS, stamp, studyChecks, studyCommand } from '../lib/checking';
import { pageData, pageHtml, PRECHECK_FOLDER, precheckDir, readPrecheck, reportRows, studyGroups, VERDICT_WORDS } from '../lib/checklist-page';
import { commitPlan, planGradeMark, planStudyMark } from '../lib/mark-files';

const root = findDataDir();
const ds = loadData(root, { fresh: true });
const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const files = (folder: string) =>
  readdirSync(join(root, folder))
    .filter((f) => f.endsWith('.yaml'))
    .map((f) => ({ name: f, text: readFileSync(join(root, folder, f), 'utf8') }));
const study = (id: string) => ds.studies.find((s) => s.id === id)!;
// Since 2026-12-04 some records are verified. The marking tests start every record from draft, so they still cover every file.
const draftOf = (text: string) =>
  text.replace(/^status: verified([ \t]*\r?)$/m, 'status: draft$1').replace(/^verified: \{[^}\n]*\}([ \t]*\r?)$/m, 'verified: null$1');
const allDraft: Dataset = {
  ...ds,
  studies: ds.studies.map((s) => ({ ...s, status: 'draft' as const, verified: null })),
  claims: ds.claims.map((c) => ({ ...c, status: 'draft' as const })),
};
const changedLines = (a: string, b: string) => {
  const x = a.split('\n');
  const y = b.split('\n');
  assert.equal(x.length, y.length, 'the number of lines changed');
  return x.filter((line, i) => line !== y[i]).length;
};

test('every study has a checklist that covers what its page shows and what its grade leans on', () => {
  for (const s of ds.studies) {
    const items = studyChecks(s, ds);
    const keys = items.map((i) => i.key);
    assert.equal(new Set(keys).size, keys.length, `${s.id}: two lines share a key`);
    for (const i of items) assert.ok(i.label && i.value && i.group, `${s.id}: ${i.key} is missing words`);
    for (const k of ['population.dogs', 'design.duration_days', 'design.type', 'funding', 'research_group', 'quality']) assert.ok(keys.includes(k), `${s.id}: no line for ${k}`);
    // Every arm a grade points at gets its result, its comparison and each of its amounts.
    const used = new Set(ds.claims.flatMap((c) => c.evidence.filter((e) => e.study === s.id).map((e) => e.arm)));
    for (const arm of s.arms.filter((a) => used.has(a.id))) {
      for (const part of ['what', 'design', 'result', 'summary']) assert.ok(keys.includes(`arm:${arm.id}:${part}`), `${s.id}: arm ${arm.id} has no ${part} line`);
      assert.equal(keys.filter((k) => k.startsWith(`arm:${arm.id}:dose:`)).length, arm.doses.length, `${s.id}: arm ${arm.id} is missing an amount`);
    }
    // Anything that can move a grade is flagged as such.
    for (const k of ['population.dogs', 'funding', 'research_group', 'quality']) assert.ok(items.find((i) => i.key === k)!.grade, `${s.id}: ${k} should be flagged`);
    // A study with no PubMed ID or DOI is not covered by the automatic citation check, so a person checks the citation too.
    assert.equal(keys.includes('citation'), !s.citation.pmid && !s.citation.doi, `${s.id}: citation line`);
  }
});

test('each line says where to check it: the paper, the review, or the paper with the review as a fallback', () => {
  const pan = studyChecks(study('pan-2010-mct'), ds);
  const at = (key: string) => pan.find((i) => i.key === key)!;
  // The number of dogs came to us from the review, so the paper is first choice and the review counts if it can't be read.
  assert.equal(at('population.dogs').where, 'paper-or-review');
  // Funding was read from the paper's own record.
  assert.equal(at('funding').where, 'paper');
  // A quality score and a per-kg conversion are the review's own work.
  assert.equal(at('quality').where, 'review');
  const dose = pan.find((i) => i.key.startsWith('arm:mct:dose:'))!;
  assert.equal(dose.where, 'review');
  assert.match(dose.hint ?? '', /table S1/);
  assert.match(dose.value, /^1 g per kg of body weight a day\. Given as: 5\.5% of the diet/);
  assert.match(dose.value, /assuming a 10 kg dog/);

  for (const s of ds.studies) {
    const items = studyChecks(s, ds);
    assert.ok(items.filter((i) => i.key === 'quality' || i.key.includes(':dose:')).every((i) => i.where !== 'paper-or-review'), `${s.id}: a score or amount has no single source`);
    // A study we only ever read through the review has no paper fact we can vouch for from the paper.
    if (s.provenance.read.length === 1 && s.provenance.read[0] === 'via-review')
      for (const i of items.filter((x) => !['funding', 'research_group', 'citation', 'quality'].includes(x.key) && !x.key.includes(':dose:')))
        assert.equal(i.where, 'paper-or-review', `${s.id}: ${i.key}`);
  }
});

test('a tick is tied to the value it was made against', () => {
  assert.equal(stamp('24 lab dogs'), stamp('24 lab dogs'));
  assert.notEqual(stamp('24 lab dogs'), stamp('23 lab dogs'));
  assert.match(stamp(''), /^[0-9a-z]+$/);
});

test('marking a study as checked changes its status, who and when, and what was read, and nothing else', () => {
  for (const raw of files('studies')) {
    const f = { ...raw, text: draftOf(raw.text) };
    const before = parse(f.text) as StudyT;
    const out = markStudyChecked(f.text, { by: 'Daniel', on: '2026-12-05', read: ['abstract'] });
    const after = parse(out) as StudyT;
    assert.equal(after.status, 'verified', f.name);
    assert.deepEqual(after.verified, { by: 'Daniel', on: '2026-12-05' }, f.name);
    // What was read is added to, never taken away from, and kept in one order.
    const expected = (['abstract', 'full-text', 'via-review'] as const).filter((k) => k === 'abstract' || before.provenance.read.includes(k));
    assert.deepEqual(after.provenance.read, expected, f.name);
    const n = changedLines(f.text, out);
    assert.ok(n === 2 || n === 3, `${f.name}: ${n} lines changed`);
    assert.deepEqual({ ...after, status: 'draft', verified: null, provenance: { ...after.provenance, read: before.provenance.read } }, before, `${f.name}: something else changed`);
  }
});

test('marking a study refuses anything it would have to guess at', () => {
  // Plain line endings first: a Windows checkout may already have \r\n, and the test adds its own below.
  const text = draftOf(files('studies')[0].text).replace(/\r\n/g, '\n');
  const ok = { by: 'Daniel', on: '2026-12-05', read: ['via-review'] as const };
  assert.throws(() => markStudyChecked(text, { ...ok, read: [] }), /what was read/);
  assert.throws(() => markStudyChecked(text, { ...ok, on: 'today' }), /not a date/);
  assert.throws(() => markStudyChecked(text, { ...ok, by: '  ' }), /name of the person/);
  const once = markStudyChecked(text, { ...ok, read: ['via-review'] });
  assert.throws(() => markStudyChecked(once, { ...ok, read: ['via-review'] }), /already marked/);
  assert.throws(() => markStudyChecked(text.replace(/^verified: null$/m, 'verified: ~'), { ...ok, read: ['via-review'] }), /Expected exactly one/);
  // Windows line endings come out as they went in.
  const crlf = markStudyChecked(text.replace(/\n/g, '\r\n'), { ...ok, read: ['abstract'] });
  assert.ok(!/[^\r]\n/.test(crlf), 'a line lost its carriage return');
  // A name that isn't a plain word is quoted, so the file stays valid.
  const odd = parse(markStudyChecked(text, { ...ok, by: 'Dr. A: B', read: ['abstract'] })) as StudyT;
  assert.equal(odd.verified?.by, 'Dr. A: B');
});

test('marking a grade as checked changes its status line and nothing else', () => {
  for (const raw of files('claims')) {
    const f = { ...raw, text: draftOf(raw.text) };
    const out = markClaimChecked(f.text);
    assert.equal(changedLines(f.text, out), 1, f.name);
    assert.deepEqual({ ...(parse(out) as ClaimT), status: 'draft' }, parse(f.text), f.name);
    assert.throws(() => markClaimChecked(out), /already marked/);
  }
});

test('a grade is ready only when a person has set it and every study shown for it is checked', () => {
  const allChecked: Dataset = { ...allDraft, studies: ds.studies.map((s) => ({ ...s, status: 'verified' as const, verified: { by: 'Daniel', on: '2026-12-05' } })) };
  const set = allDraft.claims.find((c) => c.grade.final !== null && c.evidence.some((e) => e.counts))!;
  // A grade can rest wholly on studies that don't count: "not tested alone" is only true if every one gave it in a mix.
  const mixOnly = allDraft.claims.find((c) => c.grade.final !== null && c.evidence.length > 0 && c.evidence.every((e) => !e.counts));
  if (mixOnly) {
    assert.equal(gradeState(mixOnly, allDraft).ready, false, `${mixOnly.id} is ready with none of its studies checked`);
    assert.equal(gradeState(mixOnly, allDraft).unchecked.length, new Set(mixOnly.evidence.map((e) => e.study)).size);
  }
  assert.ok(set, 'expected a claim with a final grade');
  // Every grade in the data may be set by now, so the unset one is made here: the same claim before anyone made the call.
  const unset: ClaimT = { ...set, grade: { final: null, override_reason: null, history: [] } };

  const waiting = gradeState(set, allDraft);
  assert.equal(waiting.ready, false);
  assert.equal(waiting.unchecked.length, waiting.studies.length);
  assert.match(waiting.waitingFor.join(' '), /to be checked/);

  assert.equal(gradeState(set, allChecked).ready, true);
  assert.deepEqual(gradeState(set, allChecked).waitingFor, []);
  // Checked studies are not enough on their own: somebody still has to set the grade.
  assert.equal(gradeState(unset, allChecked).ready, false);
  assert.deepEqual(gradeState(unset, allChecked).waitingFor, ['a grade from you']);
  // Once marked, it is checked, not "ready" again.
  const done = gradeState({ ...set, status: 'verified' }, allChecked);
  assert.equal(done.checked, true);
  assert.equal(done.ready, false);

  // Whatever the checklist calls ready, the build's own checks accept as verified. And nothing it doesn't.
  for (const c of allDraft.claims) {
    const verified: Dataset = { ...allChecked, claims: allChecked.claims.map((x) => (x.id === c.id ? { ...x, status: 'verified' as const } : x)) };
    assert.equal(checkIntegrity(verified).length === 0, gradeState(c, allChecked).ready, c.id);
    const tooSoon: Dataset = { ...allDraft, claims: allDraft.claims.map((x) => (x.id === c.id ? { ...x, status: 'verified' as const } : x)) };
    if (!gradeState(c, allDraft).ready) assert.ok(checkIntegrity(tooSoon).length > 0, `${c.id} would pass the build while not ready`);
  }
});

test('the command reads plain words, with no dashes for PowerShell or npm to swallow', () => {
  assert.deepEqual(parseMarkArgs(['study', 'pan-2010-mct', 'abstract', 'review']), { kind: 'study', id: 'pan-2010-mct', read: ['abstract', 'via-review'], by: 'Daniel' });
  assert.deepEqual(parseMarkArgs(['study', 'x', 'review', 'paper', 'abstract']).kind === 'study' && (parseMarkArgs(['study', 'x', 'review', 'paper', 'abstract']) as { read: string[] }).read, ['abstract', 'full-text', 'via-review']);
  assert.deepEqual(parseMarkArgs(['grade', 'mct-oil.senior-cognition.alone']), { kind: 'grade', id: 'mct-oil.senior-cognition.alone', by: 'Daniel' });
  assert.equal(parseMarkArgs(['study', 'x', 'paper', 'by=Dr Lee']).by, 'Dr Lee');
  assert.throws(() => parseMarkArgs([]), /Say "study" or "grade"/);
  assert.throws(() => parseMarkArgs(['study']), /Which study/);
  assert.throws(() => parseMarkArgs(['study', 'x']), /Say what you read/);
  assert.throws(() => parseMarkArgs(['study', 'x', 'pubmed']), /Didn't understand: pubmed/);
  assert.throws(() => parseMarkArgs(['grade', 'x', 'abstract']), /only its id/);
  // The command the page offers is one the command line understands.
  for (const s of ds.studies) {
    const words = studyCommand(s.id, ['via-review', 'abstract']).split(' ');
    assert.deepEqual(words.slice(0, 3), ['npm', 'run', 'mark-checked']);
    assert.ok(words.every((w) => !w.startsWith('-')));
    assert.deepEqual(parseMarkArgs(words.slice(3)), { kind: 'study', id: s.id, read: ['abstract', 'via-review'], by: 'Daniel' });
  }
  for (const c of ds.claims) assert.deepEqual(parseMarkArgs(gradeCommand(c.id).split(' ').slice(3)), { kind: 'grade', id: c.id, by: 'Daniel' });
});

test('each study sends the person to the review it was read through, and only when a line needs one', () => {
  const data = pageData(ds, '2026-12-04');
  const view = (id: string) => data.studies.find((s) => s.id === id)!;
  const reviewLink = (id: string) => view(id).links.find((l) => /review/i.test(l.text));
  // Senior brain studies were drawn from Blanchard 2025.
  assert.equal(view('pan-2010-mct').review?.name, 'the 2025 review');
  assert.equal(reviewLink('pan-2010-mct')?.href, REVIEWS['blanchard-2025'].fullText);
  // Kogan 2020 was read through Patikorn 2023, and Moreau 2003's arms came from Barbeau-Grégoire 2022.
  assert.equal(reviewLink('kogan-2020')?.href, REVIEWS['patikorn-2023'].fullText);
  assert.equal(reviewLink('moreau-2003')?.href, REVIEWS['barbeau-gregoire-2022'].fullText);
  // Moreau 2003's abstract says only "a nutraceutical": what the dogs got came from the review (from_review: [arms]).
  // The result came from the abstract, so only the "what" line falls back to the review.
  const moreau = studyChecks(study('moreau-2003'), ds);
  assert.equal(moreau.find((i) => i.key === 'arm:gluc-chond:what')!.where, 'paper-or-review');
  assert.equal(moreau.find((i) => i.key === 'arm:gluc-chond:result')!.where, 'paper');
  const mejiaDose = studyChecks(study('mejia-2021'), ds).find((i) => i.key.includes(':dose:'))!;
  assert.equal(mejiaDose.where, 'review');
  assert.equal(view('mejia-2021').review?.name, 'the 2023 CBD review');
  // A study read only from its own paper gets no review link, so no one goes looking in the wrong review.
  assert.equal(view('kampa-2023').review, null);
  assert.equal(reviewLink('kampa-2023'), undefined);
  for (const s of data.studies) {
    const st = study(s.id);
    if (s.review) assert.equal(s.review.name, REVIEWS[st.provenance.review].name, `${s.id}: names the wrong review`);
    if (st.provenance.read.includes('via-review') || st.provenance.from_review.length) assert.ok(s.review, `${s.id}: drawn from a review but names none`);
  }
  // The header lists each review a study points at, and no other.
  const used = new Set(ds.studies.filter((st) => data.studies.find((s) => s.id === st.id)!.review).map((st) => st.provenance.review));
  assert.deepEqual(data.reviews.map((r) => r.id).sort(), [...used].sort());
  const html = pageHtml(data, 'body{}', '/* js */');
  for (const r of data.reviews) assert.ok(html.includes(r.fullText) && html.includes(r.pubmed), `${r.id}: missing from the header`);
});

test('studies are grouped so that each group finished completes a grade, fewest studies first', () => {
  // Made up: s7 and s9 are already checked, s8 is shown for no grade.
  const grades = [
    { id: 'a', title: 'A', final: false, studies: ['s1', 's2', 's3'] },
    { id: 'b', title: 'B', final: false, studies: ['s4'] },
    { id: 'c', title: 'C', final: false, studies: ['s2', 's5'] },
    { id: 'd', title: 'D', final: true, studies: ['s6'] },
    { id: 'e', title: 'E', final: false, studies: ['s4', 's6'] },
    { id: 'f', title: 'F', final: false, studies: ['s7'] },
    { id: 'g', title: 'G', final: true, studies: [] },
  ];
  const order = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9'];
  assert.deepEqual(studyGroups(grades, order, new Set(['s7', 's9'])), [
    // B and D both need one study. D wins the tie because a person has set it.
    { kind: 'grade', grade: 'd', also: [], ids: ['s6'] },
    // E needed s4 and s6. With s6 already listed, checking B's s4 finishes E too.
    { kind: 'grade', grade: 'b', also: ['e'], ids: ['s4'] },
    // s2 is shared with A. It is listed once, under C, the first grade that needs it.
    { kind: 'grade', grade: 'c', also: [], ids: ['s2', 's5'] },
    { kind: 'grade', grade: 'a', also: [], ids: ['s1', 's3'] },
    { kind: 'other', ids: ['s8'] },
    { kind: 'checked', ids: ['s7', 's9'] },
  ]);
  assert.deepEqual(studyGroups([], [], new Set()), []);
});

test('the page lists every study and grade once, grouped so that each group finished completes a grade', () => {
  const data = pageData(ds, '2026-12-03');
  assert.deepEqual(data.studies.map((s) => s.id).sort(), ds.studies.map((s) => s.id).sort());
  assert.deepEqual(data.groups.flatMap((g) => g.ids), data.studies.map((s) => s.id), 'the groups and the list disagree');
  assert.deepEqual(data.grades.map((g) => g.id).sort(), ds.claims.map((c) => c.id).sort());
  // Work down the groups. Each grade group is the one that finishes its grade: not done before it, done after it.
  const checked = new Set(ds.studies.filter((s) => s.status === 'verified').map((s) => s.id));
  const shown = (id: string) => [...new Set(ds.claims.find((c) => c.id === id)!.evidence.map((e) => e.study))];
  const done = new Set(checked);
  for (const g of data.groups) {
    if (g.grade) assert.ok(shown(g.grade).some((id) => !done.has(id)), `${g.grade} was finished before its own group`);
    for (const id of g.ids) done.add(id);
    if (g.grade) assert.ok(shown(g.grade).every((id) => done.has(id)), `${g.grade}: its group does not finish it`);
    assert.ok(g.title && !g.title.includes('—'), 'a group with no title');
  }
  // The first group is a grade with as few studies to check as any.
  const toCheck = ds.claims.map((c) => shown(c.id).filter((id) => !checked.has(id)).length).filter((n) => n > 0);
  if (toCheck.length) assert.equal(data.groups[0].ids.length, Math.min(...toCheck));
  for (const s of data.studies) {
    assert.ok(s.links.length >= 1, `${s.id}: nowhere to check it`);
    for (const i of s.items) assert.equal(i.stamp, stamp(i.value));
    // The page never claims a study is checked unless the data says who checked it and when.
    assert.equal(Boolean(s.checked), study(s.id).status === 'verified');
  }
  const html = pageHtml(data, 'body{}', '/* js */');
  const json = html.match(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/)![1];
  assert.ok(!json.includes('<'), 'raw "<" inside the data block');
  assert.deepEqual(JSON.parse(json), JSON.parse(JSON.stringify(data)));
  assert.match(html, /noindex/);
  assert.ok(!html.includes('—'), 'an em dash got into the page');
});

test('the marking command will not run without a person at a keyboard', () => {
  const id = ds.studies[0].id;
  const path = join(root, 'studies', files('studies').find((f) => (parse(f.text) as StudyT).id === id)!.name);
  const before = readFileSync(path, 'utf8');
  // No "yes" is ever sent, so even if the guard were taken out this test could not mark a real study.
  const run = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/mark-checked.ts', 'study', id, 'review'], { cwd: repo, encoding: 'utf8', input: '' });
  assert.equal(run.status, 1, run.stderr || run.stdout);
  assert.match(run.stderr, /for a person at a keyboard/);
  assert.equal(readFileSync(path, 'utf8'), before, 'the study file was changed');
});

test('the whole marking path works on a copy of the data, and leaves every other file alone', () => {
  // A copy in a temp folder. The real data files are never written by a test.
  const copy = mkdtempSync(join(tmpdir(), 'sniff-check-'));
  try {
    cpSync(root, copy, { recursive: true });
    // Start the copy from all drafts, whatever the real data has marked so far.
    for (const d of ['studies', 'claims']) for (const f of readdirSync(join(copy, d))) writeFileSync(join(copy, d, f), draftOf(readFileSync(join(copy, d, f), 'utf8')), 'utf8');
    const snapshot = () => Object.fromEntries(['studies', 'claims'].flatMap((d) => readdirSync(join(copy, d)).map((f) => [`${d}/${f}`, readFileSync(join(copy, d, f), 'utf8')])));
    const claim = ds.claims.find((c) => c.grade.final !== null && c.evidence.length > 0)!;
    const ids = [...new Set(claim.evidence.map((e) => e.study))];

    // The grade can't be marked before its studies are.
    assert.throws(() => planGradeMark(copy, claim.id), /can't be marked as checked yet/);
    assert.throws(() => planStudyMark(copy, 'no-such-study', { by: 'Daniel', on: '2026-12-05', read: ['abstract'] }), /No study with the id/);

    let last;
    for (const id of ids) {
      const before = snapshot();
      const plan = planStudyMark(copy, id, { by: 'Daniel', on: '2026-12-05', read: ['abstract'] });
      assert.deepEqual(snapshot(), before, 'planning wrote something');
      last = commitPlan(copy, plan);
      const after = snapshot();
      assert.equal(Object.keys(after).filter((k) => after[k] !== before[k]).length, 1, `${id}: more than one file changed`);
      assert.throws(() => planStudyMark(copy, id, { by: 'Daniel', on: '2026-12-05', read: ['abstract'] }), /already marked as checked/);
    }
    assert.equal(last!.studiesChecked, ids.length);
    assert.ok(last!.readyGrades.some((g) => g.claim.id === claim.id), 'the grade did not become ready');

    const before = snapshot();
    const done = commitPlan(copy, planGradeMark(copy, claim.id));
    const after = snapshot();
    assert.equal(done.gradesChecked, 1);
    assert.deepEqual(Object.keys(after).filter((k) => after[k] !== before[k]), [`claims/${claim.id}.yaml`]);
    assert.deepEqual(checkIntegrity(loadData(copy, { fresh: true })), []);
    assert.throws(() => planGradeMark(copy, claim.id), /already marked as checked/);

    // A write that would break the data is undone, byte for byte.
    const other = ds.claims.find((c) => c.id !== claim.id && c.evidence.some((e) => !ids.includes(e.study)))!;
    const path = join(copy, 'claims', `${other.id}.yaml`);
    const original = readFileSync(path, 'utf8');
    assert.throws(() => commitPlan(copy, { path, original, next: markClaimChecked(original) }), /Nothing was changed/);
    assert.equal(readFileSync(path, 'utf8'), original);
  } finally {
    rmSync(copy, { recursive: true, force: true });
    loadData(root, { fresh: true });
  }
  // And the real data is still exactly as it was.
  assert.equal(loadData(root, { fresh: true }).studies.filter((s) => s.status === 'verified').length, ds.studies.filter((s) => s.status === 'verified').length);
});

test('the page script keeps one "state", so a tick on a grade is never read from the wrong thing', () => {
  // A local variable called "state" once hid the saved ticks inside the grade row, so ticking a grade showed no command.
  const js = readFileSync(join(repo, 'scripts', 'lib', 'checklist-client.js'), 'utf8');
  assert.equal((js.match(/\b(let|const|var)\s+state\b/g) ?? []).length, 1);
});

// ---- The AI pre-check. Every sample below is made up: the real one quotes copyrighted papers and never enters the repo. ----

test('the pre-check is looked for beside the repo, or where SNIFF_PRECHECK_DIR says', () => {
  const at = resolve('/x/SniffTest');
  assert.equal(precheckDir(at, {}), resolve('/x/Brainstorm/docs', PRECHECK_FOLDER));
  assert.equal(precheckDir(at, { SNIFF_PRECHECK_DIR: '  ' }), resolve('/x/Brainstorm/docs', PRECHECK_FOLDER));
  assert.equal(precheckDir(at, { SNIFF_PRECHECK_DIR: '../elsewhere/pre' }), resolve('/x/elsewhere/pre'));
});

test('with no pre-check folder, the page builds just as it did without one', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'sniff-pre-'));
  try {
    assert.equal(readPrecheck(join(tmp, 'not-here-data')), null);
    // A folder with nothing to read in it counts as no pre-check too.
    mkdirSync(join(tmp, 'empty-data'));
    assert.equal(readPrecheck(join(tmp, 'empty-data')), null);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  const data = pageData(ds, '2026-12-04', null);
  assert.deepEqual(data, pageData(ds, '2026-12-04'));
  assert.ok(!('precheck' in data));
  for (const s of data.studies) {
    assert.ok(!('pre' in s), s.id);
    for (const i of s.items) assert.ok(!('pre' in i), `${s.id}: ${i.key}`);
  }
  assert.ok(!pageHtml(data, '', '').includes('pre-card'), 'the pre-check box shows with no pre-check');
});

test('the report gives what each line said at the time, row by row', () => {
  const md = [
    '# Report',
    '| Not | a study table |',
    '### Someone 2020 (`made-up-1`)',
    '',
    '| Line | Site says | Verdict | Source words | Where |',
    '| --- | --- | --- | --- | --- |',
    '| Dogs | 12 lab dogs \\| maybe 13 | partly | "twelve" | Methods |',
    '| Who paid | Unknown | match | | |',
  ].join('\n');
  assert.deepEqual(Object.fromEntries(reportRows(md)), {
    'made-up-1': [
      { label: 'Dogs', value: '12 lab dogs | maybe 13', verdict: 'partly' },
      { label: 'Who paid', value: 'Unknown', verdict: 'match' },
    ],
  });
});

test('pre-check lines are matched to checklist lines by study and key, and say where their words came from', () => {
  const s = study('pan-2010-mct');
  const now = new Map(studyChecks(s, ds).map((i) => [i.key, i]));
  const tmp = mkdtempSync(join(tmpdir(), 'sniff-pre-'));
  const dir = join(tmp, 'made-up-precheck-2026-01-02-data');
  try {
    mkdirSync(join(dir, 'sources', 'fulltext'), { recursive: true });
    writeFileSync(join(dir, 'sources', 'fulltext', '123.txt'), 'Methods.\nTwelve   made-up\ndogs took part.\n');
    const line = (key: string, verdict: string, quote: string, quote_file: string, where = '', note = '') => ({ key, verdict, quote, quote_file, where_in_source: where, note });
    const lines = [
      line('population.dogs', 'mismatch', 'Twelve made-up dogs', 'sources/fulltext/123.txt', 'Methods.', 'It says twelve.'),
      line('funding', 'match', 'Paid by nobody', 'web:https://example.org/paper'),
      line('design.type', 'partly', 'Words that are not in the file', 'sources/fulltext/123.txt'),
      line('design.measures', 'match', 'A quote', 'web:javascript:alert(1)'),
      line('arm:no-such-arm:result', 'match', '', ''),
      line('quality', 'judgement', '', '../../outside.txt'),
    ];
    const json = {
      batch: 'made-up',
      studies: [
        { id: s.id, sources_used: [], unavailable: 'No full text.', lines, study_notes: 'A made-up note.' },
        { id: 'no-such-study', sources_used: [], unavailable: '', lines: [line('funding', 'match', '', '')], study_notes: '' },
      ],
    };
    writeFileSync(join(dir, 'a.json'), JSON.stringify(json));
    writeFileSync(join(dir, 'b.json'), '{ not json');
    // The report beside the folder: what each line said then. Dogs said something else; funding said what it says now;
    // design.type's row has another label, so it can't be trusted to be the same line.
    const cell = (v: string) => v.replace(/\|/g, '\\|');
    const rows = [
      ['Dogs', '12 lab dogs | maybe 13', 'mismatch'],
      ['Who paid', now.get('funding')!.value, 'match'],
      ['An old label', 'Anything', 'partly'],
      ['How the result was measured', now.get('design.measures')!.value, 'match'],
      ['Result', 'Found a benefit', 'match'],
      ['How well it was run', now.get('quality')!.value, 'judgement'],
    ];
    const md = [`### Pan 2010 (\`${s.id}\`)`, '| Line | Site says | Verdict | Source words | Where |', '| --- | --- | --- | --- | --- |', ...rows.map((r) => `| ${cell(r[0])} | ${cell(r[1])} | ${r[2]} | x | y |`)];
    writeFileSync(join(tmp, 'made-up-precheck-2026-01-02.md'), md.join('\n'));

    const pre = readPrecheck(dir)!;
    assert.equal(pre.date, '2026-01-02');
    assert.ok(pre.problems.some((p) => p.includes('b.json')), 'a broken file went unmentioned');
    assert.ok(pre.problems.some((p) => p.includes('outside the pre-check folder')), 'a path outside the folder went unmentioned');

    const data = pageData(ds, '2026-12-04', pre);
    const view = data.studies.find((v) => v.id === s.id)!;
    const at = (key: string) => view.items.find((i) => i.key === key)!.pre!;

    const dogs = at('population.dogs');
    assert.equal(dogs.words, VERDICT_WORDS.mismatch);
    assert.match(dogs.words, /^Pre-check flagged this line: /);
    assert.equal(dogs.flagged, true);
    assert.equal(dogs.where, 'Methods');
    assert.equal(dogs.note, 'It says twelve.');
    assert.deepEqual({ ...dogs.source, href: dogs.source.kind === 'file' && dogs.source.href?.startsWith('file:') }, { kind: 'file', name: 'the full paper (123.txt)', href: true, found: true });
    assert.equal(dogs.changed, true);
    assert.equal(dogs.then, '12 lab dogs | maybe 13');

    const funding = at('funding');
    assert.equal(funding.flagged, false);
    assert.equal(funding.words, VERDICT_WORDS.match);
    assert.deepEqual(funding.source, { kind: 'web', href: 'https://example.org/paper' });
    assert.equal(funding.changed, false);
    assert.equal(funding.then, '');

    assert.equal(at('design.type').source.kind === 'file' && at('design.type').source.found, false, 'words not in the file were passed as found');
    assert.equal(at('design.type').changed, null, 'a report row with another label was trusted');
    assert.deepEqual(at('design.measures').source, { kind: 'web', href: null }, 'a link that is not a web address got through');
    assert.deepEqual(at('quality').source, { kind: 'none' });
    // A line the pre-check had nothing for says so, and so does every line of a study it never read.
    assert.equal(view.items.find((i) => i.key === 'design.duration_days')!.pre, null);
    for (const other of data.studies.filter((v) => v.id !== s.id)) {
      assert.equal(other.pre, null, other.id);
      assert.ok(other.items.every((i) => i.pre === null), other.id);
    }

    assert.deepEqual(view.pre, { unavailable: 'No full text.', notes: 'A made-up note.', thenKnown: true, lost: [{ key: 'arm:no-such-arm:result', words: VERDICT_WORDS.match }] });
    const p = data.precheck!;
    assert.equal(p.lines, 7);
    assert.equal(p.matched, 5);
    assert.deepEqual(p.unmatched, [`${s.id}: arm:no-such-arm:result`, 'no-such-study: funding']);
    assert.equal(p.changed, 1);
    assert.equal(p.changedStudies, 1);
    assert.equal(p.without, data.studies.reduce((n, v) => n + v.items.length, 0) - 5);

    // Ticks are still tied to the value alone, so the pre-check never makes a line ask for a tick again.
    for (const i of view.items) assert.equal(i.stamp, stamp(i.value));
    const html = pageHtml(data, '', '');
    assert.match(html, /class="card pre-card"/);
    assert.match(html, /not a check/);
    assert.match(html, /On 2026-01-02, an AI reader/);
    const block = html.match(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/)![1];
    assert.ok(!block.includes('<'), 'raw "<" inside the data block');
    assert.ok(!html.includes('—'), 'an em dash got into the page');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { checkIntegrity, findDataDir, loadData, type ClaimT, type Dataset, type StudyT } from '../../packages/data/src/index';
import { gradeCommand, gradeState, markClaimChecked, markStudyChecked, parseMarkArgs, REVIEWS, stamp, studyChecks, studyCommand } from '../lib/checking';
import { pageData, pageHtml } from '../lib/checklist-page';
import { commitPlan, planGradeMark, planStudyMark } from '../lib/mark-files';

const root = findDataDir();
const ds = loadData(root, { fresh: true });
const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const files = (folder: string) =>
  readdirSync(join(root, folder))
    .filter((f) => f.endsWith('.yaml'))
    .map((f) => ({ name: f, text: readFileSync(join(root, folder, f), 'utf8') }));
const study = (id: string) => ds.studies.find((s) => s.id === id)!;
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
  for (const f of files('studies')) {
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
  const text = files('studies')[0].text;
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
  for (const f of files('claims')) {
    const out = markClaimChecked(f.text);
    assert.equal(changedLines(f.text, out), 1, f.name);
    assert.deepEqual({ ...(parse(out) as ClaimT), status: 'draft' }, parse(f.text), f.name);
    assert.throws(() => markClaimChecked(out), /already marked/);
  }
});

test('a grade is ready only when a person has set it and every study shown for it is checked', () => {
  const allChecked: Dataset = { ...ds, studies: ds.studies.map((s) => ({ ...s, status: 'verified' as const, verified: { by: 'Daniel', on: '2026-12-05' } })) };
  const set = ds.claims.find((c) => c.grade.final !== null && c.evidence.some((e) => e.counts))!;
  // A grade can rest wholly on studies that don't count: "not tested alone" is only true if every one gave it in a mix.
  const mixOnly = ds.claims.find((c) => c.grade.final !== null && c.evidence.length > 0 && c.evidence.every((e) => !e.counts));
  if (mixOnly) {
    assert.equal(gradeState(mixOnly, ds).ready, false, `${mixOnly.id} is ready with none of its studies checked`);
    assert.equal(gradeState(mixOnly, ds).unchecked.length, new Set(mixOnly.evidence.map((e) => e.study)).size);
  }
  const unset = ds.claims.find((c) => c.grade.final === null)!;
  assert.ok(set && unset, 'expected one claim with a final grade and one without');

  const waiting = gradeState(set, ds);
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
  for (const c of ds.claims) {
    const verified: Dataset = { ...allChecked, claims: allChecked.claims.map((x) => (x.id === c.id ? { ...x, status: 'verified' as const } : x)) };
    assert.equal(checkIntegrity(verified).length === 0, gradeState(c, allChecked).ready, c.id);
    const tooSoon: Dataset = { ...ds, claims: ds.claims.map((x) => (x.id === c.id ? { ...x, status: 'verified' as const } : x)) };
    if (!gradeState(c, ds).ready) assert.ok(checkIntegrity(tooSoon).length > 0, `${c.id} would pass the build while not ready`);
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

test('the page lists every study and grade once, with the ones that unlock a set grade first', () => {
  const data = pageData(ds, '2026-12-03');
  assert.deepEqual(data.studies.map((s) => s.id).sort(), ds.studies.map((s) => s.id).sort());
  assert.deepEqual(data.grades.map((g) => g.id).sort(), ds.claims.map((c) => c.id).sort());
  const unchecked = data.studies.filter((s) => !s.checked);
  const firstOther = unchecked.findIndex((s) => !s.unlocks);
  if (firstOther !== -1) assert.ok(unchecked.slice(firstOther).every((s) => !s.unlocks), 'a study that unlocks a set grade sits under one that does not');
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

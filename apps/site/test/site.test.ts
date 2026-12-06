import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evidenceRows, GRADE_ORDER, gradeRank, loadData, suggestGrade, type EvidenceRow } from '@sniff/data';
import { BANDS, LEGEND, LOW_SHARE, MIN_TAP, QS_MAX, QS_MIN, pctFit, placeDots, strengthWord } from '../src/lib/strip';
import {
  byGradeThenProof,
  canadaStatus,
  claimLabelNames,
  claimNames,
  claimsForOutcome,
  claimView,
  contextPhrase,
  contextTag,
  fundingChip,
  fundingTally,
  GRADE_MEANINGS,
  isChecked,
  listItems,
  oneOfEachGrade,
  STATUS_WORDS,
  statusWords,
  whyUnchecked,
  worseCount,
} from '../src/lib/data';
import { matchesNames, searchKey } from '../src/lib/find';
import { POISON_LINES, POISON_LINES_CHECKED_ON } from '../src/lib/poison-lines';
import { CORRECTIONS_EMAIL, reportHref } from '../src/lib/site';
import { COMPARED_WORDS, designWords, durationText, howItWasDone, lengthText } from '../src/lib/study-words';
import { UNCONTROLLED_COMPARISONS } from '@sniff/data';
import { studyChecks } from '../../../scripts/lib/checking';

const ds = loadData(undefined, { fresh: true });

test('a study length never rounds a long way: 76 days is not "3 months"', () => {
  // Milgram 2007: 76 days, which its abstract calls "approximately 2 months".
  assert.equal(durationText(76), '11 weeks');
  assert.equal(durationText(84), '12 weeks');
  assert.equal(durationText(60), '2 months');
  assert.equal(durationText(90), '3 months');
  assert.equal(durationText(208), '7 months');
  assert.equal(durationText(225), 'about 7 months');
  assert.equal(durationText(42), '42 days');
  assert.equal(durationText(365), '1 year');
  // Every length on the site is within half a month of the real one.
  for (const s of ds.studies) {
    const d = s.design.duration_days;
    if (d === undefined) continue;
    const t = durationText(d);
    const shown = /week/.test(t) ? parseFloat(t) * 7 : /month/.test(t) ? parseFloat(t.replace('about ', '')) * 30.4 : /year/.test(t) ? parseFloat(t) * 365 : d;
    assert.ok(Math.abs(shown - d) <= 15.2 || /year/.test(t), `${s.id}: ${d} days shows as "${t}"`);
  }
});

test('a control food is described as having none of it or much less of it', () => {
  // Fritsch 2010 (carprofen): "a control food with low omega-3 fatty acid content".
  assert.match(COMPARED_WORDS['control-food'], /much less of it/);
});

test('"compared with dogs that didn\'t get it" is only said when some dogs went without it', () => {
  const NONE_WITHOUT = "Compared with dogs that didn't get it";
  for (const s of ds.studies) {
    const noneWent = Boolean(s.design.compared_with && UNCONTROLLED_COMPARISONS.includes(s.design.compared_with));
    const page = howItWasDone(s.design);
    const checklist = studyChecks(s, ds).find((i) => i.key === 'design.type')!.value;
    // The checklist shows the person exactly what the page says.
    assert.equal(checklist, designWords(s.design), `${s.id}: checklist and page disagree`);
    assert.ok(page.startsWith(`${checklist}.`), `${s.id}: page doesn't open with the design words`);
    if (noneWent) assert.ok(!page.includes(NONE_WITHOUT), `${s.id}: says some dogs went without it, but every dog got something`);
  }
  // McCarthy 2007: glucosamine and chondroitin against a pain drug.
  const mccarthy = ds.studies.find((s) => s.id === 'mccarthy-2007')!;
  assert.equal(howItWasDone(mccarthy.design).split('.')[0], 'Dogs were split into groups');
  // Brioschi 2020: every dog stayed on its pain drugs, and only some also got CBD. Those dogs went without it.
  const brioschi = ds.studies.find((s) => s.id === 'brioschi-2020')!;
  assert.equal(brioschi.design.compared_with, 'usual-care');
  assert.match(howItWasDone(brioschi.design), /^Compared with dogs that didn't get it\. Every dog stayed on the same treatment\. Only some also got it\. There was no placebo\./);
  assert.equal(brioschi.arms[0].design, 'controlled');
  // A placebo trial keeps its words.
  const placebo = ds.studies.find((s) => s.design.type === 'parallel' && s.design.compared_with === 'placebo')!;
  assert.match(howItWasDone(placebo.design), new RegExp(`^${NONE_WITHOUT}\\.`));
});

test("a paper's own words replace the fixed words when none fits, and grading still reads the fixed answer (Daniel, 2026-12-05)", () => {
  const base = ds.studies.find((s) => s.id === 'brioschi-2020')!;
  const withWords = (design: Partial<typeof base.design>) => ({ ...base, quality: null, design: { ...base.design, ...design } });
  // Randomization: the clause sits in "How well it was run", in place of "it doesn't say".
  const giffardLike = withWords({ randomized: 'unknown', randomized_text: 'the paper calls it randomized, but says puppies were put in a group as they arrived' });
  const run = strengthWord(giffardLike);
  assert.equal(run.word, 'Fair');
  assert.match(run.why, /^The paper calls it randomized, but says puppies were put in a group as they arrived;/);
  assert.equal(studyChecks(giffardLike, ds).find((i) => i.key === 'design.randomized')!.value, 'The paper calls it randomized, but says puppies were put in a group as they arrived. Counts as not shown.');
  // Even a well-run trial in every other way stays fair: anything short of "yes" counts as not met.
  assert.equal(strengthWord({ ...giffardLike, design: { ...giffardLike.design, blinding: 'double' }, population: { ...giffardLike.population, n_smallest_group: 50 } }).word, 'Fair');
  // Blinding: the page shows the paper's words, and the quality line no longer says everyone knew.
  const told = 'Owners who gave the CBD knew. Owners in the other group were not told there was a CBD group.';
  const brioschiLike = withWords({ blinding: 'none', blinding_text: told });
  assert.ok(howItWasDone(brioschiLike.design).endsWith(told));
  assert.doesNotMatch(strengthWord(brioschiLike).why, /everyone involved knew/);
  assert.match(strengthWord(brioschiLike).why, /^Not everyone involved was kept from knowing which dogs got it;/);
  // What the other dogs got: the page, the checklist and the weak-evidence line all use the paper's words.
  const other = 'The other dogs got it with a drug, chlorpheniramine.';
  const scottLike = { ...withWords({ compared_with: 'dose-comparison', compared_with_text: other }), arms: base.arms.map((a) => ({ ...a, design: 'uncontrolled' as const, compared_with: undefined })) };
  assert.match(howItWasDone(scottLike.design), /^Dogs were split into groups\. The other dogs got it with a drug, chlorpheniramine\./);
  assert.equal(strengthWord(scottLike).why, 'The other dogs got it with a drug, chlorpheniramine, so this trial counts as weak evidence.');
  const checks = studyChecks(scottLike, ds);
  assert.equal(checks.find((i) => i.key === 'design.compared_with')!.value, other);
  assert.equal(checks.find((i) => i.key === `arm:${base.arms[0].id}:design`)!.value, 'No dogs went without it (the other dogs got it with a drug, chlorpheniramine)');
});

test('the site only goes live after every citation is re-checked, as the footer and How we grade promise', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'));
  const steps = String(pkg.scripts.deploy).split('&&').map((s) => s.trim());
  // Each step runs only if the one before it passed, so a citation that no longer matches stops the deploy.
  assert.deepEqual(steps, ['npm run verify', 'npm run build', 'wrangler deploy']);
  assert.match(pkg.scripts.build, /^npm run check && /);
});

test('the big strip squeezes the low zone and still runs left to right', () => {
  assert.equal(pctFit(QS_MIN), 0);
  assert.equal(pctFit(14), LOW_SHARE);
  assert.equal(pctFit(QS_MAX), 100);
  assert.equal(pctFit(2), 0);
  assert.equal(pctFit(40), 100);
  for (let q = QS_MIN; q < QS_MAX; q += 0.5) assert.ok(pctFit(q + 0.5) > pctFit(q), `not increasing at ${q}`);
  // The bands under the strip cover the whole axis with no gaps.
  assert.equal(BANDS[0].from, QS_MIN);
  assert.equal(BANDS.at(-1)!.to, QS_MAX);
  for (let i = 1; i < BANDS.length; i++) assert.equal(BANDS[i].from, BANDS[i - 1].to);
});

test('every mark on every big strip is big enough to tap and none overlap at phone width', () => {
  const PHONE_TRACK = 232; // 320 px screen, less the page gutters and the strip card's padding
  for (const claim of ds.claims) {
    const rows = evidenceRows(claim, ds);
    const { dots } = placeDots(rows, { fit: true });
    for (const d of dots) assert.ok(d.size >= MIN_TAP, `${claim.id}: ${d.key} is ${d.size}px`);
    const boxes = dots.map((d) => {
      const x = (parseFloat(d.left) / 100) * PHONE_TRACK;
      return { key: d.key, x0: x - d.size / 2, x1: x + d.size / 2, y0: d.bottom, y1: d.bottom + d.size };
    });
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const overlap = a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
        assert.ok(!overlap, `${claim.id}: ${a.key} overlaps ${b.key}`);
      }
  }
});

test('a strip lists only the kinds of mark it shows, and always says so when a trial made things worse', () => {
  const lipoic = ds.claims.find((c) => c.id === 'lipoic-acid.senior-cognition.alone')!;
  const rows = evidenceRows(lipoic, ds);
  const { kinds } = placeDots(rows, { fit: true });
  assert.ok(kinds.has('worse'));
  assert.ok(!kinds.has('pet'), 'lipoic acid alone has no pet-dog study');
  assert.ok(worseCount(rows) >= 1);
  // Every kind the strip can report has a legend line, so nothing is shown without an explanation.
  const all = new Set<string>();
  for (const c of ds.claims) for (const k of placeDots(evidenceRows(c, ds), { fit: true }).kinds) all.add(k);
  for (const k of all) assert.ok(LEGEND.some((l) => l.kind === k), `no legend line for ${k}`);
  // "Made things worse" must not rest on colour: its legend line names the bar.
  assert.match(LEGEND.find((l) => l.kind === 'worse')!.text, /bar/);
});

test('harm is counted per study, and only where the trial counts for the claim', () => {
  const row = (id: string, result: EvidenceRow['result'], counts: boolean) => ({ study: { id }, result, counts }) as unknown as EvidenceRow;
  assert.equal(worseCount([row('a', 'negative', true), row('a', 'negative', true), row('b', 'positive', true)]), 1);
  assert.equal(worseCount([row('a', 'negative', false)]), 0);
  assert.equal(worseCount([]), 0);
});

test('the list runs best grade first, and inside a grade pet-dog evidence comes first', () => {
  const list = claimsForOutcome('senior-cognition');
  assert.ok(list.length > 0);
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1];
    const b = list[i];
    assert.ok(gradeRank(a.grade.grade) <= gradeRank(b.grade.grade), `${a.claim.id} should not sit above ${b.claim.id}`);
    if (a.grade.grade === b.grade.grade) assert.ok(Number(a.petEvidence) >= Number(b.petEvidence), `${b.claim.id} has pet-dog evidence but sits under ${a.claim.id}`);
    assert.ok(byGradeThenProof(a, b) <= 0);
  }
});

test('every grade has a plain meaning for the How we grade page', () => {
  for (const g of GRADE_ORDER) assert.ok(GRADE_MEANINGS[g].length > 20, `no meaning for ${g}`);
});

test('the plain meanings say what the rules do', () => {
  // A and B are both blocked by a strong pet-dog study that found nothing OR harm (strongPetNull in grade.ts).
  assert.match(GRADE_MEANINGS.A, /found nothing or harm/);
  assert.match(GRADE_MEANINGS.B, /found nothing or harm/);
  // D is not "no trials at all": weak trials that found nothing also land there (the D-fallback rule),
  // and a claim with no studies is "not graded", not D.
  const weakNull = { counts: true, strength: 'weak', result: 'no-effect', population: 'pet', funding: 'unknown', group: 'g' } as unknown as EvidenceRow;
  assert.equal(suggestGrade([weakNull]).grade, 'D');
  assert.equal(suggestGrade([]).grade, 'not-graded');
  assert.doesNotMatch(GRADE_MEANINGS.D, /^No trial in dogs/);
  assert.match(GRADE_MEANINGS.D, /weak studies/);
});

test('poison line links dial the number that is printed', () => {
  assert.match(POISON_LINES_CHECKED_ON, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(POISON_LINES.length >= 1);
  for (const l of POISON_LINES) {
    const printed = l.display.replace(/\D/g, '');
    assert.equal(printed.length, 10, `${l.name}: expected a 10-digit number`);
    assert.equal(l.tel, `+1${printed}`, `${l.name}: the link and the printed number differ`);
    assert.match(l.source, /^https:\/\//);
  }
});

test('every grade carries exactly one of two statuses, and "checked" means the claim is verified', () => {
  assert.equal(statusWords({ status: 'verified' }), 'Verified');
  assert.equal(statusWords({ status: 'draft' }), 'Not yet verified');
  for (const c of ds.claims) {
    const v = claimView(c);
    assert.ok(v.status === STATUS_WORDS.checked || v.status === STATUS_WORDS.unchecked);
    assert.equal(v.checked, c.status === 'verified');
    // A grade can't read "checked" while a study it rests on is still unchecked, or while nobody has set it.
    if (isChecked(c)) {
      assert.equal(v.uncheckedStudies, 0, `${c.id} says checked but has unchecked studies`);
      assert.notEqual(c.grade.final, null, `${c.id} says checked but nobody set the grade`);
    }
  }
});

test('an unchecked grade says why, without claiming a person set a grade nobody set', () => {
  const view = (final: string | null, uncheckedStudies: number) => ({ claim: { grade: { final } }, uncheckedStudies }) as unknown as Parameters<typeof whyUnchecked>[0];
  assert.match(whyUnchecked(view(null, 0)), /^Nobody has set this grade yet\.$/);
  assert.match(whyUnchecked(view(null, 2)), /^Nobody has set this grade yet, and 2 of the studies/);
  assert.match(whyUnchecked(view('C', 1)), /^This grade is set, but the study behind it hasn't been verified/);
  assert.match(whyUnchecked(view('C', 0)), /^This grade is set, but the last check/);
});

test('"paid for by a company that sells it" is only said outright when it is true of every study', () => {
  const row = (id: string, funding: EvidenceRow['funding'], counts = true) => ({ study: { id }, funding, counts }) as unknown as EvidenceRow;
  assert.equal(fundingChip([]), 'No studies');
  assert.equal(fundingChip([row('a', 'industry'), row('b', 'industry')]), 'Paid for by a company that sells it');
  assert.equal(fundingChip([row('a', 'industry'), row('b', 'independent')]), 'Partly paid for by a company that sells it');
  assert.equal(fundingChip([row('a', 'mixed')]), 'Partly paid for by a company that sells it');
  assert.equal(fundingChip([row('a', 'independent')]), 'Paid for independently');
  assert.equal(fundingChip([row('a', 'unknown')]), "Doesn't say who paid");
  assert.equal(fundingChip([row('a', 'unknown'), row('b', 'unknown')]), "The studies don't say who paid");
  assert.equal(fundingChip([row('a', 'independent'), row('b', 'unknown')]), 'Not every study says who paid');
  // Studies that don't count toward the grade don't colour its tag, unless nothing counts at all.
  assert.equal(fundingChip([row('a', 'independent'), row('b', 'industry', false)]), 'Paid for independently');
  assert.equal(fundingChip([row('b', 'industry', false)]), 'Paid for by a company that sells it');
  // Two arms of one study are one study.
  assert.equal(fundingChip([row('a', 'unknown'), row('a', 'unknown')]), "Doesn't say who paid");
  // A company that paid but isn't shown to sell it (2026-12-05): never "that sells it".
  assert.equal(fundingChip([row('a', 'company')]), 'Paid for by a company');
  assert.equal(fundingChip([row('a', 'company'), row('b', 'industry')]), 'Paid for by a company');
  assert.equal(fundingChip([row('a', 'company'), row('b', 'independent')]), 'Partly paid for by a company');
  assert.equal(fundingChip([row('a', 'mixed-company')]), 'Partly paid for by a company');
  assert.equal(fundingChip([row('a', 'mixed'), row('b', 'company')]), 'Partly paid for by a company');
});

test('a length the paper gives only in words is shown in its words', () => {
  assert.equal(lengthText(undefined, 'Each dog\'s shelter stay, 1 to 168 days'), "Each dog's shelter stay, 1 to 168 days");
  assert.equal(lengthText(undefined), 'length not reported');
  assert.equal(lengthText(56), durationText(56));
});

test('the who-paid count adds up to the number of studies', () => {
  const s = (flag: EvidenceRow['funding']) => ({ funding: { flag } });
  assert.equal(fundingTally([]), 'No studies');
  assert.equal(fundingTally([s('industry'), s('industry'), s('unknown')]), "2 of 3 by a company that sells it, 1 of 3 doesn't say");
  assert.equal(fundingTally([s('mixed'), s('independent')]), '1 of 2 partly by a company that sells it, 1 of 2 independently');
  assert.equal(fundingTally([s('unknown'), s('unknown')]), "2 of 2 don't say");
  assert.equal(fundingTally([s('company'), s('mixed-company')]), '1 of 2 by a company, 1 of 2 partly by a company');
  for (const c of ds.claims) {
    const studies = [...new Map(evidenceRows(c, ds).map((r) => [r.study.id, r.study])).values()];
    const counts = [...fundingTally(studies).matchAll(/(\d+) of \d+/g)].map((m) => Number(m[1]));
    assert.equal(counts.reduce((a, b) => a + b, 0), studies.length, c.id);
  }
});

test('how a thing was tested reads the same on every page', () => {
  assert.equal(contextTag({ context: 'alone', context_label: 'On its own' }), 'Tested alone');
  assert.equal(contextTag({ context: 'blend', context_label: 'In blends' }), 'Tested in a mix');
  assert.equal(contextTag({ context: 'blend', context_label: 'With ginkgo, vitamin E, B6' }), 'Tested in a mix with ginkgo, vitamin E, B6');
  assert.equal(contextTag({ context: 'combo', context_label: 'Together' }), 'Tested as a pair');
  assert.equal(contextTag({ context: 'diet', context_label: 'Whole diet' }), 'A whole diet');
  assert.equal(contextTag({ context: 'behaviour', context_label: 'Free' }), 'Free');
  assert.equal(contextPhrase({ context: 'alone', context_label: 'On its own' }), 'tested alone');
  // The old tag words are gone from every claim on the site.
  for (const c of ds.claims) assert.doesNotMatch(contextTag(c), /on its own|in blends/i, c.id);
});

test('the name box finds a supplement by its name or by what a label calls it', () => {
  assert.equal(searchKey('Omega-3 (DHA + EPA)'), 'omega3dhaepa');
  assert.equal(searchKey('  Acetyl-L-carnitine '), 'acetyllcarnitine');
  assert.equal(searchKey('Nestl\u00e9'), 'nestle');
  assert.ok(matchesNames('', ['anything']), 'an empty box shows every row');
  assert.ok(matchesNames('  ', ['anything']));
  assert.ok(matchesNames('OMEGA 3', [searchKey('Omega-3 (DHA)')]));
  assert.ok(!matchesNames('zinc', [searchKey('Omega-3 (DHA)')]));

  const list = claimsForOutcome('senior-cognition');
  const found = (typed: string) => list.filter((v) => matchesNames(typed, claimNames(v.claim).map(searchKey))).map((v) => v.claim.id);
  // Every row can be found by its own title, and by every label name of the ingredients in it.
  for (const v of list) for (const name of claimNames(v.claim)) assert.ok(found(name).includes(v.claim.id), `"${name}" doesn't find ${v.claim.id}`);
  assert.deepEqual(found('mct'), ['mct-oil.senior-cognition.alone']);
  assert.ok(found('caprylic').includes('mct-oil.senior-cognition.alone'));
  // A mix shows up under each thing in it.
  assert.ok(found('ginkgo').includes('phosphatidylserine.senior-cognition.blend'));
  assert.deepEqual(found('not a real supplement'), []);
});

test('each probiotic strain shows its own Canada status, not the probiotics page status', () => {
  const page = ds.ingredients.find((i) => i.id === 'probiotics')!;
  assert.equal(canadaStatus(page).listed, true);
  // Enterococcus faecalis has no List C entry, so the FK-23 row must not say it is allowed.
  const fk = claimView(ds.claims.find((c) => c.id === 'probiotics.itchy-skin.alone.fk-23')!);
  assert.equal(fk.canada.listed, false);
  const lgg = claimView(ds.claims.find((c) => c.id === 'probiotics.itchy-skin.alone.lgg')!);
  assert.equal(lgg.canada.listed, true);
  // Its "look for" line names the strain, not the word "probiotic".
  const look = claimLabelNames(lgg.claim);
  assert.ok(look.includes('LGG') && !look.includes('probiotic'), look.join(', '));
});

test('strains share one row on the goal page; every other claim keeps its own', () => {
  const items = listItems(claimsForOutcome('itchy-skin'));
  const groups = items.filter((i) => i.kind === 'group');
  assert.equal(groups.length, 1);
  const g = groups[0] as Extract<(typeof items)[number], { kind: 'group' }>;
  assert.equal(g.page.id, 'probiotics');
  assert.ok(g.views.every((v) => v.claim.page === 'probiotics' && v.claim.id.split('.').length === 4));
  // Each strain keeps its own grade inside the group.
  assert.ok(new Set(g.views.map((v) => v.grade.grade)).size > 1);
  // Joints has no group at all.
  assert.ok(listItems(claimsForOutcome('joint-mobility')).every((i) => i.kind === 'claim'));
});

test('the home page examples are real grades, one of each, in list order', () => {
  const goal = ds.goals.find((g) => g.id === 'senior-brain')!;
  const list = claimsForOutcome(goal.outcomes[0]).filter((v) => v.claim.id !== goal.free_option);
  const ex = oneOfEachGrade(list);
  assert.ok(ex.length >= 2 && ex.length <= 4);
  assert.equal(new Set(ex.map((v) => v.grade.grade)).size, ex.length, 'two examples share a grade');
  for (const v of ex) {
    assert.notEqual(v.grade.grade, 'not-graded');
    // Each example is the first of its grade on the list, so it is the one the list itself leads with.
    assert.equal(v.claim.id, list.find((x) => x.grade.grade === v.grade.grade)!.claim.id);
  }
  for (let i = 1; i < ex.length; i++) assert.ok(gradeRank(ex[i - 1].grade.grade) < gradeRank(ex[i].grade.grade));
  assert.equal(oneOfEachGrade(list, 1).length, 1);
});

test('Canada wording never calls a food or training "not a supplement" as if that were a ruling', () => {
  for (const ing of ds.ingredients.filter((i) => i.page)) {
    const c = canadaStatus(ing);
    assert.notEqual(c.text, 'Not a supplement');
    if (ing.ca_list_c?.status === 'not-applicable') assert.match(c.text, /rules don't apply/);
    assert.equal(c.listed, ing.ca_list_c?.status === 'listed');
  }
});

test('"Report a mistake" stays hidden until there is an address for it', () => {
  assert.equal(reportHref('MCT oil', ''), null);
  assert.equal(reportHref('MCT oil', '   '), null);
  assert.equal(reportHref('MCT oil', 'fixes@example.org'), 'mailto:fixes@example.org?subject=Mistake%20on%20Sniff%20Test%3A%20MCT%20oil');
  assert.equal(reportHref('MCT oil') === null, CORRECTIONS_EMAIL.trim() === '');
});

test('a grade with no pet-dog trial says lab dogs only when every trial used lab dogs', () => {
  // Gut, 2026-12-05: shelter dogs and pet-shop puppies are kennel dogs, not lab dogs.
  assert.equal(claimView(ds.claims.find((c) => c.id === 'colostrum.diarrhoea-prevention.alone')!).noPet, 'kennel');
  assert.equal(claimView(ds.claims.find((c) => c.id === 'probiotics.diarrhoea-prevention.blend.sf68')!).noPet, 'kennel');
  for (const c of ds.claims) {
    const v = claimView(c);
    const counted = v.rows.filter((r) => r.counts);
    if (v.noPet === 'lab') assert.ok(counted.every((r) => r.population === 'lab'), c.id);
    if (v.petEvidence) assert.equal(v.noPet, null, c.id);
  }
});

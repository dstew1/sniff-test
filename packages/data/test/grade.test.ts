import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from '../src/load';
import { allowedResults, evidenceRows, RULES_VERSION, STRONG_MIN_GROUP, strengthOf, suggestForClaim, suggestGrade, type EvidenceRow, type TrialFacts } from '../src/grade';
import type { StudyT } from '../src/schema';

// The grades the rules must suggest for every launch claim (architecture doc, section 4).
// If a rule change moves one of these, this test fails on purpose: decide, then update it here.
const EXPECTED: Record<string, string> = {
  'antioxidant-cofactor-diet.senior-cognition.diet': 'B',
  'mct-oil.senior-cognition.alone': 'C',
  'same.senior-cognition.alone': 'C',
  'omega-3.senior-cognition.blend': 'C',
  'omega-3.senior-cognition.alone': 'C',
  'lipoic-acid.senior-cognition.combo': 'C',
  'phosphatidylserine.senior-cognition.blend': 'C',
  'ginkgo.senior-cognition.alone': 'C',
  'apoaequorin.senior-cognition.alone': 'C',
  'homotaurine.senior-cognition.alone': 'C',
  'enrichment.senior-cognition.behaviour': 'C',
  'lipoic-acid.senior-cognition.alone': 'F',
  'alcar.senior-cognition.alone': 'F',
  // Was F. The blind read (2026-12-03) found Fragua 2017's result is mixed, not a clean null.
  'grape-blueberry-extract.senior-cognition.alone': 'C',
  'tryptophan.senior-cognition.alone': 'not-graded',
  'melatonin.senior-cognition.alone': 'not-graded',
  // Joints (rules v1, 2026-12-03). The scenarios in the joints research doc, part 3.
  'omega-3.joint-mobility.diet': 'C',
  'omega-3.joint-mobility.alone': 'C',
  'green-lipped-mussel.joint-mobility.alone': 'C',
  'green-lipped-mussel.joint-mobility.combo': 'C',
  'glucosamine.joint-mobility.combo': 'F',
  'glucosamine.joint-mobility.alone': 'not-graded',
  'collagen-type-ii.joint-mobility.alone': 'C',
  'collagen-peptides.joint-mobility.alone': 'C',
  'eggshell-membrane.joint-mobility.alone': 'C',
  'cbd.joint-mobility.alone': 'C',
  'turmeric.joint-mobility.alone': 'C',
  'msm.joint-mobility.alone': 'not-graded',
  'same.joint-mobility.alone': 'F',
  // Skin and coat (rules v1, built 2026-12-04). The scenarios in the skin and coat research doc, part 3, with
  // Daniel's answers applied. The fish oil + GLA oil pair is F, not the doc's C: decision 7 codes Saevik 2004's
  // itch and lesion results, which print no test between the groups, as no difference.
  'omega-3.itchy-skin.alone': 'B',
  'omega-3.itchy-skin.combo': 'F',
  'gla-oils.itchy-skin.alone': 'C',
  'flaxseed.itchy-skin.alone': 'F',
  'green-lipped-mussel.itchy-skin.alone': 'C',
  'cbd.itchy-skin.alone': 'C',
  'vitamin-e.itchy-skin.alone': 'C',
  'zinc.itchy-skin.alone': 'F',
  'pea.itchy-skin.alone': 'C',
  'colostrum.itchy-skin.alone': 'F',
  'probiotics.itchy-skin.alone.fk-23': 'C',
  'probiotics.itchy-skin.alone.lgg': 'C',
  'probiotics.itchy-skin.alone.sf68': 'F',
  'probiotics.itchy-skin.alone.l-137': 'F',
  'probiotics.itchy-skin.alone.pediococcus-postbiotic': 'C',
  'probiotics.itchy-skin.alone.k71': 'C',
  'omega-3.coat-skin.alone': 'F',
  'flaxseed.coat-skin.alone': 'D',
  'biotin.coat-skin.alone': 'C',
  'brewers-yeast.coat-skin.alone': 'not-graded',
  // Gut and probiotics (2026-12-05). Expected grades from the research doc, Part 2.
  'probiotics.acute-diarrhoea.alone.ecn-1917': 'C',
  'probiotics.acute-diarrhoea.alone.ahc7': 'C',
  'probiotics.acute-diarrhoea.alone.sf68': 'C',
  'probiotics.acute-diarrhoea.alone.s-boulardii': 'C',
  'cellulose.acute-diarrhoea.alone': 'F',
  'psyllium.acute-diarrhoea.alone': 'F',
  'smectite.acute-diarrhoea.alone': 'C',
  'antisecretory-factor.acute-diarrhoea.alone': 'F',
  'probiotics.chronic-gut.alone.s-boulardii': 'C',
  'probiotics.chronic-gut.alone.b-velezensis': 'F',
  'probiotics.chronic-gut.alone.lgg': 'D',
  'probiotics.chronic-gut.blend.sf68': 'F',
  'beta-glucan.chronic-gut.alone': 'C',
  'psyllium.chronic-gut.alone': 'C',
  'probiotics.diarrhoea-prevention.blend.sf68': 'C',
  'probiotics.diarrhoea-prevention.alone.sf68': 'F',
  'probiotics.diarrhoea-prevention.alone.cect-30021': 'C',
  'probiotics.diarrhoea-prevention.alone.cect-30022': 'C',
  'probiotics.diarrhoea-prevention.alone.ahc7': 'C',
  'colostrum.diarrhoea-prevention.alone': 'C',
};

test('every launch claim gets the expected suggested grade', () => {
  const ds = loadData(undefined, { fresh: true });
  assert.deepEqual(ds.errors, []);
  const got: Record<string, string> = {};
  for (const c of ds.claims) got[c.id] = suggestForClaim(c, ds).grade;
  assert.deepEqual(got, EXPECTED);
});

test('study strength thresholds', () => {
  assert.equal(strengthOf('controlled', 16), 'strong');
  assert.equal(strengthOf('controlled', 15), 'fair');
  assert.equal(strengthOf('controlled', 14), 'fair');
  assert.equal(strengthOf('controlled', 13.5), 'weak');
  assert.equal(strengthOf('controlled', null), 'fair');
  assert.equal(strengthOf('uncontrolled', 24), 'weak');
  assert.equal(strengthOf('observational', 24), 'observational');
});

test('facts path: strong needs randomized, double-blinded and 10 or more dogs in the smallest group', () => {
  assert.equal(RULES_VERSION, 'v1');
  const ok: TrialFacts = { randomized: 'yes', blinding: 'double', nSmallest: STRONG_MIN_GROUP };
  assert.equal(strengthOf('controlled', null, ok), 'strong');
  // Each condition failing alone gives fair.
  assert.equal(strengthOf('controlled', null, { ...ok, randomized: 'no' }), 'fair');
  assert.equal(strengthOf('controlled', null, { ...ok, randomized: 'unknown' }), 'fair');
  assert.equal(strengthOf('controlled', null, { ...ok, blinding: 'single' }), 'fair');
  assert.equal(strengthOf('controlled', null, { ...ok, blinding: 'unknown' }), 'fair');
  assert.equal(strengthOf('controlled', null, { ...ok, nSmallest: STRONG_MIN_GROUP - 1 }), 'fair');
  // Unknown counts as not met: a group size the paper we read doesn't give is never assumed.
  assert.equal(strengthOf('controlled', null, { ...ok, nSmallest: undefined }), 'fair');
  // No comparison group is weak whatever the facts.
  assert.equal(strengthOf('uncontrolled', null, ok), 'weak');
  assert.equal(strengthOf('observational', null, ok), 'observational');
  // A quality score always wins: the facts path never touches a scored (Senior brain) trial.
  assert.equal(strengthOf('controlled', 14, ok), 'fair');
  assert.equal(strengthOf('controlled', 13, ok), 'weak');
});

test('no Senior brain trial reaches the facts path', () => {
  const ds = loadData(undefined, { fresh: true });
  for (const c of ds.claims.filter((x) => x.outcome === 'senior-cognition'))
    for (const r of evidenceRows(c, ds))
      if (r.qs === null) assert.equal(r.study.population.n_smallest_group, undefined, `${r.study.id} would go down the facts path`);
});

test('rule P1: an arm result follows its per-measure results', () => {
  assert.equal(allowedResults(undefined), null);
  assert.equal(allowedResults({}), null);
  assert.deepEqual(allowedResults({ 'force-plate': 'no-effect', 'owner-questionnaire': 'no-effect' }), ['no-effect']);
  assert.deepEqual(allowedResults({ 'force-plate': 'positive', 'vet-exam': 'positive' }), ['positive']);
  // An objective measure outranks a rating when no main measure is named.
  assert.deepEqual(allowedResults({ 'force-plate': 'positive', 'vet-exam': 'no-effect' }), ['positive']);
  // A benefit seen only by owners or vets, with no change on the force plate, is mixed.
  assert.deepEqual(allowedResults({ 'force-plate': 'no-effect', 'vet-exam': 'positive' }), ['mixed']);
  assert.deepEqual(allowedResults({ 'owner-questionnaire': 'positive', 'vet-exam': 'no-effect' }), ['mixed']);
  // The named main measure decides.
  assert.deepEqual(allowedResults({ 'owner-questionnaire': 'no-effect', 'vet-exam': 'positive' }, 'owner-questionnaire'), ['mixed']);
  assert.deepEqual(allowedResults({ 'force-plate': 'positive', 'activity-monitor': 'no-effect' }, 'force-plate'), ['positive']);
  assert.deepEqual(allowedResults({ 'force-plate': 'no-effect', 'owner-questionnaire': 'positive' }, 'owner-questionnaire'), ['mixed']);
  // A secondary question never moves the result (Hielm-Björkman 2012).
  assert.deepEqual(allowedResults({ 'force-plate': 'no-effect', 'owner-questionnaire-secondary': 'positive' }), ['no-effect']);
  assert.deepEqual(allowedResults({ 'force-plate': 'negative', 'vet-exam': 'positive' }), ['negative', 'mixed']);
});

test('rule P1 with kennel measures (Daniel, 2026-12-05): a pressure walkway counts as objective, kennel staff as a rating', () => {
  // Varney 2022 and Timlin 2026: gait on a pressure walkway, questionnaires filled in by kennel staff.
  assert.deepEqual(allowedResults({ 'pressure-walkway': 'positive', 'staff-questionnaire': 'no-effect' }), ['positive']);
  assert.deepEqual(allowedResults({ 'pressure-walkway': 'no-effect', 'staff-questionnaire': 'positive' }), ['mixed']);
  assert.deepEqual(allowedResults({ 'pressure-walkway': 'positive', 'staff-questionnaire': 'positive' }), ['positive']);
});

test('rule P1 with skin measures (Daniel, 2026-12-04): no skin measure outranks another', () => {
  assert.deepEqual(allowedResults({ 'itch-score': 'positive', 'lesion-score': 'positive' }), ['positive']);
  assert.deepEqual(allowedResults({ 'itch-score': 'no-effect', 'lesion-score': 'no-effect' }), ['no-effect']);
  // A split with no named main measure is mixed: itch better, lesions no different.
  assert.deepEqual(allowedResults({ 'itch-score': 'positive', 'lesion-score': 'no-effect' }), ['mixed']);
  // The named main measure decides: less itch drug needed than dogs on placebo is a benefit (Schafer 2024 style).
  assert.deepEqual(allowedResults({ 'drug-dose': 'positive', 'itch-score': 'positive', 'lesion-score': 'no-effect' }, 'drug-dose'), ['positive']);
  assert.deepEqual(allowedResults({ 'drug-dose': 'no-effect', 'itch-score': 'positive' }, 'drug-dose'), ['mixed']);
  // Skin water loss is a side question in itch trials and never decides.
  assert.deepEqual(allowedResults({ 'lesion-score': 'no-effect', 'skin-water-loss-secondary': 'positive' }), ['no-effect']);
  // A coat score on its own decides a coat trial.
  assert.deepEqual(allowedResults({ 'coat-score': 'no-effect' }), ['no-effect']);
});

// Synthetic rows for rules the launch data doesn't reach yet.
const fakeStudy = { id: 'x' } as StudyT;
const row = (over: Partial<EvidenceRow>): EvidenceRow => ({
  study: fakeStudy,
  armId: 'a',
  counts: true,
  population: 'pet',
  design: 'controlled',
  qs: 18,
  result: 'positive',
  funding: 'industry',
  group: 'g1',
  strength: 'strong',
  ...over,
});

test('A needs two independent groups of strong pet-dog trials, one independently funded', () => {
  assert.equal(suggestGrade([row({ group: 'g1' }), row({ group: 'g2', funding: 'independent' })]).grade, 'A');
  // Same group twice is not replication.
  assert.equal(suggestGrade([row({ group: 'g1' }), row({ group: 'g1', funding: 'independent' })]).grade, 'B');
  // No independent funding.
  assert.equal(suggestGrade([row({ group: 'g1' }), row({ group: 'g2' })]).grade, 'B');
});

test('a strong pet-dog null blocks A and B', () => {
  const rows = [row({ group: 'g1' }), row({ group: 'g2', funding: 'independent' }), row({ group: 'g3', result: 'no-effect' })];
  assert.equal(suggestGrade(rows).grade, 'C');
});

test('two strong lab trials from different groups make B', () => {
  assert.equal(suggestGrade([row({ population: 'lab', group: 'g1' }), row({ population: 'lab', group: 'g2' })]).grade, 'B');
  assert.equal(suggestGrade([row({ population: 'lab', group: 'g1' }), row({ population: 'lab', group: 'g1' })]).grade, 'C');
});

test('harm without a strong benefit is F', () => {
  assert.equal(suggestGrade([row({ population: 'lab', result: 'negative', qs: 15, strength: 'fair' })]).grade, 'F');
});

test('a single controlled study with mixed results is C, not F, and mixed never makes B', () => {
  assert.equal(suggestGrade([row({ population: 'lab', result: 'mixed' })]).grade, 'C');
  assert.equal(suggestGrade([row({ result: 'mixed', group: 'g1' }), row({ result: 'mixed', group: 'g2', funding: 'independent' })]).grade, 'C');
});

test('only observational evidence is D', () => {
  assert.equal(suggestGrade([row({ design: 'observational', strength: 'observational', result: 'no-effect' })]).grade, 'D');
});

test('no counted studies is not graded', () => {
  assert.equal(suggestGrade([]).grade, 'not-graded');
  assert.equal(suggestGrade([row({ counts: false })]).grade, 'not-graded');
});

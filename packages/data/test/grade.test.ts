import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from '../src/load';
import { strengthOf, suggestForClaim, suggestGrade, type EvidenceRow } from '../src/grade';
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

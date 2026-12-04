import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from '../src/load';
import { checkIntegrity } from '../src/integrity';
import { claimDoseRanges } from '../src/derive';
import { dogWeightText, forDog, fmtAmount, parseWeight, perKgText } from '../src/dose';
import { GRADE_ORDER, GRADE_WORDS } from '../src/grade';

const ds = loadData(undefined, { fresh: true });
const claim = (id: string) => {
  const c = ds.claims.find((x) => x.id === id);
  assert.ok(c, `missing claim ${id}`);
  return c;
};

test('all data loads and passes the integrity checks', () => {
  assert.deepEqual(checkIntegrity(ds), []);
});

test('studied dose ranges come from the counted trials that found a benefit', () => {
  assert.deepEqual(
    claimDoseRanges(claim('mct-oil.senior-cognition.alone'), ds).map((r) => [r.lo, r.hi, r.unit, r.basis]),
    [[1, 1, 'g', 'positive-counted']],
  );
  assert.deepEqual(
    claimDoseRanges(claim('omega-3.senior-cognition.blend'), ds).map((r) => [r.lo, r.hi, r.unit]),
    [[70, 94.5, 'mg']],
  );
  assert.deepEqual(
    claimDoseRanges(claim('same.senior-cognition.alone'), ds).map((r) => [r.lo, r.hi]),
    [[18, 20]],
  );
  // F claims have no positive trials, so the range is what was tested.
  assert.deepEqual(
    claimDoseRanges(claim('lipoic-acid.senior-cognition.alone'), ds).map((r) => [r.lo, r.hi, r.basis]),
    [[2.7, 11, 'counted']],
  );
});

test('dose for a dog', () => {
  assert.equal(forDog(18, 20, 'mg', 20), '360 to 400 mg');
  assert.equal(forDog(70, 94.5, 'mg', 20), '1,400 to 1,890 mg');
  assert.equal(forDog(1, 1, 'g', 20), '20 g');
  assert.equal(fmtAmount(5.46), '5.5');
});

test('per-kg text is what shows before anyone enters a weight', () => {
  assert.equal(perKgText(1, 1, 'g'), '1 g per kg');
  assert.equal(perKgText(70, 94.5, 'mg'), '70 to 94.5 mg per kg');
  assert.equal(perKgText(23.6, 23.6, 'mg'), '23.6 mg per kg');
});

test('the weight box accepts sensible weights in kg and lb', () => {
  assert.deepEqual(parseWeight('30', 'kg'), { ok: true, kg: 30 });
  assert.deepEqual(parseWeight(' 7.5 ', 'kg'), { ok: true, kg: 7.5 });
  assert.deepEqual(parseWeight('7,5', 'kg'), { ok: true, kg: 7.5 });
  const lb = parseWeight('66', 'lb');
  assert.ok(lb.ok);
  assert.ok(Math.abs(lb.kg - 29.94) < 0.01);
  assert.ok(parseWeight('1', 'kg').ok);
  assert.ok(parseWeight('120', 'kg').ok);
  assert.ok(parseWeight('265', 'lb').ok);
});

test('the weight box says so when it cannot use what was typed', () => {
  // Each of these used to be ignored silently, leaving old doses on screen beside a new number.
  for (const [raw, unit, reason] of [
    ['', 'kg', 'empty'],
    ['   ', 'kg', 'empty'],
    ['abc', 'kg', 'not-a-number'],
    ['-5', 'kg', 'not-a-number'],
    ['1e3', 'kg', 'not-a-number'],
    ['0', 'kg', 'too-low'],
    ['0.5', 'lb', 'too-low'],
    ['121', 'kg', 'too-high'],
    ['250', 'kg', 'too-high'],
    ['266', 'lb', 'too-high'],
  ] as const) {
    const r = parseWeight(raw, unit);
    assert.equal(r.ok, false, `${JSON.stringify(raw)} ${unit} should be refused`);
    if (!r.ok) {
      assert.equal(r.reason, reason);
      assert.match(r.message, /^Enter a weight from \d+ to \d+ (kg|lb)\.$/);
    }
  }
});

test('a saved weight reads back in the unit it was typed in', () => {
  assert.equal(dogWeightText(30, 'kg'), '30 kg');
  assert.equal(dogWeightText(7.5, 'kg'), '7.5 kg');
  assert.equal(dogWeightText(30, 'lb'), '66 lb (30 kg)');
  // The old label rounded a half-pound dog up to "1 lb (0.2 kg)". The box no longer accepts that weight at all.
  assert.equal(parseWeight('0.5', 'lb').ok, false);
});

test('every grade has words to sit beside its letter', () => {
  for (const g of GRADE_ORDER) assert.ok(GRADE_WORDS[g] && GRADE_WORDS[g].length > 3, `no words for ${g}`);
  assert.equal(new Set(GRADE_ORDER.map((g) => GRADE_WORDS[g])).size, GRADE_ORDER.length);
});

test('the not-graded words are true for every not-graded claim', () => {
  // Some not-graded claims have dog studies behind them, all given in a mix (tryptophan). So the
  // words must not say there are no dog studies.
  const notGraded = ds.claims.filter((c) => c.grade.final === 'not-graded');
  assert.ok(notGraded.some((c) => c.evidence.length > 0), 'expected a not-graded claim that has dog studies');
  assert.ok(notGraded.every((c) => c.evidence.every((e) => !e.counts)), 'a not-graded claim has a study that counts');
  assert.doesNotMatch(GRADE_WORDS['not-graded'], /not studied|no (dog )?studies/i);
  assert.match(GRADE_WORDS['not-graded'], /alone/);
});

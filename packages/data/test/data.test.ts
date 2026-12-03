import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from '../src/load';
import { checkIntegrity } from '../src/integrity';
import { claimDoseRanges } from '../src/derive';
import { forDog, fmtAmount } from '../src/dose';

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

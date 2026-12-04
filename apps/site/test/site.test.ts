import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evidenceRows, GRADE_ORDER, gradeRank, loadData, suggestGrade, type EvidenceRow } from '@sniff/data';
import { BANDS, LEGEND, LOW_SHARE, MIN_TAP, QS_MAX, QS_MIN, pctFit, placeDots } from '../src/lib/strip';
import { byGradeThenProof, claimsForOutcome, GRADE_MEANINGS, worseCount } from '../src/lib/data';
import { POISON_LINES, POISON_LINES_CHECKED_ON } from '../src/lib/poison-lines';

const ds = loadData(undefined, { fresh: true });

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

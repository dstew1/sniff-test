import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { findDataDir, loadData } from '../src/load';
import { checkIntegrity } from '../src/integrity';
import { claimDoseRanges, dogsSummary, measureLine, measureTallies } from '../src/derive';
import { dogsText } from '../../../apps/site/src/lib/study-words';
import { dogWeightText, doseText, forDog, fmtAmount, parseWeight, perDogText, perKgText } from '../src/dose';
import { evidenceRows, GRADE_ORDER, GRADE_WORDS } from '../src/grade';
import type { Dataset } from '../src/load';

const ds = loadData(undefined, { fresh: true });
const claim = (id: string) => {
  const c = ds.claims.find((x) => x.id === id);
  assert.ok(c, `missing claim ${id}`);
  return c;
};

test('all data loads and passes the integrity checks', () => {
  assert.deepEqual(checkIntegrity(ds), []);
});

test('no text is cut short by an unquoted comma inside { } (the tail would turn into a key with no value)', () => {
  // Found 2026-12-04: "condition: Pet dogs with osteoarthritis, in four groups" lost ", in four groups" silently,
  // because the schema drops unknown keys. Scan the raw YAML, before the schema sees it.
  const hits: string[] = [];
  const walk = (v: unknown, at: string) => {
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${at}[${i}]`));
    else if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v)) {
        if (/\s/.test(k) && (x === null || x === undefined)) hits.push(`${at}: "${k}"`);
        walk(x, `${at}.${k}`);
      }
  };
  const root = findDataDir();
  for (const dir of readdirSync(root))
    for (const f of readdirSync(join(root, dir)).filter((x) => x.endsWith('.yaml'))) walk(parse(readFileSync(join(root, dir, f), 'utf8')), `${dir}/${f}`);
  assert.deepEqual(hits, []);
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

test('every study says how it measured the result', () => {
  for (const s of ds.studies) assert.ok(s.design.measures.length > 0, `${s.id} has no measures`);
  // The 22 Senior brain studies were converted by rule: tasks, owner questionnaires, or both. Two were then
  // checked against their sources and corrected (2026-12-04): vets did the scoring. See the comments in their files.
  const handChecked: Record<string, string[]> = { 'reichling-2006': ['vet-exam'], 'reme-2008': ['vet-exam', 'owner-questionnaire'] };
  const brain = ds.studies.filter((s) => s.quality !== null);
  assert.equal(brain.length, 22);
  for (const s of brain) {
    if (handChecked[s.id]) assert.deepEqual(s.design.measures, handChecked[s.id], s.id);
    else assert.ok(s.design.measures.every((m) => m === 'tasks' || m === 'owner-questionnaire'), s.id);
  }
});

test('a joint result must name one of the study measures and agree with them', () => {
  const study = ds.studies.find((s) => s.id === 'imhoff-2011')!;
  const bad = (arm: Partial<(typeof study.arms)[number]>): Dataset => ({
    ...ds,
    studies: ds.studies.map((s) => (s.id === study.id ? { ...s, arms: [{ ...s.arms[0], ...arm }] } : s)),
  });
  assert.deepEqual(checkIntegrity(ds), []);
  assert.match(checkIntegrity(bad({ domains: { 'activity-monitor': 'no-effect' } })).join('\n'), /activity-monitor is not one of its measures/);
  assert.match(checkIntegrity(bad({ result: 'positive' })).join('\n'), /result positive, but its per-measure results say no-effect/);
  // A trial compared only with a pain drug has no dogs that went without it, so it can't be controlled.
  const alves = ds.studies.find((s) => s.id === 'alves-2017')!;
  const controlled: Dataset = { ...ds, studies: ds.studies.map((s) => (s.id === alves.id ? { ...s, arms: s.arms.map((a) => ({ ...a, design: 'controlled' as const })) } : s)) };
  assert.match(checkIntegrity(controlled).join('\n'), /compared with drug-only, so it can't be controlled/);
});

test('a per-dog amount is never scaled by weight', () => {
  // Undenatured type II collagen was only ever given per dog (10 or 40 mg, whatever the dog's size).
  const uc = claimDoseRanges(claim('collagen-type-ii.joint-mobility.alone'), ds);
  assert.equal(uc.length, 1);
  assert.equal(uc[0].per, 'dog');
  assert.equal(perDogText(10, 10, 'mg'), '10 mg per dog');
  assert.equal(perDogText(1, 10, 'mg'), '1 to 10 mg per dog');
  for (const kg of [null, 5, 30, 60]) assert.equal(doseText('dog', 40, 40, 'mg', kg), '40 mg per dog');
  // A per-kg amount still scales once a weight is typed, and stays per kg until then.
  assert.equal(doseText('kg', 18, 20, 'mg', null), '18 to 20 mg per kg');
  assert.equal(doseText('kg', 18, 20, 'mg', 20), '360 to 400 mg');
  // Senior brain amounts are all per kg, as before.
  for (const c of ds.claims.filter((x) => x.outcome === 'senior-cognition')) for (const r of claimDoseRanges(c, ds)) assert.equal(r.per, 'kg', c.id);
});

test('the per-measure line counts only trials with a comparison group, and only main measures', () => {
  const rows = evidenceRows(claim('glucosamine.joint-mobility.combo'), ds);
  const fp = measureTallies(rows).find((t) => t.measure === 'force-plate')!;
  // Moreau 2003 and Gupta 2012 used a force plate; neither found a difference. Kampa 2023's chew used one
  // too, but it had MSM and an avocado and soy extract in it, so it doesn't count toward the pair
  // (Daniel, 2026-12-04) and stays off this line.
  assert.deepEqual([fp.trials, fp.better], [2, 0]);
  assert.match(measureLine(rows), /^Force plate: no difference in either trial\./);
  // Hielm-Björkman 2012's secondary owner question doesn't count as an owner result.
  const fish = measureTallies(evidenceRows(claim('omega-3.joint-mobility.alone'), ds)).find((t) => t.measure === 'owner-questionnaire')!;
  assert.equal(fish.better, 0);
  // Two trials that both found a benefit read "both", never "all 2" (CBD: Gamble 2018 and Talsma 2024 vet scores).
  const cbd = measureLine(evidenceRows(claim('cbd.joint-mobility.alone'), ds));
  assert.ok(!/all 2 trials/.test(cbd), cbd);
  assert.match(cbd, /Vets: better in both trials\./);
  // Senior brain domains aren't measures, so its rows get no line.
  assert.equal(measureLine(evidenceRows(claim('mct-oil.senior-cognition.alone'), ds)), '');
  // Gut measures read the way an owner would say them: "fewer" dogs with diarrhoea, never "better" (Gut, 2026-12-05).
  // SF68 with a prebiotic: Rose 2017 found fewer dogs with diarrhoea, Moxon 2026 found no difference.
  assert.equal(measureLine(evidenceRows(claim('probiotics.diarrhoea-prevention.blend.sf68'), ds)), 'Dogs with diarrhoea: fewer in 1 of 2 trials.');
});

test('a study that does not report how many dogs it had says so, and adds no dogs to a total', () => {
  // Fenimore 2017's abstract gives only percentages, so its count is unset, never estimated (Gut, 2026-12-05).
  const fenimore = ds.studies.find((s) => s.id === 'fenimore-2017')!;
  assert.equal(fenimore.population.n, undefined);
  assert.equal(dogsText(fenimore.population), 'Kennel dogs, number not reported');
  assert.equal(dogsText({ ...fenimore.population, n: 12 }), '12 kennel dogs');
  assert.equal(dogsSummary([fenimore]), 'None');
});

test('when the counted arms that found a benefit give no amount, the amount comes from the other counted arms', () => {
  // CBD for itch: the one positive arm (Mogi 2022, no comparison group) gave no amount; the controlled trials did.
  const cbd = claimDoseRanges(claim('cbd.itchy-skin.alone'), ds);
  assert.ok(cbd.length > 0);
  assert.equal(cbd[0].basis, 'counted');
  // Glucosamine + chondroitin: the one positive arm (McCarthy 2007) gave no amount, so the F row shows what the
  // placebo trials gave (Gupta 2012, D'Altilio 2007: 2,000 mg a dog), as its dose note says.
  const gc = claimDoseRanges(claim('glucosamine.joint-mobility.combo'), ds);
  assert.deepEqual(gc.map((r) => [r.lo, r.hi, r.unit, r.per, r.basis]), [[2000, 2000, 'mg', 'dog', 'counted']]);
  // A claim whose positive arms do give an amount keeps using only those (fish oil for itch: Logas, Schafer).
  for (const r of claimDoseRanges(claim('omega-3.itchy-skin.alone'), ds)) assert.equal(r.basis, 'positive-counted');
});

test('vitamin E in IU and probiotics in CFU read as people say them, and per-dog amounts never scale', () => {
  assert.equal(perDogText(400, 400, 'IU'), '400 IU per dog');
  assert.equal(perDogText(1e9, 1e9, 'CFU'), '1 billion CFU per dog');
  assert.equal(perDogText(5e8, 2e9, 'CFU'), '500 million to 2 billion CFU per dog');
  assert.equal(fmtAmount(1.5e9), '1.5 billion');
  for (const kg of [null, 5, 30]) assert.equal(doseText('dog', 1e9, 1e9, 'CFU', kg), '1 billion CFU per dog');
  // A per-kg IU amount still scales.
  assert.equal(doseText('kg', 10, 10, 'IU', 20), '200 IU');
});

test('a fourth part in a claim id names an ingredient the claim lists in also_on', () => {
  const base = ds.claims.find((c) => c.page === 'omega-3')!;
  const bad = { ...base, id: `${base.page}.${base.outcome}.${base.context}.no-such-ingredient` };
  const problems = checkIntegrity({ ...ds, claims: [...ds.claims.filter((c) => c.id !== base.id), bad] });
  assert.ok(problems.some((p) => p.includes('no-such-ingredient, which is not an ingredient')), problems.join('\n'));
  assert.ok(problems.some((p) => p.includes('so also_on must list it')), problems.join('\n'));
  const good = { ...base, id: `${base.page}.${base.outcome}.${base.context}.dha`, also_on: [...base.also_on, 'dha'] };
  const ok = checkIntegrity({ ...ds, claims: [...ds.claims.filter((c) => c.id !== base.id), good] });
  assert.ok(!ok.some((p) => p.includes(good.id)), ok.join('\n'));
});

test('every goal names at least one outcome, and every outcome it names exists', () => {
  for (const g of ds.goals) {
    assert.ok(g.outcomes.length > 0, g.id);
    for (const o of g.outcomes) assert.ok(ds.outcomes.some((x) => x.id === o), `${g.id}: ${o}`);
  }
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

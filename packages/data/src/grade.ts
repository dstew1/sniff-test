// Grading rules v1: the rules suggest a grade, a person decides.
// Changing a rule can regrade pages, so test/grade.test.ts pins the expected result for every claim.
// v1 (2026-12-03) adds the facts path for trials with no quality score (joint trials). Nothing else changed:
// every Senior brain claim has the same suggested grade as under v0.
import { OBJECTIVE_MEASURES, SECONDARY_SUFFIX, type ClaimT, type DomainResultT, type GradeT, type MeasureT, type ResultT, type StudyT } from './schema';
import { byId, type Dataset } from './load';

export const RULES_VERSION = 'v1';

/** Facts path: a trial with no quality score is strong only with at least this many dogs in its smallest group. */
export const STRONG_MIN_GROUP = 10;

/** The study facts the facts path reads. Each is a field a person can check in the paper. */
export interface TrialFacts {
  randomized: StudyT['design']['randomized'];
  blinding: StudyT['design']['blinding'];
  nSmallest?: number;
}

export type Strength = 'strong' | 'fair' | 'weak' | 'observational';
export type Population = 'lab' | 'pet' | 'kennel';

export interface EvidenceRow {
  study: StudyT;
  armId: string;
  counts: boolean;
  whyNot?: string;
  population: Population;
  design: 'controlled' | 'uncontrolled' | 'observational';
  qs: number | null;
  result: ResultT;
  funding: StudyT['funding']['flag'];
  group: string;
  strength: Strength;
}

export interface Suggestion {
  grade: GradeT;
  rule: string;
  reason: string;
}

/**
 * Scored trials (Senior brain): strong = controlled and quality 16+, fair = 14 to 15, weak = under 14.
 * Unscored trials (the facts path, Joints): strong = controlled, randomized, double-blinded and 10 or more
 * dogs in the smallest group; fair = controlled but short of one of those. Unknown counts as not met.
 * Either way, no comparison group is weak.
 */
export function strengthOf(design: EvidenceRow['design'], qs: number | null, facts?: TrialFacts): Strength {
  if (design === 'observational') return 'observational';
  if (design === 'uncontrolled') return 'weak';
  if (qs !== null) {
    if (qs >= 16) return 'strong';
    if (qs >= 14) return 'fair';
    return 'weak';
  }
  if (!facts) return 'fair';
  return facts.randomized === 'yes' && facts.blinding === 'double' && (facts.nSmallest ?? 0) >= STRONG_MIN_GROUP ? 'strong' : 'fair';
}

/**
 * Rule P1 (grading rules v1): the results an arm may carry, given its result for each measure.
 * - Every measure found no difference: no-effect. Every measure found a benefit: positive.
 * - Any measure found harm: negative or mixed.
 * - Some did and some didn't: the trial's named main measure decides; with none named, an objective
 *   measure (force plate, activity monitor) outranks a rating. A benefit owners or vets saw with no
 *   change on an objective measure is mixed.
 * Returns null when there is nothing to check (no per-measure results). Secondary questions don't count.
 */
export function allowedResults(domains: Record<string, DomainResultT> | undefined, main?: MeasureT): ResultT[] | null {
  const entries = Object.entries(domains ?? {}).filter(([k, v]) => !k.endsWith(SECONDARY_SUFFIX) && v !== 'not-tested');
  if (!entries.length) return null;
  const vals = entries.map(([, v]) => v);
  if (vals.includes('negative')) return ['negative', 'mixed'];
  if (vals.every((v) => v === 'positive')) return ['positive'];
  if (vals.every((v) => v === 'no-effect')) return ['no-effect'];
  const get = (m: string) => (domains ?? {})[m];
  const isObjective = (m: string) => (OBJECTIVE_MEASURES as string[]).includes(m);
  const objective = entries.filter(([k]) => isObjective(k));
  const objectiveNull = objective.some(([, v]) => v === 'no-effect');
  if (main && get(main) && get(main) !== 'not-tested') {
    if (get(main) !== 'positive') return ['mixed'];
    return !isObjective(main) && objectiveNull ? ['mixed'] : ['positive'];
  }
  if (objective.length && objective.every(([, v]) => v === 'positive')) return ['positive'];
  return ['mixed'];
}

/** The facts a study gives the facts path. */
export const trialFacts = (study: StudyT): TrialFacts => ({
  randomized: study.design.randomized,
  blinding: study.design.blinding,
  nSmallest: study.population.n_smallest_group,
});

export function evidenceRows(claim: ClaimT, ds: Pick<Dataset, 'studies'>): EvidenceRow[] {
  const studies = byId(ds.studies);
  return claim.evidence.map((e) => {
    const study = studies.get(e.study);
    if (!study) throw new Error(`${claim.id}: unknown study ${e.study}`);
    const arm = study.arms.find((a) => a.id === e.arm);
    if (!arm) throw new Error(`${claim.id}: study ${e.study} has no arm ${e.arm}`);
    const qs = study.quality?.score ?? null;
    return {
      study,
      armId: arm.id,
      counts: e.counts,
      whyNot: e.why_not,
      population: study.population.type,
      design: arm.design,
      qs,
      result: arm.result,
      funding: study.funding.flag,
      group: study.research_group,
      strength: strengthOf(arm.design, qs, trialFacts(study)),
    };
  });
}

const isPositive = (r: EvidenceRow) => r.result === 'positive';
/** Mixed results (helped on some measures or some dogs) count as some benefit: enough to rule out F, never enough for A or B. */
const hasBenefit = (r: EvidenceRow) => r.result === 'positive' || r.result === 'mixed';
const isNullOrWorse = (r: EvidenceRow) => r.result === 'no-effect' || r.result === 'negative';
const groups = (rows: EvidenceRow[]) => new Set(rows.map((r) => r.group)).size;

export const RULES: { grade: GradeT; text: string }[] = [
  { grade: 'not-graded', text: 'No dog studies found, or the ingredient was never tested on its own.' },
  {
    grade: 'F',
    text: 'Two or more controlled studies and none found any benefit; or one controlled study, no benefit, and nothing positive anywhere; or a strong or fair study showing harm with no strong study showing a benefit. Mixed results count as some benefit.',
  },
  {
    grade: 'A',
    text: 'Two or more strong studies in pet dogs found a benefit, from different research groups, at least one independently funded, and no strong pet-dog study found nothing.',
  },
  {
    grade: 'B',
    text: 'At least one strong pet-dog study found a benefit, or two strong lab studies from different groups did; and no strong pet-dog study found nothing or harm.',
  },
  { grade: 'C', text: 'Some controlled study found a benefit but the evidence falls short of B, results conflict or are mixed, or only uncontrolled studies found a benefit.' },
  { grade: 'D', text: 'Only observational or mechanism evidence in dogs.' },
];

export function suggestGrade(rows: EvidenceRow[]): Suggestion {
  const counted = rows.filter((r) => r.counts);
  if (rows.length === 0) return { grade: 'not-graded', rule: 'no-studies', reason: 'No dog studies found.' };
  if (counted.length === 0) return { grade: 'not-graded', rule: 'never-alone', reason: 'Never tested on its own; every study mixed it with other things.' };

  const controlled = counted.filter((r) => r.strength === 'strong' || r.strength === 'fair');
  const strong = counted.filter((r) => r.strength === 'strong');
  const anyBenefit = counted.some(hasBenefit);

  if (controlled.length >= 2 && !controlled.some(hasBenefit))
    return { grade: 'F', rule: 'F-two-null', reason: `${controlled.length} controlled studies, none found a benefit.` };
  if (controlled.length === 1 && !anyBenefit)
    return { grade: 'F', rule: 'F-single-null', reason: 'The one controlled study found no benefit (single trial).' };
  if (controlled.some((r) => r.result === 'negative') && !strong.some(isPositive))
    return { grade: 'F', rule: 'F-harm', reason: 'A controlled study found harm and no strong study found a benefit.' };

  const strongPetPos = strong.filter((r) => r.population === 'pet' && isPositive(r));
  const strongPetNull = strong.filter((r) => r.population === 'pet' && isNullOrWorse(r));
  const strongLabPos = strong.filter((r) => r.population !== 'pet' && isPositive(r));

  if (groups(strongPetPos) >= 2 && strongPetPos.some((r) => r.funding === 'independent') && strongPetNull.length === 0)
    return { grade: 'A', rule: 'A', reason: 'Independent strong pet-dog trials agree.' };

  if ((strongPetPos.length >= 1 || groups(strongLabPos) >= 2) && strongPetNull.length === 0)
    return {
      grade: 'B',
      rule: 'B',
      reason: strongPetPos.length >= 1 ? 'A strong pet-dog trial found a benefit, and none found nothing.' : 'Strong lab trials from two groups found a benefit.',
    };

  if (anyBenefit) {
    const why = strongPetNull.length
      ? 'Positive trials exist, but a strong pet-dog trial found nothing.'
      : controlled.some(isPositive)
        ? 'A controlled study found a benefit, but not enough strong or independent trials for B.'
        : controlled.some(hasBenefit)
          ? 'The best evidence is one controlled study with mixed results.'
          : 'Only studies without a control group found a benefit.';
    return { grade: 'C', rule: 'C', reason: why };
  }

  if (counted.every((r) => r.strength === 'observational'))
    return { grade: 'D', rule: 'D', reason: 'Only observational evidence in dogs.' };

  return { grade: 'D', rule: 'D-fallback', reason: 'Only weak evidence, none of it positive.' };
}

export function suggestForClaim(claim: ClaimT, ds: Pick<Dataset, 'studies'>): Suggestion {
  return suggestGrade(evidenceRows(claim, ds));
}

/** The grade a page shows: the person's final call if made, else the rules' suggestion (marked as a draft on the page). */
export function shownGrade(claim: ClaimT, ds: Pick<Dataset, 'studies'>): { grade: GradeT; isDraft: boolean; suggestion: Suggestion } {
  const suggestion = suggestForClaim(claim, ds);
  return { grade: claim.grade.final ?? suggestion.grade, isDraft: claim.grade.final === null, suggestion };
}

export const GRADE_ORDER: GradeT[] = ['A', 'B', 'C', 'D', 'F', 'not-graded'];
export const gradeRank = (g: GradeT) => GRADE_ORDER.indexOf(g);

/**
 * The words that always sit beside a grade letter. Worded so a reader can't take a letter for more
 * than it says (wording set by Daniel, 2026-12-03). Changing these changes no grade and no rule.
 */
export const GRADE_WORDS: Record<GradeT, string> = {
  A: 'Strong evidence it helps',
  B: 'Good evidence it helps',
  C: 'Some evidence, not settled',
  D: 'Unproven in dogs',
  F: "Tested: didn't help",
  // "Not graded" covers two cases: no dog studies at all, and dog studies that only ever gave it in a
  // mix (tryptophan). "Not tested alone" is true in both. "Not studied in dogs" was false for the second.
  'not-graded': 'Not tested alone in dogs',
};

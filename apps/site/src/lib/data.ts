// Server-side view of the dataset for pages. Loads once per build and fails the build on any data problem.
import {
  byId,
  checkIntegrity,
  claimDoseRanges,
  evidenceRows,
  gradeRank,
  loadData,
  shownGrade,
  type ClaimT,
  type DoseRange,
  type EvidenceRow,
  type GradeT,
  type IngredientT,
  type StudyT,
} from '@sniff/data';

export const ds = loadData();
const problems = checkIntegrity(ds);
if (problems.length) throw new Error(`Sniff Test data has ${problems.length} problem(s):\n- ${problems.join('\n- ')}`);

export const ingredientsById = byId(ds.ingredients);
export const studiesById = byId(ds.studies);
export const BUILD_DATE = new Date().toISOString().slice(0, 10);
/** Early preview until every claim is verified: final grade set AND its counted studies checked by a person. */
export const anyDraft = ds.claims.some((c) => c.status !== 'verified');
export const settledCount = ds.claims.filter((c) => c.grade.final !== null).length;

export function canadaStatus(ing: IngredientT | undefined): { text: string; listed: boolean; tone: 'ok' | 'neg' | 'muted' } {
  const s = ing?.ca_list_c?.status ?? 'not-checked';
  if (s === 'listed') return { text: 'Allowed in Canada', listed: true, tone: 'ok' };
  if (s === 'not-listed') return { text: 'Not allowed in Canada', listed: false, tone: 'neg' };
  if (s === 'not-applicable') return { text: 'Not a supplement', listed: false, tone: 'muted' };
  return { text: 'Canada: not checked yet', listed: false, tone: 'muted' };
}

export function fundingChip(rows: EvidenceRow[]): string {
  const use = rows.some((r) => r.counts) ? rows.filter((r) => r.counts) : rows;
  if (!use.length) return 'No studies';
  const flags = new Set(use.map((r) => r.funding));
  if (flags.has('industry')) return 'Industry funded';
  if (flags.has('mixed')) return 'Mixed funding';
  if (flags.has('independent') && flags.size === 1) return 'Independent';
  return 'Funding not reported';
}

export interface ClaimView {
  claim: ClaimT;
  page: IngredientT;
  grade: ReturnType<typeof shownGrade>;
  rows: EvidenceRow[];
  ranges: DoseRange[];
  petEvidence: boolean;
  labOnly: boolean;
  canada: ReturnType<typeof canadaStatus>;
  funding: string;
  href: string;
  /** Counted studies a person hasn't checked against the paper yet. */
  uncheckedStudies: number;
  /** Who set the final grade and when, if anyone has. */
  setBy: { by: string; date: string } | null;
}

export function claimView(claim: ClaimT): ClaimView {
  const rows = evidenceRows(claim, ds);
  const counted = rows.filter((r) => r.counts);
  const page = ingredientsById.get(claim.page)!;
  return {
    claim,
    page,
    grade: shownGrade(claim, ds),
    rows,
    ranges: claimDoseRanges(claim, ds),
    petEvidence: counted.some((r) => r.population === 'pet'),
    labOnly: counted.length > 0 && counted.every((r) => r.population !== 'pet'),
    canada: canadaStatus(page),
    funding: fundingChip(rows),
    href: `/ingredients/${claim.page}/`,
    uncheckedStudies: new Set(counted.filter((r) => r.study.status !== 'verified').map((r) => r.study.id)).size,
    setBy: claim.grade.final !== null && claim.grade.history.length ? { by: claim.grade.history.at(-1)!.by, date: claim.grade.history.at(-1)!.date } : null,
  };
}

export function claimsForOutcome(outcome: string): ClaimView[] {
  return ds.claims
    .filter((c) => c.outcome === outcome)
    .map(claimView)
    .sort(byGradeThenProof);
}

/**
 * List order. Best grade first. Inside one grade (ten of the first fifteen claims are a C), the
 * ones a reader can lean on most come first: tested in pet dogs, then grades a person has set,
 * then ingredients allowed in Canada, then A to Z.
 */
export function byGradeThenProof(a: ClaimView, b: ClaimView): number {
  return (
    gradeRank(a.grade.grade) - gradeRank(b.grade.grade) ||
    Number(b.petEvidence) - Number(a.petEvidence) ||
    Number(a.grade.isDraft) - Number(b.grade.isDraft) ||
    Number(b.canada.listed) - Number(a.canada.listed) ||
    a.claim.title.localeCompare(b.claim.title)
  );
}

/**
 * What each grade means, in one plain sentence, for "How we grade" and the links beside every stamp.
 * These restate the rules in grade.ts for a reader. If a rule changes, change the sentence with it.
 */
export const GRADE_MEANINGS: Record<GradeT, string> = {
  A: 'Two or more well-run studies in pet dogs, from different research groups, found it helps. At least one was paid for independently, and no well-run pet-dog study found nothing or harm.',
  B: 'At least one well-run study in pet dogs found it helps, or two well-run lab studies from different groups did. No well-run pet-dog study found nothing or harm.',
  C: "Some sign it helps, but short of a B: the studies are few or small, only in lab dogs, don't agree, or had no comparison group.",
  D: 'No well-run trial in dogs has tested it. There are only weak studies or patterns seen in dogs, and none found it helps.',
  F: "Tested in dogs and didn't help, or made things worse.",
  'not-graded': 'No dog studies, or never tested on its own.',
};

/** "an A", "a B", "an F". */
export const gradeArticle = (g: string) => (g === 'A' || g === 'F' ? 'an' : 'a');

/** Counted trial arms on a claim that made things worse. Shown as its own flag beside the grade, so harm is never folded into a letter. */
export const worseCount = (rows: EvidenceRow[]) => new Set(rows.filter((r) => r.counts && r.result === 'negative').map((r) => r.study.id)).size;

/** A grade as words go in a sentence: "C", or "not graded". */
export const gradeLabel = (g: string) => (g === 'not-graded' ? 'not graded' : g);

export const POP_WORD: Record<StudyT['population']['type'], string> = { lab: 'lab', pet: 'pet', kennel: 'kennel' };

export function qualityBand(score: number | null | undefined): { word: string; index: number } {
  if (score === null || score === undefined) return { word: 'Not scored', index: -1 };
  if (score >= 18) return { word: 'Very high', index: 3 };
  if (score >= 16) return { word: 'Good', index: 2 };
  if (score >= 14) return { word: 'Medium', index: 1 };
  return { word: 'Low', index: 0 };
}

export function durationText(days: number): string {
  if (days >= 330) {
    const y = Math.round((days / 365) * 2) / 2;
    return `${y} ${y === 1 ? 'year' : 'years'}`;
  }
  if (days >= 56) return `${Math.round(days / 30.4)} months`;
  return `${days} days`;
}

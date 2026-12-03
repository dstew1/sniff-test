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
  type IngredientT,
  type StudyT,
} from '@sniff/data';

export const ds = loadData();
const problems = checkIntegrity(ds);
if (problems.length) throw new Error(`Sniff Test data has ${problems.length} problem(s):\n- ${problems.join('\n- ')}`);

export const ingredientsById = byId(ds.ingredients);
export const studiesById = byId(ds.studies);
export const DEFAULT_KG = 20;
export const BUILD_DATE = new Date().toISOString().slice(0, 10);
export const anyDraft = ds.claims.some((c) => c.grade.final === null);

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
  };
}

export function claimsForOutcome(outcome: string): ClaimView[] {
  return ds.claims
    .filter((c) => c.outcome === outcome)
    .map(claimView)
    .sort((a, b) => gradeRank(a.grade.grade) - gradeRank(b.grade.grade) || a.claim.title.localeCompare(b.claim.title));
}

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

// Server-side view of the dataset for pages. Loads once per build and fails the build on any data problem.
import {
  byId,
  checkIntegrity,
  claimDoseRanges,
  claimsForPage,
  evidenceRows,
  gradeRank,
  loadData,
  shownGrade,
  type ClaimT,
  type DoseRange,
  type EvidenceRow,
  type GoalT,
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
/** Early preview until every claim is verified: final grade set AND every study shown for it verified. */
export const anyDraft = ds.claims.some((c) => c.status !== 'verified');
export const settledCount = ds.claims.filter((c) => c.grade.final !== null).length;

export function canadaStatus(ing: IngredientT | undefined): { text: string; listed: boolean; tone: 'ok' | 'neg' | 'muted' } {
  const s = ing?.ca_list_c?.status ?? 'not-checked';
  if (s === 'listed') return { text: 'Allowed in Canada', listed: true, tone: 'ok' };
  if (s === 'not-listed') return { text: 'Not allowed in Canada', listed: false, tone: 'neg' };
  // Food and training aren't sold as pet health products, so Canada's supplement list has nothing to say about them.
  if (s === 'not-applicable')
    return { text: ing?.kind === 'diet' ? "A food, so Canada's supplement rules don't apply" : "Nothing to buy, so Canada's supplement rules don't apply", listed: false, tone: 'muted' };
  return { text: 'Canada: not checked yet', listed: false, tone: 'muted' };
}

export * from './study-words';
import { FUNDING_WORDS, type FundingFlag } from './study-words';

/**
 * Who paid, for the studies a grade rests on (or every study, if none count). One tag beside the grade.
 * "Paid for by a company that sells it" is only said outright when that is true of every one of them.
 */
export function fundingChip(rows: EvidenceRow[]): string {
  const use = rows.some((r) => r.counts) ? rows.filter((r) => r.counts) : rows;
  const flags = [...new Map(use.map((r) => [r.study.id, r.funding])).values()];
  if (!flags.length) return 'No studies';
  if (flags.every((f) => f === 'industry')) return FUNDING_WORDS.industry;
  // "A company" without "that sells it" when any of those companies isn't shown to sell it (2026-12-05).
  const company = (f: FundingFlag) => f === 'industry' || f === 'company';
  if (flags.every(company)) return FUNDING_WORDS.company;
  if (flags.some((f) => company(f) || f === 'mixed' || f === 'mixed-company'))
    return flags.every((f) => f !== 'company' && f !== 'mixed-company') ? FUNDING_WORDS.mixed : FUNDING_WORDS['mixed-company'];
  if (flags.every((f) => f === 'independent')) return FUNDING_WORDS.independent;
  return flags.some((f) => f === 'independent') ? "Not every study says who paid" : flags.length === 1 ? FUNDING_WORDS.unknown : "The studies don't say who paid";
}

/** "6 of 7 by a company that sells it, 1 doesn't say": who paid, counted across a page's studies. */
export function fundingTally(studies: Pick<StudyT, 'funding'>[]): string {
  const total = studies.length;
  if (!total) return 'No studies';
  const n = (f: FundingFlag) => studies.filter((s) => s.funding.flag === f).length;
  const of = (k: number) => `${k} of ${total}`;
  const parts: string[] = [];
  if (n('industry')) parts.push(`${of(n('industry'))} by a company that sells it`);
  if (n('company')) parts.push(`${of(n('company'))} by a company`);
  if (n('mixed')) parts.push(`${of(n('mixed'))} partly by a company that sells it`);
  if (n('mixed-company')) parts.push(`${of(n('mixed-company'))} partly by a company`);
  if (n('independent')) parts.push(`${of(n('independent'))} independently`);
  if (n('unknown')) parts.push(`${of(n('unknown'))} ${n('unknown') === 1 ? "doesn't" : "don't"} say`);
  return parts.join(', ');
}

/**
 * The one status every grade carries, in words. "Verified" means the grade is set AND every study shown for it,
 * counted or not, has been verified against its sources. integrity.ts refuses a verified claim that is missing
 * either, so `status: verified` is the whole test. Everything else is "not yet". Who verifies is said on How we
 * grade (Daniel, 2026-12-04: the label is "Verified" alone; an AI, Claude, does the verifying).
 */
export const STATUS_WORDS = { checked: 'Verified', unchecked: 'Not yet verified' } as const;
export const isChecked = (claim: Pick<ClaimT, 'status'>) => claim.status === 'verified';
export const statusWords = (claim: Pick<ClaimT, 'status'>) => (isChecked(claim) ? STATUS_WORDS.checked : STATUS_WORDS.unchecked);
export const checkedCount = ds.claims.filter(isChecked).length;

/** Why a grade still says "not yet verified", in one sentence, for the grade history. */
export function whyUnchecked(v: Pick<ClaimView, 'claim' | 'uncheckedStudies'>): string {
  const n = v.uncheckedStudies;
  const studies = n === 1 ? "the study behind it hasn't been verified" : `${n} of the studies behind it haven't been verified`;
  if (v.claim.grade.final === null) return n > 0 ? `Nobody has set this grade yet, and ${studies}.` : 'Nobody has set this grade yet.';
  return n > 0 ? `This grade is set, but ${studies} yet.` : "This grade is set, but the last check of its numbers hasn't been done yet.";
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/**
 * How the thing was tested, as a short tag: "Tested alone", "Tested in a mix". Worked out from the
 * claim's context so the wording is the same on every page. The claim's own label is kept where it
 * says more ("With ginkgo, vitamin E, B6") or isn't about testing at all ("Free").
 */
export function contextTag(claim: Pick<ClaimT, 'context' | 'context_label'>): string {
  switch (claim.context) {
    case 'alone':
      return 'Tested alone';
    case 'blend':
      return /^with /i.test(claim.context_label) ? `Tested in a mix ${lowerFirst(claim.context_label)}` : 'Tested in a mix';
    case 'combo':
      return 'Tested as a pair';
    case 'diet':
      return 'A whole diet';
    default:
      return claim.context_label;
  }
}
/** The same tag inside a sentence: "MCT oil, tested alone". */
export const contextPhrase = (claim: Pick<ClaimT, 'context' | 'context_label'>) => lowerFirst(contextTag(claim));

export interface ClaimView {
  claim: ClaimT;
  page: IngredientT;
  grade: ReturnType<typeof shownGrade>;
  rows: EvidenceRow[];
  ranges: DoseRange[];
  petEvidence: boolean;
  labOnly: boolean;
  /**
   * The words for a grade with no pet-dog trial behind it: "lab dogs" when every counted trial used lab dogs, or
   * "kennel" when some used kennel or shelter dogs (Gut, 2026-12-05: shelter dogs aren't lab dogs). null with pet evidence.
   */
  noPet: 'lab' | 'kennel' | null;
  canada: ReturnType<typeof canadaStatus>;
  funding: string;
  href: string;
  /** Verified, or not yet. The only status a grade shows. */
  checked: boolean;
  status: string;
  /** Studies shown for this claim, counted or not, that a person hasn't checked yet. */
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
    noPet:
      counted.length === 0 || counted.some((r) => r.population === 'pet') ? null : counted.every((r) => r.population === 'lab') ? 'lab' : 'kennel',
    // A claim for one probiotic strain is allowed or not by that strain's own List C entry, not the page's.
    canada: canadaStatus(variantOf(claim) ?? page),
    funding: fundingChip(rows),
    href: `/ingredients/${claim.page}/`,
    checked: isChecked(claim),
    status: statusWords(claim),
    uncheckedStudies: new Set(rows.filter((r) => r.study.status !== 'verified').map((r) => r.study.id)).size,
    setBy: claim.grade.final !== null && claim.grade.history.length ? { by: claim.grade.history.at(-1)!.by, date: claim.grade.history.at(-1)!.date } : null,
  };
}

/** The ingredient a four-part claim id ends with (probiotics.itchy-skin.alone.lgg: the LGG strain). */
export function variantOf(claim: Pick<ClaimT, 'id'>): IngredientT | undefined {
  const v = claim.id.split('.')[3];
  return v ? ingredientsById.get(v) : undefined;
}

export function claimsForOutcome(outcome: string): ClaimView[] {
  return ds.claims
    .filter((c) => c.outcome === outcome)
    .map(claimView)
    .sort(byGradeThenProof);
}

/**
 * Every name a reader might type to find a claim: its title, its ingredients and what labels call them.
 * Includes code names that are one maker's trademark (search_names): the find box matches them, the page never prints them.
 */
export function claimNames(claim: ClaimT): string[] {
  const names = [claim.title];
  for (const id of [claim.page, ...claim.also_on]) {
    const ing = ingredientsById.get(id);
    if (ing) names.push(ing.name, ...ing.aliases, ...ing.search_names);
  }
  return [...new Set(names)];
}

/** "On the label, look for": the first few label names of each ingredient in a claim. Never a code name or a brand. */
export function claimLabelNames(claim: ClaimT, perIngredient = 3): string[] {
  const names: string[] = [];
  // A strain's row names the strain, not "probiotic": that is what tells one product from another on a label.
  const variant = variantOf(claim);
  for (const id of variant ? [variant.id] : [claim.page, ...claim.also_on]) names.push(...(ingredientsById.get(id)?.aliases.slice(0, perIngredient) ?? []));
  return [...new Set(names)];
}

/** The goals an ingredient page has grades for, in the order the page shows them: newest goal first. */
export function goalsForPage(pageId: string): GoalT[] {
  const outcomes = new Set(claimsForPage(pageId, ds).map((c) => c.outcome));
  return ds.goals.filter((g) => g.outcomes.some((o) => outcomes.has(o))).sort((a, b) => GOAL_ORDER.indexOf(a.id) - GOAL_ORDER.indexOf(b.id));
}
/**
 * Goal order wherever goals share a page: newest first (decision 4, 2026-12-03, put Joints above Senior brain;
 * Skin and coat, built 2026-12-04, goes above both; Gut and probiotics, built 2026-12-05, goes above all three).
 */
export const GOAL_ORDER = ['gut', 'skin-coat', 'joints', 'senior-brain'];

/** Every claim on a goal, across its outcomes, in list order. For counts that cover the whole goal. */
export function claimsForGoal(goal: GoalT): ClaimView[] {
  return goal.outcomes.flatMap((o) => claimsForOutcome(o));
}

/** The goal an outcome belongs to. */
export const goalOfOutcome = (outcome: string) => ds.goals.find((g) => g.outcomes.includes(outcome));

/**
 * A goal page's list, with claims that share a page, outcome and context (one per probiotic strain) gathered into
 * one row that opens to show each. A group sits where its best claim would sit. Each claim keeps its own grade.
 */
export type ListItem = { kind: 'claim'; view: ClaimView } | { kind: 'group'; page: IngredientT; views: ClaimView[] };
export function listItems(views: ClaimView[]): ListItem[] {
  const key = (v: ClaimView) => `${v.claim.page}.${v.claim.outcome}.${v.claim.context}`;
  const counts = new Map<string, number>();
  for (const v of views) counts.set(key(v), (counts.get(key(v)) ?? 0) + 1);
  const out: ListItem[] = [];
  const groups = new Map<string, { kind: 'group'; page: IngredientT; views: ClaimView[] }>();
  for (const v of views) {
    if ((counts.get(key(v)) ?? 0) < 2) {
      out.push({ kind: 'claim', view: v });
      continue;
    }
    let g = groups.get(key(v));
    if (!g) {
      g = { kind: 'group', page: v.page, views: [] };
      groups.set(key(v), g);
      out.push(g);
    }
    g.views.push(v);
  }
  return out;
}

/** A goal page's link to an ingredient page. Pages with grades for two goals open on the goal the reader came from. */
export const hrefFromGoal = (pageId: string, goalId: string) =>
  goalsForPage(pageId).length > 1 ? `/ingredients/${pageId}/?from=${goalId}` : `/ingredients/${pageId}/`;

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
 * One claim from each grade, in list order, for the home page. Real grades picked by the same rule
 * as the list, so the front page can't drift from it. "Not graded" is left out: it isn't a grade.
 */
export function oneOfEachGrade(list: ClaimView[], max = 4): ClaimView[] {
  const seen = new Set<GradeT>();
  const out: ClaimView[] = [];
  for (const v of list) {
    const g = v.grade.grade;
    if (g === 'not-graded' || seen.has(g)) continue;
    seen.add(g);
    out.push(v);
    if (out.length === max) break;
  }
  return out;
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

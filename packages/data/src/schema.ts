// The single source of truth for what Sniff Test data looks like.
// The site, the grading rules, the checks and (later) Label Check all read data through these schemas.
import { z } from 'zod';

export const Id = z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'ids are lower-case words joined by hyphens');
export const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'dates are YYYY-MM-DD');

/** What a trial arm found overall. "mixed" = helped some dogs or measures but not others. */
export const Result = z.enum(['positive', 'no-effect', 'negative', 'mixed']);
export const DomainResult = z.enum(['positive', 'no-effect', 'negative', 'not-tested']);
export const Grade = z.enum(['A', 'B', 'C', 'D', 'F', 'not-graded']);
/** How an ingredient was given: on its own, as a named pair, inside a blend, as a whole diet, or as a behaviour (training). */
export const Context = z.enum(['alone', 'combo', 'blend', 'diet', 'behaviour']);
/**
 * How a result was measured. Pressure walkways and pressure plates count as force-plate.
 * Joint and skin trials record a result for each of these in `arms[].domains`.
 * Skin (Daniel, 2026-12-04): lesion-score is a vet's lesion score (CADESI, CADLI); itch-score is itch rated by an
 * owner or staff (PVAS); drug-dose is how much itch drug the dogs needed, against dogs on a placebo, with dose
 * changes following a plan the trial set in advance (made by vets in some trials, by owners from written
 * instructions in others); coat-score is coat rated by owners or blinded scorers; skin-water-loss is
 * TEWL, a side measure (`-secondary`) in itch trials.
 */
export const Measure = z.enum([
  'tasks',
  'force-plate',
  'activity-monitor',
  'vet-exam',
  'owner-questionnaire',
  'lesion-score',
  'itch-score',
  'drug-dose',
  'coat-score',
  'skin-water-loss',
  // Measurements of the hair (length, growth, shedding) or blood, rather than a score of the coat (Amundson 2025).
  'lab-tests',
  // Gut (Daniel, 2026-12-04). diarrhoea-days: how long diarrhoea lasted (time to normal or acceptable stool).
  // stool-score: how firm or loose the stool was, on a faecal score. disease-score: a vet's score of gut disease
  // activity (CCECAI, CIBDAI, CADS). diarrhoea-cases: how many dogs got diarrhoea, or the share of days with it.
  'diarrhoea-days',
  'stool-score',
  'disease-score',
  'diarrhoea-cases',
  // Kennel trials (Daniel, 2026-12-05). pressure-walkway: a mat that records how a dog spreads its weight as it
  // walks (Gait4Dogs, Varney 2022 and Timlin 2026); objective, like a force plate. staff-questionnaire: pain or
  // mobility questionnaires filled in by kennel staff, not owners; a rating, like owner-questionnaire.
  'pressure-walkway',
  'staff-questionnaire',
]);
export const MEASURES = Measure.options;
/** Objective measures outrank ratings when a trial names no main measure (grading rules v1). */
export const OBJECTIVE_MEASURES: readonly z.infer<typeof Measure>[] = ['force-plate', 'activity-monitor', 'pressure-walkway'];
/** A domains key ending in this is a secondary question: shown on the study, never used for the result. */
export const SECONDARY_SUFFIX = '-secondary';
/**
 * What the other dogs got. drug-only, other-supplement, dose-comparison and none mean no dogs went without it.
 * usual-care: every dog stayed on the same treatment and only some also got the supplement, with no placebo.
 * Those other dogs did go without it, so it is a comparison (Brioschi 2020).
 */
export const ComparedWith = z.enum(['placebo', 'control-food', 'untreated', 'usual-care', 'drug-only', 'other-supplement', 'dose-comparison', 'none']);
export const UNCONTROLLED_COMPARISONS: readonly z.infer<typeof ComparedWith>[] = ['drug-only', 'other-supplement', 'dose-comparison', 'none'];
/** The reviews a study can be read through. Blanchard 2025 is the Senior brain review and the default. */
export const Review = z.enum(['blanchard-2025', 'barbeau-gregoire-2022', 'patikorn-2023', 'pacheco-2025', 'della-rocca-2022', 'jensen-2019']);
/** Dose units. IU for vitamin E, CFU (live or killed bacteria counted) for probiotics. */
export const DoseUnit = z.enum(['g', 'mg', 'ug', 'IU', 'CFU']);

export const Dose = z
  .object({
    ingredient: Id,
    lo: z.number().positive(),
    /** Only when the study had two dose groups. */
    hi: z.number().positive().optional(),
    unit: DoseUnit,
    /** Every dose says what it is per. Label Check only compares per-kg-bw-day doses. */
    basis: z.enum(['per-kg-bw-day', 'per-dog-day', 'pct-diet']),
    as_given: z.string().optional(),
    /** Set when a food-based dose was converted using an assumed body weight. */
    assumed_bw_kg: z.number().positive().optional(),
    source: z.string().min(1),
  })
  .refine((d) => d.hi === undefined || d.hi >= d.lo, { message: 'hi must be >= lo' });

export const Arm = z.object({
  id: Id,
  label: z.string().min(1),
  ingredients: z.array(Id).min(1),
  context: Context,
  /** Arm-level design: an observational factor inside a randomized trial is still observational. */
  design: z.enum(['controlled', 'uncontrolled', 'observational']),
  result: Result,
  /**
   * true = what was read gives no test between this group and the other dogs, so the result is coded no-effect
   * "until the full paper shows one" (decision 7, 2026-12-04). The checklist says so, so the line can be verified.
   */
  no_between_group_test: z.boolean().optional(),
  /**
   * What the other dogs got, for this arm alone, when it differs from the study's (Vijarnsorn 2019: the study
   * compared mussel oil with a drug, but its add-on arm compared drug + mussel oil with drug + dummy capsule).
   */
  compared_with: ComparedWith.optional(),
  domains: z.record(z.string(), DomainResult).optional(),
  doses: z.array(Dose).default([]),
  summary: z.string().min(1),
});

export const Study = z.object({
  id: Id,
  species: z.literal('dog'),
  citation: z.object({
    short: z.string().min(1),
    /** Surname exactly as PubMed or Crossref lists it. Checked by `npm run verify`. */
    first_author: z.string().min(1),
    year: z.number().int().min(1950).max(2100),
    title: z.string().min(10),
    journal: z.string().min(1),
    pmid: z.string().regex(/^\d+$/).optional(),
    doi: z.string().regex(/^10\.\S+\/\S+$/).optional(),
  }),
  /**
   * Studies from the same group don't count as independent replication. A group is a chain of shared authors
   * (Daniel, 2026-12-05): a study joins a group if it shares an author with any study in it. Two name entries are one
   * person when the surname and initials match, or the surname and first initial match with the same workplace, and
   * nothing points to two people. The id is only a label and isn't shown on the site.
   */
  research_group: Id,
  population: z.object({
    type: z.enum(['lab', 'pet', 'kennel']),
    /** Dogs analysed. Unset = not reported in what was read (Fenimore 2017 gives only percentages). Never estimated. */
    n: z.number().int().positive().optional(),
    n_enrolled: z.number().int().positive().optional(),
    /**
     * The smallest group analysed, among the groups this record covers and the group they were compared with.
     * For a trial where each dog got both, the number that finished both. Unset = not reported in what was read.
     */
    n_smallest_group: z.number().int().positive().optional(),
    ages: z.string().optional(),
    condition: z.string().min(1),
  }),
  design: z.object({
    type: z.enum(['parallel', 'crossover', 'open-label', 'observational']),
    randomized: z.enum(['yes', 'no', 'unknown']),
    blinding: z.enum(['double', 'single', 'none', 'unknown']),
    /**
     * The paper's own words when no fixed answer fits (Daniel, 2026-12-05), like duration_text. Pages show these
     * instead of the fixed words; grading still reads the fixed answer, where anything short of "yes" or "double"
     * counts as not met. Giffard 2004 calls itself randomized but assigned puppies "as they arrived"; Brioschi 2020
     * told only some owners; DeParle 2005 doesn't say whether the other dogs got a dummy treatment.
     * randomized_text is one clause in lower case after the first word, as it sits in "How well it was run".
     */
    randomized_text: z.string().min(1).optional(),
    blinding_text: z.string().min(1).optional(),
    compared_with_text: z.string().min(1).optional(),
    /** For a trial where each dog got both, the length of one turn. Unset = not reported in what was read. */
    duration_days: z.number().int().positive().optional(),
    /**
     * The paper's own words when it gives no single length ("each dog's shelter stay, 1 to 168 days"; "3 to 5 weeks").
     * Shown instead of duration_days, which stays unset (Daniel, 2026-12-05). Not used in grading.
     */
    duration_text: z.string().min(1).optional(),
    measures: z.array(Measure).min(1),
    /** The measure the trial named as its main one, if it named one. */
    main_measure: Measure.optional(),
    compared_with: ComparedWith.optional(),
  }),
  /** Score on the modified CAMARADES checklist from Blanchard et al. 2025. null when not scored. */
  quality: z.object({ score: z.number().min(0).max(30), scored_by: z.string().min(1) }).nullable(),
  /**
   * industry / mixed: a company that sells it paid (all or part). company / mixed-company: a company paid, but what we
   * read doesn't say it sells what was tested (Daniel, 2026-12-05). Only `independent` matters to the grading rules.
   */
  funding: z.object({ flag: z.enum(['industry', 'company', 'independent', 'mixed', 'mixed-company', 'unknown']), who: z.string().optional() }),
  arms: z.array(Arm).min(1),
  provenance: z.object({
    read: z.array(z.enum(['abstract', 'full-text', 'via-review'])).min(1),
    /** Which review `via-review` and `from_review` mean. */
    review: Review.default('blanchard-2025'),
    from_review: z.array(z.string()).default([]),
    note: z.string().optional(),
  }),
  status: z.enum(['draft', 'verified']),
  verified: z.object({ by: z.string().min(1), on: IsoDate }).nullable(),
});

export const ListC = z.object({
  status: z.enum(['listed', 'not-listed', 'not-applicable', 'not-checked']),
  species: z.array(z.string()).default([]),
  routes: z.array(z.string()).default([]),
  /** undefined = not checked yet; [] = checked, none required. */
  label_statements: z.array(z.string()).optional(),
  effective: IsoDate.optional(),
  note: z.string().optional(),
  checked_on: IsoDate.optional(),
});

export const Ingredient = z.object({
  id: Id,
  name: z.string().min(1),
  kind: z.enum(['single', 'blend', 'diet', 'behaviour', 'component']),
  /** Names it appears under on labels. Label Check matches on these. */
  aliases: z.array(z.string()).default([]),
  /**
   * Code names that are also one maker's trademark (PCSO-524, NEM). The find box matches them, so a
   * bottle can be matched to its page, but no page prints them beside a grade (Daniel, 2026-12-03).
   */
  search_names: z.array(z.string()).default([]),
  /** true = gets its own page. */
  page: z.boolean().default(false),
  /** What it is, in a sentence or two, for a reader who has never heard of it. */
  what: z.string().optional(),
  /** One line at the top of the page, above the grade. For a legal line a reader must see first (CBD). */
  page_note: z.string().optional(),
  why: z.string().optional(),
  people_vs_dogs: z.string().optional(),
  safety: z.array(z.string()).default([]),
  ca_list_c: ListC.optional(),
});

export const Claim = z
  .object({
    /**
     * page.outcome.context, plus a fourth part when one page holds several claims for the same outcome and
     * context: a probiotic strain (probiotics.itchy-skin.alone.lgg). The fourth part is an ingredient id, and the
     * claim lists it in also_on.
     */
    id: z.string().regex(/^[a-z0-9-]+\.[a-z0-9-]+\.[a-z0-9-]+(\.[a-z0-9-]+)?$/, 'claim ids are page.outcome.context, or page.outcome.context.variant'),
    page: Id,
    also_on: z.array(Id).default([]),
    outcome: Id,
    context: Context,
    title: z.string().min(1),
    context_label: z.string().min(1),
    summary: z.string().min(1),
    dose_parts: z.array(z.object({ label: z.string(), ingredients: z.array(Id).min(1) })).default([]),
    dose_note: z.string().optional(),
    evidence: z
      .array(z.object({ study: Id, arm: Id, counts: z.boolean(), why_not: z.string().optional() }))
      .default([]),
    would_change: z.object({ up: z.string(), down: z.string() }).optional(),
    grade: z.object({
      /** null until a person makes the call. */
      final: Grade.nullable(),
      override_reason: z.string().nullable(),
      history: z
        .array(z.object({ date: IsoDate, from: Grade.nullable(), to: Grade, by: z.string().min(1), reason: z.string().min(1) }))
        .default([]),
    }),
    status: z.enum(['draft', 'verified']),
  })
  .refine((c) => c.evidence.every((e) => e.counts || e.why_not), {
    message: 'evidence that does not count toward the grade needs a why_not',
  });

export const Hazard = z.object({
  id: Id,
  name: z.string().min(1),
  aliases: z.array(z.string()).default([]),
  what_happens: z.string().min(1),
  found_in: z.array(z.string()).default([]),
  thresholds: z
    .array(z.object({ label: z.string(), per_kg: z.number().positive(), unit: DoseUnit.default('mg'), source: z.string() }))
    .default([]),
  /** Shown instead of thresholds when there are none, or under them. Needed when "any amount" would be wrong (vitamin D, iron). */
  threshold_note: z.string().optional(),
  facts: z.array(z.object({ text: z.string(), source: z.string(), url: z.string().url().optional() })).default([]),
  /** Ingredient pages this hazard relates to. */
  related: z.array(Id).default([]),
  sources: z
    .array(
      z.object({
        pmid: z.string().regex(/^\d+$/),
        first_author: z.string(),
        year: z.number().int(),
        title: z.string(),
        journal: z.string(),
      }),
    )
    .min(1),
  ca_list_c_note: z.string().optional(),
});

export const Outcome = z.object({
  id: Id,
  name: z.string(),
  description: z.string(),
  /** true = studies for this outcome record a result per measure in `domains`, keyed by `design.measures`. */
  results_by_measure: z.boolean().default(false),
});

/** A published paper named on a page without its own study record (a mix on a goal page). Checked by `npm run verify`. */
export const Source = z.object({
  pmid: z.string().regex(/^\d+$/),
  first_author: z.string(),
  year: z.number().int(),
  title: z.string(),
  journal: z.string(),
});

export const Goal = z.object({
  id: Id,
  name: z.string(),
  /** One or more outcomes. With more than one, the page shows a list for each, in this order (Skin and coat). */
  outcomes: z.array(Id).min(1),
  intro: z.string(),
  /** One line for the home page card: what the goal page covers. */
  blurb: z.string().optional(),
  /** Steps under the title: how to use the page. */
  steps: z.array(z.string()).default([]),
  /** The last sentence of the short answer card. */
  short_note: z.string().optional(),
  /** Placeholder for the find box: names a reader might type. */
  find_hint: z.string().optional(),
  /** true = each row says what to look for on a label, from the ingredients' aliases. */
  label_names: z.boolean().default(false),
  /**
   * One fixed line near the top, before the list, for something a reader must see before any grade (Gut: when to
   * call the vet). Never a symptom checker: one sentence, the same for everyone.
   */
  alert: z.string().optional(),
  /** One short paragraph above the list: words a reader needs to read the rows (a force plate, a lesion score). */
  list_note: z.string().optional(),
  /** Short lines under the list: things sold for this goal that have no grade, and why. */
  side_notes: z.array(z.object({ text: z.string(), href: z.string().optional(), link_text: z.string().optional() })).default([]),
  based_on: z.string(),
  /** When the searches behind this page were last run. */
  searched_on: IsoDate.optional(),
  free_option: z.string().optional(),
  findings: z.array(z.object({ title: z.string(), text: z.string(), source: z.string(), studies: z.array(Id).default([]) })),
  /** The first sentence above the mixes ("Most joint chews mix several of these."). */
  mixes_intro: z.string().optional(),
  /** Trials of mixes. A trial of a mix can't say which part did the work, so none of these count toward a grade. */
  mixes: z
    .array(z.object({ what: z.string(), dogs: z.string(), found: z.string(), source: Source }))
    .default([]),
  /** The one warning at the foot of the page. */
  warning: z.object({ title: z.string(), text: z.string(), hazard: Id.optional() }).optional(),
});

export type StudyT = z.infer<typeof Study>;
export type ArmT = z.infer<typeof Arm>;
export type DoseT = z.infer<typeof Dose>;
export type IngredientT = z.infer<typeof Ingredient>;
export type ClaimT = z.infer<typeof Claim>;
export type HazardT = z.infer<typeof Hazard>;
export type OutcomeT = z.infer<typeof Outcome>;
export type GoalT = z.infer<typeof Goal>;
export type GradeT = z.infer<typeof Grade>;
export type ResultT = z.infer<typeof Result>;
export type MeasureT = z.infer<typeof Measure>;
export type DomainResultT = z.infer<typeof DomainResult>;
export type ComparedWithT = z.infer<typeof ComparedWith>;
export type DoseUnitT = z.infer<typeof DoseUnit>;

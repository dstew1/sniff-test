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

export const Dose = z
  .object({
    ingredient: Id,
    lo: z.number().positive(),
    /** Only when the study had two dose groups. */
    hi: z.number().positive().optional(),
    unit: z.enum(['g', 'mg', 'ug']),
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
  /** Studies from the same group don't count as independent replication. */
  research_group: Id,
  population: z.object({
    type: z.enum(['lab', 'pet', 'kennel']),
    n: z.number().int().positive(),
    n_enrolled: z.number().int().positive().optional(),
    ages: z.string().optional(),
    condition: z.string().min(1),
  }),
  design: z.object({
    type: z.enum(['parallel', 'crossover', 'open-label', 'observational']),
    randomized: z.enum(['yes', 'no', 'unknown']),
    blinding: z.enum(['double', 'single', 'none', 'unknown']),
    duration_days: z.number().int().positive(),
    measures: z.enum(['tasks', 'questionnaire', 'both']),
  }),
  /** Score on the modified CAMARADES checklist from Blanchard et al. 2025. null when not scored. */
  quality: z.object({ score: z.number().min(0).max(30), scored_by: z.string().min(1) }).nullable(),
  funding: z.object({ flag: z.enum(['industry', 'independent', 'mixed', 'unknown']), who: z.string().optional() }),
  arms: z.array(Arm).min(1),
  provenance: z.object({
    read: z.array(z.enum(['abstract', 'full-text', 'via-review'])).min(1),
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
  /** true = gets its own page. */
  page: z.boolean().default(false),
  why: z.string().optional(),
  people_vs_dogs: z.string().optional(),
  safety: z.array(z.string()).default([]),
  ca_list_c: ListC.optional(),
});

export const Claim = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+\.[a-z0-9-]+\.[a-z0-9-]+$/, 'claim ids are page.outcome.context'),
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
    .array(z.object({ label: z.string(), per_kg: z.number().positive(), unit: z.enum(['g', 'mg', 'ug']).default('mg'), source: z.string() }))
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

export const Outcome = z.object({ id: Id, name: z.string(), description: z.string() });

export const Goal = z.object({
  id: Id,
  name: z.string(),
  outcome: Id,
  intro: z.string(),
  based_on: z.string(),
  free_option: z.string().optional(),
  findings: z.array(z.object({ title: z.string(), text: z.string(), source: z.string(), studies: z.array(Id).default([]) })),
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

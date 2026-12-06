// What a person checks before a study or a grade can say "Checked by a person".
// Everything here is a pure function: nothing reads or writes a file, so all of it can be tested.
// The checklist page (scripts/checklist.ts) and the marking command (scripts/mark-checked.ts) are built on it.
import { parse } from 'yaml';
import {
  byId,
  Claim,
  fmtPerKg,
  Study,
  suggestForClaim,
  unitLabel,
  type ClaimT,
  type Dataset,
  type GradeT,
  type StudyT,
  type Suggestion,
} from '../../packages/data/src/index';
import { BLINDING_WORDS, blindingText, comparedText, COMPARED_WORDS, designWords, dogsText, FUNDER_KIND, lengthText, measuresText, POP_WORD, qualityBand, RESULT_WORDS } from '../../apps/site/src/lib/study-words';
import { strengthWord } from '../../apps/site/src/lib/strip';

type ReviewId = StudyT['provenance']['review'];
export interface ReviewInfo {
  id: ReviewId;
  /** How the checklist names it in a sentence: "Check it in the 2025 review." */
  name: string;
  short: string;
  title: string;
  journal: string;
  pubmed: string;
  fullText: string;
  doi: string;
}

/**
 * The reviews a study record can be drawn from (`provenance.review`). Each was read on PubMed:
 * Blanchard 2025 on 2026-12-03; Barbeau-Grégoire 2022 and Patikorn 2023 on 2026-12-04.
 * PMID, PMC id, DOI and title match for all three.
 */
export const REVIEWS: Record<ReviewId, ReviewInfo> = {
  'blanchard-2025': {
    id: 'blanchard-2025',
    name: 'the 2025 review',
    short: 'Blanchard and others, 2025',
    title: 'Enhancing cognitive functions in aged dogs and cats: a systematic review of enriched diets and nutraceuticals',
    journal: 'Geroscience',
    pubmed: 'https://pubmed.ncbi.nlm.nih.gov/39827310/',
    fullText: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12181554/',
    doi: 'https://doi.org/10.1007/s11357-025-01521-z',
  },
  'barbeau-gregoire-2022': {
    id: 'barbeau-gregoire-2022',
    name: 'the 2022 joint review',
    short: 'Barbeau-Grégoire and others, 2022',
    title: 'A 2022 Systematic Review and Meta-Analysis of Enriched Therapeutic Diets and Nutraceuticals in Canine and Feline Osteoarthritis',
    journal: 'International Journal of Molecular Sciences',
    pubmed: 'https://pubmed.ncbi.nlm.nih.gov/36142319/',
    fullText: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9499673/',
    doi: 'https://doi.org/10.3390/ijms231810384',
  },
  'patikorn-2023': {
    id: 'patikorn-2023',
    name: 'the 2023 CBD review',
    short: 'Patikorn and others, 2023',
    title: 'Efficacy and safety of cannabidiol for the treatment of canine osteoarthritis: a systematic review and meta-analysis of animal intervention studies',
    journal: 'Frontiers in Veterinary Science',
    pubmed: 'https://pubmed.ncbi.nlm.nih.gov/37781283/',
    fullText: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10540436/',
    doi: 'https://doi.org/10.3389/fvets.2023.1248417',
  },
  // Skin and coat (2026-12-04). Titles and ids from the saved PubMed records (PMID 40603066, 36139024).
  'pacheco-2025': {
    id: 'pacheco-2025',
    name: 'the 2025 probiotic review',
    short: 'Pacheco and others, 2025',
    title: 'Probiotics as an adjunct in the treatment of canine atopic dermatitis: a systematic review and meta-analysis of in vivo studies in dogs',
    journal: 'The Journal of Veterinary Medical Science',
    pubmed: 'https://pubmed.ncbi.nlm.nih.gov/40603066/',
    fullText: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12417725/',
    doi: 'https://doi.org/10.1292/jvms.24-0471',
  },
  'della-rocca-2022': {
    id: 'della-rocca-2022',
    name: 'a 2022 review of PEA',
    short: 'Della Rocca and Re, 2022',
    title: 'Palmitoylethanolamide and Related ALIAmides for Small Animal Health: State of the Art',
    journal: 'Biomolecules',
    pubmed: 'https://pubmed.ncbi.nlm.nih.gov/36139024/',
    fullText: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9496254/',
    doi: 'https://doi.org/10.3390/biom12091186',
  },
  // Gut and probiotics (2026-12-04). Title and ids from the saved PubMed record (PMID 31313372).
  'jensen-2019': {
    id: 'jensen-2019',
    name: 'a 2019 review of probiotic trials for the gut',
    short: 'Jensen and Bjørnvad, 2019',
    title: 'Clinical effect of probiotics in prevention or treatment of gastrointestinal disease in dogs: A systematic review',
    journal: 'Journal of Veterinary Internal Medicine',
    pubmed: 'https://pubmed.ncbi.nlm.nih.gov/31313372/',
    fullText: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC6766488/',
    doi: 'https://doi.org/10.1111/jvim.15554',
  },
};

/** The review a person needs open to check this study, or null when every line is checked in the paper. */
export function reviewFor(study: StudyT, items: CheckItem[]): ReviewInfo | null {
  const needed = study.provenance.read.includes('via-review') || study.provenance.from_review.length > 0 || items.some((i) => i.where !== 'paper');
  return needed ? REVIEWS[study.provenance.review] : null;
}

/**
 * Where a number should be checked.
 * - paper: in the paper itself (the abstract is fine if it says so).
 * - review: the number is the review's own work (a quality score, a per-kg conversion), so the review is the source.
 * - paper-or-review: a fact about the study that we took from the review. Check the paper if it can be read;
 *   the review's table counts if it can't (Daniel's rule, 2026-12-03). The study then says what was read.
 */
export type Where = 'paper' | 'review' | 'paper-or-review';

export interface CheckItem {
  /** Stable for a study, so a tick survives a rebuild of the page. */
  key: string;
  group: string;
  label: string;
  /** What the record says, in the words the page uses. */
  value: string;
  where: Where;
  hint?: string;
  /** True when a wrong value could change a grade, not only a line of text. */
  grade: boolean;
}

const ARM_DESIGN: Record<StudyT['arms'][number]['design'], string> = {
  controlled: "Compared with dogs that didn't get it",
  uncontrolled: 'No comparison group',
  observational: "Only watched, didn't test",
};
const ARM_CONTEXT: Record<StudyT['arms'][number]['context'], string> = {
  alone: 'given alone',
  // Not "as a pair": Moreau 2003's product also had manganese (verification run, 2026-12-04).
  combo: 'given together',
  blend: 'given in a mix',
  diet: 'a whole diet',
  behaviour: 'training and new experiences, not a supplement',
};
const BASIS: Record<StudyT['arms'][number]['doses'][number]['basis'], string> = {
  'per-kg-bw-day': ' per kg of body weight a day',
  'per-dog-day': ' per dog a day',
  'pct-diet': '% of the food (the number is a percentage)',
};

/** Arms of a study that some grade points at. Those are the ones a page shows. */
function shownArms(study: StudyT, ds: Pick<Dataset, 'claims'>): StudyT['arms'] {
  const used = new Set(ds.claims.flatMap((c) => c.evidence.filter((e) => e.study === study.id).map((e) => e.arm)));
  const arms = study.arms.filter((a) => used.has(a.id));
  return arms.length ? arms : study.arms;
}

/** Every fact a page shows about one study, or that a grade leans on, as a list to tick off. */
export function studyChecks(study: StudyT, ds: Pick<Dataset, 'studies' | 'claims' | 'ingredients'>): CheckItem[] {
  const ingredients = byId(ds.ingredients);
  const read = study.provenance.read;
  const onlyViaReview = read.length === 1 && read[0] === 'via-review';
  const fromReview = (path: string) => onlyViaReview || study.provenance.from_review.some((p) => p === path || path.startsWith(`${p}.`));
  const where = (path: string): Where => (fromReview(path) ? 'paper-or-review' : 'paper');
  const items: CheckItem[] = [];
  const about = 'The study';

  if (!study.citation.pmid && !study.citation.doi)
    items.push({
      key: 'citation',
      group: about,
      label: 'Citation',
      value: `${study.citation.title}. ${study.citation.journal}, ${study.citation.year}. First author: ${study.citation.first_author}.`,
      where: 'paper',
      hint: "No PubMed ID or DOI, so the automatic citation check can't cover this one.",
      grade: false,
    });
  items.push({
    key: 'population.dogs',
    group: about,
    label: 'Dogs',
    value: dogsText(study.population),
    where: where('population.n'),
    hint: 'Pet dogs and lab dogs are graded differently.',
    grade: true,
  });
  items.push({ key: 'population.condition', group: about, label: 'Who the dogs were', value: study.population.condition, where: where('population.condition'), grade: false });
  items.push({
    key: 'design.duration_days',
    group: about,
    label: 'How long',
    value: study.design.duration_text
      ? `${study.design.duration_text} (the paper gives no single length)`
      : study.design.duration_days === undefined
        ? 'Not reported in what we read (the page says "length not reported")'
        : `${study.design.duration_days} days (the page says "${lengthText(study.design.duration_days)}")`,
    where: where('design.duration_days'),
    grade: false,
  });
  items.push({ key: 'design.type', group: about, label: 'How it was done', value: designWords(study.design), where: where('design.type'), grade: false });
  items.push({
    key: 'design.blinding',
    group: about,
    label: 'Who knew which dogs got it',
    value:
      blindingText(study.design) ||
      (study.design.blinding === 'none'
        ? 'Nobody was kept from knowing. The page says nothing about it.'
        : "Not clear in what we read who was kept from knowing which dogs got it. The page says nothing about it."),
    where: where('design.blinding'),
    // For a joint trial, blinding is one of the facts that decides how much it counts.
    grade: !study.quality,
  });
  items.push({ key: 'design.measures', group: about, label: 'How the result was measured', value: `With ${measuresText(study.design.measures)}`, where: where('design.measures'), grade: false });
  if (study.design.compared_with)
    items.push({ key: 'design.compared_with', group: about, label: 'What the other dogs got', value: comparedText(study.design), where: where('design'), hint: 'A pain drug, another supplement or more of the same means no dogs went without it.', grade: true });
  // Joint trials have no quality score: strength comes from these facts (grading rules v1), so each can move a grade.
  if (!study.quality) {
    items.push({ key: 'design.randomized', group: about, label: 'Did chance decide which dogs got it?', value: study.design.randomized_text
        ? `${study.design.randomized_text.charAt(0).toUpperCase()}${study.design.randomized_text.slice(1).replace(/\.?$/, '.')} Counts as not shown.`
        : { yes: 'Yes', no: 'No', unknown: "Not reported in what we read" }[study.design.randomized], where: where('design.randomized'), grade: true });
    items.push({
      key: 'population.n_smallest_group',
      group: about,
      label: 'Dogs in the smallest group analysed',
      value: study.population.n_smallest_group === undefined ? 'Not reported in what we read' : String(study.population.n_smallest_group),
      where: where('population.n_smallest_group'),
      hint: 'Ten or more, with chance deciding and owners and vets not told, makes a joint trial "well run".',
      grade: true,
    });
    if (study.design.main_measure) items.push({ key: 'design.main_measure', group: about, label: 'The main measure the paper names', value: study.design.main_measure, where: 'paper', grade: true });
  }
  items.push({
    key: 'funding',
    group: about,
    label: 'Who paid',
    value: `${FUNDER_KIND[study.funding.flag]}${study.funding.who ? `: ${study.funding.who}` : ''}`,
    where: 'paper',
    hint: 'Look at the funding statement and where the authors work. An A needs a study paid for independently.',
    grade: true,
  });
  const sameGroup = ds.studies.filter((s) => s.id !== study.id && s.research_group === study.research_group).map((s) => s.citation.short);
  items.push({
    key: 'research_group',
    group: about,
    label: 'Research group',
    value: `"${study.research_group}". ${sameGroup.length ? `Same group as: ${sameGroup.join('; ')}.` : 'No other study here is from this group.'}`,
    where: 'paper',
    hint: "Check the author list. Studies from one group don't count as separate confirmation.",
    grade: true,
  });

  for (const arm of shownArms(study, ds)) {
    const group = `Group: ${arm.label}`;
    const names = arm.ingredients.map((id) => ingredients.get(id)?.name ?? id);
    items.push({ key: `arm:${arm.id}:what`, group, label: 'What the dogs got', value: `${names.join(', ')} (${ARM_CONTEXT[arm.context]})`,
      // `from_review: [arms]` means what the dogs got came from the review (Moreau 2003's abstract only says "a nutraceutical").
      where: fromReview('arms.ingredients') ? 'paper-or-review' : where('design'), hint: 'Only things given alone count toward a "tested alone" grade.', grade: true });
    const armCompared = arm.compared_with ?? study.design.compared_with;
    // The study's own words for the other dogs apply when the arm doesn't name its own comparison (Scott 1990).
    const otherDogs = !arm.compared_with && study.design.compared_with_text ? study.design.compared_with_text : armCompared ? COMPARED_WORDS[armCompared] : '';
    const armDesign =
      arm.design === 'uncontrolled' && armCompared && ['drug-only', 'other-supplement', 'dose-comparison'].includes(armCompared)
        ? `No dogs went without it (${otherDogs.replace(/^The other dogs got /, 'the other dogs got ').replace(/\.$/, '')})`
        : arm.design === 'controlled' && arm.compared_with
          ? `${ARM_DESIGN.controlled}. ${COMPARED_WORDS[arm.compared_with]}`
          : ARM_DESIGN[arm.design];
    items.push({ key: `arm:${arm.id}:design`, group, label: 'Comparison', value: armDesign, where: where('design'), grade: true });
    items.push({
      key: `arm:${arm.id}:result`,
      group,
      label: 'Result',
      value: arm.no_between_group_test
        ? `${RESULT_WORDS[arm.result]} (what we read gives no test between the groups, so it counts as no difference until the full paper shows one)`
        : RESULT_WORDS[arm.result],
      where: where('result'),
      grade: true,
    });
    items.push({ key: `arm:${arm.id}:summary`, group, label: 'What the page says it found', value: arm.summary, where: where('result'), grade: false });
    const measures = Object.entries(arm.domains ?? {}).filter(([k]) => !study.quality && k !== '');
    if (measures.length)
      items.push({
        key: `arm:${arm.id}:measures`,
        group,
        label: 'What each measure found, against the other dogs',
        value: `${measures.map(([k, v]) => `${k}: ${v}`).join('; ')}${arm.no_between_group_test ? ' (no test between the groups in what we read, so each counts as no difference)' : ''}`,
        where: where('result'),
        hint: 'Only differences between the groups count. Improving over time does not.',
        grade: true,
      });
    arm.doses.forEach((d, i) => {
      const amount = d.hi ? `${fmtPerKg(d.lo)} to ${fmtPerKg(d.hi)}` : fmtPerKg(d.lo);
      const worked = d.assumed_bw_kg ? ` Worked out by assuming a ${d.assumed_bw_kg} kg dog.` : '';
      const reviewsWork = Boolean(d.assumed_bw_kg) || /blanchard|review/i.test(d.source) || fromReview('doses');
      items.push({
        key: `arm:${arm.id}:dose:${d.ingredient}:${i}`,
        group,
        label: `Amount: ${ingredients.get(d.ingredient)?.name ?? d.ingredient}`,
        value: `${amount} ${unitLabel(d.unit)}${BASIS[d.basis]}.${d.as_given ? ` Given as: ${d.as_given}.` : ''}${worked}`,
        where: reviewsWork ? 'review' : 'paper',
        hint: d.source,
        grade: false,
      });
    });
  }

  const q = qualityBand(study.quality?.score);
  const facts = study.quality ? null : strengthWord(study);
  items.push(
    facts
      ? {
          key: 'quality',
          group: about,
          label: 'How well it was run',
          value: `${facts.word}. ${facts.why}`,
          where: 'paper',
          hint: 'Not scored by a review. Worked out from the lines above: comparison, chance, who knew, and the smallest group.',
          grade: true,
        }
      : {
          key: 'quality',
          group: `From ${REVIEWS[study.provenance.review].name}`,
          label: 'How well it was run',
          value: study.quality ? `Score ${study.quality.score} (${q.word})` : 'Not scored',
          where: 'review',
          hint: study.quality ? `Scored by ${study.quality.scored_by}.` : undefined,
          grade: true,
        },
  );
  return items;
}

/** A short fingerprint of a value. A tick is tied to it, so a tick falls away if the record changes. */
export function stamp(value: string): string {
  let h = 5381;
  for (let i = 0; i < value.length; i++) h = ((h << 5) + h + value.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

export interface GradeState {
  claim: ClaimT;
  final: GradeT | null;
  suggestion: Suggestion;
  /** Every study shown for the grade, counted or not. All of them put numbers on its page. */
  studies: StudyT[];
  unchecked: StudyT[];
  checked: boolean;
  /** A person has set the grade and checked every study shown for it, and only the last step is left. */
  ready: boolean;
  /** What still stands between this grade and "Checked by a person", in plain words. */
  waitingFor: string[];
}

export function gradeState(claim: ClaimT, ds: Pick<Dataset, 'studies'>): GradeState {
  const all = byId(ds.studies);
  const studies = [...new Set(claim.evidence.map((e) => e.study))].map((id) => all.get(id)!).filter(Boolean);
  const unchecked = studies.filter((s) => s.status !== 'verified');
  const checked = claim.status === 'verified';
  const final = claim.grade.final;
  const waitingFor: string[] = [];
  if (final === null) waitingFor.push('a grade from you');
  if (unchecked.length) waitingFor.push(unchecked.length === 1 ? '1 study to be checked' : `${unchecked.length} studies to be checked`);
  return { claim, final, suggestion: suggestForClaim(claim, ds), studies, unchecked, checked, ready: !checked && waitingFor.length === 0, waitingFor };
}

// ---- Marking a record as checked: text in, text out ----

export type ReadKind = StudyT['provenance']['read'][number];
const READ_ORDER: ReadKind[] = ['abstract', 'full-text', 'via-review'];
const IS_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A name as a YAML value: plain when it safely can be, quoted otherwise. */
const yamlName = (name: string) => (/^[A-Za-z][A-Za-z .'-]*$/.test(name) && !name.endsWith(' ') ? name : JSON.stringify(name));

function replaceOnce(text: string, pattern: RegExp, replacement: string, what: string): string {
  const hits = text.match(new RegExp(pattern.source, 'gm'));
  if (!hits || hits.length !== 1) throw new Error(`Expected exactly one ${what} line, found ${hits?.length ?? 0}. Edit this file by hand.`);
  return text.replace(pattern, replacement);
}

/**
 * Marks one study's YAML as checked by a person: status, who and when, and what was read.
 * Changes those three lines and nothing else. Throws rather than guess if the file isn't shaped as expected.
 */
export function markStudyChecked(text: string, o: { by: string; on: string; read: ReadKind[] }): string {
  if (!o.by.trim()) throw new Error('Needs the name of the person who checked it.');
  if (!IS_DATE.test(o.on)) throw new Error(`"${o.on}" is not a date like 2026-12-03.`);
  if (!o.read.length) throw new Error('Say what was read: abstract, paper or review.');
  if (/^status: verified[ \t]*\r?$/m.test(text)) throw new Error('This study is already marked as checked.');
  let out = replaceOnce(text, /^status: draft[ \t]*(\r?)$/m, 'status: verified$1', '"status: draft"');
  out = replaceOnce(out, /^verified: null[ \t]*(\r?)$/m, `verified: { by: ${yamlName(o.by.trim())}, on: "${o.on}" }$1`, '"verified: null"');
  const readLine = /^( {2}read: )\[([^\]]*)\][ \t]*(\r?)$/m;
  const had = (out.match(readLine)?.[2] ?? '').split(',').map((x) => x.trim()).filter(Boolean) as ReadKind[];
  const all = READ_ORDER.filter((k) => had.includes(k) || o.read.includes(k));
  out = replaceOnce(out, readLine, `$1[${all.join(', ')}]$3`, '"read: [...]"');
  const parsed = Study.safeParse(parse(out));
  if (!parsed.success) throw new Error(`The result would not be a valid study record: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  return out;
}

/** Marks one claim's YAML as checked by a person. Changes the status line and nothing else. */
export function markClaimChecked(text: string): string {
  if (/^status: verified[ \t]*\r?$/m.test(text)) throw new Error('This grade is already marked as checked.');
  const out = replaceOnce(text, /^status: draft[ \t]*(\r?)$/m, 'status: verified$1', '"status: draft"');
  const parsed = Claim.safeParse(parse(out));
  if (!parsed.success) throw new Error(`The result would not be a valid claim record: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  return out;
}

// ---- The command line ----

export const DEFAULT_CHECKER = 'Daniel';
export const USAGE = [
  'Usage:',
  '  npm run mark-checked study <study-id> <what you read: abstract, paper, review>',
  '  npm run mark-checked grade <claim-id>',
  '',
  'Examples:',
  '  npm run mark-checked study pan-2010-mct abstract review',
  '  npm run mark-checked grade mct-oil.senior-cognition.alone',
  '',
  `The check is recorded as done by ${DEFAULT_CHECKER}. Someone else adds by=Name at the end.`,
].join('\n');

const READ_WORD: Record<string, ReadKind> = { abstract: 'abstract', paper: 'full-text', 'full-text': 'full-text', fulltext: 'full-text', review: 'via-review', 'via-review': 'via-review' };

export type MarkCommand = { kind: 'study'; id: string; read: ReadKind[]; by: string } | { kind: 'grade'; id: string; by: string };

/** Reads the words after `npm run mark-checked`. No dashes anywhere, so PowerShell and npm pass them through untouched. */
export function parseMarkArgs(argv: string[]): MarkCommand {
  const words = argv.filter((w) => !w.startsWith('by='));
  const by = argv.find((w) => w.startsWith('by='))?.slice(3).trim() || DEFAULT_CHECKER;
  const [kind, id, ...rest] = words;
  if (kind !== 'study' && kind !== 'grade') throw new Error(`Say "study" or "grade" first.\n\n${USAGE}`);
  if (!id) throw new Error(`Which ${kind}? Give its id.\n\n${USAGE}`);
  if (kind === 'grade') {
    if (rest.length) throw new Error(`A grade takes only its id. Didn't expect: ${rest.join(' ')}\n\n${USAGE}`);
    return { kind, id, by };
  }
  const unknown = rest.filter((w) => !(w.toLowerCase() in READ_WORD));
  if (unknown.length) throw new Error(`Didn't understand: ${unknown.join(' ')}. Say what you read with: abstract, paper, review.\n\n${USAGE}`);
  const read = READ_ORDER.filter((k) => rest.some((w) => READ_WORD[w.toLowerCase()] === k));
  if (!read.length) throw new Error(`Say what you read: abstract, paper or review.\n\n${USAGE}`);
  return { kind, id, read, by };
}

/** The command the checklist page offers once every line of a study is ticked. */
export function studyCommand(id: string, read: ReadKind[]): string {
  const word: Record<ReadKind, string> = { abstract: 'abstract', 'full-text': 'paper', 'via-review': 'review' };
  return `npm run mark-checked study ${id} ${READ_ORDER.filter((k) => read.includes(k)).map((k) => word[k]).join(' ')}`.trim();
}
export const gradeCommand = (id: string) => `npm run mark-checked grade ${id}`;

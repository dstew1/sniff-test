// The words the site uses for one study: how it was done, what it found, who paid, how well it was run.
// Kept apart from data.ts (which loads the dataset) so the checklist in scripts/ can use the same
// words. A person checking a study then reads exactly what the page says.
import { UNCONTROLLED_COMPARISONS, type ResultT, type StudyT } from '@sniff/data';

export type FundingFlag = StudyT['funding']['flag'];

export const RESULT_WORDS: Record<ResultT, string> = {
  positive: 'Found a benefit',
  'no-effect': 'No effect',
  negative: 'Made things worse',
  mixed: 'Mixed results',
};

export const DESIGN_WORDS: Record<StudyT['design']['type'], string> = {
  parallel: "Compared with dogs that didn't get it",
  crossover: 'Each dog took a turn with it and a turn without it',
  'open-label': 'No comparison group',
  observational: "Only watched, didn't test",
};

/** Empty when nobody was blinded or the paper doesn't say: the page then says nothing about it. */
export const BLINDING_WORDS: Record<StudyT['design']['blinding'], string> = {
  double: 'Neither the people caring for the dogs nor the people testing them knew which dogs got it.',
  single: "Some of the people involved didn't know which dogs got it.",
  none: '',
  unknown: '',
};

type MeasureT = StudyT['design']['measures'][number];

/** One measure, as it sits in a sentence: "Measured with a force plate and owners' questionnaires." */
export const MEASURE_WORDS: Record<MeasureT, string> = {
  tasks: 'thinking tasks',
  'force-plate': 'a force plate (how much weight a dog puts on each leg)',
  'activity-monitor': 'an activity collar',
  'vet-exam': 'a vet exam',
  'owner-questionnaire': "owners' questionnaires",
  'lesion-score': "a vet's score of the skin sores and redness",
  'itch-score': 'an itch score',
  'drug-dose': 'how much itch drug the dogs needed',
  'coat-score': 'a coat score',
  'skin-water-loss': 'how much water the skin lets out (a sign of a weak skin barrier)',
  'lab-tests': 'hair measurements',
  'diarrhoea-days': 'how long the diarrhoea lasted',
  'stool-score': 'a stool score (how firm or runny)',
  'disease-score': "a vet's score of how bad the gut signs were",
  'diarrhoea-cases': 'how many dogs got diarrhoea',
  'pressure-walkway': 'a pressure walkway (how a dog spreads its weight as it walks)',
  'staff-questionnaire': 'questionnaires filled in by kennel staff',
};

/** "thinking tasks", "a force plate and a vet exam", "a, b and c". */
export function measuresText(measures: readonly MeasureT[]): string {
  const w = measures.map((m) => MEASURE_WORDS[m]);
  return w.length > 1 ? `${w.slice(0, -1).join(', ')} and ${w.at(-1)}` : (w[0] ?? '');
}

/** What each measure found, as a short label on a study card. */
export const MEASURE_LABELS: Record<MeasureT, string> = {
  tasks: 'Thinking tasks',
  'force-plate': 'Force plate',
  'activity-monitor': 'Activity collar',
  'vet-exam': 'Vet exam',
  'owner-questionnaire': 'Owners',
  'lesion-score': 'Skin lesions',
  'itch-score': 'Itch',
  'drug-dose': 'Itch drug needed',
  'coat-score': 'Coat',
  'skin-water-loss': 'Skin water loss',
  'lab-tests': 'Hair measurements',
  'diarrhoea-days': 'How long diarrhoea lasted',
  'stool-score': 'Stool',
  'disease-score': 'Gut disease score',
  'diarrhoea-cases': 'Dogs with diarrhoea',
  'pressure-walkway': 'Pressure walkway',
  'staff-questionnaire': 'Kennel staff',
};

/** What the other dogs in a trial got, as a sentence after "how it was done". */
export const COMPARED_WORDS: Record<NonNullable<StudyT['design']['compared_with']>, string> = {
  // Verification run, 2026-12-04: many placebos were oils (corn, olive, sunflower), not dummy pills.
  placebo: 'The other dogs got a placebo instead: a dummy treatment, or a plain oil such as corn or olive oil.',
  'control-food': 'The other dogs ate a similar food with none of it, or much less of it.',
  untreated: 'The other dogs got nothing.',
  'usual-care': 'Every dog stayed on the same treatment. Only some also got it. There was no placebo.',
  // A pain drug in the joint trials, an itch drug or an antihistamine in the skin trials. Some of these trials gave
  // dummy capsules to hide which dogs got what (Alves 2017, Vijarnsorn 2019), so this doesn't say "no placebo".
  'drug-only': 'The other dogs got a drug instead.',
  'other-supplement': 'The other dogs got another supplement. There was no placebo.',
  'dose-comparison': 'Every dog got some. The groups got different amounts.',
  none: 'The same dogs were followed over time.',
};

/**
 * The first words of "how it was done". A parallel trial where every dog got something (a pain drug,
 * another supplement, a different amount) didn't compare with dogs that didn't get it, so it says
 * only that the dogs were split into groups. The next sentence says what the other dogs got.
 */
export function designWords(d: StudyT['design']): string {
  const noneWentWithout = d.compared_with !== undefined && d.compared_with !== null && UNCONTROLLED_COMPARISONS.includes(d.compared_with);
  return d.type === 'parallel' && noneWentWithout ? 'Dogs were split into groups' : DESIGN_WORDS[d.type];
}

/** What the other dogs got, in the paper's own words when no fixed answer fits (Daniel, 2026-12-05). */
export const comparedText = (d: StudyT['design']): string => d.compared_with_text ?? (d.compared_with ? COMPARED_WORDS[d.compared_with] : '');

/** Who knew which dogs got it, in the paper's own words when no fixed answer fits. Empty: the page says nothing. */
export const blindingText = (d: StudyT['design']): string => d.blinding_text ?? BLINDING_WORDS[d.blinding];

/** "How it was done", in full: the design, what the other dogs got, and who knew. */
export function howItWasDone(d: StudyT['design']): string {
  return [`${designWords(d)}.`, comparedText(d), blindingText(d)].filter(Boolean).join(' ');
}

/** The reviews a study can be read through, as the page names them. */
export const REVIEW_WORDS: Record<StudyT['provenance']['review'], string> = {
  'blanchard-2025': "the 2025 review's tables",
  'barbeau-gregoire-2022': 'the 2022 joint review',
  'patikorn-2023': 'the 2023 CBD review',
  'pacheco-2025': 'the 2025 probiotic review',
  'della-rocca-2022': 'a 2022 review of PEA',
  'jensen-2019': 'a 2019 review of probiotic trials for the gut',
};

export const READ_WORDS: Record<Exclude<StudyT['provenance']['read'][number], 'via-review'>, string> = {
  abstract: 'the abstract',
  'full-text': 'the full paper',
};

/** "the abstract, the full paper", "the 2023 CBD review". What we read, in the page's words. */
export const readText = (p: StudyT['provenance']) => p.read.map((r) => (r === 'via-review' ? REVIEW_WORDS[p.review] : READ_WORDS[r])).join(', ');

/** "28 days", or "length not reported" when the paper we read doesn't say. */
/** A study's length as the page shows it. The paper's own words win when it gives no single number. */
export const lengthText = (days: number | undefined, text?: string) =>
  text ? text : days === undefined ? 'length not reported' : durationText(days);

/** How an amount reads on a study card: "5 mg per kg a day", "10 mg per dog a day", "3.5% of the food". */
export function doseBasisText(amount: string, unit: string, basis: StudyT['arms'][number]['doses'][number]['basis']): string {
  if (basis === 'pct-diet') return `${amount}% of the food`;
  return `${amount} ${unit}${basis === 'per-kg-bw-day' ? ' per kg a day' : ' per dog a day'}`;
}

/** Who paid for one study, as a sentence. The names are on the study's own card. */
export const FUNDING_WORDS: Record<FundingFlag, string> = {
  industry: 'Paid for by a company that sells it',
  company: 'Paid for by a company',
  mixed: 'Partly paid for by a company that sells it',
  'mixed-company': 'Partly paid for by a company',
  independent: 'Paid for independently',
  unknown: "Doesn't say who paid",
};

/** The label that goes in front of the funder's name on a study card. */
export const FUNDER_KIND: Record<FundingFlag, string> = {
  industry: 'A company that sells it',
  company: 'A company',
  mixed: 'Independent money and a company that sells it',
  'mixed-company': 'Independent money and a company',
  independent: 'Independent',
  unknown: 'Not reported',
};

export const POP_WORD: Record<StudyT['population']['type'], string> = { lab: 'lab', pet: 'pet', kennel: 'kennel' };

/** "24 kennel dogs", or "Kennel dogs, number not reported" when what we read doesn't give the count. */
export function dogsText(p: StudyT['population']): string {
  const word = POP_WORD[p.type];
  return p.n === undefined ? `${word.charAt(0).toUpperCase()}${word.slice(1)} dogs, number not reported` : `${p.n} ${word} dogs`;
}

export function qualityBand(score: number | null | undefined): { word: string; index: number } {
  if (score === null || score === undefined) return { word: 'Not scored', index: -1 };
  if (score >= 18) return { word: 'Very high', index: 3 };
  if (score >= 16) return { word: 'Good', index: 2 };
  if (score >= 14) return { word: 'Medium', index: 1 };
  return { word: 'Low', index: 0 };
}

/**
 * A study's length in words. Whole months when the length is close to one; weeks under 13 weeks when
 * it isn't (76 days is "11 weeks", not "3 months"); "about" for longer odd lengths.
 */
export function durationText(days: number): string {
  if (days >= 330) {
    const y = Math.round((days / 365) * 2) / 2;
    return `${y} ${y === 1 ? 'year' : 'years'}`;
  }
  if (days < 56) return `${days} days`;
  const months = days / 30.4;
  const whole = Math.round(months);
  if (Math.abs(months - whole) <= 0.2) return `${whole} months`;
  if (days < 91) return `${Math.round(days / 7)} weeks`;
  return `about ${whole} months`;
}

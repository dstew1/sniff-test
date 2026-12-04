// The words the site uses for one study: how it was done, what it found, who paid, how well it was run.
// Kept apart from data.ts (which loads the dataset) so the checklist in scripts/ can use the same
// words. A person checking a study then reads exactly what the page says.
import type { ResultT, StudyT } from '@sniff/data';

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

export const MEASURE_WORDS: Record<StudyT['design']['measures'], string> = {
  tasks: 'thinking tasks',
  questionnaire: 'owner or vet questionnaires',
  both: 'thinking tasks and questionnaires',
};

export const READ_WORDS: Record<StudyT['provenance']['read'][number], string> = {
  abstract: 'the abstract',
  'full-text': 'the full paper',
  'via-review': "the 2025 review's tables",
};

/** Who paid for one study, as a sentence. The names are on the study's own card. */
export const FUNDING_WORDS: Record<FundingFlag, string> = {
  industry: 'Paid for by a company that sells it',
  mixed: 'Partly paid for by a company that sells it',
  independent: 'Paid for independently',
  unknown: "Doesn't say who paid",
};

/** The label that goes in front of the funder's name on a study card. */
export const FUNDER_KIND: Record<FundingFlag, string> = {
  industry: 'A company that sells it',
  mixed: 'Independent money and a company that sells it',
  independent: 'Independent',
  unknown: 'Not reported',
};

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

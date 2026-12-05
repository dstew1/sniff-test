// Facts the site shows that are worked out from the data rather than typed in, so they can't drift.
import { MEASURES, SECONDARY_SUFFIX, type ClaimT, type MeasureT, type StudyT } from './schema';
import { byId, type Dataset } from './load';
import { evidenceRows, type EvidenceRow } from './grade';
import type { Unit } from './dose';

export interface DoseRange {
  label: string;
  lo: number;
  hi: number;
  unit: Unit;
  /** Which arms the range came from: the counted positive ones, else all counted, else all evidence. */
  basis: 'positive-counted' | 'counted' | 'all';
  /**
   * kg: per kg of body weight per day, scaled when a reader types a weight.
   * dog: per dog per day, whatever its size. Never scaled: the studies gave every dog the same amount.
   */
  per: 'kg' | 'dog';
}

/**
 * Studied dose range for a claim, per day.
 * Each dose part sums its ingredients within one arm (EPA + DHA), then takes the min and max across arms.
 * Per kg of body weight when any chosen arm reported it that way; otherwise per dog, if the arms gave every
 * dog the same amount (UC-II: 10 mg a dog). The two are never mixed in one range.
 */
export function claimDoseRanges(claim: ClaimT, ds: Pick<Dataset, 'studies'>): DoseRange[] {
  const rows = evidenceRows(claim, ds);
  // The counted arms that found a benefit, else every counted arm, else everything shown. A set whose arms give
  // no amount at all is skipped for the next one (CBD for itch: the one positive arm gave no amount, 2026-12-04).
  const sets: [typeof rows, DoseRange['basis']][] = [
    [rows.filter((r) => r.counts && r.result === 'positive'), 'positive-counted'],
    [rows.filter((r) => r.counts), 'counted'],
    [rows, 'all'],
  ];
  for (const [set, basis] of sets) {
    if (!set.length) continue;
    const out = rangesFrom(claim, set, basis);
    if (out.length) return out;
  }
  return [];
}

function rangesFrom(claim: ClaimT, chosen: EvidenceRow[], basis: DoseRange['basis']): DoseRange[] {
  const out: DoseRange[] = [];
  const range = (part: ClaimT['dose_parts'][number], doseBasis: 'per-kg-bw-day' | 'per-dog-day') => {
    let lo = Infinity;
    let hi = -Infinity;
    let unit: Unit | null = null;
    for (const r of chosen) {
      const arm = r.study.arms.find((a) => a.id === r.armId)!;
      const doses = arm.doses.filter((d) => part.ingredients.includes(d.ingredient) && d.basis === doseBasis);
      if (!doses.length) continue;
      if (unit && doses.some((d) => d.unit !== unit)) continue;
      unit = unit ?? doses[0].unit;
      const sumLo = doses.reduce((s, d) => s + d.lo, 0);
      const sumHi = doses.reduce((s, d) => s + (d.hi ?? d.lo), 0);
      lo = Math.min(lo, sumLo);
      hi = Math.max(hi, sumHi);
    }
    return unit && isFinite(lo) ? { lo, hi, unit } : null;
  };
  for (const part of claim.dose_parts) {
    const kg = range(part, 'per-kg-bw-day');
    if (kg) {
      out.push({ label: part.label, ...kg, basis, per: 'kg' });
      continue;
    }
    const dog = range(part, 'per-dog-day');
    if (dog) out.push({ label: part.label, ...dog, basis, per: 'dog' });
  }
  return out;
}

/** The plain name of each measure, as a reader would say it. */
export const MEASURE_NAMES: Record<MeasureT, string> = {
  tasks: 'Thinking tasks',
  'force-plate': 'Force plate',
  'activity-monitor': 'Activity collar',
  'vet-exam': 'Vets',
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
};
/** The order measures are listed in: objective ones first, then the skin and gut measures a reader asks about first. */
const LINE_ORDER: MeasureT[] = [
  'diarrhoea-days',
  'diarrhoea-cases',
  'stool-score',
  'disease-score',
  'force-plate',
  'activity-monitor',
  'vet-exam',
  'owner-questionnaire',
  'tasks',
  'drug-dose',
  'itch-score',
  'lesion-score',
  'coat-score',
  'skin-water-loss',
  'lab-tests',
];
/** "Better" in plain words, for a measure where lower is the good direction. */
const BETTER_WORD: Partial<Record<MeasureT, string>> = { 'drug-dose': 'less', 'diarrhoea-days': 'shorter', 'diarrhoea-cases': 'fewer' };
/** The opposite of each better word. */
const WORSE_WORD: Record<string, string> = { better: 'worse', less: 'more', shorter: 'longer', fewer: 'more' };

export interface MeasureTally {
  measure: MeasureT;
  trials: number;
  better: number;
  worse: number;
}

/**
 * For each measure, how many counted trials with a comparison group found the dogs did better on it.
 * Secondary questions and trials with no comparison group are left out: they can't say "better than".
 */
export function measureTallies(rows: EvidenceRow[]): MeasureTally[] {
  const seen = new Set<string>();
  const out = new Map<MeasureT, MeasureTally>();
  for (const r of rows) {
    if (!r.counts || r.design !== 'controlled') continue;
    const key = `${r.study.id}/${r.armId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const arm = r.study.arms.find((a) => a.id === r.armId)!;
    for (const [k, v] of Object.entries(arm.domains ?? {})) {
      if (k.endsWith(SECONDARY_SUFFIX) || v === 'not-tested' || !(MEASURES as string[]).includes(k)) continue;
      const m = k as MeasureT;
      const t = out.get(m) ?? { measure: m, trials: 0, better: 0, worse: 0 };
      t.trials++;
      if (v === 'positive') t.better++;
      if (v === 'negative') t.worse++;
      out.set(m, t);
    }
  }
  return LINE_ORDER.filter((m) => out.has(m)).map((m) => out.get(m)!);
}

/** "Force plate: better in 2 of 4 trials. Owners: no difference in either trial." One line under a row on a goal page. */
export function measureLine(rows: EvidenceRow[]): string {
  const said = (t: MeasureTally) => {
    const n = t.trials;
    const better = BETTER_WORD[t.measure] ?? 'better';
    const worse = WORSE_WORD[better] ?? 'worse';
    if (t.worse) return `${worse} in ${t.worse} of ${n} ${n === 1 ? 'trial' : 'trials'}`;
    if (n === 1) return t.better ? `${better} (1 trial)` : 'no difference (1 trial)';
    if (t.better === n) return n === 2 ? `${better} in both trials` : `${better} in all ${n} trials`;
    if (t.better === 0) return n === 2 ? 'no difference in either trial' : `no difference in any of ${n} trials`;
    return `${better} in ${t.better} of ${n} trials`;
  };
  return measureTallies(rows)
    .map((t) => `${MEASURE_NAMES[t.measure]}: ${said(t)}.`)
    .join(' ');
}

export function claimsForPage(pageId: string, ds: Pick<Dataset, 'claims'>): ClaimT[] {
  return ds.claims.filter((c) => c.page === pageId || c.also_on.includes(pageId));
}

/** Unique studies behind a set of claims, best quality first. */
export function studiesForClaims(claims: ClaimT[], ds: Pick<Dataset, 'studies'>): StudyT[] {
  const studies = byId(ds.studies);
  const seen = new Map<string, StudyT>();
  for (const c of claims) for (const e of c.evidence) if (!seen.has(e.study)) seen.set(e.study, studies.get(e.study)!);
  // Unscored trials (Joints) all tie on score, so among them the bigger trial comes first. Scored ties keep their order.
  return [...seen.values()].sort(
    (a, b) => (b.quality?.score ?? -1) - (a.quality?.score ?? -1) || (!a.quality && !b.quality ? (b.population.n ?? 0) - (a.population.n ?? 0) : 0),
  );
}

export function dogsSummary(studies: StudyT[]): string {
  const sums: Record<string, number> = {};
  // A study that doesn't report its size adds no dogs to the total.
  for (const s of studies) if (s.population.n !== undefined) sums[s.population.type] = (sums[s.population.type] ?? 0) + s.population.n;
  const order: [string, string][] = [['lab', 'lab'], ['kennel', 'kennel'], ['pet', 'pet']];
  return order.filter(([k]) => sums[k]).map(([k, w]) => `${sums[k]} ${w}`).join(', ') || 'None';
}

export function fundersSummary(studies: StudyT[]): string {
  const who = new Set<string>();
  let unknown = 0;
  for (const s of studies) {
    if (s.funding.flag === 'unknown') unknown++;
    else who.add(s.funding.who ?? s.funding.flag);
  }
  const parts = [...who];
  if (unknown) parts.push(unknown === studies.length ? 'Not reported' : `${unknown} not reported`);
  return parts.join('; ') || 'Not reported';
}

// Facts the site shows that are worked out from the data rather than typed in, so they can't drift.
import type { ClaimT, StudyT } from './schema';
import { byId, type Dataset } from './load';
import { evidenceRows } from './grade';
import type { Unit } from './dose';

export interface DoseRange {
  label: string;
  lo: number;
  hi: number;
  unit: Unit;
  /** Which arms the range came from: the counted positive ones, else all counted, else all evidence. */
  basis: 'positive-counted' | 'counted' | 'all';
}

/**
 * Studied dose range for a claim, per kg of body weight per day.
 * Each dose part sums its ingredients within one arm (EPA + DHA), then takes the min and max across arms.
 */
export function claimDoseRanges(claim: ClaimT, ds: Pick<Dataset, 'studies'>): DoseRange[] {
  const rows = evidenceRows(claim, ds);
  const pick = (): [typeof rows, DoseRange['basis']] => {
    const pc = rows.filter((r) => r.counts && r.result === 'positive');
    if (pc.length) return [pc, 'positive-counted'];
    const c = rows.filter((r) => r.counts);
    if (c.length) return [c, 'counted'];
    return [rows, 'all'];
  };
  const [chosen, basis] = pick();
  const out: DoseRange[] = [];
  for (const part of claim.dose_parts) {
    let lo = Infinity;
    let hi = -Infinity;
    let unit: Unit | null = null;
    for (const r of chosen) {
      const arm = r.study.arms.find((a) => a.id === r.armId)!;
      const doses = arm.doses.filter((d) => part.ingredients.includes(d.ingredient) && d.basis === 'per-kg-bw-day');
      if (!doses.length) continue;
      if (unit && doses.some((d) => d.unit !== unit)) continue;
      unit = unit ?? doses[0].unit;
      const sumLo = doses.reduce((s, d) => s + d.lo, 0);
      const sumHi = doses.reduce((s, d) => s + (d.hi ?? d.lo), 0);
      lo = Math.min(lo, sumLo);
      hi = Math.max(hi, sumHi);
    }
    if (unit && isFinite(lo)) out.push({ label: part.label, lo, hi, unit, basis });
  }
  return out;
}

export function claimsForPage(pageId: string, ds: Pick<Dataset, 'claims'>): ClaimT[] {
  return ds.claims.filter((c) => c.page === pageId || c.also_on.includes(pageId));
}

/** Unique studies behind a set of claims, best quality first. */
export function studiesForClaims(claims: ClaimT[], ds: Pick<Dataset, 'studies'>): StudyT[] {
  const studies = byId(ds.studies);
  const seen = new Map<string, StudyT>();
  for (const c of claims) for (const e of c.evidence) if (!seen.has(e.study)) seen.set(e.study, studies.get(e.study)!);
  return [...seen.values()].sort((a, b) => (b.quality?.score ?? -1) - (a.quality?.score ?? -1));
}

export function dogsSummary(studies: StudyT[]): string {
  const sums: Record<string, number> = {};
  for (const s of studies) sums[s.population.type] = (sums[s.population.type] ?? 0) + s.population.n;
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

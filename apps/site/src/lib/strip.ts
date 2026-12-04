// Places each study on the quality axis for the evidence strip.
import type { EvidenceRow } from '@sniff/data';

export const QS_MIN = 6;
export const QS_MAX = 26;
export const pct = (qs: number) => ((Math.min(Math.max(qs, QS_MIN), QS_MAX) - QS_MIN) / (QS_MAX - QS_MIN)) * 100;

export interface Dot {
  key: string;
  left: string;
  bottom: number;
  size: number;
  classes: string;
  label: string;
  href: string;
}

const RESULT_WORDS = { positive: 'found a benefit', 'no-effect': 'found no effect', negative: 'made things worse', mixed: 'mixed results' } as const;

/**
 * Places marks left to right by quality score. A mark that would overlap one already placed
 * (at the strip's typical width) sits on top of it instead, so close scores stay readable.
 */
export function placeDots(rows: EvidenceRow[], opts: { sizeByN: boolean; base?: number; trackPx?: number }): { dots: Dot[]; height: number } {
  const base = opts.base ?? 8;
  const trackPx = opts.trackPx ?? (opts.sizeByN ? 860 : 220);
  const placed: { x: number; size: number; bottom: number }[] = [];
  const seen = new Set<string>();
  const dots: Dot[] = [];
  const ordered = [...rows].sort((a, b) => (a.qs ?? 0) - (b.qs ?? 0));
  for (const r of ordered) {
    const key = `${r.study.id}/${r.armId}`;
    if (seen.has(key) || r.qs === null) continue;
    seen.add(key);
    const size = opts.sizeByN ? Math.round(Math.min(52, Math.max(14, 6 + Math.sqrt(r.study.population.n) * 4.5))) : 14;
    const x = (pct(r.qs) / 100) * trackPx;
    let bottom = base;
    for (let moved = true; moved; ) {
      moved = false;
      for (const p of placed) {
        const overlapsX = Math.abs(p.x - x) < (p.size + size) / 2 + 2;
        const overlapsY = bottom < p.bottom + p.size + 3 && p.bottom < bottom + size + 3;
        if (overlapsX && overlapsY) {
          bottom = p.bottom + p.size + 4;
          moved = true;
        }
      }
    }
    placed.push({ x, size, bottom });
    const fill = !r.counts
      ? 'dot--striped'
      : r.design === 'observational'
        ? 'dot--dashed'
        : r.result === 'negative'
          ? 'dot--red'
          : r.result === 'no-effect'
            ? 'dot--hollow'
            : r.result === 'mixed'
              ? 'dot--half'
              : '';
    const shape = r.population === 'pet' ? 'dot--circle' : 'dot--square';
    const faded = r.counts && r.design === 'uncontrolled' ? 'dot--faded' : '';
    const pop = r.population === 'pet' ? 'pet dogs' : r.population === 'kennel' ? 'kennel dogs' : 'lab dogs';
    const extra = !r.counts ? ', inside a blend, not counted for this grade' : r.design === 'uncontrolled' ? ', no control group' : r.design === 'observational' ? ', observational' : '';
    dots.push({
      key,
      left: `${pct(r.qs).toFixed(2)}%`,
      bottom,
      size,
      classes: ['dot', shape, fill, faded].filter(Boolean).join(' '),
      label: `${r.study.citation.short}: ${r.study.population.n} ${pop}, quality score ${r.qs}, ${RESULT_WORDS[r.result]}${extra}`,
      href: `#study-${r.study.id}`,
    });
  }
  const height = Math.max(base + 20, ...placed.map((p) => p.bottom + p.size + 4)) + 6;
  return { dots, height };
}

export function stripSummary(rows: EvidenceRow[]): string {
  if (!rows.length) return 'No dog studies';
  const counted = rows.filter((r) => r.counts);
  const n = (f: (r: EvidenceRow) => boolean) => counted.filter(f).length;
  const bits: string[] = [];
  const pos = n((r) => r.result === 'positive');
  const none = n((r) => r.result === 'no-effect');
  const worse = n((r) => r.result === 'negative');
  const mixed = n((r) => r.result === 'mixed');
  if (pos) bits.push(`${pos} found a benefit`);
  if (mixed) bits.push(`${mixed} had mixed results`);
  if (none) bits.push(`${none} found no effect`);
  if (worse) bits.push(`${worse} made things worse`);
  const notCounted = rows.length - counted.length;
  if (notCounted) bits.push(`${notCounted} inside blends, not counted`);
  return `${rows.length} ${rows.length === 1 ? 'study' : 'studies'}: ${bits.join(', ')}`;
}

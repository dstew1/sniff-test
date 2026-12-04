// Places each study on the quality axis for the evidence strip.
import type { EvidenceRow } from '@sniff/data';

export const QS_MIN = 6;
export const QS_MAX = 26;
const clamp = (qs: number) => Math.min(Math.max(qs, QS_MIN), QS_MAX);

/** Even scale, used by the small strips in lists. */
export const pct = (qs: number) => ((clamp(qs) - QS_MIN) / (QS_MAX - QS_MIN)) * 100;

/** Where "medium" starts. Everything under it is "low". */
export const QS_LOW_END = 14;
/** Share of the strip's width given to the low zone on the big strip. */
export const LOW_SHARE = 16;

/**
 * Scale for the big strip on ingredient pages. Scores under 14 are rare, yet on an even scale they
 * take 40% of the width, which on a phone pushed every real study off the right edge. This squeezes
 * the low zone into a sixth of the strip and gives the rest to 14 and up.
 */
export const pctFit = (qs: number) => {
  const q = clamp(qs);
  if (q <= QS_LOW_END) return ((q - QS_MIN) / (QS_LOW_END - QS_MIN)) * LOW_SHARE;
  return LOW_SHARE + ((q - QS_LOW_END) / (QS_MAX - QS_LOW_END)) * (100 - LOW_SHARE);
};

/** The four quality bands, as shown under the big strip. */
export const BANDS = [
  { from: QS_MIN, to: 14, label: 'Low' },
  { from: 14, to: 16, label: 'Med.' },
  { from: 16, to: 18, label: 'Good' },
  { from: 18, to: QS_MAX, label: 'Very high' },
];

export type MarkKind = 'lab' | 'pet' | 'no-effect' | 'mixed' | 'worse' | 'no-control' | 'observational' | 'not-counted';

/** Legend lines, in the order they are shown. Only the kinds on a given strip are listed under it. */
export const LEGEND: { kind: MarkKind; classes: string; text: string }[] = [
  { kind: 'lab', classes: 'dot--square', text: 'Square: lab dogs' },
  { kind: 'pet', classes: 'dot--circle', text: 'Circle: pet dogs' },
  { kind: 'no-effect', classes: 'dot--circle dot--hollow', text: 'Hollow: no effect' },
  { kind: 'mixed', classes: 'dot--circle dot--half', text: 'Half-filled: mixed results' },
  { kind: 'worse', classes: 'dot--circle dot--red', text: 'Red with a bar: made things worse' },
  { kind: 'no-control', classes: 'dot--circle dot--faded', text: 'Faded: no comparison group' },
  { kind: 'observational', classes: 'dot--circle dot--dashed', text: 'Dashed: only watched, not tested' },
  { kind: 'not-counted', classes: 'dot--circle dot--striped', text: 'Striped: given in a mix, not counted' },
];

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

/** Smallest mark on the big strip. Each mark is a link, and 24 px is the WCAG 2.2 minimum target. */
export const MIN_TAP = 24;

/**
 * Places marks left to right by quality score. A mark that would overlap one already placed
 * sits on top of it instead, so close scores stay readable.
 *
 * `fit` is the big strip: squeezed low zone, marks sized by number of dogs (never under 24 px), and
 * overlaps worked out for a phone-width strip so nothing collides at 320 px. Wider screens just get more room.
 */
export function placeDots(
  rows: EvidenceRow[],
  opts: { fit: boolean; base?: number; trackPx?: number },
): { dots: Dot[]; height: number; kinds: Set<MarkKind> } {
  const base = opts.base ?? 8;
  const trackPx = opts.trackPx ?? (opts.fit ? 240 : 220);
  const scale = opts.fit ? pctFit : pct;
  const placed: { x: number; size: number; bottom: number }[] = [];
  const seen = new Set<string>();
  const dots: Dot[] = [];
  const kinds = new Set<MarkKind>();
  const ordered = [...rows].sort((a, b) => (a.qs ?? 0) - (b.qs ?? 0));
  for (const r of ordered) {
    const key = `${r.study.id}/${r.armId}`;
    if (seen.has(key) || r.qs === null) continue;
    seen.add(key);
    const size = opts.fit ? Math.round(Math.min(44, Math.max(MIN_TAP, 10 + Math.sqrt(r.study.population.n) * 3.2))) : 14;
    const x = (scale(r.qs) / 100) * trackPx;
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

    kinds.add(r.population === 'pet' ? 'pet' : 'lab');
    if (!r.counts) kinds.add('not-counted');
    else if (r.design === 'observational') kinds.add('observational');
    else if (r.result === 'negative') kinds.add('worse');
    else if (r.result === 'no-effect') kinds.add('no-effect');
    else if (r.result === 'mixed') kinds.add('mixed');
    if (faded) kinds.add('no-control');

    const pop = r.population === 'pet' ? 'pet dogs' : r.population === 'kennel' ? 'kennel dogs' : 'lab dogs';
    const extra = !r.counts ? ', given in a mix, not counted for this grade' : r.design === 'uncontrolled' ? ', no comparison group' : r.design === 'observational' ? ', only watched, not tested' : '';
    dots.push({
      key,
      left: `${scale(r.qs).toFixed(2)}%`,
      bottom,
      size,
      classes: ['dot', shape, fill, faded].filter(Boolean).join(' '),
      label: `${r.study.citation.short}: ${r.study.population.n} ${pop}, ${RESULT_WORDS[r.result]}${extra}. Scored ${r.qs} for how well it was run`,
      href: `#study-${r.study.id}`,
    });
  }
  const height = Math.max(base + 20, ...placed.map((p) => p.bottom + p.size + 4)) + 6;
  return { dots, height, kinds };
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
  if (notCounted) bits.push(`${notCounted} given in a mix, not counted`);
  return `${rows.length} ${rows.length === 1 ? 'study' : 'studies'}: ${bits.join(', ')}`;
}

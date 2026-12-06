// Places each study on the quality axis for the evidence strip.
// Two axes: Senior brain trials sit by their quality score; Joints trials have no score, so they sit
// in one of three columns by how they were run (grading rules v1, the facts path).
import { strengthOf, STRONG_MIN_GROUP, trialFacts, type EvidenceRow, type StudyT } from '@sniff/data';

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

/** The three columns of a strip for trials with no quality score. Equal widths. */
export const STRENGTH_BANDS = [
  { strength: 'weak', label: 'Weak' },
  { strength: 'fair', label: 'Fair' },
  { strength: 'strong', label: 'Well run' },
] as const;

/** What the other dogs got when none went without it. A study with no other group at all has no entry. */
const UNCONTROLLED_OTHER: Record<string, string | undefined> = {
  'drug-only': 'a drug',
  'other-supplement': 'another supplement',
  'dose-comparison': 'a different amount of it',
};

/** Which axis a strip uses: every row scored puts it on the score axis; any unscored row, on the strength axis. */
export const stripAxis = (rows: EvidenceRow[]): 'score' | 'strength' => (rows.some((r) => r.qs === null) ? 'strength' : 'score');

/** How an unscored trial came out on the facts path, in words, for its study card. */
export function strengthWord(study: Pick<StudyT, 'design' | 'population' | 'arms'>): { word: string; why: string } {
  const controlled = study.arms.some((a) => a.design === 'controlled');
  if (!controlled) {
    // Verification run, 2026-12-04: "No comparison group" was untrue where the other dogs got a drug, another
    // supplement or a different amount. They were a comparison group; what was missing was dogs that went without it.
    const other = UNCONTROLLED_OTHER[study.design.compared_with ?? 'none'];
    // The paper's own words win when no fixed answer fits (Scott 1990: the other dogs got it with a drug).
    const own = study.design.compared_with_text?.trim().replace(/\.$/, '');
    return own && other
      ? { word: 'No dogs went without it', why: `${own}, so this trial counts as weak evidence.` }
      : other
        ? { word: 'No dogs went without it', why: `The other dogs got ${other} instead, so this trial counts as weak evidence.` }
        : { word: 'No comparison group', why: 'Every dog got it, so this trial counts as weak evidence.' };
  }
  const f = trialFacts(study as StudyT);
  const s = strengthOf('controlled', null, f);
  const missing: string[] = [];
  const ownRandomized = study.design.randomized_text?.trim().replace(/\.$/, '');
  if (f.randomized !== 'yes')
    missing.push(ownRandomized ?? (f.randomized === 'no' ? "dogs weren't picked for each group by chance" : "it doesn't say dogs were picked for each group by chance"));
  if (f.blinding !== 'double')
    missing.push(
      f.blinding === 'unknown'
        ? "it isn't clear who was kept from knowing which dogs got it"
        : f.blinding === 'single'
          ? 'only some of the people involved were kept from knowing which dogs got it'
          : // Brioschi 2020: owners giving the CBD knew, but the other owners weren't told a CBD group existed.
            study.design.blinding_text
            ? 'not everyone involved was kept from knowing which dogs got it'
            : 'everyone involved knew which dogs got it',
    );
  if ((f.nSmallest ?? 0) < STRONG_MIN_GROUP)
    missing.push(f.nSmallest ? `its smallest group had ${f.nSmallest} dogs, under ${STRONG_MIN_GROUP}` : "it doesn't say how many dogs were analysed in each group");
  if (s === 'strong')
    return {
      word: 'Well run',
      why: `Dogs picked for each group by chance, neither the people caring for the dogs nor the people testing them told which dogs got it, and at least ${STRONG_MIN_GROUP} dogs in each group.`,
    };
  const why = missing.join('; ');
  return { word: 'Fair', why: `${why.charAt(0).toUpperCase()}${why.slice(1)}.` };
}

const STRENGTH_COL: Record<string, number> = { weak: 0, observational: 0, fair: 1, strong: 2 };
/** Where an unscored trial sits: its column, and further right inside it the more dogs it had. */
export const pctStrength = (r: EvidenceRow) => {
  const col = STRENGTH_COL[r.strength] ?? 0;
  // A trial that doesn't report its size sits at the low end of its column.
  const within = 0.2 + 0.6 * Math.min(1, Math.sqrt(r.study.population.n ?? 0) / Math.sqrt(200));
  return ((col + within) / STRENGTH_BANDS.length) * 100;
};

export type MarkKind = 'lab' | 'pet' | 'no-effect' | 'mixed' | 'worse' | 'no-control' | 'observational' | 'not-counted';

/** Legend lines, in the order they are shown. Only the kinds on a given strip are listed under it. */
export const LEGEND: { kind: MarkKind; classes: string; text: string }[] = [
  { kind: 'lab', classes: 'dot--square', text: 'Square: lab dogs' },
  { kind: 'pet', classes: 'dot--circle', text: 'Circle: pet dogs' },
  { kind: 'no-effect', classes: 'dot--circle dot--hollow', text: 'Hollow: no effect' },
  { kind: 'mixed', classes: 'dot--circle dot--half', text: 'Half-filled: mixed results' },
  { kind: 'worse', classes: 'dot--circle dot--red', text: 'Red with a bar: made things worse' },
  { kind: 'no-control', classes: 'dot--circle dot--faded', text: 'Faded: no dogs went without it' },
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
  const axis = stripAxis(rows);
  const scale = opts.fit ? pctFit : pct;
  const at = (r: EvidenceRow) => (axis === 'strength' ? pctStrength(r) : scale(r.qs ?? 0));
  const placed: { x: number; size: number; bottom: number }[] = [];
  const seen = new Set<string>();
  const dots: Dot[] = [];
  const kinds = new Set<MarkKind>();
  const ordered = [...rows].sort((a, b) => at(a) - at(b));
  for (const r of ordered) {
    const key = `${r.study.id}/${r.armId}`;
    if (seen.has(key) || (axis === 'score' && r.qs === null)) continue;
    seen.add(key);
    const size = opts.fit ? Math.round(Math.min(44, Math.max(MIN_TAP, 10 + Math.sqrt(r.study.population.n ?? 0) * 3.2))) : 14;
    const x = (at(r) / 100) * trackPx;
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
    // Score strips only ever leave out mixes. Strength strips also leave out a food or a trial of amounts, so they say why.
    const notCounted = axis === 'score' ? ', given in a mix, not counted for this grade' : `, not counted for this grade${r.whyNot ? ` (${r.whyNot.replace(/\.$/, '').toLowerCase()})` : ''}`;
    const extra = !r.counts ? notCounted : r.design === 'uncontrolled' ? ', no dogs went without it' : r.design === 'observational' ? ', only watched, not tested' : '';
    const run = axis === 'score' ? `Scored ${r.qs} for how well it was run` : `Rated ${STRENGTH_BANDS[STRENGTH_COL[r.strength] ?? 0].label.toLowerCase()} for how it was run`;
    dots.push({
      key,
      left: `${at(r).toFixed(2)}%`,
      bottom,
      size,
      classes: ['dot', shape, fill, faded].filter(Boolean).join(' '),
      label: `${r.study.citation.short}: ${r.study.population.n === undefined ? `${pop}, number not reported` : `${r.study.population.n} ${pop}`}, ${RESULT_WORDS[r.result]}${extra}. ${run}`,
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
  if (notCounted) bits.push(stripAxis(rows) === 'score' ? `${notCounted} given in a mix, not counted` : `${notCounted} not counted`);
  return `${rows.length} ${rows.length === 1 ? 'study' : 'studies'}: ${bits.join(', ')}`;
}

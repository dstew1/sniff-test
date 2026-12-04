// Compares an independent "blind read" (JSON) against the study data, field by field.
// Usage: npx tsx scripts/compare-blind.ts <path-to-blind-read.json>
// Prints every disagreement. A disagreement isn't automatically an error in either read:
// each one gets checked against the primary source by a person.
import { readFileSync } from 'node:fs';
import { byId, loadData, type StudyT } from '../packages/data/src/index';

type Json = any;
const path = process.argv[2];
if (!path) {
  console.error('Usage: npx tsx scripts/compare-blind.ts <blind-read.json>');
  process.exit(2);
}
const blind: Json = JSON.parse(readFileSync(path, 'utf8'));
const ds = loadData();
const ingredients = byId(ds.ingredients);

const STOP = new Set(['and', 'with', 'the', 'of', 'a', 'on', 'its', 'own', 'diet', 'group', 'dose', 'low', 'high', 'plus', 'in', 'from', 'enriched', 'supplement', 'supplementation', 'acid', 'mg', 'kg']);
const tokens = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 1 && !STOP.has(t)),
  );
const armTokens = (arm: StudyT['arms'][number]) => {
  const words = [arm.label, ...arm.ingredients.flatMap((id) => [ingredients.get(id)?.name ?? id, ...(ingredients.get(id)?.aliases ?? [])])];
  return tokens(words.join(' '));
};
const overlap = (a: Set<string>, b: Set<string>) => [...a].filter((t) => b.has(t)).length;
const close = (a: number, b: number, tol = 0.05) => Math.abs(a - b) <= Math.max(Math.abs(a), Math.abs(b)) * tol + 1e-9;

let mismatches = 0;
let checked = 0;
const lines: string[] = [];
const out = (s: string) => lines.push(s);

for (const s of ds.studies) {
  const b = blind.studies?.[s.id];
  const issues: string[] = [];
  const cmp = (field: string, ours: unknown, theirs: unknown, ok?: boolean) => {
    checked++;
    if (theirs === null || theirs === undefined || theirs === 'unknown') return; // blind read had nothing to say
    const same = ok ?? String(ours).toLowerCase() === String(theirs).toLowerCase();
    if (!same) issues.push(`${field}: ours ${JSON.stringify(ours)} | blind ${JSON.stringify(theirs)}`);
  };
  if (!b) {
    out(`\n## ${s.id}: MISSING from blind read`);
    mismatches++;
    continue;
  }
  const bp = b.population ?? {};
  cmp('population.type', s.population.type, bp.type);
  cmp('population.n', s.population.n, bp.n_analysed ?? bp.n_enrolled, [bp.n_analysed, bp.n_enrolled].includes(s.population.n));
  if (s.population.n_enrolled && bp.n_enrolled) cmp('population.n_enrolled', s.population.n_enrolled, bp.n_enrolled);
  const bd = b.design ?? {};
  cmp('design.type', s.design.type, bd.type);
  if (s.design.randomized !== 'unknown') cmp('design.randomized', s.design.randomized, bd.randomized);
  else if (bd.randomized && bd.randomized !== 'unknown') issues.push(`design.randomized: ours "unknown" | blind ${JSON.stringify(bd.randomized)} (blind found more)`);
  if (s.design.blinding !== 'unknown') cmp('design.blinding', s.design.blinding, bd.blinding);
  else if (bd.blinding && bd.blinding !== 'unknown') issues.push(`design.blinding: ours "unknown" | blind ${JSON.stringify(bd.blinding)} (blind found more)`);
  cmp('design.duration_days', s.design.duration_days, bd.duration_days, bd.duration_days ? close(s.design.duration_days, bd.duration_days, 0.1) : true);
  cmp('design.measures', s.design.measures, bd.measures);
  cmp('quality.score', s.quality?.score ?? null, b.quality_score, b.quality_score == null || close(s.quality?.score ?? -1, b.quality_score, 0.001));
  const bf = b.funding ?? {};
  if (s.funding.flag !== 'unknown') cmp('funding.flag', s.funding.flag, bf.flag);
  else if (bf.flag && bf.flag !== 'unknown') issues.push(`funding.flag: ours "unknown" | blind ${JSON.stringify(bf.flag)} (${bf.who ?? ''}; ${bf.evidence ?? ''})`);

  // Arms: pair each of our arms with the blind arm whose words overlap most.
  const barms: Json[] = Array.isArray(b.arms) ? b.arms : [];
  const btok = barms.map((a) => tokens(`${a.intervention ?? ''} ${(a.doses_per_kg_per_day ?? []).map((d: Json) => d.what).join(' ')}`));
  const used = new Set<number>();
  for (const arm of s.arms) {
    const at = armTokens(arm);
    let best = -1;
    let bestScore = 0;
    btok.forEach((t, i) => {
      if (used.has(i)) return;
      const sc = overlap(at, t);
      if (sc > bestScore) {
        bestScore = sc;
        best = i;
      }
    });
    if (best === -1) {
      issues.push(`arm "${arm.id}": no matching arm in the blind read`);
      continue;
    }
    used.add(best);
    const ba = barms[best];
    const tag = `arm "${arm.id}" ~ blind "${String(ba.intervention).slice(0, 60)}"`;
    checked++;
    if (ba.result && ba.result !== arm.result) issues.push(`${tag}: result ours ${arm.result} | blind ${ba.result}`);
    for (const d of arm.doses) {
      checked++;
      const hit = (ba.doses_per_kg_per_day ?? []).find((x: Json) => typeof x.lo === 'number' && close(x.lo, d.lo) && x.unit === d.unit);
      if (!hit) {
        const theirs = (ba.doses_per_kg_per_day ?? []).map((x: Json) => `${x.what} ${x.lo}${x.hi ? `-${x.hi}` : ''} ${x.unit}`).join(', ') || 'none';
        issues.push(`${tag}: dose ${d.ingredient} ${d.lo}${d.hi ? `-${d.hi}` : ''} ${d.unit} not found | blind has: ${theirs}`);
      } else if (d.hi && hit.hi && !close(d.hi, hit.hi)) issues.push(`${tag}: dose ${d.ingredient} high ${d.hi} | blind ${hit.hi}`);
    }
  }
  barms.forEach((a, i) => {
    if (!used.has(i)) issues.push(`blind arm with no match in our data: "${String(a.intervention).slice(0, 80)}" (result ${a.result})`);
  });

  if (issues.length) {
    mismatches += issues.length;
    out(`\n## ${s.id} (${s.citation.short})`);
    for (const i of issues) out(`  - ${i}`);
    if (b.notes) out(`  blind notes: ${String(b.notes).slice(0, 400)}`);
  }
}

const extra = Object.keys(blind.studies ?? {}).filter((id) => !ds.studies.some((s) => s.id === id));
if (extra.length) out(`\nIn the blind read but not our data: ${extra.join(', ')}`);

console.log(`Compared ${ds.studies.length} studies, ${checked} fields: ${mismatches} disagreement(s).`);
console.log(lines.join('\n'));
if (blind.missing_ids) console.log(`\n## IDs found for studies without a PMID\n${JSON.stringify(blind.missing_ids, null, 2)}`);
if (blind.questions) console.log(`\n## Answers to the questions\n${Object.entries(blind.questions).map(([k, v]) => `${k}: ${v}`).join('\n\n')}`);

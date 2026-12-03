// Offline checks. Runs before every build: schema, links between records, grade history.
// Also prints where the rules and the final grades disagree, so nothing changes silently.
import { checkIntegrity, gradeRank, loadData, suggestForClaim } from '../packages/data/src/index';

const ds = loadData();
const problems = checkIntegrity(ds);

const rows = ds.claims
  .map((c) => ({ c, s: suggestForClaim(c, ds) }))
  .sort((a, b) => gradeRank(a.s.grade) - gradeRank(b.s.grade) || a.c.title.localeCompare(b.c.title));

console.log(`Sniff Test data: ${ds.ingredients.length} ingredients, ${ds.studies.length} studies, ${ds.claims.length} claims, ${ds.hazards.length} hazards\n`);
console.log('Grade  Final  Claim');
for (const { c, s } of rows) {
  const final = c.grade.final ?? '-';
  const flag = c.grade.final && c.grade.final !== s.grade ? '  <- override' : '';
  console.log(`${s.grade.padEnd(6)} ${String(final).padEnd(6)} ${c.title} (${c.context_label})${flag}`);
}
const drafts = ds.claims.filter((c) => c.grade.final === null).length;
const unverified = ds.studies.filter((s) => s.status !== 'verified').length;
console.log(`\n${drafts} of ${ds.claims.length} claims have no final grade yet. ${unverified} of ${ds.studies.length} studies are still drafts.`);

if (problems.length) {
  console.error(`\n${problems.length} problem(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log('\nAll checks passed.');

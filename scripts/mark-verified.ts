// Marks studies and grades as verified from an AI verification run (Daniel, 2026-12-04).
//
//   npm run mark-verified             do it
//   npx tsx scripts/mark-verified.ts --dry    say what would happen, change nothing
//   (not `npm run mark-verified -- --dry`: Windows PowerShell 5.1 drops the `--`, and the script then marks for real)
//
// Reads one JSON file per study from <verification folder>/results/<study-id>.json and the saved papers from
// <verification folder>/sources/. The folder sits outside the repo, because the quotes come from copyrighted
// papers: by default ../Brainstorm/docs/sniff-test-verification-2026-12-04 beside the repo, or the folder
// SNIFF_VERIFY_DIR names. A study is marked only if every line passes lib/ai-verify.ts. Each mark goes through
// commitPlan, which puts the file back if the data would no longer pass `npm run check`. Then every grade whose
// studies are all verified, and which has a final grade, is marked verified too.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { findDataDir, loadData } from '../packages/data/src/index';
import { AI_VERIFIER, checkStudy, type VerifyStudy } from './lib/ai-verify';
import { gradeState, studyChecks } from './lib/checking';
import { commitPlan, planGradeMark, planStudyMark } from './lib/mark-files';

// When PowerShell 5.1 drops the `--`, npm keeps `--dry` as its own setting and passes it on as npm_config_dry.
// Read that too, so the npm form can never mark for real by mistake (2026-12-05: it did, and was undone).
const dry = process.argv.includes('--dry') || process.env.npm_config_dry === 'true';
const root = findDataDir();
const repo = join(root, '..', '..', '..');
const dir = process.env.SNIFF_VERIFY_DIR?.trim() ? resolve(repo, process.env.SNIFF_VERIFY_DIR.trim()) : resolve(repo, '..', 'Brainstorm', 'docs', 'sniff-test-verification-2026-12-04');
const sources = join(dir, 'sources');
if (!existsSync(join(dir, 'results'))) {
  console.error(`No verification results at ${join(dir, 'results')}. Nothing was changed.`);
  process.exit(1);
}
const readSource = (rel: string) => {
  const p = resolve(sources, rel);
  if (!p.startsWith(resolve(sources))) return null;
  return existsSync(p) ? readFileSync(p, 'utf8') : null;
};
const today = (() => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
})();

let ds = loadData(root, { fresh: true });
let marked = 0;
const held: string[] = [];
for (const study of ds.studies.filter((s) => s.status === 'draft')) {
  const file = join(dir, 'results', `${study.id}.json`);
  if (!existsSync(file)) {
    held.push(`${study.id}: no verification yet`);
    continue;
  }
  let v: VerifyStudy;
  try {
    v = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    held.push(`${study.id}: the results file is not valid JSON (${(e as Error).message})`);
    continue;
  }
  const items = studyChecks(study, ds);
  const res = checkStudy(items, v, readSource);
  if (!res.ok) {
    held.push(`${study.id}:\n    ${res.problems.join('\n    ')}`);
    continue;
  }
  if (dry) {
    console.log(`would verify ${study.id} (${items.length} lines)`);
    marked++;
    continue;
  }
  try {
    commitPlan(root, planStudyMark(root, study.id, { by: AI_VERIFIER, on: today, read: v.read }));
    marked++;
  } catch (e) {
    held.push(`${study.id}: ${(e as Error).message}`);
  }
}

ds = loadData(root, { fresh: true });
let grades = 0;
for (const claim of ds.claims) {
  const state = gradeState(claim, ds);
  if (!state.ready) continue;
  if (dry) {
    grades++;
    continue;
  }
  try {
    commitPlan(root, planGradeMark(root, claim.id));
    grades++;
  } catch (e) {
    held.push(`grade ${claim.id}: ${(e as Error).message}`);
  }
}

const after = loadData(root, { fresh: true });
console.log(`${dry ? 'Would verify' : 'Verified'} ${marked} studies and ${grades} grades${dry ? '' : ` on ${today}`}.`);
if (!dry) console.log(`Now ${after.studies.filter((s) => s.status === 'verified').length} of ${after.studies.length} studies and ${after.claims.filter((c) => c.status === 'verified').length} of ${after.claims.length} grades are verified.`);
if (held.length) {
  console.log(`\nNot verified (${held.length}):`);
  for (const h of held) console.log(`  ${h}`);
}

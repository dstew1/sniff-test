// Builds the checklist page: every fact the site shows about each study, beside a link to where to
// check it, with a box to tick. Writes one self-contained file, checklist/index.html. It is a local
// working tool. It is not part of the site and is never deployed (the folder is in .gitignore, and
// wrangler only uploads apps/site/dist).
//
//   npm run checklist
//
// Ticking boxes changes nothing in the data. When a study is fully ticked the page shows the
// command that marks it as checked (scripts/mark-checked.ts), which a person runs.
//
// If the AI pre-check folder is there (../Brainstorm/docs/sniff-test-ai-precheck-2026-12-04-data, or
// the folder SNIFF_PRECHECK_DIR names), each line also shows what that reader found and the words it
// copied. Those words stay out of the repo: they are read now and written only into checklist/.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkIntegrity, findDataDir, loadData } from '../packages/data/src/index';
import { pageData, pageHtml, precheckDir, readPrecheck } from './lib/checklist-page';

const here = dirname(fileURLToPath(import.meta.url));
const root = findDataDir();
const ds = loadData(root, { fresh: true });
const problems = checkIntegrity(ds);
if (problems.length) {
  console.error('The data has problems. Fix these first (npm run check):');
  for (const p of problems) console.error(`- ${p}`);
  process.exit(1);
}
const d = new Date();
const generated = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const repo = join(root, '..', '..', '..');
const preDir = precheckDir(repo, process.env);
const data = pageData(ds, generated, readPrecheck(preDir));
const css = readFileSync(join(here, 'lib', 'checklist.css'), 'utf8');
const js = readFileSync(join(here, 'lib', 'checklist-client.js'), 'utf8');
const outDir = join(repo, 'checklist');
mkdirSync(outDir, { recursive: true });
const out = join(outDir, 'index.html');
writeFileSync(out, pageHtml(data, css, js), 'utf8');
const done = data.studies.filter((s) => s.checked).length;
const lines = data.studies.reduce((n, s) => n + s.items.length, 0);
console.log(`Wrote ${out}`);
console.log(`${done} of ${data.studies.length} studies are checked. ${lines} lines to tick across all ${data.studies.length}.`);
const p = data.precheck;
if (!p) console.log(`No AI pre-check found at ${preDir}, so the page has no pre-check quotes.`);
else {
  console.log(
    `AI pre-check (${p.date || 'no date'}): ${p.matched} of ${p.lines} lines matched a checklist line. ${p.without} checklist lines have none. ${p.changed} lines in ${p.changedStudies} studies have changed since.`,
  );
  if (p.unmatched.length) console.log(`  Pre-check lines that match no checklist line: ${p.unmatched.join('; ')}`);
  for (const problem of p.problems) console.log(`  ${problem}`);
}
console.log('');
console.log('Open it with:');
console.log(`  Invoke-Item ${join('checklist', 'index.html')}`);

// Builds the checklist page: every fact the site shows about each study, beside a link to where to
// check it, with a box to tick. Writes one self-contained file, checklist/index.html. It is a local
// working tool. It is not part of the site and is never deployed (the folder is in .gitignore, and
// wrangler only uploads apps/site/dist).
//
//   npm run checklist
//
// Ticking boxes changes nothing in the data. When a study is fully ticked the page shows the
// command that marks it as checked (scripts/mark-checked.ts), which a person runs.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkIntegrity, findDataDir, loadData } from '../packages/data/src/index';
import { pageData, pageHtml } from './lib/checklist-page';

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
const data = pageData(ds, generated);
const css = readFileSync(join(here, 'lib', 'checklist.css'), 'utf8');
const js = readFileSync(join(here, 'lib', 'checklist-client.js'), 'utf8');
const outDir = join(root, '..', '..', '..', 'checklist');
mkdirSync(outDir, { recursive: true });
const out = join(outDir, 'index.html');
writeFileSync(out, pageHtml(data, css, js), 'utf8');
const done = data.studies.filter((s) => s.checked).length;
const lines = data.studies.reduce((n, s) => n + s.items.length, 0);
console.log(`Wrote ${out}`);
console.log(`${done} of ${data.studies.length} studies are checked. ${lines} lines to tick across all ${data.studies.length}.`);
console.log('');
console.log('Open it with:');
console.log(`  Invoke-Item ${join('checklist', 'index.html')}`);

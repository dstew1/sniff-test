// Records that a person has checked a study, or a grade, against its sources.
//
//   npm run mark-checked study <study-id> <what you read: abstract, paper, review>
//   npm run mark-checked grade <claim-id>
//
// THIS COMMAND IS FOR A PERSON AT A KEYBOARD. It is how "Checked by a person" gets onto the site, so
// it refuses to run without a real terminal and asks for a typed "yes". An AI session must never run
// it, and must never write `status: verified` by any other route (see CLAUDE.md).
import { createInterface } from 'node:readline/promises';
import { findDataDir } from '../packages/data/src/index';
import { READ_WORDS } from '../apps/site/src/lib/study-words';
import { gradeCommand, parseMarkArgs, type MarkCommand } from './lib/checking';
import { commitPlan, planGradeMark, planStudyMark } from './lib/mark-files';

function fail(message: string): never {
  console.error(`\n${message}\n`);
  process.exit(1);
}
/** Runs a step and turns anything it throws into a plain message. */
function attempt<T>(step: () => T): T {
  try {
    return step();
  } catch (e) {
    return fail((e as Error).message);
  }
}

const cmd: MarkCommand = attempt(() => parseMarkArgs(process.argv.slice(2)));

if (!process.stdin.isTTY || !process.stdout.isTTY)
  fail('This command is for a person at a keyboard. It records that a human checked the numbers, so it will not run from a script or an AI session.');

const root = findDataDir();

const today = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

async function confirm(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`${question} Type yes to go ahead: `);
  rl.close();
  return answer.trim().toLowerCase() === 'yes';
}

if (cmd.kind === 'study') {
  const on = today();
  const plan = attempt(() => planStudyMark(root, cmd.id, { by: cmd.by, on, read: cmd.read }));
  console.log(`\n${plan.study.citation.short}: ${plan.study.citation.title}`);
  console.log(`${plan.items.length} lines on the checklist for this study.`);
  console.log(`You read: ${cmd.read.map((r) => READ_WORDS[r]).join(', ')}.`);
  console.log(`This will record: checked by ${cmd.by} on ${on}.\n`);
  if (!(await confirm(`Have you checked every line for ${plan.study.citation.short}?`))) fail('Nothing was changed.');
  const now = attempt(() => commitPlan(root, plan));
  console.log(`\nDone. ${now.studiesChecked} of ${now.studies} studies are checked.`);
  if (now.readyGrades.length) {
    console.log('\nGrades that are now ready to mark as checked:');
    for (const g of now.readyGrades) console.log(`  ${gradeCommand(g.claim.id)}`);
  }
  console.log('\nRun npm run checklist to refresh the checklist page.\n');
} else {
  const plan = attempt(() => planGradeMark(root, cmd.id));
  const n = plan.state.studies.length;
  console.log(`\n${plan.claim.title} (${plan.claim.context_label}): ${plan.state.final === 'not-graded' ? 'not graded' : `grade ${plan.state.final}`}`);
  console.log(`The page says: ${plan.claim.summary}`);
  console.log(n ? `Its page shows ${n} ${n === 1 ? 'study' : 'studies'}, all checked.\n` : 'There are no dog studies behind it to check.\n');
  if (!(await confirm('Does that summary match the studies, and is this the call you made?'))) fail('Nothing was changed.');
  const now = attempt(() => commitPlan(root, plan));
  console.log(`\nDone. ${now.gradesChecked} of ${now.grades} grades are checked.`);
  if (now.gradesChecked === now.grades) console.log('Every grade is checked. The next build drops the preview label and lets search engines in.');
  console.log('\nRun npm run checklist to refresh the checklist page.\n');
}

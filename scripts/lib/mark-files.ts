// The file work behind `npm run mark-checked`: find the record's file, work out the new text, write it,
// and put it back if the data would no longer pass its checks. Split from the command itself so the
// whole path can be tested against a copy of the data, never the real files.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { checkIntegrity, loadData, type ClaimT, type StudyT } from '../../packages/data/src/index';
import { gradeState, markClaimChecked, markStudyChecked, studyChecks, type CheckItem, type GradeState, type ReadKind } from './checking';

/** The one file that holds this record and nothing else. */
export function findRecordFile(root: string, folder: 'studies' | 'claims', id: string): string {
  const dir = join(root, folder);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.yaml'))) {
    const raw = parse(readFileSync(join(dir, f), 'utf8'));
    if (Array.isArray(raw)) {
      if (raw.some((r) => r?.id === id)) throw new Error(`${folder}/${f} holds more than one record. Edit it by hand.`);
    } else if (raw?.id === id) return join(dir, f);
  }
  throw new Error(`No ${folder === 'studies' ? 'study' : 'grade'} with the id "${id}".`);
}

function freshData(root: string) {
  const ds = loadData(root, { fresh: true });
  const problems = checkIntegrity(ds);
  if (problems.length) throw new Error(`The data has problems. Fix these first (npm run check):\n- ${problems.join('\n- ')}`);
  return ds;
}

export interface Plan {
  path: string;
  original: string;
  next: string;
}

/** Works out what marking a study as checked would write. Reads only. Throws if it can't or shouldn't. */
export function planStudyMark(root: string, id: string, o: { by: string; on: string; read: ReadKind[] }): Plan & { study: StudyT; items: CheckItem[] } {
  const ds = freshData(root);
  const study = ds.studies.find((s) => s.id === id);
  if (!study) throw new Error(`No study with the id "${id}".`);
  if (study.status === 'verified') throw new Error(`${study.citation.short} is already marked as checked by ${study.verified?.by} on ${study.verified?.on}.`);
  const path = findRecordFile(root, 'studies', id);
  const original = readFileSync(path, 'utf8');
  return { path, original, next: markStudyChecked(original, o), study, items: studyChecks(study, ds) };
}

/** Works out what marking a grade as checked would write. Reads only. Throws unless the grade is ready for it. */
export function planGradeMark(root: string, id: string): Plan & { claim: ClaimT; state: GradeState } {
  const ds = freshData(root);
  const claim = ds.claims.find((c) => c.id === id);
  if (!claim) throw new Error(`No grade with the id "${id}".`);
  const state = gradeState(claim, ds);
  if (state.checked) throw new Error(`${claim.title} is already marked as checked.`);
  if (!state.ready)
    throw new Error(
      `${claim.title} can't be marked as checked yet. It is waiting for ${state.waitingFor.join(' and ')}.${state.unchecked.length ? `\nNot checked yet: ${state.unchecked.map((s) => s.citation.short).join('; ')}.` : ''}`,
    );
  const path = findRecordFile(root, 'claims', id);
  const original = readFileSync(path, 'utf8');
  return { path, original, next: markClaimChecked(original), claim, state };
}

/**
 * Writes a plan, then re-checks the whole dataset. If anything is wrong the file goes back exactly as
 * it was and this throws. Returns where things stand afterwards.
 */
export function commitPlan(root: string, plan: Plan) {
  writeFileSync(plan.path, plan.next, 'utf8');
  const after = loadData(root, { fresh: true });
  const problems = checkIntegrity(after);
  if (problems.length) {
    writeFileSync(plan.path, plan.original, 'utf8');
    loadData(root, { fresh: true });
    throw new Error(`Nothing was changed. The data would have had problems:\n- ${problems.join('\n- ')}`);
  }
  return {
    studiesChecked: after.studies.filter((s) => s.status === 'verified').length,
    studies: after.studies.length,
    gradesChecked: after.claims.filter((c) => c.status === 'verified').length,
    grades: after.claims.length,
    readyGrades: after.claims.map((c) => gradeState(c, after)).filter((g) => g.ready),
  };
}

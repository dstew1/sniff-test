// Reads every YAML file under packages/data/data, validates it, and returns one dataset.
// A file may hold one record or a list of records.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parse } from 'yaml';
import type { z } from 'zod';
import * as S from './schema';

export interface Dataset {
  ingredients: S.IngredientT[];
  studies: S.StudyT[];
  claims: S.ClaimT[];
  hazards: S.HazardT[];
  outcomes: S.OutcomeT[];
  goals: S.GoalT[];
  errors: string[];
}

/** Walks up from `start` until it finds packages/data/data, so it works from the repo root and from apps/site. */
export function findDataDir(start: string = process.cwd()): string {
  let dir = resolve(start);
  for (;;) {
    const candidate = join(dir, 'packages', 'data', 'data');
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`Could not find packages/data/data above ${start}`);
    dir = parent;
  }
}

function readFolder<T>(root: string, folder: string, schema: z.ZodType<T>, errors: string[]): T[] {
  const path = join(root, folder);
  if (!existsSync(path)) return [];
  const out: T[] = [];
  for (const file of readdirSync(path).filter((f) => f.endsWith('.yaml')).sort()) {
    let raw: unknown;
    try {
      raw = parse(readFileSync(join(path, file), 'utf8'));
    } catch (e) {
      errors.push(`${folder}/${file}: not valid YAML (${(e as Error).message})`);
      continue;
    }
    const records = Array.isArray(raw) ? raw : [raw];
    records.forEach((rec, i) => {
      const r = schema.safeParse(rec);
      if (r.success) out.push(r.data);
      else {
        const where = records.length > 1 ? `${folder}/${file}[${i}]` : `${folder}/${file}`;
        errors.push(`${where}: ${r.error.issues.map((is) => `${is.path.join('.') || '(record)'}: ${is.message}`).join('; ')}`);
      }
    });
  }
  return out;
}

let cache: Dataset | null = null;

export function loadData(root: string = findDataDir(), { fresh = false } = {}): Dataset {
  if (cache && !fresh) return cache;
  const errors: string[] = [];
  const ds: Dataset = {
    ingredients: readFolder(root, 'ingredients', S.Ingredient, errors),
    studies: readFolder(root, 'studies', S.Study, errors),
    claims: readFolder(root, 'claims', S.Claim, errors),
    hazards: readFolder(root, 'hazards', S.Hazard, errors),
    outcomes: readFolder(root, 'outcomes', S.Outcome, errors),
    goals: readFolder(root, 'goals', S.Goal, errors),
    errors,
  };
  cache = ds;
  return ds;
}

export const byId = <T extends { id: string }>(list: T[]) => new Map(list.map((x) => [x.id, x]));

# Sniff Test

What the dog studies actually say about dog supplements. Graded on dog studies only, every number linked to its source.

## Layout

```
apps/site/          Astro site (static). Pages are built from the data at build time.
packages/data/
  data/             The evidence, as YAML: ingredients, studies, claims, hazards, outcomes, goals
  src/schema.ts     What every record must look like (Zod). The single source of truth.
  src/grade.ts      Grading rules v0: the rules suggest, a person decides
  src/integrity.ts  Offline checks that run before every build
  test/             Tests that pin the expected grade for every claim
scripts/
  check.ts          Offline: schema, links between records, grade history. Prints the grade table.
  verify.ts         Online: re-checks every citation against PubMed and Crossref
```

## Commands

Needs Node 22.12 or later.

```
npm install
npm run check     # data checks + grade table (also runs before every build)
npm test          # grading rules and dose maths
npm run verify    # citation check against PubMed / Crossref (needs internet)
npm run build     # check, then build the site into apps/site/dist
npm run dev       # local dev server on http://localhost:4321
```

## Adding research

1. Add or edit YAML under `packages/data/data/`. New studies start as `status: draft`.
2. `npm run verify` until every citation matches. Studies with no PMID or DOI need a person to check the paper.
3. A person checks every number a page shows, then sets `status: verified` and `verified: { by, on }`.
4. To sign off a grade, set `grade.final` and add a `grade.history` entry. If it differs from what the rules suggest, `override_reason` is required on the page. The build fails if a final grade has no matching history entry.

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
  checklist.ts      Builds the local checklist page a person uses to check each study
  mark-checked.ts   Records that a person checked a study or a grade. For a person at a keyboard only.
```

## Commands

Needs Node 22.12 or later.

```
npm install
npm run check     # data checks + grade table (also runs before every build)
npm test          # grading rules and dose maths
npm run verify    # citation check against PubMed / Crossref (needs internet; deploy runs it first)
npm run build     # check, then build the site into apps/site/dist
npm run dev       # local dev server on http://localhost:4321
npm run checklist # build checklist/index.html, the page for checking studies (local only, never deployed)
```

## Adding research

1. Add or edit YAML under `packages/data/data/`. New studies start as `status: draft`.
2. `npm run verify` until every citation matches. Studies with no PMID or DOI need a person to check the paper.
3. A person checks every number a page shows, then sets `status: verified` and `verified: { by, on }`. See "Checking a study" below.
4. To sign off a grade, set `grade.final` and add a `grade.history` entry. If it differs from what the rules suggest, `override_reason` is required on the page. The build fails if a final grade has no matching history entry.

## Checking a study

This is the step that turns "Not yet checked by a person" into "Checked by a person". A person does it. An AI never does.

1. `npm run checklist`, then open `checklist/index.html`. It lists every fact the site shows about each study, beside a link to the paper and to the 2025 review.
2. Tick each line that matches its source. A fact about the study is checked in the paper; if the paper can't be read, the review's table counts. A quality score or a per-kg amount is the review's own work, so it is checked in the review.
3. When every line of a study matches, the page shows a command such as `npm run mark-checked study pan-2010-mct abstract review`. Run it. It asks for a typed "yes", then writes `status: verified`, who checked and when, and what was read. It changes those lines and nothing else, and puts the file back if the data would no longer pass `npm run check`.
4. A grade is ready once it has a final grade and every study shown for it is checked, counted or not. The page then shows `npm run mark-checked grade <claim-id>`.
5. Marked a line "Wrong"? "Copy my notes" gives a list of them. Fix the record, run `npm run checklist` again, and the tick for that line is asked for again.

Ticks live in the browser only. The command needs a real terminal, so it will not run from a script.

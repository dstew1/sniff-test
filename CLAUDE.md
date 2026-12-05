# Sniff Test: rules for assistants

Free evidence site for dog supplements. Dog studies only, the doses those studies used, and a grade
from A to F. One person runs it (Daniel) as a hobby. Astro static site on Cloudflare, data as YAML in
the repo. Read `README.md` first for the layout and commands.

Longer background lives outside the repo, in `D:\Desktop\Brainstorm\docs\`: `sniff-test-brief.md`,
`sniff-test-architecture.md`, `sniff-test-cognition-research.md`, `sniff-test-research-2.md`,
`sniff-test-ux-audit.md`.

## The three questions

Every page has to answer these for a stressed owner on a phone, in about 10 seconds:
1. Is this supplement worth it for my dog?
2. How much did the studies use?
3. Is it safe?

Simplicity is gold. Before adding anything to a page, look for something to cut.

## Hard rules

- **Never invent a number, a study or a citation.** If it isn't in a source you read, it doesn't go
  in. Say plainly what you couldn't verify.
- **Don't change grades, grading rules or study data unless Daniel asks for that in this session.**
  If you find an error, write it down and tell him. Don't fix it quietly.
- **Rules suggest, Daniel decides.** `grade.ts` computes the suggested grade. Only Daniel sets
  `grade.final`. A final grade needs a matching `grade.history` entry or the build fails. Keep it
  that way.
- **An AI verifies the numbers (Daniel, 2026-12-04).** The site's label is "Verified" alone, and
  How we grade says plainly that an AI (Claude) does the check. A study becomes verified only through
  `npm run mark-verified`, which accepts it only if every checklist line has a "match" whose quoted
  words a script finds in the saved source (`scripts/lib/ai-verify.ts`), or an "absent" for a line
  that says something wasn't reported. Never write `status: verified` by hand or by any other route.
  An error found while verifying that could move a grade goes to Daniel before it is fixed. The
  results and saved papers live outside the repo (they quote copyrighted papers).
  `npm run mark-checked` stays as the route for a person at a keyboard; an AI never runs it.
- **Phone numbers and dose thresholds on the danger list** go in only after they are read on the
  service's or paper's own page that day. Record the date checked.
- **Don't commit, push or deploy unless Daniel asks.** `npm run deploy` publishes the live site.
- **No ongoing costs.** No paid services, no API keys, no server-side code without a yes.
- **If a site shows a CAPTCHA or a login, stop and say so.** Don't get around it.

## Not vet advice (this is a legal line, not just tone)

- Pages describe what studies did. They never tell anyone to give a dog anything.
- Say "the study dogs got X". Never "give your dog X". Put "this is what researchers gave, not a
  dose for your dog" beside the number, not only in the footer.
- No diagnosing, no symptom checkers, no answers about one person's dog.
- Never call Daniel a vet or imply vet review that hasn't happened.
- A grade is about evidence. It is not a safety rating and not a product rating.
- **Sniff Test does not rate brands or products.** No brand names or product photos beside a grade,
  no affiliate links, no "approved" badges. Label Check, when built, compares a label's stated dose
  with studied doses ("below, within or above the studied range") and gives no grade.
- Danger list: the action comes first ("call your vet or a poison line now"). Never present a
  harm figure as a safe limit, and never show one for a default weight. No home treatment steps.

## Checks that must pass before you say "done"

```
npm run check     # schema, links between records, grade history
npm test          # grading rules and dose maths
npm run verify    # every citation against PubMed / Crossref (needs internet)
npm run build
```

- Add or update a test for any logic you change (grading, dose maths, weight handling).
- For any page you change, look at it in the browser at 320, 375 and 1280 px, in light and dark:
  no sideways scrolling, no console errors. Stop the dev server when you're done.

## Writing (everything a reader sees)

- Plain words, short sentences, grade 6 to 8 reading level. No em dashes. Canadian English
  (colour, centre, grey), with -ize endings.
- Say it the way an owner would: "tested alone" not "on its own claim"; "compared with dogs that
  didn't get it" not "controlled"; "paid for by a company that sells it" not "industry funded".
- A grade letter never appears without its words ("C: Some evidence, not settled").
- Never show a meaning by colour alone.
- Tap targets at least 44 px on phones. Text at least 13 px.

## Data

- One YAML file per ingredient, study, claim, hazard, outcome and goal under `packages/data/data/`.
  `packages/data/src/schema.ts` is the single source of truth.
- Unknown is `unknown`, never blank. Results are `positive`, `no-effect`, `negative` or `mixed`.
- Every dose carries its basis. Converted doses record the assumed body weight and the source.
- New studies start as `status: draft` and say what was read (abstract, full text, or via a
  review).
- Grades apply to ingredient + outcome + context (alone or in a blend), never to an ingredient as
  a whole.

## Research method

- Primary sources first. Tag each claim in research notes as primary, secondary or inference.
- Start a new goal page from the most recent systematic review, then read the trials a grade
  rests on.
- One careful read plus one blind reader who never sees the conclusions.
- Research agents: Opus, an explicit WebSearch quota each (the platform cap is 200 per turn,
  shared), and no personal details in any outside request.
- Notes and reports go in `D:\Desktop\Brainstorm\docs\`, not in this repo.

## Decided (2026-12-03)

- Next goal pages, in order: Joints and mobility, Skin and coat, Gut and probiotics.
- Receipts (a Sniff Test supplement) is parked. Don't promise or hint at it on the site.
- The repo is meant to be public. Keep secrets and personal details out of it.

## Windows notes

- Commands for Daniel go in PowerShell 5.1: no `&&`; use `cmd1; if ($?) { cmd2 }`.
- Create and edit files with the Write and Edit tools, not shell heredocs (they mangle UTF-8).
- This is his daily PC (16 GB). No long CPU-heavy jobs.
- Node 22.12 or later. Astro is pinned at 7.3.8 because 7.4 needs Node 22.22.

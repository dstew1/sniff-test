// Offline checks that run on every build. Anything here fails the build.
import { byId, type Dataset } from './load';

export function checkIntegrity(ds: Dataset): string[] {
  const problems: string[] = [...ds.errors];
  const ingredients = byId(ds.ingredients);
  const studies = byId(ds.studies);
  const outcomes = byId(ds.outcomes);

  const dupes = (kind: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) problems.push(`${kind}: duplicate id ${id}`);
      seen.add(id);
    }
  };
  dupes('ingredient', ds.ingredients.map((x) => x.id));
  dupes('study', ds.studies.map((x) => x.id));
  dupes('claim', ds.claims.map((x) => x.id));
  dupes('hazard', ds.hazards.map((x) => x.id));

  for (const s of ds.studies) {
    for (const arm of s.arms) {
      for (const ing of arm.ingredients)
        if (!ingredients.has(ing)) problems.push(`study ${s.id} arm ${arm.id}: unknown ingredient ${ing}`);
      for (const d of arm.doses)
        if (!ingredients.has(d.ingredient)) problems.push(`study ${s.id} arm ${arm.id}: dose for unknown ingredient ${d.ingredient}`);
    }
    if (s.status === 'verified' && !s.verified) problems.push(`study ${s.id}: status verified but no verified.by/on`);
    if (!s.citation.pmid && !s.citation.doi && !s.provenance.note)
      problems.push(`study ${s.id}: no PMID or DOI, so add a provenance.note saying how it was checked`);
  }

  for (const c of ds.claims) {
    const [pageId, outcomeId, ctx] = c.id.split('.');
    if (pageId !== c.page) problems.push(`claim ${c.id}: id starts with ${pageId} but page is ${c.page}`);
    if (outcomeId !== c.outcome) problems.push(`claim ${c.id}: id outcome ${outcomeId} but outcome is ${c.outcome}`);
    if (ctx !== c.context) problems.push(`claim ${c.id}: id context ${ctx} but context is ${c.context}`);
    const page = ingredients.get(c.page);
    if (!page) problems.push(`claim ${c.id}: unknown page ingredient ${c.page}`);
    else if (!page.page) problems.push(`claim ${c.id}: ingredient ${c.page} has page: false`);
    for (const extra of c.also_on) if (!ingredients.has(extra)) problems.push(`claim ${c.id}: unknown also_on ${extra}`);
    if (!outcomes.has(c.outcome)) problems.push(`claim ${c.id}: unknown outcome ${c.outcome}`);

    for (const e of c.evidence) {
      const s = studies.get(e.study);
      if (!s) {
        problems.push(`claim ${c.id}: unknown study ${e.study}`);
        continue;
      }
      const arm = s.arms.find((a) => a.id === e.arm);
      if (!arm) {
        problems.push(`claim ${c.id}: study ${e.study} has no arm ${e.arm}`);
        continue;
      }
      // An "on its own" claim may only count arms that tested one thing on its own.
      if (c.context === 'alone' && e.counts && (arm.context !== 'alone' || arm.ingredients.length !== 1))
        problems.push(`claim ${c.id}: counts ${e.study}/${e.arm}, but that arm is not a single ingredient on its own`);
    }

    // Grade history must explain the final grade.
    const last = c.grade.history.at(-1);
    if (c.grade.final !== null && (!last || last.to !== c.grade.final))
      problems.push(`claim ${c.id}: final grade ${c.grade.final} has no matching history entry`);
    if (c.status === 'verified') {
      if (c.grade.final === null) problems.push(`claim ${c.id}: verified claims need a final grade`);
      // Every study shown for the claim, counted or not. A study that doesn't count still puts numbers on the
      // page, and "not tested alone" rests entirely on studies that don't count.
      for (const e of c.evidence) {
        const s = studies.get(e.study);
        if (s && s.status !== 'verified') problems.push(`claim ${c.id}: verified, but study ${s.id} is still a draft`);
      }
    }
  }

  for (const h of ds.hazards)
    for (const r of h.related) {
      const ing = ingredients.get(r);
      if (!ing) problems.push(`hazard ${h.id}: unknown related ingredient ${r}`);
      else if (!ing.page) problems.push(`hazard ${h.id}: related ingredient ${r} has no page`);
    }

  for (const g of ds.goals) {
    if (!outcomes.has(g.outcome)) problems.push(`goal ${g.id}: unknown outcome ${g.outcome}`);
    for (const f of g.findings) for (const sid of f.studies) if (!studies.has(sid)) problems.push(`goal ${g.id}: unknown study ${sid}`);
  }
  return problems;
}

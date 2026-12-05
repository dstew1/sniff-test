// Offline checks that run on every build. Anything here fails the build.
import { byId, type Dataset } from './load';
import { allowedResults } from './grade';
import { SECONDARY_SUFFIX, UNCONTROLLED_COMPARISONS } from './schema';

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
    // A trial where every dog got something (a drug, another supplement, more of the same) has no dogs that went without it.
    // An arm's own compared_with, when set, says what its other dogs got instead of the study's (Vijarnsorn 2019).
    for (const arm of s.arms) {
      const cw = arm.compared_with ?? s.design.compared_with;
      if (cw && UNCONTROLLED_COMPARISONS.includes(cw) && arm.design === 'controlled') problems.push(`study ${s.id} arm ${arm.id}: compared with ${cw}, so it can't be controlled`);
      if (arm.no_between_group_test && arm.result !== 'no-effect') problems.push(`study ${s.id} arm ${arm.id}: no test between groups, so its result can only be no-effect`);
    }
    if (s.design.main_measure && !s.design.measures.includes(s.design.main_measure))
      problems.push(`study ${s.id}: main measure ${s.design.main_measure} is not in its measures`);
  }

  // Outcomes graded per measure (Joints): every result names one of the study's measures, and each arm's
  // overall result follows its per-measure results (rule P1 in grade.ts).
  const byMeasure = new Set(ds.outcomes.filter((o) => o.results_by_measure).map((o) => o.id));
  const perMeasureStudies = new Set(ds.claims.filter((c) => byMeasure.has(c.outcome)).flatMap((c) => c.evidence.map((e) => e.study)));
  for (const id of perMeasureStudies) {
    const s = studies.get(id);
    if (!s) continue;
    for (const arm of s.arms) {
      for (const key of Object.keys(arm.domains ?? {})) {
        const measure = key.endsWith(SECONDARY_SUFFIX) ? key.slice(0, -SECONDARY_SUFFIX.length) : key;
        if (!s.design.measures.includes(measure as never))
          problems.push(`study ${s.id} arm ${arm.id}: result for ${key}, but ${measure} is not one of its measures`);
      }
      const allowed = allowedResults(arm.domains, s.design.main_measure);
      if (arm.design === 'controlled' && allowed && !allowed.includes(arm.result))
        problems.push(`study ${s.id} arm ${arm.id}: result ${arm.result}, but its per-measure results say ${allowed.join(' or ')}`);
    }
  }

  for (const c of ds.claims) {
    const [pageId, outcomeId, ctx, variant] = c.id.split('.');
    if (pageId !== c.page) problems.push(`claim ${c.id}: id starts with ${pageId} but page is ${c.page}`);
    // A fourth part names the one ingredient that sets this claim apart from the page's others (a probiotic strain).
    if (variant !== undefined) {
      if (!ingredients.has(variant)) problems.push(`claim ${c.id}: id ends with ${variant}, which is not an ingredient`);
      if (!c.also_on.includes(variant)) problems.push(`claim ${c.id}: id ends with ${variant}, so also_on must list it`);
    }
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

  const hazards = byId(ds.hazards);
  const claimIds = new Set(ds.claims.map((c) => c.id));
  for (const g of ds.goals) {
    for (const o of g.outcomes) if (!outcomes.has(o)) problems.push(`goal ${g.id}: unknown outcome ${o}`);
    for (const f of g.findings) for (const sid of f.studies) if (!studies.has(sid)) problems.push(`goal ${g.id}: unknown study ${sid}`);
    if (g.free_option && !claimIds.has(g.free_option)) problems.push(`goal ${g.id}: unknown free option ${g.free_option}`);
    if (g.warning?.hazard && !hazards.has(g.warning.hazard)) problems.push(`goal ${g.id}: warning links to unknown hazard ${g.warning.hazard}`);
  }
  dupes('goal', ds.goals.map((x) => x.id));
  return problems;
}

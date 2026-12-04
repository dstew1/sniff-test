// Online citation check: the anti-hallucination gate.
// Re-fetches every PMID from PubMed and every DOI from Crossref, and checks that title, year and
// first author match the data exactly (after ignoring case and punctuation).
// A study with neither is listed as "needs a manual check". Exit code 1 on any mismatch.
import { loadData } from '../packages/data/src/index';

const UA = { 'User-Agent': 'sniff-test-verify/0.1' };
const norm = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

interface Cite {
  who: string;
  first_author: string;
  year: number;
  title: string;
  journal: string;
  pmid?: string;
  doi?: string;
}

const ds = loadData();
const cites: Cite[] = [
  ...ds.studies.map((s) => ({ who: `study ${s.id}`, ...s.citation })),
  ...ds.hazards.flatMap((h) => h.sources.map((src) => ({ who: `hazard ${h.id}`, ...src }))),
  ...ds.goals.flatMap((g) => g.mixes.map((m) => ({ who: `goal ${g.id} mix`, ...m.source }))),
];

async function pubmed(pmids: string[]) {
  const url = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${pmids.join(',')}`;
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`PubMed returned ${res.status}`);
  const json = (await res.json()) as { result: Record<string, any> };
  return json.result;
}

async function crossref(doi: string) {
  const res = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, { headers: UA });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Crossref returned ${res.status} for ${doi}`);
  return ((await res.json()) as { message: any }).message;
}

const errors: string[] = [];
const warnings: string[] = [];
const manual: string[] = [];
let ok = 0;

function compare(c: Cite, source: string, got: { title: string; year: number | null; first: string; journal: string }) {
  const problems: string[] = [];
  if (norm(got.title) !== norm(c.title)) problems.push(`title differs.\n      ours:   ${c.title}\n      ${source}: ${got.title}`);
  if (got.year !== null && got.year !== c.year) problems.push(`year ${c.year}, ${source} says ${got.year}`);
  if (norm(got.first) !== norm(c.first_author)) problems.push(`first author ${c.first_author}, ${source} says ${got.first}`);
  if (problems.length) errors.push(`${c.who}: ${problems.join('; ')}`);
  else ok++;
  const j1 = norm(c.journal);
  const j2 = norm(got.journal);
  if (j2 && !(j1 === j2 || j2.startsWith(j1) || j1.startsWith(j2))) warnings.push(`${c.who}: journal "${c.journal}" vs ${source} "${got.journal}"`);
}

const withPmid = cites.filter((c) => c.pmid);
const result = withPmid.length ? await pubmed([...new Set(withPmid.map((c) => c.pmid!))]) : {};
for (const c of withPmid) {
  const r = result[c.pmid!];
  if (!r || r.error) {
    errors.push(`${c.who}: PMID ${c.pmid} not found on PubMed`);
    continue;
  }
  const first = (r.authors?.[0]?.name ?? '').split(' ').slice(0, -1).join(' ') || (r.authors?.[0]?.name ?? '');
  compare(c, 'PubMed', { title: r.title ?? '', year: parseInt(String(r.pubdate).slice(0, 4), 10) || null, first, journal: r.source ?? '' });
}

for (const c of cites.filter((x) => !x.pmid && x.doi)) {
  const m = await crossref(c.doi!);
  if (!m) {
    errors.push(`${c.who}: DOI ${c.doi} not found on Crossref`);
    continue;
  }
  const year = m.issued?.['date-parts']?.[0]?.[0] ?? null;
  compare(c, 'Crossref', {
    title: (m.title?.[0] ?? '').replace(/<[^>]+>/g, ''),
    year,
    first: m.author?.[0]?.family ?? '',
    journal: m['short-container-title']?.[0] ?? m['container-title']?.[0] ?? '',
  });
  await new Promise((r) => setTimeout(r, 200));
}

for (const c of cites.filter((x) => !x.pmid && !x.doi)) manual.push(`${c.who}: ${c.first_author} ${c.year}, ${c.journal}`);

console.log(`Checked ${ok + errors.length} citations against PubMed and Crossref: ${ok} match, ${errors.length} don't.`);
if (warnings.length) {
  console.log(`\nJournal names to eyeball (not failures):`);
  for (const w of warnings) console.log(`  - ${w}`);
}
if (manual.length) {
  console.log(`\nNo PMID or DOI, so these need a manual check against the paper:`);
  for (const m of manual) console.log(`  - ${m}`);
}
if (errors.length) {
  console.error(`\nMismatches:`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

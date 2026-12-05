// The AI verification check (Daniel, 2026-12-04: an AI, Claude, verifies the numbers; the site's label is "Verified").
//
// An AI reader compares every checklist line of a study with its saved source and copies the words that back it.
// This file decides, strictly, whether that work is enough to mark the study verified:
// - every line the checklist shows for the study today has an entry;
// - the entry was made against the line's current wording (a changed record needs checking again);
// - the verdict is "match", with a quote that a script finds in the named saved file, or "absent" for a line
//   that says something isn't reported, with the file that was searched;
// - nothing is "mismatch" or "unverifiable".
// Anything else keeps the study at "Not yet verified". Text in, answer out: no files are written here.
import type { CheckItem, ReadKind } from './checking';

/** Who the record names as the verifier. Shown nowhere as a label; How we grade says who verifies. */
export const AI_VERIFIER = 'Claude (AI)';

export type Verdict = 'match' | 'absent' | 'mismatch' | 'unverifiable';

export interface VerifyLine {
  key: string;
  /** The line's value as the reader saw it. Must equal the checklist's value today. */
  value: string;
  verdict: Verdict;
  /** Words copied from the source, exactly. Parts may be joined by "..." when the source splits them. */
  quote?: string;
  /** Path of the saved source, relative to the sources folder, for example "abstracts/15214949.txt". */
  file?: string;
  where?: string;
  note?: string;
}

export interface VerifyStudy {
  id: string;
  /** What the reader actually read: recorded on the study when it is marked. */
  read: ReadKind[];
  lines: VerifyLine[];
}

/** Lowercase, tags and entities out, one kind of dash, quote and space, so a copied passage matches its file. */
export function normalize(text: string, xml = false): string {
  let t = text.normalize('NFKC');
  if (xml) t = t.replace(/<[^>]+>/g, ' ');
  return t
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[0-9a-f]+);/gi, (m) => {
      const named: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&nbsp;': ' ' };
      if (named[m.toLowerCase()]) return named[m.toLowerCase()];
      const code = m.toLowerCase().startsWith('&#x') ? parseInt(m.slice(3, -1), 16) : parseInt(m.slice(2, -1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : ' ';
    })
    .replace(/­/g, '')
    .replace(/[‐-―−﹘﹣－]/g, '-')
    .replace(/[‘’‛′`´]/g, "'")
    .replace(/[“”‟″]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** True when every part of the quote (split at "..." or "…") is in the file, in order. Parts under 8 characters prove nothing and fail. */
export function quoteFound(quote: string, fileText: string, xml = false): boolean {
  const hay = normalize(fileText, xml);
  const parts = quote
    .split(/\.\.\.|…|\[\.\.\.\]/)
    .map((p) => normalize(p))
    .filter(Boolean);
  if (!parts.length) return false;
  let from = 0;
  for (const p of parts) {
    if (p.length < 8) return false;
    const at = hay.indexOf(p, from);
    if (at === -1) return false;
    from = at + p.length;
  }
  return true;
}

/** A line whose whole message is that something wasn't reported. Only these may pass on "absent". */
export const isAbsence = (value: string) => /not reported|not in what we read|doesn't say|does not say|not stated|not given|isn't in|no amount|^unknown$|^not known$/i.test(value);

/** Checks one study's verification against the checklist as it stands now. */
export function checkStudy(items: CheckItem[], v: VerifyStudy, readFile: (rel: string) => string | null): { ok: boolean; problems: string[] } {
  const problems: string[] = [];
  if (!v.read?.length) problems.push('the verification does not say what was read');
  const byKey = new Map(v.lines.map((l) => [l.key, l]));
  for (const item of items) {
    const line = byKey.get(item.key);
    const at = `${item.label} (${item.key})`;
    if (!line) {
      problems.push(`${at}: not checked`);
      continue;
    }
    if (line.value !== item.value) {
      problems.push(`${at}: the record changed after it was checked; check it again`);
      continue;
    }
    if (line.verdict === 'mismatch' || line.verdict === 'unverifiable') {
      problems.push(`${at}: ${line.verdict}${line.note ? `: ${line.note}` : ''}`);
      continue;
    }
    if (!line.file) {
      problems.push(`${at}: no source file named`);
      continue;
    }
    if (line.file.includes('..') || /^[a-z]:|^[\\/]/i.test(line.file)) {
      problems.push(`${at}: the source path must be inside the sources folder`);
      continue;
    }
    const text = readFile(line.file);
    if (text === null) {
      problems.push(`${at}: source file ${line.file} is missing`);
      continue;
    }
    if (line.verdict === 'absent') {
      if (!isAbsence(item.value)) problems.push(`${at}: "absent" is only for a line that says something wasn't reported`);
      continue;
    }
    if (!line.quote || !quoteFound(line.quote, text, line.file.endsWith('.xml'))) problems.push(`${at}: the quoted words are not in ${line.file}`);
  }
  return { ok: problems.length === 0, problems };
}

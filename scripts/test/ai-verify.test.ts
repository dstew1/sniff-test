import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkStudy, isAbsence, normalize, quoteFound, type VerifyStudy } from '../lib/ai-verify';
import type { CheckItem } from '../lib/checking';

// Made-up samples only: real quotes come from copyrighted papers and stay out of the repo.
const ABSTRACT = 'Sixty dogs were randomly assigned to\nreceive either the oil or a placebo – for 12 weeks. Group sizes were not reported.';
const XML = '<p>Dogs got <italic>0.3</italic>&#160;mL per kg&nbsp;daily.</p>';
const files: Record<string, string> = { 'abstracts/1.txt': ABSTRACT, 'fulltext/1.xml': XML };
const read = (rel: string) => files[rel] ?? null;
const item = (key: string, value: string): CheckItem => ({ key, group: 'g', label: key, value, where: 'paper', grade: true });

test('a copied passage matches its file across line breaks, dashes, quotes, case and XML tags', () => {
  assert.ok(quoteFound('randomly assigned to receive either the oil or a placebo - for 12 weeks', ABSTRACT));
  assert.ok(quoteFound('Dogs got 0.3 mL per kg daily', XML, true));
  assert.equal(normalize('A–B “C”'), 'a-b "c"');
  // Parts joined by "..." must each be there, in order.
  assert.ok(quoteFound('Sixty dogs were randomly ... for 12 weeks', ABSTRACT));
  assert.ok(!quoteFound('for 12 weeks ... Sixty dogs were randomly', ABSTRACT));
  // Words that aren't there, or a scrap too short to prove anything, fail.
  assert.ok(!quoteFound('Eighty dogs were randomly assigned', ABSTRACT));
  assert.ok(!quoteFound('dogs', ABSTRACT));
});

test('a study passes only when every current line matches a quote found in its file', () => {
  const items = [item('population.dogs', '60 pet dogs'), item('population.smallest', 'Not reported in what we read')];
  const good: VerifyStudy = {
    id: 's',
    read: ['abstract'],
    lines: [
      { key: 'population.dogs', value: '60 pet dogs', verdict: 'match', quote: 'Sixty dogs were randomly assigned', file: 'abstracts/1.txt' },
      { key: 'population.smallest', value: 'Not reported in what we read', verdict: 'absent', file: 'abstracts/1.txt' },
    ],
  };
  assert.deepEqual(checkStudy(items, good, read), { ok: true, problems: [] });

  const fails = (v: VerifyStudy, why: RegExp) => {
    const r = checkStudy(items, v, read);
    assert.equal(r.ok, false);
    assert.match(r.problems.join('\n'), why);
  };
  // A line nobody checked.
  fails({ ...good, lines: good.lines.slice(0, 1) }, /not checked/);
  // The record changed after the check.
  fails({ ...good, lines: [{ ...good.lines[0], value: '58 pet dogs' }, good.lines[1]] }, /changed after it was checked/);
  // The quote isn't in the file.
  fails({ ...good, lines: [{ ...good.lines[0], quote: 'Seventy dogs were randomly assigned' }, good.lines[1]] }, /not in abstracts\/1\.txt/);
  // A wrong or uncheckable line holds the study back.
  fails({ ...good, lines: [{ ...good.lines[0], verdict: 'mismatch', note: 'the paper says 58' }, good.lines[1]] }, /mismatch: the paper says 58/);
  fails({ ...good, lines: [{ ...good.lines[0], verdict: 'unverifiable' }, good.lines[1]] }, /unverifiable/);
  // "absent" is only for a line that says something wasn't reported.
  fails({ ...good, lines: [{ ...good.lines[0], verdict: 'absent' }, good.lines[1]] }, /only for a line that says/);
  // A missing file, or a path outside the sources folder.
  fails({ ...good, lines: [{ ...good.lines[0], file: 'abstracts/2.txt' }, good.lines[1]] }, /missing/);
  fails({ ...good, lines: [{ ...good.lines[0], file: '../secret.txt' }, good.lines[1]] }, /inside the sources folder/);
  // It must say what was read.
  fails({ ...good, read: [] }, /what was read/);
});

test('only "not reported" kinds of line count as absences', () => {
  assert.ok(isAbsence('Not reported in what we read'));
  assert.ok(isAbsence("Doesn't say who paid"));
  assert.ok(!isAbsence('60 pet dogs'));
});

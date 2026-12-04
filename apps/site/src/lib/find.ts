// Finding a supplement by name. The build writes each row's names with searchKey; the browser reads
// what was typed with the same function, so the two can never disagree. No Node imports: this ships to visitors.

/** Lower-case letters and digits only, so "Omega 3", "omega-3" and "OMEGA3" are all the same thing. */
export function searchKey(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

/** True when what was typed is part of any of a row's names. An empty box matches every row. */
export function matchesNames(query: string, keys: string[]): boolean {
  const q = searchKey(query);
  return q === '' || keys.some((k) => k.includes(q));
}

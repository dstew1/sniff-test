// Who runs the site and where corrections go. One place, so every page says the same thing.

/** First name only. It is the name already shown beside every grade a person has set. */
export const RUN_BY = 'Daniel';

/**
 * Where "Report a mistake" goes. Leave it empty until there is an address made just for Sniff Test:
 * every "Report a mistake" link stays hidden while this is empty.
 * This repo is public. Never put a personal address here.
 */
export const CORRECTIONS_EMAIL = '';

/** A mailto link for reporting a mistake on one page, or null when there is no address yet. */
export function reportHref(page: string, email: string = CORRECTIONS_EMAIL): string | null {
  const to = email.trim();
  if (!to) return null;
  return `mailto:${to}?subject=${encodeURIComponent(`Mistake on Sniff Test: ${page}`)}`;
}

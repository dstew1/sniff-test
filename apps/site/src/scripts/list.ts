// The list on a goal page. The name box and the filter buttons work together: a row shows only if it passes both.
import { matchesNames } from '../lib/find';

const rows = [...document.querySelectorAll<HTMLElement>('[data-claim-row]')];
const count = document.querySelector<HTMLElement>('[data-shown-count]');
const empty = document.querySelector<HTMLElement>('[data-find-empty]');
const find = document.querySelector<HTMLInputElement>('[data-find]');
const buttons = [...document.querySelectorAll<HTMLButtonElement>('[data-filter]')];
let filter = 'all';

function apply() {
  const typed = find?.value ?? '';
  let n = 0;
  for (const r of rows) {
    const inFilter = filter === 'all' || r.dataset[filter as 'pet' | 'canada'] === 'true';
    const show = inFilter && matchesNames(typed, (r.dataset.names ?? '').split('|'));
    r.hidden = !show;
    if (show) n++;
  }
  // The count sits in a status region, so screen readers hear it change.
  if (count) count.textContent = String(n);
  if (empty) empty.hidden = n > 0;
}

buttons.forEach((b) =>
  b.addEventListener('click', () => {
    filter = b.dataset.filter ?? 'all';
    buttons.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    apply();
  }),
);
find?.addEventListener('input', apply);
// A browser can bring back what was typed when the reader comes back to the page.
apply();

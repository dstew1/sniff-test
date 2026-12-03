// The "for your dog" weight. Stored in this browser only. Rewrites every [data-dose] on the page.
import { forDog, fmtAmount, LB_PER_KG, toKg, type Unit } from '@sniff/data/dose';

type WeightUnit = 'kg' | 'lb';
interface State {
  kg: number;
  unit: WeightUnit;
}
const KEY = 'sniff-test:dog';
const DEFAULT: State = { kg: 20, unit: 'kg' };

function load(): State {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (s && typeof s.kg === 'number' && s.kg > 0 && (s.unit === 'kg' || s.unit === 'lb')) return s;
  } catch {
    /* storage blocked or empty: use the default */
  }
  return { ...DEFAULT };
}
function save(s: State) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* fine: the page still works for this visit */
  }
}

let state = load();
const shown = (s: State) => (s.unit === 'kg' ? Math.round(s.kg * 10) / 10 : Math.round(s.kg * LB_PER_KG));
const dogLabel = (s: State) => (s.unit === 'kg' ? `${fmtAmount(s.kg)} kg` : `${shown(s)} lb (${fmtAmount(s.kg)} kg)`);

function render(fromInput = false) {
  const input = document.getElementById('dog-weight') as HTMLInputElement | null;
  if (input && !fromInput) input.value = String(shown(state));
  document.querySelectorAll<HTMLButtonElement>('[data-unit-btn]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.unitBtn === state.unit)));
  document.querySelectorAll<HTMLElement>('[data-dose]').forEach((el) => {
    el.textContent = forDog(Number(el.dataset.lo), Number(el.dataset.hi), el.dataset.unit as Unit, state.kg);
  });
  document.querySelectorAll<HTMLElement>('[data-dog-label]').forEach((el) => (el.textContent = dogLabel(state)));
}

const input = document.getElementById('dog-weight') as HTMLInputElement | null;
input?.addEventListener('input', () => {
  const v = parseFloat(input.value);
  if (!isFinite(v) || v <= 0 || v > 200) return;
  state = { ...state, kg: toKg(v, state.unit) };
  save(state);
  render(true);
});
document.querySelectorAll<HTMLButtonElement>('[data-step]').forEach((b) =>
  b.addEventListener('click', () => {
    const next = Math.max(1, Math.round(shown(state)) + Number(b.dataset.step));
    state = { ...state, kg: toKg(next, state.unit) };
    save(state);
    render();
  }),
);
document.querySelectorAll<HTMLButtonElement>('[data-unit-btn]').forEach((b) =>
  b.addEventListener('click', () => {
    state = { ...state, unit: b.dataset.unitBtn as WeightUnit };
    save(state);
    render();
  }),
);

// Filters on goal pages.
const rows = document.querySelectorAll<HTMLElement>('[data-claim-row]');
const count = document.querySelector<HTMLElement>('[data-shown-count]');
document.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((b) =>
  b.addEventListener('click', () => {
    const f = b.dataset.filter;
    document.querySelectorAll('[data-filter]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    let n = 0;
    rows.forEach((r) => {
      const show = f === 'all' || r.dataset[f as 'pet' | 'canada'] === 'true';
      r.hidden = !show;
      if (show) n++;
    });
    if (count) count.textContent = String(n);
  }),
);

render();

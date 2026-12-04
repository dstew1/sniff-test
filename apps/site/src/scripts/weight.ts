// The reader's dog weight. Stored in this browser only. Until a weight is entered, every amount on the
// site stays per kg, as the studies reported it. Nothing is ever worked out for a weight nobody typed.
import { LB_PER_KG, dogWeightText, forDog, parseWeight, perKgText, type Unit } from '@sniff/data/dose';

type WeightUnit = 'kg' | 'lb';
interface State {
  kg: number | null;
  unit: WeightUnit;
}
const KEY = 'sniff-test:dog';

function load(): State {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    const unit: WeightUnit = s?.unit === 'lb' ? 'lb' : 'kg';
    if (s && typeof s.kg === 'number' && s.kg > 0) return { kg: s.kg, unit };
    return { kg: null, unit };
  } catch {
    /* storage blocked or empty: start with no weight */
  }
  return { kg: null, unit: 'kg' };
}
function save(s: State) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* fine: the page still works for this visit */
  }
}

let state = load();
let error = '';

/** The number to show in the box for the saved weight, in the reader's unit. */
const shown = (s: State) => (s.kg === null ? '' : String(s.unit === 'kg' ? Math.round(s.kg * 10) / 10 : Math.round(s.kg * LB_PER_KG)));

const inputs = () => document.querySelectorAll<HTMLInputElement>('[data-weight-input]');

function render(typingIn?: HTMLInputElement) {
  const root = document.documentElement;
  root.toggleAttribute('data-has-weight', state.kg !== null);

  // Leave the box someone is typing in alone; keep any other box on the page in step with it.
  inputs().forEach((input) => {
    if (input !== typingIn) input.value = shown(state);
    input.setAttribute('aria-invalid', String(error !== ''));
  });
  document.querySelectorAll<HTMLButtonElement>('[data-unit-btn]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.unitBtn === state.unit)));

  document.querySelectorAll<HTMLElement>('[data-dose]').forEach((el) => {
    const lo = Number(el.dataset.lo);
    const hi = Number(el.dataset.hi);
    const unit = el.dataset.unit as Unit;
    el.textContent = state.kg === null ? perKgText(lo, hi, unit) : forDog(lo, hi, unit, state.kg);
  });
  document.querySelectorAll<HTMLElement>('[data-dog-label]').forEach((el) => {
    if (state.kg !== null) el.textContent = dogWeightText(state.kg, state.unit);
  });
  document.querySelectorAll<HTMLElement>('[data-weight-error]').forEach((el) => {
    el.textContent = error;
    el.hidden = error === '';
  });
}

function announce() {
  const status = document.querySelector<HTMLElement>('[data-weight-status]');
  if (!status) return;
  status.textContent = state.kg === null ? 'Amounts are shown per kg of body weight.' : `Amounts are now shown for a ${dogWeightText(state.kg, state.unit)} dog.`;
}

inputs().forEach((input) =>
  input.addEventListener('input', () => {
    const r = parseWeight(input.value, state.unit);
    if (r.ok) {
      state = { ...state, kg: r.kg };
      error = '';
      save(state);
    } else {
      // Never leave amounts for an old weight on screen beside a box that now says something else.
      state = { ...state, kg: null };
      error = r.reason === 'empty' ? '' : r.message;
      if (r.reason === 'empty') save(state);
    }
    render(input);
    announce();
  }),
);

document.querySelectorAll<HTMLButtonElement>('[data-unit-btn]').forEach((b) =>
  b.addEventListener('click', () => {
    state = { ...state, unit: b.dataset.unitBtn as WeightUnit };
    // If the box holds something that couldn't be used, read it again in the new unit.
    if (state.kg === null) {
      const typed = [...inputs()].map((i) => i.value).find((v) => v.trim() !== '');
      if (typed !== undefined) {
        const r = parseWeight(typed, state.unit);
        if (r.ok) {
          state = { ...state, kg: r.kg };
          error = '';
        } else {
          error = r.message;
        }
      }
    }
    save(state);
    // A unit switch keeps the dog the same weight, so the box shows the converted number.
    render();
    announce();
  }),
);

document.querySelectorAll<HTMLButtonElement>('[data-weight-clear]').forEach((b) =>
  b.addEventListener('click', () => {
    state = { ...state, kg: null };
    error = '';
    save(state);
    render();
    announce();
    b.closest('[data-weight-box]')?.querySelector<HTMLInputElement>('[data-weight-input]')?.focus();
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

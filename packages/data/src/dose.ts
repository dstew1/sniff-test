// Dose maths shared by the build and the browser. No Node imports here: the weight calculator ships this file to visitors.

export const LB_PER_KG = 2.20462;

export type Unit = 'g' | 'mg' | 'ug' | 'IU' | 'CFU';

/** 1234 -> "1,234", 22.4 -> "22", 5.46 -> "5.5". For amounts given to a dog. Bacteria counts read as words: "1 billion". */
export function fmtAmount(x: number): string {
  if (x >= 1e9) return `${fmtAmount(x / 1e9)} billion`;
  if (x >= 1e6) return `${fmtAmount(x / 1e6)} million`;
  if (x >= 1000) return Math.round(x).toLocaleString('en-CA');
  if (x >= 10) return String(Math.round(x));
  return String(Math.round(x * 10) / 10);
}

/** Per-kg doses as the studies reported them: 94.5 stays 94.5, 0.25 stays 0.25. Bacteria counts read as words. */
export function fmtPerKg(x: number): string {
  if (x >= 1e6) return fmtAmount(x);
  return String(Math.round(x * 100) / 100);
}

export function rangeText(lo: number, hi: number, unit: string, fmt: (x: number) => string): string {
  const a = fmt(lo);
  const b = fmt(hi);
  return a === b ? `${a} ${unit}` : `${a} to ${b} ${unit}`;
}

/** Turns a per-kg range into what that means for one dog. */
export function forDog(loPerKg: number, hiPerKg: number, unit: Unit, kg: number): string {
  return rangeText(loPerKg * kg, hiPerKg * kg, unitLabel(unit), fmtAmount);
}

/** "µg" for ug. IU (vitamin E) and CFU (bacteria counted) print as they are. */
export function unitLabel(unit: Unit): string {
  return unit === 'ug' ? 'µg' : unit;
}

export function toKg(value: number, unit: 'kg' | 'lb'): number {
  return unit === 'kg' ? value : value / LB_PER_KG;
}

/** "1 g per kg", "70 to 94.5 mg per kg". What the study dogs got, before any dog's weight comes into it. */
export function perKgText(loPerKg: number, hiPerKg: number, unit: Unit): string {
  return `${rangeText(loPerKg, hiPerKg, unitLabel(unit), fmtPerKg)} per kg`;
}

/** "10 mg per dog", "1 to 10 mg per dog". An amount every study dog got, whatever its size. */
export function perDogText(lo: number, hi: number, unit: Unit): string {
  return `${rangeText(lo, hi, unitLabel(unit), fmtAmount)} per dog`;
}

/**
 * The text an amount shows. Per-kg amounts are worked out for the reader's dog once a weight is
 * typed. Per-dog amounts never are: the studies gave every dog the same, so scaling would invent a dose.
 */
export function doseText(per: 'kg' | 'dog', lo: number, hi: number, unit: Unit, kg: number | null): string {
  if (per === 'dog') return perDogText(lo, hi, unit);
  return kg === null ? perKgText(lo, hi, unit) : forDog(lo, hi, unit, kg);
}

/** Weights the site will work with. Outside this range the input is almost certainly a typo. */
export const WEIGHT_LIMITS = { kg: { min: 1, max: 120 }, lb: { min: 2, max: 265 } } as const;

export type WeightResult = { ok: true; kg: number } | { ok: false; reason: 'empty' | 'not-a-number' | 'too-low' | 'too-high'; message: string };

/**
 * Reads what someone typed into the weight box. Never guesses: anything it can't use comes back
 * with a message to show, so the page can say so instead of quietly keeping the old weight.
 */
export function parseWeight(raw: string, unit: 'kg' | 'lb'): WeightResult {
  const text = raw.trim().replace(',', '.');
  const { min, max } = WEIGHT_LIMITS[unit];
  const range = `Enter a weight from ${min} to ${max} ${unit}.`;
  if (text === '') return { ok: false, reason: 'empty', message: range };
  if (!/^\d+(\.\d+)?$/.test(text)) return { ok: false, reason: 'not-a-number', message: range };
  const value = Number(text);
  if (value < min) return { ok: false, reason: 'too-low', message: range };
  if (value > max) return { ok: false, reason: 'too-high', message: range };
  return { ok: true, kg: toKg(value, unit) };
}

/** "30 kg" or "66 lb (30 kg)": how a saved weight is written back to the reader. */
export function dogWeightText(kg: number, unit: 'kg' | 'lb'): string {
  return unit === 'kg' ? `${fmtAmount(kg)} kg` : `${Math.round(kg * LB_PER_KG)} lb (${fmtAmount(kg)} kg)`;
}

// Dose maths shared by the build and the browser. No Node imports here: the weight calculator ships this file to visitors.

export const LB_PER_KG = 2.20462;

export type Unit = 'g' | 'mg' | 'ug';

/** 1234 -> "1,234", 22.4 -> "22", 5.46 -> "5.5". For amounts given to a dog. */
export function fmtAmount(x: number): string {
  if (x >= 1000) return Math.round(x).toLocaleString('en-CA');
  if (x >= 10) return String(Math.round(x));
  return String(Math.round(x * 10) / 10);
}

/** Per-kg doses as the studies reported them: 94.5 stays 94.5, 0.25 stays 0.25. */
export function fmtPerKg(x: number): string {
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

export function unitLabel(unit: Unit): string {
  return unit === 'ug' ? 'µg' : unit;
}

export function toKg(value: number, unit: 'kg' | 'lb'): number {
  return unit === 'kg' ? value : value / LB_PER_KG;
}

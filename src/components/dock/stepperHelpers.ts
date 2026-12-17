/**
 * Pure numeric clamping, precision rounding, and stepping helpers for `StepperControl`.
 */

export function clampStepperValue(
  value: number,
  min: number,
  max: number,
  precision = 2
): number {
  const safeMin = Number.isFinite(min) ? min : 0;
  const safeMax = Number.isFinite(max) ? Math.max(safeMin, max) : safeMin;
  const raw = Number.isFinite(value) ? value : safeMin;
  const clamped = Math.min(safeMax, Math.max(safeMin, raw));
  const factor = Math.pow(10, Math.max(0, Math.min(6, Math.round(precision))));
  const rounded = Math.round(clamped * factor) / factor;
  return Math.min(safeMax, Math.max(safeMin, rounded));
}

export function stepStepperValue(
  current: number,
  delta: number,
  min: number,
  max: number,
  precision = 2
): number {
  const base = Number.isFinite(current) ? current : min;
  const inc = Number.isFinite(delta) ? delta : 0;
  return clampStepperValue(base + inc, min, max, precision);
}

export function computeSliderPct(value: number, min: number, max: number): number {
  const safeMin = Number.isFinite(min) ? min : 0;
  const safeMax = Number.isFinite(max) ? max : safeMin + 1;
  const span = Math.max(1e-9, safeMax - safeMin);
  const safeVal = Number.isFinite(value) ? value : safeMin;
  return Math.max(0, Math.min(100, ((safeVal - safeMin) / span) * 100));
}

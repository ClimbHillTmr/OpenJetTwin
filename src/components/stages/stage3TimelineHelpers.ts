/**
 * Pure logarithmic timeline scrubber (0 .. 600,000 ms) and 2R-vs-pitch diagnostics
 * for Stage 3 (Spreading, Coalescence & Orchard Thin-Film Leveling).
 */

export const LEVELING_MAX_MS = 600_000;
export const LEVELING_LOG_SLIDER_MAX = 1000;
export const LEVELING_MILESTONES_MS = [0, 10, 100, 1000, 10000, 100000, 600000] as const;

const LOG_KNEE_MS = 5;

export function tMsToLogSliderPos(tMs: number, maxMs = LEVELING_MAX_MS): number {
  const safeMax = Number.isFinite(maxMs) && maxMs > 1 ? maxMs : LEVELING_MAX_MS;
  if (!Number.isFinite(tMs)) {
    return tMs === Infinity ? LEVELING_LOG_SLIDER_MAX : 0;
  }
  const clamped = Math.max(0, Math.min(safeMax, tMs));
  if (clamped <= 0) return 0;
  const denom = Math.log10(1 + safeMax / LOG_KNEE_MS);
  const frac = Math.log10(1 + clamped / LOG_KNEE_MS) / Math.max(1e-9, denom);
  return Math.max(0, Math.min(LEVELING_LOG_SLIDER_MAX, frac * LEVELING_LOG_SLIDER_MAX));
}

export function logSliderPosToTMs(pos: number, maxMs = LEVELING_MAX_MS): number {
  const safeMax = Number.isFinite(maxMs) && maxMs > 1 ? maxMs : LEVELING_MAX_MS;
  if (!Number.isFinite(pos) || pos <= 0) return 0;
  const clampedPos = Math.min(LEVELING_LOG_SLIDER_MAX, Math.max(0, pos));
  if (clampedPos >= LEVELING_LOG_SLIDER_MAX) return safeMax;
  const frac = clampedPos / LEVELING_LOG_SLIDER_MAX;
  const t = LOG_KNEE_MS * (Math.pow(1 + safeMax / LOG_KNEE_MS, frac) - 1);
  return Math.max(0, Math.min(safeMax, t));
}

export function formatLevelingTimeLabel(
  tMs: number,
  dryCured: boolean,
  zh: boolean
): string {
  if (dryCured) return zh ? '固干' : 'Dry';
  if (!Number.isFinite(tMs) || tMs <= 0) return '0 ms';
  if (tMs < 1000) return `${Math.round(tMs)} ms`;
  if (tMs < 10000) return `${(tMs / 1000).toFixed(2)} s`;
  if (tMs < 100000) return `${(tMs / 1000).toFixed(1)} s`;
  return `${Math.round(tMs / 1000)} s`;
}

export function formatOrchardTauCompact(tauMs: number): string {
  if (!Number.isFinite(tauMs) || tauMs <= 0) return '—';
  if (tauMs >= 100000) return `${(tauMs / 1000).toFixed(0)}s`;
  if (tauMs >= 1000) return `${(tauMs / 1000).toFixed(1)}s`;
  if (tauMs >= 100) return `${tauMs.toFixed(0)}ms`;
  if (tauMs >= 0.1) return `${tauMs.toFixed(1)}ms`;
  return `${Math.max(1, Math.round(tauMs * 1000))}µs`;
}

export function computeWetVsPitchSummary(
  meanWetDiameterUm: number,
  meanPitchUm: number
): { ratio: number; isUnderCoalesced: boolean } {
  const safeD = Number.isFinite(meanWetDiameterUm) && meanWetDiameterUm > 0 ? meanWetDiameterUm : 0;
  const safeA = Number.isFinite(meanPitchUm) && meanPitchUm > 1e-3 ? meanPitchUm : 1;
  const ratio = safeD / safeA;
  return {
    ratio,
    isUnderCoalesced: safeD < safeA,
  };
}

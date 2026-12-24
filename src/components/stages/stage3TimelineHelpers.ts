/**
 * Pure logarithmic timeline scrubber (0 .. 600,000 ms, sub-microsecond knee)
 * and anisotropic 1D-bridge vs 2D-closure coalescence diagnostics for Stage 3.
 */

import type { FilmRegime } from '../../contracts/index.ts';

export const LEVELING_MAX_MS = 600_000;
export const LEVELING_LOG_SLIDER_MAX = 1000;
export const LEVELING_MILESTONES_MS = [0, 10, 100, 1000, 10000, 100000, 600000] as const;

// 5 µs knee gives fine slider resolution across sub-millisecond Orchard relaxation (10 µs .. 10 ms)
// while spanning smoothly out to 600 s evaporation/curing.
const LOG_KNEE_MS = 0.005;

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
  if (tMs < 0.1) return `${(tMs * 1000).toFixed(1)} µs`;
  if (tMs < 1) return `${Math.round(tMs * 1000)} µs`;
  if (tMs < 10) return `${tMs.toFixed(1)} ms`;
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

/**
 * Picks an informative default observation timestamp (~0.65 * tau) so entering Stage 3
 * immediately reveals active liquid-bridge coalescence & capillary ripple decay rather
 * than skipping straight to a fully flattened late-time state when tau is tens of microseconds.
 */
export function computeInitialDisplayTimeMs(
  characteristicTauMs: number,
  filmRegime: FilmRegime
): number {
  if (
    filmRegime === 'empty' ||
    filmRegime === 'isolated_pinned_caps' ||
    !Number.isFinite(characteristicTauMs) ||
    characteristicTauMs <= 0
  ) {
    return 0;
  }
  return Math.max(0.006, Math.min(250, characteristicTauMs * 0.65));
}

export type CoalescenceTopologyKind =
  | 'empty'
  | 'isolated_caps'
  | 'anisotropic_stripes'
  | 'pinhole_film'
  | 'full_2d_film';

export interface AnisotropicCoalescenceDiagnostic {
  kind: CoalescenceTopologyKind;
  /** Nearest-neighbor 1D touching / neck-bridge pitch a_min [µm] */
  bridgePitchUm: number;
  /** Cross-swath / column lateral spacing a_x [µm] */
  lateralPitchUm: number;
  /** Theoretical 2R threshold required to close interstitial 2D pores without pinholes [µm] */
  closure2dDiameterUm: number;
  /** Ratio 2R / a_min */
  bridgeRatio: number;
  /** Ratio 2R / (2R_closure_2D) (>= 1.0 indicates theoretical 2D pore closure) */
  closure2dRatio: number;
  tone: 'sage' | 'accent' | 'sand' | 'alert';
  shortLabelZh: string;
  shortLabelEn: string;
  detailZh: string;
  detailEn: string;
}

/**
 * Resolves the anisotropic coalescence paradox where 2R >= a_y (coalescing along rows/scan)
 * while 2R < a_x or 2R < 2R_pore (leaving dry trenches or interstitial pinholes).
 */
export function computeAnisotropicCoalescenceDiagnostic(params: {
  meanWetDiameterUm: number;
  meanPitchUm: number;
  colSpacingUm: number;
  latticeMode: 'rect' | 'hex';
  wettedCoveragePct: number;
  coalescenceConnectivityPct: number;
  filmRegime: FilmRegime;
}): AnisotropicCoalescenceDiagnostic {
  const dWet = Math.max(0, Number.isFinite(params.meanWetDiameterUm) ? params.meanWetDiameterUm : 0);
  const aMin = Math.max(1, Number.isFinite(params.meanPitchUm) && params.meanPitchUm > 0 ? params.meanPitchUm : 30);
  const aCol = Math.max(aMin, Number.isFinite(params.colSpacingUm) && params.colSpacingUm > 0 ? params.colSpacingUm : aMin);
  const cov = Number.isFinite(params.wettedCoveragePct) ? params.wettedCoveragePct : 0;
  const conn = Number.isFinite(params.coalescenceConnectivityPct) ? params.coalescenceConnectivityPct : 0;

  // Pore circumdiameter for 2D pinhole-free closure:
  // - Rect lattice (a_x, a_y): diagonal pore distance => 2R >= sqrt(a_x^2 + a_y^2) (1.414*a for square)
  // - Staggered Hex lattice: triangular pore circumdiameter => 2R >= 1.155*a (or a_x + a_y^2/(4*a_x))
  const closure2dDiameterUm =
    params.latticeMode === 'hex'
      ? Math.max((2 / Math.sqrt(3)) * aMin, aCol + (aMin * aMin) / Math.max(4, 4 * aCol))
      : Math.hypot(aCol, aMin);

  const bridgeRatio = dWet / aMin;
  const closure2dRatio = dWet / Math.max(1, closure2dDiameterUm);

  if (params.filmRegime === 'empty' || dWet <= 0.1) {
    return {
      kind: 'empty',
      bridgePitchUm: aMin,
      lateralPitchUm: aCol,
      closure2dDiameterUm,
      bridgeRatio: 0,
      closure2dRatio: 0,
      tone: 'alert',
      shortLabelZh: '视场无沉积液滴',
      shortLabelEn: 'Empty ROI',
      detailZh: '当前微区视场内无着陆液滴，请检查上游驱动电压或负压约束。',
      detailEn: 'No droplets landed in active ROI; check upstream drive voltage or meniscus pressure.',
    };
  }

  if (params.filmRegime === 'isolated_pinned_caps' || conn < 5 || dWet < aMin * 0.96) {
    return {
      kind: 'isolated_caps',
      bridgePitchUm: aMin,
      lateralPitchUm: aCol,
      closure2dDiameterUm,
      bridgeRatio,
      closure2dRatio,
      tone: 'sand',
      shortLabelZh: '孤立球冠 · 未搭桥',
      shortLabelEn: 'Isolated caps (unbridged)',
      detailZh: `湿斑 2R=${dWet.toFixed(0)} µm 小于最近邻点距 a=${aMin.toFixed(0)} µm，液滴各自钉扎无并合流平。`,
      detailEn: `2R=${dWet.toFixed(0)} µm < nearest pitch a=${aMin.toFixed(0)} µm; drops remain isolated sessile caps.`,
    };
  }

  if (cov < 86 || dWet < aCol * 0.96) {
    return {
      kind: 'anisotropic_stripes',
      bridgePitchUm: aMin,
      lateralPitchUm: aCol,
      closure2dDiameterUm,
      bridgeRatio,
      closure2dRatio,
      tone: 'sand',
      shortLabelZh: '单向条带并合 · 留有干沟',
      shortLabelEn: '1D stripe coalescence (dry trenches)',
      detailZh: `纵向已搭桥 (2R=${dWet.toFixed(0)}≥${aMin.toFixed(0)} µm)，但跨行距 ${aCol.toFixed(0)} µm 偏大，覆盖率仅 ${cov.toFixed(0)}%。`,
      detailEn: `Bridged along scan (2R=${dWet.toFixed(0)}≥${aMin.toFixed(0)} µm), but ${aCol.toFixed(0)} µm swath gap leaves ${(100 - cov).toFixed(0)}% dry trenches.`,
    };
  }

  if (cov < 97.5) {
    return {
      kind: 'pinhole_film',
      bridgePitchUm: aMin,
      lateralPitchUm: aCol,
      closure2dDiameterUm,
      bridgeRatio,
      closure2dRatio,
      tone: 'accent',
      shortLabelZh: '二维连通膜 · 残余微孔',
      shortLabelEn: '2D connected film (micro-pinholes)',
      detailZh: `双向液桥已连通（覆盖率 ${cov.toFixed(0)}%），晶格对角孔隙需 2R≥${closure2dDiameterUm.toFixed(0)} µm 完全闭合。`,
      detailEn: `2D film connected (${cov.toFixed(0)}% coverage); full pore closure requires 2R≥${closure2dDiameterUm.toFixed(0)} µm.`,
    };
  }

  return {
    kind: 'full_2d_film',
    bridgePitchUm: aMin,
    lateralPitchUm: aCol,
    closure2dDiameterUm,
    bridgeRatio,
    closure2dRatio,
    tone: 'sage',
    shortLabelZh: '全域二维致密连续膜',
    shortLabelEn: 'Pinhole-free 2D continuous film',
    detailZh: `湿斑 2R=${dWet.toFixed(0)} µm 超过二维闭孔阈值 ${closure2dDiameterUm.toFixed(0)} µm，覆盖率 ${cov.toFixed(0)}% 无针孔流平。`,
    detailEn: `2R=${dWet.toFixed(0)} µm exceeds 2D pore-closure threshold ${closure2dDiameterUm.toFixed(0)} µm (${cov.toFixed(0)}% coverage).`,
  };
}

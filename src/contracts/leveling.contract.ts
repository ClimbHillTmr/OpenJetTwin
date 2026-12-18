/**
 * Domain Contract 06B: 2D Thin-Film Impact Spreading & Coalescence-Gated
 * Reflective Spectral Orchard Capillary Leveling Engine.
 */

export type FilmRegime =
  | 'empty'
  | 'isolated_pinned_caps'
  | 'partial_coalescence'
  | 'continuous_film';

export type LevelingPatchSizeMm = 0.5 | 0.8 | 1.6;

export interface ImpactSpreadingCurvePoint {
  tMs: number;
  radiusUm: number;
  heightUm: number;
}

export interface ImpactSpreadingDiagnostic {
  weImp: number;
  reImp: number;
  kSplash: number;
  isImpactSplash: boolean;
  betaMax: number;
  rMaxUm: number;
  rEqUm: number;
  tauImpactMs: number;
  tauSpreadMs: number;
  curve: ImpactSpreadingCurvePoint[];
}

export type LevelingDepositionMode = 'simultaneous' | 'sequential';

export type LevelingViscosityModel = 'exponential' | 'krieger_dougherty';

export interface PassLevelingStepSummary {
  passIndex: number;
  dropCount: number;
  wetPvBeforeNm: number;
  wetPvAfterNm: number;
  effectiveViscosityMpaS: number;
  solidsFraction: number;
}

export interface LevelingSpectralField {
  gridN: number;
  patchSizeMm: LevelingPatchSizeMm;
  dxUm: number;
  h0Nm: Float32Array;
  /** 0 = dry substrate, 1 = isolated pinned cap (no leveling), 2 = coalesced cluster */
  clusterMask: Uint8Array;
  /** 0 = dry, 1..K = connected component / droplet-cluster ID */
  clusterIds: Int32Array;
  coalescedClusterCount: number;
  filmRegime: FilmRegime;
  hRefNm: number;
  gammaMnM: number;
  muMpaS: number;
  pinningHalfLifeMs: number;
  nonVolatileSolidsRatio: number;
  finalEvapLossRatio: number;
  characteristicLevelingTimeMs: number;
  coalescenceConnectivityPct: number;
  wettedCoveragePct: number;
  /** Inherited/measured nearest-neighbor center-to-center droplet spacing in ROI [um] */
  meanPitchUm: number;
  /** Mean wet droplet diameter 2 * R_wet in ROI [um] for immediate 2R vs a comparison */
  meanWetDiameterUm: number;
  /** Single inter-pass traversal + turnaround delay [ms] */
  interPassDelayMs: number;
  /** Fraction [0 .. 1] of earlier-pass drops pinned before subsequent passes arrive */
  interPassPinningLockRatio: number;
  initialPvNm: number;
  depositedVolumeUm3: number;
  /** Precomputed 2D DCT-II cosine spectrum of excess height field d0 = h0 - h_cluster_mean [nm] */
  spectrumRe: Float64Array;
  /** Precomputed biharmonic eigenvalue (kx^2 + ky^2)^2 [m^-4] for each spectral mode */
  k4Grid: Float64Array;
  /** Per-cluster mean wet height [nm] indexed by clusterId (1..clusterCount) */
  clusterMeanNm: Float64Array;
  /** Per-cluster conserved target height sum [nm] indexed by clusterId */
  clusterTargetSumNm: Float64Array;
  /** Per-cluster coalescence flag (1 = multi-drop coalesced, 0 = isolated cap) */
  clusterIsCoalesced: Uint8Array;
  clusterCount: number;
  /** Deposition coupling mode: simultaneous (default) vs sequential per-pass stepping */
  passDepositionMode?: LevelingDepositionMode;
  /** Evaporative viscosity law: exponential pinning vs Krieger-Dougherty concentration growth */
  viscosityModel?: LevelingViscosityModel;
  /** Effective dynamic viscosity after inter-pass evaporation [mPa·s] */
  effectiveViscosityMpaS?: number;
  /** Per-pass sequential deposition & inter-pass leveling telemetry */
  passEvolutionSummary?: PassLevelingStepSummary[];
}

export interface EvaluateLevelingOptions {
  coffeeRingEnabled?: boolean;
  dryCured?: boolean;
}

export interface LevelingFrameResult {
  tMs: number;
  isDryCured: boolean;
  coffeeRingEnabled: boolean;
  filmRegime: FilmRegime;
  wetHeightNm: Float32Array;
  dryHeightNm: Float32Array;
  /** Mean wet thickness averaged over wetted pixels (clusterMask > 0) [nm] */
  meanWetThicknessNm: number;
  /** Mean dry thickness averaged over wetted pixels (clusterMask > 0) [nm] */
  meanDryThicknessNm: number;
  /** Areal-equivalent mean wet thickness averaged over full ROI area (wetVolume / A_ROI) [nm] */
  arealMeanWetThicknessNm: number;
  /** Areal-equivalent mean dry thickness averaged over full ROI area (dryVolume / A_ROI) [nm] */
  arealMeanDryThicknessNm: number;
  roughnessRaNm: number;
  peakToValleyNm: number;
  planarizationRatioPct: number;
  volumeConservationErrorPct: number;
  wettedCoveragePct: number;
  coalescenceConnectivityPct: number;
  characteristicLevelingTimeMs: number;
}

export interface CrossSectionProfile {
  axis: 'x' | 'y';
  index: number;
  coordUm: Float32Array;
  h0Nm: Float32Array;
  hWetNm: Float32Array;
  hDryNm: Float32Array;
}

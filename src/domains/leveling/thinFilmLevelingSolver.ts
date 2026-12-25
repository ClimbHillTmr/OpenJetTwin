import type {
  CrossSectionProfile,
  EvaluateLevelingOptions,
  FilmRegime,
  LandedDropletPoint,
  LevelingDepositionMode,
  LevelingFailureCause,
  LevelingFrameResult,
  LevelingPatchSizeMm,
  LevelingSpectralField,
  LevelingViscosityModel,
  PassLevelingStepSummary,
  PrintheadPreset,
  Scale1AcousticsResult,
  SubstrateFieldGeometry,
  SwathPatternSource,
  TwinControlState,
} from '../../contracts/index.ts';
import { clamp } from '../sharedPrimitives.ts';
import { dct2d, idct2d } from './fft2d.ts';
import {
  integrateKriegerMobilityMs,
  runSequentialMultiPassLeveling,
} from './viscosityAndSequential.ts';

const DEFAULT_GRID_N = 128;
const DEFAULT_PIXELS = DEFAULT_GRID_N * DEFAULT_GRID_N;

export interface LevelingBuildContext {
  passCount?: number;
  interPassDelayMs?: number;
  nominalDropSpacingUm?: number;
  meanWetDiameterUm?: number;
  patternSource?: SwathPatternSource;
  latticeMode?: 'rect' | 'hex';
}

// Pre-allocated scratch buffers for N=128 zero-allocation scrubbing & spectral build
const SCRATCH_SPEC = new Float64Array(DEFAULT_PIXELS);
const SCRATCH_FIELD = new Float64Array(DEFAULT_PIXELS);
const SCRATCH_GRAD = new Float32Array(DEFAULT_PIXELS);
const SCRATCH_D0 = new Float64Array(DEFAULT_PIXELS);
const SCRATCH_ST_ROW = new Int32Array(DEFAULT_PIXELS);
const SCRATCH_ST_COL = new Int32Array(DEFAULT_PIXELS);
const SCRATCH_ST_WEIGHT = new Float64Array(DEFAULT_PIXELS);
const SCRATCH_OWNER = new Int32Array(DEFAULT_PIXELS);
const K4_GRID_CACHE = new Map<string, Float64Array>();

const GRID_HASH_SLOTS = 2048;
const GRID_HASH_MASK = GRID_HASH_SLOTS - 1;
const SCRATCH_HASH_HEAD = new Int32Array(GRID_HASH_SLOTS);
let scratchDx2Row = new Float64Array(512);

interface RoiSoaWorkspace {
  cap: number;
  cxUm: Float64Array;
  cyUm: Float64Array;
  rWetUm: Float64Array;
  volUm3: Float64Array;
  isSat: Uint8Array;
  passIdx: Int32Array;
  parent: Int32Array;
  size: Int32Array;
  rootToCid: Int32Array;
  srcIndices: Int32Array;
  dotCellKey: Int32Array;
  hashNext: Int32Array;
}

function allocRoiWorkspace(cap: number): RoiSoaWorkspace {
  return {
    cap,
    cxUm: new Float64Array(cap),
    cyUm: new Float64Array(cap),
    rWetUm: new Float64Array(cap),
    volUm3: new Float64Array(cap),
    isSat: new Uint8Array(cap),
    passIdx: new Int32Array(cap),
    parent: new Int32Array(cap),
    size: new Int32Array(cap),
    rootToCid: new Int32Array(cap),
    srcIndices: new Int32Array(cap),
    dotCellKey: new Int32Array(cap),
    hashNext: new Int32Array(cap),
  };
}

let roiWs: RoiSoaWorkspace = allocRoiWorkspace(4096);

function growRoiWorkspace(oldWs: RoiSoaWorkspace, minCap: number): RoiSoaWorkspace {
  let nextCap = oldWs.cap * 2;
  while (nextCap < minCap) nextCap *= 2;
  const nextWs = allocRoiWorkspace(nextCap);
  nextWs.cxUm.set(oldWs.cxUm);
  nextWs.cyUm.set(oldWs.cyUm);
  nextWs.rWetUm.set(oldWs.rWetUm);
  nextWs.volUm3.set(oldWs.volUm3);
  nextWs.isSat.set(oldWs.isSat);
  nextWs.passIdx.set(oldWs.passIdx);
  roiWs = nextWs;
  return nextWs;
}

function countDistinctPassesFast(dots: readonly LandedDropletPoint[]): number {
  const len = dots.length;
  if (len === 0) return 1;
  let prevPass = -999999;
  let lowMask = 0;
  let highSet: Set<number> | null = null;
  for (let i = 0; i < len; i += 1) {
    const p = dots[i].passIndex;
    if (p === prevPass) continue;
    prevPass = p;
    if (p >= 0 && p < 31) {
      lowMask |= 1 << p;
    } else {
      if (!highSet) highSet = new Set<number>();
      highSet.add(p);
    }
  }
  let count = highSet ? highSet.size : 0;
  let m = lowMask;
  while (m !== 0) {
    m &= m - 1;
    count += 1;
  }
  return count > 0 ? count : 1;
}

function getOrBuildK4Grid(gridN: number, patchSizeMm: LevelingPatchSizeMm): Float64Array {
  const key = `${gridN}:${patchSizeMm}`;
  const cached = K4_GRID_CACHE.get(key);
  if (cached) return cached;
  const totalPixels = gridN * gridN;
  const k4Grid = new Float64Array(totalPixels);
  const patchLenM = patchSizeMm * 1e-3;
  const kxSq = new Float64Array(gridN);
  for (let k = 0; k < gridN; k += 1) {
    const kn = (Math.PI * k) / patchLenM;
    kxSq[k] = kn * kn;
  }
  for (let ky = 0; ky < gridN; ky += 1) {
    const ky2 = kxSq[ky];
    const rowOff = ky * gridN;
    for (let kx = 0; kx < gridN; kx += 1) {
      const k2 = kxSq[kx] + ky2;
      k4Grid[rowOff + kx] = k2 * k2;
    }
  }
  K4_GRID_CACHE.set(key, k4Grid);
  return k4Grid;
}

function getScratchBufferPair(nPixels: number): {
  spec: Float64Array;
  field: Float64Array;
  grad: Float32Array;
} {
  if (nPixels === DEFAULT_PIXELS) {
    return { spec: SCRATCH_SPEC, field: SCRATCH_FIELD, grad: SCRATCH_GRAD };
  }
  return {
    spec: new Float64Array(nPixels),
    field: new Float64Array(nPixels),
    grad: new Float32Array(nPixels),
  };
}

function solveHalfTangent(volumeUm3: number, radiusUm: number): number {
  if (volumeUm3 <= 1e-6 || radiusUm <= 1e-4) return 0;
  const target = (6 * volumeUm3) / (Math.PI * radiusUm * radiusUm * radiusUm);
  let u = target < 0.5 ? target / 3 : Math.cbrt(target);
  for (let iter = 0; iter < 4; iter += 1) {
    const f = u * (3 + u * u) - target;
    const df = 3 + 3 * u * u;
    u = Math.max(1e-7, u - f / df);
  }
  return u;
}

function findRoot(parent: Int32Array, x: number): number {
  let root = x;
  while (parent[root] !== root) {
    root = parent[root];
  }
  let curr = x;
  while (curr !== root) {
    const next = parent[curr];
    parent[curr] = root;
    curr = next;
  }
  return root;
}

function unionRoots(
  parent: Int32Array,
  size: Int32Array,
  a: number,
  b: number
): void {
  const ra = findRoot(parent, a);
  const rb = findRoot(parent, b);
  if (ra === rb) return;
  if (size[ra] < size[rb]) {
    parent[ra] = rb;
    size[rb] += size[ra];
  } else {
    parent[rb] = ra;
    size[ra] += size[rb];
  }
}

function computeOrchardCharacteristicMs(
  hRefNm: number,
  gammaMnM: number,
  muMpaS: number,
  nominalPitchUm: number
): number {
  if (hRefNm <= 1e-3 || nominalPitchUm <= 1e-3) return 0;
  const gammaSI = Math.max(1e-3, gammaMnM * 1e-3);
  const muSI = Math.max(1e-4, muMpaS * 1e-3);
  const hRefSI = hRefNm * 1e-9;
  const lambdaM = nominalPitchUm * 1e-6;
  const k = (2 * Math.PI) / lambdaM;
  const denom = gammaSI * hRefSI * hRefSI * hRefSI * k * k * k * k;
  if (denom <= 1e-30) return 0;
  return Math.min(1e9, ((3 * muSI) / denom) * 1000);
}

function computeEffectiveMobilityFactor(params: {
  nonVolatileSolidsRatio: number;
  passCount: number;
  interPassPinningEnabled: boolean;
  interPassPinningLockRatio: number;
  singlePassPitchUm: number;
  meanWetDiameterUm: number;
  interPassDelayMs: number;
  pinningHalfLifeMs: number;
  passDepositionMode?: LevelingDepositionMode;
}): {
  mobilityFactor: number;
  isSinglePassIsolatedWetOnPinned: boolean;
} {
  // In sequential mode, inter-pass drying & viscosity evolution are stepped explicitly per pass
  if (params.passDepositionMode === 'sequential') {
    return { mobilityFactor: 1.0, isSinglePassIsolatedWetOnPinned: false };
  }

  const baseMobility = clamp(
    1 - 0.85 * (params.interPassPinningLockRatio ?? 0),
    0.05,
    1.0
  );
  const isSinglePassIsolatedWetOnPinned =
    params.nonVolatileSolidsRatio < 0.9999 &&
    params.passCount > 1 &&
    params.interPassPinningEnabled &&
    params.meanWetDiameterUm > 0 &&
    params.singlePassPitchUm > params.meanWetDiameterUm &&
    params.interPassDelayMs > params.pinningHalfLifeMs * 2;

  if (!isSinglePassIsolatedWetOnPinned) {
    return { mobilityFactor: baseMobility, isSinglePassIsolatedWetOnPinned: false };
  }

  const delaySeverity = clamp(
    (params.interPassDelayMs - 2 * params.pinningHalfLifeMs) /
      Math.max(10, 4 * params.pinningHalfLifeMs),
    0,
    1
  );
  return {
    mobilityFactor: clamp(baseMobility * (1 - 0.75 * delaySeverity), 0.05, 1.0),
    isSinglePassIsolatedWetOnPinned: true,
  };
}

function computeLevelingDiagnosticMetrics(params: {
  filmRegime: FilmRegime;
  nonVolatileSolidsRatio: number;
  pinningHalfLifeMs: number;
  characteristicLevelingTimeMs: number;
  meanPitchUm: number;
  singlePassPitchUm: number;
  meanWetDiameterUm: number;
  passCount: number;
  interPassDelayMs: number;
  interPassPinningEnabled: boolean;
  interPassPinningLockRatio: number;
  vaporShieldingGain: number;
  activeConcurrencyRatio: number;
}): {
  pinningToOrchardRatio: number;
  levelingFailureCauses: LevelingFailureCause[];
} {
  const {
    filmRegime,
    nonVolatileSolidsRatio,
    pinningHalfLifeMs,
    characteristicLevelingTimeMs,
    meanPitchUm,
    singlePassPitchUm,
    meanWetDiameterUm,
    passCount,
    interPassDelayMs,
    interPassPinningEnabled,
    interPassPinningLockRatio,
    vaporShieldingGain,
    activeConcurrencyRatio,
  } = params;

  const pinningToOrchardRatio =
    nonVolatileSolidsRatio >= 0.9999
      ? Infinity
      : filmRegime === 'empty' || characteristicLevelingTimeMs <= 0
        ? 0
        : pinningHalfLifeMs / Math.max(1e-3, characteristicLevelingTimeMs);

  const causes: LevelingFailureCause[] = [];
  if (filmRegime === 'empty') {
    return { pinningToOrchardRatio, levelingFailureCauses: causes };
  }

  const isGeometricIsolated =
    filmRegime === 'isolated_pinned_caps' ||
    (meanWetDiameterUm > 0 && meanWetDiameterUm < meanPitchUm);
  if (isGeometricIsolated) {
    causes.push('GEOMETRIC_ISOLATED');
  }

  if (nonVolatileSolidsRatio < 0.9999) {
    if (
      passCount > 1 &&
      interPassPinningEnabled &&
      meanWetDiameterUm > 0 &&
      singlePassPitchUm > meanWetDiameterUm &&
      interPassDelayMs > pinningHalfLifeMs * 2
    ) {
      causes.push('SINGLE_PASS_ISOLATED_DRYING');
    }

    if (
      passCount > 1 &&
      interPassPinningEnabled &&
      (interPassPinningLockRatio >= 0.25 || interPassDelayMs > pinningHalfLifeMs)
    ) {
      causes.push('INTERPASS_WET_ON_PINNED');
    }

    if (pinningToOrchardRatio < 1.0) {
      causes.push('PINNING_FASTER_THAN_ORCHARD');
    }

    if (vaporShieldingGain * activeConcurrencyRatio < 0.3) {
      causes.push('LOW_VAPOR_SHIELDING');
    }
  }

  return { pinningToOrchardRatio, levelingFailureCauses: causes };
}

function buildEmptySpectralField(
  patchSizeMm: LevelingPatchSizeMm,
  gridN: number,
  gammaMnM: number,
  muMpaS: number,
  pinningHalfLifeMs: number,
  nonVolatileSolidsRatio: number,
  finalEvapLossRatio: number,
  meanPitchUm = 63.5,
  meanWetDiameterUm = 0,
  interPassDelayMs = 0,
  interPassPinningLockRatio = 0,
  singlePassPitchUm = meanPitchUm,
  passCount = 1,
  interPassPinningEnabled = true,
  vaporShieldingGain = 0.25,
  activeConcurrencyRatio = 0.4
): LevelingSpectralField {
  const totalPixels = gridN * gridN;
  const dxUm = (patchSizeMm * 1000) / gridN;
  return {
    gridN,
    patchSizeMm,
    dxUm,
    h0Nm: new Float32Array(totalPixels),
    clusterMask: new Uint8Array(totalPixels),
    clusterIds: new Int32Array(totalPixels),
    coalescedClusterCount: 0,
    filmRegime: 'empty',
    hRefNm: 0,
    gammaMnM,
    muMpaS,
    mu0MpaS: muMpaS,
    elapsedInterPassMs: 0,
    pinningHalfLifeMs,
    nonVolatileSolidsRatio,
    finalEvapLossRatio,
    characteristicLevelingTimeMs: 0,
    coalescenceConnectivityPct: 0,
    wettedCoveragePct: 0,
    meanPitchUm,
    singlePassPitchUm,
    pinningToOrchardRatio: nonVolatileSolidsRatio >= 0.9999 ? Infinity : 0,
    levelingFailureCauses: [],
    passCount,
    interPassPinningEnabled,
    vaporShieldingGain,
    activeConcurrencyRatio,
    meanWetDiameterUm,
    interPassDelayMs,
    interPassPinningLockRatio,
    initialPvNm: 0,
    depositedVolumeUm3: 0,
    spectrumRe: new Float64Array(totalPixels),
    k4Grid: new Float64Array(totalPixels),
    clusterMeanNm: new Float64Array(1),
    clusterTargetSumNm: new Float64Array(1),
    clusterIsCoalesced: new Uint8Array(1),
    clusterCount: 0,
  };
}

function finalizeSpectralFieldFromClusters(params: {
  gridN: number;
  patchSizeMm: LevelingPatchSizeMm;
  dxUm: number;
  h0Nm: Float32Array;
  clusterIds: Int32Array;
  clusterIsCoalesced: Uint8Array;
  clusterCount: number;
  coalescedClusterCount: number;
  coalescenceConnectivityPct: number;
  gammaMnM: number;
  muMpaS: number;
  mu0MpaS?: number;
  elapsedInterPassMs?: number;
  pinningHalfLifeMs: number;
  nonVolatileSolidsRatio: number;
  finalEvapLossRatio: number;
  nominalPitchUm: number;
  meanPitchUm: number;
  singlePassPitchUm: number;
  meanWetDiameterUm: number;
  interPassDelayMs: number;
  interPassPinningLockRatio: number;
  passCount: number;
  interPassPinningEnabled: boolean;
  vaporShieldingGain: number;
  activeConcurrencyRatio: number;
  passDepositionMode?: LevelingDepositionMode;
  viscosityModel?: LevelingViscosityModel;
  effectiveViscosityMpaS?: number;
  passEvolutionSummary?: PassLevelingStepSummary[];
}): LevelingSpectralField {
  const {
    gridN,
    patchSizeMm,
    dxUm,
    h0Nm,
    clusterIds,
    clusterIsCoalesced,
    clusterCount,
    coalescedClusterCount,
    coalescenceConnectivityPct,
    gammaMnM,
    muMpaS,
    mu0MpaS,
    elapsedInterPassMs,
    pinningHalfLifeMs,
    nonVolatileSolidsRatio,
    finalEvapLossRatio,
    nominalPitchUm,
    meanPitchUm,
    singlePassPitchUm,
    meanWetDiameterUm,
    interPassDelayMs,
    interPassPinningLockRatio,
    passCount,
    interPassPinningEnabled,
    vaporShieldingGain,
    activeConcurrencyRatio,
    passDepositionMode,
    viscosityModel,
    effectiveViscosityMpaS,
    passEvolutionSummary,
  } = params;

  const totalPixels = gridN * gridN;
  const clusterMask = new Uint8Array(totalPixels);
  const clusterCounts = new Int32Array(clusterCount + 1);
  const clusterTargetSumNm = new Float64Array(clusterCount + 1);
  const clusterMeanNm = new Float64Array(clusterCount + 1);

  let wettedPixels = 0;
  let coalescedPixels = 0;
  let totalHeightSumNm = 0;
  let coalescedHeightSumNm = 0;
  let maxIsolatedNm = 0;
  let minWettedNm = Infinity;
  let maxWettedNm = -Infinity;

  for (let i = 0; i < totalPixels; i += 1) {
    const cid = clusterIds[i];
    const h = h0Nm[i];
    if (cid <= 0 || h <= 0) {
      clusterIds[i] = 0;
      clusterMask[i] = 0;
      continue;
    }
    wettedPixels += 1;
    totalHeightSumNm += h;
    clusterCounts[cid] += 1;
    clusterTargetSumNm[cid] += h;
    if (h < minWettedNm) minWettedNm = h;
    if (h > maxWettedNm) maxWettedNm = h;

    if (clusterIsCoalesced[cid] === 1) {
      clusterMask[i] = 2;
      coalescedPixels += 1;
      coalescedHeightSumNm += h;
    } else {
      clusterMask[i] = 1;
      if (h > maxIsolatedNm) maxIsolatedNm = h;
    }
  }

  for (let cid = 1; cid <= clusterCount; cid += 1) {
    clusterMeanNm[cid] =
      clusterCounts[cid] > 0 ? clusterTargetSumNm[cid] / clusterCounts[cid] : 0;
  }

  const dxAreaUm2 = dxUm * dxUm;
  const depositedVolumeUm3 = totalHeightSumNm * 1e-3 * dxAreaUm2;
  if (wettedPixels === 0 || depositedVolumeUm3 <= 1e-6) {
    return buildEmptySpectralField(
      patchSizeMm,
      gridN,
      gammaMnM,
      muMpaS,
      pinningHalfLifeMs,
      nonVolatileSolidsRatio,
      finalEvapLossRatio,
      meanPitchUm,
      meanWetDiameterUm,
      interPassDelayMs,
      interPassPinningLockRatio,
      singlePassPitchUm,
      passCount,
      interPassPinningEnabled,
      vaporShieldingGain,
      activeConcurrencyRatio
    );
  }

  const wettedCoveragePct = (wettedPixels / totalPixels) * 100;
  const filmRegime: FilmRegime =
    coalescenceConnectivityPct < 5 || coalescedClusterCount === 0
      ? 'isolated_pinned_caps'
      : wettedCoveragePct >= 85 && coalescenceConnectivityPct >= 85
        ? 'continuous_film'
        : 'partial_coalescence';

  const hRefNm =
    coalescedPixels > 0
      ? coalescedHeightSumNm / coalescedPixels
      : totalHeightSumNm / wettedPixels;

  const initialPvNm =
    filmRegime === 'isolated_pinned_caps'
      ? maxIsolatedNm
      : maxWettedNm >= minWettedNm
        ? maxWettedNm - minWettedNm
        : 0;

  const { mobilityFactor } = computeEffectiveMobilityFactor({
    nonVolatileSolidsRatio,
    passCount,
    interPassPinningEnabled,
    interPassPinningLockRatio,
    singlePassPitchUm,
    meanWetDiameterUm,
    interPassDelayMs,
    pinningHalfLifeMs,
    passDepositionMode,
  });
  const baseCharacteristicMs = computeOrchardCharacteristicMs(
    hRefNm,
    gammaMnM,
    muMpaS,
    nominalPitchUm
  );
  const characteristicLevelingTimeMs =
    baseCharacteristicMs > 0 ? Math.min(1e9, baseCharacteristicMs / mobilityFactor) : 0;

  const { pinningToOrchardRatio, levelingFailureCauses } =
    computeLevelingDiagnosticMetrics({
      filmRegime,
      nonVolatileSolidsRatio,
      pinningHalfLifeMs,
      characteristicLevelingTimeMs,
      meanPitchUm,
      singlePassPitchUm,
      meanWetDiameterUm,
      passCount,
      interPassDelayMs,
      interPassPinningEnabled,
      interPassPinningLockRatio,
      vaporShieldingGain,
      activeConcurrencyRatio,
    });

  // Build smooth excess height field d0 = h0 - h_cluster_mean inside coalesced support, 0 outside
  const d0 = totalPixels === DEFAULT_PIXELS ? SCRATCH_D0 : new Float64Array(totalPixels);
  if (coalescedPixels > 0) {
    for (let i = 0; i < totalPixels; i += 1) {
      d0[i] = clusterMask[i] === 2 ? h0Nm[i] - clusterMeanNm[clusterIds[i]] : 0;
    }
  } else {
    d0.fill(0);
  }

  const spectrumRe = new Float64Array(totalPixels);
  if (coalescedPixels > 0) {
    dct2d(d0, spectrumRe, gridN);
  }

  const k4Grid = getOrBuildK4Grid(gridN, patchSizeMm);

  return {
    gridN,
    patchSizeMm,
    dxUm,
    h0Nm,
    clusterMask,
    clusterIds,
    coalescedClusterCount,
    filmRegime,
    hRefNm,
    gammaMnM,
    muMpaS,
    mu0MpaS: mu0MpaS ?? muMpaS,
    elapsedInterPassMs: elapsedInterPassMs ?? 0,
    pinningHalfLifeMs,
    nonVolatileSolidsRatio,
    finalEvapLossRatio,
    characteristicLevelingTimeMs,
    coalescenceConnectivityPct,
    wettedCoveragePct,
    meanPitchUm,
    singlePassPitchUm,
    pinningToOrchardRatio,
    levelingFailureCauses,
    passCount,
    interPassPinningEnabled,
    vaporShieldingGain,
    activeConcurrencyRatio,
    meanWetDiameterUm,
    interPassDelayMs,
    interPassPinningLockRatio,
    initialPvNm,
    depositedVolumeUm3,
    spectrumRe,
    k4Grid,
    clusterMeanNm,
    clusterTargetSumNm,
    clusterIsCoalesced,
    clusterCount,
    passDepositionMode,
    viscosityModel,
    effectiveViscosityMpaS: effectiveViscosityMpaS ?? muMpaS,
    passEvolutionSummary,
  };
}

/**
 * Builds a spectral Orchard field directly from a 2D height map [nm] on `[0, L]^2`
 * using the exact same reflective Neumann DCT-II & projection kernel as `buildLevelingSpectralField`.
 * Useful for analytical thin-film validation and synthetic height-field experiments.
 */
export function buildLevelingSpectralFieldFromHeightMap(
  heightMapNm: Float32Array | Float64Array,
  options: {
    patchSizeMm?: LevelingPatchSizeMm;
    gammaMnM: number;
    muMpaS: number;
    pinningHalfLifeMs?: number;
    nonVolatileSolidsRatio?: number;
    finalEvapLossRatio?: number;
    nominalPitchUm?: number;
    gridN?: number;
  }
): LevelingSpectralField {
  const gridN = options.gridN ?? DEFAULT_GRID_N;
  const totalPixels = gridN * gridN;
  if (heightMapNm.length !== totalPixels) {
    throw new RangeError(
      `Expected heightMapNm length ${totalPixels}, got ${heightMapNm.length}`
    );
  }
  const patchSizeMm = options.patchSizeMm ?? 0.8;
  const dxUm = (patchSizeMm * 1000) / gridN;
  const gammaMnM = Math.max(1.0, options.gammaMnM);
  const muMpaS = Math.max(0.1, options.muMpaS);
  const pinningHalfLifeMs = Math.max(5, options.pinningHalfLifeMs ?? 200);
  const nonVolatileSolidsRatio = clamp(options.nonVolatileSolidsRatio ?? 1.0, 0.05, 1.0);
  const finalEvapLossRatio = clamp(options.finalEvapLossRatio ?? 0, 0, 0.94);
  const nominalPitchUm = options.nominalPitchUm ?? 63.5;

  const h0Nm = new Float32Array(totalPixels);
  const clusterIds = new Int32Array(totalPixels);
  let wettedCount = 0;

  // 4-connected BFS labeling on h > 0 for general height maps
  const queue = new Int32Array(totalPixels);
  let clusterCount = 0;

  for (let i = 0; i < totalPixels; i += 1) {
    const h = heightMapNm[i];
    h0Nm[i] = Number.isFinite(h) && h > 0 ? h : 0;
  }

  for (let start = 0; start < totalPixels; start += 1) {
    if (h0Nm[start] <= 0 || clusterIds[start] !== 0) continue;
    clusterCount += 1;
    let qHead = 0;
    let qTail = 0;
    queue[qTail++] = start;
    clusterIds[start] = clusterCount;
    wettedCount += 1;

    while (qHead < qTail) {
      const idx = queue[qHead++];
      const ry = Math.floor(idx / gridN);
      const cx = idx - ry * gridN;

      if (cx > 0) {
        const nb = idx - 1;
        if (h0Nm[nb] > 0 && clusterIds[nb] === 0) {
          clusterIds[nb] = clusterCount;
          queue[qTail++] = nb;
          wettedCount += 1;
        }
      }
      if (cx + 1 < gridN) {
        const nb = idx + 1;
        if (h0Nm[nb] > 0 && clusterIds[nb] === 0) {
          clusterIds[nb] = clusterCount;
          queue[qTail++] = nb;
          wettedCount += 1;
        }
      }
      if (ry > 0) {
        const nb = idx - gridN;
        if (h0Nm[nb] > 0 && clusterIds[nb] === 0) {
          clusterIds[nb] = clusterCount;
          queue[qTail++] = nb;
          wettedCount += 1;
        }
      }
      if (ry + 1 < gridN) {
        const nb = idx + gridN;
        if (h0Nm[nb] > 0 && clusterIds[nb] === 0) {
          clusterIds[nb] = clusterCount;
          queue[qTail++] = nb;
          wettedCount += 1;
        }
      }
    }
  }

  if (wettedCount === 0) {
    return buildEmptySpectralField(
      patchSizeMm,
      gridN,
      gammaMnM,
      muMpaS,
      pinningHalfLifeMs,
      nonVolatileSolidsRatio,
      finalEvapLossRatio,
      nominalPitchUm,
      0,
      0,
      0,
      nominalPitchUm,
      1,
      true,
      0.5,
      1.0
    );
  }

  const clusterIsCoalesced = new Uint8Array(clusterCount + 1);
  for (let cid = 1; cid <= clusterCount; cid += 1) {
    clusterIsCoalesced[cid] = 1;
  }

  return finalizeSpectralFieldFromClusters({
    gridN,
    patchSizeMm,
    dxUm,
    h0Nm,
    clusterIds,
    clusterIsCoalesced,
    clusterCount,
    coalescedClusterCount: clusterCount,
    coalescenceConnectivityPct: 100,
    gammaMnM,
    muMpaS,
    mu0MpaS: muMpaS,
    elapsedInterPassMs: 0,
    pinningHalfLifeMs,
    nonVolatileSolidsRatio,
    finalEvapLossRatio,
    nominalPitchUm,
    meanPitchUm: nominalPitchUm,
    singlePassPitchUm: nominalPitchUm,
    meanWetDiameterUm: 0,
    interPassDelayMs: 0,
    interPassPinningLockRatio: 0,
    passCount: 1,
    interPassPinningEnabled: true,
    vaporShieldingGain: 0.5,
    activeConcurrencyRatio: 1.0,
  });
}

function measureRoiMeanPitchFromSrcIndices(
  ws: RoiSoaWorkspace,
  n: number,
  halfPatchUm: number,
  fallbackPitchUm: number
): number {
  const { cxUm, cyUm, srcIndices, dotCellKey, hashNext } = ws;
  if (n < 2) return fallbackPitchUm;

  const minDistSqThreshold = 4.0; // ignore coincident multi-pass stack repeats (< 2 um)
  let sumDist = 0;
  let validCount = 0;

  if (n <= 80) {
    for (let i = 0; i < n; i += 1) {
      const idxA = srcIndices[i];
      const ax = cxUm[idxA];
      const ay = cyUm[idxA];
      let bestSq = Infinity;
      for (let j = 0; j < n; j += 1) {
        if (i === j) continue;
        const idxB = srcIndices[j];
        const dx = ax - cxUm[idxB];
        const dy = ay - cyUm[idxB];
        const d2 = dx * dx + dy * dy;
        if (d2 > minDistSqThreshold && d2 < bestSq) bestSq = d2;
      }
      if (Number.isFinite(bestSq)) {
        sumDist += Math.sqrt(bestSq);
        validCount += 1;
      }
    }
    return validCount >= 2 ? sumDist / validCount : fallbackPitchUm;
  }

  const patchSpanUm = 2 * halfPatchUm;
  const invCell = 1 / clamp((patchSpanUm / Math.sqrt(n)) * 1.8, 35, 180);
  const hashOff = 2048;
  SCRATCH_HASH_HEAD.fill(-1);

  for (let i = 0; i < n; i += 1) {
    const idx = srcIndices[i];
    const gx = Math.floor((cxUm[idx] + halfPatchUm) * invCell) + hashOff;
    const gy = Math.floor((cyUm[idx] + halfPatchUm) * invCell) + hashOff;
    const key = gx * 8192 + gy;
    const slot = (Math.imul(gx, 73856093) ^ Math.imul(gy, 19349663)) & GRID_HASH_MASK;
    dotCellKey[idx] = key;
    hashNext[idx] = SCRATCH_HASH_HEAD[slot];
    SCRATCH_HASH_HEAD[slot] = idx;
  }

  for (let i = 0; i < n; i += 1) {
    const idxA = srcIndices[i];
    const ax = cxUm[idxA];
    const ay = cyUm[idxA];
    const gx = Math.floor((ax + halfPatchUm) * invCell) + hashOff;
    const gy = Math.floor((ay + halfPatchUm) * invCell) + hashOff;
    let bestSq = Infinity;
    for (let dx = -1; dx <= 1; dx += 1) {
      const ngx = gx + dx;
      const gxHash = Math.imul(ngx, 73856093);
      const keyBase = ngx * 8192;
      for (let dy = -1; dy <= 1; dy += 1) {
        const ngy = gy + dy;
        const targetKey = keyBase + ngy;
        const slot = (gxHash ^ Math.imul(ngy, 19349663)) & GRID_HASH_MASK;
        for (let idxB = SCRATCH_HASH_HEAD[slot]; idxB !== -1; idxB = hashNext[idxB]) {
          if (idxB === idxA || dotCellKey[idxB] !== targetKey) continue;
          const ddx = ax - cxUm[idxB];
          const ddy = ay - cyUm[idxB];
          const d2 = ddx * ddx + ddy * ddy;
          if (d2 > minDistSqThreshold && d2 < bestSq) bestSq = d2;
        }
      }
    }
    if (Number.isFinite(bestSq)) {
      sumDist += Math.sqrt(bestSq);
      validCount += 1;
    }
  }
  return validCount >= 2 ? sumDist / validCount : fallbackPitchUm;
}

function measureRoiMeanPitchUmSoa(
  ws: RoiSoaWorkspace,
  m: number,
  mainCount: number,
  halfPatchUm: number,
  fallbackPitchUm: number
): number {
  const { isSat, srcIndices } = ws;
  let n = 0;
  if (mainCount >= 2) {
    for (let i = 0; i < m; i += 1) {
      if (isSat[i] === 0) srcIndices[n++] = i;
    }
  } else {
    for (let i = 0; i < m; i += 1) {
      srcIndices[n++] = i;
    }
  }
  return measureRoiMeanPitchFromSrcIndices(ws, n, halfPatchUm, fallbackPitchUm);
}

/**
 * Deposits landed droplets onto a centered `128 x 128` micro-inspection patch using exact
 * volume-conserving spherical-cap kernels, classifies isolated vs coalesced droplet clusters,
 * and precomputes the reflective Neumann 2D DCT-II spectrum for fast interactive scrubbing.
 */
export function buildLevelingSpectralField(
  dots: readonly LandedDropletPoint[],
  preset: PrintheadPreset,
  controls: TwinControlState,
  substrate: SubstrateFieldGeometry,
  scale1: Scale1AcousticsResult,
  patchSizeMm?: LevelingPatchSizeMm,
  context?: LevelingBuildContext
): LevelingSpectralField {
  const gridN = DEFAULT_GRID_N;
  const totalPixels = gridN * gridN;
  const resolvedPatchSizeMm: LevelingPatchSizeMm =
    patchSizeMm ?? controls.levelingPatchSizeMm ?? 0.8;
  const dxUm = (resolvedPatchSizeMm * 1000) / gridN;
  const invDxUm = 1 / dxUm;
  const dxAreaUm2 = dxUm * dxUm;
  const halfPatchUm = resolvedPatchSizeMm * 500;

  const gammaMnM = Math.max(1.0, controls.surfaceTensionMnM);
  const muMpaS = Math.max(0.1, scale1.effectiveViscosityMpaS || controls.viscosityMpaS);
  const pinningHalfLifeMs = Math.max(5, substrate.pinningHalfLifeMs);
  const nonVolatileSolidsRatio = substrate.nonVolatileSolidsRatio;
  const activeConcurrencyRatio = clamp(controls.activeConcurrencyPct / 100, 0, 1);

  const repVolPl = Math.max(0.2, scale1.mainDropVolumePl || 2.0);
  const repWet = substrate.evaluateDropletWetting(repVolPl, { activeConcurrencyRatio });
  const finalEvapLossRatio = clamp(
    Math.min(1 - nonVolatileSolidsRatio, repWet.evaporationLossPct / 100),
    0,
    0.95
  );

  const fallbackNominalPitchUm =
    context?.nominalDropSpacingUm ??
    (controls.targetMeanPitchUm && controls.targetMeanPitchUm > 0
      ? clamp(controls.targetMeanPitchUm, 15, 450)
      : 25400 / Math.max(1, preset.geometry.native_npi));
  const fallbackWetDiameterUm =
    context?.meanWetDiameterUm ?? 2 * repWet.wetFootprintRadiusUm;

  const resolvedPassCount =
    context?.passCount ??
    Math.max(
      1,
      controls.passCountOverride ?? countDistinctPassesFast(dots)
    );
  const scanFieldLengthMm =
    controls.customFieldSizeMm &&
    Number.isFinite(controls.customFieldSizeMm[0]) &&
    controls.customFieldSizeMm[0] > 0
      ? controls.customFieldSizeMm[0]
      : substrate.scanFieldLengthMm ??
        2 * (substrate.dieHalfX + substrate.outerKeepoutMarginXMm);
  const interPassDelayMs =
    context?.interPassDelayMs ??
    (resolvedPassCount > 1
      ? (scanFieldLengthMm / Math.max(10, controls.scanSpeedMmS) + 0.24) * 1000
      : 0);
  const interPassPinningEnabled = controls.interPassPinningEnabled !== false;
  const volatileFraction = clamp(1 - nonVolatileSolidsRatio, 0, 1);
  const interPassPinningLockRatio =
    resolvedPassCount > 1 &&
    nonVolatileSolidsRatio < 0.9999 &&
    interPassPinningEnabled &&
    interPassDelayMs > 0
      ? clamp(
          (1 - Math.exp(-interPassDelayMs / Math.max(5, pinningHalfLifeMs))) *
            (1 - 1 / resolvedPassCount) *
            volatileFraction,
          0,
          1
        )
      : 0;

  if (dots.length === 0) {
    return buildEmptySpectralField(
      resolvedPatchSizeMm,
      gridN,
      gammaMnM,
      muMpaS,
      pinningHalfLifeMs,
      nonVolatileSolidsRatio,
      finalEvapLossRatio,
      fallbackNominalPitchUm,
      0,
      interPassDelayMs,
      interPassPinningLockRatio,
      fallbackNominalPitchUm * Math.sqrt(resolvedPassCount),
      resolvedPassCount,
      interPassPinningEnabled,
      substrate.vaporShieldingGain,
      activeConcurrencyRatio
    );
  }

  const roiCenterXUm = (controls.levelingRoiCenterMm?.[0] ?? 0) * 1000;
  const roiCenterYUm = (controls.levelingRoiCenterMm?.[1] ?? 0) * 1000;
  let ws = roiWs;
  let m = 0;
  let maxRWetUm = 1;
  let mainWetDiamSumUm = 0;
  let mainWetCount = 0;
  let allWetDiamSumUm = 0;
  for (let i = 0; i < dots.length; i += 1) {
    const d = dots[i];
    const volPl = d.volumePl;
    if (!(volPl > 1e-5)) continue;
    const rWetUm =
      d.footprintRadiusUm > 0.1
        ? d.footprintRadiusUm
        : substrate.evaluateDropletWetting(volPl, { activeConcurrencyRatio })
            .wetFootprintRadiusUm;
    if (!(rWetUm > 0.1)) continue;
    const cxUm = d.xMm * 1000 - roiCenterXUm;
    const cyUm = d.yMm * 1000 - roiCenterYUm;
    if (!Number.isFinite(cxUm) || !Number.isFinite(cyUm)) continue;
    if (
      cxUm + rWetUm < -halfPatchUm ||
      cxUm - rWetUm > halfPatchUm ||
      cyUm + rWetUm < -halfPatchUm ||
      cyUm - rWetUm > halfPatchUm
    ) {
      continue;
    }
    if (m >= ws.cap) {
      ws = growRoiWorkspace(ws, m + 1);
    }
    ws.cxUm[m] = cxUm;
    ws.cyUm[m] = cyUm;
    ws.rWetUm[m] = rWetUm;
    ws.volUm3[m] = volPl * 1000;
    const satFlag = d.isSatellite ? 1 : 0;
    ws.isSat[m] = satFlag;
    ws.passIdx[m] = d.passIndex;
    m += 1;

    allWetDiamSumUm += 2 * rWetUm;
    if (satFlag === 0) {
      mainWetDiamSumUm += 2 * rWetUm;
      mainWetCount += 1;
    }
    if (rWetUm > maxRWetUm) maxRWetUm = rWetUm;
  }

  if (m === 0) {
    return buildEmptySpectralField(
      resolvedPatchSizeMm,
      gridN,
      gammaMnM,
      muMpaS,
      pinningHalfLifeMs,
      nonVolatileSolidsRatio,
      finalEvapLossRatio,
      fallbackNominalPitchUm,
      0,
      interPassDelayMs,
      interPassPinningLockRatio,
      fallbackNominalPitchUm * Math.sqrt(resolvedPassCount),
      resolvedPassCount,
      interPassPinningEnabled,
      substrate.vaporShieldingGain,
      activeConcurrencyRatio
    );
  }

  // O(M) zero-allocation spatial-hash Union-Find over geometric droplet footprint overlap (r_i + r_j).
  // Registered causally per pass in sequential mode so isolated early passes never peek at future passes.
  const { cxUm: roiCx, cyUm: roiCy, rWetUm: roiR, volUm3: roiVol, parent, size, rootToCid, dotCellKey, hashNext } = ws;
  for (let i = 0; i < m; i += 1) {
    parent[i] = i;
    size[i] = 1;
    rootToCid[i] = 0;
  }

  const invUnionCell = 1 / Math.max(10, 2 * maxRWetUm);
  const hashOffset = 2048;
  SCRATCH_HASH_HEAD.fill(-1);

  const registerDropInSpatialHash = (i: number): void => {
    const ax = roiCx[i];
    const ay = roiCy[i];
    const ar = roiR[i];
    const gx = Math.floor((ax + halfPatchUm) * invUnionCell) + hashOffset;
    const gy = Math.floor((ay + halfPatchUm) * invUnionCell) + hashOffset;

    for (let dx = -1; dx <= 1; dx += 1) {
      const ngx = gx + dx;
      const gxHash = Math.imul(ngx, 73856093);
      const keyBase = ngx * 8192;
      for (let dy = -1; dy <= 1; dy += 1) {
        const ngy = gy + dy;
        const targetKey = keyBase + ngy;
        const slot = (gxHash ^ Math.imul(ngy, 19349663)) & GRID_HASH_MASK;
        for (let j = SCRATCH_HASH_HEAD[slot]; j !== -1; j = hashNext[j]) {
          if (dotCellKey[j] !== targetKey) continue;
          const sumR = ar + roiR[j];
          const ddx = ax - roiCx[j];
          const ddy = ay - roiCy[j];
          if (ddx * ddx + ddy * ddy <= sumR * sumR) {
            unionRoots(parent, size, i, j);
          }
        }
      }
    }

    const key = gx * 8192 + gy;
    const slot = (Math.imul(gx, 73856093) ^ Math.imul(gy, 19349663)) & GRID_HASH_MASK;
    dotCellKey[i] = key;
    hashNext[i] = SCRATCH_HASH_HEAD[slot];
    SCRATCH_HASH_HEAD[slot] = i;
  };

  // Deposit volume-conserving spherical caps & bind each wetted pixel to its droplet cluster
  const stRow = totalPixels === DEFAULT_PIXELS ? SCRATCH_ST_ROW : new Int32Array(totalPixels);
  const stCol = totalPixels === DEFAULT_PIXELS ? SCRATCH_ST_COL : new Int32Array(totalPixels);
  const stWeight =
    totalPixels === DEFAULT_PIXELS ? SCRATCH_ST_WEIGHT : new Float64Array(totalPixels);

  let cachedCapR = -1;
  let cachedCapVol = -1;
  let cachedCapU = 0;
  let cachedRsMinusH = 0;
  let cachedRSphere = 0;
  let cachedRSphere2 = 0;

  const depositSingleDrop = (
    i: number,
    hTarget: Float32Array,
    ownerTarget: Int32Array
  ): void => {
    const cx = roiCx[i];
    const cy = roiCy[i];
    const r = roiR[i];
    const vol = roiVol[i];
    const r2 = r * r;

    if (r !== cachedCapR || vol !== cachedCapVol) {
      cachedCapR = r;
      cachedCapVol = vol;
      const u = solveHalfTangent(vol, r);
      cachedCapU = u;
      const hApex = r * u;
      const rSphere = (r * (1 + u * u)) / Math.max(1e-8, 2 * u);
      cachedRsMinusH = rSphere - hApex;
      cachedRSphere = rSphere;
      cachedRSphere2 = rSphere * rSphere;
    }
    const isHydrophobic = cachedCapU > 1.0;
    const rsMinusH = cachedRsMinusH;
    const rSphere = cachedRSphere;
    const rSphere2 = cachedRSphere2;
    // For theta > 90 deg (u > 1), the overhanging spherical equator spans rSphere > r_contact.
    const rDeposit = isHydrophobic ? rSphere : r;
    const rDeposit2 = isHydrophobic ? rSphere2 : r2;

    const c0 = Math.floor((cx - rDeposit + halfPatchUm) * invDxUm);
    const c1 = Math.ceil((cx + rDeposit + halfPatchUm) * invDxUm);
    const r0 = Math.floor((cy - rDeposit + halfPatchUm) * invDxUm);
    const r1 = Math.ceil((cy + rDeposit + halfPatchUm) * invDxUm);

    const colSpan = c1 - c0 + 1;
    if (colSpan > scratchDx2Row.length) {
      scratchDx2Row = new Float64Array(Math.max(colSpan, scratchDx2Row.length * 2));
    }
    for (let k = 0; k < colSpan; k += 1) {
      const px = -halfPatchUm + (c0 + k + 0.5) * dxUm;
      const dx = px - cx;
      scratchDx2Row[k] = dx * dx;
    }

    let count = 0;
    let rawWeightSum = 0;

    for (let ry = r0; ry <= r1; ry += 1) {
      const py = -halfPatchUm + (ry + 0.5) * dxUm;
      const dy = py - cy;
      const dy2 = dy * dy;
      if (dy2 >= rDeposit2) continue;
      const rowInBounds = ry >= 0 && ry < gridN;

      for (let k = 0; k < colSpan; k += 1) {
        const dist2 = scratchDx2Row[k] + dy2;
        if (dist2 < rDeposit2) {
          const radTerm = Math.sqrt(Math.max(0, rSphere2 - dist2));
          // For theta <= 90 deg (u <= 1, rsMinusH >= 0), use cancellation-free rationalized form.
          // For theta > 90 deg (u > 1, rsMinusH < 0), integrate exact column thickness over full
          // projected equator rSphere: sqrt(Rs^2 - rho^2) - rsMinusH inside contact circle, 2*sqrt(...) in overhang.
          const w = isHydrophobic
            ? dist2 <= r2
              ? radTerm - rsMinusH
              : 2 * radTerm
            : (r2 - dist2) / (rsMinusH + radTerm);
          if (w > 0) {
            rawWeightSum += w;
            const cxI = c0 + k;
            if (rowInBounds && cxI >= 0 && cxI < gridN) {
              stRow[count] = ry;
              stCol[count] = cxI;
              stWeight[count] = w;
              count += 1;
            }
          }
        }
      }
    }

    if (rawWeightSum <= 0) {
      const nearCol = Math.floor((cx + halfPatchUm) * invDxUm);
      const nearRow = Math.floor((cy + halfPatchUm) * invDxUm);
      if (nearRow >= 0 && nearRow < gridN && nearCol >= 0 && nearCol < gridN) {
        const idx = nearRow * gridN + nearCol;
        hTarget[idx] += (vol * 1000) / dxAreaUm2;
        const prev = ownerTarget[idx];
        if (prev < 0) ownerTarget[idx] = i;
        else unionRoots(parent, size, prev, i);
      }
      return;
    }

    const scaleNm = (vol * 1000) / (rawWeightSum * dxAreaUm2);
    for (let k = 0; k < count; k += 1) {
      const idx = stRow[k] * gridN + stCol[k];
      hTarget[idx] += stWeight[k] * scaleNm;
      const prev = ownerTarget[idx];
      if (prev < 0) ownerTarget[idx] = i;
      else unionRoots(parent, size, prev, i);
    }
  };

  const passDepositionMode: LevelingDepositionMode =
    controls.passDepositionMode ?? 'simultaneous';
  const viscosityModel: LevelingViscosityModel =
    controls.levelingViscosityModel ??
    (passDepositionMode === 'sequential' ? 'krieger_dougherty' : 'exponential');

  let h0Nm: Float32Array;
  let pixelDotOwner: Int32Array;
  let effectiveMuMpaS = muMpaS;
  let elapsedInterPassMs = 0;
  let effectiveLockRatio = interPassPinningLockRatio;
  let passEvolutionSummary: PassLevelingStepSummary[] | undefined;

  if (passDepositionMode === 'sequential' && resolvedPassCount > 1) {
    const seq = runSequentialMultiPassLeveling({
      gridN,
      totalPixels,
      k4Grid: getOrBuildK4Grid(gridN, resolvedPatchSizeMm),
      gammaMnM,
      mu0MpaS: muMpaS,
      pinningHalfLifeMs,
      nonVolatileSolidsRatio,
      finalEvapLossRatio,
      interPassDelayMs,
      viscosityModel,
      dropCount: m,
      dropPassIndex: ws.passIdx,
      onRegisterPassDrop: registerDropInSpatialHash,
      depositSingleDrop,
      findRoot: (x) => findRoot(parent, x),
      getRootSize: (r) => size[r],
    });
    h0Nm = seq.h0Nm;
    pixelDotOwner = seq.pixelDotOwner;
    effectiveMuMpaS = seq.effectiveViscosityMpaS;
    elapsedInterPassMs = seq.elapsedInterPassMs;
    effectiveLockRatio = 0;
    passEvolutionSummary = seq.passEvolutionSummary;
  } else {
    for (let i = 0; i < m; i += 1) {
      registerDropInSpatialHash(i);
    }
    h0Nm = new Float32Array(totalPixels);
    pixelDotOwner =
      totalPixels === DEFAULT_PIXELS ? SCRATCH_OWNER : new Int32Array(totalPixels);
    pixelDotOwner.fill(-1);
    for (let i = 0; i < m; i += 1) {
      depositSingleDrop(i, h0Nm, pixelDotOwner);
    }
  }

  // Remap active droplet roots to compact 1..clusterCount IDs
  let clusterCount = 0;
  let coalescedClusterCount = 0;
  let coalescedDots = 0;

  for (let i = 0; i < m; i += 1) {
    const root = findRoot(parent, i);
    if (rootToCid[root] === 0) {
      clusterCount += 1;
      rootToCid[root] = clusterCount;
      if (size[root] >= 2) {
        coalescedClusterCount += 1;
      }
    }
    if (size[root] >= 2) {
      coalescedDots += 1;
    }
  }

  const clusterIsCoalesced = new Uint8Array(clusterCount + 1);
  for (let i = 0; i < m; i += 1) {
    const root = findRoot(parent, i);
    if (size[root] >= 2) {
      clusterIsCoalesced[rootToCid[root]] = 1;
    }
  }

  const clusterIds = new Int32Array(totalPixels);
  for (let idx = 0; idx < totalPixels; idx += 1) {
    const owner = pixelDotOwner[idx];
    if (owner >= 0 && h0Nm[idx] > 0) {
      clusterIds[idx] = rootToCid[findRoot(parent, owner)];
    }
  }

  const coalescenceConnectivityPct = (coalescedDots / m) * 100;
  const meanPitchUm = measureRoiMeanPitchUmSoa(
    ws,
    m,
    mainWetCount,
    halfPatchUm,
    fallbackNominalPitchUm
  );

  // Only apply analytical synthetic hex scaling when the active pattern is genuinely synthetic hex;
  // for BMP or rectangular multi-pass layouts, measure Pass-0 nearest-neighbor pitch directly via ws.passIdx.
  const activePatternSource: SwathPatternSource = context?.patternSource ?? 'synthetic';
  const activeLatticeMode: 'rect' | 'hex' =
    context?.latticeMode ?? (controls.latticeMode === 'hex' ? 'hex' : 'rect');
  let singlePassPitchUm = meanPitchUm;
  if (resolvedPassCount > 1) {
    if (activePatternSource === 'synthetic' && activeLatticeMode === 'hex') {
      const hexPassPitchScale =
        resolvedPassCount === 2 ? Math.sqrt(3) : Math.sqrt(resolvedPassCount);
      singlePassPitchUm = meanPitchUm * hexPassPitchScale;
    } else {
      let minPassIdx = Infinity;
      for (let i = 0; i < m; i += 1) {
        if (ws.passIdx[i] < minPassIdx) minPassIdx = ws.passIdx[i];
      }
      let nPass0 = 0;
      for (let i = 0; i < m; i += 1) {
        if (ws.passIdx[i] === minPassIdx && (ws.isSat[i] === 0 || mainWetCount === 0)) {
          ws.srcIndices[nPass0++] = i;
        }
      }
      const pass0Nearest =
        nPass0 >= 2
          ? measureRoiMeanPitchFromSrcIndices(ws, nPass0, halfPatchUm, fallbackNominalPitchUm)
          : fallbackNominalPitchUm;
      const denomCount = Math.max(1, nPass0);
      const totalBasis = mainWetCount > 0 ? mainWetCount : m;
      const arealFactor = Math.sqrt(Math.max(1, totalBasis / denomCount));
      singlePassPitchUm = Math.max(pass0Nearest, meanPitchUm * arealFactor);
    }
  }

  const meanWetDiameterUm =
    mainWetCount > 0
      ? mainWetDiamSumUm / mainWetCount
      : m > 0
        ? allWetDiamSumUm / m
        : fallbackWetDiameterUm;

  return finalizeSpectralFieldFromClusters({
    gridN,
    patchSizeMm: resolvedPatchSizeMm,
    dxUm,
    h0Nm,
    clusterIds,
    clusterIsCoalesced,
    clusterCount,
    coalescedClusterCount,
    coalescenceConnectivityPct,
    gammaMnM,
    muMpaS: effectiveMuMpaS,
    mu0MpaS: muMpaS,
    elapsedInterPassMs,
    pinningHalfLifeMs,
    nonVolatileSolidsRatio,
    finalEvapLossRatio,
    nominalPitchUm: meanPitchUm,
    meanPitchUm,
    singlePassPitchUm,
    meanWetDiameterUm,
    interPassDelayMs,
    interPassPinningLockRatio: effectiveLockRatio,
    passCount: resolvedPassCount,
    interPassPinningEnabled,
    vaporShieldingGain: substrate.vaporShieldingGain,
    activeConcurrencyRatio,
    passDepositionMode,
    viscosityModel,
    effectiveViscosityMpaS: effectiveMuMpaS,
    passEvolutionSummary,
  });
}

/**
 * Evaluates cached reflective spectral Orchard leveling, continuous evaporative shrinkage,
 * and optional mass-conserving coffee-ring outward solute redistribution at time `tMs`.
 */
export function evaluateLevelingAtTime(
  field: LevelingSpectralField,
  tMs: number,
  options?: EvaluateLevelingOptions
): LevelingFrameResult {
  const safeTMs = Number.isNaN(tMs) || tMs <= 0 ? 0 : tMs;
  const dryCured = Boolean(options?.dryCured);
  const coffeeRingRequested = Boolean(options?.coffeeRingEnabled);
  const coffeeRingActive =
    coffeeRingRequested &&
    field.nonVolatileSolidsRatio < 0.98 &&
    (dryCured || safeTMs > 0);

  const gridN = field.gridN;
  const totalPixels = gridN * gridN;
  const wetHeightNm = new Float32Array(totalPixels);
  const dryHeightNm = new Float32Array(totalPixels);

  if (field.filmRegime === 'empty' || field.depositedVolumeUm3 <= 1e-6) {
    return {
      tMs: safeTMs,
      isDryCured: dryCured,
      coffeeRingEnabled: coffeeRingActive,
      filmRegime: 'empty',
      wetHeightNm,
      dryHeightNm,
      meanWetThicknessNm: 0,
      meanDryThicknessNm: 0,
      arealMeanWetThicknessNm: 0,
      arealMeanDryThicknessNm: 0,
      roughnessRaNm: 0,
      peakToValleyNm: 0,
      wetPeakToValleyNm: 0,
      wetRoughnessRaNm: 0,
      coalescedPeakToValleyNm: 0,
      planarizationRatioPct: 0,
      volumeConservationErrorPct: 0,
      wettedCoveragePct: 0,
      coalescenceConnectivityPct: 0,
      characteristicLevelingTimeMs: 0,
    };
  }

  const { spec: workSpec, field: workField, grad: gradBuf } =
    getScratchBufferPair(totalPixels);

  // Step 1: Evolve wet film height
  if (
    field.filmRegime === 'isolated_pinned_caps' ||
    field.coalescedClusterCount === 0 ||
    safeTMs <= 0
  ) {
    wetHeightNm.set(field.h0Nm);
  } else {
    const { mobilityFactor } = computeEffectiveMobilityFactor({
      nonVolatileSolidsRatio: field.nonVolatileSolidsRatio,
      passCount: field.passCount ?? 1,
      interPassPinningEnabled: field.interPassPinningEnabled ?? true,
      interPassPinningLockRatio: field.interPassPinningLockRatio ?? 0,
      singlePassPitchUm: field.singlePassPitchUm ?? field.meanPitchUm,
      meanWetDiameterUm: field.meanWetDiameterUm ?? 0,
      interPassDelayMs: field.interPassDelayMs ?? 0,
      pinningHalfLifeMs: field.pinningHalfLifeMs,
      passDepositionMode: field.passDepositionMode,
    });

    const useKrieger =
      field.viscosityModel === 'krieger_dougherty' &&
      field.nonVolatileSolidsRatio < 0.9999;

    const gammaSI = Math.max(1e-3, field.gammaMnM * 1e-3);
    const hRefSI = field.hRefNm * 1e-9;
    let bt: number;

    if (useKrieger) {
      // Integrate mobility tau_eff = integral_{t0}^{t0+t} (mu0 / mu(s)) ds so bt is strictly non-decreasing
      // and starts from elapsedInterPassMs without double-compounding Krieger-Dougherty viscosity.
      const baseMu0MpaS = field.mu0MpaS ?? field.muMpaS;
      const t0Ms = field.elapsedInterPassMs ?? 0;
      const tauEffMs = integrateKriegerMobilityMs(
        t0Ms,
        t0Ms + safeTMs,
        baseMu0MpaS,
        field.nonVolatileSolidsRatio,
        field.pinningHalfLifeMs,
        field.finalEvapLossRatio
      );
      const mu0SI = Math.max(1e-4, baseMu0MpaS * 1e-3);
      const bOrchard0 = ((gammaSI * hRefSI * hRefSI * hRefSI) / (3 * mu0SI)) * mobilityFactor;
      bt = !Number.isFinite(tauEffMs)
        ? bOrchard0 > 0
          ? Infinity
          : 0
        : bOrchard0 * (tauEffMs * 1e-3);
    } else {
      // Apply mobilityFactor ONCE via bOrchard so simulated decay matches characteristicLevelingTimeMs
      const tEffMs =
        field.nonVolatileSolidsRatio >= 0.9999
          ? safeTMs
          : field.pinningHalfLifeMs *
            (1 - Math.exp(-safeTMs / Math.max(5, field.pinningHalfLifeMs)));
      const muSI = Math.max(1e-4, field.muMpaS * 1e-3);
      const bOrchard = ((gammaSI * hRefSI * hRefSI * hRefSI) / (3 * muSI)) * mobilityFactor;
      bt = !Number.isFinite(tEffMs)
        ? bOrchard > 0
          ? Infinity
          : 0
        : bOrchard * (tEffMs * 1e-3);
    }

    const { spectrumRe, k4Grid } = field;
    if (!Number.isFinite(bt)) {
      workSpec[0] = spectrumRe[0];
      for (let i = 1; i < totalPixels; i += 1) {
        workSpec[i] = k4Grid[i] > 0 ? 0 : spectrumRe[i];
      }
    } else if (bt > 0) {
      const k4Cutoff = 40 / Math.max(1e-30, bt);
      workSpec[0] = spectrumRe[0];
      for (let i = 1; i < totalPixels; i += 1) {
        const k4 = k4Grid[i];
        workSpec[i] = k4 > k4Cutoff ? 0 : spectrumRe[i] * Math.exp(-bt * k4);
      }
    } else {
      workSpec.set(spectrumRe);
    }

    idct2d(workSpec, workField, gridN);

    const clusterRawSum = new Float64Array(field.clusterCount + 1);
    const { h0Nm, clusterMask, clusterIds, clusterMeanNm, clusterTargetSumNm } = field;

    for (let i = 0; i < totalPixels; i += 1) {
      const mask = clusterMask[i];
      if (mask === 1) {
        wetHeightNm[i] = h0Nm[i];
      } else if (mask === 2) {
        const cid = clusterIds[i];
        const raw = clusterMeanNm[cid] + workField[i];
        const clamped = raw > 0 ? raw : 0;
        workField[i] = clamped;
        clusterRawSum[cid] += clamped;
      }
    }

    const clusterScale = new Float64Array(field.clusterCount + 1);
    for (let cid = 1; cid <= field.clusterCount; cid += 1) {
      if (field.clusterIsCoalesced[cid] === 1) {
        clusterScale[cid] =
          clusterRawSum[cid] > 1e-12
            ? clusterTargetSumNm[cid] / clusterRawSum[cid]
            : 1.0;
      }
    }

    for (let i = 0; i < totalPixels; i += 1) {
      if (clusterMask[i] === 2) {
        const cid = clusterIds[i];
        wetHeightNm[i] = workField[i] * clusterScale[cid];
      }
    }
  }

  // Step 2: Continuous evaporation shrinkage + optional mass-conserving coffee-ring outward flow
  const evapProgress = dryCured
    ? 1.0
    : safeTMs > 0
      ? 1 - Math.exp(-safeTMs / Math.max(5, field.pinningHalfLifeMs))
      : 0;
  const fEvap = dryCured
    ? clamp(Math.max(field.finalEvapLossRatio, 1 - field.nonVolatileSolidsRatio), 0, 0.98)
    : clamp(field.finalEvapLossRatio * evapProgress, 0, 0.98);
  const dryScale = 1 - fEvap;

  for (let i = 0; i < totalPixels; i += 1) {
    dryHeightNm[i] = wetHeightNm[i] * dryScale;
  }

  if (coffeeRingActive) {
    const solidsFactor = clamp((1 - field.nonVolatileSolidsRatio) / 0.5, 0.2, 1.0);
    const alphaRing = clamp(0.15 * solidsFactor * evapProgress, 0, 0.15);
    const { clusterIds, clusterCount } = field;

    if (alphaRing > 1e-5 && clusterCount > 0) {
      const clusterPool = new Float64Array(clusterCount + 1);
      const clusterWeightSum = new Float64Array(clusterCount + 1);

      for (let ry = 0; ry < gridN; ry += 1) {
        const rowOff = ry * gridN;
        for (let cx = 0; cx < gridN; cx += 1) {
          const idx = rowOff + cx;
          const cid = clusterIds[idx];
          if (cid <= 0) {
            gradBuf[idx] = 0;
            continue;
          }

          const hSelf = dryHeightNm[idx];
          const hL =
            cx > 0
              ? clusterIds[idx - 1] === cid
                ? dryHeightNm[idx - 1]
                : 0
              : hSelf;
          const hR =
            cx + 1 < gridN
              ? clusterIds[idx + 1] === cid
                ? dryHeightNm[idx + 1]
                : 0
              : hSelf;
          const hU =
            ry > 0
              ? clusterIds[idx - gridN] === cid
                ? dryHeightNm[idx - gridN]
                : 0
              : hSelf;
          const hD =
            ry + 1 < gridN
              ? clusterIds[idx + gridN] === cid
                ? dryHeightNm[idx + gridN]
                : 0
              : hSelf;

          const gx = hR - hL;
          const gy = hD - hU;
          const gMag = Math.hypot(gx, gy);
          const weight = gMag * Math.sqrt(Math.max(0, gMag));
          gradBuf[idx] = weight;
          clusterPool[cid] += alphaRing * dryHeightNm[idx];
          clusterWeightSum[cid] += weight;
        }
      }

      const keepFrac = 1 - alphaRing;
      for (let i = 0; i < totalPixels; i += 1) {
        const cid = clusterIds[i];
        if (cid <= 0) continue;
        const wSum = clusterWeightSum[cid];
        if (wSum > 1e-12) {
          dryHeightNm[i] =
            keepFrac * dryHeightNm[i] + clusterPool[cid] * (gradBuf[i] / wSum);
        }
      }
    }
  }

  // Step 3: Film metrology & volume conservation checks
  const dxAreaUm2 = field.dxUm * field.dxUm;
  const useDryMetric = dryCured || coffeeRingActive;
  const activeHeightNm = useDryMetric ? dryHeightNm : wetHeightNm;

  let wettedCount = 0;
  let wetSumNm = 0;
  let drySumNm = 0;
  let coalescedCount = 0;
  let minWetWettedNm = Infinity;
  let maxWetWettedNm = -Infinity;
  let minActiveWettedNm = Infinity;
  let maxActiveWettedNm = -Infinity;
  let minActiveCoalescedNm = Infinity;
  let maxActiveCoalescedNm = -Infinity;
  let maxWetIsolatedNm = 0;
  let maxActiveIsolatedNm = 0;

  for (let i = 0; i < totalPixels; i += 1) {
    const mask = field.clusterMask[i];
    if (mask <= 0) continue;
    const hw = wetHeightNm[i];
    const hd = dryHeightNm[i];
    const ha = activeHeightNm[i];
    wettedCount += 1;
    wetSumNm += hw;
    drySumNm += hd;

    if (hw < minWetWettedNm) minWetWettedNm = hw;
    if (hw > maxWetWettedNm) maxWetWettedNm = hw;
    if (ha < minActiveWettedNm) minActiveWettedNm = ha;
    if (ha > maxActiveWettedNm) maxActiveWettedNm = ha;

    if (mask === 2) {
      coalescedCount += 1;
      if (ha < minActiveCoalescedNm) minActiveCoalescedNm = ha;
      if (ha > maxActiveCoalescedNm) maxActiveCoalescedNm = ha;
    } else {
      if (hw > maxWetIsolatedNm) maxWetIsolatedNm = hw;
      if (ha > maxActiveIsolatedNm) maxActiveIsolatedNm = ha;
    }
  }

  const meanWetThicknessNm = wettedCount > 0 ? wetSumNm / wettedCount : 0;
  const meanDryThicknessNm = wettedCount > 0 ? drySumNm / wettedCount : 0;
  const activeMeanThicknessNm = useDryMetric ? meanDryThicknessNm : meanWetThicknessNm;
  const arealMeanWetThicknessNm = totalPixels > 0 ? wetSumNm / totalPixels : 0;
  const arealMeanDryThicknessNm = totalPixels > 0 ? drySumNm / totalPixels : 0;

  let absDevWetSumNm = 0;
  let absDevActiveSumNm = 0;
  for (let i = 0; i < totalPixels; i += 1) {
    if (field.clusterMask[i] > 0) {
      absDevWetSumNm += Math.abs(wetHeightNm[i] - meanWetThicknessNm);
      absDevActiveSumNm += Math.abs(activeHeightNm[i] - activeMeanThicknessNm);
    }
  }
  const wetRoughnessRaNm = wettedCount > 0 ? absDevWetSumNm / wettedCount : 0;
  const roughnessRaNm = wettedCount > 0 ? absDevActiveSumNm / wettedCount : 0;

  // Compute PV over the same wetted domain (mask > 0) as Ra so Ra <= 0.5 * PV always holds,
  // while also exposing coalescedPeakToValleyNm (mask === 2) and wet-field metrics explicitly.
  const wetPeakToValleyNm =
    field.filmRegime === 'isolated_pinned_caps'
      ? maxWetIsolatedNm
      : wettedCount > 0 && maxWetWettedNm >= minWetWettedNm
        ? maxWetWettedNm - minWetWettedNm
        : 0;

  const peakToValleyNm =
    field.filmRegime === 'isolated_pinned_caps'
      ? maxActiveIsolatedNm
      : wettedCount > 0 && maxActiveWettedNm >= minActiveWettedNm
        ? maxActiveWettedNm - minActiveWettedNm
        : 0;

  const coalescedPeakToValleyNm =
    coalescedCount > 0 && maxActiveCoalescedNm >= minActiveCoalescedNm
      ? maxActiveCoalescedNm - minActiveCoalescedNm
      : 0;

  const refInitialPvNm = useDryMetric ? field.initialPvNm * dryScale : field.initialPvNm;
  const planarizationRatioPct =
    field.filmRegime === 'isolated_pinned_caps' || refInitialPvNm <= 1e-6
      ? 0
      : clamp((1 - peakToValleyNm / refInitialPvNm) * 100, 0, 100);

  const wetVolumeUm3 = wetSumNm * 1e-3 * dxAreaUm2;
  const dryVolumeUm3 = drySumNm * 1e-3 * dxAreaUm2;
  const expectedDryUm3 = field.depositedVolumeUm3 * dryScale;
  const wetVolErrPct =
    field.depositedVolumeUm3 > 1e-9
      ? (Math.abs(wetVolumeUm3 - field.depositedVolumeUm3) /
          field.depositedVolumeUm3) *
        100
      : 0;
  const dryVolErrPct =
    expectedDryUm3 > 1e-9
      ? (Math.abs(dryVolumeUm3 - expectedDryUm3) / expectedDryUm3) * 100
      : 0;
  const volumeConservationErrorPct = Math.max(wetVolErrPct, dryVolErrPct);

  return {
    tMs: safeTMs,
    isDryCured: dryCured,
    coffeeRingEnabled: coffeeRingActive,
    filmRegime: field.filmRegime,
    wetHeightNm,
    dryHeightNm,
    meanWetThicknessNm,
    meanDryThicknessNm,
    arealMeanWetThicknessNm,
    arealMeanDryThicknessNm,
    roughnessRaNm,
    peakToValleyNm,
    wetPeakToValleyNm,
    wetRoughnessRaNm,
    coalescedPeakToValleyNm,
    planarizationRatioPct,
    volumeConservationErrorPct,
    wettedCoveragePct: field.wettedCoveragePct,
    coalescenceConnectivityPct: field.coalescenceConnectivityPct,
    characteristicLevelingTimeMs: field.characteristicLevelingTimeMs,
  };
}

/**
 * Extracts a 1D cross-section profile along X (fixed row `index`) or Y (fixed col `index`).
 */
export function extractCrossSection(
  field: LevelingSpectralField,
  frame: LevelingFrameResult,
  axis: 'x' | 'y',
  index: number
): CrossSectionProfile {
  const n = Math.max(1, field.gridN);
  const safeIdx = Number.isFinite(index) ? clamp(Math.round(index), 0, n - 1) : Math.floor(n / 2);
  const halfPatchUm = field.patchSizeMm * 500;
  const dxUm = field.dxUm;

  const coordUm = new Float32Array(n);
  const h0Nm = new Float32Array(n);
  const hWetNm = new Float32Array(n);
  const hDryNm = new Float32Array(n);

  if (axis === 'x') {
    const rowOff = safeIdx * n;
    for (let c = 0; c < n; c += 1) {
      coordUm[c] = -halfPatchUm + (c + 0.5) * dxUm;
      const src = rowOff + c;
      h0Nm[c] = field.h0Nm[src];
      hWetNm[c] = frame.wetHeightNm[src];
      hDryNm[c] = frame.dryHeightNm[src];
    }
  } else {
    for (let r = 0; r < n; r += 1) {
      coordUm[r] = -halfPatchUm + (r + 0.5) * dxUm;
      const src = r * n + safeIdx;
      h0Nm[r] = field.h0Nm[src];
      hWetNm[r] = frame.wetHeightNm[src];
      hDryNm[r] = frame.dryHeightNm[src];
    }
  }

  return {
    axis,
    index: safeIdx,
    coordUm,
    h0Nm,
    hWetNm,
    hDryNm,
  };
}

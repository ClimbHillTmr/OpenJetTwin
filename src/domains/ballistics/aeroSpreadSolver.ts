import type {
  LandedDropletPoint,
  NozzleChannelState,
  PassBallisticsSummary,
  PrintheadPreset,
  Scale1AcousticsResult,
  Scale2ManifoldResult,
  Scale4BallisticsResult,
  StageMotionWindowResult,
  SubstrateFieldGeometry,
  SwathPlanSpec,
  TriggerSyncResult,
  TwinControlState,
} from '../../contracts/index.ts';
import {
  clamp,
  columnTickToNominalXMm,
  deterministicHash,
  nozzleIndexToNominalYMm,
} from '../sharedPrimitives.ts';
import {
  computeSphericalCapFootprintUm,
  type DropletBallisticsSample,
  integrateDropletBallistics,
} from './dropletFlightPhysics.ts';
import { mergeOverdriveSplashClusters } from './splashClusterMerger.ts';

export { computeSphericalCapFootprintUm, integrateDropletBallistics };

type DropletWettingSample = ReturnType<SubstrateFieldGeometry['evaluateDropletWetting']>;

interface BallisticsMemoCache {
  num: Map<number, DropletBallisticsSample>;
  str: Map<string, DropletBallisticsSample>;
  fastKeys: Float64Array;
  fastVals: (DropletBallisticsSample | undefined)[];
  rho: number;
  mruVol: number;
  mruVel: number;
  mruGap: number;
  mruSpd: number;
  mruLat: number;
  mruVal: DropletBallisticsSample | undefined;
}

interface WettingMemoCache {
  num: Map<number, DropletWettingSample>;
  str: Map<string, DropletWettingSample>;
  fastKeys: Float64Array;
  fastVals: (DropletWettingSample | undefined)[];
  substrate: SubstrateFieldGeometry;
  activeConcurrencyRatio: number;
  mruVol: number;
  mruLag: number;
  mruVal: DropletWettingSample | undefined;
}

interface AeroEmitCtx {
  controls: TwinControlState;
  scale1: Scale1AcousticsResult;
  stageWindow: StageMotionWindowResult;
  substrate: SubstrateFieldGeometry;
  rawDots: LandedDropletPoint[];
  yBins: Float64Array;
  yBinsScale: number;
  yBinsMaxIdx: number;
  useSyntheticGrid: boolean;
  siteZone: Uint8Array;
  siteDose: Float64Array;
  trenchSiteDoseMap: Map<number, number>;
  mesaSiteDoseMap: Map<number, number>;
  ballisticsCache: BallisticsMemoCache;
  wettingCache: WettingMemoCache;
  fieldHalfY: number;
  dieHalfX: number;
  dieHalfY: number;
  nCols: number;
  maxLadderIdx: number;
  hasJitter: boolean;
  jitterScale: number;
  driftBaseDelayUs: number;
  feedforwardFlightOffsetMm: number;
  dotId: number;
  sqErrSumUm2: number;
  errCount: number;
  maxKeepoutOverhangUm: number;
  keepoutViolationCount: number;
  satelliteArtifactCount: number;
  sumFootTrenchUm: number;
  countFootTrench: number;
  sumFootMesaUm: number;
  countFootMesa: number;
}

function integrateBallisticsCached(
  cache: BallisticsMemoCache,
  volumePl: number,
  initVelMS: number,
  standoffMm: number,
  localScanSpeedMmS: number,
  lateralAngleDeg = 0
): DropletBallisticsSample {
  if (
    cache.mruVal !== undefined &&
    volumePl === cache.mruVol &&
    initVelMS === cache.mruVel &&
    standoffMm === cache.mruGap &&
    localScanSpeedMmS === cache.mruSpd &&
    lateralAngleDeg === cache.mruLat
  ) {
    return cache.mruVal;
  }
  const qVol = Math.round(volumePl * 50);
  const qVel = Math.round(initVelMS * 200);
  const qGap = Math.round(standoffMm * 200);
  const qSpd = Math.round(localScanSpeedMmS * 4);
  const qLat = Math.round(lateralAngleDeg * 50);
  if (
    qLat === 0 &&
    qVol >= 0 &&
    qVol < 16384 &&
    qVel >= 0 &&
    qVel < 16384 &&
    qGap >= 0 &&
    qGap < 1024 &&
    qSpd >= 0 &&
    qSpd < 4096
  ) {
    const numKey = ((qVol * 16384 + qVel) * 1024 + qGap) * 4096 + qSpd;
    const slot = (qVol + qVel * 7 + qGap * 13 + qSpd * 31) & 63;
    let sample: DropletBallisticsSample | undefined;
    if (cache.fastKeys[slot] === numKey) {
      sample = cache.fastVals[slot]!;
    } else {
      sample = cache.num.get(numKey);
      if (!sample) {
        sample = integrateDropletBallistics(
          qVol / 50,
          qVel / 200,
          qGap / 200,
          qSpd / 4,
          cache.rho,
          0
        );
        cache.num.set(numKey, sample);
      }
      cache.fastKeys[slot] = numKey;
      cache.fastVals[slot] = sample;
    }
    cache.mruVol = volumePl;
    cache.mruVel = initVelMS;
    cache.mruGap = standoffMm;
    cache.mruSpd = localScanSpeedMmS;
    cache.mruLat = lateralAngleDeg;
    cache.mruVal = sample;
    return sample;
  }
  const strKey = `${qVol}|${qVel}|${qGap}|${qSpd}|${qLat}`;
  const hit = cache.str.get(strKey);
  if (hit) {
    cache.mruVol = volumePl;
    cache.mruVel = initVelMS;
    cache.mruGap = standoffMm;
    cache.mruSpd = localScanSpeedMmS;
    cache.mruLat = lateralAngleDeg;
    cache.mruVal = hit;
    return hit;
  }
  const sample = integrateDropletBallistics(
    qVol / 50,
    qVel / 200,
    qGap / 200,
    qSpd / 4,
    cache.rho,
    qLat / 50
  );
  cache.str.set(strKey, sample);
  cache.mruVol = volumePl;
  cache.mruVel = initVelMS;
  cache.mruGap = standoffMm;
  cache.mruSpd = localScanSpeedMmS;
  cache.mruLat = lateralAngleDeg;
  cache.mruVal = sample;
  return sample;
}

function evaluateWettingCached(
  cache: WettingMemoCache,
  volumePl: number,
  rowLagMs: number
): DropletWettingSample {
  if (
    cache.mruVal !== undefined &&
    volumePl === cache.mruVol &&
    rowLagMs === cache.mruLag
  ) {
    return cache.mruVal;
  }
  const qVol = Math.round(volumePl * 100);
  const qLag = Math.round(rowLagMs * 100);
  if (qVol >= 0 && qLag >= 0 && qLag < 131072) {
    const numKey = qVol * 131072 + qLag;
    const slot = (qVol + qLag * 17) & 63;
    let evaluated: DropletWettingSample | undefined;
    if (cache.fastKeys[slot] === numKey) {
      evaluated = cache.fastVals[slot]!;
    } else {
      evaluated = cache.num.get(numKey);
      if (!evaluated) {
        evaluated = cache.substrate.evaluateDropletWetting(qVol / 100, {
          activeConcurrencyRatio: cache.activeConcurrencyRatio,
          interRowLagMs: qLag / 100,
        });
        cache.num.set(numKey, evaluated);
      }
      cache.fastKeys[slot] = numKey;
      cache.fastVals[slot] = evaluated;
    }
    cache.mruVol = volumePl;
    cache.mruLag = rowLagMs;
    cache.mruVal = evaluated;
    return evaluated;
  }
  const strKey = `${qVol}|${qLag}`;
  const hit = cache.str.get(strKey);
  if (hit) {
    cache.mruVol = volumePl;
    cache.mruLag = rowLagMs;
    cache.mruVal = hit;
    return hit;
  }
  const evaluated = cache.substrate.evaluateDropletWetting(qVol / 100, {
    activeConcurrencyRatio: cache.activeConcurrencyRatio,
    interRowLagMs: qLag / 100,
  });
  cache.str.set(strKey, evaluated);
  cache.mruVol = volumePl;
  cache.mruLag = rowLagMs;
  cache.mruVal = evaluated;
  return evaluated;
}

function emitLandedDropPair(
  ctx: AeroEmitCtx,
  nozzleIdx: number,
  noz: NozzleChannelState,
  r: number,
  c: number,
  p: number,
  direction: '+X' | '-X',
  dirSign: 1 | -1,
  nominalXMm: number,
  nominalYMm: number,
  fireDpd: number,
  inTrench: boolean,
  yawYShiftUm: number,
  totalAbcRowShiftUm: number,
  rowLagMs: number,
  precomputedScanSpeedMmS?: number
): void {
  const isFirstDropAfterStandby =
    Math.abs(nominalXMm - -dirSign * ctx.dieHalfX) < 0.34;
  if (isFirstDropAfterStandby && noz.isMisfire) return;

  const { scale1, controls, substrate } = ctx;
  const ladderEntry = scale1.dpdLadder[Math.min(ctx.maxLadderIdx, fireDpd - 1)];
  const jitterFactor = ctx.hasJitter
    ? clamp(
        1 + (deterministicHash(ctx.dotId, 71) - 0.5) * ctx.jitterScale,
        0.35,
        1.65
      )
    : 1.0;
  const effVolPl = ladderEntry.volumePl * noz.channelVolumeFactor * jitterFactor;
  const effVelMS =
    ladderEntry.velocityMS *
    noz.steadyVelocityFactor *
    (isFirstDropAfterStandby ? noz.latencyVelocityFactor : 1.0);

  if (effVolPl <= 0.05 || effVelMS <= 0.2) return;

  const localGapMm =
    controls.waferBowUm === 0
      ? controls.baseStandoffMm
      : substrate.localStandoffGapMm(nominalXMm, nominalYMm);
  const localScanSpeedMmS =
    precomputedScanSpeedMmS ?? ctx.stageWindow.trajectory.speedAtXMm(nominalXMm);
  const satFrac = ladderEntry.hasSatellite
    ? clamp(ladderEntry.satShare, 0, 0.45)
    : 0;
  const mainVolPl = effVolPl * (1 - satFrac);

  const flight = integrateBallisticsCached(
    ctx.ballisticsCache,
    mainVolPl,
    effVelMS,
    localGapMm,
    localScanSpeedMmS,
    noz.wallDeflectionDeg
  );
  const driftMm =
    dirSign *
      ((localScanSpeedMmS * ctx.driftBaseDelayUs) / 1e6 +
        flight.netAeroLagUm * 0.001) -
    dirSign * ctx.feedforwardFlightOffsetMm;
  const actualXMm = nominalXMm + driftMm + totalAbcRowShiftUm * 0.001;
  const actualYMm =
    nominalYMm + (flight.lateralYShiftUm + yawYShiftUm) * 0.001;

  const dotWetting = evaluateWettingCached(ctx.wettingCache, mainVolPl, rowLagMs);
  const footUm = dotWetting.wetFootprintRadiusUm;

  const dxUm = (actualXMm - nominalXMm) * 1000;
  const dyUm = (actualYMm - nominalYMm) * 1000;
  ctx.sqErrSumUm2 += dxUm * dxUm + dyUm * dyUm;
  ctx.errCount += 1;

  const rFootMm = footUm * 0.001;
  const overX = (actualXMm < 0 ? -actualXMm : actualXMm) + rFootMm - ctx.dieHalfX;
  const overY = (actualYMm < 0 ? -actualYMm : actualYMm) + rFootMm - ctx.dieHalfY;
  const overhangUm =
    (overX > overY ? (overX > 0 ? overX : 0) : overY > 0 ? overY : 0) * 1000;
  const inKeep = overhangUm > 0.5;
  if (inKeep) {
    ctx.keepoutViolationCount += 1;
    if (overhangUm > ctx.maxKeepoutOverhangUm) ctx.maxKeepoutOverhangUm = overhangUm;
  }

  ctx.rawDots.push({
    id: ctx.dotId++,
    nozzleIndex: nozzleIdx,
    phase: noz.phase,
    row: noz.row,
    abcShiftUm: totalAbcRowShiftUm + driftMm * 1000,
    yawYShiftUm,
    xMm: actualXMm,
    yMm: actualYMm,
    nominalXMm,
    nominalYMm,
    footprintRadiusUm: footUm,
    dryRadiusUm: dotWetting.dryFootprintRadiusUm,
    dryThicknessNm: dotWetting.dryFilmThicknessNm,
    volumePl: mainVolPl,
    dryVolumePl: dotWetting.dryVolumePl,
    dpd: fireDpd,
    passIndex: p,
    direction,
    zone: inKeep ? 'keepout_spill' : inTrench ? 'deep_trench' : 'shallow_mesa',
    isSatellite: false,
    inKeepout: inKeep,
    standoffGapMm: localGapMm,
    flightTimeUs: flight.flightTimeUs,
  });

  let yBinIdx = ((actualYMm + ctx.fieldHalfY) * ctx.yBinsScale) | 0;
  if (yBinIdx < 0) yBinIdx = 0;
  else if (yBinIdx > ctx.yBinsMaxIdx) yBinIdx = ctx.yBinsMaxIdx;
  ctx.yBins[yBinIdx] += mainVolPl;

  if (ctx.useSyntheticGrid) {
    const cellIdx = r * ctx.nCols + c;
    const z = ctx.siteZone[cellIdx];
    if (z === 1) {
      ctx.siteDose[cellIdx] += mainVolPl;
      ctx.sumFootTrenchUm += footUm;
      ctx.countFootTrench += 1;
    } else if (z === 2) {
      ctx.siteDose[cellIdx] += mainVolPl;
      ctx.sumFootMesaUm += footUm;
      ctx.countFootMesa += 1;
    }
  } else {
    const siteKey = r * 10000 + c;
    const targetMap = inTrench ? ctx.trenchSiteDoseMap : ctx.mesaSiteDoseMap;
    targetMap.set(siteKey, (targetMap.get(siteKey) ?? 0) + mainVolPl);
  }

  if (ladderEntry.hasSatellite && effVolPl * satFrac > 0.04) {
    const sVol = effVolPl * satFrac;
    const satFlight = integrateBallisticsCached(
      ctx.ballisticsCache,
      sVol,
      effVelMS * 0.55,
      localGapMm,
      localScanSpeedMmS,
      noz.wallDeflectionDeg * 1.35
    );
    const satDriftMm =
      dirSign *
        ((localScanSpeedMmS * ctx.driftBaseDelayUs) / 1e6 +
          satFlight.netAeroLagUm * 0.001) -
      dirSign * ctx.feedforwardFlightOffsetMm;
    const satX = nominalXMm + satDriftMm + totalAbcRowShiftUm * 0.001;
    const satY =
      nominalYMm + (satFlight.lateralYShiftUm + yawYShiftUm) * 0.001;
    const satWetting = evaluateWettingCached(ctx.wettingCache, sVol, rowLagMs);
    const satRFootMm = satWetting.wetFootprintRadiusUm * 0.001;
    const satOverX = (satX < 0 ? -satX : satX) + satRFootMm - ctx.dieHalfX;
    const satOverY = (satY < 0 ? -satY : satY) + satRFootMm - ctx.dieHalfY;
    const satOverhangUm =
      (satOverX > satOverY
        ? satOverX > 0
          ? satOverX
          : 0
        : satOverY > 0
          ? satOverY
          : 0) * 1000;
    const satInKeep = satOverhangUm > 0.5;
    if (satInKeep) {
      ctx.keepoutViolationCount += 1;
      if (satOverhangUm > ctx.maxKeepoutOverhangUm) {
        ctx.maxKeepoutOverhangUm = satOverhangUm;
      }
    }

    ctx.satelliteArtifactCount += 1;
    ctx.rawDots.push({
      id: ctx.dotId++,
      nozzleIndex: nozzleIdx,
      phase: noz.phase,
      row: noz.row,
      abcShiftUm: totalAbcRowShiftUm + satDriftMm * 1000,
      yawYShiftUm,
      xMm: satX,
      yMm: satY,
      nominalXMm,
      nominalYMm,
      footprintRadiusUm: satWetting.wetFootprintRadiusUm,
      dryRadiusUm: satWetting.dryFootprintRadiusUm,
      dryThicknessNm: satWetting.dryFilmThicknessNm,
      volumePl: sVol,
      dryVolumePl: satWetting.dryVolumePl,
      dpd: fireDpd,
      passIndex: p,
      direction,
      zone: satInKeep
        ? 'keepout_spill'
        : inTrench
          ? 'deep_trench'
          : 'shallow_mesa',
      isSatellite: true,
      inKeepout: satInKeep,
      standoffGapMm: localGapMm,
      flightTimeUs: satFlight.flightTimeUs,
    });
  }
}

function computeZoneUniformityCvPct(
  siteDoseMap: Map<number, number>,
  wY: number,
  wX: number,
  smoothNeighbors: boolean,
  jitterPerPassCv: number,
  pitchBeatProxyPct: number,
  yawYsplitUm: number
): number {
  if (siteDoseMap.size < 2) {
    return clamp(jitterPerPassCv + pitchBeatProxyPct + yawYsplitUm * 0.35, 0, 60);
  }
  const vals: number[] = [];
  if (
    smoothNeighbors &&
    (wY > 0 || wX > 0)
  ) {
    for (const [key, v] of siteDoseMap.entries()) {
      const r = Math.floor(key / 10000);
      const c = key - r * 10000;
      let num = v;
      let den = 1.0;
      if (wY > 0) {
        const up = siteDoseMap.get((r + 1) * 10000 + c);
        if (up !== undefined) {
          num += wY * up;
          den += wY;
        }
        const dn = siteDoseMap.get((r - 1) * 10000 + c);
        if (dn !== undefined) {
          num += wY * dn;
          den += wY;
        }
      }
      if (wX > 0) {
        const rt = siteDoseMap.get(r * 10000 + (c + 1));
        if (rt !== undefined) {
          num += wX * rt;
          den += wX;
        }
        const lt = siteDoseMap.get(r * 10000 + (c - 1));
        if (lt !== undefined) {
          num += wX * lt;
          den += wX;
        }
      }
      vals.push(num / den);
    }
  } else {
    for (const v of siteDoseMap.values()) vals.push(v);
  }

  let mean = 0;
  for (let i = 0; i < vals.length; i += 1) mean += vals[i];
  mean /= vals.length;
  if (mean <= 1e-9) {
    return clamp(jitterPerPassCv + pitchBeatProxyPct + yawYsplitUm * 0.35, 0, 60);
  }
  let variance = 0;
  for (let i = 0; i < vals.length; i += 1) {
    const diff = vals[i] - mean;
    variance += diff * diff;
  }
  const sampleCv = (Math.sqrt(variance / vals.length) / mean) * 100;
  return clamp(
    Math.hypot(sampleCv, jitterPerPassCv) + pitchBeatProxyPct + yawYsplitUm * 0.35,
    0,
    60.0
  );
}

function computeGridZoneUniformityCvPct(
  siteZone: Uint8Array,
  siteDose: Float64Array,
  nRows: number,
  nCols: number,
  targetZone: 1 | 2,
  siteCount: number,
  wY: number,
  wX: number,
  smoothNeighbors: boolean,
  jitterPerPassCv: number,
  pitchBeatProxyPct: number,
  yawYsplitUm: number
): number {
  if (siteCount < 2) {
    return clamp(jitterPerPassCv + pitchBeatProxyPct + yawYsplitUm * 0.35, 0, 60);
  }
  const vals = new Float64Array(siteCount);
  let k = 0;
  const doSmooth = smoothNeighbors && (wY > 0 || wX > 0);
  for (let r = 0; r < nRows; r += 1) {
    const rowOff = r * nCols;
    for (let c = 0; c < nCols; c += 1) {
      const idx = rowOff + c;
      if (siteZone[idx] !== targetZone) continue;
      let val = siteDose[idx];
      if (doSmooth) {
        let num = val;
        let den = 1.0;
        if (wY > 0) {
          if (r + 1 < nRows && siteZone[idx + nCols] === targetZone) {
            num += wY * siteDose[idx + nCols];
            den += wY;
          }
          if (r > 0 && siteZone[idx - nCols] === targetZone) {
            num += wY * siteDose[idx - nCols];
            den += wY;
          }
        }
        if (wX > 0) {
          if (c + 1 < nCols && siteZone[idx + 1] === targetZone) {
            num += wX * siteDose[idx + 1];
            den += wX;
          }
          if (c > 0 && siteZone[idx - 1] === targetZone) {
            num += wX * siteDose[idx - 1];
            den += wX;
          }
        }
        val = num / den;
      }
      vals[k++] = val;
    }
  }

  let mean = 0;
  for (let i = 0; i < k; i += 1) mean += vals[i];
  mean /= k;
  if (mean <= 1e-9) {
    return clamp(jitterPerPassCv + pitchBeatProxyPct + yawYsplitUm * 0.35, 0, 60);
  }
  let variance = 0;
  for (let i = 0; i < k; i += 1) {
    const diff = vals[i] - mean;
    variance += diff * diff;
  }
  const sampleCv = (Math.sqrt(variance / k) / mean) * 100;
  return clamp(
    Math.hypot(sampleCv, jitterPerPassCv) + pitchBeatProxyPct + yawYsplitUm * 0.35,
    0,
    60.0
  );
}

/**
 * Domain 06 (`domains/ballistics`): Pure 3D Gap Aerodynamic Flight & Dot-Matrix Synthesizer.
 * Consumes pre-solved orthogonal domain states via contracts ONLY (zero sibling-domain imports).
 */
export function solveBallisticsWithDomains(
  preset: PrintheadPreset,
  controls: TwinControlState,
  scale1: Scale1AcousticsResult,
  scale2: Scale2ManifoldResult,
  substrate: SubstrateFieldGeometry,
  swathPlan: SwathPlanSpec,
  stageWindow: StageMotionWindowResult,
  triggerSync: TriggerSyncResult
): Scale4BallisticsResult {
  const rho = preset.fluid.density_kg_m3;
  const pitchUm = scale2.imperialPitchUm;
  const pitchMm = pitchUm / 1000;
  const rows = Math.max(1, preset.geometry.rows);
  const { singleRowMode, passCount, colSpacingMm, nCols, nRows } = swathPlan;
  const rowPitchMm = swathPlan.rowPitchMm ?? pitchMm;
  const rowPitchUm = rowPitchMm * 1000;
  const isHexLattice = swathPlan.latticeMode === 'hex';
  const abcComp = controls.abcPhaseCompensation ?? true;
  const rowTimingTrimUm = controls.rowTimingTrimUm ?? 0;
  const interRowVelPct = controls.interRowVelocityDeltaPct ?? 0;
  const activeConcurrencyRatio = clamp(controls.activeConcurrencyPct / 100, 0, 1);
  const interRowArrivalLagMs = !singleRowMode && rows > 1 ? scale2.interRowArrivalLagMs : 0;

  const {
    fieldHalfX,
    fieldHalfY,
    isInsideDeepTrench,
    distanceToKeepoutBorderUm,
  } = substrate;

  // When customFieldSizeMm is explicitly specified, derive die keepout bounds from it
  // so full-field physical-pitch BMP dots are not falsely flagged as keepout_spill.
  const hasCustomField =
    controls.customFieldSizeMm !== undefined &&
    Number.isFinite(controls.customFieldSizeMm[0]) &&
    controls.customFieldSizeMm[0] > 0 &&
    Number.isFinite(controls.customFieldSizeMm[1]) &&
    controls.customFieldSizeMm[1] > 0;
  const dieHalfX = hasCustomField ? controls.customFieldSizeMm![0] * 0.5 : substrate.dieHalfX;
  const dieHalfYEffective = hasCustomField
    ? controls.customFieldSizeMm![1] * 0.5
    : substrate.dieHalfY;

  const nomDropVolPl = Math.max(0.2, scale1.mainDropVolumePl);
  const nomDropVelMS = Math.max(0.5, scale1.initialVelocityMS);

  const nomBallistics = integrateDropletBallistics(
    nomDropVolPl,
    nomDropVelMS,
    controls.baseStandoffMm,
    controls.scanSpeedMmS,
    rho
  );
  const bowBallistics = integrateDropletBallistics(
    nomDropVolPl,
    nomDropVelMS,
    controls.baseStandoffMm + controls.waferBowUm / 1000,
    controls.scanSpeedMmS,
    rho
  );
  const satBallistics = scale1.hasSatellite
    ? integrateDropletBallistics(
        scale1.satelliteVolumePl,
        scale1.satelliteVelocityMS,
        controls.baseStandoffMm,
        controls.scanSpeedMmS,
        rho
      )
    : null;

  let interRowVelocityCombUm = 0;
  if (!singleRowMode && rows > 1 && Math.abs(interRowVelPct) > 0.01) {
    const row1VelMS = Math.max(
      0.5,
      scale1.initialVelocityMS * clamp(1 + interRowVelPct / 100, 0.72, 1.28)
    );
    const row1Ballistics = integrateDropletBallistics(
      nomDropVolPl,
      row1VelMS,
      controls.baseStandoffMm,
      controls.scanSpeedMmS,
      rho
    );
    interRowVelocityCombUm = Math.abs(
      row1Ballistics.netAeroLagUm - nomBallistics.netAeroLagUm
    );
  }

  const representativeArrayVolPl =
    scale1.mainDropVolumePl * scale2.thermalVolumeGainFactor;
  const nomWetting = substrate.evaluateDropletWetting(representativeArrayVolPl, {
    activeConcurrencyRatio,
    interRowLagMs: 0,
  });
  const row1Wetting =
    !singleRowMode && rows > 1
      ? substrate.evaluateDropletWetting(representativeArrayVolPl, {
          activeConcurrencyRatio,
          interRowLagMs: interRowArrivalLagMs,
        })
      : nomWetting;

  const nominalFootprintUm = nomWetting.wetFootprintRadiusUm;
  const interRowPinningAsymmetryPct = row1Wetting.interRowPinningProgress * 100;

  const { yawYsplitUm, oddEvenPitchPairUm, swathXTiltPeakUm } = stageWindow;
  const interRowCoalescenceRisk =
    !singleRowMode && rows > 1 && 2 * nominalFootprintUm > oddEvenPitchPairUm[0];

  const rowRegistrationShiftUm =
    !singleRowMode && rows > 1
      ? Math.abs(triggerSync.baseEncoderRowHalfShiftUm + rowTimingTrimUm * 0.5) +
        interRowVelocityCombUm * 0.5
      : 0;

  const rawDots: LandedDropletPoint[] = [];
  const yBins = new Float64Array(40);
  const useSyntheticGrid = swathPlan.patternSource === 'synthetic';
  const siteZone = useSyntheticGrid ? new Uint8Array(nRows * nCols) : new Uint8Array(0);
  const siteDose = useSyntheticGrid ? new Float64Array(nRows * nCols) : new Float64Array(0);
  let trenchSiteCount = 0;
  let mesaSiteCount = 0;
  const trenchSiteDoseMap = new Map<number, number>();
  const mesaSiteDoseMap = new Map<number, number>();

  if (useSyntheticGrid) {
    const dieHalfYLocal = substrate.dieHalfY;
    const trenchHalfX = dieHalfX - substrate.collarWidthMm;
    const trenchHalfY = dieHalfYLocal - substrate.collarWidthMm;
    for (let r = 0; r < nRows; r += 1) {
      const y0 = -fieldHalfY + r * rowPitchMm;
      const absY0 = y0 < 0 ? -y0 : y0;
      if (absY0 > fieldHalfY || absY0 > dieHalfYLocal) continue;
      const distYUm = (dieHalfYLocal - absY0) * 1000;
      if (distYUm < 45) continue;
      const dyStep = Math.abs(absY0 - trenchHalfY);
      if (dyStep < rowPitchMm) continue;
      const inTrenchY = absY0 <= trenchHalfY;
      const hexOffsetMm = isHexLattice && (r & 1) === 1 ? 0.5 * colSpacingMm : 0;
      const rowOff = r * nCols;
      for (let c = 0; c < nCols; c += 1) {
        const x0 = -fieldHalfX + c * colSpacingMm + hexOffsetMm;
        const absX0 = x0 < 0 ? -x0 : x0;
        if (absX0 > fieldHalfX - 0.05 || absX0 > dieHalfX) continue;
        if ((dieHalfX - absX0) * 1000 < 45) continue;
        if (Math.abs(absX0 - trenchHalfX) < rowPitchMm) continue;
        if (inTrenchY && absX0 <= trenchHalfX) {
          siteZone[rowOff + c] = 1;
          trenchSiteCount += 1;
        } else {
          siteZone[rowOff + c] = 2;
          mesaSiteCount += 1;
        }
      }
    }
  }

  const effectiveFieldHalfY = swathPlan.bmpSummary
    ? Math.max(fieldHalfY, swathPlan.bmpSummary.physicalSpanYMm * 0.52)
    : fieldHalfY;

  const emitCtx: AeroEmitCtx = {
    controls,
    scale1,
    stageWindow,
    substrate,
    rawDots,
    yBins,
    yBinsScale: yBins.length / (2 * effectiveFieldHalfY),
    yBinsMaxIdx: yBins.length - 1,
    useSyntheticGrid,
    siteZone,
    siteDose,
    trenchSiteDoseMap,
    mesaSiteDoseMap,
    ballisticsCache: {
      num: new Map<number, DropletBallisticsSample>(),
      str: new Map<string, DropletBallisticsSample>(),
      fastKeys: new Float64Array(64).fill(-1),
      fastVals: new Array(64),
      rho,
      mruVol: -1,
      mruVel: -1,
      mruGap: -1,
      mruSpd: -1,
      mruLat: -999,
      mruVal: undefined,
    },
    wettingCache: {
      num: new Map<number, DropletWettingSample>(),
      str: new Map<string, DropletWettingSample>(),
      fastKeys: new Float64Array(64).fill(-1),
      fastVals: new Array(64),
      substrate,
      activeConcurrencyRatio,
      mruVol: -1,
      mruLag: -1,
      mruVal: undefined,
    },
    fieldHalfY: effectiveFieldHalfY,
    dieHalfX,
    dieHalfY: dieHalfYEffective,
    nCols,
    maxLadderIdx: Math.max(0, scale1.dpdLadder.length - 1),
    hasJitter:
      scale1.isJetting &&
      scale1.thresholdJitterCvPct > 1e-9 &&
      scale1.thresholdJitterCvPct < 50,
    jitterScale: 2 * (scale1.thresholdJitterCvPct / 100),
    driftBaseDelayUs:
      triggerSync.electronicTriggerDelayUs +
      (abcComp ? triggerSync.meanPhaseDelayUs : 0),
    feedforwardFlightOffsetMm: controls.ballisticFeedforward
      ? triggerSync.feedforwardFlightOffsetMm
      : 0,
    dotId: 0,
    sqErrSumUm2: 0,
    errCount: 0,
    maxKeepoutOverhangUm: 0,
    keepoutViolationCount: 0,
    satelliteArtifactCount: 0,
    sumFootTrenchUm: 0,
    countFootTrench: 0,
    sumFootMesaUm: 0,
    countFootMesa: 0,
  };

  if (swathPlan.patternSource === 'imported_job') {
    const events = swathPlan.importedJobEvents ?? [];
    for (const ev of events) {
      if (ev.dpd <= 0) continue;
      const nozzleIdx = clamp(
        Math.round(ev.nozzleIndex),
        0,
        preset.geometry.nozzle_count - 1
      );
      const noz = scale2.nozzles[nozzleIdx];
      if (!noz || !noz.isEnabledForPattern || noz.faultType === 'dead' || !scale1.isJetting) {
        continue;
      }

      const nominalXMm = columnTickToNominalXMm(
        ev.columnTick,
        dieHalfX,
        triggerSync.encoderGridStepUm
      );
      const nominalYMm =
        nozzleIndexToNominalYMm(nozzleIdx, preset.geometry.nozzle_count, pitchMm) +
        ev.ySubpixelShiftUm / 1000;
      const dirSign: 1 | -1 = ev.direction === '-X' ? -1 : 1;
      const { yawXShiftUm, yawYShiftUm } = stageWindow.projectNozzleYawOffset(
        noz.row,
        nominalYMm
      );
      const totalAbcRowShiftUm =
        triggerSync.computeAlongScanTriggerShiftUm(noz.phase, noz.row, dirSign) +
        yawXShiftUm;
      const rowLagMs =
        !singleRowMode && rows > 1 && noz.row > 0
          ? noz.row * interRowArrivalLagMs
          : 0;

      emitLandedDropPair(
        emitCtx,
        nozzleIdx,
        noz,
        nozzleIdx,
        ev.columnTick,
        ev.passIndex,
        ev.direction,
        dirSign,
        nominalXMm,
        nominalYMm,
        ev.dpd,
        isInsideDeepTrench(nominalXMm, nominalYMm),
        yawYShiftUm,
        totalAbcRowShiftUm,
        rowLagMs
      );
    }
  } else {
    const colNominalXEven = new Float64Array(nCols);
    const colScanSpeedEven = new Float64Array(nCols);
    const colValidEven = new Uint8Array(nCols);
    const colDistXUmEven = new Float64Array(nCols);
    const colInTrenchXEven = new Uint8Array(nCols);

    const colNominalXOdd = isHexLattice ? new Float64Array(nCols) : colNominalXEven;
    const colScanSpeedOdd = isHexLattice ? new Float64Array(nCols) : colScanSpeedEven;
    const colValidOdd = isHexLattice ? new Uint8Array(nCols) : colValidEven;
    const colDistXUmOdd = isHexLattice ? new Float64Array(nCols) : colDistXUmEven;
    const colInTrenchXOdd = isHexLattice ? new Uint8Array(nCols) : colInTrenchXEven;

    const xBoundLimit = swathPlan.bmpSummary
      ? Math.max(fieldHalfX * 1.45, swathPlan.bmpSummary.physicalSpanXMm * 0.55 + 1.0)
      : fieldHalfX - 0.05;
    const yBoundLimit = swathPlan.bmpSummary
      ? Math.max(fieldHalfY * 1.45, swathPlan.bmpSummary.physicalSpanYMm * 0.55 + 1.0)
      : fieldHalfY;
    const dieHalfY = dieHalfYEffective;
    const trenchHalfX = dieHalfX - substrate.collarWidthMm;
    const trenchHalfY = dieHalfY - substrate.collarWidthMm;
    const snapCoarseY =
      !controls.moireFreeStepping &&
      !isHexLattice &&
      controls.targetMeanPitchUm === undefined;

    for (const passDesc of swathPlan.passes) {
      const {
        passIndex: p,
        logicalPass,
        rowInterleaveSubPass,
        direction,
        dirSign,
        subpixelShiftUm,
        xShiftPassMm,
      } = passDesc;

      for (let c = 0; c < nCols; c += 1) {
        const nx = swathPlan.resolveNominalXMm
          ? swathPlan.resolveNominalXMm(c, xShiftPassMm, 0)
          : -fieldHalfX + c * colSpacingMm + xShiftPassMm;
        colNominalXEven[c] = nx;
        const absX = Math.abs(nx);
        if (absX > xBoundLimit || (!swathPlan.bmpSummary && absX > dieHalfX)) {
          colValidEven[c] = 0;
        } else {
          colValidEven[c] = 1;
          colScanSpeedEven[c] = stageWindow.trajectory.speedAtXMm(nx);
          colDistXUmEven[c] = Math.max(0, dieHalfX - absX) * 1000;
          colInTrenchXEven[c] = absX <= trenchHalfX ? 1 : 0;
        }

        if (isHexLattice) {
          const nxOdd = swathPlan.resolveNominalXMm
            ? swathPlan.resolveNominalXMm(c, xShiftPassMm, 1)
            : -fieldHalfX + (c + 0.5) * colSpacingMm + xShiftPassMm;
          colNominalXOdd[c] = nxOdd;
          const absXOdd = Math.abs(nxOdd);
          if (absXOdd > xBoundLimit || (!swathPlan.bmpSummary && absXOdd > dieHalfX)) {
            colValidOdd[c] = 0;
          } else {
            colValidOdd[c] = 1;
            colScanSpeedOdd[c] = stageWindow.trajectory.speedAtXMm(nxOdd);
            colDistXUmOdd[c] = Math.max(0, dieHalfX - absXOdd) * 1000;
            colInTrenchXOdd[c] = absXOdd <= trenchHalfX ? 1 : 0;
          }
        }
      }

      for (let r = 0; r < nRows; r += 1) {
        if (singleRowMode && r % rows !== rowInterleaveSubPass) continue;

        const nozzleIdx = swathPlan.resolveNozzleIndexForRow(r, passDesc);
        const noz = scale2.nozzles[nozzleIdx];
        if (!noz || !noz.isEnabledForPattern || noz.faultType === 'dead' || !scale1.isJetting) {
          continue;
        }

        let nominalYMm = swathPlan.resolveNominalYMm
          ? swathPlan.resolveNominalYMm(r, subpixelShiftUm)
          : -fieldHalfY + r * rowPitchMm + subpixelShiftUm / 1000;
        if (snapCoarseY) {
          nominalYMm = Math.round(nominalYMm / 0.025) * 0.025;
        }
        const absY = Math.abs(nominalYMm);
        if (!swathPlan.bmpSummary) {
          if (absY > fieldHalfY || absY > dieHalfY) continue;
        } else if (absY > yBoundLimit) {
          continue;
        }

        const { yawXShiftUm, yawYShiftUm } = stageWindow.projectNozzleYawOffset(
          noz.row,
          nominalYMm
        );
        const totalAbcRowShiftUm =
          triggerSync.computeAlongScanTriggerShiftUm(noz.phase, noz.row, dirSign) +
          yawXShiftUm;
        const rowLagMs =
          !singleRowMode && rows > 1 && noz.row > 0
            ? noz.row * interRowArrivalLagMs
            : 0;
        const rowDistYUm = Math.max(0, dieHalfY - absY) * 1000;
        const rowInTrenchY = !swathPlan.bmpSummary && absY <= trenchHalfY;

        const useOddHex = isHexLattice && (r & 1) === 1;
        const colNominalX = useOddHex ? colNominalXOdd : colNominalXEven;
        const colScanSpeed = useOddHex ? colScanSpeedOdd : colScanSpeedEven;
        const colValid = useOddHex ? colValidOdd : colValidEven;
        const colDistXUm = useOddHex ? colDistXUmOdd : colDistXUmEven;
        const colInTrenchX = useOddHex ? colInTrenchXOdd : colInTrenchXEven;

        for (let c = 0; c < nCols; c += 1) {
          if (colValid[c] === 0) continue;
          const nominalXMm = colNominalX[c];
          const inTrench = swathPlan.bmpSummary
            ? isInsideDeepTrench(nominalXMm, nominalYMm)
            : rowInTrenchY && colInTrenchX[c] === 1;
          const distUm = swathPlan.bmpSummary
            ? distanceToKeepoutBorderUm(nominalXMm, nominalYMm)
            : colDistXUm[c] < rowDistYUm
              ? colDistXUm[c]
              : rowDistYUm;
          const fireDpd = swathPlan.decideFireDpd(logicalPass, r, c, inTrench, distUm);
          if (fireDpd <= 0) continue;

          emitLandedDropPair(
            emitCtx,
            nozzleIdx,
            noz,
            r,
            c,
            p,
            direction,
            dirSign,
            nominalXMm,
            nominalYMm,
            fireDpd,
            inTrench,
            yawYShiftUm,
            totalAbcRowShiftUm,
            rowLagMs,
            colScanSpeed[c]
          );
        }
      }
    }
  }

  let levelingRoiDots: LandedDropletPoint[] | undefined;
  if (swathPlan.extractExactRoiFiringSites && scale1.isJetting) {
    const roiCenterXMm = controls.levelingRoiCenterMm?.[0] ?? 0;
    const roiCenterYMm = controls.levelingRoiCenterMm?.[1] ?? 0;
    const roiHalfMm = (controls.levelingPatchSizeMm ?? 0.8) * 0.5 + 0.35;
    const exactSites = swathPlan.extractExactRoiFiringSites(
      roiCenterXMm - roiHalfMm,
      roiCenterXMm + roiHalfMm,
      roiCenterYMm - roiHalfMm,
      roiCenterYMm + roiHalfMm
    );

    const roiDieHalfX = swathPlan.bmpSummary
      ? Math.max(dieHalfX, swathPlan.bmpSummary.physicalSpanXMm * 0.52)
      : dieHalfX;
    const roiDieHalfY = swathPlan.bmpSummary
      ? Math.max(dieHalfYEffective, swathPlan.bmpSummary.physicalSpanYMm * 0.52)
      : dieHalfYEffective;

    const exactRawDots: LandedDropletPoint[] = [];
    const roiEmitCtx: AeroEmitCtx = {
      ...emitCtx,
      dieHalfX: roiDieHalfX,
      dieHalfY: roiDieHalfY,
      rawDots: exactRawDots,
      yBins: new Float64Array(4),
      yBinsScale: 1,
      yBinsMaxIdx: 3,
      useSyntheticGrid: false,
      trenchSiteDoseMap: new Map<number, number>(),
      mesaSiteDoseMap: new Map<number, number>(),
      dotId: 1_000_000,
      sqErrSumUm2: 0,
      errCount: 0,
      maxKeepoutOverhangUm: 0,
      keepoutViolationCount: 0,
      satelliteArtifactCount: 0,
      sumFootTrenchUm: 0,
      countFootTrench: 0,
      sumFootMesaUm: 0,
      countFootMesa: 0,
    };

    for (let i = 0; i < exactSites.length; i += 1) {
      const site = exactSites[i];
      const noz = scale2.nozzles[site.nozzleIdx];
      if (!noz || !noz.isEnabledForPattern || noz.faultType === 'dead') continue;
      const { yawXShiftUm, yawYShiftUm } = stageWindow.projectNozzleYawOffset(
        noz.row,
        site.nominalYMm
      );
      const totalAbcRowShiftUm =
        triggerSync.computeAlongScanTriggerShiftUm(noz.phase, noz.row, site.dirSign) +
        yawXShiftUm;
      const rowLagMs =
        !singleRowMode && rows > 1 && noz.row > 0
          ? noz.row * interRowArrivalLagMs
          : 0;
      emitLandedDropPair(
        roiEmitCtx,
        site.nozzleIdx,
        noz,
        site.rawRow,
        site.rawCol,
        site.passIndex,
        site.direction,
        site.dirSign,
        site.nominalXMm,
        site.nominalYMm,
        site.dpd,
        isInsideDeepTrench(site.nominalXMm, site.nominalYMm),
        yawYShiftUm,
        totalAbcRowShiftUm,
        rowLagMs
      );
    }

    levelingRoiDots =
      scale1.regime === 'splash_atomization'
        ? mergeOverdriveSplashClusters(
            exactRawDots,
            nominalFootprintUm,
            pitchUm,
            substrate,
            activeConcurrencyRatio,
            interRowArrivalLagMs,
            singleRowMode,
            rows,
            roiDieHalfX,
            roiDieHalfY
          ).mergedDots
        : exactRawDots;
  }

  let dots = rawDots;
  let splashCoalescedCount = 0;
  let maxKeepoutOverhangUm = emitCtx.maxKeepoutOverhangUm;
  let keepoutViolationCount = emitCtx.keepoutViolationCount;
  let landingRmsErrorUm =
    emitCtx.errCount > 0 ? Math.sqrt(emitCtx.sqErrSumUm2 / emitCtx.errCount) : 0;
  let postMergeUseMapCv = false;
  const postMergeTrenchMap = new Map<number, number>();
  const postMergeMesaMap = new Map<number, number>();

  if (scale1.regime === 'splash_atomization') {
    const splashMerge = mergeOverdriveSplashClusters(
      rawDots,
      nominalFootprintUm,
      pitchUm,
      substrate,
      activeConcurrencyRatio,
      interRowArrivalLagMs,
      singleRowMode,
      rows,
      dieHalfX,
      dieHalfYEffective
    );
    dots = splashMerge.mergedDots;
    splashCoalescedCount = splashMerge.splashCoalescedCount;

    // Recompute keepout count/overhang, RMS error, yBins, and zone dose strictly from mergedDots
    yBins.fill(0);
    keepoutViolationCount = 0;
    maxKeepoutOverhangUm = 0;
    let mergedSqErrSumUm2 = 0;
    let mergedErrCount = 0;
    const invRowStep = 1 / Math.max(1e-4, rowPitchMm);
    const invColStep = 1 / Math.max(1e-4, colSpacingMm);
    postMergeUseMapCv = true;

    for (let i = 0; i < dots.length; i += 1) {
      const d = dots[i];
      if (d.inKeepout) {
        keepoutViolationCount += 1;
        const rMm = d.footprintRadiusUm * 0.001;
        const ovX = Math.abs(d.xMm) + rMm - dieHalfX;
        const ovY = Math.abs(d.yMm) + rMm - dieHalfYEffective;
        const ovUm = Math.max(0, ovX, ovY) * 1000;
        if (ovUm > maxKeepoutOverhangUm) maxKeepoutOverhangUm = ovUm;
      }
      if (!d.isSatellite) {
        const dxUm = (d.xMm - d.nominalXMm) * 1000;
        const dyUm = (d.yMm - d.nominalYMm) * 1000;
        mergedSqErrSumUm2 += dxUm * dxUm + dyUm * dyUm;
        mergedErrCount += 1;

        let yBinIdx = ((d.yMm + effectiveFieldHalfY) * emitCtx.yBinsScale) | 0;
        if (yBinIdx < 0) yBinIdx = 0;
        else if (yBinIdx > emitCtx.yBinsMaxIdx) yBinIdx = emitCtx.yBinsMaxIdx;
        yBins[yBinIdx] += d.volumePl;

        const rKey = Math.round((d.yMm + effectiveFieldHalfY) * invRowStep);
        const cKey = Math.round((d.xMm + fieldHalfX) * invColStep);
        const siteKey = rKey * 10000 + cKey;
        if (d.zone === 'deep_trench') {
          postMergeTrenchMap.set(siteKey, (postMergeTrenchMap.get(siteKey) ?? 0) + d.volumePl);
        } else if (d.zone === 'shallow_mesa') {
          postMergeMesaMap.set(siteKey, (postMergeMesaMap.get(siteKey) ?? 0) + d.volumePl);
        }
      }
    }
    landingRmsErrorUm =
      mergedErrCount > 0 ? Math.sqrt(mergedSqErrSumUm2 / mergedErrCount) : 0;
  }

  let binMean = 0;
  for (let i = 0; i < yBins.length; i += 1) binMean += yBins[i];
  binMean /= Math.max(1, yBins.length);
  let binVar = 0;
  for (let i = 0; i < yBins.length; i += 1) binVar += Math.pow(yBins[i] - binMean, 2);
  const rawMoireCv =
    binMean > 0 ? (Math.sqrt(binVar / yBins.length) / binMean) * 100 : 0;
  const yawMoirePenalty = yawYsplitUm * 0.55;
  const moireContrastPct = controls.moireFreeStepping
    ? clamp(rawMoireCv * 0.28 + yawMoirePenalty, 1.1, 35.0)
    : clamp(rawMoireCv * 0.85 + 14.5 + yawMoirePenalty, 15.0, 45.0);

  const pitchBeatProxyPct = controls.moireFreeStepping
    ? 0
    : clamp(rawMoireCv * 0.25, 0, 8.0);
  const jitterPerPassCv =
    scale1.isJetting && scale1.thresholdJitterCvPct < 50
      ? scale1.thresholdJitterCvPct / Math.sqrt(Math.max(1, passCount))
      : 0;
  const colSpacingUm = colSpacingMm * 1000;
  const meanFootTrenchUm =
    emitCtx.countFootTrench > 0
      ? emitCtx.sumFootTrenchUm / emitCtx.countFootTrench
      : nominalFootprintUm;
  const meanFootMesaUm =
    emitCtx.countFootMesa > 0
      ? emitCtx.sumFootMesaUm / emitCtx.countFootMesa
      : nominalFootprintUm;
  const wYTrench = clamp((meanFootTrenchUm / (0.5 * rowPitchUm) - 0.5) * 0.45, 0, 0.5);
  const wXTrench = clamp((meanFootTrenchUm / (0.5 * colSpacingUm) - 0.5) * 0.45, 0, 0.5);
  const wYMesa = clamp((meanFootMesaUm / (0.5 * rowPitchUm) - 0.5) * 0.45, 0, 0.5);
  const wXMesa = clamp((meanFootMesaUm / (0.5 * colSpacingUm) - 0.5) * 0.45, 0, 0.5);
  const smoothSyntheticLattice = swathPlan.patternSource === 'synthetic';

  const bowShiftPeakUm = Math.abs(
    bowBallistics.netAeroLagUm - nomBallistics.netAeroLagUm
  );
  const uncompZipperUm =
    2 *
    ((controls.scanSpeedMmS * triggerSync.electronicTriggerDelayUs) / 1000 +
      nomBallistics.netAeroLagUm);

  const aeroDecelPct =
    scale1.initialVelocityMS > 0.1
      ? clamp(
          ((scale1.initialVelocityMS - nomBallistics.impactVelocityMS) /
            scale1.initialVelocityMS) *
            100,
          0,
          95
        )
      : 0;

  const COV_N = 64;
  const covMask = new Uint8Array(COV_N * COV_N);
  let coveredCells = 0;
  const dieW = Math.max(0.1, 2 * dieHalfX);
  const dieH = Math.max(0.1, 2 * dieHalfYEffective);
  const dieHalfY = dieHalfYEffective;
  const covInvW = COV_N / dieW;
  const covInvH = COV_N / dieH;
  const covMaxIdx = COV_N - 1;

  const passStatsMap = new Map<
    number,
    {
      dropCount: number;
      activeNozzleMin: number;
      activeNozzleMax: number;
      dotsInPass: LandedDropletPoint[] | null;
    }
  >();
  const orderedPasses =
    swathPlan.patternSource !== 'imported_job' && scale1.regime !== 'splash_atomization';
  for (const passDesc of swathPlan.passes) {
    passStatsMap.set(passDesc.passIndex, {
      dropCount: 0,
      activeNozzleMin: Infinity,
      activeNozzleMax: -Infinity,
      dotsInPass: orderedPasses ? null : [],
    });
  }

  const COV_TOTAL = COV_N * COV_N;
  const stampDotCoverage = (d: LandedDropletPoint) => {
    if (coveredCells >= COV_TOTAL) return;
    const rMm = d.footprintRadiusUm > 5 ? d.footprintRadiusUm * 0.001 : 0.005;
    if (
      d.xMm + rMm >= -dieHalfX &&
      d.xMm - rMm <= dieHalfX &&
      d.yMm + rMm >= -dieHalfY &&
      d.yMm - rMm <= dieHalfY
    ) {
      const gx0 = clamp(Math.floor((d.xMm - rMm + dieHalfX) * covInvW), 0, covMaxIdx);
      const gx1 = clamp(Math.floor((d.xMm + rMm + dieHalfX) * covInvW), 0, covMaxIdx);
      const gy0 = clamp(Math.floor((d.yMm - rMm + dieHalfY) * covInvH), 0, covMaxIdx);
      const gy1 = clamp(Math.floor((d.yMm + rMm + dieHalfY) * covInvH), 0, covMaxIdx);
      for (let gy = gy0; gy <= gy1; gy += 1) {
        const rowOff = gy * COV_N;
        for (let gx = gx0; gx <= gx1; gx += 1) {
          if (covMask[rowOff + gx] === 0) {
            covMask[rowOff + gx] = 1;
            coveredCells += 1;
          }
        }
      }
    }
  };

  const passCovPctMap = new Map<number, number>();
  let curOrderedPassIdx = -1;
  let cachedPassKey = -1;
  let cachedPassStat:
    | {
        dropCount: number;
        activeNozzleMin: number;
        activeNozzleMax: number;
        dotsInPass: LandedDropletPoint[] | null;
      }
    | undefined;
  for (let i = 0; i < dots.length; i += 1) {
    const d = dots[i];
    if (d.passIndex !== cachedPassKey) {
      cachedPassKey = d.passIndex;
      cachedPassStat = passStatsMap.get(cachedPassKey);
    }
    const st = cachedPassStat;
    if (!st) continue;
    if (orderedPasses && d.passIndex !== curOrderedPassIdx) {
      if (curOrderedPassIdx >= 0) {
        passCovPctMap.set(
          curOrderedPassIdx,
          Number(((coveredCells / COV_TOTAL) * 100).toFixed(3))
        );
      }
      curOrderedPassIdx = d.passIndex;
    }
    st.dropCount += 1;
    if (d.nozzleIndex < st.activeNozzleMin) st.activeNozzleMin = d.nozzleIndex;
    if (d.nozzleIndex > st.activeNozzleMax) st.activeNozzleMax = d.nozzleIndex;
    if (orderedPasses) {
      if (coveredCells < COV_TOTAL) {
        const rMm = d.footprintRadiusUm > 5 ? d.footprintRadiusUm * 0.001 : 0.005;
        if (
          d.xMm + rMm >= -dieHalfX &&
          d.xMm - rMm <= dieHalfX &&
          d.yMm + rMm >= -dieHalfY &&
          d.yMm - rMm <= dieHalfY
        ) {
          let gx0 = ((d.xMm - rMm + dieHalfX) * covInvW) | 0;
          if (gx0 < 0) gx0 = 0;
          else if (gx0 > covMaxIdx) gx0 = covMaxIdx;
          let gx1 = ((d.xMm + rMm + dieHalfX) * covInvW) | 0;
          if (gx1 < 0) gx1 = 0;
          else if (gx1 > covMaxIdx) gx1 = covMaxIdx;
          let gy0 = ((d.yMm - rMm + dieHalfY) * covInvH) | 0;
          if (gy0 < 0) gy0 = 0;
          else if (gy0 > covMaxIdx) gy0 = covMaxIdx;
          let gy1 = ((d.yMm + rMm + dieHalfY) * covInvH) | 0;
          if (gy1 < 0) gy1 = 0;
          else if (gy1 > covMaxIdx) gy1 = covMaxIdx;
          for (let gy = gy0; gy <= gy1; gy += 1) {
            const rowOff = gy * COV_N;
            for (let gx = gx0; gx <= gx1; gx += 1) {
              if (covMask[rowOff + gx] === 0) {
                covMask[rowOff + gx] = 1;
                coveredCells += 1;
              }
            }
          }
        }
      }
    } else if (st.dotsInPass) {
      st.dotsInPass.push(d);
    }
  }
  if (orderedPasses && curOrderedPassIdx >= 0) {
    passCovPctMap.set(
      curOrderedPassIdx,
      Number(((coveredCells / (COV_N * COV_N)) * 100).toFixed(3))
    );
  }

  let runningCovPct = 0;
  const passSummaries: PassBallisticsSummary[] = swathPlan.passes.map((passDesc) => {
    const st = passStatsMap.get(passDesc.passIndex)!;
    let cumulativeCoveragePct: number;
    if (orderedPasses) {
      const recorded = passCovPctMap.get(passDesc.passIndex);
      if (recorded !== undefined) runningCovPct = recorded;
      cumulativeCoveragePct = runningCovPct;
    } else {
      for (const d of st.dotsInPass ?? []) {
        stampDotCoverage(d);
      }
      cumulativeCoveragePct = Number(((coveredCells / (COV_N * COV_N)) * 100).toFixed(3));
    }
    return {
      passIndex: passDesc.passIndex,
      direction: passDesc.direction,
      dropCount: st.dropCount,
      activeNozzleMin: st.dropCount > 0 ? st.activeNozzleMin : 0,
      activeNozzleMax: st.dropCount > 0 ? st.activeNozzleMax : 0,
      cumulativeCoveragePct,
    };
  });

  return {
    mainDropDiameterUm: nomBallistics.diameterUm,
    satelliteDiameterUm: satBallistics?.diameterUm ?? 0,
    nominalFlightTimeUs: nomBallistics.flightTimeUs,
    impactVelocityMS: nomBallistics.impactVelocityMS,
    aerodynamicDecelPct: aeroDecelPct,
    couetteDriftUm: nomBallistics.couetteEntrainmentUm,
    netAeroLagUm: nomBallistics.netAeroLagUm,
    bowInducedShiftPeakUm: bowShiftPeakUm,
    abcPhaseSpreadUm: triggerSync.abcPhaseSpreadUm,
    rowRegistrationShiftUm,
    interRowVelocityCombUm,
    yawYsplitUm,
    oddEvenPitchPairUm,
    interRowCoalescenceRisk,
    swathXTiltPeakUm,
    zipperPhaseErrorUm:
      (controls.ballisticFeedforward ? bowShiftPeakUm * 0.45 : uncompZipperUm) +
      (abcComp ? 0 : triggerSync.abcPhaseSpreadUm * 0.5) +
      interRowVelocityCombUm,
    footprintRadiusUm: nominalFootprintUm,
    wetFootprintRadiusUm: nomWetting.wetFootprintRadiusUm,
    dryFootprintRadiusUm: nomWetting.dryFootprintRadiusUm,
    dryFilmThicknessNm: nomWetting.dryFilmThicknessNm,
    evaporationLossPct: nomWetting.evaporationLossPct,
    interRowPinningAsymmetryPct,
    splashCoalescedCount,
    landingRmsErrorUm,
    keepoutOverhangUm: maxKeepoutOverhangUm,
    keepoutViolationCount,
    satelliteArtifactCount: emitCtx.satelliteArtifactCount,
    moireContrastPct,
    trenchCoverageCvPct:
      postMergeUseMapCv
        ? computeZoneUniformityCvPct(
            postMergeTrenchMap,
            wYTrench,
            wXTrench,
            smoothSyntheticLattice,
            jitterPerPassCv,
            pitchBeatProxyPct,
            yawYsplitUm
          )
        : useSyntheticGrid
          ? computeGridZoneUniformityCvPct(
              siteZone,
              siteDose,
              nRows,
              nCols,
              1,
              trenchSiteCount,
              wYTrench,
              wXTrench,
              smoothSyntheticLattice,
              jitterPerPassCv,
              pitchBeatProxyPct,
              yawYsplitUm
            )
          : computeZoneUniformityCvPct(
              trenchSiteDoseMap,
              wYTrench,
              wXTrench,
              smoothSyntheticLattice,
              jitterPerPassCv,
              pitchBeatProxyPct,
              yawYsplitUm
            ),
    mesaCoverageCvPct:
      postMergeUseMapCv
        ? computeZoneUniformityCvPct(
            postMergeMesaMap,
            wYMesa,
            wXMesa,
            smoothSyntheticLattice,
            jitterPerPassCv,
            pitchBeatProxyPct,
            yawYsplitUm
          )
        : useSyntheticGrid
          ? computeGridZoneUniformityCvPct(
              siteZone,
              siteDose,
              nRows,
              nCols,
              2,
              mesaSiteCount,
              wYMesa,
              wXMesa,
              smoothSyntheticLattice,
              jitterPerPassCv,
              pitchBeatProxyPct,
              yawYsplitUm
            )
          : computeZoneUniformityCvPct(
              mesaSiteDoseMap,
              wYMesa,
              wXMesa,
              smoothSyntheticLattice,
              jitterPerPassCv,
              pitchBeatProxyPct,
              yawYsplitUm
            ),
    passCount,
    fieldCycleTimeS: stageWindow.fieldCycleTimeS,
    interPassDelayS: stageWindow.fieldCycleTimeS / Math.max(1, passCount),
    passSummaries,
    dots,
    levelingRoiDots,
  };
}

/**
 * Concentration-Dependent Viscosity Model & Sequential Multi-Pass Leveling Stepper (Domain 06B).
 *
 * Implements:
 * 1. Bounded Krieger-Dougherty viscosity growth mu(phi(t)) as volatile solvent evaporates:
 *      phi(t) = phi_0 / (1 - f_evap * evapProgress(t))
 *      mu(phi) = mu_0 * ((1 - phi_0 / phi_max) / (1 - phi / phi_max))^2
 *    Normalized so mu(phi_0) === mu_0 identically at t = 0 and clamped safely below jamming.
 * 2. Sequential multi-pass capillary stepping:
 *      For each pass k = 0 .. P-1:
 *        (a) Deposit pass k spherical caps onto the evolving height field h(x,y)
 *        (b) Update cluster connectivity & measure pre-leveling PV
 *        (c) If k < P-1 and interPassDelayMs > 0, evolve coalesced clusters via 2D DCT-II
 *            Orchard operator over dt = interPassDelayMs with mu(phi(t_k)) while conserving volume.
 */

import type {
  PassLevelingStepSummary,
  LevelingViscosityModel,
} from '../../contracts/index.ts';
import { clamp } from '../sharedPrimitives.ts';
import { dct2d, idct2d } from './fft2d.ts';

const PHI_MAX_PACKING = 0.64;
const MAX_PHI_RATIO = 0.92;

// 16-point symmetric Gauss-Legendre positive nodes and weights on [-1, 1]
const GL16_X = [
  0.09501250983763744,
  0.2816035507792589,
  0.4580167776572274,
  0.6178762444026437,
  0.755404408355003,
  0.8656312023878317,
  0.9445750230732326,
  0.9894009349916499,
] as const;

const GL16_W = [
  0.1894506104550685,
  0.1826034150449236,
  0.16915651939500254,
  0.14959598881657674,
  0.12462897125553387,
  0.09515851168249279,
  0.06225352393864789,
  0.027152459411754095,
] as const;

export interface ConcentrationViscosityResult {
  solidsFraction: number;
  effectiveViscosityMpaS: number;
  viscosityRatio: number;
}

/**
 * Evaluates bounded Krieger-Dougherty effective viscosity mu(phi(t)) during evaporative drying.
 * Guarantees mu(t=0) === mu0MpaS, monotonic non-decreasing growth with evapProgress, and finite bounds.
 */
export function computeConcentrationViscosityMpaS(
  mu0MpaS: number,
  nonVolatileSolidsRatio: number,
  evapProgress: number,
  finalEvapLossRatio: number,
  phiMax = PHI_MAX_PACKING
): ConcentrationViscosityResult {
  const safeMu0 = Math.max(0.1, mu0MpaS);
  const safeProgress = clamp(evapProgress, 0, 1);
  const safeEvapLoss = clamp(finalEvapLossRatio, 0, 0.94);

  // Non-volatile (UV / 100% solids) ink does not concentrate via solvent evaporation
  if (nonVolatileSolidsRatio >= 0.9999 || safeEvapLoss <= 1e-6) {
    return {
      solidsFraction: clamp(nonVolatileSolidsRatio, 0.01, 1.0),
      effectiveViscosityMpaS: safeMu0,
      viscosityRatio: 1.0,
    };
  }

  // Map nominal solids mass/volume ratio into pre-jamming effective volume fraction phi_0
  const phi0 = clamp(nonVolatileSolidsRatio * 0.52, 0.02, phiMax * 0.82);
  const remainingFrac = Math.max(0.08, 1 - safeEvapLoss * safeProgress);
  const phiRaw = phi0 / remainingFrac;
  const phiClamped = Math.min(phiRaw, phiMax * MAX_PHI_RATIO);

  const denom0 = Math.max(0.08, 1 - phi0 / phiMax);
  const denomT = Math.max(0.08, 1 - phiClamped / phiMax);
  const ratio = clamp((denom0 / denomT) * (denom0 / denomT), 1.0, 250.0);

  return {
    solidsFraction: clamp(nonVolatileSolidsRatio / remainingFrac, nonVolatileSolidsRatio, 1.0),
    effectiveViscosityMpaS: safeMu0 * ratio,
    viscosityRatio: ratio,
  };
}

function gl16IntegrateKriegerIntervalMs(
  aMs: number,
  bMs: number,
  mu0MpaS: number,
  nonVolatileSolidsRatio: number,
  safeHalfLifeMs: number,
  finalEvapLossRatio: number
): number {
  const half = 0.5 * (bMs - aMs);
  if (half <= 0) return 0;
  const mid = 0.5 * (aMs + bMs);
  let sum = 0;
  for (let i = 0; i < GL16_X.length; i += 1) {
    const dx = half * GL16_X[i];
    const sNeg = mid - dx;
    const sPos = mid + dx;
    const eNeg = 1 - Math.exp(-sNeg / safeHalfLifeMs);
    const ePos = 1 - Math.exp(-sPos / safeHalfLifeMs);
    const rNeg = computeConcentrationViscosityMpaS(
      mu0MpaS,
      nonVolatileSolidsRatio,
      eNeg,
      finalEvapLossRatio
    ).viscosityRatio;
    const rPos = computeConcentrationViscosityMpaS(
      mu0MpaS,
      nonVolatileSolidsRatio,
      ePos,
      finalEvapLossRatio
    ).viscosityRatio;
    sum += GL16_W[i] * (1 / rNeg + 1 / rPos);
  }
  return half * sum;
}

/**
 * Integrates effective mobility time tau_eff = integral_{tStart}^{tEnd} (mu_0 / mu(s)) ds [ms]
 * via 16-point Gauss-Legendre quadrature (split at 12 * tau_pin to resolve steep early drying).
 * Strictly non-decreasing in tEnd and smoothly approaches Infinity as tEnd -> Infinity
 * (consistent with bounded K-D viscosity ratio <= 250), eliminating un-leveling & jump artifacts.
 */
export function integrateKriegerMobilityMs(
  tStartMs: number,
  tEndMs: number,
  mu0MpaS: number,
  nonVolatileSolidsRatio: number,
  pinningHalfLifeMs: number,
  finalEvapLossRatio: number
): number {
  const aMs = Math.max(0, Number.isFinite(tStartMs) ? tStartMs : 0);
  if (Number.isNaN(tEndMs) || tEndMs <= aMs) return 0;
  if (!Number.isFinite(tEndMs)) return Infinity;
  if (nonVolatileSolidsRatio >= 0.9999 || finalEvapLossRatio <= 1e-6) {
    return tEndMs - aMs;
  }

  const safeHalfLifeMs = Math.max(5, pinningHalfLifeMs);
  const kneeMs = 12 * safeHalfLifeMs;
  if (aMs < kneeMs && tEndMs > kneeMs) {
    return (
      gl16IntegrateKriegerIntervalMs(
        aMs,
        kneeMs,
        mu0MpaS,
        nonVolatileSolidsRatio,
        safeHalfLifeMs,
        finalEvapLossRatio
      ) +
      gl16IntegrateKriegerIntervalMs(
        kneeMs,
        tEndMs,
        mu0MpaS,
        nonVolatileSolidsRatio,
        safeHalfLifeMs,
        finalEvapLossRatio
      )
    );
  }
  return gl16IntegrateKriegerIntervalMs(
    aMs,
    tEndMs,
    mu0MpaS,
    nonVolatileSolidsRatio,
    safeHalfLifeMs,
    finalEvapLossRatio
  );
}

export interface SequentialPassDepositCallbacks {
  gridN: number;
  totalPixels: number;
  k4Grid: Float64Array;
  gammaMnM: number;
  mu0MpaS: number;
  pinningHalfLifeMs: number;
  nonVolatileSolidsRatio: number;
  finalEvapLossRatio: number;
  interPassDelayMs: number;
  viscosityModel: LevelingViscosityModel;
  /** Number of ROI drops */
  dropCount: number;
  /** Pass index for each ROI drop i in 0..dropCount-1 */
  dropPassIndex: Int32Array;
  /** Optional causal spatial-hash registration invoked per drop as its pass lands */
  onRegisterPassDrop?: (i: number) => void;
  /** Deposits single ROI drop i into hNm and updates pixelDotOwner / Union-Find */
  depositSingleDrop: (i: number, hNm: Float32Array, pixelDotOwner: Int32Array) => void;
  /** Union-Find root lookup & component size */
  findRoot: (x: number) => number;
  getRootSize: (root: number) => number;
}

export interface SequentialPassResult {
  h0Nm: Float32Array;
  pixelDotOwner: Int32Array;
  effectiveViscosityMpaS: number;
  elapsedInterPassMs: number;
  passEvolutionSummary: PassLevelingStepSummary[];
}

/**
 * Steps through passes sequentially: deposit pass k -> evolve Orchard DCT-II over interPassDelayMs
 * with concentration-dependent viscosity -> deposit pass k+1.
 */
export function runSequentialMultiPassLeveling(
  cb: SequentialPassDepositCallbacks
): SequentialPassResult {
  const {
    gridN,
    totalPixels,
    k4Grid,
    gammaMnM,
    mu0MpaS,
    pinningHalfLifeMs,
    nonVolatileSolidsRatio,
    finalEvapLossRatio,
    interPassDelayMs,
    viscosityModel,
    dropCount,
    dropPassIndex,
    onRegisterPassDrop,
    depositSingleDrop,
    findRoot,
    getRootSize,
  } = cb;

  // Collect sorted unique pass indices present in ROI
  const passSet = new Set<number>();
  for (let i = 0; i < dropCount; i += 1) {
    passSet.add(dropPassIndex[i]);
  }
  const sortedPasses = Array.from(passSet).sort((a, b) => a - b);

  const hNm = new Float32Array(totalPixels);
  const pixelDotOwner = new Int32Array(totalPixels);
  pixelDotOwner.fill(-1);

  const d0 = new Float64Array(totalPixels);
  const spec = new Float64Array(totalPixels);
  const evolved = new Float64Array(totalPixels);

  const passEvolutionSummary: PassLevelingStepSummary[] = [];
  let currentMuMpaS = mu0MpaS;
  const gammaSI = Math.max(1e-3, gammaMnM * 1e-3);
  const safeHalfLifeMs = Math.max(5, pinningHalfLifeMs);

  for (let stepIdx = 0; stepIdx < sortedPasses.length; stepIdx += 1) {
    const pIdx = sortedPasses[stepIdx];
    let passDrops = 0;

    // 1. Causally register & deposit all drops belonging to pass pIdx (never peeking at future passes)
    for (let i = 0; i < dropCount; i += 1) {
      if (dropPassIndex[i] === pIdx) {
        onRegisterPassDrop?.(i);
        depositSingleDrop(i, hNm, pixelDotOwner);
        passDrops += 1;
      }
    }

    // 2. Measure current cluster support & pre-step PV
    let coalescedSumNm = 0;
    let coalescedCount = 0;
    let minCoalesced = Infinity;
    let maxCoalesced = -Infinity;
    let maxIsolated = 0;

    const rootToStepCid = new Map<number, number>();
    const stepClusterIds = new Int32Array(totalPixels);
    const stepClusterIsCoalesced: number[] = [0];
    const stepClusterSum: number[] = [0];
    const stepClusterCnt: number[] = [0];
    let stepClusterCount = 0;

    for (let idx = 0; idx < totalPixels; idx += 1) {
      const owner = pixelDotOwner[idx];
      const h = hNm[idx];
      if (owner < 0 || h <= 0) continue;
      const root = findRoot(owner);
      let cid = rootToStepCid.get(root);
      if (cid === undefined) {
        stepClusterCount += 1;
        cid = stepClusterCount;
        rootToStepCid.set(root, cid);
        stepClusterIsCoalesced.push(getRootSize(root) >= 2 ? 1 : 0);
        stepClusterSum.push(0);
        stepClusterCnt.push(0);
      }
      stepClusterIds[idx] = cid;
      stepClusterSum[cid] += h;
      stepClusterCnt[cid] += 1;

      if (stepClusterIsCoalesced[cid] === 1) {
        coalescedSumNm += h;
        coalescedCount += 1;
        if (h < minCoalesced) minCoalesced = h;
        if (h > maxCoalesced) maxCoalesced = h;
      } else if (h > maxIsolated) {
        maxIsolated = h;
      }
    }

    const wetPvBeforeNm =
      coalescedCount > 0 && maxCoalesced >= minCoalesced
        ? maxCoalesced - minCoalesced
        : maxIsolated;

    // 3. Evolve inter-pass capillary leveling before next pass arrives
    const hasNextPass = stepIdx < sortedPasses.length - 1;
    const tStepStartMs = stepIdx * Math.max(0, interPassDelayMs);
    const tStepEndMs = (stepIdx + 1) * Math.max(0, interPassDelayMs);
    const elapsedMs = (stepIdx + 0.5) * Math.max(0, interPassDelayMs);
    const evapProgress =
      nonVolatileSolidsRatio >= 0.9999 || elapsedMs <= 0
        ? 0
        : 1 - Math.exp(-elapsedMs / safeHalfLifeMs);

    let stepMuMpaS = mu0MpaS;
    let stepSolids = nonVolatileSolidsRatio;
    if (viscosityModel === 'krieger_dougherty') {
      const visc = computeConcentrationViscosityMpaS(
        mu0MpaS,
        nonVolatileSolidsRatio,
        evapProgress,
        finalEvapLossRatio
      );
      stepMuMpaS = visc.effectiveViscosityMpaS;
      stepSolids = visc.solidsFraction;
    } else if (nonVolatileSolidsRatio < 0.9999 && evapProgress > 0) {
      const denom = Math.max(0.1, 1 - finalEvapLossRatio * evapProgress);
      stepSolids = clamp(nonVolatileSolidsRatio / denom, nonVolatileSolidsRatio, 1.0);
      stepMuMpaS = mu0MpaS / Math.max(0.08, 1 - 0.85 * evapProgress * (1 - nonVolatileSolidsRatio));
    }
    currentMuMpaS = stepMuMpaS;

    let wetPvAfterNm = wetPvBeforeNm;

    if (hasNextPass && interPassDelayMs > 0 && coalescedCount > 0) {
      const hRefSI = (coalescedSumNm / coalescedCount) * 1e-9;
      let bt: number;
      if (viscosityModel === 'krieger_dougherty') {
        const mu0SI = Math.max(1e-4, mu0MpaS * 1e-3);
        const bOrchard0 = (gammaSI * hRefSI * hRefSI * hRefSI) / (3 * mu0SI);
        const dtMobS =
          integrateKriegerMobilityMs(
            tStepStartMs,
            tStepEndMs,
            mu0MpaS,
            nonVolatileSolidsRatio,
            safeHalfLifeMs,
            finalEvapLossRatio
          ) * 1e-3;
        bt = bOrchard0 * dtMobS;
      } else {
        const muSI = Math.max(1e-4, stepMuMpaS * 1e-3);
        const bOrchard = (gammaSI * hRefSI * hRefSI * hRefSI) / (3 * muSI);
        const dtEffS =
          nonVolatileSolidsRatio >= 0.9999
            ? interPassDelayMs * 1e-3
            : (safeHalfLifeMs * (1 - Math.exp(-interPassDelayMs / safeHalfLifeMs))) * 1e-3;
        bt = bOrchard * dtEffS;
      }

      if (bt > 0) {
        const clusterMean = new Float64Array(stepClusterCount + 1);
        for (let cid = 1; cid <= stepClusterCount; cid += 1) {
          clusterMean[cid] = stepClusterCnt[cid] > 0 ? stepClusterSum[cid] / stepClusterCnt[cid] : 0;
        }

        for (let idx = 0; idx < totalPixels; idx += 1) {
          const cid = stepClusterIds[idx];
          d0[idx] =
            cid > 0 && stepClusterIsCoalesced[cid] === 1
              ? hNm[idx] - clusterMean[cid]
              : 0;
        }

        dct2d(d0, spec, gridN);
        const k4Cutoff = 40 / Math.max(1e-30, bt);
        for (let i = 1; i < totalPixels; i += 1) {
          const k4 = k4Grid[i];
          spec[i] = k4 > k4Cutoff ? 0 : spec[i] * Math.exp(-bt * k4);
        }
        idct2d(spec, evolved, gridN);

        const rawSum = new Float64Array(stepClusterCount + 1);
        for (let idx = 0; idx < totalPixels; idx += 1) {
          const cid = stepClusterIds[idx];
          if (cid > 0 && stepClusterIsCoalesced[cid] === 1) {
            const val = Math.max(0, clusterMean[cid] + evolved[idx]);
            evolved[idx] = val;
            rawSum[cid] += val;
          }
        }

        let minAfter = Infinity;
        let maxAfter = -Infinity;
        for (let idx = 0; idx < totalPixels; idx += 1) {
          const cid = stepClusterIds[idx];
          if (cid > 0 && stepClusterIsCoalesced[cid] === 1) {
            const scale = rawSum[cid] > 1e-12 ? stepClusterSum[cid] / rawSum[cid] : 1.0;
            const hNew = evolved[idx] * scale;
            hNm[idx] = hNew;
            if (hNew < minAfter) minAfter = hNew;
            if (hNew > maxAfter) maxAfter = hNew;
          }
        }
        if (maxAfter >= minAfter) {
          wetPvAfterNm = maxAfter - minAfter;
        }
      }
    }

    passEvolutionSummary.push({
      passIndex: pIdx,
      dropCount: passDrops,
      wetPvBeforeNm,
      wetPvAfterNm,
      effectiveViscosityMpaS: stepMuMpaS,
      solidsFraction: stepSolids,
    });
  }

  const elapsedInterPassMs =
    Math.max(0, sortedPasses.length - 1) * Math.max(0, interPassDelayMs);

  return {
    h0Nm: hNm,
    pixelDotOwner,
    effectiveViscosityMpaS: currentMuMpaS,
    elapsedInterPassMs,
    passEvolutionSummary,
  };
}

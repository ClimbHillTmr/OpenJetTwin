import type {
  SubstrateWettingEvaluation,
  SubstrateWettingInput,
} from '../../contracts/substrate.contract.ts';
import { clamp } from '../sharedPrimitives.ts';

/**
 * Computes the analytical volume-conserving spherical-cap contact radius R [um]
 * across the full wetting spectrum theta in [0.15 deg, 160 deg] without any 4 deg clamp.
 */
export function computeSphericalCapWetRadiusUm(
  wetVolumePl: number,
  contactAngleDeg: number,
  precursorSuperspreadGain = 1.0
): number {
  if (wetVolumePl <= 1e-5) return 0;
  const volUm3 = wetVolumePl * 1000;
  const thetaDeg = clamp(contactAngleDeg, 0.15, 160);
  const thetaRad = (thetaDeg * Math.PI) / 180;
  const gain = clamp(precursorSuperspreadGain, 0.85, 2.5);

  let baseRadiusUm = 0;
  if (thetaDeg < 1.5) {
    const t2 = thetaRad * thetaRad;
    const shapeFactor = (Math.PI / 4) * thetaRad * (1 + t2 / 6 + (17 * t2 * t2) / 720);
    baseRadiusUm = Math.cbrt(volUm3 / Math.max(1e-18, shapeFactor));
  } else {
    const cosT = Math.cos(thetaRad);
    const sinT = Math.sin(thetaRad);
    const denom = Math.PI * (2 + cosT) * Math.pow(1 - cosT, 2);
    const rSphere = Math.cbrt((3 * volUm3) / Math.max(1e-15, denom));
    baseRadiusUm = rSphere * sinT;
  }

  return baseRadiusUm * gain;
}

function solveHalfTangentFromRadiusAndVolume(radiusUm: number, wetVolumePl: number): number {
  if (radiusUm <= 1e-6 || wetVolumePl <= 1e-5) return 0;
  const volUm3 = wetVolumePl * 1000;
  const target = (6 * volUm3) / (Math.PI * radiusUm * radiusUm * radiusUm);
  let u = target < 0.5 ? target / 3 : Math.cbrt(target);
  for (let iter = 0; iter < 4; iter += 1) {
    const f = u * (3 + u * u) - target;
    const df = 3 + 3 * u * u;
    u = Math.max(1e-7, u - f / df);
  }
  return u;
}

export function evaluateSubstrateDropletWetting(
  input: SubstrateWettingInput
): SubstrateWettingEvaluation {
  if (input.wetVolumePl <= 1e-5) {
    return {
      wetVolumePl: 0,
      dryVolumePl: 0,
      effectiveContactAngleDeg: clamp(input.contactAngleDeg, 0.15, 160),
      wetFootprintRadiusUm: 0,
      dryFootprintRadiusUm: 0,
      wetApexHeightUm: 0,
      dryFilmThicknessNm: 0,
      evaporationLossPct: 0,
      interRowPinningProgress: 0,
    };
  }

  const wetVolumePl = input.wetVolumePl;
  const thetaDeg = clamp(input.contactAngleDeg, 0.15, 160);
  const gain = clamp(input.precursorSuperspreadGain, 0.85, 2.5);
  const solids = clamp(input.nonVolatileSolidsRatio, 0.05, 1.0);
  const shieldGain = clamp(input.vaporShieldingGain, 0, 1.0);
  const concurrency = clamp(input.activeConcurrencyRatio, 0, 1.0);
  const pinningHalfLifeMs = Math.max(5, input.pinningHalfLifeMs);
  const interRowLagMs = Math.max(0, input.interRowLagMs ?? 0);
  const openCureDelayS = clamp(input.openCureDelayS ?? 1.5, 0.1, 15.0);

  const wetFootprintRadiusUm = computeSphericalCapWetRadiusUm(wetVolumePl, thetaDeg, gain);
  const uEff =
    Math.abs(gain - 1.0) < 1e-6
      ? Math.tan(((thetaDeg * Math.PI) / 180) * 0.5)
      : solveHalfTangentFromRadiusAndVolume(wetFootprintRadiusUm, wetVolumePl);

  const effectiveContactAngleDeg = clamp((2 * Math.atan(uEff) * 180) / Math.PI, 0.1, 165);
  const wetApexHeightUm = wetFootprintRadiusUm * uEff;

  const baseSolventLoss = Math.max(0, 1 - solids);
  const volatileActivity = Math.min(1, baseSolventLoss / 0.15);
  const shieldFactor = shieldGain * concurrency;
  const delayScale = clamp(openCureDelayS / 1.5, 0.25, 3.0);
  const thinFilmExposure = clamp(6.0 / Math.max(4.0, effectiveContactAngleDeg), 0.15, 1.5);
  const unshieldedFraction = 1 - 0.8 * shieldFactor;
  const openAirMonomerLoss =
    0.15 *
    volatileActivity *
    (solids * solids) *
    thinFilmExposure *
    delayScale *
    unshieldedFraction;
  const shieldedSolventLoss = baseSolventLoss * (1 - 0.06 * shieldFactor);
  const evaporationLossRatio = clamp(shieldedSolventLoss + openAirMonomerLoss, 0, 0.94);

  const dryVolumePl = wetVolumePl * (1 - evaporationLossRatio);
  const evaporationLossPct = evaporationLossRatio * 100;

  let dryFootprintRadiusUm = wetFootprintRadiusUm;
  if (evaporationLossRatio > 1e-6) {
    const pinningRetention = clamp(Math.exp(-pinningHalfLifeMs / 4500), 0.82, 0.995);
    const isotropicShrink = Math.cbrt(Math.max(1e-4, 1 - evaporationLossRatio));
    dryFootprintRadiusUm =
      wetFootprintRadiusUm * (pinningRetention + (1 - pinningRetention) * isotropicShrink);
  }

  const dryAreaUm2 = Math.PI * dryFootprintRadiusUm * dryFootprintRadiusUm;
  const dryFilmThicknessNm =
    dryAreaUm2 > 1e-9 ? ((dryVolumePl * 1000) / dryAreaUm2) * 1000 : 0;

  const interRowPinningProgress =
    interRowLagMs > 0 ? 1 - Math.exp(-interRowLagMs / pinningHalfLifeMs) : 0;

  return {
    wetVolumePl,
    dryVolumePl,
    effectiveContactAngleDeg,
    wetFootprintRadiusUm,
    dryFootprintRadiusUm,
    wetApexHeightUm,
    dryFilmThicknessNm,
    evaporationLossPct,
    interRowPinningProgress,
  };
}

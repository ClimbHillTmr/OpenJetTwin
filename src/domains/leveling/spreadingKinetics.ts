import type {
  ImpactSpreadingCurvePoint,
  ImpactSpreadingDiagnostic,
} from '../../contracts/index.ts';
import { clamp } from '../sharedPrimitives.ts';
import { computeSphericalCapWetRadiusUm } from '../substrate/substrateWettingSolver.ts';

const MUNDO_SPLASH_CRITICAL_K = 57.7;

function solveCapApexHeightUm(volumeUm3: number, radiusUm: number): number {
  if (volumeUm3 <= 1e-6 || radiusUm <= 1e-4) return 0;
  const target = (6 * volumeUm3) / (Math.PI * radiusUm * radiusUm * radiusUm);
  let u = target < 0.5 ? target / 3 : Math.cbrt(target);
  for (let iter = 0; iter < 4; iter += 1) {
    const f = u * (3 + u * u) - target;
    const df = 3 + 3 * u * u;
    u = Math.max(1e-7, u - f / df);
  }
  return radiusUm * u;
}

/**
 * Reduced-order Phase A impact spreading & Tanner viscous relaxation diagnostic.
 * Evaluates Mundo/Derby impact splash criterion, Pasandideh-Fard maximum spread
 * factor beta_max, and volume-conserving transient R(t), H(t) trajectory.
 */
export function evaluateImpactSpreading(
  volumePl: number,
  impactVelMS: number,
  densityKgM3: number,
  viscosityMpaS: number,
  surfaceTensionMnM: number,
  contactAngleDeg: number
): ImpactSpreadingDiagnostic {
  if (volumePl <= 1e-5 || impactVelMS <= 1e-4) {
    return {
      weImp: 0,
      reImp: 0,
      kSplash: 0,
      isImpactSplash: false,
      betaMax: 1,
      rMaxUm: 0,
      rEqUm: 0,
      tauImpactMs: 0,
      tauSpreadMs: 0,
      curve: [{ tMs: 0, radiusUm: 0, heightUm: 0 }],
    };
  }

  const volM3 = volumePl * 1e-15;
  const volUm3 = volumePl * 1000;
  const d0M = Math.cbrt((6 * volM3) / Math.PI);
  const d0Um = d0M * 1e6;
  const r0Um = 0.5 * d0Um;

  const rho = Math.max(100, densityKgM3);
  const mu = Math.max(0.1, viscosityMpaS) * 1e-3;
  const gamma = Math.max(1.0, surfaceTensionMnM) * 1e-3;
  const vImp = Math.max(0.05, impactVelMS);
  const thetaDeg = clamp(contactAngleDeg, 0.15, 160);
  const thetaRad = (thetaDeg * Math.PI) / 180;

  const weImp = (rho * d0M * vImp * vImp) / gamma;
  const reImp = (rho * d0M * vImp) / mu;
  const kSplash = Math.sqrt(weImp) * Math.pow(Math.max(1e-4, reImp), 0.25);
  const isImpactSplash = kSplash >= MUNDO_SPLASH_CRITICAL_K;

  const denom =
    3 * (1 - Math.cos(thetaRad)) +
    (4 * weImp) / Math.sqrt(Math.max(1e-4, reImp));
  const betaMax = Math.max(1.0, Math.sqrt((weImp + 12) / Math.max(1e-6, denom)));
  const rMaxUm = 0.5 * betaMax * d0Um;
  const rEqUm = computeSphericalCapWetRadiusUm(volumePl, thetaDeg, 1.0);

  const tauImpactMs = (d0M / vImp) * 1000;
  const tauVcMs = ((mu * (rEqUm * 1e-6)) / gamma) * 1000;
  const expansionRatio = Math.max(1.0, rEqUm / Math.max(1e-3, r0Um));
  const tauSpreadMs = clamp(
    (tauVcMs * Math.pow(expansionRatio, 3)) / Math.max(0.08, thetaRad),
    Math.max(0.04, 4 * tauImpactMs),
    8.0
  );

  const tEndMs = Math.max(2.0, 2.5 * tauSpreadMs);
  const nPoints = 36;
  const curve: ImpactSpreadingCurvePoint[] = [];

  for (let i = 0; i < nPoints; i += 1) {
    const s = i / (nPoints - 1);
    // Concentrate early samples around inertial impact and spreading knee
    const tMs = tEndMs * s * s;
    const fImp = 1 - Math.exp((-2.5 * tMs) / Math.max(1e-4, tauImpactMs));
    const fVisc =
      rEqUm >= rMaxUm
        ? 1 - Math.exp(-3.0 * Math.pow(tMs / Math.max(1e-4, tauSpreadMs), 0.5))
        : 1 - Math.exp((-3.0 * tMs) / Math.max(1e-4, tauSpreadMs));
    const rPostUm = rMaxUm + (rEqUm - rMaxUm) * fVisc;
    const radiusUm = r0Um + fImp * (rPostUm - r0Um);
    const heightUm = solveCapApexHeightUm(volUm3, radiusUm);
    curve.push({ tMs, radiusUm, heightUm });
  }

  return {
    weImp,
    reImp,
    kSplash,
    isImpactSplash,
    betaMax,
    rMaxUm,
    rEqUm,
    tauImpactMs,
    tauSpreadMs,
    curve,
  };
}

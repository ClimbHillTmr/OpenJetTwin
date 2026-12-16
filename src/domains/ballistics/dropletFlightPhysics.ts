import { clamp } from '../sharedPrimitives.ts';
import { computeSphericalCapWetRadiusUm } from '../substrate/substrateWettingSolver.ts';

const AIR_DENSITY_KG_M3 = 1.204;
const AIR_VISCOSITY_PA_S = 1.825e-5;

export interface DropletFlightResult {
  diameterUm: number;
  flightTimeUs: number;
  impactVelocityMS: number;
  couetteDriftUm: number;
  lateralYShiftUm: number;
}

export function integrateDropletBallistics(
  volumePl: number,
  v0MS: number,
  standoffGapMm: number,
  scanSpeedMmS: number,
  densityKgM3: number,
  lateralDeflectionDeg = 0
): DropletFlightResult {
  if (volumePl <= 1e-4 || v0MS <= 0.1) {
    return {
      diameterUm: 0,
      flightTimeUs: 0,
      impactVelocityMS: 0,
      couetteDriftUm: 0,
      lateralYShiftUm: 0,
    };
  }

  const volM3 = volumePl * 1e-15;
  const diameterM = Math.cbrt((6 * volM3) / Math.PI);
  const diameterUm = diameterM * 1e6;
  const massKg = densityKgM3 * volM3;
  const areaM2 = 0.25 * Math.PI * diameterM * diameterM;
  const gapM = clamp(standoffGapMm, 0.2, 4.0) * 1e-3;
  const vScanMS = scanSpeedMmS * 1e-3;

  let z = 0;
  let vz = v0MS;
  let vxRelAir = 0;
  let xCouetteM = 0;
  let tS = 0;
  const dt = 3.0e-6;
  const maxSteps = 800;

  for (let step = 0; step < maxSteps && z < gapM; step += 1) {
    const speed = Math.max(0.05, vz);
    const re = (AIR_DENSITY_KG_M3 * speed * diameterM) / AIR_VISCOSITY_PA_S;
    const cd = (24 / Math.max(1e-4, re)) * (1 + 0.15 * Math.pow(re, 0.687));
    const dragForce = 0.5 * AIR_DENSITY_KG_M3 * areaM2 * cd * speed * speed;
    const az = -dragForce / massKg + 9.81;

    const localAirVx = (z / gapM) * 0.55 * vScanMS;
    const stokesTau = (densityKgM3 * diameterM * diameterM) / (18 * AIR_VISCOSITY_PA_S);
    const axCouette = (localAirVx - vxRelAir) / Math.max(1e-6, stokesTau);

    const nextZ = z + vz * dt;
    if (nextZ >= gapM) {
      const frac = (gapM - z) / Math.max(1e-6, vz * dt);
      const subDt = dt * frac;
      tS += subDt;
      vz = Math.max(0.25, vz + az * subDt);
      xCouetteM += vxRelAir * subDt;
      z = gapM;
      break;
    }

    z = nextZ;
    vz = Math.max(0.25, vz + az * dt);
    vxRelAir += axCouette * dt;
    xCouetteM += vxRelAir * dt;
    tS += dt;
  }

  const lateralYShiftUm =
    standoffGapMm * 1000 * Math.tan((lateralDeflectionDeg * Math.PI) / 180);

  return {
    diameterUm,
    flightTimeUs: tS * 1e6,
    impactVelocityMS: vz,
    couetteDriftUm: xCouetteM * 1e6,
    lateralYShiftUm,
  };
}

export function computeSphericalCapFootprintUm(
  volumePl: number,
  contactAngleDeg: number,
  precursorSuperspreadGain = 1.0
): number {
  return computeSphericalCapWetRadiusUm(volumePl, contactAngleDeg, precursorSuperspreadGain);
}

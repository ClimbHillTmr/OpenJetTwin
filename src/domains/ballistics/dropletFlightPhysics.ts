import { clamp } from '../sharedPrimitives.ts';
import { computeSphericalCapWetRadiusUm } from '../substrate/substrateWettingSolver.ts';

const AIR_DENSITY_KG_M3 = 1.204;
const AIR_VISCOSITY_PA_S = 1.825e-5;
const GRAVITY_M_S2 = 9.81;

export interface DropletBallisticsSample {
  diameterUm: number;
  flightTimeUs: number;
  impactVelMS: number;
  /** Backwards-compatible alias for impactVelMS */
  impactVelocityMS: number;
  /** Substrate-entrained forward carry x_air(t_f) [um] */
  couetteEntrainmentUm: number;
  /** Net substrate-frame aerodynamic lag (V_scan * t_f - couetteEntrainmentUm) [um] */
  netAeroLagUm: number;
  /** Backwards-compatible alias for couetteEntrainmentUm */
  couetteDriftUm: number;
  lateralYShiftUm: number;
  /** True when aerodynamic drag decelerates the droplet into mist stall before hitting the substrate */
  stalled?: boolean;
}

export type DropletFlightResult = DropletBallisticsSample;

export interface FlightTrajectoryPoint {
  tUs: number;
  zMm: number;
  xLagUm: number;
  xAirUm: number;
  vzMS: number;
}

export interface FlightTrajectoryProfile {
  standoffMm: number;
  scanSpeedMmS: number;
  mainSample: DropletBallisticsSample;
  mainPath: FlightTrajectoryPoint[];
  satellitePath: FlightTrajectoryPoint[];
  satelliteLagDeltaUm: number;
}

const ZERO_BALLISTICS_SAMPLE: DropletBallisticsSample = {
  diameterUm: 0,
  flightTimeUs: 0,
  impactVelMS: 0,
  impactVelocityMS: 0,
  couetteEntrainmentUm: 0,
  netAeroLagUm: 0,
  couetteDriftUm: 0,
  lateralYShiftUm: 0,
  stalled: false,
};

function downsampleTrajectoryPath(
  rawPath: FlightTrajectoryPoint[],
  maxSamples: number
): FlightTrajectoryPoint[] {
  if (rawPath.length <= maxSamples) return rawPath;
  const targetCount = Math.max(2, Math.round(maxSamples));
  const lastIdx = rawPath.length - 1;
  const sampled: FlightTrajectoryPoint[] = new Array(targetCount);
  for (let i = 0; i < targetCount; i += 1) {
    const idx = i === targetCount - 1 ? lastIdx : Math.round((i / (targetCount - 1)) * lastIdx);
    sampled[i] = rawPath[idx];
  }
  return sampled;
}

function runDropletBallisticsRk2(
  volumePl: number,
  initVelMS: number,
  standoffMm: number,
  scanSpeedMmS: number,
  fluidDensityKgM3: number,
  lateralAngleDeg: number,
  recordPath: boolean
): { sample: DropletBallisticsSample; rawPath: FlightTrajectoryPoint[] } {
  if (volumePl <= 1e-4 || initVelMS <= 0.1) {
    return { sample: ZERO_BALLISTICS_SAMPLE, rawPath: [] };
  }

  const volM3 = volumePl * 1e-15;
  const diameterM = Math.cbrt((6 * volM3) / Math.PI);
  const diameterUm = diameterM * 1e6;
  const massKg = fluidDensityKgM3 * volM3;
  const areaM2 = 0.25 * Math.PI * diameterM * diameterM;
  const clampedStandoffMm = clamp(standoffMm, 0.2, 4.0);
  const gapM = clampedStandoffMm * 1e-3;
  const vScanMS = Math.max(0, scanSpeedMmS) * 1e-3;

  const lateralRad = (lateralAngleDeg * Math.PI) / 180;
  let z = gapM;
  let xAirM = 0;
  let yM = 0;
  let vx = 0;
  let vy = initVelMS * Math.sin(lateralRad);
  let vz = -Math.max(0.1, initVelMS * Math.cos(lateralRad));
  let tS = 0;

  const dt = 5.0e-6;
  const maxSteps = 4000;
  const reCoeff = (AIR_DENSITY_KG_M3 * diameterM) / AIR_VISCOSITY_PA_S;
  const dragPrefactor = (0.5 * AIR_DENSITY_KG_M3 * areaM2) / massKg;

  const rawPath: FlightTrajectoryPoint[] = recordPath
    ? [
        {
          tUs: 0,
          zMm: clampedStandoffMm,
          xLagUm: 0,
          xAirUm: 0,
          vzMS: -vz,
        },
      ]
    : [];

  const evalAccel = (
    zPos: number,
    vxCur: number,
    vyCur: number,
    vzCur: number
  ): { ax: number; ay: number; az: number } => {
    const zClamped = zPos < 0 ? 0 : zPos > gapM ? gapM : zPos;
    const uAir = vScanMS * (1 - zClamped / gapM);
    const vRelX = vxCur - uAir;
    const vRelY = vyCur;
    const vRelZ = vzCur;
    const vRel = Math.hypot(vRelX, vRelY, vRelZ);
    if (vRel <= 1e-9) {
      return { ax: 0, ay: 0, az: -GRAVITY_M_S2 };
    }
    const re = Math.max(1e-4, reCoeff * vRel);
    const cd = (24 / re) * (1 + 0.15 * Math.pow(re, 0.687));
    const factor = dragPrefactor * cd * vRel;
    return {
      ax: -factor * vRelX,
      ay: -factor * vRelY,
      az: -factor * vRelZ - GRAVITY_M_S2,
    };
  };

  for (let step = 0; step < maxSteps && z > 0; step += 1) {
    const a1 = evalAccel(z, vx, vy, vz);
    const zMid = z + vz * dt;
    const vxMid = vx + a1.ax * dt;
    const vyMid = vy + a1.ay * dt;
    const vzMid = Math.min(-1e-6, vz + a1.az * dt);
    const a2 = evalAccel(zMid, vxMid, vyMid, vzMid);

    const avgAx = 0.5 * (a1.ax + a2.ax);
    const avgAy = 0.5 * (a1.ay + a2.ay);
    const avgAz = 0.5 * (a1.az + a2.az);
    const nextVz = Math.min(-1e-6, vz + avgAz * dt);
    const stepVz = 0.5 * (vz + nextVz);
    const nextZ = z + stepVz * dt;

    if (nextZ <= 0) {
      const frac = clamp(z / Math.max(1e-12, -stepVz * dt), 0, 1);
      const subDt = dt * frac;
      const subVxEnd = vx + avgAx * subDt;
      const subVyEnd = vy + avgAy * subDt;
      const subVzEnd = Math.min(-1e-6, vz + avgAz * subDt);
      xAirM += 0.5 * (vx + subVxEnd) * subDt;
      yM += 0.5 * (vy + subVyEnd) * subDt;
      vx = subVxEnd;
      vy = subVyEnd;
      vz = subVzEnd;
      tS += subDt;
      z = 0;
      if (recordPath) {
        const tUs = tS * 1e6;
        const xAirUm = xAirM * 1e6;
        rawPath.push({
          tUs,
          zMm: 0,
          xLagUm: Math.max(0, scanSpeedMmS * tUs * 1e-3 - xAirUm),
          xAirUm,
          vzMS: -vz,
        });
      }
      break;
    }

    const nextVx = vx + avgAx * dt;
    const nextVy = vy + avgAy * dt;
    xAirM += 0.5 * (vx + nextVx) * dt;
    yM += 0.5 * (vy + nextVy) * dt;
    vx = nextVx;
    vy = nextVy;
    vz = nextVz;
    z = nextZ;
    tS += dt;

    if (recordPath) {
      const tUs = tS * 1e6;
      const xAirUm = xAirM * 1e6;
      rawPath.push({
        tUs,
        zMm: z * 1e3,
        xLagUm: Math.max(0, scanSpeedMmS * tUs * 1e-3 - xAirUm),
        xAirUm,
        vzMS: -vz,
      });
    }
  }

  const stalled = z > 0;
  const flightTimeUs = tS * 1e6;
  const impactVelMS = Math.hypot(vx, vy, vz);
  const couetteEntrainmentUm = xAirM * 1e6;
  const netAeroLagUm = Math.max(0, scanSpeedMmS * flightTimeUs * 1e-3 - couetteEntrainmentUm);
  const lateralYShiftUm = yM * 1e6;

  return {
    sample: {
      diameterUm,
      flightTimeUs,
      impactVelMS,
      impactVelocityMS: impactVelMS,
      couetteEntrainmentUm,
      netAeroLagUm,
      couetteDriftUm: couetteEntrainmentUm,
      lateralYShiftUm,
      stalled,
    },
    rawPath,
  };
}

/**
 * Coupled 2D/3D Schiller-Naumann aerodynamic drag integrator in the physical
 * moving-substrate / stationary-head reference frame:
 * - Droplet launches at nozzle exit z = H with vx(0) = 0, vy(0) = v0*sin(alpha), vz(0) = -v0*cos(alpha).
 * - Substrate moves at +V_scan; Couette air flow profile is u_air(z) = V_scan * (1 - z / H).
 * - Relative velocity (vx - u_air(z), vy, vz) drives C_D(Re) uniformly across (ax, ay, az).
 */
export function integrateDropletBallistics(
  volumePl: number,
  initVelMS: number,
  standoffMm: number,
  scanSpeedMmS: number,
  fluidDensityKgM3: number,
  lateralAngleDeg = 0
): DropletBallisticsSample {
  return runDropletBallisticsRk2(
    volumePl,
    initVelMS,
    standoffMm,
    scanSpeedMmS,
    fluidDensityKgM3,
    lateralAngleDeg,
    false
  ).sample;
}

/**
 * Samples full 2D RK2 Heun standoff flight trajectories for main droplet and optional satellite
 * using the exact same Schiller-Naumann + Couette equations as `integrateDropletBallistics`.
 */
export function sampleDropletFlightTrajectory(
  mainVolPl: number,
  mainVelMS: number,
  standoffMm: number,
  scanSpeedMmS: number,
  fluidDensityKgM3: number,
  satelliteVolPl?: number,
  satelliteVelMS?: number,
  maxSamples = 64
): FlightTrajectoryProfile {
  const clampedStandoffMm = clamp(standoffMm, 0.2, 4.0);
  const safeScanSpeedMmS = Math.max(0, scanSpeedMmS);
  const mainRun = runDropletBallisticsRk2(
    mainVolPl,
    mainVelMS,
    clampedStandoffMm,
    safeScanSpeedMmS,
    fluidDensityKgM3,
    0,
    true
  );
  const mainPath = downsampleTrajectoryPath(mainRun.rawPath, maxSamples);

  let satellitePath: FlightTrajectoryPoint[] = [];
  let satelliteLagDeltaUm = 0;
  if (
    mainPath.length > 0 &&
    satelliteVolPl !== undefined &&
    satelliteVolPl > 1e-4 &&
    satelliteVelMS !== undefined &&
    satelliteVelMS > 0.1
  ) {
    const satRun = runDropletBallisticsRk2(
      satelliteVolPl,
      satelliteVelMS,
      clampedStandoffMm,
      safeScanSpeedMmS,
      fluidDensityKgM3,
      0,
      true
    );
    satellitePath = downsampleTrajectoryPath(satRun.rawPath, maxSamples);
    satelliteLagDeltaUm = satRun.sample.netAeroLagUm - mainRun.sample.netAeroLagUm;
  }

  return {
    standoffMm: clampedStandoffMm,
    scanSpeedMmS: safeScanSpeedMmS,
    mainSample: mainRun.sample,
    mainPath,
    satellitePath,
    satelliteLagDeltaUm,
  };
}

export function computeSphericalCapFootprintUm(
  volumePl: number,
  contactAngleDeg: number,
  precursorSuperspreadGain = 1.0
): number {
  return computeSphericalCapWetRadiusUm(volumePl, contactAngleDeg, precursorSuperspreadGain);
}

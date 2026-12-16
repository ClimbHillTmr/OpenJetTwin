import type {
  StageTargetBounds,
  StageTrajectoryProfile,
  StageTrajectorySample,
} from '../../contracts/index.ts';

/**
 * Computes exact 1D trapezoidal (or triangular when stroke-limited) stage velocity profile V(x)
 * from turnaround -X_turn -> constant-velocity window [-X_cv, +X_cv] -> turnaround +X_turn.
 */
export function buildStageTrajectoryProfile(
  scanSpeedMmS: number,
  stageAccelMmS2: number,
  accelRampDistanceMm: number,
  targetBounds: StageTargetBounds,
  sampleCount = 96
): StageTrajectoryProfile {
  const vTarget = Math.max(10, scanSpeedMmS);
  const aStage = Math.max(200, stageAccelMmS2);
  const runupMm = Math.max(0.4, targetBounds.outerKeepoutMarginXMm);
  const turnaroundHalfSpanMm = targetBounds.dieHalfX + runupMm;

  const constantVelocityHalfSpanMm = Math.max(
    0,
    turnaroundHalfSpanMm - accelRampDistanceMm
  );

  const speedAtXMm = (xMm: number): number => {
    const distFromTurnaround = Math.max(0, turnaroundHalfSpanMm - Math.abs(xMm));
    const vRamp = Math.sqrt(2 * aStage * distFromTurnaround);
    return Math.min(vTarget, vRamp);
  };

  const peakReachedSpeedMmS = speedAtXMm(0);
  const dieRampIntrusionMm = Math.max(0, accelRampDistanceMm - runupMm);

  const samples: StageTrajectorySample[] = [];
  const n = Math.max(24, sampleCount);
  for (let i = 0; i <= n; i += 1) {
    const xMm = -turnaroundHalfSpanMm + (i / n) * (2 * turnaroundHalfSpanMm);
    const speedMmS = speedAtXMm(xMm);
    const speedRatio = speedMmS / vTarget;

    let phase: StageTrajectorySample['phase'] = 'constant_velocity';
    if (xMm < -constantVelocityHalfSpanMm + 1e-4) {
      phase = 'accel_ramp';
    } else if (xMm > constantVelocityHalfSpanMm - 1e-4) {
      phase = 'decel_ramp';
    }

    const intrudesActiveDie =
      phase !== 'constant_velocity' && Math.abs(xMm) < targetBounds.dieHalfX - 1e-3;

    samples.push({
      xMm,
      speedMmS,
      speedRatio,
      phase,
      intrudesActiveDie,
    });
  }

  return {
    turnaroundHalfSpanMm,
    constantVelocityHalfSpanMm,
    peakReachedSpeedMmS,
    dieRampIntrusionMm,
    speedAtXMm,
    samples,
  };
}

/**
 * Domain Contract 02B: Pure Motion-Stage Kinematics, Trapezoidal Acceleration Ramp,
 * Turnaround Window & 2D Rigid-Body Attitude (θ_yaw).
 * Strictly separated from Substrate Material & Wetting (`substrate.contract.ts`).
 */

import type { SubstrateFieldGeometry } from './substrate.contract.ts';

export interface NozzleYawPoseOffset {
  yawXShiftUm: number;
  yawYShiftUm: number;
}

export interface StageTrajectorySample {
  xMm: number;
  speedMmS: number;
  speedRatio: number;
  phase: 'accel_ramp' | 'constant_velocity' | 'decel_ramp';
  intrudesActiveDie: boolean;
}

export interface StageTrajectoryProfile {
  /** Physical turnaround coordinate ±X_turn = ±(dieHalfX + availableKeepoutRunupMm) [mm] */
  turnaroundHalfSpanMm: number;
  /** Coordinate ±X_cv where stage reaches/leaves constant V_scan [mm] (0 if triangle profile) */
  constantVelocityHalfSpanMm: number;
  /** Peak speed actually reached at stroke midpoint [mm/s] */
  peakReachedSpeedMmS: number;
  /** Depth by which non-constant-velocity ramp intrudes inside ±dieHalfX [mm] (0 when cleared) */
  dieRampIntrusionMm: number;
  /** Evaluates instantaneous stage speed V(x) >= 0 at world X [mm] */
  speedAtXMm: (xMm: number) => number;
  /** Sampled profile across [-turnaroundHalfSpanMm .. +turnaroundHalfSpanMm] for 2D/3D rendering */
  samples: StageTrajectorySample[];
}

export interface StageMotionWindowResult {
  scanSpeedMmS: number;
  stageAccelMmS2: number;
  turnaroundOverheadS: number;
  /** Distance required to accelerate from 0 to V_scan: V_scan^2 / (2 * a_stage) [mm] */
  accelRampDistanceMm: number;
  /** Time spent in acceleration + deceleration ramps per pass [ms] */
  rampDurationPerPassMs: number;
  /** Available run-up margin outside active die border before entering printing zone [mm] */
  availableKeepoutRunupMm: number;
  /** True when stage reaches 100% constant scan speed before crossing active printing zone rim */
  isConstantVelocityCleared: boolean;
  headYawDeg: number;
  headYawArcsec: number;
  /** Orthogonal cross-scan Y row splitting L_row * sin(theta_yaw) [um] (0 in single-row collinear mode) */
  yawYsplitUm: number;
  /** Full multi-row array span (rows - 1) * L_row * |sin(theta_yaw)| [um] */
  yawArraySpanUm?: number;
  /** Alternating [narrow, wide] cross-scan track pitch pair [um] */
  oddEvenPitchPairUm: [number, number];
  /** Peak along-scan X tilt across active die half-width dieHalfY * sin(theta_yaw) [um] */
  swathXTiltPeakUm: number;
  /** Full multi-pass field cycle time including accel/decel ramps, constant-V stroke, and turnaround [s] */
  fieldCycleTimeS: number;
  /** Sampled trapezoidal/triangular XY scan trajectory profile across turnaround stroke */
  trajectory: StageTrajectoryProfile;
  /** Pure rigid-body 2D rotation of nozzle bank coordinates (x_bank, y_nom) under mounting yaw */
  projectNozzleYawOffset: (row: number, nominalYMm: number) => NozzleYawPoseOffset;
}

export type StageTargetBounds = Pick<
  SubstrateFieldGeometry,
  'dieHalfX' | 'dieHalfY' | 'outerKeepoutMarginXMm' | 'scanFieldLengthMm'
>;

import type {
  NozzleYawPoseOffset,
  PrintheadPreset,
  StageMotionWindowResult,
  StageTargetBounds,
  TwinControlState,
} from '../../contracts/index.ts';
import { clamp } from '../sharedPrimitives.ts';
import { buildStageTrajectoryProfile } from './stageTrajectory.ts';

/**
 * Domain 03 (`domains/stage`): Pure Motion-Stage Trajectory, Acceleration Ramp Window & 2D Rigid-Body Attitude.
 * Depends strictly on geometric target bounds (`StageTargetBounds`), with zero coupling to substrate wetting.
 */
export function solveStageMotionWindow(
  preset: PrintheadPreset,
  controls: TwinControlState,
  imperialPitchUm: number,
  rowOffsetMm: number,
  targetBounds: StageTargetBounds,
  passCount: number
): StageMotionWindowResult {
  const rows = Math.max(1, preset.geometry.rows);
  const singleRowMode = rows > 1 && controls.rowMode === 'single_row_collinear';

  const scanSpeedMmS = Math.max(10, controls.scanSpeedMmS);
  const stageAccelMmS2 = Math.max(50, controls.stageAccelMmS2 ?? 2000);
  const turnaroundOverheadS = 0.24;

  const accelRampDistanceMm = (scanSpeedMmS * scanSpeedMmS) / (2 * stageAccelMmS2);
  const nominalRampDurationPerPassMs = (2 * (scanSpeedMmS / stageAccelMmS2)) * 1000;
  const availableKeepoutRunupMm = targetBounds.outerKeepoutMarginXMm;
  const isConstantVelocityCleared = availableKeepoutRunupMm + 1e-6 >= accelRampDistanceMm;

  const trajectory = buildStageTrajectoryProfile(
    scanSpeedMmS,
    stageAccelMmS2,
    accelRampDistanceMm,
    targetBounds
  );

  const headYawDeg = controls.headYawDeg ?? 0;
  const headYawArcsec = headYawDeg * 3600;
  const yawRad = (headYawDeg * Math.PI) / 180;
  const sinYaw = Math.sin(yawRad);
  const cosYaw = Math.cos(yawRad);

  const yawYsplitUm =
    !singleRowMode && rows > 1 ? rowOffsetMm * 1000 * Math.abs(sinYaw) : 0;
  const yawArraySpanUm =
    !singleRowMode && rows > 1
      ? (rows - 1) * rowOffsetMm * 1000 * Math.abs(sinYaw)
      : 0;
  const pCosUm = imperialPitchUm * cosYaw;
  const pNarrowUm = Math.max(2.0, pCosUm - yawYsplitUm);
  const pWideUm = pCosUm + yawYsplitUm;
  const oddEvenPitchPairUm: [number, number] = [pNarrowUm, pWideUm];
  const swathXTiltPeakUm = targetBounds.dieHalfY * 1000 * Math.abs(sinYaw);

  const physicalStrokeLengthMm = 2 * trajectory.turnaroundHalfSpanMm;
  const fieldLengthMm =
    targetBounds.scanFieldLengthMm !== undefined &&
    Number.isFinite(targetBounds.scanFieldLengthMm) &&
    targetBounds.scanFieldLengthMm > 0
      ? Math.max(physicalStrokeLengthMm, targetBounds.scanFieldLengthMm)
      : physicalStrokeLengthMm;
  const passTraverseTimeS =
    fieldLengthMm >= 2 * accelRampDistanceMm
      ? nominalRampDurationPerPassMs / 1000 +
        (fieldLengthMm - 2 * accelRampDistanceMm) / scanSpeedMmS
      : 2 * Math.sqrt(fieldLengthMm / stageAccelMmS2);
  const rampDurationPerPassMs = Math.min(
    nominalRampDurationPerPassMs,
    passTraverseTimeS * 1000
  );
  const fieldCycleTimeS =
    passCount * (passTraverseTimeS + turnaroundOverheadS);

  const projectNozzleYawOffset = (
    row: number,
    nominalYMm: number
  ): NozzleYawPoseOffset => {
    const clampedRow = clamp(row, 0, rows - 1);
    const effectiveBankXMm =
      !singleRowMode && rows > 1 ? (clampedRow - (rows - 1) * 0.5) * rowOffsetMm : 0;
    const yawYShiftUm =
      effectiveBankXMm * 1000 * sinYaw + nominalYMm * 1000 * (cosYaw - 1);
    const yawXShiftUm =
      effectiveBankXMm * 1000 * (cosYaw - 1) - nominalYMm * 1000 * sinYaw;
    return { yawXShiftUm, yawYShiftUm };
  };

  return {
    scanSpeedMmS,
    stageAccelMmS2,
    turnaroundOverheadS,
    accelRampDistanceMm,
    rampDurationPerPassMs,
    availableKeepoutRunupMm,
    isConstantVelocityCleared,
    headYawDeg,
    headYawArcsec,
    yawYsplitUm,
    yawArraySpanUm,
    oddEvenPitchPairUm,
    swathXTiltPeakUm,
    fieldCycleTimeS,
    trajectory,
    projectNozzleYawOffset,
  };
}

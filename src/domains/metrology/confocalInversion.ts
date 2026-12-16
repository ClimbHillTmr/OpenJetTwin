import type { CoupledTwinSnapshot, TwinControlState } from '../../contracts/index.ts';
import { clamp, normalizeZero } from '../sharedPrimitives.ts';

export interface ConfocalMeasurementInput {
  measuredNarrowPitchUm: number;
  measuredWidePitchUm: number;
  yawSign: 1 | -1;
  unidirRowXShiftUm: number;
  bidirRowCombHalfSpanUm: number;
  encoderPhysicalXDpi: number;
}

export interface ConfocalInversionContext {
  rowOffsetMm: number;
  nativeNpi: number;
  rows: number;
  scanSpeedMmS: number;
  stageAccelMmS2: number;
  baseStandoffMm: number;
  nominalVelocityMS: number;
  driveVoltageV: number;
  thresholdVoltageV: number;
  footprintDiameterUm: number;
  availableKeepoutRunupMm: number;
}

export type PostCalibrationGrade = 'A+_locked' | 'C_recalibration_needed';

export interface ConfocalInversionPrescription {
  nominalCombinedPitchUm: number;
  measuredYPitchSplitHalfUm: number;
  inferredHeadYawDeg: number;
  recommendedThetaZAdjustArcsec: number;
  inferredRowTimingTrimUm: number;
  recommendedRowDelayTrimUm: number;
  encoderStepUm: number;
  recommendedRowDelayEncoderTicks: number;
  inferredInterRowVelocityDeltaPct: number;
  recommendedInterRowVelTrimDeltaPct: number;
  recommendedRow1VoltageTrimDeltaV: number;
  accelRampDistanceMm: number;
  isConstantVelocityCleared: boolean;
  interRowCoalescenceRisk: boolean;
  predictedPostCalGrade: PostCalibrationGrade;
}

/**
 * Textbook synthetic example: 0.200 deg (720 arcsec) mounting yaw on a 400 NPI (63.50 um)
 * dual-row head with L_row = 2.50 mm (2500 * sin(0.20 deg) = 8.73 um -> 54.77 / 72.23 um)
 * and a standard metric 2540 DPI (10.00 um/tick) optical linear encoder.
 */
export const TYPICAL_YAW_SPLIT_PRESET: ConfocalMeasurementInput = {
  measuredNarrowPitchUm: 54.77,
  measuredWidePitchUm: 72.23,
  yawSign: 1,
  unidirRowXShiftUm: 5.0,
  bidirRowCombHalfSpanUm: -2.0,
  encoderPhysicalXDpi: 2540,
};

/**
 * Canonical single-source geometric yaw inversion from alternating dual-row Y-pitch pair.
 * Shared by both live Dock Calibrator (`inverseCalibrator.ts`) and Confocal Modal (`confocalInversion.ts`).
 */
export function invertHeadYawFromPitchPair(
  measuredNarrowPitchUm: number,
  measuredWidePitchUm: number,
  rowOffsetMm: number,
  rows: number,
  yawSign: 1 | -1
): {
  measuredYPitchSplitHalfUm: number;
  inferredHeadYawDeg: number;
  recommendedThetaZAdjustArcsec: number;
} {
  const pitchSplitSpanUm = measuredWidePitchUm - measuredNarrowPitchUm;
  const measuredYPitchSplitHalfUm = normalizeZero(0.5 * Math.max(0, pitchSplitSpanUm));

  let inferredHeadYawDeg = 0;
  if (rows > 1 && rowOffsetMm > 0) {
    const sinArg = clamp(
      pitchSplitSpanUm / (2 * Math.max(10, rowOffsetMm * 1000)),
      -0.5,
      0.5
    );
    inferredHeadYawDeg = normalizeZero(
      (yawSign * Math.asin(sinArg) * 180) / Math.PI
    );
  }

  return {
    measuredYPitchSplitHalfUm,
    inferredHeadYawDeg,
    recommendedThetaZAdjustArcsec: normalizeZero(-inferredHeadYawDeg * 3600),
  };
}

/**
 * Canonical single-source Row-1 overdrive voltage trim from inter-row velocity delta [%].
 */
export function invertRow1VoltageTrimV(
  interRowVelocityDeltaPct: number,
  driveVoltageV: number,
  thresholdVoltageV: number
): number {
  const overdriveV = Math.max(1.0, driveVoltageV - thresholdVoltageV);
  return normalizeZero(-(interRowVelocityDeltaPct / 100) * overdriveV);
}

export function extractConfocalContext(
  snapshot: CoupledTwinSnapshot
): ConfocalInversionContext {
  return {
    rowOffsetMm: snapshot.scale2.rowOffsetMm,
    nativeNpi: snapshot.preset.geometry.native_npi,
    rows: snapshot.preset.geometry.rows,
    scanSpeedMmS: snapshot.controls.scanSpeedMmS,
    stageAccelMmS2: snapshot.stageWindow.stageAccelMmS2,
    baseStandoffMm: snapshot.controls.baseStandoffMm,
    nominalVelocityMS: Math.max(
      1.0,
      snapshot.scale1.initialVelocityMS ||
        snapshot.preset.waveform.nominal_base_velocity_m_s ||
        5.5
    ),
    driveVoltageV: snapshot.controls.driveVoltageV,
    thresholdVoltageV: snapshot.preset.waveform.threshold_voltage_v,
    footprintDiameterUm: snapshot.scale4.footprintRadiusUm * 2,
    availableKeepoutRunupMm: snapshot.stageWindow.availableKeepoutRunupMm,
  };
}

export function buildCollinearZeroInput(
  nativeNpi: number,
  encoderPhysicalXDpi = 2540
): ConfocalMeasurementInput {
  const nominalPitch = Number((25400 / Math.max(1, nativeNpi)).toFixed(2));
  return {
    measuredNarrowPitchUm: nominalPitch,
    measuredWidePitchUm: nominalPitch,
    yawSign: 1,
    unidirRowXShiftUm: 0,
    bidirRowCombHalfSpanUm: 0,
    encoderPhysicalXDpi,
  };
}

export function solveConfocalInversion(
  input: ConfocalMeasurementInput,
  context: ConfocalInversionContext
): ConfocalInversionPrescription {
  const nominalCombinedPitchUm = 25400 / Math.max(1, context.nativeNpi);
  const {
    measuredYPitchSplitHalfUm,
    inferredHeadYawDeg,
    recommendedThetaZAdjustArcsec,
  } = invertHeadYawFromPitchPair(
    input.measuredNarrowPitchUm,
    input.measuredWidePitchUm,
    context.rowOffsetMm,
    context.rows,
    input.yawSign
  );

  const inferredRowTimingTrimUm = normalizeZero(input.unidirRowXShiftUm);
  const recommendedRowDelayTrimUm = normalizeZero(-input.unidirRowXShiftUm);
  const encoderStepUm = 25400 / Math.max(1, input.encoderPhysicalXDpi);
  const recommendedRowDelayEncoderTicks = normalizeZero(
    recommendedRowDelayTrimUm / encoderStepUm
  );

  const ballisticFlightSpanUm = Math.max(
    1.0,
    context.scanSpeedMmS *
      (context.baseStandoffMm / Math.max(1.0, context.nominalVelocityMS)) *
      1.15
  );
  const inferredInterRowVelocityDeltaPct = normalizeZero(
    -(input.bidirRowCombHalfSpanUm / ballisticFlightSpanUm) * 100
  );
  const recommendedInterRowVelTrimDeltaPct = normalizeZero(
    -inferredInterRowVelocityDeltaPct
  );
  const recommendedRow1VoltageTrimDeltaV = invertRow1VoltageTrimV(
    inferredInterRowVelocityDeltaPct,
    context.driveVoltageV,
    context.thresholdVoltageV
  );

  const accelRampDistanceMm =
    (context.scanSpeedMmS * context.scanSpeedMmS) /
    (2 * Math.max(50, context.stageAccelMmS2));
  const isConstantVelocityCleared =
    accelRampDistanceMm <= context.availableKeepoutRunupMm + 1e-6;
  const interRowCoalescenceRisk =
    context.rows > 1 &&
    input.measuredNarrowPitchUm < context.footprintDiameterUm * 1.02;

  return {
    nominalCombinedPitchUm,
    measuredYPitchSplitHalfUm,
    inferredHeadYawDeg,
    recommendedThetaZAdjustArcsec,
    inferredRowTimingTrimUm,
    recommendedRowDelayTrimUm,
    encoderStepUm,
    recommendedRowDelayEncoderTicks,
    inferredInterRowVelocityDeltaPct,
    recommendedInterRowVelTrimDeltaPct,
    recommendedRow1VoltageTrimDeltaV,
    accelRampDistanceMm,
    isConstantVelocityCleared,
    interRowCoalescenceRisk,
    predictedPostCalGrade: isConstantVelocityCleared
      ? 'A+_locked'
      : 'C_recalibration_needed',
  };
}

export function buildReproduceDefectPatch(
  rx: ConfocalInversionPrescription
): Partial<TwinControlState> {
  return {
    rowMode: 'dual_row',
    headYawDeg: Number(rx.inferredHeadYawDeg.toFixed(5)),
    rowTimingTrimUm: Number(rx.inferredRowTimingTrimUm.toFixed(2)),
    interRowVelocityDeltaPct: Number(rx.inferredInterRowVelocityDeltaPct.toFixed(3)),
  };
}

export function buildClosedLoopLockPatch(): Partial<TwinControlState> {
  return {
    headYawDeg: 0,
    rowTimingTrimUm: 0,
    interRowVelocityDeltaPct: 0,
    abcPhaseCompensation: true,
    ballisticFeedforward: true,
  };
}

export function buildConfocalPrescriptionPayload(
  presetId: string,
  input: ConfocalMeasurementInput,
  context: ConfocalInversionContext,
  rx: ConfocalInversionPrescription
) {
  return {
    schema: 'openjettwin.confocal_inversion_prescription.v1',
    generated_at_utc: new Date().toISOString(),
    architecture_label: 'Dual-Row Staggered Orthogonal Inverse Calibration',
    preset_id: presetId,
    measurement_input: input,
    physical_context: context,
    prescription: rx,
    control_patches: {
      reproduce_defect: buildReproduceDefectPatch(rx),
      closed_loop_lock: buildClosedLoopLockPatch(),
    },
  };
}

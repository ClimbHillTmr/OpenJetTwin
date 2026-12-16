import type {
  CapabilityEnvelope,
  MetrologyCalibrationReport,
  PrintheadPreset,
  Scale1AcousticsResult,
  Scale2ManifoldResult,
  Scale3LatencyResult,
  Scale4BallisticsResult,
  StageMotionWindowResult,
  TriggerSyncResult,
  TwinControlState,
} from '../../contracts/index.ts';
import { clamp, normalizeZero } from '../sharedPrimitives.ts';
import {
  invertHeadYawFromPitchPair,
  invertRow1VoltageTrimV,
} from './confocalInversion.ts';

export function solveInverseMetrologyCalibration(
  preset: PrintheadPreset,
  controls: TwinControlState,
  scale2: Scale2ManifoldResult,
  scale4: Scale4BallisticsResult,
  stageWindow: StageMotionWindowResult
): MetrologyCalibrationReport {
  const rows = Math.max(1, preset.geometry.rows);
  const activeRows = rows > 1 && controls.rowMode === 'single_row_collinear' ? 1 : rows;

  const [measuredNarrowPitchUm, measuredWidePitchUm] = scale4.oddEvenPitchPairUm;
  const yawSign: 1 | -1 = (controls.headYawDeg ?? 0) >= 0 ? 1 : -1;
  const {
    measuredYPitchSplitHalfUm: measuredYPitchSplitUm,
    inferredHeadYawDeg,
    recommendedThetaZAdjustArcsec,
  } = invertHeadYawFromPitchPair(
    measuredNarrowPitchUm,
    measuredWidePitchUm,
    scale2.rowOffsetMm,
    activeRows,
    yawSign
  );

  const recommendedRowDelayTrimUm =
    activeRows > 1 ? normalizeZero(-(controls.rowTimingTrimUm ?? 0)) : 0;

  const interRowVelPct =
    activeRows > 1 ? (controls.interRowVelocityDeltaPct ?? 0) : 0;
  const recommendedInterRowVelTrimDeltaPct = normalizeZero(-interRowVelPct);
  const recommendedRow1VoltageTrimDeltaV =
    activeRows > 1
      ? invertRow1VoltageTrimV(
          interRowVelPct,
          controls.driveVoltageV,
          preset.waveform.threshold_voltage_v
        )
      : 0;

  let alignmentGrade: MetrologyCalibrationReport['alignmentGrade'] = 'A+_locked';
  if (
    scale4.interRowCoalescenceRisk ||
    scale4.keepoutOverhangUm > 8.0 ||
    !stageWindow.isConstantVelocityCleared
  ) {
    alignmentGrade = 'D_critical_defect';
  } else if (
    measuredYPitchSplitUm > 4.0 ||
    scale4.rowRegistrationShiftUm > 4.0 ||
    !(controls.abcPhaseCompensation ?? true)
  ) {
    alignmentGrade = 'C_recalibration_needed';
  } else if (
    measuredYPitchSplitUm > 1.2 ||
    scale4.rowRegistrationShiftUm > 1.5
  ) {
    alignmentGrade = 'B_minor_drift';
  }

  return {
    measuredNarrowPitchUm,
    measuredWidePitchUm,
    measuredYPitchSplitUm,
    inferredHeadYawDeg,
    recommendedThetaZAdjustArcsec,
    recommendedRowDelayTrimUm,
    recommendedRow1VoltageTrimDeltaV,
    recommendedInterRowVelTrimDeltaPct,
    accelRampDistanceMm: stageWindow.accelRampDistanceMm,
    keepoutRunupMarginMm: stageWindow.availableKeepoutRunupMm,
    isConstantVelocityCleared: stageWindow.isConstantVelocityCleared,
    alignmentGrade,
  };
}

export function evaluateCapabilityEnvelope(
  controls: TwinControlState,
  scale1: Scale1AcousticsResult,
  scale2: Scale2ManifoldResult,
  scale3: Scale3LatencyResult,
  triggerSync: TriggerSyncResult
): CapabilityEnvelope {
  const currentConcurrency = Math.max(5, controls.activeConcurrencyPct);
  const maxSafeConcurrencyPct =
    scale2.peakVolumeDroopPct > 0.2
      ? clamp((5.0 / scale2.peakVolumeDroopPct) * currentConcurrency, 8, 100)
      : 100;

  return {
    ohnesorge: scale1.ohnesorge,
    z_number: scale1.zNumber,
    weber: scale1.weber,
    reynolds: scale1.reynolds,
    satellite_free:
      scale1.isJetting && !scale1.hasSatellite && scale1.regime === 'ideal_jetting',
    acoustic_max_freq_khz: triggerSync.acousticMaxFreqKhz,
    tdm_waveform_max_freq_khz: triggerSync.tdmWaveformMaxFreqKhz,
    hardware_bpp_freq_khz: triggerSync.hardwareBppFreqKhz,
    max_line_freq_khz: triggerSync.maxLineFreqKhz,
    actual_req_freq_khz: triggerSync.actualReqFreqKhz,
    is_speed_over_limit: triggerSync.isSpeedOverLimit,
    max_scan_speed_mm_s: triggerSync.maxScanSpeedMmS,
    max_safe_concurrency_pct: maxSafeConcurrencyPct,
    peak_manifold_drop_pct: scale2.peakVolumeDroopPct,
    safe_dry_span_mm: scale3.safeDrySpanMm,
  };
}

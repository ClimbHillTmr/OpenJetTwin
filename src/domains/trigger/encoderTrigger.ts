import type {
  BppMode,
  PrintheadPreset,
  TriggerSyncResult,
  TwinControlState,
} from '../../contracts/index.ts';
import {
  maxDpdForBpp,
  resolveEncoderAndTdmTiming,
} from '../sharedPrimitives.ts';

export const ELECTRONIC_TRIGGER_DELAY_US = 10.0;

export function solveEncoderTriggerSync(
  preset: PrintheadPreset,
  controls: TwinControlState,
  imperialPitchUm: number = 25400 / Math.max(1, preset.geometry.native_npi),
  rowOffsetMm: number = preset.geometry.row_offset_mm,
  nominalFlightTimeUs = 0,
  nominalCouetteDriftUm = 0
): TriggerSyncResult {
  const bppMode: BppMode = controls.bppMode;
  const fallbackNpi = imperialPitchUm > 0 ? 25400 / imperialPitchUm : 400;
  const {
    encoderXdpi,
    encoderGridStepUm,
    actualReqFreqKhz,
    tdmWaveformMaxFreqKhz: rawTdmMaxKhz,
    tdmSinglePhaseSlotUs,
  } = resolveEncoderAndTdmTiming(preset, controls, fallbackNpi);

  const scanSpeedMmS = Math.max(0, controls.scanSpeedMmS);
  const maxAllowedDpd = maxDpdForBpp(
    bppMode,
    bppMode === 4 && preset.waveform.bpp_mode === 4
      ? preset.waveform.palette_dpd
      : undefined
  );
  const effectiveDpd = Math.max(1, Math.min(controls.dpd, maxAllowedDpd));
  const subpulsePeriodUs = Math.max(0.2, controls.subpulsePeriodNs * 1e-3);
  const acousticCycleUs = Math.max(
    0.5,
    effectiveDpd * subpulsePeriodUs + 2.0 * preset.acoustics.damping_tau_us
  );
  const acousticMaxFreqKhz = 1000 / acousticCycleUs;

  const phases = Math.max(1, preset.geometry.shared_wall_phases);
  const tdmWaveformMaxFreqKhz = rawTdmMaxKhz ?? acousticMaxFreqKhz;
  const phaseSlotDurationUs =
    phases > 1
      ? (tdmSinglePhaseSlotUs ??
        effectiveDpd * subpulsePeriodUs + 0.5 * preset.acoustics.damping_tau_us)
      : 0;

  const bppKey = String(bppMode) as '1' | '2' | '4';
  const hardwareBppFreqKhz = preset.limits.max_line_freq_khz_by_bpp[bppKey] ?? 15.0;
  const maxLineFreqKhz = Math.min(
    acousticMaxFreqKhz,
    tdmWaveformMaxFreqKhz,
    hardwareBppFreqKhz
  );

  const isSpeedOverLimit = actualReqFreqKhz > maxLineFreqKhz * 1.01;
  const maxScanSpeedMmS = maxLineFreqKhz * encoderGridStepUm;
  const meanPhaseDelayUs = phases > 1 ? (phases - 1) * 0.5 * phaseSlotDurationUs : 0;

  const rows = Math.max(1, preset.geometry.rows);
  const singleRowMode =
    rows > 1 && controls.rowMode === 'single_row_collinear';
  const abcComp = controls.abcPhaseCompensation ?? true;
  const rowTimingTrimUm = controls.rowTimingTrimUm ?? 0;

  // Substrate-frame ballistic travel minus Couette air entrainment = net aerodynamic lag
  const feedforwardFlightOffsetMm =
    (scanSpeedMmS *
      (ELECTRONIC_TRIGGER_DELAY_US +
        (abcComp ? meanPhaseDelayUs : 0) +
        nominalFlightTimeUs)) /
      1e6 -
    nominalCouetteDriftUm / 1000;

  const baseEncoderRowHalfShiftUm =
    !singleRowMode && rows > 1
      ? abcComp
        ? 0.55 * Math.min(1.4, rowOffsetMm * 0.18)
        : (rowOffsetMm * 1000) % encoderGridStepUm
      : 0;

  const uncompTriadStepUm = phases > 1 ? imperialPitchUm / phases : 0;
  const hwSlotStepUm =
    phases > 1 ? (scanSpeedMmS * phaseSlotDurationUs) / 1000 : 0;
  const abcPhaseSpreadUm =
    phases > 1
      ? (phases - 1) * (abcComp ? hwSlotStepUm : uncompTriadStepUm + hwSlotStepUm)
      : 0;

  const computeAlongScanTriggerShiftUm = (
    nozzlePhase: number,
    nozzleRow: number,
    dirSign: 1 | -1
  ): number => {
    const centeredPhase = nozzlePhase - (phases - 1) * 0.5;
    const centeredRow =
      !singleRowMode && rows > 1 ? nozzleRow - (rows - 1) * 0.5 : 0;

    const phaseSlantUm = abcComp
      ? dirSign * centeredPhase * hwSlotStepUm
      : dirSign * (nozzlePhase * uncompTriadStepUm + centeredPhase * hwSlotStepUm);
    const encoderCombUm = abcComp
      ? centeredRow * (baseEncoderRowHalfShiftUm * 2)
      : dirSign * centeredRow * (baseEncoderRowHalfShiftUm * 2);
    const manualRowTrimXUm = centeredRow * rowTimingTrimUm;

    return phaseSlantUm + encoderCombUm + manualRowTrimXUm;
  };

  return {
    bppMode,
    encoderXdpi,
    encoderGridStepUm,
    actualReqFreqKhz,
    acousticMaxFreqKhz,
    tdmWaveformMaxFreqKhz,
    hardwareBppFreqKhz,
    maxLineFreqKhz,
    isSpeedOverLimit,
    maxScanSpeedMmS,
    phaseSlotDurationUs,
    meanPhaseDelayUs,
    electronicTriggerDelayUs: ELECTRONIC_TRIGGER_DELAY_US,
    feedforwardFlightOffsetMm,
    uncompTriadStepUm,
    hwSlotStepUm,
    abcPhaseSpreadUm,
    baseEncoderRowHalfShiftUm,
    computeAlongScanTriggerShiftUm,
  };
}

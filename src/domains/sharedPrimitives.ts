/**
 * Zero-Dependency Pure Mathematical & Hardware Timing Primitives (`src/domains/sharedPrimitives.ts`).
 * Single source of truth across all seven orthogonal physical domains—eliminating duplicate
 * clamping, deterministic hashing, dpd/palette gating, encoder XDPI grid, and TDM ceiling formulas.
 */

import type { BppMode, DpdLevel, PrintheadPreset, TwinControlState } from '../contracts/index.ts';

/** NPI-agnostic golden-ratio conjugate (phi - 1) for quasi-periodic sub-pixel anti-Moiré interleaving. */
export const GOLDEN_RATIO_CONJUGATE = 0.61803398875;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function normalizeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

/** Deterministic 32-bit integer hash for repeatable nozzle defect masks (zero Math.random jitter). */
export function deterministicHash(index: number, seed = 0): number {
  let h = Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(seed + 0x85ebca6b, 0xc2b2ae35);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Canonical maximum pulses-per-drop allowed by data bit-depth and optional waveform palette. */
export function maxDpdForBpp(bppMode: BppMode, paletteDpd?: readonly number[]): DpdLevel {
  if (bppMode === 1) return 1;
  if (bppMode === 2) return 3;
  if (paletteDpd && paletteDpd.length > 0) {
    const valid = paletteDpd.filter((v) => Number.isFinite(v));
    if (valid.length > 0) {
      return clamp(Math.round(Math.max(...valid)), 1, 6) as DpdLevel;
    }
  }
  return 6;
}

/** Canonical grayscale palette array [0 .. maxDpd] for active bit-depth mode. */
export function resolvePaletteDpd(bppMode: BppMode, presetPaletteDpd?: readonly number[]): number[] {
  if (bppMode === 1) return [0, 1];
  if (bppMode === 2) return [0, 1, 2, 3];
  if (presetPaletteDpd && presetPaletteDpd.length > 0) {
    return presetPaletteDpd.map((d) => clamp(Math.round(d), 0, 6));
  }
  return [0, 1, 2, 3, 4, 5, 6];
}

export interface EncoderAndTdmTiming {
  encoderXdpi: number;
  encoderGridStepUm: number;
  actualReqFreqKhz: number;
  fireFreqHz: number;
  /** Exact multi-segment TDM cycle ceiling [kHz], or null when tdm_segments is unspecified */
  tdmWaveformMaxFreqKhz: number | null;
  /** Single-phase slot duration [us] when tdm_segments is specified, or null otherwise */
  tdmSinglePhaseSlotUs: number | null;
  /** Canonical single-phase TDM slot duration [us] using maxDpdForBpp-clamped effectiveDpd */
  phaseSlotDurationUs: number;
}

/**
 * Canonical optical encoder grid step & multi-segment TDM cycle timing resolver.
 * Shared across Trigger, Manifold Hydraulics, and Benchmark domains without formula drift.
 */
export function resolveEncoderAndTdmTiming(
  preset: PrintheadPreset,
  controls: Pick<TwinControlState, 'encoderXdpi' | 'scanSpeedMmS' | 'pulseWidthNs'> &
    Partial<Pick<TwinControlState, 'bppMode' | 'dpd' | 'subpulsePeriodNs'>>,
  fallbackNpi = 400
): EncoderAndTdmTiming {
  const baseNpi = preset.geometry.native_npi > 0 ? preset.geometry.native_npi : fallbackNpi;
  const encoderXdpi =
    controls.encoderXdpi ?? preset.geometry.encoder_xdpi ?? Math.round(baseNpi * 8);
  const encoderGridStepUm = 25400 / Math.max(100, encoderXdpi);
  const scanSpeedMmS = Math.max(0, controls.scanSpeedMmS);
  const actualReqFreqKhz = scanSpeedMmS / encoderGridStepUm;
  const fireFreqHz = clamp(actualReqFreqKhz * 1000, 500, 65000);

  const phases = Math.max(1, preset.geometry.shared_wall_phases);
  const tdmSegments = preset.waveform.tdm_segments;
  const tdmSlotCycles = preset.waveform.tdm_slot_cycles ?? 20;

  const bppMode: BppMode = controls.bppMode ?? preset.waveform.bpp_mode ?? 2;
  const maxAllowedDpd = maxDpdForBpp(
    bppMode,
    bppMode === 4 && preset.waveform.bpp_mode === 4
      ? preset.waveform.palette_dpd
      : undefined
  );
  const rawDpd = controls.dpd ?? preset.waveform.default_dpd ?? 1;
  const effectiveDpd = clamp(Math.round(rawDpd), 1, maxAllowedDpd);
  const subpulsePeriodUs = Math.max(
    0.2,
    (controls.subpulsePeriodNs ?? preset.waveform.subpulse_period_ns ?? 500) * 1e-3
  );

  if (tdmSegments !== undefined && tdmSegments >= 1) {
    const tdmSinglePhaseSlotUs =
      tdmSegments * tdmSlotCycles * (controls.pulseWidthNs * 1e-3);
    const tCycleUs = phases * tdmSinglePhaseSlotUs;
    const tdmWaveformMaxFreqKhz = 1000 / Math.max(0.5, tCycleUs);
    const phaseSlotDurationUs = phases > 1 ? tdmSinglePhaseSlotUs : 0;
    return {
      encoderXdpi,
      encoderGridStepUm,
      actualReqFreqKhz,
      fireFreqHz,
      tdmWaveformMaxFreqKhz,
      tdmSinglePhaseSlotUs,
      phaseSlotDurationUs,
    };
  }

  const phaseSlotDurationUs =
    phases > 1
      ? effectiveDpd * subpulsePeriodUs + 0.5 * preset.acoustics.damping_tau_us
      : 0;

  return {
    encoderXdpi,
    encoderGridStepUm,
    actualReqFreqKhz,
    fireFreqHz,
    tdmWaveformMaxFreqKhz: null,
    tdmSinglePhaseSlotUs: null,
    phaseSlotDurationUs,
  };
}

/**
 * Canonical mapping from JettingJob optical encoder `column_tick` to nominal X [mm]
 * anchored at the active die left edge (`-dieHalfXMm`).
 */
export function columnTickToNominalXMm(
  columnTick: number,
  dieHalfXMm: number,
  encoderGridStepUm: number
): number {
  const stepMm = Math.max(1e-4, encoderGridStepUm) / 1000;
  return -dieHalfXMm + columnTick * stepMm;
}

/**
 * Canonical inverse mapping from nominal X [mm] to nearest optical encoder `column_tick`.
 */
export function nominalXMmToColumnTick(
  nominalXMm: number,
  dieHalfXMm: number,
  encoderGridStepUm: number
): number {
  const stepMm = Math.max(1e-4, encoderGridStepUm) / 1000;
  return Math.round((nominalXMm + dieHalfXMm) / stepMm);
}

/**
 * Canonical mapping from physical printhead `nozzle_index` (0 .. nozzleCount - 1)
 * centered symmetrically on the active die to nominal Y [mm].
 */
export function nozzleIndexToNominalYMm(
  nozzleIndex: number,
  nozzleCount: number,
  nominalPitchMm: number
): number {
  return (nozzleIndex - (Math.max(1, nozzleCount) - 1) * 0.5) * nominalPitchMm;
}

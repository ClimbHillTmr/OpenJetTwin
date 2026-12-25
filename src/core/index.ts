/**
 * OpenJetTwin Headless Physics Core SDK (`src/core/index.ts`).
 *
 * Pure TypeScript / Node-compatible entry point with zero React, DOM, or WebGL/Three.js
 * dependencies. Suitable for parameter sweeps, optimization loops, CI regression checks,
 * and integration into external scientific or process-engineering pipelines.
 */

export * from '../contracts/index.ts';
export * from '../domains/index.ts';
export {
  BUILTIN_BMP_TEMPLATES,
  encodeSyntheticBmpArrayBuffer,
  parseBmpArrayBuffer,
} from '../utils/bmpCodec.ts';

import type {
  BppMode,
  DpdLevel,
  PrintheadPreset,
  StrategyTag,
  TwinControlState,
} from '../contracts/index.ts';
import { maxDpdForBpp } from '../domains/sharedPrimitives.ts';

/**
 * Pure headless factory building a default `TwinControlState` from any validated
 * `PrintheadPreset` JSON object (no Vite JSON-import dependency).
 */
export function createHeadlessControlsFromPreset(
  preset: PrintheadPreset,
  strategy: StrategyTag = 'hybrid_edge_lock'
): TwinControlState {
  const bppMode: BppMode =
    strategy === 'fine_multipass' ? 1 : (preset.waveform.bpp_mode || 2);
  const maxAllowedDpd = maxDpdForBpp(bppMode, preset.waveform.palette_dpd);

  const defaultDpd =
    strategy === 'fine_multipass'
      ? 1
      : strategy === 'fast_singlepass'
        ? Math.min(3, maxAllowedDpd)
        : Math.min(maxAllowedDpd, Math.max(1, preset.waveform.default_dpd || 2));

  const dpd = (
    bppMode === 1
      ? 1
      : strategy === 'hybrid_edge_lock'
        ? Math.min(maxAllowedDpd, Math.max(2, preset.waveform.default_dpd || 2))
        : defaultDpd
  ) as DpdLevel;

  return {
    presetId: preset.preset_id,
    strategy,
    substrateLayout: 'center_die',
    driveVoltageV: preset.waveform.drive_voltage_v,
    pulseWidthNs: preset.waveform.pulse_width_ns,
    subpulsePeriodNs: preset.waveform.subpulse_period_ns,
    dpd,
    bppMode,
    viscosityMpaS: preset.fluid.viscosity_mpa_s,
    surfaceTensionMnM: preset.fluid.surface_tension_mn_m,
    meniscusPressureMbar: preset.fluid.meniscus_pressure_mbar,
    substratePresetId: 'custom_substrate',
    contactAngleDeg: preset.fluid.contact_angle_deg,
    nonVolatileSolidsRatio: preset.fluid.non_volatile_solids_ratio ?? 1.0,
    vaporShieldingEnabled: true,
    waferBowUm: 50,
    scanSpeedMmS: preset.geometry.native_npi >= 600 ? 140 : 120,
    stageAccelMmS2: 2000,
    baseStandoffMm: 1.0,
    dryZoneSpanMm: 4.2,
    idleLatencyS: 2.5,
    activeConcurrencyPct: 40,
    encoderXdpi: preset.geometry.encoder_xdpi,
    rowMode: 'dual_row',
    headYawDeg: 0,
    rowTimingTrimUm: 0,
    interRowVelocityDeltaPct: 0,
    phaseIsolatedFiring: true,
    abcPhaseCompensation: true,
    moireFreeStepping: true,
    ballisticFeedforward: true,
    injectFaultNozzles: false,
    customCloggedNozzles: preset.geometry.clogged_nozzles,
    customMisdirectedNozzles: preset.geometry.misdirected_nozzles,
  };
}

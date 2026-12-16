import preset400 from '../../presets/generic_400npi_sharedwall_2pl.json';
import preset600 from '../../presets/generic_600npi_mems_3pl.json';
import preset300 from '../../presets/generic_300npi_functional_8pl.json';
import type {
  BppMode,
  DpdLevel,
  PrintheadPreset,
  StrategyTag,
  TwinControlState,
} from '../contracts';

export const BUILTIN_PRESETS: PrintheadPreset[] = [
  preset400 as unknown as PrintheadPreset,
  preset600 as unknown as PrintheadPreset,
  preset300 as unknown as PrintheadPreset,
];

export function createControlsFromPreset(
  preset: PrintheadPreset,
  strategy: StrategyTag = 'hybrid_edge_lock'
): TwinControlState {
  const defaultDpd =
    strategy === 'fine_multipass'
      ? 1
      : strategy === 'fast_singlepass'
        ? 3
        : (Math.min(6, Math.max(1, preset.waveform.default_dpd || 2)) as DpdLevel);

  const bppMode: BppMode =
    strategy === 'fine_multipass' ? 1 : (preset.waveform.bpp_mode || 2);

  return {
    presetId: preset.preset_id,
    strategy,
    substrateLayout: 'center_die',
    driveVoltageV: preset.waveform.drive_voltage_v,
    pulseWidthNs: preset.waveform.pulse_width_ns,
    subpulsePeriodNs: preset.waveform.subpulse_period_ns,
    dpd: strategy === 'hybrid_edge_lock' ? 2 : defaultDpd,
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

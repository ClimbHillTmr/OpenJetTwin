/**
 * Domain Contract 01: Printhead Geometry, Piezo Cavity Acoustics,
 * Common Manifold Hydraulics (intra-row Δk = ±rows shared walls), & Orifice Latency.
 * Strictly aligned with `schemas/printhead_preset.schema.json` (Zero-NDA Clean-Room).
 */

export type CirculationMode = 'through_flow' | 'end_fed_manifold' | 'recirculating_mems';
export type BppMode = 1 | 2 | 4;
export type RowActuationMode = 'dual_row' | 'single_row_collinear';
export type PhaseLabel = 'A' | 'B' | 'C' | 'D';
export type DpdLevel = 1 | 2 | 3 | 4 | 5 | 6;

export type JettingRegime =
  | 'ideal_jetting'
  | 'too_viscous'
  | 'insufficient_energy'
  | 'satellite_breakup'
  | 'splash_atomization';

export interface PrintheadPreset {
  preset_id: string;
  name: string;
  reference_source?: string;
  geometry: {
    nozzle_count: number;
    rows: number;
    native_npi: number;
    nozzle_radius_um: number;
    nozzle_length_um?: number;
    shared_wall_phases: 1 | 2 | 3 | 4;
    row_offset_mm: number;
    circulation_mode?: CirculationMode;
    /** Physical optical X-encoder trigger resolution [DPI] (e.g. 2540; defaults to native_npi * 8) */
    encoder_xdpi?: number;
    /** Explicit fixed clogged/dead physical nozzle indices [0 .. nozzle_count-1] */
    clogged_nozzles?: number[];
    /** Explicit fixed weak/misdirected splitter nozzle indices [0 .. nozzle_count-1] */
    misdirected_nozzles?: number[];
  };
  acoustics: {
    cavity_length_mm: number;
    effective_sound_speed_m_s: number;
    damping_tau_us: number;
    residual_wave_beta?: number;
    shared_wall_coupling: number;
    manifold_load_drop_max_ratio: number;
    /** Active meniscus tail-braking strength [0 .. 1] (0 = unbraked resonance plateau; >0 = active meniscus tail brake) */
    tail_braking_factor?: number;
    /** Sub-threshold non-firing meniscus micro-agitation thermal gain [0 .. 1] */
    subthreshold_agitation_gain?: number;
    /** Uncooled piezo array dense-firing self-heating thermal gain [0 .. 1] */
    thermal_self_heating_gain?: number;
    /** Reference active same-phase neighbor count (0 .. 2) present when nominal_base_drop_pl was calibrated */
    baseline_crosstalk_reference?: number;
  };
  fluid: {
    density_kg_m3: number;
    viscosity_mpa_s: number;
    surface_tension_mn_m: number;
    meniscus_pressure_mbar: number;
    contact_angle_deg: number;
    open_time_safe_s?: number;
    open_time_misfire_s?: number;
    /** Optional asymmetric through-flow supply pressure [mbar] */
    supply_pressure_mbar?: number;
    /** Optional asymmetric through-flow return vacuum pressure [mbar] */
    return_pressure_mbar?: number;
    /** Non-volatile solids fraction (0.05 .. 1.0; default 1.0) */
    non_volatile_solids_ratio?: number;
  };
  waveform: {
    drive_voltage_v: number;
    threshold_voltage_v: number;
    pulse_width_ns: number;
    subpulse_period_ns: number;
    nominal_base_drop_pl?: number;
    nominal_base_velocity_m_s?: number;
    default_dpd: number;
    bpp_mode: BppMode;
    palette_dpd?: number[];
    /** Number of active multi-segment waveform blocks per phase slot (e.g. 1, 2, 4) */
    tdm_segments?: number;
    /** Number of TDM clock cycles per waveform segment (default 20) */
    tdm_slot_cycles?: number;
    /** Hardware DAC quantization step [mV] (e.g. 25.0 mV) */
    dac_step_mv?: number;
  };
  limits: {
    voltage_range_v: [number, number];
    pulse_width_range_ns?: [number, number];
    max_line_freq_khz_by_bpp: Record<'1' | '2' | '4', number>;
  };
}

export interface Scale1AcousticsResult {
  acousticTransitNs: number;
  viscousDampingZeta: number;
  resonanceEfficiency: number;
  effectiveViscosityMpaS: number;
  meniscusState: 'stable' | 'flooding' | 'air_ingestion';
  meniscusSagRatio: number;
  baseDropVolumePl: number;
  idealCoalescedVolumePl: number;
  nonlinearGainRatio: number;
  initialVelocityMS: number;
  mainDropVolumePl: number;
  satelliteVolumePl: number;
  satelliteVelocityMS: number;
  hasSatellite: boolean;
  isJetting: boolean;
  ligamentAspectRatio: number;
  criticalLigamentRatio: number;
  /** Dimensionless numbers strictly evaluated on nozzle orifice DIAMETER D = 2 * R_noz */
  ohnesorge: number;
  zNumber: number;
  weber: number;
  reynolds: number;
  regime: JettingRegime;
  /** Hardware DAC quantized & range-clamped effective drive voltage [V] */
  effectiveDriveVoltageV: number;
  /** True when requested voltage exceeded limits.voltage_range_v and was clamped to [vMin, vMax] */
  voltageClamped: boolean;
  /** Near-threshold stochastic droplet volume jitter CV [%] */
  thresholdJitterCvPct: number;
  /** Active tail-braking factor applied [0 .. 1] */
  tailBrakingFactor: number;
  /** Solver-derived stroboscopic breakup milestones [us] */
  strobeKinematics: {
    meniscusRetractUs: number;
    pinchOffUs: number;
    coalesceUs: number;
    satellitePinchUs: number;
  };
  /** Volume & velocity ladder across dpd = 1..6 for multi-pulse grayscale comparison */
  dpdLadder: {
    dpd: number;
    volumePl: number;
    velocityMS: number;
    hasSatellite: boolean;
    satShare: number;
    weber: number;
    reynolds: number;
  }[];
  /** Sampled waveform & cavity pressure trace for Viewport 1 oscilloscope */
  waveformTrace: {
    tUs: number;
    voltageV: number;
    cavityPressureKpa: number;
  }[];
  /** Phase timestamps [us] for the 5-segment pull-dwell-push-brake-ringdown firing waveform */
  waveformPhases: {
    prePullStartUs: number;
    prePullEndUs: number;
    dwellEndUs: number;
    pushEndUs: number;
    brakeEndUs: number;
    cycleEndUs: number;
  };
}

export interface NozzleChannelState {
  index: number;
  row: number;
  inRowIndex: number;
  rowOffsetXMm: number;
  yMm: number;
  phase: number; // 0: A, 1: B, 2: C, 3: D
  phaseLabel: PhaseLabel;
  phaseFireDelayUs: number;
  /** Background hydraulic load mask (driven by activeConcurrencyPct / BMP duty) */
  active: boolean;
  /** True when nozzle is printable in the compiled pattern (distinct from background hydraulic load) */
  isEnabledForPattern: boolean;
  sameSlotNeighborCount: number;
  adjacentCrossPhaseCount: number;
  dpd: number;
  faultType: 'healthy' | 'weak' | 'dead';
  manifoldPressureDropMbar: number;
  loadEfficiency: number;
  wallEfficiency: number;
  thermalGainFactor: number;
  channelVolumeFactor: number;
  steadyVelocityFactor: number;
  wallDeflectionDeg: number;
  latencyIdleS: number;
  latencyVelocityFactor: number;
  isMisfire: boolean;
  effectiveVolumePl: number;
  effectiveVelocityMS: number;
}

export interface Scale2ManifoldResult {
  imperialPitchUm: number;
  intraRowPitchUm: number;
  arraySpanMm: number;
  rowOffsetMm: number;
  activeRowCount: number;
  interRowArrivalLagMs: number;
  dualRowSinglePhaseMaxGapUm: number;
  phaseSlotDurationUs: number;
  activeNozzleCount: number;
  totalFlowRateNlS: number;
  peakPressureDropMbar: number;
  peakVolumeDroopPct: number;
  meanVolumeDroopPct: number;
  /** Estimated uncooled PZT dense-firing temperature rise ΔT [°C] */
  thermalDeltaTC: number;
  /** Net dense-array self-heating thermal volume gain multiplier (>= 1.0) */
  thermalVolumeGainFactor: number;
  /** Young-Laplace maximum meniscus capillary pressure ceiling 4*gamma/D [mbar] */
  capillaryCeilingMbar: number;
  /** True when meniscus vacuum stays safely within capillary air-ingestion & return cavitation limits */
  isMeniscusStable: boolean;
  crosstalkViolationCount: number;
  deadNozzleCount: number;
  weakNozzleCount: number;
  misfireNozzleCount: number;
  nozzles: NozzleChannelState[];
}

export interface Scale3LatencyResult {
  effectiveIdleS: number;
  crossingDryZoneS: number;
  localViscosityRatio: number;
  firstDropVelocityRatio: number;
  status: 'safe' | 'velocity_droop' | 'misfire';
  safeDrySpanMm: number;
  misfireDrySpanMm: number;
}

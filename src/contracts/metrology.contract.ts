/**
 * Domain Contract 04: 3D Gap Ballistics, Realized Dot-Matrix, Capability Envelope,
 * & Inverse Printhead-Stage Decoupling Metrology Calibrator.
 */

import type {
  BmpSimulationConfig,
  BmpSimulationSummary,
} from './bmp.contract.ts';
import type {
  BppMode,
  DpdLevel,
  PrintheadPreset,
  RowActuationMode,
  Scale1AcousticsResult,
  Scale2ManifoldResult,
  Scale3LatencyResult,
} from './printhead.contract.ts';
import type { StageMotionWindowResult } from './stage.contract.ts';
import type { SubstrateLayoutMode, SubstratePresetId } from './substrate.contract.ts';
import type {
  ImpactSpreadingDiagnostic,
  LevelingPatchSizeMm,
  LevelingSpectralField,
} from './leveling.contract.ts';
import type {
  JettingJob,
  StrategyTag,
  SwathPlanSpec,
  TriggerSyncResult,
} from './trigger.contract.ts';

export interface LandedDropletPoint {
  id: number;
  nozzleIndex: number;
  phase: number;
  row: number;
  abcShiftUm: number;
  yawYShiftUm: number;
  xMm: number;
  yMm: number;
  nominalXMm: number;
  nominalYMm: number;
  footprintRadiusUm: number;
  dryRadiusUm?: number;
  dryThicknessNm?: number;
  volumePl: number;
  dryVolumePl?: number;
  dpd: number;
  passIndex: number;
  direction: '+X' | '-X';
  zone: 'deep_trench' | 'shallow_mesa' | 'keepout_spill';
  isSatellite: boolean;
  isSplashCoalesced?: boolean;
  inKeepout: boolean;
  standoffGapMm: number;
  flightTimeUs: number;
}

export interface PassBallisticsSummary {
  passIndex: number;
  direction: '+X' | '-X';
  dropCount: number;
  activeNozzleMin: number;
  activeNozzleMax: number;
  cumulativeCoveragePct: number;
}

export interface Scale4BallisticsResult {
  mainDropDiameterUm: number;
  satelliteDiameterUm: number;
  nominalFlightTimeUs: number;
  impactVelocityMS: number;
  aerodynamicDecelPct: number;
  couetteDriftUm: number;
  netAeroLagUm?: number;
  bowInducedShiftPeakUm: number;
  abcPhaseSpreadUm: number;
  rowRegistrationShiftUm: number;
  interRowVelocityCombUm: number;
  yawYsplitUm: number;
  oddEvenPitchPairUm: [number, number];
  interRowCoalescenceRisk: boolean;
  swathXTiltPeakUm: number;
  zipperPhaseErrorUm: number;
  /** Rendered primary contact footprint radius [um] */
  footprintRadiusUm: number;
  /** Initial wet spreading radius [um] */
  wetFootprintRadiusUm: number;
  /** Pinned/cured dry footprint radius [um] */
  dryFootprintRadiusUm: number;
  /** Equivalent post-evaporation dry film / dome thickness [nm] */
  dryFilmThicknessNm: number;
  /** Total volatile / evaporative volume loss [%] */
  evaporationLossPct: number;
  /** Dual-row Δt = L_row / V_scan differential pinning asymmetry [%] */
  interRowPinningAsymmetryPct: number;
  /** Count of overdrive impact splash / merged giant droplet clusters */
  splashCoalescedCount: number;
  landingRmsErrorUm: number;
  keepoutOverhangUm: number;
  keepoutViolationCount: number;
  satelliteArtifactCount: number;
  moireContrastPct: number;
  trenchCoverageCvPct: number;
  mesaCoverageCvPct: number;
  passCount: number;
  fieldCycleTimeS: number;
  /** Single pass traversal + turnaround delay between consecutive passes [s] */
  interPassDelayS: number;
  passSummaries: PassBallisticsSummary[];
  dots: LandedDropletPoint[];
  /** Optional exact 1:1 full-resolution droplets inside the active micro-leveling ROI for physical-pitch BMPs */
  levelingRoiDots?: LandedDropletPoint[];
}

export interface CapabilityEnvelope {
  ohnesorge: number;
  z_number: number;
  weber: number;
  reynolds: number;
  satellite_free: boolean;
  acoustic_max_freq_khz: number;
  tdm_waveform_max_freq_khz?: number;
  hardware_bpp_freq_khz: number;
  max_line_freq_khz: number;
  actual_req_freq_khz: number;
  is_speed_over_limit: boolean;
  max_scan_speed_mm_s: number;
  max_safe_concurrency_pct: number;
  peak_manifold_drop_pct: number;
  safe_dry_span_mm: number;
}

export interface MetrologyCalibrationReport {
  measuredNarrowPitchUm: number;
  measuredWidePitchUm: number;
  measuredYPitchSplitUm: number;
  inferredHeadYawDeg: number;
  recommendedThetaZAdjustArcsec: number;
  recommendedRowDelayTrimUm: number;
  recommendedRow1VoltageTrimDeltaV: number;
  recommendedInterRowVelTrimDeltaPct: number;
  accelRampDistanceMm: number;
  keepoutRunupMarginMm: number;
  isConstantVelocityCleared: boolean;
  identifiability: 'full_bidirectional' | 'unidirectional_ambiguous' | 'insufficient_data';
  sampleDotCount: number;
  alignmentGrade: 'A+_locked' | 'B_minor_drift' | 'C_recalibration_needed' | 'D_critical_defect';
}

export interface TwinControlState {
  presetId: string;
  strategy: StrategyTag;
  substrateLayout?: SubstrateLayoutMode;
  // Printhead Acoustics & Grayscale Waveform Domain
  driveVoltageV: number;
  pulseWidthNs: number;
  subpulsePeriodNs: number;
  dpd: DpdLevel;
  bppMode: BppMode;
  // Fluidics & Meniscus Domain
  viscosityMpaS: number;
  surfaceTensionMnM: number;
  meniscusPressureMbar: number;
  // Independent Substrate Material & Wetting Domain
  substratePresetId?: SubstratePresetId;
  contactAngleDeg: number;
  nonVolatileSolidsRatio?: number;
  precursorSuperspreadGain?: number;
  vaporShieldingEnabled?: boolean;
  /** Optional vapor-shielding gain override [0 .. 1] for chamber / solvent-vapor studies */
  vaporShieldingGain?: number;
  /** Optional solvent pinning half-life override [ms] for high/low boiling solvent studies */
  pinningHalfLifeMs?: number;
  /** Optional physical stepper field [scanLengthXMm, fieldWidthYMm] for accurate inter-pass delay */
  customFieldSizeMm?: [number, number];
  waferBowUm: number;
  // Independent Motion-Stage Kinematics Domain
  scanSpeedMmS: number;
  stageAccelMmS2?: number;
  baseStandoffMm: number;
  dryZoneSpanMm: number;
  idleLatencyS: number;
  activeConcurrencyPct: number;
  // Dual-Row Attitude, Encoder Trigger Sync & Swath Planner Policies
  encoderXdpi?: number;
  rowMode?: RowActuationMode;
  headYawDeg?: number;
  rowTimingTrimUm?: number;
  interRowVelocityDeltaPct?: number;
  phaseIsolatedFiring: boolean;
  abcPhaseCompensation?: boolean;
  moireFreeStepping: boolean;
  ballisticFeedforward: boolean;
  injectFaultNozzles: boolean;
  customCloggedNozzles?: number[];
  customMisdirectedNozzles?: number[];
  /** Optional imported or synthetic `.bmp` raster driving coupled 7-domain simulation */
  bmpConfig?: BmpSimulationConfig;
  /** Optional imported `JettingJob` JSON replaying explicit per-pass `[tick, nozzle, level]` events */
  importedJob?: JettingJob;
  /** Optional micro-patch FOV size [mm] for 2D thin-film leveling ROI (default 0.8 mm) */
  levelingPatchSizeMm?: LevelingPatchSizeMm;
  /** Optional wafer coordinate center [xMm, yMm] of the Stage 3 micro-leveling ROI (default [0, 0]) */
  levelingRoiCenterMm?: [number, number];
  /** Lattice packing topology ('rect' default, 'hex' equilateral staggered rows) */
  latticeMode?: 'rect' | 'hex';
  /** Optional discrete base pass count override (1P / 2P / 4P / 6P) */
  passCountOverride?: 1 | 2 | 4 | 6;
  /** Optional target lattice pitch [um] overriding default column/row spacing in synthetic mode */
  targetMeanPitchUm?: number;
  /** Enables multi-pass inter-pass evaporation & pinning awareness in leveling (default true) */
  interPassPinningEnabled?: boolean;
  /** Multi-pass leveling mode: 'simultaneous' (default) or 'sequential' (deposit -> evolve -> deposit) */
  passDepositionMode?: import('./leveling.contract.ts').LevelingDepositionMode;
  /** Leveling viscosity law: 'exponential' (default) or 'krieger_dougherty' concentration-dependent mu(phi) */
  levelingViscosityModel?: import('./leveling.contract.ts').LevelingViscosityModel;
}

export interface CoupledTwinSnapshot {
  solveDurationMs: number;
  preset: PrintheadPreset;
  controls: TwinControlState;
  substrate: import('./substrate.contract.ts').SubstrateFieldGeometry;
  swathPlan: SwathPlanSpec;
  bmpSummary?: BmpSimulationSummary;
  scale1: Scale1AcousticsResult;
  scale2: Scale2ManifoldResult;
  scale3: Scale3LatencyResult;
  scale4: Scale4BallisticsResult;
  stageWindow: StageMotionWindowResult;
  triggerSync: TriggerSyncResult;
  metrology: MetrologyCalibrationReport;
  envelope: CapabilityEnvelope;
  impactSpreading: ImpactSpreadingDiagnostic;
  levelingField: LevelingSpectralField;
}

export interface StrategyBenchmarkRow {
  strategy: StrategyTag;
  title: string;
  subtitle: string;
  bppMode: BppMode;
  paletteLabel: string;
  passCount: number;
  fieldCycleTimeS: number;
  totalDeliveredVolumeNl: number;
  peakManifoldDroopPct: number;
  satelliteCount: number;
  keepoutOverhangUm: number;
  landingRmsErrorUm: number;
  trenchUniformityCvPct: number;
  mesaUniformityCvPct: number;
  overallScore: number;
  isRecommended: boolean;
  verdict: string;
}

export interface ComplianceCheckResult {
  valid: boolean;
  kind: 'preset' | 'job' | 'unknown';
  errors: string[];
  warnings: string[];
  sanitizedNote: string;
}

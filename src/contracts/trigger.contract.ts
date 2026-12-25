/**
 * Domain Contract 03: Swath Pass Planner & Position-Synchronized Optical Encoder Trigger (PSO).
 * Governs multi-pass swath scheduling, golden-ratio quasi-periodic Y stepping, configurable encoder XDPI,
 * dynamic TDM multi-segment waveform ceiling, ABC 3-phase lock, inter-row delay trim Δx_row, and flight feedforward.
 */

import type { BppMode, RowActuationMode } from './printhead.contract.ts';

export type StrategyTag =
  | 'fine_multipass'
  | 'fast_singlepass'
  | 'hybrid_edge_lock'
  | 'custom';

export interface JettingPassEvent {
  pass_index: number;
  direction: '+X' | '-X';
  y_subpixel_shift_um: number;
  palette_dpd: number[];
  /** Compact tuple [column_tick, nozzle_index, level_code] */
  events: [number, number, number][];
}

export interface JettingJob {
  job_id: string;
  preset_id: string;
  strategy_tag?: StrategyTag;
  stage: {
    scan_speed_mm_s: number;
    stage_accel_mm_s2?: number;
    base_standoff_mm: number;
    wafer_bow_amplitude_um?: number;
    dry_zone_span_mm?: number;
    row_mode?: RowActuationMode;
    head_yaw_deg?: number;
    row_timing_trim_um?: number;
    inter_row_velocity_delta_pct?: number;
    bidirectional: boolean;
    ballistic_feedforward: boolean;
    moire_free_stepping: boolean;
    phase_isolated_firing?: boolean;
    abc_phase_compensation?: boolean;
  };
  passes: JettingPassEvent[];
}

export interface PlannedPassDescriptor {
  passIndex: number;
  logicalPass: number;
  rowInterleaveSubPass: number;
  direction: '+X' | '-X';
  dirSign: 1 | -1;
  subpixelShiftUm: number;
  xShiftPassMm: number;
}

export type SwathPatternSource = 'synthetic' | 'bmp' | 'imported_job';

export interface ImportedJobEvent {
  passIndex: number;
  direction: '+X' | '-X';
  ySubpixelShiftUm: number;
  columnTick: number;
  nozzleIndex: number;
  dpd: number;
}

export interface ExactBmpRoiFiringSite {
  rawCol: number;
  rawRow: number;
  nominalXMm: number;
  nominalYMm: number;
  nozzleIdx: number;
  dpd: number;
  logicalPass: number;
  passIndex: number;
  direction: '+X' | '-X';
  dirSign: 1 | -1;
}

export interface SwathPlanSpec {
  patternSource: SwathPatternSource;
  latticeMode: 'rect' | 'hex';
  singleRowMode: boolean;
  basePassCount: number;
  passCount: number;
  colSpacingMm: number;
  rowPitchMm?: number;
  /** Effective nearest-neighbor center-to-center pitch in the active printing pattern [um] */
  nominalDropSpacingUm: number;
  nCols: number;
  nRows: number;
  centerNozzleIdx: number;
  paletteDpd: number[];
  passes: PlannedPassDescriptor[];
  bmpSummary?: import('./bmp.contract.ts').BmpSimulationSummary;
  /** Optional per-nozzle [0 .. 1] duty profile derived from active BMP raster */
  perNozzleDutyOverride?: Float64Array;
  /** Optional per-nozzle representative dpd [0 .. 6] derived from active BMP raster */
  perNozzleRepDpdOverride?: Uint8Array;
  resolveNozzleIndexForRow: (rowIdx: number, pass: PlannedPassDescriptor) => number;
  resolveNominalXMm?: (colIdx: number, xShiftPassMm: number, rowIdx?: number) => number;
  resolveNominalYMm?: (rowIdx: number, subpixelShiftUm: number) => number;
  /** Optional exact 1:1 full-resolution pixel extractor for physical-pitch BMP micro-ROI inspection */
  extractExactRoiFiringSites?: (
    xMinMm: number,
    xMaxMm: number,
    yMinMm: number,
    yMaxMm: number
  ) => ExactBmpRoiFiringSite[];
  importedJobEvents?: ImportedJobEvent[];
  decideFireDpd: (
    logicalPass: number,
    rowIdx: number,
    colIdx: number,
    inDeepTrench: boolean,
    distToKeepoutUm: number
  ) => number;
}

export interface TriggerSyncResult {
  bppMode: BppMode;
  /** Active optical X-encoder trigger resolution [DPI] (e.g. 2540 XDPI -> 10.00 um) */
  encoderXdpi: number;
  encoderGridStepUm: number;
  actualReqFreqKhz: number;
  acousticMaxFreqKhz: number;
  /** Exact multi-segment TDM cycle ceiling 1 / (phases * tdm_segments * tdm_slot_cycles * pulseWidth) [kHz] */
  tdmWaveformMaxFreqKhz: number;
  hardwareBppFreqKhz: number;
  maxLineFreqKhz: number;
  isSpeedOverLimit: boolean;
  maxScanSpeedMmS: number;
  phaseSlotDurationUs: number;
  meanPhaseDelayUs: number;
  electronicTriggerDelayUs: number;
  feedforwardFlightOffsetMm: number;
  uncompTriadStepUm: number;
  hwSlotStepUm: number;
  abcPhaseSpreadUm: number;
  baseEncoderRowHalfShiftUm: number;
  /**
   * Computes strictly along-scan (X-axis) firing offset [um] for a given nozzle & scan direction.
   * Orthogonal Iron Law: Encoder trigger timing NEVER produces any cross-scan (Y-axis) displacement.
   */
  computeAlongScanTriggerShiftUm: (
    nozzlePhase: number,
    nozzleRow: number,
    dirSign: 1 | -1
  ) => number;
}

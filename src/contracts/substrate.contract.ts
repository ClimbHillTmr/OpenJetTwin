/**
 * Domain Contract 02A: Independent Substrate Material, Surface Wetting,
 * Precursor-Film Superspreading, Solvent Evaporation Shrinkage & Topography Domain.
 * Strictly decoupled from Motion-Stage Kinematics (`stage.contract.ts`) and Printhead Acoustics.
 */

export type SubstrateLayoutMode = 'center_die';

export type SubstratePresetId =
  | 'high_dome_glass'
  | 'low_angle_coated_glass'
  | 'plasma_primed_wafer'
  | 'patterned_quartz_template'
  | 'custom_substrate';

export interface FiducialPointMm {
  xMm: number;
  yMm: number;
}

export interface SubstrateMaterialPreset {
  id: SubstratePresetId;
  nameZh: string;
  nameEn: string;
  descriptionZh: string;
  descriptionEn: string;
  /** Equilibrium or effective precursor contact angle [deg] (supports 0.2° .. 120°) */
  contactAngleDeg: number;
  /** Non-volatile solids volume fraction (0.05 .. 1.0; 1.0 = 100% UV monomer, ~0.40 = solvent-borne resist) */
  nonVolatileSolidsRatio: number;
  /** Precursor-film superspreading amplification factor (>= 1.0; >1 active in sub-2° regime) */
  precursorSuperspreadGain: number;
  /** Dense-array local monomer/solvent vapor shielding factor [0 .. 1] reducing open-air evaporation loss */
  vaporShieldingGain: number;
  /** Characteristic solvent pinning half-life [ms] governing dual-row Δt = L_row / V_scan asymmetry */
  pinningHalfLifeMs: number;
  /** Typical macroscopic wafer/substrate bow amplitude [um] */
  defaultWaferBowUm: number;
}

export interface SubstrateWettingInput {
  wetVolumePl: number;
  contactAngleDeg: number;
  nonVolatileSolidsRatio: number;
  precursorSuperspreadGain: number;
  vaporShieldingGain: number;
  pinningHalfLifeMs: number;
  /** Local array firing concurrency [0 .. 1] modulating vapor shielding */
  activeConcurrencyRatio: number;
  /** Inter-row arrival time lag Δt = L_row / V_scan [ms] (0 for single-row or Row 0) */
  interRowLagMs?: number;
  /** Open-air exposure window before UV cure [s] for volatile loss estimation */
  openCureDelayS?: number;
}

export interface SubstrateWettingEvaluation {
  /** Initial landed wet droplet volume [pL] */
  wetVolumePl: number;
  /** Remaining cured/dried droplet volume after volatile solvent & open-air evaporation [pL] */
  dryVolumePl: number;
  /** Realized effective contact angle after precursor-film relaxation [deg] (down to 0.2°) */
  effectiveContactAngleDeg: number;
  /** Maximum wet spreading contact footprint radius [um] */
  wetFootprintRadiusUm: number;
  /** Pinned/dried contact footprint radius [um] */
  dryFootprintRadiusUm: number;
  /** Initial wet spherical-cap apex height [um] */
  wetApexHeightUm: number;
  /** Equivalent post-evaporation dry film / dome mean thickness [nm] */
  dryFilmThicknessNm: number;
  /** Total volume shrinkage / evaporative loss percentage [%] */
  evaporationLossPct: number;
  /** Fractional contact-line pinning progress [0 .. 1] at inter-row arrival lag Δt */
  interRowPinningProgress: number;
}

export interface SubstrateFieldGeometry {
  layout: SubstrateLayoutMode;
  presetId: SubstratePresetId;
  materialNameZh: string;
  materialNameEn: string;
  contactAngleDeg: number;
  nonVolatileSolidsRatio: number;
  precursorSuperspreadGain: number;
  vaporShieldingGain: number;
  pinningHalfLifeMs: number;
  vaporShieldingEnabled: boolean;
  fieldHalfX: number;
  fieldHalfY: number;
  /** Optional physical stepper/scanner field dimensions [scanLengthXMm, fieldWidthYMm] for real inter-pass timing */
  customFieldSizeMm?: [number, number];
  /** Optional explicit physical scan stroke length [mm] derived from customFieldSizeMm[0] */
  scanFieldLengthMm?: number;
  dieHalfX: number;
  dieHalfY: number;
  collarWidthMm: number;
  outerKeepoutMarginXMm: number;
  outerKeepoutMarginYMm: number;
  fiducialsMm: FiducialPointMm[];
  localStandoffGapMm: (xMm: number, yMm: number) => number;
  isInsideKeepoutNominal: (xMm: number, yMm: number) => boolean;
  isInsideDeepTrench: (xMm: number, yMm: number) => boolean;
  distanceToKeepoutBorderUm: (xMm: number, yMm: number) => number;
  computeKeepoutOverhangUm: (xMm: number, yMm: number, footRadiusUm: number) => number;
  evaluateDropletWetting: (
    wetVolumePl: number,
    options?: {
      activeConcurrencyRatio?: number;
      interRowLagMs?: number;
      contactAngleOverrideDeg?: number;
    }
  ) => SubstrateWettingEvaluation;
}

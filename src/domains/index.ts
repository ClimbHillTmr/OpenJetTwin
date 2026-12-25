/**
 * Seven-Domain Orthogonal Printhead, Independent Substrate & Motion-Stage Pipeline (`src/domains/index.ts`).
 *
 * Strictly Unidirectional DAG Execution Order:
 *   1. `domains/substrate` -> Independent substrate material preset, superspreading, solvent dry-film & wafer-bow H(x,y)
 *   2. `domains/planner`   -> Synthetic Fine/Fast/Hybrid or imported `.bmp` raster swath compiler, golden-ratio Y-step & nozzle duty profile
 *   3. `domains/printhead` -> Piezo cavity acoustics (Scale 1), orifice open-time latency (Scale 3),
 *                             & multi-nozzle Poisson manifold + self-heating gain + Δk=±rows walls (Scale 2)
 *   4. `domains/stage`     -> Pure motion-stage trapezoidal XY acceleration ramp clearance & 2D yaw attitude
 *   5. `domains/trigger`   -> Configurable XDPI optical encoder PSO + dynamic TDM line-freq gate & flight FF
 *   6. `domains/ballistics`-> 3D Schiller-Naumann + Couette shear flight, dry-film shrinkage & splash coalescence
 *   7. `domains/metrology` -> Inverse decoupling calibrator (Δθ_z arcsec / Δx_row / ΔV_row1 / confocal dome)
 */

import type {
  CoupledTwinSnapshot,
  PrintheadPreset,
  StrategyBenchmarkRow,
  TwinControlState,
} from '../contracts/index.ts';
import {
  computeSphericalCapFootprintUm,
  integrateDropletBallistics,
  mergeOverdriveSplashClusters,
  sampleDropletFlightTrajectory,
  solveBallisticsWithDomains,
} from './ballistics/index.ts';
import {
  buildJettingJobExport,
  runThreeStrategyBenchmarkWithSolver,
} from './benchmarkAndExport.ts';
import {
  buildLevelingSpectralField,
  buildLevelingSpectralFieldFromHeightMap,
  computeConcentrationViscosityMpaS,
  dct1d,
  dct2d,
  evaluateImpactSpreading,
  evaluateLevelingAtTime,
  extractCrossSection,
  fft1dRadix2,
  idct1d,
  idct2d,
  integrateKriegerMobilityMs,
  runSequentialMultiPassLeveling,
} from './leveling/index.ts';
import {
  buildClosedLoopLockPatch,
  buildCollinearZeroInput,
  buildConfocalPrescriptionPayload,
  buildReproduceDefectPatch,
  evaluateCapabilityEnvelope,
  extractConfocalContext,
  solveConfocalInversion,
  solveInverseMetrologyCalibration,
  TYPICAL_YAW_SPLIT_PRESET,
} from './metrology/index.ts';
import {
  columnTickToNominalXMm,
  compileBmpSwathPassPlan,
  compileSwathPassPlan,
  mapBmpPixelToDpd,
  nominalXMmToColumnTick,
  nozzleIndexToNominalYMm,
  resolveEffectiveBmpPolarity,
} from './planner/index.ts';
import {
  computeAcousticCoupling,
  computeDerbyMaxWeber,
  resolveMeniscusCapillaryGate,
  solveScale1Acoustics,
  solveScale2ManifoldAndCrosstalk,
  solveScale3OpenTimeLatency,
} from './printhead/index.ts';
import {
  clamp,
  deterministicHash,
  GOLDEN_RATIO_CONJUGATE,
  maxDpdForBpp,
  normalizeZero,
  resolveEncoderAndTdmTiming,
  resolvePaletteDpd,
} from './sharedPrimitives.ts';
import {
  buildStageTrajectoryProfile,
  solveStageMotionWindow,
} from './stage/index.ts';
import {
  computeSphericalCapWetRadiusUm,
  evaluateSubstrateDropletWetting,
  getSubstrateGeometry,
  getSubstratePresetById,
  LIST_SUBSTRATE_PRESETS,
  SUBSTRATE_MATERIAL_PRESETS,
} from './substrate/index.ts';
import {
  ELECTRONIC_TRIGGER_DELAY_US,
  solveEncoderTriggerSync,
} from './trigger/index.ts';

export {
  buildClosedLoopLockPatch,
  buildCollinearZeroInput,
  buildConfocalPrescriptionPayload,
  buildJettingJobExport,
  buildLevelingSpectralField,
  buildLevelingSpectralFieldFromHeightMap,
  buildReproduceDefectPatch,
  buildStageTrajectoryProfile,
  clamp,
  columnTickToNominalXMm,
  compileBmpSwathPassPlan,
  compileSwathPassPlan,
  computeAcousticCoupling,
  computeConcentrationViscosityMpaS,
  computeDerbyMaxWeber,
  computeSphericalCapFootprintUm,
  computeSphericalCapWetRadiusUm,
  dct1d,
  dct2d,
  deterministicHash,
  ELECTRONIC_TRIGGER_DELAY_US,
  evaluateCapabilityEnvelope,
  evaluateImpactSpreading,
  evaluateLevelingAtTime,
  evaluateSubstrateDropletWetting,
  extractConfocalContext,
  extractCrossSection,
  fft1dRadix2,
  getSubstrateGeometry,
  getSubstratePresetById,
  GOLDEN_RATIO_CONJUGATE,
  idct1d,
  idct2d,
  integrateDropletBallistics,
  integrateKriegerMobilityMs,
  LIST_SUBSTRATE_PRESETS,
  mapBmpPixelToDpd,
  maxDpdForBpp,
  mergeOverdriveSplashClusters,
  nominalXMmToColumnTick,
  normalizeZero,
  nozzleIndexToNominalYMm,
  resolveEffectiveBmpPolarity,
  resolveEncoderAndTdmTiming,
  resolvePaletteDpd,
  runSequentialMultiPassLeveling,
  sampleDropletFlightTrajectory,
  solveBallisticsWithDomains,
  solveConfocalInversion,
  solveEncoderTriggerSync,
  solveInverseMetrologyCalibration,
  solveScale1Acoustics,
  solveScale2ManifoldAndCrosstalk,
  solveScale3OpenTimeLatency,
  solveStageMotionWindow,
  SUBSTRATE_MATERIAL_PRESETS,
  TYPICAL_YAW_SPLIT_PRESET,
};

/**
 * Full Seven-Domain Coupled Real-Time Twin Step (< 1.5 ms in browser JS).
 */
export function solveCoupledTwin(
  preset: PrintheadPreset,
  controls: TwinControlState
): CoupledTwinSnapshot {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const substrate = getSubstrateGeometry(controls);
  const imperialPitchUm = 25400 / Math.max(1, preset.geometry.native_npi);
  const swathPlan = compileSwathPassPlan(
    preset,
    controls,
    imperialPitchUm,
    substrate
  );

  const scale3 = solveScale3OpenTimeLatency(preset, controls);

  // Young-Laplace capillary gate evaluated before Scale 1 acoustics
  const { capillaryCeilingMbar, meniscusState } = resolveMeniscusCapillaryGate(
    preset.geometry.nozzle_radius_um,
    controls.surfaceTensionMnM,
    controls.meniscusPressureMbar
  );

  // Deterministic 2-pass Picard thermal-viscosity coupling (Arrhenius alpha_T = 0.035 C^-1)
  const scale1Pass1 = solveScale1Acoustics(preset, controls, {
    effectiveViscosityMpaS: controls.viscosityMpaS,
    meniscusState,
    capillaryCeilingMbar,
  });
  const scale2Pass1 = solveScale2ManifoldAndCrosstalk(
    preset,
    controls,
    scale1Pass1,
    scale3,
    swathPlan,
    { effectiveViscosityMpaS: controls.viscosityMpaS }
  );

  const muEff = Math.max(
    0.2,
    controls.viscosityMpaS * Math.exp(-0.035 * scale2Pass1.thermalDeltaTC)
  );
  const scale1 = solveScale1Acoustics(preset, controls, {
    effectiveViscosityMpaS: muEff,
    meniscusState,
    capillaryCeilingMbar,
  });
  const scale2 = solveScale2ManifoldAndCrosstalk(
    preset,
    controls,
    scale1,
    scale3,
    swathPlan,
    { effectiveViscosityMpaS: muEff }
  );

  const stageWindow = solveStageMotionWindow(
    preset,
    controls,
    scale2.imperialPitchUm,
    scale2.rowOffsetMm,
    substrate,
    swathPlan.passCount
  );

  const nomBallistics = integrateDropletBallistics(
    Math.max(0.2, scale1.mainDropVolumePl),
    Math.max(0.5, scale1.initialVelocityMS),
    controls.baseStandoffMm,
    controls.scanSpeedMmS,
    preset.fluid.density_kg_m3
  );
  const triggerSync = solveEncoderTriggerSync(
    preset,
    controls,
    scale2.imperialPitchUm,
    scale2.rowOffsetMm,
    nomBallistics.flightTimeUs,
    nomBallistics.couetteEntrainmentUm
  );

  const scale4 = solveBallisticsWithDomains(
    preset,
    controls,
    scale1,
    scale2,
    substrate,
    swathPlan,
    stageWindow,
    triggerSync
  );

  const metrology = solveInverseMetrologyCalibration(
    preset,
    scale2,
    scale4,
    stageWindow,
    triggerSync,
    scale1.effectiveDriveVoltageV
  );
  const envelope = evaluateCapabilityEnvelope(
    controls,
    scale1,
    scale2,
    scale3,
    triggerSync
  );

  const impactSpreading = evaluateImpactSpreading(
    scale1.isJetting ? scale1.mainDropVolumePl : 0,
    scale4.impactVelocityMS,
    preset.fluid.density_kg_m3,
    scale1.effectiveViscosityMpaS,
    controls.surfaceTensionMnM,
    substrate.contactAngleDeg
  );

  const levelingField = buildLevelingSpectralField(
    scale4.levelingRoiDots ?? scale4.dots,
    preset,
    controls,
    substrate,
    scale1,
    controls.levelingPatchSizeMm,
    {
      passCount: swathPlan.passCount,
      interPassDelayMs: scale4.interPassDelayS * 1000,
      nominalDropSpacingUm: swathPlan.nominalDropSpacingUm,
      meanWetDiameterUm: 2 * scale4.wetFootprintRadiusUm,
      patternSource: swathPlan.patternSource,
      latticeMode: swathPlan.latticeMode,
    }
  );

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    solveDurationMs: Math.max(0.05, t1 - t0),
    preset,
    controls,
    substrate,
    swathPlan,
    bmpSummary: swathPlan.bmpSummary,
    scale1,
    scale2,
    scale3,
    scale4,
    stageWindow,
    triggerSync,
    metrology,
    envelope,
    impactSpreading,
    levelingField,
  };
}

export function runThreeStrategyBenchmark(
  preset: PrintheadPreset,
  baseControls: TwinControlState
): StrategyBenchmarkRow[] {
  return runThreeStrategyBenchmarkWithSolver(solveCoupledTwin, preset, baseControls);
}

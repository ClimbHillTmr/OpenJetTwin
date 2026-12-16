#!/usr/bin/env node
/**
 * Seven-Domain Orthogonal Architecture & Zero-NDA / Zero-Fingerprint Unit Verification Suite
 * Directly tests every decoupled domain in `src/domains/{substrate,planner,stage,trigger,printhead,ballistics,metrology}`
 * using textbook open-academic presets (`400 / 600 / 300 NPI`) plus full coupled pipeline and IP Firewall.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  computeSphericalCapFootprintUm,
  integrateDropletBallistics,
} from '../src/domains/ballistics/index.ts';
import {
  buildJettingJobExport,
  runThreeStrategyBenchmark,
  solveCoupledTwin,
} from '../src/domains/index.ts';
import {
  buildClosedLoopLockPatch,
  buildReproduceDefectPatch,
  extractConfocalContext,
  solveConfocalInversion,
  TYPICAL_YAW_SPLIT_PRESET,
} from '../src/domains/metrology/index.ts';
import {
  columnTickToNominalXMm,
  compileSwathPassPlan,
  nominalXMmToColumnTick,
  nozzleIndexToNominalYMm,
} from '../src/domains/planner/index.ts';
import {
  computeAcousticCoupling,
  solveScale1Acoustics,
  solveScale2ManifoldAndCrosstalk,
  solveScale3OpenTimeLatency,
} from '../src/domains/printhead/index.ts';
import { solveStageMotionWindow } from '../src/domains/stage/index.ts';
import { getSubstrateGeometry } from '../src/domains/substrate/index.ts';
import { solveEncoderTriggerSync } from '../src/domains/trigger/index.ts';
import { validateAndSanitizeImport } from '../src/utils/complianceGuard.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const preset400 = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'presets/generic_400npi_sharedwall_2pl.json'), 'utf8')
);
const preset600 = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'presets/generic_600npi_mems_3pl.json'), 'utf8')
);
const preset300 = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'presets/generic_300npi_functional_8pl.json'), 'utf8')
);

function baseControls(preset) {
  return {
    presetId: preset.preset_id,
    strategy: 'hybrid_edge_lock',
    substrateLayout: 'center_die',
    driveVoltageV: preset.waveform.drive_voltage_v,
    pulseWidthNs: preset.waveform.pulse_width_ns,
    subpulsePeriodNs: preset.waveform.subpulse_period_ns,
    dpd: 1,
    bppMode: 2,
    viscosityMpaS: preset.fluid.viscosity_mpa_s,
    surfaceTensionMnM: preset.fluid.surface_tension_mn_m,
    meniscusPressureMbar: preset.fluid.meniscus_pressure_mbar,
    contactAngleDeg: preset.fluid.contact_angle_deg,
    scanSpeedMmS: 120,
    stageAccelMmS2: 2000,
    baseStandoffMm: 1.0,
    waferBowUm: 50,
    dryZoneSpanMm: 4.5,
    idleLatencyS: 2.5,
    activeConcurrencyPct: 45,
    rowMode: 'dual_row',
    headYawDeg: 0,
    rowTimingTrimUm: 0,
    interRowVelocityDeltaPct: 0,
    phaseIsolatedFiring: true,
    abcPhaseCompensation: true,
    moireFreeStepping: true,
    ballisticFeedforward: true,
    injectFaultNozzles: false,
  };
}

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('🔬 Running OpenJetTwin Seven-Domain Orthogonal Architecture & Compliance Test Suite...');

test('Domain 01 (Substrate) & Domain 02 (Planner): Single contiguous printing zone, 4 corner + fiducials, & 1x vs 2x swath compilation', () => {
  const c = baseControls(preset400);
  const sub = getSubstrateGeometry(c);
  assert.equal(sub.isInsideKeepoutNominal(0, 0), false);
  assert.equal(sub.isInsideDeepTrench(0, 0), true);
  assert.equal(sub.fiducialsMm.length, 4);
  assert.ok(sub.localStandoffGapMm(4.0, 3.0) > sub.localStandoffGapMm(0, 0));

  const pitchUm = 25400 / preset400.geometry.native_npi;
  const dualPlan = compileSwathPassPlan(preset400, { ...c, rowMode: 'dual_row' }, pitchUm, sub);
  const singlePlan = compileSwathPassPlan(
    preset400,
    { ...c, rowMode: 'single_row_collinear' },
    pitchUm,
    sub
  );
  assert.equal(singlePlan.passCount, dualPlan.passCount * 2);
  assert.equal(singlePlan.singleRowMode, true);
});

test('Domain 03 (Stage Kinematics) & Domain 04 (Encoder Trigger PSO): Trapezoidal ramp clearance & X/Y physical orthogonality', () => {
  const c = baseControls(preset400);
  const sub = getSubstrateGeometry(c);
  const pitchUm = 25400 / preset400.geometry.native_npi;

  // At V_scan = 120 mm/s, a_stage = 2000 mm/s^2 -> L_accel = 14400 / 4000 = 3.60 mm (< 4.5 mm keep-out -> cleared!)
  const stageOk = solveStageMotionWindow(preset400, { ...c, scanSpeedMmS: 120 }, pitchUm, 2.5, sub, 2);
  assert.ok(Math.abs(stageOk.accelRampDistanceMm - 3.6) < 1e-6);
  assert.equal(stageOk.isConstantVelocityCleared, true);
  assert.equal(stageOk.trajectory.dieRampIntrusionMm, 0);
  assert.equal(stageOk.trajectory.speedAtXMm(0), 120);
  assert.ok(stageOk.trajectory.samples.some((pt) => pt.phase === 'accel_ramp'));
  assert.ok(stageOk.trajectory.samples.some((pt) => pt.phase === 'constant_velocity'));
  assert.ok(stageOk.trajectory.samples.some((pt) => pt.phase === 'decel_ramp'));

  // At V_scan = 220 mm/s, a_stage = 1000 mm/s^2 -> L_accel = 24.2 mm (> 4.5 mm keep-out -> violation caught!)
  const stageOver = solveStageMotionWindow(
    preset400,
    { ...c, scanSpeedMmS: 220, stageAccelMmS2: 1000 },
    pitchUm,
    2.5,
    sub,
    2
  );
  assert.equal(stageOver.isConstantVelocityCleared, false);
  assert.ok(stageOver.trajectory.dieRampIntrusionMm > 10.0);
  assert.ok(stageOver.trajectory.samples.some((pt) => pt.intrudesActiveDie));

  // Encoder Trigger 4bpp gate & strict X-only shift
  const trig4bpp = solveEncoderTriggerSync(
    preset400,
    { ...c, bppMode: 4, scanSpeedMmS: 120 },
    pitchUm,
    2.5,
    180,
    12
  );
  assert.equal(trig4bpp.isSpeedOverLimit, true);
  const shiftRow1 = trig4bpp.computeAlongScanTriggerShiftUm(0, 1, 1);
  const shiftRow0 = trig4bpp.computeAlongScanTriggerShiftUm(0, 0, 1);
  assert.notEqual(shiftRow1, shiftRow0);
});

test('Domain 05 (Printhead Acoustics, Intra-Row Δk=±2 Manifold & Orifice Latency)', () => {
  const c = baseControls(preset400);
  const s1 = solveScale1Acoustics(preset400, c);
  assert.ok(Math.abs(s1.acousticTransitNs - 250.0) < 0.5);
  assert.ok(Math.abs(s1.baseDropVolumePl - 2.5) < 0.05);
  assert.ok(computeAcousticCoupling(250.0, 250.0, 0.15) > 0.98);
  assert.ok(computeAcousticCoupling(500.0, 250.0, 0.15) < 0.1);

  const s3Safe = solveScale3OpenTimeLatency(preset400, { ...c, idleLatencyS: 1.0 });
  const s3Misfire = solveScale3OpenTimeLatency(preset400, { ...c, idleLatencyS: 55.0 });
  assert.equal(s3Safe.status, 'safe');
  assert.equal(s3Misfire.status, 'misfire');

  const s2 = solveScale2ManifoldAndCrosstalk(preset400, { ...c, activeConcurrencyPct: 75 }, s1, s3Safe);
  assert.equal(s2.nozzles[0].phaseLabel, 'A');
  assert.equal(s2.nozzles[1].phaseLabel, 'A');
  assert.equal(s2.nozzles[2].phaseLabel, 'B');
  assert.equal(s2.nozzles[3].phaseLabel, 'B');
  assert.ok(s2.nozzles[256].manifoldPressureDropMbar > s2.nozzles[32].manifoldPressureDropMbar * 2.0);

  const memsSnap = solveCoupledTwin(preset600, { ...baseControls(preset600), activeConcurrencyPct: 75 });
  const endFedSnap = solveCoupledTwin(preset300, { ...baseControls(preset300), activeConcurrencyPct: 75 });
  assert.ok(endFedSnap.scale2.peakVolumeDroopPct > memsSnap.scale2.peakVolumeDroopPct);
});

test('Domain 06 (Ballistics) & Domain 07 (Metrology Inverse Decoupling Calibrator: Δθ_z arcsec / Δx_row / ΔV_row1)', () => {
  const smallDrop = integrateDropletBallistics(2.0, 5.5, 1.2, 120, 1050);
  const largeDrop = integrateDropletBallistics(7.5, 5.5, 1.2, 120, 1050);
  assert.ok(smallDrop.flightTimeUs > largeDrop.flightTimeUs);
  assert.ok(computeSphericalCapFootprintUm(3.2, 10) > computeSphericalCapFootprintUm(3.2, 30));

  const c = baseControls(preset400);
  // Inject textbook compound multi-domain misalignments: Yaw = 0.200 deg (+720 arcsec), Δx_row = +6.0 um, Δv_row = +4.0%
  const misaligned = solveCoupledTwin(preset400, {
    ...c,
    headYawDeg: 0.2,
    rowTimingTrimUm: 6.0,
    interRowVelocityDeltaPct: 4.0,
  });

  assert.ok(Math.abs(misaligned.metrology.inferredHeadYawDeg - 0.2) < 0.002);
  assert.ok(Math.abs(misaligned.metrology.recommendedThetaZAdjustArcsec - -720.0) < 5.0);
  assert.equal(misaligned.metrology.recommendedRowDelayTrimUm, -6.0);
  assert.equal(misaligned.metrology.recommendedInterRowVelTrimDeltaPct, -4.0);
  assert.ok(misaligned.metrology.recommendedRow1VoltageTrimDeltaV < -0.2);

  const calibrated = solveCoupledTwin(preset400, {
    ...c,
    headYawDeg: 0.2 + misaligned.metrology.recommendedThetaZAdjustArcsec / 3600,
    rowTimingTrimUm: 6.0 + misaligned.metrology.recommendedRowDelayTrimUm,
    interRowVelocityDeltaPct: 4.0 + misaligned.metrology.recommendedInterRowVelTrimDeltaPct,
  });
  assert.ok(calibrated.scale4.yawYsplitUm < 0.05);
  assert.equal(calibrated.metrology.alignmentGrade, 'A+_locked');

  const singleRow = solveCoupledTwin(preset400, {
    ...c,
    headYawDeg: 0.2,
    rowMode: 'single_row_collinear',
  });
  assert.equal(singleRow.scale4.yawYsplitUm, 0);
});

test('Strategy Benchmark & Schema/IP Firewall: Unbiased dynamic recommendation, strict schema & hardened firewall', () => {
  const c = baseControls(preset400);
  const rows400 = runThreeStrategyBenchmark(preset400, c);
  const [fine, fast, hybrid] = rows400;
  assert.equal(fine.strategy, 'fine_multipass');
  assert.equal(fast.strategy, 'fast_singlepass');
  assert.equal(hybrid.strategy, 'hybrid_edge_lock');
  assert.ok(fine.fieldCycleTimeS > hybrid.fieldCycleTimeS && hybrid.fieldCycleTimeS > fast.fieldCycleTimeS);
  assert.ok(fast.keepoutOverhangUm > hybrid.keepoutOverhangUm + 5.0);
  assert.ok(fast.mesaUniformityCvPct > fine.mesaUniformityCvPct);

  // Recommended badge must strictly follow actual simulated score (never hardcoded)
  const rec400 = rows400.filter((r) => r.isRecommended);
  assert.equal(rec400.length, 1);
  assert.equal(rec400[0].overallScore, Math.max(...rows400.map((r) => r.overallScore)));
  assert.equal(rec400[0].strategy, 'hybrid_edge_lock');

  // On preset600 where high-dpd enters satellite regime, fine_multipass dynamically wins
  const rows600 = runThreeStrategyBenchmark(preset600, baseControls(preset600));
  const rec600 = rows600.filter((r) => r.isRecommended);
  assert.equal(rec600.length, 1);
  assert.equal(rec600[0].strategy, 'fine_multipass');

  const snap = solveCoupledTwin(preset400, c);
  const job = buildJettingJobExport(snap);
  assert.equal(job.strategy_tag, 'hybrid_edge_lock');
  assert.equal(job.stage.phase_isolated_firing, true);
  assert.ok(Math.abs(job.passes[1].y_subpixel_shift_um - 39.245) < 0.01);
  assert.equal(validateAndSanitizeImport('exported_job.json', JSON.stringify(job)).check.valid, true);

  const sampleJobRaw = fs.readFileSync(
    path.join(ROOT, 'examples/sample_hybrid_edge_lock_job.json'),
    'utf8'
  );
  assert.equal(
    validateAndSanitizeImport('sample_hybrid_edge_lock_job.json', sampleJobRaw).check.valid,
    true
  );

  // Strict schema additionalProperties: false check on schemas & built-in presets
  const presetSchema = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'schemas/printhead_preset.schema.json'), 'utf8')
  );
  const jobSchema = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'schemas/jetting_job.schema.json'), 'utf8')
  );
  assert.equal(presetSchema.additionalProperties, false);
  assert.equal(presetSchema.properties.waveform.additionalProperties, false);
  assert.equal(presetSchema.properties.limits.additionalProperties, false);
  assert.equal(jobSchema.additionalProperties, false);
  assert.equal(jobSchema.properties.stage.additionalProperties, false);
  assert.equal(jobSchema.properties.passes.items.additionalProperties, false);
  for (const p of [preset400, preset600, preset300]) {
    assert.equal(validateAndSanitizeImport(`${p.preset_id}.json`, JSON.stringify(p)).check.valid, true);
    for (const key of Object.keys(p.waveform)) {
      assert.ok(key in presetSchema.properties.waveform.properties, `Unexpected waveform key: ${key}`);
    }
    for (const key of Object.keys(p.limits)) {
      assert.ok(key in presetSchema.properties.limits.properties, `Unexpected limits key: ${key}`);
    }
  }

  // Hardened IP Firewall checks: extension, root key, deep array index > 5, string value token, & .bmp redirect
  assert.equal(validateAndSanitizeImport('proprietary_waveform.bin', '{}').check.valid, false);
  const bmpCheck = validateAndSanitizeImport('pattern.bmp', '');
  assert.equal(bmpCheck.check.valid, false);
  assert.ok(bmpCheck.check.sanitizedNote.includes('BMP'));
  assert.equal(
    validateAndSanitizeImport('leak.json', JSON.stringify({ ...preset400, raw_bitstream: '0xdeadbeef' })).check.valid,
    false
  );
  assert.equal(
    validateAndSanitizeImport(
      'value_leak.json',
      JSON.stringify({ ...preset400, reference_source: 'extracted regdump table' })
    ).check.valid,
    false
  );
  const deepPasses = Array.from({ length: 12 }, (_, idx) => ({
    pass_index: idx,
    direction: idx % 2 === 0 ? '+X' : '-X',
    y_subpixel_shift_um: 0,
    palette_dpd: [0, 1],
    events: [[1, 1, 1]],
    ...(idx === 10 ? { nda_confidential: true } : {}),
  }));
  assert.equal(
    validateAndSanitizeImport('deep_leak.json', JSON.stringify({ ...job, passes: deepPasses })).check.valid,
    false
  );
  assert.equal(
    validateAndSanitizeImport('bad_strategy.json', JSON.stringify({ ...job, strategy_tag: 'legacy_tag' })).check.valid,
    false
  );
});

test('Confocal Measured-Input Orthogonal Inverter: 54.77/72.23 um Y-split -> -720 arcsec theta_z & 2540 XDPI ticks', () => {
  const c = baseControls(preset400);
  const baseSnap = solveCoupledTwin(preset400, c);
  const ctx = extractConfocalContext(baseSnap);
  const rx = solveConfocalInversion(TYPICAL_YAW_SPLIT_PRESET, ctx);

  assert.ok(Math.abs(rx.nominalCombinedPitchUm - 63.5) < 0.001);
  assert.ok(Math.abs(rx.inferredHeadYawDeg - 0.2) < 0.001);
  assert.ok(Math.abs(rx.recommendedThetaZAdjustArcsec - -720.0) < 2.0);
  assert.ok(Math.abs(rx.encoderStepUm - 10.0) < 1e-6);
  assert.equal(rx.recommendedRowDelayTrimUm, -5.0);
  assert.ok(Math.abs(rx.recommendedRowDelayEncoderTicks - -0.5) < 1e-6);

  const defectSnap = solveCoupledTwin(preset400, { ...c, ...buildReproduceDefectPatch(rx) });
  assert.ok(defectSnap.scale4.yawYsplitUm > 8.0);
  const lockedSnap = solveCoupledTwin(preset400, { ...c, ...buildClosedLoopLockPatch() });
  assert.equal(lockedSnap.metrology.alignmentGrade, 'A+_locked');
});

test('Pillar 2 (Multi-Row 600 NPI Collinear & Yaw Span): 4-row single_row_collinear expands to 4x passes across sub-passes 0..3 and Stage spans (rows-1)*rowOffset', () => {
  const c600 = baseControls(preset600);
  const dual600 = solveCoupledTwin(preset600, {
    ...c600,
    rowMode: 'dual_row',
    headYawDeg: 0.15,
  });
  const single600 = solveCoupledTwin(preset600, {
    ...c600,
    rowMode: 'single_row_collinear',
    headYawDeg: 0.15,
  });

  assert.equal(single600.swathPlan.patternSource, 'synthetic');
  assert.equal(
    single600.swathPlan.passCount,
    single600.swathPlan.basePassCount * preset600.geometry.rows
  );
  assert.equal(
    single600.swathPlan.passCount,
    dual600.swathPlan.passCount * 4
  );

  const subPassDotCounts = new Map([
    [0, 0],
    [1, 0],
    [2, 0],
    [3, 0],
  ]);
  for (const d of single600.scale4.dots) {
    if (d.isSatellite) continue;
    const subPass = single600.swathPlan.passes[d.passIndex]?.rowInterleaveSubPass;
    assert.ok(subPass !== undefined && subPass >= 0 && subPass <= 3);
    subPassDotCounts.set(subPass, (subPassDotCounts.get(subPass) ?? 0) + 1);
  }
  for (const sp of [0, 1, 2, 3]) {
    assert.ok(
      (subPassDotCounts.get(sp) ?? 0) > 20,
      `Expected dots in 4-row sub-pass ${sp}, got ${subPassDotCounts.get(sp)}`
    );
  }

  // Verify adjacent row yawYsplitUm vs full-array span (rows - 1) * rowOffsetMm * |sin(yaw)|
  const sinYaw = Math.sin((0.15 * Math.PI) / 180);
  const expectedAdjSplit = preset600.geometry.row_offset_mm * 1000 * Math.abs(sinYaw);
  assert.ok(Math.abs(dual600.stageWindow.yawYsplitUm - expectedAdjSplit) < 1e-4);
  const fullSpanDiff = Math.abs(
    dual600.stageWindow.projectNozzleYawOffset(3, 0).yawYShiftUm -
      dual600.stageWindow.projectNozzleYawOffset(0, 0).yawYShiftUm
  );
  assert.ok(Math.abs(fullSpanDiff - 3 * expectedAdjSplit) < 1e-4);

  // Verify 4-row passSummaries monotonicity
  assert.equal(single600.scale4.passSummaries.length, single600.swathPlan.passCount);
  for (let i = 1; i < single600.scale4.passSummaries.length; i += 1) {
    assert.ok(
      single600.scale4.passSummaries[i].cumulativeCoveragePct >=
        single600.scale4.passSummaries[i - 1].cumulativeCoveragePct
    );
  }
});

test('Pillar 2 (SwathPlanSpec SSOT & Canonical JettingJob Round-Trip): buildJettingJobExport round-trips column_tick <= encoderGridStepUm * 0.5', () => {
  const c = baseControls(preset400);
  const snap = solveCoupledTwin(preset400, c);
  assert.ok(snap.swathPlan, 'CoupledTwinSnapshot must expose swathPlan SSOT');
  assert.equal(snap.swathPlan.patternSource, 'synthetic');

  const job = buildJettingJobExport(snap);
  const stepUm = snap.triggerSync.encoderGridStepUm;
  const dieHalfX = snap.substrate.dieHalfX;

  const mainDots = snap.scale4.dots.filter((d) => !d.isSatellite);
  const exportedEvents = job.passes.flatMap((p) => p.events);
  assert.equal(exportedEvents.length, mainDots.length);

  for (let i = 0; i < Math.min(40, mainDots.length); i += 1) {
    const dot = mainDots[i];
    const tick = nominalXMmToColumnTick(dot.nominalXMm, dieHalfX, stepUm);
    const roundTripXMm = columnTickToNominalXMm(tick, dieHalfX, stepUm);
    const errUm = Math.abs(roundTripXMm - dot.nominalXMm) * 1000;
    assert.ok(
      errUm <= stepUm * 0.5 + 1e-6,
      `Round-trip X error ${errUm.toFixed(3)} um exceeds 0.5 * step (${stepUm * 0.5} um)`
    );
  }

  // Verify nozzleIndexToNominalYMm consistency with scale2 physical nozzle array
  const pitchMm = snap.scale2.imperialPitchUm / 1000;
  for (const idx of [0, 255, 256, 511]) {
    assert.ok(
      Math.abs(nozzleIndexToNominalYMm(idx, 512, pitchMm) - snap.scale2.nozzles[idx].yMm) < 1e-6
    );
  }
});

test('Pillar 2 (JettingJob Replay): importedJob replays exact events & pass indices inside active die and 0.80 mm ROI', () => {
  const sampleJob = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'examples/sample_hybrid_edge_lock_job.json'), 'utf8')
  );
  const totalJsonEvents = sampleJob.passes.reduce((acc, p) => acc + p.events.length, 0);

  const c = {
    ...baseControls(preset400),
    dryZoneSpanMm: sampleJob.stage.dry_zone_span_mm ?? 4.2,
    importedJob: sampleJob,
  };
  const snap = solveCoupledTwin(preset400, c);

  assert.equal(snap.swathPlan.patternSource, 'imported_job');
  assert.ok(snap.swathPlan.importedJobEvents);
  assert.equal(snap.swathPlan.importedJobEvents.length, totalJsonEvents);
  assert.equal(snap.swathPlan.passCount, sampleJob.passes.length);

  const mainDots = snap.scale4.dots.filter((d) => !d.isSatellite);
  assert.equal(mainDots.length, totalJsonEvents);

  const expectedPassIndices = sampleJob.passes.map((p) => p.pass_index);
  assert.deepEqual(
    snap.scale4.passSummaries.map((s) => s.passIndex),
    expectedPassIndices
  );
  assert.equal(snap.scale4.passSummaries.length, snap.swathPlan.passCount);

  for (const d of snap.scale4.dots) {
    assert.ok(
      Math.abs(d.xMm) <= snap.substrate.dieHalfX && Math.abs(d.yMm) <= snap.substrate.dieHalfY,
      `Imported job dot (${d.xMm.toFixed(3)}, ${d.yMm.toFixed(3)}) outside active die`
    );
    assert.ok(
      Math.abs(d.xMm) <= 0.40 && Math.abs(d.yMm) <= 0.40,
      `Imported job dot (${d.xMm.toFixed(3)}, ${d.yMm.toFixed(3)}) outside default 0.80 mm ROI`
    );
  }

  for (let i = 1; i < snap.scale4.passSummaries.length; i += 1) {
    assert.ok(
      snap.scale4.passSummaries[i].cumulativeCoveragePct >=
        snap.scale4.passSummaries[i - 1].cumulativeCoveragePct
    );
  }
});

console.log(`✅ All ${passed} seven-domain orthogonal architecture & compliance tests PASSED!`);

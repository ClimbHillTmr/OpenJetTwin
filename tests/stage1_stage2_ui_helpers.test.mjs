import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { compileSwathPassPlan, getSubstrateGeometry, solveCoupledTwin, solveScale1Acoustics } from '../src/domains/index.ts';
import {
  advanceStrobeClockUs,
  computeStrobeKinematicsState,
  layoutWaveformPhaseBadges,
  resolveStrobePhaseLabel,
  sampleWaveformTraceAtUs,
} from '../src/components/viewports/acousticsCanvasRenderer.ts';
import {
  computeFlightGapVisualRatio,
  interpolateTrajectoryAtPhase,
} from '../src/components/viewports/flightTrajectoryRenderer.ts';
import {
  computeSwathSweepState,
  resolveAbcPhaseColor,
  resolveBmpQuantMaxLevels,
  resolveCarriageActiveRowMask,
  resolveEdgeGuardStrategyTransition,
  resolveHistogramVisibleMaxDpd,
  sampleCarriageNozzleIndices,
} from '../src/components/viewports/swathPlayerRenderer.ts';
import {
  clampStepperValue,
  computeSliderPct,
  stepStepperValue,
} from '../src/components/dock/stepperHelpers.ts';

const preset400 = JSON.parse(
  fs.readFileSync(
    new URL('../presets/generic_400npi_sharedwall_2pl.json', import.meta.url),
    'utf8'
  )
);
const preset600 = JSON.parse(
  fs.readFileSync(
    new URL('../presets/generic_600npi_mems_3pl.json', import.meta.url),
    'utf8'
  )
);

function createControls(preset, overrides = {}) {
  return {
    presetId: preset.preset_id,
    strategy: 'hybrid_edge_lock',
    substrateLayout: 'center_die',
    driveVoltageV: preset.waveform.drive_voltage_v,
    pulseWidthNs: preset.waveform.pulse_width_ns,
    subpulsePeriodNs: preset.waveform.subpulse_period_ns,
    dpd: 2,
    bppMode: preset.waveform.bpp_mode ?? 2,
    viscosityMpaS: preset.fluid.viscosity_mpa_s,
    surfaceTensionMnM: preset.fluid.surface_tension_mn_m,
    meniscusPressureMbar: preset.fluid.meniscus_pressure_mbar,
    substratePresetId: 'custom_substrate',
    contactAngleDeg: preset.fluid.contact_angle_deg,
    nonVolatileSolidsRatio: 1.0,
    vaporShieldingEnabled: true,
    waferBowUm: 50,
    scanSpeedMmS: 120,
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
    ...overrides,
  };
}

test('Stage 1 Oscilloscope sampler: interpolates 5-phase V(t)/p(t) and decays post-pulse cleanly', () => {
  const c = createControls(preset400, { dpd: 2 });
  const scale1 = solveScale1Acoustics(preset400, c);
  const trace = scale1.waveformTrace;
  const phases = scale1.waveformPhases;

  const t0 = sampleWaveformTraceAtUs(trace, 0, c.meniscusPressureMbar);
  assert.ok(Math.abs(t0.voltageV) < 0.1);

  const prePullMid = sampleWaveformTraceAtUs(
    trace,
    0.5 * (phases.prePullStartUs + phases.prePullEndUs),
    c.meniscusPressureMbar
  );
  assert.ok(prePullMid.voltageV < -2, `expected negative pre-pull voltage, got ${prePullMid.voltageV}`);

  const pushMid = sampleWaveformTraceAtUs(
    trace,
    phases.dwellEndUs + (c.pulseWidthNs * 1e-3) * 0.5 + 0.03,
    c.meniscusPressureMbar
  );
  assert.ok(pushMid.voltageV > 10, `expected active drive voltage during push #1, got ${pushMid.voltageV}`);

  const push2Mid = sampleWaveformTraceAtUs(
    trace,
    phases.pushEndUs - (c.pulseWidthNs * 1e-3) * 0.5 - 0.03,
    c.meniscusPressureMbar
  );
  assert.ok(push2Mid.voltageV > 10, `expected active drive voltage during push #2, got ${push2Mid.voltageV}`);

  const brakeMid = sampleWaveformTraceAtUs(
    trace,
    0.5 * (phases.pushEndUs + phases.brakeEndUs),
    c.meniscusPressureMbar
  );
  assert.ok(brakeMid.voltageV < -1, `expected negative tail-brake voltage, got ${brakeMid.voltageV}`);

  const postPulse = sampleWaveformTraceAtUs(trace, 45.0, c.meniscusPressureMbar);
  assert.equal(postPulse.voltageV, 0);
  assert.ok(Math.abs(postPulse.cavityPressureKpa - c.meniscusPressureMbar * 0.1) < 0.2);
});

test('Stage 1 Strobe kinematics: C0 continuity across pinchOff & coalesce + meniscusSagRatio response', () => {
  const scale1 = solveScale1Acoustics(preset400, createControls(preset400, { dpd: 3, driveVoltageV: 24 }));
  const { pinchOffUs, coalesceUs, meniscusRetractUs } = scale1.strobeKinematics;
  const rNoz = preset400.geometry.nozzle_radius_um;

  const eps = 1e-4;
  const beforeRetract = computeStrobeKinematicsState(meniscusRetractUs - eps, scale1, rNoz);
  const afterRetract = computeStrobeKinematicsState(meniscusRetractUs + eps, scale1, rNoz);
  assert.ok(Math.abs(afterRetract.headZUm - beforeRetract.headZUm) < 0.25);
  assert.ok(Math.abs(afterRetract.meniscusBowUm - beforeRetract.meniscusBowUm) < 0.25);

  const beforePinch = computeStrobeKinematicsState(pinchOffUs - eps, scale1, rNoz);
  const afterPinch = computeStrobeKinematicsState(pinchOffUs + eps, scale1, rNoz);
  assert.ok(
    Math.abs(afterPinch.headZUm - beforePinch.headZUm) < 0.25,
    `headZ jump at pinchOffUs: ${beforePinch.headZUm} -> ${afterPinch.headZUm}`
  );
  assert.ok(
    Math.abs(afterPinch.meniscusBowUm - beforePinch.meniscusBowUm) < 0.25,
    `meniscus jump at pinchOffUs: ${beforePinch.meniscusBowUm} -> ${afterPinch.meniscusBowUm}`
  );

  const beforeCoal = computeStrobeKinematicsState(coalesceUs - eps, scale1, rNoz);
  const afterCoal = computeStrobeKinematicsState(coalesceUs + eps, scale1, rNoz);
  assert.ok(Math.abs(afterCoal.headZUm - beforeCoal.headZUm) < 0.25);
  assert.equal(afterCoal.phase, 'flight');

  const floodScale1 = solveScale1Acoustics(preset400, createControls(preset400, { meniscusPressureMbar: 2.5 }));
  const floodAtZero = computeStrobeKinematicsState(0, floodScale1, rNoz);
  assert.ok(floodAtZero.meniscusBowUm > 0, 'positive meniscus pressure must bow outward');

  const airScale1 = solveScale1Acoustics(preset400, createControls(preset400, { meniscusPressureMbar: -72.0 }));
  assert.equal(airScale1.meniscusState, 'air_ingestion');
  const airAtZero = computeStrobeKinematicsState(0, airScale1, rNoz);
  assert.ok(airAtZero.meniscusBowUm < -rNoz * 0.4, 'air ingestion must deeply retract meniscus');
});

test('Stage 2 Swath sweep state: progressive head sweep reveals dots monotonically per pass & handles 4-row 600NPI', () => {
  const snap400 = solveCoupledTwin(preset400, createControls(preset400, { strategy: 'hybrid_edge_lock' }));
  const sStart = computeSwathSweepState(snap400, 0, 0.05);
  const sMid = computeSwathSweepState(snap400, 0, 0.5);
  const sEnd = computeSwathSweepState(snap400, 0, 1.0);

  assert.equal(sStart.dirSign, 1);
  assert.ok(sStart.headXMm < sMid.headXMm && sMid.headXMm < sEnd.headXMm);

  let visStart = 0;
  let visMid = 0;
  let visEnd = 0;
  for (const d of snap400.scale4.dots) {
    if (sStart.classifyDot(d).visible) visStart += 1;
    if (sMid.classifyDot(d).visible) visMid += 1;
    if (sEnd.classifyDot(d).visible) visEnd += 1;
  }
  assert.ok(visStart < visMid && visMid <= visEnd, `expected monotonic reveal: ${visStart} < ${visMid} <= ${visEnd}`);

  const pass1 = computeSwathSweepState(snap400, 1, 0.5);
  assert.equal(pass1.dirSign, -1);

  const c4Row = createControls(preset600, { strategy: 'hybrid_edge_lock', rowMode: 'single_row_collinear', scanSpeedMmS: 100 });
  const sub600 = getSubstrateGeometry(c4Row);
  const plan600 = compileSwathPassPlan(preset600, c4Row, 25400 / preset600.geometry.native_npi, sub600);
  assert.equal(plan600.passCount, 8);
  const synthetic4RowSnap = {
    ...snap400,
    swathPlan: plan600,
    scale4: {
      ...snap400.scale4,
      passCount: 8,
      passSummaries: plan600.passes.map((p, idx) => ({
        passIndex: p.passIndex,
        direction: p.direction,
        dropCount: 250 + idx,
        activeNozzleMin: 500,
        activeNozzleMax: 650,
        cumulativeCoveragePct: ((idx + 1) / 8) * 100,
      })),
    },
  };
  const pass7 = computeSwathSweepState(synthetic4RowSnap, 7, 1.0);
  assert.equal(pass7.passIndex, 7);
  assert.equal(pass7.dropCount, 257);
  assert.equal(pass7.cumulativeCoveragePct, 100);
});

test('Stage 2 Swath Player Fix #2: row-balanced carriage nozzle sampling across 2-row 512 & 4-row 1200 heads + activeRowMask=0', () => {
  // 2-row 512-nozzle head
  const nozzles512 = Array.from({ length: 512 }, (_, idx) => ({
    index: idx,
    row: idx % 2,
    faultType: idx === 127 ? 'dead' : 'healthy',
  }));
  const firing512 = new Set([255, 256, 257]);
  const sampled512 = sampleCarriageNozzleIndices(nozzles512, 2, firing512, 96);
  const rowsSeen512 = new Set(sampled512.map((i) => nozzles512[i].row));
  assert.deepEqual(Array.from(rowsSeen512).sort(), [0, 1]);
  assert.ok(sampled512.includes(127), 'odd-row dead nozzle must be sampled');
  assert.ok(sampled512.includes(255) && sampled512.includes(257), 'odd-row firing nozzles must be sampled');

  // 4-row 1200-nozzle head
  const nozzles1200 = Array.from({ length: 1200 }, (_, idx) => ({
    index: idx,
    row: idx % 4,
    faultType: idx === 503 ? 'dead' : 'healthy',
  }));
  const firing1200 = new Set([601, 602, 603]);
  const sampled1200 = sampleCarriageNozzleIndices(nozzles1200, 4, firing1200, 96);
  const rowsSeen1200 = new Set(sampled1200.map((i) => nozzles1200[i].row));
  assert.deepEqual(Array.from(rowsSeen1200).sort(), [0, 1, 2, 3]);
  assert.ok(sampled1200.includes(503), 'row-3 dead nozzle must be sampled');
  assert.ok(sampled1200.includes(601) && sampled1200.includes(603), 'all-row firing nozzles must be sampled');

  assert.equal(resolveCarriageActiveRowMask(true), 0, 'single_row_collinear always fires Row 0');
  assert.equal(resolveCarriageActiveRowMask(false), -1, 'multi-row mode allows all rows');
});

test('Stage 2 Fix #3 & #4: fine_multipass BMP quantMaxLevels=4, non-truncating 4..6 dpd histogram, and Edge Guard preserves fine_multipass', () => {
  const fineControls = createControls(preset400, { strategy: 'fine_multipass', dpd: 1, bppMode: 1 });
  assert.equal(resolveBmpQuantMaxLevels(fineControls, preset400), 4);

  const hybridControls = createControls(preset400, { strategy: 'hybrid_edge_lock', dpd: 3, bppMode: 2 });
  assert.equal(resolveBmpQuantMaxLevels(hybridControls, preset400), 3);

  // Histogram under fine_multipass (quantMaxLevels=4) and importedJob with dpd=6 must not clip
  assert.equal(resolveHistogramVisibleMaxDpd(4, [100, 50, 20, 10, 5, 0, 0]), 4);
  assert.equal(resolveHistogramVisibleMaxDpd(1, [0, 10, 0, 0, 0, 0, 8]), 6);

  // Edge Guard Band control must not silently mutate fine_multipass into hybrid_edge_lock
  assert.equal(resolveEdgeGuardStrategyTransition('fine_multipass', 'auto_locked', false), null);
  assert.equal(resolveEdgeGuardStrategyTransition('hybrid_edge_lock', 'auto_locked', false), null);
  assert.equal(resolveEdgeGuardStrategyTransition('fast_singlepass', 'auto_locked', false), 'hybrid_edge_lock');
  assert.equal(resolveEdgeGuardStrategyTransition('fine_multipass', 'uniform', false), 'fast_singlepass');
  assert.equal(resolveEdgeGuardStrategyTransition('fast_singlepass', 'uniform', false), null);
  assert.equal(resolveEdgeGuardStrategyTransition('fine_multipass', 'auto_locked', true), 'hybrid_edge_lock');
});

test('Stage 1 Strobe misfire phaseLabel & 99.0 us slider bound wrap', () => {
  const c = createControls(preset400, { dpd: 2 });
  const scale1 = solveScale1Acoustics(preset400, c);
  assert.equal(scale1.isJetting, true);

  // Even when scale1.isJetting is true, open-time misfire must override flight phaseLabel
  assert.equal(resolveStrobePhaseLabel(scale1, 'misfire', 45.0, true), '开孔挥发失喷 (Misfire)');
  assert.equal(resolveStrobePhaseLabel(scale1, 'misfire', 45.0, false), 'Open-Time Misfire');

  // Normal jetting phases still progress cleanly
  assert.equal(resolveStrobePhaseLabel(scale1, 'safe', 45.0, false), 'Ballistic Flight');
  assert.equal(
    resolveStrobePhaseLabel({ ...scale1, isJetting: false }, 'misfire', 45.0, false),
    'Sub-Threshold'
  );

  // Strobe clock wrap strictly stays within [0, 99] so range max=99 and --slider-pct <= 100%
  for (const prev of [0, 98.8, 98.95, 99.0, 99.4]) {
    const wrapped = advanceStrobeClockUs(prev, 0.05, 22);
    assert.ok(wrapped >= 0 && wrapped < 99.0, `Expected wrapped strobe < 99.0, got ${wrapped}`);
  }
});

test('Phase 3B: StepperControl helpers clamp, step cleanly without float drift, and compute slider %', () => {
  assert.equal(clampStepperValue(Number.NaN, 0.5, 3.0, 2), 0.5);
  assert.equal(clampStepperValue(-5, 0.5, 3.0, 2), 0.5);
  assert.equal(clampStepperValue(9, 0.5, 3.0, 2), 3.0);
  assert.equal(stepStepperValue(1.0, 0.25, 0.5, 3.0, 2), 1.25);
  assert.equal(stepStepperValue(0.1 + 0.2, 0.1, 0, 10, 1), 0.4);
  assert.equal(stepStepperValue(0.5, -0.25, 0.5, 3.0, 2), 0.5);
  assert.equal(computeSliderPct(1.75, 0.5, 3.0), 50);
  assert.equal(computeSliderPct(-1, 0.5, 3.0), 0);
  assert.equal(computeSliderPct(10, 0.5, 3.0), 100);
});

test('Phase 3B: Stage 1 5-phase waveform badge layout prevents overlap & flight trajectory interpolates standoff gap', async () => {
  const { sampleDropletFlightTrajectory } = await import('../src/domains/index.ts');
  const c = createControls(preset400, { dpd: 1, baseStandoffMm: 1.5, scanSpeedMmS: 120 });
  const scale1 = solveScale1Acoustics(preset400, c);
  const badges = layoutWaveformPhaseBadges(
    scale1.waveformPhases,
    40,
    360,
    scale1.waveformPhases.cycleEndUs,
    38
  );
  assert.equal(badges.length, 5);
  for (let i = 1; i < badges.length; i += 1) {
    assert.ok(
      badges[i].labelX - badges[i - 1].labelX >= 37.9,
      `Phase badges overlapped at ${i}: ${badges[i - 1].labelX} vs ${badges[i].labelX}`
    );
  }

  assert.ok(computeFlightGapVisualRatio(0.5) < computeFlightGapVisualRatio(1.5));
  assert.ok(computeFlightGapVisualRatio(1.5) < computeFlightGapVisualRatio(3.0));
  assert.equal(computeFlightGapVisualRatio(Number.NaN), computeFlightGapVisualRatio(0.5));

  const profile = sampleDropletFlightTrajectory(
    scale1.mainDropVolumePl,
    scale1.initialVelocityMS,
    1.5,
    120,
    preset400.fluid.density_kg_m3
  );
  const p0 = interpolateTrajectoryAtPhase(profile.mainPath, 0);
  const pMid = interpolateTrajectoryAtPhase(profile.mainPath, 0.5);
  const p1 = interpolateTrajectoryAtPhase(profile.mainPath, 1);
  assert.ok(p0 && pMid && p1);
  assert.ok(Math.abs(p0.zMm - 1.5) < 1e-6);
  assert.ok(pMid.zMm < p0.zMm && pMid.zMm > p1.zMm);
  assert.equal(p1.zMm, 0);
  assert.equal(interpolateTrajectoryAtPhase([], 0.5), null);
});

test('Phase 3B: Stage 2 ABC phase color helper returns distinct colors in day & night palettes', () => {
  for (const isLight of [true, false]) {
    const cols = [0, 1, 2].map((ph) => resolveAbcPhaseColor(ph, isLight));
    assert.equal(new Set(cols).size, 3);
  }
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { compileSwathPassPlan, getSubstrateGeometry, solveCoupledTwin, solveScale1Acoustics } from '../src/domains/index.ts';
import {
  computeStrobeKinematicsState,
  sampleWaveformTraceAtUs,
} from '../src/components/viewports/acousticsCanvasRenderer.ts';
import {
  computeSwathSweepState,
} from '../src/components/viewports/swathPlayerRenderer.ts';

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

test('Stage 1 Oscilloscope sampler: interpolates V(t)/p(t) and decays post-pulse cleanly', () => {
  const c = createControls(preset400, { dpd: 2 });
  const scale1 = solveScale1Acoustics(preset400, c);
  const trace = scale1.waveformTrace;

  const t0 = sampleWaveformTraceAtUs(trace, 0, c.meniscusPressureMbar);
  assert.ok(Math.abs(t0.voltageV) < 0.1);

  const midPulse = sampleWaveformTraceAtUs(trace, 0.35, c.meniscusPressureMbar);
  assert.ok(midPulse.voltageV > 10, `expected active drive voltage at 0.35us, got ${midPulse.voltageV}`);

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

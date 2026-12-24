import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  evaluateLevelingAtTime,
  solveCoupledTwin,
} from '../src/domains/index.ts';
import {
  clampCanvasPointToCell,
  clampSliceIndex,
  computeFilmColorScaleMaxNm,
  computeFilmMapPlotRect,
  heightToFilmRgb,
  mapCanvasPointToCell,
} from '../src/components/viewports/filmHeightCanvasRenderer.ts';
import {
  computeMicroFilmVertexHeightWorld,
  computeMicroFilmZScale,
} from '../src/components/viewports/web3dMicroFilmFactory.ts';
import {
  computeLandedCapZScaleWorld,
  computeRowPhysicalOffsetXMm,
  sampleMacroRainNozzleIndices,
} from '../src/components/viewports/web3dStageHelpers.ts';
import { resolveEncoderXdpiOptions } from '../src/components/drawer/drawerHelpers.ts';
import {
  computeAnisotropicCoalescenceDiagnostic,
  computeInitialDisplayTimeMs,
  computeWetVsPitchSummary,
  formatLevelingTimeLabel,
  LEVELING_LOG_SLIDER_MAX,
  LEVELING_MAX_MS,
  LEVELING_MILESTONES_MS,
  logSliderPosToTMs,
  tMsToLogSliderPos,
} from '../src/components/stages/stage3TimelineHelpers.ts';
import { parseStageFromHash } from '../src/utils/stageRouting.ts';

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
    substratePresetId: 'low_angle_coated_glass',
    contactAngleDeg: 8.0,
    nonVolatileSolidsRatio: 1.0,
    vaporShieldingEnabled: true,
    waferBowUm: 10,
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
    levelingPatchSizeMm: 0.8,
    ...overrides,
  };
}

test('Film height colorblind-safe Teal-Amber-Ivory LUT: monotonic luminance & dry contrast', () => {
  const dryLight = heightToFilmRgb(0, 500, false);
  const dryDark = heightToFilmRgb(0, 500, true);
  assert.notDeepEqual(dryLight, dryDark);

  const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const stops = [20, 120, 260, 400, 500].map((h) => heightToFilmRgb(h, 500, false));
  for (let i = 1; i < stops.length; i += 1) {
    assert.ok(
      luma(stops[i]) > luma(stops[i - 1]),
      `Expected monotonic luminance increase at stop ${i}: ${luma(stops[i - 1]).toFixed(1)} -> ${luma(stops[i]).toFixed(1)}`
    );
  }
  const peak = stops[stops.length - 1];
  assert.ok(peak[0] > 230 && peak[1] > 220 && peak[2] > 190, 'Top stop should be warm ivory');

  // Non-finite inputs must clamp safely without NaN
  const nanRgb = heightToFilmRgb(Number.NaN, 500, true);
  assert.deepEqual(nanRgb, dryDark);
});

test('Film crosshair clamping & 2D canvas coordinate mapping (Y-up orientation)', () => {
  assert.equal(clampSliceIndex(-10, 128), 0);
  assert.equal(clampSliceIndex(999, 128), 127);
  assert.equal(clampSliceIndex(Number.NaN, 128), 64);
  assert.equal(clampSliceIndex(63.6, 128), 64);

  const rect = computeFilmMapPlotRect(620, 420);
  assert.ok(rect.plotSize >= 180);
  assert.ok(rect.colorbarX > rect.plotX + rect.plotSize);

  // Top-left inside plot => col near 0, row near 127 (+Y is top)
  const topLeft = mapCanvasPointToCell(rect.plotX + 1, rect.plotY + 1, 620, 420, 128);
  assert.ok(topLeft !== null);
  assert.equal(topLeft.col, 0);
  assert.equal(topLeft.row, 127);

  // Bottom-right inside plot => col near 127, row near 0 (-Y is bottom)
  const botRight = mapCanvasPointToCell(
    rect.plotX + rect.plotSize - 1,
    rect.plotY + rect.plotSize - 1,
    620,
    420,
    128
  );
  assert.ok(botRight !== null);
  assert.equal(botRight.col, 127);
  assert.equal(botRight.row, 0);

  // Outside plot => mapCanvasPointToCell returns null, clampCanvasPointToCell clamps cleanly
  assert.equal(mapCanvasPointToCell(2, 2, 620, 420, 128), null);
  const clamped = clampCanvasPointToCell(9999, -50, 620, 420, 128);
  assert.deepEqual(clamped, { row: 127, col: 127 });
});

test('Micro film vertical scaling & empty-field zero-NaN safety', () => {
  const emptySnap = solveCoupledTwin(
    preset400,
    createControls(preset400, { meniscusPressureMbar: -85 })
  );
  assert.equal(emptySnap.levelingField.filmRegime, 'empty');
  const emptyFrame = evaluateLevelingAtTime(emptySnap.levelingField, 400);

  const emptyMax = computeFilmColorScaleMaxNm(emptySnap.levelingField, emptyFrame);
  assert.ok(Number.isFinite(emptyMax) && emptyMax > 0);

  const emptyZScale = computeMicroFilmZScale(emptySnap.levelingField);
  assert.ok(Number.isFinite(emptyZScale) && emptyZScale >= 0);
  const emptyVertexZ = computeMicroFilmVertexHeightWorld(0, emptyZScale);
  assert.equal(emptyVertexZ, 0);

  // Coalesced field anchors Z scale to initial h0 peak so leveling visibly relaxes height
  const wetSnap = solveCoupledTwin(preset400, createControls(preset400));
  const frame0 = evaluateLevelingAtTime(wetSnap.levelingField, 0);
  const frameLate = evaluateLevelingAtTime(wetSnap.levelingField, 2000);
  const scaleMax0 = computeFilmColorScaleMaxNm(wetSnap.levelingField, frame0);
  const scaleMaxLate = computeFilmColorScaleMaxNm(wetSnap.levelingField, frameLate);
  assert.equal(scaleMax0, scaleMaxLate);

  const zScale = computeMicroFilmZScale(wetSnap.levelingField);
  assert.ok(zScale > 0 && Number.isFinite(zScale));
  const zPeak = computeMicroFilmVertexHeightWorld(scaleMax0, zScale);
  assert.ok(zPeak > 0.25 && zPeak < 1.5, `Expected realistic world peak Z, got ${zPeak}`);
});

test('Macro Web3D multi-row physical rail offsets (4-row 600NPI) & θ_c cap vertical scaling', () => {
  // 4-row 600 NPI must span 4 distinct physical X offsets, not collapse rows 1..3
  const offsets4 = [0, 1, 2, 3].map((r) => computeRowPhysicalOffsetXMm(r, 4, 2.54));
  assert.equal(new Set(offsets4).size, 4);
  assert.ok(Math.abs(offsets4[0] + 3.81) < 1e-6);
  assert.ok(Math.abs(offsets4[1] + 1.27) < 1e-6);
  assert.ok(Math.abs(offsets4[2] - 1.27) < 1e-6);
  assert.ok(Math.abs(offsets4[3] - 3.81) < 1e-6);
  assert.equal(computeRowPhysicalOffsetXMm(0, 1, 2.5), 0);

  // Landed cap vertical scale must grow strictly with wetApexHeightUm(θ_c)
  const lowAngleSnap = solveCoupledTwin(
    preset600,
    createControls(preset600, { substratePresetId: 'plasma_primed_wafer', contactAngleDeg: 2.0 })
  );
  const highDomeSnap = solveCoupledTwin(
    preset600,
    createControls(preset600, { substratePresetId: 'high_dome_glass', contactAngleDeg: 32.0 })
  );
  const lowWet = lowAngleSnap.substrate.evaluateDropletWetting(3.2);
  const highWet = highDomeSnap.substrate.evaluateDropletWetting(3.2);

  const lowZ = computeLandedCapZScaleWorld(lowWet.wetApexHeightUm);
  const highZ = computeLandedCapZScaleWorld(highWet.wetApexHeightUm);
  assert.ok(
    highZ > lowZ * 3,
    `Expected 32° dome Z (${highZ.toFixed(4)}) >> 2° wafer Z (${lowZ.toFixed(4)})`
  );
});

test('Macro Web3D droplet rain samples ALL physical nozzle rows (2-row 512 & 4-row 1200) & XDPI options preserve 2400/4800/>5080', () => {
  const snap400 = solveCoupledTwin(preset400, createControls(preset400, { rowMode: 'dual_row' }));
  const sampled2Row = sampleMacroRainNozzleIndices(snap400.scale2.nozzles, 2, 180);
  assert.ok(sampled2Row.length > 0 && sampled2Row.length <= 180);
  const rowsSeen2 = new Set(sampled2Row.map((k) => snap400.scale2.nozzles[k].row));
  assert.deepEqual(Array.from(rowsSeen2).sort(), [0, 1]);
  const row0Count2 = sampled2Row.filter((k) => snap400.scale2.nozzles[k].row === 0).length;
  const row1Count2 = sampled2Row.filter((k) => snap400.scale2.nozzles[k].row === 1).length;
  assert.equal(row0Count2, row1Count2, '2-row rain sampling must balance Row 0 and Row 1');

  const snap600 = solveCoupledTwin(preset600, createControls(preset600, { rowMode: 'dual_row' }));
  const sampled4Row = sampleMacroRainNozzleIndices(snap600.scale2.nozzles, 4, 180);
  assert.ok(sampled4Row.length > 0 && sampled4Row.length <= 180);
  const rowsSeen4 = new Set(sampled4Row.map((k) => snap600.scale2.nozzles[k].row));
  assert.deepEqual(Array.from(rowsSeen4).sort(), [0, 1, 2, 3]);
  for (let r = 0; r < 4; r += 1) {
    const cnt = sampled4Row.filter((k) => snap600.scale2.nozzles[k].row === r).length;
    assert.ok(cnt >= 40, `Expected >=40 sampled rain nozzles on Row ${r}, got ${cnt}`);
  }
  assert.deepEqual(sampleMacroRainNozzleIndices([], 2, 180), []);

  // Engineering Drawer Optical Encoder XDPI options must not slice off 2400, 4800, or custom >5080
  assert.deepEqual(resolveEncoderXdpiOptions(2540), [2000, 2540, 5080]);
  assert.deepEqual(resolveEncoderXdpiOptions(2400), [2000, 2400, 2540, 5080]);
  assert.deepEqual(resolveEncoderXdpiOptions(4800), [2000, 2540, 4800, 5080]);
  assert.deepEqual(resolveEncoderXdpiOptions(7200), [2000, 2540, 5080, 7200]);
});

test('Phase 3C: Stage 3 log-time scrubber (0..600,000 ms) round-trips milestones monotonically & checks 2R vs a', () => {
  assert.equal(LEVELING_MAX_MS, 600000);
  assert.deepEqual(LEVELING_MILESTONES_MS, [0, 10, 100, 1000, 10000, 100000, 600000]);
  assert.equal(tMsToLogSliderPos(0), 0);
  assert.equal(tMsToLogSliderPos(LEVELING_MAX_MS), LEVELING_LOG_SLIDER_MAX);
  assert.equal(tMsToLogSliderPos(Number.NaN), 0);
  assert.equal(logSliderPosToTMs(-10), 0);
  assert.equal(logSliderPosToTMs(9999), LEVELING_MAX_MS);

  let prevPos = -1;
  for (const ms of LEVELING_MILESTONES_MS) {
    const pos = tMsToLogSliderPos(ms);
    assert.ok(pos > prevPos, `Expected strictly increasing slider pos for ${ms} ms`);
    prevPos = pos;
    const rt = logSliderPosToTMs(pos);
    assert.ok(Math.abs(rt - ms) <= Math.max(0.5, ms * 1e-4), `Round-trip mismatch at ${ms}: ${rt}`);
  }

  assert.equal(formatLevelingTimeLabel(0, false, true), '0 ms');
  assert.equal(formatLevelingTimeLabel(1500, false, false), '1.50 s');
  assert.equal(formatLevelingTimeLabel(600000, false, false), '600 s');
  assert.equal(formatLevelingTimeLabel(100, true, true), '固干');

  const under = computeWetVsPitchSummary(48, 85);
  assert.equal(under.isUnderCoalesced, true);
  assert.ok(under.ratio < 1);
  const over = computeWetVsPitchSummary(110, 85);
  assert.equal(over.isUnderCoalesced, false);
  assert.ok(over.ratio > 1);
});

test('2.5D Story default landing entry routing & deep-link compatibility', () => {
  assert.equal(parseStageFromHash(''), 'story');
  assert.equal(parseStageFromHash('#'), 'story');
  assert.equal(parseStageFromHash('#stage=story'), 'story');
  assert.equal(parseStageFromHash('#pillar=0'), 'story');
  assert.equal(parseStageFromHash('#stage=jetting'), 'jetting');
  assert.equal(parseStageFromHash('#stage=plan'), 'plan');
  assert.equal(parseStageFromHash('#stage=leveling'), 'leveling');
  assert.equal(parseStageFromHash('#stage=overview'), 'overview');
  assert.equal(parseStageFromHash('#pillar=3'), 'leveling');
  assert.equal(parseStageFromHash('#r=%7B%22v%22%3A21%7D'), 'jetting');
});

test('Stage 3 sub-millisecond tau scrubbing & anisotropic 1D-stripe vs 2D-film coalescence diagnostics', () => {
  assert.equal(formatLevelingTimeLabel(0.016, false, true), '16.0 µs');
  assert.equal(formatLevelingTimeLabel(0.25, false, false), '250 µs');
  assert.equal(formatLevelingTimeLabel(3.4, false, false), '3.4 ms');
  const pos16us = tMsToLogSliderPos(0.016);
  assert.ok(pos16us > 40 && pos16us < 350, `Expected usable slider travel at 16 µs, got ${pos16us}`);
  assert.ok(Math.abs(logSliderPosToTMs(pos16us) - 0.016) < 1e-5);

  assert.equal(computeInitialDisplayTimeMs(0.02, 'isolated_pinned_caps'), 0);
  const initFast = computeInitialDisplayTimeMs(0.02, 'partial_coalescence');
  assert.ok(initFast > 0.008 && initFast < 0.025);

  const iso = computeAnisotropicCoalescenceDiagnostic({
    meanWetDiameterUm: 24,
    meanPitchUm: 32,
    colSpacingUm: 63.5,
    latticeMode: 'rect',
    wettedCoveragePct: 35,
    coalescenceConnectivityPct: 0,
    filmRegime: 'isolated_pinned_caps',
  });
  assert.equal(iso.kind, 'isolated_caps');

  const stripe = computeAnisotropicCoalescenceDiagnostic({
    meanWetDiameterUm: 56,
    meanPitchUm: 30,
    colSpacingUm: 63.5,
    latticeMode: 'rect',
    wettedCoveragePct: 73,
    coalescenceConnectivityPct: 100,
    filmRegime: 'partial_coalescence',
  });
  assert.equal(stripe.kind, 'anisotropic_stripes');
  assert.ok(Math.abs(stripe.closure2dDiameterUm - Math.hypot(63.5, 30)) < 0.1);

  const hex2d = computeAnisotropicCoalescenceDiagnostic({
    meanWetDiameterUm: 68,
    meanPitchUm: 36,
    colSpacingUm: 36,
    latticeMode: 'hex',
    wettedCoveragePct: 99.2,
    coalescenceConnectivityPct: 100,
    filmRegime: 'continuous_film',
  });
  assert.equal(hex2d.kind, 'full_2d_film');
  assert.ok(hex2d.closure2dRatio > 1.0);
});

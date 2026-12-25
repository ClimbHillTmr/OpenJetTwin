import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDerbyMaxWeber,
  evaluateSubstrateDropletWetting,
  getSubstratePresetById,
  sampleDropletFlightTrajectory,
  solveCoupledTwin,
  solveEncoderTriggerSync,
  solveScale1Acoustics,
} from '../src/domains/index.ts';

const generic400Preset = JSON.parse(
  fs.readFileSync(
    new URL('../presets/generic_400npi_sharedwall_2pl.json', import.meta.url),
    'utf8'
  )
);

function buildShearReferencePreset(overrides = {}) {
  const base = {
    preset_id: 'generic_shear_tdm_reference',
    name: 'Generic 400NPI Shear-Wall Multi-Segment Academic Reference Head',
    geometry: {
      nozzle_count: 512,
      rows: 2,
      native_npi: 400,
      nozzle_radius_um: 10,
      nozzle_length_um: 45,
      shared_wall_phases: 3,
      row_offset_mm: 2.5,
      circulation_mode: 'through_flow',
      encoder_xdpi: 2540,
    },
    acoustics: {
      cavity_length_mm: 0.3,
      effective_sound_speed_m_s: 1200,
      damping_tau_us: 1.5,
      residual_wave_beta: 0.12,
      shared_wall_coupling: 0.1,
      manifold_load_drop_max_ratio: 0.15,
      tail_braking_factor: 0.8,
      subthreshold_agitation_gain: 0,
      thermal_self_heating_gain: 0.03,
    },
    fluid: {
      density_kg_m3: 1050,
      viscosity_mpa_s: 4.0,
      surface_tension_mn_m: 32.0,
      meniscus_pressure_mbar: -5.0,
      contact_angle_deg: 30.0,
      open_time_safe_s: 8.0,
      open_time_misfire_s: 48.0,
      supply_pressure_mbar: -2.0,
      return_pressure_mbar: -8.0,
    },
    waveform: {
      drive_voltage_v: 20.0,
      threshold_voltage_v: 12.0,
      pulse_width_ns: 250,
      subpulse_period_ns: 520,
      nominal_base_drop_pl: 2.5,
      nominal_base_velocity_m_s: 6.0,
      default_dpd: 1,
      bpp_mode: 2,
      palette_dpd: [0, 1, 2, 3],
      tdm_segments: 3,
      tdm_slot_cycles: 20,
      dac_step_mv: 25.0,
    },
    limits: {
      voltage_range_v: [15.0, 32.0],
      pulse_width_range_ns: [160, 320],
      max_line_freq_khz_by_bpp: { '1': 36.0, '2': 18.0, '4': 9.0 },
    },
  };

  return {
    ...base,
    ...overrides,
    geometry: { ...base.geometry, ...(overrides.geometry ?? {}) },
    acoustics: { ...base.acoustics, ...(overrides.acoustics ?? {}) },
    fluid: { ...base.fluid, ...(overrides.fluid ?? {}) },
    waveform: { ...base.waveform, ...(overrides.waveform ?? {}) },
    limits: { ...base.limits, ...(overrides.limits ?? {}) },
  };
}

function buildControls(preset, overrides = {}) {
  return {
    presetId: preset.preset_id,
    strategy: 'custom',
    substrateLayout: 'center_die',
    driveVoltageV: preset.waveform.drive_voltage_v,
    pulseWidthNs: preset.waveform.pulse_width_ns,
    subpulsePeriodNs: preset.waveform.subpulse_period_ns,
    dpd: preset.waveform.default_dpd,
    bppMode: preset.waveform.bpp_mode,
    viscosityMpaS: preset.fluid.viscosity_mpa_s,
    surfaceTensionMnM: preset.fluid.surface_tension_mn_m,
    meniscusPressureMbar: preset.fluid.meniscus_pressure_mbar,
    substratePresetId: 'high_dome_glass',
    contactAngleDeg: preset.fluid.contact_angle_deg,
    nonVolatileSolidsRatio: 1.0,
    vaporShieldingEnabled: true,
    waferBowUm: 0,
    scanSpeedMmS: 100,
    stageAccelMmS2: 2000,
    baseStandoffMm: 1.0,
    dryZoneSpanMm: 4.0,
    idleLatencyS: 0.2,
    activeConcurrencyPct: 10,
    encoderXdpi: preset.geometry.encoder_xdpi,
    rowMode: 'dual_row',
    headYawDeg: 0,
    rowTimingTrimUm: 0,
    interRowVelocityDeltaPct: 0,
    phaseIsolatedFiring: false,
    abcPhaseCompensation: true,
    moireFreeStepping: true,
    ballisticFeedforward: true,
    injectFaultNozzles: false,
    ...overrides,
  };
}

test('Domain 04 (Trigger): Configurable metric encoder XDPI (2540) & dynamic TDM multi-segment line-frequency ceiling', () => {
  const preset2540 = buildShearReferencePreset({ waveform: { tdm_segments: 3 } });
  const trig3Seg250 = solveEncoderTriggerSync(
    preset2540,
    buildControls(preset2540, { scanSpeedMmS: 100, pulseWidthNs: 250 })
  );

  // 25400 / 2540 = exact 10.000 um/tick -> 100 mm/s = 10.000 kHz
  assert.ok(Math.abs(trig3Seg250.encoderGridStepUm - 10.0) < 1e-6);
  assert.ok(Math.abs(trig3Seg250.actualReqFreqKhz - 10.0) < 1e-6);
  // 1 / (3 phases * 3 segments * 20 cycles * 0.250 us) = 1000 / 45.0 = 22.2222 kHz
  assert.ok(Math.abs(trig3Seg250.tdmWaveformMaxFreqKhz - 22.2222) < 0.01);
  assert.equal(trig3Seg250.isSpeedOverLimit, false);

  const trig3Seg200 = solveEncoderTriggerSync(
    preset2540,
    buildControls(preset2540, { scanSpeedMmS: 100, pulseWidthNs: 200 })
  );
  // 1000 / (3 * 3 * 20 * 0.200) = 1000 / 36.0 = 27.7778 kHz
  assert.ok(Math.abs(trig3Seg200.tdmWaveformMaxFreqKhz - 27.7778) < 0.02);

  const preset8Seg = buildShearReferencePreset({ waveform: { tdm_segments: 8, bpp_mode: 2 } });
  const trig8Seg100 = solveEncoderTriggerSync(
    preset8Seg,
    buildControls(preset8Seg, { scanSpeedMmS: 100, bppMode: 2 })
  );
  // 1000 / (3 * 8 * 20 * 0.250) = 1000 / 120.0 = 8.3333 kHz (< 10.0 kHz requested -> speed over limit!)
  assert.ok(Math.abs(trig8Seg100.tdmWaveformMaxFreqKhz - 8.3333) < 0.01);
  assert.equal(trig8Seg100.isSpeedOverLimit, true);

  const trig8Seg50 = solveEncoderTriggerSync(
    preset8Seg,
    buildControls(preset8Seg, { scanSpeedMmS: 50, bppMode: 4 })
  );
  assert.equal(trig8Seg50.isSpeedOverLimit, false);
});

test('Domain 05A (Acoustics & DAC): Diameter-based Z (D=2R), DAC quantization, physical voltage clamping & active tail braking', () => {
  const presetR10 = buildShearReferencePreset({ geometry: { nozzle_radius_um: 10 } });
  const resR10 = solveScale1Acoustics(presetR10, buildControls(presetR10));
  assert.ok(Math.abs(resR10.zNumber - Math.sqrt(1050 * 0.032 * 20e-6) / 0.004) < 1e-4);
  assert.equal(resR10.voltageClamped, false);

  const presetR16 = buildShearReferencePreset({ geometry: { nozzle_radius_um: 16 } });
  const resR16 = solveScale1Acoustics(presetR16, buildControls(presetR16));
  assert.ok(Math.abs(resR16.zNumber - Math.sqrt(1050 * 0.032 * 32e-6) / 0.004) < 1e-4);

  const belowFloor = solveScale1Acoustics(
    presetR10,
    buildControls(presetR10, { driveVoltageV: 14.2 })
  );
  assert.equal(belowFloor.voltageClamped, true);
  assert.ok(Math.abs(belowFloor.effectiveDriveVoltageV - 15.0) <= 0.025);

  const aboveCeiling = solveScale1Acoustics(
    presetR10,
    buildControls(presetR10, { driveVoltageV: 35.0 })
  );
  assert.equal(aboveCeiling.voltageClamped, true);
  assert.ok(Math.abs(aboveCeiling.effectiveDriveVoltageV - 32.0) <= 0.025);

  const atFloor = solveScale1Acoustics(
    presetR10,
    buildControls(presetR10, { driveVoltageV: 15.0 })
  );
  assert.ok(atFloor.thresholdJitterCvPct > 8.5);
  assert.ok(resR10.thresholdJitterCvPct < 3.0);

  const unbraked = buildShearReferencePreset({ acoustics: { tail_braking_factor: 0 } });
  const braked = buildShearReferencePreset({ acoustics: { tail_braking_factor: 0.8 } });
  const b250 = solveScale1Acoustics(braked, buildControls(braked, { pulseWidthNs: 250 }));
  const b210 = solveScale1Acoustics(braked, buildControls(braked, { pulseWidthNs: 210 }));
  const b180 = solveScale1Acoustics(braked, buildControls(braked, { pulseWidthNs: 180 }));
  assert.ok(b250.baseDropVolumePl > b210.baseDropVolumePl && b210.baseDropVolumePl > b180.baseDropVolumePl);

  const u230 = solveScale1Acoustics(unbraked, buildControls(unbraked, { pulseWidthNs: 230 }));
  const u250 = solveScale1Acoustics(unbraked, buildControls(unbraked, { pulseWidthNs: 250 }));
  const u270 = solveScale1Acoustics(unbraked, buildControls(unbraked, { pulseWidthNs: 270 }));
  assert.ok(Math.abs(u250.baseDropVolumePl - u230.baseDropVolumePl) / u250.baseDropVolumePl < 0.035);
  assert.ok(Math.abs(u250.baseDropVolumePl - u270.baseDropVolumePl) / u250.baseDropVolumePl < 0.035);
  assert.equal(b250.dpdLadder.length, 6);
});

test('Domain 05B (Manifold): De-biased hydraulic droop vs dense PZT self-heating thermal surge & fixed defects', () => {
  const meanActiveVol = (snap) => {
    const act = snap.scale2.nozzles.filter((n) => n.active && !n.isMisfire);
    return act.reduce((a, b) => a + b.effectiveVolumePl, 0) / act.length;
  };

  const braked = buildShearReferencePreset({
    geometry: { clogged_nozzles: [120, 129], misdirected_nozzles: [211] },
    acoustics: {
      tail_braking_factor: 0.8,
      subthreshold_agitation_gain: 0,
      thermal_self_heating_gain: 0.02,
      manifold_load_drop_max_ratio: 0.15,
    },
  });
  const sparseBraked = solveCoupledTwin(braked, buildControls(braked, { activeConcurrencyPct: 4 }));
  const denseBraked = solveCoupledTwin(braked, buildControls(braked, { activeConcurrencyPct: 93 }));
  const ratioBraked = meanActiveVol(denseBraked) / meanActiveVol(sparseBraked);
  assert.ok(ratioBraked >= 0.82 && ratioBraked <= 0.92);
  assert.equal(denseBraked.scale2.nozzles[120].faultType, 'dead');
  assert.equal(denseBraked.scale2.nozzles[211].faultType, 'weak');
  assert.equal(denseBraked.scale2.isMeniscusStable, true);

  const unbrakedThermal = buildShearReferencePreset({
    acoustics: {
      tail_braking_factor: 0,
      subthreshold_agitation_gain: 0.6,
      thermal_self_heating_gain: 0.4,
      manifold_load_drop_max_ratio: 0.15,
    },
    waveform: { drive_voltage_v: 22.0, threshold_voltage_v: 11.0, nominal_base_drop_pl: 2.8 },
  });
  const sparseThermal = solveCoupledTwin(
    unbrakedThermal,
    buildControls(unbrakedThermal, { driveVoltageV: 22.0, activeConcurrencyPct: 5 })
  );
  const denseThermal = solveCoupledTwin(
    unbrakedThermal,
    buildControls(unbrakedThermal, { driveVoltageV: 22.0, activeConcurrencyPct: 95 })
  );
  const ratioThermal = meanActiveVol(denseThermal) / meanActiveVol(sparseThermal);
  // Coupled two-pass thermal model: Arrhenius viscosity reduction (α_T = 0.035 °C⁻¹) + de-duplicated PZT permittivity gain (0.03 * ΔT)
  assert.ok(ratioThermal > 1.06 && ratioThermal < 1.28);
  assert.ok(denseThermal.scale2.thermalDeltaTC > 4.0);
});

test('Domain 01 (Independent Substrate) & Domain 06 (Ballistics): Wetting, dry-film shrinkage, vapor shielding & evaporation continuity', () => {
  const primedWafer = getSubstratePresetById('plasma_primed_wafer');
  const evalPrimed = evaluateSubstrateDropletWetting({
    wetVolumePl: 2.5,
    contactAngleDeg: primedWafer.contactAngleDeg,
    nonVolatileSolidsRatio: primedWafer.nonVolatileSolidsRatio,
    precursorSuperspreadGain: primedWafer.precursorSuperspreadGain,
    vaporShieldingGain: primedWafer.vaporShieldingGain,
    pinningHalfLifeMs: primedWafer.pinningHalfLifeMs,
    activeConcurrencyRatio: 0.2,
    interRowLagMs: 25.0,
  });
  assert.ok(2 * evalPrimed.wetFootprintRadiusUm > 85.0);
  assert.ok(evalPrimed.dryFilmThicknessNm >= 100 && evalPrimed.dryFilmThicknessNm <= 260);
  assert.ok(evalPrimed.interRowPinningProgress > 0.3);

  const lowGlass = getSubstratePresetById('low_angle_coated_glass');
  const sparse = evaluateSubstrateDropletWetting({
    wetVolumePl: 2.5,
    contactAngleDeg: lowGlass.contactAngleDeg,
    nonVolatileSolidsRatio: lowGlass.nonVolatileSolidsRatio,
    precursorSuperspreadGain: lowGlass.precursorSuperspreadGain,
    vaporShieldingGain: lowGlass.vaporShieldingGain,
    pinningHalfLifeMs: lowGlass.pinningHalfLifeMs,
    activeConcurrencyRatio: 0.04,
  });
  const dense = evaluateSubstrateDropletWetting({
    wetVolumePl: 2.5,
    contactAngleDeg: lowGlass.contactAngleDeg,
    nonVolatileSolidsRatio: lowGlass.nonVolatileSolidsRatio,
    precursorSuperspreadGain: lowGlass.precursorSuperspreadGain,
    vaporShieldingGain: lowGlass.vaporShieldingGain,
    pinningHalfLifeMs: lowGlass.pinningHalfLifeMs,
    activeConcurrencyRatio: 0.95,
  });
  assert.ok(dense.dryVolumePl > sparse.dryVolumePl);

  // Smooth evaporation continuity as nonVolatileSolidsRatio -> 1.0 (zero discontinuity jump)
  const evapAt = (solids) =>
    evaluateSubstrateDropletWetting({
      wetVolumePl: 2.5,
      contactAngleDeg: 8.0,
      nonVolatileSolidsRatio: solids,
      precursorSuperspreadGain: 1.0,
      vaporShieldingGain: 0.5,
      pinningHalfLifeMs: 100,
      activeConcurrencyRatio: 0.1,
    }).evaporationLossPct;
  const e95 = evapAt(0.95);
  const e99 = evapAt(0.99);
  const e999 = evapAt(0.999);
  const e100 = evapAt(1.0);
  assert.ok(e95 > e99 && e99 > e999 && e999 > e100);
  assert.equal(e100, 0);
  assert.ok(e999 < 0.5);

  const snap = solveCoupledTwin(
    generic400Preset,
    buildControls(generic400Preset, {
      substratePresetId: 'low_angle_coated_glass',
      contactAngleDeg: 8.0,
      headYawDeg: 0.25,
    })
  );
  assert.equal(snap.substrate.presetId, 'low_angle_coated_glass');
  assert.equal(snap.scale4.interRowCoalescenceRisk, true);
});

test('Pillar 1 (Thermal-Viscosity Loop): Two-pass Arrhenius thermal feedback lowers effective viscosity and raises Z', () => {
  const coldPreset = buildShearReferencePreset({
    acoustics: {
      tail_braking_factor: 0,
      subthreshold_agitation_gain: 0.4,
      thermal_self_heating_gain: 0,
    },
  });
  const hotPreset = buildShearReferencePreset({
    acoustics: {
      tail_braking_factor: 0,
      subthreshold_agitation_gain: 0.4,
      thermal_self_heating_gain: 0.4,
    },
  });

  const snapCold = solveCoupledTwin(
    coldPreset,
    buildControls(coldPreset, { activeConcurrencyPct: 90 })
  );
  const snapHot = solveCoupledTwin(
    hotPreset,
    buildControls(hotPreset, { activeConcurrencyPct: 90 })
  );

  assert.equal(snapCold.scale2.thermalDeltaTC, 0);
  assert.ok(snapHot.scale2.thermalDeltaTC > 3.0);
  assert.ok(
    snapHot.scale1.effectiveViscosityMpaS < snapCold.scale1.effectiveViscosityMpaS
  );
  const expectedMuEff =
    hotPreset.fluid.viscosity_mpa_s * Math.exp(-0.035 * snapHot.scale2.thermalDeltaTC);
  const relErr =
    Math.abs(snapHot.scale1.effectiveViscosityMpaS - expectedMuEff) / expectedMuEff;
  assert.ok(relErr <= 0.02, `Expected Arrhenius viscosity within 2%, got ${(relErr * 100).toFixed(3)}%`);
  assert.ok(snapHot.scale1.zNumber > snapCold.scale1.zNumber);
});

test('Pillar 1 (Surface Tension & Strobe Kinematics): Capillary restoration lowers velocity and strobe milestones stay ordered', () => {
  const presetRef = buildShearReferencePreset();
  const nom = solveScale1Acoustics(presetRef, buildControls(presetRef));
  assert.ok(Math.abs(nom.baseDropVolumePl - presetRef.waveform.nominal_base_drop_pl) < 1e-3);
  assert.ok(Math.abs(nom.initialVelocityMS - presetRef.waveform.nominal_base_velocity_m_s) < 1e-3);

  const lowGamma = solveScale1Acoustics(
    presetRef,
    buildControls(presetRef, { surfaceTensionMnM: 25 })
  );
  const highGamma = solveScale1Acoustics(
    presetRef,
    buildControls(presetRef, { surfaceTensionMnM: 45 })
  );
  assert.ok(lowGamma.initialVelocityMS > highGamma.initialVelocityMS);

  for (const dpd of [1, 3, 6]) {
    const res = solveScale1Acoustics(presetRef, buildControls(presetRef, { dpd }));
    assert.ok(res.strobeKinematics, 'strobeKinematics should be defined');
    assert.ok(res.strobeKinematics.pinchOffUs > res.strobeKinematics.meniscusRetractUs);
    assert.ok(res.strobeKinematics.coalesceUs > res.strobeKinematics.pinchOffUs);
    assert.ok(Number.isFinite(res.strobeKinematics.satellitePinchUs));
    for (const entry of res.dpdLadder) {
      assert.equal(typeof entry.satShare, 'number');
      assert.ok(entry.satShare >= 0 && entry.satShare <= 0.3);
    }
  }
});

test('Pillar 1 (Active Meniscus Gates): Air ingestion halts jetting & dots; positive pressure triggers flooding swell + jitter', () => {
  const snapStable = solveCoupledTwin(
    generic400Preset,
    buildControls(generic400Preset)
  );
  const snapAir = solveCoupledTwin(
    generic400Preset,
    buildControls(generic400Preset, { meniscusPressureMbar: -85 })
  );
  assert.equal(snapAir.scale1.meniscusState, 'air_ingestion');
  assert.equal(snapAir.scale1.isJetting, false);
  assert.equal(snapAir.scale1.baseDropVolumePl, 0);
  assert.equal(snapAir.scale1.mainDropVolumePl, 0);
  assert.equal(snapAir.scale1.initialVelocityMS, 0);
  assert.equal(snapAir.scale4.dots.length, 0);
  assert.equal(snapAir.scale2.isMeniscusStable, false);

  const snapFlood = solveCoupledTwin(
    generic400Preset,
    buildControls(generic400Preset, { meniscusPressureMbar: 5 })
  );
  assert.equal(snapFlood.scale1.meniscusState, 'flooding');
  assert.ok(snapFlood.scale1.meniscusSagRatio > 0);
  assert.equal(snapFlood.scale2.isMeniscusStable, false);
  assert.ok(snapFlood.scale1.baseDropVolumePl > snapStable.scale1.baseDropVolumePl * 1.12);
  assert.ok(snapFlood.scale1.thresholdJitterCvPct >= snapStable.scale1.thresholdJitterCvPct + 4.4);
});

test('Pillar 1 (Derby SSOT & Phase-Aware Crosstalk): computeDerbyMaxWeber matches cavityAcoustics and TDM isolation preserves A/B/C phases', () => {
  assert.equal(typeof computeDerbyMaxWeber, 'function');
  for (const z of [1.5, 5.5, 10.0, 14.0]) {
    const expected = Math.pow(22 / Math.pow(Math.max(0.5, z), 0.32), 2) * 0.52;
    assert.ok(Math.abs(computeDerbyMaxWeber(z) - expected) < 1e-9);
  }

  const snapIso = solveCoupledTwin(
    generic400Preset,
    buildControls(generic400Preset, {
      phaseIsolatedFiring: true,
      activeConcurrencyPct: 40,
    })
  );
  const printable = snapIso.scale2.nozzles.filter(
    (n) => n.isEnabledForPattern && n.faultType !== 'dead'
  );
  assert.equal(printable.length, generic400Preset.geometry.nozzle_count);
  assert.equal(printable.filter((n) => n.phaseLabel === 'A').length > 150, true);
  assert.equal(printable.filter((n) => n.phaseLabel === 'B').length > 150, true);
  assert.equal(printable.filter((n) => n.phaseLabel === 'C').length > 150, true);
  assert.equal(snapIso.scale2.crosstalkViolationCount, 0);

  const centerNoz = snapIso.scale2.nozzles[256];
  assert.equal(typeof centerNoz.sameSlotNeighborCount, 'number');
  assert.equal(typeof centerNoz.adjacentCrossPhaseCount, 'number');

  const snapUniso = solveCoupledTwin(
    generic400Preset,
    buildControls(generic400Preset, {
      phaseIsolatedFiring: false,
      activeConcurrencyPct: 85,
    })
  );
  assert.ok(snapUniso.scale2.crosstalkViolationCount > 0);
});

test('Phase 3A (5-Phase Piezo Waveform): prePull < 0, dwell, multi-dpd push > 0, brake < 0, coupled cavity pressure & ringdown decay', () => {
  for (const dpd of [1, 3, 6]) {
    const c = buildControls(generic400Preset, { dpd });
    const s1 = solveScale1Acoustics(generic400Preset, c);
    const ph = s1.waveformPhases;
    const trace = s1.waveformTrace;

    assert.ok(ph.prePullStartUs > 0);
    assert.ok(ph.prePullEndUs > ph.prePullStartUs);
    assert.ok(ph.dwellEndUs > ph.prePullEndUs);
    assert.ok(ph.pushEndUs > ph.dwellEndUs);
    assert.ok(ph.brakeEndUs > ph.pushEndUs);
    assert.ok(ph.cycleEndUs > ph.brakeEndUs);
    assert.ok(ph.cycleEndUs >= 14.0 && ph.cycleEndUs <= 22.0, `Expected cycleEndUs in [14, 22], got ${ph.cycleEndUs}`);
    assert.ok(trace.length >= 140 && trace.length <= 200, `Expected ~160 samples, got ${trace.length}`);

    for (let i = 1; i < trace.length; i += 1) {
      assert.ok(trace[i].tUs > trace[i - 1].tUs, 'waveformTrace timestamps must be strictly increasing');
    }

    const inRange = (lo, hi) => trace.filter((pt) => pt.tUs >= lo && pt.tUs <= hi);
    const prePullPts = inRange(ph.prePullStartUs, ph.prePullEndUs);
    const dwellPts = inRange(ph.prePullEndUs, ph.dwellEndUs);
    const pushPts = inRange(ph.dwellEndUs, ph.pushEndUs);
    const brakePts = inRange(ph.pushEndUs, ph.brakeEndUs);
    const ringPts = inRange(ph.brakeEndUs, ph.cycleEndUs);

    assert.ok(Math.min(...prePullPts.map((p) => p.voltageV)) <= -0.4 * s1.effectiveDriveVoltageV);
    assert.ok(Math.min(...prePullPts.map((p) => p.cavityPressureKpa)) < -5);
    assert.ok(dwellPts.some((p) => Math.abs(p.voltageV) < 0.5));
    assert.ok(Math.max(...pushPts.map((p) => p.voltageV)) >= s1.effectiveDriveVoltageV * 0.98);
    assert.ok(Math.max(...pushPts.map((p) => p.cavityPressureKpa)) > 20);
    assert.ok(Math.min(...brakePts.map((p) => p.voltageV)) <= -0.18 * s1.effectiveDriveVoltageV);
    assert.ok(Math.min(...brakePts.map((p) => p.cavityPressureKpa)) < -20);

    const earlyRingPeak = Math.max(...ringPts.slice(0, 12).map((p) => Math.abs(p.cavityPressureKpa)));
    const tailPressure = Math.abs(trace[trace.length - 1].cavityPressureKpa - c.meniscusPressureMbar * 0.1);
    assert.ok(tailPressure < earlyRingPeak * 0.15, `Ringdown must decay cleanly (${tailPressure} vs ${earlyRingPeak})`);
    assert.equal(trace[trace.length - 1].voltageV, 0);
  }

  // Active tail braking deepens brake voltage and negative suction spike
  const unbraked = buildShearReferencePreset({ acoustics: { tail_braking_factor: 0 } });
  const braked = buildShearReferencePreset({ acoustics: { tail_braking_factor: 0.9 } });
  const s1Un = solveScale1Acoustics(unbraked, buildControls(unbraked));
  const s1Br = solveScale1Acoustics(braked, buildControls(braked));
  const minBrakeVUn = Math.min(...s1Un.waveformTrace.filter((p) => p.tUs >= s1Un.waveformPhases.pushEndUs && p.tUs <= s1Un.waveformPhases.brakeEndUs).map((p) => p.voltageV));
  const minBrakeVBr = Math.min(...s1Br.waveformTrace.filter((p) => p.tUs >= s1Br.waveformPhases.pushEndUs && p.tUs <= s1Br.waveformPhases.brakeEndUs).map((p) => p.voltageV));
  assert.ok(minBrakeVBr < minBrakeVUn - 4.0);
});

test('Phase 3A (2D Flight Trajectory Sampler): matches integrateDropletBallistics (<0.1 um) & resolves standoff 0.5->2.5 mm physics', () => {
  const trajLow = sampleDropletFlightTrajectory(2.5, 5.8, 0.5, 120, 1040, 0.45, 3.2);
  const trajHigh = sampleDropletFlightTrajectory(2.5, 5.8, 2.5, 120, 1040, 0.45, 3.2);

  assert.ok(trajHigh.mainPath.length >= 10 && trajHigh.mainPath.length <= 64);
  assert.equal(trajHigh.mainPath[0].tUs, 0);
  assert.equal(trajHigh.mainPath[0].zMm, 2.5);
  assert.equal(trajHigh.mainPath[0].xLagUm, 0);
  assert.equal(trajHigh.mainPath[trajHigh.mainPath.length - 1].zMm, 0);

  const endPt = trajHigh.mainPath[trajHigh.mainPath.length - 1];
  assert.ok(Math.abs(endPt.xLagUm - trajHigh.mainSample.netAeroLagUm) < 0.1);
  assert.ok(Math.abs(endPt.xAirUm - trajHigh.mainSample.couetteEntrainmentUm) < 0.1);
  assert.ok(Math.abs(endPt.tUs - trajHigh.mainSample.flightTimeUs) < 0.1);

  assert.ok(trajHigh.mainSample.flightTimeUs > trajLow.mainSample.flightTimeUs * 4.0);
  assert.ok(trajHigh.mainSample.netAeroLagUm > trajLow.mainSample.netAeroLagUm * 5.0);
  assert.ok(endPt.vzMS < trajLow.mainPath[trajLow.mainPath.length - 1].vzMS);
  assert.ok(trajHigh.satelliteLagDeltaUm > trajLow.satelliteLagDeltaUm * 4.0);
});

test('P0-3, P1-6, P1-8, P2-12, P2-15, P2-16, P3-17, P3-18 & Prototype Safety Regressions', async () => {
  const {
    createHeadlessControlsFromPreset,
    integrateDropletBallistics,
    solveStageMotionWindow,
    getSubstrateGeometry,
  } = await import('../src/core/index.ts');

  // P0-3: totalFlowRateNlS uses 1e-3 (pL/s -> nL/s), matching sum(V_pL * f_Hz * 1e-3)
  const snap400 = solveCoupledTwin(
    generic400Preset,
    createHeadlessControlsFromPreset(generic400Preset, 'hybrid_edge_lock')
  );
  const fireFreqHz = snap400.triggerSync.actualReqFreqKhz * 1000;
  const expectedFlowNlS = snap400.scale2.nozzles
    .filter((n) => n.active && !n.isMisfire && n.effectiveVolumePl > 0)
    .reduce((acc, n) => acc + n.effectiveVolumePl * fireFreqHz * 1e-3, 0);
  assert.ok(
    Math.abs(snap400.scale2.totalFlowRateNlS - expectedFlowNlS) < 1e-3,
    `Expected totalFlowRateNlS ~ ${expectedFlowNlS.toFixed(3)} nL/s, got ${snap400.scale2.totalFlowRateNlS.toFixed(3)}`
  );
  assert.ok(snap400.scale2.totalFlowRateNlS > 1000);

  // P1-6: Strong negative meniscus pressure driving v1Pl -> 0 must halt jetting (zero phantom 0 pL jetting)
  const snapNegMeniscus = solveCoupledTwin(
    generic400Preset,
    buildControls(generic400Preset, { meniscusPressureMbar: -55 })
  );
  assert.equal(snapNegMeniscus.scale1.isJetting, false);
  assert.equal(snapNegMeniscus.scale1.initialVelocityMS, 0);
  assert.equal(snapNegMeniscus.scale1.mainDropVolumePl, 0);
  assert.equal(snapNegMeniscus.scale4.dots.length, 0);

  // P1-8: Evaporation mass conservation (dryVolumePl >= wetVolumePl * solids even at long open cure delay)
  const evapStress = evaluateSubstrateDropletWetting({
    wetVolumePl: 10.0,
    contactAngleDeg: 2.0,
    nonVolatileSolidsRatio: 0.5,
    precursorSuperspreadGain: 1.0,
    vaporShieldingGain: 0.0,
    pinningHalfLifeMs: 60,
    activeConcurrencyRatio: 0.0,
    openCureDelayS: 4.5,
  });
  assert.ok(
    evapStress.dryVolumePl >= 10.0 * 0.5 - 1e-9,
    `Solids mass violated: dryVolumePl=${evapStress.dryVolumePl} < 5.0 pL`
  );
  assert.ok(evapStress.evaporationLossPct <= 50.0 + 1e-9);

  // P2-12: Remove -0.25 m/s artificial floor; low-momentum misting droplet decelerates & flags stalled
  const mist = integrateDropletBallistics(0.3, 0.2, 3.0, 120, 1040);
  assert.ok(mist.impactVelMS < 0.2, `Expected misting drop to decelerate below 0.2 m/s, got ${mist.impactVelMS}`);
  assert.equal(mist.stalled, true);

  // P2-15: regime vs isJetting alignment (Oh > 1 => too_viscous AND isJetting === false; Z > 14 => satellite_breakup)
  const tooVisc = solveScale1Acoustics(
    generic400Preset,
    buildControls(generic400Preset, { viscosityMpaS: 26.5, driveVoltageV: 32.0 })
  );
  assert.ok(tooVisc.ohnesorge > 1.0);
  assert.equal(tooVisc.regime, 'too_viscous');
  assert.equal(tooVisc.isJetting, false);
  assert.equal(tooVisc.mainDropVolumePl, 0);

  const highZ = solveScale1Acoustics(
    generic400Preset,
    buildControls(generic400Preset, { viscosityMpaS: 1.6, surfaceTensionMnM: 36.0 })
  );
  assert.ok(highZ.zNumber > 14.0);
  assert.equal(highZ.regime, 'satellite_breakup');
  assert.equal(highZ.hasSatellite, true);

  // P3-18: Sub-micron nozzle_radius_um must not spuriously shrink drop volume via dead orificeAreaRatio
  const subMicronPreset = buildShearReferencePreset({
    geometry: { nozzle_radius_um: 0.5 },
    waveform: { nominal_base_velocity_m_s: 20.0, nominal_base_drop_pl: 2.5 },
  });
  const subMicronS1 = solveScale1Acoustics(subMicronPreset, buildControls(subMicronPreset));
  assert.equal(subMicronS1.isJetting, true);
  assert.ok(
    Math.abs(subMicronS1.baseDropVolumePl - 2.5) < 0.1,
    `Expected ~2.5 pL without spurious orificeAreaRatio R^2 shrink, got ${subMicronS1.baseDropVolumePl}`
  );

  // P2-16: phaseSlotDurationUs SSOT parity between Scale 2 and Trigger on preset without tdm_segments
  const preset300 = JSON.parse(
    fs.readFileSync(
      new URL('../presets/generic_300npi_functional_8pl.json', import.meta.url),
      'utf8'
    )
  );
  const snap300 = solveCoupledTwin(
    preset300,
    buildControls(preset300, { bppMode: 1, dpd: 3 })
  );
  assert.ok(
    Math.abs(snap300.scale2.phaseSlotDurationUs - snap300.triggerSync.phaseSlotDurationUs) < 1e-9,
    `phaseSlotDurationUs desync: scale2=${snap300.scale2.phaseSlotDurationUs} vs trigger=${snap300.triggerSync.phaseSlotDurationUs}`
  );

  // P3-17: Triangular stage profile rampDurationPerPassMs never exceeds actual pass traverse duration
  const triCtrl = buildControls(generic400Preset, {
    scanSpeedMmS: 250,
    stageAccelMmS2: 1000,
    dryZoneSpanMm: 0.5,
  });
  const triSub = getSubstrateGeometry(triCtrl);
  const triStage = solveStageMotionWindow(generic400Preset, triCtrl, 63.5, 2.5, triSub, 1);
  const actualTraverseMs = (triStage.fieldCycleTimeS - triStage.turnaroundOverheadS) * 1000;
  assert.ok(
    triStage.rampDurationPerPassMs <= actualTraverseMs + 1e-6,
    `rampDurationPerPassMs (${triStage.rampDurationPerPassMs.toFixed(1)} ms) exceeded pass traverse (${actualTraverseMs.toFixed(1)} ms)`
  );

  // Prototype-safe substrate preset lookup + 1-bpp default dpd=1
  assert.equal(getSubstratePresetById('toString').id, 'custom_substrate');
  const preset1bpp = buildShearReferencePreset({ waveform: { bpp_mode: 1, default_dpd: 1 } });
  const ctrl1bpp = createHeadlessControlsFromPreset(preset1bpp, 'hybrid_edge_lock');
  assert.equal(ctrl1bpp.bppMode, 1);
  assert.equal(ctrl1bpp.dpd, 1);
});

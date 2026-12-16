import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateSubstrateDropletWetting,
  getSubstratePresetById,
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
  assert.ok(ratioThermal > 1.1 && ratioThermal < 1.35);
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

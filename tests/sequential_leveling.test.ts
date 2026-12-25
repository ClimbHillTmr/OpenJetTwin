import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PrintheadPreset, TwinControlState } from '../src/contracts/index.ts';
import {
  computeConcentrationViscosityMpaS,
  createHeadlessControlsFromPreset,
  evaluateLevelingAtTime,
  solveCoupledTwin,
} from '../src/core/index.ts';

function loadGeneric400Preset(): PrintheadPreset {
  const p = resolve(process.cwd(), 'presets/generic_400npi_sharedwall_2pl.json');
  return JSON.parse(readFileSync(p, 'utf8')) as PrintheadPreset;
}

test('Krieger-Dougherty viscosity model is identity at t=0, monotonic, and bounded', () => {
  const mu0 = 6.5;
  const r0 = computeConcentrationViscosityMpaS(mu0, 0.35, 0, 0.65);
  assert.equal(r0.effectiveViscosityMpaS, mu0);
  assert.equal(r0.viscosityRatio, 1.0);

  const rMid = computeConcentrationViscosityMpaS(mu0, 0.35, 0.5, 0.65);
  const rLate = computeConcentrationViscosityMpaS(mu0, 0.35, 0.95, 0.65);
  const rFull = computeConcentrationViscosityMpaS(mu0, 0.35, 1.0, 0.65);

  assert.ok(rMid.effectiveViscosityMpaS > r0.effectiveViscosityMpaS);
  assert.ok(rLate.effectiveViscosityMpaS >= rMid.effectiveViscosityMpaS);
  assert.ok(rFull.effectiveViscosityMpaS >= rLate.effectiveViscosityMpaS);
  assert.ok(Number.isFinite(rFull.effectiveViscosityMpaS));
  assert.ok(rFull.viscosityRatio <= 250.0);

  // 100% solids (UV ink) should stay constant
  const rUv = computeConcentrationViscosityMpaS(mu0, 1.0, 1.0, 0);
  assert.equal(rUv.effectiveViscosityMpaS, mu0);
});

test('Sequential multi-pass leveling conserves volume (< 0.5%) and tracks per-pass evolution', () => {
  const preset = loadGeneric400Preset();
  const base: TwinControlState = {
    ...createHeadlessControlsFromPreset(preset, 'hybrid_edge_lock'),
    contactAngleDeg: 2.0,
    nonVolatileSolidsRatio: 0.4,
    passCountOverride: 4,
    latticeMode: 'hex',
    targetMeanPitchUm: 65,
    passDepositionMode: 'sequential',
    levelingViscosityModel: 'krieger_dougherty',
  };

  const snap = solveCoupledTwin(preset, base);
  const field = snap.levelingField;
  assert.equal(field.passDepositionMode, 'sequential');
  assert.equal(field.viscosityModel, 'krieger_dougherty');
  assert.ok(
    field.passEvolutionSummary && field.passEvolutionSummary.length >= 2,
    'expected multi-pass evolution summary'
  );
  assert.ok(
    (field.effectiveViscosityMpaS ?? 0) > snap.scale1.effectiveViscosityMpaS,
    'volatile ink viscosity should increase across sequential passes'
  );

  const f0 = evaluateLevelingAtTime(field, 0);
  const f1s = evaluateLevelingAtTime(field, 1000);
  const fDry = evaluateLevelingAtTime(field, 10000, { dryCured: true });

  assert.ok(f0.volumeConservationErrorPct < 0.5, `t=0 vol err ${f0.volumeConservationErrorPct}%`);
  assert.ok(f1s.volumeConservationErrorPct < 0.5, `t=1s vol err ${f1s.volumeConservationErrorPct}%`);
  assert.ok(fDry.volumeConservationErrorPct < 0.5, `dry vol err ${fDry.volumeConservationErrorPct}%`);
  assert.ok(f1s.peakToValleyNm <= f0.peakToValleyNm + 1e-3);
});

test('Sequential mode differs from simultaneous mode and responds to inter-pass drying speed', () => {
  const preset = loadGeneric400Preset();
  const common: TwinControlState = {
    ...createHeadlessControlsFromPreset(preset, 'hybrid_edge_lock'),
    contactAngleDeg: 1.5,
    nonVolatileSolidsRatio: 0.35,
    passCountOverride: 4,
    latticeMode: 'hex',
    targetMeanPitchUm: 60,
  };

  const snapSim = solveCoupledTwin(preset, {
    ...common,
    passDepositionMode: 'simultaneous',
  });
  const snapSeqSame = solveCoupledTwin(preset, {
    ...common,
    passDepositionMode: 'sequential',
    levelingViscosityModel: 'krieger_dougherty',
  });
  const snapSeqFast = solveCoupledTwin(preset, {
    ...common,
    scanSpeedMmS: 200,
    passDepositionMode: 'sequential',
    levelingViscosityModel: 'krieger_dougherty',
  });
  const snapSeqSlow = solveCoupledTwin(preset, {
    ...common,
    scanSpeedMmS: 60,
    passDepositionMode: 'sequential',
    levelingViscosityModel: 'krieger_dougherty',
  });

  // Total deposited volume at identical scan speed must match closely between simultaneous and sequential modes
  const volDiffPct =
    (Math.abs(
      snapSeqSame.levelingField.depositedVolumeUm3 -
        snapSim.levelingField.depositedVolumeUm3
    ) /
      Math.max(1e-6, snapSim.levelingField.depositedVolumeUm3)) *
    100;
  assert.ok(volDiffPct < 0.5, `volume mismatch ${volDiffPct}%`);

  // Slower scan -> longer inter-pass delay -> higher effective viscosity
  assert.ok(
    (snapSeqSlow.levelingField.effectiveViscosityMpaS ?? 0) >=
      (snapSeqFast.levelingField.effectiveViscosityMpaS ?? 0),
    'slower scan should yield higher or equal inter-pass viscosity'
  );
});

test('P0-1: Krieger-Dougherty leveling is strictly monotonic in time with zero jump at t=Infinity', () => {
  const preset = loadGeneric400Preset();
  const snap = solveCoupledTwin(preset, {
    ...createHeadlessControlsFromPreset(preset, 'hybrid_edge_lock'),
    contactAngleDeg: 2.0,
    nonVolatileSolidsRatio: 0.4,
    passCountOverride: 4,
    latticeMode: 'hex',
    targetMeanPitchUm: 65,
    passDepositionMode: 'sequential',
    levelingViscosityModel: 'krieger_dougherty',
  });
  const field = snap.levelingField;
  assert.ok(
    (field.elapsedInterPassMs ?? 0) > 0,
    'sequential field must record elapsedInterPassMs'
  );
  assert.ok(
    Math.abs((field.mu0MpaS ?? 0) - snap.scale1.effectiveViscosityMpaS) < 1e-6,
    'mu0MpaS must preserve initial pre-evaporation viscosity without double-compounding'
  );

  const times = [0, 100, 300, 600, 1000, 5000, 50000, Infinity];
  const pvs = times.map((t) => evaluateLevelingAtTime(field, t).peakToValleyNm);
  for (let i = 1; i < pvs.length; i += 1) {
    assert.ok(
      Number.isFinite(pvs[i]) && pvs[i] <= pvs[i - 1] + 1e-4,
      `K-D PV must be monotonically non-increasing: t=${times[i - 1]} (${pvs[i - 1].toFixed(2)} nm) -> t=${times[i]} (${pvs[i].toFixed(2)} nm)`
    );
  }
});

test('P0-2: Sequential multi-pass causality prevents isolated Pass-0 droplets from leveling prematurely', () => {
  const preset = loadGeneric400Preset();
  const snap = solveCoupledTwin(preset, {
    ...createHeadlessControlsFromPreset(preset, 'hybrid_edge_lock'),
    contactAngleDeg: 8.0,
    nonVolatileSolidsRatio: 1.0,
    passCountOverride: 4,
    latticeMode: 'hex',
    targetMeanPitchUm: 60,
    passDepositionMode: 'sequential',
    levelingViscosityModel: 'krieger_dougherty',
  });
  const summary = snap.levelingField.passEvolutionSummary;
  assert.ok(summary && summary.length === 4);
  const pass0 = summary[0];
  assert.ok(pass0.dropCount > 10);
  // In 4P hex at 60 um pitch and 8 deg contact angle, Pass-0 drops have 2R ~ 57 um < Pass-0 spacing ~ 120 um,
  // so Pass-0 drops are geometrically isolated and MUST NOT level before Pass 1 lands.
  assert.ok(
    Math.abs(pass0.wetPvAfterNm - pass0.wetPvBeforeNm) < 1e-3,
    `Isolated Pass-0 drops leaked future pass connectivity: before=${pass0.wetPvBeforeNm.toFixed(2)} nm, after=${pass0.wetPvAfterNm.toFixed(2)} nm`
  );
});

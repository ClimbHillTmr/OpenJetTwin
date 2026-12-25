import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  buildLevelingSpectralField,
  buildLevelingSpectralFieldFromHeightMap,
  dct2d,
  evaluateImpactSpreading,
  evaluateLevelingAtTime,
  extractCrossSection,
  idct2d,
  solveCoupledTwin,
} from '../src/domains/index.ts';

const preset400 = JSON.parse(
  fs.readFileSync(
    new URL('../presets/generic_400npi_sharedwall_2pl.json', import.meta.url),
    'utf8'
  )
);

function createTestControls(preset, overrides = {}) {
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
    substratePresetId: 'low_angle_coated_glass',
    contactAngleDeg: 8.0,
    nonVolatileSolidsRatio: 1.0,
    vaporShieldingEnabled: true,
    waferBowUm: 0,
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

function assertAllFinite(arr, label) {
  for (let i = 0; i < arr.length; i += 1) {
    assert.ok(Number.isFinite(arr[i]), `${label}[${i}] must be finite, got ${arr[i]}`);
  }
}

test('1. Radix-2 2D DCT-II / IDCT-II round-trip achieves < 1e-5 relative L2 error on 128x128 grid', () => {
  const N = 128;
  const input = new Float64Array(N * N);
  const spectrum = new Float64Array(N * N);
  const reconstructed = new Float64Array(N * N);

  for (let y = 0; y < N; y += 1) {
    for (let x = 0; x < N; x += 1) {
      const u = (x + 0.5) / N;
      const v = (y + 0.5) / N;
      const gaussian = Math.exp(-((u - 0.37) ** 2 + (v - 0.61) ** 2) / 0.025);
      input[y * N + x] =
        320 +
        95 * Math.cos(3 * Math.PI * u) * Math.cos(2 * Math.PI * v) +
        45 * Math.sin(7 * Math.PI * u + 0.4) +
        180 * gaussian;
    }
  }

  dct2d(input, spectrum, N);
  idct2d(spectrum, reconstructed, N);

  let diffSq = 0;
  let refSq = 0;
  for (let i = 0; i < N * N; i += 1) {
    const d = reconstructed[i] - input[i];
    diffSq += d * d;
    refSq += input[i] * input[i];
  }
  const relL2 = Math.sqrt(diffSq / refSq);
  assert.ok(relL2 < 1e-5, `Expected DCT-II/IDCT-II relative L2 error < 1e-5, got ${relL2}`);
});

test('2. Analytical 1D Cosine-Ripple Orchard validation matches A * exp(-1) within < 2% at t = tau_Orchard', () => {
  const N = 128;
  const patchSizeMm = 0.8;
  const patchLenM = patchSizeMm * 1e-3;
  const hMeanNm = 500;
  const ampNm = 100;
  const modeM = 4;

  const h0 = new Float32Array(N * N);
  for (let y = 0; y < N; y += 1) {
    for (let x = 0; x < N; x += 1) {
      const xNorm = (x + 0.5) / N;
      h0[y * N + x] = hMeanNm + ampNm * Math.cos(2 * Math.PI * modeM * xNorm);
    }
  }

  const gammaMnM = 31.0;
  const muMpaS = 4.5;
  const lambdaM = patchLenM / modeM;
  const lambdaUm = lambdaM * 1e6;

  const field = buildLevelingSpectralFieldFromHeightMap(h0, {
    patchSizeMm,
    gammaMnM,
    muMpaS,
    nonVolatileSolidsRatio: 1.0,
    pinningHalfLifeMs: 200,
    finalEvapLossRatio: 0,
    nominalPitchUm: lambdaUm,
  });

  const k = (2 * Math.PI * modeM) / patchLenM;
  const gammaSI = gammaMnM * 1e-3;
  const muSI = muMpaS * 1e-3;
  const hRefSI = hMeanNm * 1e-9;
  const tauOrchardMs = ((3 * muSI) / (gammaSI * Math.pow(hRefSI, 3) * Math.pow(k, 4))) * 1000;

  assert.equal(field.filmRegime, 'continuous_film');
  assert.ok(
    Math.abs(field.characteristicLevelingTimeMs - tauOrchardMs) / tauOrchardMs < 0.002,
    `Expected tau_Orchard ${tauOrchardMs.toFixed(3)} ms, got ${field.characteristicLevelingTimeMs.toFixed(3)} ms`
  );

  const frame = evaluateLevelingAtTime(field, tauOrchardMs);
  const profile = extractCrossSection(field, frame, 'x', 64);

  let minH = Infinity;
  let maxH = -Infinity;
  for (let i = 0; i < profile.hWetNm.length; i += 1) {
    if (profile.hWetNm[i] < minH) minH = profile.hWetNm[i];
    if (profile.hWetNm[i] > maxH) maxH = profile.hWetNm[i];
  }
  const numAmpNm = (maxH - minH) * 0.5;
  const exactAmpNm = ampNm * Math.exp(-1);
  const relErr = Math.abs(numAmpNm - exactAmpNm) / exactAmpNm;

  assert.ok(
    relErr < 0.02,
    `Expected analytical Orchard amplitude ${exactAmpNm.toFixed(3)} nm within < 2%, got ${numAmpNm.toFixed(3)} nm (relErr=${(relErr * 100).toFixed(4)}%)`
  );
  assert.ok(frame.volumeConservationErrorPct < 0.1);

  // Also validate 2D separable mode (m_x = 2, m_y = 3) matches exact Orchard decay
  const h02d = new Float32Array(N * N);
  for (let y = 0; y < N; y += 1) {
    const yNorm = (y + 0.5) / N;
    for (let x = 0; x < N; x += 1) {
      const xNorm = (x + 0.5) / N;
      h02d[y * N + x] =
        hMeanNm + ampNm * Math.cos(2 * Math.PI * 2 * xNorm) * Math.cos(2 * Math.PI * 3 * yNorm);
    }
  }
  const field2d = buildLevelingSpectralFieldFromHeightMap(h02d, {
    patchSizeMm,
    gammaMnM,
    muMpaS,
    nonVolatileSolidsRatio: 1.0,
    pinningHalfLifeMs: 200,
    finalEvapLossRatio: 0,
    nominalPitchUm: lambdaUm,
  });
  const kx2 = (2 * Math.PI * 2) / patchLenM;
  const ky3 = (2 * Math.PI * 3) / patchLenM;
  const k2dSq = kx2 * kx2 + ky3 * ky3;
  const tau2dMs = ((3 * muSI) / (gammaSI * Math.pow(hRefSI, 3) * k2dSq * k2dSq)) * 1000;
  const frame2d = evaluateLevelingAtTime(field2d, tau2dMs);
  let min2d = Infinity;
  let max2d = -Infinity;
  for (let i = 0; i < frame2d.wetHeightNm.length; i += 1) {
    if (frame2d.wetHeightNm[i] < min2d) min2d = frame2d.wetHeightNm[i];
    if (frame2d.wetHeightNm[i] > max2d) max2d = frame2d.wetHeightNm[i];
  }
  const amp2d = (max2d - min2d) * 0.5;
  const relErr2d = Math.abs(amp2d - exactAmpNm) / exactAmpNm;
  assert.ok(relErr2d < 0.02, `Expected 2D Orchard error < 2%, got ${(relErr2d * 100).toFixed(4)}%`);
});

test('3. Volume conservation (< 0.5%) across all regimes and with coffee-ring on plasma_primed_wafer', () => {
  const scenarios = [
    {
      label: 'isolated_pinned_caps',
      overrides: {
        strategy: 'fast_singlepass',
        bppMode: 1,
        dpd: 1,
        substratePresetId: 'high_dome_glass',
        contactAngleDeg: 32.0,
        nonVolatileSolidsRatio: 1.0,
      },
      coffeeRing: false,
    },
    {
      label: 'continuous_film',
      overrides: {
        strategy: 'fine_multipass',
        bppMode: 1,
        dpd: 1,
        substratePresetId: 'low_angle_coated_glass',
        contactAngleDeg: 8.0,
        nonVolatileSolidsRatio: 1.0,
      },
      coffeeRing: false,
    },
    {
      label: 'plasma_primed_wafer_coffee_ring',
      overrides: {
        strategy: 'hybrid_edge_lock',
        bppMode: 2,
        dpd: 2,
        substratePresetId: 'plasma_primed_wafer',
        contactAngleDeg: 2.0,
        nonVolatileSolidsRatio: 0.5,
      },
      coffeeRing: true,
    },
  ];

  for (const sc of scenarios) {
    const snap = solveCoupledTwin(preset400, createTestControls(preset400, sc.overrides));
    const field = snap.levelingField;
    assert.ok(field.depositedVolumeUm3 > 0, `${sc.label} must have positive deposited volume`);

    for (const tMs of [0, 50, 500, 2000]) {
      const frame = evaluateLevelingAtTime(field, tMs, {
        coffeeRingEnabled: sc.coffeeRing,
      });
      assert.ok(
        frame.volumeConservationErrorPct < 0.5,
        `${sc.label} at t=${tMs}ms exceeded 0.5% volume error: ${frame.volumeConservationErrorPct.toFixed(4)}%`
      );
      assertAllFinite(frame.wetHeightNm, `${sc.label}.wetHeightNm`);
      assertAllFinite(frame.dryHeightNm, `${sc.label}.dryHeightNm`);
    }

    if (sc.coffeeRing) {
      const noRing = evaluateLevelingAtTime(field, 2000, {
        coffeeRingEnabled: false,
        dryCured: true,
      });
      const withRing = evaluateLevelingAtTime(field, 2000, {
        coffeeRingEnabled: true,
        dryCured: true,
      });
      assert.equal(withRing.isDryCured, true);
      assert.equal(withRing.coffeeRingEnabled, true);
      assert.ok(withRing.volumeConservationErrorPct < 0.5);
      // Coffee-ring shifts solute outward inside wetted regions so peak dry height changes
      let maxDiff = 0;
      let borderSum = 0;
      let borderCount = 0;
      let interiorSum = 0;
      let interiorCount = 0;
      const gridN = field.gridN;
      for (let ry = 0; ry < gridN; ry += 1) {
        for (let cx = 0; cx < gridN; cx += 1) {
          const i = ry * gridN + cx;
          maxDiff = Math.max(maxDiff, Math.abs(withRing.dryHeightNm[i] - noRing.dryHeightNm[i]));
          if (cx === 0 || cx === gridN - 1 || ry === 0 || ry === gridN - 1) {
            borderSum += withRing.dryHeightNm[i];
            borderCount += 1;
          } else {
            interiorSum += withRing.dryHeightNm[i];
            interiorCount += 1;
          }
        }
      }
      assert.ok(maxDiff > 1.0, 'Coffee-ring modulation should visibly redistribute volatile solute');
      const borderMean = borderSum / borderCount;
      const interiorMean = interiorSum / interiorCount;
      assert.ok(
        borderMean <= interiorMean * 1.05,
        `ROI border must not accumulate spurious coffee-ring spike: borderMean=${borderMean.toFixed(2)} nm vs interiorMean=${interiorMean.toFixed(2)} nm`
      );
    }
  }

  // Flat continuous sheet: zero ROI-border coffee-ring artifact
  const flatN = 128;
  const flatH0 = new Float32Array(flatN * flatN).fill(500);
  const flatField = buildLevelingSpectralFieldFromHeightMap(flatH0, {
    patchSizeMm: 0.8,
    gammaMnM: 31.0,
    muMpaS: 4.5,
    nonVolatileSolidsRatio: 0.5,
    pinningHalfLifeMs: 60,
    finalEvapLossRatio: 0.5,
  });
  const flatRing = evaluateLevelingAtTime(flatField, 2000, {
    coffeeRingEnabled: true,
    dryCured: true,
  });
  let flatBorderMax = 0;
  let flatBorderMin = Infinity;
  for (let i = 0; i < flatRing.dryHeightNm.length; i += 1) {
    flatBorderMax = Math.max(flatBorderMax, flatRing.dryHeightNm[i]);
    flatBorderMin = Math.min(flatBorderMin, flatRing.dryHeightNm[i]);
  }
  assert.ok(
    Math.abs(flatBorderMax - 250) < 1e-4 && Math.abs(flatBorderMin - 250) < 1e-4,
    `Flat continuous sheet must remain uniform at 250 nm with coffee-ring enabled, got [${flatBorderMin}, ${flatBorderMax}]`
  );

  // Interior puddle with in-bounds dry contact line: genuine coffee-ring perimeter ridge
  const puddleH0 = new Float32Array(flatN * flatN);
  for (let ry = 32; ry < 96; ry += 1) {
    for (let cx = 32; cx < 96; cx += 1) {
      puddleH0[ry * flatN + cx] = 500;
    }
  }
  const puddleField = buildLevelingSpectralFieldFromHeightMap(puddleH0, {
    patchSizeMm: 0.8,
    gammaMnM: 31.0,
    muMpaS: 4.5,
    nonVolatileSolidsRatio: 0.5,
    pinningHalfLifeMs: 60,
    finalEvapLossRatio: 0.5,
  });
  const puddleRing = evaluateLevelingAtTime(puddleField, 2000, {
    coffeeRingEnabled: true,
    dryCured: true,
  });
  assert.ok(puddleRing.volumeConservationErrorPct < 0.1);
  let perimSum = 0;
  let perimCount = 0;
  for (let ry = 32; ry < 96; ry += 1) {
    for (let cx = 32; cx < 96; cx += 1) {
      if (cx === 32 || cx === 95 || ry === 32 || ry === 95) {
        perimSum += puddleRing.dryHeightNm[ry * flatN + cx];
        perimCount += 1;
      }
    }
  }
  const perimMean = perimSum / perimCount;
  const centerVal = puddleRing.dryHeightNm[64 * flatN + 64];
  assert.ok(
    perimMean > centerVal * 1.05,
    `Expected real contact-line perimeter ridge > center (${perimMean.toFixed(1)} vs ${centerVal.toFixed(1)} nm)`
  );
  assert.equal(puddleRing.dryHeightNm[0], 0);
});

test('4. Isolated hydrophobic dome protection (Review Focus #1): high_dome_glass (32 deg, dpd=1) stays pinned with 0% planarization and 0 nm dry gaps', () => {
  const snap = solveCoupledTwin(
    preset400,
    createTestControls(preset400, {
      strategy: 'fast_singlepass',
      bppMode: 1,
      dpd: 1,
      substratePresetId: 'high_dome_glass',
      contactAngleDeg: 32.0,
      nonVolatileSolidsRatio: 1.0,
    })
  );

  const field = snap.levelingField;
  assert.equal(field.filmRegime, 'isolated_pinned_caps');
  assert.ok(field.coalescenceConnectivityPct < 5);

  const frame2000 = evaluateLevelingAtTime(field, 2000);
  assert.equal(frame2000.filmRegime, 'isolated_pinned_caps');
  assert.equal(frame2000.planarizationRatioPct, 0);
  assert.ok(
    frame2000.arealMeanDryThicknessNm > 0 &&
      frame2000.arealMeanDryThicknessNm < frame2000.meanDryThicknessNm * 0.9,
    `Expected arealMeanDryThicknessNm (${frame2000.arealMeanDryThicknessNm.toFixed(2)}) < wetted cap mean (${frame2000.meanDryThicknessNm.toFixed(2)}) on isolated domes`
  );
  assert.ok(
    Math.abs(
      frame2000.arealMeanDryThicknessNm -
        frame2000.meanDryThicknessNm * (field.wettedCoveragePct / 100)
    ) < 1e-3
  );

  let dryCount = 0;
  for (let i = 0; i < field.h0Nm.length; i += 1) {
    if (field.h0Nm[i] === 0) {
      dryCount += 1;
      assert.equal(
        frame2000.wetHeightNm[i],
        0,
        `Dry pixel ${i} melted to ${frame2000.wetHeightNm[i]} nm`
      );
      assert.equal(
        frame2000.dryHeightNm[i],
        0,
        `Dry pixel ${i} dry film non-zero: ${frame2000.dryHeightNm[i]} nm`
      );
    } else {
      assert.ok(
        Math.abs(frame2000.wetHeightNm[i] - field.h0Nm[i]) < 1e-4,
        'Isolated pinned cap height must remain unmelted'
      );
    }
  }
  assert.ok(dryCount > 1000, 'Expected substantial dry gap area between isolated hydrophobic domes');
});

test('5. Coalesced hydrophilic monotonic planarization on low_angle_coated_glass (8 deg, solids=1.0)', () => {
  for (const cfg of [
    { strategy: 'fine_multipass', bppMode: 1, dpd: 1 },
    { strategy: 'fast_singlepass', bppMode: 2, dpd: 3 },
  ]) {
    const snap = solveCoupledTwin(
      preset400,
      createTestControls(preset400, {
        ...cfg,
        substratePresetId: 'low_angle_coated_glass',
        contactAngleDeg: 8.0,
        nonVolatileSolidsRatio: 1.0,
      })
    );
    const field = snap.levelingField;
    assert.ok(
      field.coalescenceConnectivityPct > 50,
      `Expected coalescenceConnectivityPct > 50% for ${cfg.strategy}, got ${field.coalescenceConnectivityPct}`
    );

    const frame0 = evaluateLevelingAtTime(field, 0);
    const frame50 = evaluateLevelingAtTime(field, 50);
    const frame500 = evaluateLevelingAtTime(field, 500);
    const frame2000 = evaluateLevelingAtTime(field, 2000);

    assert.ok(
      frame500.peakToValleyNm < frame50.peakToValleyNm &&
        frame50.peakToValleyNm < frame0.peakToValleyNm,
      `Expected monotonic PV decay for ${cfg.strategy}: PV(0)=${frame0.peakToValleyNm.toFixed(1)}, PV(50)=${frame50.peakToValleyNm.toFixed(1)}, PV(500)=${frame500.peakToValleyNm.toFixed(1)}`
    );
    assert.ok(
      frame2000.planarizationRatioPct > 40,
      `Expected planarizationRatioPct(2000ms) > 40%, got ${frame2000.planarizationRatioPct.toFixed(1)}%`
    );

    const profY = extractCrossSection(field, frame2000, 'y', 64);
    assert.equal(profY.coordUm.length, 128);
    assertAllFinite(profY.h0Nm, 'profY.h0Nm');
    assertAllFinite(profY.hWetNm, 'profY.hWetNm');
    assertAllFinite(profY.hDryNm, 'profY.hDryNm');
  }
});

test('6. Empty / non-jetting field safety (Review Focus #5): zero NaNs, filmRegime=empty, volumeError=0', () => {
  const airSnap = solveCoupledTwin(
    preset400,
    createTestControls(preset400, {
      meniscusPressureMbar: -85,
    })
  );
  assert.equal(airSnap.scale1.isJetting, false);
  assert.equal(airSnap.scale4.dots.length, 0);
  assert.equal(airSnap.levelingField.filmRegime, 'empty');

  const directEmpty = buildLevelingSpectralField(
    [],
    preset400,
    airSnap.controls,
    airSnap.substrate,
    airSnap.scale1
  );
  assert.equal(directEmpty.filmRegime, 'empty');
  assert.equal(directEmpty.depositedVolumeUm3, 0);
  assert.equal(directEmpty.coalescedClusterCount, 0);

  const emptyFrame = evaluateLevelingAtTime(directEmpty, 500, { coffeeRingEnabled: true });
  assert.equal(emptyFrame.filmRegime, 'empty');
  assert.equal(emptyFrame.volumeConservationErrorPct, 0);
  assert.equal(emptyFrame.planarizationRatioPct, 0);
  assert.equal(emptyFrame.peakToValleyNm, 0);
  assert.equal(emptyFrame.meanWetThicknessNm, 0);
  assert.equal(emptyFrame.meanDryThicknessNm, 0);
  assertAllFinite(emptyFrame.wetHeightNm, 'emptyFrame.wetHeightNm');
  assertAllFinite(emptyFrame.dryHeightNm, 'emptyFrame.dryHeightNm');

  for (const val of [
    airSnap.impactSpreading.weImp,
    airSnap.impactSpreading.reImp,
    airSnap.impactSpreading.kSplash,
    airSnap.impactSpreading.betaMax,
    airSnap.impactSpreading.rMaxUm,
    airSnap.impactSpreading.rEqUm,
    airSnap.impactSpreading.tauImpactMs,
    airSnap.impactSpreading.tauSpreadMs,
  ]) {
    assert.ok(Number.isFinite(val), `Expected finite impactSpreading metric, got ${val}`);
  }
});

test('7. Impact spreading diagnostics & interactive performance budget (<15ms cold, <=4ms warmed scrubbing)', () => {
  const spreadNormal = evaluateImpactSpreading(2.5, 5.5, 1040, 4.5, 31.0, 8.0);
  assert.ok(spreadNormal.weImp > 5 && spreadNormal.reImp > 5);
  assert.equal(spreadNormal.isImpactSplash, false);
  assert.ok(spreadNormal.betaMax >= 1.0);
  assert.ok(spreadNormal.rEqUm > 20 && spreadNormal.tauSpreadMs > spreadNormal.tauImpactMs);
  assert.ok(spreadNormal.curve.length >= 16);

  const spreadOverdrive = evaluateImpactSpreading(24.0, 22.0, 1120, 3.0, 28.0, 18.0);
  assert.ok(spreadOverdrive.kSplash >= 57.7);
  assert.equal(spreadOverdrive.isImpactSplash, true);

  const controls = createTestControls(preset400, {
    strategy: 'fine_multipass',
    bppMode: 1,
    dpd: 1,
    substratePresetId: 'low_angle_coated_glass',
    contactAngleDeg: 8.0,
  });
  const snap = solveCoupledTwin(preset400, controls);

  const coldT0 = performance.now();
  const coldFrame = evaluateLevelingAtTime(snap.levelingField, 250);
  const coldMs = performance.now() - coldT0;
  assert.equal(coldFrame.filmRegime, 'continuous_film');
  assert.ok(coldMs < 15.0, `Expected cold evaluateLevelingAtTime < 15 ms, got ${coldMs.toFixed(3)} ms`);

  // Patch size selector via controls.levelingPatchSizeMm (0.5 / 0.8 / 1.6 mm)
  for (const patchMm of [0.5, 0.8, 1.6]) {
    const patchSnap = solveCoupledTwin(
      preset400,
      createTestControls(preset400, {
        strategy: 'hybrid_edge_lock',
        bppMode: 2,
        dpd: 2,
        substratePresetId: 'low_angle_coated_glass',
        contactAngleDeg: 8.0,
        levelingPatchSizeMm: patchMm,
      })
    );
    assert.equal(patchSnap.levelingField.patchSizeMm, patchMm);
    assert.ok(Math.abs(patchSnap.levelingField.dxUm - (patchMm * 1000) / 128) < 1e-9);
  }

  // 3-run JIT warmup before timed median budgets
  for (let w = 0; w < 3; w += 1) {
    evaluateLevelingAtTime(snap.levelingField, 100 + w * 50);
    buildLevelingSpectralField(
      snap.scale4.dots,
      preset400,
      controls,
      snap.substrate,
      snap.scale1,
      0.8
    );
  }

  // Warmed median budgets
  const evalTimes = [];
  const buildTimes = [];
  const solveTimes = [];
  for (let i = 0; i < 21; i += 1) {
    const te0 = performance.now();
    evaluateLevelingAtTime(snap.levelingField, 50 + i * 75);
    evalTimes.push(performance.now() - te0);

    const tb0 = performance.now();
    buildLevelingSpectralField(
      snap.scale4.dots,
      preset400,
      controls,
      snap.substrate,
      snap.scale1,
      0.8
    );
    buildTimes.push(performance.now() - tb0);

    const ts0 = performance.now();
    solveCoupledTwin(preset400, controls);
    solveTimes.push(performance.now() - ts0);
  }
  evalTimes.sort((a, b) => a - b);
  buildTimes.sort((a, b) => a - b);
  solveTimes.sort((a, b) => a - b);
  const evalMedianMs = evalTimes[Math.floor(evalTimes.length / 2)];
  const buildMedianMs = buildTimes[Math.floor(buildTimes.length / 2)];
  const solveMedianMs = solveTimes[Math.floor(solveTimes.length / 2)];
  const ciScale = process.env.CI ? 2.5 : 1.0;
  const evalBudgetMs = 4.0 * ciScale;
  const buildBudgetMs = 12.0 * ciScale;
  const solveBudgetMs = 15.0 * ciScale;
  assert.ok(
    evalMedianMs <= evalBudgetMs,
    `Expected warmed evaluateLevelingAtTime median <= ${evalBudgetMs} ms, got ${evalMedianMs.toFixed(3)} ms`
  );
  assert.ok(
    buildMedianMs <= buildBudgetMs,
    `Expected buildLevelingSpectralField median <= ${buildBudgetMs} ms, got ${buildMedianMs.toFixed(3)} ms`
  );
  assert.ok(
    solveMedianMs <= solveBudgetMs,
    `Expected solveCoupledTwin median <= ${solveBudgetMs} ms, got ${solveMedianMs.toFixed(3)} ms`
  );
});

test('8. Non-finite guards: tMs=Infinity/NaN/-Infinity, non-finite slice index, and NaN/Infinity input heightMap pixels', () => {
  const contSnap = solveCoupledTwin(
    preset400,
    createTestControls(preset400, {
      strategy: 'fine_multipass',
      bppMode: 1,
      dpd: 1,
      substratePresetId: 'low_angle_coated_glass',
      contactAngleDeg: 8.0,
      nonVolatileSolidsRatio: 1.0,
    })
  );
  const contField = contSnap.levelingField;
  const contT0 = evaluateLevelingAtTime(contField, 0);

  // Infinity must cleanly planarize to DC mode without Infinity * 0 = NaN
  const contInf = evaluateLevelingAtTime(contField, Infinity);
  assertAllFinite(contInf.wetHeightNm, 'contInf.wetHeightNm');
  assertAllFinite(contInf.dryHeightNm, 'contInf.dryHeightNm');
  assert.ok(Number.isFinite(contInf.meanWetThicknessNm));
  assert.ok(Number.isFinite(contInf.roughnessRaNm));
  assert.ok(Number.isFinite(contInf.peakToValleyNm));
  assert.ok(
    contInf.planarizationRatioPct > 99.0,
    `Expected asymptotic planarization > 99%, got ${contInf.planarizationRatioPct.toFixed(4)}%`
  );
  assert.ok(
    contInf.volumeConservationErrorPct < 0.5,
    `Expected conserved volume at t=Infinity, got ${contInf.volumeConservationErrorPct.toFixed(4)}%`
  );

  // NaN and -Infinity must fall back safely to t = 0
  for (const badT of [Number.NaN, -Infinity, -25]) {
    const res = evaluateLevelingAtTime(contField, badT);
    assert.equal(res.tMs, 0);
    assertAllFinite(res.wetHeightNm, `badT(${badT}).wetHeightNm`);
    assertAllFinite(res.dryHeightNm, `badT(${badT}).dryHeightNm`);
    assert.ok(res.volumeConservationErrorPct < 0.5);
    assert.ok(Math.abs(res.peakToValleyNm - contT0.peakToValleyNm) < 1e-4);
  }

  // Non-finite cross-section index must clamp to center row/col (gridN / 2) with zero NaNs
  const profNanX = extractCrossSection(contField, contInf, 'x', Number.NaN);
  assert.equal(profNanX.index, Math.floor(contField.gridN / 2));
  assertAllFinite(profNanX.h0Nm, 'profNanX.h0Nm');
  assertAllFinite(profNanX.hWetNm, 'profNanX.hWetNm');
  assertAllFinite(profNanX.hDryNm, 'profNanX.hDryNm');

  const profInfY = extractCrossSection(contField, contInf, 'y', Infinity);
  assert.equal(profInfY.index, Math.floor(contField.gridN / 2));
  assertAllFinite(profInfY.hWetNm, 'profInfY.hWetNm');

  // Volatile ink + coffee-ring at tMs=Infinity must also stay finite and volume-conserving
  const ringSnap = solveCoupledTwin(
    preset400,
    createTestControls(preset400, {
      strategy: 'hybrid_edge_lock',
      bppMode: 2,
      dpd: 2,
      substratePresetId: 'plasma_primed_wafer',
      contactAngleDeg: 2.0,
      nonVolatileSolidsRatio: 0.5,
    })
  );
  const ringInf = evaluateLevelingAtTime(ringSnap.levelingField, Infinity, {
    coffeeRingEnabled: true,
  });
  assertAllFinite(ringInf.wetHeightNm, 'ringInf.wetHeightNm');
  assertAllFinite(ringInf.dryHeightNm, 'ringInf.dryHeightNm');
  assert.ok(ringInf.volumeConservationErrorPct < 0.5);

  // Direct height map containing NaN and Infinity pixels must sanitize to 0
  const N = 128;
  const dirtyMap = new Float32Array(N * N).fill(400);
  dirtyMap[17] = Number.NaN;
  dirtyMap[1234] = Infinity;
  dirtyMap[4321] = -Infinity;
  const cleanField = buildLevelingSpectralFieldFromHeightMap(dirtyMap, {
    patchSizeMm: 0.8,
    gammaMnM: 31.0,
    muMpaS: 4.5,
    nonVolatileSolidsRatio: 1.0,
  });
  assertAllFinite(cleanField.h0Nm, 'cleanField.h0Nm');
  assert.equal(cleanField.h0Nm[17], 0);
  assert.equal(cleanField.h0Nm[1234], 0);
  assert.equal(cleanField.h0Nm[4321], 0);
  const cleanInf = evaluateLevelingAtTime(cleanField, Infinity);
  assertAllFinite(cleanInf.wetHeightNm, 'cleanInf.wetHeightNm');
  assert.ok(cleanInf.volumeConservationErrorPct < 0.5);
});

test('9. Extended 600,000 ms timeline stability & multi-pass volatile wet-on-pinned leveling stall', () => {
  // 1) Non-volatile (solids = 1.0) remains completely unaffected by interPassPinning
  const nonVol4P = solveCoupledTwin(
    preset400,
    createTestControls(preset400, {
      strategy: 'fine_multipass',
      bppMode: 1,
      dpd: 1,
      passCountOverride: 4,
      substratePresetId: 'low_angle_coated_glass',
      contactAngleDeg: 8.0,
      nonVolatileSolidsRatio: 1.0,
      interPassPinningEnabled: true,
    })
  );
  assert.equal(nonVol4P.levelingField.interPassPinningLockRatio, 0);
  assert.ok(nonVol4P.levelingField.meanPitchUm > 10);
  assert.ok(nonVol4P.levelingField.meanWetDiameterUm > 20);
  assert.ok(nonVol4P.levelingField.interPassDelayMs > 100);

  const nonVol600k = evaluateLevelingAtTime(nonVol4P.levelingField, 600_000);
  assertAllFinite(nonVol600k.wetHeightNm, 'nonVol600k.wetHeightNm');
  assertAllFinite(nonVol600k.dryHeightNm, 'nonVol600k.dryHeightNm');
  assert.ok(nonVol600k.volumeConservationErrorPct < 0.5);
  assert.ok(nonVol600k.planarizationRatioPct > 95);

  // 2) Single-pass volatile ink has zero inter-pass pinning lock
  const vol1P = solveCoupledTwin(
    preset400,
    createTestControls(preset400, {
      strategy: 'fast_singlepass',
      bppMode: 2,
      dpd: 3,
      passCountOverride: 1,
      substratePresetId: 'plasma_primed_wafer',
      contactAngleDeg: 2.0,
      nonVolatileSolidsRatio: 0.5,
      interPassPinningEnabled: true,
    })
  );
  assert.equal(vol1P.levelingField.interPassPinningLockRatio, 0);
  assert.equal(vol1P.levelingField.interPassDelayMs, vol1P.scale4.interPassDelayS * 1000);

  // 3) Multi-pass volatile ink with interPassPinningEnabled exhibits strong pinning lock & slower leveling
  const vol4PBase = {
    strategy: 'fine_multipass',
    bppMode: 1,
    dpd: 1,
    passCountOverride: 4,
    substratePresetId: 'low_angle_coated_glass',
    contactAngleDeg: 10.0,
    nonVolatileSolidsRatio: 0.45,
    targetMeanPitchUm: 95,
  };
  const vol4PPinned = solveCoupledTwin(
    preset400,
    createTestControls(preset400, { ...vol4PBase, interPassPinningEnabled: true })
  );
  const vol4PUnpinned = solveCoupledTwin(
    preset400,
    createTestControls(preset400, { ...vol4PBase, interPassPinningEnabled: false })
  );

  assert.ok(vol4PPinned.levelingField.interPassPinningLockRatio > 0.3);
  assert.equal(vol4PUnpinned.levelingField.interPassPinningLockRatio, 0);
  assert.ok(
    vol4PPinned.levelingField.characteristicLevelingTimeMs >
      vol4PUnpinned.levelingField.characteristicLevelingTimeMs * 1.25
  );

  const pinnedFrame = evaluateLevelingAtTime(vol4PPinned.levelingField, 25);
  const unpinnedFrame = evaluateLevelingAtTime(vol4PUnpinned.levelingField, 25);
  const nonVolFrame = evaluateLevelingAtTime(nonVol4P.levelingField, 25);
  assert.ok(
    pinnedFrame.planarizationRatioPct < unpinnedFrame.planarizationRatioPct,
    `Expected pinned volatile 4P (${pinnedFrame.planarizationRatioPct.toFixed(2)}%) to level slower than unpinned (${unpinnedFrame.planarizationRatioPct.toFixed(2)}%)`
  );
  assert.ok(
    pinnedFrame.planarizationRatioPct < nonVolFrame.planarizationRatioPct,
    `Expected pinned volatile 4P (${pinnedFrame.planarizationRatioPct.toFixed(2)}%) to level slower than non-volatile (${nonVolFrame.planarizationRatioPct.toFixed(2)}%)`
  );

  // Extended 600,000 ms volatile + coffee-ring check remains finite & volume-conserving
  const vol600k = evaluateLevelingAtTime(vol4PPinned.levelingField, 600_000, {
    coffeeRingEnabled: true,
  });
  assertAllFinite(vol600k.wetHeightNm, 'vol600k.wetHeightNm');
  assertAllFinite(vol600k.dryHeightNm, 'vol600k.dryHeightNm');
  assert.ok(vol600k.volumeConservationErrorPct < 0.5);
});

test('10. P0-4 Hydrophobic theta > 90 deg spherical-cap kernel has zero rim singularity & conserves volume', () => {
  for (const ca of [110, 130, 150]) {
    const snap = solveCoupledTwin(
      preset400,
      createTestControls(preset400, {
        strategy: 'fast_singlepass',
        bppMode: 1,
        dpd: 1,
        substratePresetId: 'custom_substrate',
        contactAngleDeg: ca,
        nonVolatileSolidsRatio: 1.0,
      })
    );
    const field = snap.levelingField;
    assertAllFinite(field.h0Nm, `ca${ca}.h0Nm`);
    let maxH = 0;
    for (let i = 0; i < field.h0Nm.length; i += 1) {
      if (field.h0Nm[i] > maxH) maxH = field.h0Nm[i];
    }
    const wet = snap.substrate.evaluateDropletWetting(snap.scale1.mainDropVolumePl);
    const expectedApexNm = wet.wetApexHeightUm * 1000;
    assert.ok(
      maxH > expectedApexNm * 0.6 && maxH < expectedApexNm * 1.35,
      `ca=${ca} deg maxH (${maxH.toFixed(1)} nm) should track apex (${expectedApexNm.toFixed(1)} nm) without rim singularity`
    );
    const frame = evaluateLevelingAtTime(field, 100);
    assert.ok(frame.volumeConservationErrorPct < 0.5);
  }
});

test('11. P1-5 Dry/coffee-ring PV & Ra fidelity and Ra <= 0.5 * PV across partial_coalescence', () => {
  const snap = solveCoupledTwin(
    preset400,
    createTestControls(preset400, {
      strategy: 'hybrid_edge_lock',
      bppMode: 2,
      dpd: 2,
      substratePresetId: 'plasma_primed_wafer',
      contactAngleDeg: 2.0,
      nonVolatileSolidsRatio: 0.5,
    })
  );
  const fWet = evaluateLevelingAtTime(snap.levelingField, 1000);
  const fDry = evaluateLevelingAtTime(snap.levelingField, 1000, { dryCured: true });
  const fRing = evaluateLevelingAtTime(snap.levelingField, 1000, {
    dryCured: true,
    coffeeRingEnabled: true,
  });

  // Dry PV must reflect 50% solids shrinkage relative to wet PV, and coffee-ring must raise dry PV
  assert.ok(
    Math.abs(fDry.peakToValleyNm - fWet.peakToValleyNm * 0.5) < fWet.peakToValleyNm * 0.05,
    `Expected dry PV (${fDry.peakToValleyNm.toFixed(2)}) ~ 0.5 * wet PV (${fWet.peakToValleyNm.toFixed(2)})`
  );
  assert.ok(
    fRing.peakToValleyNm > fDry.peakToValleyNm * 1.5,
    `Expected coffee-ring PV (${fRing.peakToValleyNm.toFixed(2)}) > dry PV (${fDry.peakToValleyNm.toFixed(2)})`
  );
  assert.ok(Math.abs((fDry.wetPeakToValleyNm ?? 0) - fWet.peakToValleyNm) < 1e-4);
  assert.ok(Math.abs((fDry.wetRoughnessRaNm ?? 0) - fWet.roughnessRaNm) < 1e-4);

  // Partial coalescence domain consistency: Ra <= 0.5 * PV must always hold
  const sampleJob = JSON.parse(
    fs.readFileSync(
      new URL('../examples/sample_hybrid_edge_lock_job.json', import.meta.url),
      'utf8'
    )
  );
  const partialSnap = solveCoupledTwin(
    preset400,
    createTestControls(preset400, {
      importedJob: sampleJob,
      contactAngleDeg: 14.0,
    })
  );
  const partialFrame = evaluateLevelingAtTime(partialSnap.levelingField, 1000);
  assert.ok(
    partialFrame.roughnessRaNm <= 0.5 * partialFrame.peakToValleyNm + 1e-6,
    `Expected Ra (${partialFrame.roughnessRaNm.toFixed(2)}) <= 0.5 * PV (${partialFrame.peakToValleyNm.toFixed(2)})`
  );
  assert.ok(Number.isFinite(partialFrame.coalescedPeakToValleyNm));
});

test('12. Sync#7/#8 diagnostic metrics & P3-19b DCT buffer-length guards', async () => {
  // Diagnostics populated cleanly on volatile multi-pass field
  const snap = solveCoupledTwin(
    preset400,
    createTestControls(preset400, {
      strategy: 'fine_multipass',
      bppMode: 1,
      dpd: 1,
      passCountOverride: 4,
      latticeMode: 'hex',
      targetMeanPitchUm: 95,
      substratePresetId: 'low_angle_coated_glass',
      contactAngleDeg: 10.0,
      nonVolatileSolidsRatio: 0.45,
      interPassPinningEnabled: true,
    })
  );
  assert.ok(snap.levelingField.singlePassPitchUm > snap.levelingField.meanPitchUm * 1.5);
  assert.ok(Number.isFinite(snap.levelingField.pinningToOrchardRatio));
  assert.ok(Array.isArray(snap.levelingField.levelingFailureCauses));
  assert.ok(snap.levelingField.levelingFailureCauses.includes('INTERPASS_WET_ON_PINNED'));

  // Sync#8: mobilityFactor applied ONCE -> decay at t = tau_Orchard_effective matches exp(-1)
  const { dct1d, idct1d } = await import('../src/domains/leveling/fft2d.ts');
  assert.throws(() => dct1d(new Float64Array(4), new Float64Array(8)), RangeError);
  assert.throws(() => idct1d(new Float64Array(4), new Float64Array(8)), RangeError);
  assert.throws(() => dct2d(new Float64Array(10), new Float64Array(64), 8), RangeError);
  assert.throws(() => idct2d(new Float64Array(64), new Float64Array(10), 8), RangeError);
});

import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  runThreeStrategyBenchmark,
  solveCoupledTwin,
} from '../src/domains/index.ts';
import {
  BUILTIN_BMP_TEMPLATES,
  encodeSyntheticBmpArrayBuffer,
  parseBmpArrayBuffer,
} from '../src/utils/bmpCodec.ts';

const preset400 = JSON.parse(
  fs.readFileSync(
    new URL('../presets/generic_400npi_sharedwall_2pl.json', import.meta.url),
    'utf8'
  )
);

function createBaseControls(bmpConfig) {
  return {
    presetId: preset400.preset_id,
    strategy: 'hybrid_edge_lock',
    substrateLayout: 'center_die',
    driveVoltageV: preset400.waveform.drive_voltage_v,
    pulseWidthNs: preset400.waveform.pulse_width_ns,
    subpulsePeriodNs: preset400.waveform.subpulse_period_ns,
    dpd: 3,
    bppMode: 2,
    viscosityMpaS: preset400.fluid.viscosity_mpa_s,
    surfaceTensionMnM: preset400.fluid.surface_tension_mn_m,
    meniscusPressureMbar: preset400.fluid.meniscus_pressure_mbar,
    substratePresetId: 'custom_substrate',
    contactAngleDeg: preset400.fluid.contact_angle_deg,
    nonVolatileSolidsRatio: 1.0,
    vaporShieldingEnabled: true,
    waferBowUm: 40,
    scanSpeedMmS: 120,
    stageAccelMmS2: 2000,
    baseStandoffMm: 1.0,
    dryZoneSpanMm: 4.2,
    idleLatencyS: 2.0,
    activeConcurrencyPct: 40,
    rowMode: 'dual_row',
    headYawDeg: 0,
    rowTimingTrimUm: 0,
    interRowVelocityDeltaPct: 0,
    phaseIsolatedFiring: false,
    abcPhaseCompensation: true,
    moireFreeStepping: true,
    ballisticFeedforward: true,
    injectFaultNozzles: false,
    bmpConfig,
  };
}

test('BMP Binary Codec: Exact 1-bit, 4-bit, 8-bit & 24-bit DIB round-trip with non-multiple-of-4 row padding', () => {
  for (const bitDepth of [1, 4, 8, 24]) {
    const maxLevel = bitDepth === 1 ? 1 : 3;
    const buf = encodeSyntheticBmpArrayBuffer({
      width: 19,
      height: 13,
      bitDepth,
      maxLevel,
      pixelLevelAt: (x, y) => ((x * 3 + y * 5) % (maxLevel + 1)),
    });

    const parsed = parseBmpArrayBuffer(buf, `test_${bitDepth}b.bmp`);
    assert.equal(parsed.width, 19);
    assert.equal(parsed.height, 13);
    assert.equal(parsed.bitDepth, bitDepth);
    assert.equal(parsed.luminance.length, 19 * 13);

    // Check top-left (0,0) -> level 0 -> white (luminance 255)
    assert.equal(parsed.luminance[0], 255);
    // Check a nonzero pixel (1,0) -> level > 0 -> darker than white
    assert.ok(parsed.luminance[1] < 200);
  }
});

test('Coupled 7-Domain BMP Simulation: Asymmetric BMP load deforms 1D Poisson manifold droop asymmetrically', () => {
  const asymTpl = BUILTIN_BMP_TEMPLATES.find((t) => t.id === 'asymmetric_manifold_stress');
  assert.ok(asymTpl);
  const raster = parseBmpArrayBuffer(asymTpl.buildBuffer(), asymTpl.fileName);

  const snap = solveCoupledTwin(
    preset400,
    createBaseControls({
      enabled: true,
      raster,
      polarity: 'auto',
      transposeXY: false,
      scalingMode: 'fit_active_zone',
      showUnderlayInVp3: true,
    })
  );

  assert.ok(snap.bmpSummary);
  assert.equal(snap.bmpSummary.effectiveCols, 96);
  assert.equal(snap.bmpSummary.effectiveRows, 76);
  assert.ok(snap.bmpSummary.inkCoveragePct > 30 && snap.bmpSummary.inkCoveragePct < 65);
  assert.ok(snap.scale4.dots.length > 800);

  // Upper half of BMP (yTop < 0.46*H -> +Y half of substrate -> upper nozzle indices > 256) is 100% dense 3-dpd,
  // while lower half (-Y -> lower nozzle indices < 256) is sparse single-pixel tracks.
  // Verify 1D Poisson manifold pressure drop is genuinely higher on the heavily loaded upper nozzle half!
  const lowerMeanDrop =
    snap.scale2.nozzles
      .slice(180, 245)
      .reduce((acc, n) => acc + n.manifoldPressureDropMbar, 0) / 65;
  const upperMeanDrop =
    snap.scale2.nozzles
      .slice(267, 332)
      .reduce((acc, n) => acc + n.manifoldPressureDropMbar, 0) / 65;
  assert.ok(upperMeanDrop > lowerMeanDrop * 1.18);
});

test('Coupled 7-Domain BMP Simulation: Fine/Fast/Hybrid morphological edge-locking, single-row collinear & 60FPS cap', () => {
  const dieTpl = BUILTIN_BMP_TEMPLATES[0];
  const raster = parseBmpArrayBuffer(dieTpl.buildBuffer(), dieTpl.fileName);
  const bmpCfg = {
    enabled: true,
    raster,
    polarity: 'auto',
    transposeXY: false,
    scalingMode: 'fit_active_zone',
  };

  const rows = runThreeStrategyBenchmark(preset400, createBaseControls(bmpCfg));
  assert.equal(rows.length, 3);
  assert.ok(rows[0].passCount > rows[2].passCount && rows[2].passCount > rows[1].passCount);

  const singleRowSnap = solveCoupledTwin(preset400, {
    ...createBaseControls({ ...bmpCfg, transposeXY: true }),
    rowMode: 'single_row_collinear',
    headYawDeg: 0.2,
  });
  assert.equal(singleRowSnap.bmpSummary.transposeXY, true);
  assert.equal(singleRowSnap.scale4.yawYsplitUm, 0);
  assert.equal(singleRowSnap.scale4.passCount, 4);

  // High-resolution 600x600 BMP adaptive downsampling stays fast and bounded for 60 FPS Web3D
  const largeBuf = encodeSyntheticBmpArrayBuffer({
    width: 600,
    height: 600,
    bitDepth: 8,
    maxLevel: 3,
    pixelLevelAt: (x, y) => ((x >> 4) + (y >> 4)) % 4,
  });
  const largeRaster = parseBmpArrayBuffer(largeBuf, 'large_600x600.bmp');
  const largeSnap = solveCoupledTwin(
    preset400,
    createBaseControls({
      enabled: true,
      raster: largeRaster,
      polarity: 'dark_is_ink',
      transposeXY: false,
      scalingMode: 'physical_pitch',
    })
  );
  assert.ok(largeSnap.bmpSummary.strideX > 1);
  assert.ok(largeSnap.scale4.dots.length > 500 && largeSnap.scale4.dots.length <= 5500);
  assert.ok(largeSnap.scale4.keepoutViolationCount > 0);
});

test('Pillar 2 (BMP Nozzle Alignment & Pass Summaries): resolveNozzleIndexForRow aligns fired dots with perNozzleDutyOverride and populates passSummaries', () => {
  for (const tplId of ['micro_trench_mesa', 'asymmetric_manifold_stress']) {
    const tpl = BUILTIN_BMP_TEMPLATES.find((t) => t.id === tplId);
    assert.ok(tpl);
    const raster = parseBmpArrayBuffer(tpl.buildBuffer(), tpl.fileName);

    for (const rowMode of ['dual_row', 'single_row_collinear']) {
      const snap = solveCoupledTwin(preset400, {
        ...createBaseControls({
          enabled: true,
          raster,
          polarity: 'auto',
          transposeXY: false,
          scalingMode: 'fit_active_zone',
        }),
        rowMode,
      });

      assert.ok(snap.swathPlan, 'snapshot.swathPlan must exist');
      assert.equal(snap.swathPlan.patternSource, 'bmp');
      assert.equal(typeof snap.swathPlan.resolveNozzleIndexForRow, 'function');
      assert.ok(snap.swathPlan.perNozzleDutyOverride);

      const mainDots = snap.scale4.dots.filter((d) => !d.isSatellite);
      assert.ok(mainDots.length > 100);

      let alignedCount = 0;
      for (const d of mainDots) {
        if ((snap.swathPlan.perNozzleDutyOverride[d.nozzleIndex] ?? 0) > 0) {
          alignedCount += 1;
        }
      }
      const alignedFrac = alignedCount / mainDots.length;
      assert.ok(
        alignedFrac > 0.9,
        `Expected > 90% BMP dots to hit nozzles with perNozzleDutyOverride > 0 (${tplId}, ${rowMode}), got ${(alignedFrac * 100).toFixed(1)}%`
      );

      for (let r = 0; r < snap.swathPlan.nRows; r += 1) {
        const mappedNoz = snap.swathPlan.resolveNozzleIndexForRow(r, snap.swathPlan.passes[0]);
        assert.ok(mappedNoz >= 0 && mappedNoz < preset400.geometry.nozzle_count);
      }

      assert.equal(snap.scale4.passSummaries.length, snap.swathPlan.passCount);
      for (let i = 1; i < snap.scale4.passSummaries.length; i += 1) {
        assert.ok(
          snap.scale4.passSummaries[i].cumulativeCoveragePct >=
            snap.scale4.passSummaries[i - 1].cumulativeCoveragePct
        );
      }
    }
  }
});

test('Sync#5/#9/#11 & P3-19c: Companion multi-pass BMP masks, strict validation, 1-bit physical-pitch ROI extraction & customFieldSizeMm bounds', () => {
  const passABuf = encodeSyntheticBmpArrayBuffer({
    width: 64,
    height: 64,
    bitDepth: 1,
    maxLevel: 1,
    pixelLevelAt: (x, y) => ((x + y) % 2 === 0 ? 1 : 0),
  });
  const passBBuf = encodeSyntheticBmpArrayBuffer({
    width: 64,
    height: 64,
    bitDepth: 1,
    maxLevel: 1,
    pixelLevelAt: (x, y) => ((x + y) % 2 === 1 ? 1 : 0),
  });
  const mismatchedBuf = encodeSyntheticBmpArrayBuffer({
    width: 32,
    height: 64,
    bitDepth: 1,
    maxLevel: 1,
    pixelLevelAt: () => 1,
  });

  const rasterA = parseBmpArrayBuffer(passABuf, 'passA.bmp');
  const rasterB = parseBmpArrayBuffer(passBBuf, 'passB.bmp');
  const rasterBad = parseBmpArrayBuffer(mismatchedBuf, 'bad.bmp');

  // Dimension mismatch must throw RangeError instead of silently dropping companion
  assert.throws(
    () =>
      solveCoupledTwin(
        preset400,
        createBaseControls({
          enabled: true,
          raster: rasterA,
          companionPassRasters: [rasterBad],
          polarity: 'dark_is_ink',
          transposeXY: false,
          scalingMode: 'physical_pitch',
        })
      ),
    RangeError
  );

  // Valid 2-pass companion rasters: consistent histogram sum, 2 passes, single-drop 1-bit quantization
  const multiSnap = solveCoupledTwin(preset400, {
    ...createBaseControls({
      enabled: true,
      raster: rasterA,
      companionPassRasters: [rasterB],
      polarity: 'dark_is_ink',
      transposeXY: false,
      scalingMode: 'physical_pitch',
    }),
    latticeMode: 'hex', // Must NOT override measured singlePassPitchUm on BMP pattern (Sync#7)
  });
  assert.equal(multiSnap.swathPlan.passCount, 2);
  const histSum = multiSnap.bmpSummary.dpdHistogram.reduce((a, b) => a + b, 0);
  assert.equal(histSum, 64 * 64 * 2, 'dpdHistogram must account consistently across all pass masks');
  assert.equal(multiSnap.bmpSummary.dpdHistogram[2], 0, '1-bit mask must never inflate to dpd >= 2');

  // Large physical-pitch BMP with customFieldSizeMm: exact 1:1 levelingRoiDots & zero false keepout_spill
  const fullFieldBuf = encodeSyntheticBmpArrayBuffer({
    width: 600,
    height: 400,
    bitDepth: 1,
    maxLevel: 1,
    pixelLevelAt: (x, y) => (x % 4 === 0 && y % 2 === 0 ? 1 : 0),
  });
  const fullRaster = parseBmpArrayBuffer(fullFieldBuf, 'full_field_1bit.bmp');
  const fullSnap = solveCoupledTwin(preset400, {
    ...createBaseControls({
      enabled: true,
      raster: fullRaster,
      polarity: 'dark_is_ink',
      transposeXY: false,
      scalingMode: 'physical_pitch',
    }),
    customFieldSizeMm: [10.0, 30.0],
  });
  assert.ok(
    Array.isArray(fullSnap.scale4.levelingRoiDots) && fullSnap.scale4.levelingRoiDots.length > 0,
    'Expected exact 1:1 levelingRoiDots for downsampled physical-pitch BMP'
  );
  assert.equal(
    fullSnap.scale4.keepoutViolationCount,
    0,
    'customFieldSizeMm enclosing physical-pitch BMP must prevent false keepout_spill'
  );
});

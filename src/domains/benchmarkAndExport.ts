import type {
  BppMode,
  CoupledTwinSnapshot,
  DpdLevel,
  JettingJob,
  JettingPassEvent,
  PrintheadPreset,
  StrategyBenchmarkRow,
  StrategyTag,
  TwinControlState,
} from '../contracts/index.ts';
import {
  clamp,
  GOLDEN_RATIO_CONJUGATE,
  resolveEncoderAndTdmTiming,
  resolvePaletteDpd,
} from './sharedPrimitives.ts';

/**
 * Runs the 3-Strategy Side-by-Side Quantitative Benchmark
 * (Fine Multi-Pass vs Fast Single-Pass vs Hybrid Edge-Lock).
 * Recommendation and verdicts are derived strictly from actual simulated physics outputs.
 */
export function runThreeStrategyBenchmarkWithSolver(
  solveTwin: (preset: PrintheadPreset, controls: TwinControlState) => CoupledTwinSnapshot,
  preset: PrintheadPreset,
  baseControls: TwinControlState
): StrategyBenchmarkRow[] {
  const configs: {
    strategy: StrategyTag;
    title: string;
    subtitle: string;
    bppMode: BppMode;
    dpd: DpdLevel;
    paletteLabel: string;
  }[] = [
    {
      strategy: 'fine_multipass',
      title: '精细多趟 · Fine Multi-Pass',
      subtitle: '全场锁定 1bpp (dpd=1) × 4 趟亚像素累加',
      bppMode: 1,
      dpd: 1,
      paletteLabel: '1bpp · {0, 1} dpd',
    },
    {
      strategy: 'fast_singlepass',
      title: '高速单趟 · Fast Single-Pass',
      subtitle: '高灰阶合滴 (dpd=3~4) 单趟无分区高速铺设',
      bppMode: 2,
      dpd: 4,
      paletteLabel: '2bpp · {0, 3, 4} dpd',
    },
    {
      strategy: 'hybrid_edge_lock',
      title: '分区锁边混合 · Hybrid Edge-Lock',
      subtitle: '深槽腹地 dpd=3 快填 + 台面/边缘保护带 dpd=1 锁边',
      bppMode: 2,
      dpd: 3,
      paletteLabel: '2bpp · {0, 1, 2, 3} dpd',
    },
  ];

  const { encoderGridStepUm, tdmWaveformMaxFreqKhz } = resolveEncoderAndTdmTiming(
    preset,
    baseControls
  );

  const preliminary = configs.map((cfg) => {
    const bppLimit =
      preset.limits.max_line_freq_khz_by_bpp[
        String(cfg.bppMode) as '1' | '2' | '4'
      ] ?? 18;
    const effectiveFreqCeiling = Math.min(
      bppLimit,
      tdmWaveformMaxFreqKhz ?? Infinity
    );
    const effectiveScanSpeed = Math.min(
      baseControls.scanSpeedMmS,
      effectiveFreqCeiling * encoderGridStepUm * 0.92
    );

    const snap = solveTwin(preset, {
      ...baseControls,
      strategy: cfg.strategy,
      bppMode: cfg.bppMode,
      dpd: cfg.dpd,
      scanSpeedMmS: effectiveScanSpeed,
    });

    const totalVolPl = snap.scale4.dots.reduce((acc, d) => acc + d.volumePl, 0);
    const satRatePct =
      snap.scale4.dots.length > 0
        ? (snap.scale4.satelliteArtifactCount / snap.scale4.dots.length) * 100
        : 0;
    const rawScore = clamp(
      100 -
        snap.scale4.keepoutOverhangUm * 1.5 -
        satRatePct * 0.65 -
        snap.scale2.peakVolumeDroopPct * 0.8 -
        snap.scale4.mesaCoverageCvPct * 1.0 -
        snap.scale4.fieldCycleTimeS * 8.0,
      10,
      99
    );

    return {
      strategy: cfg.strategy,
      title: cfg.title,
      subtitle: cfg.subtitle,
      bppMode: cfg.bppMode,
      paletteLabel: cfg.paletteLabel,
      passCount: snap.scale4.passCount,
      fieldCycleTimeS: snap.scale4.fieldCycleTimeS,
      totalDeliveredVolumeNl: totalVolPl * 1e-3,
      peakManifoldDroopPct: snap.scale2.peakVolumeDroopPct,
      satelliteCount: snap.scale4.satelliteArtifactCount,
      keepoutOverhangUm: snap.scale4.keepoutOverhangUm,
      landingRmsErrorUm: snap.scale4.landingRmsErrorUm,
      trenchUniformityCvPct: snap.scale4.trenchCoverageCvPct,
      mesaUniformityCvPct: snap.scale4.mesaCoverageCvPct,
      rawScore,
      overallScore: Math.round(rawScore),
    };
  });

  // Dynamically identify best-balanced strategy strictly from simulated physics metrics
  let bestIdx = 0;
  for (let i = 1; i < preliminary.length; i += 1) {
    const cand = preliminary[i];
    const best = preliminary[bestIdx];
    const betterScore = cand.rawScore > best.rawScore + 1e-6;
    const tiedScore = Math.abs(cand.rawScore - best.rawScore) <= 1e-6;
    const betterTieBreak =
      tiedScore &&
      (cand.keepoutOverhangUm < best.keepoutOverhangUm - 1e-6 ||
        (Math.abs(cand.keepoutOverhangUm - best.keepoutOverhangUm) <= 1e-6 &&
          (cand.mesaUniformityCvPct < best.mesaUniformityCvPct - 1e-6 ||
            cand.fieldCycleTimeS < best.fieldCycleTimeS)));
    if (betterScore || betterTieBreak) {
      bestIdx = i;
    }
  }

  const fastestCycleS = Math.min(...preliminary.map((r) => r.fieldCycleTimeS));

  return preliminary.map((row, idx) => {
    const isRecommended = idx === bestIdx;
    const cycleRatio = row.fieldCycleTimeS / Math.max(1e-3, fastestCycleS);
    const edgePhrase =
      row.keepoutOverhangUm <= 0.5
        ? '边缘保护带零越界'
        : `边缘越界 +${row.keepoutOverhangUm.toFixed(1)} µm`;
    const satPhrase =
      row.satelliteCount === 0
        ? '无卫星滴'
        : `卫星滴 ${row.satelliteCount} 颗`;
    const speedPhrase =
      cycleRatio <= 1.05
        ? `单场节拍最快 (${row.fieldCycleTimeS.toFixed(2)} s)`
        : `单场节拍 ${row.fieldCycleTimeS.toFixed(2)} s (${cycleRatio.toFixed(1)}× 最快方案)`;

    const verdict = `${speedPhrase}，${edgePhrase}，${satPhrase}，浅台 CV ${row.mesaUniformityCvPct.toFixed(1)}%，流道峰值掉量 -${row.peakManifoldDroopPct.toFixed(1)}%。`;

    return {
      strategy: row.strategy,
      title: row.title,
      subtitle: row.subtitle,
      bppMode: row.bppMode,
      paletteLabel: row.paletteLabel,
      passCount: row.passCount,
      fieldCycleTimeS: row.fieldCycleTimeS,
      totalDeliveredVolumeNl: row.totalDeliveredVolumeNl,
      peakManifoldDroopPct: row.peakManifoldDroopPct,
      satelliteCount: row.satelliteCount,
      keepoutOverhangUm: row.keepoutOverhangUm,
      landingRmsErrorUm: row.landingRmsErrorUm,
      trenchUniformityCvPct: row.trenchUniformityCvPct,
      mesaUniformityCvPct: row.mesaUniformityCvPct,
      overallScore: row.overallScore,
      isRecommended,
      verdict,
    };
  });
}

/**
 * Exports current realized multi-pass schedule conforming strictly to `schemas/jetting_job.schema.json`.
 */
export function buildJettingJobExport(snapshot: CoupledTwinSnapshot): JettingJob {
  const { preset, controls, scale2, scale4 } = snapshot;
  const palette = resolvePaletteDpd(controls.bppMode, preset.waveform.palette_dpd);

  const passesMap = new Map<number, JettingPassEvent>();
  for (let p = 0; p < scale4.passCount; p += 1) {
    const subShift = controls.moireFreeStepping
      ? Number(
          (((p * GOLDEN_RATIO_CONJUGATE) % 1) * scale2.imperialPitchUm).toFixed(3)
        )
      : Number(
          (
            Math.round((p * scale2.imperialPitchUm) / (scale4.passCount * 10)) * 10
          ).toFixed(3)
        );
    passesMap.set(p, {
      pass_index: p,
      direction: p % 2 === 0 ? '+X' : '-X',
      y_subpixel_shift_um: subShift,
      palette_dpd: palette,
      events: [],
    });
  }

  for (const d of scale4.dots) {
    if (d.isSatellite) continue;
    const passObj = passesMap.get(d.passIndex);
    if (!passObj) continue;
    const colTick = Math.max(0, Math.round(((d.nominalXMm + 5.0) / 10.0) * 140));
    const nozIdx = clamp(
      Math.round(((d.nominalYMm + 4.0) * 1000) / scale2.imperialPitchUm) +
        Math.floor(preset.geometry.nozzle_count * 0.4),
      0,
      preset.geometry.nozzle_count - 1
    );
    const levelCode = Math.max(
      1,
      palette.indexOf(d.dpd) > 0 ? palette.indexOf(d.dpd) : 1
    );
    passObj.events.push([colTick, nozIdx, levelCode]);
  }

  return {
    job_id: `openjettwin_${preset.preset_id}_${controls.strategy}`,
    preset_id: preset.preset_id,
    strategy_tag: controls.strategy,
    stage: {
      scan_speed_mm_s: controls.scanSpeedMmS,
      stage_accel_mm_s2: controls.stageAccelMmS2 ?? 2000,
      base_standoff_mm: controls.baseStandoffMm,
      wafer_bow_amplitude_um: controls.waferBowUm,
      dry_zone_span_mm: controls.dryZoneSpanMm,
      row_mode: controls.rowMode ?? 'dual_row',
      head_yaw_deg: controls.headYawDeg ?? 0,
      row_timing_trim_um: controls.rowTimingTrimUm ?? 0,
      inter_row_velocity_delta_pct: controls.interRowVelocityDeltaPct ?? 0,
      bidirectional: true,
      ballistic_feedforward: controls.ballisticFeedforward,
      moire_free_stepping: controls.moireFreeStepping,
      phase_isolated_firing: controls.phaseIsolatedFiring,
      abc_phase_compensation: controls.abcPhaseCompensation ?? true,
    },
    passes: Array.from(passesMap.values()),
  };
}

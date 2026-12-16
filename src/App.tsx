import React, { useEffect, useMemo, useState } from 'react';
import { BmpPatternModal } from './components/BmpPatternModal';
import { ComplianceModal } from './components/ComplianceModal';
import { ConfocalMetrologyModal } from './components/ConfocalMetrologyModal';
import { ControlDock } from './components/ControlDock';
import { BrandEmblem, HeaderBar } from './components/HeaderBar';
import { StrategyComparisonModal } from './components/StrategyComparisonModal';
import { Viewport1Acoustics } from './components/Viewport1Acoustics';
import { Viewport2Web3D } from './components/Viewport2Web3D';
import { Viewport3DotMatrix } from './components/Viewport3DotMatrix';
import { Viewport4Envelope } from './components/Viewport4Envelope';
import type {
  BmpSimulationConfig,
  JettingJob,
  PrintheadPreset,
  StrategyTag,
  TwinControlState,
} from './contracts';
import { solveCoupledTwin } from './domains';
import { BUILTIN_PRESETS, createControlsFromPreset } from './presets/builtinPresets';
import {
  computeSolarState,
  resolveThemeMode,
  type Language,
  type ResolvedTheme,
  type ThemeMode,
} from './utils/themeAndI18n';

export default function App(): React.ReactElement {
  const [presets, setPresets] = useState<PrintheadPreset[]>(BUILTIN_PRESETS);
  const [controls, setControls] = useState<TwinControlState>(() =>
    createControlsFromPreset(BUILTIN_PRESETS[0], 'hybrid_edge_lock')
  );

  const [lang, setLang] = useState<Language>('zh');
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('openjettwin-theme-mode');
      if (saved === 'light' || saved === 'dark' || saved === 'auto') return saved;
    } catch {}
    return 'auto';
  });
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() =>
    resolveThemeMode(themeMode)
  );

  const [bmpModalOpen, setBmpModalOpen] = useState(false);
  const [strategyModalOpen, setStrategyModalOpen] = useState(false);
  const [confocalModalOpen, setConfocalModalOpen] = useState(false);
  const [complianceModal, setComplianceModal] = useState<{
    open: boolean;
    tab: 'compliance' | 'io';
  }>({ open: false, tab: 'compliance' });

  useEffect(() => {
    const res = resolveThemeMode(themeMode);
    setResolvedTheme(res);
    document.documentElement.dataset.theme = res;
    document.documentElement.dataset.themeMode = themeMode;
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    const tc = document.getElementById('meta-theme-color');
    if (tc) tc.setAttribute('content', res === 'dark' ? '#11262e' : '#edf3f4');
    try {
      if (themeMode === 'auto') localStorage.removeItem('openjettwin-theme-mode');
      else localStorage.setItem('openjettwin-theme-mode', themeMode);
    } catch {}
  }, [lang, themeMode]);

  const solarInfo = useMemo(() => computeSolarState(), [themeMode]);
  const solarSummary =
    lang === 'zh'
      ? themeMode === 'auto'
        ? `自动昼夜 · 今日日出 ${solarInfo.sunriseStr} / 日落 ${solarInfo.sunsetStr}`
        : `手动固定：${resolvedTheme === 'dark' ? '夜间模式' : '日间模式'}（点击切换）`
      : themeMode === 'auto'
        ? `Auto Solar · Sunrise ${solarInfo.sunriseStr} / Sunset ${solarInfo.sunsetStr}`
        : `Pinned: ${resolvedTheme === 'dark' ? 'Night' : 'Day'} (Click to cycle)`;

  const handleCycleTheme = () => {
    const autoRes = solarInfo.isDaytime ? 'light' : 'dark';
    const opposite: ThemeMode = autoRes === 'light' ? 'dark' : 'light';
    setThemeMode((prev) =>
      prev === 'auto' ? opposite : prev === opposite ? autoRes : 'auto'
    );
  };

  const activePreset = useMemo(
    () => presets.find((p) => p.preset_id === controls.presetId) ?? presets[0],
    [controls.presetId, presets]
  );

  const snapshot = useMemo(
    () => solveCoupledTwin(activePreset, controls),
    [activePreset, controls]
  );

  const handleSelectPreset = (presetId: string) => {
    const found = presets.find((p) => p.preset_id === presetId);
    if (!found) return;
    setControls((prev) => ({
      ...createControlsFromPreset(found, prev.strategy),
      bmpConfig: prev.bmpConfig,
    }));
  };

  const handleApplyBmpConfig = (bmpConfig: BmpSimulationConfig | undefined) => {
    setControls((prev) => ({ ...prev, bmpConfig }));
  };

  const handleSelectStrategy = (strategy: StrategyTag) => {
    if (strategy === 'fine_multipass') {
      setControls((prev) => ({ ...prev, strategy, dpd: 1, bppMode: 1 }));
    } else if (strategy === 'fast_singlepass') {
      setControls((prev) => ({ ...prev, strategy, dpd: 4, bppMode: 2 }));
    } else if (strategy === 'hybrid_edge_lock') {
      setControls((prev) => ({
        ...prev,
        strategy,
        dpd: 3,
        bppMode: 2,
        phaseIsolatedFiring: true,
        moireFreeStepping: true,
        ballisticFeedforward: true,
      }));
    } else {
      setControls((prev) => ({ ...prev, strategy }));
    }
  };

  const handlePatchControls = (patch: Partial<TwinControlState>) => {
    setControls((prev) => ({ ...prev, ...patch }));
  };

  const handleResetPreset = () => {
    setControls(createControlsFromPreset(activePreset, 'hybrid_edge_lock'));
  };

  const handleImportPreset = (imported: PrintheadPreset) => {
    setPresets((prev) => [
      ...prev.filter((p) => p.preset_id !== imported.preset_id),
      imported,
    ]);
    setControls(createControlsFromPreset(imported, 'hybrid_edge_lock'));
  };

  const handleImportJob = (job: JettingJob) => {
    const targetPreset =
      presets.find((p) => p.preset_id === job.preset_id) ?? activePreset;
    const firstPassPalette = job.passes[0]?.palette_dpd ?? [0, 1, 2, 3];
    const maxDpd = Math.min(6, Math.max(1, ...firstPassPalette)) as 1 | 2 | 3 | 4 | 5 | 6;

    setControls((prev) => ({
      ...prev,
      presetId: targetPreset.preset_id,
      strategy: job.strategy_tag ?? 'custom',
      dpd: maxDpd,
      scanSpeedMmS: job.stage.scan_speed_mm_s,
      stageAccelMmS2:
        typeof job.stage.stage_accel_mm_s2 === 'number' && job.stage.stage_accel_mm_s2 > 0
          ? job.stage.stage_accel_mm_s2
          : prev.stageAccelMmS2,
      baseStandoffMm: job.stage.base_standoff_mm,
      waferBowUm: job.stage.wafer_bow_amplitude_um ?? prev.waferBowUm,
      dryZoneSpanMm:
        typeof job.stage.dry_zone_span_mm === 'number' && job.stage.dry_zone_span_mm >= 0
          ? job.stage.dry_zone_span_mm
          : prev.dryZoneSpanMm,
      rowMode:
        job.stage.row_mode === 'dual_row' || job.stage.row_mode === 'single_row_collinear'
          ? job.stage.row_mode
          : prev.rowMode,
      headYawDeg:
        typeof job.stage.head_yaw_deg === 'number'
          ? job.stage.head_yaw_deg
          : prev.headYawDeg,
      rowTimingTrimUm:
        typeof job.stage.row_timing_trim_um === 'number'
          ? job.stage.row_timing_trim_um
          : prev.rowTimingTrimUm,
      interRowVelocityDeltaPct:
        typeof job.stage.inter_row_velocity_delta_pct === 'number'
          ? job.stage.inter_row_velocity_delta_pct
          : prev.interRowVelocityDeltaPct,
      ballisticFeedforward: job.stage.ballistic_feedforward,
      moireFreeStepping: job.stage.moire_free_stepping,
      phaseIsolatedFiring: job.stage.phase_isolated_firing ?? prev.phaseIsolatedFiring,
      abcPhaseCompensation:
        job.stage.abc_phase_compensation ?? prev.abcPhaseCompensation,
    }));
  };

  return (
    <div className="min-h-screen flex flex-col">
      <HeaderBar
        presets={presets}
        activePresetId={activePreset.preset_id}
        activeStrategy={controls.strategy}
        bmpSummary={snapshot.bmpSummary}
        solveDurationMs={snapshot.solveDurationMs}
        isSpeedOverLimit={snapshot.envelope.is_speed_over_limit}
        hasSatellite={snapshot.scale1.hasSatellite}
        keepoutOverhangUm={snapshot.scale4.keepoutOverhangUm}
        lang={lang}
        themeMode={themeMode}
        resolvedTheme={resolvedTheme}
        solarSummary={solarSummary}
        onToggleLanguage={() => setLang((l) => (l === 'zh' ? 'en' : 'zh'))}
        onCycleTheme={handleCycleTheme}
        onSelectPreset={handleSelectPreset}
        onSelectStrategy={handleSelectStrategy}
        onOpenBmpModal={() => setBmpModalOpen(true)}
        onOpenStrategyPk={() => setStrategyModalOpen(true)}
        onOpenConfocalModal={() => setConfocalModalOpen(true)}
        onOpenComplianceAndIo={(tab) => setComplianceModal({ open: true, tab })}
      />

      <div className="flex-1 flex flex-col lg:flex-row">
        <ControlDock
          snapshot={snapshot}
          lang={lang}
          onChange={handlePatchControls}
          onResetPreset={handleResetPreset}
          onOpenConfocalModal={() => setConfocalModalOpen(true)}
        />

        <div className="flex-1 flex flex-col justify-between">
          <main className="flex-1 p-3 grid grid-cols-1 xl:grid-cols-2 gap-3 auto-rows-fr">
            <Viewport1Acoustics
              snapshot={snapshot}
              lang={lang}
              resolvedTheme={resolvedTheme}
            />
            <Viewport2Web3D
              snapshot={snapshot}
              lang={lang}
              resolvedTheme={resolvedTheme}
            />
            <Viewport3DotMatrix
              snapshot={snapshot}
              lang={lang}
              resolvedTheme={resolvedTheme}
              onPatchControls={handlePatchControls}
              onToggleAbcCompensation={() =>
                handlePatchControls({
                  abcPhaseCompensation: !(controls.abcPhaseCompensation ?? true),
                })
              }
              onOpenBmpModal={() => setBmpModalOpen(true)}
            />
            <Viewport4Envelope
              snapshot={snapshot}
              lang={lang}
              resolvedTheme={resolvedTheme}
              onSelectStrategy={handleSelectStrategy}
              onOpenStrategyPk={() => setStrategyModalOpen(true)}
            />
          </main>

          <footer
            className="border-t px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2"
            style={{
              borderColor: 'var(--line)',
              backgroundColor: 'var(--bg-alt)',
              color: 'var(--muted)',
            }}
          >
            <div className="inline-flex items-center gap-2">
              <BrandEmblem size={18} />
              <strong style={{ color: 'var(--ink)' }}>OpenJetTwin</strong>
              <span>·</span>
              <span>
                {lang === 'zh'
                  ? '保持好奇，尊重证据。'
                  : 'Stay curious. Follow the evidence.'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 text-[11.5px]">
              <a
                href="https://climbhilltmr.github.io/inkwave/"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:underline"
                style={{ color: 'var(--accent)' }}
              >
                InkWave (1D Waveform Workbench) ↗
              </a>
              <span>·</span>
              <a
                href="https://github.com/ClimbHillTmr/OpenJetTwin"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:underline"
              >
                OpenJetTwin Contributors (MIT) ↗
              </a>
            </div>
          </footer>
        </div>
      </div>

      <BmpPatternModal
        open={bmpModalOpen}
        snapshot={snapshot}
        lang={lang}
        resolvedTheme={resolvedTheme}
        onApplyBmpConfig={handleApplyBmpConfig}
        onClose={() => setBmpModalOpen(false)}
      />

      <StrategyComparisonModal
        open={strategyModalOpen}
        snapshot={snapshot}
        lang={lang}
        onSelectStrategy={handleSelectStrategy}
        onClose={() => setStrategyModalOpen(false)}
      />

      <ConfocalMetrologyModal
        open={confocalModalOpen}
        snapshot={snapshot}
        lang={lang}
        onPatchControls={handlePatchControls}
        onClose={() => setConfocalModalOpen(false)}
      />

      <ComplianceModal
        open={complianceModal.open}
        initialTab={complianceModal.tab}
        snapshot={snapshot}
        lang={lang}
        onImportPreset={handleImportPreset}
        onImportJob={handleImportJob}
        onClose={() => setComplianceModal((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
}

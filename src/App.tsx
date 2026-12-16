import React, { useEffect, useMemo, useState } from 'react';
import { ConfocalMetrologyModal } from './components/ConfocalMetrologyModal';
import {
  EngineeringDrawer,
  type DrawerSectionRequest,
} from './components/drawer/EngineeringDrawer';
import {
  BrandEmblem,
  HeaderBar,
  type ActiveStage,
} from './components/HeaderBar';
import { PipelineOverview } from './components/stages/PipelineOverview';
import {
  Stage1Jetting,
  type EngineeringDrawerSection,
} from './components/stages/Stage1Jetting';
import { Stage2Plan } from './components/stages/Stage2Plan';
import { Stage3Leveling } from './components/stages/Stage3Leveling';
import type {
  BmpSimulationConfig,
  JettingJob,
  PrintheadPreset,
  StrategyTag,
  TwinControlState,
} from './contracts/index.ts';
import { solveCoupledTwin } from './domains/index.ts';
import { BUILTIN_PRESETS, createControlsFromPreset } from './presets/builtinPresets';
import {
  computeSolarState,
  resolveThemeMode,
  type Language,
  type ResolvedTheme,
  type ThemeMode,
} from './utils/themeAndI18n';

function parseStageFromHash(hash: string): ActiveStage {
  const clean = hash.replace(/^#/, '');
  const params = new URLSearchParams(clean);
  const stage = params.get('stage');
  if (
    stage === 'jetting' ||
    stage === 'plan' ||
    stage === 'leveling' ||
    stage === 'overview'
  ) {
    return stage;
  }
  const pillar = params.get('pillar');
  if (pillar === '1') return 'jetting';
  if (pillar === '2') return 'plan';
  if (pillar === '3') return 'leveling';
  if (pillar === 'overview') return 'overview';
  return 'jetting';
}

export default function App(): React.ReactElement {
  const [presets, setPresets] = useState<PrintheadPreset[]>(BUILTIN_PRESETS);
  const [controls, setControls] = useState<TwinControlState>(() =>
    createControlsFromPreset(BUILTIN_PRESETS[0], 'hybrid_edge_lock')
  );

  const [activeStage, setActiveStage] = useState<ActiveStage>(() =>
    typeof window !== 'undefined' ? parseStageFromHash(window.location.hash) : 'jetting'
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

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerSectionRequest, setDrawerSectionRequest] =
    useState<DrawerSectionRequest | null>(null);
  const [confocalModalOpen, setConfocalModalOpen] = useState(false);

  // Sync URL hash routing (#stage=jetting|plan|leveling|overview)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const targetHash = `#stage=${activeStage}`;
    if (window.location.hash !== targetHash) {
      window.history.replaceState(null, '', targetHash);
    }
    const onHashChange = () => {
      setActiveStage(parseStageFromHash(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [activeStage]);

  const navigateStage = (next: ActiveStage) => {
    setActiveStage(next);
    if (typeof window !== 'undefined') {
      const nextHash = `#stage=${next}`;
      if (window.location.hash !== nextHash) {
        window.location.hash = nextHash;
      }
    }
  };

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
    setControls((prev) => ({ ...prev, bmpConfig, importedJob: undefined }));
  };

  const handleSelectStrategy = (strategy: StrategyTag) => {
    if (strategy === 'fine_multipass') {
      setControls((prev) => ({
        ...prev,
        strategy,
        dpd: 1,
        bppMode: 1,
        importedJob: undefined,
      }));
    } else if (strategy === 'fast_singlepass') {
      setControls((prev) => ({
        ...prev,
        strategy,
        dpd: 4,
        bppMode: 2,
        importedJob: undefined,
      }));
    } else if (strategy === 'hybrid_edge_lock') {
      setControls((prev) => ({
        ...prev,
        strategy,
        dpd: 3,
        bppMode: 2,
        phaseIsolatedFiring: true,
        moireFreeStepping: true,
        ballisticFeedforward: true,
        importedJob: undefined,
      }));
    } else {
      setControls((prev) => ({ ...prev, strategy, importedJob: undefined }));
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
      bmpConfig: undefined,
      importedJob: job,
    }));
  };

  const openDrawerAt = (section: EngineeringDrawerSection) => {
    setDrawerSectionRequest((prev) => ({
      section,
      seq: (prev?.seq ?? 0) + 1,
    }));
    setDrawerOpen(true);
  };

  // Subtle amber warning dot in HeaderBar ONLY when an auxiliary constraint triggers
  const rampWarn = !snapshot.stageWindow.isConstantVelocityCleared;
  const speedWarn = snapshot.envelope.is_speed_over_limit;
  const meniscusWarn = !snapshot.scale2.isMeniscusStable;
  const latencyWarn = snapshot.scale3.status !== 'safe';
  const alignmentWarn =
    snapshot.metrology.alignmentGrade === 'C_recalibration_needed' ||
    snapshot.metrology.alignmentGrade === 'D_critical_defect';
  const hasAuxiliaryWarning =
    rampWarn || speedWarn || meniscusWarn || latencyWarn || alignmentWarn;

  const zh = lang === 'zh';
  const isNight = resolvedTheme === 'dark';

  const warningList: string[] = [];
  if (rampWarn) warningList.push(zh ? '助跑侵入打印区' : 'Ramp intrusion');
  if (speedWarn) warningList.push(zh ? '超行频上限' : 'Freq limit exceeded');
  if (meniscusWarn) warningList.push(zh ? '弯月面负压越限' : 'Meniscus unstable');
  if (latencyWarn) warningList.push(zh ? '待机挥发告警' : 'Open-time warning');
  if (alignmentWarn) warningList.push(zh ? '多排对齐漂移' : 'Alignment drift');

  return (
    <div className="min-h-screen flex flex-col">
      <HeaderBar
        activeStage={activeStage}
        onSelectStage={navigateStage}
        presets={presets}
        activePresetId={activePreset.preset_id}
        onSelectPreset={handleSelectPreset}
        drawerOpen={drawerOpen}
        onToggleDrawer={() => setDrawerOpen((o) => !o)}
        hasAuxiliaryWarning={hasAuxiliaryWarning}
        auxiliaryWarningTitle={
          warningList.length > 0 ? warningList.join(' · ') : undefined
        }
        lang={lang}
        themeMode={themeMode}
        resolvedTheme={resolvedTheme}
        solarSummary={solarSummary}
        onToggleLanguage={() => setLang((l) => (l === 'zh' ? 'en' : 'zh'))}
        onCycleTheme={handleCycleTheme}
      />

      <div className="flex-1 flex flex-col justify-between min-h-0">
        {activeStage === 'jetting' && (
          <Stage1Jetting
            snapshot={snapshot}
            controls={controls}
            onChangeControls={handlePatchControls}
            onOpenDrawerSection={openDrawerAt}
            onNextStage={() => navigateStage('plan')}
            lang={lang}
            isNight={isNight}
          />
        )}

        {activeStage === 'plan' && (
          <Stage2Plan
            snapshot={snapshot}
            controls={controls}
            onChangeControls={handlePatchControls}
            onSelectStrategy={handleSelectStrategy}
            onLoadBmp={(cfg) => handleApplyBmpConfig(cfg)}
            onClearBmp={() => handleApplyBmpConfig(undefined)}
            onClearImportedJob={() =>
              handlePatchControls({ importedJob: undefined })
            }
            onNextStage={() => navigateStage('leveling')}
            lang={lang}
            isNight={isNight}
          />
        )}

        {activeStage === 'leveling' && (
          <Stage3Leveling
            snapshot={snapshot}
            controls={controls}
            onChangeControls={handlePatchControls}
            onOpenDrawerSection={openDrawerAt}
            onNextStage={() => navigateStage('overview')}
            lang={lang}
            isNight={isNight}
          />
        )}

        {activeStage === 'overview' && (
          <PipelineOverview
            snapshot={snapshot}
            lang={lang}
            isNight={isNight}
            onSelectStage={navigateStage}
          />
        )}

        <footer
          className="border-t px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2"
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
              {zh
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

      <EngineeringDrawer
        open={drawerOpen}
        sectionRequest={drawerSectionRequest}
        snapshot={snapshot}
        lang={lang}
        onChangeControls={handlePatchControls}
        onResetPreset={handleResetPreset}
        onOpenConfocalModal={() => setConfocalModalOpen(true)}
        onImportPreset={handleImportPreset}
        onImportJob={handleImportJob}
        onClose={() => setDrawerOpen(false)}
      />

      <ConfocalMetrologyModal
        open={confocalModalOpen}
        snapshot={snapshot}
        lang={lang}
        onPatchControls={handlePatchControls}
        onClose={() => setConfocalModalOpen(false)}
      />
    </div>
  );
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  FileJson,
  Microscope,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { BmpPatternModal } from './components/BmpPatternModal';
import { ComplianceModal } from './components/ComplianceModal';
import { ConfocalMetrologyModal } from './components/ConfocalMetrologyModal';
import {
  FluidicsManifoldPanel,
  MetrologyCalibratorPanel,
  PrintheadAcousticsPanel,
  StageKinematicsPanel,
  SubstrateModulePanel,
  TriggerPlannerPanel,
} from './components/dock';
import {
  BrandEmblem,
  HeaderBar,
  type ActiveStage,
} from './components/HeaderBar';
import {
  Stage1Jetting,
  type EngineeringDrawerSection,
} from './components/stages/Stage1Jetting';
import { Stage2Plan } from './components/stages/Stage2Plan';
import { Viewport2Web3D } from './components/Viewport2Web3D';
import { Viewport3DotMatrix } from './components/Viewport3DotMatrix';
import type {
  BmpSimulationConfig,
  JettingJob,
  PrintheadPreset,
  StrategyTag,
  TwinControlState,
} from './contracts/index.ts';
import { evaluateLevelingAtTime, solveCoupledTwin } from './domains/index.ts';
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
  const [drawerSection, setDrawerSection] =
    useState<EngineeringDrawerSection>('fluidics');
  const drawerBodyRef = useRef<HTMLDivElement | null>(null);

  const [bmpModalOpen, setBmpModalOpen] = useState(false);
  const [confocalModalOpen, setConfocalModalOpen] = useState(false);
  const [complianceModal, setComplianceModal] = useState<{
    open: boolean;
    tab: 'compliance' | 'io';
  }>({ open: false, tab: 'compliance' });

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

  // Close drawer on Escape
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  // Scroll drawer to requested section
  useEffect(() => {
    if (!drawerOpen || !drawerBodyRef.current) return;
    const el = drawerBodyRef.current.querySelector(
      `[data-drawer-section="${drawerSection}"]`
    );
    if (el && 'scrollIntoView' in el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [drawerOpen, drawerSection]);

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

  const overviewLevelingFrame = useMemo(() => {
    if (activeStage !== 'overview' && activeStage !== 'leveling') return null;
    return evaluateLevelingAtTime(snapshot.levelingField, 400);
  }, [activeStage, snapshot.levelingField]);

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
    setDrawerSection(section);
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
          <div className="flex-1 p-3 flex flex-col gap-3">
            <div className="ojt-card px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => navigateStage('plan')}
                  className="ojt-btn !px-2.5 !py-1"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>{zh ? '上一步：打印方案' : 'Back: Print Plan'}</span>
                </button>
                <div>
                  <div className="ojt-eyebrow">
                    {zh ? 'PILLAR 03 · 液滴落点·铺展·流平 (BRIDGE)' : 'PILLAR 03 · LANDING, SPREADING & LEVELING (BRIDGE)'}
                  </div>
                  <div className="text-xs font-medium mt-0.5" style={{ color: 'var(--ink)' }}>
                    {zh
                      ? `膜态 ${snapshot.levelingField.filmRegime} · β_max=${snapshot.impactSpreading.betaMax.toFixed(2)} · 干膜均厚 ${overviewLevelingFrame ? overviewLevelingFrame.meanDryThicknessNm.toFixed(1) : '0.0'} nm`
                      : `Regime: ${snapshot.levelingField.filmRegime} · β_max=${snapshot.impactSpreading.betaMax.toFixed(2)} · Mean Dry ${overviewLevelingFrame ? overviewLevelingFrame.meanDryThicknessNm.toFixed(1) : '0.0'} nm`}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openDrawerAt('substrate')}
                  className="ojt-btn !px-2.5 !py-1"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>{zh ? '基底/机台参数' : 'Substrate & Stage'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigateStage('overview')}
                  className="ojt-btn ojt-btn-primary !px-2.5 !py-1"
                >
                  <span>{zh ? '全链路总览 →' : 'Pipeline Overview →'}</span>
                </button>
              </div>
            </div>

            <div className="flex-1 grid grid-cols-1 xl:grid-cols-2 gap-3 auto-rows-fr">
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
              <Viewport2Web3D
                snapshot={snapshot}
                lang={lang}
                resolvedTheme={resolvedTheme}
              />
            </div>
          </div>
        )}

        {activeStage === 'overview' && (
          <main className="flex-1 p-4 flex flex-col gap-4 max-w-7xl w-full mx-auto">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="ojt-eyebrow">
                  {zh ? '因果三支柱全链路总览' : 'THREE-PILLAR CAUSAL PIPELINE OVERVIEW'}
                </div>
                <h2 className="ojt-serif-title text-lg mt-0.5" style={{ color: 'var(--ink)' }}>
                  {zh
                    ? '① 出墨 → ② 打印方案 → ③ 落点·铺展·流平'
                    : '1 Jetting → 2 Print Plan → 3 Landing, Spreading & Leveling'}
                </h2>
              </div>
              <span className="font-mono text-xs ojt-pill-accent px-2.5 py-1">
                {snapshot.solveDurationMs.toFixed(2)} ms · 4-Scale ROM
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 flex-1 items-stretch">
              {/* Pillar 1 Summary Card */}
              <section className="ojt-card p-4 flex flex-col justify-between gap-3">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="ojt-pill-accent px-2 py-0.5 font-mono text-[11px] font-bold">
                      01 · {zh ? '出墨' : 'JETTING'}
                    </span>
                    <span className="font-mono text-xs" style={{ color: 'var(--sage)' }}>
                      Z = {snapshot.scale1.zNumber.toFixed(2)}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>
                    {zh ? '声腔波形与微滴成型' : 'Acoustics & Drop Formation'}
                  </h3>
                  <div className="grid grid-cols-2 gap-2 font-mono text-xs ojt-tabular">
                    <div className="ojt-subcard p-2">
                      <span className="text-[10px] block font-sans" style={{ color: 'var(--muted)' }}>
                        {zh ? '合滴体积' : 'Drop Vol'}
                      </span>
                      <strong>{snapshot.scale1.idealCoalescedVolumePl.toFixed(2)} pL</strong>
                    </div>
                    <div className="ojt-subcard p-2">
                      <span className="text-[10px] block font-sans" style={{ color: 'var(--muted)' }}>
                        {zh ? '喷射速度' : 'Jet Vel'}
                      </span>
                      <strong>{snapshot.scale1.initialVelocityMS.toFixed(2)} m/s</strong>
                    </div>
                    <div className="ojt-subcard p-2">
                      <span className="text-[10px] block font-sans" style={{ color: 'var(--muted)' }}>
                        We / Re
                      </span>
                      <strong>
                        {snapshot.scale1.weber.toFixed(1)} / {snapshot.scale1.reynolds.toFixed(0)}
                      </strong>
                    </div>
                    <div className="ojt-subcard p-2">
                      <span className="text-[10px] block font-sans" style={{ color: 'var(--muted)' }}>
                        {zh ? '热耦合黏度' : 'μ_eff'}
                      </span>
                      <strong>{snapshot.scale1.effectiveViscosityMpaS.toFixed(2)} mPa·s</strong>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigateStage('jetting')}
                  className="ojt-btn ojt-btn-primary w-full justify-between px-3 py-2"
                >
                  <span>{zh ? '深入出墨阶段' : 'Open Jetting Studio'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </section>

              {/* Pillar 2 Summary Card */}
              <section className="ojt-card p-4 flex flex-col justify-between gap-3">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="ojt-pill-accent px-2 py-0.5 font-mono text-[11px] font-bold">
                      02 · {zh ? '打印方案' : 'PRINT PLAN'}
                    </span>
                    <span className="font-mono text-xs" style={{ color: 'var(--accent)' }}>
                      {snapshot.swathPlan.passCount} {zh ? '趟' : 'Passes'}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>
                    {zh ? '版图编译与多趟排程' : 'Pattern & Swath Compilation'}
                  </h3>
                  <div className="grid grid-cols-2 gap-2 font-mono text-xs ojt-tabular">
                    <div className="ojt-subcard p-2">
                      <span className="text-[10px] block font-sans" style={{ color: 'var(--muted)' }}>
                        {zh ? '图案源' : 'Source'}
                      </span>
                      <strong>{snapshot.swathPlan.patternSource}</strong>
                    </div>
                    <div className="ojt-subcard p-2">
                      <span className="text-[10px] block font-sans" style={{ color: 'var(--muted)' }}>
                        {zh ? '单场耗时' : 'Cycle Time'}
                      </span>
                      <strong>{snapshot.scale4.fieldCycleTimeS.toFixed(2)} s</strong>
                    </div>
                    <div className="ojt-subcard p-2">
                      <span className="text-[10px] block font-sans" style={{ color: 'var(--muted)' }}>
                        {zh ? '着陆点数' : 'Total Drops'}
                      </span>
                      <strong>{snapshot.scale4.dots.length}</strong>
                    </div>
                    <div className="ojt-subcard p-2">
                      <span className="text-[10px] block font-sans" style={{ color: 'var(--muted)' }}>
                        {zh ? '边缘越界' : 'Edge Spill'}
                      </span>
                      <strong>{snapshot.scale4.keepoutOverhangUm.toFixed(1)} µm</strong>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigateStage('plan')}
                  className="ojt-btn ojt-btn-primary w-full justify-between px-3 py-2"
                >
                  <span>{zh ? '深入打印方案' : 'Open Print Plan'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </section>

              {/* Pillar 3 Summary Card */}
              <section className="ojt-card p-4 flex flex-col justify-between gap-3">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="ojt-pill-sage px-2 py-0.5 font-mono text-[11px] font-bold">
                      03 · {zh ? '落点·铺展·流平' : 'LEVELING'}
                    </span>
                    <span className="font-mono text-xs" style={{ color: 'var(--sage)' }}>
                      θ_c = {snapshot.substrate.contactAngleDeg.toFixed(1)}°
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>
                    {zh ? '气动着陆与薄膜毛细流平' : 'Landing, Spreading & Leveling'}
                  </h3>
                  <div className="grid grid-cols-2 gap-2 font-mono text-xs ojt-tabular">
                    <div className="ojt-subcard p-2">
                      <span className="text-[10px] block font-sans" style={{ color: 'var(--muted)' }}>
                        {zh ? '着陆 RMS' : 'Landing RMS'}
                      </span>
                      <strong>{snapshot.scale4.landingRmsErrorUm.toFixed(1)} µm</strong>
                    </div>
                    <div className="ojt-subcard p-2">
                      <span className="text-[10px] block font-sans" style={{ color: 'var(--muted)' }}>
                        {zh ? '最大铺展 β_max' : 'Spread β_max'}
                      </span>
                      <strong>{snapshot.impactSpreading.betaMax.toFixed(2)}×</strong>
                    </div>
                    <div className="ojt-subcard p-2">
                      <span className="text-[10px] block font-sans" style={{ color: 'var(--muted)' }}>
                        {zh ? '并合连通率' : 'Coalescence'}
                      </span>
                      <strong>{snapshot.levelingField.coalescenceConnectivityPct.toFixed(0)}%</strong>
                    </div>
                    <div className="ojt-subcard p-2">
                      <span className="text-[10px] block font-sans" style={{ color: 'var(--muted)' }}>
                        {zh ? '干膜均厚 (0.4s)' : 'Mean Dry (0.4s)'}
                      </span>
                      <strong>
                        {overviewLevelingFrame ? overviewLevelingFrame.meanDryThicknessNm.toFixed(0) : '0'} nm
                      </strong>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigateStage('leveling')}
                  className="ojt-btn ojt-btn-primary w-full justify-between px-3 py-2"
                >
                  <span>{zh ? '深入落点与流平' : 'Open Leveling View'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </section>
            </div>
          </main>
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

      {/* Slide-Over Auxiliary Engineering Drawer Bridge (420px, closed by default) */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 flex justify-end">
          <div
            className="fixed inset-0 backdrop-blur-[1px]"
            style={{ backgroundColor: 'var(--backdrop-bg)' }}
            onClick={() => setDrawerOpen(false)}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={zh ? '工程辅控抽屉' : 'Engineering Drawer'}
            className="relative z-10 w-full max-w-[420px] h-full border-l flex flex-col shadow-2xl"
            style={{
              backgroundColor: 'var(--bg-alt)',
              borderColor: 'var(--line-strong)',
              color: 'var(--ink)',
            }}
          >
            <div
              className="border-b px-4 py-3 flex items-center justify-between gap-2"
              style={{
                backgroundColor: 'var(--header-bg)',
                borderColor: 'var(--line)',
              }}
            >
              <div>
                <div className="ojt-eyebrow">
                  {zh ? '辅助工程参数、标定与合规抽屉' : 'AUXILIARY ENGINEERING & CALIBRATION'}
                </div>
                <div className="text-xs font-semibold mt-0.5" style={{ color: 'var(--ink)' }}>
                  {zh ? '机台运动学 · 负压水力 · 多排对齐 · Schema' : 'Stage · Fluidics · Alignment · Schema'}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleResetPreset}
                  className="ojt-btn !px-2 !py-1 !text-[11px]"
                  title={zh ? '恢复预设标称参数' : 'Reset preset defaults'}
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>{zh ? '复位' : 'Reset'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="ojt-btn !p-1.5"
                  aria-label="Close drawer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div
              ref={drawerBodyRef}
              className="ojt-scroll flex-1 overflow-y-auto p-3 space-y-3 text-xs"
            >
              <div data-drawer-section="fluidics">
                <FluidicsManifoldPanel
                  snapshot={snapshot}
                  lang={lang}
                  onChange={handlePatchControls}
                />
              </div>
              <div data-drawer-section="stage">
                <StageKinematicsPanel
                  snapshot={snapshot}
                  lang={lang}
                  onChange={handlePatchControls}
                />
              </div>
              <div data-drawer-section="substrate">
                <SubstrateModulePanel
                  snapshot={snapshot}
                  lang={lang}
                  onChange={handlePatchControls}
                />
              </div>
              <div data-drawer-section="alignment">
                <TriggerPlannerPanel
                  snapshot={snapshot}
                  lang={lang}
                  onChange={handlePatchControls}
                />
              </div>
              <div data-drawer-section="metrology">
                <MetrologyCalibratorPanel
                  snapshot={snapshot}
                  lang={lang}
                  onChange={handlePatchControls}
                  onOpenConfocalModal={() => setConfocalModalOpen(true)}
                />
              </div>
              <div data-drawer-section="acoustics">
                <PrintheadAcousticsPanel
                  snapshot={snapshot}
                  lang={lang}
                  onChange={handlePatchControls}
                />
              </div>

              <section
                data-drawer-section="compliance"
                className="ojt-card p-3 space-y-2"
              >
                <div className="font-semibold" style={{ color: 'var(--ink)' }}>
                  {zh ? '06 / 开源合规与 Schema JSON 导入导出' : '06 / Clean-Room & Schema I/O'}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfocalModalOpen(true)}
                    className="ojt-btn !px-2 !py-1.5 !text-[11px]"
                  >
                    <Microscope className="h-3.5 w-3.5" style={{ color: 'var(--sage)' }} />
                    <span>{zh ? '共聚焦' : 'Confocal'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setComplianceModal({ open: true, tab: 'compliance' })}
                    className="ojt-btn !px-2 !py-1.5 !text-[11px]"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" style={{ color: 'var(--sage)' }} />
                    <span>MIT</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setComplianceModal({ open: true, tab: 'io' })}
                    className="ojt-btn !px-2 !py-1.5 !text-[11px]"
                  >
                    <FileJson className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                    <span>JSON I/O</span>
                  </button>
                </div>
              </section>
            </div>
          </aside>
        </div>
      )}

      <BmpPatternModal
        open={bmpModalOpen}
        snapshot={snapshot}
        lang={lang}
        resolvedTheme={resolvedTheme}
        onApplyBmpConfig={handleApplyBmpConfig}
        onClose={() => setBmpModalOpen(false)}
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

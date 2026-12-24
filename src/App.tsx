import React, { useEffect, useMemo, useState } from 'react';
import { ConfocalMetrologyModal } from './components/ConfocalMetrologyModal';
import {
  EngineeringDrawer,
  type DrawerSectionRequest,
} from './components/drawer/EngineeringDrawer';
import {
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
import { UpstreamContextBar } from './components/stages/UpstreamContextBar';
import type {
  BmpSimulationConfig,
  JettingJob,
  PrintheadPreset,
  TwinControlState,
} from './contracts/index.ts';
import { solveCoupledTwin } from './domains/index.ts';
import { BUILTIN_PRESETS, createControlsFromPreset } from './presets/builtinPresets';
import {
  decodeRecipePatchFromHash,
  encodeRecipeToHash,
} from './utils/recipeUrlCodec';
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
  const [controls, setControls] = useState<TwinControlState>(() => {
    const patch =
      typeof window !== 'undefined'
        ? decodeRecipePatchFromHash(window.location.hash)
        : null;
    const matchedPreset =
      (patch?.presetId
        ? BUILTIN_PRESETS.find((p) => p.preset_id === patch.presetId)
        : undefined) ?? BUILTIN_PRESETS[0];
    const base = createControlsFromPreset(
      matchedPreset,
      patch?.strategy ?? 'hybrid_edge_lock'
    );
    return patch ? { ...base, ...patch } : base;
  });

  const [activeStage, setActiveStage] = useState<ActiveStage>(() =>
    typeof window !== 'undefined' ? parseStageFromHash(window.location.hash) : 'jetting'
  );

  const [lang, setLang] = useState<Language>('zh');
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    try {
      if (typeof window !== 'undefined') {
        const urlTheme = new URLSearchParams(window.location.search).get('theme');
        if (urlTheme === 'light' || urlTheme === 'dark' || urlTheme === 'auto') {
          return urlTheme;
        }
      }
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
  const [recipeCopied, setRecipeCopied] = useState(false);

  // Sync URL hash routing (#stage=jetting|plan|leveling|overview) while preserving &r= recipe links
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const currentHash = window.location.hash;
    if (!currentHash || parseStageFromHash(currentHash) !== activeStage) {
      window.history.replaceState(null, '', `#stage=${activeStage}`);
    }
    const onHashChange = () => {
      const nextStage = parseStageFromHash(window.location.hash);
      setActiveStage(nextStage);
      const patch = decodeRecipePatchFromHash(window.location.hash);
      if (patch) {
        setControls((prev) => ({ ...prev, ...patch }));
      }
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
    if (tc) tc.setAttribute('content', res === 'dark' ? '#0b0d11' : '#ffffff');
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

  const handleCopyRecipeLink = () => {
    if (typeof window === 'undefined') return;
    const hash = encodeRecipeToHash(activeStage, controls);
    window.history.replaceState(null, '', hash);
    const fullUrl = window.location.href;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      void navigator.clipboard.writeText(fullUrl).catch(() => {});
    }
    setRecipeCopied(true);
    window.setTimeout(() => setRecipeCopied(false), 2000);
  };

  const warningList: string[] = [];
  if (rampWarn) warningList.push(zh ? '助跑侵入打印区' : 'Ramp intrusion');
  if (speedWarn) warningList.push(zh ? '超行频上限' : 'Freq limit exceeded');
  if (meniscusWarn) warningList.push(zh ? '弯月面负压越限' : 'Meniscus unstable');
  if (latencyWarn) warningList.push(zh ? '待机挥发告警' : 'Open-time warning');
  if (alignmentWarn) warningList.push(zh ? '多排对齐漂移' : 'Alignment drift');

  return (
    <div
      className="h-screen overflow-hidden flex flex-col"
      style={{ height: '100dvh' }}
    >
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
        onCopyRecipeLink={handleCopyRecipeLink}
        recipeCopied={recipeCopied}
      />

      <UpstreamContextBar
        snapshot={snapshot}
        activeStage={activeStage}
        onSelectStage={navigateStage}
        lang={lang}
      />

      <main className="flex-1 min-h-0 overflow-hidden px-2.5 py-2 flex flex-col">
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
      </main>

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

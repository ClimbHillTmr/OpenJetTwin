import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CircleDot,
  Crosshair,
  Pause,
  Play,
} from 'lucide-react';
import type {
  CoupledTwinSnapshot,
  LevelingFrameResult,
  LevelingSpectralField,
  SubstratePresetId,
  TwinControlState,
} from '../../contracts/index.ts';
import {
  evaluateLevelingAtTime,
  extractCrossSection,
  getSubstratePresetById,
} from '../../domains/index.ts';
import {
  getCanvasPalette,
  type Language,
  type ResolvedTheme,
} from '../../utils/themeAndI18n.ts';
import { ErrorBoundary } from '../ErrorBoundary';
import { Viewport2Web3D } from '../Viewport2Web3D';
import { Viewport3DotMatrix } from '../Viewport3DotMatrix';
import {
  clampCanvasPointToCell,
  clampSliceIndex,
  mapCanvasPointToCell,
  renderCrossSectionProfileCanvas,
  renderFilmHeightMapCanvas,
  type FilmHoverCell,
  type RoiDropletOverlayItem,
} from '../viewports/filmHeightCanvasRenderer';
import {
  createMicroFilmSceneHandles,
  disposeMicroFilmSceneHandles,
  setMicroFilmCameraPreset,
  updateMicroFilmGeometry,
  updateMicroFilmTheme,
  type MicroFilmCameraPreset,
  type MicroFilmSceneHandles,
} from '../viewports/web3dMicroFilmFactory';
import type { EngineeringDrawerSection } from './Stage1Jetting';
import { Stage3ControlRail } from './Stage3ControlRail';
import { Stage3KpiGrid, type PinnedLevelingBaseline } from './Stage3KpiGrid';
import {
  LEVELING_LOG_SLIDER_MAX,
  LEVELING_MAX_MS,
  computeAnisotropicCoalescenceDiagnostic,
  computeInitialDisplayTimeMs,
  formatLevelingTimeLabel,
  formatOrchardTauCompact,
  logSliderPosToTMs,
  tMsToLogSliderPos,
} from './stage3TimelineHelpers';

export type Stage3WorkspaceMode = 'coupled_workbench' | 'landing_loupe' | 'macro_wafer';

export interface Stage3LevelingProps {
  snapshot: CoupledTwinSnapshot;
  controls: TwinControlState;
  onChangeControls: (patch: Partial<TwinControlState>) => void;
  onOpenDrawerSection: (sectionId: EngineeringDrawerSection) => void;
  onNextStage: () => void;
  lang: Language;
  isNight: boolean;
}

/**
 * Ensures toggling between X-cross and Y-bridge slices snaps onto a wet droplet spine
 * near `preferredIdx` rather than landing inside an empty dry trench at center X=0.
 */
function findNearestWetSliceIndex(
  field: LevelingSpectralField,
  axis: 'x' | 'y',
  preferredIdx: number
): number {
  const n = Math.max(1, field.gridN);
  const start = clampSliceIndex(preferredIdx, n);
  if (field.filmRegime === 'empty' || field.h0Nm.length !== n * n) return start;

  const scoreLine = (idx: number): number => {
    let wetSum = 0;
    if (axis === 'x') {
      const off = idx * n;
      for (let c = 0; c < n; c += 1) wetSum += field.h0Nm[off + c];
    } else {
      for (let r = 0; r < n; r += 1) wetSum += field.h0Nm[r * n + idx];
    }
    return wetSum;
  };

  if (scoreLine(start) > 50 * n) return start;

  let bestIdx = start;
  let bestScore = scoreLine(start);
  for (let radius = 1; radius <= 18; radius += 1) {
    for (const sign of [-1, 1]) {
      const cand = start + sign * radius;
      if (cand < 0 || cand >= n) continue;
      const s = scoreLine(cand);
      if (s > bestScore * 1.15 && s > 20 * n) {
        bestScore = s;
        bestIdx = cand;
      }
    }
    if (bestScore > 250 * n) break;
  }
  return bestIdx;
}

export const Stage3Leveling: React.FC<Stage3LevelingProps> = ({
  snapshot,
  controls,
  onChangeControls,
  onOpenDrawerSection,
  onNextStage,
  lang,
  isNight,
}) => {
  const { substrate, swathPlan, scale4, impactSpreading, levelingField, bmpSummary } = snapshot;

  const [workspaceMode, setWorkspaceMode] = useState<Stage3WorkspaceMode>('coupled_workbench');
  const [microCam, setMicroCam] = useState<MicroFilmCameraPreset>('iso');
  const [showDropletOverlay, setShowDropletOverlay] = useState<boolean>(true);

  const [tMs, setTMs] = useState<number>(() =>
    computeInitialDisplayTimeMs(
      levelingField.characteristicLevelingTimeMs,
      levelingField.filmRegime
    )
  );
  const [playing, setPlaying] = useState<boolean>(false);
  const [dryCured, setDryCured] = useState<boolean>(false);
  const [coffeeRingEnabled, setCoffeeRingEnabled] = useState<boolean>(false);
  const [baseline, setBaseline] = useState<PinnedLevelingBaseline | null>(null);

  const [sliceAxis, setSliceAxis] = useState<'x' | 'y'>('x');
  const [sliceIndex, setSliceIndex] = useState<number>(64);
  const [hoverCell, setHoverCell] = useState<FilmHoverCell | null>(null);
  const [snapToast, setSnapToast] = useState<string | null>(null);
  const snapToastTimerRef = useRef<number | null>(null);

  const mapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const profileCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const microContainerRef = useRef<HTMLDivElement | null>(null);
  const microHandlesRef = useRef<MicroFilmSceneHandles | null>(null);
  const draggingCrosshairRef = useRef<boolean>(false);
  const prevTauRef = useRef<number>(levelingField.characteristicLevelingTimeMs);

  const zh = lang === 'zh';
  const resolvedTheme: ResolvedTheme = isNight ? 'dark' : 'light';

  const canCoffeeRing = substrate.nonVolatileSolidsRatio < 0.98;
  const effectiveCoffeeRing = canCoffeeRing && coffeeRingEnabled;
  const canInterPassPinning =
    swathPlan.passCount > 1 && substrate.nonVolatileSolidsRatio < 0.9999;
  const interPassPinningEnabled = controls.interPassPinningEnabled !== false;

  // Keep observation timestamp aligned to active capillary timescale when tau shifts by > 6x
  useEffect(() => {
    const nextTau = levelingField.characteristicLevelingTimeMs;
    const prevTau = prevTauRef.current;
    prevTauRef.current = nextTau;
    if (dryCured || playing) return;
    if (
      nextTau > 0 &&
      (prevTau <= 0 || nextTau / Math.max(1e-6, prevTau) > 6 || prevTau / nextTau > 6)
    ) {
      const autoT = computeInitialDisplayTimeMs(nextTau, levelingField.filmRegime);
      setTMs(autoT);
    }
  }, [dryCured, levelingField.characteristicLevelingTimeMs, levelingField.filmRegime, playing]);

  const roiDroplets: readonly RoiDropletOverlayItem[] = useMemo(() => {
    const halfPatchUm = levelingField.patchSizeMm * 500;
    const activeConcurrencyRatio = Math.max(0, Math.min(1, controls.activeConcurrencyPct / 100));
    const out: RoiDropletOverlayItem[] = [];
    for (let i = 0; i < scale4.dots.length; i += 1) {
      const d = scale4.dots[i];
      if (!(d.volumePl > 1e-5)) continue;
      const rWetUm =
        d.footprintRadiusUm > 0.1
          ? d.footprintRadiusUm
          : substrate.evaluateDropletWetting(d.volumePl, { activeConcurrencyRatio })
              .wetFootprintRadiusUm;
      const xUm = d.xMm * 1000;
      const yUm = d.yMm * 1000;
      if (
        xUm + rWetUm < -halfPatchUm ||
        xUm - rWetUm > halfPatchUm ||
        yUm + rWetUm < -halfPatchUm ||
        yUm - rWetUm > halfPatchUm
      ) {
        continue;
      }
      out.push({
        xUm,
        yUm,
        rWetUm,
        passIndex: d.passIndex,
        isSatellite: d.isSatellite,
      });
    }
    return out;
  }, [controls.activeConcurrencyPct, levelingField.patchSizeMm, scale4.dots, substrate]);

  const fieldRef = useRef(levelingField);
  fieldRef.current = levelingField;
  const roiDropletsRef = useRef(roiDroplets);
  roiDropletsRef.current = roiDroplets;
  const showOverlayRef = useRef(showDropletOverlay);
  showOverlayRef.current = showDropletOverlay;
  const tMsRef = useRef(tMs);
  const logPosRef = useRef(tMsToLogSliderPos(tMs));
  const dryCuredRef = useRef(dryCured);
  dryCuredRef.current = dryCured;
  const coffeeRingRef = useRef(effectiveCoffeeRing);
  coffeeRingRef.current = effectiveCoffeeRing;
  const baselineRef = useRef(baseline);
  baselineRef.current = baseline;
  const sliceAxisRef = useRef(sliceAxis);
  sliceAxisRef.current = sliceAxis;
  const sliceIndexRef = useRef(sliceIndex);
  sliceIndexRef.current = sliceIndex;
  const hoverCellRef = useRef(hoverCell);
  hoverCellRef.current = hoverCell;
  const workspaceModeRef = useRef(workspaceMode);
  workspaceModeRef.current = workspaceMode;
  const themeRef = useRef(resolvedTheme);
  themeRef.current = resolvedTheme;
  const zhRef = useRef(zh);
  zhRef.current = zh;

  const frame: LevelingFrameResult = useMemo(
    () =>
      evaluateLevelingAtTime(levelingField, tMs, {
        coffeeRingEnabled: effectiveCoffeeRing,
        dryCured,
      }),
    [dryCured, effectiveCoffeeRing, levelingField, tMs]
  );

  const profile = useMemo(
    () => extractCrossSection(levelingField, frame, sliceAxis, sliceIndex),
    [frame, levelingField, sliceAxis, sliceIndex]
  );

  const draw2DLensCanvases = (
    targetFrame: LevelingFrameResult,
    cachedProfile?: ReturnType<typeof extractCrossSection>
  ) => {
    const pal = getCanvasPalette(themeRef.current);
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

    const mapCanvas = mapCanvasRef.current;
    if (mapCanvas) {
      const rect = mapCanvas.getBoundingClientRect();
      const w = Math.max(240, rect.width);
      const h = Math.max(200, rect.height);
      const targetW = Math.round(w * dpr);
      const targetH = Math.round(h * dpr);
      if (mapCanvas.width !== targetW || mapCanvas.height !== targetH) {
        mapCanvas.width = targetW;
        mapCanvas.height = targetH;
      }
      const ctx = mapCanvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderFilmHeightMapCanvas(
          ctx,
          w,
          h,
          fieldRef.current,
          targetFrame,
          sliceAxisRef.current,
          sliceIndexRef.current,
          hoverCellRef.current,
          pal,
          {
            zh: zhRef.current,
            showDropletOverlay: showOverlayRef.current,
            roiDroplets: roiDropletsRef.current,
          }
        );
        ctx.restore();
      }
    }

    const profCanvas = profileCanvasRef.current;
    if (profCanvas) {
      const rect = profCanvas.getBoundingClientRect();
      const w = Math.max(240, rect.width);
      const h = Math.max(120, rect.height);
      const targetW = Math.round(w * dpr);
      const targetH = Math.round(h * dpr);
      if (profCanvas.width !== targetW || profCanvas.height !== targetH) {
        profCanvas.width = targetW;
        profCanvas.height = targetH;
      }
      const ctx = profCanvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const prof =
          cachedProfile ??
          extractCrossSection(
            fieldRef.current,
            targetFrame,
            sliceAxisRef.current,
            sliceIndexRef.current
          );
        renderCrossSectionProfileCanvas(ctx, w, h, prof, targetFrame, pal, {
          zh: zhRef.current,
          baselineProfileNm: baselineRef.current?.profileValuesNm,
        });
        ctx.restore();
      }
    }
  };

  useEffect(() => {
    if (workspaceMode !== 'coupled_workbench') return;
    const redrawCurrent = () => {
      const latestFrame = evaluateLevelingAtTime(fieldRef.current, tMsRef.current, {
        coffeeRingEnabled: coffeeRingRef.current,
        dryCured: dryCuredRef.current,
      });
      draw2DLensCanvases(latestFrame);
    };
    redrawCurrent();

    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(redrawCurrent);
    if (mapCanvasRef.current) ro.observe(mapCanvasRef.current);
    if (profileCanvasRef.current) ro.observe(profileCanvasRef.current);
    return () => ro.disconnect();
  }, [workspaceMode]);

  useEffect(() => {
    if (workspaceMode !== 'coupled_workbench' || playing) return;
    tMsRef.current = tMs;
    logPosRef.current = tMsToLogSliderPos(tMs);
    draw2DLensCanvases(frame, profile);
  }, [
    baseline,
    frame,
    hoverCell,
    playing,
    profile,
    resolvedTheme,
    roiDroplets,
    showDropletOverlay,
    sliceAxis,
    sliceIndex,
    tMs,
    workspaceMode,
    zh,
  ]);

  const microCamRef = useRef(microCam);
  microCamRef.current = microCam;
  const isNightRef = useRef(isNight);
  isNightRef.current = isNight;

  useEffect(() => {
    if (workspaceMode !== 'coupled_workbench') return;
    const container = microContainerRef.current;
    if (!container) return;

    const handles = createMicroFilmSceneHandles(container, isNightRef.current);
    setMicroFilmCameraPreset(handles, microCamRef.current);
    microHandlesRef.current = handles;

    const initialFrame = evaluateLevelingAtTime(fieldRef.current, tMsRef.current, {
      coffeeRingEnabled: coffeeRingRef.current,
      dryCured: dryCuredRef.current,
    });
    updateMicroFilmGeometry(handles, fieldRef.current, initialFrame, {
      axis: sliceAxisRef.current,
      index: sliceIndexRef.current,
    });

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (!microContainerRef.current || !microHandlesRef.current) return;
            const w = Math.max(240, microContainerRef.current.clientWidth);
            const h = Math.max(180, microContainerRef.current.clientHeight);
            microHandlesRef.current.camera.aspect = w / h;
            microHandlesRef.current.camera.updateProjectionMatrix();
            microHandlesRef.current.renderer.setSize(w, h);
            microHandlesRef.current.requestRender();
          })
        : null;
    ro?.observe(container);

    return () => {
      ro?.disconnect();
      microHandlesRef.current = null;
      disposeMicroFilmSceneHandles(handles);
    };
  }, [workspaceMode]);

  useEffect(() => {
    const handles = microHandlesRef.current;
    if (!handles || workspaceMode !== 'coupled_workbench') return;
    updateMicroFilmTheme(handles, isNight);
  }, [isNight, workspaceMode]);

  useEffect(() => {
    const handles = microHandlesRef.current;
    if (!handles || workspaceMode !== 'coupled_workbench' || playing) return;
    updateMicroFilmGeometry(handles, levelingField, frame, {
      axis: sliceAxis,
      index: sliceIndex,
    });
  }, [frame, isNight, levelingField, playing, sliceAxis, sliceIndex, workspaceMode]);

  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTs = performance.now();
    let lastUiSyncTs = lastTs;

    const tick = (now: number) => {
      const dtS = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      let nextPos = logPosRef.current + dtS * 125;
      if (nextPos > LEVELING_LOG_SLIDER_MAX) nextPos = 0;
      logPosRef.current = nextPos;
      const nextT = logSliderPosToTMs(nextPos);
      tMsRef.current = nextT;

      const animFrame = evaluateLevelingAtTime(fieldRef.current, nextT, {
        coffeeRingEnabled: coffeeRingRef.current,
        dryCured: dryCuredRef.current,
      });

      if (workspaceModeRef.current === 'coupled_workbench') {
        draw2DLensCanvases(animFrame);
        if (microHandlesRef.current) {
          updateMicroFilmGeometry(microHandlesRef.current, fieldRef.current, animFrame, {
            axis: sliceAxisRef.current,
            index: sliceIndexRef.current,
          });
        }
      }

      if (now - lastUiSyncTs >= 65) {
        lastUiSyncTs = now;
        setTMs(nextT);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing]);

  const handleSelectSubstratePreset = (nextId: SubstratePresetId) => {
    if (nextId === 'custom_substrate') {
      onChangeControls({ substratePresetId: 'custom_substrate' });
      return;
    }
    const preset = getSubstratePresetById(nextId);
    onChangeControls({
      substratePresetId: preset.id,
      contactAngleDeg: preset.contactAngleDeg,
      nonVolatileSolidsRatio: preset.nonVolatileSolidsRatio,
      precursorSuperspreadGain: preset.precursorSuperspreadGain,
      waferBowUm: preset.defaultWaferBowUm,
    });
  };

  const togglePlayback = () => {
    const next = !playing;
    if (next && (dryCured || dryCuredRef.current)) {
      dryCuredRef.current = false;
      setDryCured(false);
    }
    setPlaying(next);
  };

  const scrubToTimeMs = (nextTMs: number) => {
    const clamped = Math.max(0, Math.min(LEVELING_MAX_MS, nextTMs));
    tMsRef.current = clamped;
    logPosRef.current = tMsToLogSliderPos(clamped);
    setTMs(clamped);
    if (dryCuredRef.current) {
      dryCuredRef.current = false;
      setDryCured(false);
    }
    setPlaying(false);
  };

  const handleSwitchSliceAxis = (nextAxis: 'x' | 'y') => {
    setSliceAxis(nextAxis);
    setSliceIndex((prev) => findNearestWetSliceIndex(levelingField, nextAxis, prev));
  };

  const handleQuickCloseDryTrenches = () => {
    const waferPreset = getSubstratePresetById('plasma_primed_wafer');
    onChangeControls({
      latticeMode: 'hex',
      passCountOverride: 4,
      substratePresetId: 'plasma_primed_wafer',
      contactAngleDeg: waferPreset.contactAngleDeg,
      precursorSuperspreadGain: waferPreset.precursorSuperspreadGain,
    });
  };

  const updateCrosshairFromPointer = (clientX: number, clientY: number, clamped: boolean) => {
    const canvas = mapCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const lx = clientX - rect.left;
    const ly = clientY - rect.top;
    const cell = clamped
      ? clampCanvasPointToCell(lx, ly, rect.width, rect.height, levelingField.gridN)
      : mapCanvasPointToCell(lx, ly, rect.width, rect.height, levelingField.gridN);
    if (!cell) {
      setHoverCell(null);
      return;
    }
    setHoverCell(cell);
    if (draggingCrosshairRef.current) {
      const nextSlice = sliceAxis === 'x' ? cell.row : cell.col;
      setSliceIndex(clampSliceIndex(nextSlice, levelingField.gridN));
    }
  };

  useEffect(() => {
    return () => {
      if (snapToastTimerRef.current !== null) {
        window.clearTimeout(snapToastTimerRef.current);
        snapToastTimerRef.current = null;
      }
    };
  }, []);

  const captureMicroPng = () => {
    const handles = microHandlesRef.current;
    if (!handles) return;
    handles.renderer.render(handles.scene, handles.camera);
    const a = document.createElement('a');
    a.href = handles.renderer.domElement.toDataURL('image/png');
    a.download = `openjettwin_microfilm_${snapshot.preset.preset_id}_t${Math.round(tMs * 1000)}us.png`;
    a.click();
    setSnapToast(zh ? '已导出 3D 液膜 PNG' : 'Exported PNG');
    if (snapToastTimerRef.current !== null) {
      window.clearTimeout(snapToastTimerRef.current);
    }
    snapToastTimerRef.current = window.setTimeout(() => {
      snapToastTimerRef.current = null;
      setSnapToast(null);
    }, 2400);
  };

  const sliderPos = tMsToLogSliderPos(tMs);
  const timeDisplay = formatLevelingTimeLabel(tMs, dryCured, zh);

  const handlePinBaseline = () => {
    const activeSeries = frame.isDryCured ? profile.hDryNm : profile.hWetNm;
    setBaseline({
      label: timeDisplay,
      tMs,
      dryCured: frame.isDryCured,
      sliceAxis,
      sliceIndex,
      profileValuesNm: Float32Array.from(activeSeries),
      roughnessRaNm: frame.roughnessRaNm,
      peakToValleyNm: frame.peakToValleyNm,
      planarizationRatioPct: frame.planarizationRatioPct,
      arealMeanDryThicknessNm: frame.arealMeanDryThicknessNm,
    });
  };

  const dWetUm =
    levelingField.meanWetDiameterUm > 0
      ? levelingField.meanWetDiameterUm
      : 2 * scale4.wetFootprintRadiusUm;
  const pitchUm = levelingField.meanPitchUm;
  const colSpacingUm = swathPlan.colSpacingMm * 1000;

  const coalescenceDiag = useMemo(
    () =>
      computeAnisotropicCoalescenceDiagnostic({
        meanWetDiameterUm: dWetUm,
        meanPitchUm: pitchUm,
        colSpacingUm,
        latticeMode: swathPlan.latticeMode,
        wettedCoveragePct: levelingField.wettedCoveragePct,
        coalescenceConnectivityPct: levelingField.coalescenceConnectivityPct,
        filmRegime: levelingField.filmRegime,
      }),
    [
      colSpacingUm,
      dWetUm,
      levelingField.coalescenceConnectivityPct,
      levelingField.filmRegime,
      levelingField.wettedCoveragePct,
      pitchUm,
      swathPlan.latticeMode,
    ]
  );

  const displayCell = hoverCell ?? {
    row: sliceAxis === 'x' ? clampSliceIndex(sliceIndex, levelingField.gridN) : 64,
    col: sliceAxis === 'y' ? clampSliceIndex(sliceIndex, levelingField.gridN) : 64,
  };
  const cellIdx = displayCell.row * levelingField.gridN + displayCell.col;
  const halfPatchUm = levelingField.patchSizeMm * 500;
  const cellXUm = -halfPatchUm + (displayCell.col + 0.5) * levelingField.dxUm;
  const cellYUm = -halfPatchUm + (displayCell.row + 0.5) * levelingField.dxUm;
  const cellHWet = frame.wetHeightNm[cellIdx] ?? 0;
  const cellHDry = frame.dryHeightNm[cellIdx] ?? 0;

  const tauLabel =
    levelingField.filmRegime === 'isolated_pinned_caps'
      ? zh
        ? '钉扎'
        : 'Pinned'
      : formatOrchardTauCompact(levelingField.characteristicLevelingTimeMs);

  const lockPct = (levelingField.interPassPinningLockRatio * 100).toFixed(0);
  const hasCustomPattern = Boolean(bmpSummary || controls.importedJob);

  const modeSelector = (
    <div className="ojt-segmented shrink-0">
      {(
        [
          {
            id: 'coupled_workbench',
            label: zh ? '并合联视' : 'Workbench',
          },
          {
            id: 'landing_loupe',
            label: zh ? '6× 微距' : '6× Loupe',
          },
          {
            id: 'macro_wafer',
            label: zh ? '10mm 台架' : '10mm Wafer',
          },
        ] as const
      ).map((item) => {
        const active = workspaceMode === item.id;
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={active}
            onClick={() => setWorkspaceMode(item.id)}
            className={`ojt-seg-btn !min-h-[23px] !px-2 !text-[11px] ${active ? 'is-active' : ''}`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-2.5 overflow-y-auto lg:overflow-hidden">
      <Stage3ControlRail
        controls={controls}
        substrate={substrate}
        levelingField={levelingField}
        latticeMode={swathPlan.latticeMode}
        passCount={swathPlan.passCount}
        hasCustomPattern={hasCustomPattern}
        dWetUm={dWetUm}
        tMs={tMs}
        sliderPos={sliderPos}
        timeDisplay={timeDisplay}
        playing={playing}
        dryCured={dryCured}
        coffeeRingEnabled={coffeeRingEnabled}
        canCoffeeRing={canCoffeeRing}
        canInterPassPinning={canInterPassPinning}
        interPassPinningEnabled={interPassPinningEnabled}
        lockPct={lockPct}
        baseline={baseline}
        onPinBaseline={handlePinBaseline}
        onClearBaseline={() => setBaseline(null)}
        onSelectSubstratePreset={handleSelectSubstratePreset}
        onChangeControls={onChangeControls}
        onTogglePlayback={togglePlayback}
        onScrubToTimeMs={scrubToTimeMs}
        onToggleDryCured={() => {
          setDryCured((d) => !d);
          setPlaying(false);
        }}
        onToggleCoffeeRing={setCoffeeRingEnabled}
        onOpenDrawerSection={onOpenDrawerSection}
        onNextStage={onNextStage}
        zh={zh}
      />

      {/* Simultaneous Coupled Multi-Scale Workbench */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        {workspaceMode === 'coupled_workbench' && (
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-2.5">
            {/* LEFT 6 COLS: High-DPI 2D Optical Relief & 2R Bridge Map + Anisotropic Coalescence Gauge & KPI Matrix */}
            <div className="lg:col-span-6 min-h-[420px] lg:min-h-0 flex flex-col gap-2">
              <section className="flex-1 min-h-0 ojt-card flex flex-col overflow-hidden">
                <div className="ojt-viewport-head shrink-0 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5 shrink-0">
                    <div className="ojt-segmented">
                      <button
                        type="button"
                        aria-pressed={sliceAxis === 'x'}
                        onClick={() => handleSwitchSliceAxis('x')}
                        className={`ojt-seg-btn !min-h-[22px] !px-2 !text-[11px] ${sliceAxis === 'x' ? 'is-active' : ''}`}
                        title={zh ? '沿 X 向切过跨行干沟与条带' : 'Slice across X swaths'}
                      >
                        {zh ? 'X 跨行' : 'X-Cross'}
                      </button>
                      <button
                        type="button"
                        aria-pressed={sliceAxis === 'y'}
                        onClick={() => handleSwitchSliceAxis('y')}
                        className={`ojt-seg-btn !min-h-[22px] !px-2 !text-[11px] ${sliceAxis === 'y' ? 'is-active' : ''}`}
                        title={zh ? '沿 Y 向顺着并合液桥轴线切剖鞍谷波纹' : 'Slice along Y coalescing droplet bridges'}
                      >
                        {zh ? 'Y 顺桥' : 'Y-Bridge'}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setSliceIndex(findNearestWetSliceIndex(levelingField, sliceAxis, 64))
                      }
                      className="ojt-btn !px-2 !py-0.5 !text-[11px]"
                      title={zh ? '剖线对准中心液桥脊线' : 'Snap crosshair to central wet spine'}
                    >
                      <Crosshair className="h-3 w-3" />
                      <span>{zh ? '居中' : 'Center'}</span>
                    </button>

                    <button
                      type="button"
                      aria-pressed={showDropletOverlay}
                      onClick={() => setShowDropletOverlay((v) => !v)}
                      className={`ojt-btn !px-2 !py-0.5 !text-[11px] ${showDropletOverlay ? 'ojt-btn-primary' : ''}`}
                      title={
                        zh
                          ? '叠加显示落点中心、平衡湿斑 2R 圆环与相邻液桥轴线'
                          : 'Overlay droplet centers, equilibrium 2R rings, and coalesced liquid-bridge axes'
                      }
                    >
                      <CircleDot className="h-3 w-3" />
                      <span>{zh ? '2R 液桥' : '2R Bridges'}</span>
                    </button>
                  </div>

                  <div
                    className="text-[11px] ojt-tabular truncate"
                    style={{ color: 'var(--muted)' }}
                  >
                    ({cellXUm.toFixed(0)}, {cellYUm.toFixed(0)}) µm · h={cellHWet.toFixed(0)} · dry={cellHDry.toFixed(0)} nm
                  </div>
                </div>

                <div className="flex-1 min-h-0 relative">
                  <canvas
                    ref={mapCanvasRef}
                    onPointerDown={(e) => {
                      draggingCrosshairRef.current = true;
                      e.currentTarget.setPointerCapture(e.pointerId);
                      updateCrosshairFromPointer(e.clientX, e.clientY, true);
                    }}
                    onPointerMove={(e) => {
                      updateCrosshairFromPointer(
                        e.clientX,
                        e.clientY,
                        draggingCrosshairRef.current
                      );
                    }}
                    onPointerUp={() => {
                      draggingCrosshairRef.current = false;
                    }}
                    onPointerCancel={() => {
                      draggingCrosshairRef.current = false;
                    }}
                    onPointerLeave={() => {
                      if (!draggingCrosshairRef.current) setHoverCell(null);
                    }}
                    className="w-full h-full cursor-crosshair block"
                  />
                </div>
              </section>

              <Stage3KpiGrid
                levelingField={levelingField}
                frame={frame}
                impactSpreading={impactSpreading}
                coalescenceDiag={coalescenceDiag}
                mainDropDiameterUm={scale4.mainDropDiameterUm}
                baseline={baseline}
                dWetUm={dWetUm}
                pitchUm={pitchUm}
                tauLabel={tauLabel}
                onQuickCloseDryTrenches={!hasCustomPattern ? handleQuickCloseDryTrenches : undefined}
                zh={zh}
              />
            </div>

            {/* RIGHT 6 COLS: Live 3D Micro-Film Meniscus Surface + Synchronized 1D Liquid-Bridge Cross-Section */}
            <div className="lg:col-span-6 min-h-[420px] lg:min-h-0 flex flex-col gap-2">
              <section className="flex-[54] min-h-0 ojt-card flex flex-col overflow-hidden">
                <div className="ojt-viewport-head shrink-0 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-semibold whitespace-nowrap" style={{ color: 'var(--ink)' }}>
                      {zh ? '3D 液膜曲面' : '3D Film'}
                    </span>

                    <div className="ojt-segmented shrink-0">
                      {(
                        [
                          { id: 'iso', label: zh ? '等轴' : 'Iso' },
                          { id: 'cross_section', label: zh ? '侧视' : 'Side' },
                          { id: 'top_down', label: zh ? '俯视' : 'Top' },
                        ] as const
                      ).map((cam) => {
                        const active = microCam === cam.id;
                        return (
                          <button
                            key={cam.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setMicroCam(cam.id);
                              if (microHandlesRef.current) {
                                setMicroFilmCameraPreset(microHandlesRef.current, cam.id);
                              }
                            }}
                            className={`ojt-seg-btn !min-h-[22px] !px-1.5 !text-[10.5px] ${active ? 'is-active' : ''}`}
                          >
                            {cam.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {modeSelector}
                  </div>
                </div>

                <div className="flex-1 min-h-0 relative">
                  <div
                    ref={microContainerRef}
                    className="absolute inset-0 cursor-grab active:cursor-grabbing"
                  />

                  <div className="absolute bottom-2 left-2 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={togglePlayback}
                      className="ojt-hud-glass inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium cursor-pointer"
                      style={{ color: 'var(--ink)' }}
                    >
                      {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                      <span className="ojt-tabular">{timeDisplay}</span>
                    </button>
                  </div>

                  <div className="absolute bottom-2 right-2 flex items-center gap-1.5">
                    {snapToast && (
                      <span className="ojt-hud-glass ojt-pill-sage px-2 py-0.5 text-[10.5px] font-medium">
                        {snapToast}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={captureMicroPng}
                      className="ojt-hud-glass inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-medium cursor-pointer"
                      style={{ color: 'var(--ink)' }}
                    >
                      <Camera className="h-3 w-3" />
                      <span>PNG</span>
                    </button>
                  </div>
                </div>
              </section>

              <section className="flex-[46] min-h-0 ojt-card flex flex-col overflow-hidden">
                <canvas ref={profileCanvasRef} className="w-full h-full flex-1 min-h-0 block" />
              </section>
            </div>
          </div>
        )}

        {workspaceMode === 'landing_loupe' && (
          <div className="flex-1 min-h-0 flex flex-col gap-2">
            <div className="shrink-0 flex items-center justify-between gap-2 px-1">
              <span className="text-[12.5px] font-semibold" style={{ color: 'var(--ink)' }}>
                {zh ? '6× 亚微米着陆点阵与边缘湿斑检测' : '6× Sub-micron landing dots & edge wetting loupe'}
              </span>
              {modeSelector}
            </div>
            <div className="flex-1 min-h-0 flex flex-col">
              <Viewport3DotMatrix
                snapshot={snapshot}
                lang={lang}
                resolvedTheme={resolvedTheme}
                defaultViewMode="edge_loupe"
                onPatchControls={onChangeControls}
                onToggleAbcCompensation={() =>
                  onChangeControls({
                    abcPhaseCompensation: !(controls.abcPhaseCompensation ?? true),
                  })
                }
              />
            </div>
          </div>
        )}

        {workspaceMode === 'macro_wafer' && (
          <div className="flex-1 min-h-0 flex flex-col gap-2">
            <div className="shrink-0 flex items-center justify-between gap-2 px-1">
              <span className="text-[12.5px] font-semibold" style={{ color: 'var(--ink)' }}>
                {zh ? '10 mm 整机晶圆台架与多排喷嘴飞行全景' : '10 mm Macro wafer stage & multi-row droplet flight'}
              </span>
              {modeSelector}
            </div>
            <div className="flex-1 min-h-0 flex flex-col">
              <ErrorBoundary
                lang={lang}
                sectionLabel={zh ? '10 mm 3D 晶圆台架视窗' : '10 mm 3D Wafer Stage Viewport'}
                onReset={() => setWorkspaceMode('coupled_workbench')}
              >
                <Viewport2Web3D
                  snapshot={snapshot}
                  lang={lang}
                  resolvedTheme={resolvedTheme}
                />
              </ErrorBoundary>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

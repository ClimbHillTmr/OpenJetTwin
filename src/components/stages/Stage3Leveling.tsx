import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Camera,
  Crosshair,
  Eye,
  Layers,
  Pause,
  Play,
  ZoomIn,
} from 'lucide-react';
import type {
  CoupledTwinSnapshot,
  LevelingFrameResult,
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
import { Viewport2Web3D } from '../Viewport2Web3D';
import { Viewport3DotMatrix } from '../Viewport3DotMatrix';
import {
  clampCanvasPointToCell,
  clampSliceIndex,
  mapCanvasPointToCell,
  renderCrossSectionProfileCanvas,
  renderFilmHeightMapCanvas,
  type FilmHoverCell,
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
import { Stage3ControlRail, getFilmRegimeLabel } from './Stage3ControlRail';
import { Stage3KpiGrid, type PinnedLevelingBaseline } from './Stage3KpiGrid';
import {
  LEVELING_LOG_SLIDER_MAX,
  LEVELING_MAX_MS,
  computeWetVsPitchSummary,
  formatLevelingTimeLabel,
  formatOrchardTauCompact,
  logSliderPosToTMs,
  tMsToLogSliderPos,
} from './stage3TimelineHelpers';

export type Stage3Lens = 'film_profile' | 'landing_loupe' | 'web3d';
export type Web3DScaleMode = 'micro' | 'macro';

export interface Stage3LevelingProps {
  snapshot: CoupledTwinSnapshot;
  controls: TwinControlState;
  onChangeControls: (patch: Partial<TwinControlState>) => void;
  onOpenDrawerSection: (sectionId: EngineeringDrawerSection) => void;
  onNextStage: () => void;
  lang: Language;
  isNight: boolean;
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
  const [activeLens, setActiveLens] = useState<Stage3Lens>('film_profile');
  const [web3dScale, setWeb3dScale] = useState<Web3DScaleMode>('micro');
  const [microCam, setMicroCam] = useState<MicroFilmCameraPreset>('iso');

  const [tMs, setTMs] = useState<number>(250);
  const [playing, setPlaying] = useState<boolean>(false);
  const [dryCured, setDryCured] = useState<boolean>(false);
  const [coffeeRingEnabled, setCoffeeRingEnabled] = useState<boolean>(false);
  const [baseline, setBaseline] = useState<PinnedLevelingBaseline | null>(null);

  const [sliceAxis, setSliceAxis] = useState<'x' | 'y'>('x');
  const [sliceIndex, setSliceIndex] = useState<number>(64);
  const [hoverCell, setHoverCell] = useState<FilmHoverCell | null>(null);
  const [snapToast, setSnapToast] = useState<string | null>(null);

  const mapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const profileCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const microContainerRef = useRef<HTMLDivElement | null>(null);
  const microHandlesRef = useRef<MicroFilmSceneHandles | null>(null);
  const draggingCrosshairRef = useRef<boolean>(false);

  const zh = lang === 'zh';
  const resolvedTheme: ResolvedTheme = isNight ? 'dark' : 'light';
  const { substrate, swathPlan, scale4, impactSpreading, levelingField } = snapshot;

  const canCoffeeRing = substrate.nonVolatileSolidsRatio < 0.98;
  const effectiveCoffeeRing = canCoffeeRing && coffeeRingEnabled;
  const canInterPassPinning =
    swathPlan.passCount > 1 && substrate.nonVolatileSolidsRatio < 0.9999;
  const interPassPinningEnabled = controls.interPassPinningEnabled !== false;

  const fieldRef = useRef(levelingField);
  fieldRef.current = levelingField;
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
  const activeLensRef = useRef(activeLens);
  activeLensRef.current = activeLens;
  const web3dScaleRef = useRef(web3dScale);
  web3dScaleRef.current = web3dScale;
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
          { zh: zhRef.current }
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
    if (activeLens !== 'film_profile') return;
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
  }, [activeLens]);

  useEffect(() => {
    if (activeLens !== 'film_profile' || playing) return;
    tMsRef.current = tMs;
    logPosRef.current = tMsToLogSliderPos(tMs);
    draw2DLensCanvases(frame, profile);
  }, [activeLens, baseline, frame, hoverCell, playing, profile, resolvedTheme, sliceAxis, sliceIndex, tMs, zh]);

  const microCamRef = useRef(microCam);
  microCamRef.current = microCam;
  const isNightRef = useRef(isNight);
  isNightRef.current = isNight;

  useEffect(() => {
    if (activeLens !== 'web3d' || web3dScale !== 'micro') return;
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
            const h = Math.max(200, microContainerRef.current.clientHeight);
            microHandlesRef.current.camera.aspect = w / h;
            microHandlesRef.current.camera.updateProjectionMatrix();
            microHandlesRef.current.renderer.setSize(w, h);
          })
        : null;
    ro?.observe(container);

    let rafId = 0;
    const renderLoop = () => {
      const hdl = microHandlesRef.current;
      if (hdl) {
        hdl.controls.update();
        hdl.renderer.render(hdl.scene, hdl.camera);
      }
      rafId = requestAnimationFrame(renderLoop);
    };
    rafId = requestAnimationFrame(renderLoop);

    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
      microHandlesRef.current = null;
      disposeMicroFilmSceneHandles(handles);
    };
  }, [activeLens, web3dScale]);

  useEffect(() => {
    const handles = microHandlesRef.current;
    if (!handles || activeLens !== 'web3d' || web3dScale !== 'micro') return;
    updateMicroFilmTheme(handles, isNight);
  }, [activeLens, isNight, web3dScale]);

  useEffect(() => {
    const handles = microHandlesRef.current;
    if (!handles || activeLens !== 'web3d' || web3dScale !== 'micro' || playing) return;
    updateMicroFilmGeometry(handles, levelingField, frame, {
      axis: sliceAxis,
      index: sliceIndex,
    });
  }, [activeLens, frame, isNight, levelingField, playing, sliceAxis, sliceIndex, web3dScale]);

  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTs = performance.now();
    let lastUiSyncTs = lastTs;

    const tick = (now: number) => {
      const dtS = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      let nextPos = logPosRef.current + dtS * 145;
      if (nextPos > LEVELING_LOG_SLIDER_MAX) nextPos = 0;
      logPosRef.current = nextPos;
      const nextT = logSliderPosToTMs(nextPos);
      tMsRef.current = nextT;

      const animFrame = evaluateLevelingAtTime(fieldRef.current, nextT, {
        coffeeRingEnabled: coffeeRingRef.current,
        dryCured: dryCuredRef.current,
      });

      if (activeLensRef.current === 'film_profile') {
        draw2DLensCanvases(animFrame);
      } else if (
        activeLensRef.current === 'web3d' &&
        web3dScaleRef.current === 'micro' &&
        microHandlesRef.current
      ) {
        updateMicroFilmGeometry(microHandlesRef.current, fieldRef.current, animFrame, {
          axis: sliceAxisRef.current,
          index: sliceIndexRef.current,
        });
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

  const captureMicroPng = () => {
    const handles = microHandlesRef.current;
    if (!handles) return;
    handles.renderer.render(handles.scene, handles.camera);
    const a = document.createElement('a');
    a.href = handles.renderer.domElement.toDataURL('image/png');
    a.download = `openjettwin_microfilm_${snapshot.preset.preset_id}_t${Math.round(tMs)}ms.png`;
    a.click();
    setSnapToast(zh ? '已导出微观液膜 PNG' : 'Exported PNG');
    setTimeout(() => setSnapToast(null), 2500);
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
  const { ratio: wetPitchRatio, isUnderCoalesced } = computeWetVsPitchSummary(dWetUm, pitchUm);

  const regimeBadgeClass =
    levelingField.filmRegime === 'continuous_film'
      ? 'ojt-pill-sage'
      : levelingField.filmRegime === 'partial_coalescence'
        ? 'ojt-pill-accent'
        : levelingField.filmRegime === 'isolated_pinned_caps'
          ? 'ojt-pill-sand'
          : 'ojt-pill-alert';

  const displayCell = hoverCell ?? {
    row: sliceAxis === 'x' ? clampSliceIndex(sliceIndex, levelingField.gridN) : 64,
    col: sliceAxis === 'y' ? clampSliceIndex(sliceIndex, levelingField.gridN) : 64,
  };
  const cellIdx = displayCell.row * levelingField.gridN + displayCell.col;
  const halfPatchUm = levelingField.patchSizeMm * 500;
  const cellXUm = -halfPatchUm + (displayCell.col + 0.5) * levelingField.dxUm;
  const cellYUm = -halfPatchUm + (displayCell.row + 0.5) * levelingField.dxUm;
  const cellH0 = levelingField.h0Nm[cellIdx] ?? 0;
  const cellHWet = frame.wetHeightNm[cellIdx] ?? 0;
  const cellHDry = frame.dryHeightNm[cellIdx] ?? 0;

  const tauLabel =
    levelingField.filmRegime === 'isolated_pinned_caps'
      ? zh ? '未并合钉扎' : 'Pinned'
      : formatOrchardTauCompact(levelingField.characteristicLevelingTimeMs);

  const lockPct = (levelingField.interPassPinningLockRatio * 100).toFixed(0);

  return (
    <div className="flex-1 min-h-0 flex gap-2.5 overflow-hidden">
      <Stage3ControlRail
        controls={controls}
        substrate={substrate}
        levelingField={levelingField}
        passCount={swathPlan.passCount}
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
        regimeBadgeClass={regimeBadgeClass}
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

      {/* Hero Workspace */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col gap-2">
        <div className="ojt-card shrink-0 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2">
          <div
            className="flex items-center rounded-md border p-0.5 gap-0.5"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--line-strong)',
            }}
          >
            {(
              [
                {
                  id: 'film_profile',
                  label: zh ? '2D 膜厚与剖面' : '2D Film & Profile',
                  Icon: Layers,
                },
                {
                  id: 'landing_loupe',
                  label: zh ? '6× 落点微距' : '6× Landing Loupe',
                  Icon: ZoomIn,
                },
                {
                  id: 'web3d',
                  label: zh ? 'Web3D 液膜' : 'Web3D Liquid Film',
                  Icon: Box,
                },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = activeLens === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveLens(id)}
                  className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold transition"
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--surface)',
                          color: 'var(--accent)',
                          boxShadow: 'var(--shadow-sm)',
                        }
                      : { color: 'var(--ink-secondary)' }
                  }
                >
                  <Icon className="h-3 w-3" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 text-[10.5px] font-mono ojt-tabular shrink-0">
            <span className={`px-2 py-0.5 font-semibold ${regimeBadgeClass}`}>
              {getFilmRegimeLabel(levelingField.filmRegime, zh)}
            </span>
            <span
              className={`px-2 py-0.5 font-semibold ${
                isUnderCoalesced ? 'ojt-pill-sand' : 'ojt-pill-sage'
              }`}
            >
              2R={dWetUm.toFixed(0)}µm {isUnderCoalesced ? '<' : '≥'} a={pitchUm.toFixed(0)}µm
            </span>
            {levelingField.passDepositionMode === 'sequential' ? (
              <span className="px-2 py-0.5 font-semibold ojt-pill-accent">
                Seq μ={(levelingField.effectiveViscosityMpaS ?? levelingField.muMpaS).toFixed(1)}mPa·s
              </span>
            ) : (
              canInterPassPinning && (
                <span
                  className={`px-2 py-0.5 font-semibold ${
                    interPassPinningEnabled && levelingField.interPassPinningLockRatio > 0.05
                      ? 'ojt-pill-sand'
                      : 'ojt-pill-accent'
                  }`}
                >
                  {interPassPinningEnabled
                    ? `Wet-on-Pinned ${lockPct}%`
                    : zh ? '钉扎已关闭' : 'Pinning Off'}
                </span>
              )
            )}
          </div>
        </div>

        {/* Lens 1: SIDE-BY-SIDE 12-Col One-Screen Layout */}
        {activeLens === 'film_profile' && (
          <div className="flex-1 min-h-0 grid grid-cols-12 gap-2">
            <section className="col-span-7 min-h-0 ojt-card flex flex-col overflow-hidden">
              <div className="ojt-viewport-head shrink-0 px-2.5 py-1 flex items-center justify-between gap-2 text-[10.5px]">
                <div className="flex items-center gap-1 shrink-0">
                  <div
                    className="inline-flex rounded border p-0.5"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      borderColor: 'var(--line-strong)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setSliceAxis('x')}
                      className="px-1.5 py-0.2 rounded text-[10px] font-semibold transition"
                      style={
                        sliceAxis === 'x'
                          ? { backgroundColor: 'var(--surface)', color: 'var(--accent)' }
                          : { color: 'var(--muted)' }
                      }
                    >
                      {zh ? 'X 剖线' : 'X-Slice'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSliceAxis('y')}
                      className="px-1.5 py-0.2 rounded text-[10px] font-semibold transition"
                      style={
                        sliceAxis === 'y'
                          ? { backgroundColor: 'var(--surface)', color: 'var(--accent)' }
                          : { color: 'var(--muted)' }
                      }
                    >
                      {zh ? 'Y 剖线' : 'Y-Slice'}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSliceIndex(64)}
                    className="ojt-btn !px-1.5 !py-0.2 !text-[10px]"
                    title={zh ? '居中剖线' : 'Center crosshair'}
                  >
                    <Crosshair className="h-2.5 w-2.5" />
                    <span>{zh ? '居中' : 'Center'}</span>
                  </button>
                </div>

                <div className="font-mono text-[10px] ojt-tabular truncate" style={{ color: 'var(--ink-secondary)' }}>
                  ({cellXUm.toFixed(0)}, {cellYUm.toFixed(0)})µm · h₀={cellH0.toFixed(0)} · h(t)={cellHWet.toFixed(0)} · dry={cellHDry.toFixed(0)} nm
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

            {/* Right 5 Cols: 1D Cross-Section Profile + Modular 2x3 KPI Grid */}
            <div className="col-span-5 min-h-0 flex flex-col gap-2">
              <section className="flex-[55] min-h-0 ojt-card flex flex-col overflow-hidden">
                <canvas ref={profileCanvasRef} className="w-full h-full flex-1 min-h-0 block" />
              </section>

              <Stage3KpiGrid
                levelingField={levelingField}
                frame={frame}
                impactSpreading={impactSpreading}
                baseline={baseline}
                dWetUm={dWetUm}
                pitchUm={pitchUm}
                wetPitchRatio={wetPitchRatio}
                isUnderCoalesced={isUnderCoalesced}
                tauLabel={tauLabel}
                canInterPassPinning={canInterPassPinning}
                lockPct={lockPct}
                zh={zh}
              />
            </div>
          </div>
        )}

        {/* Lens 2: Sub-micron Landing Dots & 6× Loupe */}
        {activeLens === 'landing_loupe' && (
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
        )}

        {/* Lens 3: Two-Scale Web3D (Micro Film vs Macro Wafer & Gantry) */}
        {activeLens === 'web3d' && (
          <div className="flex-1 min-h-0 flex flex-col gap-1.5">
            <div className="shrink-0 flex items-center justify-between gap-2 px-1">
              <div
                className="inline-flex rounded-md border p-0.5 gap-0.5"
                style={{
                  backgroundColor: 'var(--surface-subtle)',
                  borderColor: 'var(--line-strong)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setWeb3dScale('micro')}
                  className="px-2 py-0.5 rounded text-[11px] font-semibold transition"
                  style={
                    web3dScale === 'micro'
                      ? {
                          backgroundColor: 'var(--surface)',
                          color: 'var(--accent)',
                          boxShadow: 'var(--shadow-sm)',
                        }
                      : { color: 'var(--ink-secondary)' }
                  }
                >
                  {zh
                    ? `微观液膜 (${levelingField.patchSizeMm.toFixed(2)} mm)`
                    : `Micro Film (${levelingField.patchSizeMm.toFixed(2)} mm)`}
                </button>
                <button
                  type="button"
                  onClick={() => setWeb3dScale('macro')}
                  className="px-2 py-0.5 rounded text-[11px] font-semibold transition"
                  style={
                    web3dScale === 'macro'
                      ? {
                          backgroundColor: 'var(--surface)',
                          color: 'var(--accent)',
                          boxShadow: 'var(--shadow-sm)',
                        }
                      : { color: 'var(--ink-secondary)' }
                  }
                >
                  {zh ? '整机晶圆台架 (10 mm)' : 'Macro Wafer (10 mm)'}
                </button>
              </div>
              <span className="font-mono text-[10.5px] truncate" style={{ color: 'var(--muted)' }}>
                {web3dScale === 'micro'
                  ? zh
                    ? '128×128 实时流平曲面 · 同步对数时间轴'
                    : '128×128 morphing film · synced to t'
                  : zh
                    ? '宏观测评：真行距多排喷嘴 + 接触角球冠 + ROI 框'
                    : 'Macro: multi-row rails + θ_c caps + ROI box'}
              </span>
            </div>

            {web3dScale === 'micro' ? (
              <section className="ojt-card flex-1 min-h-0 relative overflow-hidden">
                <div
                  ref={microContainerRef}
                  className="absolute inset-0 cursor-grab active:cursor-grabbing"
                />

                <div className="ojt-hud-glass absolute top-2 left-2 flex flex-wrap items-center gap-1 rounded-lg px-2 py-1 text-[10px]">
                  <button
                    type="button"
                    onClick={togglePlayback}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium transition"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      border: '1px solid var(--accent-border)',
                      color: 'var(--accent)',
                    }}
                  >
                    {playing ? <Pause className="h-2.5 w-2.5" /> : <Play className="h-2.5 w-2.5" />}
                    <span>{playing ? (zh ? '演化中' : 'Playing') : zh ? '已暂停' : 'Paused'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSliceAxis((a) => (a === 'x' ? 'y' : 'x'))}
                    className="rounded px-1.5 py-0.5 font-mono font-medium border transition"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--line-strong)',
                      color: 'var(--ink)',
                    }}
                  >
                    {sliceAxis === 'x' ? (zh ? 'X 剖线' : 'X-Slice') : zh ? 'Y 剖线' : 'Y-Slice'}
                  </button>

                  <Eye className="h-3 w-3 ml-0.5" style={{ color: 'var(--muted)' }} />
                  {(
                    [
                      { id: 'iso', label: zh ? '等轴测' : 'Iso' },
                      { id: 'cross_section', label: zh ? '截面' : 'Slice' },
                      { id: 'top_down', label: zh ? '俯视' : 'Top' },
                    ] as const
                  ).map((cam) => {
                    const active = microCam === cam.id;
                    return (
                      <button
                        key={cam.id}
                        type="button"
                        onClick={() => {
                          setMicroCam(cam.id);
                          if (microHandlesRef.current) {
                            setMicroFilmCameraPreset(microHandlesRef.current, cam.id);
                          }
                        }}
                        className="rounded px-1.5 py-0.5 font-medium transition"
                        style={
                          active
                            ? { backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }
                            : { color: 'var(--ink-secondary)' }
                        }
                      >
                        {cam.label}
                      </button>
                    );
                  })}
                </div>

                <div className="absolute top-2 right-2 flex items-center gap-1.5">
                  {snapToast && (
                    <span className="ojt-hud-glass ojt-pill-sage px-2 py-0.5 text-[10px] font-medium">
                      {snapToast}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={captureMicroPng}
                    className="ojt-btn !px-2 !py-0.5 !text-[10px]"
                  >
                    <Camera className="h-3 w-3" />
                    <span>PNG</span>
                  </button>
                </div>

                <div
                  className="ojt-hud-glass absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2 rounded-lg px-2.5 py-1 text-[10px] font-mono ojt-tabular pointer-events-none"
                  style={{ color: 'var(--ink-secondary)' }}
                >
                  <span>
                    ROI {levelingField.patchSizeMm.toFixed(2)}×{levelingField.patchSizeMm.toFixed(2)} mm · θ_c={substrate.contactAngleDeg.toFixed(1)}°
                  </span>
                  <span>
                    t={timeDisplay} · Ra={frame.roughnessRaNm.toFixed(1)}nm · Plan={frame.planarizationRatioPct.toFixed(1)}%
                  </span>
                </div>
              </section>
            ) : (
              <Viewport2Web3D
                snapshot={snapshot}
                lang={lang}
                resolvedTheme={resolvedTheme}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
};

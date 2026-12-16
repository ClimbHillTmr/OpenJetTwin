import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Box,
  Camera,
  Crosshair,
  Droplets,
  Eye,
  Layers,
  Pause,
  Play,
  SlidersHorizontal,
  ZoomIn,
} from 'lucide-react';
import type {
  CoupledTwinSnapshot,
  FilmRegime,
  LevelingFrameResult,
  LevelingPatchSizeMm,
  SubstratePresetId,
  TwinControlState,
} from '../../contracts/index.ts';
import {
  evaluateLevelingAtTime,
  extractCrossSection,
  getSubstratePresetById,
  LIST_SUBSTRATE_PRESETS,
} from '../../domains/index.ts';
import {
  getCanvasPalette,
  type Language,
  type ResolvedTheme,
} from '../../utils/themeAndI18n.ts';
import { SliderRow } from '../dock/SliderRow';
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

const PATCH_SIZE_OPTIONS: readonly LevelingPatchSizeMm[] = [0.5, 0.8, 1.6];

function formatOrchardTau(tauMs: number): string {
  if (!Number.isFinite(tauMs) || tauMs <= 0) return '—';
  if (tauMs >= 100000) return `${(tauMs / 1000).toFixed(0)} s`;
  if (tauMs >= 2000) return `${(tauMs / 1000).toFixed(2)} s`;
  return `${tauMs.toFixed(0)} ms`;
}

function getFilmRegimeLabel(regime: FilmRegime, zh: boolean): string {
  switch (regime) {
    case 'continuous_film':
      return zh ? '连续流平膜' : 'Continuous Film';
    case 'partial_coalescence':
      return zh ? '局部并合流平' : 'Partial Coalescence';
    case 'isolated_pinned_caps':
      return zh ? '孤立球冠未并合' : 'Isolated Pinned Caps';
    case 'empty':
      return zh ? 'ROI 无液滴' : 'Empty ROI';
  }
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
  const { substrate, stageWindow, envelope, impactSpreading, levelingField } = snapshot;

  const canCoffeeRing = substrate.nonVolatileSolidsRatio < 0.98;
  const effectiveCoffeeRing = canCoffeeRing && coffeeRingEnabled;

  // Refs for glitch-free rAF loops without tearing down animation per frame
  const fieldRef = useRef(levelingField);
  fieldRef.current = levelingField;
  const tMsRef = useRef(tMs);
  const dryCuredRef = useRef(dryCured);
  dryCuredRef.current = dryCured;
  const coffeeRingRef = useRef(effectiveCoffeeRing);
  coffeeRingRef.current = effectiveCoffeeRing;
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
  const isNightRef = useRef(isNight);
  isNightRef.current = isNight;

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
      const w = Math.max(260, rect.width);
      const h = Math.max(210, rect.height);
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
      const w = Math.max(260, rect.width);
      const h = Math.max(130, rect.height);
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
        });
        ctx.restore();
      }
    }
  };

  // ResizeObserver & initial canvas mount for 2D Film & Profile canvases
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

  // Static redraw on non-playing interaction updates (never disrupts playing tMsRef)
  useEffect(() => {
    if (activeLens !== 'film_profile' || playing) return;
    tMsRef.current = tMs;
    draw2DLensCanvases(frame, profile);
  }, [activeLens, frame, hoverCell, playing, profile, resolvedTheme, sliceAxis, sliceIndex, tMs, zh]);

  const microCamRef = useRef(microCam);
  microCamRef.current = microCam;

  // Dedicated Micro-Film Three.js mount & render loop (never recreated on timeline ticks)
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
            const h = Math.max(210, microContainerRef.current.clientHeight);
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

  // Sync Micro-Film theme without redundant geometry rebuild during playback
  useEffect(() => {
    const handles = microHandlesRef.current;
    if (!handles || activeLens !== 'web3d' || web3dScale !== 'micro') return;
    updateMicroFilmTheme(handles, isNight);
  }, [activeLens, isNight, web3dScale]);

  // Static Micro-Film geometry sync when paused (rAF loop drives playback directly)
  useEffect(() => {
    const handles = microHandlesRef.current;
    if (!handles || activeLens !== 'web3d' || web3dScale !== 'micro' || playing) return;
    updateMicroFilmGeometry(handles, levelingField, frame, {
      axis: sliceAxis,
      index: sliceIndex,
    });
  }, [activeLens, frame, isNight, levelingField, playing, sliceAxis, sliceIndex, web3dScale]);

  // Glitch-free timeline playback loop (depends ONLY on [playing])
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTs = performance.now();
    let lastUiSyncTs = lastTs;

    const tick = (now: number) => {
      const dtS = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      let nextT = tMsRef.current + dtS * 420;
      if (nextT > 2000) nextT = 0;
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
        setTMs(Math.round(nextT));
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
    setPlaying((prev) => {
      const next = !prev;
      if (next && dryCuredRef.current) {
        dryCuredRef.current = false;
        setDryCured(false);
      }
      return next;
    });
  };

  const scrubTimeline = (nextTMs: number) => {
    const clamped = Math.max(0, Math.min(2000, Math.round(nextTMs)));
    tMsRef.current = clamped;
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
    setSnapToast(zh ? '已导出微观液膜 PNG 快照' : 'Exported Micro-Film PNG snapshot');
    setTimeout(() => setSnapToast(null), 2500);
  };

  const solidsPct = Math.round(substrate.nonVolatileSolidsRatio * 100);
  const angleStep = controls.contactAngleDeg <= 3.0 ? 0.02 : 0.5;
  const anglePrecision = controls.contactAngleDeg <= 3.0 ? 2 : 1;
  const activePatchSize: LevelingPatchSizeMm = controls.levelingPatchSizeMm ?? 0.8;

  const regimeBadgeClass =
    levelingField.filmRegime === 'continuous_film'
      ? 'ojt-pill-sage'
      : levelingField.filmRegime === 'partial_coalescence'
        ? 'ojt-pill-accent'
        : levelingField.filmRegime === 'isolated_pinned_caps'
          ? 'ojt-pill-sand'
          : 'ojt-pill-alert';

  // Active inspect cell coordinates & heights for live readout bar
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

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0">
      {/* Left Control Rail (~304px) — 6 Core Landing / Wetting / Leveling Controls */}
      <aside
        className="w-full lg:w-[304px] shrink-0 border-b lg:border-b-0 lg:border-r flex flex-col justify-between p-3.5 gap-3"
        style={{
          backgroundColor: 'var(--bg-alt)',
          borderColor: 'var(--line)',
        }}
      >
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="ojt-eyebrow flex items-center gap-1.5" style={{ color: 'var(--sage)' }}>
                <Droplets className="h-3 w-3" />
                <span>{zh ? 'PILLAR 03 · 落点·铺展·流平' : 'PILLAR 03 · LEVELING'}</span>
              </div>
              <h2 className="ojt-serif-title text-base mt-0.5" style={{ color: 'var(--ink)' }}>
                {zh ? '气动着陆与薄膜流平' : 'Landing, Spread & Leveling'}
              </h2>
            </div>
            <span className={`px-2 py-0.5 text-[10px] font-semibold shrink-0 ${regimeBadgeClass}`}>
              {getFilmRegimeLabel(levelingField.filmRegime, zh)}
            </span>
          </div>

          <div className="ojt-card ojt-dock-accent-sage p-3 space-y-2.5 text-xs">
            {/* Control 1: Bridge Scan Speed V_scan */}
            <SliderRow
              label={zh ? '滑台扫描速度' : 'Scan Speed'}
              symbol="V_scan"
              value={controls.scanSpeedMmS}
              min={20}
              max={250}
              step={5}
              unit="mm/s"
              precision={0}
              highlight={
                !stageWindow.isConstantVelocityCleared
                  ? zh
                    ? `助跑侵入打印区 ${stageWindow.trajectory.dieRampIntrusionMm.toFixed(2)} mm`
                    : `Ramp intrudes ${stageWindow.trajectory.dieRampIntrusionMm.toFixed(2)} mm`
                  : envelope.is_speed_over_limit
                    ? zh
                      ? `超出 ${controls.bppMode}bpp 行频上限 (${envelope.max_scan_speed_mm_s.toFixed(0)} mm/s)`
                      : `Exceeds ${controls.bppMode}bpp freq ceiling`
                    : undefined
              }
              highlightTone="alert"
              onChange={(v) => onChangeControls({ scanSpeedMmS: v })}
            />

            {/* Control 2: Bridge Standoff Height H_0 */}
            <SliderRow
              label={zh ? '喷头工作距' : 'Standoff Gap'}
              symbol="H_0"
              value={controls.baseStandoffMm}
              min={0.5}
              max={2.0}
              step={0.05}
              unit="mm"
              precision={2}
              onChange={(v) => onChangeControls({ baseStandoffMm: v })}
            />

            {/* Control 3: Substrate Preset */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium" style={{ color: 'var(--ink)' }}>
                  {zh ? '基底表面预设' : 'Substrate Preset'}
                </span>
                <span className="font-mono text-[10px]" style={{ color: 'var(--muted)' }}>
                  2R={(2 * snapshot.scale4.wetFootprintRadiusUm).toFixed(0)}µm
                </span>
              </div>
              <select
                aria-label={zh ? '选择基底表面预设' : 'Select substrate material preset'}
                value={substrate.presetId}
                onChange={(e) => handleSelectSubstratePreset(e.target.value as SubstratePresetId)}
                className="w-full rounded-md border px-2 py-1.5 text-xs font-medium outline-none transition cursor-pointer"
                style={{
                  backgroundColor: 'var(--surface-subtle)',
                  borderColor: 'var(--line-strong)',
                  color: 'var(--ink)',
                }}
              >
                {LIST_SUBSTRATE_PRESETS.map((p) => (
                  <option
                    key={p.id}
                    value={p.id}
                    style={{
                      backgroundColor: 'var(--surface)',
                      color: 'var(--ink)',
                    }}
                  >
                    {zh ? p.nameZh : p.nameEn}
                  </option>
                ))}
              </select>
            </div>

            {/* Control 4: Contact Angle θ_c */}
            <SliderRow
              label={zh ? '平衡接触角' : 'Contact Angle'}
              symbol="θ_c"
              value={controls.contactAngleDeg}
              min={0.2}
              max={75.0}
              step={angleStep}
              unit="°"
              precision={anglePrecision}
              highlight={
                controls.contactAngleDeg < 1.5
                  ? zh
                    ? '亚度级前驱膜超铺展区'
                    : 'Sub-degree precursor superspreading'
                  : undefined
              }
              highlightTone="sage"
              onChange={(v) =>
                onChangeControls({
                  contactAngleDeg: v,
                  substratePresetId: 'custom_substrate',
                })
              }
            />

            {/* Control 5: Non-Volatile Solids φ_solid */}
            <SliderRow
              label={zh ? '非挥发固含量' : 'Non-Volatile Solids'}
              symbol="φ_solid"
              value={solidsPct}
              min={10}
              max={100}
              step={2}
              unit="%"
              precision={0}
              onChange={(v) =>
                onChangeControls({
                  nonVolatileSolidsRatio: Number((v / 100).toFixed(2)),
                  substratePresetId: 'custom_substrate',
                })
              }
            />

            {/* Control 6: Leveling Timeline (0..2000ms + Dry Cure + Play/Pause + Patch Size + Coffee-Ring) */}
            <div
              className="ojt-subcard p-2.5 space-y-2"
              style={{ borderColor: 'var(--accent-border)' }}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[11px]" style={{ color: 'var(--ink)' }}>
                  {zh ? '流平演化时间轴' : 'Leveling Timeline'}
                </span>
                <span className="font-mono text-[11px] font-bold" style={{ color: 'var(--accent)' }}>
                  {dryCured ? (zh ? '已固干膜' : 'Dry Cured') : `${Math.round(tMs)} ms`}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={togglePlayback}
                  className="ojt-btn !px-2 !py-1"
                  aria-label={playing ? (zh ? '暂停流平回放' : 'Pause leveling') : zh ? '播放流平演化' : 'Play leveling'}
                >
                  {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                </button>
                <input
                  type="range"
                  aria-label={zh ? '流平时间 (毫秒)' : 'Leveling time (ms)'}
                  min={0}
                  max={2000}
                  step={10}
                  value={tMs}
                  style={
                    {
                      '--slider-pct': `${((tMs / 2000) * 100).toFixed(1)}%`,
                    } as React.CSSProperties
                  }
                  onChange={(e) => scrubTimeline(Number(e.target.value))}
                  className="ojt-slider flex-1"
                />
                <button
                  type="button"
                  onClick={() => {
                    setDryCured((d) => !d);
                    setPlaying(false);
                  }}
                  className={`ojt-btn !px-2 !py-1 !text-[10.5px] ${dryCured ? 'ojt-btn-primary' : ''}`}
                  title={zh ? '切换完全挥发固干态 h_dry 视图' : 'Toggle cured dry-film h_dry view'}
                >
                  {zh ? '固干' : 'Dry'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-1.5 pt-0.5">
                <span className="text-[10.5px]" style={{ color: 'var(--muted)' }}>
                  {zh ? '微距视野' : 'Patch FOV'}
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {PATCH_SIZE_OPTIONS.map((sz) => {
                    const active = activePatchSize === sz;
                    return (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => onChangeControls({ levelingPatchSizeMm: sz })}
                        className="px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold border transition"
                        style={
                          active
                            ? {
                                backgroundColor: 'var(--accent)',
                                borderColor: 'var(--accent)',
                                color: 'var(--accent-ink)',
                              }
                            : {
                                backgroundColor: 'var(--surface)',
                                borderColor: 'var(--line)',
                                color: 'var(--ink-secondary)',
                              }
                        }
                      >
                        {sz}mm
                      </button>
                    );
                  })}
                </div>
              </div>

              {canCoffeeRing && (
                <label className="flex items-center justify-between gap-2 pt-1 border-t cursor-pointer" style={{ borderColor: 'var(--line)' }}>
                  <span className="text-[10.5px]" style={{ color: 'var(--ink-secondary)' }}>
                    {zh ? '咖啡环边缘溶质富集' : 'Coffee-Ring Edge Flow'}
                  </span>
                  <input
                    type="checkbox"
                    checked={coffeeRingEnabled}
                    onChange={(e) => setCoffeeRingEnabled(e.target.checked)}
                    className="h-3.5 w-3.5 rounded cursor-pointer"
                    style={{ accentColor: 'var(--sand)' }}
                  />
                </label>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenDrawerSection('substrate')}
            className="w-full ojt-subcard px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-medium hover:opacity-90 transition"
            style={{ color: 'var(--ink-secondary)' }}
          >
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--sage)' }} />
              <span className="font-mono">
                ΔH {controls.waferBowUm}µm · L_acc {stageWindow.accelRampDistanceMm.toFixed(1)}mm
              </span>
            </span>
            <span className="font-semibold whitespace-nowrap" style={{ color: 'var(--accent)' }}>
              {zh ? '调翘曲/对齐 →' : 'Rig & Bow →'}
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={onNextStage}
          className="ojt-btn ojt-btn-primary w-full py-2.5 text-xs font-semibold justify-between px-3.5"
        >
          <span>{zh ? '→ 全链路三支柱总览' : '→ Pipeline Overview'}</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </aside>

      {/* Hero Workspace */}
      <main className="flex-1 p-3 flex flex-col gap-2.5 min-w-0">
        {/* Top Lens Switcher + Compact Impact Spreading Badge */}
        <div className="ojt-card px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          <div
            className="flex flex-wrap items-center rounded-lg border p-0.5 gap-0.5"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--line-strong)',
            }}
          >
            {(
              [
                {
                  id: 'film_profile',
                  label: zh ? '2D 膜厚与流平剖面' : '2D Film & Profile',
                  Icon: Layers,
                },
                {
                  id: 'landing_loupe',
                  label: zh ? '落点微距 6× Loupe' : 'Landing 6× Loupe',
                  Icon: ZoomIn,
                },
                {
                  id: 'web3d',
                  label: zh ? 'Web3D 连续液膜与喷印仿真' : 'Web3D Film & Rain',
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
                  className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition"
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--surface)',
                          color: 'var(--accent)',
                          boxShadow: 'var(--shadow-sm)',
                        }
                      : {
                          color: 'var(--ink-secondary)',
                        }
                  }
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* Compact Impact Spreading Diagnostic Badge */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono ojt-tabular">
            <span
              className={`px-2 py-0.5 font-semibold ${
                impactSpreading.isImpactSplash ? 'ojt-pill-alert' : 'ojt-pill-accent'
              }`}
              title={
                zh
                  ? '单滴撞击铺展动力学 (Mundo/Derby 飞溅判据 & Pasandideh-Fard 最大铺展因子)'
                  : 'Single-drop impact spreading kinetics (Mundo/Derby splash criterion & Pasandideh-Fard β_max)'
              }
            >
              We_imp={impactSpreading.weImp.toFixed(1)} · β_max={impactSpreading.betaMax.toFixed(2)}× · K_imp={impactSpreading.kSplash.toFixed(1)}
              {impactSpreading.isImpactSplash ? (zh ? ' (飞溅!)' : ' (Splash!)') : ''}
            </span>
            <span className="ojt-pill-sage px-2 py-0.5">
              {zh ? '并合率' : 'Coal'} {levelingField.coalescenceConnectivityPct.toFixed(0)}%
            </span>
          </div>
        </div>

        {/* Uncoalesced Isolated Caps Physics Guidance Banner */}
        {levelingField.filmRegime === 'isolated_pinned_caps' && (
          <div
            className="rounded-lg border px-3 py-2 flex items-center gap-2 text-xs font-medium"
            style={{
              backgroundColor: 'var(--sand-soft)',
              borderColor: 'var(--sand-border)',
              color: 'var(--sand)',
            }}
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              {zh
                ? '液滴未接触并合：降低接触角、增大 dpd 或加密排布以触发连续流平'
                : 'Droplets uncoalesced: lower contact angle, increase dpd, or tighten pitch to trigger continuous leveling'}
            </span>
          </div>
        )}

        {/* Lens 1: 2D Film Height Map + Draggable Crosshair + Synchronized 1D Cross-Section */}
        {activeLens === 'film_profile' && (
          <div className="flex-1 flex flex-col gap-2.5 min-h-0">
            <section className="ojt-card flex-1 min-h-[260px] flex flex-col overflow-hidden">
              <div className="ojt-viewport-head px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold" style={{ color: 'var(--ink)' }}>
                    {zh ? '点击或拖拽移动剖线:' : 'Click / Drag Slice:'}
                  </span>
                  <div
                    className="inline-flex rounded-md border p-0.5"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      borderColor: 'var(--line-strong)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setSliceAxis('x')}
                      className="px-2 py-0.5 rounded text-[10.5px] font-medium transition"
                      style={
                        sliceAxis === 'x'
                          ? { backgroundColor: 'var(--surface)', color: 'var(--accent)' }
                          : { color: 'var(--muted)' }
                      }
                    >
                      {zh ? 'X 水平剖线' : 'X-Slice (Row)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSliceAxis('y')}
                      className="px-2 py-0.5 rounded text-[10.5px] font-medium transition"
                      style={
                        sliceAxis === 'y'
                          ? { backgroundColor: 'var(--surface)', color: 'var(--accent)' }
                          : { color: 'var(--muted)' }
                      }
                    >
                      {zh ? 'Y 垂直剖线' : 'Y-Slice (Col)'}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSliceIndex(64)}
                    className="ojt-btn !px-2 !py-0.5 !text-[10.5px]"
                    title={zh ? '复位剖线至中心 (64)' : 'Center crosshair at 64'}
                  >
                    <Crosshair className="h-3 w-3" />
                    <span>{zh ? '居中' : 'Center'}</span>
                  </button>
                </div>

                <div className="font-mono text-[10.5px] ojt-tabular" style={{ color: 'var(--ink-secondary)' }}>
                  ({cellXUm.toFixed(0)}, {cellYUm.toFixed(0)}) µm · h₀={cellH0.toFixed(0)} · h(t)={cellHWet.toFixed(0)} · dry={cellHDry.toFixed(0)} nm
                </div>
              </div>

              <div className="flex-1 min-h-[225px] relative">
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
                  className="w-full h-full min-h-[225px] cursor-crosshair block"
                />
              </div>
            </section>

            {/* Bottom 1D Cross-Section Profile */}
            <section className="ojt-card h-[195px] shrink-0 flex flex-col overflow-hidden">
              <canvas ref={profileCanvasRef} className="w-full h-full block" />
            </section>
          </div>
        )}

        {/* Lens 2: Sub-micron Landing Dots & 6× Loupe */}
        {activeLens === 'landing_loupe' && (
          <div className="flex-1 flex flex-col min-h-[420px]">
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

        {/* Lens 3: Two-Scale Web3D (Micro Film [default] vs Macro Wafer & Gantry) */}
        {activeLens === 'web3d' && (
          <div className="flex-1 flex flex-col gap-2 min-h-[420px]">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div
                className="inline-flex rounded-lg border p-0.5 gap-0.5"
                style={{
                  backgroundColor: 'var(--surface-subtle)',
                  borderColor: 'var(--line-strong)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setWeb3dScale('micro')}
                  className="px-2.5 py-1 rounded-md text-xs font-semibold transition"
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
                    ? `微观连续液膜 (${levelingField.patchSizeMm.toFixed(2)} mm)`
                    : `Micro Film (${levelingField.patchSizeMm.toFixed(2)} mm)`}
                </button>
                <button
                  type="button"
                  onClick={() => setWeb3dScale('macro')}
                  className="px-2.5 py-1 rounded-md text-xs font-semibold transition"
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
                  {zh ? '整机晶圆台架 (10 mm)' : 'Macro Wafer & Gantry (10 mm)'}
                </button>
              </div>
              <span className="font-mono text-[11px]" style={{ color: 'var(--muted)' }}>
                {web3dScale === 'micro'
                  ? zh
                    ? '128×128 光滑流平表面 · 随时间实时演化'
                    : '128×128 morphing liquid surface · synced to t'
                  : zh
                    ? '宏观测评：真行距多排喷嘴 + 接触角球冠 + ROI 微距框'
                    : 'Macro: physical row rails + θ_c caps + glowing ROI box'}
              </span>
            </div>

            {web3dScale === 'micro' ? (
              <section className="ojt-card flex-1 relative overflow-hidden min-h-[380px]">
                <div
                  ref={microContainerRef}
                  className="absolute inset-0 cursor-grab active:cursor-grabbing"
                />

                {/* Micro Film HUD Overlay */}
                <div className="ojt-hud-glass absolute top-2.5 left-2.5 flex flex-wrap items-center gap-1 rounded-lg px-2 py-1 text-[10.5px]">
                  <button
                    type="button"
                    onClick={togglePlayback}
                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium transition"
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
                    className="rounded-md px-1.5 py-0.5 font-mono font-medium border transition"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--line-strong)',
                      color: 'var(--ink)',
                    }}
                  >
                    {sliceAxis === 'x' ? (zh ? 'X 剖线' : 'X-Slice') : zh ? 'Y 剖线' : 'Y-Slice'}
                  </button>

                  <span
                    className="h-3.5 w-px mx-0.5"
                    style={{ backgroundColor: 'var(--line-strong)' }}
                    aria-hidden="true"
                  />

                  <Eye className="h-3 w-3" style={{ color: 'var(--muted)' }} />
                  {(
                    [
                      { id: 'iso', label: zh ? '等轴测' : 'Iso' },
                      { id: 'cross_section', label: zh ? '截面侧视' : 'Cross-Section' },
                      { id: 'top_down', label: zh ? '正交俯视' : 'Top-Down' },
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
                        className="rounded-md px-1.5 py-0.5 font-medium transition"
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

                <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                  {snapToast && (
                    <span className="ojt-hud-glass ojt-pill-sage px-2 py-1 text-[10.5px] font-medium">
                      {snapToast}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={captureMicroPng}
                    className="ojt-btn !px-2 !py-1 !text-[10.5px]"
                  >
                    <Camera className="h-3 w-3" />
                    <span>PNG</span>
                  </button>
                </div>

                <div
                  className="ojt-hud-glass absolute bottom-2 left-2.5 right-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg px-2.5 py-1 text-[10.5px] font-mono ojt-tabular pointer-events-none"
                  style={{ color: 'var(--ink-secondary)' }}
                >
                  <span>
                    ROI {levelingField.patchSizeMm.toFixed(2)}×{levelingField.patchSizeMm.toFixed(2)} mm · θ_c={substrate.contactAngleDeg.toFixed(1)}°
                  </span>
                  <span>
                    t={dryCured ? 'Dry' : `${Math.round(tMs)}ms`} · Ra={frame.roughnessRaNm.toFixed(1)}nm · Plan={frame.planarizationRatioPct.toFixed(1)}%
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

        {/* Bottom KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 ojt-tabular">
          <div className="ojt-card px-3 py-1.5">
            <div className="text-[10px]" style={{ color: 'var(--muted)' }}>
              {zh ? '均方粗糙度 Ra' : 'Roughness Ra'}
            </div>
            <div className="font-mono text-sm font-bold" style={{ color: 'var(--accent)' }}>
              {frame.roughnessRaNm.toFixed(1)}{' '}
              <span className="text-[10px] font-normal" style={{ color: 'var(--muted)' }}>
                nm
              </span>
            </div>
            <div className="text-[10px] font-mono" style={{ color: 'var(--muted)' }}>
              {zh ? '湿均值' : 'Wet'} {frame.meanWetThicknessNm.toFixed(0)} nm
            </div>
          </div>

          <div className="ojt-card px-3 py-1.5">
            <div className="text-[10px]" style={{ color: 'var(--muted)' }}>
              {zh ? '峰谷起伏 PV' : 'Peak-to-Valley PV'}
            </div>
            <div className="font-mono text-sm font-bold" style={{ color: 'var(--ink)' }}>
              {frame.peakToValleyNm.toFixed(1)}{' '}
              <span className="text-[10px] font-normal" style={{ color: 'var(--muted)' }}>
                nm
              </span>
            </div>
            <div className="text-[10px] font-mono" style={{ color: 'var(--muted)' }}>
              PV₀ = {levelingField.initialPvNm.toFixed(0)} nm
            </div>
          </div>

          <div className="ojt-card px-3 py-1.5">
            <div className="text-[10px]" style={{ color: 'var(--muted)' }}>
              {zh ? '流平率 Planarization' : 'Planarization %'}
            </div>
            <div
              className="font-mono text-sm font-bold"
              style={{
                color:
                  frame.planarizationRatioPct >= 50
                    ? 'var(--sage)'
                    : frame.planarizationRatioPct > 0
                      ? 'var(--accent)'
                      : 'var(--sand)',
              }}
            >
              {frame.planarizationRatioPct.toFixed(1)}%
            </div>
            <div className="text-[10px] font-mono" style={{ color: 'var(--muted)' }}>
              {zh ? '质量守恒' : 'Mass Err'} {frame.volumeConservationErrorPct.toFixed(2)}%
            </div>
          </div>

          <div className="ojt-card px-3 py-1.5">
            <div className="text-[10px]" style={{ color: 'var(--muted)' }}>
              {zh ? 'Orchard 特征时间 τ' : 'Orchard τ'}
            </div>
            <div className="font-mono text-sm font-bold" style={{ color: 'var(--sage)' }}>
              {levelingField.filmRegime === 'isolated_pinned_caps'
                ? zh ? '未并合钉扎' : 'Pinned (N/A)'
                : formatOrchardTau(levelingField.characteristicLevelingTimeMs)}
            </div>
            <div className="text-[10px] font-mono" style={{ color: 'var(--muted)' }}>
              {zh ? '覆盖率' : 'Wet Cov'} {levelingField.wettedCoveragePct.toFixed(0)}%
            </div>
          </div>

          <div className="ojt-card px-3 py-1.5">
            <div className="text-[10px]" style={{ color: 'var(--muted)' }}>
              {zh ? '固化干膜均厚 h_dry' : 'Mean Dry h_dry'}
            </div>
            <div className="font-mono text-sm font-bold" style={{ color: 'var(--ink)' }}>
              {frame.meanDryThicknessNm.toFixed(1)}{' '}
              <span className="text-[10px] font-normal" style={{ color: 'var(--muted)' }}>
                nm
              </span>
            </div>
            <div className="text-[10px] font-mono" style={{ color: 'var(--muted)' }}>
              {zh ? '固含' : 'Solids'} {solidsPct}%
            </div>
          </div>

          <div className="ojt-card px-3 py-1.5">
            <div className="text-[10px]" style={{ color: 'var(--muted)' }}>
              {zh ? '气动着陆 RMS' : 'Landing RMS'}
            </div>
            <div className="font-mono text-sm font-bold" style={{ color: 'var(--accent)' }}>
              {snapshot.scale4.landingRmsErrorUm.toFixed(1)}{' '}
              <span className="text-[10px] font-normal" style={{ color: 'var(--muted)' }}>
                µm
              </span>
            </div>
            <div className="text-[10px] font-mono" style={{ color: 'var(--muted)' }}>
              r_eq={impactSpreading.rEqUm.toFixed(1)}µm
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

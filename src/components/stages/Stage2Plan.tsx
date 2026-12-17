import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Download,
  Eye,
  FileCode2,
  Image as ImageIcon,
  Layers,
  Palette,
  Pause,
  Play,
  RotateCw,
  Shield,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  BmpPolarityMode,
  BmpSimulationConfig,
  CoupledTwinSnapshot,
  ParsedBmpRaster,
  TwinControlState,
} from '../../contracts/index.ts';
import {
  mapBmpPixelToDpd,
  resolveEffectiveBmpPolarity,
} from '../../domains/index.ts';
import {
  BUILTIN_BMP_TEMPLATES,
  encodeSyntheticBmpArrayBuffer,
  parseBmpArrayBuffer,
} from '../../utils/bmpCodec.ts';
import { getCanvasPalette, type Language } from '../../utils/themeAndI18n.ts';
import { StepperControl } from '../dock';
import {
  computeSwathSweepState,
  renderSwathPlayerCanvas,
  resolveAbcPhaseColor,
  resolveBmpQuantMaxLevels,
  resolveHistogramVisibleMaxDpd,
} from '../viewports/swathPlayerRenderer';
import { computeWetVsPitchSummary } from './stage3TimelineHelpers';

export interface Stage2PlanProps {
  snapshot: CoupledTwinSnapshot;
  controls: TwinControlState;
  onChangeControls: (patch: Partial<TwinControlState>) => void;
  onLoadBmp: (config: BmpSimulationConfig) => void;
  onClearBmp: () => void;
  onClearImportedJob: () => void;
  onNextStage: () => void;
  lang: Language;
  isNight: boolean;
}

const PASS_OPTIONS = [1, 2, 4, 6] as const;
const DPD_COLORS_LIGHT = ['#f4f8f8', '#9cc6cf', '#4c8c99', '#205b6d', '#366863', '#8b6a4e', '#9e3f44'];
const DPD_COLORS_DARK = ['#122730', '#2b5d68', '#4f959f', '#8bcac8', '#a5d1c2', '#dbb99c', '#e78e87'];

export const Stage2Plan: React.FC<Stage2PlanProps> = ({
  snapshot,
  controls,
  onChangeControls,
  onLoadBmp,
  onClearBmp,
  onClearImportedJob,
  onNextStage,
  lang,
  isNight,
}) => {
  const swathCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rawBmpCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dpdBmpCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [activePass, setActivePass] = useState<number | 'all'>('all');
  const [playing, setPlaying] = useState(false);
  const [headXNorm, setHeadXNorm] = useState(1.0);
  const activePassRef = useRef<number | 'all'>('all');
  const headXRef = useRef<number>(1.0);

  const [showUnderlay, setShowUnderlay] = useState(true);
  const [showZones, setShowZones] = useState(true);
  const [showArrows, setShowArrows] = useState(true);
  const [colorByPhase, setColorByPhase] = useState(false);
  const [bmpError, setBmpError] = useState<string | null>(null);

  const zh = lang === 'zh';
  const resolvedTheme = isNight ? 'dark' : 'light';
  const { preset, swathPlan, scale1, scale2, scale4, bmpSummary, levelingField } = snapshot;
  const rows = Math.max(1, preset.geometry.rows);
  const singleRowMode = rows > 1 && controls.rowMode === 'single_row_collinear';
  const isImportedJob = swathPlan.patternSource === 'imported_job' && Boolean(controls.importedJob);
  const activeBmp = controls.bmpConfig?.enabled ? controls.bmpConfig : undefined;
  const abcEnabled = controls.abcPhaseCompensation !== false;
  const phasesCount = Math.max(1, preset.geometry.shared_wall_phases);

  useEffect(() => {
    if (activePass !== 'all' && activePass >= swathPlan.passCount) {
      const next = Math.max(0, swathPlan.passCount - 1);
      setActivePass(next);
      activePassRef.current = next;
    }
  }, [activePass, swathPlan.passCount]);

  // Animated pass-by-pass sweep loop
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTs = performance.now();
    let syncCounter = 0;

    const frame = (now: number) => {
      const dtS = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      if (activePassRef.current === 'all') {
        activePassRef.current = 0;
        headXRef.current = 0;
        setActivePass(0);
      }
      headXRef.current += dtS * 0.62;
      if (headXRef.current >= 1.0) {
        headXRef.current = 0;
        const nextPass =
          ((typeof activePassRef.current === 'number' ? activePassRef.current : 0) + 1) %
          Math.max(1, swathPlan.passCount);
        activePassRef.current = nextPass;
        setActivePass(nextPass);
      }
      syncCounter += 1;
      if (syncCounter % 2 === 0) {
        setHeadXNorm(Number(headXRef.current.toFixed(3)));
      }

      const canvas = swathCanvasRef.current;
      if (canvas) {
        renderSwathPlayerCanvas({
          canvas,
          snapshot,
          pal: getCanvasPalette(resolvedTheme),
          isLight: !isNight,
          zh,
          activePassIndex: activePassRef.current,
          headXNorm: headXRef.current,
          isPlaying: true,
          showUnderlay,
          showZones,
          showArrows,
          colorByPhase,
        });
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [
    colorByPhase,
    isNight,
    playing,
    resolvedTheme,
    showArrows,
    showUnderlay,
    showZones,
    snapshot,
    swathPlan.passCount,
    zh,
  ]);

  // Paused static redraw + ResizeObserver
  useEffect(() => {
    if (playing) return;
    activePassRef.current = activePass;
    headXRef.current = headXNorm;
    const canvas = swathCanvasRef.current;
    if (!canvas) return;
    const draw = () => {
      renderSwathPlayerCanvas({
        canvas,
        snapshot,
        pal: getCanvasPalette(resolvedTheme),
        isLight: !isNight,
        zh,
        activePassIndex: activePass,
        headXNorm,
        isPlaying: false,
        showUnderlay,
        showZones,
        showArrows,
        colorByPhase,
      });
    };
    draw();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [
    activePass,
    colorByPhase,
    headXNorm,
    isNight,
    playing,
    resolvedTheme,
    showArrows,
    showUnderlay,
    showZones,
    snapshot,
    zh,
  ]);

  const quantMaxLevels = useMemo(
    () => resolveBmpQuantMaxLevels(controls, preset),
    [controls, preset]
  );

  // Inline BMP preview canvases
  useEffect(() => {
    if (!activeBmp) return;
    const { raster, transposeXY, polarity } = activeBmp;
    const effW = transposeXY ? raster.height : raster.width;
    const effH = transposeXY ? raster.width : raster.height;
    const resolvedPol = resolveEffectiveBmpPolarity(raster, polarity);

    const drawMini = (canvas: HTMLCanvasElement | null, mode: 'raw' | 'dpd') => {
      if (!canvas) return;
      const scale = Math.min(110 / Math.max(1, effW), 68 / Math.max(1, effH));
      const cw = Math.max(36, Math.round(effW * scale));
      const ch = Math.max(30, Math.round(effH * scale));
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const img = ctx.createImageData(cw, ch);
      const ramp = isNight ? DPD_COLORS_DARK : DPD_COLORS_LIGHT;

      for (let py = 0; py < ch; py += 1) {
        const ey = Math.min(effH - 1, Math.floor((py / ch) * effH));
        for (let px = 0; px < cw; px += 1) {
          const ex = Math.min(effW - 1, Math.floor((px / cw) * effW));
          const rx = transposeXY ? ey : ex;
          const ry = transposeXY ? ex : ey;
          const off = (py * cw + px) * 4;
          if (mode === 'raw') {
            const lum = raster.luminance[ry * raster.width + rx] ?? 255;
            img.data[off] = lum;
            img.data[off + 1] = lum;
            img.data[off + 2] = lum;
            img.data[off + 3] = 255;
          } else {
            const d = mapBmpPixelToDpd(raster, rx, ry, resolvedPol, quantMaxLevels);
            const hex = ramp[Math.min(ramp.length - 1, d)];
            img.data[off] = parseInt(hex.slice(1, 3), 16);
            img.data[off + 1] = parseInt(hex.slice(3, 5), 16);
            img.data[off + 2] = parseInt(hex.slice(5, 7), 16);
            img.data[off + 3] = 255;
          }
        }
      }
      ctx.putImageData(img, 0, 0);
    };

    drawMini(rawBmpCanvasRef.current, 'raw');
    drawMini(dpdBmpCanvasRef.current, 'dpd');
  }, [activeBmp, isNight, quantMaxLevels]);

  const dpdHistogramData = useMemo(() => {
    if (bmpSummary) {
      const total = Math.max(1, bmpSummary.totalPixels);
      return bmpSummary.dpdHistogram.map((cnt, d) => ({
        dpd: d,
        count: cnt,
        pct: (cnt / total) * 100,
      }));
    }
    const bins = [0, 0, 0, 0, 0, 0, 0];
    let mainTotal = 0;
    for (let i = 0; i < scale4.dots.length; i += 1) {
      const d = scale4.dots[i];
      if (d.isSatellite) continue;
      bins[Math.min(6, Math.max(0, d.dpd))] += 1;
      mainTotal += 1;
    }
    const denom = Math.max(1, mainTotal);
    return bins.map((cnt, d) => ({
      dpd: d,
      count: cnt,
      pct: (cnt / denom) * 100,
    }));
  }, [bmpSummary, scale4.dots]);

  const visibleMaxDpd = useMemo(
    () =>
      resolveHistogramVisibleMaxDpd(
        quantMaxLevels,
        dpdHistogramData.map((item) => item.count)
      ),
    [dpdHistogramData, quantMaxLevels]
  );

  // Active nozzle & fired-droplet breakdown per A/B/C phase
  const phaseStats = useMemo(() => {
    const numPh = Math.min(4, Math.max(3, phasesCount));
    const labels = ['A', 'B', 'C', 'D'].slice(0, numPh);
    const activeNoz = new Array(numPh).fill(0);
    const totalNoz = new Array(numPh).fill(0);
    const dotCounts = new Array(numPh).fill(0);

    for (let i = 0; i < scale2.nozzles.length; i += 1) {
      const n = scale2.nozzles[i];
      const pIdx = ((n.phase % numPh) + numPh) % numPh;
      totalNoz[pIdx] += 1;
      if (n.active && n.isEnabledForPattern && n.faultType !== 'dead') {
        activeNoz[pIdx] += 1;
      }
    }
    let mainDots = 0;
    for (let i = 0; i < scale4.dots.length; i += 1) {
      const d = scale4.dots[i];
      if (d.isSatellite) continue;
      const pIdx = ((d.phase % numPh) + numPh) % numPh;
      dotCounts[pIdx] += 1;
      mainDots += 1;
    }
    const denom = Math.max(1, mainDots);
    return labels.map((label, idx) => ({
      phase: idx,
      label,
      activeNozzles: activeNoz[idx],
      totalNozzles: totalNoz[idx],
      dotCount: dotCounts[idx],
      dotPct: (dotCounts[idx] / denom) * 100,
      color: resolveAbcPhaseColor(idx, !isNight),
    }));
  }, [isNight, phasesCount, scale2.nozzles, scale4.dots]);

  const sweepState = useMemo(
    () => computeSwathSweepState(snapshot, activePass, headXNorm),
    [activePass, headXNorm, snapshot]
  );

  const loadParsedBmp = (raster: ParsedBmpRaster) => {
    const autoTranspose = raster.height > raster.width * 2.4;
    onLoadBmp({
      enabled: true,
      raster,
      polarity: 'auto',
      transposeXY: autoTranspose,
      scalingMode: activeBmp?.scalingMode ?? 'fit_active_zone',
      showUnderlayInVp3: true,
    });
    setBmpError(null);
  };

  const handleLoadBuiltinTemplate = (tplId: string) => {
    const tpl = BUILTIN_BMP_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    try {
      const parsed = parseBmpArrayBuffer(tpl.buildBuffer(), tpl.fileName);
      loadParsedBmp(parsed);
    } catch (err) {
      setBmpError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleBmpFile = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (!(reader.result instanceof ArrayBuffer)) return;
      try {
        const parsed = parseBmpArrayBuffer(reader.result, file.name);
        loadParsedBmp(parsed);
      } catch (err) {
        setBmpError(err instanceof Error ? err.message : String(err));
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleToggleInvertBmp = () => {
    if (!activeBmp) return;
    const eff = resolveEffectiveBmpPolarity(activeBmp.raster, activeBmp.polarity);
    const nextPol: BmpPolarityMode =
      eff === 'dark_is_ink' ? 'bright_is_ink' : 'dark_is_ink';
    onLoadBmp({ ...activeBmp, polarity: nextPol });
  };

  const handleDownloadBmp = () => {
    if (!activeBmp) return;
    const pol = resolveEffectiveBmpPolarity(activeBmp.raster, activeBmp.polarity);
    const buf = encodeSyntheticBmpArrayBuffer({
      width: activeBmp.raster.width,
      height: activeBmp.raster.height,
      bitDepth: 4,
      maxLevel: Math.max(1, quantMaxLevels),
      pixelLevelAt: (x, y) => mapBmpPixelToDpd(activeBmp.raster, x, y, pol, quantMaxLevels),
    });
    const url = URL.createObjectURL(new Blob([buf], { type: 'image/bmp' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = activeBmp.raster.fileName.endsWith('.bmp')
      ? activeBmp.raster.fileName
      : `${activeBmp.raster.fileName}.bmp`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectPassPill = (next: number | 'all') => {
    setPlaying(false);
    activePassRef.current = next;
    setActivePass(next);
    headXRef.current = 1.0;
    setHeadXNorm(1.0);
  };

  const togglePlay = () => {
    if (!playing && activePass === 'all') {
      activePassRef.current = 0;
      setActivePass(0);
      headXRef.current = 0;
      setHeadXNorm(0);
    } else if (!playing && headXNorm >= 0.98) {
      headXRef.current = 0;
      setHeadXNorm(0);
    }
    setPlaying((p) => !p);
  };

  const dWetUm =
    levelingField.meanWetDiameterUm > 0
      ? levelingField.meanWetDiameterUm
      : 2 * scale4.wetFootprintRadiusUm;
  const pitchUm = levelingField.meanPitchUm;
  const { isUnderCoalesced } = computeWetVsPitchSummary(dWetUm, pitchUm);
  const maxPassDrops = Math.max(1, ...scale4.passSummaries.map((s) => s.dropCount));

  const activeLattice = controls.latticeMode === 'hex' ? 'hex' : 'rect';
  const circuitTplId = 'micro_trench_mesa';
  const gradientTplId = 'gradient_staircase';
  const isCircuitBmp = activeBmp?.raster.fileName === 'synthetic_micro_trench_die_4bit.bmp';
  const isGradientBmp = activeBmp?.raster.fileName === 'synthetic_gradient_4bit.bmp';

  const selectChipStyle = (active: boolean): React.CSSProperties =>
    active
      ? {
          backgroundColor: 'var(--accent-soft)',
          borderColor: 'var(--accent)',
          color: 'var(--accent)',
          fontWeight: 600,
        }
      : {
          backgroundColor: 'var(--surface-subtle)',
          borderColor: 'var(--line)',
          color: 'var(--ink-secondary)',
        };

  return (
    <div className="flex-1 min-h-0 flex gap-2.5 overflow-hidden">
      {/* Left Control Rail (266px) — Strictly 4 Pure Printing-Plan Controls + Next CTA */}
      <aside
        className="w-[266px] shrink-0 h-full flex flex-col justify-between overflow-y-auto ojt-scroll rounded-xl border p-2.5 space-y-2"
        style={{
          backgroundColor: 'var(--bg-alt)',
          borderColor: 'var(--line)',
        }}
      >
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-1.5">
            <div className="min-w-0">
              <div className="ojt-eyebrow flex items-center gap-1" style={{ color: 'var(--accent)' }}>
                <Layers className="h-3 w-3 shrink-0" />
                <span className="truncate">{zh ? 'PILLAR 02 · 打印方案' : 'PILLAR 02 · PRINT PLAN'}</span>
              </div>
              <h2 className="ojt-serif-title text-sm truncate" style={{ color: 'var(--ink)' }}>
                {zh ? '点阵拓扑与多趟相位排程' : 'Lattice, Passes & ABC Phase'}
              </h2>
            </div>
            <span className="ojt-pill-accent px-1.5 py-0.5 font-mono text-[10px] font-semibold shrink-0">
              {swathPlan.passCount}P
            </span>
          </div>

          <div className="ojt-card ojt-dock-accent-teal p-2.5 space-y-2.5 text-xs">
            {/* Control 1: Pattern (Rect | Hex | Circuit .bmp | Gradient .bmp | Upload .bmp) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold" style={{ color: 'var(--ink)' }}>
                  {zh ? '1. 打印图案' : '1. Pattern'}
                </span>
                <span className="font-mono text-[10px]" style={{ color: 'var(--muted)' }}>
                  {activeBmp
                    ? '.BMP'
                    : isImportedJob
                      ? 'JOB'
                      : activeLattice === 'hex'
                        ? 'HEX'
                        : 'RECT'}
                </span>
              </div>

              {isImportedJob && controls.importedJob && (
                <div
                  className="rounded border px-2 py-1 flex items-center justify-between gap-1"
                  style={{
                    backgroundColor: 'var(--sand-soft)',
                    borderColor: 'var(--sand-border)',
                  }}
                >
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold truncate" style={{ color: 'var(--sand)' }}>
                    <FileCode2 className="h-3 w-3 shrink-0" />
                    <span className="truncate">{controls.importedJob.job_id}</span>
                  </span>
                  <button
                    type="button"
                    onClick={onClearImportedJob}
                    className="ojt-btn !px-1 !py-0.2 !text-[9.5px] shrink-0"
                  >
                    <Trash2 className="h-2.5 w-2.5" style={{ color: 'var(--alert)' }} />
                    <span>{zh ? '清除' : 'Clear'}</span>
                  </button>
                </div>
              )}

              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    onClearBmp();
                    onChangeControls({ latticeMode: 'rect', importedJob: undefined });
                  }}
                  className="rounded px-2 py-1 text-[10.5px] border transition truncate"
                  style={selectChipStyle(!activeBmp && !isImportedJob && activeLattice === 'rect')}
                >
                  {zh ? '矩形均匀阵 (Rect)' : 'Uniform Rect'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClearBmp();
                    onChangeControls({ latticeMode: 'hex', importedJob: undefined });
                  }}
                  className="rounded px-2 py-1 text-[10.5px] border transition truncate"
                  style={selectChipStyle(!activeBmp && !isImportedJob && activeLattice === 'hex')}
                >
                  {zh ? '六方密排 (Hex)' : 'Hex Close-Pack'}
                </button>
                <button
                  type="button"
                  onClick={() => handleLoadBuiltinTemplate(circuitTplId)}
                  className="rounded px-2 py-1 text-[10.5px] border transition truncate"
                  style={selectChipStyle(isCircuitBmp)}
                >
                  {zh ? '微电路 .bmp' : 'Circuit .bmp'}
                </button>
                <button
                  type="button"
                  onClick={() => handleLoadBuiltinTemplate(gradientTplId)}
                  className="rounded px-2 py-1 text-[10.5px] border transition truncate"
                  style={selectChipStyle(isGradientBmp)}
                >
                  {zh ? '梯度 .bmp' : 'Gradient .bmp'}
                </button>
              </div>

              <label
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handleBmpFile(e.dataTransfer.files?.[0]);
                }}
                className="flex items-center justify-center gap-1 rounded border border-dashed px-2 py-1 text-[10px] cursor-pointer transition hover:opacity-90"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--accent-border)',
                  color: 'var(--accent)',
                }}
              >
                <Upload className="h-3 w-3" />
                <span>{zh ? '上传 / 拖拽 .bmp' : 'Upload / Drop .bmp'}</span>
                <input
                  type="file"
                  accept=".bmp,image/bmp,image/x-bmp"
                  onChange={(e) => handleBmpFile(e.target.files?.[0])}
                  className="hidden"
                />
              </label>

              {activeBmp && (
                <div className="grid grid-cols-3 gap-1">
                  <button
                    type="button"
                    onClick={handleToggleInvertBmp}
                    className="ojt-btn !px-1 !py-0.5 !text-[10px]"
                  >
                    {zh ? '反相' : 'Invert'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onLoadBmp({
                        ...activeBmp,
                        scalingMode:
                          activeBmp.scalingMode === 'fit_active_zone'
                            ? 'physical_pitch'
                            : 'fit_active_zone',
                      })
                    }
                    className="ojt-btn !px-1 !py-0.5 !text-[10px]"
                  >
                    {activeBmp.scalingMode === 'fit_active_zone' ? (zh ? '铺满' : 'Fit') : '1:1'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onLoadBmp({ ...activeBmp, transposeXY: !activeBmp.transposeXY })
                    }
                    className={`ojt-btn !px-1 !py-0.5 !text-[10px] ${activeBmp.transposeXY ? 'ojt-btn-primary' : ''}`}
                  >
                    <RotateCw className="h-2.5 w-2.5" />
                    <span>90°</span>
                  </button>
                </div>
              )}

              {bmpError && (
                <div className="ojt-pill-alert px-2 py-0.5 text-[10px]">{bmpError}</div>
              )}
            </div>

            {/* Control 2: Print Passes (1P | 2P | 4P | 6P) + Target Pitch a Stepper */}
            <div className="space-y-1.5 pt-1.5 border-t" style={{ borderColor: 'var(--line)' }}>
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold" style={{ color: 'var(--ink)' }}>
                  {zh ? '2. 打印趟数' : '2. Passes'}
                </span>
                <span className="font-mono text-[10px]" style={{ color: 'var(--muted)' }}>
                  {swathPlan.basePassCount} × {singleRowMode ? `${rows}R` : '1'} = {swathPlan.passCount}P
                </span>
              </div>

              <div className="grid grid-cols-4 gap-1">
                {PASS_OPTIONS.map((p) => {
                  const active =
                    (controls.passCountOverride ?? swathPlan.basePassCount) === p && !isImportedJob;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() =>
                        onChangeControls({
                          passCountOverride: p,
                          importedJob: undefined,
                        })
                      }
                      className="py-1 rounded font-mono text-[11px] font-semibold border transition"
                      style={
                        active
                          ? {
                              backgroundColor: 'var(--accent)',
                              borderColor: 'var(--accent)',
                              color: 'var(--accent-ink)',
                            }
                          : {
                              backgroundColor: 'var(--surface-subtle)',
                              borderColor: 'var(--line)',
                              color: 'var(--ink-secondary)',
                            }
                      }
                    >
                      {p}P
                    </button>
                  );
                })}
              </div>

              <StepperControl
                label={zh ? '目标点距' : 'Target Pitch'}
                symbol="a"
                value={controls.targetMeanPitchUm ?? Math.round(swathPlan.nominalDropSpacingUm)}
                min={25}
                max={200}
                step={5}
                unit="µm"
                precision={0}
                disabled={Boolean(activeBmp || isImportedJob)}
                valueDisplay={
                  controls.targetMeanPitchUm === undefined
                    ? `Auto (${swathPlan.nominalDropSpacingUm.toFixed(0)}µm)`
                    : `${controls.targetMeanPitchUm.toFixed(0)} µm`
                }
                chips={[
                  {
                    label: 'Auto',
                    value: Math.round(swathPlan.nominalDropSpacingUm),
                    active: controls.targetMeanPitchUm === undefined,
                    onSelect: () =>
                      onChangeControls({
                        targetMeanPitchUm: undefined,
                        importedJob: undefined,
                      }),
                  },
                  { label: '60', value: 60, active: controls.targetMeanPitchUm === 60 },
                  { label: '80', value: 80, active: controls.targetMeanPitchUm === 80 },
                  { label: '100', value: 100, active: controls.targetMeanPitchUm === 100 },
                  { label: '125', value: 125, active: controls.targetMeanPitchUm === 125 },
                ]}
                onChange={(next) =>
                  onChangeControls({
                    targetMeanPitchUm: next,
                    importedJob: undefined,
                  })
                }
              />
            </div>

            {/* Control 3: Row Mode (Dual-Row vs Single-Row Collinear) */}
            <div className="space-y-1 pt-1.5 border-t" style={{ borderColor: 'var(--line)' }}>
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold" style={{ color: 'var(--ink)' }}>
                  {zh ? '3. 单排 / 两排' : '3. Row Mode'}
                </span>
                <span className="font-mono text-[10px]" style={{ color: 'var(--muted)' }}>
                  {rows}R · {preset.geometry.native_npi} NPI
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => onChangeControls({ rowMode: 'dual_row', importedJob: undefined })}
                  className="py-1 px-1.5 rounded text-[10.5px] border transition truncate"
                  style={selectChipStyle(!singleRowMode)}
                >
                  {rows === 2
                    ? zh ? '两排交错 (Dual)' : 'Dual-Row'
                    : zh ? `${rows}排交错 (Multi)` : `Multi-Row (${rows}R)`}
                </button>
                <button
                  type="button"
                  disabled={rows <= 1}
                  onClick={() =>
                    onChangeControls({ rowMode: 'single_row_collinear', importedJob: undefined })
                  }
                  className={`py-1 px-1.5 rounded text-[10.5px] border transition truncate ${
                    rows <= 1 ? 'opacity-40 cursor-not-allowed' : ''
                  }`}
                  style={selectChipStyle(singleRowMode)}
                >
                  {zh ? '单排共线 (Single)' : 'Single-Row'}
                </button>
              </div>
            </div>

            {/* Control 4: ABC Phase Channels */}
            <div className="space-y-1 pt-1.5 border-t" style={{ borderColor: 'var(--line)' }}>
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold" style={{ color: 'var(--ink)' }}>
                  {zh ? '4. ABC 相位口' : '4. ABC Phase Channels'}
                </span>
                <span className="font-mono text-[10px]" style={{ color: 'var(--muted)' }}>
                  {phasesCount}Φ
                </span>
              </div>

              <label className="ojt-subcard flex items-center justify-between gap-2 px-2 py-1 cursor-pointer">
                <span className="text-[10.5px] font-medium" style={{ color: 'var(--ink)' }}>
                  {zh ? 'ABC 三相补偿' : 'ABC Phase Comp'}
                </span>
                <input
                  type="checkbox"
                  checked={abcEnabled}
                  onChange={(e) =>
                    onChangeControls({ abcPhaseCompensation: e.target.checked })
                  }
                  className="h-3.5 w-3.5 rounded cursor-pointer"
                  style={{ accentColor: 'var(--accent)' }}
                />
              </label>

              <label className="ojt-subcard flex items-center justify-between gap-2 px-2 py-1 cursor-pointer">
                <span className="text-[10.5px] font-medium" style={{ color: 'var(--ink)' }}>
                  {zh ? '同排相位隔离 (0-Wall)' : 'Phase-Isolated (0-Wall)'}
                </span>
                <input
                  type="checkbox"
                  checked={controls.phaseIsolatedFiring}
                  onChange={(e) =>
                    onChangeControls({ phaseIsolatedFiring: e.target.checked })
                  }
                  className="h-3.5 w-3.5 rounded cursor-pointer"
                  style={{ accentColor: 'var(--sage)' }}
                />
              </label>

              <button
                type="button"
                onClick={() => setColorByPhase((v) => !v)}
                className="w-full rounded px-2 py-1 text-[10.5px] border flex items-center justify-between transition"
                style={selectChipStyle(colorByPhase)}
              >
                <span className="inline-flex items-center gap-1">
                  <Palette className="h-3 w-3" />
                  <span>{zh ? '画布 A/B/C 相位着色' : 'Color Drops by A/B/C'}</span>
                </span>
                <span className="font-mono text-[9.5px]">{colorByPhase ? 'ON' : 'OFF'}</span>
              </button>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onNextStage}
          className="ojt-btn ojt-btn-primary w-full py-2 text-xs font-semibold justify-between px-3 shrink-0"
        >
          <span>{zh ? '下一步：铺展与流平' : 'Next: Spread & Level'}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </aside>

      {/* Hero Workspace: 8-Col Swath Player + 4-Col Inherited Summary & Phase/BMP Distribution */}
      <div className="flex-1 min-w-0 min-h-0 grid grid-cols-12 gap-2">
        {/* Main Pass-by-Pass Swath Player */}
        <section className="col-span-8 min-h-0 ojt-card flex flex-col overflow-hidden">
          <div className="ojt-viewport-head shrink-0 flex items-center justify-between gap-2 px-3 py-1.5">
            <span className="ojt-eyebrow truncate">
              {zh ? '逐趟打印路径回放器 (SWATH PLAYER)' : 'PASS-BY-PASS SWATH PLAYER'}
            </span>
            <div className="flex items-center gap-1 text-[10.5px] shrink-0">
              <button
                type="button"
                onClick={() => setColorByPhase((v) => !v)}
                className={`ojt-btn !px-1.5 !py-0.5 !text-[10px] ${colorByPhase ? 'ojt-btn-primary' : ''}`}
              >
                <Palette className="h-3 w-3" />
                <span>A/B/C</span>
              </button>
              <button
                type="button"
                onClick={() => setShowUnderlay((v) => !v)}
                className={`ojt-btn !px-1.5 !py-0.5 !text-[10px] ${showUnderlay ? 'ojt-btn-primary' : ''}`}
              >
                <ImageIcon className="h-3 w-3" />
                <span>{zh ? '底图' : 'Underlay'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowZones((v) => !v)}
                className={`ojt-btn !px-1.5 !py-0.5 !text-[10px] ${showZones ? 'ojt-btn-primary' : ''}`}
              >
                <Shield className="h-3 w-3" />
                <span>{zh ? '边界' : 'Zones'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowArrows((v) => !v)}
                className={`ojt-btn !px-1.5 !py-0.5 !text-[10px] ${showArrows ? 'ojt-btn-primary' : ''}`}
              >
                <Eye className="h-3 w-3" />
                <span>{zh ? '箭头' : 'Arrows'}</span>
              </button>
            </div>
          </div>

          <div
            className="shrink-0 border-b px-2.5 py-1.5 flex items-center justify-between gap-2 overflow-x-auto"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--line)',
            }}
          >
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={togglePlay}
                className="ojt-btn ojt-btn-primary !px-2 !py-0.5 !text-[10.5px]"
              >
                {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                <span>{playing ? (zh ? '暂停' : 'Pause') : zh ? '扫掠' : 'Play'}</span>
              </button>
              <button
                type="button"
                onClick={() => selectPassPill('all')}
                className="px-2 py-0.5 rounded text-[10.5px] font-medium border transition"
                style={
                  activePass === 'all'
                    ? {
                        backgroundColor: 'var(--surface)',
                        borderColor: 'var(--accent)',
                        color: 'var(--accent)',
                        fontWeight: 600,
                      }
                    : {
                        backgroundColor: 'transparent',
                        borderColor: 'var(--line)',
                        color: 'var(--muted)',
                      }
                }
              >
                All
              </button>
              {swathPlan.passes.map((p, idx) => {
                const isCurr = activePass === idx;
                return (
                  <button
                    key={p.passIndex}
                    type="button"
                    onClick={() => selectPassPill(idx)}
                    className="px-1.5 py-0.5 rounded font-mono text-[10px] font-medium border transition"
                    style={
                      isCurr
                        ? {
                            backgroundColor: 'var(--accent-soft)',
                            borderColor: 'var(--accent)',
                            color: 'var(--accent)',
                            fontWeight: 700,
                          }
                        : {
                            backgroundColor: 'var(--surface)',
                            borderColor: 'var(--line)',
                            color: 'var(--ink-secondary)',
                          }
                    }
                  >
                    P{idx + 1}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 text-[10px] font-mono ojt-tabular shrink-0" style={{ color: 'var(--muted)' }}>
              <span>
                {activePass === 'all' ? scale4.dots.length : sweepState.dropCount} {zh ? '点' : 'drops'}
              </span>
              <span>·</span>
              <span>
                {zh ? '覆盖' : 'Cov'} <strong style={{ color: 'var(--sage)' }}>{sweepState.cumulativeCoveragePct.toFixed(1)}%</strong>
              </span>
            </div>
          </div>

          <canvas ref={swathCanvasRef} className="w-full flex-1 min-h-0" />

          <div
            className="shrink-0 border-t px-3 py-1.5 grid grid-cols-4 gap-2 text-[10.5px] font-mono ojt-tabular"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--line)',
            }}
          >
            <div>
              <span className="text-[9.5px] block font-sans" style={{ color: 'var(--muted)' }}>
                {zh ? '单场耗时' : 'Field Cycle'}
              </span>
              <strong style={{ color: 'var(--accent)' }}>{scale4.fieldCycleTimeS.toFixed(2)} s</strong>
            </div>
            <div>
              <span className="text-[9.5px] block font-sans" style={{ color: 'var(--muted)' }}>
                {zh ? '活跃喷孔区间' : 'Active Span'}
              </span>
              <strong style={{ color: 'var(--ink)' }}>
                #{sweepState.activeNozzleMin}–#{sweepState.activeNozzleMax}
              </strong>
            </div>
            <div>
              <span className="text-[9.5px] block font-sans" style={{ color: 'var(--muted)' }}>
                {zh ? '歧管掉量' : 'Manifold Droop'}
              </span>
              <strong style={{ color: scale2.peakVolumeDroopPct > 12 ? 'var(--alert)' : 'var(--sage)' }}>
                -{scale2.peakVolumeDroopPct.toFixed(1)}%
              </strong>
            </div>
            <div>
              <span className="text-[9.5px] block font-sans" style={{ color: 'var(--muted)' }}>
                {zh ? '亚像素 Δy' : 'Subpixel Δy'}
              </span>
              <strong style={{ color: 'var(--ink)' }}>
                {sweepState.passDesc.subpixelShiftUm.toFixed(1)} µm
              </strong>
            </div>
          </div>
        </section>

        {/* Right Companion Column: Inherited & Compiled Swath Summary + Phase / BMP Distribution */}
        <div className="col-span-4 min-h-0 flex flex-col gap-2">
          {/* Card 1: Inherited & Compiled Swath Summary */}
          <section className="shrink-0 ojt-card p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="ojt-eyebrow">
                {zh ? '继承参数与编译摘要' : 'INHERITED & COMPILED SWATH'}
              </span>
              <span
                className={`px-1.5 py-0.5 text-[10px] font-mono font-semibold ${
                  isUnderCoalesced ? 'ojt-pill-sand' : 'ojt-pill-sage'
                }`}
              >
                {isUnderCoalesced
                  ? zh ? '2R < a 未并合预警' : '2R < a Uncoalesced'
                  : zh ? '2R ≥ a 可并合' : '2R ≥ a Coalesced'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1.5 font-mono ojt-tabular text-[10.5px]">
              <div className="ojt-subcard px-2 py-1.5">
                <span className="text-[9.5px] block font-sans" style={{ color: 'var(--muted)' }}>
                  {zh ? '上游微滴/工作距' : 'Upstream V/H₀'}
                </span>
                <strong style={{ color: 'var(--ink)' }}>
                  {scale1.idealCoalescedVolumePl.toFixed(1)}pL · {controls.baseStandoffMm.toFixed(2)}mm
                </strong>
              </div>
              <div className="ojt-subcard px-2 py-1.5">
                <span className="text-[9.5px] block font-sans" style={{ color: 'var(--muted)' }}>
                  {zh ? '点阵与实测 a' : 'Lattice & Real a'}
                </span>
                <strong style={{ color: 'var(--accent)' }}>
                  {swathPlan.latticeMode === 'hex' ? 'Hex' : 'Rect'} · {pitchUm.toFixed(0)}µm
                </strong>
              </div>
              <div className="ojt-subcard px-2 py-1.5">
                <span className="text-[9.5px] block font-sans" style={{ color: 'var(--muted)' }}>
                  {zh ? '趟数/趟间间隔' : 'Passes / Δt_pass'}
                </span>
                <strong style={{ color: 'var(--ink)' }}>
                  {swathPlan.passCount}P · {(scale4.interPassDelayS * 1000).toFixed(0)}ms
                </strong>
              </div>
              <div className="ojt-subcard px-2 py-1.5">
                <span className="text-[9.5px] block font-sans" style={{ color: 'var(--muted)' }}>
                  {zh ? '湿斑直径 2R' : 'Wet Diam 2R'}
                </span>
                <strong style={{ color: isUnderCoalesced ? 'var(--sand)' : 'var(--sage)' }}>
                  {dWetUm.toFixed(0)} µm
                </strong>
              </div>
              <div className="ojt-subcard px-2 py-1.5">
                <span className="text-[9.5px] block font-sans" style={{ color: 'var(--muted)' }}>
                  {zh ? '预测湿膜 h_wet' : 'Pred Wet h_wet'}
                </span>
                <strong style={{ color: 'var(--ink)' }}>
                  {levelingField.hRefNm.toFixed(0)} nm
                </strong>
              </div>
              <div className="ojt-subcard px-2 py-1.5">
                <span className="text-[9.5px] block font-sans" style={{ color: 'var(--muted)' }}>
                  {zh ? '交叉干扰违例' : 'Crosstalk Viol'}
                </span>
                <strong style={{ color: scale2.crosstalkViolationCount > 0 ? 'var(--alert)' : 'var(--sage)' }}>
                  {scale2.crosstalkViolationCount}
                </strong>
              </div>
            </div>
          </section>

          {/* Card 2: Inline BMP Preview+Hist OR A/B/C Phase & Per-Pass Distribution */}
          <section className="flex-1 min-h-0 ojt-card p-2.5 flex flex-col gap-2 overflow-hidden">
            <div className="flex items-center justify-between shrink-0">
              <span className="ojt-eyebrow flex items-center gap-1">
                <BarChart3 className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                <span>
                  {activeBmp && bmpSummary
                    ? zh ? 'BMP 灰阶量化分布' : 'BMP QUANTIZATION & HISTOGRAM'
                    : zh ? 'A/B/C 相位口与逐趟点数分布' : 'ABC PHASE & PER-PASS DISTRIBUTION'}
                </span>
              </span>
              {activeBmp && (
                <button
                  type="button"
                  onClick={handleDownloadBmp}
                  className="inline-flex items-center gap-1 text-[10px] font-mono hover:underline"
                  style={{ color: 'var(--accent)' }}
                >
                  <Download className="h-3 w-3" />
                  <span>.bmp</span>
                </button>
              )}
            </div>

            {activeBmp && bmpSummary ? (
              <div className="flex-1 min-h-0 flex flex-col justify-between gap-1.5 overflow-y-auto ojt-scroll">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className="truncate max-w-[160px]" style={{ color: 'var(--ink)' }}>
                    {bmpSummary.fileName}
                  </span>
                  <span style={{ color: 'var(--accent)' }}>
                    {bmpSummary.effectiveCols}×{bmpSummary.effectiveRows} · {bmpSummary.inkCoveragePct.toFixed(0)}%
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div
                    className="rounded border p-1 flex flex-col items-center gap-0.5"
                    style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--line)' }}
                  >
                    <span className="text-[9px] font-mono" style={{ color: 'var(--muted)' }}>
                      {zh ? '原图灰度' : 'Raw'}
                    </span>
                    <canvas
                      ref={rawBmpCanvasRef}
                      className="rounded border max-w-full"
                      style={{ borderColor: 'var(--line)', imageRendering: 'pixelated' }}
                    />
                  </div>
                  <div
                    className="rounded border p-1 flex flex-col items-center gap-0.5"
                    style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--line)' }}
                  >
                    <span className="text-[9px] font-mono" style={{ color: 'var(--accent)' }}>
                      0..{quantMaxLevels} dpd
                    </span>
                    <canvas
                      ref={dpdBmpCanvasRef}
                      className="rounded border max-w-full"
                      style={{ borderColor: 'var(--line)', imageRendering: 'pixelated' }}
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  {dpdHistogramData.slice(0, visibleMaxDpd + 1).map((item) => (
                    <div key={item.dpd} className="flex items-center gap-1.5 text-[10px] font-mono ojt-tabular">
                      <span className="w-9 shrink-0" style={{ color: 'var(--ink-secondary)' }}>
                        {item.dpd} dpd
                      </span>
                      <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--surface-subtle)' }}>
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.min(100, item.pct)}%`,
                            backgroundColor:
                              item.dpd === 0
                                ? 'var(--line-strong)'
                                : item.dpd >= 3
                                  ? 'var(--sage)'
                                  : 'var(--accent)',
                          }}
                        />
                      </div>
                      <span className="w-12 text-right shrink-0" style={{ color: 'var(--muted)' }}>
                        {item.pct.toFixed(0)}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex-1 min-h-0 flex flex-col justify-between gap-2 overflow-y-auto ojt-scroll">
                {/* A/B/C Active-Nozzle & Fired-Drop Distribution */}
                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold" style={{ color: 'var(--muted)' }}>
                    {zh ? '相位口活跃喷孔与落点占比' : 'Active Nozzles & Drops by Phase'}
                  </div>
                  {phaseStats.map((st) => (
                    <div key={st.label} className="flex items-center gap-2 text-[10px] font-mono ojt-tabular">
                      <span
                        className="w-6 shrink-0 font-bold text-center rounded py-0.2"
                        style={{
                          color: st.color,
                          backgroundColor: 'var(--surface-subtle)',
                        }}
                      >
                        {st.label}
                      </span>
                      <div className="flex-1 h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--surface-subtle)' }}>
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${Math.min(100, st.dotPct)}%`,
                            backgroundColor: st.color,
                          }}
                        />
                      </div>
                      <span className="w-24 text-right shrink-0" style={{ color: 'var(--ink-secondary)' }}>
                        {st.activeNozzles}/{st.totalNozzles}孔 · {st.dotPct.toFixed(0)}%
                      </span>
                    </div>
                  ))}
                </div>

                {/* Per-Pass Drop Distribution Bars */}
                <div className="space-y-1 pt-1.5 border-t" style={{ borderColor: 'var(--line)' }}>
                  <div className="text-[10px] font-semibold" style={{ color: 'var(--muted)' }}>
                    {zh ? '各趟次落点数与累计覆盖' : 'Per-Pass Drop Distribution'}
                  </div>
                  {scale4.passSummaries.map((ps) => {
                    const widthPct = (ps.dropCount / maxPassDrops) * 100;
                    return (
                      <div key={ps.passIndex} className="flex items-center gap-1.5 text-[10px] font-mono ojt-tabular">
                        <span className="w-12 shrink-0" style={{ color: 'var(--ink-secondary)' }}>
                          P{ps.passIndex + 1} {ps.direction}
                        </span>
                        <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--surface-subtle)' }}>
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.min(100, widthPct)}%`,
                              backgroundColor: ps.direction === '+X' ? 'var(--accent)' : 'var(--sage)',
                            }}
                          />
                        </div>
                        <span className="w-16 text-right shrink-0" style={{ color: 'var(--muted)' }}>
                          {ps.dropCount} ({ps.cumulativeCoveragePct.toFixed(0)}%)
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};

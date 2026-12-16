import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  BarChart3,
  Download,
  Eye,
  FileCode2,
  Image as ImageIcon,
  Layers,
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
  DpdLevel,
  ParsedBmpRaster,
  StrategyTag,
  TwinControlState,
} from '../../contracts/index.ts';
import {
  mapBmpPixelToDpd,
  maxDpdForBpp,
  resolveEffectiveBmpPolarity,
  runThreeStrategyBenchmark,
} from '../../domains/index.ts';
import {
  BUILTIN_BMP_TEMPLATES,
  encodeSyntheticBmpArrayBuffer,
  parseBmpArrayBuffer,
} from '../../utils/bmpCodec.ts';
import { getCanvasPalette, type Language } from '../../utils/themeAndI18n.ts';
import {
  computeSwathSweepState,
  renderSwathPlayerCanvas,
  resolveBmpQuantMaxLevels,
  resolveEdgeGuardStrategyTransition,
  resolveHistogramVisibleMaxDpd,
} from '../viewports/swathPlayerRenderer';

export interface Stage2PlanProps {
  snapshot: CoupledTwinSnapshot;
  controls: TwinControlState;
  onChangeControls: (patch: Partial<TwinControlState>) => void;
  onSelectStrategy: (strategy: StrategyTag) => void;
  onLoadBmp: (config: BmpSimulationConfig) => void;
  onClearBmp: () => void;
  onClearImportedJob: () => void;
  onNextStage: () => void;
  lang: Language;
  isNight: boolean;
}

const DPD_COLORS_LIGHT = ['#f4f8f8', '#9cc6cf', '#4c8c99', '#205b6d', '#366863', '#8b6a4e', '#9e3f44'];
const DPD_COLORS_DARK = ['#122730', '#2b5d68', '#4f959f', '#8bcac8', '#a5d1c2', '#dbb99c', '#e78e87'];

export const Stage2Plan: React.FC<Stage2PlanProps> = ({
  snapshot,
  controls,
  onChangeControls,
  onSelectStrategy,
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
  const [bmpError, setBmpError] = useState<string | null>(null);

  const zh = lang === 'zh';
  const resolvedTheme = isNight ? 'dark' : 'light';
  const { preset, swathPlan, scale2, scale4, bmpSummary } = snapshot;
  const rows = Math.max(1, preset.geometry.rows);
  const singleRowMode = rows > 1 && controls.rowMode === 'single_row_collinear';
  const isImportedJob = swathPlan.patternSource === 'imported_job' && Boolean(controls.importedJob);
  const activeBmp = controls.bmpConfig?.enabled ? controls.bmpConfig : undefined;

  // Clamp activePass when passCount changes
  useEffect(() => {
    if (activePass !== 'all' && activePass >= swathPlan.passCount) {
      const next = Math.max(0, swathPlan.passCount - 1);
      setActivePass(next);
      activePassRef.current = next;
    }
  }, [activePass, swathPlan.passCount]);

  // Animated pass-by-pass printhead sweep loop (decoupled from activePass/headXNorm state)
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
        });
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [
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

  // Paused static redraw synced to activePass & headXNorm
  useEffect(() => {
    if (playing) return;
    activePassRef.current = activePass;
    headXRef.current = headXNorm;
    const canvas = swathCanvasRef.current;
    if (!canvas) return;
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
    });
  }, [
    activePass,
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

  // Inline BMP preview canvases aligned with bmpSwathCompiler quantization
  const quantMaxLevels = useMemo(
    () => resolveBmpQuantMaxLevels(controls, preset),
    [controls, preset]
  );

  useEffect(() => {
    if (!activeBmp) return;
    const { raster, transposeXY, polarity } = activeBmp;
    const effW = transposeXY ? raster.height : raster.width;
    const effH = transposeXY ? raster.width : raster.height;
    const resolvedPol = resolveEffectiveBmpPolarity(raster, polarity);

    const drawMini = (canvas: HTMLCanvasElement | null, mode: 'raw' | 'dpd') => {
      if (!canvas) return;
      const scale = Math.min(130 / Math.max(1, effW), 88 / Math.max(1, effH));
      const cw = Math.max(40, Math.round(effW * scale));
      const ch = Math.max(36, Math.round(effH * scale));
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

  // Live 3-Strategy Comparison (always evaluates synthetic/BMP compilation cleanly)
  const strategyRows = useMemo(
    () =>
      runThreeStrategyBenchmark(preset, {
        ...controls,
        importedJob: undefined,
      }),
    [controls, preset]
  );

  // Quantized 0..N dpd histogram across active source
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

  const strategyButtonCopy = (s: StrategyTag) => {
    if (s === 'fine_multipass') return zh ? '精细多趟' : 'Fine Multi-Pass';
    if (s === 'fast_singlepass') return zh ? '高速单趟' : 'Fast Single-Pass';
    return zh ? '分区锁边混合' : 'Hybrid Edge-Lock';
  };

  const isGuardLocked =
    controls.strategy === 'hybrid_edge_lock' || controls.strategy === 'fine_multipass';

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0">
      {/* Left Control Rail (~304px) — Strictly 6 Core Plan Controls */}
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
              <div className="ojt-eyebrow flex items-center gap-1.5" style={{ color: 'var(--accent)' }}>
                <Layers className="h-3 w-3" />
                <span>{zh ? 'PILLAR 02 · 打印方案' : 'PILLAR 02 · PRINT PLAN'}</span>
              </div>
              <h2 className="ojt-serif-title text-base mt-0.5" style={{ color: 'var(--ink)' }}>
                {zh ? '版图编译与多趟规划' : 'Pattern & Swath Compilation'}
              </h2>
            </div>
            <span className="ojt-pill-accent px-2 py-0.5 font-mono text-[10.5px] font-semibold shrink-0">
              {swathPlan.passCount} {zh ? '趟' : 'P'}
            </span>
          </div>

          <div className="ojt-card ojt-dock-accent-teal p-3 space-y-3 text-xs">
            {/* Control 1: Inline Pattern Source */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold" style={{ color: 'var(--ink)' }}>
                  {zh ? '1. 图案来源 (Inline)' : '1. Pattern Source'}
                </span>
                {activeBmp && (
                  <span className="ojt-pill-sage px-1.5 py-0.2 font-mono text-[10px]">
                    .BMP
                  </span>
                )}
              </div>

              {isImportedJob && controls.importedJob && (
                <div
                  className="rounded-lg border p-2 space-y-1.5"
                  style={{
                    backgroundColor: 'var(--sand-soft)',
                    borderColor: 'var(--sand-border)',
                  }}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="inline-flex items-center gap-1 font-semibold text-[11px]" style={{ color: 'var(--sand)' }}>
                      <FileCode2 className="h-3.5 w-3.5" />
                      <span>{zh ? '外部工单回放中' : 'Imported Job Active'}</span>
                    </span>
                    <button
                      type="button"
                      onClick={onClearImportedJob}
                      className="ojt-btn !px-1.5 !py-0.5 !text-[10px]"
                    >
                      <Trash2 className="h-3 w-3" style={{ color: 'var(--alert)' }} />
                      <span>{zh ? '清除' : 'Clear'}</span>
                    </button>
                  </div>
                  <div className="font-mono text-[10px] truncate" style={{ color: 'var(--ink)' }}>
                    {controls.importedJob.job_id} ({controls.importedJob.passes.length} passes)
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  onClearBmp();
                  if (isImportedJob) onClearImportedJob();
                }}
                className="w-full rounded-md px-2.5 py-1.5 text-left text-[11px] font-medium border transition"
                style={
                  !activeBmp && !isImportedJob
                    ? {
                        backgroundColor: 'var(--accent-soft)',
                        borderColor: 'var(--accent)',
                        color: 'var(--accent)',
                      }
                    : {
                        backgroundColor: 'var(--surface-subtle)',
                        borderColor: 'var(--line)',
                        color: 'var(--ink-secondary)',
                      }
                }
              >
                {zh ? '合成深浅槽功能场 (Synthetic)' : 'Synthetic Trench / Mesa Die'}
              </button>

              <div className="grid grid-cols-3 gap-1">
                {BUILTIN_BMP_TEMPLATES.map((tpl, idx) => {
                  const selected = activeBmp?.raster.fileName === tpl.fileName;
                  const shortLabels = zh
                    ? ['微电路', '偏航尺', '压降场']
                    : ['Circuit', 'Chirp', 'Droop'];
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        try {
                          const parsed = parseBmpArrayBuffer(tpl.buildBuffer(), tpl.fileName);
                          loadParsedBmp(parsed);
                        } catch (err) {
                          setBmpError(err instanceof Error ? err.message : String(err));
                        }
                      }}
                      className="rounded-md px-1.5 py-1 text-[10.5px] font-medium border transition truncate"
                      style={
                        selected
                          ? {
                              backgroundColor: 'var(--accent-soft)',
                              borderColor: 'var(--accent)',
                              color: 'var(--accent)',
                            }
                          : {
                              backgroundColor: 'var(--surface-subtle)',
                              borderColor: 'var(--line)',
                              color: 'var(--ink-secondary)',
                            }
                      }
                      title={zh ? tpl.titleZh : tpl.titleEn}
                    >
                      {shortLabels[idx]} .bmp
                    </button>
                  );
                })}
              </div>

              <label
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handleBmpFile(e.dataTransfer.files?.[0]);
                }}
                className="flex items-center justify-center gap-1.5 rounded-md border border-dashed px-2 py-1.5 text-[10.5px] cursor-pointer transition hover:opacity-90"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--accent-border)',
                  color: 'var(--accent)',
                }}
              >
                <Upload className="h-3 w-3" />
                <span>{zh ? '拖拽或上传本地 .BMP' : 'Drop / Upload .BMP'}</span>
                <input
                  type="file"
                  accept=".bmp,image/bmp,image/x-bmp"
                  onChange={(e) => handleBmpFile(e.target.files?.[0])}
                  className="hidden"
                />
              </label>

              {activeBmp && (
                <div className="grid grid-cols-3 gap-1 pt-0.5">
                  <button
                    type="button"
                    onClick={handleToggleInvertBmp}
                    className="ojt-btn !px-1.5 !py-1 !text-[10px]"
                    title={zh ? '反转黑白墨水极性' : 'Invert ink polarity'}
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
                    className="ojt-btn !px-1.5 !py-1 !text-[10px]"
                    title={zh ? '切换铺满打印区或1:1物理节距' : 'Toggle Fit Die vs 1:1 physical pitch'}
                  >
                    {activeBmp.scalingMode === 'fit_active_zone'
                      ? zh ? '铺满' : 'Fit'
                      : '1:1'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onLoadBmp({ ...activeBmp, transposeXY: !activeBmp.transposeXY })
                    }
                    className={`ojt-btn !px-1.5 !py-1 !text-[10px] ${activeBmp.transposeXY ? 'ojt-btn-primary' : ''}`}
                    title={zh ? '90° 转置扫描与喷排轴' : 'Transpose X/Y 90°'}
                  >
                    <RotateCw className="h-2.5 w-2.5" />
                    <span>90°</span>
                  </button>
                </div>
              )}

              {bmpError && (
                <div className="ojt-pill-alert px-2 py-1 text-[10px]">{bmpError}</div>
              )}
            </div>

            {/* Control 2: Swath Strategy */}
            <div className="space-y-1">
              <div className="font-semibold" style={{ color: 'var(--ink)' }}>
                {zh ? '2. 打印路径策略' : '2. Swath Strategy'}
              </div>
              <div className="grid grid-cols-1 gap-1">
                {(['fine_multipass', 'fast_singlepass', 'hybrid_edge_lock'] as const).map((s) => {
                  const active = controls.strategy === s && !isImportedJob;
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => onSelectStrategy(s)}
                      className="rounded-md px-2.5 py-1.5 text-left text-[11px] font-medium border flex items-center justify-between transition"
                      style={
                        active
                          ? {
                              backgroundColor: 'var(--accent-soft)',
                              borderColor: 'var(--accent)',
                              color: 'var(--accent)',
                            }
                          : {
                              backgroundColor: 'var(--surface-subtle)',
                              borderColor: 'var(--line)',
                              color: 'var(--ink-secondary)',
                            }
                      }
                    >
                      <span>{strategyButtonCopy(s)}</span>
                      <span className="font-mono text-[10px]" style={{ color: 'var(--muted)' }}>
                        {s === 'fine_multipass' ? '4× 1dpd' : s === 'fast_singlepass' ? '1× 4dpd' : '2× Lock'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Control 3: Grayscale Bit-Depth bpp */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold" style={{ color: 'var(--ink)' }}>
                  {zh ? '3. 数据灰阶位深' : '3. Grayscale Bit Depth'}
                </span>
                <span className="font-mono text-[10px]" style={{ color: 'var(--muted)' }}>
                  {controls.bppMode} bpp
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {([1, 2, 4] as const).map((mode) => {
                  const active = controls.bppMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() =>
                        onChangeControls({
                          bppMode: mode,
                          dpd: Math.min(
                            controls.dpd,
                            maxDpdForBpp(mode, preset.waveform.palette_dpd)
                          ) as DpdLevel,
                          importedJob: undefined,
                        })
                      }
                      className="py-1 rounded-md font-mono text-[11px] font-semibold border transition"
                      style={
                        active
                          ? {
                              backgroundColor: 'var(--accent-soft)',
                              borderColor: 'var(--accent)',
                              color: 'var(--accent)',
                            }
                          : {
                              backgroundColor: 'var(--surface-subtle)',
                              borderColor: 'var(--line)',
                              color: 'var(--muted)',
                            }
                      }
                    >
                      {mode} bpp
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Control 4: Row Compilation Mode */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold" style={{ color: 'var(--ink)' }}>
                  {zh ? '4. 喷排编译模式' : '4. Row Compilation'}
                </span>
                <span className="font-mono text-[10px]" style={{ color: 'var(--muted)' }}>
                  {rows}R · {preset.geometry.native_npi} NPI
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => onChangeControls({ rowMode: 'dual_row', importedJob: undefined })}
                  className="py-1 px-2 rounded-md text-[10.5px] font-medium border transition"
                  style={
                    !singleRowMode
                      ? {
                          backgroundColor: 'var(--accent-soft)',
                          borderColor: 'var(--accent)',
                          color: 'var(--accent)',
                        }
                      : {
                          backgroundColor: 'var(--surface-subtle)',
                          borderColor: 'var(--line)',
                          color: 'var(--muted)',
                        }
                  }
                >
                  {zh ? `${rows}排交错 (1×)` : `Multi-Row (${rows}R)`}
                </button>
                <button
                  type="button"
                  disabled={rows <= 1}
                  onClick={() =>
                    onChangeControls({ rowMode: 'single_row_collinear', importedJob: undefined })
                  }
                  className={`py-1 px-2 rounded-md text-[10.5px] font-medium border transition ${
                    rows <= 1 ? 'opacity-40 cursor-not-allowed' : ''
                  }`}
                  style={
                    singleRowMode
                      ? {
                          backgroundColor: 'var(--sage-soft)',
                          borderColor: 'var(--sage)',
                          color: 'var(--sage)',
                        }
                      : {
                          backgroundColor: 'var(--surface-subtle)',
                          borderColor: 'var(--line)',
                          color: 'var(--muted)',
                        }
                  }
                >
                  {zh ? `单排共线 (${rows}×)` : `Collinear (${rows}×)`}
                </button>
              </div>
            </div>

            {/* Control 5: Quasi-Periodic Anti-Moiré */}
            <label className="ojt-subcard flex items-center justify-between gap-2 px-2.5 py-2 cursor-pointer">
              <div>
                <div className="font-semibold text-[11px]" style={{ color: 'var(--ink)' }}>
                  {zh ? '5. 准周期去莫尔条纹' : '5. Quasi-Periodic Anti-Moiré'}
                </div>
                <div className="text-[10px] font-mono" style={{ color: 'var(--muted)' }}>
                  {zh ? '拍频对比度' : 'Moiré'} {scale4.moireContrastPct.toFixed(1)}%
                </div>
              </div>
              <input
                type="checkbox"
                checked={controls.moireFreeStepping}
                onChange={(e) =>
                  onChangeControls({
                    moireFreeStepping: e.target.checked,
                    importedJob: undefined,
                  })
                }
                className="h-4 w-4 rounded cursor-pointer"
                style={{ accentColor: 'var(--accent)' }}
              />
            </label>

            {/* Control 6: Edge Guard Band Locking */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold" style={{ color: 'var(--ink)' }}>
                  {zh ? '6. 边缘保护带锁边' : '6. Edge Guard Band'}
                </span>
                <span
                  className="font-mono text-[10px]"
                  style={{ color: scale4.keepoutOverhangUm > 0.5 ? 'var(--alert)' : 'var(--sage)' }}
                >
                  {scale4.keepoutOverhangUm <= 0.5
                    ? zh ? '0 µm 锁定' : '0 µm Locked'
                    : `+${scale4.keepoutOverhangUm.toFixed(1)} µm`}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    const next = resolveEdgeGuardStrategyTransition(
                      controls.strategy,
                      'auto_locked',
                      isImportedJob
                    );
                    if (next) onSelectStrategy(next);
                  }}
                  className="py-1 px-2 rounded-md text-[10.5px] font-medium border transition"
                  title={
                    zh
                      ? '边缘保护带已锁定（仅在均一高速或非锁边模式下切换为 Hybrid Edge-Lock）'
                      : 'Edge guard band locked (switches from Uniform Fast-Fill to Hybrid Edge-Lock)'
                  }
                  style={
                    isGuardLocked
                      ? {
                          backgroundColor: 'var(--sage-soft)',
                          borderColor: 'var(--sage)',
                          color: 'var(--sage)',
                        }
                      : {
                          backgroundColor: 'var(--surface-subtle)',
                          borderColor: 'var(--line)',
                          color: 'var(--muted)',
                        }
                  }
                >
                  {controls.strategy === 'fine_multipass' && !isImportedJob
                    ? zh ? '锁边 (Fine 1dpd)' : 'Locked (Fine)'
                    : zh ? '锁边 (Hybrid)' : 'Edge-Lock (Hybrid)'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = resolveEdgeGuardStrategyTransition(
                      controls.strategy,
                      'uniform',
                      isImportedJob
                    );
                    if (next) onSelectStrategy(next);
                  }}
                  className="py-1 px-2 rounded-md text-[10.5px] font-medium border transition"
                  title={
                    zh
                      ? '切换为高速单趟均一铺设（关闭边缘保护带降滴）'
                      : 'Switch to Fast Single-Pass uniform fill (no edge guard collar)'
                  }
                  style={
                    !isGuardLocked
                      ? {
                          backgroundColor: 'var(--sand-soft)',
                          borderColor: 'var(--sand)',
                          color: 'var(--sand)',
                        }
                      : {
                          backgroundColor: 'var(--surface-subtle)',
                          borderColor: 'var(--line)',
                          color: 'var(--muted)',
                        }
                  }
                >
                  {zh ? '均一铺设 (Fast)' : 'Uniform (Fast)'}
                </button>
              </div>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onNextStage}
          className="ojt-btn ojt-btn-primary w-full py-2.5 text-xs font-semibold justify-between px-3.5"
        >
          <span>{zh ? '→ 下一步：落点·铺展·流平' : '→ Next: Land · Spread · Level'}</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </aside>

      {/* Hero Workspace */}
      <main className="flex-1 p-3 grid grid-cols-1 xl:grid-cols-12 gap-3 min-w-0">
        {/* Main Interactive Pass-by-Pass Swath Player (~65%) */}
        <section className="xl:col-span-8 ojt-card flex flex-col overflow-hidden">
          <div className="ojt-viewport-head flex flex-wrap items-center justify-between gap-2 px-3.5 py-2">
            <div>
              <div className="ojt-eyebrow">
                {zh ? '逐趟打印路径动态回放器 (SWATH PLAYER)' : 'INTERACTIVE PASS-BY-PASS SWATH PLAYER'}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1 text-[11px]">
              <button
                type="button"
                onClick={() => setShowUnderlay((v) => !v)}
                className={`ojt-btn !px-2 !py-0.5 !text-[10.5px] ${showUnderlay ? 'ojt-btn-primary' : ''}`}
              >
                <ImageIcon className="h-3 w-3" />
                <span>{zh ? '目标底图' : 'Underlay'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowZones((v) => !v)}
                className={`ojt-btn !px-2 !py-0.5 !text-[10.5px] ${showZones ? 'ojt-btn-primary' : ''}`}
              >
                <Shield className="h-3 w-3" />
                <span>{zh ? '保护带边界' : 'Zones'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowArrows((v) => !v)}
                className={`ojt-btn !px-2 !py-0.5 !text-[10.5px] ${showArrows ? 'ojt-btn-primary' : ''}`}
              >
                <Eye className="h-3 w-3" />
                <span>{zh ? '扫描箭头' : 'Arrows'}</span>
              </button>
            </div>
          </div>

          {/* Pass Timeline Step Controls */}
          <div
            className="border-b px-3 py-2 flex flex-wrap items-center justify-between gap-2"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--line)',
            }}
          >
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={togglePlay}
                className="ojt-btn ojt-btn-primary !px-2.5 !py-1 !text-[11px]"
              >
                {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                <span>{playing ? (zh ? '暂停' : 'Pause') : zh ? '逐趟扫掠' : 'Play Sweep'}</span>
              </button>

              <button
                type="button"
                onClick={() => selectPassPill('all')}
                className="px-2 py-1 rounded-md text-[11px] font-medium border transition"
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
                {zh ? '全部趟次' : 'All Passes'}
              </button>

              {swathPlan.passes.map((p, idx) => {
                const isCurr = activePass === idx;
                return (
                  <button
                    key={p.passIndex}
                    type="button"
                    onClick={() => selectPassPill(idx)}
                    className="px-2 py-1 rounded-md font-mono text-[10.5px] font-medium border transition"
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
                    P{idx + 1} ({p.direction})
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 text-[10.5px] font-mono ojt-tabular" style={{ color: 'var(--muted)' }}>
              <span>
                {activePass === 'all'
                  ? zh ? '总着陆点数' : 'Total Drops'
                  : zh ? '本趟点数' : 'Pass Drops'}
                :{' '}
                <strong style={{ color: 'var(--ink)' }}>
                  {activePass === 'all' ? scale4.dots.length : sweepState.dropCount}
                </strong>
              </span>
              <span>·</span>
              <span>
                {zh ? '累计覆盖' : 'Cum Cov'}:{' '}
                <strong style={{ color: 'var(--sage)' }}>{sweepState.cumulativeCoveragePct.toFixed(1)}%</strong>
              </span>
            </div>
          </div>

          <canvas ref={swathCanvasRef} className="w-full flex-1 min-h-[340px]" />

          {/* Bottom Swath Metrics Strip */}
          <div
            className="border-t px-3 py-2 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono ojt-tabular"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--line)',
            }}
          >
            <div>
              <span className="text-[10px] block font-sans" style={{ color: 'var(--muted)' }}>
                {zh ? '单场总耗时' : 'Field Cycle'}
              </span>
              <strong style={{ color: 'var(--accent)' }}>{scale4.fieldCycleTimeS.toFixed(2)} s</strong>
            </div>
            <div>
              <span className="text-[10px] block font-sans" style={{ color: 'var(--muted)' }}>
                {zh ? '活跃孔区间' : 'Active Span'}
              </span>
              <strong style={{ color: 'var(--ink)' }}>
                #{sweepState.activeNozzleMin}–#{sweepState.activeNozzleMax}
              </strong>
            </div>
            <div>
              <span className="text-[10px] block font-sans" style={{ color: 'var(--muted)' }}>
                {zh ? '流道峰值掉量' : 'Manifold Droop'}
              </span>
              <strong style={{ color: scale2.peakVolumeDroopPct > 12 ? 'var(--alert)' : 'var(--sage)' }}>
                -{scale2.peakVolumeDroopPct.toFixed(1)}%
              </strong>
            </div>
            <div>
              <span className="text-[10px] block font-sans" style={{ color: 'var(--muted)' }}>
                {zh ? '亚像素错位 Δy' : 'Subpixel Y-Shift'}
              </span>
              <strong style={{ color: 'var(--ink)' }}>
                {sweepState.passDesc.subpixelShiftUm.toFixed(1)} µm
              </strong>
            </div>
          </div>
        </section>

        {/* Right Companion Column (~35%): Inline Pattern Histogram + Live 3-Strategy Table */}
        <div className="xl:col-span-4 flex flex-col gap-3">
          {/* Inline Pattern / Quantized 0..N dpd Histogram */}
          <section className="ojt-card p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="ojt-eyebrow flex items-center gap-1.5">
                <ImageIcon className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                <span>
                  {bmpSummary
                    ? zh ? 'BMP 量化脉冲分布 (0..N dpd)' : 'BMP QUANTIZED (0..N dpd)'
                    : isImportedJob
                      ? zh ? '导入工单灰阶分布' : 'IMPORTED JOB DISTRIBUTION'
                      : zh ? '合成场量化灰阶分布' : 'PATTERN QUANTIZED (0..N dpd)'}
                </span>
              </span>
              {activeBmp && (
                <button
                  type="button"
                  onClick={handleDownloadBmp}
                  className="inline-flex items-center gap-1 text-[10.5px] font-medium hover:underline"
                  style={{ color: 'var(--accent)' }}
                >
                  <Download className="h-3 w-3" />
                  <span>.bmp</span>
                </button>
              )}
            </div>

            {activeBmp && bmpSummary && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[10.5px] font-mono">
                  <span className="truncate max-w-[160px]" style={{ color: 'var(--ink)' }}>
                    {bmpSummary.fileName}
                  </span>
                  <span style={{ color: 'var(--accent)' }}>
                    {bmpSummary.effectiveCols}×{bmpSummary.effectiveRows} · {bmpSummary.inkCoveragePct.toFixed(0)}%
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div
                    className="rounded border p-1.5 flex flex-col items-center gap-1"
                    style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--line)' }}
                  >
                    <span className="text-[9.5px] font-mono" style={{ color: 'var(--muted)' }}>
                      {zh ? '原始灰度' : 'Raw Luminance'}
                    </span>
                    <canvas
                      ref={rawBmpCanvasRef}
                      className="rounded border max-w-full"
                      style={{ borderColor: 'var(--line)', imageRendering: 'pixelated' }}
                    />
                  </div>
                  <div
                    className="rounded border p-1.5 flex flex-col items-center gap-1"
                    style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--line)' }}
                  >
                    <span className="text-[9.5px] font-mono" style={{ color: 'var(--accent)' }}>
                      {zh ? `量化 0..${quantMaxLevels} dpd` : `0..${quantMaxLevels} dpd`}
                    </span>
                    <canvas
                      ref={dpdBmpCanvasRef}
                      className="rounded border max-w-full"
                      style={{ borderColor: 'var(--line)', imageRendering: 'pixelated' }}
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-1">
              {dpdHistogramData.slice(0, visibleMaxDpd + 1).map((item) => (
                <div key={item.dpd} className="flex items-center gap-2 text-[10.5px] font-mono ojt-tabular">
                  <span className="w-10 shrink-0" style={{ color: 'var(--ink-secondary)' }}>
                    {item.dpd} dpd
                  </span>
                  <div
                    className="flex-1 h-2 rounded-full overflow-hidden"
                    style={{ backgroundColor: 'var(--surface-subtle)' }}
                  >
                    <div
                      className="h-full rounded-full transition-all"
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
                  <span className="w-16 text-right shrink-0" style={{ color: 'var(--muted)' }}>
                    {item.count} ({item.pct.toFixed(0)}%)
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* Unbiased Live 3-Strategy Comparison Card */}
          <section className="ojt-card p-3 flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="ojt-eyebrow flex items-center gap-1.5">
                <BarChart3 className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                <span>{zh ? '三策略物理实时对比 (可点选切换)' : 'LIVE 3-STRATEGY COMPARISON'}</span>
              </span>
            </div>

            <div className="space-y-2">
              {strategyRows.map((row) => {
                const isActive = controls.strategy === row.strategy && !isImportedJob;
                return (
                  <button
                    key={row.strategy}
                    type="button"
                    onClick={() => onSelectStrategy(row.strategy)}
                    className="w-full text-left rounded-lg border p-2.5 transition space-y-1.5"
                    style={
                      isActive
                        ? {
                            backgroundColor: 'var(--accent-soft)',
                            borderColor: 'var(--accent)',
                          }
                        : {
                            backgroundColor: 'var(--surface-subtle)',
                            borderColor: 'var(--line)',
                          }
                    }
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-xs" style={{ color: 'var(--ink)' }}>
                        {strategyButtonCopy(row.strategy)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {row.isRecommended && (
                          <span className="ojt-pill-sage inline-flex items-center gap-1 px-1.5 py-0.2 text-[9.5px] font-semibold">
                            <Award className="h-2.5 w-2.5" />
                            <span>{zh ? '均衡推荐' : 'Best'}</span>
                          </span>
                        )}
                        <span className="ojt-pill-accent px-1.5 py-0.2 font-mono text-[10.5px] font-bold">
                          {row.overallScore}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 font-mono ojt-tabular text-[10px]">
                      <div>
                        <span className="block text-[9px] font-sans" style={{ color: 'var(--muted)' }}>
                          {zh ? '节拍' : 'Cycle'}
                        </span>
                        <strong style={{ color: 'var(--ink)' }}>{row.fieldCycleTimeS.toFixed(2)}s</strong>
                      </div>
                      <div>
                        <span className="block text-[9px] font-sans" style={{ color: 'var(--muted)' }}>
                          {zh ? '均匀 CV' : 'Mesa CV'}
                        </span>
                        <strong style={{ color: row.mesaUniformityCvPct > 10 ? 'var(--alert)' : 'var(--sage)' }}>
                          {row.mesaUniformityCvPct.toFixed(1)}%
                        </strong>
                      </div>
                      <div>
                        <span className="block text-[9px] font-sans" style={{ color: 'var(--muted)' }}>
                          {zh ? '边缘越界' : 'Edge Spill'}
                        </span>
                        <strong style={{ color: row.keepoutOverhangUm > 0.5 ? 'var(--alert)' : 'var(--sage)' }}>
                          {row.keepoutOverhangUm.toFixed(1)}µm
                        </strong>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="text-[10px] leading-snug" style={{ color: 'var(--muted)' }}>
              {zh
                ? '注：评分与推荐完全由多物理场实时解算结果动态决定（节拍、越界、卫星滴与均一性）。'
                : 'Scores & recommendations are dynamically computed from live simulated cycle time, edge spill, satellites & CV.'}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};

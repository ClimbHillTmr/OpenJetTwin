import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Download,
  Eye,
  FileCode2,
  Image as ImageIcon,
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
  TwinControlState,
} from '../../contracts/index.ts';
import {
  mapBmpPixelToDpd,
  resolveEffectiveBmpPolarity,
} from '../../domains/index.ts';
import {
  BUILTIN_BMP_TEMPLATES,
  encodeSyntheticBmpArrayBuffer,
  MAX_BMP_FILE_BYTES,
  parseBmpArrayBuffer,
  type ParsedBmpRasterWithDpi,
} from '../../utils/bmpCodec.ts';

type ExtendedBmpSimulationConfig = BmpSimulationConfig & {
  raster: ParsedBmpRasterWithDpi;
  companionPassRasters?: readonly ParsedBmpRasterWithDpi[];
};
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
const DPD_COLORS_LIGHT = ['#f5f5f7', '#9cc6cf', '#4c8c99', '#0f5e7a', '#1f6f54', '#945d1e', '#b4343b'];
const DPD_COLORS_DARK = ['#12161d', '#244e5c', '#3c8596', '#4cc3d9', '#58c096', '#e3ab62', '#ee7a7f'];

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
  const activeBmp = controls.bmpConfig?.enabled
    ? (controls.bmpConfig as ExtendedBmpSimulationConfig)
    : undefined;
  const companionPasses = activeBmp?.companionPassRasters ?? [];
  const abcEnabled = controls.abcPhaseCompensation !== false;
  const phasesCount = Math.max(1, preset.geometry.shared_wall_phases);

  useEffect(() => {
    if (activePass !== 'all' && activePass >= swathPlan.passCount) {
      const next = Math.max(0, swathPlan.passCount - 1);
      setActivePass(next);
      activePassRef.current = next;
    }
  }, [activePass, swathPlan.passCount]);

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

  const loadParsedBmp = (raster: ParsedBmpRasterWithDpi) => {
    const hasDpi =
      typeof raster.xDpi === 'number' &&
      raster.xDpi >= 50 &&
      typeof raster.yDpi === 'number' &&
      raster.yDpi >= 50;
    const autoTranspose = hasDpi
      ? raster.height / raster.yDpi! > (raster.width / raster.xDpi!) * 2.4
      : raster.height > raster.width * 2.4;
    const nextCfg: ExtendedBmpSimulationConfig = {
      enabled: true,
      raster,
      polarity: 'auto',
      transposeXY: autoTranspose,
      scalingMode: activeBmp?.scalingMode ?? 'fit_active_zone',
      showUnderlayInVp3: true,
      companionPassRasters: undefined,
    };
    onLoadBmp(nextCfg);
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
    if (file.size > MAX_BMP_FILE_BYTES) {
      setBmpError(
        zh
          ? `BMP 文件体积超限（${(file.size / (1024 * 1024)).toFixed(1)} MB > 20 MB 安全上限）。`
          : `BMP file exceeds 20 MB safety cap (${(file.size / (1024 * 1024)).toFixed(1)} MB).`
      );
      return;
    }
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

  const handleAttachCompanionBmps = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || !activeBmp) return;
    const files = Array.from(fileList);
    const nextCompanions: ParsedBmpRasterWithDpi[] = [...companionPasses];

    for (const file of files) {
      if (file.size > MAX_BMP_FILE_BYTES) {
        setBmpError(
          zh
            ? `伴随趟次文件 "${file.name}" 超过 20 MB 上限。`
            : `Companion pass "${file.name}" exceeds 20 MB safety cap.`
        );
        return;
      }
      try {
        const buf = await file.arrayBuffer();
        const parsed = parseBmpArrayBuffer(buf, file.name);
        if (
          parsed.width !== activeBmp.raster.width ||
          parsed.height !== activeBmp.raster.height
        ) {
          setBmpError(
            zh
              ? `伴随趟次 "${file.name}" 尺寸 (${parsed.width}×${parsed.height}) 与主图 (${activeBmp.raster.width}×${activeBmp.raster.height}) 不一致。`
              : `Companion pass "${file.name}" (${parsed.width}×${parsed.height}) does not match primary BMP (${activeBmp.raster.width}×${activeBmp.raster.height}).`
          );
          return;
        }
        nextCompanions.push(parsed);
      } catch (err) {
        setBmpError(err instanceof Error ? err.message : String(err));
        return;
      }
    }

    const updated: ExtendedBmpSimulationConfig = {
      ...activeBmp,
      companionPassRasters: nextCompanions,
    };
    onLoadBmp(updated);
    setBmpError(null);
  };

  const handleRemoveCompanionBmp = (removeIndex: number) => {
    if (!activeBmp) return;
    const nextCompanions = companionPasses.filter((_, idx) => idx !== removeIndex);
    const updated: ExtendedBmpSimulationConfig = {
      ...activeBmp,
      companionPassRasters: nextCompanions.length > 0 ? nextCompanions : undefined,
    };
    onLoadBmp(updated);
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

  const activePatternValue = isCircuitBmp
    ? 'circuit'
    : isGradientBmp
      ? 'gradient'
      : activeBmp
        ? 'custom_bmp'
        : activeLattice === 'hex'
          ? 'hex'
          : 'rect';

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-2.5 overflow-y-auto lg:overflow-hidden">
      {/* Flat Left Control Rail (zero nested card-in-card cages, zero pre-heading eyebrows) */}
      <aside className="w-full lg:w-[272px] shrink-0 h-auto lg:h-full ojt-rail flex flex-col justify-between overflow-y-auto ojt-scroll p-3 gap-3">
        <div className="space-y-3 text-[12.5px]">
          <div
            className="flex items-center justify-between gap-2 pb-2 border-b"
            style={{ borderColor: 'var(--line)' }}
          >
            <h2 className="ojt-serif-title truncate" style={{ color: 'var(--ink)' }}>
              {zh ? '点阵拓扑与多趟相位排程' : 'Lattice, Passes & ABC Phase'}
            </h2>
            <span className="ojt-pill-accent px-2 py-0.5 font-semibold shrink-0">
              {swathPlan.passCount}P
            </span>
          </div>

          {/* Pattern Selection (clean <select> + upload dropzone instead of 4-button wall) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-medium" style={{ color: 'var(--ink)' }}>
                {zh ? '打印图案' : 'Print pattern'}
              </span>
              <span className="ojt-tabular text-[12px]" style={{ color: 'var(--muted)' }}>
                {activeBmp ? '.bmp' : isImportedJob ? 'Job' : activeLattice === 'hex' ? 'Hex' : 'Rect'}
              </span>
            </div>

            {isImportedJob && controls.importedJob && (
              <div className="ojt-pill-sand px-2.5 py-1.5 flex items-center justify-between gap-1.5">
                <span className="inline-flex items-center gap-1.5 font-semibold truncate">
                  <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{controls.importedJob.job_id}</span>
                </span>
                <button
                  type="button"
                  onClick={onClearImportedJob}
                  className="ojt-btn !px-1.5 !py-0.5 !text-[11.5px] shrink-0"
                >
                  <Trash2 className="h-3 w-3" style={{ color: 'var(--alert)' }} />
                  <span>{zh ? '清除' : 'Clear'}</span>
                </button>
              </div>
            )}

            <select
              aria-label={zh ? '选择打印图案类型' : 'Select print pattern'}
              value={activePatternValue}
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'rect') {
                  onClearBmp();
                  onChangeControls({ latticeMode: 'rect', importedJob: undefined });
                } else if (v === 'hex') {
                  onClearBmp();
                  onChangeControls({ latticeMode: 'hex', importedJob: undefined });
                } else if (v === 'circuit') {
                  handleLoadBuiltinTemplate(circuitTplId);
                } else if (v === 'gradient') {
                  handleLoadBuiltinTemplate(gradientTplId);
                }
              }}
              className="w-full h-8 rounded-md border px-2.5 text-[12.5px] font-medium focus:outline-none cursor-pointer"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--line)',
                color: 'var(--ink)',
              }}
            >
              <option value="rect">{zh ? '矩形均匀点阵 (Rect)' : 'Uniform rectangular lattice'}</option>
              <option value="hex">{zh ? '六方密排点阵 (Hex)' : 'Hexagonal close-packed lattice'}</option>
              <option value="circuit">{zh ? '内置微电路沟槽 .bmp' : 'Built-in micro-circuit .bmp'}</option>
              <option value="gradient">{zh ? '内置灰阶阶梯 .bmp' : 'Built-in grayscale ramp .bmp'}</option>
              {activeBmp && !isCircuitBmp && !isGradientBmp && (
                <option value="custom_bmp">{activeBmp.raster.fileName}</option>
              )}
            </select>

            <label
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleBmpFile(e.dataTransfer.files?.[0]);
              }}
              className="flex items-center justify-center gap-1.5 rounded-md border border-dashed px-2.5 py-1.5 text-[12px] cursor-pointer"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--accent-border)',
                color: 'var(--accent)',
              }}
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{zh ? '上传或拖拽本地 .bmp' : 'Upload or drop local .bmp'}</span>
              <input
                type="file"
                accept=".bmp,image/bmp,image/x-bmp"
                onChange={(e) => handleBmpFile(e.target.files?.[0])}
                className="hidden"
              />
            </label>

            {activeBmp && (
              <div className="space-y-1.5">
                <div className="ojt-segmented w-full">
                  <button
                    type="button"
                    onClick={handleToggleInvertBmp}
                    className="ojt-seg-btn"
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
                    className="ojt-seg-btn"
                  >
                    {activeBmp.scalingMode === 'fit_active_zone' ? (zh ? '铺满视场' : 'Fit die') : '1:1'}
                  </button>
                  <button
                    type="button"
                    aria-pressed={activeBmp.transposeXY}
                    onClick={() =>
                      onLoadBmp({ ...activeBmp, transposeXY: !activeBmp.transposeXY })
                    }
                    className={`ojt-seg-btn ${activeBmp.transposeXY ? 'is-active' : ''}`}
                  >
                    <RotateCw className="h-3 w-3" />
                    <span>90°</span>
                  </button>
                </div>

                {activeBmp.raster.xDpi && activeBmp.raster.yDpi && (
                  <div className="flex items-center justify-between gap-1.5 text-[11.5px] ojt-tabular px-1">
                    <span style={{ color: 'var(--muted)' }}>
                      {zh ? '头信息 DPI' : 'Header DPI'}:{' '}
                      <strong style={{ color: 'var(--ink)' }}>
                        {Math.round(activeBmp.raster.xDpi)}×{Math.round(activeBmp.raster.yDpi)}
                      </strong>
                    </span>
                    {(() => {
                      const detectedScanDpi = Math.round(
                        activeBmp.transposeXY
                          ? activeBmp.raster.yDpi!
                          : activeBmp.raster.xDpi!
                      );
                      if (
                        detectedScanDpi >= 100 &&
                        detectedScanDpi <= 10000 &&
                        controls.encoderXdpi !== detectedScanDpi
                      ) {
                        return (
                          <button
                            type="button"
                            onClick={() =>
                              onChangeControls({ encoderXdpi: detectedScanDpi })
                            }
                            className="ojt-pill-accent px-1.5 py-0.5 text-[11px] font-semibold cursor-pointer"
                            title={
                              zh
                                ? '将扫描编码器 XDPI 同步为 BMP 头解析值'
                                : 'Sync encoder XDPI to BMP header DPI'
                            }
                          >
                            {zh ? `同步 ${detectedScanDpi}` : `Sync ${detectedScanDpi}`}
                          </button>
                        );
                      }
                      return null;
                    })()}
                  </div>
                )}

                <label
                  className="flex items-center justify-center gap-1.5 rounded-md border border-dashed px-2 py-1 text-[11.5px] cursor-pointer"
                  style={{
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: 'var(--line-strong)',
                    color: 'var(--ink-secondary)',
                  }}
                >
                  <Upload className="h-3 w-3" />
                  <span>
                    {zh
                      ? `附加多趟伴随 .bmp (${companionPasses.length})`
                      : `Attach companion pass .bmp (${companionPasses.length})`}
                  </span>
                  <input
                    type="file"
                    accept=".bmp,image/bmp,image/x-bmp"
                    multiple
                    onChange={(e) => {
                      void handleAttachCompanionBmps(e.target.files);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>

                {companionPasses.length > 0 && (
                  <div className="space-y-1">
                    {companionPasses.map((cp, idx) => (
                      <div
                        key={`${cp.fileName}-${idx}`}
                        className="ojt-subcard px-2 py-1 flex items-center justify-between gap-1.5 text-[11.5px]"
                      >
                        <span className="truncate ojt-tabular" style={{ color: 'var(--ink-secondary)' }}>
                          P{idx + 2}: {cp.fileName}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveCompanionBmp(idx)}
                          className="ojt-btn !px-1 !py-0.5 !text-[10.5px] shrink-0"
                          aria-label={zh ? `移除伴随图 ${cp.fileName}` : `Remove ${cp.fileName}`}
                        >
                          <Trash2 className="h-3 w-3" style={{ color: 'var(--alert)' }} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {bmpError && (
              <div className="ojt-pill-alert px-2 py-1 text-[12px]">{bmpError}</div>
            )}
          </div>

          {/* Print Passes: Connected segmented bar + Target Pitch */}
          <div className="pt-2.5 border-t space-y-2" style={{ borderColor: 'var(--line)' }}>
            <div className="flex items-center justify-between">
              <span className="font-medium" style={{ color: 'var(--ink)' }}>
                {zh ? '打印趟数' : 'Print passes'}
              </span>
              <span className="ojt-tabular text-[12px]" style={{ color: 'var(--muted)' }}>
                {swathPlan.basePassCount} × {singleRowMode ? `${rows}R` : '1'} = {swathPlan.passCount}P
              </span>
            </div>

            <div className="ojt-segmented w-full" role="group" aria-label="Print pass count">
              {PASS_OPTIONS.map((p) => {
                const active =
                  (controls.passCountOverride ?? swathPlan.basePassCount) === p && !isImportedJob;
                return (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      onChangeControls({
                        passCountOverride: p,
                        importedJob: undefined,
                      })
                    }
                    className={`ojt-seg-btn ${active ? 'is-active' : ''}`}
                  >
                    {p}P
                  </button>
                );
              })}
            </div>

            <StepperControl
              label={zh ? '目标点距' : 'Target pitch'}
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
                  ? `Auto (${swathPlan.nominalDropSpacingUm.toFixed(0)} µm)`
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

          {/* Row Mode: Connected 2-way segmented toggle */}
          <div className="pt-2.5 border-t space-y-1.5" style={{ borderColor: 'var(--line)' }}>
            <div className="flex items-center justify-between">
              <span className="font-medium" style={{ color: 'var(--ink)' }}>
                {zh ? '喷嘴排模式' : 'Nozzle row mode'}
              </span>
              <span className="ojt-tabular text-[12px]" style={{ color: 'var(--muted)' }}>
                {rows}R · {preset.geometry.native_npi} NPI
              </span>
            </div>
            <div className="ojt-segmented w-full">
              <button
                type="button"
                aria-pressed={!singleRowMode}
                onClick={() => onChangeControls({ rowMode: 'dual_row', importedJob: undefined })}
                className={`ojt-seg-btn ${!singleRowMode ? 'is-active' : ''}`}
              >
                {rows === 2
                  ? zh ? '两排交错' : 'Dual-row'
                  : zh ? `${rows}排交错` : `Multi-row (${rows}R)`}
              </button>
              <button
                type="button"
                disabled={rows <= 1}
                aria-pressed={singleRowMode}
                onClick={() =>
                  onChangeControls({ rowMode: 'single_row_collinear', importedJob: undefined })
                }
                className={`ojt-seg-btn ${singleRowMode ? 'is-active' : ''} ${
                  rows <= 1 ? 'opacity-40 cursor-not-allowed' : ''
                }`}
              >
                {zh ? '单排共线' : 'Single-row'}
              </button>
            </div>
          </div>

          {/* ABC Phase Channels */}
          <div className="pt-2.5 border-t space-y-1.5" style={{ borderColor: 'var(--line)' }}>
            <div className="flex items-center justify-between">
              <span className="font-medium" style={{ color: 'var(--ink)' }}>
                {zh ? '相位串扰控制' : 'Phase crosstalk'}
              </span>
              <span className="ojt-tabular text-[12px]" style={{ color: 'var(--muted)' }}>
                {phasesCount}Φ
              </span>
            </div>

            <label className="ojt-subcard flex items-center justify-between gap-2 px-2.5 py-1.5 cursor-pointer">
              <span className="text-[12px] font-medium" style={{ color: 'var(--ink)' }}>
                {zh ? 'ABC 三相斜率补偿' : 'ABC phase compensation'}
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

            <label className="ojt-subcard flex items-center justify-between gap-2 px-2.5 py-1.5 cursor-pointer">
              <span className="text-[12px] font-medium" style={{ color: 'var(--ink)' }}>
                {zh ? '同排相位时分隔离' : 'Phase-isolated firing'}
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

            <label className="ojt-subcard flex items-center justify-between gap-2 px-2.5 py-1.5 cursor-pointer">
              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium" style={{ color: 'var(--ink)' }}>
                <Palette className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                <span>{zh ? '按 A/B/C 相位着色' : 'Color drops by A/B/C'}</span>
              </span>
              <input
                type="checkbox"
                checked={colorByPhase}
                onChange={(e) => setColorByPhase(e.target.checked)}
                className="h-3.5 w-3.5 rounded cursor-pointer"
                style={{ accentColor: 'var(--accent)' }}
              />
            </label>
          </div>
        </div>

        <button
          type="button"
          onClick={onNextStage}
          className="ojt-btn ojt-btn-primary w-full py-2 font-semibold justify-between px-3 shrink-0"
        >
          <span>{zh ? '下一步：铺展与流平' : 'Next: Spread & level'}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-2">
        <section className="lg:col-span-8 min-h-[360px] lg:min-h-0 ojt-card flex flex-col overflow-hidden">
          <div className="ojt-viewport-head shrink-0 flex items-center justify-between gap-2 px-3 py-1.5">
            <h3 className="ojt-panel-title truncate">
              {zh ? '逐趟扫描路径与落点回放' : 'Pass-by-pass swath playback'}
            </h3>
            <div className="ojt-segmented shrink-0">
              <button
                type="button"
                aria-pressed={colorByPhase}
                onClick={() => setColorByPhase((v) => !v)}
                className={`ojt-seg-btn !min-h-[24px] !px-2 ${colorByPhase ? 'is-active' : ''}`}
              >
                <Palette className="h-3 w-3" />
                <span>A/B/C</span>
              </button>
              <button
                type="button"
                aria-pressed={showUnderlay}
                onClick={() => setShowUnderlay((v) => !v)}
                className={`ojt-seg-btn !min-h-[24px] !px-2 ${showUnderlay ? 'is-active' : ''}`}
              >
                <ImageIcon className="h-3 w-3" />
                <span>{zh ? '底图' : 'Underlay'}</span>
              </button>
              <button
                type="button"
                aria-pressed={showZones}
                onClick={() => setShowZones((v) => !v)}
                className={`ojt-seg-btn !min-h-[24px] !px-2 ${showZones ? 'is-active' : ''}`}
              >
                <Shield className="h-3 w-3" />
                <span>{zh ? '边界' : 'Zones'}</span>
              </button>
              <button
                type="button"
                aria-pressed={showArrows}
                onClick={() => setShowArrows((v) => !v)}
                className={`ojt-seg-btn !min-h-[24px] !px-2 ${showArrows ? 'is-active' : ''}`}
              >
                <Eye className="h-3 w-3" />
                <span>{zh ? '方向' : 'Vectors'}</span>
              </button>
            </div>
          </div>

          <div
            className="shrink-0 border-b px-3 py-1.5 flex items-center justify-between gap-2 overflow-x-auto"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--line)',
            }}
          >
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={togglePlay}
                className="ojt-btn ojt-btn-primary !px-2.5 !py-1 !text-[12px]"
              >
                {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                <span>{playing ? (zh ? '暂停' : 'Pause') : zh ? '扫掠' : 'Play'}</span>
              </button>

              <div className="ojt-segmented">
                <button
                  type="button"
                  aria-pressed={activePass === 'all'}
                  onClick={() => selectPassPill('all')}
                  className={`ojt-seg-btn !min-h-[24px] !px-2 ${activePass === 'all' ? 'is-active' : ''}`}
                >
                  {zh ? '全部' : 'All'}
                </button>
                {swathPlan.passes.map((p, idx) => {
                  const isCurr = activePass === idx;
                  return (
                    <button
                      key={p.passIndex}
                      type="button"
                      aria-pressed={isCurr}
                      onClick={() => selectPassPill(idx)}
                      className={`ojt-seg-btn !min-h-[24px] !px-2 ${isCurr ? 'is-active' : ''}`}
                    >
                      P{idx + 1}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-2 text-[12px] ojt-tabular shrink-0" style={{ color: 'var(--muted)' }}>
              <span>
                {activePass === 'all' ? scale4.dots.length : sweepState.dropCount} {zh ? '点' : 'drops'}
              </span>
              <span>/</span>
              <span>
                {zh ? '覆盖' : 'Coverage'}{' '}
                <strong style={{ color: 'var(--sage)' }}>{sweepState.cumulativeCoveragePct.toFixed(1)}%</strong>
              </span>
            </div>
          </div>

          <canvas ref={swathCanvasRef} className="w-full flex-1 min-h-0" />

          <div
            className="shrink-0 border-t grid grid-cols-4 divide-x text-[12px] ojt-tabular"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--line)',
            }}
          >
            <div className="px-3 py-1.5" style={{ borderColor: 'var(--line)' }}>
              <span className="block text-[11.5px]" style={{ color: 'var(--muted)' }}>
                {zh ? '单场耗时' : 'Field cycle'}
              </span>
              <strong style={{ color: 'var(--accent)' }}>{scale4.fieldCycleTimeS.toFixed(2)} s</strong>
            </div>
            <div className="px-3 py-1.5" style={{ borderColor: 'var(--line)' }}>
              <span className="block text-[11.5px]" style={{ color: 'var(--muted)' }}>
                {zh ? '活跃喷孔区间' : 'Active span'}
              </span>
              <strong style={{ color: 'var(--ink)' }}>
                #{sweepState.activeNozzleMin} to #{sweepState.activeNozzleMax}
              </strong>
            </div>
            <div className="px-3 py-1.5" style={{ borderColor: 'var(--line)' }}>
              <span className="block text-[11.5px]" style={{ color: 'var(--muted)' }}>
                {zh ? '歧管掉量' : 'Manifold droop'}
              </span>
              <strong style={{ color: scale2.peakVolumeDroopPct > 12 ? 'var(--alert)' : 'var(--sage)' }}>
                -{scale2.peakVolumeDroopPct.toFixed(1)}%
              </strong>
            </div>
            <div className="px-3 py-1.5" style={{ borderColor: 'var(--line)' }}>
              <span className="block text-[11.5px]" style={{ color: 'var(--muted)' }}>
                {zh ? '亚像素步进' : 'Subpixel shift'}
              </span>
              <strong style={{ color: 'var(--ink)' }}>
                {sweepState.passDesc.subpixelShiftUm.toFixed(1)} µm
              </strong>
            </div>
          </div>
        </section>

        {/* Right Companion Column */}
        <div className="lg:col-span-4 min-h-0 flex flex-col gap-2">
          <section className="shrink-0 ojt-card overflow-hidden">
            <div className="ojt-viewport-head px-3 py-1.5 flex items-center justify-between gap-2">
              <h3 className="ojt-panel-title truncate">
                {zh ? '编译点阵与上游耦合指标' : 'Compiled swath metrics'}
              </h3>
              <span
                className={`px-2 py-0.5 font-semibold shrink-0 ${
                  isUnderCoalesced ? 'ojt-pill-sand' : 'ojt-pill-sage'
                }`}
              >
                {isUnderCoalesced
                  ? zh ? '2R < a 未并合' : '2R < a uncoalesced'
                  : zh ? '2R ≥ a 可并合' : '2R ≥ a coalesced'}
              </span>
            </div>

            <div
              className="grid grid-cols-3 divide-x divide-y ojt-tabular text-[12px]"
              style={{ borderColor: 'var(--line)' }}
            >
              <div className="px-2.5 py-2" style={{ borderColor: 'var(--line)' }}>
                <span className="text-[11.5px] block truncate" style={{ color: 'var(--muted)' }}>
                  {zh ? '微滴与工作距' : 'Drop and gap'}
                </span>
                <strong style={{ color: 'var(--ink)' }}>
                  {scale1.idealCoalescedVolumePl.toFixed(1)} pL · {controls.baseStandoffMm.toFixed(2)} mm
                </strong>
              </div>
              <div className="px-2.5 py-2" style={{ borderColor: 'var(--line)' }}>
                <span className="text-[11.5px] block truncate" style={{ color: 'var(--muted)' }}>
                  {zh ? '实测点距 a' : 'Measured pitch a'}
                </span>
                <strong style={{ color: 'var(--accent)' }}>
                  {swathPlan.latticeMode === 'hex' ? 'Hex' : 'Rect'} · {pitchUm.toFixed(0)} µm
                </strong>
              </div>
              <div className="px-2.5 py-2" style={{ borderColor: 'var(--line)' }}>
                <span className="text-[11.5px] block truncate" style={{ color: 'var(--muted)' }}>
                  {zh ? '趟间间隔' : 'Pass interval'}
                </span>
                <strong style={{ color: 'var(--ink)' }}>
                  {swathPlan.passCount}P · {(scale4.interPassDelayS * 1000).toFixed(0)} ms
                </strong>
              </div>
              <div className="px-2.5 py-2" style={{ borderColor: 'var(--line)' }}>
                <span className="text-[11.5px] block truncate" style={{ color: 'var(--muted)' }}>
                  {zh ? '湿斑直径 2R' : 'Wet diameter 2R'}
                </span>
                <strong style={{ color: isUnderCoalesced ? 'var(--sand)' : 'var(--sage)' }}>
                  {dWetUm.toFixed(0)} µm
                </strong>
              </div>
              <div className="px-2.5 py-2" style={{ borderColor: 'var(--line)' }}>
                <span className="text-[11.5px] block truncate" style={{ color: 'var(--muted)' }}>
                  {zh ? '预测参考湿膜' : 'Ref wet film'}
                </span>
                <strong style={{ color: 'var(--ink)' }}>
                  {levelingField.hRefNm.toFixed(0)} nm
                </strong>
              </div>
              <div className="px-2.5 py-2" style={{ borderColor: 'var(--line)' }}>
                <span className="text-[11.5px] block truncate" style={{ color: 'var(--muted)' }}>
                  {zh ? '相邻串扰违例' : 'Crosstalk count'}
                </span>
                <strong style={{ color: scale2.crosstalkViolationCount > 0 ? 'var(--alert)' : 'var(--sage)' }}>
                  {scale2.crosstalkViolationCount}
                </strong>
              </div>
            </div>
          </section>

          <section className="flex-1 min-h-0 ojt-card flex flex-col overflow-hidden">
            <div className="ojt-viewport-head px-3 py-1.5 flex items-center justify-between shrink-0">
              <h3 className="ojt-panel-title flex items-center gap-1.5 truncate">
                <BarChart3 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                <span>
                  {activeBmp && bmpSummary
                    ? zh ? 'BMP 灰阶量化分布' : 'BMP quantization histogram'
                    : zh ? 'A/B/C 相位与逐趟点数分布' : 'Phase and per-pass distribution'}
                </span>
              </h3>
              {activeBmp && (
                <button
                  type="button"
                  onClick={handleDownloadBmp}
                  className="ojt-btn !px-2 !py-0.5 !text-[11.5px]"
                >
                  <Download className="h-3 w-3" />
                  <span>.bmp</span>
                </button>
              )}
            </div>

            {activeBmp && bmpSummary ? (
              <div className="flex-1 min-h-0 p-3 flex flex-col justify-between gap-2 overflow-y-auto ojt-scroll">
                <div className="flex items-center justify-between text-[12px] ojt-tabular">
                  <span className="truncate max-w-[170px]" style={{ color: 'var(--ink)' }}>
                    {bmpSummary.fileName}
                  </span>
                  <span style={{ color: 'var(--accent)' }}>
                    {bmpSummary.effectiveCols}×{bmpSummary.effectiveRows} · {bmpSummary.inkCoveragePct.toFixed(0)}%
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="ojt-subcard p-2 flex flex-col items-center gap-1">
                    <span className="text-[11.5px]" style={{ color: 'var(--muted)' }}>
                      {zh ? '原图灰度' : 'Source'}
                    </span>
                    <canvas
                      ref={rawBmpCanvasRef}
                      className="rounded border max-w-full"
                      style={{ borderColor: 'var(--line)', imageRendering: 'pixelated' }}
                    />
                  </div>
                  <div className="ojt-subcard p-2 flex flex-col items-center gap-1">
                    <span className="text-[11.5px] ojt-tabular" style={{ color: 'var(--accent)' }}>
                      0 to {quantMaxLevels} dpd
                    </span>
                    <canvas
                      ref={dpdBmpCanvasRef}
                      className="rounded border max-w-full"
                      style={{ borderColor: 'var(--line)', imageRendering: 'pixelated' }}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  {dpdHistogramData.slice(0, visibleMaxDpd + 1).map((item) => (
                    <div key={item.dpd} className="flex items-center gap-2 text-[12px] ojt-tabular">
                      <span className="w-11 shrink-0" style={{ color: 'var(--ink-secondary)' }}>
                        {item.dpd} dpd
                      </span>
                      <div className="flex-1 h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--surface-subtle)' }}>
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
                            transition: 'width 160ms var(--ease-out)',
                          }}
                        />
                      </div>
                      <span className="w-11 text-right shrink-0" style={{ color: 'var(--muted)' }}>
                        {item.pct.toFixed(0)}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex-1 min-h-0 p-3 flex flex-col justify-between gap-2.5 overflow-y-auto ojt-scroll">
                <div className="space-y-1.5">
                  <div className="text-[12px] font-medium" style={{ color: 'var(--muted)' }}>
                    {zh ? '相位活跃喷孔与落点占比' : 'Active nozzles and drops by phase'}
                  </div>
                  {phaseStats.map((st) => (
                    <div key={st.label} className="flex items-center gap-2 text-[12px] ojt-tabular">
                      <span
                        className="w-6 shrink-0 font-bold text-center rounded py-0.5"
                        style={{
                          color: st.color,
                          backgroundColor: 'var(--surface-subtle)',
                        }}
                      >
                        {st.label}
                      </span>
                      <div className="flex-1 h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--surface-subtle)' }}>
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.min(100, st.dotPct)}%`,
                            backgroundColor: st.color,
                            transition: 'width 160ms var(--ease-out)',
                          }}
                        />
                      </div>
                      <span className="w-28 text-right shrink-0" style={{ color: 'var(--ink-secondary)' }}>
                        {st.activeNozzles}/{st.totalNozzles} · {st.dotPct.toFixed(0)}%
                      </span>
                    </div>
                  ))}
                </div>

                <div className="space-y-1.5 pt-2 border-t" style={{ borderColor: 'var(--line)' }}>
                  <div className="text-[12px] font-medium" style={{ color: 'var(--muted)' }}>
                    {zh ? '各趟落点数与累计覆盖' : 'Per-pass drop distribution'}
                  </div>
                  {scale4.passSummaries.map((ps) => {
                    const widthPct = (ps.dropCount / maxPassDrops) * 100;
                    return (
                      <div key={ps.passIndex} className="flex items-center gap-2 text-[12px] ojt-tabular">
                        <span className="w-12 shrink-0" style={{ color: 'var(--ink-secondary)' }}>
                          P{ps.passIndex + 1} {ps.direction}
                        </span>
                        <div className="flex-1 h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--surface-subtle)' }}>
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.min(100, widthPct)}%`,
                              backgroundColor: ps.direction === '+X' ? 'var(--accent)' : 'var(--sage)',
                              transition: 'width 160ms var(--ease-out)',
                            }}
                          />
                        </div>
                        <span className="w-20 text-right shrink-0" style={{ color: 'var(--muted)' }}>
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

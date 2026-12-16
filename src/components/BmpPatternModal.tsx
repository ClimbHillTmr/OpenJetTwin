import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Image as ImageIcon,
  Layers,
  Play,
  RotateCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  BmpPolarityMode,
  BmpScalingMode,
  BmpSimulationConfig,
  CoupledTwinSnapshot,
  ParsedBmpRaster,
} from '../contracts';
import {
  mapBmpPixelToDpd,
  maxDpdForBpp,
  resolveEffectiveBmpPolarity,
  resolvePaletteDpd,
} from '../domains';
import {
  BUILTIN_BMP_TEMPLATES,
  encodeSyntheticBmpArrayBuffer,
  parseBmpArrayBuffer,
} from '../utils/bmpCodec';
import type { Language, ResolvedTheme } from '../utils/themeAndI18n';

export interface BmpPatternModalProps {
  open: boolean;
  snapshot: CoupledTwinSnapshot;
  lang: Language;
  resolvedTheme: ResolvedTheme;
  onApplyBmpConfig: (bmpConfig: BmpSimulationConfig | undefined) => void;
  onClose: () => void;
}

const DPD_COLORS_LIGHT = ['#f4f8f8', '#9cc6cf', '#4c8c99', '#205b6d', '#366863', '#8b6a4e', '#9e3f44'];
const DPD_COLORS_DARK = ['#122730', '#2b5d68', '#4f959f', '#8bcac8', '#a5d1c2', '#dbb99c', '#e78e87'];

export const BmpPatternModal: React.FC<BmpPatternModalProps> = ({
  open,
  snapshot,
  lang,
  resolvedTheme,
  onApplyBmpConfig,
  onClose,
}) => {
  const zh = lang === 'zh';
  const isLight = resolvedTheme === 'light';
  const activeCfg = snapshot.controls.bmpConfig;

  const [raster, setRaster] = useState<ParsedBmpRaster>(() =>
    activeCfg?.raster ??
    parseBmpArrayBuffer(
      BUILTIN_BMP_TEMPLATES[0].buildBuffer(),
      BUILTIN_BMP_TEMPLATES[0].fileName
    )
  );
  const [polarity, setPolarity] = useState<BmpPolarityMode>(activeCfg?.polarity ?? 'auto');
  const [transposeXY, setTransposeXY] = useState<boolean>(activeCfg?.transposeXY ?? false);
  const [scalingMode, setScalingMode] = useState<BmpScalingMode>(
    activeCfg?.scalingMode ?? 'fit_active_zone'
  );
  const [showUnderlay, setShowUnderlay] = useState<boolean>(
    activeCfg?.showUnderlayInVp3 ?? true
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [rawBuf, setRawBuf] = useState<ArrayBuffer | null>(null);

  const rawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dpdCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (open && activeCfg?.raster) {
      setRaster(activeCfg.raster);
      setPolarity(activeCfg.polarity);
      setTransposeXY(activeCfg.transposeXY);
      setScalingMode(activeCfg.scalingMode);
      setShowUnderlay(activeCfg.showUnderlayInVp3 ?? true);
    }
  }, [activeCfg, open]);

  const paletteDpd = useMemo(
    () => resolvePaletteDpd(snapshot.controls.bppMode, snapshot.preset.waveform.palette_dpd),
    [snapshot.controls.bppMode, snapshot.preset.waveform.palette_dpd]
  );
  const maxDpd = Math.min(
    snapshot.controls.dpd,
    maxDpdForBpp(snapshot.controls.bppMode, paletteDpd)
  );
  const resolvedPol = useMemo(
    () => resolveEffectiveBmpPolarity(raster, polarity),
    [polarity, raster]
  );

  const previewStats = useMemo(() => {
    const effW = transposeXY ? raster.height : raster.width;
    const effH = transposeXY ? raster.width : raster.height;
    const hist = [0, 0, 0, 0, 0, 0, 0];
    let nonzero = 0;
    for (let ry = 0; ry < raster.height; ry += 1) {
      for (let rx = 0; rx < raster.width; rx += 1) {
        const d = mapBmpPixelToDpd(raster, rx, ry, resolvedPol, maxDpd);
        hist[Math.min(6, Math.max(0, d))] += 1;
        if (d > 0) nonzero += 1;
      }
    }
    const total = Math.max(1, raster.width * raster.height);
    return { effW, effH, hist, nonzero, coveragePct: (nonzero / total) * 100 };
  }, [maxDpd, raster, resolvedPol, transposeXY]);

  useEffect(() => {
    if (!open) return;
    const drawPreview = (canvas: HTMLCanvasElement | null, mode: 'raw' | 'dpd') => {
      if (!canvas) return;
      const effW = previewStats.effW;
      const effH = previewStats.effH;
      const maxDim = 220;
      const scale = Math.min(maxDim / Math.max(1, effW), 145 / Math.max(1, effH));
      const cw = Math.max(48, Math.round(effW * scale));
      const ch = Math.max(48, Math.round(effH * scale));
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const img = ctx.createImageData(cw, ch);
      const ramp = isLight ? DPD_COLORS_LIGHT : DPD_COLORS_DARK;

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
            const d = mapBmpPixelToDpd(raster, rx, ry, resolvedPol, maxDpd);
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
    drawPreview(rawCanvasRef.current, 'raw');
    drawPreview(dpdCanvasRef.current, 'dpd');
  }, [isLight, maxDpd, open, previewStats.effH, previewStats.effW, raster, resolvedPol, transposeXY]);

  if (!open) return null;

  const loadFromBuffer = (buf: ArrayBuffer, name: string) => {
    try {
      const parsed = parseBmpArrayBuffer(buf, name);
      setRaster(parsed);
      setRawBuf(buf);
      setErrorMsg(null);
      // Auto-suggest transpose when width matches printhead nozzle count and height >> width
      if (parsed.height > parsed.width * 2.4) {
        setTransposeXY(true);
      } else {
        setTransposeXY(false);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleFile = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        loadFromBuffer(reader.result, file.name);
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleDownloadCurrentBmp = () => {
    const buf =
      rawBuf ??
      encodeSyntheticBmpArrayBuffer({
        width: raster.width,
        height: raster.height,
        bitDepth: 4,
        maxLevel: Math.max(1, maxDpd),
        pixelLevelAt: (x, y) => mapBmpPixelToDpd(raster, x, y, resolvedPol, maxDpd),
      });
    const url = URL.createObjectURL(new Blob([buf], { type: 'image/bmp' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = raster.fileName.endsWith('.bmp') ? raster.fileName : `${raster.fileName}.bmp`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center backdrop-blur-sm p-3 sm:p-5"
      style={{ backgroundColor: 'var(--backdrop-bg)' }}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="ojt-scroll max-w-4xl w-full max-h-[92vh] overflow-y-auto rounded-xl border"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--line-strong)',
          boxShadow: 'var(--shadow-dialog)',
          color: 'var(--ink)',
        }}
      >
        <div
          className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b px-5 py-3.5 backdrop-blur-md"
          style={{ backgroundColor: 'var(--header-bg)', borderColor: 'var(--line)' }}
        >
          <div>
            <div className="ojt-eyebrow flex items-center gap-1.5">
              <ImageIcon className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
              <span>RASTER BITMAP (.BMP) INPUT · 7-DOMAIN COUPLED SIMULATION</span>
            </div>
            <h2 className="ojt-serif-title text-base sm:text-lg mt-0.5">
              {zh
                ? '导入 BMP 位图版图并驱动七域多物理场喷印模拟'
                : 'Import .BMP Raster Layout & Run Coupled 7-Domain Simulation'}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="ojt-btn !p-1.5" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {/* File Dropzone + Built-in Synthetic Templates */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <label
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleFile(e.dataTransfer.files?.[0]);
              }}
              className="md:col-span-5 rounded-xl border-2 border-dashed p-4 flex flex-col items-center justify-center text-center gap-1.5 cursor-pointer transition hover:opacity-90"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--accent-border)',
              }}
            >
              <Upload className="h-5 w-5" style={{ color: 'var(--accent)' }} />
              <div className="font-semibold" style={{ color: 'var(--ink)' }}>
                {zh ? '拖拽或点击选择本地 .bmp 位图' : 'Drop or Choose Local .BMP File'}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--muted)' }}>
                {zh
                  ? '支持 1 / 2 / 4 / 8 / 24 / 32-bit 无压缩 BMP，100% 浏览器内存解析'
                  : 'Supports 1/2/4/8/24/32-bit uncompressed DIB in local browser RAM'}
              </div>
              <input
                type="file"
                accept=".bmp,image/bmp,image/x-bmp"
                onChange={(e) => handleFile(e.target.files?.[0])}
                className="hidden"
              />
            </label>

            <div className="md:col-span-7 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--muted)' }}>
                <span>{zh ? '或一键载入内置标准测试 BMP 图样:' : 'Or load a built-in synthetic test .BMP:'}</span>
                <button
                  type="button"
                  onClick={handleDownloadCurrentBmp}
                  className="inline-flex items-center gap-1 font-medium hover:underline"
                  style={{ color: 'var(--accent)' }}
                >
                  <Download className="h-3 w-3" />
                  <span>{zh ? '下载当前 .bmp 文件' : 'Download .bmp'}</span>
                </button>
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                {BUILTIN_BMP_TEMPLATES.map((tpl) => {
                  const selected = raster.fileName === tpl.fileName;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => loadFromBuffer(tpl.buildBuffer(), tpl.fileName)}
                      className="ojt-subcard px-3 py-1.5 text-left flex items-center justify-between gap-2 border transition"
                      style={
                        selected
                          ? {
                              backgroundColor: 'var(--accent-soft)',
                              borderColor: 'var(--accent)',
                            }
                          : undefined
                      }
                    >
                      <div className="min-w-0">
                        <div className="font-semibold truncate" style={{ color: 'var(--ink)' }}>
                          {zh ? tpl.titleZh : tpl.titleEn}
                        </div>
                        <div className="text-[10.5px] truncate" style={{ color: 'var(--muted)' }}>
                          {zh ? tpl.descZh : tpl.descEn}
                        </div>
                      </div>
                      <span className="ojt-pill-accent px-1.5 py-0.5 font-mono text-[10px] shrink-0">
                        .bmp
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="ojt-pill-alert px-3 py-2 text-xs font-medium">{errorMsg}</div>
          )}

          {/* Dual Canvas Preview + Mapping Controls */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-7 ojt-subcard p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                <strong className="font-mono truncate max-w-[240px]" style={{ color: 'var(--ink)' }}>
                  {raster.fileName}
                </strong>
                <span className="font-mono ojt-tabular" style={{ color: 'var(--accent)' }}>
                  {previewStats.effW}×{previewStats.effH}px · {raster.bitDepth}-bit ·{' '}
                  {zh ? '覆盖率' : 'Ink'} {previewStats.coveragePct.toFixed(1)}%
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-lg border p-2 flex flex-col items-center gap-1" style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--line)' }}>
                  <span className="text-[10px] font-mono" style={{ color: 'var(--muted)' }}>
                    {zh ? '原始 BMP 灰度栅格' : 'Raw BMP Luminance'}
                  </span>
                  <canvas ref={rawCanvasRef} className="rounded border max-w-full" style={{ borderColor: 'var(--line)', imageRendering: 'pixelated' }} />
                </div>
                <div className="rounded-lg border p-2 flex flex-col items-center gap-1" style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--line)' }}>
                  <span className="text-[10px] font-mono" style={{ color: 'var(--accent)' }}>
                    {zh ? `量化脉冲映射 (0..${maxDpd} dpd)` : `Quantized Firing (0..${maxDpd} dpd)`}
                  </span>
                  <canvas ref={dpdCanvasRef} className="rounded border max-w-full" style={{ borderColor: 'var(--line)', imageRendering: 'pixelated' }} />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 font-mono ojt-tabular text-[10px]">
                {previewStats.hist.slice(0, maxDpd + 1).map((cnt, d) => (
                  <span key={d} className={d === 0 ? 'ojt-subcard px-1.5 py-0.5' : 'ojt-pill-accent px-1.5 py-0.5'}>
                    {d}dpd: {cnt}
                  </span>
                ))}
              </div>
            </div>

            <div className="md:col-span-5 ojt-subcard p-3 space-y-2.5 flex flex-col justify-between">
              <div className="space-y-2.5">
                <div>
                  <div className="text-[11px] font-medium mb-1" style={{ color: 'var(--ink)' }}>
                    {zh ? '像素—液滴极性映射' : 'Pixel-to-Droplet Polarity'}
                  </div>
                  <select
                    value={polarity}
                    onChange={(e) => setPolarity(e.target.value as BmpPolarityMode)}
                    className="w-full rounded-md border px-2 py-1.5 text-xs font-medium"
                    style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--line-strong)', color: 'var(--ink)' }}
                  >
                    <option value="auto">
                      {zh ? `自动识别 (当前: ${resolvedPol})` : `Auto (${resolvedPol})`}
                    </option>
                    <option value="dark_is_ink">{zh ? '深色为墨 (白底黑图)' : 'Dark = Ink (White bg)'}</option>
                    <option value="bright_is_ink">{zh ? '浅色为墨 (黑底亮图)' : 'Bright = Ink (Black bg)'}</option>
                    <option value="direct_index">{zh ? '调色板索引直通 (0..N dpd)' : 'Direct Palette Index (0..N dpd)'}</option>
                  </select>
                </div>

                <div>
                  <div className="text-[11px] font-medium mb-1" style={{ color: 'var(--ink)' }}>
                    {zh ? '物理尺度映射模式' : 'Physical Spatial Scaling'}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setScalingMode('fit_active_zone')}
                      className={`ojt-btn !py-1.5 !text-[11px] ${scalingMode === 'fit_active_zone' ? 'ojt-btn-primary' : ''}`}
                    >
                      {zh ? '铺满有源打印区' : 'Fit Active Die'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setScalingMode('physical_pitch')}
                      className={`ojt-btn !py-1.5 !text-[11px] ${scalingMode === 'physical_pitch' ? 'ojt-btn-primary' : ''}`}
                    >
                      {zh ? '1:1 物理节距' : '1:1 Encoder×NPI'}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-0.5">
                  <span className="text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                    {zh ? '扫描轴与喷孔排 90° 转置' : 'Transpose X/Y (90°)'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setTransposeXY((t) => !t)}
                    className={`ojt-btn !px-2 !py-1 !text-[11px] ${transposeXY ? 'ojt-btn-primary' : ''}`}
                  >
                    <RotateCw className="h-3 w-3" />
                    <span>{transposeXY ? (zh ? '已转置 H×W' : 'Transposed') : 'W×H'}</span>
                  </button>
                </div>

                <label className="flex items-center justify-between gap-2 pt-0.5 cursor-pointer">
                  <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                    <Layers className="h-3.5 w-3.5" style={{ color: 'var(--sage)' }} />
                    <span>{zh ? '视窗 03 叠加 BMP 参考底图' : 'Show BMP Underlay in VP3'}</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={showUnderlay}
                    onChange={(e) => setShowUnderlay(e.target.checked)}
                    className="h-4 w-4 rounded"
                    style={{ accentColor: 'var(--accent)' }}
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3" style={{ borderColor: 'var(--line)' }}>
            <div>
              {activeCfg?.enabled && (
                <button
                  type="button"
                  onClick={() => {
                    onApplyBmpConfig(undefined);
                    onClose();
                  }}
                  className="ojt-btn"
                >
                  <Trash2 className="h-3.5 w-3.5" style={{ color: 'var(--alert)' }} />
                  <span>{zh ? '退出 BMP 模式恢复合成测试场' : 'Clear BMP & Restore Synthetic Field'}</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={onClose} className="ojt-btn">
                {zh ? '取消' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  onApplyBmpConfig({
                    enabled: true,
                    raster,
                    polarity,
                    transposeXY,
                    scalingMode,
                    showUnderlayInVp3: showUnderlay,
                  });
                  onClose();
                }}
                className="ojt-btn ojt-btn-primary"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{zh ? '载入四视窗执行物理模拟' : 'Simulate BMP in 4 Viewports'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

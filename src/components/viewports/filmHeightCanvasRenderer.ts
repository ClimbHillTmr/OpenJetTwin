import type {
  CrossSectionProfile,
  LevelingFrameResult,
  LevelingSpectralField,
} from '../../contracts/index.ts';
import type { ScientificCanvasPalette } from '../../utils/themeAndI18n.ts';

export interface FilmHoverCell {
  row: number;
  col: number;
}

export interface FilmMapPlotRect {
  plotX: number;
  plotY: number;
  plotSize: number;
  colorbarX: number;
  colorbarW: number;
}

export interface FilmRenderOptions {
  zh?: boolean;
}

// Perceptually uniform, colorblind-safe Teal -> Seafoam -> Amber -> Ivory LUT
const FILM_LUT_STOPS: readonly { t: number; rgb: readonly [number, number, number] }[] = [
  { t: 0.0, rgb: [19, 68, 84] },
  { t: 0.25, rgb: [34, 112, 130] },
  { t: 0.5, rgb: [89, 165, 162] },
  { t: 0.78, rgb: [212, 162, 89] },
  { t: 1.0, rgb: [247, 235, 210] },
];

export function isDarkCanvasPalette(palette: Pick<ScientificCanvasPalette, 'bg'>): boolean {
  const hex = palette.bg.trim();
  if (!hex.startsWith('#') || (hex.length !== 7 && hex.length !== 4)) return false;
  const full =
    hex.length === 4
      ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
      : hex;
  const r = parseInt(full.slice(1, 3), 16);
  const g = parseInt(full.slice(3, 5), 16);
  const b = parseInt(full.slice(5, 7), 16);
  if (!Number.isFinite(r + g + b)) return false;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 110;
}

export function sampleFilmLutRgb(tNorm: number): [number, number, number] {
  const t = Number.isFinite(tNorm) ? Math.min(1, Math.max(0, tNorm)) : 0;
  for (let i = 0; i < FILM_LUT_STOPS.length - 1; i += 1) {
    const a = FILM_LUT_STOPS[i];
    const b = FILM_LUT_STOPS[i + 1];
    if (t <= b.t || i === FILM_LUT_STOPS.length - 2) {
      const span = Math.max(1e-6, b.t - a.t);
      const u = Math.min(1, Math.max(0, (t - a.t) / span));
      return [
        Math.round(a.rgb[0] + (b.rgb[0] - a.rgb[0]) * u),
        Math.round(a.rgb[1] + (b.rgb[1] - a.rgb[1]) * u),
        Math.round(a.rgb[2] + (b.rgb[2] - a.rgb[2]) * u),
      ];
    }
  }
  const last = FILM_LUT_STOPS[FILM_LUT_STOPS.length - 1].rgb;
  return [last[0], last[1], last[2]];
}

/**
 * Maps film height [nm] to colorblind-safe Teal-Amber-Ivory RGB, keeping dry pixels (<= 0 nm)
 * visually distinct from wetted liquid regions.
 */
export function heightToFilmRgb(
  heightNm: number,
  maxScaleNm: number,
  isNight: boolean
): [number, number, number] {
  if (!Number.isFinite(heightNm) || heightNm <= 1e-3) {
    return isNight ? [14, 32, 40] : [233, 241, 243];
  }
  const safeMax = Number.isFinite(maxScaleNm) && maxScaleNm > 1e-3 ? maxScaleNm : 100;
  return sampleFilmLutRgb(heightNm / safeMax);
}

export function clampSliceIndex(index: number, gridN: number): number {
  const safeN = Math.max(1, Math.floor(gridN));
  if (!Number.isFinite(index)) return Math.floor(safeN / 2);
  return Math.min(safeN - 1, Math.max(0, Math.round(index)));
}

/**
 * Anchors color scale to initial deposited peak height `field.h0Nm` so capillary leveling
 * and evaporative shrinkage visibly flatten and lower peak colors as time progresses.
 */
export function computeFilmColorScaleMaxNm(
  field: Pick<LevelingSpectralField, 'h0Nm' | 'filmRegime'>,
  _frame?: LevelingFrameResult
): number {
  if (field.filmRegime === 'empty' || field.h0Nm.length === 0) {
    return 100;
  }
  let maxH = 0;
  for (let i = 0; i < field.h0Nm.length; i += 1) {
    const v = field.h0Nm[i];
    if (Number.isFinite(v) && v > maxH) maxH = v;
  }
  return maxH > 1 ? maxH : 100;
}

export function computeFilmMapPlotRect(width: number, height: number): FilmMapPlotRect {
  const w = Math.max(240, width);
  const h = Math.max(200, height);
  const padL = 50;
  const padR = 72;
  const padT = 26;
  const padB = 30;
  const availW = Math.max(80, w - padL - padR);
  const availH = Math.max(80, h - padT - padB);
  const plotSize = Math.min(availW, availH);
  const plotX = padL + Math.round((availW - plotSize) * 0.5);
  const plotY = padT + Math.round((availH - plotSize) * 0.5);
  const colorbarW = 14;
  const colorbarX = plotX + plotSize + 14;
  return { plotX, plotY, plotSize, colorbarX, colorbarW };
}

export function mapCanvasPointToCell(
  localX: number,
  localY: number,
  width: number,
  height: number,
  gridN: number
): FilmHoverCell | null {
  const rect = computeFilmMapPlotRect(width, height);
  if (
    localX < rect.plotX ||
    localX > rect.plotX + rect.plotSize ||
    localY < rect.plotY ||
    localY > rect.plotY + rect.plotSize
  ) {
    return null;
  }
  return clampCanvasPointToCell(localX, localY, width, height, gridN);
}

export function clampCanvasPointToCell(
  localX: number,
  localY: number,
  width: number,
  height: number,
  gridN: number
): FilmHoverCell {
  const safeN = Math.max(1, Math.floor(gridN));
  const rect = computeFilmMapPlotRect(width, height);
  const u = Math.min(0.999999, Math.max(0, (localX - rect.plotX) / Math.max(1, rect.plotSize)));
  const v = Math.min(0.999999, Math.max(0, (localY - rect.plotY) / Math.max(1, rect.plotSize)));
  const col = clampSliceIndex(Math.floor(u * safeN), safeN);
  // +Y is at top of canvas (py = 0 => row = gridN - 1)
  const row = clampSliceIndex(safeN - 1 - Math.floor(v * safeN), safeN);
  return { row, col };
}

function formatNmCompact(valNm: number): string {
  if (!Number.isFinite(valNm)) return '0 nm';
  if (Math.abs(valNm) >= 2000) return `${(valNm / 1000).toFixed(2)} µm`;
  if (Math.abs(valNm) >= 100) return `${valNm.toFixed(0)} nm`;
  return `${valNm.toFixed(1)} nm`;
}

let cachedOffscreenCanvas: HTMLCanvasElement | null = null;
let cachedOffscreenN = 0;
let cachedImageData: ImageData | null = null;

function getOffscreenTarget(
  gridN: number
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; img: ImageData } | null {
  if (typeof document === 'undefined') return null;
  if (!cachedOffscreenCanvas || cachedOffscreenN !== gridN) {
    cachedOffscreenCanvas = document.createElement('canvas');
    cachedOffscreenCanvas.width = gridN;
    cachedOffscreenCanvas.height = gridN;
    cachedOffscreenN = gridN;
    cachedImageData = null;
  }
  const ctx = cachedOffscreenCanvas.getContext('2d');
  if (!ctx) return null;
  if (!cachedImageData || cachedImageData.width !== gridN || cachedImageData.height !== gridN) {
    cachedImageData = ctx.createImageData(gridN, gridN);
  }
  return { canvas: cachedOffscreenCanvas, ctx, img: cachedImageData };
}

/**
 * Renders the 2D 128x128 thin-film height field with a perceptually uniform Teal-Amber-Ivory LUT,
 * draggable horizontal/vertical slice crosshair, hover readout pill, and calibrated colorbar.
 */
export function renderFilmHeightMapCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  field: LevelingSpectralField,
  frame: LevelingFrameResult,
  sliceAxis: 'x' | 'y',
  sliceIndex: number,
  hoverCell: FilmHoverCell | null,
  palette: ScientificCanvasPalette,
  options?: FilmRenderOptions
): void {
  const w = Math.max(240, width);
  const h = Math.max(200, height);
  const isNight = isDarkCanvasPalette(palette);
  const zh = options?.zh ?? false;

  const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
  bgGrad.addColorStop(0, palette.bg);
  bgGrad.addColorStop(1, palette.bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  const rect = computeFilmMapPlotRect(w, h);
  const { plotX, plotY, plotSize, colorbarX, colorbarW } = rect;
  const gridN = Math.max(1, field.gridN);
  const safeSlice = clampSliceIndex(sliceIndex, gridN);
  const halfPatchUm = field.patchSizeMm * 500;
  const maxScaleNm = computeFilmColorScaleMaxNm(field, frame);
  const showDryPrimary = frame.isDryCured || frame.coffeeRingEnabled;
  const heightArr = showDryPrimary ? frame.dryHeightNm : frame.wetHeightNm;

  // 1. Render 128x128 raster field inside plot square
  const off = getOffscreenTarget(gridN);
  if (off && heightArr.length === gridN * gridN) {
    const data = off.img.data;
    for (let py = 0; py < gridN; py += 1) {
      const ry = gridN - 1 - py;
      const srcRowOff = ry * gridN;
      const dstRowOff = py * gridN;
      for (let cx = 0; cx < gridN; cx += 1) {
        const valNm = field.filmRegime === 'empty' ? 0 : heightArr[srcRowOff + cx];
        const [r, g, b] = heightToFilmRgb(valNm, maxScaleNm, isNight);
        const p = (dstRowOff + cx) * 4;
        data[p] = r;
        data[p + 1] = g;
        data[p + 2] = b;
        data[p + 3] = 255;
      }
    }
    off.ctx.putImageData(off.img, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(off.canvas, plotX, plotY, plotSize, plotSize);
    ctx.restore();
  } else {
    const [r, g, b] = heightToFilmRgb(0, maxScaleNm, isNight);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(plotX, plotY, plotSize, plotSize);
  }

  // Subtle spatial grid lines over plot
  ctx.save();
  ctx.strokeStyle = isNight ? 'rgba(255,255,255,0.07)' : 'rgba(23,50,60,0.08)';
  ctx.lineWidth = 1;
  for (let i = 1; i <= 3; i += 1) {
    const f = i / 4;
    const gx = plotX + f * plotSize;
    const gy = plotY + f * plotSize;
    ctx.beginPath();
    ctx.moveTo(gx, plotY);
    ctx.lineTo(gx, plotY + plotSize);
    ctx.moveTo(plotX, gy);
    ctx.lineTo(plotX + plotSize, gy);
    ctx.stroke();
  }
  ctx.restore();

  // Plot frame border
  ctx.strokeStyle = palette.axis;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(plotX, plotY, plotSize, plotSize);

  // Header caption above plot
  ctx.save();
  ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = palette.ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const fieldLabel = showDryPrimary
    ? zh ? 'h_dry(x,y,t) 干膜' : 'h_dry(x,y,t) Dry'
    : zh ? 'h_wet(x,y,t) 湿膜' : 'h_wet(x,y,t) Wet';
  ctx.fillText(
    `${fieldLabel} · ${(field.patchSizeMm * 1000).toFixed(0)}×${(field.patchSizeMm * 1000).toFixed(0)} µm (${field.dxUm.toFixed(1)} µm/px)`,
    plotX,
    plotY - 12
  );
  ctx.restore();

  // Axes ticks (-halfPatchUm .. +halfPatchUm)
  ctx.save();
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = palette.muted;
  const tickFracs = [0, 0.25, 0.5, 0.75, 1.0];
  for (const frac of tickFracs) {
    const valUm = -halfPatchUm + frac * (2 * halfPatchUm);
    const xPos = plotX + frac * plotSize;
    ctx.textAlign = frac === 0 ? 'left' : frac === 1 ? 'right' : 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(`${Math.round(valUm)}`, xPos, plotY + plotSize + 5);

    const yValUm = halfPatchUm - frac * (2 * halfPatchUm);
    const yPos = plotY + frac * plotSize;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${Math.round(yValUm)}`, plotX - 5, yPos);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('X [µm]', plotX + plotSize * 0.5, plotY + plotSize + 17);
  ctx.restore();

  // Empty state message
  if (field.filmRegime === 'empty' || field.depositedVolumeUm3 <= 1e-6) {
    ctx.save();
    ctx.fillStyle = isNight ? 'rgba(13, 30, 37, 0.78)' : 'rgba(244, 249, 249, 0.85)';
    const boxW = Math.min(plotSize - 24, 280);
    const boxH = 48;
    const bx = plotX + (plotSize - boxW) * 0.5;
    const by = plotY + (plotSize - boxH) * 0.5;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 8);
    ctx.fill();
    ctx.strokeStyle = palette.axis;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.font = '600 11px sans-serif';
    ctx.fillStyle = palette.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      zh ? '当前观测区无沉积液滴' : 'No deposited droplets inside ROI',
      plotX + plotSize * 0.5,
      by + 18
    );
    ctx.font = '10px sans-serif';
    ctx.fillStyle = palette.muted;
    ctx.fillText(
      zh ? '请检查出墨状态或调大视野 (0.8 / 1.6 mm)' : 'Check jetting state or widen patch FOV',
      plotX + plotSize * 0.5,
      by + 34
    );
    ctx.restore();
  } else {
    // 2. Draggable Cross-Section Crosshair Line
    const sliceCoordUm = -halfPatchUm + (safeSlice + 0.5) * field.dxUm;
    const lineColor = isNight ? '#fbbf24' : '#b45309';

    ctx.save();
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 4]);

    if (sliceAxis === 'x') {
      const py = plotY + ((gridN - 0.5 - safeSlice) / gridN) * plotSize;
      ctx.beginPath();
      ctx.moveTo(plotX, py);
      ctx.lineTo(plotX + plotSize, py);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.fillStyle = lineColor;
      ctx.beginPath();
      ctx.arc(plotX + 4, py, 4, 0, Math.PI * 2);
      ctx.arc(plotX + plotSize - 4, py, 4, 0, Math.PI * 2);
      ctx.fill();

      const tag = `Y=${sliceCoordUm.toFixed(0)}µm`;
      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = ctx.measureText(tag).width + 10;
      const tagY = Math.max(plotY + 4, Math.min(plotY + plotSize - 20, py - 19));
      ctx.fillStyle = isNight ? 'rgba(15,35,43,0.88)' : 'rgba(251,253,251,0.92)';
      ctx.beginPath();
      ctx.roundRect(plotX + plotSize - tw - 6, tagY, tw, 16, 4);
      ctx.fill();
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = lineColor;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag, plotX + plotSize - tw - 1, tagY + 8.5);
    } else {
      const px = plotX + ((safeSlice + 0.5) / gridN) * plotSize;
      ctx.beginPath();
      ctx.moveTo(px, plotY);
      ctx.lineTo(px, plotY + plotSize);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.fillStyle = lineColor;
      ctx.beginPath();
      ctx.arc(px, plotY + 4, 4, 0, Math.PI * 2);
      ctx.arc(px, plotY + plotSize - 4, 4, 0, Math.PI * 2);
      ctx.fill();

      const tag = `X=${sliceCoordUm.toFixed(0)}µm`;
      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = ctx.measureText(tag).width + 10;
      const tagX = Math.max(plotX + 6, Math.min(plotX + plotSize - tw - 6, px + 6));
      ctx.fillStyle = isNight ? 'rgba(15,35,43,0.88)' : 'rgba(251,253,251,0.92)';
      ctx.beginPath();
      ctx.roundRect(tagX, plotY + 6, tw, 16, 4);
      ctx.fill();
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = lineColor;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag, tagX + 5, plotY + 14.5);
    }
    ctx.restore();

    // 3. Hover cell reticle & readout
    if (hoverCell) {
      const hc = clampSliceIndex(hoverCell.col, gridN);
      const hr = clampSliceIndex(hoverCell.row, gridN);
      const hx = plotX + ((hc + 0.5) / gridN) * plotSize;
      const hy = plotY + ((gridN - 0.5 - hr) / gridN) * plotSize;
      const idx = hr * gridN + hc;
      const xUm = -halfPatchUm + (hc + 0.5) * field.dxUm;
      const yUm = -halfPatchUm + (hr + 0.5) * field.dxUm;
      const h0Val = field.h0Nm[idx] ?? 0;
      const htVal = frame.wetHeightNm[idx] ?? 0;
      const hDryVal = frame.dryHeightNm[idx] ?? 0;

      ctx.save();
      ctx.strokeStyle = isNight ? '#ffffff' : '#17323c';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(hx, hy, 5.5, 0, Math.PI * 2);
      ctx.stroke();

      const readout = `(${xUm.toFixed(0)},${yUm.toFixed(0)})µm · h₀=${formatNmCompact(h0Val)} · h(t)=${formatNmCompact(htVal)} · dry=${formatNmCompact(hDryVal)}`;
      ctx.font = '500 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      const rw = Math.min(plotSize - 12, ctx.measureText(readout).width + 12);
      ctx.fillStyle = isNight ? 'rgba(12, 27, 34, 0.90)' : 'rgba(251, 253, 251, 0.92)';
      ctx.beginPath();
      ctx.roundRect(plotX + 6, plotY + plotSize - 24, rw, 18, 5);
      ctx.fill();
      ctx.strokeStyle = palette.axis;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = palette.ink;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(readout, plotX + 12, plotY + plotSize - 14.5, rw - 10);
      ctx.restore();
    }
  }

  // 4. Vertical Colorbar
  ctx.save();
  for (let py = 0; py < plotSize; py += 1) {
    const tNorm = 1 - py / Math.max(1, plotSize - 1);
    const [r, g, b] = sampleFilmLutRgb(tNorm);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(colorbarX, plotY + py, colorbarW, 1.5);
  }
  ctx.strokeStyle = palette.axis;
  ctx.lineWidth = 1;
  ctx.strokeRect(colorbarX, plotY, colorbarW, plotSize);

  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = palette.muted;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const cbLabelX = colorbarX + colorbarW + 5;
  ctx.fillText(formatNmCompact(maxScaleNm), cbLabelX, plotY + 5);
  ctx.fillText(formatNmCompact(maxScaleNm * 0.5), cbLabelX, plotY + plotSize * 0.5);
  ctx.fillText('0 nm', cbLabelX, plotY + plotSize - 4);
  ctx.restore();
}

/**
 * Renders the synchronized 1D cross-sectional profile:
 * dashed h0(x), filled solid h(x,t), optional h_dry(x) shrinkage curve, and mean thickness line.
 */
export function renderCrossSectionProfileCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  profile: CrossSectionProfile,
  frame: LevelingFrameResult,
  palette: ScientificCanvasPalette,
  options?: FilmRenderOptions
): void {
  const w = Math.max(240, width);
  const h = Math.max(120, height);
  const isNight = isDarkCanvasPalette(palette);
  const zh = options?.zh ?? false;

  const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
  bgGrad.addColorStop(0, palette.bg);
  bgGrad.addColorStop(1, palette.bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  const padL = 52;
  const padR = 16;
  const padT = 24;
  const padB = 26;
  const pw = Math.max(60, w - padL - padR);
  const ph = Math.max(40, h - padT - padB);

  const n = profile.coordUm.length;
  let maxValNm = 50;
  for (let i = 0; i < n; i += 1) {
    const a = profile.h0Nm[i];
    const b = profile.hWetNm[i];
    const c = profile.hDryNm[i];
    if (Number.isFinite(a) && a > maxValNm) maxValNm = a;
    if (Number.isFinite(b) && b > maxValNm) maxValNm = b;
    if (Number.isFinite(c) && c > maxValNm) maxValNm = c;
  }
  const yMaxNm = maxValNm * 1.15;

  // Grid & Y ticks
  ctx.save();
  ctx.strokeStyle = palette.grid;
  ctx.lineWidth = 1;
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = palette.muted;
  for (let i = 0; i <= 4; i += 1) {
    const f = i / 4;
    const py = padT + (1 - f) * ph;
    ctx.beginPath();
    ctx.moveTo(padL, py);
    ctx.lineTo(padL + pw, py);
    ctx.stroke();

    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(formatNmCompact(yMaxNm * f), padL - 6, py);
  }

  const xMinUm = n > 0 ? profile.coordUm[0] : -400;
  const xMaxUm = n > 0 ? profile.coordUm[n - 1] : 400;
  const xSpan = Math.max(1e-3, xMaxUm - xMinUm);
  for (let i = 0; i <= 4; i += 1) {
    const f = i / 4;
    const px = padL + f * pw;
    ctx.beginPath();
    ctx.moveTo(px, padT);
    ctx.lineTo(px, padT + ph);
    ctx.stroke();

    const xv = xMinUm + f * xSpan;
    ctx.textAlign = i === 0 ? 'left' : i === 4 ? 'right' : 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(`${Math.round(xv)} µm`, px, padT + ph + 5);
  }
  ctx.restore();

  ctx.strokeStyle = palette.axis;
  ctx.lineWidth = 1;
  ctx.strokeRect(padL, padT, pw, ph);

  const sliceAxisLabel =
    profile.axis === 'x'
      ? zh ? `X 剖面 (Row #${profile.index})` : `X-Slice (Row #${profile.index})`
      : zh ? `Y 剖面 (Col #${profile.index})` : `Y-Slice (Col #${profile.index})`;

  ctx.save();
  ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = palette.ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(sliceAxisLabel, padL, padT - 12);
  ctx.restore();

  if (frame.filmRegime === 'empty' || n === 0) {
    ctx.save();
    ctx.font = '11px sans-serif';
    ctx.fillStyle = palette.muted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      zh ? '当前剖线无沉积液滴' : 'No deposited film along active slice',
      padL + pw * 0.5,
      padT + ph * 0.5
    );
    ctx.restore();
    return;
  }

  const toX = (i: number) => padL + ((profile.coordUm[i] - xMinUm) / xSpan) * pw;
  const toY = (valNm: number) =>
    padT + (1 - Math.min(1, Math.max(0, (Number.isFinite(valNm) ? valNm : 0) / yMaxNm))) * ph;

  const activeSeries = frame.isDryCured ? profile.hDryNm : profile.hWetNm;
  const meanNm = frame.isDryCured ? frame.meanDryThicknessNm : frame.meanWetThicknessNm;
  const showDryOverlay =
    !frame.isDryCured &&
    (frame.meanDryThicknessNm < frame.meanWetThicknessNm * 0.995 || frame.coffeeRingEnabled);

  // 1. Filled solid h(x, t) area
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(toX(0), padT + ph);
  for (let i = 0; i < n; i += 1) {
    ctx.lineTo(toX(i), toY(activeSeries[i]));
  }
  ctx.lineTo(toX(n - 1), padT + ph);
  ctx.closePath();
  const fillGrad = ctx.createLinearGradient(0, padT, 0, padT + ph);
  fillGrad.addColorStop(0, isNight ? 'rgba(139, 202, 200, 0.34)' : 'rgba(32, 91, 109, 0.28)');
  fillGrad.addColorStop(1, isNight ? 'rgba(139, 202, 200, 0.04)' : 'rgba(32, 91, 109, 0.04)');
  ctx.fillStyle = fillGrad;
  ctx.fill();
  ctx.restore();

  // 2. Mean thickness reference dashed line
  const hasMeanRef = Number.isFinite(meanNm) && meanNm > 0;
  const meanY = hasMeanRef ? toY(meanNm) : 0;
  if (hasMeanRef) {
    ctx.save();
    ctx.strokeStyle = palette.sageStroke;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, meanY);
    ctx.lineTo(padL + pw, meanY);
    ctx.stroke();
    ctx.restore();
  }

  // 3. Initial h0(x) dashed curve
  ctx.save();
  ctx.strokeStyle = palette.sandStroke;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  for (let i = 0; i < n; i += 1) {
    const x = toX(i);
    const y = toY(profile.h0Nm[i]);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();

  // 5b. Mean thickness pill aligned cleanly to right side without overlapping left-edge curves
  if (hasMeanRef) {
    ctx.save();
    const meanLabel = `h̄=${formatNmCompact(meanNm)}`;
    ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    const pillPadX = 5;
    const pillW = ctx.measureText(meanLabel).width + pillPadX * 2;
    const pillH = 14;
    const pillX = padL + pw - pillW - 5;
    const preferredY = meanY - pillH - 2 >= padT + 3 ? meanY - pillH - 2 : meanY + 3;
    const pillY = Math.max(padT + 3, Math.min(padT + ph - pillH - 3, preferredY));
    ctx.fillStyle = isNight ? 'rgba(15, 35, 43, 0.86)' : 'rgba(251, 253, 251, 0.90)';
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, 4);
    ctx.fill();
    ctx.strokeStyle = isNight ? 'rgba(168, 207, 193, 0.35)' : 'rgba(62, 105, 101, 0.28)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.fillStyle = palette.sageStroke;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(meanLabel, pillX + pillW * 0.5, pillY + pillH * 0.5 + 0.5);
    ctx.restore();
  }

  // 4. Optional dry film overlay h_dry(x) when solvent shrinkage or coffee-ring active
  if (showDryOverlay) {
    ctx.save();
    ctx.strokeStyle = palette.sageStroke;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < n; i += 1) {
      const x = toX(i);
      const y = toY(profile.hDryNm[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // 5. Primary active curve h(x, t)
  ctx.save();
  ctx.strokeStyle = palette.driveStroke;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  for (let i = 0; i < n; i += 1) {
    const x = toX(i);
    const y = toY(activeSeries[i]);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();

  // 5b. Mean thickness pill aligned cleanly to right side without overlapping left-edge curves
  if (hasMeanRef) {
    ctx.save();
    const meanLabel = `h̄=${formatNmCompact(meanNm)}`;
    ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    const pillPadX = 5;
    const pillW = ctx.measureText(meanLabel).width + pillPadX * 2;
    const pillH = 14;
    const pillX = padL + pw - pillW - 5;
    const preferredY = meanY - pillH - 2 >= padT + 3 ? meanY - pillH - 2 : meanY + 3;
    const pillY = Math.max(padT + 3, Math.min(padT + ph - pillH - 3, preferredY));
    ctx.fillStyle = isNight ? 'rgba(15, 35, 43, 0.86)' : 'rgba(251, 253, 251, 0.90)';
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, 4);
    ctx.fill();
    ctx.strokeStyle = isNight ? 'rgba(168, 207, 193, 0.35)' : 'rgba(62, 105, 101, 0.28)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.fillStyle = palette.sageStroke;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(meanLabel, pillX + pillW * 0.5, pillY + pillH * 0.5 + 0.5);
    ctx.restore();
  }

  // Compact top-right inline legend
  ctx.save();
  ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  let lx = padL + pw;
  const ly = padT - 12;

  if (showDryOverlay) {
    const dryLbl = 'h_dry';
    ctx.fillStyle = palette.sageStroke;
    ctx.fillText(dryLbl, lx, ly);
    lx -= ctx.measureText(dryLbl).width + 14;
  }

  const curLbl = frame.isDryCured ? 'h_dry(x)' : 'h(x,t)';
  ctx.fillStyle = palette.driveStroke;
  ctx.fillText(`━ ${curLbl}`, lx, ly);
  lx -= ctx.measureText(`━ ${curLbl}`).width + 12;

  const initLbl = '╌ h₀(0)';
  ctx.fillStyle = palette.sandStroke;
  ctx.fillText(initLbl, lx, ly);
  ctx.restore();
}

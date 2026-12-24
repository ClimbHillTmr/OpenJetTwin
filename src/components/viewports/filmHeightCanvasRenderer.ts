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

export interface RoiDropletOverlayItem {
  xUm: number;
  yUm: number;
  rWetUm: number;
  passIndex: number;
  isSatellite: boolean;
}

export interface FilmRenderOptions {
  zh?: boolean;
  baselineProfileNm?: Float32Array;
  showDropletOverlay?: boolean;
  roiDroplets?: readonly RoiDropletOverlayItem[];
}

const FONT_UI =
  'Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", sans-serif';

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
    return isNight ? [15, 20, 28] : [243, 246, 249];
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
  const padL = 44;
  const padR = 76;
  const padT = 24;
  const padB = 28;
  const availW = Math.max(80, w - padL - padR);
  const availH = Math.max(80, h - padT - padB);
  const plotSize = Math.min(availW, availH);
  const plotX = padL + Math.round((availW - plotSize) * 0.5);
  const plotY = padT + Math.round((availH - plotSize) * 0.5);
  const colorbarW = 12;
  const colorbarX = plotX + plotSize + 10;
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

const SUPERSAMPLE_RES = 384;
let cachedOffscreenCanvas: HTMLCanvasElement | null = null;
let cachedOffscreenRes = 0;
let cachedImageData: ImageData | null = null;

function getOffscreenTarget(
  res: number
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; img: ImageData } | null {
  if (typeof document === 'undefined') return null;
  if (!cachedOffscreenCanvas || cachedOffscreenRes !== res) {
    cachedOffscreenCanvas = document.createElement('canvas');
    cachedOffscreenCanvas.width = res;
    cachedOffscreenCanvas.height = res;
    cachedOffscreenRes = res;
    cachedImageData = null;
  }
  const ctx = cachedOffscreenCanvas.getContext('2d');
  if (!ctx) return null;
  if (!cachedImageData || cachedImageData.width !== res || cachedImageData.height !== res) {
    cachedImageData = ctx.createImageData(res, res);
  }
  return { canvas: cachedOffscreenCanvas, ctx, img: cachedImageData };
}

function sampleBilinearHeight(
  arr: Float32Array,
  gridN: number,
  fx: number,
  fy: number
): number {
  const cx = Math.max(0, Math.min(gridN - 1, fx));
  const cy = Math.max(0, Math.min(gridN - 1, fy));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(gridN - 1, x0 + 1);
  const y1 = Math.min(gridN - 1, y0 + 1);
  const tx = cx - x0;
  const ty = cy - y0;

  const r0 = y0 * gridN;
  const r1 = y1 * gridN;
  const h00 = arr[r0 + x0];
  const h10 = arr[r0 + x1];
  const h01 = arr[r1 + x0];
  const h11 = arr[r1 + x1];

  const hx0 = h00 + (h10 - h00) * tx;
  const hx1 = h01 + (h11 - h01) * tx;
  return hx0 + (hx1 - hx0) * ty;
}

/**
 * Marching-Squares smooth iso-contour stroke along the wetting contact line (h = threshold),
 * eliminating 128x128 pixel stair-stepping at droplet and stripe meniscus boundaries.
 */
function strokeSmoothWettingContour(
  ctx: CanvasRenderingContext2D,
  heightArr: Float32Array,
  gridN: number,
  thresholdNm: number,
  plotX: number,
  plotY: number,
  plotSize: number,
  strokeStyle: string
): void {
  if (heightArr.length !== gridN * gridN || gridN < 2) return;
  const cellToCanvasX = (gx: number) => plotX + ((gx + 0.5) / gridN) * plotSize;
  const cellToCanvasY = (gy: number) => plotY + ((gridN - 0.5 - gy) / gridN) * plotSize;
  const interp = (vA: number, vB: number) => {
    const denom = vB - vA;
    if (Math.abs(denom) < 1e-6) return 0.5;
    return Math.max(0, Math.min(1, (thresholdNm - vA) / denom));
  };

  ctx.save();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = 1.1;
  ctx.beginPath();

  for (let ry = 0; ry < gridN - 1; ry += 1) {
    const row0 = ry * gridN;
    const row1 = (ry + 1) * gridN;
    for (let cx = 0; cx < gridN - 1; cx += 1) {
      const v0 = heightArr[row0 + cx];       // bottom-left (cx, ry)
      const v1 = heightArr[row0 + cx + 1];   // bottom-right (cx+1, ry)
      const v2 = heightArr[row1 + cx + 1];   // top-right (cx+1, ry+1)
      const v3 = heightArr[row1 + cx];       // top-left (cx, ry+1)

      const m =
        (v0 >= thresholdNm ? 1 : 0) |
        (v1 >= thresholdNm ? 2 : 0) |
        (v2 >= thresholdNm ? 4 : 0) |
        (v3 >= thresholdNm ? 8 : 0);
      if (m === 0 || m === 15) continue;

      // Edge crossing coordinates in grid index space:
      // e0: bottom (v0..v1), e1: right (v1..v2), e2: top (v3..v2), e3: left (v0..v3)
      const ex0 = cx + interp(v0, v1);
      const ey0 = ry;
      const ex1 = cx + 1;
      const ey1 = ry + interp(v1, v2);
      const ex2 = cx + interp(v3, v2);
      const ey2 = ry + 1;
      const ex3 = cx;
      const ey3 = ry + interp(v0, v3);

      const seg = (ax: number, ay: number, bx: number, by: number) => {
        ctx.moveTo(cellToCanvasX(ax), cellToCanvasY(ay));
        ctx.lineTo(cellToCanvasX(bx), cellToCanvasY(by));
      };

      switch (m) {
        case 1:
        case 14:
          seg(ex3, ey3, ex0, ey0);
          break;
        case 2:
        case 13:
          seg(ex0, ey0, ex1, ey1);
          break;
        case 3:
        case 12:
          seg(ex3, ey3, ex1, ey1);
          break;
        case 4:
        case 11:
          seg(ex1, ey1, ex2, ey2);
          break;
        case 5:
          seg(ex3, ey3, ex2, ey2);
          seg(ex0, ey0, ex1, ey1);
          break;
        case 6:
        case 9:
          seg(ex0, ey0, ex2, ey2);
          break;
        case 7:
        case 8:
          seg(ex3, ey3, ex2, ey2);
          break;
        case 10:
          seg(ex3, ey3, ex0, ey0);
          seg(ex1, ey1, ex2, ey2);
          break;
      }
    }
  }

  ctx.stroke();
  ctx.restore();
}

/**
 * Draws landed droplet equilibrium 2R wetting circles and coalescence liquid-bridge axes
 * so the user directly sees how droplets spread, overlap along Y/X, or leave dry trenches.
 */
function drawDropletFootprintAndBridgeOverlay(
  ctx: CanvasRenderingContext2D,
  dots: readonly RoiDropletOverlayItem[],
  halfPatchUm: number,
  plotX: number,
  plotY: number,
  plotSize: number,
  isNight: boolean
): void {
  if (dots.length === 0) return;
  const spanUm = Math.max(1e-3, 2 * halfPatchUm);
  const toPxX = (xUm: number) => plotX + ((xUm + halfPatchUm) / spanUm) * plotSize;
  const toPxY = (yUm: number) => plotY + ((halfPatchUm - yUm) / spanUm) * plotSize;
  const scalePxPerUm = plotSize / spanUm;

  // Filter main droplets inside expanded view for clean geometric clarity
  const mainDots: RoiDropletOverlayItem[] = [];
  for (let i = 0; i < dots.length; i += 1) {
    const d = dots[i];
    if (!d.isSatellite) mainDots.push(d);
    if (mainDots.length >= 260) break;
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(plotX, plotY, plotSize, plotSize);
  ctx.clip();

  // 1. Coalescence liquid-bridge connectors between overlapping neighboring droplets (2 um < d <= r_i + r_j)
  ctx.strokeStyle = isNight ? 'rgba(110, 231, 183, 0.42)' : 'rgba(20, 118, 84, 0.36)';
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  const limit = Math.min(mainDots.length, 220);
  for (let i = 0; i < limit; i += 1) {
    const a = mainDots[i];
    for (let j = i + 1; j < limit; j += 1) {
      const b = mainDots[j];
      const dx = b.xUm - a.xUm;
      if (Math.abs(dx) > a.rWetUm + b.rWetUm) continue;
      const dy = b.yUm - a.yUm;
      if (Math.abs(dy) > a.rWetUm + b.rWetUm) continue;
      const d2 = dx * dx + dy * dy;
      const sumR = a.rWetUm + b.rWetUm;
      // Draw immediate neighbor bridges (exclude multi-hop > 1.35 * r_max*2 and coincident stack repeats < 3 um)
      if (d2 > 9 && d2 <= sumR * sumR * 1.01) {
        ctx.moveTo(toPxX(a.xUm), toPxY(a.yUm));
        ctx.lineTo(toPxX(b.xUm), toPxY(b.yUm));
      }
    }
  }
  ctx.stroke();

  // 2. Dashed equilibrium 2R wetting footprint rings
  ctx.strokeStyle = isNight ? 'rgba(242, 244, 247, 0.30)' : 'rgba(15, 42, 56, 0.26)';
  ctx.lineWidth = 0.85;
  ctx.setLineDash([2.5, 2.5]);
  for (let i = 0; i < limit; i += 1) {
    const d = mainDots[i];
    const rPx = d.rWetUm * scalePxPerUm;
    if (rPx < 2.2) continue;
    ctx.beginPath();
    ctx.arc(toPxX(d.xUm), toPxY(d.yUm), rPx, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // 3. Crisp droplet landing centers
  ctx.fillStyle = isNight ? 'rgba(255, 255, 255, 0.65)' : 'rgba(15, 58, 76, 0.58)';
  for (let i = 0; i < limit; i += 1) {
    const d = mainDots[i];
    ctx.beginPath();
    ctx.arc(toPxX(d.xUm), toPxY(d.yUm), 1.45, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Renders the 2D thin-film height field with 384x384 sub-pixel bilinear interpolation,
 * optical normal hillshading (∂h/∂x, ∂h/∂y relief), Marching-Squares wetting contact contour,
 * optional 2R droplet footprint & coalescence bridge overlay, and draggable slice crosshair.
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

  // Uniform flat ground (DemoLab rule: zero gradient wash backgrounds)
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, w, h);

  const rect = computeFilmMapPlotRect(w, h);
  const { plotX, plotY, plotSize, colorbarX, colorbarW } = rect;
  const gridN = Math.max(1, field.gridN);
  const safeSlice = clampSliceIndex(sliceIndex, gridN);
  const halfPatchUm = field.patchSizeMm * 500;
  const maxScaleNm = computeFilmColorScaleMaxNm(field, frame);
  const showDryPrimary = frame.isDryCured || frame.coffeeRingEnabled;
  const heightArr = showDryPrimary ? frame.dryHeightNm : frame.wetHeightNm;
  const contactThresholdNm = Math.max(1.5, maxScaleNm * 0.012);

  const dryRgb = heightToFilmRgb(0, maxScaleNm, isNight);

  // 1. Render 384x384 supersampled bilinear + optical normal-relief field
  const off = getOffscreenTarget(SUPERSAMPLE_RES);
  if (off && heightArr.length === gridN * gridN && field.filmRegime !== 'empty') {
    const data = off.img.data;
    const res = SUPERSAMPLE_RES;
    const refSlopeNm = Math.max(24, maxScaleNm * 0.24);
    // Directional key light from top-left (+Y is up in field coordinates)
    const lx = -0.56;
    const ly = 0.56;
    const lz = 0.61;
    // Halfway vector between L and V=(0,0,1)
    const hx = -0.31;
    const hy = 0.31;
    const hz = 0.90;

    for (let py = 0; py < res; py += 1) {
      const fy = (1 - (py + 0.5) / res) * gridN - 0.5;
      const dstRowOff = py * res;
      for (let px = 0; px < res; px += 1) {
        const fx = ((px + 0.5) / res) * gridN - 0.5;
        const valNm = sampleBilinearHeight(heightArr, gridN, fx, fy);
        const p = (dstRowOff + px) * 4;

        if (valNm <= contactThresholdNm * 0.65) {
          data[p] = dryRgb[0];
          data[p + 1] = dryRgb[1];
          data[p + 2] = dryRgb[2];
          data[p + 3] = 255;
          continue;
        }

        const [baseR, baseG, baseB] = sampleFilmLutRgb(valNm / maxScaleNm);

        // Compute sub-pixel optical surface normal from central height difference
        const hR = sampleBilinearHeight(heightArr, gridN, fx + 0.65, fy);
        const hL = sampleBilinearHeight(heightArr, gridN, fx - 0.65, fy);
        const hU = sampleBilinearHeight(heightArr, gridN, fx, fy + 0.65);
        const hD = sampleBilinearHeight(heightArr, gridN, fx, fy - 0.65);
        const gx = (hR - hL) / refSlopeNm;
        const gy = (hU - hD) / refSlopeNm;
        const invLen = 1 / Math.sqrt(gx * gx + gy * gy + 1);
        const nx = -gx * invLen;
        const ny = -gy * invLen;
        const nz = invLen;

        const ndotl = nx * lx + ny * ly + nz * lz;
        const diffuseDelta = (ndotl - lz) * 0.44;
        const ndoth = Math.max(0, nx * hx + ny * hy + nz * hz);
        const spec = Math.pow(ndoth, 20) * 30;

        const gain = 1 + diffuseDelta;
        let r = Math.min(255, Math.max(0, Math.round(baseR * gain + spec)));
        let g = Math.min(255, Math.max(0, Math.round(baseG * gain + spec)));
        let b = Math.min(255, Math.max(0, Math.round(baseB * gain + spec)));

        // Smooth sub-pixel anti-aliased blend across wetting contact rim
        if (valNm < contactThresholdNm * 1.35) {
          const alpha = Math.max(
            0,
            Math.min(
              1,
              (valNm - contactThresholdNm * 0.65) / Math.max(1e-4, contactThresholdNm * 0.7)
            )
          );
          r = Math.round(dryRgb[0] + (r - dryRgb[0]) * alpha);
          g = Math.round(dryRgb[1] + (g - dryRgb[1]) * alpha);
          b = Math.round(dryRgb[2] + (b - dryRgb[2]) * alpha);
        }

        data[p] = r;
        data[p + 1] = g;
        data[p + 2] = b;
        data[p + 3] = 255;
      }
    }
    off.ctx.putImageData(off.img, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(off.canvas, plotX, plotY, plotSize, plotSize);
    ctx.restore();

    // Smooth Marching-Squares vector wetting meniscus contour
    strokeSmoothWettingContour(
      ctx,
      heightArr,
      gridN,
      contactThresholdNm,
      plotX,
      plotY,
      plotSize,
      isNight ? 'rgba(112, 214, 235, 0.52)' : 'rgba(15, 94, 122, 0.50)'
    );
  } else {
    ctx.fillStyle = `rgb(${dryRgb[0]},${dryRgb[1]},${dryRgb[2]})`;
    ctx.fillRect(plotX, plotY, plotSize, plotSize);
  }

  // Optional Droplet 2R Wetting Footprint & Coalescence Neck Overlay
  if (
    options?.showDropletOverlay &&
    options.roiDroplets &&
    options.roiDroplets.length > 0 &&
    field.filmRegime !== 'empty'
  ) {
    drawDropletFootprintAndBridgeOverlay(
      ctx,
      options.roiDroplets,
      halfPatchUm,
      plotX,
      plotY,
      plotSize,
      isNight
    );
  }

  // Subtle spatial quarter-grid hairlines
  ctx.save();
  ctx.strokeStyle = isNight ? 'rgba(255,255,255,0.06)' : 'rgba(17,24,39,0.07)';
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
  ctx.lineWidth = 1;
  ctx.strokeRect(plotX, plotY, plotSize, plotSize);

  // Header caption above plot
  ctx.save();
  ctx.font = `600 11px ${FONT_UI}`;
  ctx.fillStyle = palette.ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const fieldLabel = showDryPrimary
    ? zh ? '干膜形貌 h_dry(x,y)' : 'Dry film h_dry(x,y)'
    : zh ? '湿膜形貌与并合液桥 h(x,y,t)' : 'Wet film & bridges h(x,y,t)';
  ctx.fillText(
    `${fieldLabel} · ${(field.patchSizeMm * 1000).toFixed(0)}×${(field.patchSizeMm * 1000).toFixed(0)} µm`,
    plotX,
    plotY - 12
  );
  ctx.restore();

  // Axes ticks (-halfPatchUm .. +halfPatchUm)
  ctx.save();
  ctx.font = `500 10px ${FONT_UI}`;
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
  ctx.fillText('X [µm]', plotX + plotSize * 0.5, plotY + plotSize + 16);
  ctx.restore();

  if (field.filmRegime === 'empty' || field.depositedVolumeUm3 <= 1e-6) {
    ctx.save();
    ctx.fillStyle = isNight ? 'rgba(15, 22, 32, 0.88)' : 'rgba(255, 255, 255, 0.92)';
    const boxW = Math.min(plotSize - 24, 280);
    const boxH = 48;
    const bx = plotX + (plotSize - boxW) * 0.5;
    const by = plotY + (plotSize - boxH) * 0.5;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 7);
    ctx.fill();
    ctx.strokeStyle = palette.axis;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.font = `600 11.5px ${FONT_UI}`;
    ctx.fillStyle = palette.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      zh ? '当前观测区无沉积液滴' : 'No deposited droplets inside ROI',
      plotX + plotSize * 0.5,
      by + 18
    );
    ctx.font = `500 10.5px ${FONT_UI}`;
    ctx.fillStyle = palette.muted;
    ctx.fillText(
      zh ? '请检查出墨状态或调大视野 (0.8 / 1.6 mm)' : 'Check jetting state or widen patch FOV',
      plotX + plotSize * 0.5,
      by + 34
    );
    ctx.restore();
  } else {
    // Draggable Cross-Section Crosshair Line
    const sliceCoordUm = -halfPatchUm + (safeSlice + 0.5) * field.dxUm;
    const lineColor = isNight ? '#fbbf24' : '#b45309';

    ctx.save();
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1.5;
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
      ctx.arc(plotX + 4, py, 3.6, 0, Math.PI * 2);
      ctx.arc(plotX + plotSize - 4, py, 3.6, 0, Math.PI * 2);
      ctx.fill();

      const tag = `Y = ${sliceCoordUm.toFixed(0)} µm`;
      ctx.font = `600 10px ${FONT_UI}`;
      const tw = ctx.measureText(tag).width + 10;
      const tagY = Math.max(plotY + 4, Math.min(plotY + plotSize - 20, py - 19));
      ctx.fillStyle = isNight ? 'rgba(13, 18, 25, 0.90)' : 'rgba(255, 255, 255, 0.94)';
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
      ctx.arc(px, plotY + 4, 3.6, 0, Math.PI * 2);
      ctx.arc(px, plotY + plotSize - 4, 3.6, 0, Math.PI * 2);
      ctx.fill();

      const tag = `X = ${sliceCoordUm.toFixed(0)} µm`;
      ctx.font = `600 10px ${FONT_UI}`;
      const tw = ctx.measureText(tag).width + 10;
      const tagX = Math.max(plotX + 6, Math.min(plotX + plotSize - tw - 6, px + 6));
      ctx.fillStyle = isNight ? 'rgba(13, 18, 25, 0.90)' : 'rgba(255, 255, 255, 0.94)';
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

    // Hover cell reticle & readout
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
      ctx.strokeStyle = isNight ? '#ffffff' : '#111111';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(hx, hy, 5.5, 0, Math.PI * 2);
      ctx.stroke();

      const readout = `(${xUm.toFixed(0)}, ${yUm.toFixed(0)}) µm · h₀=${formatNmCompact(h0Val)} · h(t)=${formatNmCompact(htVal)} · dry=${formatNmCompact(hDryVal)}`;
      ctx.font = `500 10px ${FONT_UI}`;
      const rw = Math.min(plotSize - 12, ctx.measureText(readout).width + 12);
      ctx.fillStyle = isNight ? 'rgba(13, 18, 25, 0.92)' : 'rgba(255, 255, 255, 0.95)';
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

  // Vertical Colorbar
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

  ctx.font = `500 10px ${FONT_UI}`;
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
 * Renders the synchronized 1D cross-sectional profile on a flat DemoLab ground:
 * dashed h0(x) sessile caps, filled h(x,t) coalescing necks & leveling wave, optional h_dry(x),
 * and live crest vs neck-saddle height diagnostics.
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

  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, w, h);

  const padL = 52;
  const padR = 16;
  const padT = 26;
  const padB = 26;
  const pw = Math.max(60, w - padL - padR);
  const ph = Math.max(40, h - padT - padB);

  const n = profile.coordUm.length;
  const baseline = options?.baselineProfileNm;
  const hasBaseline = Boolean(baseline && baseline.length === n);
  let maxValNm = 50;
  for (let i = 0; i < n; i += 1) {
    const a = profile.h0Nm[i];
    const b = profile.hWetNm[i];
    const c = profile.hDryNm[i];
    if (Number.isFinite(a) && a > maxValNm) maxValNm = a;
    if (Number.isFinite(b) && b > maxValNm) maxValNm = b;
    if (Number.isFinite(c) && c > maxValNm) maxValNm = c;
    if (hasBaseline && baseline) {
      const d = baseline[i];
      if (Number.isFinite(d) && d > maxValNm) maxValNm = d;
    }
  }
  const yMaxNm = maxValNm * 1.15;

  // Grid & Y ticks
  ctx.save();
  ctx.strokeStyle = palette.grid;
  ctx.lineWidth = 1;
  ctx.font = `500 10px ${FONT_UI}`;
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

  const activeSeries = frame.isDryCured ? profile.hDryNm : profile.hWetNm;
  let crestMaxNm = 0;
  let wetSaddleMinNm = Infinity;
  let drySampleCount = 0;
  for (let i = 0; i < n; i += 1) {
    const v = activeSeries[i];
    if (v > crestMaxNm) crestMaxNm = v;
    if (v > 2) {
      if (v < wetSaddleMinNm) wetSaddleMinNm = v;
    } else {
      drySampleCount += 1;
    }
  }

  const sliceAxisLabel =
    profile.axis === 'x'
      ? zh ? `X 截面液桥剖面 (Row #${profile.index})` : `X-slice bridge profile (Row #${profile.index})`
      : zh ? `Y 截面液桥剖面 (Col #${profile.index})` : `Y-slice bridge profile (Col #${profile.index})`;

  ctx.save();
  ctx.font = `600 11px ${FONT_UI}`;
  ctx.fillStyle = palette.ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(sliceAxisLabel, padL, padT - 13);
  ctx.restore();

  if (frame.filmRegime === 'empty' || n === 0) {
    ctx.save();
    ctx.font = `500 11px ${FONT_UI}`;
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

  const meanNm = frame.isDryCured ? frame.meanDryThicknessNm : frame.meanWetThicknessNm;
  const showDryOverlay =
    !frame.isDryCured &&
    (frame.meanDryThicknessNm < frame.meanWetThicknessNm * 0.995 || frame.coffeeRingEnabled);

  // 1. Filled solid h(x, t) meniscus area
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(toX(0), padT + ph);
  for (let i = 0; i < n; i += 1) {
    ctx.lineTo(toX(i), toY(activeSeries[i]));
  }
  ctx.lineTo(toX(n - 1), padT + ph);
  ctx.closePath();
  ctx.fillStyle = isNight ? 'rgba(76, 195, 217, 0.20)' : 'rgba(15, 94, 122, 0.16)';
  ctx.fill();
  ctx.restore();

  // 2. Mean thickness reference dashed line
  const hasMeanRef = Number.isFinite(meanNm) && meanNm > 0;
  const meanY = hasMeanRef ? toY(meanNm) : 0;
  if (hasMeanRef) {
    ctx.save();
    ctx.strokeStyle = palette.sageStroke;
    ctx.lineWidth = 1.15;
    ctx.setLineDash([3.5, 3.5]);
    ctx.beginPath();
    ctx.moveTo(padL, meanY);
    ctx.lineTo(padL + pw, meanY);
    ctx.stroke();
    ctx.restore();
  }

  // 3. Initial h0(x) dashed sessile-cap envelope
  ctx.save();
  ctx.strokeStyle = palette.sandStroke;
  ctx.lineWidth = 1.4;
  ctx.setLineDash([4.5, 3.5]);
  ctx.beginPath();
  for (let i = 0; i < n; i += 1) {
    const x = toX(i);
    const y = toY(profile.h0Nm[i]);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();

  // 4. Optional dry film overlay h_dry(x)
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

  // 4b. Optional pinned A/B baseline overlay
  if (hasBaseline && baseline) {
    ctx.save();
    ctx.strokeStyle = isNight ? '#c084fc' : '#7c3aed';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([2.5, 3]);
    ctx.beginPath();
    for (let i = 0; i < n; i += 1) {
      const x = toX(i);
      const y = toY(baseline[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // 5. Primary active curve h(x, t)
  ctx.save();
  ctx.strokeStyle = palette.driveStroke;
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  for (let i = 0; i < n; i += 1) {
    const x = toX(i);
    const y = toY(activeSeries[i]);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();

  // 5b. Crest & saddle-neck diagnostic pill inside top-left of plot
  if (crestMaxNm > 2) {
    ctx.save();
    const neckStr =
      drySampleCount > n * 0.08
        ? zh
          ? `峰 ${formatNmCompact(crestMaxNm)} · 含干沟断口`
          : `Peak ${formatNmCompact(crestMaxNm)} · dry trench gaps`
        : Number.isFinite(wetSaddleMinNm)
          ? zh
            ? `峰 ${formatNmCompact(crestMaxNm)} · 鞍谷 ${formatNmCompact(wetSaddleMinNm)}`
            : `Peak ${formatNmCompact(crestMaxNm)} · neck ${formatNmCompact(wetSaddleMinNm)}`
          : `Peak ${formatNmCompact(crestMaxNm)}`;
    ctx.font = `500 10px ${FONT_UI}`;
    const pillW = ctx.measureText(neckStr).width + 12;
    const pillH = 16;
    ctx.fillStyle = isNight ? 'rgba(13, 18, 25, 0.86)' : 'rgba(255, 255, 255, 0.90)';
    ctx.beginPath();
    ctx.roundRect(padL + 6, padT + 5, pillW, pillH, 4);
    ctx.fill();
    ctx.strokeStyle = palette.grid;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = palette.muted;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(neckStr, padL + 12, padT + 13.5);
    ctx.restore();
  }

  // 5c. Mean thickness label aligned cleanly on right
  if (hasMeanRef) {
    ctx.save();
    const meanLabel = `h̄ = ${formatNmCompact(meanNm)}`;
    ctx.font = `600 10px ${FONT_UI}`;
    const pillW = ctx.measureText(meanLabel).width + 10;
    const pillH = 15;
    const pillX = padL + pw - pillW - 5;
    const preferredY = meanY - pillH - 2 >= padT + 3 ? meanY - pillH - 2 : meanY + 3;
    const pillY = Math.max(padT + 3, Math.min(padT + ph - pillH - 3, preferredY));
    ctx.fillStyle = isNight ? 'rgba(13, 18, 25, 0.88)' : 'rgba(255, 255, 255, 0.92)';
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, 4);
    ctx.fill();
    ctx.strokeStyle = palette.grid;
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.fillStyle = palette.sageStroke;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(meanLabel, pillX + pillW * 0.5, pillY + pillH * 0.5 + 0.5);
    ctx.restore();
  }

  // Top-right inline legend
  ctx.save();
  ctx.font = `600 10px ${FONT_UI}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  let lx = padL + pw;
  const ly = padT - 13;

  if (hasBaseline) {
    const baseLbl = '⋯ Base A';
    ctx.fillStyle = isNight ? '#c084fc' : '#7c3aed';
    ctx.fillText(baseLbl, lx, ly);
    lx -= ctx.measureText(baseLbl).width + 11;
  }

  if (showDryOverlay) {
    const dryLbl = 'h_dry';
    ctx.fillStyle = palette.sageStroke;
    ctx.fillText(dryLbl, lx, ly);
    lx -= ctx.measureText(dryLbl).width + 11;
  }

  const curLbl = frame.isDryCured ? 'h_dry(x)' : 'h(x,t)';
  ctx.fillStyle = palette.driveStroke;
  ctx.fillText(`━ ${curLbl}`, lx, ly);
  lx -= ctx.measureText(`━ ${curLbl}`).width + 11;

  const initLbl = '╌ h₀(0)';
  ctx.fillStyle = palette.sandStroke;
  ctx.fillText(initLbl, lx, ly);
  ctx.restore();
}

import type {
  CoupledTwinSnapshot,
  LandedDropletPoint,
  NozzleChannelState,
  PlannedPassDescriptor,
  PrintheadPreset,
  StrategyTag,
  TwinControlState,
} from '../../contracts/index.ts';
import {
  clamp,
  mapBmpPixelToDpd,
  maxDpdForBpp,
  resolvePaletteDpd,
} from '../../domains/index.ts';
import type { getCanvasPalette } from '../../utils/themeAndI18n.ts';

type CanvasPalette = ReturnType<typeof getCanvasPalette>;

/**
 * Aligns BMP preview & underlay quantization levels identically with `bmpSwathCompiler.ts`
 * so `fine_multipass` preserves 4-level (0..4 dpd) multi-pass accumulation instead of clamping to 1 dpd.
 */
export function resolveBmpQuantMaxLevels(
  controls: Pick<TwinControlState, 'strategy' | 'dpd' | 'bppMode'>,
  preset: PrintheadPreset
): number {
  const paletteDpd = resolvePaletteDpd(controls.bppMode, preset.waveform.palette_dpd);
  const hwMaxDpd = maxDpdForBpp(controls.bppMode, paletteDpd);
  return controls.strategy === 'fine_multipass'
    ? 4
    : Math.max(1, Math.min(controls.dpd, hwMaxDpd));
}

/**
 * Computes the highest dpd bin index to render in Stage 2's histogram without truncating
 * 4 dpd under `fine_multipass` or 4..6 dpd events under `importedJob`.
 */
export function resolveHistogramVisibleMaxDpd(
  quantMaxLevels: number,
  bins: readonly number[]
): number {
  let highestNonZero = 0;
  for (let d = 0; d < bins.length; d += 1) {
    if ((bins[d] ?? 0) > 0) highestNonZero = d;
  }
  return Math.min(Math.max(0, bins.length - 1), Math.max(3, quantMaxLevels, highestNonZero));
}

/**
 * Guards Control 6 (`Edge Guard Band`) so clicking the already-locked `Edge-Lock` button
 * preserves `fine_multipass` instead of silently mutating it into `hybrid_edge_lock`.
 */
export function resolveEdgeGuardStrategyTransition(
  currentStrategy: StrategyTag,
  targetMode: 'auto_locked' | 'uniform',
  isImportedJob: boolean
): StrategyTag | null {
  if (targetMode === 'auto_locked') {
    if (!isImportedJob && (currentStrategy === 'hybrid_edge_lock' || currentStrategy === 'fine_multipass')) {
      return null;
    }
    return 'hybrid_edge_lock';
  }
  if (!isImportedJob && currentStrategy === 'fast_singlepass') {
    return null;
  }
  return 'fast_singlepass';
}

/**
 * In `single_row_collinear` mode, `swathPlanner.ts` and `bmpSwathCompiler.ts` always fire
 * Row 0 nozzles (`ni % rows === 0`) across all interleaved passes while stepping Y.
 */
export function resolveCarriageActiveRowMask(singleRowMode: boolean): number {
  return singleRowMode ? 0 : -1;
}

/**
 * Samples carriage nozzles in a row-balanced column stride across all `0..rows-1` nozzle rows
 * while guaranteeing every firing nozzle and dead fault nozzle is preserved.
 */
export function sampleCarriageNozzleIndices(
  nozzles: readonly Pick<NozzleChannelState, 'index' | 'row' | 'faultType'>[],
  rows: number,
  firingNozzleSet: ReadonlySet<number>,
  maxSamples = 96
): number[] {
  const nNozzles = nozzles.length;
  if (nNozzles === 0) return [];
  const safeRows = Math.max(1, rows);
  const nGroups = Math.ceil(nNozzles / safeRows);
  const targetGroups = Math.max(8, Math.floor(maxSamples / safeRows));
  const groupStep = Math.max(1, Math.floor(nGroups / targetGroups));

  const picked = new Set<number>();
  for (let g = 0; g < nGroups; g += groupStep) {
    for (let r = 0; r < safeRows; r += 1) {
      const idx = g * safeRows + r;
      if (idx < nNozzles) picked.add(idx);
    }
  }
  for (let i = 0; i < nNozzles; i += 1) {
    if (firingNozzleSet.has(i) || nozzles[i].faultType === 'dead') {
      picked.add(i);
    }
  }
  return Array.from(picked).sort((a, b) => a - b);
}

export interface SwathSweepState {
  isAllMode: boolean;
  passOrdinal: number;
  passIndex: number;
  passCount: number;
  passDesc: PlannedPassDescriptor;
  dirSign: 1 | -1;
  direction: '+X' | '-X';
  sweepSpanHalfMm: number;
  headXMm: number;
  dropCount: number;
  activeNozzleMin: number;
  activeNozzleMax: number;
  cumulativeCoveragePct: number;
  classifyDot: (dot: LandedDropletPoint) => {
    visible: boolean;
    isCurrentPass: boolean;
    isFreshlyFired: boolean;
  };
}

/**
 * Pure pass-by-pass swath sweep state & progressive droplet accumulation classifier.
 */
export function computeSwathSweepState(
  snapshot: CoupledTwinSnapshot,
  activePassIndex: number | 'all',
  headXNorm: number
): SwathSweepState {
  const { swathPlan, substrate, scale4 } = snapshot;
  const passes = swathPlan.passes;
  const passCount = Math.max(1, passes.length);
  const isAllMode = activePassIndex === 'all';
  const passOrdinal = isAllMode
    ? passCount - 1
    : clamp(Math.round(activePassIndex), 0, passCount - 1);

  const passDesc: PlannedPassDescriptor = passes[passOrdinal] ?? {
    passIndex: 0,
    logicalPass: 0,
    rowInterleaveSubPass: 0,
    direction: '+X',
    dirSign: 1,
    subpixelShiftUm: 0,
    xShiftPassMm: 0,
  };

  const passOrderMap = new Map<number, number>();
  for (let i = 0; i < passes.length; i += 1) {
    passOrderMap.set(passes[i].passIndex, i);
  }

  const summary =
    scale4.passSummaries.find((s) => s.passIndex === passDesc.passIndex) ??
    scale4.passSummaries[passOrdinal];

  const dirSign = passDesc.dirSign;
  const sweepSpanHalfMm = substrate.dieHalfX + 0.55;
  const clampedNorm = clamp(headXNorm, 0, 1);
  const headXMm =
    dirSign > 0
      ? -sweepSpanHalfMm + clampedNorm * (2 * sweepSpanHalfMm)
      : sweepSpanHalfMm - clampedNorm * (2 * sweepSpanHalfMm);

  const classifyDot = (dot: LandedDropletPoint) => {
    if (isAllMode) {
      return {
        visible: true,
        isCurrentPass: true,
        isFreshlyFired: false,
      };
    }

    const dotOrd = passOrderMap.get(dot.passIndex) ?? 0;
    if (dotOrd < passOrdinal) {
      return {
        visible: true,
        isCurrentPass: false,
        isFreshlyFired: false,
      };
    }
    if (dotOrd > passOrdinal) {
      return {
        visible: false,
        isCurrentPass: false,
        isFreshlyFired: false,
      };
    }

    if (clampedNorm >= 0.999) {
      return {
        visible: true,
        isCurrentPass: true,
        isFreshlyFired: false,
      };
    }

    const revealed =
      dirSign > 0 ? dot.xMm <= headXMm : dot.xMm >= headXMm;
    const freshly = revealed && Math.abs(dot.xMm - headXMm) <= 0.28;
    return {
      visible: revealed,
      isCurrentPass: revealed,
      isFreshlyFired: freshly,
    };
  };

  return {
    isAllMode,
    passOrdinal,
    passIndex: passDesc.passIndex,
    passCount,
    passDesc,
    dirSign,
    direction: passDesc.direction,
    sweepSpanHalfMm,
    headXMm,
    dropCount: summary?.dropCount ?? 0,
    activeNozzleMin: summary?.activeNozzleMin ?? 0,
    activeNozzleMax: summary?.activeNozzleMax ?? 0,
    cumulativeCoveragePct: summary?.cumulativeCoveragePct ?? 0,
    classifyDot,
  };
}

export interface SwathPlayerRenderParams {
  canvas: HTMLCanvasElement;
  snapshot: CoupledTwinSnapshot;
  pal: CanvasPalette;
  isLight: boolean;
  zh: boolean;
  activePassIndex: number | 'all';
  headXNorm: number;
  isPlaying: boolean;
  showUnderlay: boolean;
  showZones: boolean;
  showArrows: boolean;
  colorByPhase?: boolean;
}

const ABC_PHASE_COLORS_LIGHT = ['#1b6b80', '#c46a1c', '#5e4fb2', '#366863'] as const;
const ABC_PHASE_COLORS_DARK = ['#68d2d0', '#f0af68', '#a69bf2', '#a5d1c2'] as const;

export function resolveAbcPhaseColor(phase: number, isLight: boolean): string {
  const palette = isLight ? ABC_PHASE_COLORS_LIGHT : ABC_PHASE_COLORS_DARK;
  const idx = ((Math.round(phase) % palette.length) + palette.length) % palette.length;
  return palette[idx];
}

const DPD_COLORS_LIGHT = [
  'rgba(32, 91, 109, 0.35)',
  'rgba(32, 91, 109, 0.52)',
  'rgba(46, 118, 128, 0.62)',
  'rgba(54, 104, 99, 0.72)',
  'rgba(116, 104, 70, 0.76)',
  'rgba(139, 106, 78, 0.80)',
  'rgba(158, 63, 68, 0.80)',
];

const DPD_COLORS_DARK = [
  'rgba(139, 202, 200, 0.35)',
  'rgba(139, 202, 200, 0.56)',
  'rgba(110, 198, 190, 0.68)',
  'rgba(165, 209, 194, 0.78)',
  'rgba(202, 195, 146, 0.82)',
  'rgba(219, 185, 156, 0.86)',
  'rgba(231, 142, 135, 0.86)',
];

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dirSign: 1 | -1,
  color: string,
  size = 5
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x + dirSign * size, y);
  ctx.lineTo(x - dirSign * size, y - size * 0.7);
  ctx.lineTo(x - dirSign * size, y + size * 0.7);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawPillTag(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  fill: string,
  border: string,
  textColor: string
): void {
  const tw = ctx.measureText(text).width + 12;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, tw, 17, 5);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = textColor;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 6, y + 9);
  ctx.restore();
}

function drawBmpTargetUnderlay(
  ctx: CanvasRenderingContext2D,
  snapshot: CoupledTwinSnapshot,
  isLight: boolean,
  xMin: number,
  xMax: number,
  yMin: number,
  yMax: number,
  toPxX: (xMm: number) => number,
  toPxY: (yMm: number) => number
): void {
  const cfg = snapshot.controls.bmpConfig;
  const sum = snapshot.bmpSummary;
  if (!cfg?.enabled || !sum) return;

  const { raster, transposeXY } = cfg;
  const maxDpd = resolveBmpQuantMaxLevels(snapshot.controls, snapshot.preset);

  const halfX = sum.physicalSpanXMm * 0.5;
  const halfY = sum.physicalSpanYMm * 0.5;
  const maxDrawCells = 110;
  const stepC = Math.max(1, Math.ceil(sum.effectiveCols / maxDrawCells));
  const stepR = Math.max(1, Math.ceil(sum.effectiveRows / maxDrawCells));
  const cellWMm = (sum.physicalSpanXMm / sum.effectiveCols) * stepC;
  const cellHMm = (sum.physicalSpanYMm / sum.effectiveRows) * stepR;

  ctx.save();
  for (let er = 0; er < sum.effectiveRows; er += stepR) {
    const wy0 = -halfY + (er / sum.effectiveRows) * sum.physicalSpanYMm;
    const wy1 = wy0 + cellHMm;
    if (wy1 < yMin || wy0 > yMax) continue;

    const invRow = Math.max(0, Math.min(sum.effectiveRows - 1, sum.effectiveRows - 1 - er));
    for (let ec = 0; ec < sum.effectiveCols; ec += stepC) {
      const wx0 = -halfX + (ec / sum.effectiveCols) * sum.physicalSpanXMm;
      const wx1 = wx0 + cellWMm;
      if (wx1 < xMin || wx0 > xMax) continue;

      const rx = transposeXY ? invRow : ec;
      const ry = transposeXY ? ec : invRow;
      const d = mapBmpPixelToDpd(raster, rx, ry, sum.resolvedPolarity, maxDpd);
      if (d <= 0) continue;

      const alpha = 0.08 + 0.14 * (d / Math.max(1, maxDpd));
      ctx.fillStyle = isLight
        ? `rgba(25, 52, 62, ${alpha.toFixed(3)})`
        : `rgba(219, 185, 156, ${alpha.toFixed(3)})`;
      const px0 = toPxX(wx0);
      const py0 = toPxY(wy1);
      ctx.fillRect(px0, py0, Math.max(1, toPxX(wx1) - px0), Math.max(1, toPxY(wy0) - py0));
    }
  }
  ctx.restore();
}

/**
 * Renders Stage 2 Interactive Pass-by-Pass Swath Player:
 * - Substrate die, Edge Guard Band collar, and optional Pattern/BMP Underlay
 * - Progressive droplet deposition pass-by-pass with dpd color ramp
 * - Animated printhead bar sweeping along +X/-X and highlighting active firing nozzles
 * - Optional pass direction arrows & serpentine lane markers
 */
export function renderSwathPlayerCanvas({
  canvas,
  snapshot,
  pal,
  isLight,
  zh,
  activePassIndex,
  headXNorm,
  isPlaying,
  showUnderlay,
  showZones,
  showArrows,
  colorByPhase = false,
}: SwathPlayerRenderParams): void {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(260, rect.width);
  const h = Math.max(240, rect.height);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.save();
  ctx.scale(dpr, dpr);

  const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
  bgGrad.addColorStop(0, pal.bg);
  bgGrad.addColorStop(1, pal.bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  const { preset, substrate, swathPlan, scale2, scale4, bmpSummary } = snapshot;
  const sweep = computeSwathSweepState(snapshot, activePassIndex, headXNorm);

  const padL = 24;
  const padR = 20;
  const padT = 28;
  const padB = 26;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const worldXHalf = Math.max(4.6, substrate.dieHalfX + 0.95);
  const worldYHalf = Math.max(3.6, substrate.dieHalfY + 0.85);
  const scalePx = Math.min(plotW / (2 * worldXHalf), plotH / (2 * worldYHalf));
  const cxPx = padL + plotW * 0.5;
  const cyPx = padT + plotH * 0.5;

  const toPxX = (xMm: number) => cxPx + xMm * scalePx;
  const toPxY = (yMm: number) => cyPx - yMm * scalePx;
  const mmToPx = scalePx;

  const xMin = -plotW / (2 * scalePx);
  const xMax = plotW / (2 * scalePx);
  const yMin = -plotH / (2 * scalePx);
  const yMax = plotH / (2 * scalePx);

  ctx.save();
  ctx.beginPath();
  ctx.rect(padL, padT, plotW, plotH);
  ctx.clip();

  // Outer Keep-out hatch
  ctx.fillStyle = pal.keepoutFill;
  ctx.fillRect(padL, padT, plotW, plotH);
  ctx.strokeStyle = pal.keepoutHatch;
  ctx.lineWidth = 1;
  for (let hx = padL - plotH; hx < padL + plotW + plotH; hx += 18) {
    ctx.beginPath();
    ctx.moveTo(hx, padT);
    ctx.lineTo(hx + plotH, padT + plotH);
    ctx.stroke();
  }

  // Central Active Die
  const dieX0 = toPxX(-substrate.dieHalfX);
  const dieY0 = toPxY(substrate.dieHalfY);
  const dieW = toPxX(substrate.dieHalfX) - dieX0;
  const dieH = toPxY(-substrate.dieHalfY) - dieY0;
  ctx.fillStyle = pal.mesaBg;
  ctx.fillRect(dieX0, dieY0, dieW, dieH);

  // Underlay layer
  if (showUnderlay) {
    if (bmpSummary) {
      drawBmpTargetUnderlay(ctx, snapshot, isLight, xMin, xMax, yMin, yMax, toPxX, toPxY);
    } else if (swathPlan.patternSource === 'synthetic') {
      const tHalfX = substrate.dieHalfX - substrate.collarWidthMm;
      const tHalfY = substrate.dieHalfY - substrate.collarWidthMm;
      const tx0 = toPxX(-tHalfX);
      const ty0 = toPxY(tHalfY);
      ctx.fillStyle = pal.trenchFill;
      ctx.fillRect(tx0, ty0, toPxX(tHalfX) - tx0, toPxY(-tHalfY) - ty0);
    }
  }

  // Zone Boundaries (Deep Trench, Edge Guard Band Collar, Keep-Out Border)
  if (showZones) {
    const collarX0 = toPxX(-(substrate.dieHalfX - substrate.collarWidthMm));
    const collarY0 = toPxY(substrate.dieHalfY - substrate.collarWidthMm);
    const collarW = toPxX(substrate.dieHalfX - substrate.collarWidthMm) - collarX0;
    const collarH = toPxY(-(substrate.dieHalfY - substrate.collarWidthMm)) - collarY0;

    ctx.save();
    ctx.setLineDash([5, 3]);
    ctx.strokeStyle = pal.sageStroke;
    ctx.lineWidth = 1.25;
    ctx.strokeRect(collarX0, collarY0, collarW, collarH);
    ctx.restore();
  }

  ctx.strokeStyle = pal.alertStroke;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(dieX0, dieY0, dieW, dieH);

  // Corner Fiducials
  const armPx = Math.max(4, 0.2 * mmToPx);
  ctx.strokeStyle = pal.sandStroke;
  ctx.lineWidth = 1.4;
  for (const fid of substrate.fiducialsMm) {
    const fx = toPxX(fid.xMm);
    const fy = toPxY(fid.yMm);
    ctx.beginPath();
    ctx.moveTo(fx - armPx, fy);
    ctx.lineTo(fx + armPx, fy);
    ctx.moveTo(fx, fy - armPx);
    ctx.lineTo(fx, fy + armPx);
    ctx.stroke();
  }

  // Progressive Accumulated Droplets
  const ramp = isLight ? DPD_COLORS_LIGHT : DPD_COLORS_DARK;
  const firingNozzleSet = new Set<number>();

  for (let i = 0; i < scale4.dots.length; i += 1) {
    const d = scale4.dots[i];
    const vis = sweep.classifyDot(d);
    if (!vis.visible) continue;

    if (
      vis.isCurrentPass &&
      !d.isSatellite &&
      Math.abs(d.xMm - sweep.headXMm) <= 0.35
    ) {
      firingNozzleSet.add(d.nozzleIndex);
    }

    const px = toPxX(d.xMm);
    const py = toPxY(d.yMm);
    const rPx = Math.max(
      1.6,
      (d.footprintRadiusUm / 1000) * mmToPx
    );

    ctx.save();
    if (!vis.isCurrentPass) {
      ctx.globalAlpha = 0.32;
    }

    if (d.inKeepout) {
      ctx.fillStyle = pal.alertStroke;
    } else if (d.isSatellite) {
      ctx.fillStyle = pal.sandStroke;
    } else if (colorByPhase) {
      ctx.fillStyle = resolveAbcPhaseColor(d.phase, isLight);
    } else {
      ctx.fillStyle = ramp[clamp(d.dpd, 0, 6)];
    }

    ctx.beginPath();
    ctx.arc(px, py, vis.isFreshlyFired ? rPx * 1.28 : rPx, 0, Math.PI * 2);
    ctx.fill();

    if (vis.isFreshlyFired) {
      ctx.strokeStyle = pal.driveStroke;
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
    ctx.restore();
  }

  // Pass Direction Arrows across active lanes
  if (showArrows) {
    const nPasses = swathPlan.passes.length;
    const laneYs = swathPlan.passes.map((_, idx) => {
      if (nPasses === 1) return 0;
      const frac = idx / (nPasses - 1);
      return (0.68 - 1.36 * frac) * (substrate.dieHalfY * 0.82);
    });
    const arrowPillBg = isLight ? 'rgba(251, 253, 251, 0.86)' : 'rgba(13, 30, 37, 0.86)';

    for (let idx = 0; idx < nPasses; idx += 1) {
      const p = swathPlan.passes[idx];
      const ly = toPxY(laneYs[idx]);
      const isActive = !sweep.isAllMode ? idx === sweep.passOrdinal : true;
      const lineCol = isActive ? pal.driveStroke : pal.axis;

      ctx.save();
      ctx.globalAlpha = isActive ? 0.92 : 0.42;
      ctx.strokeStyle = lineCol;
      ctx.lineWidth = isActive && !sweep.isAllMode ? 2.0 : 1.35;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(dieX0 + 8, ly);
      ctx.lineTo(dieX0 + dieW - 8, ly);
      ctx.stroke();
      ctx.setLineDash([]);

      drawArrowhead(ctx, cxPx, ly, p.dirSign, lineCol, isActive ? 5.6 : 4.2);
      drawArrowhead(
        ctx,
        p.dirSign > 0 ? dieX0 + dieW - 18 : dieX0 + 18,
        ly,
        p.dirSign,
        lineCol,
        isActive ? 5.2 : 3.8
      );

      ctx.font = '700 8.5px ui-monospace, SFMono-Regular, monospace';
      drawPillTag(
        ctx,
        dieX0 + 8,
        ly - 17,
        `P${idx + 1} ${p.direction}`,
        arrowPillBg,
        lineCol,
        lineCol
      );
      ctx.restore();
    }
  }

  // Animated Moving Printhead Carriage & Active Firing Nozzles
  const showHeadCarriage = !sweep.isAllMode || isPlaying;
  if (showHeadCarriage) {
    const headPx = toPxX(sweep.headXMm);
    const barHalfW = Math.max(9, Math.min(22, (scale2.rowOffsetMm * 0.14) * mmToPx));
    const barTop = toPxY(substrate.dieHalfY + 0.35);
    const barBot = toPxY(-substrate.dieHalfY - 0.35);

    // Carriage body shadow & plate
    ctx.save();
    ctx.fillStyle = isLight
      ? 'rgba(32, 91, 109, 0.14)'
      : 'rgba(139, 202, 200, 0.16)';
    ctx.strokeStyle = pal.driveStroke;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(headPx - barHalfW, barTop, barHalfW * 2, barBot - barTop, 5);
    ctx.fill();
    ctx.stroke();

    // Direction chevron on printhead carriage
    drawArrowhead(ctx, headPx, barTop + 10, sweep.dirSign, pal.driveStroke, 5);

    // Highlight nozzle channels along carriage rail (row-balanced across all rows)
    const rows = Math.max(1, preset.geometry.rows);
    const activeRowMask = resolveCarriageActiveRowMask(swathPlan.singleRowMode);

    const minNoz = sweep.activeNozzleMin;
    const maxNoz = sweep.activeNozzleMax;
    const hasNozSpan = maxNoz >= minNoz && sweep.dropCount > 0;
    const sampledIndices = sampleCarriageNozzleIndices(
      scale2.nozzles,
      rows,
      firingNozzleSet,
      96
    );

    for (let s = 0; s < sampledIndices.length; s += 1) {
      const ni = sampledIndices[s];
      const noz = scale2.nozzles[ni];
      const ny = toPxY(noz.yMm);
      if (ny < barTop + 14 || ny > barBot - 6) continue;

      const rowFrac = rows > 1 ? noz.row / (rows - 1) - 0.5 : 0;
      const nx = headPx + rowFrac * barHalfW * 1.1;

      const inActiveSpan = hasNozSpan && ni >= minNoz && ni <= maxNoz;
      const rowMatches = activeRowMask < 0 || noz.row === activeRowMask;
      const firingNow =
        firingNozzleSet.has(ni) ||
        (inActiveSpan && rowMatches && (headXNorm >= 0.99 || firingNozzleSet.size === 0));

      if (noz.faultType === 'dead') {
        ctx.fillStyle = pal.alertStroke;
        ctx.fillRect(nx - 2, ny - 2, 4, 4);
      } else if (firingNow && noz.isEnabledForPattern) {
        ctx.fillStyle = colorByPhase
          ? resolveAbcPhaseColor(noz.phase, isLight)
          : pal.sageStroke;
        ctx.beginPath();
        ctx.arc(nx, ny, 2.7, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = pal.axis;
        ctx.beginPath();
        ctx.arc(nx, ny, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  ctx.restore(); // end plot clip

  // Plot Border & HUD Tag
  ctx.strokeStyle = pal.axis;
  ctx.lineWidth = 1;
  ctx.strokeRect(padL, padT, plotW, plotH);

  const pillFill = isLight ? 'rgba(251, 253, 251, 0.90)' : 'rgba(15, 35, 43, 0.88)';
  ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';
  const headerTag = sweep.isAllMode
    ? zh
      ? `全 ${sweep.passCount} 趟累计 · 覆盖 ${sweep.cumulativeCoveragePct.toFixed(1)}%`
      : `All ${sweep.passCount} Passes · Coverage ${sweep.cumulativeCoveragePct.toFixed(1)}%`
    : zh
      ? `第 ${sweep.passOrdinal + 1}/${sweep.passCount} 趟 (${sweep.direction}) · 喷孔 #${sweep.activeNozzleMin}–#${sweep.activeNozzleMax} · ${sweep.cumulativeCoveragePct.toFixed(1)}%`
      : `Pass ${sweep.passOrdinal + 1}/${sweep.passCount} (${sweep.direction}) · Nozzles #${sweep.activeNozzleMin}–#${sweep.activeNozzleMax} · ${sweep.cumulativeCoveragePct.toFixed(1)}%`;
  drawPillTag(ctx, padL + 6, 6, headerTag, pillFill, pal.axis, pal.driveStroke);

  if (colorByPhase) {
    const phases = Math.max(1, preset.geometry.shared_wall_phases);
    const labels = ['A', 'B', 'C', 'D'].slice(0, Math.min(4, Math.max(3, phases)));
    const itemW = 20;
    const pw = labels.length * itemW + 10;
    const zoneTagW = showZones
      ? ctx.measureText(
          zh
            ? `虚线: 边缘保护带 (${(substrate.collarWidthMm * 1000).toFixed(0)}µm)`
            : `Dashed: Edge Guard (${(substrate.collarWidthMm * 1000).toFixed(0)}µm)`
        ).width + 18
      : 0;
    const px = Math.max(padL + 220, w - padR - pw - zoneTagW);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(px, 6, pw, 17, 5);
    ctx.fillStyle = pillFill;
    ctx.fill();
    ctx.strokeStyle = pal.axis;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.font = '700 9.5px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    labels.forEach((lbl, idx) => {
      const col = resolveAbcPhaseColor(idx, isLight);
      const ix = px + 6 + idx * itemW;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(ix + 3, 14.5, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillText(lbl, ix + 8, 15);
    });
    ctx.restore();
  }

  if (showZones) {
    const zoneTag = zh
      ? `虚线: 边缘保护带 (${(substrate.collarWidthMm * 1000).toFixed(0)}µm)`
      : `Dashed: Edge Guard (${(substrate.collarWidthMm * 1000).toFixed(0)}µm)`;
    const zw = ctx.measureText(zoneTag).width + 12;
    drawPillTag(ctx, w - padR - zw, 6, zoneTag, pillFill, pal.sageStroke, pal.sageStroke);
  }

  // Scale Bar & Axis Footer
  const scalePxLen = 1.0 * mmToPx;
  const sx = w - padR - scalePxLen - 8;
  const sy = h - 8;
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(sx, sy - 3);
  ctx.lineTo(sx, sy + 2);
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx + scalePxLen, sy);
  ctx.moveTo(sx + scalePxLen, sy - 3);
  ctx.lineTo(sx + scalePxLen, sy + 2);
  ctx.stroke();

  ctx.fillStyle = pal.ink;
  ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('1.0 mm', sx + scalePxLen * 0.5, sy - 4);

  ctx.textAlign = 'left';
  ctx.fillStyle = pal.muted;
  ctx.fillText(
    `Die ±${substrate.dieHalfX.toFixed(2)}×±${substrate.dieHalfY.toFixed(2)}mm · ${scale4.dots.length} drops`,
    padL,
    h - 6
  );

  ctx.restore();
}

import type {
  CoupledTwinSnapshot,
  LandedDropletPoint,
  SubstrateFieldGeometry,
} from '../../contracts';
import { mapBmpPixelToDpd, maxDpdForBpp, resolvePaletteDpd } from '../../domains';
import type { getCanvasPalette } from '../../utils/themeAndI18n';
import {
  drawEdgeLoupeIntraPlotAnnotations,
  drawEdgeLoupeLeftGutter,
  drawMoireDensityHeatmap,
  type VisibleLoupeTrack,
} from './dotMatrixLoupeOverlay';
import {
  drawOnWaferSerpentineTrajectory,
  drawTopStageVelocityStrip,
  getDotMatrixLayoutMetrics,
  PHASE_NAMES,
  type DotMatrixViewMode,
  type LoupeColorBy,
} from './dotMatrixStageTrackRenderer';

export {
  getDotMatrixLayoutMetrics,
  PHASE_NAMES,
  type DotMatrixViewMode,
  type LoupeColorBy,
};

type CanvasPalette = ReturnType<typeof getCanvasPalette>;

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

function drawBmpReferenceUnderlay(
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
  const maxDpd = Math.min(
    snapshot.controls.dpd,
    maxDpdForBpp(
      snapshot.controls.bppMode,
      resolvePaletteDpd(snapshot.controls.bppMode, snapshot.preset.waveform.palette_dpd)
    )
  );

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
 * Orchestrates Viewport 3 2D Canvas rendering across Overview (Single Printing Zone / BMP Underlay + Stage Ramp),
 * 6x Dual-Row/ABC Micro-Loupe (with inner dry-film pinning ring), and Moiré Dose Density Heatmap modes.
 */
export function renderDotMatrixCanvas(params: {
  canvas: HTMLCanvasElement;
  snapshot: CoupledTwinSnapshot;
  geom: SubstrateFieldGeometry;
  pal: CanvasPalette;
  isLight: boolean;
  zh: boolean;
  viewMode: DotMatrixViewMode;
  loupeColorBy: LoupeColorBy;
  showIdealGrid: boolean;
  showStageTrajectory: boolean;
  showBmpUnderlay?: boolean;
}): void {
  const {
    canvas,
    snapshot,
    geom,
    pal,
    isLight,
    zh,
    viewMode,
    loupeColorBy,
    showIdealGrid,
    showStageTrajectory,
    showBmpUnderlay = true,
  } = params;
  const { preset, controls, scale2, scale4, stageWindow, bmpSummary } = snapshot;

  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(240, rect.width);
  const h = Math.max(210, rect.height);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(dpr, dpr);

  const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
  bgGrad.addColorStop(0, pal.bg);
  bgGrad.addColorStop(1, pal.bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  const { worldWindow, padL, padR, padT, padB } = getDotMatrixLayoutMetrics(
    viewMode,
    showStageTrajectory,
    geom,
    stageWindow.trajectory.turnaroundHalfSpanMm
  );
  const [xMin, xMax, yMin, yMax] = worldWindow;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const toPxX = (xMm: number) => padL + ((xMm - xMin) / (xMax - xMin)) * plotW;
  const toPxY = (yMm: number) => padT + ((yMax - yMm) / (yMax - yMin)) * plotH;
  const mmToPx = plotW / (xMax - xMin);

  const rows = Math.max(1, preset.geometry.rows);
  const singleRowNpi = Math.round(preset.geometry.native_npi / rows);
  const singleRowMode = rows > 1 && controls.rowMode === 'single_row_collinear';
  const headYawDeg = controls.headYawDeg ?? 0;

  ctx.save();
  ctx.beginPath();
  ctx.rect(padL, padT, plotW, plotH);
  ctx.clip();

  const drawWorldRect = (
    rx0: number,
    ry0: number,
    rx1: number,
    ry1: number,
    fill: string
  ) => {
    const px0 = toPxX(rx0);
    const py0 = toPxY(ry1);
    const pw = toPxX(rx1) - px0;
    const ph = toPxY(ry0) - py0;
    ctx.fillStyle = fill;
    ctx.fillRect(px0, py0, pw, ph);
  };

  // 1. Outer 4-Side Keep-Out & Stage Run-Up Frame
  ctx.fillStyle = pal.keepoutFill;
  ctx.fillRect(padL, padT, plotW, plotH);
  ctx.strokeStyle = pal.keepoutHatch;
  ctx.lineWidth = 1;
  for (let hx = padL - plotH; hx < padL + plotW + plotH; hx += 16) {
    ctx.beginPath();
    ctx.moveTo(hx, padT);
    ctx.lineTo(hx + plotH, padT + plotH);
    ctx.stroke();
  }

  // 2. Central Active Printing Zone
  const dx0 = toPxX(-geom.dieHalfX);
  const dy0 = toPxY(geom.dieHalfY);
  const dw = toPxX(geom.dieHalfX) - dx0;
  const dh = toPxY(-geom.dieHalfY) - dy0;
  ctx.fillStyle = pal.mesaBg;
  ctx.fillRect(dx0, dy0, dw, dh);
  if (!bmpSummary) {
    drawWorldRect(-geom.dieHalfX, -geom.dieHalfY, geom.dieHalfX, geom.dieHalfY, pal.trenchFill);
  } else if (showBmpUnderlay && viewMode !== 'moire_heatmap') {
    drawBmpReferenceUnderlay(ctx, snapshot, isLight, xMin, xMax, yMin, yMax, toPxX, toPxY);
  }

  if (viewMode === 'edge_loupe') {
    const edgeGuardX = toPxX(geom.dieHalfX - 0.12);
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = pal.driveStroke;
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.moveTo(edgeGuardX, padT);
    ctx.lineTo(edgeGuardX, padT + plotH);
    ctx.stroke();
    ctx.restore();
  }

  ctx.strokeStyle = pal.alertStroke;
  ctx.lineWidth = 1.65;
  ctx.strokeRect(dx0, dy0, dw, dh);

  // 3. Four Corner '+' Alignment Fiducials
  const armPx = Math.max(5, 0.22 * mmToPx);
  ctx.strokeStyle = pal.sandStroke;
  ctx.lineWidth = 1.6;
  for (const fid of geom.fiducialsMm) {
    const cx = toPxX(fid.xMm);
    const cy = toPxY(fid.yMm);
    ctx.beginPath();
    ctx.moveTo(cx - armPx, cy);
    ctx.lineTo(cx + armPx, cy);
    ctx.moveTo(cx, cy - armPx);
    ctx.lineTo(cx, cy + armPx);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, armPx * 0.55, 0, Math.PI * 2);
    ctx.stroke();
  }

  const rowStroke = isLight ? ['#205b6d', '#a66236'] : ['#8bcac8', '#e8af7d'];
  const rowFill = isLight
    ? ['rgba(32, 91, 109, 0.46)', 'rgba(166, 98, 54, 0.48)']
    : ['rgba(139, 202, 200, 0.48)', 'rgba(232, 175, 125, 0.50)'];
  const phaseStroke = isLight
    ? ['#205b6d', '#9c6b3b', '#2f6d5d', '#5b5688']
    : ['#8bcac8', '#e2b686', '#9cd8b8', '#b8b0e8'];
  const phaseFill = isLight
    ? [
        'rgba(32, 91, 109, 0.44)',
        'rgba(156, 107, 59, 0.44)',
        'rgba(47, 109, 93, 0.44)',
        'rgba(91, 86, 136, 0.44)',
      ]
    : [
        'rgba(139, 202, 200, 0.48)',
        'rgba(226, 182, 134, 0.48)',
        'rgba(156, 216, 184, 0.48)',
        'rgba(184, 176, 232, 0.48)',
      ];

  if (viewMode === 'moire_heatmap') {
    drawMoireDensityHeatmap(scale4.dots, isLight, drawWorldRect);
    ctx.restore();
  } else {
    const firstCycleMaxPass = singleRowMode ? 1 : 0;
    const firstCycleByCol = new Map<number, LandedDropletPoint[]>();
    const visibleTracks = new Map<number, VisibleLoupeTrack>();

    for (const d of scale4.dots) {
      if (
        d.xMm < xMin - 0.15 ||
        d.xMm > xMax + 0.15 ||
        d.yMm < yMin - 0.15 ||
        d.yMm > yMax + 0.15
      ) {
        continue;
      }

      if (
        viewMode === 'edge_loupe' &&
        d.passIndex <= firstCycleMaxPass &&
        !d.isSatellite
      ) {
        const colKey = Math.round(d.nominalXMm * 1000);
        const list = firstCycleByCol.get(colKey);
        if (list) list.push(d);
        else firstCycleByCol.set(colKey, [d]);

        const trackKey = Math.round(d.nominalYMm * 10000);
        if (
          !visibleTracks.has(trackKey) &&
          d.nominalYMm >= yMin &&
          d.nominalYMm <= yMax
        ) {
          visibleTracks.set(trackKey, {
            actualYMm: d.yMm,
            nominalYMm: d.nominalYMm,
            phase: d.phase,
            row: d.row,
            nozzleIndex: d.nozzleIndex,
          });
        }
      }

      const px = toPxX(d.xMm);
      const py = toPxY(d.yMm);
      const rPx = Math.max(
        viewMode === 'overview' ? 1.5 : 2.8,
        (d.footprintRadiusUm / 1000) * mmToPx
      );

      const dotStroke =
        loupeColorBy === 'row'
          ? rowStroke[d.row % rowStroke.length]
          : phaseStroke[d.phase % phaseStroke.length];
      const dotFill =
        loupeColorBy === 'row'
          ? rowFill[d.row % rowFill.length]
          : phaseFill[d.phase % phaseFill.length];

      if (showIdealGrid && viewMode === 'edge_loupe' && !d.isSatellite) {
        const nx = toPxX(d.nominalXMm);
        const ny = toPxY(d.nominalYMm);
        ctx.strokeStyle = pal.axis;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(nx - 2.8, ny);
        ctx.lineTo(nx + 2.8, ny);
        ctx.moveTo(nx, ny - 2.8);
        ctx.lineTo(nx, ny + 2.8);
        ctx.stroke();

        if (Math.hypot(px - nx, py - ny) > 1.6) {
          ctx.strokeStyle = dotStroke;
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(nx, ny);
          ctx.lineTo(px, py);
          ctx.stroke();
        }
      }

      if (d.inKeepout) {
        ctx.fillStyle = isLight
          ? 'rgba(158, 63, 68, 0.72)'
          : 'rgba(229, 141, 134, 0.78)';
        ctx.strokeStyle = pal.alertStroke;
      } else if (d.isSatellite) {
        ctx.fillStyle = isLight
          ? 'rgba(162, 132, 105, 0.86)'
          : 'rgba(214, 181, 154, 0.90)';
        ctx.strokeStyle = pal.sandStroke;
      } else if (viewMode === 'edge_loupe') {
        ctx.fillStyle = dotFill;
        ctx.strokeStyle = dotStroke;
      } else if (d.dpd >= 3) {
        ctx.fillStyle = isLight
          ? 'rgba(54, 104, 99, 0.56)'
          : 'rgba(165, 209, 194, 0.58)';
        ctx.strokeStyle = pal.sageStroke;
      } else {
        ctx.fillStyle = isLight
          ? 'rgba(32, 91, 109, 0.46)'
          : 'rgba(139, 202, 200, 0.52)';
        ctx.strokeStyle = pal.driveStroke;
      }

      ctx.beginPath();
      ctx.arc(px, py, rPx, 0, Math.PI * 2);
      ctx.fill();
      if (viewMode === 'edge_loupe' || d.inKeepout) {
        ctx.lineWidth = d.inKeepout ? 1.6 : 1.05;
        ctx.stroke();
      }

      if (
        viewMode === 'edge_loupe' &&
        !d.isSatellite &&
        d.dryRadiusUm !== undefined &&
        d.dryRadiusUm < d.footprintRadiusUm * 0.93
      ) {
        const dryRPx = Math.max(1.8, (d.dryRadiusUm / 1000) * mmToPx);
        ctx.save();
        ctx.setLineDash([2, 2]);
        ctx.strokeStyle = dotStroke;
        ctx.lineWidth = 0.95;
        ctx.beginPath();
        ctx.arc(px, py, dryRPx, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      if (
        viewMode === 'edge_loupe' &&
        !d.isSatellite &&
        d.passIndex <= firstCycleMaxPass &&
        rPx >= 5.2
      ) {
        ctx.fillStyle = d.inKeepout ? pal.alertStroke : pal.ink;
        ctx.font = '700 8px ui-monospace, SFMono-Regular, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const tag =
          loupeColorBy === 'row'
            ? `R${d.row}`
            : PHASE_NAMES[d.phase % PHASE_NAMES.length];
        ctx.fillText(tag, px, py + 0.4);
      }
    }

    if (viewMode === 'overview' && showStageTrajectory) {
      drawOnWaferSerpentineTrajectory(ctx, snapshot, geom, pal, isLight, toPxX, toPxY);
    }

    const sortedTracks = Array.from(visibleTracks.values()).sort(
      (a, b) => a.nominalYMm - b.nominalYMm
    );
    if (viewMode === 'edge_loupe') {
      drawEdgeLoupeIntraPlotAnnotations({
        ctx,
        snapshot,
        geom,
        pal,
        isLight,
        canvasWidth: w,
        padR,
        firstCycleByCol,
        sortedTracks,
        toPxX,
        toPxY,
      });
    }

    ctx.restore();

    if (viewMode === 'edge_loupe') {
      drawEdgeLoupeLeftGutter({
        ctx,
        pal,
        rows,
        singleRowMode,
        loupeColorBy,
        rowStroke,
        phaseStroke,
        sortedTracks,
        padL,
        padT,
        plotH,
        toPxY,
      });
    }
  }

  if (viewMode === 'overview' && showStageTrajectory) {
    drawTopStageVelocityStrip(
      ctx,
      snapshot,
      geom,
      pal,
      isLight,
      zh,
      padL,
      plotW,
      8,
      46,
      padT + plotH,
      toPxX
    );
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(padL, padT, plotW, plotH);
  ctx.clip();
  ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';
  const pillFill = isLight ? 'rgba(251, 253, 251, 0.88)' : 'rgba(15, 35, 43, 0.86)';

  if (viewMode === 'edge_loupe') {
    const dieEdgePx = toPxX(geom.dieHalfX);
    const modeText = singleRowMode
      ? zh
        ? `单排共线 (仅R0·${singleRowNpi}NPI×2趟) · 行距 ${scale4.oddEvenPitchPairUm[0].toFixed(1)}µm`
        : `Single-Row Collinear (R0·${singleRowNpi}NPI·2×) · ${scale4.oddEvenPitchPairUm[0].toFixed(1)}µm`
      : zh
        ? `双排交错 (L=${scale2.rowOffsetMm.toFixed(2)}mm · θ_yaw=${headYawDeg.toFixed(2)}°) · 行距 ${scale4.oddEvenPitchPairUm[0].toFixed(1)}/${scale4.oddEvenPitchPairUm[1].toFixed(1)}µm`
        : `Dual-Row (L=${scale2.rowOffsetMm.toFixed(2)}mm · yaw=${headYawDeg.toFixed(2)}°) · ${scale4.oddEvenPitchPairUm[0].toFixed(1)}/${scale4.oddEvenPitchPairUm[1].toFixed(1)}µm`;
    drawPillTag(ctx, padL + 6, padT + 5, modeText, pillFill, pal.axis, pal.driveStroke);
    drawPillTag(
      ctx,
      dieEdgePx + 6,
      padT + 5,
      zh ? '禁喷区/卡尺' : 'KEEP-OUT',
      pillFill,
      pal.alertStroke,
      pal.alertStroke
    );
  } else {
    drawPillTag(
      ctx,
      padL + 6,
      padT + 5,
      zh ? '外围禁喷助跑框 & +Mark' : 'KEEP-OUT & RUN-UP ZONE',
      pillFill,
      pal.alertStroke,
      pal.alertStroke
    );
    const dieTitle = bmpSummary
      ? `BMP ${bmpSummary.effectiveCols}×${bmpSummary.effectiveRows} (${bmpSummary.physicalSpanXMm.toFixed(2)}×${bmpSummary.physicalSpanYMm.toFixed(2)}mm)`
      : zh
        ? '中央有源打印区 (恒速窗)'
        : 'CENTRAL ACTIVE PRINTING ZONE';
    drawPillTag(
      ctx,
      toPxX(-geom.dieHalfX) + 6,
      toPxY(geom.dieHalfY) + 5,
      dieTitle,
      pillFill,
      pal.axis,
      pal.ink
    );
  }
  ctx.restore();

  ctx.strokeStyle = pal.axis;
  ctx.lineWidth = 1;
  ctx.strokeRect(padL, padT, plotW, plotH);

  const scaleMm = viewMode === 'edge_loupe' ? 0.1 : 1.0;
  const scaleLabel = viewMode === 'edge_loupe' ? '100 µm' : '1.0 mm';
  const scalePx = scaleMm * mmToPx;
  const sx = w - padR - scalePx - 10;
  const sy = h - 8;

  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(sx, sy - 3);
  ctx.lineTo(sx, sy + 2);
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx + scalePx, sy);
  ctx.moveTo(sx + scalePx, sy - 3);
  ctx.lineTo(sx + scalePx, sy + 2);
  ctx.stroke();

  ctx.fillStyle = pal.ink;
  ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(scaleLabel, sx + scalePx * 0.5, sy - 4);

  ctx.textAlign = 'left';
  ctx.fillStyle = pal.muted;
  ctx.fillText(
    `X:[${xMin.toFixed(2)}, ${xMax.toFixed(2)}]mm · Y:[${yMin.toFixed(2)}, ${yMax.toFixed(2)}]mm`,
    padL,
    h - 6
  );
}

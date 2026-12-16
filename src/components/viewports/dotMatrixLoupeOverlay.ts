import type {
  CoupledTwinSnapshot,
  LandedDropletPoint,
  SubstrateFieldGeometry,
} from '../../contracts';
import type { getCanvasPalette } from '../../utils/themeAndI18n';
import { PHASE_NAMES, type LoupeColorBy } from './dotMatrixStageTrackRenderer';

type CanvasPalette = ReturnType<typeof getCanvasPalette>;

export interface VisibleLoupeTrack {
  actualYMm: number;
  nominalYMm: number;
  phase: number;
  row: number;
  nozzleIndex: number;
}

/**
 * Renders the 2D Moiré volumetric dose density heatmap across the substrate window.
 */
export function drawMoireDensityHeatmap(
  dots: LandedDropletPoint[],
  isLight: boolean,
  drawWorldRect: (rx0: number, ry0: number, rx1: number, ry1: number, fill: string) => void
): void {
  const cols = 64;
  const gRows = 52;
  const grid = new Float32Array(cols * gRows);
  let maxCell = 0.1;

  for (const d of dots) {
    const gx = Math.floor(((d.xMm + 5.0) / 10.0) * cols);
    const gy = Math.floor(((d.yMm + 4.0) / 8.0) * gRows);
    if (gx >= 0 && gx < cols && gy >= 0 && gy < gRows) {
      const val = (grid[gy * cols + gx] += d.volumePl);
      if (val > maxCell) maxCell = val;
    }
  }

  for (let gy = 0; gy < gRows; gy += 1) {
    for (let gx = 0; gx < cols; gx += 1) {
      const val = grid[gy * cols + gx];
      if (val <= 0.01) continue;
      const norm = Math.min(1, val / maxCell);
      const wx0 = -5.0 + (gx / cols) * 10.0;
      const wx1 = -5.0 + ((gx + 1) / cols) * 10.0;
      const wy0 = -4.0 + (gy / gRows) * 8.0;
      const wy1 = -4.0 + ((gy + 1) / gRows) * 8.0;
      const r = Math.round(isLight ? 32 + 145 * norm : 24 + 190 * norm);
      const g = Math.round(
        isLight ? 91 + 50 * (1 - Math.abs(norm - 0.5)) : 85 + 115 * norm
      );
      const b = Math.round(
        isLight ? 109 + 40 * (1 - norm) : 112 + 85 * (1 - norm * 0.5)
      );
      drawWorldRect(wx0, wy0, wx1, wy1, `rgba(${r}, ${g}, ${b}, 0.78)`);
    }
  }
}

/**
 * Renders 6x Micro-Loupe intra-column links, odd/even Y-pitch calipers inside the plot clip,
 * and nozzle row/phase markers in the left gutter outside the plot clip.
 */
export function drawEdgeLoupeIntraPlotAnnotations(params: {
  ctx: CanvasRenderingContext2D;
  snapshot: CoupledTwinSnapshot;
  geom: SubstrateFieldGeometry;
  pal: CanvasPalette;
  isLight: boolean;
  canvasWidth: number;
  padR: number;
  firstCycleByCol: Map<number, LandedDropletPoint[]>;
  sortedTracks: VisibleLoupeTrack[];
  toPxX: (xMm: number) => number;
  toPxY: (yMm: number) => number;
}): void {
  const {
    ctx,
    snapshot,
    geom,
    pal,
    isLight,
    canvasWidth,
    padR,
    firstCycleByCol,
    sortedTracks,
    toPxX,
    toPxY,
  } = params;
  const { scale2, scale4 } = snapshot;

  ctx.save();
  ctx.setLineDash([2.5, 2.5]);
  ctx.lineWidth = 1.05;
  ctx.strokeStyle = pal.sandStroke;
  ctx.globalAlpha = 0.72;
  for (const colDots of firstCycleByCol.values()) {
    colDots.sort((a, b) => a.nominalYMm - b.nominalYMm);
    for (let i = 0; i < colDots.length - 1; i += 1) {
      if (colDots[i + 1].nominalYMm - colDots[i].nominalYMm < 0.16) {
        ctx.beginPath();
        ctx.moveTo(toPxX(colDots[i].xMm), toPxY(colDots[i].yMm));
        ctx.lineTo(toPxX(colDots[i + 1].xMm), toPxY(colDots[i + 1].yMm));
        ctx.stroke();
      }
    }
  }
  ctx.restore();

  if (sortedTracks.length >= 4) {
    const midIdx = Math.floor(sortedTracks.length * 0.5) - 1;
    const calX = Math.min(canvasWidth - padR - 64, toPxX(geom.dieHalfX) + 12);
    ctx.save();
    ctx.font = '700 9px ui-monospace, SFMono-Regular, monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    for (let offset = 0; offset < 2; offset += 1) {
      const tA = sortedTracks[midIdx + offset];
      const tB = sortedTracks[midIdx + offset + 1];
      if (!tA || !tB) continue;
      const yA = toPxY(tA.actualYMm);
      const yB = toPxY(tB.actualYMm);
      const gapUm = Math.abs(tB.actualYMm - tA.actualYMm) * 1000;
      const isSplit = Math.abs(gapUm - scale2.imperialPitchUm) > 1.8;
      const isNarrow = gapUm < scale2.imperialPitchUm - 1.8;
      const col = !isSplit
        ? pal.sageStroke
        : isNarrow && scale4.interRowCoalescenceRisk
          ? pal.alertStroke
          : isNarrow
            ? pal.driveStroke
            : pal.sandStroke;

      ctx.strokeStyle = col;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(calX - 4, yA);
      ctx.lineTo(calX + 3, yA);
      ctx.moveTo(calX, yA);
      ctx.lineTo(calX, yB);
      ctx.moveTo(calX - 4, yB);
      ctx.lineTo(calX + 3, yB);
      ctx.stroke();

      const label = `${gapUm.toFixed(1)}µm`;
      const ym = (yA + yB) * 0.5;
      ctx.fillStyle = isLight
        ? 'rgba(251, 253, 251, 0.9)'
        : 'rgba(16, 36, 44, 0.9)';
      ctx.fillRect(calX + 5, ym - 6, ctx.measureText(label).width + 4, 12);
      ctx.fillStyle = col;
      ctx.fillText(label, calX + 7, ym + 0.5);
    }
    ctx.restore();
  }
}

export function drawEdgeLoupeLeftGutter(params: {
  ctx: CanvasRenderingContext2D;
  pal: CanvasPalette;
  rows: number;
  singleRowMode: boolean;
  loupeColorBy: LoupeColorBy;
  rowStroke: string[];
  phaseStroke: string[];
  sortedTracks: VisibleLoupeTrack[];
  padL: number;
  padT: number;
  plotH: number;
  toPxY: (yMm: number) => number;
}): void {
  const {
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
  } = params;

  ctx.save();
  ctx.font = '600 8.5px ui-monospace, SFMono-Regular, monospace';
  ctx.textBaseline = 'middle';
  for (const tr of sortedTracks) {
    const py = toPxY(tr.actualYMm);
    if (py < padT + 8 || py > padT + plotH - 8) continue;
    const cCol =
      loupeColorBy === 'row'
        ? rowStroke[tr.row % rowStroke.length]
        : phaseStroke[tr.phase % phaseStroke.length];
    const pName = PHASE_NAMES[tr.phase % PHASE_NAMES.length];
    const rTag = rows > 1 ? `R${tr.row}·${pName}` : `Φ${pName}`;

    const nozMarkerX = rows > 1 ? (tr.row === 0 ? 10 : 20) : 15;
    ctx.fillStyle = cCol;
    ctx.beginPath();
    ctx.arc(nozMarkerX, py, 2.7, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = cCol;
    ctx.textAlign = 'right';
    ctx.fillText(rTag, padL - 4, py);
  }
  ctx.fillStyle = pal.muted;
  ctx.textAlign = 'left';
  ctx.font = '600 8.5px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(
    singleRowMode ? 'R0 ONLY' : rows > 1 ? 'R0/R1·Φ' : 'PHASE',
    4,
    padT - 7
  );
  ctx.restore();
}

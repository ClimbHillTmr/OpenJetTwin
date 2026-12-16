import type { CoupledTwinSnapshot, SubstrateFieldGeometry } from '../../contracts';
import type { getCanvasPalette } from '../../utils/themeAndI18n';

type CanvasPalette = ReturnType<typeof getCanvasPalette>;

export type DotMatrixViewMode = 'overview' | 'edge_loupe' | 'moire_heatmap';
export type LoupeColorBy = 'row' | 'phase';
export const PHASE_NAMES = ['A', 'B', 'C', 'D'] as const;

export function getDotMatrixLayoutMetrics(
  viewMode: DotMatrixViewMode,
  showStageTrajectory: boolean,
  geom: SubstrateFieldGeometry,
  turnaroundHalfSpanMm: number
): {
  worldWindow: [number, number, number, number];
  padL: number;
  padR: number;
  padT: number;
  padB: number;
} {
  if (viewMode === 'edge_loupe') {
    return {
      worldWindow: [geom.dieHalfX - 0.68, geom.dieHalfX + 0.36, -0.4, 0.4],
      padL: 58,
      padR: 24,
      padT: 24,
      padB: 26,
    };
  }

  const showTopVelocityStrip = viewMode === 'overview' && showStageTrajectory;
  const xSpan = showTopVelocityStrip
    ? Math.max(5.35, turnaroundHalfSpanMm + 0.45)
    : 5.1;

  return {
    worldWindow: [-xSpan, xSpan, -4.15, 4.15],
    padL: 28,
    padR: 24,
    padT: showTopVelocityStrip ? 64 : 24,
    padB: 26,
  };
}

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dirSign: 1 | -1,
  color: string
): void {
  const s = 4.2;
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x + dirSign * s, y);
  ctx.lineTo(x - dirSign * s, y - s * 0.72);
  ctx.lineTo(x - dirSign * s, y + s * 0.72);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Renders the top-docked 1:1 X-synchronized Trapezoidal Stage Velocity Profile V_x(x)
 * and vertical CV Gate alignment lines into the wafer plot below.
 */
export function drawTopStageVelocityStrip(
  ctx: CanvasRenderingContext2D,
  snapshot: CoupledTwinSnapshot,
  geom: SubstrateFieldGeometry,
  pal: CanvasPalette,
  isLight: boolean,
  zh: boolean,
  padL: number,
  plotW: number,
  stripTop: number,
  stripH: number,
  waferBottomPx: number,
  toPxX: (xMm: number) => number
): void {
  const { stageWindow } = snapshot;
  const { trajectory, isConstantVelocityCleared, accelRampDistanceMm, scanSpeedMmS } =
    stageWindow;

  ctx.save();
  ctx.fillStyle = isLight ? 'rgba(240, 246, 246, 0.92)' : 'rgba(14, 31, 38, 0.92)';
  ctx.strokeStyle = pal.axis;
  ctx.lineWidth = 1;
  ctx.fillRect(padL, stripTop, plotW, stripH);
  ctx.strokeRect(padL, stripTop, plotW, stripH);

  ctx.beginPath();
  ctx.rect(padL, stripTop, plotW, stripH);
  ctx.clip();

  const baseLineY = stripTop + stripH - 5;
  const peakH = stripH - 15;

  const dieL = toPxX(-geom.dieHalfX);
  const dieR = toPxX(geom.dieHalfX);
  ctx.fillStyle = isLight ? 'rgba(32, 91, 109, 0.08)' : 'rgba(139, 202, 200, 0.08)';
  ctx.fillRect(dieL, stripTop + 1, dieR - dieL, stripH - 2);

  const samples = trajectory.samples;
  for (let i = 0; i < samples.length - 1; i += 1) {
    const s0 = samples[i];
    const s1 = samples[i + 1];
    const x0 = toPxX(s0.xMm);
    const x1 = toPxX(s1.xMm);
    const y0 = baseLineY - s0.speedRatio * peakH;
    const y1 = baseLineY - s1.speedRatio * peakH;

    let stroke = pal.sageStroke;
    if (s0.intrudesActiveDie || s1.intrudesActiveDie) {
      stroke = pal.alertStroke;
    } else if (s0.phase !== 'constant_velocity' || s1.phase !== 'constant_velocity') {
      stroke = pal.sandStroke;
    }

    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }

  ctx.font = '600 9px ui-monospace, SFMono-Regular, monospace';
  ctx.textBaseline = 'top';
  ctx.fillStyle = pal.ink;
  ctx.textAlign = 'left';
  ctx.fillText(
    zh
      ? `滑台速度包络 V_x(x): 0 → ${scanSpeedMmS.toFixed(0)} mm/s`
      : `Stage V_x(x): 0 -> ${scanSpeedMmS.toFixed(0)} mm/s`,
    padL + 6,
    stripTop + 3
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = isConstantVelocityCleared ? pal.sageStroke : pal.alertStroke;
  ctx.fillText(
    isConstantVelocityCleared
      ? zh
        ? `助跑 L_acc=${accelRampDistanceMm.toFixed(2)}mm ≤ 禁喷裕度 (恒速达标)`
        : `L_acc=${accelRampDistanceMm.toFixed(2)}mm <= margin (CV OK)`
      : zh
        ? `告警: 助跑 L_acc=${accelRampDistanceMm.toFixed(2)}mm 侵入打印区 ${trajectory.dieRampIntrusionMm.toFixed(2)}mm!`
        : `WARN: Ramp intrudes ${trajectory.dieRampIntrusionMm.toFixed(2)}mm into die!`,
    padL + plotW - 6,
    stripTop + 3
  );
  ctx.restore();

  const xCv = trajectory.constantVelocityHalfSpanMm;
  if (xCv > 0.05) {
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = isConstantVelocityCleared ? pal.sageStroke : pal.alertStroke;
    ctx.globalAlpha = 0.7;
    for (const sign of [-1, 1]) {
      const gx = toPxX(sign * xCv);
      if (gx >= padL && gx <= padL + plotW) {
        ctx.beginPath();
        ctx.moveTo(gx, stripTop + stripH - 5);
        ctx.lineTo(gx, waferBottomPx);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

/**
 * Renders 3-pass serpentine gantry acceleration / constant-V / deceleration & U-turn trajectory lines on wafer.
 */
export function drawOnWaferSerpentineTrajectory(
  ctx: CanvasRenderingContext2D,
  snapshot: CoupledTwinSnapshot,
  geom: SubstrateFieldGeometry,
  pal: CanvasPalette,
  isLight: boolean,
  toPxX: (xMm: number) => number,
  toPxY: (yMm: number) => number
): void {
  const { trajectory, isConstantVelocityCleared } = snapshot.stageWindow;
  const xTurn = trajectory.turnaroundHalfSpanMm;
  const xCv = trajectory.constantVelocityHalfSpanMm;

  if (!isConstantVelocityCleared && trajectory.dieRampIntrusionMm > 0.02) {
    const intrudeFill = isLight
      ? 'rgba(158, 63, 68, 0.16)'
      : 'rgba(229, 141, 134, 0.19)';
    const leftEnd = Math.min(geom.dieHalfX, -xCv);
    const rightStart = Math.max(-geom.dieHalfX, xCv);
    const yTop = toPxY(geom.dieHalfY);
    const yBot = toPxY(-geom.dieHalfY);

    if (leftEnd > -geom.dieHalfX) {
      const x0 = toPxX(-geom.dieHalfX);
      const x1 = toPxX(leftEnd);
      ctx.fillStyle = intrudeFill;
      ctx.fillRect(x0, yTop, x1 - x0, yBot - yTop);
    }
    if (rightStart < geom.dieHalfX) {
      const x0 = toPxX(rightStart);
      const x1 = toPxX(geom.dieHalfX);
      ctx.fillStyle = intrudeFill;
      ctx.fillRect(x0, yTop, x1 - x0, yBot - yTop);
    }
  }

  const trackYsMm = [1.85, 0.0, -1.85];
  const rampColor = isConstantVelocityCleared ? pal.sandStroke : pal.alertStroke;
  const cvColor = pal.sageStroke;

  ctx.save();
  ctx.globalAlpha = 0.88;

  for (let idx = 0; idx < trackYsMm.length; idx += 1) {
    const yPx = toPxY(trackYsMm[idx]);
    const dirSign: 1 | -1 = idx % 2 === 0 ? 1 : -1;

    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = rampColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(toPxX(-xTurn), yPx);
    ctx.lineTo(toPxX(-xCv), yPx);
    ctx.moveTo(toPxX(xCv), yPx);
    ctx.lineTo(toPxX(xTurn), yPx);
    ctx.stroke();
    ctx.restore();

    if (xCv > 0.05) {
      ctx.strokeStyle = cvColor;
      ctx.lineWidth = 1.65;
      ctx.beginPath();
      ctx.moveTo(toPxX(-xCv), yPx);
      ctx.lineTo(toPxX(xCv), yPx);
      ctx.stroke();
      drawArrowhead(ctx, toPxX(0), yPx, dirSign, cvColor);
    } else {
      drawArrowhead(ctx, toPxX(0), yPx, dirSign, rampColor);
    }

    for (const sx of [-1, 1]) {
      ctx.fillStyle = rampColor;
      ctx.beginPath();
      ctx.arc(toPxX(sx * xTurn), yPx, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }

    if (idx < trackYsMm.length - 1) {
      const yNextPx = toPxY(trackYsMm[idx + 1]);
      const turnSide = dirSign;
      const xEdgePx = toPxX(turnSide * xTurn);
      const rArc = Math.abs(yNextPx - yPx) * 0.5;
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = rampColor;
      ctx.lineWidth = 1.35;
      ctx.beginPath();
      ctx.arc(
        xEdgePx,
        (yPx + yNextPx) * 0.5,
        Math.min(18, rArc),
        -Math.PI * 0.5,
        Math.PI * 0.5,
        turnSide < 0
      );
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.restore();
}

import type { Scale3LatencyResult } from '../../contracts/index.ts';
import type { FlightTrajectoryPoint } from '../../domains/ballistics/dropletFlightPhysics.ts';
import {
  clamp,
  sampleDropletFlightTrajectory,
} from '../../domains/index.ts';
import type { getCanvasPalette } from '../../utils/themeAndI18n.ts';

type CanvasPalette = ReturnType<typeof getCanvasPalette>;

export function computeFlightGapVisualRatio(
  standoffMm: number,
  minMm = 0.5,
  maxMm = 3.0
): number {
  const safeMax = Math.max(0.5, maxMm);
  const safeMin = clamp(minMm, 0.2, safeMax);
  const safeH = Number.isFinite(standoffMm) ? clamp(standoffMm, safeMin, safeMax) : safeMin;
  return safeH / safeMax;
}

export function interpolateTrajectoryAtPhase(
  path: readonly FlightTrajectoryPoint[],
  phase01: number
): FlightTrajectoryPoint | null {
  if (!path || path.length === 0) return null;
  if (path.length === 1) return path[0];
  const p = clamp(Number.isFinite(phase01) ? phase01 : 0, 0, 1);
  if (p <= 0) return path[0];
  const last = path[path.length - 1];
  if (p >= 1) return last;

  const targetT = p * last.tUs;
  let lo = 0;
  let hi = path.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (path[mid].tUs <= targetT) lo = mid;
    else hi = mid;
  }
  const a = path[lo];
  const b = path[hi];
  const span = Math.max(1e-6, b.tUs - a.tUs);
  const f = clamp((targetT - a.tUs) / span, 0, 1);

  return {
    tUs: a.tUs + (b.tUs - a.tUs) * f,
    zMm: a.zMm + (b.zMm - a.zMm) * f,
    xLagUm: a.xLagUm + (b.xLagUm - a.xLagUm) * f,
    xAirUm: a.xAirUm + (b.xAirUm - a.xAirUm) * f,
    vzMS: a.vzMS + (b.vzMS - a.vzMS) * f,
  };
}

export interface FlightTrajectoryRenderParams {
  canvas: HTMLCanvasElement;
  pal: CanvasPalette;
  isLight: boolean;
  zh: boolean;
  standoffMm: number;
  scanSpeedMmS: number;
  mainVolumePl: number;
  initialVelocityMS: number;
  fluidDensityKgM3: number;
  isJetting: boolean;
  scale3Status: Scale3LatencyResult['status'];
  hasSatellite: boolean;
  satelliteVolumePl?: number;
  satelliteVelocityMS?: number;
  flightPhase01?: number;
  strobeTimeUs?: number;
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  fill: string,
  stroke: string,
  textColor: string
): void {
  ctx.save();
  ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';
  const tw = ctx.measureText(text).width + 10;
  ctx.beginPath();
  ctx.roundRect(x, y, tw, 16, 4);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = textColor;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 5, y + 8.5);
  ctx.restore();
}

function drawArrowSegment(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  headSize = 4.5
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 2) return;
  const ux = dx / len;
  const uy = dy / len;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - ux * headSize - uy * headSize * 0.55, y2 - uy * headSize + ux * headSize * 0.55);
  ctx.lineTo(x2 - ux * headSize + uy * headSize * 0.55, y2 - uy * headSize - ux * headSize * 0.55);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Renders the 2D Aerodynamic Flight & Standoff Gap Landing Trajectory Viewport:
 * - Vertical gap between Nozzle Plate & Moving Substrate scales linearly with `standoffMm` (0.5..3.0 mm)
 * - Couette linear air-shear velocity arrows u_air(z) = V_scan(1 - z/H_0)
 * - Coupled RK2 Schiller-Naumann trajectory for main & satellite droplets
 * - Animated falling droplet(s), nominal x=0 target, and actual landing lag Δx_lag / Δx_sat
 */
export function renderFlightTrajectoryCanvas({
  canvas,
  pal,
  isLight,
  zh,
  standoffMm,
  scanSpeedMmS,
  mainVolumePl,
  initialVelocityMS,
  fluidDensityKgM3,
  isJetting,
  scale3Status,
  hasSatellite,
  satelliteVolumePl,
  satelliteVelocityMS,
  flightPhase01,
  strobeTimeUs,
}: FlightTrajectoryRenderParams): void {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(240, rect.width);
  const h = Math.max(170, rect.height);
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

  const padL = 56;
  const padR = 14;
  const padT = 16;
  const padB = 34;
  const subY = h - padB;
  const plateThickness = 14;
  const maxGapPx = Math.max(48, subY - (padT + plateThickness + 8));
  const clampedH0 = clamp(Number.isFinite(standoffMm) ? standoffMm : 1.0, 0.5, 3.0);
  const gapPx = Math.max(24, maxGapPx * computeFlightGapVisualRatio(clampedH0, 0.5, 3.0));
  const nozzleY = subY - gapPx;

  const plotW = Math.max(120, w - padL - padR);
  const x0Px = padL + plotW * 0.22;
  const xEndPx = w - padR - 12;

  const canJet = isJetting && scale3Status !== 'misfire' && mainVolumePl > 0.05;
  const profile = sampleDropletFlightTrajectory(
    canJet ? mainVolumePl : 2.0,
    canJet ? Math.max(0.5, initialVelocityMS) : 6.0,
    clampedH0,
    scanSpeedMmS,
    fluidDensityKgM3,
    canJet && hasSatellite ? satelliteVolumePl : undefined,
    canJet && hasSatellite ? satelliteVelocityMS : undefined,
    64
  );

  const maxLagRaw = Math.max(
    45,
    profile.mainSample.netAeroLagUm,
    profile.mainSample.netAeroLagUm + Math.max(0, profile.satelliteLagDeltaUm)
  );
  const xAxisMaxUm = maxLagRaw * 1.28;
  const toPxX = (xUm: number) => x0Px + (xUm / xAxisMaxUm) * (xEndPx - x0Px);
  const toPxY = (zMm: number) => subY - (clamp(zMm, 0, clampedH0) / clampedH0) * gapPx;

  // Background grid inside gap box
  ctx.strokeStyle = pal.grid;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i += 1) {
    const gx = padL + (i / 4) * plotW;
    ctx.beginPath();
    ctx.moveTo(gx, padT);
    ctx.lineTo(gx, subY);
    ctx.stroke();
  }

  // Left 0..3.0 mm vertical ruler + active H_0 span bracket
  const rulerX = padL - 12;
  const top3mmY = subY - maxGapPx;
  ctx.strokeStyle = pal.axis;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(rulerX, top3mmY);
  ctx.lineTo(rulerX, subY);
  ctx.stroke();

  ctx.font = '9px ui-monospace, SFMono-Regular, monospace';
  ctx.fillStyle = pal.muted;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText('3.0mm', rulerX - 4, top3mmY + 2);
  ctx.fillText('0', rulerX - 4, subY - 2);

  // Active H_0 dimension highlight
  ctx.strokeStyle = pal.driveStroke;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(rulerX, nozzleY);
  ctx.lineTo(rulerX, subY);
  ctx.moveTo(rulerX - 4, nozzleY);
  ctx.lineTo(rulerX + 4, nozzleY);
  ctx.moveTo(rulerX - 4, subY);
  ctx.lineTo(rulerX + 4, subY);
  ctx.stroke();

  ctx.fillStyle = pal.driveStroke;
  ctx.font = '700 9.5px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`H₀`, rulerX - 5, (nozzleY + subY) * 0.5 - 5);
  ctx.fillText(`${clampedH0.toFixed(2)}`, rulerX - 5, (nozzleY + subY) * 0.5 + 6);

  // Nozzle plate & orifice at top of gap
  ctx.fillStyle = pal.nozzleWall;
  ctx.strokeStyle = pal.nozzleStroke;
  ctx.lineWidth = 1.25;
  ctx.fillRect(padL, nozzleY - plateThickness, plotW, plateThickness);
  ctx.strokeRect(padL, nozzleY - plateThickness, plotW, plateThickness);

  // Orifice channel cutout at x0Px
  ctx.fillStyle = pal.driveStroke;
  ctx.fillRect(x0Px - 4.5, nozzleY - plateThickness, 9, plateThickness);
  ctx.fillStyle = pal.ink;
  ctx.font = '600 9px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    zh ? '喷嘴面 Nozzle' : 'Nozzle Plate',
    padL + 6,
    nozzleY - plateThickness * 0.5
  );

  // Couette linear air-shear vectors u_air(z) = V_scan * (1 - z/H_0)
  const speedNorm = clamp(scanSpeedMmS / 240, 0.15, 1.0);
  const shearRightEdge = w - padR - 8;
  const maxArrowLen = Math.min(72, plotW * 0.24) * speedNorm;
  const arrowLevels = [0.16, 0.38, 0.6, 0.82];
  for (const zFrac of arrowLevels) {
    const ay = subY - zFrac * gapPx;
    const len = Math.max(8, maxArrowLen * (1 - zFrac));
    drawArrowSegment(
      ctx,
      shearRightEdge - maxArrowLen,
      ay,
      shearRightEdge - maxArrowLen + len,
      ay,
      isLight ? 'rgba(62, 105, 101, 0.72)' : 'rgba(168, 207, 193, 0.78)',
      4.2
    );
  }
  ctx.fillStyle = pal.sageStroke;
  ctx.font = '600 8.5px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(
    `u_air(z)=V(1-z/H₀)`,
    shearRightEdge,
    Math.max(nozzleY + 11, subY - gapPx * 0.86)
  );

  // Moving substrate at bottom
  ctx.fillStyle = pal.mesaBg;
  ctx.fillRect(padL, subY, plotW, padB - 10);
  ctx.strokeStyle = pal.axis;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(padL, subY);
  ctx.lineTo(padL + plotW, subY);
  ctx.stroke();

  // Nominal target vertical reference line (x = 0)
  ctx.save();
  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = pal.axis;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(x0Px, nozzleY);
  ctx.lineTo(x0Px, subY);
  ctx.stroke();
  ctx.restore();

  // Nominal target tick & label (placed left of x=0 so it never collides with Δx label)
  ctx.fillStyle = pal.muted;
  ctx.beginPath();
  ctx.arc(x0Px, subY, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = '600 9px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillText(zh ? '名义 x=0' : 'Target x=0', x0Px - 5, subY + 5);

  const pillFill = isLight ? 'rgba(251, 253, 251, 0.90)' : 'rgba(13, 30, 37, 0.90)';

  if (!canJet) {
    const msg =
      scale3Status === 'misfire'
        ? zh ? '开孔挥发漏喷 (Misfire)' : 'Open-Time Misfire'
        : zh ? '未起喷 · 请提高驱动电压或调正参数' : 'No Jetting · Check Drive / Meniscus';
    ctx.font = '600 10px system-ui, sans-serif';
    const mw = ctx.measureText(msg).width + 16;
    drawPill(
      ctx,
      padL + (plotW - mw) * 0.5,
      (nozzleY + subY) * 0.5 - 8,
      msg,
      pal.alertFill,
      pal.alertStroke,
      pal.alertStroke
    );
  } else {
    // Draw satellite dashed path (behind main path)
    if (hasSatellite && profile.satellitePath.length > 1) {
      ctx.save();
      ctx.strokeStyle = pal.sandStroke;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      profile.satellitePath.forEach((pt, idx) => {
        const px = toPxX(pt.xLagUm);
        const py = toPxY(pt.zMm);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.restore();

      const satEnd = profile.satellitePath[profile.satellitePath.length - 1];
      const satEndX = toPxX(satEnd.xLagUm);
      ctx.fillStyle = pal.sandStroke;
      ctx.beginPath();
      ctx.arc(satEndX, subY, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '600 8.5px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(`Sat +${satEnd.xLagUm.toFixed(0)}µm`, Math.min(w - padR - 64, satEndX + 3), subY + 17);
    }

    // Draw main droplet curved trajectory path
    ctx.save();
    ctx.strokeStyle = pal.driveStroke;
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    profile.mainPath.forEach((pt, idx) => {
      const px = toPxX(pt.xLagUm);
      const py = toPxY(pt.zMm);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.restore();

    // Actual main landing point marker
    const mainEndX = toPxX(profile.mainSample.netAeroLagUm);
    ctx.fillStyle = pal.driveStroke;
    ctx.beginPath();
    ctx.arc(mainEndX, subY, 4.2, 0, Math.PI * 2);
    ctx.fill();

    // Lag offset arrow along substrate
    if (mainEndX - x0Px > 8) {
      drawArrowSegment(ctx, x0Px, subY + 11, mainEndX, subY + 11, pal.driveStroke, 4.5);
    }
    ctx.fillStyle = pal.driveStroke;
    ctx.font = '700 9px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(
      `Δx=${profile.mainSample.netAeroLagUm.toFixed(1)}µm`,
      clamp(x0Px + 6, padL + 4, w - padR - 68),
      subY + 17
    );

    // Animated falling droplet(s) along trajectory
    const phase =
      flightPhase01 !== undefined
        ? clamp(flightPhase01, 0, 1)
        : clamp((strobeTimeUs ?? 14) / Math.max(25, profile.mainSample.flightTimeUs), 0, 1);

    const liveMain = interpolateTrajectoryAtPhase(profile.mainPath, phase);
    if (liveMain) {
      const mx = toPxX(liveMain.xLagUm);
      const my = toPxY(liveMain.zMm);
      ctx.fillStyle = isLight ? 'rgba(32, 91, 109, 0.22)' : 'rgba(139, 202, 200, 0.26)';
      ctx.beginPath();
      ctx.arc(mx, my, 8.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = pal.driveStroke;
      ctx.beginPath();
      ctx.arc(mx, my, 4.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(mx - 1.3, my - 1.3, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }

    if (hasSatellite && profile.satellitePath.length > 1) {
      const liveSat = interpolateTrajectoryAtPhase(profile.satellitePath, phase);
      if (liveSat) {
        const sx = toPxX(liveSat.xLagUm);
        const sy = toPxY(liveSat.zMm);
        ctx.fillStyle = pal.sandStroke;
        ctx.beginPath();
        ctx.arc(sx, sy, 3.0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Top-right physics callout pill
    const topCallout = `t_f=${profile.mainSample.flightTimeUs.toFixed(0)}µs · ${initialVelocityMS.toFixed(1)}→${profile.mainSample.impactVelMS.toFixed(1)}m/s · V_scan=${scanSpeedMmS.toFixed(0)}`;
    ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';
    const cw = ctx.measureText(topCallout).width + 10;
    drawPill(
      ctx,
      Math.max(padL + 4, w - padR - cw),
      padT + 2,
      topCallout,
      pillFill,
      pal.axis,
      pal.ink
    );
  }

  ctx.restore();
}

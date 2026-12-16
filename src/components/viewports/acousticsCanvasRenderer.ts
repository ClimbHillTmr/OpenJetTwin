import type { Scale1AcousticsResult, Scale3LatencyResult } from '../../contracts';
import type { getCanvasPalette, ResolvedTheme } from '../../utils/themeAndI18n';

type CanvasPalette = ReturnType<typeof getCanvasPalette>;

export interface OscilloscopeRenderParams {
  canvas: HTMLCanvasElement;
  pal: CanvasPalette;
  isLight: boolean;
  zh: boolean;
  trace: Scale1AcousticsResult['waveformTrace'];
  dpd: number;
  driveVoltageV: number;
  thresholdVoltageV: number;
  tailBrakingFactor: number;
}

function drawRoundedPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
  stroke?: string
): void {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Renders Viewport 1 left panel: Dual-trace PWL drive voltage V(t) & 1D Bogy-Talke residual cavity pressure p(t)
 * with soft translucent area shading and crisp scientific axis framing.
 */
export function renderAcousticsOscilloscopeCanvas({
  canvas,
  pal,
  isLight,
  zh,
  trace,
  dpd,
  driveVoltageV,
  thresholdVoltageV,
  tailBrakingFactor,
}: OscilloscopeRenderParams): void {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(200, rect.width);
  const h = Math.max(170, rect.height);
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

  const padL = 38;
  const padR = 12;
  const plotW = w - padL - padR;

  ctx.strokeStyle = pal.grid;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i += 1) {
    const gx = padL + (i / 4) * plotW;
    ctx.beginPath();
    ctx.moveTo(gx, 16);
    ctx.lineTo(gx, h - 20);
    ctx.stroke();
  }
  for (let gy = 22; gy < h - 20; gy += 26) {
    ctx.beginPath();
    ctx.moveTo(padL, gy);
    ctx.lineTo(w - padR, gy);
    ctx.stroke();
  }

  if (trace.length < 2) return;

  const maxT = trace[trace.length - 1].tUs;
  const vTop = 22;
  const vH = (h - 58) * 0.43;
  const maxV = Math.max(34, driveVoltageV + 4);
  const vZeroY = vTop + vH;

  // Threshold dashed guide
  const vThY = vTop + vH * (1 - thresholdVoltageV / maxV);
  ctx.save();
  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = pal.sandStroke;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(padL, vThY);
  ctx.lineTo(w - padR, vThY);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = pal.sandStroke;
  ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`V_th ${thresholdVoltageV.toFixed(0)}V`, w - padR - 3, vThY - 3);

  // Soft translucent area under V(t)
  const vFillGrad = ctx.createLinearGradient(0, vTop, 0, vZeroY);
  vFillGrad.addColorStop(
    0,
    isLight ? 'rgba(32, 91, 109, 0.24)' : 'rgba(139, 202, 200, 0.26)'
  );
  vFillGrad.addColorStop(
    1,
    isLight ? 'rgba(32, 91, 109, 0.02)' : 'rgba(139, 202, 200, 0.02)'
  );
  ctx.beginPath();
  ctx.moveTo(padL, vZeroY);
  trace.forEach((pt) => {
    const x = padL + (pt.tUs / maxT) * plotW;
    const y = vTop + vH * (1 - pt.voltageV / maxV);
    ctx.lineTo(x, y);
  });
  ctx.lineTo(padL + plotW, vZeroY);
  ctx.closePath();
  ctx.fillStyle = vFillGrad;
  ctx.fill();

  // Crisp V(t) stroke
  ctx.save();
  ctx.strokeStyle = pal.driveStroke;
  ctx.lineWidth = 2.0;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  trace.forEach((pt, idx) => {
    const x = padL + (pt.tUs / maxT) * plotW;
    const y = vTop + vH * (1 - pt.voltageV / maxV);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.fillStyle = pal.driveStroke;
  ctx.font = '600 10px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(`V(t) PWL · ${dpd} dpd`, padL, 14);

  if (tailBrakingFactor > 0.05) {
    const brakeText = zh
      ? `尾制动 ${(tailBrakingFactor * 100).toFixed(0)}%`
      : `Brake ${(tailBrakingFactor * 100).toFixed(0)}%`;
    const bw = ctx.measureText(brakeText).width + 10;
    drawRoundedPill(
      ctx,
      w - padR - bw,
      3,
      bw,
      14,
      4,
      pal.sageFill,
      pal.sageStroke
    );
    ctx.fillStyle = pal.sageStroke;
    ctx.font = '600 9px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(brakeText, w - padR - bw + 5, 13);
  }

  ctx.textAlign = 'right';
  ctx.fillStyle = pal.muted;
  ctx.font = '9.5px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(`${maxV.toFixed(0)}V`, padL - 4, vTop + 7);
  ctx.fillText('0V', padL - 4, vZeroY);

  // Lower Trace: 1D Cavity Pressure p(t)
  const pTop = vZeroY + 22;
  const pH = (h - 58) * 0.45;
  const pMid = pTop + pH * 0.5;
  let maxAbsP = 45;
  for (const pt of trace) {
    if (Math.abs(pt.cavityPressureKpa) > maxAbsP) {
      maxAbsP = Math.abs(pt.cavityPressureKpa);
    }
  }

  ctx.strokeStyle = pal.axis;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, pMid);
  ctx.lineTo(w - padR, pMid);
  ctx.stroke();

  // Subtle pressure envelope fill
  ctx.beginPath();
  ctx.moveTo(padL, pMid);
  trace.forEach((pt) => {
    const x = padL + (pt.tUs / maxT) * plotW;
    const y = pMid - (pt.cavityPressureKpa / maxAbsP) * (pH * 0.46);
    ctx.lineTo(x, y);
  });
  ctx.lineTo(padL + plotW, pMid);
  ctx.closePath();
  ctx.fillStyle = isLight
    ? 'rgba(156, 120, 88, 0.16)'
    : 'rgba(214, 181, 154, 0.16)';
  ctx.fill();

  ctx.save();
  ctx.strokeStyle = pal.acousticStroke;
  ctx.lineWidth = 1.85;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  trace.forEach((pt, idx) => {
    const x = padL + (pt.tUs / maxT) * plotW;
    const y = pMid - (pt.cavityPressureKpa / maxAbsP) * (pH * 0.46);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.fillStyle = pal.acousticStroke;
  ctx.font = '600 10px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText('p(t) 1D ACOUSTIC [kPa]', padL, pTop - 5);

  ctx.textAlign = 'right';
  ctx.fillStyle = pal.muted;
  ctx.font = '9.5px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(`+${maxAbsP.toFixed(0)}`, padL - 4, pTop + 7);
  ctx.fillText(`-${maxAbsP.toFixed(0)}`, padL - 4, pTop + pH);

  ctx.textAlign = 'center';
  for (let tick = 0; tick <= 4; tick += 1) {
    const tVal = (tick / 4) * maxT;
    const x = padL + (tick / 4) * plotW;
    const alignX = tick === 0 ? x + 10 : tick === 4 ? x - 12 : x;
    ctx.fillText(`${tVal.toFixed(1)}µs`, alignX, h - 5);
  }
}

export interface MeniscusStrobeRenderParams {
  canvas: HTMLCanvasElement;
  pal: CanvasPalette;
  resolvedTheme: ResolvedTheme;
  zh: boolean;
  nowMs: number;
  tUs: number;
  dpd: number;
  nozzleRadiusUm: number;
  scale1: Scale1AcousticsResult;
  scale3Status: Scale3LatencyResult['status'];
}

/**
 * Renders Viewport 1 right panel: 0-99 us stroboscopic meniscus pinch-off,
 * mid-air dpd coalescence, specular highlights, and pill-framed telemetry overlays.
 */
export function renderMeniscusStrobeCanvas({
  canvas,
  pal,
  resolvedTheme,
  zh,
  nowMs,
  tUs,
  dpd,
  nozzleRadiusUm,
  scale1,
  scale3Status,
}: MeniscusStrobeRenderParams): void {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(200, rect.width);
  const h = Math.max(170, rect.height);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);

  const isLight = resolvedTheme === 'light';
  const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
  bgGrad.addColorStop(0, pal.bg);
  bgGrad.addColorStop(1, pal.bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  const nozzleExitY = 34;
  const pxPerUm = (h - nozzleExitY - 22) / 260;
  ctx.strokeStyle = pal.grid;
  ctx.lineWidth = 1;
  ctx.font = '9.5px ui-monospace, SFMono-Regular, monospace';
  ctx.fillStyle = pal.muted;
  ctx.textAlign = 'left';
  for (let zUm = 0; zUm <= 250; zUm += 50) {
    const yy = nozzleExitY + zUm * pxPerUm;
    ctx.beginPath();
    ctx.moveTo(8, yy);
    ctx.lineTo(w - 8, yy);
    ctx.stroke();
    ctx.fillText(`${zUm}µm`, 8, yy - 3);
  }

  const cx = w * 0.55;
  const rNozPx = Math.max(10.5, nozzleRadiusUm * pxPerUm * 1.45);

  // Nozzle silicon/metal plate walls with subtle chamfer highlight
  ctx.fillStyle = pal.nozzleWall;
  ctx.strokeStyle = pal.nozzleStroke;
  ctx.lineWidth = 1.25;
  for (const side of [-1, 1] as const) {
    ctx.beginPath();
    ctx.moveTo(cx + side * rNozPx * 3.5, 0);
    ctx.lineTo(cx + side * rNozPx * 1.42, 0);
    ctx.lineTo(cx + side * rNozPx, nozzleExitY - 3);
    ctx.lineTo(cx + side * rNozPx * 1.06, nozzleExitY);
    ctx.lineTo(cx + side * rNozPx * 3.5, nozzleExitY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  const inkPrimary = isLight ? '#205b6d' : '#63b7b7';
  const inkHighlight = isLight ? '#579893' : '#c0ebe8';
  const inkGrad = ctx.createLinearGradient(cx - rNozPx, 0, cx + rNozPx, 0);
  inkGrad.addColorStop(0, inkPrimary);
  inkGrad.addColorStop(0.5, inkHighlight);
  inkGrad.addColorStop(1, inkPrimary);
  ctx.fillStyle = inkGrad;
  ctx.fillRect(cx - rNozPx, 0, rNozPx * 2, nozzleExitY - 2);

  const canJet = scale1.isJetting && scale3Status !== 'misfire';

  if (!canJet) {
    const bulge =
      Math.sin(tUs * 0.35) *
      Math.exp(-tUs * 0.04) *
      rNozPx *
      (scale3Status === 'misfire' ? 0.18 : 0.45);
    ctx.fillStyle = inkPrimary;
    ctx.beginPath();
    ctx.moveTo(cx - rNozPx, nozzleExitY - 2);
    ctx.quadraticCurveTo(cx, nozzleExitY + bulge, cx + rNozPx, nozzleExitY - 2);
    ctx.closePath();
    ctx.fill();

    const msg =
      scale3Status === 'misfire'
        ? zh
          ? '待机挥发增黏 · 首滴漏喷'
          : 'Open-Time Evaporation Misfire'
        : zh
          ? '驱动能量不足或黏度过高'
          : 'Insufficient Energy / Over-Viscous';
    ctx.font = '600 10.5px system-ui, sans-serif';
    const mw = ctx.measureText(msg).width + 16;
    drawRoundedPill(
      ctx,
      (w - mw) * 0.5,
      h * 0.5 - 11,
      mw,
      22,
      6,
      pal.alertFill,
      pal.alertStroke
    );
    ctx.fillStyle = pal.alertStroke;
    ctx.textAlign = 'center';
    ctx.fillText(msg, w * 0.5, h * 0.5 + 4);
  } else {
    const v0UmPerUs = Math.max(2.2, scale1.initialVelocityMS * 0.55);
    const pinchUs = 18 + dpd * 5.5;
    const coalesceUs = 34 + dpd * 7.5;

    const menRetract =
      tUs < pinchUs
        ? rNozPx * 0.5
        : -rNozPx * 0.55 * Math.exp(-(tUs - pinchUs) / 22) * Math.cos((tUs - pinchUs) * 0.25);
    ctx.fillStyle = inkGrad;
    ctx.beginPath();
    ctx.moveTo(cx - rNozPx, nozzleExitY - 2);
    ctx.quadraticCurveTo(cx, nozzleExitY + menRetract, cx + rNozPx, nozzleExitY - 2);
    ctx.closePath();
    ctx.fill();

    if (tUs < pinchUs) {
      const headZ = Math.min(235, tUs * v0UmPerUs);
      const headY = nozzleExitY + headZ * pxPerUm;
      const neckProgress = tUs / pinchUs;
      const neckRadius = Math.max(1.1, rNozPx * 0.65 * (1 - 0.88 * neckProgress));
      const headRadius =
        rNozPx * (0.72 + 0.12 * Math.cbrt(Math.max(1, scale1.mainDropVolumePl)));

      ctx.fillStyle = inkPrimary;
      ctx.beginPath();
      ctx.moveTo(cx - rNozPx * 0.82, nozzleExitY);
      ctx.quadraticCurveTo(
        cx - neckRadius,
        nozzleExitY + (headY - nozzleExitY) * 0.42,
        cx - headRadius * 0.72,
        headY - headRadius * 0.3
      );
      ctx.arc(cx, headY, headRadius * 0.78, Math.PI, 0, true);
      ctx.quadraticCurveTo(
        cx + neckRadius,
        nozzleExitY + (headY - nozzleExitY) * 0.42,
        cx + rNozPx * 0.82,
        nozzleExitY
      );
      ctx.closePath();
      ctx.fill();
    } else {
      const leadZ = Math.min(252, tUs * v0UmPerUs);
      const mainR = Math.max(
        4.8,
        Math.cbrt(Math.max(0.5, scale1.mainDropVolumePl) * 240) * pxPerUm * 0.95
      );

      if (dpd > 1 && tUs < coalesceUs) {
        const mergeFrac = (tUs - pinchUs) / Math.max(1, coalesceUs - pinchUs);
        for (let j = 0; j < dpd; j += 1) {
          const lagUm = (dpd - 1 - j) * 18 * (1 - mergeFrac);
          const subY = nozzleExitY + Math.max(6, leadZ - lagUm) * pxPerUm;
          const subR = mainR * (0.64 + 0.36 * mergeFrac * (j === dpd - 1 ? 1 : 0.75));
          ctx.fillStyle = j === dpd - 1 ? inkPrimary : inkHighlight;
          ctx.beginPath();
          ctx.arc(cx, subY, subR, 0, Math.PI * 2);
          ctx.fill();
        }
        const tailSubY =
          nozzleExitY + Math.max(6, leadZ - (dpd - 1) * 18 * (1 - mergeFrac)) * pxPerUm;
        ctx.strokeStyle = inkPrimary;
        ctx.lineWidth = Math.max(1.5, mainR * 0.55 * (1 - mergeFrac));
        ctx.beginPath();
        ctx.moveTo(cx, tailSubY);
        ctx.lineTo(cx, nozzleExitY + leadZ * pxPerUm);
        ctx.stroke();
      } else {
        const osc = 1 + 0.14 * Math.exp(-(tUs - coalesceUs) / 14) * Math.cos(tUs * 0.7);
        const mainY = nozzleExitY + leadZ * pxPerUm;
        const rx = mainR / Math.sqrt(osc);
        const ry = mainR * Math.sqrt(osc);
        const dropGrad = ctx.createRadialGradient(
          cx - mainR * 0.32,
          mainY - mainR * 0.32,
          1,
          cx,
          mainY,
          mainR * 1.25
        );
        dropGrad.addColorStop(0, inkHighlight);
        dropGrad.addColorStop(0.62, inkPrimary);
        dropGrad.addColorStop(1, isLight ? '#153b47' : '#1b535f');
        ctx.fillStyle = dropGrad;
        ctx.beginPath();
        ctx.ellipse(cx, mainY, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();

        // Crisp specular reflection highlight
        ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.beginPath();
        ctx.ellipse(cx - rx * 0.32, mainY - ry * 0.3, rx * 0.22, ry * 0.16, -0.5, 0, Math.PI * 2);
        ctx.fill();
      }

      if (scale1.hasSatellite) {
        const satZ = Math.max(
          10,
          pinchUs * v0UmPerUs * 0.52 + (tUs - pinchUs) * v0UmPerUs * 0.55
        );
        const satY = nozzleExitY + Math.min(238, satZ) * pxPerUm;
        const satR = Math.max(2.6, mainR * 0.42);

        ctx.fillStyle = pal.sandStroke;
        ctx.beginPath();
        ctx.arc(cx, satY, satR, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.strokeStyle = pal.alertStroke;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([3, 2]);
        ctx.beginPath();
        ctx.arc(cx, satY, satR + 5.5 + 1.8 * Math.sin(nowMs * 0.012), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = pal.alertStroke;
        ctx.textAlign = 'left';
        ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';
        ctx.fillText(
          `${zh ? '卫星滴' : 'Sat'} ${scale1.satelliteVelocityMS.toFixed(1)}m/s`,
          cx + satR + 9,
          satY + 3
        );
      }
    }
  }

  // Pill-backed top-right & bottom-left HUD badges (no overlap with gridlines)
  const pillFill = isLight ? 'rgba(251, 253, 251, 0.86)' : 'rgba(15, 35, 43, 0.84)';
  ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';

  const topTag = `Ø${(nozzleRadiusUm * 2).toFixed(0)}µm · t=${tUs.toFixed(0)}µs`;
  const topW = ctx.measureText(topTag).width + 12;
  drawRoundedPill(ctx, w - topW - 7, 5, topW, 16, 5, pillFill, pal.axis);
  ctx.fillStyle = pal.ink;
  ctx.textAlign = 'left';
  ctx.fillText(topTag, w - topW - 1, 16);

  const botTag = `Λ=${scale1.ligamentAspectRatio.toFixed(2)} / Λ_c=${scale1.criticalLigamentRatio.toFixed(2)}`;
  const botW = ctx.measureText(botTag).width + 12;
  drawRoundedPill(ctx, 7, h - 21, botW, 16, 5, pillFill, pal.axis);
  ctx.fillStyle = scale1.hasSatellite ? pal.alertStroke : pal.sageStroke;
  ctx.fillText(botTag, 13, h - 10);

  ctx.restore();
}

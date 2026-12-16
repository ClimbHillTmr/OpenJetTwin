import type { Scale1AcousticsResult } from '../../contracts';
import { computeDerbyMaxWeber } from '../../domains';
import type { getCanvasPalette } from '../../utils/themeAndI18n';

type CanvasPalette = ReturnType<typeof getCanvasPalette>;

export interface DerbyEnvelopeRenderParams {
  canvas: HTMLCanvasElement;
  pal: CanvasPalette;
  isLight: boolean;
  zh: boolean;
  scale1: Scale1AcousticsResult;
  satelliteFree: boolean;
}

/**
 * Renders Viewport 4 left panel: Dimensionless Derby (Re, We, Z) log-log jettable operating window
 * & 1..6 dpd ladder locus with refined scientific typography and operating-point halo.
 */
export function renderDerbyEnvelopeCanvas({
  canvas,
  pal,
  isLight,
  zh,
  scale1,
  satelliteFree,
}: DerbyEnvelopeRenderParams): void {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(200, rect.width);
  const h = Math.max(198, rect.height);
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

  const padL = 32;
  const padR = 12;
  const padT = 18;
  const padB = 22;
  const pw = w - padL - padR;
  const ph = h - padT - padB;

  const logReMin = Math.log10(0.5);
  const logReMax = Math.log10(220);
  const logWeMin = Math.log10(0.8);
  const logWeMax = Math.log10(180);

  const toX = (re: number) =>
    padL +
    ((Math.log10(Math.max(0.5, Math.min(220, re))) - logReMin) / (logReMax - logReMin)) * pw;
  const toY = (we: number) =>
    padT +
    (1 -
      (Math.log10(Math.max(0.8, Math.min(180, we))) - logWeMin) / (logWeMax - logWeMin)) *
      ph;

  ctx.strokeStyle = pal.grid;
  ctx.lineWidth = 1;
  for (const reTick of [1, 2, 5, 10, 20, 50, 100]) {
    const x = toX(reTick);
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + ph);
    ctx.stroke();
  }
  for (const weTick of [1, 4, 10, 25, 60, 120]) {
    const y = toY(weTick);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + pw, y);
    ctx.stroke();
  }

  ctx.strokeStyle = pal.axis;
  ctx.lineWidth = 1;
  ctx.strokeRect(padL, padT, pw, ph);

  const polyPts: [number, number][] = [];
  const maxDerbyWeAtZ14 = computeDerbyMaxWeber(14.0);
  const visualWeCap = 105;
  for (let re = 2.0; re <= 28.0; re += 1.5) polyPts.push([re, 4.0]);
  for (let we = 4.0; we <= maxDerbyWeAtZ14; we += 3.0) {
    polyPts.push([Math.min(115, 14.0 * Math.sqrt(we)), we]);
  }
  for (let z = 14.0; z >= 1.0; z -= 1.0) {
    const weCap = Math.min(visualWeCap, computeDerbyMaxWeber(z));
    polyPts.push([z * Math.sqrt(weCap), weCap]);
  }
  for (let we = Math.min(visualWeCap, computeDerbyMaxWeber(1.0)); we >= 4.0; we -= 5.0) {
    polyPts.push([1.0 * Math.sqrt(we), we]);
  }

  ctx.save();
  ctx.beginPath();
  polyPts.forEach(([re, we], idx) => {
    const x = toX(re);
    const y = toY(we);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();

  const winGrad = ctx.createLinearGradient(0, padT, 0, padT + ph);
  winGrad.addColorStop(
    0,
    isLight ? 'rgba(54, 104, 99, 0.24)' : 'rgba(165, 209, 194, 0.25)'
  );
  winGrad.addColorStop(
    1,
    isLight ? 'rgba(32, 91, 109, 0.09)' : 'rgba(139, 202, 200, 0.10)'
  );
  ctx.fillStyle = winGrad;
  ctx.fill();
  ctx.strokeStyle = pal.sageStroke;
  ctx.lineWidth = 1.65;
  ctx.stroke();
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.font = '500 9px system-ui, sans-serif';
  ctx.fillStyle = pal.alertStroke;
  ctx.fillText(zh ? '高黏阻尼 (Z<1)' : 'Viscous (Z<1)', padL + 5, padT + 26);
  ctx.fillStyle = pal.sandStroke;
  ctx.fillText(zh ? '毛细势垒 (We<4)' : 'We < 4 Barrier', padL + pw * 0.28, toY(1.55));
  ctx.fillText(zh ? '卫星滴 / 飞溅区' : 'Satellites / Splash', padL + pw * 0.36, padT + 12);
  ctx.fillStyle = pal.sageStroke;
  ctx.font = '700 10px system-ui, sans-serif';
  ctx.fillText(zh ? 'Derby 稳态窗' : 'Jettable Window', toX(4.8), toY(12.5));

  // 1..6 dpd locus curve
  ctx.strokeStyle = pal.driveStroke;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  scale1.dpdLadder.forEach((pt, idx) => {
    const x = toX(Math.max(0.55, pt.reynolds));
    const y = toY(Math.max(0.85, pt.weber));
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  scale1.dpdLadder.forEach((pt, idx) => {
    const x = toX(Math.max(0.55, pt.reynolds));
    const y = toY(Math.max(0.85, pt.weber));
    ctx.fillStyle = pt.hasSatellite ? pal.sandStroke : pal.driveStroke;
    ctx.beginPath();
    ctx.arc(x, y, 2.7, 0, Math.PI * 2);
    ctx.fill();
    if (idx === 0 || idx === scale1.dpdLadder.length - 1) {
      ctx.font = '600 8.5px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(`${pt.dpd}d`, x + 4, y + 3);
    }
  });

  const opX = toX(Math.max(0.55, scale1.reynolds));
  const opY = toY(Math.max(0.85, scale1.weber));
  const opColor = satelliteFree ? pal.driveStroke : pal.alertStroke;

  // Soft outer halo + crisp crosshair marker
  ctx.fillStyle = satelliteFree
    ? isLight
      ? 'rgba(32, 91, 109, 0.18)'
      : 'rgba(139, 202, 200, 0.22)'
    : pal.alertFill;
  ctx.beginPath();
  ctx.arc(opX, opY, 10.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = opColor;
  ctx.lineWidth = 1.65;
  ctx.beginPath();
  ctx.arc(opX, opY, 6.8, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = opColor;
  ctx.beginPath();
  ctx.arc(opX, opY, 3.6, 0, Math.PI * 2);
  ctx.fill();

  // Log-Log Axis Labels
  ctx.fillStyle = pal.muted;
  ctx.font = '9.5px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'center';
  for (const reTick of [1, 10, 100]) {
    ctx.fillText(String(reTick), toX(reTick), h - 6);
  }
  ctx.textAlign = 'right';
  ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText('Re', w - 6, h - 6);

  ctx.font = '9.5px ui-monospace, SFMono-Regular, monospace';
  for (const weTick of [1, 4, 25, 100]) {
    ctx.fillText(String(weTick), padL - 4, toY(weTick) + 3);
  }
  ctx.textAlign = 'left';
  ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText('We (D=2R)', padL, 12);
}
